from datetime import timedelta
import hashlib
import os
from typing import Any

from sqlalchemy import func, select, or_
from sqlalchemy.orm import Session

from app.core.security import classify_ip, utcnow
from app.models import (
    Agent,
    AlertRecord,
    AlertRule,
    Application,
    ConnectionEvent,
    ConnectionRecord,
    DestinationIntel,
    HistoricalSnapshot,
    MonitoringPolicy,
    MonitoringSession,
    NetworkInterface,
    ProcessInstance,
    SecurityFinding,
    TrafficSample,
)
from app.schemas import TelemetryBatch
from app.services.policy_engine import evaluate_policies_live


def _app_identity_key(name: str, exe_path: str) -> str:
    if exe_path:
        return f"exe:{exe_path.lower()}"
    return f"name:{(name or 'unknown').lower()}"


def _display_app_name(name: str, exe_path: str) -> str:
    if name:
        return name
    if exe_path:
        return os.path.basename(exe_path)
    return "Unknown Process"


def _conn_key(c) -> str:
    return f"{c.protocol}|{c.local_ip}:{c.local_port}|{c.remote_ip}:{c.remote_port}|{c.pid}"


def get_or_create_active_session(db: Session, agent_id: str) -> MonitoringSession:
    sess = db.execute(
        select(MonitoringSession)
        .where(MonitoringSession.agent_id == agent_id, MonitoringSession.status == "active")
        .order_by(MonitoringSession.started_at.desc())
    ).scalars().first()
    if sess:
        return sess
    sess = MonitoringSession(
        agent_id=agent_id,
        label=f"Live Session {utcnow().strftime('%Y-%m-%d %H:%M UTC')}",
        status="active",
        provenance="live",
        started_at=utcnow(),
    )
    db.add(sess)
    db.flush()
    return sess


