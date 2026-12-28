package telemetry

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/netspectre/agent/capabilities"
)

func TestBatchSerialization(t *testing.T) {
	b := Batch{
		SchemaVersion: "1.0",
		AgentID:       "agent-123",
		Sequence:      7,
		CollectedAt:   time.Now().UTC(),
		IntervalMs:    2500,
		Provenance:    "live",
		Hostname:      "testhost",
		OSVersion:     "Windows 10.0.26300",
		AgentVersion:  "1.0.0",
		Capabilities: capabilities.Matrix{
			Platform: "windows",
			Arch:     "amd64",
			TCPVisibility: capabilities.Item{
				Key:    "tcp_visibility",
				Label:  "TCP Connections",
				Status: capabilities.StatusAvailable,
			},
		},
		Connections: []ConnectionInfo{
			{
				Protocol:           "tcp4",
				LocalIP:            "127.0.0.1",
				LocalPort:          54321,
				RemoteIP:           "127.0.0.1",
				RemotePort:         8083,
				State:              "ESTABLISHED",
				PID:                4200,
				ProcessInstanceKey: "4200:123456789",
				ProcessName:        "test.exe",
				ObservationMethod:  "polling",
			},
		},
	}

	raw, err := json.Marshal(b)
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	var decoded Batch
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	if decoded.Provenance != "live" || len(decoded.Connections) != 1 || decoded.Connections[0].RemotePort != 8083 {
		t.Fatalf("unexpected decoded batch: %+v", decoded)
	}
}
