import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.security import utcnow


def _uid() -> str:
    return str(uuid.uuid4())


AutoBigInt = BigInteger().with_variant(Integer, "sqlite")


class Device(Base):
    __tablename__ = "devices"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    hostname: Mapped[str] = mapped_column(String(255), index=True)
    platform: Mapped[str] = mapped_column(String(32))
    arch: Mapped[str] = mapped_column(String(32), default="amd64")
    os_version: Mapped[str] = mapped_column(String(128), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class EnrollmentCode(Base):
    __tablename__ = "enrollment_codes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    label: Mapped[str] = mapped_column(String(128), default="Local Host Agent")
    used: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Agent(Base):
    __tablename__ = "agents"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("devices.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(255))
    token_hash: Mapped[str] = mapped_column(String(64), index=True)
    agent_version: Mapped[str] = mapped_column(String(32), default="1.0.0")
    status: Mapped[str] = mapped_column(String(32), default="offline")  # online, paused, delayed, offline, revoked
    desired_state: Mapped[str] = mapped_column(String(32), default="active")  # active, paused, stop
    sampling_interval_ms: Mapped[int] = mapped_column(Integer, default=2500)
    last_sequence: Mapped[int] = mapped_column(BigInteger, default=0)
    backlog_size: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str] = mapped_column(Text, default="")
    capabilities_json: Mapped[dict] = mapped_column(JSON, default=dict)
    enrolled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MonitoringSession(Base):
    __tablename__ = "monitoring_sessions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id", ondelete="CASCADE"), index=True)
    label: Mapped[str] = mapped_column(String(255), default="Live Session")
    status: Mapped[str] = mapped_column(String(32), default="active")  # active, stopped
    provenance: Mapped[str] = mapped_column(String(32), default="live")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    snapshot_count: Mapped[int] = mapped_column(Integer, default=0)
    event_count: Mapped[int] = mapped_column(Integer, default=0)