def ingest_batch(db: Session, agent: Agent, batch: TelemetryBatch) -> dict[str, Any]:
    now = batch.collected_at or utcnow()
    if now.tzinfo is None:
        now = now.replace(tzinfo=utcnow().tzinfo)

    session = get_or_create_active_session(db, agent.id)
    agent.status = "online"
    agent.last_heartbeat_at = utcnow()
    agent.last_sequence = batch.sequence
    agent.agent_version = batch.agent_version or agent.agent_version
    if batch.capabilities:
        agent.capabilities_json = batch.capabilities

    # Track apps seen in this batch
    app_cache: dict[str, Application] = {
        a.identity_key: a
        for a in db.execute(select(Application).where(Application.agent_id == agent.id)).scalars().all()
    }
    process_keys = [p.instance_key for p in batch.processes]
    proc_cache: dict[str, ProcessInstance] = {
        p.instance_key: p
        for p in db.execute(select(ProcessInstance).where(ProcessInstance.agent_id == agent.id, or_(ProcessInstance.is_active.is_(True), ProcessInstance.instance_key.in_(process_keys)))).scalars().all()
    }

    seen_proc_keys: set[str] = set()
    new_apps: list[Application] = []
    new_events: list[dict[str, Any]] = []

    def ensure_app(name: str, exe_path: str) -> Application:
        ident = _app_identity_key(name, exe_path)
        app = app_cache.get(ident)
        if not app:
            app = Application(
                agent_id=agent.id,
                identity_key=ident,
                name=_display_app_name(name, exe_path),
                exe_path=exe_path or "",
                first_seen_at=now,
                last_seen_at=now,
                provenance="live",
            )
            db.add(app)
            db.flush()
            app_cache[ident] = app
            new_apps.append(app)
        else:
            app.last_seen_at = now
            if exe_path and not app.exe_path:
                app.exe_path = exe_path
        return app

    for p in batch.processes:
        app = ensure_app(p.name, p.exe_path)
        seen_proc_keys.add(p.instance_key)
        pi = proc_cache.get(p.instance_key)
        if not pi:
            pi = ProcessInstance(
                agent_id=agent.id,
                application_id=app.id,
                instance_key=p.instance_key,
                pid=p.pid,
                ppid=p.ppid,
                name=_display_app_name(p.name, p.exe_path),
                exe_path=p.exe_path or "",
                identity_valid=p.identity_valid,
                is_active=True,
                started_at=p.start_time,
                first_seen_at=now,
                last_seen_at=now,
            )
            db.add(pi)
            proc_cache[p.instance_key] = pi
            db.add(ConnectionEvent(
                agent_id=agent.id,
                session_id=session.id,
                event_type="process.observed",
                application_name=pi.name,
                pid=p.pid,
                provenance="live",
                occurred_at=now,
            ))
        else:
            pi.is_active = True
            pi.last_seen_at = now
            pi.exited_at = None

    for key, pi in proc_cache.items():
        if pi.is_active and key not in seen_proc_keys and batch.processes:
            pi.is_active = False
            pi.exited_at = now
            db.add(ConnectionEvent(
                agent_id=agent.id,
                session_id=session.id,
                event_type="process.exited",
                application_name=pi.name,
                pid=pi.pid,
                provenance="live",
                occurred_at=now,
            ))

    # Connections lifecycle diffing
    connection_keys = [_conn_key(c) for c in batch.connections]
    existing_conns: dict[str, ConnectionRecord] = {
        c.conn_key: c
        for c in db.execute(select(ConnectionRecord).where(ConnectionRecord.agent_id == agent.id, or_(ConnectionRecord.is_active.is_(True), ConnectionRecord.conn_key.in_(connection_keys)))).scalars().all()
    }
    existing_dests: dict[str, DestinationIntel] = {
        d.ip: d for d in db.execute(select(DestinationIntel).where(DestinationIntel.ip.in_({c.remote_ip for c in batch.connections if c.remote_ip and c.remote_ip not in ('*', '0.0.0.0', '::')}))).scalars().all()
    }
    new_public_dests: list[tuple[str, str, int]] = []  # (ip, app_name, port)
    seen_conn_keys: set[str] = set()
    app_conn_counts: dict[str, int] = {}
    app_dest_sets: dict[str, set[str]] = {}
    observed_count = 0
    closed_count = 0

    for c in batch.connections:
        ck = _conn_key(c)
        seen_conn_keys.add(ck)
        app = ensure_app(c.process_name, c.exe_path)
        app_conn_counts[app.id] = app_conn_counts.get(app.id, 0) + 1
        app.total_observations = (app.total_observations or 0) + 1

        if c.remote_ip and c.remote_ip not in ("*", "0.0.0.0", "::"):
            app_dest_sets.setdefault(app.id, set()).add(c.remote_ip)
            if c.remote_ip not in existing_dests:
                info = classify_ip(c.remote_ip)
                di = DestinationIntel(
                    ip=c.remote_ip,
                    ip_version=info["ip_version"],
                    classification=info["classification"],
                    is_public=info["is_public"],
                    reputation_status="unavailable" if info["is_public"] else "not_applicable",
                    sources_json=["local-ip-classifier"],
                    limitations=(
                        "External intelligence providers disabled by default. Configure in Settings -> Intelligence."
                        if info["is_public"]
                        else f"Address classified locally as {info['classification']}; geolocation is not applicable."
                    ),
                    first_seen_at=now,
                    last_seen_at=now,
                )
                db.add(di)
                existing_dests[c.remote_ip] = di
                if info["is_public"]:
                    new_public_dests.append((c.remote_ip, app.name, c.remote_port))
            else:
                existing_dests[c.remote_ip].last_seen_at = now

        rec = existing_conns.get(ck)
        if not rec:
            rec = ConnectionRecord(
                agent_id=agent.id,
                session_id=session.id,
                application_id=app.id,
                conn_key=ck,
                protocol=c.protocol,
                local_ip=c.local_ip,
                local_port=c.local_port,
                remote_ip=c.remote_ip,
                remote_port=c.remote_port,
                state=c.state,
                pid=c.pid,
                process_instance_key=c.process_instance_key,
                process_name=app.name,
                is_listener=c.is_listener,
                is_active=True,
                observation_method=c.observation_method or "polling",
                provenance="live",
                observation_count=1,
                first_seen_at=now,
                last_seen_at=now,
            )
            db.add(rec)
            existing_conns[ck] = rec
            observed_count += 1
            ev = ConnectionEvent(
                agent_id=agent.id,
                session_id=session.id,
                event_type="connection.observed",
                conn_key=ck,
                application_name=app.name,
                protocol=c.protocol,
                local_endpoint=f"{c.local_ip}:{c.local_port}",
                remote_endpoint=f"{c.remote_ip}:{c.remote_port}",
                state=c.state,
                pid=c.pid,
                provenance="live",
                occurred_at=now,
            )
            db.add(ev)
            new_events.append({
                "event_type": "connection.observed",
                "app": app.name,
                "protocol": c.protocol,
                "remote": f"{c.remote_ip}:{c.remote_port}",
                "state": c.state,
            })
        else:
            state_changed = rec.state != c.state or not rec.is_active
            rec.state = c.state
            rec.is_active = True
            rec.closed_at = None
            rec.last_seen_at = now
            rec.observation_count = (rec.observation_count or 0) + 1
            rec.session_id = session.id
            if state_changed:
                db.add(ConnectionEvent(
                    agent_id=agent.id,
                    session_id=session.id,
                    event_type="connection.updated",
                    conn_key=ck,
                    application_name=app.name,
                    protocol=c.protocol,
                    local_endpoint=f"{c.local_ip}:{c.local_port}",
                    remote_endpoint=f"{c.remote_ip}:{c.remote_port}",
                    state=c.state,
                    pid=c.pid,
                    provenance="live",
                    occurred_at=now,
                ))

    for ck, rec in existing_conns.items():
        if rec.is_active and ck not in seen_conn_keys:
            rec.is_active = False
            rec.closed_at = now
            closed_count += 1
            db.add(ConnectionEvent(
                agent_id=agent.id,
                session_id=session.id,
                event_type="connection.closed",
                conn_key=ck,
                application_name=rec.process_name,
                protocol=rec.protocol,
                local_endpoint=f"{rec.local_ip}:{rec.local_port}",
                remote_endpoint=f"{rec.remote_ip}:{rec.remote_port}",
                state="CLOSED",
                pid=rec.pid,
                provenance="live",
                occurred_at=now,
            ))

    for app in app_cache.values():
        app.active_connections = app_conn_counts.get(app.id, 0)
        if app.id in app_dest_sets:
            app.unique_destinations = max(app.unique_destinations or 0, len(app_dest_sets[app.id]))

    # Interfaces & real bandwidth delta rate calculations (handles counter resets!)
    existing_ifs: dict[int, NetworkInterface] = {
        i.if_index: i
        for i in db.execute(select(NetworkInterface).where(NetworkInterface.agent_id == agent.id)).scalars().all()
    }
    total_rx_bps = 0.0
    total_tx_bps = 0.0

    for inf in batch.interfaces:
        rec = existing_ifs.get(inf.index)
        rx_rate = 0.0
        tx_rate = 0.0
        reset = False
        if rec and rec.counters_valid and inf.counters_valid:
            previous = rec.updated_at if rec.updated_at.tzinfo else rec.updated_at.replace(tzinfo=utcnow().tzinfo)
            elapsed = (now - previous).total_seconds()
            if elapsed >= 0.4:
                if inf.rx_bytes >= rec.last_rx_bytes:
                    rx_rate = ((inf.rx_bytes - rec.last_rx_bytes) * 8.0) / elapsed
                else:
                    reset = True
                if inf.tx_bytes >= rec.last_tx_bytes:
                    tx_rate = ((inf.tx_bytes - rec.last_tx_bytes) * 8.0) / elapsed
                else:
                    reset = True

        if not rec:
            rec = NetworkInterface(
                agent_id=agent.id,
                if_index=inf.index,
                name=inf.name,
                description=inf.description,
                interface_type=inf.interface_type,
                status=inf.status,
                mac=inf.mac,
                ips_json=inf.ips,
                mtu=inf.mtu,
                link_speed_bps=inf.link_speed_bps,
                last_rx_bytes=inf.rx_bytes,
                last_tx_bytes=inf.tx_bytes,
                last_rx_rate_bps=rx_rate,
                last_tx_rate_bps=tx_rate,
                rx_packets=inf.rx_packets,
                tx_packets=inf.tx_packets,
                rx_errors=inf.rx_errors,
                tx_errors=inf.tx_errors,
                counters_valid=inf.counters_valid,
                updated_at=now,
            )
            db.add(rec)
        else:
            rec.name = inf.name
            rec.description = inf.description
            rec.interface_type = inf.interface_type
            rec.status = inf.status
            rec.mac = inf.mac
            rec.ips_json = inf.ips
            rec.mtu = inf.mtu
            rec.link_speed_bps = inf.link_speed_bps
            rec.last_rx_bytes = inf.rx_bytes
            rec.last_tx_bytes = inf.tx_bytes
            rec.last_rx_rate_bps = rx_rate
            rec.last_tx_rate_bps = tx_rate
            rec.rx_packets = inf.rx_packets
            rec.tx_packets = inf.tx_packets
            rec.rx_errors = inf.rx_errors
            rec.tx_errors = inf.tx_errors
            rec.counters_valid = inf.counters_valid
            rec.updated_at = now

        # Avoid double-counting loopback in aggregate host rate
        if inf.interface_type != "loopback" and inf.status == "up":
            total_rx_bps += rx_rate
            total_tx_bps += tx_rate

        db.add(TrafficSample(
            agent_id=agent.id,
            session_id=session.id,
            if_index=inf.index,
            if_name=inf.name,
            rx_bytes_total=inf.rx_bytes,
            tx_bytes_total=inf.tx_bytes,
            rx_rate_bps=rx_rate,
            tx_rate_bps=tx_rate,
            counter_reset=reset,
            provenance="live",
            sampled_at=now,
        ))

    # Persist snapshot for Network Time Machine (every batch capped lightly)
    active_conn_count = len(seen_conn_keys)
    active_apps = sum(1 for a in app_cache.values() if (a.active_connections or 0) > 0)
    db.add(HistoricalSnapshot(
        agent_id=agent.id,
        session_id=session.id,
        sequence=batch.sequence,
        app_count=active_apps,
        active_connections=active_conn_count,
        rx_rate_bps=total_rx_bps,
        tx_rate_bps=total_tx_bps,
        provenance="live",
        captured_at=now,
        summary_json={
            "observed": observed_count,
            "closed": closed_count,
            "top_apps": sorted(
                [{"name": a.name, "connections": a.active_connections} for a in app_cache.values() if a.active_connections > 0],
                key=lambda x: x["connections"],
                reverse=True,
            )[:12],
            "sample_connections": [
                {
                    "app": c.process_name,
                    "protocol": c.protocol,
                    "remote_ip": c.remote_ip,
                    "remote_port": c.remote_port,
                    "local_port": c.local_port,
                    "state": c.state,
                }
                for c in batch.connections[:60]
                if c.remote_ip not in ("*", "0.0.0.0", "::")
            ],
        },
    ))

    session.snapshot_count = (session.snapshot_count or 0) + 1
    session.event_count = (session.event_count or 0) + observed_count + closed_count

    # Explainable detection engine & user alert rules (never fabricates threats)
    findings_created = _evaluate_signals(db, now, new_apps, new_public_dests, batch.connections, total_rx_bps, total_tx_bps)

    db.commit()
    return {
        "session_id": session.id,
        "sequence": batch.sequence,
        "apps_active": active_apps,
        "connections_active": active_conn_count,
        "observed": observed_count,
        "closed": closed_count,
        "rx_rate_bps": total_rx_bps,
        "tx_rate_bps": total_tx_bps,
        "findings_created": findings_created,
        "events_preview": new_events[:10],
    }


