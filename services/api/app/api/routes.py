import csv
import io
import json
from datetime import timedelta
from typing import Any

import httpx
from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, PlainTextResponse, JSONResponse, StreamingResponse
from sqlalchemy import delete, desc, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal, get_db
from app.services.capture_analytics import compare_captures, compute_capture_analytics
from app.services.geoip import enrich_single_ip, provider_status as geoip_provider_status
from app.services.policy_engine import SUPPORTED_POLICY_TYPES, test_policy_against_history
from app.core.security import (
    classify_ip,
    generate_agent_token,
    generate_enrollment_code,
    hash_token,
    utcnow,
    verify_token,
)
from app.models import (
    AIConversation,
    Agent,
    AlertRecord,
    AlertRule,
    Application,
    AuditLog,
    CaptureImport,
    ConnectionEvent,
    ConnectionRecord,
    DestinationIntel,
    Device,
    EnrollmentCode,
    HistoricalSnapshot,
    Investigation,
    MonitoringPolicy,
    MonitoringSession,
    NetworkInterface,
    ProcessInstance,
    SecurityFinding,
    TrafficSample,
    UserPreference,
)
from app.schemas import (
    AIQueryRequest,
    AgentControlRequest,
    AlertRuleCreate,
    CreateEnrollmentRequest,
    EnrollRequest,
    FindingUpdateRequest,
    HeartbeatRequest,
    InvestigationCreate,
    InvestigationUpdate,
    PolicyCreate,
    PreferenceUpdate,
    TelemetryBatch,
)
from app.services.ai_analyst import (
    check_ollama_status,
    get_ai_config,
    get_ollama_health,
    load_or_unload_model,
    run_ai_benchmark,
    run_ai_query,
    stream_ai_answer,
)
from app.services.story_compare import build_network_story, compare_applications
from app.services.capture_parser import parse_capture
from app.services.fingerprints import compute_fingerprint
from app.services.hub import hub
from app.services.ingestion import ingest_batch

router = APIRouter(prefix="/api/v1")


def _auth_agent(db: Session, authorization: str | None, x_agent_id: str | None) -> Agent:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer agent token")
    raw_token = authorization.removeprefix("Bearer ").strip()
    if x_agent_id:
        agent = db.execute(select(Agent).where(Agent.id == x_agent_id)).scalar_one_or_none()
        if not agent or agent.status == "revoked" or not verify_token(raw_token, agent.token_hash):
            raise HTTPException(status_code=401, detail="Invalid agent credentials")
        return agent
    token_h = hash_token(raw_token)
    agent = db.execute(select(Agent).where(Agent.token_hash == token_h)).scalar_one_or_none()
    if not agent or agent.status == "revoked":
        raise HTTPException(status_code=401, detail="Invalid agent credentials")
    return agent


def _agent_live_status(agent: Agent) -> str:
    if agent.status == "revoked":
        return "revoked"
    if not agent.last_heartbeat_at:
        return "offline"
    lh = agent.last_heartbeat_at
    if lh.tzinfo is None:
        lh = lh.replace(tzinfo=utcnow().tzinfo)
    age = (utcnow() - lh).total_seconds()
    if age > 25:
        return "offline"
    if agent.desired_state == "paused":
        return "paused"
    if age > 10:
        return "delayed"
    return "online"


def _audit(db: Session, action: str, detail: dict[str, Any]) -> None:
    db.add(AuditLog(action=action, actor="local-user", detail_json=detail))


# ─── Health ───────────────────────────────────────────────────────────────────

@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(select(func.count(Agent.id)))
    return {
        "status": "ok",
        "service": "netspectre-api",
        "version": "1.0.0",
        "ws_clients": hub.client_count,
        "external_intel_enabled": settings.netspectre_enable_external_intel,
        "server_time": utcnow().isoformat(),
    }


# ─── Agents & Enrollment ──────────────────────────────────────────────────────

@router.post("/agents/enrollment-codes")
def create_enrollment_code(body: CreateEnrollmentRequest, db: Session = Depends(get_db)):
    raw = generate_enrollment_code()
    ec = EnrollmentCode(
        code_hash=hash_token(raw),
        label=body.label,
        expires_at=utcnow() + timedelta(hours=24),
    )
    db.add(ec)
    _audit(db, "enrollment_code.created", {"label": body.label})
    db.commit()
    return {
        "enrollment_code": raw,
        "label": body.label,
        "expires_at": ec.expires_at.isoformat(),
        "server_url": settings.netspectre_public_url.rstrip("/"),
        "command_windows": f'.\\scripts\\start-agent.ps1 -Server {settings.netspectre_public_url.rstrip("/")} -EnrollCode {raw} -ConfigPath "$env:APPDATA\\NetSpectre\\render-agent.json"',
        "command_windows_restart": f'.\\scripts\\start-agent.ps1 -Server {settings.netspectre_public_url.rstrip("/")} -ConfigPath "$env:APPDATA\\NetSpectre\\render-agent.json"',
        "command_linux": f"./agent/bin/netspectre-agent-linux --server {settings.netspectre_public_url.rstrip('/')} --enroll-code {raw}",
    }


@router.post("/agents/enroll")
async def enroll_agent(body: EnrollRequest, db: Session = Depends(get_db)):
    ch = hash_token(body.enrollment_code.strip())
    ec = db.execute(select(EnrollmentCode).where(EnrollmentCode.code_hash == ch)).scalar_one_or_none()
    if not ec or ec.used:
        raise HTTPException(status_code=403, detail="Invalid or already used enrollment code")
    exp = ec.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=utcnow().tzinfo)
    if exp < utcnow():
        raise HTTPException(status_code=403, detail="Enrollment code has expired")

    device = Device(
        hostname=body.hostname,
        platform=body.platform,
        arch=body.arch,
        os_version=body.os_version,
        last_seen_at=utcnow(),
    )
    db.add(device)
    db.flush()

    raw_token = generate_agent_token()
    agent = Agent(
        device_id=device.id,
        name=body.name or f"{body.hostname} ({body.platform})",
        token_hash=hash_token(raw_token),
        agent_version=body.agent_version,
        status="online",
        desired_state="active",
        capabilities_json=body.capabilities,
        last_heartbeat_at=utcnow(),
    )
    db.add(agent)
    ec.used = True
    _audit(db, "agent.enrolled", {"agent_name": agent.name, "platform": body.platform, "hostname": body.hostname})
    db.commit()

    await hub.emit("agent.connected", {"agent_id": agent.id, "name": agent.name, "platform": body.platform}, agent_id=agent.id)
    return {"agent_id": agent.id, "device_id": device.id, "agent_token": raw_token}


@router.post("/agents/{agent_id}/heartbeat")
def agent_heartbeat(
    agent_id: str,
    body: HeartbeatRequest,
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None),
    x_agent_id: str | None = Header(default=None),
):
    agent = _auth_agent(db, authorization, x_agent_id or agent_id)
    if agent.id != agent_id:
        raise HTTPException(status_code=403, detail="Agent ID mismatch")
    agent.last_heartbeat_at = utcnow()
    agent.backlog_size = body.backlog_size
    agent.last_error = body.last_error or ""
    agent.agent_version = body.agent_version or agent.agent_version
    if body.capabilities:
        agent.capabilities_json = body.capabilities
    agent.status = "paused" if body.status == "paused" or agent.desired_state == "paused" else "online"
    db.commit()
    return {
        "ok": True,
        "desired_state": agent.desired_state,
        "sampling_interval_ms": agent.sampling_interval_ms,
        "server_time": utcnow().isoformat(),
    }


@router.get("/agents")
def list_agents(db: Session = Depends(get_db)):
    agents = db.execute(select(Agent).order_by(desc(Agent.enrolled_at))).scalars().all()
    devices = {d.id: d for d in db.execute(select(Device)).scalars().all()}
    out = []
    for a in agents:
        d = devices.get(a.device_id)
        out.append({
            "id": a.id,
            "name": a.name,
            "device_id": a.device_id,
            "hostname": d.hostname if d else "",
            "platform": d.platform if d else "",
            "arch": d.arch if d else "",
            "os_version": d.os_version if d else "",
            "agent_version": a.agent_version,
            "status": _agent_live_status(a),
            "desired_state": a.desired_state,
            "sampling_interval_ms": a.sampling_interval_ms,
            "last_sequence": a.last_sequence,
            "backlog_size": a.backlog_size,
            "last_error": a.last_error,
            "capabilities": a.capabilities_json,
            "enrolled_at": a.enrolled_at.isoformat(),
            "last_heartbeat_at": a.last_heartbeat_at.isoformat() if a.last_heartbeat_at else None,
        })
    return {"agents": out}


@router.patch("/agents/{agent_id}/control")
async def control_agent(agent_id: str, body: AgentControlRequest, db: Session = Depends(get_db)):
    agent = db.execute(select(Agent).where(Agent.id == agent_id)).scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    if body.desired_state in ("active", "paused", "stop"):
        agent.desired_state = body.desired_state
        if body.desired_state == "paused":
            agent.status = "paused"
    if body.sampling_interval_ms and 1000 <= body.sampling_interval_ms <= 60000:
        agent.sampling_interval_ms = body.sampling_interval_ms
    _audit(db, "agent.control", {"agent_id": agent.id, "desired_state": agent.desired_state, "interval_ms": agent.sampling_interval_ms})
    db.commit()
    await hub.emit("agent.capabilities_updated", {"agent_id": agent.id, "desired_state": agent.desired_state}, agent_id=agent.id)
    return {"ok": True, "desired_state": agent.desired_state, "sampling_interval_ms": agent.sampling_interval_ms}


@router.delete("/agents/{agent_id}")
def delete_agent(agent_id: str, db: Session = Depends(get_db)):
    agent = db.execute(select(Agent).where(Agent.id == agent_id)).scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    _audit(db, "agent.deleted", {"agent_id": agent.id, "name": agent.name})
    db.delete(agent)
    db.commit()
    return {"ok": True}


# ─── Ingestion ────────────────────────────────────────────────────────────────

@router.post("/ingest/batch")
async def ingest_telemetry_batch(
    batch: TelemetryBatch,
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None),
    x_agent_id: str | None = Header(default=None),
):
    from starlette.concurrency import run_in_threadpool

    def _do_ingest():
        agent = _auth_agent(db, authorization, x_agent_id or batch.agent_id)
        if agent.desired_state == "paused":
            return agent.id, {"ok": True, "ignored": "paused"}, True
        return agent.id, ingest_batch(db, agent, batch), False

    agent_id, summary, paused = await run_in_threadpool(_do_ingest)
    if paused:
        return summary
    await hub.emit("traffic.sampled", summary, agent_id=agent_id, provenance="live")
    return {"ok": True, **summary}


# ─── Overview & Topology ──────────────────────────────────────────────────────

