//go:build windows

package windows

import (
	"encoding/binary"
	"fmt"
	"net"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/netspectre/agent/capabilities"
	"github.com/netspectre/agent/collectors"
	"github.com/netspectre/agent/telemetry"
	"golang.org/x/sys/windows"
)

const (
	afInet              = 2
	afInet6             = 23
	tcpTableOwnerPIDAll = 5
	udpTableOwnerPID    = 1
	mibIfRow2Size       = 1352
)

var (
	modIphlpapi              = windows.NewLazySystemDLL("iphlpapi.dll")
	procGetExtendedTcpTable  = modIphlpapi.NewProc("GetExtendedTcpTable")
	procGetExtendedUdpTable  = modIphlpapi.NewProc("GetExtendedUdpTable")
	procGetIfTable2          = modIphlpapi.NewProc("GetIfTable2")
	procFreeMibTable         = modIphlpapi.NewProc("FreeMibTable")
)

// MIB_TCPROW_OWNER_PID
type mibTcpRowOwnerPid struct {
	State      uint32
	LocalAddr  uint32
	LocalPort  uint32
	RemoteAddr uint32
	RemotePort uint32
	OwningPid  uint32
}

// MIB_TCP6ROW_OWNER_PID
type mibTcp6RowOwnerPid struct {
	LocalAddr     [16]byte
	LocalScopeId  uint32
	LocalPort     uint32
	RemoteAddr    [16]byte
	RemoteScopeId uint32
	RemotePort    uint32
	State         uint32
	OwningPid     uint32
}

// MIB_UDPROW_OWNER_PID
type mibUdpRowOwnerPid struct {
	LocalAddr uint32
	LocalPort uint32
	OwningPid uint32
}

// MIB_UDP6ROW_OWNER_PID
type mibUdp6RowOwnerPid struct {
	LocalAddr    [16]byte
	LocalScopeId uint32
	LocalPort    uint32
	OwningPid    uint32
}

// Collector implements documented Win32 IP Helper + Kernel32 telemetry collection.
type Collector struct {
	isElevated bool
	osVersion  string
}

func New() *Collector {
	elevated := false
	token := windows.GetCurrentProcessToken()
	elevated = token.IsElevated()
	maj, min, build := windows.RtlGetNtVersionNumbers()
	return &Collector{
		isElevated: elevated,
		osVersion:  fmt.Sprintf("Windows %d.%d.%d", maj, min, build),
	}
}

func (c *Collector) Name() string      { return "windows-iphlpapi" }
func (c *Collector) OSVersion() string { return c.osVersion }

