"""Observation-only Monitoring Policy evaluation & historical dry-run testing engine.

NetSpectre is NOT a firewall. Policies generate traceable observations and SecurityFindings only.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.security import classify_ip, utcnow
from app.models import ConnectionRecord, MonitoringPolicy, SecurityFinding


SUPPORTED_POLICY_TYPES = {
    "watchlist_ip": "Matches endpoints contacting a specified IP or prefix.",
    "watch_app": "Matches active endpoints owned by a specified application.",
    "expected_destination": "Flags public destinations for an app that are NOT in the expected allow-list target (comma-separated).",
    "new_destination": "Matches first-seen public remote destinations (excluding kernel TIME_WAIT).",
    "unexpected_port": "Matches remote connections using a specified port (or outside comma-separated standard ports when target='nonstd').",
    "unusual_listener": "Matches listening sockets on ports matching target (or '*' for any listener).",
    "dest_diversity_threshold": "Triggers when an application contacts >= N unique remote destinations (numeric target).",
    "app_activity_threshold": "Triggers when an application exceeds N active endpoints (numeric target).",
    "exclude_noise": "Suppresses specified app/IP label from policy observations.",
}


def _app_matches(app_name: str, scope: str) -> bool:
    if not scope or scope.strip() == "*":
        return True
    s = scope.strip().lower()
    return s in (app_name or "").lower()


def _dest_matches(ip: str, scope: str) -> bool:
    if not scope or scope.strip() == "*":
        return True
    parts = [p.strip().lower() for p in scope.split(",") if p.strip()]
    ip_l = (ip or "").lower()
    return any(ip_l == p or ip_l.startswith(p) for p in parts)


def _match_connection(pol: MonitoringPolicy, app_name: str, remote_ip: str, remote_port: int, local_port: int, is_listener: bool) -> str | None:
    """Return match reason string if a single endpoint record matches policy, else None."""
    if app_name in ("System Idle Process", "Kernel TIME_WAIT (Unattributed)", ""):
        return None
    if not _app_matches(app_name, pol.app_scope):
        return None
    if pol.dest_scope and not _dest_matches(remote_ip, pol.dest_scope):
        return None

    t = (pol.target or "").strip()
    tl = t.lower()
    pt = pol.policy_type

    if pt == "watchlist_ip" and t:
        if _dest_matches(remote_ip, t):
            return f"Contacted watchlisted IP/prefix '{t}' ({remote_ip}:{remote_port})"
    elif pt == "watch_app" and t:
        if tl in app_name.lower():
            return f"Watched application '{app_name}' active -> {remote_ip}:{remote_port}"
    elif pt == "unexpected_port" and t:
        if tl == "nonstd":
            if remote_port not in (0, 53, 80, 123, 443, 8083) and remote_ip not in ("", "*", "0.0.0.0", "::", "127.0.0.1", "::1"):
                return f"Non-standard remote port {remote_port} ({app_name} -> {remote_ip})"
        else:
            allowed_ports = {int(x.strip()) for x in t.split(",") if x.strip().isdigit()}
            if remote_port in allowed_ports:
                return f"Matched remote port {remote_port} ({app_name} -> {remote_ip})"
    elif pt == "unusual_listener":
        if is_listener:
            if t in ("", "*"):
                return f"Listening socket on local port {local_port} ({app_name})"
            ports = {int(x.strip()) for x in t.split(",") if x.strip().isdigit()}
            if local_port in ports:
                return f"Matched listener port {local_port} ({app_name})"
    elif pt == "expected_destination" and t:
        if remote_ip and remote_ip not in ("*", "0.0.0.0", "::"):
            info = classify_ip(remote_ip)
            if info["is_public"] and not _dest_matches(remote_ip, t):
                return f"Public destination {remote_ip} not in expected list '{t}'"
    return None


def test_policy_against_history(db: Session, pol: MonitoringPolicy, limit: int = 300) -> dict[str, Any]:
    """Dry-run evaluate a policy against recorded ConnectionRecord history without modifying telemetry."""
    conns = db.execute(
        select(ConnectionRecord)
        .order_by(desc(ConnectionRecord.last_seen_at))
        .limit(limit)
    ).scalars().all()

    matched: list[dict[str, Any]] = []
    non_matched_count = 0
    app_dests: dict[str, set[str]] = defaultdict(set)
    app_conns: dict[str, int] = defaultdict(int)

    for c in conns:
        app_name = c.process_name or ""
        if app_name not in ("System Idle Process", "Kernel TIME_WAIT (Unattributed)", "") and _app_matches(app_name, pol.app_scope):
            app_conns[app_name] += 1
            if c.remote_ip and c.remote_ip not in ("*", "0.0.0.0", "::"):
                app_dests[app_name].add(c.remote_ip)

    if pol.policy_type == "dest_diversity_threshold":
        thr = int(pol.target) if str(pol.target).isdigit() else 10
        for app_name, ips in app_dests.items():
            if len(ips) >= thr:
                matched.append({
                    "application": app_name,
                    "remote_ip": f"{len(ips)} unique destinations",
                    "port": 0,
                    "protocol": "multi",
                    "state": "THRESHOLD",
                    "reason": f"{app_name} contacted {len(ips)} unique destinations (threshold >= {thr})",
                })
            else:
                non_matched_count += 1
    elif pol.policy_type == "app_activity_threshold":
        thr = int(pol.target) if str(pol.target).isdigit() else 15
        for app_name, cnt in app_conns.items():
            if cnt >= thr:
                matched.append({
                    "application": app_name,
                    "remote_ip": f"{cnt} observed endpoints",
                    "port": 0,
                    "protocol": "multi",
                    "state": "THRESHOLD",
                    "reason": f"{app_name} has {cnt} sampled endpoints (threshold >= {thr})",
                })
            else:
                non_matched_count += 1
    elif pol.policy_type == "new_destination":
        cutoff = utcnow() - timedelta(seconds=max(60, pol.evaluation_window_s or 3600))
        for c in conns:
            app_name = c.process_name or ""
            fs = c.first_seen_at if c.first_seen_at.tzinfo else c.first_seen_at.replace(tzinfo=utcnow().tzinfo)
            if c.remote_ip and c.remote_ip not in ("*", "0.0.0.0", "::") and fs >= cutoff and _app_matches(app_name, pol.app_scope):
                info = classify_ip(c.remote_ip)
                if info["is_public"] and app_name not in ("System Idle Process", "Kernel TIME_WAIT (Unattributed)", ""):
                    matched.append({
                        "application": app_name,
                        "remote_ip": c.remote_ip,
                        "port": c.remote_port,
                        "protocol": c.protocol,
                        "state": c.state,
                        "reason": f"First-seen public IP {c.remote_ip}:{c.remote_port} within window",
                    })
                    continue
            non_matched_count += 1
    else:
        for c in conns:
            reason = _match_connection(pol, c.process_name or "", c.remote_ip or "", c.remote_port or 0, c.local_port or 0, bool(c.is_listener))
            if reason:
                matched.append({
                    "application": c.process_name,
                    "remote_ip": c.remote_ip,
                    "port": c.remote_port or c.local_port,
                    "protocol": c.protocol,
                    "state": c.state,
                    "reason": reason,
                })
            else:
                non_matched_count += 1

    return {
        "policy_id": pol.id,
        "policy_name": pol.name,
        "policy_type": pol.policy_type,
        "sampled_records": len(conns),
        "matched_count": len(matched),
        "non_matched_count": non_matched_count,
        "matches": matched[:40],
        "explanation": SUPPORTED_POLICY_TYPES.get(pol.policy_type, "Custom policy evaluation."),
        "dry_run": True,
        "missing_telemetry": (
            "DNS domains and per-application byte volumes are unavailable in unprivileged socket-table polling mode."
        ),
    }


def evaluate_policies_live(
    db: Session,
    now,
    connections: list,
    new_public_dests: list[tuple[str, str, int]],
    create_finding_fn,
) -> int:
    """Evaluate all enabled MonitoringPolicies against an incoming telemetry batch with suppression."""
    created = 0
    policies = db.execute(select(MonitoringPolicy).where(MonitoringPolicy.enabled.is_(True))).scalars().all()
    if not policies:
        return 0

    # Pre-aggregate per-app active connections & unique destinations
    app_dests: dict[str, set[str]] = defaultdict(set)
    app_counts: dict[str, int] = defaultdict(int)
    for c in connections:
        nm = c.process_name or ""
        if nm in ("System Idle Process", "Kernel TIME_WAIT (Unattributed)", ""):
            continue
        app_counts[nm] += 1
        if c.remote_ip and c.remote_ip not in ("*", "0.0.0.0", "::"):
            app_dests[nm].add(c.remote_ip)

    for pol in policies:
        pol.last_evaluated_at = now
        pol.last_error = ""
        try:
            suppression = max(30, pol.suppression_seconds or 300)
            if pol.last_matched_at:
                lm = pol.last_matched_at if pol.last_matched_at.tzinfo else pol.last_matched_at.replace(tzinfo=now.tzinfo)
                if (now - lm).total_seconds() < suppression:
                    continue

            hit_title = ""
            hit_entity_type = "application"
            hit_entity_id = ""
            hit_entity_label = ""
            hit_explanation = ""
            hit_evidence: dict[str, Any] = {"policy_id": pol.id, "policy_name": pol.name, "policy_type": pol.policy_type}

            if pol.policy_type == "dest_diversity_threshold":
                thr = int(pol.target) if str(pol.target).isdigit() else 10
                for app_name, ips in app_dests.items():
                    if _app_matches(app_name, pol.app_scope) and len(ips) >= thr:
                        hit_title = f"Policy '{pol.name}': {app_name} hit {len(ips)} unique destinations"
                        hit_entity_type = "application"
                        hit_entity_id = app_name
                        hit_entity_label = app_name
                        hit_explanation = f"Application '{app_name}' contacted {len(ips)} distinct remote destinations in this batch (threshold >= {thr})."
                        hit_evidence.update({"unique_destinations": len(ips), "sample_ips": list(ips)[:8], "threshold": thr})
                        break
            elif pol.policy_type == "app_activity_threshold":
                thr = int(pol.target) if str(pol.target).isdigit() else 15
                for app_name, cnt in app_counts.items():
                    if _app_matches(app_name, pol.app_scope) and cnt >= thr:
                        hit_title = f"Policy '{pol.name}': {app_name} exceeded {thr} endpoints"
                        hit_entity_type = "application"
                        hit_entity_id = app_name
                        hit_entity_label = app_name
                        hit_explanation = f"Application '{app_name}' had {cnt} concurrent endpoints (threshold >= {thr})."
                        hit_evidence.update({"active_endpoints": cnt, "threshold": thr})
                        break
            elif pol.policy_type == "new_destination":
                for ip, app_name, port in new_public_dests:
                    if _app_matches(app_name, pol.app_scope) and _dest_matches(ip, pol.dest_scope):
                        if app_name not in ("System Idle Process", "Kernel TIME_WAIT (Unattributed)", ""):
                            hit_title = f"Policy '{pol.name}': newly observed IP {ip}"
                            hit_entity_type = "destination"
                            hit_entity_id = ip
                            hit_entity_label = ip
                            hit_explanation = f"'{app_name}' contacted first-seen public IP {ip}:{port}."
                            hit_evidence.update({"application": app_name, "remote_ip": ip, "port": port})
                            break
            else:
                for c in connections:
                    reason = _match_connection(
                        pol, c.process_name or "", c.remote_ip or "",
                        c.remote_port or 0, c.local_port or 0, bool(c.is_listener),
                    )
                    if reason:
                        hit_title = f"Policy '{pol.name}': matched {c.process_name}"
                        hit_entity_type = "destination" if pol.policy_type in ("watchlist_ip", "expected_destination") and c.remote_ip else "application"
                        hit_entity_id = c.remote_ip if hit_entity_type == "destination" else c.process_name
                        hit_entity_label = hit_entity_id
                        hit_explanation = reason
                        hit_evidence.update({"application": c.process_name, "pid": c.pid, "remote_ip": c.remote_ip, "port": c.remote_port or c.local_port, "protocol": c.protocol, "state": c.state})
                        break

            if hit_title:
                pol.match_count = (pol.match_count or 0) + 1
                pol.last_matched_at = now
                dk = f"policy:{pol.id}:{hit_entity_label}:{now.strftime('%Y%m%d%H')}"
                if create_finding_fn(
                    db, dk, f"POLICY-{pol.id[:8]}",
                    hit_title, pol.severity or "medium", "high",
                    hit_entity_type, hit_entity_id, hit_entity_label,
                    hit_explanation, hit_evidence,
                    [
                        "Inspect owning application details and executable path.",
                        "Verify whether this observation matches expected host behavior.",
                        "Open an Investigation case directly from this finding if unexplained.",
                    ],
                    "Observation-only policy match. NetSpectre does not block traffic or prove malicious intent.",
                    now,
                ):
                    created += 1
        except Exception as exc:
            pol.last_error = str(exc)[:300]

    return created
