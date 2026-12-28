package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
	"time"

	"github.com/netspectre/agent/collectors"
	"github.com/netspectre/agent/collectors/darwin"
	"github.com/netspectre/agent/collectors/linux"
	"github.com/netspectre/agent/collectors/windows"
	"github.com/netspectre/agent/telemetry"
	"github.com/netspectre/agent/transport"
)

const agentVersion = "1.0.0"

type savedConfig struct {
	ServerURL  string `json:"server_url"`
	AgentID    string `json:"agent_id"`
	AgentToken string `json:"agent_token"`
}

func defaultConfigPath() string {
	if runtime.GOOS == "windows" {
		if appData := os.Getenv("APPDATA"); appData != "" {
			return filepath.Join(appData, "NetSpectre", "agent.json")
		}
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".config", "netspectre", "agent.json")
}

func loadConfig(path string) (savedConfig, error) {
	var cfg savedConfig
	raw, err := os.ReadFile(path)
	if err != nil {
		return cfg, err
	}
	err = json.Unmarshal(raw, &cfg)
	return cfg, err
}

func saveConfig(path string, cfg savedConfig) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, raw, 0o600)
}

func pickCollector() collectors.Collector {
	switch runtime.GOOS {
	case "windows":
		return windows.New()
	case "linux":
		return linux.New()
	default:
		return darwin.New()
	}
}

