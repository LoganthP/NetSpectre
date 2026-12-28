import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileArchive,
  FolderOpen,
  Globe,
  Lightbulb,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, formatBytes, relativeTime } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';
import { BarDistributionChart, DonutChart } from '../components/Charts';
import { GlobalNetworkMap } from '../components/GlobalNetworkMap';
import { Capture3DGraph } from '../components/imports/Capture3DGraph';

type SectionId = 'import' | 'overview' | 'analytics' | 'network3d' | 'geo' | 'endpoints' | 'insights' | 'files';
type FlowSortKey = 'protocol' | 'src_ip' | 'dst_ip' | 'dst_class' | 'packets' | 'source_file';

const NAV_SECTIONS: { id: SectionId; label: string; icon: any }[] = [
  { id: 'import', label: 'Import', icon: Upload },
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'analytics', label: 'Traffic Analytics', icon: Activity },
  { id: 'network3d', label: '3D Network', icon: Box },
  { id: 'geo', label: 'Geographic Intelligence', icon: Globe },
  { id: 'endpoints', label: 'Endpoints & Ports', icon: Server },
  { id: 'insights', label: 'Insights', icon: Lightbulb },
  { id: 'files', label: 'Imported Files', icon: FolderOpen },
];

const FLOW_PAGE_SIZE = 20;
const LIB_PAGE_SIZE = 10;