@router.get("/overview")
def get_overview(db: Session = Depends(get_db)):
    agents = db.execute(select(Agent)).scalars().all()
    online_agents = [a for a in agents if _agent_live_status(a) in ("online", "delayed")]
    kernel_names = ("System Idle Process", "Kernel TIME_WAIT (Unattributed)")
    active_apps = db.execute(
        select(func.count(Application.id)).where(Application.active_connections > 0, Application.name.notin_(kernel_names))
    ).scalar() or 0
    total_apps = db.execute(select(func.count(Application.id)).where(Application.name.notin_(kernel_names))).scalar() or 0
    active_conns = db.execute(
        select(func.count(ConnectionRecord.id)).where(ConnectionRecord.is_active.is_(True), ConnectionRecord.pid > 0)
    ).scalar() or 0
    kernel_tw_conns = db.execute(
        select(func.count(ConnectionRecord.id)).where(ConnectionRecord.is_active.is_(True), ConnectionRecord.pid == 0)
    ).scalar() or 0
    total_conns = db.execute(select(func.count(ConnectionRecord.id))).scalar() or 0
    public_dests = db.execute(select(func.count(DestinationIntel.ip)).where(DestinationIntel.is_public.is_(True))).scalar() or 0
    open_findings = db.execute(select(func.count(SecurityFinding.id)).where(SecurityFinding.status == "open")).scalar() or 0
    unread_alerts = db.execute(select(func.count(AlertRecord.id)).where(AlertRecord.read.is_(False))).scalar() or 0

    ifaces = db.execute(select(NetworkInterface).where(NetworkInterface.status == "up")).scalars().all()
    rx_rate = sum(i.last_rx_rate_bps for i in ifaces if i.interface_type != "loopback")
    tx_rate = sum(i.last_tx_rate_bps for i in ifaces if i.interface_type != "loopback")
    rx_total = sum(i.last_rx_bytes for i in ifaces if i.interface_type != "loopback")
    tx_total = sum(i.last_tx_bytes for i in ifaces if i.interface_type != "loopback")

    top_apps = db.execute(
        select(Application)
        .where(Application.name.notin_(kernel_names))
        .order_by(desc(Application.active_connections), desc(Application.unique_destinations))
        .limit(8)
    ).scalars().all()
    recent_findings = db.execute(
        select(SecurityFinding).order_by(desc(SecurityFinding.last_seen_at)).limit(6)
    ).scalars().all()
    recent_events = db.execute(
        select(ConnectionEvent).order_by(desc(ConnectionEvent.occurred_at)).limit(15)
    ).scalars().all()
    sessions = db.execute(
        select(MonitoringSession).order_by(desc(MonitoringSession.started_at)).limit(5)
    ).scalars().all()

    from app.services.cloud_monitor import evaluate_cloud_health
    cloud_health = evaluate_cloud_health(db, ws_clients=len(hub._clients))

    primary_status = "offline"
    if online_agents:
        primary_status = _agent_live_status(online_agents[0])
    elif any(_agent_live_status(a) == "paused" for a in agents):
        primary_status = "paused"
    else:
        # Cloud-native default: reflect authoritative cloud health (never falsely offline!)
        primary_status = "online" if cloud_health["status"] == "live" else cloud_health["status"]

    return {
        "provenance": "live" if (online_agents or cloud_health["status"] == "live") else ("historical" if total_conns > 0 else "unavailable"),
        "agent_status": primary_status,
        "cloud_status": cloud_health["status"],
        "cloud_health": cloud_health,
        "agent_count": len(agents),
        "online_agents": len(online_agents),
        "metrics": {
            "active_applications": active_apps,
            "total_applications": total_apps,
            "active_connections": active_conns,
            "kernel_time_wait_connections": kernel_tw_conns,
            "total_connections": total_conns,
            "unique_public_destinations": public_dests,
            "open_findings": open_findings,
            "unread_alerts": unread_alerts,
            "download_bps": rx_rate,
            "upload_bps": tx_rate,
            "rx_bytes_total": rx_total,
            "tx_bytes_total": tx_total,
            "per_app_bandwidth_available": False,
        },
        "top_apps": [
            {
                "id": a.id,
                "name": a.name,
                "active_connections": a.active_connections,
                "unique_destinations": a.unique_destinations,
                "exe_path": a.exe_path,
            }
            for a in top_apps
        ],
        "recent_findings": [
            {
                "id": f.id,
                "title": f.title,
                "severity": f.severity,
                "status": f.status,
                "entity_label": f.entity_label,
                "last_seen_at": f.last_seen_at.isoformat(),
            }
            for f in recent_findings
        ],
        "recent_events": [
            {
                "id": e.id,
                "event_type": e.event_type,
                "application_name": e.application_name,
                "protocol": e.protocol,
                "remote_endpoint": e.remote_endpoint,
                "state": e.state,
                "occurred_at": e.occurred_at.isoformat(),
            }
            for e in recent_events
        ],
        "recent_sessions": [
            {
                "id": s.id,
                "label": s.label,
                "status": s.status,
                "started_at": s.started_at.isoformat(),
                "snapshot_count": s.snapshot_count,
                "event_count": s.event_count,
            }
            for s in sessions
        ],
        "server_time": utcnow().isoformat(),
    }


@router.get("/topology")
def get_topology(
    active_only: bool = True,
    app_filter: str = "",
    protocol: str = "",
    include_listeners: bool = False,
    include_kernel_timewait: bool = False,
    limit: int = Query(default=220, le=1000),
    db: Session = Depends(get_db),
):
    agents = db.execute(select(Agent)).scalars().all()
    devices = {d.id: d for d in db.execute(select(Device)).scalars().all()}
    stmt = select(ConnectionRecord)
    if active_only:
        stmt = stmt.where(ConnectionRecord.is_active.is_(True))
    if not include_kernel_timewait:
        stmt = stmt.where(ConnectionRecord.pid > 0)
    if not include_listeners:
        stmt = stmt.where(ConnectionRecord.remote_ip.notin_(["*", "0.0.0.0", "::"]))
    if protocol:
        stmt = stmt.where(ConnectionRecord.protocol == protocol)
    conns = db.execute(stmt.order_by(desc(ConnectionRecord.last_seen_at)).limit(limit)).scalars().all()

    dests = {d.ip: d for d in db.execute(select(DestinationIntel).where(DestinationIntel.ip.in_({c.remote_ip for c in conns}))).scalars().all()}
    findings_by_entity: dict[str, str] = {}
    for f in db.execute(select(SecurityFinding).where(SecurityFinding.status == "open")).scalars().all():
        findings_by_entity[f.entity_id] = f.severity

    nodes: dict[str, dict[str, Any]] = {}
    edges: dict[str, dict[str, Any]] = {}

    host_id = "host:local"
    host_label = "Local Host"
    if agents:
        d = devices.get(agents[0].device_id)
        if d:
            host_label = d.hostname
    nodes[host_id] = {
        "id": host_id,
        "type": "host",
        "label": host_label,
        "size": 24,
        "status": _agent_live_status(agents[0]) if agents else "offline",
        "meta": {"platform": devices[agents[0].device_id].platform if agents and agents[0].device_id in devices else "unknown"},
    }

    for c in conns:
        if app_filter and app_filter.lower() not in (c.process_name or "").lower():
            continue
        app_id = f"app:{c.application_id or c.process_name}"
        if app_id not in nodes:
            nodes[app_id] = {
                "id": app_id,
                "type": "application",
                "label": c.process_name or "Unknown",
                "size": 12,
                "risk": findings_by_entity.get(c.application_id or "", "none"),
                "meta": {"application_id": c.application_id, "pid": c.pid, "connections": 0},
            }
        nodes[app_id]["meta"]["connections"] = nodes[app_id]["meta"].get("connections", 0) + 1
        nodes[app_id]["size"] = min(20, 10 + nodes[app_id]["meta"]["connections"] * 0.45)

        he_id = f"{host_id}->{app_id}"
        if he_id not in edges:
            edges[he_id] = {"id": he_id, "source": host_id, "target": app_id, "type": "owns", "weight": 1, "protocol": "host"}
        else:
            edges[he_id]["weight"] += 1

        rip = c.remote_ip
        if not rip or rip in ("*", "0.0.0.0", "::"):
            continue
        dest_id = f"ip:{rip}"
        di = dests.get(rip)
        cls = di.classification if di else classify_ip(rip)["classification"]
        if dest_id not in nodes:
            nodes[dest_id] = {
                "id": dest_id,
                "type": "destination",
                "label": rip,
                "size": 9,
                "classification": cls,
                "risk": findings_by_entity.get(rip, findings_by_entity.get(f"{rip}:{c.remote_port}", "none")),
                "meta": {
                    "ip": rip,
                    "classification": cls,
                    "organization": di.organization if di else "",
                    "country_code": di.country_code if di else "",
                    "reverse_dns": di.reverse_dns if di else "",
                    "ports": [],
                    "protocols": [],
                    "connections": 0,
                },
            }
        nmeta = nodes[dest_id]["meta"]
        nmeta["connections"] += 1
        if c.remote_port not in nmeta["ports"] and len(nmeta["ports"]) < 10:
            nmeta["ports"].append(c.remote_port)
        if c.protocol not in nmeta["protocols"]:
            nmeta["protocols"].append(c.protocol)

        edge_id = f"{app_id}->{dest_id}:{c.protocol}"
        if edge_id not in edges:
            edges[edge_id] = {
                "id": edge_id,
                "source": app_id,
                "target": dest_id,
                "type": "connection",
                "protocol": c.protocol,
                "state": c.state,
                "weight": 1,
                "ports": [c.remote_port],
            }
        else:
            edges[edge_id]["weight"] += 1
            if c.remote_port not in edges[edge_id]["ports"]:
                edges[edge_id]["ports"].append(c.remote_port)

    # Cloud probe relationships are measured observations, not live OS sockets.
    # Keep them separate from socket counts and only show current enabled targets.
    probe_count = 0
    if __import__("os").getenv("RENDER") == "true" and not protocol and (not app_filter or "cloud monitor probes".find(app_filter.lower()) >= 0):
        from app.models import CloudMonitorTarget, CloudProbeResult
        from app.services.cloud_monitor import _evaluate_target_freshness, to_utc_iso
        import ipaddress
        targets = db.execute(select(CloudMonitorTarget).where(CloudMonitorTarget.enabled.is_(True))).scalars().all()
        probe_app = "app:cloud-monitor"
        now = utcnow()
        for target in targets:
            freshness = _evaluate_target_freshness(target, now)
            if active_only and not freshness["is_fresh"]:
                continue
            p = db.execute(select(CloudProbeResult).where(
                CloudProbeResult.target_id == target.id
            ).order_by(desc(CloudProbeResult.checked_at), desc(CloudProbeResult.id)).limit(1)).scalars().first()
            if not p or not p.resolved_ip:
                continue
            try:
                ip = str(ipaddress.ip_address(p.resolved_ip))
            except ValueError:
                continue
            if not ipaddress.ip_address(ip).is_global:
                continue
            if probe_app not in nodes:
                nodes[probe_app] = {"id": probe_app, "type": "application", "label": "Cloud Monitor Probes",
                                    "size": 12, "meta": {"source": "cloud_probe", "probe_observations": 0}}
                eid = f"{host_id}->{probe_app}"
                edges[eid] = {"id": eid, "source": host_id, "target": probe_app, "type": "owns", "weight": 1, "protocol": "host"}
            dest_id = f"ip:{ip}"
            if dest_id not in nodes:
                di = db.get(DestinationIntel, ip)
                nodes[dest_id] = {"id": dest_id, "type": "destination", "label": ip, "size": 9,
                                  "classification": "public", "meta": {"ip": ip, "source": "cloud_probe",
                                  "organization": di.organization if di else "", "connections": 0}}
            nodes[probe_app]["meta"]["probe_observations"] += 1
            eid = f"{probe_app}->{dest_id}:{target.id}"
            edges[eid] = {"id": eid, "source": probe_app, "target": dest_id, "type": "probe",
                          "protocol": target.target_type, "state": freshness["effective_status"], "weight": 1,
                          "source_kind": "cloud_probe", "target_name": target.name,
                          "latency_ms": p.latency_ms, "observed_at": to_utc_iso(p.checked_at)}
            probe_count += 1
    return {
        "probe_observations_represented": probe_count,
        "provenance": "live" if agents and any(_agent_live_status(a) == "online" for a in agents) else ("historical" if conns or probe_count else "unavailable"),
        "nodes": list(nodes.values()),
        "edges": list(edges.values()),
        "total_connections_represented": len(conns),
        "bandwidth_weighted": False,
        "bandwidth_note": "Socket edges show connection counts; cloud probe edges show latest endpoint checks, not persistent sockets or bytes.",
    }


# ─── Applications & Processes ─────────────────────────────────────────────────

@router.get("/applications")
def list_applications(
    q: str = "",
    active_only: bool = False,
    include_kernel_timewait: bool = False,
    db: Session = Depends(get_db),
):
    stmt = select(Application)
    if not include_kernel_timewait:
        stmt = stmt.where(Application.name.notin_(("System Idle Process", "Kernel TIME_WAIT (Unattributed)")))
    if active_only:
        stmt = stmt.where(Application.active_connections > 0)
    apps = db.execute(stmt.order_by(desc(Application.pinned), desc(Application.active_connections), desc(Application.last_seen_at))).scalars().all()
    if q:
        ql = q.lower()
        apps = [a for a in apps if ql in a.name.lower() or ql in (a.exe_path or "").lower()]
    return {
        "applications": [
            {
                "id": a.id,
                "name": a.name,
                "exe_path": a.exe_path,
                "pinned": a.pinned,
                "active_connections": a.active_connections,
                "total_observations": a.total_observations,
                "unique_destinations": a.unique_destinations,
                "first_seen_at": a.first_seen_at.isoformat(),
                "last_seen_at": a.last_seen_at.isoformat(),
                "provenance": a.provenance,
                "bandwidth_bytes": None,
                "bandwidth_status": "requires_elevation",
            }
            for a in apps
        ]
    }


