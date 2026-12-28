import React, { useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Html, OrbitControls, QuadraticBezierLine } from '@react-three/drei';
import { Focus, RotateCcw, Search, X } from 'lucide-react';
import { useAppStore } from '../../stores/appStore';

interface EpNode {
  id: string;
  label: string;
  role: 'source' | 'destination';
  classification: string;
  ip_version: number;
  packets: number;
}

interface EpEdge {
  id: string;
  source: string;
  target: string;
  packets: number;
  protocols?: string[];
}

function classColor(cls: string): string {
  if (cls === 'public') return '#47E3A1';
  if (cls === 'documentation') return '#A78BFA';
  if (cls === 'private') return '#F4B860';
  if (cls === 'loopback') return '#8FA3B8';
  if (cls === 'multicast') return '#38BDF8';
  return '#39D8ED';
}

function EndpointScene({
  nodes,
  edges,
  selectedIds,
  onToggleSelect,
  showLabels,
  isLight,
}: {
  nodes: EpNode[];
  edges: EpEdge[];
  selectedIds: Set<string>;
  onToggleSelect: (n: EpNode, multi: boolean) => void;
  showLabels: boolean;
  isLight: boolean;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  const positions = useMemo(() => {
    const map: Record<string, [number, number, number]> = {};
    const srcs = nodes.filter((n) => n.role === 'source');
    const dsts = nodes.filter((n) => n.role === 'destination');

    srcs.forEach((n, i) => {
      const a = (i / Math.max(srcs.length, 1)) * Math.PI * 2;
      const r = srcs.length === 1 ? 0 : 4.2;
      map[n.id] = [Math.cos(a) * r, Math.sin(i * 1.4) * 1.6, Math.sin(a) * r];
    });
    dsts.forEach((n, i) => {
      const a = (i / Math.max(dsts.length, 1)) * Math.PI * 2;
      const r = 10.5 + (i % 3) * 1.6;
      const y = Math.cos(i * 1.7) * 3.6;
      map[n.id] = [Math.cos(a) * r, y, Math.sin(a) * r];
    });
    return map;
  }, [nodes]);

  const linked = useMemo(() => {
    if (selectedIds.size === 0) return null;
    const s = new Set<string>(selectedIds);
    edges.forEach((e) => {
      if (selectedIds.has(e.source)) s.add(e.target);
      if (selectedIds.has(e.target)) s.add(e.source);
    });
    return s;
  }, [selectedIds, edges]);

  const labelBg = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(8,14,22,0.9)';
  const labelText = isLight ? '#0e1a2a' : '#e7eff7';

  return (
    <>
      <gridHelper args={[36, 18, isLight ? '#cbd7e5' : '#182b3d', isLight ? '#e2eaf3' : '#0f1b28']} position={[0, -6.5, 0]} />
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[11.2, 0.02, 8, 128]} />
        <meshBasicMaterial color="#39D8ED" transparent opacity={0.16} />
      </mesh>

      {edges.map((e) => {
        const a = positions[e.source];
        const b = positions[e.target];
        if (!a || !b) return null;
        const focus = !linked || selectedIds.has(e.source) || selectedIds.has(e.target);
        const mid: [number, number, number] = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 + 1.2, (a[2] + b[2]) * 0.5];
        return (
          <QuadraticBezierLine
            key={e.id}
            start={a}
            end={b}
            mid={mid}
            color={focus ? '#39D8ED' : '#2a4158'}
            transparent
            opacity={linked ? (focus ? 0.85 : 0.06) : 0.36}
            lineWidth={focus && linked ? 2.1 : Math.min(2.2, 0.9 + Math.log2(e.packets + 1) * 0.35)}
          />
        );
      })}

      {nodes.map((n) => {
        const p = positions[n.id];
        if (!p) return null;
        const isSel = selectedIds.has(n.id);
        const isHov = hovered === n.id;
        const inFocus = !linked || linked.has(n.id);
        const col = n.role === 'source' ? '#568CFF' : classColor(n.classification);
        const sc = Math.min(1.5, 0.85 + Math.log2(n.packets + 1) * 0.16) * (isSel || isHov ? 1.28 : 1);
        const showLbl = showLabels || isSel || isHov || n.role === 'source';

        return (
          <group key={n.id} position={p}>
            <mesh
              scale={sc}
              onPointerOver={(ev) => { ev.stopPropagation(); setHovered(n.id); document.body.style.cursor = 'pointer'; }}
              onPointerOut={() => { setHovered(null); document.body.style.cursor = 'auto'; }}
              onClick={(ev) => { ev.stopPropagation(); onToggleSelect(n, !!(ev.shiftKey || ev.ctrlKey || ev.metaKey)); }}
            >
              {n.role === 'source' ? (
                <boxGeometry args={[0.85, 0.85, 0.85]} />
              ) : (
                <sphereGeometry args={[0.42, 16, 16]} />
              )}
              <meshStandardMaterial
                color={col}
                emissive={col}
                emissiveIntensity={isSel || isHov ? 0.9 : 0.32}
                transparent
                opacity={inFocus ? 1 : 0.14}
              />
            </mesh>
            {isSel && (
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.68, 0.8, 32]} />
                <meshBasicMaterial color="#39D8ED" transparent opacity={0.85} side={2} />
              </mesh>
            )}
            {showLbl && (
              <Html zIndexRange={[10, 0]} distanceFactor={28} center style={{ pointerEvents: 'none', transform: 'translateY(-18px)' }}>
                <div
                  className="px-1.5 py-0.5 rounded font-mono-tech text-[9.5px] whitespace-nowrap border"
                  style={{ background: labelBg, color: labelText, borderColor: `${col}66` }}
                >
                  {n.label}
                </div>
              </Html>
            )}
          </group>
        );
      })}
    </>
  );
}