def _create_finding_once(
    db: Session,
    dedup_key: str,
    rule_id: str,
    title: str,
    severity: str,
    confidence: str,
    entity_type: str,
    entity_id: str,
    entity_label: str,
    explanation: str,
    evidence: dict[str, Any],
    steps: list[str],
    limitations: str,
    now,
) -> bool:
    existing = db.execute(select(SecurityFinding).where(SecurityFinding.dedup_key == dedup_key)).scalar_one_or_none()
    if existing:
        existing.last_seen_at = now
        return False
    db.add(SecurityFinding(
        rule_id=rule_id,
        title=title,
        severity=severity,
        confidence=confidence,
        status="open",
        entity_type=entity_type,
        entity_id=entity_id,
        entity_label=entity_label,
        explanation=explanation,
        evidence_json=evidence,
        sources_json=["netspectre-detection-engine", "socket-polling"],
        recommended_steps_json=steps,
        limitations=limitations,
        provenance="live",
        dedup_key=dedup_key,
        first_seen_at=now,
        last_seen_at=now,
    ))
    return True


def _evaluate_signals(
    db: Session,
    now,
    new_apps: list[Application],
    new_public_dests: list[tuple[str, str, int]],
    connections: list,
    rx_bps: float,
    tx_bps: float,
) -> int:
    created = 0
    # 1. Evaluate all enabled observation-only MonitoringPolicies with suppression & deduplication
    created += evaluate_policies_live(db, now, connections, new_public_dests, _create_finding_once)

    # 2. First-seen public destination signal (informational, NOT malicious; skip unattributed kernel TIME_WAIT)
    for ip, app_name, port in new_public_dests[:5]:
        if app_name in ("System Idle Process", "Kernel TIME_WAIT (Unattributed)", ""):
            continue
        if port not in (80, 443, 53, 123, 0):
            dk = f"first-seen-nonstd:{app_name}:{ip}:{port}"
            if _create_finding_once(
                db, dk, "SIGNAL-NONSTD-PORT",
                f"First-seen public destination on port {port}",
                "informational", "medium", "connection", f"{ip}:{port}", f"{app_name} -> {ip}:{port}",
                f"Application '{app_name}' was observed contacting public IP {ip} on non-standard port {port}. This is an informational observation, not proof of malicious activity.",
                {"application": app_name, "remote_ip": ip, "remote_port": port, "classification": "public"},
                ["Confirm the application normally uses this port (e.g., QUIC, SSH, telemetry, game server, VPN).", "Review destination intelligence in Atlas or Intelligence Explorer."],
                "Derived from socket polling; reverse DNS and threat reputation are unavailable unless external intel is enabled.",
                now,
            ):
                created += 1

    # 3. Evaluate user-configured alert rules with cooldown deduplication
    rules = db.execute(select(AlertRule).where(AlertRule.enabled.is_(True))).scalars().all()
    for rule in rules:
        if rule.last_triggered_at and (now - (rule.last_triggered_at if rule.last_triggered_at.tzinfo else rule.last_triggered_at.replace(tzinfo=utcnow().tzinfo))).total_seconds() < rule.cooldown_seconds:
            continue
        fired_title = ""
        fired_reason = ""
        entity = ""
        cond = rule.condition_json or {}
        if rule.rule_type == "port_match" and cond.get("port"):
            target_port = int(cond["port"])
            matches = [c for c in connections if c.remote_port == target_port or c.local_port == target_port]
            if matches:
                m = matches[0]
                fired_title = f"Rule '{rule.name}': port {target_port} observed"
                fired_reason = f"{m.process_name} (PID {m.pid}) observed on port {target_port} ({m.local_ip}:{m.local_port} -> {m.remote_ip}:{m.remote_port})."
                entity = f"{m.process_name}:{target_port}"
        elif rule.rule_type == "app_match" and cond.get("app_name"):
            needle = str(cond["app_name"]).lower()
            matches = [c for c in connections if needle in (c.process_name or "").lower()]
            if matches:
                m = matches[0]
                fired_title = f"Rule '{rule.name}': {m.process_name} active"
                fired_reason = f"Monitored application '{m.process_name}' has {len(matches)} active endpoints."
                entity = m.process_name
        elif rule.rule_type == "new_destination" and new_public_dests:
            ip, app_name, port = new_public_dests[0]
            fired_title = f"Rule '{rule.name}': new public destination {ip}"
            fired_reason = f"First-seen public IP {ip}:{port} contacted by {app_name}."
            entity = ip
        elif rule.rule_type == "new_app" and new_apps:
            a = new_apps[0]
            fired_title = f"Rule '{rule.name}': new application {a.name}"
            fired_reason = f"First-seen application '{a.name}' observed communicating on host."
            entity = a.name
        elif rule.rule_type == "bandwidth_threshold" and cond.get("threshold_mbps"):
            thr_bps = float(cond["threshold_mbps"]) * 1_000_000.0
            if max(rx_bps, tx_bps) >= thr_bps:
                fired_title = f"Rule '{rule.name}': interface throughput threshold exceeded"
                fired_reason = f"Measured interface rate rx={rx_bps/1e6:.2f} Mbps, tx={tx_bps/1e6:.2f} Mbps (threshold {cond['threshold_mbps']} Mbps)."
                entity = "host-interfaces"

        if fired_title:
            rule.last_triggered_at = now
            db.add(AlertRecord(
                rule_id=rule.id,
                severity=rule.severity,
                title=fired_title,
                reason=fired_reason,
                entity_label=entity,
                provenance="live",
                created_at=now,
            ))

    return created