@router.get("/applications/{app_id}")
def get_application(app_id: str, db: Session = Depends(get_db)):
    app = db.execute(select(Application).where(Application.id == app_id)).scalar_one_or_none()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")
    procs = db.execute(select(ProcessInstance).where(ProcessInstance.application_id == app_id).order_by(desc(ProcessInstance.last_seen_at))).scalars().all()
    conns = db.execute(select(ConnectionRecord).where(ConnectionRecord.application_id == app_id).order_by(desc(ConnectionRecord.is_active), desc(ConnectionRecord.last_seen_at)).limit(200)).scalars().all()
    findings = db.execute(select(SecurityFinding).where(SecurityFinding.entity_id == app_id)).scalars().all()
    fp = compute_fingerprint(db, app_id)
    return {
        "application": {
            "id": app.id, "name": app.name, "exe_path": app.exe_path, "pinned": app.pinned,
            "active_connections": app.active_connections, "unique_destinations": app.unique_destinations,
            "total_observations": app.total_observations, "first_seen_at": app.first_seen_at.isoformat(),
            "last_seen_at": app.last_seen_at.isoformat(), "provenance": app.provenance,
        },
        "processes": [
            {
                "id": p.id, "pid": p.pid, "ppid": p.ppid, "instance_key": p.instance_key,
                "identity_valid": p.identity_valid, "is_active": p.is_active,
                "started_at": p.started_at.isoformat() if p.started_at else None,
                "last_seen_at": p.last_seen_at.isoformat(),
            }
            for p in procs
        ],
        "connections": [
            {
                "id": c.id, "protocol": c.protocol, "local_ip": c.local_ip, "local_port": c.local_port,
                "remote_ip": c.remote_ip, "remote_port": c.remote_port, "state": c.state,
                "pid": c.pid, "is_active": c.is_active, "is_listener": c.is_listener,
                "first_seen_at": c.first_seen_at.isoformat(), "last_seen_at": c.last_seen_at.isoformat(),
                "observation_method": c.observation_method,
            }
            for c in conns
        ],
        "findings": [{"id": f.id, "title": f.title, "severity": f.severity, "status": f.status} for f in findings],
        "fingerprint": fp,
    }


@router.patch("/applications/{app_id}/pin")
def toggle_pin_app(app_id: str, db: Session = Depends(get_db)):
    app = db.execute(select(Application).where(Application.id == app_id)).scalar_one_or_none()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")
    app.pinned = not app.pinned
    db.commit()
    return {"id": app.id, "pinned": app.pinned}


# ─── Connections & Events ─────────────────────────────────────────────────────

@router.get("/connections")
def list_connections(
    q: str = "",
    protocol: str = "",
    state: str = "",
    active_only: bool = True,
    include_listeners: bool = True,
    include_kernel_timewait: bool = False,
    limit: int = Query(default=500, le=2000),
    db: Session = Depends(get_db),
):
    stmt = select(ConnectionRecord)
    if active_only:
        stmt = stmt.where(ConnectionRecord.is_active.is_(True))
    if not include_kernel_timewait:
        stmt = stmt.where(ConnectionRecord.pid > 0)
    if not include_listeners:
        stmt = stmt.where(ConnectionRecord.is_listener.is_(False))
    if protocol:
        stmt = stmt.where(ConnectionRecord.protocol == protocol)
    if state:
        stmt = stmt.where(ConnectionRecord.state == state)
    conns = db.execute(stmt.order_by(desc(ConnectionRecord.last_seen_at)).limit(limit)).scalars().all()
    dests = {d.ip: d for d in db.execute(select(DestinationIntel)).scalars().all()}
    if q:
        ql = q.lower()
        conns = [
            c for c in conns
            if ql in (c.process_name or "").lower()
            or ql in (c.remote_ip or "").lower()
            or ql in (c.local_ip or "").lower()
            or ql in str(c.remote_port)
            or ql in str(c.local_port)
            or ql in str(c.pid)
        ]
    return {
        "connections": [
            {
                "id": c.id,
                "application_id": c.application_id,
                "process_name": c.process_name,
                "pid": c.pid,
                "process_instance_key": c.process_instance_key,
                "protocol": c.protocol,
                "local_ip": c.local_ip,
                "local_port": c.local_port,
                "remote_ip": c.remote_ip,
                "remote_port": c.remote_port,
                "state": c.state,
                "is_listener": c.is_listener,
                "is_active": c.is_active,
                "observation_method": c.observation_method,
                "observation_count": c.observation_count,
                "provenance": c.provenance,
                "first_seen_at": c.first_seen_at.isoformat(),
                "last_seen_at": c.last_seen_at.isoformat(),
                "closed_at": c.closed_at.isoformat() if c.closed_at else None,
                "classification": dests[c.remote_ip].classification if c.remote_ip in dests else classify_ip(c.remote_ip)["classification"],
                "organization": dests[c.remote_ip].organization if c.remote_ip in dests else "",
                "country_code": dests[c.remote_ip].country_code if c.remote_ip in dests else "",
                "bytes_measured": None,
            }
            for c in conns
        ]
    }


@router.get("/connections/events")
def list_connection_events(limit: int = Query(default=100, le=500), db: Session = Depends(get_db)):
    evs = db.execute(select(ConnectionEvent).order_by(desc(ConnectionEvent.occurred_at)).limit(limit)).scalars().all()
    return {
        "events": [
            {
                "id": e.id, "event_type": e.event_type, "application_name": e.application_name,
                "protocol": e.protocol, "local_endpoint": e.local_endpoint,
                "remote_endpoint": e.remote_endpoint, "state": e.state, "pid": e.pid,
                "provenance": e.provenance, "occurred_at": e.occurred_at.isoformat(),
            }
            for e in evs
        ]
    }


# ─── Interfaces & Analytics ───────────────────────────────────────────────────

@router.get("/interfaces")
def list_interfaces(db: Session = Depends(get_db)):
    ifs = db.execute(select(NetworkInterface).order_by(NetworkInterface.status.desc(), NetworkInterface.name)).scalars().all()
    return {
        "interfaces": [
            {
                "id": i.id, "if_index": i.if_index, "name": i.name, "description": i.description,
                "interface_type": i.interface_type, "status": i.status, "mac": i.mac, "ips": i.ips_json,
                "mtu": i.mtu, "link_speed_bps": i.link_speed_bps,
                "rx_bytes": i.last_rx_bytes, "tx_bytes": i.last_tx_bytes,
                "rx_rate_bps": i.last_rx_rate_bps, "tx_rate_bps": i.last_tx_rate_bps,
                "rx_packets": i.rx_packets, "tx_packets": i.tx_packets,
                "rx_errors": i.rx_errors, "tx_errors": i.tx_errors,
                "counters_valid": i.counters_valid, "updated_at": i.updated_at.isoformat(),
            }
            for i in ifs
        ]
    }


@router.get("/analytics/traffic")
def get_traffic_analytics(minutes: int = Query(default=60, le=10080), db: Session = Depends(get_db)):
    cutoff = utcnow() - timedelta(minutes=minutes)
    samples = db.execute(
        select(TrafficSample).where(TrafficSample.sampled_at >= cutoff).order_by(TrafficSample.sampled_at.desc()).limit(4000)
    ).scalars().all()

    # Aggregate non-loopback rates by rounded timestamp bucket
    buckets: dict[str, dict[str, Any]] = {}
    for s in samples:
        if s.if_name.lower() == "lo" or "loopback" in s.if_name.lower():
            continue
        sample_time = s.sampled_at if s.sampled_at.tzinfo else s.sampled_at.replace(tzinfo=utcnow().tzinfo)
        ts_key = sample_time.replace(microsecond=0).isoformat()
        b = buckets.setdefault(ts_key, {"timestamp": ts_key, "rx_rate_bps": 0.0, "tx_rate_bps": 0.0, "counter_reset": False})
        b["rx_rate_bps"] += s.rx_rate_bps
        b["tx_rate_bps"] += s.tx_rate_bps
        if s.counter_reset:
            b["counter_reset"] = True

    series = sorted(buckets.values(), key=lambda x: x["timestamp"])
    peak_rx = max((x["rx_rate_bps"] for x in series), default=0.0)
    peak_tx = max((x["tx_rate_bps"] for x in series), default=0.0)
    avg_rx = sum(x["rx_rate_bps"] for x in series) / len(series) if series else 0.0
    avg_tx = sum(x["tx_rate_bps"] for x in series) / len(series) if series else 0.0

    # Protocol distribution from real connections
    proto_rows = db.execute(
        select(ConnectionRecord.protocol, func.count(ConnectionRecord.id)).group_by(ConnectionRecord.protocol)
    ).all()
    state_rows = db.execute(
        select(ConnectionRecord.state, func.count(ConnectionRecord.id)).group_by(ConnectionRecord.state)
    ).all()

    return {
        "window_minutes": minutes,
        "series": series,
        "summary": {
            "sample_count": len(series),
            "peak_rx_bps": peak_rx,
            "peak_tx_bps": peak_tx,
            "avg_rx_bps": avg_rx,
            "avg_tx_bps": avg_tx,
            "per_app_bandwidth_available": False,
        },
        "protocol_distribution": [{"protocol": r[0], "count": r[1]} for r in proto_rows],
        "state_distribution": [{"state": r[0], "count": r[1]} for r in state_rows],
    }


# ─── Destination Intelligence & Atlas ─────────────────────────────────────────

@router.get("/destinations")
def list_destinations(classification: str = "", limit: int = Query(default=200, le=1000), db: Session = Depends(get_db)):
    stmt = select(DestinationIntel)
    if classification:
        stmt = stmt.where(DestinationIntel.classification == classification)
    dests = db.execute(stmt.order_by(desc(DestinationIntel.is_public), desc(DestinationIntel.last_seen_at)).limit(limit)).scalars().all()
    conn_counts = dict(
        db.execute(select(ConnectionRecord.remote_ip, func.count(ConnectionRecord.id)).group_by(ConnectionRecord.remote_ip)).all()
    )
    return {
        "external_intel_enabled": settings.netspectre_enable_external_intel,
        "provider": geoip_provider_status(db),
        "destinations": [
            {
                "ip": d.ip, "ip_version": d.ip_version, "classification": d.classification,
                "is_public": d.is_public, "reverse_dns": d.reverse_dns, "asn": d.asn,
                "organization": d.organization, "country_code": d.country_code, "country_name": d.country_name,
                "city": d.city or "", "region": d.region or "", "geo_source": d.geo_source or "",
                "latitude": d.latitude, "longitude": d.longitude,
                "reputation_status": d.reputation_status, "reputation_score": d.reputation_score,
                "sources": d.sources_json, "limitations": d.limitations,
                "connection_count": conn_counts.get(d.ip, 0),
                "first_seen_at": d.first_seen_at.isoformat(), "last_seen_at": d.last_seen_at.isoformat(),
                "enriched_at": d.enriched_at.isoformat() if d.enriched_at else None,
            }
            for d in dests
        ],
    }


@router.get("/atlas/paths")
def get_atlas_paths(protocol: str = "", app_filter: str = "", db: Session = Depends(get_db)):
    """Return real geolocated public destinations, app relationships, and connection arcs (no fake coords)."""
    pstat = geoip_provider_status(db)
    located = db.execute(
        select(DestinationIntel).where(
            DestinationIntel.is_public.is_(True),
            DestinationIntel.latitude.is_not(None),
            DestinationIntel.longitude.is_not(None),
        )
    ).scalars().all()
    located_map = {d.ip: d for d in located}

    if not located_map:
        return {"provider": pstat, "markers": [], "paths": [], "country_summary": [], "host": pstat["host_location"]}

    stmt = select(ConnectionRecord).where(ConnectionRecord.remote_ip.in_(list(located_map.keys())))
    if protocol:
        stmt = stmt.where(ConnectionRecord.protocol == protocol)
    if app_filter:
        stmt = stmt.where(ConnectionRecord.process_name.ilike(f"%{app_filter}%"))
    conns = db.execute(stmt.order_by(desc(ConnectionRecord.last_seen_at)).limit(800)).scalars().all()

    by_ip: dict[str, dict[str, Any]] = {}
    country_counts: dict[str, int] = {}
    for c in conns:
        di = located_map.get(c.remote_ip)
        if not di:
            continue
        if (c.process_name or "") in ("System Idle Process", "Kernel TIME_WAIT (Unattributed)"):
            continue
        entry = by_ip.setdefault(c.remote_ip, {"apps": set(), "protocols": set(), "active": 0, "total": 0})
        entry["apps"].add(c.process_name or "unknown")
        entry["protocols"].add(c.protocol)
        entry["total"] += 1
        if c.is_active:
            entry["active"] += 1
        cc = di.country_code or "UNK"
        country_counts[cc] = country_counts.get(cc, 0) + 1

    markers = []
    paths = []
    host_loc = pstat["host_location"]
    for ip, di in located_map.items():
        info = by_ip.get(ip)
        if (protocol or app_filter) and not info:
            continue
        apps_list = sorted(info["apps"]) if info else []
        markers.append({
            "ip": ip,
            "latitude": di.latitude,
            "longitude": di.longitude,
            "city": di.city or "",
            "region": di.region or "",
            "country_code": di.country_code or "",
            "country_name": di.country_name or "",
            "organization": di.organization or "",
            "asn": di.asn or "",
            "geo_source": di.geo_source or "",
            "apps": apps_list[:8],
            "protocols": sorted(info["protocols"]) if info else [],
            "active_connections": info["active"] if info else 0,
            "total_observations": info["total"] if info else 0,
        })
        if host_loc and info and info["total"] > 0:
            paths.append({
                "from": [host_loc["longitude"], host_loc["latitude"]],
                "to": [di.longitude, di.latitude],
                "ip": ip,
                "active": info["active"] > 0,
                "count": info["total"],
                "apps": apps_list[:4],
                "protocols": sorted(info["protocols"]),
                "source": "native_host",
            })

    # Merge real resolved public IPs from CloudProbeResult (Render-native cloud monitoring!)
    try:
        from app.models import CloudMonitorTarget, CloudProbeResult
        cloud_probes = db.execute(
            select(CloudProbeResult)
            .where(CloudProbeResult.resolved_ip != "")
            .order_by(desc(CloudProbeResult.checked_at))
            .limit(200)
        ).scalars().all()
        target_map = {t.id: t for t in db.execute(select(CloudMonitorTarget)).scalars().all()}
        existing_ips = {m["ip"] for m in markers}
        existing_path_ips = {p["ip"] for p in paths}
        cloud_by_ip: dict[str, dict[str, Any]] = {}
        for cp in cloud_probes:
            rip = (cp.resolved_ip or "").strip()
            if rip not in located_map:
                continue
            tg = target_map.get(cp.target_id)
            ce = cloud_by_ip.setdefault(rip, {"targets": set(), "protocols": set(), "count": 0, "up": False, "latency_ms": cp.latency_ms})
            if tg:
                ce["targets"].add(tg.name)
                ce["protocols"].add(tg.target_type.upper())
            ce["count"] += 1
            if cp.status == "up":
                ce["up"] = True
        for rip, ce in cloud_by_ip.items():
            di = located_map[rip]
            if rip not in existing_ips:
                markers.append({
                    "ip": rip,
                    "latitude": di.latitude,
                    "longitude": di.longitude,
                    "city": di.city or "",
                    "region": di.region or "",
                    "country_code": di.country_code or "",
                    "country_name": di.country_name or "",
                    "organization": di.organization or "",
                    "asn": di.asn or "",
                    "geo_source": di.geo_source or "",
                    "apps": sorted(ce["targets"])[:6],
                    "protocols": sorted(ce["protocols"]),
                    "active_connections": 1 if ce["up"] else 0,
                    "total_observations": ce["count"],
                    "source": "cloud_probe",
                    "probe_latency_ms": ce["latency_ms"],
                })
            if host_loc and rip not in existing_path_ips:
                paths.append({
                    "from": [host_loc["longitude"], host_loc["latitude"]],
                    "to": [di.longitude, di.latitude],
                    "ip": rip,
                    "active": ce["up"],
                    "count": ce["count"],
                    "apps": sorted(ce["targets"])[:4],
                    "protocols": sorted(ce["protocols"]),
                    "source": "cloud_probe",
                })
    except Exception:
        pass

    return {
        "provider": pstat,
        "host": host_loc,
        "markers": sorted(markers, key=lambda m: m["total_observations"], reverse=True),
        "paths": paths,
        "country_summary": [
            {"code": k, "count": v} for k, v in sorted(country_counts.items(), key=lambda kv: kv[1], reverse=True)[:12]
        ],
    }