export function Capture3DGraph({
  nodes,
  edges,
  onInspectEndpoint,
}: {
  nodes: EpNode[];
  edges: EpEdge[];
  onInspectEndpoint?: (ip: string) => void;
}) {
  const theme = useAppStore((s) => s.theme);
  const isLight = theme === 'light';
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [isolate, setIsolate] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const controlsRef = useRef<any>(null);

  const onToggleSelect = (n: EpNode, multi: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(multi ? prev : []);
      if (prev.has(n.id) && (multi || prev.size === 1)) {
        next.delete(n.id);
      } else {
        next.add(n.id);
      }
      return next;
    });
  };

  const visibleNodes = useMemo(() => {
    let base = nodes;
    if (classFilter === 'source') {
      const keep = new Set(nodes.filter((n) => n.role === 'source').map((n) => n.id));
      edges.forEach((e) => { if (keep.has(e.source)) keep.add(e.target); });
      base = nodes.filter((n) => keep.has(n.id));
    } else if (classFilter !== 'all') {
      const keep = new Set(nodes.filter((n) => n.classification === classFilter).map((n) => n.id));
      edges.forEach((e) => {
        if (keep.has(e.target)) keep.add(e.source);
        if (keep.has(e.source)) keep.add(e.target);
      });
      base = nodes.filter((n) => keep.has(n.id));
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const keep = new Set(base.filter((n) => n.label.toLowerCase().includes(q)).map((n) => n.id));
      edges.forEach((e) => {
        if (keep.has(e.source)) keep.add(e.target);
        if (keep.has(e.target)) keep.add(e.source);
      });
      base = base.filter((n) => keep.has(n.id));
    }
    if (isolate && selectedIds.size > 0) {
      const keep = new Set<string>(selectedIds);
      edges.forEach((e) => {
        if (selectedIds.has(e.source)) keep.add(e.target);
        if (selectedIds.has(e.target)) keep.add(e.source);
      });
      base = base.filter((n) => keep.has(n.id));
    }
    return base;
  }, [nodes, edges, search, classFilter, isolate, selectedIds]);

  const selectedNodes = useMemo(
    () => nodes.filter((n) => selectedIds.has(n.id)),
    [nodes, selectedIds]
  );

  const presentClasses = useMemo(() => {
    const s = new Set<string>(nodes.map((n) => n.classification));
    return ['all', 'source', ...Array.from(s).sort()];
  }, [nodes]);

  if (!nodes.length) {
    return (
      <div className="h-[460px] flex items-center justify-center text-xs text-[var(--text-muted)]">
        No endpoint relationships available in this capture.
      </div>
    );
  }

  return (
    <div className="relative h-[500px] w-full rounded-xl overflow-hidden border border-[var(--border-subtle)]">
      <Canvas
        camera={{ position: [0, 11, 24], fov: 44 }}
        dpr={[1, 1.6]}
        onPointerMissed={() => { setSelectedIds(new Set()); setIsolate(false); }}
      >
        <color attach="background" args={[isLight ? '#f4f8fc' : '#060c14']} />
        <ambientLight intensity={0.78} />
        <pointLight position={[14, 18, 12]} intensity={1.1} />
        <pointLight position={[-12, -8, -10]} intensity={0.6} color="#568CFF" />
        <EndpointScene
          nodes={visibleNodes}
          edges={edges}
          selectedIds={selectedIds}
          onToggleSelect={onToggleSelect}
          showLabels={showLabels}
          isLight={isLight}
        />
        <OrbitControls ref={controlsRef} enableDamping dampingFactor={0.07} minDistance={5} maxDistance={55} />
      </Canvas>

      {/* Honest provenance legend & classification filter */}
      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 max-w-[60%]">
        <div className="flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-full ns-glass border border-[var(--border-subtle)] text-[10px] font-mono-tech">
          <span className="text-[var(--accent-cyan)] uppercase">Endpoints Only</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[#568CFF]" />Source</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#47E3A1]" />Public</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#A78BFA]" />Doc (RFC)</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#F4B860]" />Private</span>
        </div>
        <div className="flex flex-wrap items-center gap-1 px-2 py-1 rounded-full ns-glass border border-[var(--border-subtle)]">
          {presentClasses.map((c) => (
            <button
              key={c}
              onClick={() => setClassFilter(c)}
              className={`px-2 py-0.5 rounded-full font-mono-tech text-[9.5px] uppercase transition-colors ${
                classFilter === c
                  ? 'bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {/* Search + Controls */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg ns-glass border border-[var(--border-subtle)]">
          <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search IP…" className="bg-transparent text-[11px] outline-none w-24" />
        </div>
        {selectedIds.size > 0 && (
          <button
            onClick={() => setIsolate((v) => !v)}
            title="Isolate selected endpoints and direct neighbors"
            className={`px-2 py-1 rounded-lg ns-glass border text-[10.5px] flex items-center gap-1 ${
              isolate ? 'border-[var(--accent-cyan)] text-[var(--accent-cyan)]' : 'border-[var(--border-subtle)]'
            }`}
          >
            <Focus className="h-3 w-3" /> {isolate ? 'Show All' : 'Isolate'}
          </button>
        )}
        <button onClick={() => setShowLabels((v) => !v)} className="px-2.5 py-1 rounded-lg ns-glass border border-[var(--border-subtle)] text-[10.5px]">
          {showLabels ? 'Hide Labels' : 'Labels'}
        </button>
        <button onClick={() => { controlsRef.current?.reset(); setIsolate(false); }} title="Reset camera" className="p-1.5 rounded-lg ns-glass border border-[var(--border-subtle)]">
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Hint */}
      {selectedNodes.length === 0 && (
        <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg ns-glass border border-[var(--border-subtle)] font-mono-tech text-[9.5px] text-[var(--text-muted)]">
          Click to inspect · Shift+Click to multi-select · Drag to orbit
        </div>
      )}

      {/* Selected Endpoint(s) Inspector */}
      {selectedNodes.length > 0 && (
        <div className="absolute bottom-3 left-3 w-80 rounded-xl ns-glass border border-[var(--border-bright)] p-3 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono-tech text-[9.5px] uppercase text-[var(--accent-cyan)]">
              {selectedNodes.length === 1
                ? `${selectedNodes[0].role} endpoint · IPv${selectedNodes[0].ip_version}`
                : `${selectedNodes.length} endpoints selected`}
            </span>
            <button onClick={() => { setSelectedIds(new Set()); setIsolate(false); }} className="text-[var(--text-muted)]"><X className="h-3.5 w-3.5" /></button>
          </div>
          {selectedNodes.length === 1 ? (
            <>
              <div className="font-mono-tech text-sm font-semibold">{selectedNodes[0].label}</div>
              <div className="text-[10.5px] text-[var(--text-secondary)]">
                Classification: <strong className="text-[var(--text-primary)]">{selectedNodes[0].classification}</strong> · Packets/Refs: <strong>{selectedNodes[0].packets}</strong>
              </div>
              {onInspectEndpoint && (
                <button
                  onClick={() => onInspectEndpoint(selectedNodes[0].label)}
                  className="text-[10.5px] text-[var(--accent-cyan)] hover:underline"
                >
                  Filter flow table by {selectedNodes[0].label} →
                </button>
              )}
            </>
          ) : (
            <div className="flex flex-wrap gap-1 max-h-20 overflow-auto">
              {selectedNodes.map((n) => (
                <span key={n.id} className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] font-mono-tech text-[10px]">{n.label}</span>
              ))}
            </div>
          )}
          <div className="text-[9.5px] text-[var(--accent-amber)]">Process attribution unavailable in imported captures.</div>
        </div>
      )}
    </div>
  );
}
