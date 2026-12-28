import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Globe, MapPin, RefreshCw, Sparkles } from 'lucide-react';
import { api, relativeTime } from '../services/api';
import { Panel, ProvenanceBadge } from '../components/ui';
import { GlobalNetworkMap } from '../components/GlobalNetworkMap';
import { useAppStore } from '../stores/appStore';

export function NetworkAtlasPage() {
  const selectEntity = useAppStore((s) => s.selectEntity);
  const [classFilter, setClassFilter] = useState('');
  const [protocol, setProtocol] = useState('');
  const [appFilter, setAppFilter] = useState('');
  const [enriching, setEnriching] = useState(false);
  const [enrichMsg, setEnrichMsg] = useState('');

  const { data: destData, refetch: refetchDests } = useQuery({
    queryKey: ['destinations', classFilter],
    queryFn: () => api.destinations(classFilter),
    refetchInterval: 10000,
  });
  const { data: pathsData, refetch: refetchPaths } = useQuery({
    queryKey: ['atlas-paths', protocol, appFilter],
    queryFn: () => api.atlasPaths(protocol, appFilter),
    refetchInterval: 10000,
  });

  const dests: any[] = destData?.destinations || [];
  const provider = pathsData?.provider || destData?.provider || {};
  const countries: any[] = pathsData?.country_summary || [];

  const runBatchEnrich = async () => {
    setEnriching(true);
    setEnrichMsg('');
    try {
      const res = await api.enrichBatch(25);
      if (res.ok) {
        setEnrichMsg(`Enriched ${res.enriched} of ${res.attempted} public destination(s) via ${res.provider?.active_provider}.`);
      } else {
        setEnrichMsg(res.message || 'No enrichment provider active.');
      }
      refetchDests();
      refetchPaths();
    } catch (e: any) {
      setEnrichMsg(e.message);
    } finally {
      setEnriching(false);
    }
  };

  const tryEnrich = async (ip: string) => {
    setEnrichMsg('');
    try {
      const res = await api.enrichDestination(ip);
      setEnrichMsg(res.message || `Enriched ${ip}: ${res.city ? `${res.city}, ` : ''}${res.country_code || ''} ${res.organization || ''}`);
      refetchDests();
      refetchPaths();
    } catch (e: any) {
      setEnrichMsg(e.message);
    }
  };

  return (
    <div className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-semibold">Global Network Atlas</h1>
            <ProvenanceBadge type={(provider.geolocated_count || 0) > 0 ? 'live' : 'unavailable'} />
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Instant bundled Natural Earth 110m world map with real geolocation enrichment & logical connection arcs. Private/loopback/unresolved IPs are never plotted.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={appFilter}
            onChange={(e) => setAppFilter(e.target.value)}
            placeholder="Filter app…"
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs w-32 outline-none"
          />
          <select value={protocol} onChange={(e) => setProtocol(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-tech text-xs">
            <option value="">ALL PROTO</option>
            <option value="tcp4">TCP4</option>
            <option value="tcp6">TCP6</option>
            <option value="udp4">UDP4</option>
            <option value="udp6">UDP6</option>
          </select>
          <div className="flex items-center gap-1">
            {['', 'public', 'private', 'loopback'].map((c) => (
              <button
                key={c || 'all'}
                onClick={() => setClassFilter(c)}
                className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-medium border ${
                  classFilter === c
                    ? 'bg-[var(--accent-cyan)]/15 text-[var(--accent-cyan)] border-[var(--accent-cyan)]/40'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {c ? c.toUpperCase() : 'ALL'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compact provider health bar */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Provider</div><div className="font-mono-tech text-xs font-semibold mt-0.5 text-[var(--accent-cyan)]">{provider.active_provider || 'disabled'}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Geolocated</div><div className="font-mono-tech text-base font-semibold mt-0.5 text-[var(--accent-green)]">{provider.geolocated_count ?? 0}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Unresolved Public</div><div className="font-mono-tech text-base font-semibold mt-0.5">{provider.unresolved_public_count ?? 0}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Excluded Local</div><div className="font-mono-tech text-base font-semibold mt-0.5 text-[var(--accent-amber)]">{provider.non_public_destinations ?? 0}</div></div>
        <div className="px-4 py-2.5"><div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Last Enriched</div><div className="font-mono-tech text-xs mt-1">{provider.last_enriched_at ? relativeTime(provider.last_enriched_at) : 'never'}</div></div>
      </div>

      {countries.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)] mr-1">Countries:</span>
          {countries.map((c) => (
            <span key={c.code} className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-tech text-[10px]">
              {c.code} <span className="text-[var(--accent-cyan)]">×{c.count}</span>
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="xl:col-span-8 h-[480px]" innerClassName="overflow-hidden">
          <GlobalNetworkMap
            pathsData={pathsData}
            height="480px"
            onEnrichBatch={runBatchEnrich}
            enriching={enriching}
            enrichMessage={enrichMsg}
          />
        </Panel>

        <Panel className="xl:col-span-4 h-[480px]" innerClassName="flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
            <span className="font-display text-sm font-semibold">Observed Destinations ({dests.length})</span>
            <div className="flex items-center gap-1">
              {provider.enrichment_available && (
                <button
                  onClick={runBatchEnrich}
                  disabled={enriching}
                  className="px-2 py-1 rounded text-[10px] font-mono-tech border border-[var(--accent-cyan)]/40 text-[var(--accent-cyan)] hover:bg-[var(--accent-cyan)]/10 flex items-center gap-1"
                >
                  <Sparkles className="h-3 w-3" /> Batch
                </button>
              )}
              <button onClick={() => { refetchDests(); refetchPaths(); }} className="p-1 text-[var(--text-secondary)] hover:text-[var(--accent-cyan)]" aria-label="Refresh destinations">
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]/60">
            {dests.map((d) => (
              <div
                key={d.ip}
                className="px-4 py-2.5 hover:bg-[var(--bg-surface)]/50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                onClick={() => selectEntity({ type: 'destination', id: d.ip, label: d.ip, meta: d })}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="h-3 w-3 shrink-0" style={{ color: d.latitude != null ? 'var(--accent-cyan)' : d.is_public ? 'var(--accent-green)' : 'var(--accent-amber)' }} />
                    <span className="font-mono-tech text-xs text-[var(--text-primary)] truncate">{d.ip}</span>
                  </div>
                  <div className="text-[10px] text-[var(--text-secondary)] mt-0.5 truncate">
                    {d.classification}
                    {d.country_code ? ` · ${d.city ? `${d.city}, ` : ''}${d.country_code}` : ''}
                    {d.organization ? ` · ${d.organization}` : ' · Org/Geo unenriched'}
                    {` · ${d.connection_count} obs`}
                  </div>
                </div>
                {d.is_public && (
                  <button
                    onClick={(e) => { e.stopPropagation(); tryEnrich(d.ip); }}
                    className="px-2 py-1 rounded text-[10px] font-mono-tech border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-cyan)] hover:border-[var(--accent-cyan)]/40 shrink-0"
                  >
                    <Globe className="h-3 w-3 inline mr-0.5" />Geo
                  </button>
                )}
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