@router.post("/destinations/enrich-batch")
async def enrich_destinations_batch(limit: int = Query(default=20, le=50), db: Session = Depends(get_db)):
    """Enrich up to `limit` unenriched public IPs using configured local MMDB or external provider."""
    pstat = geoip_provider_status(db)
    if not pstat["enrichment_available"]:
        return {
            "ok": False,
            "enriched": 0,
            "provider": pstat,
            "message": pstat["setup_instructions"],
        }
    targets = db.execute(
        select(DestinationIntel)
        .where(DestinationIntel.is_public.is_(True), DestinationIntel.latitude.is_(None))
        .order_by(desc(DestinationIntel.last_seen_at))
        .limit(limit)
    ).scalars().all()
    enriched = 0
    errors: list[str] = []
    for d in targets:
        res = await enrich_single_ip(db, d.ip)
        if res.get("ok") and not res.get("skipped") and res.get("latitude") is not None:
            enriched += 1
        elif not res.get("ok") and res.get("message"):
            errors.append(f"{d.ip}: {res['message']}")
    return {
        "ok": enriched > 0 or len(targets) == 0,
        "attempted": len(targets),
        "enriched": enriched,
        "errors": errors[:5],
        "provider": geoip_provider_status(db),
    }


@router.post("/destinations/{ip}/enrich")
async def enrich_destination(ip: str, force: bool = False, db: Session = Depends(get_db)):
    return await enrich_single_ip(db, ip, force=force)


# ─── Security Findings ────────────────────────────────────────────────────────

@router.get("/findings")
def list_findings(status: str = "", severity: str = "", db: Session = Depends(get_db)):
    stmt = select(SecurityFinding)
    if status:
        stmt = stmt.where(SecurityFinding.status == status)
    if severity:
        stmt = stmt.where(SecurityFinding.severity == severity)
    rows = db.execute(stmt.order_by(desc(SecurityFinding.last_seen_at))).scalars().all()
    return {
        "findings": [
            {
                "id": f.id, "rule_id": f.rule_id, "title": f.title, "severity": f.severity,
                "confidence": f.confidence, "status": f.status, "dismiss_reason": f.dismiss_reason,
                "entity_type": f.entity_type, "entity_id": f.entity_id, "entity_label": f.entity_label,
                "explanation": f.explanation, "evidence": f.evidence_json, "sources": f.sources_json,
                "recommended_steps": f.recommended_steps_json, "limitations": f.limitations,
                "provenance": f.provenance, "first_seen_at": f.first_seen_at.isoformat(),
                "last_seen_at": f.last_seen_at.isoformat(),
            }
            for f in rows
        ]
    }


@router.patch("/findings/{finding_id}")
def update_finding(finding_id: str, body: FindingUpdateRequest, db: Session = Depends(get_db)):
    f = db.execute(select(SecurityFinding).where(SecurityFinding.id == finding_id)).scalar_one_or_none()
    if not f:
        raise HTTPException(status_code=404, detail="Finding not found")
    if body.status not in ("open", "acknowledged", "investigating", "dismissed", "expected", "resolved"):
        raise HTTPException(status_code=400, detail="Invalid status")
    f.status = body.status
    f.dismiss_reason = body.dismiss_reason
    _audit(db, "finding.updated", {"finding_id": f.id, "status": f.status})
    db.commit()
    return {"ok": True, "id": f.id, "status": f.status}


# ─── Alerts & Rules ───────────────────────────────────────────────────────────

@router.get("/alerts")
def list_alerts(db: Session = Depends(get_db)):
    alerts = db.execute(select(AlertRecord).order_by(desc(AlertRecord.created_at)).limit(200)).scalars().all()
    rules = db.execute(select(AlertRule).order_by(desc(AlertRule.created_at))).scalars().all()
    return {
        "alerts": [
            {
                "id": a.id, "rule_id": a.rule_id, "severity": a.severity, "title": a.title,
                "reason": a.reason, "entity_label": a.entity_label, "read": a.read,
                "acknowledged": a.acknowledged, "provenance": a.provenance, "created_at": a.created_at.isoformat(),
            }
            for a in alerts
        ],
        "rules": [
            {
                "id": r.id, "name": r.name, "rule_type": r.rule_type, "condition": r.condition_json,
                "severity": r.severity, "enabled": r.enabled, "cooldown_seconds": r.cooldown_seconds,
                "last_triggered_at": r.last_triggered_at.isoformat() if r.last_triggered_at else None,
            }
            for r in rules
        ],
    }


@router.post("/alerts/rules")
def create_alert_rule(body: AlertRuleCreate, db: Session = Depends(get_db)):
    r = AlertRule(
        name=body.name, rule_type=body.rule_type, condition_json=body.condition,
        severity=body.severity, enabled=body.enabled, cooldown_seconds=body.cooldown_seconds,
    )
    db.add(r)
    _audit(db, "alert_rule.created", {"name": r.name, "type": r.rule_type})
    db.commit()
    return {"ok": True, "id": r.id}


@router.patch("/alerts/{alert_id}/ack")
def ack_alert(alert_id: str, db: Session = Depends(get_db)):
    a = db.execute(select(AlertRecord).where(AlertRecord.id == alert_id)).scalar_one_or_none()
    if not a:
        raise HTTPException(status_code=404, detail="Alert not found")
    a.acknowledged = True
    a.read = True
    db.commit()
    return {"ok": True}


@router.delete("/alerts/rules/{rule_id}")
def delete_alert_rule(rule_id: str, db: Session = Depends(get_db)):
    r = db.execute(select(AlertRule).where(AlertRule.id == rule_id)).scalar_one_or_none()
    if not r:
        raise HTTPException(status_code=404, detail="Rule not found")
    db.delete(r)
    db.commit()
    return {"ok": True}


# ─── Monitoring Policies ──────────────────────────────────────────────────────

@router.get("/policies")
def list_policies(db: Session = Depends(get_db)):
    rows = db.execute(select(MonitoringPolicy).order_by(desc(MonitoringPolicy.created_at))).scalars().all()
    active_cnt = sum(1 for p in rows if p.enabled)
    triggered_cnt = sum(1 for p in rows if (p.match_count or 0) > 0)
    total_matches = sum(int(p.match_count or 0) for p in rows)
    failures = sum(1 for p in rows if p.last_error)
    last_eval = max((p.last_evaluated_at for p in rows if p.last_evaluated_at), default=None)
    return {
        "policies": [
            {
                "id": p.id, "name": p.name, "description": p.description or "",
                "policy_type": p.policy_type, "target": p.target,
                "app_scope": p.app_scope or "", "dest_scope": p.dest_scope or "",
                "severity": p.severity or "medium",
                "evaluation_window_s": p.evaluation_window_s or 300,
                "suppression_seconds": p.suppression_seconds or 300,
                "condition": p.condition_json or {},
                "match_count": p.match_count or 0,
                "last_matched_at": p.last_matched_at.isoformat() if p.last_matched_at else None,
                "last_evaluated_at": p.last_evaluated_at.isoformat() if p.last_evaluated_at else None,
                "last_error": p.last_error or "",
                "notes": p.notes, "enabled": p.enabled, "created_at": p.created_at.isoformat(),
            }
            for p in rows
        ],
        "stats": {
            "total": len(rows),
            "active": active_cnt,
            "disabled": len(rows) - active_cnt,
            "triggered": triggered_cnt,
            "total_matches": total_matches,
            "failures": failures,
            "last_evaluated_at": last_eval.isoformat() if last_eval else None,
        },
        "supported_types": SUPPORTED_POLICY_TYPES,
        "mode": "observation_only",
        "disclaimer": "Monitoring policies generate observations and findings only. NetSpectre does not act as a firewall.",
    }


@router.post("/policies")
def create_policy(body: dict[str, Any], db: Session = Depends(get_db)):
    name = str(body.get("name") or "").strip()
    policy_type = str(body.get("policy_type") or "watchlist_ip").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Policy name is required")
    p = MonitoringPolicy(
        name=name,
        description=str(body.get("description") or ""),
        policy_type=policy_type,
        target=str(body.get("target") or "").strip(),
        app_scope=str(body.get("app_scope") or "").strip(),
        dest_scope=str(body.get("dest_scope") or "").strip(),
        severity=str(body.get("severity") or "medium").lower(),
        evaluation_window_s=int(body.get("evaluation_window_s") or 300),
        suppression_seconds=int(body.get("suppression_seconds") or 300),
        condition_json=body.get("condition") or {},
        notes=str(body.get("notes") or ""),
        enabled=bool(body.get("enabled", True)),
    )
    db.add(p)
    _audit(db, "policy.created", {"name": p.name, "type": p.policy_type, "target": p.target})
    db.commit()
    return {"ok": True, "id": p.id}


@router.patch("/policies/{policy_id}")
def update_policy(policy_id: str, body: dict[str, Any], db: Session = Depends(get_db)):
    p = db.execute(select(MonitoringPolicy).where(MonitoringPolicy.id == policy_id)).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Policy not found")
    for field in ("name", "description", "policy_type", "target", "app_scope", "dest_scope", "severity", "notes"):
        if field in body and body[field] is not None:
            setattr(p, field, str(body[field]))
    for int_field in ("evaluation_window_s", "suppression_seconds"):
        if int_field in body and body[int_field] is not None:
            setattr(p, int_field, max(30, int(body[int_field])))
    if "enabled" in body:
        p.enabled = bool(body["enabled"])
    if "condition" in body and isinstance(body["condition"], dict):
        p.condition_json = body["condition"]
    _audit(db, "policy.updated", {"id": p.id, "enabled": p.enabled})
    db.commit()
    return {"ok": True, "id": p.id}


@router.post("/policies/{policy_id}/duplicate")
def duplicate_policy(policy_id: str, db: Session = Depends(get_db)):
    p = db.execute(select(MonitoringPolicy).where(MonitoringPolicy.id == policy_id)).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Policy not found")
    clone = MonitoringPolicy(
        name=f"{p.name} (Copy)",
        description=p.description,
        policy_type=p.policy_type,
        target=p.target,
        app_scope=p.app_scope,
        dest_scope=p.dest_scope,
        severity=p.severity,
        evaluation_window_s=p.evaluation_window_s,
        suppression_seconds=p.suppression_seconds,
        condition_json=dict(p.condition_json or {}),
        notes=p.notes,
        enabled=False,
    )
    db.add(clone)
    db.commit()
    return {"ok": True, "id": clone.id}


