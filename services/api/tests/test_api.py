import os
import pytest
from fastapi.testclient import TestClient

os.environ["DATABASE_URL"] = "sqlite:///./test_netspectre.db"

from app.core.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as c:
        yield c
    if os.path.exists("./test_netspectre.db"):
        try:
            os.remove("./test_netspectre.db")
        except OSError:
            pass


def test_health(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_enrollment_command_uses_configured_public_url(client, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "netspectre_public_url", "https://netspectre.onrender.com")
    response = client.post("/api/v1/agents/enrollment-codes", json={"label": "Render test"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["server_url"] == "https://netspectre.onrender.com"
    assert payload["command_windows"].startswith(".")
    assert "https://netspectre.onrender.com" in payload["command_windows"]
    assert "127.0.0.1:8083" not in payload["command_windows"]
    assert payload["command_windows"].endswith(f'-ConfigPath "$env:APPDATA\\NetSpectre\\render-agent.json"')
    assert f"-EnrollCode {payload['enrollment_code']}" in payload["command_windows"]
    assert payload["command_windows_restart"].endswith(
        '-ConfigPath "$env:APPDATA\\NetSpectre\\render-agent.json"'
    )
    assert "-EnrollCode" not in payload["command_windows_restart"]
    assert payload["command_linux"].startswith(
        "./agent/bin/netspectre-agent-linux --server https://netspectre.onrender.com --enroll-code "
    )

def test_cloud_monitor_timestamps_are_explicit_utc():
    from datetime import datetime, timezone
    from app.services.cloud_monitor import to_utc_iso

    naive_sqlite_time = datetime(2026, 12, 28, 21, 20, 0)
    aware_time = datetime(2026, 12, 28, 21, 20, 0, tzinfo=timezone.utc)
    expected = "2026-12-28T21:20:00Z"
    assert to_utc_iso(naive_sqlite_time) == expected
    assert to_utc_iso(aware_time) == expected
    assert to_utc_iso(None) is None


def test_unauthorized_ingest_rejected(client):
    r = client.post("/api/v1/ingest/batch", json={
        "agent_id": "fake",
        "collected_at": "2026-12-28T00:00:00Z",
    })
    assert r.status_code == 401


def test_full_enrollment_ingest_and_analytics_flow(client):
    # 1. Create enrollment code
    r = client.post("/api/v1/agents/enrollment-codes", json={"label": "Pytest Host"})
    assert r.status_code == 200
    code = r.json()["enrollment_code"]

    # 2. Enroll agent
    r = client.post("/api/v1/agents/enroll", json={
        "enrollment_code": code,
        "name": "Test Windows Agent",
        "hostname": "TEST-PC",
        "platform": "windows",
        "arch": "amd64",
        "os_version": "Windows 11",
        "capabilities": {"tcp_visibility": {"status": "available"}},
    })
    assert r.status_code == 200
    agent_id = r.json()["agent_id"]
    token = r.json()["agent_token"]

    # 3. Reuse of enrollment code must fail
    r_reuse = client.post("/api/v1/agents/enroll", json={
        "enrollment_code": code, "name": "Dup", "hostname": "X", "platform": "windows",
    })
    assert r_reuse.status_code == 403

    # 4. Ingest genuine-shaped batch
    headers = {"Authorization": f"Bearer {token}", "X-Agent-Id": agent_id}
    r = client.post("/api/v1/ingest/batch", headers=headers, json={
        "schema_version": "1.0",
        "agent_id": agent_id,
        "sequence": 1,
        "collected_at": "2026-12-28T10:00:00Z",
        "interval_ms": 2500,
        "provenance": "live",
        "processes": [{"pid": 1234, "ppid": 4, "name": "python.exe", "exe_path": "C:\\Python311\\python.exe", "instance_key": "1234:100", "identity_valid": True}],
        "connections": [
            {"protocol": "tcp4", "local_ip": "192.168.1.10", "local_port": 51000, "remote_ip": "93.184.216.34", "remote_port": 443, "state": "ESTABLISHED", "pid": 1234, "process_instance_key": "1234:100", "process_name": "python.exe", "exe_path": "C:\\Python311\\python.exe"},
            {"protocol": "tcp4", "local_ip": "127.0.0.1", "local_port": 51001, "remote_ip": "127.0.0.1", "remote_port": 8083, "state": "ESTABLISHED", "pid": 1234, "process_instance_key": "1234:100", "process_name": "python.exe", "exe_path": "C:\\Python311\\python.exe"},
        ],
        "interfaces": [
            {"index": 1, "name": "Wi-Fi", "interface_type": "wifi", "status": "up", "rx_bytes": 100000, "tx_bytes": 50000, "counters_valid": True}
        ],
    })
    assert r.status_code == 200
    assert r.json()["connections_active"] == 2

    # 5. Overview reflects real ingested records
    ov = client.get("/api/v1/overview").json()
    assert ov["metrics"]["active_connections"] == 2
    assert ov["metrics"]["unique_public_destinations"] == 1
    assert ov["metrics"]["per_app_bandwidth_available"] is False

    # 6. Topology has host -> app -> destination
    topo = client.get("/api/v1/topology").json()
    assert len(topo["nodes"]) >= 4
    assert len(topo["edges"]) >= 3

    # 7. Private/loopback IP classification never fakes geolocation
    dests = {d["ip"]: d for d in client.get("/api/v1/destinations").json()["destinations"]}
    assert dests["127.0.0.1"]["classification"] == "loopback"
    assert dests["127.0.0.1"]["latitude"] is None
    assert dests["93.184.216.34"]["is_public"] is True

    # 8. Capture import (JSON metadata-only)
    import io
    r_imp = client.post("/api/v1/imports", files={"file": ("sample.json", io.BytesIO(b'[{"protocol":"tcp4","local_ip":"10.0.0.2","local_port":4000,"remote_ip":"1.1.1.1","remote_port":443}]'), "application/json")})
    assert r_imp.status_code == 200
    assert r_imp.json()["flow_count"] == 1

    # 9. Exports work
    assert client.get("/api/v1/exports/connections?fmt=csv").status_code == 200
    assert client.get("/api/v1/exports/summary?fmt=html").status_code == 200

    # 10. Investigation persistence
    r_inv = client.post("/api/v1/investigations", json={"title": "Test Case", "description": "Verifying persistence"})
    assert r_inv.status_code == 200
    inv_id = r_inv.json()["id"]
    assert client.put(f"/api/v1/investigations/{inv_id}", json={"status": "investigating"}).status_code == 200


def test_render_runtime_collector_persists_real_samples(client):
    import os
    from app.core.database import SessionLocal
    from app.services.render_runtime import sample_runtime, collect_runtime, AGENT_ID
    from app.models import Agent, TrafficSample
    from sqlalchemy import select

    process, connections, interfaces = collect_runtime()
    assert process.pid == os.getpid()
    assert all(c.pid == process.pid for c in connections)
    assert all(i.rx_bytes >= 0 and i.tx_bytes >= 0 for i in interfaces)
    with SessionLocal() as db:
        first = sample_runtime(db)
        second = sample_runtime(db)
        assert second["sequence"] == first["sequence"] + 1
        assert db.get(Agent, AGENT_ID).capabilities_json["source"] == "render_runtime"
        if interfaces:
            assert db.execute(select(TrafficSample).where(TrafficSample.agent_id == AGENT_ID)).scalars().first()


def test_runtime_sampling_interval_and_loopback_analytics(client):
    from app.core.database import SessionLocal
    from app.services.render_runtime import sample_runtime, AGENT_ID
    from app.models import Agent
    with SessionLocal() as db:
        result = sample_runtime(db, interval_ms=2500)
        assert result is not None
        assert db.get(Agent, AGENT_ID).last_sequence == result["sequence"]
    response = client.get("/api/v1/analytics/traffic?minutes=30")
    assert response.status_code == 200
    series = response.json()["series"]
    assert all(row["timestamp"].endswith("+00:00") for row in series)
    assert [row["timestamp"] for row in series] == sorted(row["timestamp"] for row in series)


def test_render_topology_keeps_probe_observations_separate(client, monkeypatch):
    from app.core.database import SessionLocal
    from app.core.security import utcnow
    from app.models import CloudMonitorTarget, CloudProbeResult
    with SessionLocal() as db:
        now = utcnow()
        target = CloudMonitorTarget(name="Fixture probe", endpoint="https://example.com",
                                    target_type="http", enabled=True, last_status="up", last_checked_at=now)
        db.add(target)
        db.flush()
        db.add(CloudProbeResult(target_id=target.id, status="up", resolved_ip="1.1.1.1",
                                latency_ms=30, checked_at=now))
        db.commit()
    before = client.get("/api/v1/topology").json()
    monkeypatch.setenv("RENDER", "true")
    after = client.get("/api/v1/topology").json()
    assert after["total_connections_represented"] == before["total_connections_represented"]
    assert any(e["type"] == "probe" and e["target_name"] == "Fixture probe" for e in after["edges"])
    assert after["probe_observations_represented"] >= 1


def test_runtime_diagnostics_records_measured_samples(client):
    from app.services.runtime_diagnostics import record_sample
    record_sample({"sequence": 123}, 12.5)
    payload = client.get("/api/v1/cloud/runtime-diagnostics").json()
    assert payload["last_sequence"] == 123
    assert payload["collection_and_ingestion_p95_ms"] >= 0
    assert payload["sample_age_seconds"] >= 0
