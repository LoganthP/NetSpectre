"""Collect only the Render service's own Linux process and network namespace."""
import os
import platform
import socket
from datetime import datetime, timezone

import psutil
from sqlalchemy.orm import Session

from app.core.security import generate_agent_token, hash_token, utcnow
from app.models import Agent, Device
from app.schemas import TelemetryBatch, ProcessPayload, ConnectionPayload, InterfacePayload
from app.services.ingestion import ingest_batch

# Stable identity for this single-service deployment, independent of container hostname.
DEVICE_ID = "fa8497a0-2b14-4f71-9a5f-c1b2c3d4e501"
AGENT_ID = "fa8497a0-2b14-4f71-9a5f-c1b2c3d4e502"


def collect_runtime():
    proc = psutil.Process(os.getpid())
    started = datetime.fromtimestamp(proc.create_time(), tz=timezone.utc)
    key = f"{proc.pid}:{started.isoformat()}"
    name = "NetSpectre API (Render)"
    process = ProcessPayload(pid=proc.pid, name=name, instance_key=key,
                             start_time=started, identity_valid=True)
    connections = []
    # Per-process access, not a scan of the underlying shared cloud host.
    for conn in proc.net_connections(kind="inet"):
        if not conn.laddr:
            continue
        protocol = ("tcp" if conn.type == socket.SOCK_STREAM else "udp") + (
            "6" if conn.family == socket.AF_INET6 else "4")
        connections.append(ConnectionPayload(
            protocol=protocol, local_ip=conn.laddr.ip, local_port=conn.laddr.port,
            remote_ip=conn.raddr.ip if conn.raddr else "*",
            remote_port=conn.raddr.port if conn.raddr else 0,
            state=conn.status, pid=proc.pid, process_instance_key=key,
            process_name=name, observation_method="render-process-socket-polling",
            is_listener=conn.status == "LISTEN"))
    interfaces = []
    stats = psutil.net_if_stats()
    all_counters = psutil.net_io_counters(pernic=True, nowrap=False)
    for index, iface in socket.if_nameindex():
        counters = all_counters.get(iface)
        if counters is None or iface not in stats:
            continue
        interfaces.append(InterfacePayload(
            index=index, name=iface, description="Render container network namespace",
            interface_type="loopback" if iface == "lo" else "other",
            status="up" if stats[iface].isup else "down",
            mtu=stats[iface].mtu, rx_bytes=counters.bytes_recv, tx_bytes=counters.bytes_sent,
            rx_packets=counters.packets_recv, tx_packets=counters.packets_sent,
            rx_errors=counters.errin, tx_errors=counters.errout, counters_valid=True))
    return process, connections, interfaces


def sample_runtime(db: Session, interval_ms: int = 2500):
    process, connections, interfaces = collect_runtime()
    now = utcnow()
    device = db.get(Device, DEVICE_ID)
    if device is None:
        device = Device(id=DEVICE_ID, hostname="Render service container", platform="linux",
                        arch=platform.machine(), os_version=platform.release())
        db.add(device)
        db.flush()
    device.last_seen_at = now
    agent = db.get(Agent, AGENT_ID)
    if agent is None:
        agent = Agent(id=AGENT_ID, device_id=DEVICE_ID, name="Render runtime (built-in)",
                      token_hash=hash_token(generate_agent_token()), agent_version="2.0.0",
                      status="offline", desired_state="active", sampling_interval_ms=interval_ms)
        db.add(agent)
        db.flush()
    if agent.desired_state != "active" or agent.status == "revoked":
        db.commit()
        return None
    batch = TelemetryBatch(agent_id=agent.id, sequence=agent.last_sequence + 1,
                           collected_at=now, interval_ms=interval_ms,
                           hostname=device.hostname, agent_version="2.0.0",
                           capabilities={"source": "render_runtime", "scope": "service_process_and_container_interfaces",
                                         "per_app_bandwidth": False},
                           processes=[process], connections=connections, interfaces=interfaces)
    return ingest_batch(db, agent, batch)
