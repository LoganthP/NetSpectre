//go:build !linux

package linux

import (
	"fmt"

	"github.com/netspectre/agent/capabilities"
	"github.com/netspectre/agent/collectors"
)

type Collector struct{}

func New() *Collector                  { return &Collector{} }
func (c *Collector) Name() string      { return "linux-unsupported" }
func (c *Collector) OSVersion() string { return "non-linux" }
func (c *Collector) Capabilities() capabilities.Matrix { return capabilities.Matrix{} }
func (c *Collector) Collect() (collectors.Snapshot, error) {
	return collectors.Snapshot{}, fmt.Errorf("linux collector unavailable on this platform")
}
