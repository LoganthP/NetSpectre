package capabilities

// Status describes the true runtime availability of a telemetry capability.
type Status string

const (
	StatusAvailable         Status = "available"
	StatusLimited           Status = "limited"
	StatusRequiresElevation Status = "requires_elevation"
	StatusOptional          Status = "optional"
	StatusUnsupported       Status = "unsupported"
)

// Item documents a single telemetry capability honestly.
type Item struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Status Status `json:"status"`
	Source string `json:"source"`
	Detail string `json:"detail"`
}

// Matrix is the machine-readable and UI-visible capability declaration sent by each agent.
type Matrix struct {
	Platform               string `json:"platform"`
	Arch                   string `json:"arch"`
	Collector              string `json:"collector"`
	IsElevated             bool   `json:"is_elevated"`
	ProcessEnumeration     Item   `json:"process_enumeration"`
	ProcessAttribution     Item   `json:"process_attribution"`
	TCPVisibility          Item   `json:"tcp_visibility"`
	UDPVisibility          Item   `json:"udp_visibility"`
	ConnectionLifecycle    Item   `json:"connection_lifecycle"`
	InterfaceBandwidth     Item   `json:"interface_bandwidth"`
	ApplicationBandwidth   Item   `json:"application_bandwidth"`
	ConnectionBandwidth    Item   `json:"connection_bandwidth"`
	DNSVisibility          Item   `json:"dns_visibility"`
	OptionalPacketCapture  Item   `json:"optional_packet_capture"`
	EnhancedMonitoring     Item   `json:"enhanced_monitoring"`
	RequiredPrivilegesNote string `json:"required_privileges_note"`
}
