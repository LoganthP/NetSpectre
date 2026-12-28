import React, { useEffect, useMemo, useRef, useState } from 'react';
import Graph from 'graphology';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import Sigma from 'sigma';
import { Maximize2, RotateCcw, ZoomIn, ZoomOut, Download, Pause, Play, Layers } from 'lucide-react';
import type { TopologyData } from '../types';
import { useAppStore } from '../stores/appStore';

type LayoutMode = 'hierarchical' | 'radial' | 'force';

function shortLabel(label: string, maxLen = 20): string {
  if (!label) return '';
  // Compact IPv6 addresses cleanly on canvas (full IP shown in inspector/hover)
  if (label.includes(':') && label.length > 20) {
    const parts = label.split(':').filter(Boolean);
    if (parts.length >= 3) return `${parts[0]}:${parts[1]}:…:${parts[parts.length - 1]}`;
  }
  return label.length > maxLen ? `${label.slice(0, maxLen - 1)}…` : label;
}

export function TopologyCanvas({
  data,
  height = '100%',
  compact = false,
}: {
  data?: TopologyData;
  height?: string;
  compact?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  // Default to clean 3-column hierarchical layout (Host | Apps | Destinations) — zero center tangle!
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('hierarchical');
  const [frozen, setFrozen] = useState(false);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const selectEntity = useAppStore((s) => s.selectEntity);
  const theme = useAppStore((s) => s.theme);

  const isLight = useMemo(
    () =>
      theme === 'light' ||
      (theme === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches),
    [theme]
  );

  useEffect(() => {
    if (!containerRef.current || !data || data.nodes.length === 0) {
      if (sigmaRef.current) {
        sigmaRef.current.kill();
        sigmaRef.current = null;
      }
      return;
    }

    const graph = new Graph();
    const hosts = data.nodes.filter((n) => n.type === 'host');
    const apps = [...data.nodes.filter((n) => n.type === 'application')].sort(
      (a, b) => (b.meta?.connections || 0) - (a.meta?.connections || 0)
    );
    const dests = data.nodes.filter((n) => n.type === 'destination');

    // Determine primary owning app for each destination so they align vertically right next to their app!
    const ownerOf: Record<string, string> = {};
    const bestW: Record<string, number> = {};
    for (const e of data.edges) {
      if (e.type === 'owns') continue;
      const appId = e.source.startsWith('app:') ? e.source : e.target;
      const destId = e.source.startsWith('app:') ? e.target : e.source;
      if ((e.weight || 1) > (bestW[destId] || 0)) {
        bestW[destId] = e.weight || 1;
        ownerOf[destId] = appId;
      }
    }

    const appOrder: Record<string, number> = {};
    apps.forEach((a, i) => { appOrder[a.id] = i; });
    const sortedDests = [...dests].sort((a, b) => (appOrder[ownerOf[a.id]] ?? 999) - (appOrder[ownerOf[b.id]] ?? 999));

    const nodeColor = (n: (typeof data.nodes)[0]) => {
      if (n.type === 'host') return isLight ? '#088296' : '#38dcf2';
      if (n.risk && n.risk !== 'none' && n.risk !== 'informational') return '#ff5f7e';
      if (n.type === 'application') return isLight ? '#245cd1' : '#5b8fff';
      if (n.classification === 'public') return isLight ? '#0d8556' : '#42e8a3';
      if (n.classification === 'loopback') return '#8fa3b8';
      return '#e09b32';
    };

    const appGap = Math.max(2.6, Math.min(4.2, 42 / Math.max(apps.length, 1)));
    const destGap = Math.max(1.5, Math.min(2.6, 46 / Math.max(sortedDests.length, 1)));

    hosts.forEach((n) => {
      graph.addNode(n.id, {
        label: n.label,
        x: layoutMode === 'hierarchical' ? -22 : 0,
        y: 0,
        size: compact ? 13 : 16,
        color: nodeColor(n),
        rawNode: n,
      });
    });

    apps.forEach((n, idx) => {
      const total = Math.max(apps.length, 1);
      const angle = (idx / total) * Math.PI * 2;
      const yH = ((total - 1) / 2 - idx) * appGap;
      graph.addNode(n.id, {
        label: shortLabel(n.label, 22),
        x: layoutMode === 'hierarchical' ? -2 : Math.cos(angle) * 11,
        y: layoutMode === 'hierarchical' ? yH : Math.sin(angle) * 11,
        size: compact ? Math.max(7, Math.min(11, 6 + Math.log2((n.meta?.connections || 1) + 1))) : Math.max(8, Math.min(13, 7 + Math.log2((n.meta?.connections || 1) + 1))),
        color: nodeColor(n),
        rawNode: n,
      });
    });

    sortedDests.forEach((n, idx) => {
      const total = Math.max(sortedDests.length, 1);
      const angle = (idx / total) * Math.PI * 2;
      const yH = ((total - 1) / 2 - idx) * destGap;
      const lbl = shortLabel(n.meta?.organization ? `${n.label} (${n.meta.organization})` : n.label, 18);
      graph.addNode(n.id, {
        label: lbl,
        x: layoutMode === 'hierarchical' ? 22 + (idx % 2) * 3.5 : Math.cos(angle) * (20 + (idx % 3) * 2.5),
        y: layoutMode === 'hierarchical' ? yH : Math.sin(angle) * (20 + (idx % 3) * 2.5),
        size: compact ? 4.5 : 5.5,
        color: nodeColor(n),
        rawNode: n,
      });
    });

    data.edges.forEach((e) => {
      if (graph.hasNode(e.source) && graph.hasNode(e.target) && !graph.hasEdge(e.id)) {
        const edgeColor =
          e.type === 'probe' ? 'rgba(229,171,80,0.7)' : e.type === 'owns'
            ? isLight ? 'rgba(8,130,150,0.22)' : 'rgba(56,220,242,0.2)'
            : e.protocol?.startsWith('udp')
              ? 'rgba(247,190,99,0.3)'
              : isLight ? 'rgba(36,92,209,0.24)' : 'rgba(91,143,255,0.25)';
        graph.addEdgeWithKey(e.id, e.source, e.target, {
          size: Math.min(3.0, 0.7 + Math.log2(e.weight + 1) * 0.55),
          color: edgeColor,
          rawEdge: e,
        });
      }
    });

    if (layoutMode === 'force' && !frozen && graph.order > 2) {
      forceAtlas2.assign(graph, {
        iterations: 100,
        settings: { gravity: 0.9, scalingRatio: 9, slowDown: 3, barnesHutOptimize: graph.order > 120 },
      });
    }

    if (sigmaRef.current) sigmaRef.current.kill();

    let selectedId: string | null = null;
    let neighbors = new Set<string>();

    const sigma = new Sigma(graph, containerRef.current, {
      renderLabels: true,
      labelFont: 'JetBrains Mono, monospace',
      labelSize: compact ? 10 : 10.5,
      labelColor: { color: isLight ? '#0b1726' : '#e6eef7' },
      // Suppress overlapping destination labels until hovered/selected/zoomed
      labelDensity: 0.35,
      labelGridCellSize: 110,
      labelRenderedSizeThreshold: 6.5,
      defaultEdgeType: 'line',
      allowInvalidContainer: true,
      nodeReducer: (node, attrs) => {
        if (selectedId && node !== selectedId && !neighbors.has(node)) {
          return { ...attrs, color: isLight ? 'rgba(150,165,185,0.22)' : 'rgba(50,68,88,0.26)', label: '' };
        }
        return attrs;
      },
      edgeReducer: (edge, attrs) => {
        if (selectedId && !graph.hasExtremity(edge, selectedId)) {
          return { ...attrs, color: isLight ? 'rgba(150,165,185,0.08)' : 'rgba(50,68,88,0.1)' };
        }
        return attrs;
      },
    });

    sigma.on('clickNode', ({ node }) => {
      selectedId = node;
      neighbors = new Set(graph.neighbors(node));
      const raw = graph.getNodeAttribute(node, 'rawNode');
      if (raw) {
        selectEntity({
          type: raw.type,
          id: raw.meta?.application_id || raw.meta?.ip || raw.id,
          label: raw.label,
          meta: { ...raw.meta, classification: raw.classification, risk: raw.risk, provenance: data.provenance },
        });
      }
      sigma.refresh();
    });

    sigma.on('clickStage', () => {
      selectedId = null;
      neighbors.clear();
      sigma.refresh();
    });

    sigma.on('enterNode', ({ node }) => {
      const raw = graph.getNodeAttribute(node, 'rawNode');
      if (raw) setHoveredLabel(`${raw.type.toUpperCase()}: ${raw.label}`);
      if (containerRef.current) containerRef.current.style.cursor = 'pointer';
    });

    sigma.on('leaveNode', () => {
      setHoveredLabel(null);
      if (containerRef.current) containerRef.current.style.cursor = 'grab';
    });

    sigmaRef.current = sigma;
    return () => {
      sigma.kill();
      sigmaRef.current = null;
    };
  }, [data, layoutMode, frozen, isLight, compact, selectEntity]);

  const exportJSON = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'netspectre-topology.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="relative w-full overflow-hidden rounded-xl" style={{ height }}>
      <div ref={containerRef} className="w-full h-full" />

      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 pointer-events-none">
        <span className="px-2.5 py-1 rounded-full ns-glass border border-[var(--border-subtle)] font-mono-tech text-[10px] text-[var(--text-secondary)]">
          {data?.nodes.length || 0} nodes · {data?.edges.length || 0} links
        </span>
        {hoveredLabel && (
          <span className="px-2.5 py-1 rounded-full bg-[var(--accent-cyan)]/15 border border-[var(--accent-cyan)]/40 font-mono-tech text-[10px] text-[var(--accent-cyan)]">
            {hoveredLabel}
          </span>
        )}
      </div>

      {layoutMode === 'hierarchical' && (
        <div className="pointer-events-none absolute top-3 right-3 hidden sm:flex items-center gap-4 px-3 py-1 rounded-full ns-glass border border-[var(--border-subtle)] font-mono-tech text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">
          <span>Host</span> → <span>Applications</span> → <span>Destinations</span>
        </div>
      )}

      <div className="absolute bottom-3 left-3 hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-full ns-glass border border-[var(--border-subtle)] text-[10px] font-mono-tech text-[var(--text-secondary)] pointer-events-none">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[var(--accent-cyan)]" /> Host</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[var(--accent-blue)]" /> App</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[var(--accent-green)]" /> Public</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[var(--accent-amber)]" /> Local</span>
      </div>

      <div className="absolute bottom-3 right-3 flex items-center gap-1 p-1 rounded-xl ns-glass border border-[var(--border-subtle)]">
        <button
          onClick={() => setLayoutMode((m) => (m === 'hierarchical' ? 'force' : m === 'force' ? 'radial' : 'hierarchical'))}
          className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono-tech uppercase text-[var(--text-secondary)] hover:text-[var(--accent-cyan)] hover:bg-[var(--bg-surface)]"
          title="Cycle layout mode"
        >
          <Layers className="h-3.5 w-3.5" /> {layoutMode}
        </button>
        <button onClick={() => setFrozen((v) => !v)} className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]" title={frozen ? 'Resume layout' : 'Freeze layout'}>
          {frozen ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
        </button>
        <button onClick={() => sigmaRef.current?.getCamera().animatedZoom({ duration: 200 })} className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]" title="Zoom in">
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button onClick={() => sigmaRef.current?.getCamera().animatedUnzoom({ duration: 200 })} className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]" title="Zoom out">
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button onClick={() => sigmaRef.current?.getCamera().animatedReset({ duration: 240 })} className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]" title="Reset camera">
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        {!compact && (
          <>
            <button onClick={exportJSON} className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]" title="Export graph JSON">
              <Download className="h-3.5 w-3.5" />
            </button>
            <button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : containerRef.current?.parentElement?.requestFullscreen?.())} className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]" title="Fullscreen">
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
