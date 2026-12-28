import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowUpRight,
  Box,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { api, formatBps, formatBytes, relativeTime } from '../services/api';
import { Panel, ProvenanceBadge, SeverityBadge } from '../components/ui';
import { GlobalNetworkMap } from '../components/GlobalNetworkMap';
import { BarDistributionChart, TrafficAreaChart } from '../components/Charts';
import { useAppStore } from '../stores/appStore';

function MiniSpark({ values, color }: { values: number[]; color: string }) {
  if (!values || values.length < 2) return null;
  const max = Math.max(...values, 1);
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * 68},${20 - (v / max) * 17}`)
    .join(' ');
  return (
    <svg viewBox="0 0 70 22" className="h-5 w-[68px] shrink-0 overflow-visible" aria-hidden="true">
      <polyline fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" points={pts} />
    </svg>
  );
}

export function OverviewPage() {
  const nav = useNavigate();
  const selectEntity = useAppStore((s) => s.selectEntity);
  const [railOpen, setRailOpen] = useState(true);
  const [railTab, setRailTab] = useState<'activity' | 'apps' | 'findings'>('activity');
  const [enriching, setEnriching] = useState(false);
  const [enrichMsg, setEnrichMsg] = useState('');

  const { data: ov } = useQuery({ queryKey: ['overview'], queryFn: api.overview, refetchInterval: 3500 });
  const { data: pathsData, refetch: refetchPaths } = useQuery({ queryKey: ['atlas-paths-ov'], queryFn: () => api.atlasPaths(), refetchInterval: 10000 });
  const { data: traffic } = useQuery({ queryKey: ['traffic-ov'], queryFn: () => api.trafficAnalytics(30), refetchInterval: 6000 });

  const m = ov?.metrics;
  const prov = ov?.provenance || 'unavailable';
  const rxSeries = (traffic?.series || []).slice(-18).map((s: any) => s.rx_rate_bps);
  const txSeries = (traffic?.series || []).slice(-18).map((s: any) => s.tx_rate_bps);

  const metrics = [
    { label: 'Applications', value: m ? String(m.active_applications) : '—', sub: m ? `${m.total_applications} tracked` : 'No agent', to: '/applications' },
    { label: 'Connections', value: m ? String(m.active_connections) : '—', sub: m ? `${(m as any).kernel_time_wait_connections || 0} kernel TW` : 'No agent', to: '/connections' },
    { label: 'Download', value: m && ov?.online_agents ? formatBps(m.download_bps) : '—', sub: m ? formatBytes(m.rx_bytes_total) : '—', to: '/analytics', spark: rxSeries, color: 'var(--accent-cyan)' },
    { label: 'Upload', value: m && ov?.online_agents ? formatBps(m.upload_bps) : '—', sub: m ? formatBytes(m.tx_bytes_total) : '—', to: '/analytics', spark: txSeries, color: 'var(--accent-blue)' },
    { label: 'Destinations', value: m ? String(m.unique_public_destinations) : '—', sub: 'Public IPs', to: '/atlas' },
    { label: 'Findings', value: m ? String(m.open_findings) : '—', sub: 'Open signals', to: '/intelligence' },
  ];

  const handleEnrich = async () => {
    setEnriching(true);
    setEnrichMsg('');
    try {
      const res = await api.enrichBatch(20);
      setEnrichMsg(res.ok ? `Enriched ${res.enriched} destination(s).` : res.message || 'Provider unavailable.');
      refetchPaths();
    } catch (e: any) {
      setEnrichMsg(e.message);
    } finally {
      setEnriching(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto"
    >
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-xl font-semibold text-[var(--text-primary)]">Overview</h1>
          <ProvenanceBadge type={prov} />
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-xs text-[var(--text-muted)] font-mono-tech hidden sm:inline">
            {ov?.online_agents ? `Host healthy · updated ${relativeTime(ov.server_time)}` : 'Awaiting host agent connection'}
          </span>
          <button
            onClick={() => nav('/network')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/40 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)] text-xs font-medium hover:bg-[var(--accent-cyan)]/18 transition-colors"
          >
            <Box className="h-3.5 w-3.5" /> Open 3D Universe
          </button>
        </div>
      </div>

      {/* Top 6-metric telemetry strip */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)] overflow-hidden">
        {metrics.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => nav(item.to)}
            className="px-4 py-3 text-left hover:bg-[var(--bg-surface)]/55 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-cyan)]"
          >
            <div className="text-[11px] text-[var(--text-muted)]">{item.label}</div>
            <div className="mt-1 flex items-end justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono-tech text-lg font-semibold text-[var(--text-primary)] leading-tight truncate">{item.value}</div>
                <div className="font-mono-tech text-[10px] text-[var(--text-muted)] mt-0.5 truncate">{item.sub}</div>
              </div>
              {item.spark && item.color && <MiniSpark values={item.spark} color={item.color} />}
            </div>
          </button>
        ))}
      </div>

      {/* Primary Visualization: Global Network Map (68%) + Activity/Apps/Findings Rail (32%) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className={`${railOpen ? 'xl:col-span-8' : 'xl:col-span-12'} relative rounded-xl border border-[var(--border-subtle)] overflow-hidden bg-[var(--bg-elevated)]`}>
          <div className="absolute top-3 right-3 z-10 flex items-center gap-1">
            <button
              type="button"
              onClick={() => nav('/atlas')}
              title="Open full Global Network Atlas"
              aria-label="Open Global Network Atlas"
              className="p-2 rounded-lg ns-glass border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setRailOpen((v) => !v)}
              title={railOpen ? 'Collapse side panel' : 'Show side panel'}
              aria-label="Toggle side panel"
              className="p-2 rounded-lg ns-glass border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {railOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            </button>
          </div>
          <GlobalNetworkMap
            pathsData={pathsData}
            height="430px"
            compact
            onEnrichBatch={handleEnrich}
            enriching={enriching}
            enrichMessage={enrichMsg}
          />
        </div>

        {railOpen && (
          <Panel className="xl:col-span-4 h-[430px]" innerClassName="flex flex-col overflow-hidden">
            <div className="flex items-center border-b border-[var(--border-subtle)] px-3 pt-2 gap-4" role="tablist">
              {([
                ['activity', 'Activity'],
                ['apps', 'Apps'],
                ['findings', `Findings${m?.open_findings ? ` (${m.open_findings})` : ''}`],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={railTab === id}
                  onClick={() => setRailTab(id)}
                  className={`pb-2.5 text-xs font-medium border-b-2 transition-colors ${
                    railTab === id
                      ? 'border-[var(--accent-cyan)] text-[var(--text-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]/50">
              {railTab === 'activity' && (
                (ov?.recent_events || []).slice(0, 14).map((ev) => (
                  <div key={ev.id} className="px-4 py-2.5">
                    <div className="flex items-center justify-between text-[10px] font-mono-tech text-[var(--text-muted)]">
                      <span className="uppercase">{ev.event_type.replace('connection.', '').replace('process.', '')}</span>
                      <span>{relativeTime(ev.occurred_at)}</span>
                    </div>
                    <div className="text-xs text-[var(--text-primary)] truncate mt-0.5">
                      {ev.application_name}
                      {ev.remote_endpoint ? <span className="font-mono-tech text-[11px] text-[var(--text-secondary)]"> → {ev.remote_endpoint}</span> : null}
                    </div>
                  </div>
                ))
              )}

              {railTab === 'apps' && (
                <div className="p-4 space-y-3">
                  {(ov?.top_apps || []).map((a) => {
                    const maxC = Math.max(...(ov?.top_apps || []).map((x) => x.active_connections), 1);
                    return (
                      <button
                        key={a.id}
                        onClick={() => selectEntity({ type: 'application', id: a.id, label: a.name, meta: { active_connections: a.active_connections, unique_destinations: a.unique_destinations, exe_path: a.exe_path, provenance: prov } })}
                        className="w-full text-left group"
                      >
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-medium group-hover:text-[var(--accent-cyan)] truncate">{a.name}</span>
                          <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">{a.active_connections}</span>
                        </div>
                        <div className="h-1 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                          <div className="h-full bg-[var(--accent-cyan)]" style={{ width: `${Math.max(8, Math.round((a.active_connections / maxC) * 100))}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {railTab === 'findings' && (
                (ov?.recent_findings || []).length === 0 ? (
                  <div className="p-8 text-center text-xs text-[var(--text-muted)]">No open findings.</div>
                ) : (
                  ov!.recent_findings.map((f) => (
                    <button key={f.id} onClick={() => nav('/intelligence')} className="w-full text-left px-4 py-3 hover:bg-[var(--bg-surface)]/45 space-y-1">
                      <SeverityBadge severity={f.severity} />
                      <div className="text-xs font-medium text-[var(--text-primary)]">{f.title}</div>
                      <div className="font-mono-tech text-[10px] text-[var(--text-muted)] truncate">{f.entity_label}</div>
                    </button>
                  ))
                )
              )}
            </div>

            <button
              onClick={() => nav(railTab === 'activity' ? '/connections' : railTab === 'apps' ? '/applications' : '/intelligence')}
              className="px-4 py-2.5 border-t border-[var(--border-subtle)] text-xs text-[var(--accent-cyan)] hover:bg-[var(--bg-surface)]/45 flex items-center justify-between"
            >
              <span>View all {railTab}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </Panel>
        )}
      </div>

      {/* Supporting analytical row */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="xl:col-span-5" innerClassName="p-4">
          <div className="text-sm font-semibold mb-2">Network Throughput (30m)</div>
          {traffic?.series?.length ? <TrafficAreaChart series={traffic.series} height={190} /> : <div className="h-[190px] flex items-center justify-center text-xs text-[var(--text-muted)]">Waiting for interface samples…</div>}
        </Panel>
        <Panel className="xl:col-span-3" innerClassName="p-4">
          <div className="text-sm font-semibold mb-2">Protocols</div>
          <BarDistributionChart items={(traffic?.protocol_distribution || []).map((p: any) => ({ name: p.protocol.toUpperCase(), value: p.count }))} height={190} color="#38dcf2" />
        </Panel>
        <Panel className="xl:col-span-4" innerClassName="p-4 flex flex-col justify-between">
          <div>
            <div className="text-sm font-semibold mb-1.5">Spatial Topology & Replay</div>
            <p className="text-xs text-[var(--text-secondary)]">
              Explore live host → app → destination clusters in the dedicated 3D Network Universe, or replay recorded sessions in Time Machine.
            </p>
            {(ov?.recent_sessions || []).slice(0, 1).map((s) => (
              <div key={s.id} className="mt-3 p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                <div className="text-xs font-medium text-[var(--text-primary)]">{s.label}</div>
                <div className="font-mono-tech text-[10.5px] text-[var(--text-muted)] mt-0.5">
                  {s.snapshot_count.toLocaleString()} snapshots · {s.event_count.toLocaleString()} events
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <button onClick={() => nav('/network')} className="py-2 rounded-lg bg-[var(--accent-cyan)]/14 border border-[var(--accent-cyan)]/35 text-xs text-[var(--accent-cyan)] font-medium hover:bg-[var(--accent-cyan)]/20">
              3D Universe
            </button>
            <button onClick={() => nav('/time-machine')} className="py-2 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:border-[var(--accent-cyan)]/45">
              Time Machine
            </button>
          </div>
        </Panel>
      </div>
    </motion.div>
  );
}
