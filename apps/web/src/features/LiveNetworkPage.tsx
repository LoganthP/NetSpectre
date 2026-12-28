import React, { useState } from 'react';
import { Box, Network, Search, Filter, RefreshCw } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';
import { TopologyCanvas } from '../components/TopologyCanvas';
import { NetworkUniversePage } from './NetworkUniversePage';

/**
 * Primary Network workspace — defaults to genuine interactive 3D Spatial Network Universe
 * while preserving the 2D Topology graph as a clean toggleable alternative.
 */
export function LiveNetworkPage() {
  const [mode, setMode] = useState<'3d' | '2d'>('3d');
  const [appFilter, setAppFilter] = useState('');
  const [protocol, setProtocol] = useState('');
  const [includeListeners, setIncludeListeners] = useState(false);

  const qs = `?limit=300&active_only=true&include_listeners=${includeListeners}${protocol ? `&protocol=${protocol}` : ''}${appFilter ? `&app_filter=${encodeURIComponent(appFilter)}` : ''}`;
  const { data, refetch, isFetching } = useQuery({
    queryKey: ['topology-full', appFilter, protocol, includeListeners],
    queryFn: () => api.topology(qs),
    refetchInterval: 5000,
    enabled: mode === '2d',
  });

  if (mode === '3d') {
    return (
      <NetworkUniversePage
        onSwitchTo2D={() => setMode('2d')}
      />
    );
  }

  return (
    <div className="p-4 lg:p-5 space-y-3 h-[calc(100vh-56px)] flex flex-col max-w-[1680px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-bold">2D Live Network Topology</h1>
            <ProvenanceBadge type={data?.provenance || 'unavailable'} />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {data?.bandwidth_note || 'Edge weight reflects observed connection count, not per-connection bytes.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <button onClick={() => setMode('3d')} className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              <Box className="h-3.5 w-3.5" /> 3D Universe
            </button>
            <button className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] bg-[var(--accent-cyan)]/18 text-[var(--accent-cyan)] font-medium">
              <Network className="h-3.5 w-3.5" /> 2D Topology
            </button>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={appFilter}
              onChange={(e) => setAppFilter(e.target.value)}
              placeholder="Filter app name..."
              className="bg-transparent text-xs outline-none w-32 text-[var(--text-primary)]"
            />
          </div>
          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <Filter className="h-3.5 w-3.5 text-[var(--text-muted)] mr-1" />
            {['', 'tcp4', 'tcp6', 'udp4', 'udp6'].map((p) => (
              <button
                key={p || 'all'}
                onClick={() => setProtocol(p)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono-tech uppercase ${
                  protocol === p ? 'bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                {p || 'ALL'}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer px-2">
            <input
              type="checkbox"
              checked={includeListeners}
              onChange={(e) => setIncludeListeners(e.target.checked)}
              className="accent-[var(--accent-cyan)]"
            />
            Listeners
          </label>
          <button
            onClick={() => refetch()}
            className="p-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-cyan)]"
            title="Refresh graph"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <Panel className="flex-1 min-h-[450px]" innerClassName="overflow-hidden">
        {!data || data.nodes.length <= 1 ? (
          <div className="h-full flex items-center justify-center">
            <EmptyState
              title="No active remote connections match"
              description="Enroll and run the native NetSpectre agent to visualize real application-to-destination topology."
            />
          </div>
        ) : (
          <TopologyCanvas data={data} height="100%" />
        )}
      </Panel>
    </div>
  );
}