func (c *Collector) Capabilities() capabilities.Matrix {
	procAttrDetail := "QueryFullProcessImageNameW & GetProcessTimes via PROCESS_QUERY_LIMITED_INFORMATION. Protected/system processes may omit executable paths without elevation."
	if c.isElevated {
		procAttrDetail = "Elevated access active; full executable paths and start times available for most processes."
	}
	return capabilities.Matrix{
		Platform:   "windows",
		Arch:       runtime.GOARCH,
		Collector:  c.Name(),
		IsElevated: c.isElevated,
		ProcessEnumeration: capabilities.Item{
			Key:    "process_enumeration",
			Label:  "Process Enumeration",
			Status: capabilities.StatusAvailable,
			Source: "Toolhelp32Snapshot",
			Detail: "Enumerates active PIDs, parent PIDs, and process image names.",
		},
		ProcessAttribution: capabilities.Item{
			Key:    "process_attribution",
			Label:  "Process Attribution",
			Status: capabilities.StatusAvailable,
			Source: "GetExtendedTcpTable/GetExtendedUdpTable + QueryFullProcessImageNameW",
			Detail: procAttrDetail,
		},
		TCPVisibility: capabilities.Item{
			Key:    "tcp_visibility",
			Label:  "TCP Connections (IPv4 & IPv6)",
			Status: capabilities.StatusAvailable,
			Source: "iphlpapi!GetExtendedTcpTable",
			Detail: "All active TCPv4 and TCPv6 endpoints including state and owning PID.",
		},
		UDPVisibility: capabilities.Item{
			Key:    "udp_visibility",
			Label:  "UDP Endpoints (IPv4 & IPv6)",
			Status: capabilities.StatusAvailable,
			Source: "iphlpapi!GetExtendedUdpTable",
			Detail: "Bound UDPv4 and UDPv6 endpoints with owning PID (UDP is connectionless).",
		},
		ConnectionLifecycle: capabilities.Item{
			Key:    "connection_lifecycle",
			Label:  "Connection Lifecycle Events",
			Status: capabilities.StatusLimited,
			Source: "polling-diff",
			Detail: "Inferred by diffing periodic socket table snapshots. Short-lived connections between polls may not be captured.",
		},
		InterfaceBandwidth: capabilities.Item{
			Key:    "interface_bandwidth",
			Label:  "Interface Bandwidth Counters",
			Status: capabilities.StatusAvailable,
			Source: "iphlpapi!GetIfTable2",
			Detail: "64-bit cumulative InOctets/OutOctets/packets/errors per network adapter.",
		},
		ApplicationBandwidth: capabilities.Item{
			Key:    "application_bandwidth",
			Label:  "Per-Application Bandwidth",
			Status: capabilities.StatusRequiresElevation,
			Source: "ETW Microsoft-Windows-Kernel-Network (not enabled)",
			Detail: "Not measured in unprivileged socket-table mode. NetSpectre never substitutes interface totals for application bytes.",
		},
		ConnectionBandwidth: capabilities.Item{
			Key:    "connection_bandwidth",
			Label:  "Per-Connection Bandwidth",
			Status: capabilities.StatusRequiresElevation,
			Source: "GetPerTcpConnectionEStats / ETW (not enabled)",
			Detail: "Requires elevated EStats/ETW privileges. Displayed as unavailable rather than fabricated.",
		},
		DNSVisibility: capabilities.Item{
			Key:    "dns_visibility",
			Label:  "DNS Query Visibility",
			Status: capabilities.StatusUnsupported,
			Source: "ETW Microsoft-Windows-DNS-Client (not enabled)",
			Detail: "Not collected by socket-table polling. No TLS/DoH interception is performed.",
		},
		OptionalPacketCapture: capabilities.Item{
			Key:    "optional_packet_capture",
			Label:  "Packet Capture Import",
			Status: capabilities.StatusOptional,
			Source: "Backend PCAP/PCAPNG metadata parser",
			Detail: "Import user-authorized PCAP/PCAPNG files via the web UI. No drivers are silently installed.",
		},
		EnhancedMonitoring: capabilities.Item{
			Key:    "enhanced_monitoring",
			Label:  "Enhanced ETW Telemetry",
			Status: capabilities.StatusRequiresElevation,
			Source: "Windows ETW",
			Detail: "Optional future elevated collector for per-socket bytes and DNS events.",
		},
		RequiredPrivilegesNote: "Standard user privileges provide real processes, TCP/UDP IPv4+IPv6 endpoints, PID attribution, and 64-bit interface byte counters. Elevation is only needed for protected process paths, ETW per-app byte counts, and DNS events.",
	}
}

