import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Clock, Film, Pause, Play, Radio, SkipBack, SkipForward } from 'lucide-react';
import { api, formatBps } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';
import { BarDistributionChart, TrafficAreaChart } from '../components/Charts';
import { useAppStore } from '../stores/appStore';

export function TimeMachinePage() {
  const nav = useNavigate();
  const { data: sessData } = useQuery({ queryKey: ['sessions'], queryFn: api.sessions, refetchInterval: 8000 });
  const [sessionId, setSessionId] = useState('');
  const { data: snapData, isLoading: snapsLoading, isError: snapsError } = useQuery({ queryKey: ['replay-snaps', sessionId], queryFn: () => api.replaySnapshots(sessionId) });
  const snaps = snapData?.snapshots || [];

  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const setReplay = useAppStore((s) => s.setReplay);

  useEffect(() => {
    if (snaps.length > 0 && idx >= snaps.length) setIdx(snaps.length - 1);
  }, [snaps.length, idx]);

  useEffect(() => {
    if (!playing || snaps.length === 0) return;
    const t = setInterval(() => {
      setIdx((i) => {
        if (i + 1 >= snaps.length) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, Math.max(150, 900 / speed));
    return () => clearInterval(t);
  }, [playing, speed, snaps.length]);

  const current = snaps[idx];
  const first = snaps[0];

  useEffect(() => {
    if (current) setReplay(true, current);
    return () => setReplay(false, null);
  }, [current, setReplay]);

  const trafficSeries = useMemo(
    () => snaps.slice(Math.max(0, idx - 60), idx + 1).map((s: any) => ({ timestamp: s.captured_at, rx_rate_bps: s.rx_rate_bps, tx_rate_bps: s.tx_rate_bps })),
    [snaps, idx]
  );

  const topAppsAtTs = useMemo(
    () =>
      (current?.summary?.top_apps || [])
        .filter((a: any) => a.name && a.name !== 'System Idle Process' && !a.name.startsWith('Kernel TIME_WAIT'))
        .slice(0, 8)
        .map((a: any) => ({ name: a.name, value: a.connections })),
    [current]
  );

  const stateBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of current?.summary?.sample_connections || []) {
      if (c.app === 'System Idle Process' || (c.app || '').startsWith('Kernel TIME_WAIT')) continue;
      counts[c.state || 'UNKNOWN'] = (counts[c.state || 'UNKNOWN'] || 0) + 1;
    }
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [current]);

  const connDelta = current && first ? current.active_connections - first.active_connections : 0;

  return (
    <div className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-semibold">Network Time Machine</h1>
            <ProvenanceBadge type={snaps.length > 0 ? 'historical' : 'unavailable'} />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Synchronized replay and analytical charts across genuine PostgreSQL monitoring snapshots.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => nav('/story')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium hover:border-[var(--accent-cyan)]/45">
            <Film className="h-3.5 w-3.5 text-[var(--accent-cyan)]" /> Story Mode
          </button>
          <select value={sessionId} onChange={(e) => { setSessionId(e.target.value); setIdx(0); setPlaying(false); }} className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs">
            <option value="">All Recorded Sessions</option>
            {(sessData?.sessions || []).map((s: any) => (
              <option key={s.id} value={s.id}>{s.label} ({s.snapshot_count.toLocaleString()} snaps)</option>
            ))}
          </select>
        </div>
      </div>

      {snapsLoading ? (
        <Panel>
          <EmptyState icon={<Clock className="h-6 w-6 animate-pulse" />} title="Loading recorded snapshots…" description="Querying genuine PostgreSQL monitoring snapshots for replay." />
        </Panel>
      ) : snapsError ? (
        <Panel>
          <EmptyState icon={<Clock className="h-6 w-6 text-[var(--accent-coral)]" />} title="Could not load historical snapshots" description="Check API and PostgreSQL health, then refresh." />
        </Panel>
      ) : snaps.length === 0 ? (
        <Panel>
          <EmptyState icon={<Clock className="h-6 w-6" />} title="No historical snapshots recorded yet" description="Start the native host agent to begin recording snapshots." />
        </Panel>
      ) : (
        <>
          {/* Compact playback & scrubber strip */}
          <Panel innerClassName="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button onClick={() => setIdx((i) => Math.max(0, i - 1))} aria-label="Previous snapshot" className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <SkipBack className="h-4 w-4" />
                </button>
                <button onClick={() => setPlaying((v) => !v)} className="px-4 py-2 rounded-lg bg-[var(--accent-cyan)] text-[#060a10] font-semibold text-xs flex items-center gap-1.5">
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? 'Pause' : 'Play'}
                </button>
                <button onClick={() => setIdx((i) => Math.min(snaps.length - 1, i + 1))} aria-label="Next snapshot" className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <SkipForward className="h-4 w-4" />
                </button>
                <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed" className="px-2 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono-tech text-xs">
                  <option value={0.5}>0.5x</option>
                  <option value={1}>1x</option>
                  <option value={2}>2x</option>
                  <option value={4}>4x</option>
                </select>
              </div>
              <div className="font-mono-tech text-xs text-[var(--accent-cyan)]">
                Snapshot {idx + 1} / {snaps.length} · {current ? new Date(current.captured_at).toLocaleString() : ''}
              </div>
              <button onClick={() => { setIdx(snaps.length - 1); setPlaying(false); }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--accent-green)]/40 bg-[var(--accent-green)]/12 text-[var(--accent-green)] text-[11px] font-mono-tech">
                <Radio className="h-3 w-3" /> Jump to Latest
              </button>
            </div>
            <input type="range" min={0} max={Math.max(0, snaps.length - 1)} value={idx} onChange={(e) => { setPlaying(false); setIdx(Number(e.target.value)); }} className="w-full accent-[var(--accent-cyan)]" aria-label="Timeline scrubber" />
          </Panel>

          {/* Compact telemetry ribbon (replaces 4 oversized empty blocks!) */}
          {current && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
              <div className="px-4 py-2.5"><div className="text-[10px] uppercase font-mono-tech text-[var(--text-muted)]">Active Apps</div><div className="font-mono-tech text-lg font-semibold mt-0.5">{current.app_count}</div></div>
              <div className="px-4 py-2.5"><div className="text-[10px] uppercase font-mono-tech text-[var(--text-muted)]">Connections</div><div className="font-mono-tech text-lg font-semibold text-[var(--accent-cyan)] mt-0.5">{current.active_connections}</div></div>
              <div className="px-4 py-2.5"><div className="text-[10px] uppercase font-mono-tech text-[var(--text-muted)]">Delta vs Start</div><div className="font-mono-tech text-lg font-semibold mt-0.5" style={{ color: connDelta >= 0 ? 'var(--accent-green)' : 'var(--accent-amber)' }}>{connDelta >= 0 ? `+${connDelta}` : connDelta}</div></div>
              <div className="px-4 py-2.5"><div className="text-[10px] uppercase font-mono-tech text-[var(--text-muted)]">RX Rate</div><div className="font-mono-tech text-lg font-semibold text-[var(--accent-green)] mt-0.5">{formatBps(current.rx_rate_bps)}</div></div>
              <div className="px-4 py-2.5"><div className="text-[10px] uppercase font-mono-tech text-[var(--text-muted)]">TX Rate</div><div className="font-mono-tech text-lg font-semibold text-[var(--accent-blue)] mt-0.5">{formatBps(current.tx_rate_bps)}</div></div>
            </div>
          )}

          {/* Real Analytical Visualizations */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <Panel className="xl:col-span-7" innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-1">Throughput Up To Selected Timestamp</div>
              <div className="text-[10.5px] text-[var(--text-muted)] mb-2">Rolling recorded window (RX/TX KB/s)</div>
              <TrafficAreaChart series={trafficSeries} height={220} />
            </Panel>
            <Panel className="xl:col-span-5" innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-1">Top Applications at Timestamp</div>
              <div className="text-[10.5px] text-[var(--text-muted)] mb-2">Observed active endpoints (kernel TIME_WAIT filtered)</div>
              {topAppsAtTs.length ? <BarDistributionChart items={topAppsAtTs} height={220} color="#42e8a3" /> : <div className="h-[220px] flex items-center justify-center text-xs text-[var(--text-muted)]">No app breakdown in snapshot.</div>}
            </Panel>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <Panel className="xl:col-span-4" innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">Socket States at Timestamp</div>
              {stateBreakdown.length ? <BarDistributionChart items={stateBreakdown} height={200} color="#5b8fff" /> : <div className="h-[200px] flex items-center justify-center text-xs text-[var(--text-muted)]">No state data.</div>}
            </Panel>
            <Panel className="xl:col-span-8" innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">Sample Connections at Timestamp</div>
              <div className="max-h-[200px] overflow-y-auto divide-y divide-[var(--border-subtle)]/50 font-mono-tech text-[11px]">
                {(current?.summary?.sample_connections || [])
                  .filter((c: any) => c.app !== 'System Idle Process')
                  .map((c: any, i: number) => (
                    <div key={i} className="py-1.5 flex justify-between gap-3">
                      <span className="text-[var(--text-primary)] truncate">{c.app}</span>
                      <span className="text-[var(--accent-cyan)] shrink-0">{c.protocol.toUpperCase()} {c.remote_ip}:{c.remote_port} ({c.state})</span>
                    </div>
                  ))}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
