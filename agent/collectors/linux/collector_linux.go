//go:build linux

package linux

import (
	"bufio"
	"encoding/hex"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/netspectre/agent/capabilities"
	"github.com/netspectre/agent/collectors"
	"github.com/netspectre/agent/telemetry"
)

type Collector struct {
	isElevated bool
	osVersion  string
}

func New() *Collector {
	ver := "Linux"
	if data, err := os.ReadFile("/proc/sys/kernel/osrelease"); err == nil {
		ver = "Linux " + strings.TrimSpace(string(data))
	}
	return &Collector{
		isElevated: os.Geteuid() == 0,
		osVersion:  ver,
	}
}

func (c *Collector) Name() string      { return "linux-proc" }
func (c *Collector) OSVersion() string { return c.osVersion }

func (c *Collector) Capabilities() capabilities.Matrix {
	return capabilities.Matrix{
		Platform:   "linux",
		Arch:       runtime.GOARCH,
		Collector:  c.Name(),
		IsElevated: c.isElevated,
		ProcessEnumeration: capabilities.Item{
			Key: "process_enumeration", Label: "Process Enumeration",
			Status: capabilities.StatusAvailable, Source: "/proc/<pid>",
			Detail: "Reads active processes from procfs.",
		},
		ProcessAttribution: capabilities.Item{
			Key: "process_attribution", Label: "Process Attribution",
			Status: capabilities.StatusLimited, Source: "/proc/<pid>/fd socket inodes",
			Detail: "Maps socket inodes to owning PIDs. Non-root users only see their own process FDs.",
		},
		TCPVisibility: capabilities.Item{
			Key: "tcp_visibility", Label: "TCP Connections (IPv4 & IPv6)",
			Status: capabilities.StatusAvailable, Source: "/proc/net/tcp{,6}",
			Detail: "Reads kernel TCP socket tables.",
		},
		UDPVisibility: capabilities.Item{
			Key: "udp_visibility", Label: "UDP Endpoints (IPv4 & IPv6)",
			Status: capabilities.StatusAvailable, Source: "/proc/net/udp{,6}",
			Detail: "Reads kernel UDP socket tables.",
		},
		ConnectionLifecycle: capabilities.Item{
			Key: "connection_lifecycle", Label: "Connection Lifecycle Events",
			Status: capabilities.StatusLimited, Source: "polling-diff",
			Detail: "Inferred from periodic procfs snapshots.",
		},
		InterfaceBandwidth: capabilities.Item{
			Key: "interface_bandwidth", Label: "Interface Bandwidth Counters",
			Status: capabilities.StatusAvailable, Source: "/proc/net/dev",
			Detail: "Cumulative RX/TX bytes and packets per interface.",
		},
		ApplicationBandwidth: capabilities.Item{
			Key: "application_bandwidth", Label: "Per-Application Bandwidth",
			Status: capabilities.StatusUnsupported, Source: "eBPF (not enabled)",
			Detail: "Requires optional eBPF/CAP_BPF collector. Not substituted with interface totals.",
		},
		ConnectionBandwidth: capabilities.Item{
			Key: "connection_bandwidth", Label: "Per-Connection Bandwidth",
			Status: capabilities.StatusUnsupported, Source: "eBPF/netlink (not enabled)",
			Detail: "Unavailable in procfs polling mode.",
		},
		DNSVisibility: capabilities.Item{
			Key: "dns_visibility", Label: "DNS Query Visibility",
			Status: capabilities.StatusUnsupported, Source: "libpcap/eBPF (not enabled)",
			Detail: "Not collected by procfs polling.",
		},
		OptionalPacketCapture: capabilities.Item{
			Key: "optional_packet_capture", Label: "Packet Capture Import",
			Status: capabilities.StatusOptional, Source: "Backend PCAP/PCAPNG metadata parser",
			Detail: "User-authorized offline import supported.",
		},
		EnhancedMonitoring: capabilities.Item{
			Key: "enhanced_monitoring", Label: "Enhanced eBPF Monitoring",
			Status: capabilities.StatusRequiresElevation, Source: "CAP_BPF / root",
			Detail: "Optional future eBPF collector for per-socket byte accounting.",
		},
		RequiredPrivilegesNote: "Unprivileged users see system socket tables and their own process FDs. CAP_DAC_READ_SEARCH or root is needed for cross-user PID attribution.",
	}
}