func (c *Collector) Collect() (collectors.Snapshot, error) {
	var warnings []string

	procs, procMap, err := collectProcesses()
	if err != nil {
		warnings = append(warnings, fmt.Sprintf("process enumeration: %v", err))
		procMap = make(map[uint32]telemetry.ProcessInfo)
	}

	conns := make([]telemetry.ConnectionInfo, 0, 256)
	tcp4, err := collectTCP4(procMap)
	if err != nil {
		warnings = append(warnings, fmt.Sprintf("tcp4: %v", err))
	} else {
		conns = append(conns, tcp4...)
	}

	tcp6, err := collectTCP6(procMap)
	if err != nil {
		warnings = append(warnings, fmt.Sprintf("tcp6: %v", err))
	} else {
		conns = append(conns, tcp6...)
	}

	udp4, err := collectUDP4(procMap)
	if err != nil {
		warnings = append(warnings, fmt.Sprintf("udp4: %v", err))
	} else {
		conns = append(conns, udp4...)
	}

	udp6, err := collectUDP6(procMap)
	if err != nil {
		warnings = append(warnings, fmt.Sprintf("udp6: %v", err))
	} else {
		conns = append(conns, udp6...)
	}

	ifaces, err := collectInterfaces()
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

func collectProcesses() ([]telemetry.ProcessInfo, map[uint32]telemetry.ProcessInfo, error) {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, nil, err
	}
	defer windows.CloseHandle(snap)

	var entry windows.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))

	err = windows.Process32First(snap, &entry)
	if err != nil {
		return nil, nil, err
	}

	var list []telemetry.ProcessInfo
	byPID := make(map[uint32]telemetry.ProcessInfo)

	for {
		pid := entry.ProcessID
		name := windows.UTF16ToString(entry.ExeFile[:])
		if pid == 0 {
			name = "Kernel TIME_WAIT (Unattributed)"
		} else if pid == 4 && name == "" {
			name = "System"
		}

		info := telemetry.ProcessInfo{
			PID:           pid,
			PPID:          entry.ParentProcessID,
			Name:          name,
			InstanceKey:   fmt.Sprintf("pid:%d", pid),
			IdentityValid: false,
		}

		if pid > 4 {
			h, openErr := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
			if openErr == nil {
				buf := make([]uint16, 1024)
				size := uint32(len(buf))
				if qErr := windows.QueryFullProcessImageName(h, 0, &buf[0], &size); qErr == nil && size > 0 {
					info.ExePath = windows.UTF16ToString(buf[:size])
				}
				var created, exited, kernel, user windows.Filetime
				if tErr := windows.GetProcessTimes(h, &created, &exited, &kernel, &user); tErr == nil {
					ft := time.Unix(0, created.Nanoseconds())
					if ft.Year() > 1990 {
						info.StartTime = ft.UTC()
						info.InstanceKey = fmt.Sprintf("%d:%d", pid, created.Nanoseconds())
						info.IdentityValid = true
					}
				}
				_ = windows.CloseHandle(h)
			}
		}

		list = append(list, info)
		byPID[pid] = info

		if err = windows.Process32Next(snap, &entry); err != nil {
			break
		}
	}

	return list, byPID, nil
}

func ntohs(port uint32) uint16 {
	p := uint16(port & 0xFFFF)
	return (p>>8)&0x00FF | (p<<8)&0xFF00
}

func ipv4String(addr uint32) string {
	var b [4]byte
	binary.LittleEndian.PutUint32(b[:], addr)
	return net.IPv4(b[0], b[1], b[2], b[3]).String()
}

func tcpStateName(state uint32) string {
	switch state {
	case 1:
		return "CLOSED"
	case 2:
		return "LISTEN"
	case 3:
		return "SYN_SENT"
	case 4:
		return "SYN_RCVD"
	case 5:
		return "ESTABLISHED"
	case 6:
		return "FIN_WAIT1"
	case 7:
		return "FIN_WAIT2"
	case 8:
		return "CLOSE_WAIT"
	case 9:
		return "CLOSING"
	case 10:
		return "LAST_ACK"
	case 11:
		return "TIME_WAIT"
	case 12:
		return "DELETE_TCB"
	default:
		return fmt.Sprintf("STATE_%d", state)
	}
}

func getTableBuffer(proc *windows.LazyProc, family uint32, tableClass uint32) ([]byte, error) {
	var size uint32
	r0, _, _ := proc.Call(0, uintptr(unsafe.Pointer(&size)), 0, uintptr(family), uintptr(tableClass), 0)
	if r0 != uintptr(windows.ERROR_INSUFFICIENT_BUFFER) && r0 != 0 {
		return nil, syscall.Errno(r0)
	}
	if size == 0 {
		return nil, nil
	}
	// Allocate a margin for table growth between calls.
	size += 4096
	for attempt := 0; attempt < 3; attempt++ {
		buf := make([]byte, size)
		r0, _, _ = proc.Call(
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&size)),
			0,
			uintptr(family),
			uintptr(tableClass),
			0,
		)
		if r0 == 0 {
			return buf[:size], nil
		}
		if r0 == uintptr(windows.ERROR_INSUFFICIENT_BUFFER) {
			size += 4096
			continue
		}
		return nil, syscall.Errno(r0)
	}
	return nil, fmt.Errorf("table buffer grew repeatedly")
}