func main() {
	var (
		serverURL    = flag.String("server", "http://127.0.0.1:8083", "NetSpectre API base URL")
		enrollCode   = flag.String("enroll-code", "", "One-time enrollment code generated in NetSpectre UI")
		agentID      = flag.String("agent-id", "", "Existing enrolled agent ID")
		agentToken   = flag.String("token", "", "Existing agent bearer token")
		agentName    = flag.String("name", "", "Display name for this host agent")
		configPath   = flag.String("config", defaultConfigPath(), "Path to store enrolled agent credentials")
		intervalMs   = flag.Int("interval", 2500, "Telemetry sampling interval in milliseconds")
		once         = flag.Bool("once", false, "Collect and print a single snapshot JSON and exit (diagnostic mode)")
		printCaps    = flag.Bool("print-capabilities", false, "Print capability matrix JSON and exit")
	)
	flag.Parse()

	collector := pickCollector()
	caps := collector.Capabilities()
	hostname, _ := os.Hostname()
	if *agentName == "" {
		*agentName = fmt.Sprintf("%s (%s)", hostname, runtime.GOOS)
	}

	if *printCaps {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(caps)
		return
	}

	if *once {
		snap, err := collector.Collect()
		if err != nil {
			log.Fatalf("collect failed: %v", err)
		}
		batch := telemetry.Batch{
			SchemaVersion: "1.0",
			AgentID:       "local-diagnostic",
			Sequence:      1,
			CollectedAt:   time.Now().UTC(),
			IntervalMs:    *intervalMs,
			Provenance:    "live",
			Hostname:      hostname,
			OSVersion:     collector.OSVersion(),
			AgentVersion:  agentVersion,
			Capabilities:  caps,
			Processes:     snap.Processes,
			Connections:   snap.Connections,
			Interfaces:    snap.Interfaces,
			Warnings:      snap.Warnings,
		}
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(batch)
		return
	}

	// Load saved config if credentials not supplied on CLI.
	cfg := savedConfig{
		ServerURL:  *serverURL,
		AgentID:    *agentID,
		AgentToken: *agentToken,
	}
	if cfg.AgentID == "" || cfg.AgentToken == "" {
		if loaded, err := loadConfig(*configPath); err == nil && loaded.AgentID != "" && loaded.AgentToken != "" {
			if *enrollCode == "" {
				cfg = loaded
				if *serverURL != "http://127.0.0.1:8083" {
					cfg.ServerURL = *serverURL
				}
			}
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	client := transport.NewClient(cfg.ServerURL, cfg.AgentID, cfg.AgentToken)

	if *enrollCode != "" || cfg.AgentID == "" || cfg.AgentToken == "" {
		if *enrollCode == "" {
			log.Fatalf("[!] No saved credentials found at %s. Provide --enroll-code from NetSpectre UI (Agents -> Pair New Agent).", *configPath)
		}
		log.Printf("[...] Enrolling agent '%s' with %s", *agentName, cfg.ServerURL)
		resp, err := client.Enroll(ctx, telemetry.EnrollRequest{
			EnrollmentCode: *enrollCode,
			Name:           *agentName,
			Hostname:       hostname,
			Platform:       runtime.GOOS,
			Arch:           runtime.GOARCH,
			OSVersion:      collector.OSVersion(),
			AgentVersion:   agentVersion,
			Capabilities:   caps,
		})
		if err != nil {
			log.Fatalf("[!] Enrollment failed: %v", err)
		}
		cfg.AgentID = resp.AgentID
		cfg.AgentToken = resp.AgentToken
		if err := saveConfig(*configPath, cfg); err != nil {
			log.Printf("[WARN] Could not save credentials to %s: %v", *configPath, err)
		} else {
			log.Printf("[OK] Credentials saved to %s", *configPath)
		}
	}

	log.Printf("[OK] NetSpectre Agent v%s started | Host=%s | Collector=%s | Elevated=%v | Interval=%dms",
		agentVersion, hostname, collector.Name(), caps.IsElevated, *intervalMs)
	log.Printf("[i] Press Ctrl+C to stop monitoring gracefully.")

	var (
		seq       uint64
		paused    bool
		lastErr   string
		backoff   = time.Duration(0)
		interval  = time.Duration(*intervalMs) * time.Millisecond
		ticker    = time.NewTicker(interval)
	)
	defer ticker.Stop()

	runTick := func() bool {
		// 1. Heartbeat & check remote control command (pause/resume/stop).
		status := "active"
		if paused {
			status = "paused"
		}
		hb, hbErr := client.Heartbeat(ctx, telemetry.HeartbeatRequest{
			AgentID:      cfg.AgentID,
			AgentVersion: agentVersion,
			Status:       status,
			Sequence:     seq,
			BacklogSize:  client.BacklogLen(),
			Capabilities: caps,
			LastError:    lastErr,
		})
		if hbErr != nil {
			lastErr = hbErr.Error()
			if backoff == 0 {
				backoff = 2 * time.Second
			} else if backoff < 30*time.Second {
				backoff *= 2
			}
			log.Printf("[WARN] Heartbeat failed (%v); retrying in %v", hbErr, backoff)
			return true
		}
		backoff = 0
		lastErr = ""
		if hb.SamplingInterval >= 1000 && time.Duration(hb.SamplingInterval)*time.Millisecond != interval {
			interval = time.Duration(hb.SamplingInterval) * time.Millisecond
			ticker.Reset(interval)
			log.Printf("[i] Updated sampling interval to %v", interval)
		}
		switch hb.DesiredState {
		case "stop":
			log.Printf("[i] Stop command received from NetSpectre server. Shutting down.")
			return false
		case "paused":
			if !paused {
				log.Printf("[i] Monitoring paused via NetSpectre UI.")
			}
			paused = true
			return true
		case "active":
			if paused {
				log.Printf("[OK] Monitoring resumed via NetSpectre UI.")
			}
			paused = false
		}

		if paused {
			return true
		}

		// 2. Collect real OS telemetry.
		snap, err := collector.Collect()
		if err != nil {
			lastErr = err.Error()
			log.Printf("[WARN] Collect error: %v", err)
			return true
		}
		seq++
		batch := telemetry.Batch{
			SchemaVersion: "1.0",
			AgentID:       cfg.AgentID,
			Sequence:      seq,
			CollectedAt:   time.Now().UTC(),
			IntervalMs:    int(interval.Milliseconds()),
			Provenance:    "live",
			Hostname:      hostname,
			OSVersion:     collector.OSVersion(),
			AgentVersion:  agentVersion,
			Capabilities:  caps,
			Processes:     snap.Processes,
			Connections:   snap.Connections,
			Interfaces:    snap.Interfaces,
			Warnings:      snap.Warnings,
		}
		if err := client.SendBatch(ctx, batch); err != nil {
			lastErr = err.Error()
			log.Printf("[WARN] Batch #%d buffered (%d queued): %v", seq, client.BacklogLen(), err)
			return true
		}
		if seq == 1 || seq%12 == 0 {
			log.Printf("[OK] Batch #%d sent | procs=%d conns=%d ifaces=%d", seq, len(snap.Processes), len(snap.Connections), len(snap.Interfaces))
		}
		return true
	}

	if !runTick() {
		return
	}

	for {
		select {
		case <-ctx.Done():
			log.Printf("[OK] NetSpectre Agent stopped gracefully.")
			return
		case <-ticker.C:
			if !runTick() {
				return
			}
		}
	}
}
