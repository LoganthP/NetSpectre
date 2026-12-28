import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  CheckCircle2,
  Cloud,
  Database,
  Globe,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { api, relativeTime } from '../services/api';
import { Panel, ProvenanceBadge } from '../components/ui';
import { BarDistributionChart } from '../components/Charts';

function statusBadgeColor(status: string): string {
  if (status === 'online' || status === 'up' || status === 'available' || status === 'configured') {
    return 'text-[var(--accent-green)] bg-[var(--accent-green)]/12 border-[var(--accent-green)]/35';
  }
  if (status === 'degraded' || status === 'delayed' || status === 'stale') {
    return 'text-[var(--accent-amber)] bg-[var(--accent-amber)]/12 border-[var(--accent-amber)]/35';
  }
  if (status === 'unavailable' || status === 'unstarted') {
    return 'text-[var(--text-muted)] bg-[var(--bg-surface)] border-[var(--border-subtle)]';
  }
  return 'text-[var(--accent-coral)] bg-[var(--accent-coral)]/12 border-[var(--accent-coral)]/35';
}

function serviceIcon(key: string) {
  if (key === 'db') return Database;
  if (key === 'worker') return Activity;
  if (key === 'ws') return Wifi;
  if (key === 'ai') return Sparkles;
  return Cloud;
}

