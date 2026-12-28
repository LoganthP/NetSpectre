package telemetry

import (
	"time"

	"github.com/netspectre/agent/capabilities"
)

// ProcessInfo represents a unique running process instance (PID + start time defeats PID reuse).
type ProcessInfo struct {
	PID           uint32    `json:"pid"`
	PPID          uint32    `json:"ppid"`
	Name          string    `json:"name"`
	ExePath       string    `json:"exe_path,omitempty"`
	StartTime     time.Time `json:"start_time,omitempty"`
	InstanceKey   string    `json:"instance_key"`
	IdentityValid bool      `json:"identity_valid"`
}

// ConnectionInfo represents a single observed TCP socket or UDP endpoint.
type ConnectionInfo struct {
	Protocol            string `json:"protocol"` // tcp4, tcp6, udp4, udp6
	LocalIP             string `json:"local_ip"`
	LocalPort           uint16 `json:"local_port"`
	RemoteIP            string `json:"remote_ip"`
	RemotePort          uint16 `json:"remote_port"`
	State               string `json:"state"`
	PID                 uint32 `json:"pid"`
	ProcessInstanceKey  string `json:"process_instance_key"`
	ProcessName         string `json:"process_name,omitempty"`
	ExePath             string `json:"exe_path,omitempty"`
	ObservationMethod   string `json:"observation_method"` // polling
	IsListener          bool   `json:"is_listener"`
}

// InterfaceInfo represents a real host network adapter and cumulative byte counters.
type InterfaceInfo struct {
	Index         uint32   `json:"index"`
	Name          string   `json:"name"`
	Description   string   `json:"description,omitempty"`
	InterfaceType string   `json:"interface_type"`
	Status        string   `json:"status"` // up, down, unknown
	MAC           string   `json:"mac,omitempty"`
	IPs           []string `json:"ips"`
	MTU           uint32   `json:"mtu,omitempty"`
	LinkSpeedBps  uint64   `json:"link_speed_bps,omitempty"`
	RxBytes       uint64   `json:"rx_bytes"`
	TxBytes       uint64   `json:"tx_bytes"`
	RxPackets     uint64   `json:"rx_packets"`
	TxPackets     uint64   `json:"tx_packets"`
	RxErrors      uint64   `json:"rx_errors"`
	TxErrors      uint64   `json:"tx_errors"`
	CountersValid bool     `json:"counters_valid"`
}

// Batch is the authenticated telemetry payload posted to the NetSpectre API.
type Batch struct {
	SchemaVersion string               `json:"schema_version"`
	AgentID       string               `json:"agent_id"`
	Sequence      uint64               `json:"sequence"`
	CollectedAt   time.Time            `json:"collected_at"`
	IntervalMs    int                  `json:"interval_ms"`
	Provenance    string               `json:"provenance"` // always "live" from native agent
	Hostname      string               `json:"hostname"`
	OSVersion     string               `json:"os_version"`
	AgentVersion  string               `json:"agent_version"`
	Capabilities  capabilities.Matrix  `json:"capabilities"`
	Processes     []ProcessInfo        `json:"processes"`
	Connections   []ConnectionInfo     `json:"connections"`
	Interfaces    []InterfaceInfo      `json:"interfaces"`
	Warnings      []string             `json:"warnings,omitempty"`
}

// HeartbeatRequest checks connectivity and fetches remote control commands.
type HeartbeatRequest struct {
	AgentID      string              `json:"agent_id"`
	AgentVersion string              `json:"agent_version"`
	Status       string              `json:"status"` // active, paused
	Sequence     uint64              `json:"sequence"`
	BacklogSize  int                 `json:"backlog_size"`
	Capabilities capabilities.Matrix `json:"capabilities"`
	LastError    string              `json:"last_error,omitempty"`
}

// HeartbeatResponse returns control commands from the NetSpectre backend.
type HeartbeatResponse struct {
	OK               bool   `json:"ok"`
	DesiredState     string `json:"desired_state"` // active, paused, stop
	SamplingInterval int    `json:"sampling_interval_ms"`
	ServerTime       string `json:"server_time"`
}

// EnrollRequest exchanges a one-time enrollment code for a persistent agent token.
type EnrollRequest struct {
	EnrollmentCode string              `json:"enrollment_code"`
	Name           string              `json:"name"`
	Hostname       string              `json:"hostname"`
	Platform       string              `json:"platform"`
	Arch           string              `json:"arch"`
	OSVersion      string              `json:"os_version"`
	AgentVersion   string              `json:"agent_version"`
	Capabilities   capabilities.Matrix `json:"capabilities"`
}

// EnrollResponse contains the newly issued agent credentials (token shown once).
type EnrollResponse struct {
	AgentID    string `json:"agent_id"`
	DeviceID   string `json:"device_id"`
	AgentToken string `json:"agent_token"`
}
