import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Fingerprint, GitCompare, Info } from 'lucide-react';
import { api, relativeTime } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';
import { BarDistributionChart, RadarFingerprintChart } from '../components/Charts';

export function FingerprintsPage() {
  const nav = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ['fingerprints'], queryFn: api.fingerprints, refetchInterval: 10000 });
  const fps = data?.fingerprints || [];
  const [selectedId, setSelectedId] = useState<string>('');
  const active = fps.find((f: any) => f.application_id === selectedId) || fps[0];

  const maxHour = Math.max(...(active?.hourly_activity || [1]), 1);

  return (
    <div className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Application Network Fingerprints</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Behavioral intelligence derived strictly from socket observations. Baseline learning progress is strictly separated from anomaly confidence.
          </p>
        </div>
        {active && (
          <button
            onClick={() => nav(`/compare?a=${encodeURIComponent(active.name)}`)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium hover:border-[var(--accent-cyan)]/45"
          >
            <GitCompare className="h-3.5 w-3.5 text-[var(--accent-cyan)]" /> Compare {active.name}
          </button>
        )}
      </div>

      {isLoading ? (
        <Panel>
          <EmptyState icon={<Fingerprint className="h-6 w-6 animate-pulse" />} title="Computing behavioral fingerprints…" description="Aggregating real socket observations, churn, protocols, and baseline maturity." />
        </Panel>
      ) : fps.length === 0 ? (
        <Panel>
          <EmptyState icon={<Fingerprint className="h-6 w-6" />} title="No behavioral fingerprints yet" description="Applications appear here as soon as the native agent observes socket activity." />
        </Panel>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* App Selector List */}
          <Panel className="xl:col-span-3 max-h-[780px]" innerClassName="flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] font-display text-sm font-semibold">
              Profiles ({fps.length})
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]/50">
              {fps.map((fp: any) => (
                <button
                  key={fp.application_id}
                  onClick={() => setSelectedId(fp.application_id)}
                  className={`w-full text-left px-4 py-2.5 transition-colors ${
                    active?.application_id === fp.application_id ? 'bg-[var(--accent-cyan)]/12' : 'hover:bg-[var(--bg-surface)]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate">{fp.name}</span>
                    <span className="font-mono-tech text-[9.5px] text-[var(--accent-cyan)]">BL {fp.baseline_maturity_score}%</span>
                  </div>
                  <div className="flex items-center justify-between font-mono-tech text-[9.5px] text-[var(--text-muted)] mt-0.5 uppercase">
                    <span>{fp.sample_size} obs · {fp.observation_hours}h</span>
                    <span style={{ color: fp.anomaly_confidence === 'high' ? 'var(--accent-green)' : fp.anomaly_confidence === 'moderate' ? 'var(--accent-cyan)' : 'var(--accent-amber)' }}>
                      Conf: {fp.anomaly_confidence || 'none'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </Panel>

          {/* Main Behavioral Intelligence Workspace */}
          {active && (
            <div className="xl:col-span-9 space-y-4">
              {/* Header & Separated Maturity vs Confidence Ribbon */}
              <Panel innerClassName="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <h2 className="font-display text-lg font-bold">{active.name}</h2>
                    <ProvenanceBadge type={active.provenance} />
                  </div>
                  <span className="font-mono-tech text-[10.5px] px-2.5 py-0.5 rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] uppercase">
                    Drift: {(active.drift_status || 'insufficient_baseline').replace(/_/g, ' ')}
                  </span>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
                  <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                    <div className="text-[9.5px] font-mono-tech uppercase text-[var(--text-muted)]">Baseline Learning</div>
                    <div className="font-mono-tech text-base font-semibold text-[var(--accent-cyan)] mt-0.5">{active.baseline_maturity_score}%</div>
                    <div className="h-1 rounded-full bg-[var(--bg-surface)] mt-1.5 overflow-hidden">
                      <div className="h-full bg-[var(--accent-cyan)]" style={{ width: `${active.baseline_maturity_score}%` }} />
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                    <div className="text-[9.5px] font-mono-tech uppercase text-[var(--text-muted)]">Anomaly Confidence</div>
                    <div className="font-mono-tech text-base font-semibold mt-0.5" style={{ color: active.anomaly_confidence_score >= 55 ? 'var(--accent-green)' : 'var(--accent-amber)' }}>
                      {(active.anomaly_confidence || 'none').toUpperCase()} ({active.anomaly_confidence_score ?? 0}%)
                    </div>
                    <div className="h-1 rounded-full bg-[var(--bg-surface)] mt-1.5 overflow-hidden">
                      <div className="h-full" style={{ width: `${active.anomaly_confidence_score ?? 0}%`, backgroundColor: active.anomaly_confidence_score >= 55 ? 'var(--accent-green)' : 'var(--accent-amber)' }} />
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                    <div className="text-[9.5px] font-mono-tech uppercase text-[var(--text-muted)]">Samples / Span</div>
                    <div className="font-mono-tech text-base font-semibold mt-0.5">{active.sample_size} · {active.observation_hours}h</div>
                    <div className="text-[9.5px] text-[var(--text-muted)] mt-0.5">{active.unique_destinations ?? active.top_destinations.length} unique dests</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                    <div className="text-[9.5px] font-mono-tech uppercase text-[var(--text-muted)]">Destination Churn (1h)</div>
                    <div className="font-mono-tech text-base font-semibold mt-0.5">{active.destination_churn_pct ?? 0}%</div>
                    <div className="text-[9.5px] text-[var(--text-muted)] mt-0.5">{active.recent_new_destinations ?? 0} newly seen</div>
                  </div>
                </div>

                <div className="text-[11px] text-[var(--accent-amber)] bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/25 rounded-lg px-3 py-2">
                  {active.limitations}
                </div>
              </Panel>

              {/* Row 1: Radar + Protocols + Port Activity */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <Panel innerClassName="p-4">
                  <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2">Behavioral Radar</div>
                  <RadarFingerprintChart metrics={active.radar_metrics} height={220} />
                </Panel>
                <Panel innerClassName="p-4">
                  <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2">Protocol Distribution</div>
                  {(active.protocols || []).length ? (
                    <BarDistributionChart items={active.protocols.map((p: any) => ({ name: p.name.toUpperCase(), value: p.count }))} height={220} color="#38dcf2" />
                  ) : (
                    <div className="h-[220px] flex items-center justify-center text-xs text-[var(--text-muted)]">No protocol data.</div>
                  )}
                </Panel>
                <Panel innerClassName="p-4">
                  <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2">Remote Port Activity</div>
                  {(active.top_ports || []).length ? (
                    <BarDistributionChart items={active.top_ports.slice(0, 7).map((p: any) => ({ name: `:${p.port}`, value: p.count }))} height={220} color="#5b8fff" />
                  ) : (
                    <div className="h-[220px] flex items-center justify-center text-xs text-[var(--text-muted)]">No remote ports observed.</div>
                  )}
                </Panel>
              </div>

              {/* Row 2: 24h Temporal Activity + Evidence-Grounded Insights */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <Panel className="lg:col-span-7" innerClassName="p-4">
                  <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2">
                    24-Hour Observed Activity Strip (UTC)
                  </div>
                  <div className="grid gap-1 items-end h-[96px]" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                    {(active.hourly_activity || []).map((val: number, h: number) => {
                      const pct = val > 0 ? Math.max(12, Math.round((val / maxHour) * 100)) : 4;
                      const intensity = val / maxHour;
                      return (
                        <div key={h} className="flex flex-col items-center justify-end h-full" title={`Hour ${String(h).padStart(2, '0')}:00 UTC — ${val} observations`}>
                          <div
                            className="w-full rounded-sm transition-all"
                            style={{
                              height: `${pct}%`,
                              backgroundColor: val === 0 ? 'var(--bg-surface)' : `rgba(57, 216, 237, ${0.28 + intensity * 0.72})`,
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex justify-between font-mono-tech text-[9.5px] text-[var(--text-muted)] mt-1.5">
                    <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:00</span>
                  </div>
                </Panel>

                <Panel className="lg:col-span-5" innerClassName="p-4 space-y-2">
                  <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                    <Info className="h-3 w-3 text-[var(--accent-cyan)]" /> Evidence-Grounded Insights
                  </div>
                  <ul className="space-y-1.5 text-[11.5px] text-[var(--text-secondary)]">
                    {(active.insights || []).map((ins: string, i: number) => (
                      <li key={i} className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]/70">
                        {ins}
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>

              {/* Row 3: Connection States + Destination History Timeline */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <Panel className="lg:col-span-4" innerClassName="p-4">
                  <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2">Connection States</div>
                  {(active.states || []).length ? (
                    <BarDistributionChart items={active.states.map((s: any) => ({ name: s.name, value: s.count }))} height={190} color="#42e8a3" />
                  ) : (
                    <div className="h-[190px] flex items-center justify-center text-xs text-[var(--text-muted)]">No state breakdown.</div>
                  )}
                </Panel>
                <Panel className="lg:col-span-8" innerClassName="p-4">
                  <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2">Destination Discovery History</div>
                  <div className="max-h-[190px] overflow-y-auto divide-y divide-[var(--border-subtle)]/50 font-mono-tech text-[11px]">
                    {(active.destination_history || active.top_destinations || []).map((d: any) => (
                      <div key={d.ip} className="py-1.5 flex items-center justify-between gap-3">
                        <span className="text-[var(--text-primary)] truncate">{d.ip}</span>
                        <span className="text-[var(--text-muted)] shrink-0">
                          {d.classification}{d.country_code ? ` · ${d.country_code}` : ''} · ×{d.count}{d.first_seen_at ? ` · ${relativeTime(d.first_seen_at)}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </Panel>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
