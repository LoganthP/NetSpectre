import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pin, Search, Cpu, GitCompare } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api, relativeTime } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';
import { useAppStore, redactPath } from '../stores/appStore';

export function ApplicationsPage() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [includeKernelTw, setIncludeKernelTw] = useState(false);
  const maskPaths = useAppStore((s) => s.maskPaths);
  const selectEntity = useAppStore((s) => s.selectEntity);
  const { data, refetch } = useQuery({
    queryKey: ['applications', q, activeOnly, includeKernelTw],
    queryFn: () => api.applications(q, activeOnly, includeKernelTw),
    refetchInterval: 4500,
  });

  const apps = data?.applications || [];

  const togglePin = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await api.togglePinApp(id);
    refetch();
  };

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold">Application Explorer</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Observed host processes grouped by executable identity. Per-application byte counts require elevated ETW/Npcap.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => nav('/compare')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium hover:border-[var(--accent-cyan)]/45 transition-colors"
          >
            <GitCompare className="h-3.5 w-3.5 text-[var(--accent-cyan)]" /> Compare
          </button>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search app or path..."
              className="bg-transparent text-xs outline-none w-44"
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={activeOnly}
              onChange={(e) => setActiveOnly(e.target.checked)}
              className="accent-[var(--accent-cyan)]"
            />
            Active sockets only
          </label>
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer" title="Include unattributed PID 0 Windows kernel TIME_WAIT sockets">
            <input
              type="checkbox"
              checked={includeKernelTw}
              onChange={(e) => setIncludeKernelTw(e.target.checked)}
              className="accent-[var(--accent-amber)]"
            />
            Kernel TIME_WAIT
          </label>
        </div>
      </div>

      <Panel innerClassName="overflow-x-auto">
        {apps.length === 0 ? (
          <EmptyState
            icon={<Cpu className="h-6 w-6" />}
            title="No applications observed yet"
            description="Start the native host monitoring agent to enumerate real running processes and socket ownership."
          />
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-4">Application</th>
                <th className="py-2.5 px-3">Active Conns</th>
                <th className="py-2.5 px-3">Unique Dests</th>
                <th className="py-2.5 px-3">App Bandwidth</th>
                <th className="py-2.5 px-3">Executable Path</th>
                <th className="py-2.5 px-3">Last Seen</th>
                <th className="py-2.5 px-3">Provenance</th>
                <th className="py-2.5 px-3 text-right">Pin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]/50">
              {apps.map((a: any) => (
                <tr
                  key={a.id}
                  onClick={() =>
                    selectEntity({
                      type: 'application',
                      id: a.id,
                      label: a.name,
                      meta: {
                        active_connections: a.active_connections,
                        unique_destinations: a.unique_destinations,
                        total_observations: a.total_observations,
                        exe_path: a.exe_path || 'Protected / requires elevation',
                        provenance: a.provenance,
                      },
                    })
                  }
                  className="hover:bg-[var(--bg-surface)]/55 cursor-pointer transition-colors"
                >
                  <td className="py-2.5 px-4 font-semibold text-[var(--text-primary)]">{a.name}</td>
                  <td className="py-2.5 px-3 font-mono-tech text-[var(--accent-cyan)]">{a.active_connections}</td>
                  <td className="py-2.5 px-3 font-mono-tech">{a.unique_destinations}</td>
                  <td className="py-2.5 px-3 font-mono-tech text-[10px] text-[var(--text-muted)]">Unavailable (unpriv)</td>
                  <td className="py-2.5 px-3 font-mono-tech text-[10px] text-[var(--text-secondary)] max-w-[260px] truncate">
                    {a.exe_path ? redactPath(a.exe_path, maskPaths) : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono-tech text-[10px] text-[var(--text-muted)]">{relativeTime(a.last_seen_at)}</td>
                  <td className="py-2.5 px-3"><ProvenanceBadge type={a.provenance} /></td>
                  <td className="py-2.5 px-3 text-right">
                    <button onClick={(e) => togglePin(e, a.id)} className={`p-1 rounded ${a.pinned ? 'text-[var(--accent-amber)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}>
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
