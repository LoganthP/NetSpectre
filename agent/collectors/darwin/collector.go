package darwin

import (
	"runtime"

	"github.com/netspectre/agent/capabilities"
	"github.com/netspectre/agent/collectors"
)

// Collector is an honest placeholder for macOS. Native Network Extension / libproc
// support requires verification on macOS hardware with appropriate entitlements.
type Collector struct{}

func New() *Collector                  { return &Collector{} }
func (c *Collector) Name() string      { return "darwin-unverified" }
func (c *Collector) OSVersion() string { return "macOS (" + runtime.GOARCH + ")" }

func (c *Collector) Capabilities() capabilities.Matrix {
	unv := func(k, l string) capabilities.Item {
		return capabilities.Item{
			Key: k, Label: l, Status: capabilities.StatusUnsupported, Source: "unverified",
			Detail: "macOS collector is not verified in this Windows build environment. Requires macOS entitlements/libproc verification.",
		}
	}
	return capabilities.Matrix{
		Platform:               "darwin",
		Arch:                   runtime.GOARCH,
		Collector:              c.Name(),
		IsElevated:             false,
		ProcessEnumeration:     unv("process_enumeration", "Process Enumeration"),
		ProcessAttribution:     unv("process_attribution", "Process Attribution"),
		TCPVisibility:          unv("tcp_visibility", "TCP Connections"),
		UDPVisibility:          unv("udp_visibility", "UDP Endpoints"),
		ConnectionLifecycle:    unv("connection_lifecycle", "Connection Lifecycle"),
		InterfaceBandwidth:     unv("interface_bandwidth", "Interface Bandwidth"),
		ApplicationBandwidth:   unv("application_bandwidth", "Per-Application Bandwidth"),
		ConnectionBandwidth:    unv("connection_bandwidth", "Per-Connection Bandwidth"),
		DNSVisibility:          unv("dns_visibility", "DNS Visibility"),
		OptionalPacketCapture:  unv("optional_packet_capture", "Packet Capture Import"),
		EnhancedMonitoring:     unv("enhanced_monitoring", "Enhanced Monitoring"),
		RequiredPrivilegesNote: "macOS parity is not claimed until compiled and tested on macOS with documented Network Extension / libproc permissions.",
	}
}

func (c *Collector) Collect() (collectors.Snapshot, error) {
	return collectors.Snapshot{
		Warnings: []string{"macOS native collection is unverified on this build; no telemetry invented."},
	}, nil
}
