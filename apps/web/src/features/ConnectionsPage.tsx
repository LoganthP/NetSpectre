import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Search, Network } from 'lucide-react';
import { api, relativeTime } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';
import { useAppStore } from '../stores/appStore';

export function ConnectionsPage() {
  const [q, setQ] = useState('');
  const [protocol, setProtocol] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [includeListeners, setIncludeListeners] = useState(false);
  const selectEntity = useAppStore((s) => s.selectEntity);

  const qs = `?active_only=${activeOnly}&include_listeners=${includeListeners}${protocol ? `&protocol=${protocol}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  const { data } = useQuery({
    queryKey: ['connections', q, protocol, activeOnly, includeListeners],
    queryFn: () => api.connections(qs),
    refetchInterval: 4000,
  });

  const conns = data?.connections || [];

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold">Connection Explorer</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Real TCP connections and UDP endpoints discovered via OS socket tables (polling-based lifecycle).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search IP, port, PID, app..." className="bg-transparent text-xs outline-none w-48" />
          </div>
          <select value={protocol} onChange={(e) => setProtocol(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-mono-tech">
            <option value="">All Protocols</option>
            <option value="tcp4">TCP4</option>
            <option value="tcp6">TCP6</option>
            <option value="udp4">UDP4</option>
            <option value="udp6">UDP6</option>
          </select>
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} className="accent-[var(--accent-cyan)]" /> Active
          </label>
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input type="checkbox" checked={includeListeners} onChange={(e) => setIncludeListeners(e.target.checked)} className="accent-[var(--accent-cyan)]" /> Listeners
          </label>
          <a href="/api/v1/exports/connections?fmt=csv" className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs hover:border-[var(--accent-cyan)]/40">
            <Download className="h-3.5 w-3.5" /> CSV
          </a>
        </div>
      </div>

      <Panel innerClassName="overflow-x-auto">
        {conns.length === 0 ? (
          <EmptyState icon={<Network className="h-6 w-6" />} title="No connections match current filters" description="Toggle 'Listeners' or 'Active' or ensure the native host agent is running." />
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-4">Application (PID)</th>
                <th className="py-2.5 px-3">Proto</th>
                <th className="py-2.5 px-3">Local Endpoint</th>
                <th className="py-2.5 px-3">Remote Endpoint</th>
                <th className="py-2.5 px-3">State</th>
                <th className="py-2.5 px-3">Scope</th>
                <th className="py-2.5 px-3">Last Seen</th>
                <th className="py-2.5 px-3">Method</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]/50">
              {conns.map((c: any) => (
                <tr
                  key={c.id}
                  onClick={() => selectEntity({ type: 'connection', id: c.id, label: `${c.process_name} → ${c.remote_ip}:${c.remote_port}`, meta: c })}
                  className="hover:bg-[var(--bg-surface)]/55 cursor-pointer transition-colors"
                >
                  <td className="py-2 px-4">
                    <span className="font-medium text-[var(--text-primary)]">{c.process_name}</span>
                    <span className="font-mono-tech text-[10px] text-[var(--text-muted)] ml-1.5">#{c.pid}</span>
                  </td>
                  <td className="py-2 px-3 font-mono-tech text-[10px] uppercase text-[var(--accent-blue)]">{c.protocol}</td>
                  <td className="py-2 px-3 font-mono-tech text-[11px]">{c.local_ip}:{c.local_port}</td>
                  <td className="py-2 px-3 font-mono-tech text-[11px] text-[var(--accent-cyan)]">{c.remote_ip}:{c.remote_port}</td>
                  <td className="py-2 px-3 font-mono-tech text-[10px]">{c.state}</td>
                  <td className="py-2 px-3 font-mono-tech text-[10px]" style={{ color: c.classification === 'public' ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                    {c.classification}
                  </td>
                  <td className="py-2 px-3 font-mono-tech text-[10px] text-[var(--text-muted)]">{relativeTime(c.last_seen_at)}</td>
                  <td className="py-2 px-3"><ProvenanceBadge type={c.observation_method} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
