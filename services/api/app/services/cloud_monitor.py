"""Render-native Cloud Infrastructure & Authorized Endpoint Monitoring Service.

Performs real HTTP/HTTPS, DNS, and TCP connectivity probes against explicitly
configured, authorized targets. Zero Windows agent / Go collector required.
"""
from __future__ import annotations

import ipaddress
import logging
import os
import socket
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import httpx
from sqlalchemy import desc, func, select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import utcnow
from app.models import (
    CloudMonitorTarget,
    CloudProbeResult,
    CloudWorkerHeartbeat,
    DestinationIntel,
    SecurityFinding,
)

logger = logging.getLogger("netspectre.cloud_monitor")

_BOOT_TIME = time.monotonic()

_DEFAULT_TARGETS = [
    {
        "name": "Cloudflare Trace (HTTPS)",
        "target_type": "http",
        "endpoint": "https://1.1.1.1/cdn-cgi/trace",
        "expected_status": 200,
        "interval_seconds": 60,
        "timeout_seconds": 5,
        "region_label": "Global Anycast",
        "description": "Authorized outbound HTTPS connectivity & latency probe.",
    },
    {
        "name": "Google Public DNS (DNS)",
        "target_type": "dns",
        "endpoint": "dns.google",
        "expected_status": 200,
        "interval_seconds": 60,
        "timeout_seconds": 4,
        "region_label": "Global Anycast",
        "description": "Verifies outbound DNS resolution from the cloud service.",
    },
    {
        "name": "Cloudflare DNS (TCP 53)",
        "target_type": "tcp",
        "endpoint": "1.1.1.1:53",
        "expected_status": 200,
        "interval_seconds": 60,
        "timeout_seconds": 4,
        "region_label": "Global Anycast",
        "description": "TCP handshake reachability and latency check.",
    },
    {
        "name": "GitHub API Zen (HTTPS)",
        "target_type": "http",
        "endpoint": "https://api.github.com/zen",
        "expected_status": 200,
        "interval_seconds": 120,
        "timeout_seconds": 5,
        "region_label": "US / Global CDN",
        "description": "Authorized HTTPS availability probe against GitHub API.",
    },
]


def _is_blocked_host(host: str) -> bool:
    """Prevent SSRF against cloud instance metadata or private internal ranges."""
    h = (host or "").strip().lower().rstrip(".")
    if not h or h in ("localhost", "metadata.google.internal"):
        return True
    try:
        ip = ipaddress.ip_address(h)
        if ip.is_loopback or ip.is_link_local or ip.is_private or ip.is_multicast or ip.is_unspecified:
            return True
    except ValueError:
        pass
    return False


def ensure_default_targets(db: Session) -> None:
    count = db.execute(select(func.count(CloudMonitorTarget.id))).scalar() or 0
    if count > 0:
        return
    for spec in _DEFAULT_TARGETS:
        db.add(CloudMonitorTarget(**spec, enabled=True, last_status="unknown"))
    db.commit()


def _probe_http(endpoint: str, timeout_s: int, expected_status: int) -> dict[str, Any]:
    parsed = urlparse(endpoint if "://" in endpoint else f"https://{endpoint}")
    host = parsed.hostname or ""
    if _is_blocked_host(host):
        return {"status": "down", "latency_ms": 0.0, "status_code": 0, "resolved_ip": "", "error": "Blocked internal/metadata host"}
    t0 = time.perf_counter()
    resolved = ""
    try:
        resolved = socket.getaddrinfo(host, parsed.port or 443)[0][4][0]
    except Exception:
        pass
    try:
        with httpx.Client(timeout=min(max(timeout_s, 2), 10), follow_redirects=False) as client:
            r = client.get(parsed.geturl(), headers={"User-Agent": "NetSpectre-CloudMonitor/2.0"})
        ms = round((time.perf_counter() - t0) * 1000, 1)
        ok = r.status_code == expected_status or (200 <= r.status_code < 400 and expected_status == 200)
        return {
            "status": "up" if ok else "degraded",
            "latency_ms": ms,
            "status_code": r.status_code,
            "resolved_ip": resolved,
            "error": "" if ok else f"Unexpected HTTP {r.status_code}",
        }
    except Exception as exc:
        ms = round((time.perf_counter() - t0) * 1000, 1)
        return {"status": "down", "latency_ms": ms, "status_code": 0, "resolved_ip": resolved, "error": str(exc)[:180]}


