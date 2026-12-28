import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, formatBps } from '../services/api';
import { Panel, ProvenanceBadge } from '../components/ui';
import { BarDistributionChart, DonutChart, TrafficAreaChart } from '../components/Charts';

const WINDOWS = [
  { label: '5m', min: 5 },
  { label: '15m', min: 15 },
  { label: '1h', min: 60 },
  { label: '24h', min: 1440 },
  { label: '7d', min: 10080 },
];

export function AnalyticsPage() {
  const [minutes, setMinutes] = useState(60);
  const { data } = useQuery({ queryKey: ['analytics', minutes], queryFn: () => api.trafficAnalytics(minutes), refetchInterval: 6000 });
  const { data: ov } = useQuery({ queryKey: ['overview-analytics'], queryFn: api.overview, refetchInterval: 8000 });
  const s = data?.summary;

  return (
    <div className="p-3.5 lg:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-bold">Analytics Studio</h1>
            <ProvenanceBadge type={s?.sample_count ? 'live' : 'unavailable'} />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Deduplicated 64-bit interface throughput, protocol mix, socket states, and top communicating applications.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          {WINDOWS.map((w) => (
            <button
              key={w.min}
              onClick={() => setMinutes(w.min)}
              className={`px-3 py-1 rounded-lg font-mono-tech text-[11px] transition-colors ${
                minutes === w.min ? 'bg-[var(--accent-cyan)] text-[#060A10] font-semibold' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {/* Unified metrics ribbon */}
      <div className="ns-ribbon grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]">
        {[
          ['Peak Download', s ? formatBps(s.peak_rx_bps) : '—', 'var(--accent-cyan)'],
          ['Peak Upload', s ? formatBps(s.peak_tx_bps) : '—', 'var(--accent-blue)'],
          ['Avg Download', s ? formatBps(s.avg_rx_bps) : '—', 'var(--accent-green)'],
          ['Window Samples', s ? s.sample_count.toLocaleString() : '0', 'var(--accent-violet)'],
        ].map(([k, v, col]) => (
          <div key={k} className="px-4 py-3">
            <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{k}</div>
            <div className="font-mono-tech text-xl font-bold mt-1" style={{ color: col }}>{v}</div>
          </div>
        ))}
      </div>

      {/* Bento Analytics Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        <Panel className="xl:col-span-8" innerClassName="p-4">
          <h2 className="font-display text-sm font-semibold mb-1">Aggregate Interface Throughput (KB/s)</h2>
          <p className="text-[10.5px] text-[var(--text-muted)] mb-2">Live RX/TX rates from non-loopback host adapters (counter resets handled).</p>
          {data?.series?.length ? (
            <TrafficAreaChart series={data.series} height={270} />
          ) : (
            <div className="h-[270px] flex items-center justify-center text-xs text-[var(--text-muted)]">No samples in window.</div>
          )}
        </Panel>

        <Panel className="xl:col-span-4" innerClassName="p-4">
          <h2 className="font-display text-sm font-semibold mb-1">Protocol Share</h2>
          <p className="text-[10.5px] text-[var(--text-muted)] mb-2">IPv4 / IPv6 TCP & UDP breakdown</p>
          <DonutChart
            items={(data?.protocol_distribution || []).map((p: any) => ({ name: p.protocol.toUpperCase(), value: p.count }))}
            height={270}
          />
        </Panel>

        <Panel className="xl:col-span-6" innerClassName="p-4">
          <h2 className="font-display text-sm font-semibold mb-2">Socket State Distribution</h2>
          <BarDistributionChart
            items={(data?.state_distribution || []).map((p: any) => ({ name: p.state, value: p.count }))}
            height={220}
            color="#5B8FFF"
          />
        </Panel>

        <Panel className="xl:col-span-6" innerClassName="p-4">
          <h2 className="font-display text-sm font-semibold mb-2">Top Applications (Active Connections)</h2>
          <BarDistributionChart
            items={(ov?.top_apps || []).slice(0, 7).map((a: any) => ({ name: a.name, value: a.active_connections }))}
            height={220}
            color="#42E8A3"
          />
        </Panel>
      </div>
    </div>
  );
}
