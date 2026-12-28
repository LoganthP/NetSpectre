import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Eye, ShieldAlert, Sparkles, XCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api, relativeTime } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge, SeverityBadge } from '../components/ui';

export function IntelligencePage() {
  const nav = useNavigate();
  const [statusFilter, setStatusFilter] = useState('');
  const { data: fData, refetch } = useQuery({ queryKey: ['findings', statusFilter], queryFn: () => api.findings(statusFilter), refetchInterval: 6000 });
  const { data: dData } = useQuery({ queryKey: ['destinations-intel'], queryFn: () => api.destinations(), refetchInterval: 10000 });

  const findings = fData?.findings || [];
  const dests = dData?.destinations || [];

  const update = async (id: string, status: string, reason = '') => {
    await api.updateFinding(id, status, reason);
    refetch();
  };

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold">Explainable Security Intelligence</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Every finding discloses its rule ID, supporting observations, sources, and limitations. External threat intel is{' '}
            <strong className="text-[var(--text-primary)]">{dData?.external_intel_enabled ? 'ENABLED' : 'DISABLED (offline-first)'}</strong>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => nav('/ai-analyst')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)]/45 mr-1"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent-cyan)]" /> Ask AI Analyst
          </button>
          {['', 'open', 'acknowledged', 'investigating', 'dismissed'].map((s) => (
            <button
              key={s || 'all'}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-medium border ${
                statusFilter === s
                  ? 'bg-[var(--accent-cyan)]/15 text-[var(--accent-cyan)] border-[var(--accent-cyan)]/40'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              {s ? s.toUpperCase() : 'ALL'}
            </button>
          ))}
        </div>
      </div>

      <Panel innerClassName="divide-y divide-[var(--border-subtle)]/60">
        {findings.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6" />}
            title="No explainable security findings yet"
            description="NetSpectre does not fabricate alerts. Findings arise from first-seen non-standard public ports, watchlist policy matches, or verified external intel when enabled."
          />
        ) : (
          findings.map((f: any) => (
            <div key={f.id} className="p-4 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={f.severity} />
                    <ProvenanceBadge type={f.provenance} />
                    <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">{f.rule_id}</span>
                    <span className="font-mono-tech text-[10px] text-[var(--text-secondary)] uppercase">status: {f.status}</span>
                  </div>
                  <h3 className="font-display text-sm font-semibold text-[var(--text-primary)] mt-1.5">{f.title}</h3>
                  <div className="font-mono-tech text-[11px] text-[var(--accent-cyan)]">{f.entity_label}</div>
                </div>
                <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">{relativeTime(f.last_seen_at)}</span>
              </div>

              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{f.explanation}</p>
              <div className="text-[11px] text-[var(--text-muted)] bg-[var(--bg-base)]/60 border border-[var(--border-subtle)] rounded-lg p-2.5">
                <strong className="text-[var(--text-secondary)]">Limitations:</strong> {f.limitations}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button onClick={() => update(f.id, 'acknowledged')} className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-green)]/50">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-green)]" /> Acknowledge
                </button>
                <button onClick={() => update(f.id, 'investigating')} className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-blue)]/50">
                  <Eye className="h-3.5 w-3.5 text-[var(--accent-blue)]" /> Investigate
                </button>
                <button onClick={() => update(f.id, 'dismissed', 'Reviewed by local analyst')} className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-coral)]/50">
                  <XCircle className="h-3.5 w-3.5 text-[var(--text-muted)]" /> Dismiss
                </button>
              </div>
            </div>
          ))
        )}
      </Panel>

      <Panel innerClassName="overflow-x-auto">
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] font-display text-sm font-semibold">
          Destination Intelligence Inventory ({dests.length})
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--bg-surface)]/40 font-mono-tech text-[10px] uppercase text-[var(--text-muted)]">
            <tr>
              <th className="py-2 px-4">IP Address</th>
              <th className="py-2 px-3">Classification</th>
              <th className="py-2 px-3">Organization</th>
              <th className="py-2 px-3">Reputation</th>
              <th className="py-2 px-3">Sources</th>
              <th className="py-2 px-3">Conns</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]/50">
            {dests.slice(0, 60).map((d: any) => (
              <tr key={d.ip}>
                <td className="py-2 px-4 font-mono-tech text-[var(--accent-cyan)]">{d.ip}</td>
                <td className="py-2 px-3 font-mono-tech text-[10px] uppercase">{d.classification}</td>
                <td className="py-2 px-3 text-[var(--text-secondary)]">{d.organization || 'Unavailable'}</td>
                <td className="py-2 px-3 font-mono-tech text-[10px] text-[var(--text-muted)]">{d.reputation_status}</td>
                <td className="py-2 px-3 font-mono-tech text-[10px] text-[var(--text-muted)]">{(d.sources || []).join(', ')}</td>
                <td className="py-2 px-3 font-mono-tech">{d.connection_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