func (c *Collector) Collect() (collectors.Snapshot, error) {
	var warnings []string
	procs, inodeMap := scanProc()
	procByPID := make(map[uint32]telemetry.ProcessInfo, len(procs))
	for _, p := range procs {
		procByPID[p.PID] = p
	}

	conns := make([]telemetry.ConnectionInfo, 0, 128)
	for _, spec := range []struct{ path, proto string }{
		{"/proc/net/tcp", "tcp4"},
		{"/proc/net/tcp6", "tcp6"},
		{"/proc/net/udp", "udp4"},
		{"/proc/net/udp6", "udp6"},
	} {
		parsed, err := parseProcNet(spec.path, spec.proto, inodeMap, procByPID)
		if err != nil {
			warnings = append(warnings, fmt.Sprintf("%s: %v", spec.proto, err))
			continue
		}
		conns = append(conns, parsed...)
	}

	ifaces, err := parseProcNetDev()
	if err != nil {
		warnings = append(warnings, fmt.Sprintf("interfaces: %v", err))
	}

	return collectors.Snapshot{
		Processes:   procs,
		Connections: conns,
		Interfaces:  ifaces,
		Warnings:    warnings,
	}, nil
}

func scanProc() ([]telemetry.ProcessInfo, map[string]uint32) {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return nil, map[string]uint32{}
	}
	var procs []telemetry.ProcessInfo
	inodeToPID := make(map[string]uint32)
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		pid64, err := strconv.ParseUint(e.Name(), 10, 32)
		if err != nil {
			continue
		}
		pid := uint32(pid64)
		dir := filepath.Join("/proc", e.Name())
		comm, _ := os.ReadFile(filepath.Join(dir, "comm"))
		exe, _ := os.Readlink(filepath.Join(dir, "exe"))
		name := strings.TrimSpace(string(comm))
		if name == "" && exe != "" {
			name = filepath.Base(exe)
		}
		info := telemetry.ProcessInfo{
			PID:         pid,
			Name:        name,
			ExePath:     exe,
			InstanceKey: fmt.Sprintf("pid:%d", pid),
		}
		if stat, err := os.Stat(dir); err == nil {
			info.StartTime = stat.ModTime().UTC()
			info.InstanceKey = fmt.Sprintf("%d:%d", pid, stat.ModTime().UnixNano())
			info.IdentityValid = true
		}
		procs = append(procs, info)

		if fds, err := os.ReadDir(filepath.Join(dir, "fd")); err == nil {
			for _, fd := range fds {
				link, err := os.Readlink(filepath.Join(dir, "fd", fd.Name()))
				if err == nil && strings.HasPrefix(link, "socket:[") && strings.HasSuffix(link, "]") {
					inode := link[8 : len(link)-1]
					inodeToPID[inode] = pid
				}
			}
		}
	}
	return procs, inodeToPID
}

func decodeHexIP(s string, isV6 bool) string {
	b, err := hex.DecodeString(s)
	if err != nil {
		return s
	}
	if !isV6 && len(b) == 4 {
		return net.IPv4(b[3], b[2], b[1], b[0]).String()
	}
	if isV6 && len(b) == 16 {
		out := make([]byte, 16)
		for i := 0; i < 4; i++ {
			out[i*4+0] = b[i*4+3]
			out[i*4+1] = b[i*4+2]
			out[i*4+2] = b[i*4+1]
			out[i*4+3] = b[i*4+0]
		}
		return net.IP(out).String()
	}
	return s
}

func linuxTCPState(hexState string) string {
	switch hexState {
	case "01":
		return "ESTABLISHED"
	case "02":
		return "SYN_SENT"
	case "03":
		return "SYN_RCVD"
	case "04":
		return "FIN_WAIT1"
	case "05":
		return "FIN_WAIT2"
	case "06":
		return "TIME_WAIT"
	case "07":
		return "CLOSE"
	case "08":
		return "CLOSE_WAIT"
	case "09":
		return "LAST_ACK"
	case "0A":
		return "LISTEN"
	case "0B":
		return "CLOSING"
	default:
		return "UNKNOWN"
	}
}

