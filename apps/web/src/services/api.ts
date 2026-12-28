const BASE = '/api/v1';

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      msg = err.detail || err.message || msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  health: () => req<any>('/health'),
  overview: () => req<import('../types').OverviewData>('/overview'),
  topology: (params = '') => req<import('../types').TopologyData>(`/topology${params}`),
  agents: () => req<{ agents: import('../types').AgentRecord[] }>('/agents'),
  createEnrollmentCode: (label: string) =>
    req<{ enrollment_code: string; expires_at: string; command_windows: string; command_linux: string }>('/agents/enrollment-codes', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),
  controlAgent: (id: string, body: { desired_state?: string; sampling_interval_ms?: number }) =>
    req(`/agents/${id}/control`, { method: 'PATCH', body: JSON.stringify(body) }),
  revokeAgent: (id: string) => req(`/agents/${id}/revoke`, { method: 'POST' }),
  deleteAgent: (id: string) => req(`/agents/${id}`, { method: 'DELETE' }),
  applications: (q = '', activeOnly = false, includeKernelTw = false) =>
    req<{ applications: any[] }>(`/applications?q=${encodeURIComponent(q)}&active_only=${activeOnly}&include_kernel_timewait=${includeKernelTw}`),
  applicationDetail: (id: string) => req<any>(`/applications/${id}`),
  togglePinApp: (id: string) => req<{ id: string; pinned: boolean }>(`/applications/${id}/pin`, { method: 'PATCH' }),
  connections: (qs = '') => req<{ connections: any[] }>(`/connections${qs}`),
  compareApps: (a: string, b: string) =>
    req<any>(`/compare?app_a=${encodeURIComponent(a)}&app_b=${encodeURIComponent(b)}`),
  networkStory: (sessionId = '') =>
    req<any>(`/story${sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ''}`),
  workspaces: () => req<{ workspaces: any[] }>('/workspaces'),
  saveWorkspace: (body: { name: string; mode: string; selected_ids: string[]; filters: any }) =>
    req<any>('/workspaces', { method: 'POST', body: JSON.stringify(body) }),
  connectionEvents: (limit = 100) => req<{ events: any[] }>(`/connections/events?limit=${limit}`),
  interfaces: () => req<{ interfaces: any[] }>('/interfaces'),
  trafficAnalytics: (minutes = 60) => req<any>(`/analytics/traffic?minutes=${minutes}`),
  destinations: (classification = '') => req<any>(`/destinations${classification ? `?classification=${classification}` : ''}`),
  atlasPaths: (protocol = '', appFilter = '') =>
    req<any>(`/atlas/paths?protocol=${encodeURIComponent(protocol)}&app_filter=${encodeURIComponent(appFilter)}`),
  enrichBatch: (limit = 20) => req<any>(`/destinations/enrich-batch?limit=${limit}`, { method: 'POST' }),
  enrichDestination: (ip: string, force = false) => req<any>(`/destinations/${encodeURIComponent(ip)}/enrich?force=${force}`, { method: 'POST' }),
  findings: (status = '', severity = '') =>
    req<{ findings: any[] }>(`/findings?status=${status}&severity=${severity}`),
  updateFinding: (id: string, status: string, dismiss_reason = '') =>
    req(`/findings/${id}`, { method: 'PATCH', body: JSON.stringify({ status, dismiss_reason }) }),
  alerts: () => req<{ alerts: any[]; rules: any[] }>('/alerts'),
  createAlertRule: (body: any) => req('/alerts/rules', { method: 'POST', body: JSON.stringify(body) }),
  deleteAlertRule: (id: string) => req(`/alerts/rules/${id}`, { method: 'DELETE' }),
  ackAlert: (id: string) => req(`/alerts/${id}/ack`, { method: 'PATCH' }),
  policies: () => req<any>('/policies'),
  createPolicy: (body: any) => req<any>('/policies', { method: 'POST', body: JSON.stringify(body) }),
  updatePolicy: (id: string, body: any) => req<any>(`/policies/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  duplicatePolicy: (id: string) => req<any>(`/policies/${id}/duplicate`, { method: 'POST' }),
  testPolicy: (id: string, limit = 300) => req<any>(`/policies/${id}/test?limit=${limit}`, { method: 'POST' }),
  deletePolicy: (id: string) => req(`/policies/${id}`, { method: 'DELETE' }),
  fingerprints: () => req<{ fingerprints: any[] }>('/fingerprints'),
  sessions: () => req<{ sessions: any[] }>('/sessions'),
  deleteSession: (id: string) => req(`/sessions/${id}`, { method: 'DELETE' }),
  replaySnapshots: (sessionId = '') =>
    req<{ snapshots: any[] }>(`/replay/snapshots${sessionId ? `?session_id=${sessionId}` : ''}`),
  investigations: () => req<{ investigations: any[] }>('/investigations'),
  createInvestigation: (body: any) => req<any>('/investigations', { method: 'POST', body: JSON.stringify(body) }),
  createInvestigationFromEntity: (entity_type: string, entity_label: string) =>
    req<{ id: string; title: string; nodes: number; edges: number }>('/investigations/from-entity', {
      method: 'POST',
      body: JSON.stringify({ entity_type, entity_label }),
    }),
  aiEntityContext: (entity_type: string, label: string) =>
    req<any>(`/ai/entity-context?entity_type=${encodeURIComponent(entity_type)}&label=${encodeURIComponent(label)}`),
  updateInvestigation: (id: string, body: any) =>
    req<any>(`/investigations/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  investigationSuggestions: (id: string) => req<{ suggestions: any[] }>(`/investigations/${id}/suggestions`),
  investigationReport: (id: string) => req<any>(`/investigations/${id}/report`),
  deleteInvestigation: (id: string) => req(`/investigations/${id}`, { method: 'DELETE' }),
  imports: (q = '', category = '', fmt = '') =>
    req<{ imports: any[] }>(`/imports?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}&fmt=${encodeURIComponent(fmt)}`),
  importAnalytics: (id: string, qs = '') => req<any>(`/imports/${id}/analytics${qs}`),
  compareImports: (a: string, b: string) => req<any>(`/imports/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  updateImport: (id: string, body: any) => req<any>(`/imports/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  reanalyzeImport: (id: string) => req<any>(`/imports/${id}/reanalyze`, { method: 'POST' }),
  deleteImport: (id: string, cascade = true) => req<any>(`/imports/${id}?cascade=${cascade}`, { method: 'DELETE' }),
  bulkImports: (body: { action: string; ids: string[]; tag?: string; category?: string }) =>
    req<any>('/imports/bulk', { method: 'POST', body: JSON.stringify(body) }),
  uploadCapture: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<any>('/imports', { method: 'POST', body: fd });
  },
  aiStatus: () => req<any>('/ai/health'),
  aiHealth: () => req<any>('/ai/health'),
  aiSettings: () => req<any>('/ai/settings'),
  updateAiSettings: (body: any) => req<any>('/ai/settings', { method: 'PUT', body: JSON.stringify(body) }),
  aiLoadModel: (model: string) => req<any>('/ai/models/load', { method: 'POST', body: JSON.stringify({ model }) }),
  aiUnloadModel: (model: string) => req<any>('/ai/models/unload', { method: 'POST', body: JSON.stringify({ model }) }),
  aiBenchmark: (model = '') => req<any>('/ai/benchmark', { method: 'POST', body: JSON.stringify({ model }) }),
  aiConversations: () => req<{ conversations: any[] }>('/ai/conversations'),
  aiQuery: (body: { prompt: string; model?: string; conversation_id?: string; context_entity?: any }) =>
    req<any>('/ai/query', { method: 'POST', body: JSON.stringify(body) }),
  search: (q: string) => req<{ results: any[] }>(`/search?q=${encodeURIComponent(q)}`),
  preferences: () => req<{ preferences: Record<string, any> }>('/preferences'),
  putPreference: (key: string, value: any) =>
    req(`/preferences/${key}`, { method: 'PUT', body: JSON.stringify({ value }) }),
  diagnostics: () => req<any>('/diagnostics'),
  purgeAll: () => req<any>('/privacy/purge', { method: 'POST' }),
  cloudHealth: () => req<any>('/cloud/health'),
  cloudOverview: () => req<any>('/cloud/overview'),
  cloudTargets: () => req<{ targets: any[] }>('/cloud/targets'),
  createCloudTarget: (body: any) => req<any>('/cloud/targets', { method: 'POST', body: JSON.stringify(body) }),
  updateCloudTarget: (id: string, body: any) => req<any>(`/cloud/targets/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteCloudTarget: (id: string) => req<any>(`/cloud/targets/${id}`, { method: 'DELETE' }),
  probeCloudTarget: (id: string) => req<any>(`/cloud/targets/${id}/probe`, { method: 'POST' }),
  probeAllCloudTargets: () => req<any>('/cloud/probe-all', { method: 'POST' }),
  cloudProbes: (targetId = '', limit = 100) =>
    req<{ probes: any[] }>(`/cloud/probes?target_id=${encodeURIComponent(targetId)}&limit=${limit}`),
};

export function formatBps(bps: number): string {
  if (!bps || bps <= 0) return '0 B/s';
  const bytesPerSec = bps / 8;
  if (bytesPerSec < 1024) return `${bytesPerSec.toFixed(0)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  if (bytesPerSec < 1024 * 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
  return `${(bytesPerSec / (1024 * 1024 * 1024)).toFixed(2)} GB/s`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function relativeTime(iso?: string | null): string {
  if (!iso) return 'never';
  const diff = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 5) return 'just now';
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}