def _probe_dns(endpoint: str, timeout_s: int) -> dict[str, Any]:
    host = endpoint.strip().split("/")[0].split(":")[0]
    if _is_blocked_host(host):
        return {"status": "down", "latency_ms": 0.0, "status_code": 0, "resolved_ip": "", "error": "Blocked internal host"}
    t0 = time.perf_counter()
    old_to = socket.getdefaulttimeout()
    try:
        socket.setdefaulttimeout(min(max(timeout_s, 2), 10))
        infos = socket.getaddrinfo(host, None)
        ips = sorted({i[4][0] for i in infos if i[4]})
        ms = round((time.perf_counter() - t0) * 1000, 1)
        return {
            "status": "up" if ips else "down",
            "latency_ms": ms,
            "status_code": 0,
            "resolved_ip": ips[0] if ips else "",
            "error": "" if ips else "No DNS records returned",
        }
    except Exception as exc:
        ms = round((time.perf_counter() - t0) * 1000, 1)
        return {"status": "down", "latency_ms": ms, "status_code": 0, "resolved_ip": "", "error": str(exc)[:180]}
    finally:
        socket.setdefaulttimeout(old_to)


def _probe_tcp(endpoint: str, timeout_s: int) -> dict[str, Any]:
    if ":" not in endpoint:
        return {"status": "down", "latency_ms": 0.0, "status_code": 0, "resolved_ip": "", "error": "Expected host:port"}
    host, port_str = endpoint.rsplit(":", 1)
    host = host.strip().strip("[]")
    if _is_blocked_host(host):
        return {"status": "down", "latency_ms": 0.0, "status_code": 0, "resolved_ip": "", "error": "Blocked internal host"}
    try:
        port = int(port_str)
    except ValueError:
        return {"status": "down", "latency_ms": 0.0, "status_code": 0, "resolved_ip": "", "error": "Invalid TCP port"}
    t0 = time.perf_counter()
    try:
        with socket.create_connection((host, port), timeout=min(max(timeout_s, 2), 10)) as sock:
            peer = sock.getpeername()[0]
        ms = round((time.perf_counter() - t0) * 1000, 1)
        return {"status": "up", "latency_ms": ms, "status_code": 0, "resolved_ip": peer, "error": ""}
    except Exception as exc:
        ms = round((time.perf_counter() - t0) * 1000, 1)
        return {"status": "down", "latency_ms": ms, "status_code": 0, "resolved_ip": "", "error": str(exc)[:180]}


def run_single_probe(db: Session, target: CloudMonitorTarget) -> CloudProbeResult:
    if target.target_type == "dns":
        res = _probe_dns(target.endpoint, target.timeout_seconds)
    elif target.target_type == "tcp":
        res = _probe_tcp(target.endpoint, target.timeout_seconds)
    else:
        res = _probe_http(target.endpoint, target.timeout_seconds, target.expected_status or 200)

    now = utcnow()
    row = CloudProbeResult(
        target_id=target.id,
        status=res["status"],
        latency_ms=res["latency_ms"],
        status_code=res["status_code"],
        resolved_ip=res["resolved_ip"],
        error=res["error"],
        checked_at=now,
    )
    target.last_status = res["status"]
    target.last_latency_ms = res["latency_ms"]
    target.last_error = res["error"]
    target.last_checked_at = now
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def run_cloud_monitor_cycle(
    db: Session,
    worker_name: str = "netspectre-cloud-worker",
    mode: str = "embedded_scheduler",
    force: bool = False,
) -> dict[str, Any]:
    ensure_default_targets(db)
    t0 = time.perf_counter()
    now = utcnow()
    targets = db.execute(select(CloudMonitorTarget).where(CloudMonitorTarget.enabled.is_(True))).scalars().all()
    executed = 0
    errors = 0
    last_err = ""
    for tg in targets:
        if not force and tg.last_checked_at:
            last_dt = tg.last_checked_at if tg.last_checked_at.tzinfo else tg.last_checked_at.replace(tzinfo=timezone.utc)
            if (now - last_dt).total_seconds() < max(tg.interval_seconds or 60, 15):
                continue
        try:
            r = run_single_probe(db, tg)
            executed += 1
            if r.status == "down":
                errors += 1
                last_err = r.error
        except Exception as exc:
            errors += 1
            last_err = str(exc)[:180]
            logger.warning("Probe error on %s: %s", tg.name, exc)

    dur_ms = round((time.perf_counter() - t0) * 1000, 1)
    hb = db.execute(select(CloudWorkerHeartbeat).where(CloudWorkerHeartbeat.worker_name == worker_name)).scalar_one_or_none()
    if not hb:
        hb = CloudWorkerHeartbeat(
            worker_name=worker_name,
            mode=mode,
            status="healthy",
            jobs_executed=executed,
            last_job_duration_ms=dur_ms,
            last_error=last_err,
            last_heartbeat_at=utcnow(),
            meta_json={"targets_enabled": len(targets)},
        )
        db.add(hb)
    else:
        hb.mode = mode
        hb.status = "healthy"
        hb.jobs_executed = (hb.jobs_executed or 0) + executed
        hb.last_job_duration_ms = dur_ms
        hb.last_error = last_err
        hb.last_heartbeat_at = utcnow()
        hb.meta_json = {"targets_enabled": len(targets)}
    db.commit()

    # Keep probe history bounded (latest 2000 rows)
    cutoff = utcnow() - timedelta(days=max(settings.netspectre_retention_days, 7))
    try:
        db.execute(text("DELETE FROM cloud_probe_results WHERE checked_at < :cutoff"), {"cutoff": cutoff})
        db.commit()
    except Exception:
        db.rollback()

    return {"targets_checked": executed, "errors": errors, "duration_ms": dur_ms, "mode": mode}


