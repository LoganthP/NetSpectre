from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class ProcessPayload(BaseModel):
    pid: int
    ppid: int = 0
    name: str
    exe_path: str = ""
    start_time: datetime | None = None
    instance_key: str
    identity_valid: bool = False


class ConnectionPayload(BaseModel):
    protocol: str
    local_ip: str
    local_port: int
    remote_ip: str
    remote_port: int
    state: str
    pid: int = 0
    process_instance_key: str = ""
    process_name: str = ""
    exe_path: str = ""
    observation_method: str = "polling"
    is_listener: bool = False


class InterfacePayload(BaseModel):
    index: int
    name: str
    description: str = ""
    interface_type: str = "other"
    status: str = "unknown"
    mac: str = ""
    ips: list[str] = Field(default_factory=list)
    mtu: int = 0
    link_speed_bps: int = 0
    rx_bytes: int = 0
    tx_bytes: int = 0
    rx_packets: int = 0
    tx_packets: int = 0
    rx_errors: int = 0
    tx_errors: int = 0
    counters_valid: bool = True


class TelemetryBatch(BaseModel):
    schema_version: str = "1.0"
    agent_id: str
    sequence: int = 0
    collected_at: datetime
    interval_ms: int = 2500
    provenance: str = "live"
    hostname: str = ""
    os_version: str = ""
    agent_version: str = "1.0.0"
    capabilities: dict[str, Any] = Field(default_factory=dict)
    processes: list[ProcessPayload] = Field(default_factory=list)
    connections: list[ConnectionPayload] = Field(default_factory=list)
    interfaces: list[InterfacePayload] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class CreateEnrollmentRequest(BaseModel):
    label: str = "Local Host Agent"


class EnrollRequest(BaseModel):
    enrollment_code: str
    name: str
    hostname: str
    platform: str
    arch: str = "amd64"
    os_version: str = ""
    agent_version: str = "1.0.0"
    capabilities: dict[str, Any] = Field(default_factory=dict)


class HeartbeatRequest(BaseModel):
    agent_id: str
    agent_version: str = "1.0.0"
    status: str = "active"
    sequence: int = 0
    backlog_size: int = 0
    capabilities: dict[str, Any] = Field(default_factory=dict)
    last_error: str = ""


class AgentControlRequest(BaseModel):
    desired_state: str | None = None  # active, paused, stop
    sampling_interval_ms: int | None = None


class FindingUpdateRequest(BaseModel):
    status: str  # open, acknowledged, investigating, dismissed, expected, resolved
    dismiss_reason: str = ""


class AlertRuleCreate(BaseModel):
    name: str
    rule_type: str
    condition: dict[str, Any] = Field(default_factory=dict)
    severity: str = "informational"
    enabled: bool = True
    cooldown_seconds: int = 300


class PolicyCreate(BaseModel):
    name: str
    policy_type: str
    target: str
    notes: str = ""
    enabled: bool = True


class InvestigationCreate(BaseModel):
    title: str
    description: str = ""
    status: str = "open"
    board: dict[str, Any] | None = None
    notes: list[dict[str, Any]] | None = None
    hypotheses: list[dict[str, Any]] | None = None


class InvestigationUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    status: str | None = None
    board: dict[str, Any] | None = None
    notes: list[dict[str, Any]] | None = None
    hypotheses: list[dict[str, Any]] | None = None


class AIQueryRequest(BaseModel):
    prompt: str
    model: str = ""
    conversation_id: str | None = None
    context_entity: dict[str, Any] | None = None


class PreferenceUpdate(BaseModel):
    value: dict[str, Any]
