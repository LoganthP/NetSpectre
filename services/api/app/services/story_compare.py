"""Application Compare & Network Story Mode analytical services (strictly real DB records)."""
from collections import Counter
from typing import Any

from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ConnectionEvent,
    ConnectionRecord,
    DestinationIntel,
    HistoricalSnapshot,
    MonitoringSession,
    SecurityFinding,
)
from app.services.fingerprints import compute_fingerprint


def compare_applications(db: Session, app_a_name: str, app_b_name: str) -> dict[str, Any]:
    """Compare two real observed applications side-by-side."""
    dests_map = {d.ip: d for d in db.execute(select(DestinationIntel)).scalars().all()}

    def _profile(name: str) -> dict[str, Any]:
        conns = db.execute(
            select(ConnectionRecord).where(ConnectionRecord.process_name == name).limit(2500)
        ).scalars().all()
        app_row = db.execute(select(Application).where(Application.name == name).limit(1)).scalars().first()
        active_conns = [c for c in conns if c.is_active]
        protos = Counter(c.protocol for c in conns)
        ports = Counter(str(c.remote_port) for c in conns if c.remote_port and c.remote_port > 0)
        dest_ips = Counter(c.remote_ip for c in conns if c.remote_ip and c.remote_ip not in ("*", "0.0.0.0", "::"))
        orgs = Counter(dests_map[ip].organization for ip in dest_ips if ip in dests_map and dests_map[ip].organization)
        findings = db.execute(
            select(SecurityFinding).where(SecurityFinding.entity_label.ilike(f"%{name}%"))
        ).scalars().all()
        fp = compute_fingerprint(db, app_row.id) if app_row else None
        return {
            "name": name,
            "application_id": app_row.id if app_row else None,
            "exe_path": app_row.exe_path if app_row else "",
            "active_connections": len(active_conns),
            "total_observed_connections": len(conns),
            "unique_destinations": len(dest_ips),
            "destinations": set(dest_ips.keys()),
            "top_destinations": [
                {
                    "ip": ip,
                    "count": cnt,
                    "classification": dests_map[ip].classification if ip in dests_map else "unknown",
                    "organization": dests_map[ip].organization if ip in dests_map else "",
                }
                for ip, cnt in dest_ips.most_common(25)
            ],
            "protocols": dict(protos),
            "top_ports": [{"port": p, "count": c} for p, c in ports.most_common(12)],
            "organizations": dict(orgs),
            "bandwidth_bytes": None,
            "bandwidth_status": "requires_elevation",
            "findings": [{"id": f.id, "title": f.title, "severity": f.severity, "status": f.status} for f in findings],
            "radar_metrics": fp["radar_metrics"] if fp else [],
            "baseline_maturity": fp["baseline_maturity"] if fp else "insufficient_data",
            "first_seen_at": app_row.first_seen_at.isoformat() if app_row else None,
            "last_seen_at": app_row.last_seen_at.isoformat() if app_row else None,
        }

    pa = _profile(app_a_name)
    pb = _profile(app_b_name)

    shared = sorted(pa["destinations"] & pb["destinations"])
    only_a = sorted(pa["destinations"] - pb["destinations"])
    only_b = sorted(pb["destinations"] - pa["destinations"])

    def _enrich(ips: list[str]) -> list[dict[str, Any]]:
        return [
            {
                "ip": ip,
                "classification": dests_map[ip].classification if ip in dests_map else "unknown",
                "organization": dests_map[ip].organization if ip in dests_map else "",
            }
            for ip in ips[:60]
        ]

    # Drop raw sets before JSON serialization
    pa.pop("destinations", None)
    pb.pop("destinations", None)

    return {
        "provenance": "live",
        "app_a": pa,
        "app_b": pb,
        "overlap": {
            "shared_count": len(shared),
            "only_a_count": len(only_a),
            "only_b_count": len(only_b),
            "shared": _enrich(shared),
            "only_a": _enrich(only_a),
            "only_b": _enrich(only_b),
        },
        "disclaimer": "Connection counts are not bandwidth. Per-application byte counts require elevated ETW/Npcap. Differences in contacted destinations do not imply maliciousness.",
    }