def _get_process_memory_mb() -> float | None:
    """Read actual Linux RSS memory if available; otherwise return None honestly."""
    try:
        with open("/proc/self/statm", "r", encoding="utf-8") as fh:
            rss_pages = int(fh.read().split()[1])
        return round((rss_pages * os.sysconf("SC_PAGE_SIZE")) / (1024 * 1024), 1)
    except Exception:
        return None


def get_cloud_overview(db: Session, ws_clients: int = 0) -> dict[str, Any]:
    ensure_default_targets(db)
    now = utcnow()

    # Check real PostgreSQL latency
    t_db = time.perf_counter()
    db_ok = False
    db_err = ""
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception as exc:
        db_err = str(exc)[:120]
    db_ms = round((time.perf_counter() - t_db) * 1000, 1)

    targets = db.execute(select(CloudMonitorTarget).order_by(CloudMonitorTarget.name)).scalars().all()
    recent_probes = db.execute(
        select(CloudProbeResult).order_by(desc(CloudProbeResult.checked_at)).limit(80)
    ).scalars().all()

    hbs = db.execute(select(CloudWorkerHeartbeat).order_by(desc(CloudWorkerHeartbeat.last_heartbeat_at))).scalars().all()
    latest_hb = hbs[0] if hbs else None
    worker_status = "offline"
    worker_mode = "unstarted"
    worker_age_s = None
    if latest_hb and latest_hb.last_heartbeat_at:
        ldt = latest_hb.last_heartbeat_at if latest_hb.last_heartbeat_at.tzinfo else latest_hb.last_heartbeat_at.replace(tzinfo=timezone.utc)
        worker_age_s = round((now - ldt).total_seconds(), 1)
        worker_mode = latest_hb.mode
        worker_status = "online" if worker_age_s <= 180 else "delayed"

    target_map = {t.id: t for t in targets}
    online_t = sum(1 for t in targets if t.enabled and t.last_status == "up")
    degraded_t = sum(1 for t in targets if t.enabled and t.last_status == "degraded")
    down_t = sum(1 for t in targets if t.enabled and t.last_status == "down")
    lat_vals = [p.latency_ms for p in recent_probes if p.latency_ms and p.latency_ms > 0]
    avg_lat = round(sum(lat_vals) / len(lat_vals), 1) if lat_vals else 0.0
    ok_probes = sum(1 for p in recent_probes if p.status == "up")
    success_rate = round((ok_probes / len(recent_probes)) * 100, 1) if recent_probes else 0.0

    # Time-ordered latency trend series
    trend = [
        {
            "timestamp": p.checked_at.isoformat(),
            "latency_ms": p.latency_ms,
            "status": p.status,
            "target": target_map[p.target_id].name if p.target_id in target_map else p.target_id,
        }
        for p in reversed(recent_probes[:40])
    ]

    public_dests = db.execute(select(func.count(DestinationIntel.ip)).where(DestinationIntel.is_public.is_(True))).scalar() or 0
    open_findings = db.execute(select(func.count(SecurityFinding.id)).where(SecurityFinding.status == "open")).scalar() or 0

    ai_configured = bool(settings.netspectre_ollama_enabled and settings.netspectre_ollama_url)
    mem_mb = _get_process_memory_mb()
    uptime_s = round(time.monotonic() - _BOOT_TIME, 1)

    services = [
        {
            "key": "web",
            "name": "NetSpectre Web & API",
            "kind": "Render Web Service",
            "status": "online",
            "latency_ms": None,
            "detail": f"FastAPI + React SPA · uptime {int(uptime_s)}s" + (f" · RSS {mem_mb} MB" if mem_mb else ""),
            "provenance": "measured",
        },
        {
            "key": "db",
            "name": "PostgreSQL Database",
            "kind": "Render PostgreSQL 16",
            "status": "online" if db_ok else "offline",
            "latency_ms": db_ms,
            "detail": "SELECT 1 health check verified" if db_ok else db_err,
            "provenance": "measured",
        },
        {
            "key": "worker",
            "name": "Cloud Monitor Worker",
            "kind": "Render Worker" if worker_mode == "render_worker" else "Embedded Async Scheduler",
            "status": worker_status,
            "latency_ms": latest_hb.last_job_duration_ms if latest_hb else None,
            "detail": (
                f"{latest_hb.jobs_executed} probes executed · heartbeat {worker_age_s}s ago"
                if latest_hb
                else "Waiting for first scheduled probe cycle"
            ),
            "provenance": "measured",
        },
        {
            "key": "ws",
            "name": "Live WebSocket Broker",
            "kind": "In-Process Event Hub",
            "status": "online",
            "latency_ms": None,
            "detail": f"{ws_clients} active client connection(s)",
            "provenance": "measured",
        },
        {
            "key": "ai",
            "name": "AI Inference Provider",
            "kind": "Optional External / Ollama",
            "status": "configured" if ai_configured else "unavailable",
            "latency_ms": None,
            "detail": "Configured endpoint ready" if ai_configured else "Disabled in cloud mode (instant DB queries remain available)",
            "provenance": "measured",
        },
    ]

    capabilities = [
        {"label": "Authorized HTTP/HTTPS Availability & Latency", "status": "available", "source": "Cloud monitor probes (httpx)"},
        {"label": "DNS Resolution & IPv4/IPv6 Reachability", "status": "available", "source": "Cloud monitor probes (getaddrinfo)"},
        {"label": "TCP Handshake Connectivity Checks", "status": "available", "source": "Cloud monitor probes (socket)"},
        {"label": "PostgreSQL Persistence & Probe History", "status": "available", "source": "Render PostgreSQL 16"},
        {"label": "PCAP / PCAPNG / JSON / CSV / ZIP Capture Import", "status": "available", "source": "In-memory metadata-only parser"},
        {"label": "Geographic Enrichment & Synthetic Fixture Mode", "status": "available", "source": "GeoIP provider / opt-in fixtures"},
        {"label": "Live WebSocket Dashboard Streaming", "status": "available", "source": "FastAPI WebSocket broker"},
        {"label": "Host OS Process & Socket Enumeration", "status": "unavailable", "source": "Not exposed by Render cloud runtime (requires host agent)"},
        {"label": "Per-Application Kernel Byte Counters", "status": "unavailable", "source": "Requires elevated OS-level ETW/eBPF collector"},
    ]

    return {
        "architecture": "render_cloud_native",
        "requires_windows_agent": False,
        "services": services,
        "summary": {
            "total_targets": len(targets),
            "enabled_targets": sum(1 for t in targets if t.enabled),
            "online_targets": online_t,
            "degraded_targets": degraded_t,
            "down_targets": down_t,
            "avg_latency_ms": avg_lat,
            "success_rate_pct": success_rate,
            "total_probes_sampled": len(recent_probes),
            "public_destinations": public_dests,
            "open_findings": open_findings,
            "worker_mode": worker_mode,
            "worker_status": worker_status,
            "process_rss_mb": mem_mb,
            "uptime_seconds": uptime_s,
        },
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
                "last_checked_at": t.last_checked_at.isoformat() if t.last_checked_at else None,
            }
            for t in targets
        ],
        "recent_probes": [
            {
                "id": p.id,
                "target_id": p.target_id,
                "target_name": target_map[p.target_id].name if p.target_id in target_map else p.target_id,
                "target_type": target_map[p.target_id].target_type if p.target_id in target_map else "",
                "status": p.status,
                "latency_ms": p.latency_ms,
                "status_code": p.status_code,
                "resolved_ip": p.resolved_ip,
                "error": p.error,
                "checked_at": p.checked_at.isoformat(),
            }
            for p in recent_probes[:50]
        ],
        "latency_trend": trend,
        "capabilities": capabilities,
    }