export function ImportsPage() {
  const [section, setSection] = useState<SectionId>('overview');
  const [selectedImportId, setSelectedImportId] = useState<string>('');
  const [status, setStatus] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [libNotice, setLibNotice] = useState('');

  // Filters for active capture analytics / flow table
  const [transportFilter, setTransportFilter] = useState('');
  const [ipVerFilter, setIpVerFilter] = useState('');
  const [originFilter, setOriginFilter] = useState('');
  const [flowSearch, setFlowSearch] = useState('');
  const [portFilter, setPortFilter] = useState('');
  const [geoClassFilter, setGeoClassFilter] = useState('all');
  const [syntheticGeo, setSyntheticGeo] = useState(false); // STRICTLY OFF by default!
  const [selectedGeoMarker, setSelectedGeoMarker] = useState<any | null>(null);
  const [timelineMode, setTimelineMode] = useState<'total' | 'tcp_udp'>('total');
  const [expandedDest, setExpandedDest] = useState<string | null>(null);
  const [selectedFlow, setSelectedFlow] = useState<any | null>(null);

  // Flow table sort + pagination
  const [flowSort, setFlowSort] = useState<{ key: FlowSortKey; dir: 'asc' | 'desc' }>({ key: 'packets', dir: 'desc' });
  const [flowPage, setFlowPage] = useState(1);

  // File Library management state
  const [libSearch, setLibSearch] = useState('');
  const [libCategory, setLibCategory] = useState('');
  const [libSort, setLibSort] = useState<'newest' | 'size' | 'packets' | 'flows' | 'name'>('newest');
  const [libPage, setLibPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<any | null>(null);
  const [confirmDel, setConfirmDel] = useState<any | null>(null);
  const [confirmBulkDel, setConfirmBulkDel] = useState(false);
  const [expandedZip, setExpandedZip] = useState<Record<string, boolean>>({});
  const [bulkTag, setBulkTag] = useState('');
  const [bulkCategory, setBulkCategory] = useState('');
  const [compareB, setCompareB] = useState('');

  const { data: listData, refetch: refetchList } = useQuery({
    queryKey: ['imports', libSearch, libCategory],
    queryFn: () => api.imports(libSearch),
  });
  const allImports: any[] = listData?.imports || [];
  const topImportsRaw = allImports.filter((i) => !i.parent_id);

  const categories = useMemo(
    () => Array.from(new Set(allImports.map((i) => i.category).filter(Boolean))).sort(),
    [allImports]
  );

  const topImports = useMemo(() => {
    const filtered = libCategory ? topImportsRaw.filter((i) => i.category === libCategory) : topImportsRaw;
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (libSort === 'size') return (b.size_bytes || 0) - (a.size_bytes || 0);
      if (libSort === 'packets') return (b.packet_count || 0) - (a.packet_count || 0);
      if (libSort === 'flows') return (b.flow_count || 0) - (a.flow_count || 0);
      if (libSort === 'name') return String(a.display_name || '').localeCompare(String(b.display_name || ''));
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
    return sorted;
  }, [topImportsRaw, libCategory, libSort]);

  const libTotalPages = Math.max(1, Math.ceil(topImports.length / LIB_PAGE_SIZE));
  const pagedTopImports = topImports.slice((libPage - 1) * LIB_PAGE_SIZE, libPage * LIB_PAGE_SIZE);

  const activeImport = allImports.find((i) => i.id === selectedImportId) || topImportsRaw[0] || allImports[0];

  const analyticsQs = `?transport=${encodeURIComponent(transportFilter)}&ip_version=${encodeURIComponent(ipVerFilter)}&origin_file=${encodeURIComponent(originFilter)}&q=${encodeURIComponent(flowSearch)}&synthetic_geo=${syntheticGeo ? 'true' : 'false'}`;
  const { data: analytics, isLoading: analyticsLoading, refetch: refetchAnalytics } = useQuery({
    queryKey: ['import-analytics', activeImport?.id, transportFilter, ipVerFilter, originFilter, flowSearch, syntheticGeo],
    queryFn: () => api.importAnalytics(activeImport.id, analyticsQs),
    enabled: !!activeImport?.id,
    placeholderData: (prev) => prev,
  });

  const { data: compareData } = useQuery({
    queryKey: ['import-compare', activeImport?.id, compareB],
    queryFn: () => api.compareImports(activeImport.id, compareB),
    enabled: !!activeImport?.id && !!compareB && compareB !== activeImport.id,
  });

  // Switch cleanly to Import tab if library is empty
  const effectiveSection: SectionId = !activeImport && section !== 'files' ? 'import' : section;

  const handleFile = async (file: File) => {
    setStatus(`Analyzing ${file.name} (metadata only, never retaining payloads)...`);
    try {
      const res = await api.uploadCapture(file);
      const dupNote = res.duplicate_of ? ' · Duplicate SHA-256 detected' : '';
      const childNote = res.child_count ? ` · ${res.child_count} child file(s)` : '';
      setStatus(`Imported ${res.file_format.toUpperCase()}: ${res.packet_count} packets/refs, ${res.flow_count} flows${childNote}${dupNote}.`);
      setSelectedImportId(res.id);
      setSection('overview');
      refetchList();
    } catch (err: any) {
      setStatus(`Import error: ${err.message}`);
    }
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const f = e.dataTransfer.files?.[0];
    if (f) await handleFile(f);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const runBulk = async (action: 'delete' | 'tag' | 'categorize', extra: any = {}) => {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    await api.bulkImports({ action, ids, ...extra });
    setSelectedIds(new Set());
    setBulkTag('');
    setBulkCategory('');
    setConfirmBulkDel(false);
    setLibNotice(
      action === 'delete'
        ? `Deleted ${ids.length} selected import record(s). Live telemetry unaffected.`
        : action === 'tag'
        ? `Applied tag "${extra.tag}" to ${ids.length} import record(s).`
        : `Updated category to "${extra.category}" for ${ids.length} import record(s).`
    );
    refetchList();
  };

  const saveEdit = async () => {
    if (!editing) return;
    await api.updateImport(editing.id, {
      display_name: editing.display_name,
      description: editing.description,
      category: editing.category,
      notes: editing.notes,
      tags: String(editing.tagsText || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setEditing(null);
    setLibNotice('Capture metadata updated.');
    refetchList();
  };

  const matrixLookup = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of analytics?.matrix?.cells || []) {
      m[`${c.src}|${c.dst}`] = c.packets;
    }
    return m;
  }, [analytics?.matrix]);

  // Heatmap matrix: top endpoint × origin file
  const heatmapData = useMemo(() => {
    const rows: any[] = analytics?.heatmap || [];
    const eps = Array.from(new Set(rows.map((r) => r.endpoint))).slice(0, 8);
    const files = Array.from(new Set(rows.map((r) => r.file))).slice(0, 6);
    const lookup: Record<string, number> = {};
    let maxV = 1;
    for (const r of rows) {
      const k = `${r.endpoint}|${r.file}`;
      lookup[k] = (lookup[k] || 0) + (r.packets || 0);
      if (lookup[k] > maxV) maxV = lookup[k];
    }
    return { eps, files, lookup, maxV };
  }, [analytics?.heatmap]);

  // Filtered, sorted, paginated flows
  const processedFlows = useMemo(() => {
    const base: any[] = analytics?.flows || [];
    const pf = portFilter.trim();
    const filtered = pf
      ? base.filter((f) => String(f.dst_port || '') === pf || String(f.src_port || '') === pf)
      : base;
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      const { key, dir } = flowSort;
      const mult = dir === 'asc' ? 1 : -1;
      if (key === 'packets') return ((a.packets || 0) - (b.packets || 0)) * mult;
      return String(a[key] || '').localeCompare(String(b[key] || '')) * mult;
    });
    return sorted;
  }, [analytics?.flows, portFilter, flowSort]);

  const flowTotalPages = Math.max(1, Math.ceil(processedFlows.length / FLOW_PAGE_SIZE));
  const pagedFlows = processedFlows.slice((flowPage - 1) * FLOW_PAGE_SIZE, flowPage * FLOW_PAGE_SIZE);

  const toggleFlowSort = (key: FlowSortKey) => {
    setFlowPage(1);
    setFlowSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc' }));
  };

  const exportFilteredCsv = () => {
    if (!processedFlows.length) return;
    const hdr = ['protocol', 'ip_version', 'src_ip', 'src_port', 'dst_ip', 'dst_port', 'dst_class', 'packets', 'timestamp', 'source_file'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const body = [hdr.join(','), ...processedFlows.map((f) => hdr.map((k) => esc(f[k])).join(','))].join('\n');
    const blob = new Blob([body], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(activeImport?.display_name || 'capture').replace(/[^a-z0-9._-]+/gi, '_')}_filtered_flows.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const maxMatrixVal = Math.max(...(analytics?.matrix?.cells || []).map((c: any) => c.packets), 1);
  const kpis = analytics?.kpis || {};
  const health = analytics?.health || {};

  const geoClassified: any[] = useMemo(() => {
    const list: any[] = analytics?.geo?.endpoints_classified || [];
    if (geoClassFilter === 'all') return list;
    return list.filter((e) => e.classification === geoClassFilter);
  }, [analytics?.geo?.endpoints_classified, geoClassFilter]);

  const SortIcon = ({ col }: { col: FlowSortKey }) =>
    flowSort.key !== col ? null : flowSort.dir === 'asc' ? (
      <ArrowUp className="inline h-3 w-3 ml-0.5" />
    ) : (
      <ArrowDown className="inline h-3 w-3 ml-0.5" />
    );

  return (
    <div className="p-4 lg:p-5 space-y-4 max-w-[1680px] mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-semibold">Capture Import Intelligence</h1>
            <ProvenanceBadge type="imported" />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Metadata-only PCAP, PCAPNG, JSON, CSV & safe ZIP analysis. Strictly isolated from live host telemetry; zero packet payloads retained.
          </p>
        </div>

        {activeImport && (
          <div className="flex items-center gap-2">
            <select
              value={activeImport.id}
              onChange={(e) => {
                setSelectedImportId(e.target.value);
                setOriginFilter('');
                setSyntheticGeo(false);
                setSelectedGeoMarker(null);
                setFlowPage(1);
              }}
              aria-label="Active capture session"
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs max-w-[260px]"
            >
              {allImports.map((imp) => (
                <option key={imp.id} value={imp.id}>
                  {imp.parent_id ? '↳ ' : ''}{imp.display_name} ({imp.file_format.toUpperCase()})
                </option>
              ))}
            </select>
            <a
              href={`/api/v1/imports/${activeImport.id}/export?format=csv`}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs flex items-center gap-1 hover:border-[var(--accent-cyan)]/45"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </a>
            <a
              href={`/api/v1/imports/${activeImport.id}/export?format=json`}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs flex items-center gap-1 hover:border-[var(--accent-cyan)]/45"
            >
              <Download className="h-3.5 w-3.5" /> JSON
            </a>
          </div>
        )}
      </div>

      {/* Compact 8-section navigation strip */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-[var(--border-subtle)]">
        {NAV_SECTIONS.map((s) => {
          const Icon = s.icon;
          const active = effectiveSection === s.id;
          return (
            <button
              key={s.id}
              onClick={() => setSection(s.id)}
              className={`px-3 py-2 rounded-t-lg text-xs font-medium whitespace-nowrap flex items-center gap-1.5 border-b-2 transition-colors ${
                active
                  ? 'border-[var(--accent-cyan)] text-[var(--text-primary)] bg-[var(--accent-cyan)]/8'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {s.label}
              {s.id === 'files' && allImports.length > 0 && (
                <span className="font-mono-tech text-[10px] px-1.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                  {allImports.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Global filter pill row when viewing an active capture */}
      {activeImport && !['import', 'files'].includes(effectiveSection) && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono-tech text-[10px] uppercase text-[var(--text-muted)]">Filters:</span>
          {['', 'TCP', 'UDP', 'ICMP'].map((tr) => (
            <button
              key={tr || 'all'}
              onClick={() => { setTransportFilter(tr); setFlowPage(1); }}
              className={`px-2.5 py-1 rounded-full font-mono-tech text-[10.5px] border ${
                transportFilter === tr
                  ? 'bg-[var(--accent-cyan)]/16 text-[var(--accent-cyan)] border-[var(--accent-cyan)]/45'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              {tr || 'ALL'}
            </button>
          ))}
          {['', '4', '6'].map((v) => (
            <button
              key={v || 'both'}
              onClick={() => { setIpVerFilter(v); setFlowPage(1); }}
              className={`px-2.5 py-1 rounded-full font-mono-tech text-[10.5px] border ${
                ipVerFilter === v
                  ? 'bg-[var(--accent-blue)]/18 text-[var(--accent-blue)] border-[var(--accent-blue)]/45'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              {v ? `IPv${v}` : 'IPv4+6'}
            </button>
          ))}
          {(analytics?.origin_files || []).length > 1 && (
            <select value={originFilter} onChange={(e) => { setOriginFilter(e.target.value); setFlowPage(1); }} className="px-2.5 py-1 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10.5px] font-mono-tech max-w-[240px]">
              <option value="">All Origin Files ({analytics.origin_files.length})</option>
              {analytics.origin_files.map((of: string) => (
                <option key={of} value={of}>{of.split('/').slice(-2).join('/')}</option>
              ))}
            </select>
          )}
          {(transportFilter || ipVerFilter || originFilter || flowSearch || portFilter) && (
            <button onClick={() => { setTransportFilter(''); setIpVerFilter(''); setOriginFilter(''); setFlowSearch(''); setPortFilter(''); setFlowPage(1); }} className="text-[10.5px] text-[var(--accent-amber)] hover:underline">
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* ─── 1. IMPORT ──────────────────────────────────────────────────────── */}
      {effectiveSection === 'import' && (
        <Panel
          innerClassName={`p-10 text-center border border-dashed transition-colors ${
            dragActive ? 'border-[var(--accent-cyan)] bg-[var(--accent-cyan)]/5' : 'border-[var(--border-subtle)]'
          }`}
        >
          <div
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
            className="space-y-3 max-w-xl mx-auto"
          >
            <Upload className="h-9 w-9 mx-auto text-[var(--accent-cyan)]" />
            <h2 className="font-display text-lg font-semibold">Import Authorized Capture or Archive</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Accepts <strong>.pcap, .pcapng, .cap, .json, .csv,</strong> and <strong>.zip</strong>. Nested archives are parsed strictly in memory with zip-bomb and path-traversal protection. Raw payloads are never stored.
            </p>
            <label className="cursor-pointer inline-block px-6 py-2.5 rounded-full bg-[var(--accent-cyan)] text-[#060A10] font-semibold text-xs hover:brightness-110 transition-all">
              Select Capture File / ZIP
              <input type="file" accept=".pcap,.pcapng,.cap,.json,.csv,.zip" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ''; }} />
            </label>
            {status && (
              <div className={`mt-3 text-xs font-mono-tech ${status.startsWith('Import error') ? 'text-[var(--accent-coral)]' : 'text-[var(--accent-cyan)]'}`}>
                {status}
              </div>
            )}
          </div>
        </Panel>
      )}

      {/* ─── 2. EXECUTIVE OVERVIEW ──────────────────────────────────────────── */}
      {effectiveSection === 'overview' && activeImport && (
        analyticsLoading || !analytics ? (
          <Panel><EmptyState title="Analyzing imported metadata…" description="Computing protocol, port, endpoint, and geographic intelligence." /></Panel>
        ) : (
          <div className="space-y-4">
            {/* Clickable Executive KPI Strip */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
              {[
                { label: 'Packets / Refs', value: kpis.total_packets, onClick: () => setSection('endpoints') },
                { label: 'Unique Flows', value: kpis.unique_flows, onClick: () => setSection('endpoints') },
                { label: 'Unique Sources', value: kpis.unique_sources, onClick: () => setSection('endpoints') },
                { label: 'Unique Destinations', value: kpis.unique_destinations, onClick: () => setSection('endpoints') },
                { label: 'Unique Ports', value: kpis.unique_ports, onClick: () => setSection('endpoints') },
                { label: 'TCP', value: kpis.tcp_observations, onClick: () => { setTransportFilter('TCP'); setSection('analytics'); } },
                { label: 'UDP', value: kpis.udp_observations, onClick: () => { setTransportFilter('UDP'); setSection('analytics'); } },
                { label: 'IPv4 / IPv6', value: `${kpis.ipv4_observations} / ${kpis.ipv6_observations}`, onClick: () => setSection('analytics') },
                { label: 'Geolocated', value: kpis.geolocated_destinations, onClick: () => setSection('geo') },
                { label: 'Doc / Reserved', value: kpis.documentation_ips, onClick: () => setSection('geo') },
              ].map((k) => (
                <button key={k.label} onClick={k.onClick} className="px-4 py-3 text-left hover:bg-[var(--bg-surface)]/50 transition-colors">
                  <div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">{k.label}</div>
                  <div className="font-mono-tech text-lg font-semibold text-[var(--text-primary)] mt-0.5">{k.value}</div>
                </button>
              ))}
            </div>

            {/* Capture Health + Parsing Completeness */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <Panel className="lg:col-span-5" innerClassName="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-display text-sm font-semibold">Capture Health & Completeness</div>
                  <span className="font-mono-tech text-xs text-[var(--accent-cyan)]">{health.completeness_score}% parsed</span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                  <div className="h-full bg-[var(--accent-cyan)]" style={{ width: `${health.completeness_score}%` }} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs font-mono-tech">
                  <div className="p-2 rounded bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]"><span className="text-[var(--text-muted)] block text-[9px]">FILES PARSED</span>{health.files_parsed}</div>
                  <div className="p-2 rounded bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]"><span className="text-[var(--text-muted)] block text-[9px]">SKIPPED</span>{health.files_skipped}</div>
                  <div className="p-2 rounded bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]"><span className="text-[var(--text-muted)] block text-[9px]">INVALID ROWS</span>{health.invalid_records}</div>
                  <div className="p-2 rounded bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]"><span className="text-[var(--text-muted)] block text-[9px]">DUPLICATES</span>{health.duplicate_observations ?? 0}</div>
                  <div className="p-2 rounded bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]"><span className="text-[var(--text-muted)] block text-[9px]">UNSUPPORTED</span>{health.unsupported_formats ?? 0}</div>
                  <div className="p-2 rounded bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]"><span className="text-[var(--text-muted)] block text-[9px]">DURATION</span>{health.import_duration_ms} ms</div>
                </div>
                {(health.warnings || []).length > 0 && (
                  <div className="p-2 rounded bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/30 text-[10.5px] text-[var(--accent-amber)] space-y-0.5 max-h-20 overflow-auto">
                    {health.warnings.map((w: string, i: number) => <div key={i}>• {w}</div>)}
                  </div>
                )}
                <div className="text-[10.5px] text-[var(--text-muted)]">{health.score_note}</div>
                <div className="text-[10.5px] text-[var(--accent-amber)]">Process attribution: {kpis.process_attribution}.</div>
              </Panel>

              <Panel className="lg:col-span-3" innerClassName="p-4">
                <div className="font-display text-sm font-semibold mb-2">Transport Mix</div>
                <DonutChart items={analytics.distributions.transport} height={190} />
              </Panel>

              <Panel className="lg:col-span-4" innerClassName="p-4">
                <div className="font-display text-sm font-semibold mb-2">Top Destinations</div>
                <BarDistributionChart items={analytics.top_destinations.slice(0, 6).map((d: any) => ({ name: d.ip, value: d.packets }))} height={190} color="#47E3A1" />
              </Panel>
            </div>
          </div>
        )
      )}

      {/* ─── 3. TRAFFIC ANALYTICS ───────────────────────────────────────────── */}
      {effectiveSection === 'analytics' && analytics && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Panel innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">TCP vs UDP vs Other</div>
              <DonutChart items={analytics.distributions.transport} height={210} />
            </Panel>
            <Panel innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">IPv4 vs IPv6</div>
              <DonutChart items={analytics.distributions.ip_version} height={210} />
            </Panel>
            <Panel innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">Address Classification</div>
              <DonutChart items={analytics.distributions.classification} height={210} />
            </Panel>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Panel className="lg:col-span-4" innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">Normalized Protocol Breakdown</div>
              <BarDistributionChart items={analytics.distributions.protocols.map((p: any) => ({ name: p.name, value: p.value }))} height={210} color="#39D8ED" />
            </Panel>
            <Panel className="lg:col-span-4" innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">Port Distribution (Top 8)</div>
              <BarDistributionChart items={analytics.ports.slice(0, 8).map((p: any) => ({ name: `:${p.port}`, value: p.packets }))} height={210} color="#568CFF" />
            </Panel>
            <Panel className="lg:col-span-4" innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">Connection States / TCP Flags</div>
              {(analytics.distributions.states_flags || []).length > 0 ? (
                <BarDistributionChart items={analytics.distributions.states_flags.map((s: any) => ({ name: s.name, value: s.value }))} height={210} color="#A78BFA" />
              ) : (
                <div className="h-[210px] flex items-center justify-center text-xs text-[var(--text-muted)] text-center px-4">
                  TCP flag / connection-state fields were not recorded in this capture's metadata.
                </div>
              )}
            </Panel>
          </div>

          <Panel innerClassName="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="font-display text-sm font-semibold">Activity Timeline</div>
              {analytics.has_timestamps && (
                <div className="flex items-center gap-1 text-[10.5px] font-mono-tech">
                  <button onClick={() => setTimelineMode('total')} className={`px-2 py-0.5 rounded border ${timelineMode === 'total' ? 'border-[var(--accent-cyan)] text-[var(--accent-cyan)]' : 'border-[var(--border-subtle)] text-[var(--text-muted)]'}`}>Total</button>
                  <button onClick={() => setTimelineMode('tcp_udp')} className={`px-2 py-0.5 rounded border ${timelineMode === 'tcp_udp' ? 'border-[var(--accent-cyan)] text-[var(--accent-cyan)]' : 'border-[var(--border-subtle)] text-[var(--text-muted)]'}`}>TCP / UDP</button>
                </div>
              )}
            </div>
            {analytics.has_timestamps && analytics.timeline.length > 0 ? (
              timelineMode === 'total' ? (
                <BarDistributionChart items={analytics.timeline.slice(-14).map((t: any) => ({ name: t.bucket.slice(11), value: t.packets }))} height={220} color="#568CFF" />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <BarDistributionChart items={analytics.timeline.slice(-10).map((t: any) => ({ name: t.bucket.slice(11), value: t.tcp }))} height={190} color="#39D8ED" />
                  <BarDistributionChart items={analytics.timeline.slice(-10).map((t: any) => ({ name: t.bucket.slice(11), value: t.udp }))} height={190} color="#A78BFA" />
                </div>
              )
            ) : (
              <div className="h-[140px] flex items-center justify-center text-xs text-[var(--text-muted)] text-center px-6">
                Packet timestamps are unavailable or sparse in this imported capture. NetSpectre never fabricates synthetic timeline intervals.
              </div>
            )}
          </Panel>

          {/* Interactive Source → Destination Communication Matrix */}
          <Panel innerClassName="p-4 space-y-3 overflow-x-auto">
            <div className="font-display text-sm font-semibold">Source × Destination Communication Matrix</div>
            {(analytics.matrix?.sources || []).length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-4">No bidirectional source-to-destination pairs found.</div>
            ) : (
              <table className="w-full text-[10.5px] font-mono-tech border-collapse">
                <thead>
                  <tr>
                    <th className="text-left p-2 text-[var(--text-muted)]">SRC \ DST</th>
                    {analytics.matrix.destinations.map((d: string) => (
                      <th key={d} className="p-2 text-[var(--text-secondary)] font-normal whitespace-nowrap">{d}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {analytics.matrix.sources.map((s: string) => (
                    <tr key={s}>
                      <td className="p-2 text-[var(--text-primary)] whitespace-nowrap border-t border-[var(--border-subtle)]/40">{s}</td>
                      {analytics.matrix.destinations.map((d: string) => {
                        const v = matrixLookup[`${s}|${d}`] || 0;
                        const alpha = v > 0 ? 0.18 + (v / maxMatrixVal) * 0.72 : 0;
                        return (
                          <td
                            key={d}
                            onClick={() => { if (v > 0) { setFlowSearch(d); setFlowPage(1); setSection('endpoints'); } }}
                            className={`p-2 text-center border-t border-[var(--border-subtle)]/40 ${v > 0 ? 'cursor-pointer font-semibold text-white' : 'text-[var(--text-muted)]/40'}`}
                            style={{ backgroundColor: v > 0 ? `rgba(57,216,237,${alpha.toFixed(2)})` : undefined }}
                          >
                            {v > 0 ? v : '·'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          {/* Endpoint × Origin File Activity Heatmap */}
          {heatmapData.eps.length > 0 && heatmapData.files.length > 0 && (
            <Panel innerClassName="p-4 space-y-3 overflow-x-auto">
              <div className="font-display text-sm font-semibold">Endpoint × Origin File Activity Heatmap</div>
              <table className="w-full text-[10.5px] font-mono-tech border-collapse">
                <thead>
                  <tr>
                    <th className="text-left p-2 text-[var(--text-muted)]">ENDPOINT</th>
                    {heatmapData.files.map((fn) => (
                      <th key={fn} className="p-2 text-[var(--text-secondary)] font-normal whitespace-nowrap">{fn}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {heatmapData.eps.map((ep) => (
                    <tr key={ep}>
                      <td className="p-2 text-[var(--text-primary)] whitespace-nowrap border-t border-[var(--border-subtle)]/40">{ep}</td>
                      {heatmapData.files.map((fn) => {
                        const v = heatmapData.lookup[`${ep}|${fn}`] || 0;
                        const alpha = v > 0 ? 0.18 + (v / heatmapData.maxV) * 0.72 : 0;
                        return (
                          <td
                            key={fn}
                            onClick={() => { if (v > 0) { setFlowSearch(ep); setFlowPage(1); setSection('endpoints'); } }}
                            className={`p-2 text-center border-t border-[var(--border-subtle)]/40 ${v > 0 ? 'cursor-pointer font-semibold text-white' : 'text-[var(--text-muted)]/40'}`}
                            style={{ backgroundColor: v > 0 ? `rgba(71,227,161,${alpha.toFixed(2)})` : undefined }}
                          >
                            {v > 0 ? v : '·'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </div>
      )}

      {/* ─── 4. 3D NETWORK (Endpoints Only — Zero Fake App Nodes) ──────────── */}
      {effectiveSection === 'network3d' && analytics && (
        <Panel innerClassName="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-display text-sm font-semibold">3D Imported Endpoint Network</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Represents observed source & destination endpoints strictly from this capture (no invented application nodes).
              </div>
            </div>
            <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
              {analytics.graph_3d.nodes.length} endpoints · {analytics.graph_3d.edges.length} edges
            </span>
          </div>
          <Capture3DGraph
            nodes={analytics.graph_3d.nodes}
            edges={analytics.graph_3d.edges}
            onInspectEndpoint={(ip) => { setFlowSearch(ip); setFlowPage(1); setSection('endpoints'); }}
          />
        </Panel>
      )}

      {/* ─── 5. GEOGRAPHIC INTELLIGENCE ─────────────────────────────────────── */}
      {effectiveSection === 'geo' && analytics && (
        <div className="space-y-4">
          {/* Synthetic Geo Fixture Mode Control Bar (Default OFF) */}
          <div className={`px-4 py-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
            analytics.geo.synthetic_mode
              ? 'border-[var(--accent-amber)]/60 bg-[var(--accent-amber)]/14 text-[var(--accent-amber)]'
              : 'border-[var(--accent-amber)]/35 bg-[var(--accent-amber)]/10 text-[var(--accent-amber)]'
          }`}>
            <div className="space-y-0.5 max-w-3xl">
              {analytics.geo.synthetic_mode && (
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--accent-amber)] text-[#060A10] font-mono-tech text-[10px] font-bold mb-1">
                  SYNTHETIC TEST DATA · FIXTURE COORDINATES
                </div>
              )}
              <div>{analytics.geo.note}</div>
            </div>

            {analytics.geo.fixture_available && (
              <button
                type="button"
                onClick={() => {
                  setSyntheticGeo((v) => !v);
                  setSelectedGeoMarker(null);
                }}
                className={`px-3.5 py-2 rounded-lg font-mono-tech text-[11px] font-semibold border transition-all shrink-0 ${
                  syntheticGeo
                    ? 'bg-[var(--accent-amber)] text-[#060A10] border-[var(--accent-amber)] hover:brightness-110'
                    : 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] border-[var(--accent-cyan)]/50 hover:bg-[var(--accent-cyan)]/12'
                }`}
              >
                {syntheticGeo
                  ? `Synthetic Geo Fixture Mode: ON (${analytics.geo.fixture_count})`
                  : `Enable Synthetic Geo Fixture Mode (${analytics.geo.fixture_count})`}
              </button>
            )}
          </div>

          {/* 4 Separate Honest Status Counts */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono-tech">
            <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[10px] uppercase text-[var(--text-muted)]">Verified Real Geo</div>
              <div className="text-lg font-semibold text-[var(--accent-green)] mt-0.5">
                {analytics.geo.counts?.verified_real_geo ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[10px] uppercase text-[var(--text-muted)]">Synthetic Fixtures</div>
              <div className="text-lg font-semibold text-[var(--accent-amber)] mt-0.5">
                {analytics.geo.counts?.synthetic_fixture_count ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[10px] uppercase text-[var(--text-muted)]">Unresolved</div>
              <div className="text-lg font-semibold text-[var(--accent-cyan)] mt-0.5">
                {analytics.geo.counts?.unresolved_count ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[10px] uppercase text-[var(--text-muted)]">Excluded Reserved</div>
              <div className="text-lg font-semibold text-[#A78BFA] mt-0.5">
                {analytics.geo.counts?.excluded_reserved_count ?? 0}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono-tech text-[10px] uppercase text-[var(--text-muted)]">Endpoint Class:</span>
            {['all', 'public', 'private', 'documentation', 'loopback', 'multicast'].map((c) => (
              <button
                key={c}
                onClick={() => setGeoClassFilter(c)}
                className={`px-2.5 py-1 rounded-full font-mono-tech text-[10px] uppercase border ${
                  geoClassFilter === c
                    ? 'bg-[var(--accent-cyan)]/16 text-[var(--accent-cyan)] border-[var(--accent-cyan)]/45'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          {!analytics.geo.synthetic_mode && analytics.geo.documentation_count > 0 && (
            <Panel innerClassName="p-3.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono-tech text-[10px] uppercase text-[#A78BFA]">Excluded RFC 5737/3849 Documentation IPs:</span>
              {analytics.geo.documentation_samples.map((ip: string) => (
                <span key={ip} className="px-2 py-0.5 rounded bg-[var(--bg-surface)] font-mono-tech text-[10.5px]">{ip}</span>
              ))}
            </Panel>
          )}

          {/* Main Interactive World Map + Contextual Geographic Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Panel className={selectedGeoMarker ? 'lg:col-span-8' : 'lg:col-span-12'} innerClassName="overflow-hidden">
              <GlobalNetworkMap
                pathsData={analytics.geo}
                height="480px"
                selectedIp={selectedGeoMarker?.ip || null}
                onSelectMarker={(m) => setSelectedGeoMarker((prev: any) => (prev?.ip === m.ip ? null : m))}
              />
            </Panel>

            {selectedGeoMarker && (
              <Panel className="lg:col-span-4" innerClassName="p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                  <div>
                    <div className="font-mono-tech text-[9.5px] uppercase text-[var(--accent-amber)]">
                      {selectedGeoMarker.synthetic ? 'Synthetic Test Fixture Location' : 'Verified Geolocation'}
                    </div>
                    <div className="font-mono-tech text-base font-semibold text-[var(--text-primary)] mt-0.5">
                      {selectedGeoMarker.ip}
                    </div>
                  </div>
                  <button onClick={() => setSelectedGeoMarker(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-1.5 font-mono-tech text-[11px]">
                  <div><span className="text-[var(--text-muted)]">City / Country:</span> {selectedGeoMarker.city || '—'}, {selectedGeoMarker.country_name || '—'}</div>
                  {selectedGeoMarker.region && <div><span className="text-[var(--text-muted)]">Region:</span> {selectedGeoMarker.region}</div>}
                  <div><span className="text-[var(--text-muted)]">Coordinates:</span> {selectedGeoMarker.latitude}, {selectedGeoMarker.longitude}</div>
                  <div><span className="text-[var(--text-muted)]">IP Version:</span> IPv{selectedGeoMarker.ip_version || (String(selectedGeoMarker.ip).includes(':') ? 6 : 4)}</div>
                  <div><span className="text-[var(--text-muted)]">Protocols:</span> {(selectedGeoMarker.protocols || []).join(', ') || '—'}</div>
                  <div><span className="text-[var(--text-muted)]">Connections:</span> {selectedGeoMarker.connections ?? '—'} · <span className="text-[var(--text-muted)]">Packets:</span> {selectedGeoMarker.packets ?? selectedGeoMarker.total_observations}</div>
                  {(selectedGeoMarker.apps || []).length > 0 && (
                    <div><span className="text-[var(--text-muted)]">Synthetic Apps:</span> {selectedGeoMarker.apps.join(', ')}</div>
                  )}
                  {(selectedGeoMarker.origin_files || []).length > 0 && (
                    <div className="truncate"><span className="text-[var(--text-muted)]">Origin:</span> {selectedGeoMarker.origin_files.map((o: string) => o.split('/').pop()).join(', ')}</div>
                  )}
                  <div><span className="text-[var(--text-muted)]">Provenance:</span> <span className="text-[var(--accent-amber)]">{selectedGeoMarker.geo_source || 'synthetic_test_fixture'}</span></div>
                </div>

                {selectedGeoMarker.synthetic && (
                  <div className="p-2.5 rounded-lg bg-[var(--accent-amber)]/10 border border-[var(--accent-amber)]/35 text-[10.5px] text-[var(--accent-amber)]">
                    SYNTHETIC TEST DATA — These coordinates come strictly from the imported fixture mapping, not real IP geolocation or threat intelligence.
                  </div>
                )}

                <button
                  onClick={() => { setFlowSearch(selectedGeoMarker.ip); setFlowPage(1); setSection('endpoints'); }}
                  className="w-full py-2 rounded-lg bg-[var(--accent-cyan)]/15 border border-[var(--accent-cyan)]/45 text-[var(--accent-cyan)] font-mono-tech text-[11px] hover:bg-[var(--accent-cyan)]/25"
                >
                  Inspect matching flow records →
                </button>
              </Panel>
            )}
          </div>

          {/* Full Geographic Analytics (when Synthetic Geo Fixture Mode is active) */}
          {analytics.geo.geo_analytics && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <Panel className="lg:col-span-5" innerClassName="p-4">
                  <div className="font-display text-sm font-semibold mb-2">Top Destination Countries (Synthetic)</div>
                  <BarDistributionChart items={analytics.geo.geo_analytics.top_countries.map((c: any) => ({ name: c.name, value: c.value }))} height={240} color="#39D8ED" />
                </Panel>
                <Panel className="lg:col-span-4" innerClassName="p-4">
                  <div className="font-display text-sm font-semibold mb-2">Traffic by Region</div>
                  <BarDistributionChart items={analytics.geo.geo_analytics.regions.map((r: any) => ({ name: r.name, value: r.value }))} height={240} color="#A78BFA" />
                </Panel>
                <Panel className="lg:col-span-3" innerClassName="p-4">
                  <div className="font-display text-sm font-semibold mb-2">IPv4 vs IPv6 (Geo)</div>
                  <DonutChart items={analytics.geo.geo_analytics.ip_version_geo} height={240} />
                </Panel>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <Panel className="lg:col-span-6" innerClassName="p-4 space-y-2 overflow-x-auto">
                  <div className="font-display text-sm font-semibold">Protocol Distribution by Region</div>
                  <table className="w-full text-[11px] font-mono-tech">
                    <thead className="text-[10px] text-[var(--text-muted)] uppercase border-b border-[var(--border-subtle)]">
                      <tr>
                        <th className="text-left py-1.5">Region</th>
                        <th className="text-right py-1.5 text-[#39D8ED]">TCP</th>
                        <th className="text-right py-1.5 text-[#A78BFA]">UDP</th>
                        <th className="text-right py-1.5">IPv4</th>
                        <th className="text-right py-1.5">IPv6</th>
                        <th className="text-right py-1.5">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]/40">
                      {analytics.geo.geo_analytics.regions.map((r: any) => (
                        <tr key={r.name}>
                          <td className="py-1.5">{r.name}</td>
                          <td className="py-1.5 text-right text-[#39D8ED]">{r.tcp}</td>
                          <td className="py-1.5 text-right text-[#A78BFA]">{r.udp}</td>
                          <td className="py-1.5 text-right">{r.ipv4}</td>
                          <td className="py-1.5 text-right">{r.ipv6}</td>
                          <td className="py-1.5 text-right font-semibold">{r.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>

                <Panel className="lg:col-span-6" innerClassName="p-4">
                  <div className="font-display text-sm font-semibold mb-2">Geographic Activity Timeline</div>
                  {(analytics.geo.geo_analytics.timeline || []).length > 0 ? (
                    <BarDistributionChart items={analytics.geo.geo_analytics.timeline.slice(-14).map((t: any) => ({ name: t.bucket.slice(11), value: t.packets }))} height={210} color="#47E3A1" />
                  ) : (
                    <div className="h-[210px] flex items-center justify-center text-xs text-[var(--text-muted)]">No timestamps in filtered geo records.</div>
                  )}
                </Panel>
              </div>

              {/* Source → Destination Region Matrix */}
              {(analytics.geo.geo_analytics.region_matrix?.sources || []).length > 0 && (
                <Panel innerClassName="p-4 space-y-2 overflow-x-auto">
                  <div className="font-display text-sm font-semibold">Source → Destination Region Matrix</div>
                  <table className="w-full text-[10.5px] font-mono-tech border-collapse">
                    <thead>
                      <tr>
                        <th className="text-left p-2 text-[var(--text-muted)]">SOURCE \ REGION</th>
                        {analytics.geo.geo_analytics.region_matrix.regions.map((rg: string) => (
                          <th key={rg} className="p-2 text-[var(--text-secondary)] font-normal whitespace-nowrap">{rg}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.geo.geo_analytics.region_matrix.sources.map((src: string) => {
                        const rowCells = analytics.geo.geo_analytics.region_matrix.cells.filter((c: any) => c.src === src);
                        const maxC = Math.max(...rowCells.map((c: any) => c.packets), 1);
                        return (
                          <tr key={src}>
                            <td className="p-2 border-t border-[var(--border-subtle)]/40 whitespace-nowrap">{src}</td>
                            {analytics.geo.geo_analytics.region_matrix.regions.map((rg: string) => {
                              const found = rowCells.find((c: any) => c.region === rg);
                              const v = found?.packets || 0;
                              const alpha = v > 0 ? 0.2 + (v / maxC) * 0.7 : 0;
                              return (
                                <td key={rg} className="p-2 text-center border-t border-[var(--border-subtle)]/40 font-semibold" style={{ backgroundColor: v > 0 ? `rgba(167,139,250,${alpha.toFixed(2)})` : undefined }}>
                                  {v > 0 ? v : '·'}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </Panel>
              )}

              {/* Destination Frequency Ranking (click to highlight on map!) */}
              <Panel innerClassName="overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] font-display text-sm font-semibold">
                  Destination Frequency Ranking (Click to Highlight Path)
                </div>
                <div className="max-h-[280px] overflow-auto">
                  <table className="w-full text-[11px] font-mono-tech">
                    <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[var(--text-muted)] text-[10px] uppercase">
                      <tr>
                        <th className="text-left px-3 py-2">IP Address</th>
                        <th className="text-left px-3 py-2">City, Country</th>
                        <th className="text-left px-3 py-2">Region</th>
                        <th className="text-left px-3 py-2">Protocols</th>
                        <th className="text-right px-3 py-2">Conns</th>
                        <th className="text-right px-3 py-2">Packets</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]/40">
                      {analytics.geo.geo_analytics.destination_ranking.map((m: any) => (
                        <tr
                          key={m.ip}
                          onClick={() => setSelectedGeoMarker((prev: any) => (prev?.ip === m.ip ? null : m))}
                          className={`cursor-pointer hover:bg-[var(--bg-surface)]/50 ${selectedGeoMarker?.ip === m.ip ? 'bg-[var(--accent-cyan)]/10' : ''}`}
                        >
                          <td className="px-3 py-1.5 text-[var(--accent-cyan)]">{m.ip}</td>
                          <td className="px-3 py-1.5 font-sans">{m.city}, {m.country_name}</td>
                          <td className="px-3 py-1.5 text-[var(--text-secondary)]">{m.region}</td>
                          <td className="px-3 py-1.5 text-[#A78BFA]">{m.protocols.join('/')}</td>
                          <td className="px-3 py-1.5 text-right">{m.connections}</td>
                          <td className="px-3 py-1.5 text-right font-semibold">{m.packets}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          )}

          {/* Endpoint Classification Table */}
          <Panel innerClassName="overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] font-display text-sm font-semibold">
              Endpoint Classification Breakdown ({geoClassified.length})
            </div>
            <div className="max-h-[260px] overflow-auto">
              <table className="w-full text-[11px] font-mono-tech">
                <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[var(--text-muted)] text-[10px] uppercase">
                  <tr>
                    <th className="text-left px-3 py-2">IP Address</th>
                    <th className="text-left px-3 py-2">Role</th>
                    <th className="text-left px-3 py-2">Version</th>
                    <th className="text-left px-3 py-2">Classification</th>
                    <th className="text-right px-3 py-2">Packets / Refs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]/40">
                  {geoClassified.map((e: any) => (
                    <tr
                      key={e.ip}
                      onClick={() => { setFlowSearch(e.ip); setFlowPage(1); setSection('endpoints'); }}
                      className="hover:bg-[var(--bg-surface)]/45 cursor-pointer"
                    >
                      <td className="px-3 py-1.5 text-[var(--accent-cyan)]">{e.ip}</td>
                      <td className="px-3 py-1.5 text-[var(--text-secondary)]">{e.role}</td>
                      <td className="px-3 py-1.5">IPv{e.ip_version}</td>
                      <td className="px-3 py-1.5 uppercase text-[10px] text-[#A78BFA]">{e.classification}</td>
                      <td className="px-3 py-1.5 text-right">{e.packets}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}

      {/* ─── 6. ENDPOINTS, PORTS & ADVANCED FLOW TABLE ──────────────────────── */}
      {effectiveSection === 'endpoints' && analytics && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Panel innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-1">Top Destinations (Expandable)</div>
              <div className="text-[10px] text-[var(--text-muted)] mb-2">Click any destination to inspect ports, protocols & sources.</div>
              <div className="max-h-[240px] overflow-y-auto divide-y divide-[var(--border-subtle)]/50 text-xs font-mono-tech">
                {analytics.top_destinations.map((d: any) => {
                  const open = expandedDest === d.ip;
                  return (
                    <div key={d.ip} className="py-1.5">
                      <button
                        onClick={() => setExpandedDest(open ? null : d.ip)}
                        className="w-full flex items-center justify-between gap-2 text-left hover:text-[var(--accent-cyan)]"
                      >
                        <span className="truncate flex items-center gap-1">
                          <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
                          {d.ip}
                        </span>
                        <span className="text-[var(--text-muted)] shrink-0">{d.packets}</span>
                      </button>
                      {open && (
                        <div className="mt-1.5 pl-4 text-[10.5px] text-[var(--text-secondary)] space-y-0.5">
                          <div>Class: <span className="text-[#A78BFA]">{d.classification}</span> · Sources: {d.source_count}</div>
                          <div>Protocols: {d.protocols.join(', ')} · Ports: {(d.ports || []).join(', ') || '—'}</div>
                          <button onClick={() => { setFlowSearch(d.ip); setFlowPage(1); }} className="text-[var(--accent-cyan)] hover:underline">
                            Filter flows by {d.ip} →
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Panel>

            <Panel innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-1">Port Intelligence</div>
              <div className="text-[10px] text-[var(--text-muted)] mb-2">Service labels are conventional associations, not proof of application protocol.</div>
              <div className="max-h-[240px] overflow-y-auto divide-y divide-[var(--border-subtle)]/50 text-xs font-mono-tech">
                {analytics.ports.map((p: any) => (
                  <button
                    key={p.port}
                    onClick={() => { setPortFilter(String(p.port)); setFlowPage(1); }}
                    className="w-full py-1.5 flex items-center justify-between gap-2 text-left hover:text-[var(--accent-cyan)]"
                  >
                    <span>
                      <strong className="text-[var(--accent-cyan)]">:{p.port}</strong>{' '}
                      <span className="text-[var(--text-secondary)] font-sans">{p.service_hint}</span>
                    </span>
                    <span className="text-[var(--text-muted)]">{p.protocols.join('/')} · {p.packets}</span>
                  </button>
                ))}
              </div>
            </Panel>

            <Panel innerClassName="p-4">
              <div className="font-display text-sm font-semibold mb-2">Top Source Endpoints</div>
              <BarDistributionChart items={analytics.top_sources.slice(0, 8).map((s: any) => ({ name: s.ip, value: s.packets }))} height={240} color="#568CFF" />
            </Panel>
          </div>

          <Panel innerClassName="overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div className="font-display text-sm font-semibold">Detailed Flow Records ({processedFlows.length})</div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)]">
                  <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <input value={flowSearch} onChange={(e) => { setFlowSearch(e.target.value); setFlowPage(1); }} placeholder="Search IP, file…" className="bg-transparent text-xs outline-none w-36" />
                </div>
                <input value={portFilter} onChange={(e) => { setPortFilter(e.target.value); setFlowPage(1); }} placeholder="Port…" className="px-2.5 py-1 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs font-mono-tech w-20" />
                <button onClick={exportFilteredCsv} className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-xs flex items-center gap-1 hover:border-[var(--accent-cyan)]/45">
                  <Download className="h-3 w-3" /> Export Filtered
                </button>
              </div>
            </div>
            <div className="overflow-auto">
              <table className="w-full text-[11px] font-mono-tech">
                <thead className="bg-[var(--bg-elevated)] text-[var(--text-muted)] text-[10px] uppercase select-none">
                  <tr>
                    <th onClick={() => toggleFlowSort('protocol')} className="text-left px-3 py-2 cursor-pointer hover:text-[var(--text-primary)]">Proto<SortIcon col="protocol" /></th>
                    <th onClick={() => toggleFlowSort('src_ip')} className="text-left px-3 py-2 cursor-pointer hover:text-[var(--text-primary)]">Source<SortIcon col="src_ip" /></th>
                    <th onClick={() => toggleFlowSort('dst_ip')} className="text-left px-3 py-2 cursor-pointer hover:text-[var(--text-primary)]">Destination<SortIcon col="dst_ip" /></th>
                    <th onClick={() => toggleFlowSort('dst_class')} className="text-left px-3 py-2 cursor-pointer hover:text-[var(--text-primary)]">Class<SortIcon col="dst_class" /></th>
                    <th className="text-left px-3 py-2">Flags / Time</th>
                    <th onClick={() => toggleFlowSort('packets')} className="text-right px-3 py-2 cursor-pointer hover:text-[var(--text-primary)]">Packets<SortIcon col="packets" /></th>
                    <th onClick={() => toggleFlowSort('source_file')} className="text-left px-3 py-2 cursor-pointer hover:text-[var(--text-primary)]">Origin<SortIcon col="source_file" /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]/40">
                  {pagedFlows.map((f: any, i: number) => (
                    <tr key={i} onClick={() => setSelectedFlow(f)} className="hover:bg-[var(--bg-surface)]/45 cursor-pointer">
                      <td className="px-3 py-1.5 text-[var(--accent-cyan)]">{f.protocol}</td>
                      <td className="px-3 py-1.5">{f.src_ip ? `${f.src_ip}:${f.src_port}` : '—'}</td>
                      <td className="px-3 py-1.5 text-[var(--text-primary)]">{f.dst_ip}{f.dst_port ? `:${f.dst_port}` : ''}</td>
                      <td className="px-3 py-1.5 text-[var(--text-muted)]">{f.dst_class}</td>
                      <td className="px-3 py-1.5 text-[10px] text-[var(--text-secondary)]">
                        {f.tcp_flags?.length ? f.tcp_flags.join('/') : f.timestamp ? String(f.timestamp).slice(11, 19) : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right">{f.packets}</td>
                      <td className="px-3 py-1.5 text-[var(--text-muted)] truncate max-w-[180px]">{String(f.source_file).split('/').pop()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] font-mono-tech text-[var(--text-muted)]">
              <span>Page {flowPage} of {flowTotalPages}</span>
              <div className="flex items-center gap-1">
                <button disabled={flowPage <= 1} onClick={() => setFlowPage((p) => Math.max(1, p - 1))} className="p-1 rounded border border-[var(--border-subtle)] disabled:opacity-35"><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button disabled={flowPage >= flowTotalPages} onClick={() => setFlowPage((p) => Math.min(flowTotalPages, p + 1))} className="p-1 rounded border border-[var(--border-subtle)] disabled:opacity-35"><ChevronRight className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {/* ─── 7. INSIGHTS & CAPTURE COMPARE ──────────────────────────────────── */}
      {effectiveSection === 'insights' && analytics && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {analytics.insights.map((ins: any, idx: number) => (
              <Panel key={idx} innerClassName="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-display text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[var(--accent-cyan)] shrink-0" />
                    {ins.title}
                  </div>
                  <span className="font-mono-tech text-[9.5px] px-2 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--accent-green)] shrink-0">
                    {ins.confidence}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{ins.explanation}</p>
                {ins.metrics && Object.keys(ins.metrics).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 font-mono-tech text-[10px]">
                    {Object.entries(ins.metrics).map(([k, v]) => (
                      <span key={k} className="px-2 py-0.5 rounded bg-[var(--bg-base)]/70 border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                        {k.replace(/_/g, ' ')}: <strong className="text-[var(--text-primary)]">{String(v)}</strong>
                      </span>
                    ))}
                  </div>
                )}
                {(ins.endpoints || []).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono-tech">
                    <span className="text-[var(--text-muted)]">Endpoints:</span>
                    {ins.endpoints.map((ep: string) => (
                      <button
                        key={ep}
                        onClick={() => {
                          if (ep.startsWith(':')) setPortFilter(ep.slice(1));
                          else setFlowSearch(ep);
                          setFlowPage(1);
                          setSection('endpoints');
                        }}
                        className="px-1.5 py-0.5 rounded bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)] hover:underline"
                      >
                        {ep}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                  <span className="text-[var(--text-secondary)]">Next step: {ins.action}</span>
                  <button
                    onClick={() => {
                      const first = ins.endpoints?.[0];
                      if (first) {
                        if (first.startsWith(':')) setPortFilter(first.slice(1));
                        else setFlowSearch(first);
                      }
                      setFlowPage(1);
                      setSection('endpoints');
                    }}
                    className="text-[var(--accent-cyan)] hover:underline shrink-0"
                  >
                    Inspect records →
                  </button>
                </div>
              </Panel>
            ))}
          </div>

          {allImports.length > 1 && (
            <Panel innerClassName="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-display text-sm font-semibold">Compare Two Imported Captures</div>
                <select value={compareB} onChange={(e) => setCompareB(e.target.value)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs">
                  <option value="">Select capture B…</option>
                  {allImports.filter((i) => i.id !== activeImport?.id).map((i) => (
                    <option key={i.id} value={i.id}>{i.display_name}</option>
                  ))}
                </select>
              </div>
              {compareData && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono-tech">
                    <div className="p-3 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                      <div className="text-[10px] text-[var(--text-muted)]">SHARED DESTINATIONS</div>
                      <div className="text-base font-semibold text-[var(--accent-green)] mt-1">{compareData.destination_overlap.shared.length}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                      <div className="text-[10px] text-[var(--text-muted)]">PACKET DELTA (B - A)</div>
                      <div className="text-base font-semibold text-[var(--accent-cyan)] mt-1">{compareData.delta.packets >= 0 ? `+${compareData.delta.packets}` : compareData.delta.packets}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                      <div className="text-[10px] text-[var(--text-muted)]">FLOW DELTA (B - A)</div>
                      <div className="text-base font-semibold mt-1">{compareData.delta.flows >= 0 ? `+${compareData.delta.flows}` : compareData.delta.flows}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-[var(--bg-base)]/50 border border-[var(--border-subtle)] space-y-1">
                      <div className="font-mono-tech text-[10px] text-[var(--text-muted)] uppercase">A: {compareData.a.name}</div>
                      <div className="font-mono-tech text-[11px]">{(compareData.a.protocols || []).map((p: any) => `${p.name}: ${p.value}`).join(' · ') || '—'}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--bg-base)]/50 border border-[var(--border-subtle)] space-y-1">
                      <div className="font-mono-tech text-[10px] text-[var(--text-muted)] uppercase">B: {compareData.b.name}</div>
                      <div className="font-mono-tech text-[11px]">{(compareData.b.protocols || []).map((p: any) => `${p.name}: ${p.value}`).join(' · ') || '—'}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[10.5px] font-mono-tech">
                    <div className="p-2.5 rounded bg-[var(--bg-base)]/40 border border-[var(--border-subtle)]">
                      <div className="text-[var(--accent-green)] mb-1">SHARED ({compareData.destination_overlap.shared.length})</div>
                      <div className="text-[var(--text-secondary)] max-h-20 overflow-auto">{compareData.destination_overlap.shared.join(', ') || 'None'}</div>
                    </div>
                    <div className="p-2.5 rounded bg-[var(--bg-base)]/40 border border-[var(--border-subtle)]">
                      <div className="text-[var(--accent-cyan)] mb-1">ONLY IN A ({compareData.destination_overlap.only_a.length})</div>
                      <div className="text-[var(--text-secondary)] max-h-20 overflow-auto">{compareData.destination_overlap.only_a.join(', ') || 'None'}</div>
                    </div>
                    <div className="p-2.5 rounded bg-[var(--bg-base)]/40 border border-[var(--border-subtle)]">
                      <div className="text-[#A78BFA] mb-1">ONLY IN B ({compareData.destination_overlap.only_b.length})</div>
                      <div className="text-[var(--text-secondary)] max-h-20 overflow-auto">{compareData.destination_overlap.only_b.join(', ') || 'None'}</div>
                    </div>
                  </div>
                </div>
              )}
            </Panel>
          )}
        </div>
      )}

      {/* ─── 8. IMPORTED FILES LIBRARY (Parent ZIP + Children + Bulk) ───────── */}
      {effectiveSection === 'files' && (
        <div className="space-y-3">
          {libNotice && (
            <div className="px-4 py-2 rounded-xl border border-[var(--accent-cyan)]/35 bg-[var(--accent-cyan)]/10 text-xs text-[var(--accent-cyan)] flex items-center justify-between gap-2">
              <span>{libNotice}</span>
              <button onClick={() => setLibNotice('')}><X className="h-3.5 w-3.5" /></button>
            </div>
          )}

          <Panel innerClassName="p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)]">
                <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input value={libSearch} onChange={(e) => { setLibSearch(e.target.value); setLibPage(1); }} placeholder="Search filename, tag…" className="bg-transparent text-xs outline-none w-44" />
              </div>
              <select value={libCategory} onChange={(e) => { setLibCategory(e.target.value); setLibPage(1); }} className="px-2.5 py-1 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs">
                <option value="">All categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={libSort} onChange={(e) => setLibSort(e.target.value as any)} className="px-2.5 py-1 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs">
                <option value="newest">Sort: Newest</option>
                <option value="size">Sort: Largest</option>
                <option value="packets">Sort: Most Packets</option>
                <option value="flows">Sort: Most Flows</option>
                <option value="name">Sort: Name A–Z</option>
              </select>
            </div>

            {selectedIds.size > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono-tech text-[var(--accent-cyan)]">{selectedIds.size} selected</span>
                <input value={bulkTag} onChange={(e) => setBulkTag(e.target.value)} placeholder="Tag…" className="px-2 py-1 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs w-20" />
                <button disabled={!bulkTag.trim()} onClick={() => runBulk('tag', { tag: bulkTag.trim() })} className="px-2.5 py-1 rounded border border-[var(--border-subtle)] flex items-center gap-1 disabled:opacity-40"><Tag className="h-3 w-3" />Tag</button>
                <input value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} placeholder="Category…" className="px-2 py-1 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs w-24" />
                <button disabled={!bulkCategory.trim()} onClick={() => runBulk('categorize', { category: bulkCategory.trim() })} className="px-2.5 py-1 rounded border border-[var(--border-subtle)] disabled:opacity-40">Set Cat</button>
                <button onClick={() => setConfirmBulkDel(true)} className="px-2.5 py-1 rounded bg-[var(--accent-coral)]/20 border border-[var(--accent-coral)]/40 text-[var(--accent-coral)] flex items-center gap-1"><Trash2 className="h-3 w-3" />Bulk Delete</button>
              </div>
            )}
          </Panel>

          <Panel innerClassName="divide-y divide-[var(--border-subtle)]/60">
            {pagedTopImports.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">No imported captures match your current filters.</div>
            ) : (
              pagedTopImports.map((imp) => {
                const children = allImports.filter((c) => c.parent_id === imp.id);
                const isExp = !!expandedZip[imp.id];
                return (
                  <div key={imp.id}>
                    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <input type="checkbox" checked={selectedIds.has(imp.id)} onChange={() => toggleSelect(imp.id)} className="accent-[var(--accent-cyan)]" />
                        {imp.file_format === 'zip' && <FileArchive className="h-4 w-4 text-[var(--accent-cyan)] shrink-0" />}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button onClick={() => { setSelectedImportId(imp.id); setSection('overview'); }} className="font-display text-sm font-semibold hover:text-[var(--accent-cyan)] truncate">
                              {imp.display_name}
                            </button>
                            <span className="font-mono-tech text-[9.5px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] uppercase">{imp.category}</span>
                            {(imp.tags || []).map((t: string) => (
                              <span key={t} className="font-mono-tech text-[9.5px] px-1.5 py-0.5 rounded bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)]">#{t}</span>
                            ))}
                          </div>
                          <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                            {imp.file_format.toUpperCase()} · {formatBytes(imp.size_bytes)} · {imp.packet_count} pkts · {imp.flow_count} flows · {relativeTime(imp.created_at)}
                            {children.length > 0 && (
                              <button onClick={() => setExpandedZip((m) => ({ ...m, [imp.id]: !m[imp.id] }))} className="ml-2 text-[var(--accent-cyan)] hover:underline">
                                {isExp ? 'Hide' : 'Show'} {children.length} child file(s)
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => { setSelectedImportId(imp.id); setSection('overview'); }} className="px-2.5 py-1 rounded border border-[var(--border-subtle)] text-[11px] hover:border-[var(--accent-cyan)]/45">Open</button>
                        <button onClick={() => setEditing({ ...imp, tagsText: (imp.tags || []).join(', ') })} title="Edit metadata" className="p-1.5 rounded border border-[var(--border-subtle)] hover:text-[var(--accent-cyan)]"><Edit3 className="h-3.5 w-3.5" /></button>
                        <button
                          onClick={async () => {
                            await api.reanalyzeImport(imp.id);
                            setLibNotice(`Re-analyzed ${imp.display_name} strictly from stored metadata (original raw bytes are never retained; re-upload the file to re-parse raw packets).`);
                            refetchList();
                            refetchAnalytics();
                          }}
                          title="Reanalyze parsed metadata"
                          className="p-1.5 rounded border border-[var(--border-subtle)] hover:text-[var(--accent-green)]"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => setConfirmDel({ ...imp, childCount: children.length })} title="Delete import" className="p-1.5 rounded border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--accent-coral)]"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>

                    {isExp && children.length > 0 && (
                      <div className="bg-[var(--bg-base)]/50 border-t border-[var(--border-subtle)]/40 pl-12 pr-4 divide-y divide-[var(--border-subtle)]/40">
                        {children.map((ch) => (
                          <div key={ch.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <button onClick={() => { setSelectedImportId(ch.id); setSection('overview'); }} className="font-mono-tech text-[11.5px] hover:text-[var(--accent-cyan)] truncate block">
                                ↳ {ch.display_name}
                              </button>
                              <div className="font-mono-tech text-[9.5px] text-[var(--text-muted)]">
                                {ch.file_format.toUpperCase()} · {ch.packet_count} pkts · {ch.flow_count} flows
                              </div>
                            </div>
                            <button onClick={() => setConfirmDel({ ...ch, childCount: 0 })} className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-coral)]" title="Delete child file">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            {topImports.length > LIB_PAGE_SIZE && (
              <div className="px-4 py-2 flex items-center justify-between text-[11px] font-mono-tech text-[var(--text-muted)]">
                <span>Page {libPage} of {libTotalPages}</span>
                <div className="flex items-center gap-1">
                  <button disabled={libPage <= 1} onClick={() => setLibPage((p) => Math.max(1, p - 1))} className="p-1 rounded border border-[var(--border-subtle)] disabled:opacity-35"><ChevronLeft className="h-3.5 w-3.5" /></button>
                  <button disabled={libPage >= libTotalPages} onClick={() => setLibPage((p) => Math.min(libTotalPages, p + 1))} className="p-1 rounded border border-[var(--border-subtle)] disabled:opacity-35"><ChevronRight className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* Flow Inspector Modal */}
      {selectedFlow && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setSelectedFlow(null)}>
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-bright)] bg-[var(--bg-elevated)] p-5 space-y-2.5 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <div className="font-display text-sm font-semibold">Flow Record Inspector</div>
              <button onClick={() => setSelectedFlow(null)}><X className="h-4 w-4 text-[var(--text-muted)]" /></button>
            </div>
            <div className="space-y-1.5 font-mono-tech text-[11px]">
              <div><span className="text-[var(--text-muted)]">Protocol:</span> {selectedFlow.protocol} (IPv{selectedFlow.ip_version})</div>
              <div><span className="text-[var(--text-muted)]">Source:</span> {selectedFlow.src_ip || '—'}{selectedFlow.src_port ? `:${selectedFlow.src_port}` : ''} ({selectedFlow.src_class})</div>
              <div><span className="text-[var(--text-muted)]">Destination:</span> {selectedFlow.dst_ip}{selectedFlow.dst_port ? `:${selectedFlow.dst_port}` : ''} ({selectedFlow.dst_class})</div>
              <div><span className="text-[var(--text-muted)]">Packets / Refs:</span> {selectedFlow.packets}</div>
              {selectedFlow.timestamp && <div><span className="text-[var(--text-muted)]">Timestamp:</span> {selectedFlow.timestamp}</div>}
              {selectedFlow.tcp_flags?.length > 0 && <div><span className="text-[var(--text-muted)]">TCP Flags:</span> {selectedFlow.tcp_flags.join(', ')}</div>}
              <div><span className="text-[var(--text-muted)]">Origin File:</span> {selectedFlow.source_file}</div>
              <div className="text-[var(--accent-amber)] pt-1">Provenance: imported · Process attribution unavailable in captures.</div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Metadata Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-bright)] bg-[var(--bg-elevated)] p-5 space-y-3 text-xs">
            <div className="font-display text-sm font-semibold">Edit Capture Metadata</div>
            <input value={editing.display_name} onChange={(e) => setEditing({ ...editing, display_name: e.target.value })} placeholder="Display name" className="w-full px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)]" />
            <input value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} placeholder="Category (e.g. incident, lab)" className="w-full px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)]" />
            <input value={editing.tagsText} onChange={(e) => setEditing({ ...editing, tagsText: e.target.value })} placeholder="Tags (comma-separated)" className="w-full px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)]" />
            <textarea value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} placeholder="Description" className="w-full px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)] h-16" />
            <textarea value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} placeholder="Analyst notes" className="w-full px-3 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)] h-16" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="px-3 py-1.5 rounded border border-[var(--border-subtle)]">Cancel</button>
              <button onClick={saveEdit} className="px-4 py-1.5 rounded bg-[var(--accent-cyan)] text-[#060A10] font-semibold">Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDel && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--accent-coral)]/50 bg-[var(--bg-elevated)] p-5 space-y-3 text-xs">
            <div className="font-display text-sm font-semibold text-[var(--accent-coral)]">Confirm Permanent Deletion</div>
            <p className="text-[var(--text-secondary)]">
              Delete <strong>{confirmDel.display_name}</strong> ({confirmDel.packet_count} packets, {confirmDel.flow_count} flows)
              {confirmDel.childCount > 0 ? ` and its ${confirmDel.childCount} child file record(s)` : ''}? Live host telemetry will NOT be affected.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDel(null)} className="px-3 py-1.5 rounded border border-[var(--border-subtle)]">Cancel</button>
              <button
                onClick={async () => {
                  await api.deleteImport(confirmDel.id, true);
                  if (selectedImportId === confirmDel.id) setSelectedImportId('');
                  setConfirmDel(null);
                  setLibNotice(`Deleted ${confirmDel.display_name}. Live host telemetry unaffected.`);
                  refetchList();
                }}
                className="px-4 py-1.5 rounded bg-[var(--accent-coral)] text-white font-semibold"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {confirmBulkDel && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--accent-coral)]/50 bg-[var(--bg-elevated)] p-5 space-y-3 text-xs">
            <div className="font-display text-sm font-semibold text-[var(--accent-coral)]">Confirm Bulk Deletion</div>
            <p className="text-[var(--text-secondary)]">
              Permanently delete <strong>{selectedIds.size}</strong> selected import record(s) and any associated child records? Live host telemetry will NOT be affected.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmBulkDel(false)} className="px-3 py-1.5 rounded border border-[var(--border-subtle)]">Cancel</button>
              <button onClick={() => runBulk('delete')} className="px-4 py-1.5 rounded bg-[var(--accent-coral)] text-white font-semibold">
                Delete {selectedIds.size} Record(s)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