func enrichConn(ci *telemetry.ConnectionInfo, procMap map[uint32]telemetry.ProcessInfo) {
	if p, ok := procMap[ci.PID]; ok {
		ci.ProcessInstanceKey = p.InstanceKey
		ci.ProcessName = p.Name
		ci.ExePath = p.ExePath
	} else {
		ci.ProcessInstanceKey = fmt.Sprintf("pid:%d", ci.PID)
		if ci.PID == 0 {
			ci.ProcessName = "Kernel TIME_WAIT (Unattributed)"
		} else if ci.PID == 4 {
			ci.ProcessName = "System"
		} else {
			ci.ProcessName = fmt.Sprintf("PID %d", ci.PID)
		}
	}
	ci.ObservationMethod = "polling"
}

func collectTCP4(procMap map[uint32]telemetry.ProcessInfo) ([]telemetry.ConnectionInfo, error) {
	buf, err := getTableBuffer(procGetExtendedTcpTable, afInet, tcpTableOwnerPIDAll)
	if err != nil || len(buf) < 4 {
		return nil, err
	}
	numEntries := *(*uint32)(unsafe.Pointer(&buf[0]))
	rowSize := unsafe.Sizeof(mibTcpRowOwnerPid{})
	out := make([]telemetry.ConnectionInfo, 0, numEntries)
	for i := uint32(0); i < numEntries; i++ {
		off := 4 + uintptr(i)*rowSize
		if int(off+rowSize) > len(buf) {
			break
		}
		row := (*mibTcpRowOwnerPid)(unsafe.Pointer(&buf[off]))
		state := tcpStateName(row.State)
		ci := telemetry.ConnectionInfo{
			Protocol:   "tcp4",
			LocalIP:    ipv4String(row.LocalAddr),
			LocalPort:  ntohs(row.LocalPort),
			RemoteIP:   ipv4String(row.RemoteAddr),
			RemotePort: ntohs(row.RemotePort),
			State:      state,
			PID:        row.OwningPid,
			IsListener: state == "LISTEN",
		}
		enrichConn(&ci, procMap)
		out = append(out, ci)
	}
	return out, nil
}

func collectTCP6(procMap map[uint32]telemetry.ProcessInfo) ([]telemetry.ConnectionInfo, error) {
	buf, err := getTableBuffer(procGetExtendedTcpTable, afInet6, tcpTableOwnerPIDAll)
	if err != nil || len(buf) < 4 {
		return nil, err
	}
	numEntries := *(*uint32)(unsafe.Pointer(&buf[0]))
	rowSize := unsafe.Sizeof(mibTcp6RowOwnerPid{})
	out := make([]telemetry.ConnectionInfo, 0, numEntries)
	for i := uint32(0); i < numEntries; i++ {
		off := 4 + uintptr(i)*rowSize
		if int(off+rowSize) > len(buf) {
			break
		}
		row := (*mibTcp6RowOwnerPid)(unsafe.Pointer(&buf[off]))
		state := tcpStateName(row.State)
		ci := telemetry.ConnectionInfo{
			Protocol:   "tcp6",
			LocalIP:    net.IP(row.LocalAddr[:]).String(),
			LocalPort:  ntohs(row.LocalPort),
			RemoteIP:   net.IP(row.RemoteAddr[:]).String(),
			RemotePort: ntohs(row.RemotePort),
			State:      state,
			PID:        row.OwningPid,
			IsListener: state == "LISTEN",
		}
		enrichConn(&ci, procMap)
		out = append(out, ci)
	}
	return out, nil
}