@router.post("/policies/{policy_id}/test")
def test_policy(policy_id: str, limit: int = Query(default=300, le=1000), db: Session = Depends(get_db)):
    p = db.execute(select(MonitoringPolicy).where(MonitoringPolicy.id == policy_id)).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Policy not found")
    return test_policy_against_history(db, p, limit=limit)


@router.delete("/policies/{policy_id}")
def delete_policy(policy_id: str, db: Session = Depends(get_db)):
    p = db.execute(select(MonitoringPolicy).where(MonitoringPolicy.id == policy_id)).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Policy not found")
    db.delete(p)
    db.commit()
    return {"ok": True}


# ─── Fingerprints (optimized: excludes kernel TIME_WAIT, caps to 20 active apps) ──

@router.get("/fingerprints")
def list_fingerprints(db: Session = Depends(get_db)):
    apps = db.execute(
        select(Application)
        .where(Application.name.notin_(("System Idle Process", "Kernel TIME_WAIT (Unattributed)")))
        .order_by(desc(Application.active_connections), desc(Application.total_observations))
        .limit(20)
    ).scalars().all()
    return {"fingerprints": [fp for a in apps if (fp := compute_fingerprint(db, a.id))]}


@router.get("/fingerprints/{app_id}")
def get_fingerprint(app_id: str, db: Session = Depends(get_db)):
    fp = compute_fingerprint(db, app_id)
    if not fp:
        raise HTTPException(status_code=404, detail="Application not found")
    return fp


# ─── Network Time Machine ─────────────────────────────────────────────────────

@router.get("/sessions")
def list_sessions(db: Session = Depends(get_db)):
    sessions = db.execute(select(MonitoringSession).order_by(desc(MonitoringSession.started_at)).limit(50)).scalars().all()
    return {
        "sessions": [
            {
                "id": s.id, "agent_id": s.agent_id, "label": s.label, "status": s.status,
                "provenance": s.provenance, "started_at": s.started_at.isoformat(),
                "ended_at": s.ended_at.isoformat() if s.ended_at else None,
                "snapshot_count": s.snapshot_count, "event_count": s.event_count,
            }
            for s in sessions
        ]
    }


@router.get("/replay/snapshots")
def get_replay_snapshots(session_id: str = "", limit: int = Query(default=200, le=1000), db: Session = Depends(get_db)):
    stmt = select(HistoricalSnapshot)
    if session_id:
        stmt = stmt.where(HistoricalSnapshot.session_id == session_id)
    # Fetch the most recent `limit` snapshots, then reverse to chronological order for playback
    snaps = list(reversed(db.execute(stmt.order_by(HistoricalSnapshot.captured_at.desc()).limit(limit)).scalars().all()))
    return {
        "snapshots": [
            {
                "id": s.id, "session_id": s.session_id, "sequence": s.sequence,
                "app_count": s.app_count, "active_connections": s.active_connections,
                "rx_rate_bps": s.rx_rate_bps, "tx_rate_bps": s.tx_rate_bps,
                "summary": s.summary_json, "provenance": s.provenance,
                "captured_at": s.captured_at.isoformat(),
            }
            for s in snaps
        ]
    }


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str, db: Session = Depends(get_db)):
    db.execute(delete(HistoricalSnapshot).where(HistoricalSnapshot.session_id == session_id))
    db.execute(delete(TrafficSample).where(TrafficSample.session_id == session_id))
    db.execute(delete(ConnectionEvent).where(ConnectionEvent.session_id == session_id))
    db.execute(delete(MonitoringSession).where(MonitoringSession.id == session_id))
    _audit(db, "session.deleted", {"session_id": session_id})
    db.commit()
    return {"ok": True}


# ─── Investigation Studio ─────────────────────────────────────────────────────

@router.post("/investigations/from-entity")
def create_investigation_from_entity(body: dict[str, Any], db: Session = Depends(get_db)):
    """Create a rich, auto-populated investigation case pulling real neighboring evidence from PostgreSQL."""
    entity_type = str(body.get("entity_type", "application"))
    entity_label = str(body.get("entity_label", "")).strip()
    if not entity_label:
        raise HTTPException(status_code=400, detail="entity_label required")

    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    notes: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    def add_node(nid: str, ntype: str, label: str, x: int, y: int, prov: str = "live"):
        if nid not in seen_ids:
            seen_ids.add(nid)
            nodes.append({"id": nid, "type": ntype, "label": label, "x": x, "y": y, "provenance": prov})

    center_id = f"{entity_type}:{entity_label}"
    add_node(center_id, entity_type, entity_label, 310, 175)

    if entity_type == "application":
        conns = db.execute(
            select(ConnectionRecord)
            .where(ConnectionRecord.process_name == entity_label, ConnectionRecord.remote_ip.notin_(["*", "0.0.0.0", "::"]))
            .order_by(desc(ConnectionRecord.last_seen_at))
            .limit(80)
        ).scalars().all()
        add_node("host:local", "host", "Primary Host", 70, 175)
        edges.append({"from": "host:local", "to": center_id, "label": "runs"})
        dests = list(dict.fromkeys(c.remote_ip for c in conns))[:6]
        for idx, dip in enumerate(dests):
            did = f"destination:{dip}"
            add_node(did, "destination", dip, 560, 40 + idx * 62)
            edges.append({"from": center_id, "to": did, "label": "contacted"})
        findings = db.execute(
            select(SecurityFinding).where(SecurityFinding.entity_label.ilike(f"%{entity_label}%")).limit(4)
        ).scalars().all()
        for idx, f in enumerate(findings):
            fid = f"finding:{f.id}"
            add_node(fid, "finding", f.title[:40], 310, 320 + idx * 65)
            edges.append({"from": center_id, "to": fid, "label": f.severity})
        notes.append({
            "kind": "observed_fact",
            "text": f"Auto-populated from PostgreSQL: {len(conns)} recent endpoints, {len(dests)} unique destinations, {len(findings)} related finding(s).",
            "ts": utcnow().isoformat(),
        })
    elif entity_type == "destination":
        conns = db.execute(
            select(ConnectionRecord)
            .where(ConnectionRecord.remote_ip == entity_label, ConnectionRecord.pid > 0)
            .order_by(desc(ConnectionRecord.last_seen_at))
            .limit(80)
        ).scalars().all()
        apps = list(dict.fromkeys(c.process_name for c in conns if c.process_name))[:6]
        for idx, aname in enumerate(apps):
            aid = f"application:{aname}"
            add_node(aid, "application", aname, 70, 50 + idx * 64)
            edges.append({"from": aid, "to": center_id, "label": "connects to"})
        di = db.execute(select(DestinationIntel).where(DestinationIntel.ip == entity_label)).scalar_one_or_none()
        findings = db.execute(
            select(SecurityFinding).where(SecurityFinding.entity_label.ilike(f"%{entity_label}%")).limit(4)
        ).scalars().all()
        for idx, f in enumerate(findings):
            fid = f"finding:{f.id}"
            add_node(fid, "finding", f.title[:40], 560, 120 + idx * 70)
            edges.append({"from": center_id, "to": fid, "label": f.severity})
        notes.append({
            "kind": "observed_fact",
            "text": f"Destination {entity_label} ({di.classification if di else 'unknown'}): {len(apps)} owning application(s), {len(conns)} recent endpoints, {len(findings)} finding(s).",
            "ts": utcnow().isoformat(),
        })
    else:
        notes.append({
            "kind": "observed_fact",
            "text": f"Investigation initialized from {entity_type}: {entity_label}.",
            "ts": utcnow().isoformat(),
        })

    inv = Investigation(
        title=f"Investigation: {entity_label}",
        description=f"Auto-built evidence graph around {entity_type} '{entity_label}'.",
        status="investigating",
        board_json={"nodes": nodes, "edges": edges},
        notes_json=notes,
        hypotheses_json=[],
    )
    db.add(inv)
    _audit(db, "investigation.from_entity", {"entity_type": entity_type, "entity_label": entity_label, "nodes": len(nodes)})
    db.commit()
    return {"id": inv.id, "title": inv.title, "nodes": len(nodes), "edges": len(edges)}


@router.get("/ai/entity-context")
def get_ai_entity_context(entity_type: str = "application", label: str = "", db: Session = Depends(get_db)):
    """Retrieve compact, real PostgreSQL evidence for a specific app or destination for automatic AI analysis."""
    if not label:
        return {"entity_type": entity_type, "label": label, "found": False}
    if entity_type == "application":
        conns = db.execute(
            select(ConnectionRecord)
            .where(ConnectionRecord.process_name == label)
            .order_by(desc(ConnectionRecord.last_seen_at))
            .limit(300)
        ).scalars().all()
        active = [c for c in conns if c.is_active]
        protos = {}
        ports = {}
        dests = set()
        for c in conns:
            protos[c.protocol] = protos.get(c.protocol, 0) + 1
            if c.remote_port:
                ports[str(c.remote_port)] = ports.get(str(c.remote_port), 0) + 1
            if c.remote_ip and c.remote_ip not in ("*", "0.0.0.0", "::"):
                dests.add(c.remote_ip)
        findings = db.execute(
            select(SecurityFinding).where(SecurityFinding.entity_label.ilike(f"%{label}%")).limit(6)
        ).scalars().all()
        return {
            "found": True,
            "entity_type": "application",
            "label": label,
            "active_connections": len(active),
            "sampled_connections": len(conns),
            "unique_destinations": len(dests),
            "sample_destinations": sorted(dests)[:12],
            "protocols": protos,
            "top_ports": dict(sorted(ports.items(), key=lambda x: x[1], reverse=True)[:8]),
            "findings": [{"severity": f.severity, "title": f.title, "entity": f.entity_label} for f in findings],
            "limitations": "Per-application byte counts are unavailable in unprivileged socket-table polling mode.",
        }
    return {"found": True, "entity_type": entity_type, "label": label}


@router.get("/investigations")
def list_investigations(db: Session = Depends(get_db)):
    rows = db.execute(select(Investigation).order_by(desc(Investigation.updated_at))).scalars().all()
    return {
        "investigations": [
            {
                "id": i.id, "title": i.title, "description": i.description,
                "objective": i.objective or "", "scope": i.scope or "",
                "priority": i.priority or "medium", "stage": i.stage or "collect",
                "status": i.status, "board": i.board_json, "notes": i.notes_json,
                "hypotheses": i.hypotheses_json,
                "created_at": i.created_at.isoformat(), "updated_at": i.updated_at.isoformat(),
            }
            for i in rows
        ]
    }


@router.post("/investigations")
def create_investigation(body: dict[str, Any], db: Session = Depends(get_db)):
    inv = Investigation(
        title=str(body.get("title") or "Untitled Investigation"),
        description=str(body.get("description") or ""),
        objective=str(body.get("objective") or ""),
        scope=str(body.get("scope") or ""),
        priority=str(body.get("priority") or "medium"),
        stage=str(body.get("stage") or "define"),
        status=str(body.get("status") or "open"),
        board_json=body.get("board") or {"nodes": [], "edges": []},
        notes_json=body.get("notes") or [],
        hypotheses_json=body.get("hypotheses") or [],
    )
    db.add(inv)
    _audit(db, "investigation.created", {"title": inv.title})
    db.commit()
    return {"id": inv.id, "title": inv.title, "status": inv.status}


@router.put("/investigations/{inv_id}")
def update_investigation(inv_id: str, body: dict[str, Any], db: Session = Depends(get_db)):
    inv = db.execute(select(Investigation).where(Investigation.id == inv_id)).scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")
    for field in ("title", "description", "objective", "scope", "priority", "stage", "status"):
        if field in body and body[field] is not None:
            setattr(inv, field, str(body[field]))
    if "board" in body and body["board"] is not None:
        inv.board_json = body["board"]
    if "notes" in body and body["notes"] is not None:
        inv.notes_json = body["notes"]
    if "hypotheses" in body and body["hypotheses"] is not None:
        inv.hypotheses_json = body["hypotheses"]
    inv.updated_at = utcnow()
    db.commit()
    return {"ok": True, "id": inv.id, "updated_at": inv.updated_at.isoformat()}


