package collectors

import (
	"github.com/netspectre/agent/capabilities"
	"github.com/netspectre/agent/telemetry"
)

// Snapshot is returned by a platform collector on each sampling tick.
type Snapshot struct {
	Processes   []telemetry.ProcessInfo
	Connections []telemetry.ConnectionInfo
	Interfaces  []telemetry.InterfaceInfo
	Warnings    []string
}

// Collector defines the OS-specific native monitoring interface.
type Collector interface {
	Name() string
	OSVersion() string
	Capabilities() capabilities.Matrix
	Collect() (Snapshot, error)
}