func collectUDP4(procMap map[uint32]telemetry.ProcessInfo) ([]telemetry.ConnectionInfo, error) {
	buf, err := getTableBuffer(procGetExtendedUdpTable, afInet, udpTableOwnerPID)
	if err != nil || len(buf) < 4 {
		return nil, err
	}
	numEntries := *(*uint32)(unsafe.Pointer(&buf[0]))
	rowSize := unsafe.Sizeof(mibUdpRowOwnerPid{})
	out := make([]telemetry.ConnectionInfo, 0, numEntries)
	for i := uint32(0); i < numEntries; i++ {
		off := 4 + uintptr(i)*rowSize
		if int(off+rowSize) > len(buf) {
			break
		}
		row := (*mibUdpRowOwnerPid)(unsafe.Pointer(&buf[off]))
		ci := telemetry.ConnectionInfo{
			Protocol:   "udp4",
			LocalIP:    ipv4String(row.LocalAddr),
			LocalPort:  ntohs(row.LocalPort),
			RemoteIP:   "*",
			RemotePort: 0,
			State:      "BOUND",
			PID:        row.OwningPid,
			IsListener: true,
		}
		enrichConn(&ci, procMap)
		out = append(out, ci)
	}
	return out, nil
}

func collectUDP6(procMap map[uint32]telemetry.ProcessInfo) ([]telemetry.ConnectionInfo, error) {
	buf, err := getTableBuffer(procGetExtendedUdpTable, afInet6, udpTableOwnerPID)
	if err != nil || len(buf) < 4 {
		return nil, err
	}
	numEntries := *(*uint32)(unsafe.Pointer(&buf[0]))
	rowSize := unsafe.Sizeof(mibUdp6RowOwnerPid{})
	out := make([]telemetry.ConnectionInfo, 0, numEntries)
	for i := uint32(0); i < numEntries; i++ {
		off := 4 + uintptr(i)*rowSize
		if int(off+rowSize) > len(buf) {
			break
		}
		row := (*mibUdp6RowOwnerPid)(unsafe.Pointer(&buf[off]))
		ci := telemetry.ConnectionInfo{
			Protocol:   "udp6",
			LocalIP:    net.IP(row.LocalAddr[:]).String(),
			LocalPort:  ntohs(row.LocalPort),
			RemoteIP:   "*",
			RemotePort: 0,
			State:      "BOUND",
			PID:        row.OwningPid,
			IsListener: true,
		}
		enrichConn(&ci, procMap)
		out = append(out, ci)
	}
	return out, nil
}

func classifyIfType(ifType uint32, desc string) string {
	d := strings.ToLower(desc)
	switch {
	case ifType == 24 || strings.Contains(d, "loopback"):
		return "loopback"
	case strings.Contains(d, "vpn") || strings.Contains(d, "tap") || strings.Contains(d, "tun") || strings.Contains(d, "wireguard") || strings.Contains(d, "openvpn"):
		return "vpn"
	case strings.Contains(d, "hyper-v") || strings.Contains(d, "vethernet") || strings.Contains(d, "virtual") || strings.Contains(d, "vmware") || strings.Contains(d, "docker"):
		return "virtual"
	case ifType == 71 || strings.Contains(d, "wi-fi") || strings.Contains(d, "wireless") || strings.Contains(d, "802.11"):
		return "wifi"
	case ifType == 6:
		return "ethernet"
	case strings.Contains(d, "bluetooth"):
		return "bluetooth"
	default:
		return "other"
	}
}

func utf16FixedToString(raw []byte) string {
	u16 := make([]uint16, len(raw)/2)
	for i := range u16 {
		u16[i] = binary.LittleEndian.Uint16(raw[i*2 : i*2+2])
		if u16[i] == 0 {
			u16 = u16[:i]
			break
		}
	}
	return windows.UTF16ToString(u16)
}

