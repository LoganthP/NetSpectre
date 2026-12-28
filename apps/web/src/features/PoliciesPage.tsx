import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Copy,
  FlaskConical,
  Pause,
  Play,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { api, relativeTime } from '../services/api';
import { Panel, SeverityBadge } from '../components/ui';

const TEMPLATES = [
  {
    name: 'Non-Standard Remote Ports',
    policy_type: 'unexpected_port',
    target: 'nonstd',
    severity: 'informational',
    description: 'Flag remote public connections outside HTTP/HTTPS/DNS/NTP (observation-only).',
  },
  {
    name: 'High Destination Diversity',
    policy_type: 'dest_diversity_threshold',
    target: '12',
    severity: 'medium',
    description: 'Alert when any single application contacts 12+ unique destinations in one batch.',
  },
  {
    name: 'Unusual Local Listeners',
    policy_type: 'unusual_listener',
    target: '*',
    severity: 'low',
    description: 'Observe applications opening listening TCP/UDP sockets.',
  },
  {
    name: 'First-Seen Public IP Watch',
    policy_type: 'new_destination',
    target: '*',
    severity: 'informational',
    description: 'Log newly observed public destinations across monitored apps.',
  },
];

export function PoliciesPage() {
  const { data, refetch } = useQuery({ queryKey: ['policies'], queryFn: api.policies, refetchInterval: 10000 });
  const policies: any[] = data?.policies || [];
  const stats = data?.stats || {};

  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState('watchlist_ip');
  const [target, setTarget] = useState('');
  const [appScope, setAppScope] = useState('');
  const [severity, setSeverity] = useState('medium');
  const [suppression, setSuppression] = useState(300);
  const [testResult, setTestResult] = useState<any | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const create = async () => {
    if (!name.trim()) return;
    await api.createPolicy({
      name: name.trim(),
      description: description.trim(),
      policy_type: type,
      target: target.trim() || '*',
      app_scope: appScope.trim(),
      severity,
      suppression_seconds: suppression,
      enabled: true,
    });
    setName('');
    setDescription('');
    setTarget('');
    setAppScope('');
    setShowBuilder(false);
    refetch();
  };

  const applyTemplate = async (tpl: typeof TEMPLATES[number]) => {
    await api.createPolicy({ ...tpl, suppression_seconds: 300, enabled: true });
    refetch();
  };

  const runTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await api.testPolicy(id, 300);
      setTestResult(res);
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Monitoring Policies</h1>
          <p className="text-xs text-[var(--accent-amber)]">
            {data?.disclaimer || 'Observation-only policies generate findings and alerts. NetSpectre does not act as a firewall.'}
          </p>
        </div>
        <button
          onClick={() => setShowBuilder((v) => !v)}
          className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-cyan)] text-[#060A10] font-semibold text-xs flex items-center gap-1.5"
        >
          <Plus className="h-3.5 w-3.5" /> {showBuilder ? 'Close Builder' : 'New Policy'}
        </button>
      </div>

      {/* Policy Dashboard KPI Ribbon */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] grid grid-cols-2 md:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Total</div><div className="font-mono-tech text-lg font-semibold mt-0.5">{stats.total ?? policies.length}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Active</div><div className="font-mono-tech text-lg font-semibold text-[var(--accent-green)] mt-0.5">{stats.active ?? 0}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Disabled</div><div className="font-mono-tech text-lg font-semibold text-[var(--text-muted)] mt-0.5">{stats.disabled ?? 0}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Triggered</div><div className="font-mono-tech text-lg font-semibold text-[var(--accent-amber)] mt-0.5">{stats.triggered ?? 0}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Total Matches</div><div className="font-mono-tech text-lg font-semibold text-[var(--accent-cyan)] mt-0.5">{stats.total_matches ?? 0}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Last Eval</div><div className="font-mono-tech text-xs mt-1.5">{stats.last_evaluated_at ? relativeTime(stats.last_evaluated_at) : 'pending'}</div></div>
      </div>

      {/* Progressive-disclosure Rule Builder */}
      {showBuilder && (
        <Panel innerClassName="p-4 space-y-3">
          <div className="font-display text-sm font-semibold">Create Observation Rule</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Policy Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Unexpected SSH Outbound" className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none" />
            </div>
            <div>
              <label className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Rule Type</label>
              <select value={type} onChange={(e) => setType(e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs">
                <option value="watchlist_ip">Watchlist IP / Prefix</option>
                <option value="watch_app">Watch Application</option>
                <option value="expected_destination">Expected Destination Allow-List</option>
                <option value="new_destination">Newly Observed Public Destination</option>
                <option value="unexpected_port">Unexpected Remote Port</option>
                <option value="unusual_listener">Unusual Listener Port</option>
                <option value="dest_diversity_threshold">Destination Diversity Threshold</option>
                <option value="app_activity_threshold">Application Activity Threshold</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Target (IP, port, count, or `nonstd`)</label>
              <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g., 22 or nonstd or 12" className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs font-mono-tech outline-none" />
            </div>
            <div>
              <label className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">App Scope (optional)</label>
              <input value={appScope} onChange={(e) => setAppScope(e.target.value)} placeholder="e.g., chrome.exe" className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none" />
            </div>
            <div>
              <label className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Severity</label>
              <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs">
                <option value="informational">Informational</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Suppression Window (seconds)</label>
              <input type="number" min={30} value={suppression} onChange={(e) => setSuppression(Number(e.target.value))} className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs font-mono-tech outline-none" />
            </div>
          </div>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional analyst description..." className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none" />
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowBuilder(false)} className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs">Cancel</button>
            <button onClick={create} className="px-4 py-1.5 rounded-lg bg-[var(--accent-cyan)] text-[#060A10] text-xs font-semibold">Save Policy</button>
          </div>
        </Panel>
      )}

      {/* Onboarding Starter Templates when empty */}
      {policies.length === 0 ? (
        <Panel innerClassName="p-6 space-y-5">
          <div className="text-center max-w-xl mx-auto">
            <ShieldAlert className="h-7 w-7 mx-auto text-[var(--accent-cyan)] mb-2" />
            <h2 className="font-display text-base font-bold">Start With Observation-Only Templates</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Every policy evaluates live telemetry continuously with deduplication & suppression, creating traceable Findings (never blocking traffic).
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {TEMPLATES.map((tpl) => (
              <div key={tpl.name} className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/60 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <SeverityBadge severity={tpl.severity} />
                  </div>
                  <div className="font-display text-sm font-semibold text-[var(--text-primary)]">{tpl.name}</div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">{tpl.description}</p>
                </div>
                <button
                  onClick={() => applyTemplate(tpl)}
                  className="w-full py-1.5 rounded-lg bg-[var(--accent-cyan)]/14 border border-[var(--accent-cyan)]/40 text-[var(--accent-cyan)] text-[11px] font-medium hover:bg-[var(--accent-cyan)]/22"
                >
                  + Deploy Template
                </button>
              </div>
            ))}
          </div>
        </Panel>
      ) : (
        <Panel innerClassName="divide-y divide-[var(--border-subtle)]/60">
          {policies.map((p: any) => (
            <div key={p.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-[var(--text-primary)]">{p.name}</span>
                  <SeverityBadge severity={p.severity || 'medium'} />
                  <span className={`font-mono-tech text-[9.5px] uppercase px-1.5 py-0.5 rounded ${p.enabled ? 'bg-[var(--accent-green)]/12 text-[var(--accent-green)]' : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'}`}>
                    {p.enabled ? 'active' : 'disabled'}
                  </span>
                </div>
                <div className="font-mono-tech text-[10.5px] text-[var(--accent-cyan)] mt-0.5">
                  {p.policy_type} → {p.target || '*'} {p.app_scope ? `· scope: ${p.app_scope}` : ''} · suppress: {p.suppression_seconds}s
                </div>
                <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                  Matches: <strong className="text-[var(--text-primary)]">{p.match_count || 0}</strong>
                  {p.last_matched_at ? ` · last hit ${relativeTime(p.last_matched_at)}` : ''}
                  {p.last_evaluated_at ? ` · evaluated ${relativeTime(p.last_evaluated_at)}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => runTest(p.id)}
                  disabled={testingId === p.id}
                  title="Dry-run test against recorded history"
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[10.5px] flex items-center gap-1 hover:border-[var(--accent-cyan)]/45 hover:text-[var(--accent-cyan)]"
                >
                  <FlaskConical className="h-3 w-3" /> {testingId === p.id ? 'Testing…' : 'Test'}
                </button>
                <button
                  onClick={async () => { await api.updatePolicy(p.id, { enabled: !p.enabled }); refetch(); }}
                  title={p.enabled ? 'Disable policy' : 'Enable policy'}
                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {p.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  onClick={async () => { await api.duplicatePolicy(p.id); refetch(); }}
                  title="Duplicate policy"
                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                {confirmDel === p.id ? (
                  <div className="flex gap-1">
                    <button onClick={async () => { await api.deletePolicy(p.id); setConfirmDel(null); refetch(); }} className="px-2 py-1 rounded text-[10px] bg-[var(--accent-coral)] text-white">Delete</button>
                    <button onClick={() => setConfirmDel(null)} className="px-2 py-1 rounded text-[10px] bg-[var(--bg-surface)]">Cancel</button>
                  </div>
                ) : (
                  <button onClick={() => setConfirmDel(p.id)} className="p-1.5 text-[var(--text-muted)] hover:text-[var(--accent-coral)]" title="Delete policy">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </Panel>
      )}

      {/* Historical Dry-Run Test Result Modal */}
      {testResult && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[80vh] rounded-2xl border border-[var(--border-bright)] bg-[var(--bg-elevated)] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <div className="font-display text-sm font-semibold">Dry-Run Test: {testResult.policy_name}</div>
                <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                  Sampled {testResult.sampled_records} records · {testResult.matched_count} matched · {testResult.non_matched_count} non-matched
                </div>
              </div>
              <button onClick={() => setTestResult(null)} className="p-1 text-[var(--text-muted)]"><X className="h-4 w-4" /></button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2 text-xs">
              <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                {testResult.explanation} <span className="text-[var(--accent-amber)] block mt-1">{testResult.missing_telemetry}</span>
              </div>
              {(testResult.matches || []).length === 0 ? (
                <div className="py-6 text-center text-[var(--text-muted)]">No historical records matched this rule.</div>
              ) : (
                testResult.matches.map((m: any, i: number) => (
                  <div key={i} className="px-3 py-2 rounded-lg bg-[var(--bg-base)]/50 border border-[var(--border-subtle)]/70">
                    <div className="font-mono-tech text-[11px] text-[var(--accent-cyan)]">{m.application} → {m.remote_ip}{m.port ? `:${m.port}` : ''} ({m.protocol})</div>
                    <div className="text-[10.5px] text-[var(--text-secondary)] mt-0.5">{m.reason}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