@router.get("/investigations/{inv_id}/suggestions")
def investigation_suggestions(inv_id: str, db: Session = Depends(get_db)):
    """Return evidence-based next actions derived from actual database observations."""
    inv = db.execute(select(Investigation).where(Investigation.id == inv_id)).scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")
    nodes = (inv.board_json or {}).get("nodes", [])
    apps = [n["label"] for n in nodes if n.get("type") == "application"]
    dests = [n["label"] for n in nodes if n.get("type") == "destination"]
    suggestions: list[dict[str, str]] = []
    if apps:
        top_app = apps[0]
        cnt = db.execute(select(func.count(ConnectionRecord.id)).where(ConnectionRecord.process_name == top_app)).scalar() or 0
        suggestions.append({
            "title": f"Review {top_app} destination history",
            "reason": f"PostgreSQL stores {cnt} endpoint observation(s) for {top_app}.",
            "action_url": f"/connections?q={top_app}",
        })
        suggestions.append({
            "title": f"Compare {top_app} behavioral fingerprint",
            "reason": "Inspect protocol mix, destination churn, and baseline maturity.",
            "action_url": "/fingerprints",
        })
    if dests:
        unenriched = db.execute(
            select(func.count(DestinationIntel.ip)).where(
                DestinationIntel.ip.in_(dests), DestinationIntel.is_public.is_(True), DestinationIntel.latitude.is_(None)
            )
        ).scalar() or 0
        if unenriched > 0:
            suggestions.append({
                "title": f"Enrich {unenriched} unresolved public destination(s)",
                "reason": "Add approximate ASN, organization, and geolocation in Global Network Atlas.",
                "action_url": "/atlas",
            })
        findings_cnt = db.execute(
            select(func.count(SecurityFinding.id)).where(SecurityFinding.entity_label.in_(apps + dests))
        ).scalar() or 0
        suggestions.append({
            "title": f"Review {findings_cnt} related finding(s)",
            "reason": "Correlate observation-only findings with this case's evidence cards.",
            "action_url": "/intelligence",
        })
    if not (inv.notes_json or []):
        suggestions.append({
            "title": "Record an initial analyst observation",
            "reason": "No analyst notes logged yet; separate observed facts from hypotheses.",
            "action_url": "",
        })
    return {"suggestions": suggestions}


@router.get("/investigations/{inv_id}/report")
def investigation_report(inv_id: str, db: Session = Depends(get_db)):
    """Generate a structured evidence-based investigation report (JSON + Markdown)."""
    inv = db.execute(select(Investigation).where(Investigation.id == inv_id)).scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")
    nodes = (inv.board_json or {}).get("nodes", [])
    edges = (inv.board_json or {}).get("edges", [])
    notes = inv.notes_json or []
    facts = [n for n in notes if (n.get("kind") or "") == "observed_fact"]
    hyps = [n for n in notes if (n.get("kind") or "") == "hypothesis"]
    other_notes = [n for n in notes if (n.get("kind") or "") not in ("observed_fact", "hypothesis")]

    md_lines = [
        f"# Investigation Report: {inv.title}",
        "",
        f"- **Case ID:** `{inv.id}`",
        f"- **Status:** {inv.status.upper()} | **Priority:** {(inv.priority or 'medium').upper()} | **Stage:** {inv.stage or 'collect'}",
        f"- **Created:** {inv.created_at.isoformat()} | **Updated:** {inv.updated_at.isoformat()}",
        "",
        "## 1. Objective & Scope",
        inv.objective or inv.description or "_No explicit objective recorded._",
        "",
        f"**Scope:** {inv.scope or 'Recorded endpoint entities in this case.'}",
        "",
        f"## 2. Evidence Entities ({len(nodes)})",
        *[f"- **[{n.get('type', 'entity').upper()}]** `{n.get('label', '')}` *(provenance: {n.get('provenance', 'observed')})*" for n in nodes],
        "",
        f"## 3. Relationships ({len(edges)})",
        *([f"- `{e.get('from')}` —({e.get('label', 'linked')})→ `{e.get('to')}`" for e in edges] or ["_No linked relationships recorded._"]),
        "",
        f"## 4. Observed Facts ({len(facts)})",
        *([f"- [{f.get('ts', '')}] {f.get('text', '')}" for f in facts] or ["_None logged._"]),
        "",
        f"## 5. Hypotheses ({len(hyps)})",
        *([f"- [{h.get('ts', '')}] {h.get('text', '')}" for h in hyps] or ["_None logged._"]),
        "",
        f"## 6. Analyst Notes ({len(other_notes)})",
        *([f"- [{n.get('ts', '')}] {n.get('text', '')}" for n in other_notes] or ["_None logged._"]),
        "",
        "## 7. Known Limitations",
        "- Evidence reflects polling-based socket observations collected by the authorized native host agent.",
        "- Per-application byte volumes and DNS query names require elevated ETW/Npcap capture and are excluded when unavailable.",
        "- Observation-only findings and hypotheses do not independently establish malicious intent.",
    ]
    return {
        "id": inv.id,
        "title": inv.title,
        "generated_at": utcnow().isoformat(),
        "counts": {"nodes": len(nodes), "edges": len(edges), "facts": len(facts), "hypotheses": len(hyps), "notes": len(other_notes)},
        "markdown": "\n".join(md_lines),
    }


@router.delete("/investigations/{inv_id}")
def delete_investigation(inv_id: str, db: Session = Depends(get_db)):
    inv = db.execute(select(Investigation).where(Investigation.id == inv_id)).scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")
    db.delete(inv)
    db.commit()
    return {"ok": True}


# ─── Capture Imports 2.0 (Metadata-only, parent/child ZIP lifecycle) ─────────

