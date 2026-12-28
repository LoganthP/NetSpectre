//go:build !windows

package windows

import (
	"fmt"

	"github.com/netspectre/agent/capabilities"
	"github.com/netspectre/agent/collectors"
)

type Collector struct{}

func New() *Collector             { return &Collector{} }
func (c *Collector) Name() string { return "windows-unsupported" }
func (c *Collector) OSVersion() string { return "non-windows" }
func (c *Collector) Capabilities() capabilities.Matrix { return capabilities.Matrix{} }
func (c *Collector) Collect() (collectors.Snapshot, error) {
	return collectors.Snapshot{}, fmt.Errorf("windows collector unavailable on this platform")
}
