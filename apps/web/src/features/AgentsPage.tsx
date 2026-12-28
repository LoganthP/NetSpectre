import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Pause, Play, Plus, Shield, Square, Trash2 } from 'lucide-react';
import { api, relativeTime } from '../services/api';
import { Panel, ProvenanceBadge } from '../components/ui';

export function AgentsPage() {
  const { data, refetch } = useQuery({ queryKey: ['agents'], queryFn: api.agents, refetchInterval: 4000 });
  const [label, setLabel] = useState('Windows Host');
  const [codeData, setCodeData] = useState<any>(null);
  const [copied, setCopied] = useState('');

  const generate = async () => {
    const res = await api.createEnrollmentCode(label);
    setCodeData(res);
  };

  const copy = (txt: string, key: string) => {
    navigator.clipboard.writeText(txt);
    setCopied(key);
    setTimeout(() => setCopied(''), 1800);
  };

  const control = async (id: string, desired_state: string) => {
    await api.controlAgent(id, { desired_state });
    refetch();
  };

  const remove = async (id: string) => {
    await api.deleteAgent(id);
    refetch();
  };

  const agents = data?.agents || [];

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold">Native Host Agents & Pairing</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Run the lightweight Go agent directly on your authorized host OS to collect real processes, sockets, and interface counters without privileged Docker containers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input value={label} onChange={(e) => setLabel(e.target.value)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs w-40 outline-none" />
          <button onClick={generate} className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-cyan)] text-[#080D14] font-semibold text-xs flex items-center gap-1.5">
            <Plus className="h-3.5 w-3.5" /> Generate Pairing Code
          </button>
        </div>
      </div>

      {codeData && (
        <Panel innerClassName="p-5 space-y-3 border border-[var(--accent-cyan)]/40">
          <div className="flex items-center justify-between">
            <div className="font-display text-sm font-semibold text-[var(--accent-cyan)]">One-Time Agent Enrollment Code Generated</div>
            <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">Expires {new Date(codeData.expires_at).toLocaleString()}</span>
          </div>
          <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)]">
            <code className="font-mono-tech text-xs text-[var(--accent-green)] flex-1">{codeData.command_windows}</code>
            <button onClick={() => copy(codeData.command_windows, 'win')} className="px-2.5 py-1 rounded bg-[var(--bg-surface)] text-[10px] font-mono-tech flex items-center gap-1">
              {copied === 'win' ? <Check className="h-3 w-3 text-[var(--accent-green)]" /> : <Copy className="h-3 w-3" />} Windows
            </button>
          </div>
          <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)]">
            <code className="font-mono-tech text-xs text-[var(--text-secondary)] flex-1">{codeData.command_linux}</code>
            <button onClick={() => copy(codeData.command_linux, 'lin')} className="px-2.5 py-1 rounded bg-[var(--bg-surface)] text-[10px] font-mono-tech flex items-center gap-1">
              {copied === 'lin' ? <Check className="h-3 w-3 text-[var(--accent-green)]" /> : <Copy className="h-3 w-3" />} Linux
            </button>
          </div>
        </Panel>
      )}

      {agents.length === 0 ? (
        <Panel innerClassName="p-8 text-center">
          <Shield className="h-8 w-8 mx-auto text-[var(--accent-cyan)] mb-3" />
          <h3 className="font-display text-base font-semibold">No Enrolled Agents Yet</h3>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-md mx-auto">
            Click <strong>Generate Pairing Code</strong> above, then run <code className="font-mono-tech text-[var(--accent-cyan)]">.\scripts\start-agent.ps1 -EnrollCode &lt;CODE&gt;</code> on your Windows host.
          </p>
        </Panel>
      ) : (
        <div className="space-y-4">
          {agents.map((a) => (
            <Panel key={a.id} innerClassName="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="font-display text-base font-bold">{a.name}</h2>
                    <ProvenanceBadge type={a.status === 'online' ? 'live' : a.status} />
                  </div>
                  <div className="font-mono-tech text-[11px] text-[var(--text-muted)] mt-0.5">
                    {a.hostname} · {a.os_version} ({a.platform}/{a.arch}) · v{a.agent_version} · seq #{a.last_sequence} · heartbeat {relativeTime(a.last_heartbeat_at)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {a.desired_state === 'paused' ? (
                    <button onClick={() => control(a.id, 'active')} className="px-3 py-1.5 rounded-lg bg-[var(--accent-green)]/15 border border-[var(--accent-green)]/40 text-[var(--accent-green)] text-xs flex items-center gap-1">
                      <Play className="h-3.5 w-3.5" /> Resume
                    </button>
                  ) : (
                    <button onClick={() => control(a.id, 'paused')} className="px-3 py-1.5 rounded-lg bg-[var(--accent-amber)]/15 border border-[var(--accent-amber)]/40 text-[var(--accent-amber)] text-xs flex items-center gap-1">
                      <Pause className="h-3.5 w-3.5" /> Pause
                    </button>
                  )}
                  <button onClick={() => control(a.id, 'stop')} className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs flex items-center gap-1">
                    <Square className="h-3.5 w-3.5" /> Stop
                  </button>
                  <button onClick={() => remove(a.id)} className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--accent-coral)]">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {a.capabilities && Object.keys(a.capabilities).length > 0 && (
                <div>
                  <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2">
                    Verified Runtime Capability Matrix (Elevated: {a.capabilities.is_elevated ? 'Yes' : 'No'})
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                    {Object.values(a.capabilities)
                      .filter((v: any) => v && typeof v === 'object' && v.label)
                      .map((cap: any) => (
                        <div key={cap.key} className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)] flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-medium text-[var(--text-primary)]">{cap.label}</div>
                            <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{cap.source}</div>
                          </div>
                          <ProvenanceBadge type={cap.status === 'available' ? 'live' : cap.status} />
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