func parseProcNet(path, proto string, inodeMap map[string]uint32, procMap map[uint32]telemetry.ProcessInfo) ([]telemetry.ConnectionInfo, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	isV6 := strings.HasSuffix(proto, "6")
	isUDP := strings.HasPrefix(proto, "udp")
	var out []telemetry.ConnectionInfo
	sc := bufio.NewScanner(f)
	first := true
	for sc.Scan() {
		if first {
			first = false
			continue
		}
		fields := strings.Fields(sc.Text())
		if len(fields) < 10 {
			continue
		}
		lp := strings.Split(fields[1], ":")
		rp := strings.Split(fields[2], ":")
		if len(lp) != 2 || len(rp) != 2 {
			continue
		}
		lport, _ := strconv.ParseUint(lp[1], 16, 16)
		rport, _ := strconv.ParseUint(rp[1], 16, 16)
		inode := fields[9]
		pid := inodeMap[inode]
		state := linuxTCPState(fields[3])
		if isUDP {
			state = "BOUND"
		}
		ci := telemetry.ConnectionInfo{
			Protocol:           proto,
			LocalIP:            decodeHexIP(lp[0], isV6),
			LocalPort:          uint16(lport),
			RemoteIP:           decodeHexIP(rp[0], isV6),
			RemotePort:         uint16(rport),
			State:              state,
			PID:                pid,
			ProcessInstanceKey: fmt.Sprintf("pid:%d", pid),
			ObservationMethod:  "polling",
			IsListener:         state == "LISTEN" || isUDP,
		}
		if p, ok := procMap[pid]; ok && pid > 0 {
			ci.ProcessInstanceKey = p.InstanceKey
			ci.ProcessName = p.Name
			ci.ExePath = p.ExePath
		}
		out = append(out, ci)
	}
	return out, nil
}

func parseProcNetDev() ([]telemetry.InterfaceInfo, error) {
	f, err := os.Open("/proc/net/dev")
	if err != nil {
		return nil, err
	}
	defer f.Close()

	ipMap := make(map[string][]string)
	metaMap := make(map[string]net.Interface)
	if ifs, err := net.Interfaces(); err == nil {
		for _, nif := range ifs {
			metaMap[nif.Name] = nif
			if addrs, err := nif.Addrs(); err == nil {
				for _, a := range addrs {
					ipMap[nif.Name] = append(ipMap[nif.Name], a.String())
				}
			}
		}
	}

	var out []telemetry.InterfaceInfo
	sc := bufio.NewScanner(f)
	lineNo := 0
	for sc.Scan() {
		lineNo++
		if lineNo <= 2 {
			continue
		}
		parts := strings.SplitN(sc.Text(), ":", 2)
		if len(parts) != 2 {
			continue
		}
		name := strings.TrimSpace(parts[0])
		fields := strings.Fields(parts[1])
		if len(fields) < 16 {
			continue
		}
		rxB, _ := strconv.ParseUint(fields[0], 10, 64)
		rxP, _ := strconv.ParseUint(fields[1], 10, 64)
		rxE, _ := strconv.ParseUint(fields[2], 10, 64)
		txB, _ := strconv.ParseUint(fields[8], 10, 64)
		txP, _ := strconv.ParseUint(fields[9], 10, 64)
		txE, _ := strconv.ParseUint(fields[10], 10, 64)
		meta := metaMap[name]
		status := "down"
		if meta.Flags&net.FlagUp != 0 {
			status = "up"
		}
		ifType := "other"
		if name == "lo" {
			ifType = "loopback"
		} else if strings.HasPrefix(name, "wl") {
			ifType = "wifi"
		} else if strings.HasPrefix(name, "en") || strings.HasPrefix(name, "eth") {
			ifType = "ethernet"
		} else if strings.HasPrefix(name, "tun") || strings.HasPrefix(name, "wg") {
			ifType = "vpn"
		} else if strings.HasPrefix(name, "docker") || strings.HasPrefix(name, "veth") || strings.HasPrefix(name, "br-") {
			ifType = "virtual"
		}
		out = append(out, telemetry.InterfaceInfo{
			Index: uint32(meta.Index), Name: name, InterfaceType: ifType, Status: status,
			MAC: meta.HardwareAddr.String(), IPs: ipMap[name], MTU: uint32(meta.MTU),
			RxBytes: rxB, TxBytes: txB, RxPackets: rxP, TxPackets: txP,
			RxErrors: rxE, TxErrors: txE, CountersValid: true,
		})
	}
	_ = time.Now()
	return out, nil
}
