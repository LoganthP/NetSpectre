export interface AgentRecord {
  id: string;
  name: string;
  device_id: string;
  hostname: string;
  platform: string;
  arch: string;
  os_version: string;
  agent_version: string;
  status: 'online' | 'paused' | 'delayed' | 'offline' | 'revoked';
  desired_state: string;
  sampling_interval_ms: number;
  last_sequence: number;
  backlog_size: number;
  last_error: string;
  capabilities: Record<string, any>;
  enrolled_at: string;
  last_heartbeat_at: string | null;
}

export interface OverviewData {
  provenance: string;
  agent_status: string;
  agent_count: number;
  online_agents: number;
  metrics: {
    active_applications: number;
    total_applications: number;
    active_connections: number;
    total_connections: number;
    unique_public_destinations: number;
    open_findings: number;
    unread_alerts: number;
    download_bps: number;
    upload_bps: number;
    rx_bytes_total: number;
    tx_bytes_total: number;
    per_app_bandwidth_available: boolean;
  };
  top_apps: { id: string; name: string; active_connections: number; unique_destinations: number; exe_path: string }[];
  recent_findings: { id: string; title: string; severity: string; status: string; entity_label: string; last_seen_at: string }[];
  recent_events: { id: number; event_type: string; application_name: string; protocol: string; remote_endpoint: string; state: string; occurred_at: string }[];
  recent_sessions: { id: string; label: string; status: string; started_at: string; snapshot_count: number; event_count: number }[];
  server_time: string;
}

export interface TopologyNode {
  id: string;
  type: 'host' | 'application' | 'destination';
  label: string;
  size: number;
  status?: string;
  classification?: string;
  risk?: string;
  meta: Record<string, any>;
}

export interface TopologyEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  protocol: string;
  state?: string;
  weight: number;
  ports?: number[];
}

export interface TopologyData {
  provenance: string;
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  total_connections_represented: number;
  bandwidth_weighted: boolean;
  bandwidth_note: string;
}

export interface SelectedEntity {
  type: 'host' | 'application' | 'destination' | 'connection' | 'finding';
  id: string;
  label: string;
  meta?: Record<string, any>;
}