func collectInterfaces() ([]telemetry.InterfaceInfo, error) {
	// Map interface index -> IP addresses via stdlib net.Interfaces
	ipMap := make(map[uint32][]string)
	if netIfs, err := net.Interfaces(); err == nil {
		for _, nif := range netIfs {
			addrs, aErr := nif.Addrs()
			if aErr != nil {
				continue
			}
			for _, a := range addrs {
				ipMap[uint32(nif.Index)] = append(ipMap[uint32(nif.Index)], a.String())
			}
		}
	}

	var tablePtr uintptr
	r0, _, _ := procGetIfTable2.Call(uintptr(unsafe.Pointer(&tablePtr)))
	if r0 != 0 || tablePtr == 0 {
		return nil, syscall.Errno(r0)
	}
	defer procFreeMibTable.Call(tablePtr)

	numEntries := *(*uint32)(unsafe.Pointer(tablePtr))
	rowsBase := tablePtr + 8 // NumEntries (4) + padding (4)

	out := make([]telemetry.InterfaceInfo, 0, numEntries)
	for i := uint32(0); i < numEntries; i++ {
		rowPtr := rowsBase + uintptr(i)*mibIfRow2Size
		row := unsafe.Slice((*byte)(unsafe.Pointer(rowPtr)), mibIfRow2Size)

		ifIndex := binary.LittleEndian.Uint32(row[8:12])
		alias := utf16FixedToString(row[28:542])
		desc := utf16FixedToString(row[542:1056])
		physLen := binary.LittleEndian.Uint32(row[1056:1060])
		if physLen > 32 {
			physLen = 32
		}
		var mac string
		if physLen > 0 {
			mac = net.HardwareAddr(row[1060 : 1060+physLen]).String()
		}
		mtu := binary.LittleEndian.Uint32(row[1124:1128])
		ifType := binary.LittleEndian.Uint32(row[1128:1132])
		operStatus := binary.LittleEndian.Uint32(row[1156:1160])

		// Skip NDIS filter / QoS / WFP shim layers that duplicate the parent adapter's counters
		// (prevents 5-6x double-counting of interface bandwidth on Windows).
		dl := strings.ToLower(alias + " " + desc)
		if strings.Contains(dl, "lightweight filter") ||
			strings.Contains(dl, "qos packet scheduler") ||
			strings.Contains(dl, "filter driver") ||
			strings.Contains(dl, "extension filter") ||
			strings.Contains(dl, "vmswitch extension") ||
			strings.Contains(dl, "kernel debugger") ||
			strings.Contains(dl, "teredo") ||
			strings.HasPrefix(strings.ToLower(alias), "vswitch ") {
			continue
		}
		if alias == "" && desc == "" {
			continue
		}
		status := "down"
		switch operStatus {
		case 1:
			status = "up"
		case 2:
			status = "down"
		case 5:
			status = "dormant"
		case 6:
			continue
		default:
			status = "unknown"
		}

		txSpeed := binary.LittleEndian.Uint64(row[1192:1200])
		inOctets := binary.LittleEndian.Uint64(row[1208:1216])
		inUcast := binary.LittleEndian.Uint64(row[1216:1224])
		inNUcast := binary.LittleEndian.Uint64(row[1224:1232])
		inErrors := binary.LittleEndian.Uint64(row[1240:1248])
		outOctets := binary.LittleEndian.Uint64(row[1280:1288])
		outUcast := binary.LittleEndian.Uint64(row[1288:1296])
		outNUcast := binary.LittleEndian.Uint64(row[1296:1304])
		outErrors := binary.LittleEndian.Uint64(row[1312:1320])

		ips := ipMap[ifIndex]
		if ips == nil {
			ips = []string{}
		}
		// Keep adapters with active IPs, UP status, or non-zero counters, plus recognizable physical/VPN adapters
		ifTypeName := classifyIfType(ifType, desc+" "+alias)
		if status != "up" && len(ips) == 0 && inOctets == 0 && outOctets == 0 && ifTypeName == "other" {
			continue
		}
		// Guard against uint64 max sentinel returned by some disconnected Windows adapters
		if txSpeed == ^uint64(0) {
			txSpeed = 0
		}

		out = append(out, telemetry.InterfaceInfo{
			Index:         ifIndex,
			Name:          alias,
			Description:   desc,
			InterfaceType: ifTypeName,
			Status:        status,
			MAC:           mac,
			IPs:           ips,
			MTU:           mtu,
			LinkSpeedBps:  txSpeed,
			RxBytes:       inOctets,
			TxBytes:       outOctets,
			RxPackets:     inUcast + inNUcast,
			TxPackets:     outUcast + outNUcast,
			RxErrors:      inErrors,
			TxErrors:      outErrors,
			CountersValid: true,
		})
	}
	return out, nil
}
