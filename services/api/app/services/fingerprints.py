"""Application Network Fingerprint behavioral intelligence calculated strictly from real socket observations."""
from collections import Counter, defaultdict
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.models import Application, ConnectionRecord, DestinationIntel


def compute_fingerprint(db: Session, app_id: str) -> dict[str, Any] | None:
    app = db.execute(select(Application).where(Application.id == app_id)).scalar_one_or_none()
    if not app:
        return None
    conns = db.execute(
        select(ConnectionRecord)
        .where(ConnectionRecord.application_id == app_id)
        .order_by(ConnectionRecord.last_seen_at.desc())
        .limit(400)
    ).scalars().all()
    ips = list({c.remote_ip for c in conns if c.remote_ip and c.remote_ip not in ("*", "0.0.0.0", "::")})
    dests = {
        d.ip: d for d in db.execute(select(DestinationIntel).where(DestinationIntel.ip.in_(ips))).scalars().all()
    } if ips else {}

    proto_counts = Counter()
    port_counts = Counter()
    dest_counts = Counter()
    state_counts = Counter()
    hour_counts = [0] * 24
    # 7 days x 24h heatmap matrix: [dow][hour]
    heatmap_counts: dict[str, int] = defaultdict(int)
    hourly_bucket: dict[str, int] = defaultdict(int)
    dest_first_seen: dict[str, str] = {}

    public_count = 0
    private_count = 0
    loopback_count = 0
    listener_count = 0
    orgs = Counter()
    now = utcnow()
    recent_cutoff = now - timedelta(hours=1)
    recent_dests = set()

    for c in conns:
        proto_counts[c.protocol] += 1
        state_counts[c.state or "UNKNOWN"] += 1
        if c.is_listener:
            listener_count += 1
        if c.remote_port and c.remote_port > 0:
            port_counts[str(c.remote_port)] += 1
        if c.remote_ip and c.remote_ip not in ("*", "0.0.0.0", "::"):
            dest_counts[c.remote_ip] += 1
            di = dests.get(c.remote_ip)
            if di:
                if di.classification == "public":
                    public_count += 1
                elif di.classification == "loopback":
                    loopback_count += 1
                else:
                    private_count += 1
                if di.organization:
                    orgs[di.organization] += 1
            if c.first_seen_at:
                iso = c.first_seen_at.isoformat()
                if c.remote_ip not in dest_first_seen or iso < dest_first_seen[c.remote_ip]:
                    dest_first_seen[c.remote_ip] = iso
                fs = c.first_seen_at if c.first_seen_at.tzinfo else c.first_seen_at.replace(tzinfo=now.tzinfo)
                if fs >= recent_cutoff:
                    recent_dests.add(c.remote_ip)
        if c.first_seen_at:
            hour_counts[c.first_seen_at.hour] += 1
            heatmap_counts[f"{c.first_seen_at.weekday()}:{c.first_seen_at.hour}"] += 1
            hourly_bucket[c.first_seen_at.strftime("%Y-%m-%d %H:00")] += 1

    obs_span_hours = max((app.last_seen_at - app.first_seen_at).total_seconds() / 3600.0, 0.0)
    sample_size = len(conns)
    unique_dests = len(dest_counts)
    unique_ports = len(port_counts)
    total = max(sample_size, 1)

    # Strictly separate BASELINE LEARNING PROGRESS from ANOMALY CONFIDENCE
    if sample_size >= 100 and obs_span_hours >= 24:
        maturity = "established"
        maturity_score = 100
        anomaly_confidence = "high"
        anomaly_confidence_score = 85
    elif sample_size >= 50 and obs_span_hours >= 12:
        maturity = "maturing"
        maturity_score = min(90, int(50 + obs_span_hours * 1.5 + sample_size * 0.15))
        anomaly_confidence = "moderate"
        anomaly_confidence_score = 55
    elif sample_size >= 10:
        maturity = "learning"
        maturity_score = min(85, int(20 + sample_size * 0.6 + obs_span_hours * 2.0))
        anomaly_confidence = "low"
        anomaly_confidence_score = min(30, int(obs_span_hours * 2.5))
    else:
        maturity = "insufficient_data"
        maturity_score = min(20, sample_size * 2)
        anomaly_confidence = "none"
        anomaly_confidence_score = 0

    # Destination churn: % of unique destinations first seen within the last 1h
    churn_ratio = round((len(recent_dests) / max(unique_dests, 1)) * 100, 1) if unique_dests > 0 else 0.0

    # Evidence-grounded factual insights (never labels normal variation as malicious)
    insights: list[str] = []
    if proto_counts:
        top_p, top_pc = proto_counts.most_common(1)[0]
        insights.append(
            f"{round((top_pc / total) * 100)}% of {sample_size} sampled observations use {top_p.upper()}."
        )
    if public_count > 0:
        insights.append(
            f"Observed {public_count} public-IP endpoint records ({round((public_count / total) * 100)}%) across {unique_dests} unique destinations."
        )
    if recent_dests:
        insights.append(
            f"{len(recent_dests)} destination(s) ({churn_ratio}% churn) were first observed within the last 60 minutes."
        )
    elif unique_dests > 0:
        insights.append(
            f"All {unique_dests} observed destinations were seen earlier than the last hour (stable set over {round(obs_span_hours, 1)}h span)."
        )
    if listener_count > 0:
        insights.append(
            f"{listener_count} listening socket observation(s) recorded ({round((listener_count / total) * 100)}% of sampled sockets)."
        )
    if anomaly_confidence in ("none", "low"):
        insights.append(
            f"Anomaly confidence is {anomaly_confidence.upper()} ({anomaly_confidence_score}/100) because observation span is {round(obs_span_hours, 1)}h (<12h baseline threshold)."
        )

    dest_history = sorted(
        [
            {
                "ip": ip,
                "first_seen_at": fs,
                "count": dest_counts.get(ip, 1),
                "classification": dests[ip].classification if ip in dests else "unknown",
                "country_code": dests[ip].country_code if ip in dests else "",
                "organization": dests[ip].organization if ip in dests else "",
            }
            for ip, fs in dest_first_seen.items()
        ],
        key=lambda x: x["first_seen_at"],
        reverse=True,
    )[:20]

    activity_series = [
        {"bucket": k, "count": hourly_bucket[k]} for k in sorted(hourly_bucket.keys())[-24:]
    ]

    heatmap = [
        {"day": d, "hour": h, "count": heatmap_counts.get(f"{d}:{h}", 0)}
        for d in range(7)
        for h in range(24)
        if heatmap_counts.get(f"{d}:{h}", 0) > 0
    ]

    return {
        "application_id": app.id,
        "name": app.name,
        "exe_path": app.exe_path,
        "provenance": app.provenance,
        "first_seen_at": app.first_seen_at.isoformat(),
        "last_seen_at": app.last_seen_at.isoformat(),
        "baseline_maturity": maturity,
        "baseline_maturity_score": maturity_score,
        "anomaly_confidence": anomaly_confidence,
        "anomaly_confidence_score": anomaly_confidence_score,
        "destination_churn_pct": churn_ratio,
        "recent_new_destinations": len(recent_dests),
        "unique_destinations": unique_dests,
        "unique_ports": unique_ports,
        "observation_hours": round(obs_span_hours, 2),
        "sample_size": sample_size,
        "drift_status": "insufficient_baseline" if maturity != "established" else ("elevated_churn" if churn_ratio >= 50 else "within_baseline"),
        "limitations": (
            f"Baseline learning is {maturity.replace('_', ' ')} ({maturity_score}/100) while anomaly confidence is {anomaly_confidence.upper()} ({anomaly_confidence_score}/100) over {round(obs_span_hours, 2)}h ({sample_size} samples). "
            "Continue monitoring >=24h for high-confidence anomaly classification."
            if maturity != "established"
            else "Derived strictly from polling-based socket observations; payload & per-app byte volume are excluded when unavailable."
        ),
        "radar_metrics": [
            {"axis": "Dest Diversity", "value": min(100, unique_dests * 10), "raw": unique_dests},
            {"axis": "Port Variety", "value": min(100, unique_ports * 12), "raw": unique_ports},
            {"axis": "Public Ratio", "value": round((public_count / total) * 100), "raw": public_count},
            {"axis": "Listener Ratio", "value": round((listener_count / total) * 100), "raw": listener_count},
            {"axis": "Local/Loopback", "value": round(((private_count + loopback_count) / total) * 100), "raw": private_count + loopback_count},
            {"axis": "Protocol Mix", "value": min(100, len(proto_counts) * 25), "raw": len(proto_counts)},
        ],
        "protocols": [{"name": k, "count": v} for k, v in proto_counts.most_common()],
        "states": [{"name": k, "count": v} for k, v in state_counts.most_common()],
        "top_ports": [{"port": k, "count": v} for k, v in port_counts.most_common(12)],
        "top_destinations": [
            {
                "ip": ip,
                "count": cnt,
                "classification": dests[ip].classification if ip in dests else "unknown",
                "country_code": dests[ip].country_code if ip in dests else "",
                "organization": dests[ip].organization if ip in dests else "",
            }
            for ip, cnt in dest_counts.most_common(15)
        ],
        "destination_history": dest_history,
        "activity_series": activity_series,
        "temporal_heatmap": heatmap,
        "top_organizations": [{"name": k, "count": v} for k, v in orgs.most_common(10)],
        "hourly_activity": hour_counts,
        "insights": insights,
        "signature_seed": f"{app.name}:{unique_dests}:{unique_ports}:{sample_size}",
    }