def build_network_story(db: Session, session_id: str = "") -> dict[str, Any]:
    """Generate a factual, chronological Network Story strictly from real PostgreSQL records."""
    if session_id:
        sess = db.execute(select(MonitoringSession).where(MonitoringSession.id == session_id)).scalar_one_or_none()
    else:
        sess = db.execute(select(MonitoringSession).order_by(desc(MonitoringSession.started_at)).limit(1)).scalars().first()

    if not sess:
        return {"available": False, "scenes": [], "session": None}

    snaps = db.execute(
        select(HistoricalSnapshot)
        .where(HistoricalSnapshot.session_id == sess.id)
        .order_by(HistoricalSnapshot.captured_at.asc())
        .limit(1200)
    ).scalars().all()

    top_apps = db.execute(
        select(ConnectionRecord.process_name, func.count(ConnectionRecord.id))
        .where(ConnectionRecord.pid > 0, ConnectionRecord.session_id == sess.id)
        .group_by(ConnectionRecord.process_name)
        .order_by(desc(func.count(ConnectionRecord.id)))
        .limit(10)
    ).all()

    findings = db.execute(
        select(SecurityFinding).order_by(desc(SecurityFinding.first_seen_at)).limit(10)
    ).scalars().all()

    public_dests = db.execute(
        select(DestinationIntel)
        .where(DestinationIntel.is_public.is_(True))
        .order_by(DestinationIntel.first_seen_at.asc())
        .limit(20)
    ).scalars().all()

    peak_rx_snap = max(snaps, key=lambda s: s.rx_rate_bps, default=None)
    peak_tx_snap = max(snaps, key=lambda s: s.tx_rate_bps, default=None)
    peak_conn_snap = max(snaps, key=lambda s: s.active_connections, default=None)

    scenes: list[dict[str, Any]] = [
        {
            "id": "intro",
            "index": 0,
            "chapter": "CHAPTER 01",
            "title": "Monitoring Session Begins",
            "subtitle": f"{sess.label} · {sess.snapshot_count:,} snapshots · {sess.event_count:,} lifecycle events",
            "narrative": (
                f"NetSpectre recorded genuine host network telemetry starting {sess.started_at.strftime('%Y-%m-%d %H:%M:%S UTC')}. "
                f"Every metric and event in this story derives directly from PostgreSQL — zero simulated activity."
            ),
            "timestamp": sess.started_at.isoformat(),
            "stats": [
                {"label": "Snapshots", "value": f"{sess.snapshot_count:,}"},
                {"label": "Lifecycle Events", "value": f"{sess.event_count:,}"},
                {"label": "Observed Apps", "value": str(len(top_apps))},
                {"label": "Findings", "value": str(len(findings))},
            ],
            "focus_type": "host",
            "items": [],
        },
        {
            "id": "apps",
            "index": 1,
            "chapter": "CHAPTER 02",
            "title": "Most Active Applications",
            "subtitle": "Ranked by observed endpoints (kernel TIME_WAIT excluded)",
            "narrative": (
                f"Top communicator during this session was {top_apps[0][0]} with {top_apps[0][1]:,} recorded endpoints."
                if top_apps
                else "No process-attributed applications were recorded in this session."
            ),
            "timestamp": sess.started_at.isoformat(),
            "stats": [{"label": n, "value": f"{c:,}"} for n, c in top_apps[:4]],
            "focus_type": "application",
            "focus_label": top_apps[0][0] if top_apps else "",
            "items": [{"label": n, "detail": f"{c:,} recorded endpoints", "route": "/applications"} for n, c in top_apps[:8]],
        },
        {
            "id": "traffic_peaks",
            "index": 2,
            "chapter": "CHAPTER 03",
            "title": "Peak Throughput Moments",
            "subtitle": "Measured from deduplicated non-loopback host adapters",
            "narrative": (
                f"Peak download reached {(peak_rx_snap.rx_rate_bps/8192):.1f} KB/s and peak upload reached {(peak_tx_snap.tx_rate_bps/8192):.1f} KB/s. "
                f"Peak active socket concurrency reached {peak_conn_snap.active_connections if peak_conn_snap else 0}."
                if peak_rx_snap and peak_tx_snap
                else "Insufficient interface rate samples recorded."
            ),
            "timestamp": peak_rx_snap.captured_at.isoformat() if peak_rx_snap else sess.started_at.isoformat(),
            "stats": [
                {"label": "Peak RX", "value": f"{(peak_rx_snap.rx_rate_bps/8192):.1f} KB/s" if peak_rx_snap else "—"},
                {"label": "Peak TX", "value": f"{(peak_tx_snap.tx_rate_bps/8192):.1f} KB/s" if peak_tx_snap else "—"},
                {"label": "Peak Sockets", "value": str(peak_conn_snap.active_connections) if peak_conn_snap else "—"},
            ],
            "focus_type": "traffic",
            "items": [
                {"label": "Download peak timestamp", "detail": peak_rx_snap.captured_at.isoformat(), "route": "/analytics"} if peak_rx_snap else None,
                {"label": "Upload peak timestamp", "detail": peak_tx_snap.captured_at.isoformat(), "route": "/analytics"} if peak_tx_snap else None,
            ],
        },
        {
            "id": "destinations",
            "index": 3,
            "chapter": "CHAPTER 04",
            "title": "Public Destinations Contacted",
            "subtitle": "First-seen external IP addresses (offline classification)",
            "narrative": f"Observed {len(public_dests)} representative first-seen public IP destinations. External RDAP/reputation remains disabled unless explicitly enabled.",
            "timestamp": public_dests[0].first_seen_at.isoformat() if public_dests else sess.started_at.isoformat(),
            "stats": [{"label": "Sample Public IPs", "value": str(len(public_dests))}],
            "focus_type": "destination",
            "items": [{"label": d.ip, "detail": f"IPv{d.ip_version} · {d.classification}", "route": "/atlas"} for d in public_dests[:10]],
        },
        {
            "id": "findings",
            "index": 4,
            "chapter": "CHAPTER 05",
            "title": "Explainable Signals & Findings",
            "subtitle": "Evidence-backed observations requiring analyst context",
            "narrative": (
                f"{len(findings)} explainable finding(s) recorded. Non-standard ports and first-seen endpoints are informational signals, not automatic proof of malware."
            ),
            "timestamp": findings[0].first_seen_at.isoformat() if findings else sess.started_at.isoformat(),
            "stats": [{"label": "Recorded Findings", "value": str(len(findings))}],
            "focus_type": "finding",
            "items": [{"label": f.title, "detail": f"{f.severity.upper()} · {f.entity_label}", "route": "/intelligence"} for f in findings[:8]],
        },
        {
            "id": "summary",
            "index": 5,
            "chapter": "CHAPTER 06",
            "title": "Session Summary & Next Actions",
            "subtitle": "Jump directly to supporting forensic views",
            "narrative": "This session stays permanently persisted in PostgreSQL. Open 3D Graph Focus to inspect relationships, Compare Mode to contrast apps, or export full CSV/HTML reports.",
            "timestamp": snaps[-1].captured_at.isoformat() if snaps else sess.started_at.isoformat(),
            "stats": [
                {"label": "Status", "value": sess.status.upper()},
                {"label": "Provenance", "value": "LIVE RECORDING"},
            ],
            "focus_type": "summary",
            "items": [
                {"label": "Open 3D Graph Focus", "detail": "Isolate any app or destination cluster", "route": "/universe"},
                {"label": "Compare Applications", "detail": "Side-by-side destination & protocol diff", "route": "/compare"},
                {"label": "Download HTML Report", "detail": "Full snapshot export", "route": "/reports"},
            ],
        },
    ]

    # Filter out any None items
    for sc in scenes:
        sc["items"] = [it for it in sc.get("items", []) if it]

    # Downsample timeline points (max 80) for lightweight sparkline inside Story Mode
    step = max(1, len(snaps) // 80)
    timeline = [
        {
            "ts": s.captured_at.isoformat(),
            "conns": s.active_connections,
            "rx_kbps": round(s.rx_rate_bps / 8192, 1),
            "tx_kbps": round(s.tx_rate_bps / 8192, 1),
        }
        for s in snaps[::step]
    ]

    return {
        "available": True,
        "provenance": "historical",
        "session": {
            "id": sess.id,
            "label": sess.label,
            "status": sess.status,
            "started_at": sess.started_at.isoformat(),
            "snapshot_count": sess.snapshot_count,
            "event_count": sess.event_count,
        },
        "scenes": scenes,
        "timeline": timeline,
    }
