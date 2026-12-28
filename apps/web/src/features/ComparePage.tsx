import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, Download, GitCompare } from 'lucide-react';
import { api } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';
import { BarDistributionChart, RadarFingerprintChart } from '../components/Charts';

export function ComparePage() {
  const [params] = useSearchParams();
  const { data: appsData } = useQuery({ queryKey: ['apps-compare'], queryFn: () => api.applications('', true, false) });
  const appNames: string[] = Array.from(new Set((appsData?.applications || []).map((a: any) => a.name)));

  const [appA, setAppA] = useState(params.get('a') || '');
  const [appB, setAppB] = useState(params.get('b') || '');

  useEffect(() => {
    if (!appA && appNames.length >= 1) setAppA(appNames[0]);
    if (!appB && appNames.length >= 2) setAppB(appNames[1] === appA ? appNames[0] : appNames[1]);
  }, [appNames.join('|')]);

  const { data: cmp, isLoading } = useQuery({
    queryKey: ['compare', appA, appB],
    queryFn: () => api.compareApps(appA, appB),
    enabled: Boolean(appA && appB),
  });

  const exportJSON = () => {
    if (!cmp) return;
    const blob = new Blob([JSON.stringify(cmp, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `netspectre-compare-${appA}-vs-${appB}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-bold">Application Compare Mode</h1>
            <ProvenanceBadge type="live" />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Side-by-side comparison of real observed connections, destinations, protocols, and behavioral signatures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select value={appA} onChange={(e) => setAppA(e.target.value)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--accent-cyan)]/40 text-xs font-mono-tech">
            {appNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button
            onClick={() => { const tmp = appA; setAppA(appB); setAppB(tmp); }}
            className="p-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-cyan)]"
            title="Swap sides"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>
          <select value={appB} onChange={(e) => setAppB(e.target.value)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--accent-blue)]/40 text-xs font-mono-tech">
            {appNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button onClick={exportJSON} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs hover:border-[var(--accent-cyan)]/40">
            <Download className="h-3.5 w-3.5" /> Export
          </button>
        </div>
      </div>

      {!cmp ? (
        <Panel>
          <EmptyState icon={<GitCompare className="h-6 w-6" />} title={isLoading ? 'Comparing live records...' : 'Select two observed applications'} description="Pick any two host applications above to visualize shared vs unique destinations." />
        </Panel>
      ) : (
        <>
          <div className="text-[11px] text-[var(--accent-amber)] bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/25 rounded-xl px-4 py-2">
            {cmp.disclaimer}
          </div>

          {/* Side-by-side summary KPIs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              { p: cmp.app_a, accent: 'var(--accent-cyan)' },
              { p: cmp.app_b, accent: 'var(--accent-blue)' },
            ].map(({ p, accent }) => (
              <Panel key={p.name} innerClassName="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-display text-base font-bold" style={{ color: accent }}>{p.name}</div>
                    <div className="font-mono-tech text-[10px] text-[var(--text-muted)] truncate max-w-[360px]">{p.exe_path || 'Protected path / requires elevation'}</div>
                  </div>
                  <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] uppercase">{p.baseline_maturity.replace('_', ' ')}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono-tech">
                  <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">Active Conns</div>
                    <div className="text-lg font-semibold">{p.active_connections}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">Unique Dests</div>
                    <div className="text-lg font-semibold">{p.unique_destinations}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">Findings</div>
                    <div className="text-lg font-semibold">{p.findings.length}</div>
                  </div>
                </div>
              </Panel>
            ))}
          </div>

          {/* Shared vs Unique Destination Diagram */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { title: `Only ${cmp.app_a.name}`, count: cmp.overlap.only_a_count, items: cmp.overlap.only_a, color: 'var(--accent-cyan)' },
              { title: 'Shared Destinations', count: cmp.overlap.shared_count, items: cmp.overlap.shared, color: 'var(--accent-green)' },
              { title: `Only ${cmp.app_b.name}`, count: cmp.overlap.only_b_count, items: cmp.overlap.only_b, color: 'var(--accent-blue)' },
            ].map((col) => (
              <Panel key={col.title} innerClassName="p-4 flex flex-col max-h-[260px]">
                <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
                  <span className="font-display text-xs font-semibold truncate" style={{ color: col.color }}>{col.title}</span>
                  <span className="font-mono-tech text-xs font-bold">{col.count}</span>
                </div>
                <div className="flex-1 overflow-y-auto pt-2 space-y-1 font-mono-tech text-[11px]">
                  {col.items.length === 0 ? (
                    <div className="py-6 text-center text-[var(--text-muted)]">None observed</div>
                  ) : (
                    col.items.map((d: any) => (
                      <div key={d.ip} className="flex justify-between gap-2">
                        <span className="truncate">{d.ip}</span>
                        <span className="text-[10px] text-[var(--text-muted)]">{d.classification}</span>
                      </div>
                    ))
                  )}
                </div>
              </Panel>
            ))}
          </div>

          {/* Protocols & Fingerprints */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">{cmp.app_a.name} — Protocol & Fingerprint</div>
              <BarDistributionChart items={Object.entries(cmp.app_a.protocols).map(([k, v]) => ({ name: k.toUpperCase(), value: Number(v) }))} height={150} color="#39D8ED" />
              {cmp.app_a.radar_metrics?.length > 0 && <RadarFingerprintChart metrics={cmp.app_a.radar_metrics} height={210} />}
            </Panel>
            <Panel innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">{cmp.app_b.name} — Protocol & Fingerprint</div>
              <BarDistributionChart items={Object.entries(cmp.app_b.protocols).map(([k, v]) => ({ name: k.toUpperCase(), value: Number(v) }))} height={150} color="#568CFF" />
              {cmp.app_b.radar_metrics?.length > 0 && <RadarFingerprintChart metrics={cmp.app_b.radar_metrics} height={210} />}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