class NetworkInterface(Base):
    __tablename__ = "interfaces"
    __table_args__ = (UniqueConstraint("agent_id", "if_index", name="uq_agent_if_index"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id", ondelete="CASCADE"), index=True)
    if_index: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(String(512), default="")
    interface_type: Mapped[str] = mapped_column(String(64), default="other")
    status: Mapped[str] = mapped_column(String(32), default="unknown")
    mac: Mapped[str] = mapped_column(String(64), default="")
    ips_json: Mapped[list] = mapped_column(JSON, default=list)
    mtu: Mapped[int] = mapped_column(Integer, default=0)
    link_speed_bps: Mapped[int] = mapped_column(BigInteger, default=0)
    last_rx_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    last_tx_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    last_rx_rate_bps: Mapped[float] = mapped_column(Float, default=0.0)
    last_tx_rate_bps: Mapped[float] = mapped_column(Float, default=0.0)
    rx_packets: Mapped[int] = mapped_column(BigInteger, default=0)
    tx_packets: Mapped[int] = mapped_column(BigInteger, default=0)
    rx_errors: Mapped[int] = mapped_column(BigInteger, default=0)
    tx_errors: Mapped[int] = mapped_column(BigInteger, default=0)
    counters_valid: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TrafficSample(Base):
    __tablename__ = "traffic_samples"
    __table_args__ = (Index("ix_traffic_agent_ts", "agent_id", "sampled_at"),)
    id: Mapped[int] = mapped_column(AutoBigInt, primary_key=True, autoincrement=True)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id", ondelete="CASCADE"))
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    if_index: Mapped[int] = mapped_column(Integer)
    if_name: Mapped[str] = mapped_column(String(255))
    rx_bytes_total: Mapped[int] = mapped_column(BigInteger, default=0)
    tx_bytes_total: Mapped[int] = mapped_column(BigInteger, default=0)
    rx_rate_bps: Mapped[float] = mapped_column(Float, default=0.0)
    tx_rate_bps: Mapped[float] = mapped_column(Float, default=0.0)
    counter_reset: Mapped[bool] = mapped_column(Boolean, default=False)
    provenance: Mapped[str] = mapped_column(String(32), default="live")
    sampled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Application(Base):
    __tablename__ = "applications"
    __table_args__ = (UniqueConstraint("agent_id", "identity_key", name="uq_agent_app_key"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id", ondelete="CASCADE"), index=True)
    identity_key: Mapped[str] = mapped_column(String(512))
    name: Mapped[str] = mapped_column(String(255), index=True)
    exe_path: Mapped[str] = mapped_column(Text, default="")
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    active_connections: Mapped[int] = mapped_column(Integer, default=0)
    total_observations: Mapped[int] = mapped_column(Integer, default=0)
    unique_destinations: Mapped[int] = mapped_column(Integer, default=0)
    provenance: Mapped[str] = mapped_column(String(32), default="live")


class ProcessInstance(Base):
    __tablename__ = "process_instances"
    __table_args__ = (UniqueConstraint("agent_id", "instance_key", name="uq_agent_proc_key"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id", ondelete="CASCADE"), index=True)
    application_id: Mapped[str] = mapped_column(String(36), ForeignKey("applications.id", ondelete="CASCADE"), index=True)
    instance_key: Mapped[str] = mapped_column(String(128))
    pid: Mapped[int] = mapped_column(Integer)
    ppid: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str] = mapped_column(String(255))
    exe_path: Mapped[str] = mapped_column(Text, default="")
    identity_valid: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    exited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ConnectionRecord(Base):
    __tablename__ = "connections"
    __table_args__ = (
        UniqueConstraint("agent_id", "conn_key", name="uq_agent_conn_key"),
        Index("ix_conn_agent_active", "agent_id", "is_active"),
        Index("ix_conn_remote_ip", "remote_ip"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id", ondelete="CASCADE"))
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    application_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("applications.id", ondelete="SET NULL"), index=True)
    conn_key: Mapped[str] = mapped_column(String(255))
    protocol: Mapped[str] = mapped_column(String(16))
    local_ip: Mapped[str] = mapped_column(String(64))
    local_port: Mapped[int] = mapped_column(Integer)
    remote_ip: Mapped[str] = mapped_column(String(64))
    remote_port: Mapped[int] = mapped_column(Integer)
    state: Mapped[str] = mapped_column(String(32))
    pid: Mapped[int] = mapped_column(Integer, default=0)
    process_instance_key: Mapped[str] = mapped_column(String(128), default="")
    process_name: Mapped[str] = mapped_column(String(255), default="")
    is_listener: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    observation_method: Mapped[str] = mapped_column(String(32), default="polling")
    provenance: Mapped[str] = mapped_column(String(32), default="live")
    observation_count: Mapped[int] = mapped_column(Integer, default=1)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ConnectionEvent(Base):
    __tablename__ = "connection_events"
    __table_args__ = (Index("ix_connevt_agent_ts", "agent_id", "occurred_at"),)
    id: Mapped[int] = mapped_column(AutoBigInt, primary_key=True, autoincrement=True)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id", ondelete="CASCADE"))
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    event_type: Mapped[str] = mapped_column(String(48))  # connection.observed, connection.updated, connection.closed, process.observed, process.exited
    conn_key: Mapped[str] = mapped_column(String(255), default="")
    application_name: Mapped[str] = mapped_column(String(255), default="")
    protocol: Mapped[str] = mapped_column(String(16), default="")
    local_endpoint: Mapped[str] = mapped_column(String(128), default="")
    remote_endpoint: Mapped[str] = mapped_column(String(128), default="")
    state: Mapped[str] = mapped_column(String(32), default="")
    pid: Mapped[int] = mapped_column(Integer, default=0)
    provenance: Mapped[str] = mapped_column(String(32), default="live")
    detail_json: Mapped[dict] = mapped_column(JSON, default=dict)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class HistoricalSnapshot(Base):
    __tablename__ = "historical_snapshots"
    __table_args__ = (Index("ix_snap_session_ts", "session_id", "captured_at"),)
    id: Mapped[int] = mapped_column(AutoBigInt, primary_key=True, autoincrement=True)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id", ondelete="CASCADE"))
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    sequence: Mapped[int] = mapped_column(BigInteger, default=0)
    app_count: Mapped[int] = mapped_column(Integer, default=0)
    active_connections: Mapped[int] = mapped_column(Integer, default=0)
    rx_rate_bps: Mapped[float] = mapped_column(Float, default=0.0)
    tx_rate_bps: Mapped[float] = mapped_column(Float, default=0.0)
    summary_json: Mapped[dict] = mapped_column(JSON, default=dict)
    provenance: Mapped[str] = mapped_column(String(32), default="live")
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DestinationIntel(Base):
    __tablename__ = "destination_intel"
    ip: Mapped[str] = mapped_column(String(64), primary_key=True)
    ip_version: Mapped[int] = mapped_column(Integer, default=4)
    classification: Mapped[str] = mapped_column(String(32), default="unknown")  # public, private, loopback, link_local, multicast
    is_public: Mapped[bool] = mapped_column(Boolean, default=False)
    reverse_dns: Mapped[str] = mapped_column(String(255), default="")
    asn: Mapped[str] = mapped_column(String(64), default="")
    organization: Mapped[str] = mapped_column(String(255), default="")
    country_code: Mapped[str] = mapped_column(String(8), default="")
    country_name: Mapped[str] = mapped_column(String(128), default="")
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    city: Mapped[str] = mapped_column(String(128), default="")
    region: Mapped[str] = mapped_column(String(128), default="")
    geo_source: Mapped[str] = mapped_column(String(64), default="")
    reputation_status: Mapped[str] = mapped_column(String(48), default="unavailable")
    reputation_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sources_json: Mapped[list] = mapped_column(JSON, default=list)
    limitations: Mapped[str] = mapped_column(Text, default="External enrichment disabled or not yet queried. IP geolocation is approximate and never identifies an individual person.")
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    enriched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SecurityFinding(Base):
    __tablename__ = "security_findings"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    rule_id: Mapped[str] = mapped_column(String(64), index=True)
    title: Mapped[str] = mapped_column(String(255))
    severity: Mapped[str] = mapped_column(String(32), index=True)  # informational, low, medium, high, critical, insufficient_evidence
    confidence: Mapped[str] = mapped_column(String(32), default="medium")
    status: Mapped[str] = mapped_column(String(32), default="open", index=True)  # open, acknowledged, investigating, dismissed, expected, resolved
    dismiss_reason: Mapped[str] = mapped_column(Text, default="")
    entity_type: Mapped[str] = mapped_column(String(32))  # application, connection, destination, agent
    entity_id: Mapped[str] = mapped_column(String(255))
    entity_label: Mapped[str] = mapped_column(String(255))
    explanation: Mapped[str] = mapped_column(Text)
    evidence_json: Mapped[dict] = mapped_column(JSON, default=dict)
    sources_json: Mapped[list] = mapped_column(JSON, default=list)
    recommended_steps_json: Mapped[list] = mapped_column(JSON, default=list)
    limitations: Mapped[str] = mapped_column(Text, default="Signal derived from polling-based socket observations; requires analyst review.")
    provenance: Mapped[str] = mapped_column(String(32), default="live")
    dedup_key: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AlertRule(Base):
    __tablename__ = "alert_rules"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    name: Mapped[str] = mapped_column(String(255))
    rule_type: Mapped[str] = mapped_column(String(64))  # new_app, new_destination, port_match, app_match, bandwidth_threshold, agent_offline
    condition_json: Mapped[dict] = mapped_column(JSON, default=dict)
    severity: Mapped[str] = mapped_column(String(32), default="informational")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    cooldown_seconds: Mapped[int] = mapped_column(Integer, default=300)
    last_triggered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AlertRecord(Base):
    __tablename__ = "alerts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    rule_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("alert_rules.id", ondelete="SET NULL"), nullable=True)
    severity: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(255))
    reason: Mapped[str] = mapped_column(Text)
    entity_label: Mapped[str] = mapped_column(String(255), default="")
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False)
    provenance: Mapped[str] = mapped_column(String(32), default="live")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MonitoringPolicy(Base):
    __tablename__ = "monitoring_policies"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="")
    policy_type: Mapped[str] = mapped_column(String(64))  # watchlist_ip, watch_app, expected_destination, new_destination, unexpected_port, unusual_listener, dest_diversity_threshold, app_activity_threshold, exclude_noise
    target: Mapped[str] = mapped_column(String(255))
    app_scope: Mapped[str] = mapped_column(String(255), default="")
    dest_scope: Mapped[str] = mapped_column(String(255), default="")
    severity: Mapped[str] = mapped_column(String(32), default="medium")
    evaluation_window_s: Mapped[int] = mapped_column(Integer, default=300)
    suppression_seconds: Mapped[int] = mapped_column(Integer, default=300)
    condition_json: Mapped[dict] = mapped_column(JSON, default=dict)
    match_count: Mapped[int] = mapped_column(Integer, default=0)
    last_matched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_evaluated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Investigation(Base):
    __tablename__ = "investigations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="")
    objective: Mapped[str] = mapped_column(Text, default="")
    scope: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(32), default="medium")
    stage: Mapped[str] = mapped_column(String(32), default="collect")
    status: Mapped[str] = mapped_column(String(32), default="open")  # open, investigating, monitoring, resolved, archived
    board_json: Mapped[dict] = mapped_column(JSON, default=lambda: {"nodes": [], "edges": []})
    notes_json: Mapped[list] = mapped_column(JSON, default=list)
    hypotheses_json: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CaptureImport(Base):
    __tablename__ = "capture_imports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    parent_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    filename: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(255), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(64), default="general")
    tags_json: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[str] = mapped_column(Text, default="")
    file_format: Mapped[str] = mapped_column(String(32))  # pcap, pcapng, json, csv, zip
    status: Mapped[str] = mapped_column(String(32), default="completed")
    sha256: Mapped[str] = mapped_column(String(64), default="", index=True)
    size_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    import_duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    packet_count: Mapped[int] = mapped_column(Integer, default=0)
    flow_count: Mapped[int] = mapped_column(Integer, default=0)
    protocol_summary_json: Mapped[dict] = mapped_column(JSON, default=dict)
    archive_meta_json: Mapped[dict] = mapped_column(JSON, default=dict)
    flows_json: Mapped[list] = mapped_column(JSON, default=list)
    provenance: Mapped[str] = mapped_column(String(32), default="imported")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AIConversation(Base):
    __tablename__ = "ai_conversations"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    title: Mapped[str] = mapped_column(String(255), default="Analysis Session")
    context_entity: Mapped[dict] = mapped_column(JSON, default=dict)
    messages_json: Mapped[list] = mapped_column(JSON, default=list)
    model_name: Mapped[str] = mapped_column(String(128), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UserPreference(Base):
    __tablename__ = "preferences"
    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    value_json: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(AutoBigInt, primary_key=True, autoincrement=True)
    action: Mapped[str] = mapped_column(String(128), index=True)
    actor: Mapped[str] = mapped_column(String(128), default="local-user")
    detail_json: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CloudMonitorTarget(Base):
    __tablename__ = "cloud_monitor_targets"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    name: Mapped[str] = mapped_column(String(160))
    target_type: Mapped[str] = mapped_column(String(16), default="http")  # http | dns | tcp
    endpoint: Mapped[str] = mapped_column(String(512))
    expected_status: Mapped[int] = mapped_column(Integer, default=200)
    interval_seconds: Mapped[int] = mapped_column(Integer, default=60)
    timeout_seconds: Mapped[int] = mapped_column(Integer, default=5)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    region_label: Mapped[str] = mapped_column(String(128), default="Global")
    description: Mapped[str] = mapped_column(Text, default="")
    last_status: Mapped[str] = mapped_column(String(24), default="unknown")  # up | degraded | down | unknown
    last_latency_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default="")
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CloudProbeResult(Base):
    __tablename__ = "cloud_probe_results"
    id: Mapped[int] = mapped_column(AutoBigInt, primary_key=True, autoincrement=True)
    target_id: Mapped[str] = mapped_column(String(36), ForeignKey("cloud_monitor_targets.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(24), default="up")
    latency_ms: Mapped[float] = mapped_column(Float, default=0.0)
    status_code: Mapped[int] = mapped_column(Integer, default=0)
    resolved_ip: Mapped[str] = mapped_column(String(64), default="")
    error: Mapped[str] = mapped_column(Text, default="")
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class CloudWorkerHeartbeat(Base):
    __tablename__ = "cloud_worker_heartbeats"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uid)
    worker_name: Mapped[str] = mapped_column(String(128), unique=True)
    mode: Mapped[str] = mapped_column(String(32), default="embedded_scheduler")  # render_worker | embedded_scheduler
    status: Mapped[str] = mapped_column(String(24), default="healthy")
    jobs_executed: Mapped[int] = mapped_column(Integer, default=0)
    last_job_duration_ms: Mapped[float] = mapped_column(Float, default=0.0)
    last_error: Mapped[str] = mapped_column(Text, default="")
    last_heartbeat_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    meta_json: Mapped[dict] = mapped_column(JSON, default=dict)