@router.get("/imports")
def list_imports(q: str = "", category: str = "", fmt: str = "", db: Session = Depends(get_db)):
    stmt = select(CaptureImport)
    if category:
        stmt = stmt.where(CaptureImport.category == category)
    if fmt:
        stmt = stmt.where(CaptureImport.file_format == fmt)
    rows = db.execute(stmt.order_by(desc(CaptureImport.created_at))).scalars().all()
    ql = (q or "").strip().lower()
    if ql:
        rows = [
            r for r in rows
            if ql in (r.filename or "").lower()
            or ql in (r.display_name or "").lower()
            or ql in (r.description or "").lower()
            or any(ql in str(t).lower() for t in (r.tags_json or []))
        ]
    child_counts: dict[str, int] = {}
    for r in rows:
        if r.parent_id:
            child_counts[r.parent_id] = child_counts.get(r.parent_id, 0) + 1
    return {
        "imports": [
            {
                "id": r.id,
                "parent_id": r.parent_id,
                "filename": r.filename,
                "display_name": r.display_name or r.filename,
                "description": r.description or "",
                "category": r.category or "general",
                "tags": r.tags_json or [],
                "notes": r.notes or "",
                "file_format": r.file_format,
                "status": r.status or "completed",
                "sha256": (r.sha256 or "")[:12],
                "size_bytes": r.size_bytes,
                "import_duration_ms": r.import_duration_ms or 0,
                "packet_count": r.packet_count,
                "flow_count": r.flow_count,
                "child_count": child_counts.get(r.id, 0),
                "protocol_summary": r.protocol_summary_json,
                "archive_meta": {
                    k: v
                    for k, v in (r.archive_meta_json or {}).items()
                    if k not in ("geo_fixtures", "geo_fixture_conflicts")
                } | {
                    "fixture_count": len((r.archive_meta_json or {}).get("geo_fixtures") or []),
                    "has_synthetic_geo_fixtures": bool((r.archive_meta_json or {}).get("geo_fixtures")),
                },
                "provenance": r.provenance,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.get("/imports/compare")
def compare_capture_imports(a: str, b: str, db: Session = Depends(get_db)):
    ci_a = db.execute(select(CaptureImport).where(CaptureImport.id == a)).scalar_one_or_none()
    ci_b = db.execute(select(CaptureImport).where(CaptureImport.id == b)).scalar_one_or_none()
    if not ci_a or not ci_b:
        raise HTTPException(status_code=404, detail="One or both capture imports not found")
    return compare_captures(db, ci_a, ci_b)


@router.get("/imports/{imp_id}/analytics")
def get_import_analytics(
    imp_id: str,
    transport: str = "",
    ip_version: str = "",
    origin_file: str = "",
    q: str = "",
    synthetic_geo: bool = False,
    db: Session = Depends(get_db),
):
    ci = db.execute(select(CaptureImport).where(CaptureImport.id == imp_id)).scalar_one_or_none()
    if not ci:
        raise HTTPException(status_code=404, detail="Capture import not found")
    return compute_capture_analytics(
        db,
        ci,
        transport_filter=transport,
        ip_ver_filter=ip_version,
        origin_filter=origin_file,
        search=q,
        synthetic_geo=synthetic_geo,
    )


@router.get("/imports/{imp_id}/export")
def export_import_flows(imp_id: str, format: str = "json", db: Session = Depends(get_db)):
    ci = db.execute(select(CaptureImport).where(CaptureImport.id == imp_id)).scalar_one_or_none()
    if not ci:
        raise HTTPException(status_code=404, detail="Capture import not found")
    flows = ci.flows_json or []
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["protocol", "src_ip", "src_port", "dst_ip", "dst_port", "packets", "source_file", "timestamp"])
        for f in flows:
            w.writerow([f.get("protocol", ""), f.get("src_ip", ""), f.get("src_port", 0), f.get("dst_ip", ""), f.get("dst_port", 0), f.get("packets", 1), f.get("source_file", ci.filename), f.get("timestamp", "")])
        return PlainTextResponse(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{ci.filename}.flows.csv"'})
    return JSONResponse({"filename": ci.filename, "provenance": "imported", "flows": flows})


@router.post("/imports")
async def upload_capture(file: UploadFile = File(...), db: Session = Depends(get_db)):
    import hashlib
    max_bytes = settings.netspectre_max_import_mb * 1024 * 1024
    content = await file.read(max_bytes + 1)
    if len(content) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Capture exceeds {settings.netspectre_max_import_mb} MB limit")
    digest = hashlib.sha256(content).hexdigest()
    dup = db.execute(select(CaptureImport).where(CaptureImport.sha256 == digest, CaptureImport.parent_id.is_(None))).scalars().first()
    try:
        parsed = parse_capture(file.filename or "upload.json", content)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    ci = CaptureImport(
        filename=file.filename or "capture",
        display_name=file.filename or "capture",
        file_format=parsed["file_format"],
        status="completed",
        sha256=digest,
        size_bytes=len(content),
        import_duration_ms=int(parsed.get("import_duration_ms", 1)),
        packet_count=parsed["packet_count"],
        flow_count=parsed["flow_count"],
        protocol_summary_json=parsed["protocol_summary"],
        archive_meta_json=parsed.get("archive_meta") or {},
        flows_json=parsed["flows"],
        provenance="imported",
    )
    db.add(ci)
    db.flush()

    child_ids = []
    for ch in (parsed.get("children") or []):
        child_row = CaptureImport(
            parent_id=ci.id,
            filename=ch["filename"],
            display_name=ch["filename"].split("/")[-1],
            file_format=ch["file_format"],
            status="completed",
            size_bytes=int(ch.get("size_bytes", 0)),
            import_duration_ms=int(ch.get("import_duration_ms", 1)),
            packet_count=int(ch.get("packet_count", 0)),
            flow_count=int(ch.get("flow_count", 0)),
            protocol_summary_json=ch.get("protocol_summary") or {},
            archive_meta_json={**(ch.get("archive_meta") or {}), "parent_archive": ci.filename},
            flows_json=ch.get("flows") or [],
            provenance="imported",
        )
        db.add(child_row)
        db.flush()
        child_ids.append(child_row.id)

    _audit(db, "capture.imported", {"filename": ci.filename, "flows": ci.flow_count, "children": len(child_ids)})
    db.commit()
    return {
        "ok": True,
        "id": ci.id,
        "file_format": ci.file_format,
        "packet_count": ci.packet_count,
        "flow_count": ci.flow_count,
        "child_count": len(child_ids),
        "duplicate_of": dup.id if dup else None,
        "archive_meta": parsed.get("archive_meta"),
    }


@router.patch("/imports/{imp_id}")
def update_import(imp_id: str, body: dict[str, Any], db: Session = Depends(get_db)):
    ci = db.execute(select(CaptureImport).where(CaptureImport.id == imp_id)).scalar_one_or_none()
    if not ci:
        raise HTTPException(status_code=404, detail="Capture import not found")
    for field in ("display_name", "description", "category", "notes"):
        if field in body and body[field] is not None:
            setattr(ci, field, str(body[field]))
    if "tags" in body and isinstance(body["tags"], list):
        ci.tags_json = [str(t).strip() for t in body["tags"] if str(t).strip()]
    _audit(db, "capture.updated", {"id": ci.id, "display_name": ci.display_name})
    db.commit()
    return {"ok": True, "id": ci.id}


@router.post("/imports/{imp_id}/reanalyze")
def reanalyze_import(imp_id: str, db: Session = Depends(get_db)):
    ci = db.execute(select(CaptureImport).where(CaptureImport.id == imp_id)).scalar_one_or_none()
    if not ci:
        raise HTTPException(status_code=404, detail="Capture import not found")
    analytics = compute_capture_analytics(db, ci)
    ci.protocol_summary_json = {p["name"]: p["value"] for p in analytics["distributions"]["protocols"]}
    ci.flow_count = analytics["kpis"]["unique_flows"]
    ci.packet_count = analytics["kpis"]["total_packets"]
    db.commit()
    return {"ok": True, "note": "Re-analyzed strictly from stored metadata (original raw payload is never retained).", "kpis": analytics["kpis"]}


@router.delete("/imports/{imp_id}")
def delete_import(imp_id: str, cascade: bool = True, db: Session = Depends(get_db)):
    ci = db.execute(select(CaptureImport).where(CaptureImport.id == imp_id)).scalar_one_or_none()
    if not ci:
        raise HTTPException(status_code=404, detail="Capture import not found")
    children_deleted = 0
    if cascade:
        children = db.execute(select(CaptureImport).where(CaptureImport.parent_id == imp_id)).scalars().all()
        for ch in children:
            db.delete(ch)
            children_deleted += 1
    db.delete(ci)
    _audit(db, "capture.deleted", {"id": imp_id, "filename": ci.filename, "children_deleted": children_deleted})
    db.commit()
    return {"ok": True, "deleted_id": imp_id, "children_deleted": children_deleted}


@router.post("/imports/bulk")
def bulk_imports_action(body: dict[str, Any], db: Session = Depends(get_db)):
    action = str(body.get("action") or "")
    ids = [str(i) for i in (body.get("ids") or []) if i]
    if not ids:
        return {"ok": True, "affected": 0}
    rows = db.execute(select(CaptureImport).where(CaptureImport.id.in_(ids))).scalars().all()
    if action == "delete":
        children = db.execute(select(CaptureImport).where(CaptureImport.parent_id.in_(ids))).scalars().all()
        for ch in children:
            db.delete(ch)
        for r in rows:
            db.delete(r)
        db.commit()
        return {"ok": True, "affected": len(rows), "children_deleted": len(children)}
    if action == "tag":
        tag = str(body.get("tag") or "").strip()
        if tag:
            for r in rows:
                tags = list(r.tags_json or [])
                if tag not in tags:
                    tags.append(tag)
                    r.tags_json = tags
            db.commit()
        return {"ok": True, "affected": len(rows)}
    if action == "categorize":
        cat = str(body.get("category") or "general").strip()
        for r in rows:
            r.category = cat
        db.commit()
        return {"ok": True, "affected": len(rows)}
    raise HTTPException(status_code=400, detail="Unsupported bulk action")


# ─── Application Compare Mode ─────────────────────────────────────────────────

@router.get("/compare")
def get_app_comparison(app_a: str, app_b: str, db: Session = Depends(get_db)):
    if not app_a or not app_b:
        raise HTTPException(status_code=400, detail="Both app_a and app_b are required")
    return compare_applications(db, app_a, app_b)


# ─── Network Story Mode ───────────────────────────────────────────────────────

@router.get("/story")
def get_network_story(session_id: str = "", db: Session = Depends(get_db)):
    return build_network_story(db, session_id)


# ─── Saved Visualization Workspaces / Bookmarks ───────────────────────────────

@router.get("/workspaces")
def list_workspaces(db: Session = Depends(get_db)):
    pref = db.execute(select(UserPreference).where(UserPreference.key == "saved_workspaces")).scalar_one_or_none()
    return {"workspaces": (pref.value_json or {}).get("items", []) if pref else []}


@router.post("/workspaces")
def save_workspace(body: dict[str, Any], db: Session = Depends(get_db)):
    pref = db.execute(select(UserPreference).where(UserPreference.key == "saved_workspaces")).scalar_one_or_none()
    items = list(((pref.value_json or {}).get("items", [])) if pref else [])
    item = {
        "id": str(len(items) + 1) + "-" + str(int(utcnow().timestamp())),
        "name": str(body.get("name", "Untitled Workspace"))[:80],
        "mode": str(body.get("mode", "galaxy")),
        "selected_ids": body.get("selected_ids", []),
        "filters": body.get("filters", {}),
        "created_at": utcnow().isoformat(),
    }
    items.insert(0, item)
    items = items[:25]
    if not pref:
        pref = UserPreference(key="saved_workspaces", value_json={"items": items}, updated_at=utcnow())
        db.add(pref)
    else:
        pref.value_json = {"items": items}
        pref.updated_at = utcnow()
    db.commit()
    return {"ok": True, "workspace": item, "workspaces": items}


# ─── Local AI Analyst (Optional Ollama) + Health Center & Streaming ───────────

@router.get("/ai/status")
async def ai_status(db: Session = Depends(get_db)):
    return await get_ollama_health(db)


@router.get("/ai/health")
async def ai_health(db: Session = Depends(get_db)):
    return await get_ollama_health(db)


@router.get("/ai/settings")
def get_ai_settings(db: Session = Depends(get_db)):
    return {"config": get_ai_config(db)}


@router.put("/ai/settings")
async def update_ai_settings(body: dict[str, Any], db: Session = Depends(get_db)):
    allowed = {"ollama_url", "model", "connect_timeout_s", "response_timeout_s", "num_ctx", "num_predict", "keep_alive"}
    clean = {k: v for k, v in body.items() if k in allowed}
    pref = db.execute(select(UserPreference).where(UserPreference.key == "ai_config")).scalar_one_or_none()
    if not pref:
        pref = UserPreference(key="ai_config", value_json=clean, updated_at=utcnow())
        db.add(pref)
    else:
        merged = dict(pref.value_json or {})
        merged.update(clean)
        pref.value_json = merged
        pref.updated_at = utcnow()
    db.commit()
    return {"ok": True, "config": get_ai_config(db)}


@router.post("/ai/models/load")
async def ai_load_model(body: dict[str, Any], db: Session = Depends(get_db)):
    return await load_or_unload_model(db, str(body.get("model", "")), load=True)


@router.post("/ai/models/unload")
async def ai_unload_model(body: dict[str, Any], db: Session = Depends(get_db)):
    return await load_or_unload_model(db, str(body.get("model", "")), load=False)


@router.post("/ai/benchmark")
async def ai_benchmark(body: dict[str, Any] | None = None, db: Session = Depends(get_db)):
    model = str((body or {}).get("model", ""))
    return await run_ai_benchmark(db, model)


@router.post("/ai/stream")
async def ai_stream(body: AIQueryRequest, db: Session = Depends(get_db)):
    async def _gen():
        async for chunk in stream_ai_answer(db, body.prompt, body.model, body.context_entity):
            yield chunk
    return StreamingResponse(_gen(), media_type="application/x-ndjson", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/ai/conversations")
def list_ai_conversations(db: Session = Depends(get_db)):
    rows = db.execute(select(AIConversation).order_by(desc(AIConversation.updated_at)).limit(25)).scalars().all()
    return {
        "conversations": [
            {"id": c.id, "title": c.title, "model": c.model_name, "messages": c.messages_json, "updated_at": c.updated_at.isoformat()}
            for c in rows
        ]
    }


@router.post("/ai/query")
async def ai_query(body: AIQueryRequest, db: Session = Depends(get_db)):
    result = await run_ai_query(db, body.prompt, body.model, body.context_entity)
    if body.conversation_id:
        conv = db.execute(select(AIConversation).where(AIConversation.id == body.conversation_id)).scalar_one_or_none()
    else:
        conv = None
    if not conv:
        conv = AIConversation(title=body.prompt[:80], model_name=result["model"], context_entity=body.context_entity or {}, messages_json=[])
        db.add(conv)
    msgs = list(conv.messages_json or [])
    msgs.append({"role": "user", "content": body.prompt, "ts": utcnow().isoformat()})
    msgs.append({
        "role": "assistant",
        "content": result["answer"],
        "provenance": result["provenance"],
        "references": result["references"],
        "ts": utcnow().isoformat(),
    })
    conv.messages_json = msgs
    conv.model_name = result["model"]
    conv.updated_at = utcnow()
    db.commit()
    return {"conversation_id": conv.id, **result}


# ─── Global Search ────────────────────────────────────────────────────────────

@router.get("/search")
def global_search(q: str = "", db: Session = Depends(get_db)):
    ql = q.strip().lower()
    if not ql:
        return {"results": []}
    results = []
    for a in db.execute(select(Application).limit(200)).scalars().all():
        if ql in a.name.lower() or ql in (a.exe_path or "").lower():
            results.append({"type": "application", "id": a.id, "title": a.name, "subtitle": f"{a.active_connections} active conns", "route": "/applications"})
    for d in db.execute(select(DestinationIntel).limit(200)).scalars().all():
        if ql in d.ip.lower() or ql in (d.organization or "").lower() or ql in (d.reverse_dns or "").lower():
            results.append({"type": "destination", "id": d.ip, "title": d.ip, "subtitle": f"{d.classification} {d.organization}".strip(), "route": "/intelligence"})
    for f in db.execute(select(SecurityFinding).limit(100)).scalars().all():
        if ql in f.title.lower() or ql in f.entity_label.lower():
            results.append({"type": "finding", "id": f.id, "title": f.title, "subtitle": f"{f.severity} · {f.status}", "route": "/intelligence"})
    for inv in db.execute(select(Investigation).limit(50)).scalars().all():
        if ql in inv.title.lower():
            results.append({"type": "investigation", "id": inv.id, "title": inv.title, "subtitle": inv.status, "route": "/investigations"})
    return {"results": results[:30]}


# ─── Reports & Exports ────────────────────────────────────────────────────────

@router.get("/exports/{kind}")
def export_data(kind: str, fmt: str = "json", db: Session = Depends(get_db)):
    if kind == "connections":
        rows = [
            {
                "process": c.process_name, "pid": c.pid, "protocol": c.protocol,
                "local_ip": c.local_ip, "local_port": c.local_port,
                "remote_ip": c.remote_ip, "remote_port": c.remote_port,
                "state": c.state, "is_active": c.is_active, "provenance": c.provenance,
                "first_seen_at": c.first_seen_at.isoformat(), "last_seen_at": c.last_seen_at.isoformat(),
            }
            for c in db.execute(select(ConnectionRecord).order_by(desc(ConnectionRecord.last_seen_at)).limit(2000)).scalars().all()
        ]
    elif kind == "applications":
        rows = [
            {
                "name": a.name, "exe_path": a.exe_path, "active_connections": a.active_connections,
                "unique_destinations": a.unique_destinations, "provenance": a.provenance,
                "first_seen_at": a.first_seen_at.isoformat(), "last_seen_at": a.last_seen_at.isoformat(),
            }
            for a in db.execute(select(Application).order_by(desc(Application.active_connections))).scalars().all()
        ]
    elif kind == "findings":
        rows = [
            {
                "rule_id": f.rule_id, "title": f.title, "severity": f.severity,
                "status": f.status, "entity": f.entity_label, "explanation": f.explanation,
                "provenance": f.provenance, "first_seen_at": f.first_seen_at.isoformat(),
            }
            for f in db.execute(select(SecurityFinding).order_by(desc(SecurityFinding.last_seen_at))).scalars().all()
        ]
    elif kind == "summary":
        ov = get_overview(db)
        if fmt == "html":
            html = f"""<!doctype html><html><head><meta charset="utf-8"><title>NetSpectre Report</title>
            <style>body{{font-family:system-ui,sans-serif;background:#080D14;color:#E7EFF7;padding:32px;max-width:960px;margin:auto}}
            h1{{color:#39D8ED}}table{{width:100%;border-collapse:collapse;margin-top:16px}}
            th,td{{padding:8px 12px;border-bottom:1px solid #223243;text-align:left;font-size:13px}}
            .badge{{background:#162330;padding:4px 10px;border-radius:99px;font-size:12px;color:#47E3A1}}</style></head>
            <body><h1>NetSpectre Network Observatory Report</h1>
            <p><span class="badge">Provenance: {ov['provenance'].upper()}</span> Generated: {ov['server_time']}</p>
            <table><tr><th>Metric</th><th>Value</th></tr>
            <tr><td>Active Applications</td><td>{ov['metrics']['active_applications']}</td></tr>
            <tr><td>Active Connections</td><td>{ov['metrics']['active_connections']}</td></tr>
            <tr><td>Public Destinations</td><td>{ov['metrics']['unique_public_destinations']}</td></tr>
            <tr><td>Open Findings</td><td>{ov['metrics']['open_findings']}</td></tr>
            <tr><td>Per-App Bandwidth</td><td>Unavailable in unprivileged polling mode</td></tr></table>
            <h2>Top Applications</h2><table><tr><th>Application</th><th>Active Conns</th><th>Destinations</th></tr>
            {''.join(f"<tr><td>{a['name']}</td><td>{a['active_connections']}</td><td>{a['unique_destinations']}</td></tr>" for a in ov['top_apps'])}
            </table></body></html>"""
            return HTMLResponse(content=html, headers={"Content-Disposition": "attachment; filename=netspectre-report.html"})
        return JSONResponse(content=ov, headers={"Content-Disposition": "attachment; filename=netspectre-summary.json"})
    else:
        raise HTTPException(status_code=400, detail="Unsupported export kind")

    if fmt == "csv":
        buf = io.StringIO()
        if rows:
            w = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
        return PlainTextResponse(
            content=buf.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename=netspectre-{kind}.csv"},
        )
    return JSONResponse(
        content={"kind": kind, "generated_at": utcnow().isoformat(), "count": len(rows), "data": rows},
        headers={"Content-Disposition": f"attachment; filename=netspectre-{kind}.json"},
    )


# ─── Settings, Preferences & Privacy Center ───────────────────────────────────

@router.get("/preferences")
def get_preferences(db: Session = Depends(get_db)):
    rows = db.execute(select(UserPreference)).scalars().all()
    return {"preferences": {r.key: r.value_json for r in rows}}


@router.put("/preferences/{key}")
def put_preference(key: str, body: PreferenceUpdate, db: Session = Depends(get_db)):
    pref = db.execute(select(UserPreference).where(UserPreference.key == key)).scalar_one_or_none()
    if not pref:
        pref = UserPreference(key=key, value_json=body.value, updated_at=utcnow())
        db.add(pref)
    else:
        pref.value_json = body.value
        pref.updated_at = utcnow()
    db.commit()
    return {"ok": True, "key": key}


@router.get("/diagnostics")
def get_diagnostics(db: Session = Depends(get_db)):
    return {
        "counts": {
            "agents": db.execute(select(func.count(Agent.id))).scalar() or 0,
            "applications": db.execute(select(func.count(Application.id))).scalar() or 0,
            "processes": db.execute(select(func.count(ProcessInstance.id))).scalar() or 0,
            "connections": db.execute(select(func.count(ConnectionRecord.id))).scalar() or 0,
            "events": db.execute(select(func.count(ConnectionEvent.id))).scalar() or 0,
            "traffic_samples": db.execute(select(func.count(TrafficSample.id))).scalar() or 0,
            "snapshots": db.execute(select(func.count(HistoricalSnapshot.id))).scalar() or 0,
            "destinations": db.execute(select(func.count(DestinationIntel.ip))).scalar() or 0,
            "findings": db.execute(select(func.count(SecurityFinding.id))).scalar() or 0,
            "investigations": db.execute(select(func.count(Investigation.id))).scalar() or 0,
        },
        "audit_logs": [
            {"action": l.action, "actor": l.actor, "detail": l.detail_json, "created_at": l.created_at.isoformat()}
            for l in db.execute(select(AuditLog).order_by(desc(AuditLog.created_at)).limit(30)).scalars().all()
        ],
    }


@router.post("/privacy/purge")
def purge_all_data(db: Session = Depends(get_db)):
    for tbl in (
        ConnectionEvent, TrafficSample, HistoricalSnapshot, ConnectionRecord,
        ProcessInstance, Application, NetworkInterface, DestinationIntel,
        SecurityFinding, AlertRecord, CaptureImport, MonitoringSession,
    ):
        db.execute(delete(tbl))
    _audit(db, "privacy.purge", {"scope": "all_telemetry"})
    db.commit()
    return {"ok": True, "message": "All recorded telemetry data purged."}


@router.post("/agents/{agent_id}/revoke")
def revoke_agent(agent_id: str, db: Session = Depends(get_db)):
    """Revoke an agent's credentials immediately without deleting its historical telemetry."""
    agent = db.execute(select(Agent).where(Agent.id == agent_id)).scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    agent.status = "revoked"
    agent.desired_state = "stop"
    agent.token_hash = hash_token(generate_agent_token())  # rotate hash to invalidate old token
    _audit(db, "agent.revoked", {"agent_id": agent_id, "name": agent.name})
    db.commit()
    return {"ok": True, "id": agent_id, "status": "revoked"}


# ─── WebSocket Real-Time Stream (UI + Render Outbound Agent Gateway) ─────────

@router.websocket("/ws/agent")
async def websocket_agent_gateway(ws: WebSocket):
    """Authenticated outbound WebSocket gateway for native endpoint agents (Render cloud control plane)."""
    auth = ws.headers.get("authorization") or ""
    token = ""
    if auth.lower().startswith("bearer "):
        token = auth[7:].strip()
    elif ws.query_params.get("token"):
        token = ws.query_params["token"].strip()

    if not token:
        await ws.close(code=4401, reason="Missing agent bearer token")
        return

    token_h = hash_token(token)
    with SessionLocal() as db:
        agent = db.execute(select(Agent).where(Agent.token_hash == token_h)).scalar_one_or_none()
        if not agent or agent.status == "revoked":
            await ws.close(code=4403, reason="Invalid or revoked agent token")
            return
        agent_id = agent.id
        desired_state = agent.desired_state
        interval_ms = agent.sampling_interval_ms

    await ws.accept()
    await ws.send_text(json.dumps({
        "type": "welcome",
        "agent_id": agent_id,
        "desired_state": desired_state,
        "sampling_interval_ms": interval_ms,
        "server_time": utcnow().isoformat(),
    }))
    try:
        while True:
            raw = await ws.receive_text()
            payload = json.loads(raw)
            msg_type = payload.get("type", "batch")
            if msg_type == "ping":
                await ws.send_text(json.dumps({"type": "pong", "server_time": utcnow().isoformat()}))
                continue
            with SessionLocal() as db:
                agent = db.execute(select(Agent).where(Agent.id == agent_id)).scalar_one_or_none()
                if not agent or agent.status == "revoked":
                    await ws.close(code=4403, reason="Agent revoked")
                    return
                if msg_type == "batch":
                    batch = TelemetryBatch.model_validate(payload.get("data", payload))
                    res = ingest_batch(db, agent, batch)
                    await hub.broadcast({"event_type": "traffic.sampled", "timestamp": utcnow().isoformat(), "payload": res})
                    await ws.send_text(json.dumps({
                        "type": "ack",
                        "sequence": res["sequence"],
                        "desired_state": agent.desired_state,
                        "sampling_interval_ms": agent.sampling_interval_ms,
                    }))
    except WebSocketDisconnect:
        pass
    except Exception:
        await ws.close(code=1011)


@router.websocket("/ws/live")
async def websocket_live(ws: WebSocket):
    await hub.connect(ws)
    try:
        await ws.send_text(json.dumps({
            "schema_version": "1.0",
            "event_type": "system.connected",
            "timestamp": utcnow().isoformat(),
            "provenance": "live",
            "payload": {"message": "NetSpectre live event channel ready"},
        }))
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text(json.dumps({"event_type": "pong", "timestamp": utcnow().isoformat()}))
    except WebSocketDisconnect:
        await hub.disconnect(ws)
    except Exception:
        await hub.disconnect(ws)


# ─── Render-Native Cloud Infrastructure Monitor ──────────────────────────────

@router.get("/cloud/runtime-diagnostics")
def runtime_diagnostics_endpoint():
    from app.services.runtime_diagnostics import diagnostics
    return diagnostics()


@router.get("/cloud/health")
def cloud_health_endpoint(db: Session = Depends(get_db)):
    from app.services.cloud_monitor import evaluate_cloud_health
    return evaluate_cloud_health(db, ws_clients=len(hub._clients))


@router.get("/cloud/overview")
def cloud_overview(db: Session = Depends(get_db)):
    from app.services.cloud_monitor import get_cloud_overview
    return get_cloud_overview(db, ws_clients=len(hub._clients))


@router.get("/cloud/targets")
def list_cloud_targets(db: Session = Depends(get_db)):
    from app.models import CloudMonitorTarget
    from app.services.cloud_monitor import ensure_default_targets, to_utc_iso
    ensure_default_targets(db)
    rows = db.execute(select(CloudMonitorTarget).order_by(CloudMonitorTarget.name)).scalars().all()
    return {
        "targets": [
            {
                "id": t.id,
                "name": t.name,
                "target_type": t.target_type,
                "endpoint": t.endpoint,
                "expected_status": t.expected_status,
                "interval_seconds": t.interval_seconds,
                "timeout_seconds": t.timeout_seconds,
                "enabled": t.enabled,
                "region_label": t.region_label,
                "description": t.description,
                "last_status": t.last_status,
                "last_latency_ms": t.last_latency_ms,
                "last_error": t.last_error,
                "last_checked_at": to_utc_iso(t.last_checked_at),
            }
            for t in rows
        ]
    }


@router.post("/cloud/targets")
def create_cloud_target(payload: dict[str, Any], db: Session = Depends(get_db)):
    from app.models import CloudMonitorTarget
    name = str(payload.get("name") or "").strip()
    endpoint = str(payload.get("endpoint") or "").strip()
    target_type = str(payload.get("target_type") or "http").strip().lower()
    if not name or not endpoint:
        raise HTTPException(status_code=400, detail="Target name and endpoint are required")
    if target_type not in ("http", "dns", "tcp"):
        raise HTTPException(status_code=400, detail="target_type must be http, dns, or tcp")
    row = CloudMonitorTarget(
        name=name[:160],
        target_type=target_type,
        endpoint=endpoint[:512],
        expected_status=int(payload.get("expected_status") or 200),
        interval_seconds=max(int(payload.get("interval_seconds") or 60), 15),
        timeout_seconds=min(max(int(payload.get("timeout_seconds") or 5), 2), 10),
        enabled=bool(payload.get("enabled", True)),
        region_label=str(payload.get("region_label") or "Global")[:128],
        description=str(payload.get("description") or ""),
        last_status="unknown",
    )
    db.add(row)
    _audit(db, "cloud_target.created", {"name": row.name, "type": row.target_type, "endpoint": row.endpoint})
    db.commit()
    db.refresh(row)
    return {"ok": True, "id": row.id}


@router.patch("/cloud/targets/{target_id}")
def update_cloud_target(target_id: str, payload: dict[str, Any], db: Session = Depends(get_db)):
    from app.models import CloudMonitorTarget
    row = db.execute(select(CloudMonitorTarget).where(CloudMonitorTarget.id == target_id)).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Monitoring target not found")
    for k in ("name", "endpoint", "region_label", "description"):
        if k in payload and payload[k] is not None:
            setattr(row, k, str(payload[k]).strip())
    if "enabled" in payload:
        row.enabled = bool(payload["enabled"])
    if "interval_seconds" in payload:
        row.interval_seconds = max(int(payload["interval_seconds"]), 15)
    if "timeout_seconds" in payload:
        row.timeout_seconds = min(max(int(payload["timeout_seconds"]), 2), 10)
    db.commit()
    return {"ok": True, "id": row.id}


@router.delete("/cloud/targets/{target_id}")
def delete_cloud_target(target_id: str, db: Session = Depends(get_db)):
    from app.models import CloudMonitorTarget
    row = db.execute(select(CloudMonitorTarget).where(CloudMonitorTarget.id == target_id)).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Monitoring target not found")
    db.delete(row)
    _audit(db, "cloud_target.deleted", {"id": target_id, "name": row.name})
    db.commit()
    return {"ok": True, "deleted_id": target_id}


@router.post("/cloud/targets/{target_id}/probe")
def probe_cloud_target(target_id: str, db: Session = Depends(get_db)):
    from app.models import CloudMonitorTarget
    from app.services.cloud_monitor import run_single_probe, to_utc_iso
    row = db.execute(select(CloudMonitorTarget).where(CloudMonitorTarget.id == target_id)).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Monitoring target not found")
    res = run_single_probe(db, row)
    return {
        "ok": True,
        "status": res.status,
        "latency_ms": res.latency_ms,
        "status_code": res.status_code,
        "resolved_ip": res.resolved_ip,
        "error": res.error,
        "checked_at": to_utc_iso(res.checked_at),
    }


@router.post("/cloud/probe-all")
def probe_all_cloud_targets(db: Session = Depends(get_db)):
    from app.services.cloud_monitor import run_cloud_monitor_cycle
    res = run_cloud_monitor_cycle(db, worker_name="netspectre-embedded-worker", mode="embedded_scheduler", force=True)
    return {"ok": True, **res}


@router.get("/cloud/probes")
def list_cloud_probes(target_id: str = "", limit: int = Query(default=100, le=500), db: Session = Depends(get_db)):
    from app.models import CloudProbeResult
    from app.services.cloud_monitor import to_utc_iso
    stmt = select(CloudProbeResult)
    if target_id:
        stmt = stmt.where(CloudProbeResult.target_id == target_id)
    rows = db.execute(stmt.order_by(desc(CloudProbeResult.checked_at)).limit(limit)).scalars().all()
    return {
        "probes": [
            {
                "id": p.id,
                "target_id": p.target_id,
                "status": p.status,
                "latency_ms": p.latency_ms,
                "status_code": p.status_code,
                "resolved_ip": p.resolved_ip,
                "error": p.error,
                "checked_at": to_utc_iso(p.checked_at),
            }
            for p in rows
        ]
    }