export function AgentsPage() {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['cloud-overview'],
    queryFn: api.cloudOverview,
    refetchInterval: 8000,
    placeholderData: (prev) => prev,
  });

  const [notice, setNotice] = useState('');
  const [probingAll, setProbingAll] = useState(false);
  const [probingId, setProbingId] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    name: '',
    target_type: 'http',
    endpoint: '',
    region_label: 'Global',
    interval_seconds: 60,
    description: '',
  });

  const summary = data?.summary || {};
  const services: any[] = data?.services || [];
  const targets: any[] = data?.targets || [];
  const probes: any[] = data?.recent_probes || [];
  const trend: any[] = data?.latency_trend || [];
  const capabilities: any[] = data?.capabilities || [];

  // Host telemetry is a separate, optional source from Render-native cloud probes.
  const { data: hostAgentData, refetch: refetchHostAgents } = useQuery({
    queryKey: ['host-agents'],
    queryFn: api.agents,
    refetchInterval: 5000,
    placeholderData: (prev) => prev,
  });
  const hostAgents: any[] = hostAgentData?.agents || [];
  const [pairing, setPairing] = useState<any>(null);
  const [creatingPairing, setCreatingPairing] = useState(false);

  const generatePairing = async () => {
    setCreatingPairing(true);
    setNotice('');
    try {
      const result = await api.createEnrollmentCode('Render host telemetry');
      setPairing(result);
      refetchHostAgents();
    } catch (err: any) {
      setNotice(`Could not create host-agent pairing code: ${err.message}`);
    } finally {
      setCreatingPairing(false);
    }
  };

  const copyAgentCommand = async () => {
    if (!pairing?.command_windows) return;
    try {
      await navigator.clipboard.writeText(pairing.command_windows);
      setNotice('One-time Render pairing command copied.');
    } catch {
      setNotice('Clipboard access is unavailable. Select and copy the command shown below.');
    }
  };

  const copyAgentRestartCommand = async () => {
    if (!pairing?.command_windows_restart) return;
    try {
      await navigator.clipboard.writeText(pairing.command_windows_restart);
      setNotice('Render agent restart command copied. No new pairing code is needed.');
    } catch {
      setNotice('Clipboard access is unavailable. Select and copy the restart command shown below.');
    }
  };

  const setAgentState = async (agent: any, desired_state: string) => {
    try {
      await api.controlAgent(agent.id, { desired_state });
      await refetchHostAgents();
    } catch (err: any) {
      setNotice(`Could not update agent: ${err.message}`);
    }
  };

  const runAll = async () => {
    setProbingAll(true);
    setNotice('');
    try {
      const res = await api.probeAllCloudTargets();
      setNotice(`Executed ${res.targets_checked} authorized cloud probe(s) in ${res.duration_ms} ms (${res.errors} failed).`);
      refetch();
    } catch (err: any) {
      setNotice(`Probe error: ${err.message}`);
    } finally {
      setProbingAll(false);
    }
  };

  const runOne = async (t: any) => {
    setProbingId(t.id);
    setNotice('');
    try {
      const res = await api.probeCloudTarget(t.id);
      setNotice(`${t.name}: ${res.status.toUpperCase()} (${res.latency_ms} ms)${res.resolved_ip ? ` · ${res.resolved_ip}` : ''}${res.error ? ` · ${res.error}` : ''}`);
      refetch();
    } catch (err: any) {
      setNotice(`Probe error: ${err.message}`);
    } finally {
      setProbingId('');
    }
  };

  const toggleEnabled = async (t: any) => {
    await api.updateCloudTarget(t.id, { enabled: !t.enabled });
    refetch();
  };

  const removeTarget = async (t: any) => {
    await api.deleteCloudTarget(t.id);
    setNotice(`Removed monitoring target "${t.name}".`);
    refetch();
  };

  const createTarget = async () => {
    if (!form.name.trim() || !form.endpoint.trim()) return;
    try {
      await api.createCloudTarget(form);
      setForm({ name: '', target_type: 'http', endpoint: '', region_label: 'Global', interval_seconds: 60, description: '' });
      setShowAdd(false);
      setNotice(`Added authorized ${form.target_type.toUpperCase()} target "${form.name}".`);
      refetch();
    } catch (err: any) {
      setNotice(`Could not add target: ${err.message}`);
    }
  };

  return (
    <div className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-semibold">Cloud Infrastructure Monitor</h1>
            <ProvenanceBadge type="live" />
            <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-cyan)]/14 text-[var(--accent-cyan)] border border-[var(--accent-cyan)]/35">
              CLOUD PROBES + OPTIONAL HOST AGENT
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Cloud-side endpoint probes run independently. Pair a host agent below to stream this computer's real processes, sockets and interface counters.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={runAll}
            disabled={probingAll}
            className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/45 bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)] text-xs font-medium flex items-center gap-1.5 hover:bg-[var(--accent-cyan)]/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${probingAll ? 'animate-spin' : ''}`} />
            {probingAll ? 'Probing…' : 'Run All Probes'}
          </button>
          <button
            onClick={() => setShowAdd(true)}
            className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-cyan)] text-[#060A10] font-semibold text-xs flex items-center gap-1.5 hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" /> Add Target
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2 rounded-xl border border-[var(--accent-cyan)]/35 bg-[var(--accent-cyan)]/10 text-xs text-[var(--accent-cyan)] flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice('')}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {/* Native host telemetry pairing — required for local process/socket/interface data */}
      <Panel innerClassName="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-display text-sm font-semibold flex items-center gap-2">
              <Server className="h-4 w-4 text-[var(--accent-cyan)]" />
              Host Telemetry Agents
              <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">{hostAgents.filter((a) => a.status === 'online').length} online / {hostAgents.length} enrolled</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Connect the native collector on your computer to this Render deployment. Cloud probes alone cannot read local applications, sockets or interface counters.
            </p>
          </div>
          <button
            onClick={generatePairing}
            disabled={creatingPairing}
            className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/45 bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {creatingPairing ? 'Generating…' : 'Pair this computer'}
          </button>
        </div>

        {hostAgents.length > 0 ? (
          <div className="space-y-2">
            {hostAgents.map((agent) => (
              <div key={agent.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)]/50 px-3 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">{agent.name}</span>
                    <span className={`font-mono-tech text-[9.5px] uppercase px-2 py-0.5 rounded-full border ${statusBadgeColor(agent.status)}`}>{agent.status}</span>
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                    {agent.hostname} · {agent.platform} · {agent.agent_version} · last heartbeat {agent.last_heartbeat_at ? relativeTime(agent.last_heartbeat_at) : 'never'}
                    {agent.last_error ? <span className="text-[var(--accent-coral)]"> · {agent.last_error}</span> : null}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {agent.desired_state === 'paused' ? (
                    <button onClick={() => setAgentState(agent, 'active')} className="px-2 py-1 rounded border border-[var(--border-subtle)] text-[10px] hover:border-[var(--accent-cyan)]">Resume</button>
                  ) : (
                    <button onClick={() => setAgentState(agent, 'paused')} className="px-2 py-1 rounded border border-[var(--border-subtle)] text-[10px] hover:border-[var(--accent-cyan)]">Pause</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-3 text-xs text-[var(--text-muted)]">
            No host agent is paired with this Render deployment yet. Generate a one-time pairing command below to start real endpoint telemetry.
          </div>
        )}

        {pairing && (
          <div className="rounded-lg border border-[var(--accent-cyan)]/30 bg-[var(--accent-cyan)]/5 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">One-time Render pairing command</div>
              <span className="text-[10px] text-[var(--text-muted)]">Expires {new Date(pairing.expires_at).toLocaleString()}</span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              On the Windows computer you want to monitor, open PowerShell in your cloned NetSpectre repository and run:
            </p>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-[var(--bg-base)] border border-[var(--border-subtle)] p-3 text-[11px] font-mono-tech text-[var(--accent-cyan)]">{pairing.command_windows}</pre>
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={copyAgentCommand} className="px-3 py-1.5 rounded bg-[var(--accent-cyan)] text-[#061016] text-xs font-semibold">Copy one-time pairing command</button>
              <button onClick={() => setPairing(null)} className="px-3 py-1.5 rounded border border-[var(--border-subtle)] text-xs">Dismiss</button>
            </div>
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 space-y-1">
              <div className="text-[10px] font-semibold text-[var(--text-secondary)]">Use this command for future restarts (no enrollment code):</div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all text-[10px] font-mono-tech text-[var(--text-muted)]">{pairing.command_windows_restart}</pre>
              <button onClick={copyAgentRestartCommand} className="px-2.5 py-1 rounded border border-[var(--border-subtle)] text-[10px]">Copy restart command</button>
            </div>
            <p className="text-[10px] text-[var(--text-muted)]">
              Keep the PowerShell agent process running. It sends real process, socket and interface snapshots to this Render instance every few seconds. The Render pairing uses a separate saved credential file, so it does not overwrite an existing localhost:8083 agent pairing. The enrollment code can only be used once.
            </p>
          </div>
        )}
      </Panel>

      {/* Live Cloud Services Status Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3">
        {services.map((s) => {
          const Icon = serviceIcon(s.key);
          return (
            <Panel key={s.key} innerClassName="p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className="h-4 w-4 text-[var(--accent-cyan)] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-display text-xs font-semibold truncate">{s.name}</div>
                    <div className="text-[9.5px] font-mono-tech text-[var(--text-muted)] truncate">{s.kind}</div>
                  </div>
                </div>
                <span className={`font-mono-tech text-[9.5px] uppercase px-2 py-0.5 rounded-full border shrink-0 ${statusBadgeColor(s.status)}`}>
                  {s.status}
                </span>
              </div>
              <div className="text-[10.5px] text-[var(--text-secondary)]">{s.detail}</div>
              {typeof s.latency_ms === 'number' && (
                <div className="font-mono-tech text-[10px] text-[var(--accent-cyan)]">Latency: {s.latency_ms} ms</div>
              )}
            </Panel>
          );
        })}
      </div>

      {/* Summary KPI Strip */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] grid grid-cols-2 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)] font-mono-tech">
        {[
          { label: 'Authorized Targets', value: summary.total_targets ?? 0 },
          { label: 'Online (Fresh)', value: summary.online_targets ?? 0 },
          { label: 'Stale / Unknown', value: (summary.stale_targets ?? 0) + (summary.unknown_targets ?? 0) },
          { label: 'Degraded / Down', value: (summary.degraded_targets ?? 0) + (summary.down_targets ?? 0) },
          { label: 'Avg Probe Latency', value: `${summary.avg_latency_ms ?? 0} ms` },
          { label: 'Success Rate', value: `${summary.success_rate_pct ?? 0}%` },
          { label: 'Worker Mode', value: summary.worker_mode === 'render_worker' ? 'RENDER' : 'EMBEDDED' },
        ].map((k) => (
          <div key={k.label} className="px-4 py-3">
            <div className="text-[9.5px] uppercase text-[var(--text-muted)]">{k.label}</div>
            <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5">{isLoading && !data ? '…' : k.value}</div>
          </div>
        ))}
      </div>

      {/* Targets + Latency Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-7" innerClassName="overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <div className="font-display text-sm font-semibold flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--accent-cyan)]" /> Authorized Monitoring Targets ({targets.length})
            </div>
            <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">HTTP · DNS · TCP</span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]/50 max-h-[340px] overflow-y-auto">
            {targets.map((t) => (
              <div key={t.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[var(--text-primary)]">{t.name}</span>
                    <span className="font-mono-tech text-[9.5px] uppercase px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--accent-cyan)]">{t.target_type}</span>
                    <span className={`font-mono-tech text-[9.5px] uppercase px-1.5 py-0.5 rounded border ${statusBadgeColor(t.effective_status || t.last_status)}`}>
                      {t.effective_status || t.last_status}
                    </span>
                  </div>
                  <div className="font-mono-tech text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                    {t.endpoint} · {t.region_label} · every {t.interval_seconds}s · {t.last_latency_ms ? `${t.last_latency_ms} ms` : 'pending'} · {relativeTime(t.last_checked_at)}
                    {t.last_error && <span className="text-[var(--accent-coral)] ml-1">({t.last_error})</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => runOne(t)}
                    disabled={probingId === t.id}
                    title="Probe now"
                    className="px-2 py-1 rounded border border-[var(--border-subtle)] text-[10.5px] hover:border-[var(--accent-cyan)]/45 flex items-center gap-1 disabled:opacity-40"
                  >
                    <RefreshCw className={`h-3 w-3 ${probingId === t.id ? 'animate-spin' : ''}`} /> Probe
                  </button>
                  <button
                    onClick={() => toggleEnabled(t)}
                    title={t.enabled ? 'Pause target' : 'Resume target'}
                    className="p-1.5 rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-amber)]"
                  >
                    {t.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    onClick={() => removeTarget(t)}
                    title="Delete target"
                    className="p-1.5 rounded border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--accent-coral)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel className="lg:col-span-5" innerClassName="p-4 space-y-2">
          <div className="font-display text-sm font-semibold">Measured Probe Latency Trend (ms)</div>
          {trend.length > 0 ? (
            <BarDistributionChart
              items={trend.slice(-12).map((p) => ({ name: p.timestamp.slice(11, 19), value: Math.round(p.latency_ms) }))}
              height={265}
              color="#39D8ED"
            />
          ) : (
            <div className="h-[265px] flex items-center justify-center text-xs text-[var(--text-muted)]">
              Click <strong>Run All Probes</strong> or wait for the scheduled cycle to record real latency measurements.
            </div>
          )}
        </Panel>
      </div>

      {/* Recent Probe Observations */}
      <Panel innerClassName="overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] font-display text-sm font-semibold">
          Recent Probe Observations ({probes.length})
        </div>
        <div className="max-h-[240px] overflow-auto">
          <table className="w-full text-[11px] font-mono-tech">
            <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[var(--text-muted)] text-[10px] uppercase">
              <tr>
                <th className="text-left px-3 py-2">Time</th>
                <th className="text-left px-3 py-2">Target</th>
                <th className="text-left px-3 py-2">Type</th>
                <th className="text-left px-3 py-2">Status</th>
                <th className="text-right px-3 py-2">Latency</th>
                <th className="text-left px-3 py-2">Resolved / HTTP</th>
                <th className="text-left px-3 py-2">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]/40">
              {probes.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-1.5 text-[var(--text-muted)]">{p.checked_at.slice(11, 19)}</td>
                  <td className="px-3 py-1.5 font-sans text-[var(--text-primary)]">{p.target_name}</td>
                  <td className="px-3 py-1.5 uppercase text-[var(--accent-cyan)]">{p.target_type}</td>
                  <td className="px-3 py-1.5 uppercase">{p.status}</td>
                  <td className="px-3 py-1.5 text-right">{p.latency_ms} ms</td>
                  <td className="px-3 py-1.5 text-[var(--text-secondary)]">{p.status_code ? `HTTP ${p.status_code}` : ''}{p.resolved_ip ? ` ${p.resolved_ip}` : ''}</td>
                  <td className="px-3 py-1.5 text-[var(--accent-coral)] truncate max-w-[200px]">{p.error || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Honest Cloud-Native Capability Matrix */}
      <Panel innerClassName="p-4 space-y-3">
        <div className="font-display text-sm font-semibold flex items-center gap-2">
          <Server className="h-4 w-4 text-[var(--accent-cyan)]" /> Render Cloud Capability Matrix (Transparent Scope)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
          {capabilities.map((cap) => (
            <div key={cap.label} className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)] flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                  {cap.status === 'available' && <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-green)] shrink-0" />}
                  {cap.label}
                </div>
                <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{cap.source}</div>
              </div>
              <span className={`font-mono-tech text-[9.5px] uppercase px-2 py-0.5 rounded-full border shrink-0 ${statusBadgeColor(cap.status)}`}>
                {cap.status}
              </span>
            </div>
          ))}
        </div>
      </Panel>

      {/* Add Target Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-bright)] bg-[var(--bg-elevated)] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <div className="font-display text-sm font-semibold">Add Authorized Monitoring Target</div>
              <button onClick={() => setShowAdd(false)}><X className="h-4 w-4 text-[var(--text-muted)]" /></button>
            </div>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Target name (e.g. Production API)" className="w-full px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)]" />
            <div className="grid grid-cols-2 gap-2">
              <select value={form.target_type} onChange={(e) => setForm({ ...form, target_type: e.target.value })} className="px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)]">
                <option value="http">HTTP / HTTPS</option>
                <option value="dns">DNS Resolution</option>
                <option value="tcp">TCP Port Handshake</option>
              </select>
              <input value={form.region_label} onChange={(e) => setForm({ ...form, region_label: e.target.value })} placeholder="Region label" className="px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)]" />
            </div>
            <input value={form.endpoint} onChange={(e) => setForm({ ...form, endpoint: e.target.value })} placeholder={form.target_type === 'tcp' ? 'host:port (e.g. 1.1.1.1:53)' : form.target_type === 'dns' ? 'domain (e.g. example.com)' : 'https://example.com/health'} className="w-full px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)] font-mono-tech" />
            <input type="number" min={15} value={form.interval_seconds} onChange={(e) => setForm({ ...form, interval_seconds: Number(e.target.value) || 60 })} placeholder="Interval (seconds)" className="w-full px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)]" />
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setShowAdd(false)} className="px-3 py-1.5 rounded border border-[var(--border-subtle)]">Cancel</button>
              <button onClick={createTarget} className="px-4 py-1.5 rounded bg-[var(--accent-cyan)] text-[#060A10] font-semibold">Add Target</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
