import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls, QuadraticBezierLine } from '@react-three/drei';
import * as THREE from 'three';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Briefcase,
  Crosshair,
  GitCompare,
  Maximize2,
  Minimize2,
  Network,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../services/api';
import { useAppStore } from '../stores/appStore';
import { EmptyState, Panel, ProvenanceBadge, SeverityBadge } from '../components/ui';
import { TopologyCanvas } from '../components/TopologyCanvas';
import type { TopologyData, TopologyNode } from '../types';

type LayoutMode = 'universe' | 'cluster' | 'hierarchy' | 'protocol';

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

function getNeighborhood(data: TopologyData, seeds: Set<string>, hops: number) {
  const activeNodes = new Set(seeds);
  const activeEdges = new Set<string>();
  for (let h = 0; h < hops; h++) {
    const frontier = new Set(activeNodes);
    for (const e of data.edges) {
      if (frontier.has(e.source) || frontier.has(e.target)) {
        activeEdges.add(e.id);
        activeNodes.add(e.source);
        activeNodes.add(e.target);
      }
    }
  }
  return { nodes: activeNodes, edges: activeEdges };
}

function computeSpatialPositions(
  data: TopologyData,
  layoutMode: LayoutMode,
  cache: Map<string, [number, number, number]>,
  prevMode: string
): Record<string, [number, number, number]> {
  if (prevMode !== layoutMode) cache.clear();
  const out: Record<string, [number, number, number]> = {};
  const hosts = data.nodes.filter((n) => n.type === 'host');
  const apps = [...data.nodes.filter((n) => n.type === 'application')].sort(
    (a, b) => (b.meta?.connections || 0) - (a.meta?.connections || 0)
  );
  const dests = data.nodes.filter((n) => n.type === 'destination');

  hosts.forEach((h) => {
    out[h.id] = layoutMode === 'hierarchy' ? [0, -7.5, 0] : [0, 0, 0];
  });

  // Assign primary owning application per destination
  const ownerOf: Record<string, string> = {};
  const bestW: Record<string, number> = {};
  for (const e of data.edges) {
    if (e.type === 'owns') continue;
    const isAppSrc = e.source.startsWith('app:') && e.target.startsWith('ip:');
    const appId = isAppSrc ? e.source : e.target;
    const destId = isAppSrc ? e.target : e.source;
    if ((e.weight || 1) > (bestW[destId] || 0)) {
      bestW[destId] = e.weight || 1;
      ownerOf[destId] = appId;
    }
  }

  const appAngles: Record<string, number> = {};
  const appElev: Record<string, number> = {};

  apps.forEach((a, i) => {
    const angle = (i / Math.max(apps.length, 1)) * Math.PI * 2;
    // Golden-angle-like vertical distribution for true 3D depth across X, Y, Z
    const elev = layoutMode === 'hierarchy' ? 0 : Math.sin(i * 1.7) * 3.4;
    const r = layoutMode === 'universe' ? 7.6 + (i % 3) * 1.35 : 7.8 + (i % 2) * 1.6;
    appAngles[a.id] = angle;
    appElev[a.id] = elev;
    const computed: [number, number, number] = [Math.cos(angle) * r, elev, Math.sin(angle) * r];
    out[a.id] = cache.get(a.id) || computed;
    cache.set(a.id, out[a.id]);
  });

  const byOwner: Record<string, TopologyNode[]> = {};
  for (const d of dests) {
    const own = ownerOf[d.id] || 'unowned';
    (byOwner[own] ||= []).push(d);
  }

  Object.entries(byOwner).forEach(([ownerId, group]) => {
    const baseAngle = appAngles[ownerId] ?? 0;
    const baseElev = appElev[ownerId] ?? 0;
    const spread = Math.min(0.95, 0.22 + group.length * 0.08);
    group.forEach((d, idx) => {
      const offset = group.length === 1 ? 0 : ((idx / (group.length - 1)) - 0.5) * spread;
      const ang = baseAngle + offset;
      const isPrivate = d.classification === 'private' || d.classification === 'loopback';
      const radial = isPrivate ? 12.2 + (idx % 2) * 1.5 : 15.2 + (idx % 3) * 2.1;
      let computed: [number, number, number];
      if (layoutMode === 'protocol') {
        const proto = d.meta?.protocols?.[0] || 'tcp4';
        const py = proto.startsWith('udp') ? 6.0 : proto.endsWith('6') ? -5.5 : 0.4;
        computed = [Math.cos(ang) * radial, py, Math.sin(ang) * radial];
      } else if (layoutMode === 'hierarchy') {
        computed = [Math.cos(ang) * radial, 7.2 + ((idx % 3) - 1) * 1.6, Math.sin(ang) * radial];
      } else {
        const dy = baseElev + Math.cos(idx * 2.1) * 3.1;
        computed = [Math.cos(ang) * radial, dy, Math.sin(ang) * radial];
      }
      out[d.id] = cache.get(d.id) || computed;
      cache.set(d.id, out[d.id]);
    });
  });

  return out;
}

function EdgePulses({
  edges,
  positions,
  activeSet,
  paused,
}: {
  edges: TopologyData['edges'];
  positions: Record<string, [number, number, number]>;
  activeSet: Set<string> | null;
  paused: boolean;
}) {
  const pulseRefs = useRef<(THREE.Mesh | null)[]>([]);
  // Pulse ONLY real active communication edges (capped for 60fps smoothness)
  const pulsed = useMemo(
    () =>
      edges
        .filter((e) => e.type === 'connection' && (!activeSet || activeSet.has(e.id)))
        .slice(0, 28),
    [edges, activeSet]
  );

  useFrame(({ clock }) => {
    if (paused) return;
    const tBase = clock.getElapsedTime();
    pulsed.forEach((e, i) => {
      const m = pulseRefs.current[i];
      const a = positions[e.source];
      const b = positions[e.target];
      if (!m || !a || !b) return;
      const t = (tBase * (0.28 + (i % 4) * 0.05) + i * 0.19) % 1;
      const midX = (a[0] + b[0]) * 0.5;
      const midY = (a[1] + b[1]) * 0.5 + 1.3;
      const midZ = (a[2] + b[2]) * 0.5;
      const inv = 1 - t;
      m.position.set(
        inv * inv * a[0] + 2 * inv * t * midX + t * t * b[0],
        inv * inv * a[1] + 2 * inv * t * midY + t * t * b[1],
        inv * inv * a[2] + 2 * inv * t * midZ + t * t * b[2]
      );
    });
  });

  if (paused) return null;
  return (
    <>
      {pulsed.map((e, i) => (
        <mesh key={`pulse-${e.id}`} ref={(el) => { pulseRefs.current[i] = el; }}>
          <sphereGeometry args={[0.11, 8, 8]} />
          <meshBasicMaterial color="#42e8a3" transparent opacity={0.85} />
        </mesh>
      ))}
    </>
  );
}

function CameraFlight({
  controlsRef,
  goal,
  clearGoal,
}: {
  controlsRef: React.MutableRefObject<any>;
  goal: { pos: [number, number, number]; lookAt: [number, number, number] } | null;
  clearGoal: () => void;
}) {
  const { camera } = useThree();
  const dp = useRef<THREE.Vector3 | null>(null);
  const dl = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    if (goal) {
      dp.current = new THREE.Vector3(...goal.pos);
      dl.current = new THREE.Vector3(...goal.lookAt);
    }
  }, [goal]);

  useFrame((_, delta) => {
    if (!dp.current || !dl.current || !controlsRef.current) return;
    const t = Math.min(1, delta * 4.5);
    camera.position.lerp(dp.current, t);
    controlsRef.current.target.lerp(dl.current, t);
    controlsRef.current.update();
    if (camera.position.distanceTo(dp.current) < 0.25 && controlsRef.current.target.distanceTo(dl.current) < 0.25) {
      dp.current = null;
      dl.current = null;
      clearGoal();
    }
  });
  return null;
}

function Scene({
  data,
  positions,
  layoutMode,
  selectedIds,
  hopDepth,
  isolate,
  paused,
  showAllLabels,
  onNodeClick,
  controlsRef,
  goal,
  clearGoal,
}: {
  data: TopologyData;
  positions: Record<string, [number, number, number]>;
  layoutMode: LayoutMode;
  selectedIds: Set<string>;
  hopDepth: number;
  isolate: boolean;
  paused: boolean;
  showAllLabels: boolean;
  onNodeClick: (n: TopologyNode, multi: boolean) => void;
  controlsRef: React.MutableRefObject<any>;
  goal: { pos: [number, number, number]; lookAt: [number, number, number] } | null;
  clearGoal: () => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const hostHaloRef = useRef<THREE.Mesh>(null);
  const theme = useAppStore((s) => s.theme);
  const isLight = theme === 'light';
  const hasFocus = selectedIds.size > 0;
  const neighborhood = useMemo(() => getNeighborhood(data, selectedIds, hopDepth), [data, selectedIds, hopDepth]);

  useFrame((_, delta) => {
    if (!paused && hostHaloRef.current) {
      hostHaloRef.current.rotation.z += delta * 0.22;
    }
  });

  const topApps = useMemo(
    () =>
      new Set(
        [...data.nodes.filter((n) => n.type === 'application')]
          .sort((a, b) => (b.meta?.connections || 0) - (a.meta?.connections || 0))
          .slice(0, 6)
          .map((n) => n.id)
      ),
    [data.nodes]
  );

  const labelBg = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(8,14,22,0.88)';
  const labelText = isLight ? '#0b1726' : '#e6eef7';

  return (
    <>
      <CameraFlight controlsRef={controlsRef} goal={goal} clearGoal={clearGoal} />

      {/* Subtle observatory reference plane & orbital region boundaries */}
      <gridHelper args={[56, 28, isLight ? '#cbd7e5' : '#182b3d', isLight ? '#e2eaf3' : '#0f1b28']} position={[0, -9.5, 0]} />
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, layoutMode === 'hierarchy' ? 0 : 0, 0]}>
        <torusGeometry args={[8.2, 0.03, 10, 140]} />
        <meshBasicMaterial color={isLight ? '#088296' : '#38dcf2'} transparent opacity={hasFocus ? 0.08 : 0.22} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, layoutMode === 'hierarchy' ? 7.2 : 0, 0]}>
        <torusGeometry args={[16.2, 0.025, 10, 160]} />
        <meshBasicMaterial color={isLight ? '#245cd1' : '#5b8fff'} transparent opacity={hasFocus ? 0.05 : 0.14} />
      </mesh>

      {/* Curved edges */}
      {data.edges.map((e) => {
        const a = positions[e.source];
        const b = positions[e.target];
        if (!a || !b) return null;
        const inFocus = hasFocus && neighborhood.edges.has(e.id);
        if (isolate && hasFocus && !inFocus) return null;
        const mid: [number, number, number] = [
          (a[0] + b[0]) * 0.5,
          (a[1] + b[1]) * 0.5 + (e.type === 'owns' ? 0.6 : 1.3),
          (a[2] + b[2]) * 0.5,
        ];
        const col = e.type === 'probe' ? '#e5ab50' : inFocus ? '#42e8a3' : e.type === 'owns' ? (isLight ? '#6483a3' : '#355675') : (isLight ? '#4f79c4' : '#4a70b5');
        return (
          <QuadraticBezierLine
            key={e.id}
            start={a}
            end={b}
            mid={mid}
            color={col}
            transparent
            opacity={inFocus ? 0.9 : hasFocus ? 0.04 : e.type === 'owns' ? 0.34 : 0.26}
            lineWidth={inFocus ? 2.1 : 1.0}
          />
        );
      })}

      {/* Live observed active-connection signal pulses */}
      <EdgePulses
        edges={data.edges}
        positions={positions}
        activeSet={hasFocus ? neighborhood.edges : null}
        paused={paused}
      />

      {/* Spatial nodes */}
      {data.nodes.map((n) => {
        const p = positions[n.id];
        if (!p) return null;
        const isSel = selectedIds.has(n.id);
        const inFocus = !hasFocus || neighborhood.nodes.has(n.id);
        const isHov = hoveredId === n.id;
        if (isolate && hasFocus && !inFocus) return null;

        const opacity = inFocus ? 1 : 0.11;
        const hasRisk = n.risk && n.risk !== 'none' && n.risk !== 'low';
        const showLabel =
          showAllLabels ||
          isSel ||
          isHov ||
          n.type === 'host' ||
          (!hasFocus && topApps.has(n.id)) ||
          (hasFocus && inFocus && n.type !== 'destination');

        if (n.type === 'host') {
          return (
            <group key={n.id} position={p}>
              <mesh
                onClick={(ev) => { ev.stopPropagation(); onNodeClick(n, ev.shiftKey); }}
                onPointerOver={() => { setHoveredId(n.id); document.body.style.cursor = 'pointer'; }}
                onPointerOut={() => { setHoveredId(null); document.body.style.cursor = 'auto'; }}
              >
                <octahedronGeometry args={[1.6, 0]} />
                <meshStandardMaterial color={isLight ? '#088296' : '#38dcf2'} emissive={isLight ? '#088296' : '#38dcf2'} emissiveIntensity={0.5} metalness={0.48} roughness={0.26} transparent opacity={opacity} />
              </mesh>
              <mesh ref={hostHaloRef} rotation={[Math.PI / 2.2, 0.2, 0]}>
                <torusGeometry args={[2.35, 0.04, 12, 64]} />
                <meshBasicMaterial color="#38dcf2" transparent opacity={0.42 * opacity} />
              </mesh>
              {showLabel && inFocus && (
                <Html zIndexRange={[10, 0]} distanceFactor={36} center style={{ pointerEvents: 'none', transform: 'translateY(-38px)' }}>
                  <div className="px-2 py-0.5 rounded-md font-mono-tech text-[10px] font-medium whitespace-nowrap border" style={{ background: labelBg, color: isLight ? '#088296' : '#38dcf2', borderColor: 'rgba(56,220,242,0.45)' }}>
                    {n.label}
                  </div>
                </Html>
              )}
            </group>
          );
        }

        if (n.type === 'application') {
          const col = isSel ? '#42e8a3' : hasRisk ? '#f4b860' : isLight ? '#245cd1' : '#5b8fff';
          const sc = Math.min(1.55, 0.85 + Math.log2((n.meta?.connections || 1) + 1) * 0.14) * (isHov ? 1.2 : 1);
          return (
            <group key={n.id} position={p}>
              <mesh
                scale={sc}
                onClick={(ev) => { ev.stopPropagation(); onNodeClick(n, ev.shiftKey); }}
                onPointerOver={() => { setHoveredId(n.id); document.body.style.cursor = 'pointer'; }}
                onPointerOut={() => { setHoveredId(null); document.body.style.cursor = 'auto'; }}
              >
                <cylinderGeometry args={[0.52, 0.52, 0.68, 6]} />
                <meshStandardMaterial color={col} emissive={col} emissiveIntensity={isSel || isHov ? 0.68 : 0.25} metalness={0.42} roughness={0.28} transparent opacity={opacity} />
              </mesh>
              {/* Floating Intelligence Finding indicator diamond when risk exists */}
              {hasRisk && (
                <mesh position={[0, 1.05, 0]}>
                  <octahedronGeometry args={[0.24, 0]} />
                  <meshStandardMaterial color="#ff647c" emissive="#ff647c" emissiveIntensity={0.75} transparent opacity={opacity} />
                </mesh>
              )}
              {showLabel && (
                <Html zIndexRange={[10, 0]} distanceFactor={34} center style={{ pointerEvents: 'none', transform: 'translateY(-22px)' }}>
                  <div className="px-1.5 py-0.5 rounded font-mono-tech text-[9.5px] whitespace-nowrap border" style={{ background: labelBg, color: labelText, borderColor: 'rgba(120,155,190,0.28)' }}>
                    {n.label}
                  </div>
                </Html>
              )}
            </group>
          );
        }

        const col = isSel ? '#38dcf2' : n.classification === 'public' ? (isLight ? '#0d8556' : '#42e8a3') : n.classification === 'loopback' ? '#8fa3b8' : '#e09b32';
        return (
          <group key={n.id} position={p}>
            <mesh
              scale={isSel ? 1.65 : isHov ? 1.45 : 1}
              onClick={(ev) => { ev.stopPropagation(); onNodeClick(n, ev.shiftKey); }}
              onPointerOver={() => { setHoveredId(n.id); document.body.style.cursor = 'pointer'; }}
              onPointerOut={() => { setHoveredId(null); document.body.style.cursor = 'auto'; }}
            >
              {n.classification === 'private' ? (
                <boxGeometry args={[0.48, 0.48, 0.48]} />
              ) : n.classification === 'loopback' ? (
                <tetrahedronGeometry args={[0.38, 0]} />
              ) : (
                <sphereGeometry args={[0.34, 14, 14]} />
              )}
              <meshStandardMaterial color={col} emissive={col} emissiveIntensity={isSel || isHov ? 0.78 : 0.25} roughness={0.34} transparent opacity={opacity} />
            </mesh>
            {showLabel && (
              <Html zIndexRange={[10, 0]} distanceFactor={30} center style={{ pointerEvents: 'none', transform: 'translateY(-16px)' }}>
                <div className="px-1.5 py-0.5 rounded font-mono-tech text-[9px] whitespace-nowrap border" style={{ background: labelBg, color: col, borderColor: 'rgba(120,155,190,0.25)' }}>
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

export function NetworkUniversePage({ onSwitchTo2D }: { onSwitchTo2D?: () => void } = {}) {
  const nav = useNavigate();
  const theme = useAppStore((s) => s.theme);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const isLight = theme === 'light';

  const [layoutMode, setLayoutMode] = useState<LayoutMode>('universe');
  const [protocol, setProtocol] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hopDepth, setHopDepth] = useState(1);
  const [isolate, setIsolate] = useState(false);
  const [paused, setPaused] = useState(false);
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [goal, setGoal] = useState<{ pos: [number, number, number]; lookAt: [number, number, number] } | null>(null);
  const [webglOk, setWebglOk] = useState(true);
  const controlsRef = useRef<any>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const posCacheRef = useRef<Map<string, [number, number, number]>>(new Map());
  const prevLayoutRef = useRef<string>('universe');

  const qs = `?limit=140&active_only=true${protocol ? `&protocol=${protocol}` : ''}`;
  const { data: rawData } = useQuery({ queryKey: ['topology-3d', protocol], queryFn: () => api.topology(qs), refetchInterval: 7000 });

  // Apply endpoint classification filter cleanly client-side without losing host/app links
  const data = useMemo(() => {
    if (!rawData) return undefined;
    if (!classFilter) return rawData;
    const allowedDests = new Set(
      rawData.nodes.filter((n) => n.type === 'destination' && n.classification === classFilter).map((n) => n.id)
    );
    const keepApps = new Set<string>();
    const keptEdges = rawData.edges.filter((e) => {
      if (e.type === 'owns') return true;
      const keep = allowedDests.has(e.target) || allowedDests.has(e.source);
      if (keep) {
        if (e.source.startsWith('app:')) keepApps.add(e.source);
        if (e.target.startsWith('app:')) keepApps.add(e.target);
      }
      return keep;
    });
    const finalEdges = keptEdges.filter((e) => e.type !== 'owns' || keepApps.has(e.target));
    const finalNodes = rawData.nodes.filter(
      (n) => n.type === 'host' || allowedDests.has(n.id) || keepApps.has(n.id)
    );
    return { ...rawData, nodes: finalNodes, edges: finalEdges };
  }, [rawData, classFilter]);

  useEffect(() => { setWebglOk(hasWebGL()); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedIds(new Set());
        setIsolate(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const positions = useMemo(() => {
    if (!data) return {};
    const p = computeSpatialPositions(data, layoutMode, posCacheRef.current, prevLayoutRef.current);
    prevLayoutRef.current = layoutMode;
    return p;
  }, [data, layoutMode]);

  const selectedNodes = useMemo(() => (data ? data.nodes.filter((n) => selectedIds.has(n.id)) : []), [data, selectedIds]);
  const neighborhood = useMemo(
    () => (data && selectedIds.size > 0 ? getNeighborhood(data, selectedIds, hopDepth) : null),
    [data, selectedIds, hopDepth]
  );

  const focusNode = (id: string) => {
    const pt = positions[id];
    if (!pt) return;
    setSelectedIds(new Set([id]));
    const dir = new THREE.Vector3(...pt).normalize();
    if (dir.lengthSq() < 0.01) dir.set(0, 0.3, 1);
    const camPos: [number, number, number] = [pt[0] + dir.x * 11, pt[1] + 5.5, pt[2] + dir.z * 11];
    setGoal({ pos: camPos, lookAt: pt });
  };

  const handleSearch = (q: string) => {
    setSearchQ(q);
    if (!q.trim() || !data) return;
    const hit = data.nodes.find((n) => n.label.toLowerCase().includes(q.trim().toLowerCase()));
    if (hit) focusNode(hit.id);
  };

  const zoom = (factor: number) => {
    if (!controlsRef.current) return;
    const cam = controlsRef.current.object;
    const t = controlsRef.current.target;
    cam.position.copy(t.clone().add(cam.position.clone().sub(t).multiplyScalar(factor)));
    controlsRef.current.update();
  };

  const handleNodeClick = (n: TopologyNode, multi: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(multi ? prev : []);
      if (next.has(n.id)) next.delete(n.id);
      else next.add(n.id);
      return next;
    });
    if (!multi && positions[n.id]) {
      const pt = positions[n.id];
      const v = new THREE.Vector3(...pt).normalize();
      if (v.lengthSq() < 0.01) v.set(0, 0.3, 1);
      setGoal({ pos: [pt[0] + v.x * 12, pt[1] + 6, pt[2] + v.z * 12], lookAt: pt });
    }
  };

  const toggleFullscreen = () => {
    const el = wrapRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const exportPNG = () => {
    const canvas = wrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = 'netspectre-3d-universe.png';
    a.click();
    setMenuOpen(false);
  };

  const startCase = async () => {
    if (!selectedNodes.length) return;
    const res = await api.createInvestigationFromEntity(selectedNodes[0].type, selectedNodes[0].label);
    nav(`/investigations?case=${encodeURIComponent(res.id)}`);
  };

  return (
    <div className="p-4 lg:p-5 space-y-3 h-[calc(100vh-56px)] flex flex-col max-w-[1680px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-xl font-semibold">3D Network Universe</h1>
          <ProvenanceBadge type={data?.provenance || 'unavailable'} />
          {data && (
            <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
              {data.nodes.length} nodes · {data.edges.length} edges · {data.edges.filter(e => e.type === 'probe').length} probe links
            </span>
          )}
          {selectedIds.size > 0 && (
            <span className="font-mono-tech text-[11px] text-[var(--accent-green)]">
              {selectedIds.size} selected · {neighborhood?.nodes.size || 0} linked
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={searchQ}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Search & focus node…"
              className="bg-transparent text-xs outline-none w-36 text-[var(--text-primary)]"
            />
          </div>
          <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} aria-label="Endpoint scope filter" className="px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs">
            <option value="">All Scopes</option>
            <option value="public">Public Only</option>
            <option value="private">Private Only</option>
            <option value="loopback">Loopback Only</option>
          </select>
          <select value={protocol} onChange={(e) => setProtocol(e.target.value)} aria-label="Protocol filter" className="px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-mono-tech">
            <option value="">ALL</option>
            <option value="tcp4">TCP4</option>
            <option value="tcp6">TCP6</option>
            <option value="udp4">UDP4</option>
            <option value="udp6">UDP6</option>
          </select>
          <button
            onClick={() => (onSwitchTo2D ? onSwitchTo2D() : nav('/network'))}
            className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Network className="h-3.5 w-3.5" /> 2D Topology
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-[450px] grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className={`${selectedNodes.length > 0 ? 'xl:col-span-9' : 'xl:col-span-12'} h-full`} innerClassName="relative overflow-hidden">
          <div ref={wrapRef} className="w-full h-full">
            {!data || data.nodes.length <= 1 ? (
              <div className="h-full flex items-center justify-center">
                <EmptyState title="Awaiting live telemetry" description="Waiting for actual runtime sockets or cloud probe observations." />
              </div>
            ) : !webglOk ? (
              <TopologyCanvas data={data} height="100%" />
            ) : (
              <Canvas
                camera={{ position: [0, 14, 34], fov: 42 }}
                dpr={[1, 1.65]}
                gl={{ preserveDrawingBuffer: true }}
                onPointerMissed={() => {
                  setSelectedIds(new Set());
                  setIsolate(false);
                }}
              >
                <color attach="background" args={[isLight ? '#f4f8fc' : '#070c14']} />
                <fog attach="fog" args={[isLight ? '#f4f8fc' : '#070c14', 36, 92]} />
                <ambientLight intensity={isLight ? 0.92 : 0.68} />
                <pointLight position={[22, 24, 18]} intensity={isLight ? 0.72 : 1.15} color="#ffffff" />
                <pointLight position={[-18, -10, -14]} intensity={0.62} color="#5b8fff" />
                <Scene
                  data={data}
                  positions={positions}
                  layoutMode={layoutMode}
                  selectedIds={selectedIds}
                  hopDepth={hopDepth}
                  isolate={isolate}
                  paused={paused || reducedMotion}
                  showAllLabels={showAllLabels}
                  onNodeClick={handleNodeClick}
                  controlsRef={controlsRef}
                  goal={goal}
                  clearGoal={() => setGoal(null)}
                />
                <OrbitControls
                  ref={controlsRef}
                  enableDamping
                  dampingFactor={0.07}
                  minDistance={6}
                  maxDistance={70}
                  autoRotate={!paused && !reducedMotion && selectedIds.size === 0}
                  autoRotateSpeed={0.2}
                />
              </Canvas>
            )}
          </div>

          {/* Spatial region legend (top-left) */}
          <div className="absolute top-3 left-3 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-full ns-glass border border-[var(--border-subtle)] text-[10px] font-mono-tech text-[var(--text-secondary)]">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#38dcf2]" />Host (Center)</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-[#5b8fff]" />Apps (Inner Ring)</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#42e8a3]" />Public</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-[#e09b32]" />Private</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#ff647c]" />Finding</span>
          </div>

          {/* Minimal floating controls */}
          <div className="absolute bottom-3 right-3 flex items-center gap-1 p-1 rounded-xl ns-glass border border-[var(--border-subtle)]">
            <button onClick={() => zoom(0.78)} title="Zoom in" aria-label="Zoom in" className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]">
              <ZoomIn className="h-4 w-4" />
            </button>
            <button onClick={() => zoom(1.28)} title="Zoom out" aria-label="Zoom out" className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]">
              <ZoomOut className="h-4 w-4" />
            </button>
            <button onClick={() => setGoal({ pos: [0, 14, 34], lookAt: [0, 0, 0] })} title="Reset camera" aria-label="Reset camera" className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]">
              <RotateCcw className="h-4 w-4" />
            </button>
            <button onClick={toggleFullscreen} title="Toggle fullscreen" aria-label="Fullscreen" className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]">
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <div className="relative">
              <button
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" /> Controls
              </button>
              {menuOpen && (
                <div className="absolute right-0 bottom-11 w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl p-3 space-y-3 text-xs">
                  <div>
                    <div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)] mb-1">3D Spatial Layout</div>
                    <select value={layoutMode} onChange={(e) => setLayoutMode(e.target.value as LayoutMode)} className="w-full px-2 py-1.5 rounded bg-[var(--bg-base)] border border-[var(--border-subtle)]">
                      <option value="universe">3D Spatial Universe</option>
                      <option value="cluster">Clustered Sectors</option>
                      <option value="hierarchy">Hierarchical Tiers</option>
                      <option value="protocol">Protocol Elevation Bands</option>
                    </select>
                  </div>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Show all labels</span>
                    <input type="checkbox" checked={showAllLabels} onChange={(e) => setShowAllLabels(e.target.checked)} className="accent-[var(--accent-cyan)]" />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Pause orbit & pulses</span>
                    <input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} className="accent-[var(--accent-cyan)]" />
                  </label>
                  <button onClick={exportPNG} className="w-full py-1.5 rounded bg-[var(--bg-surface)] hover:text-[var(--accent-cyan)]">
                    Export PNG
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg ns-glass border border-[var(--border-subtle)] text-[9.5px] font-mono-tech text-[var(--text-muted)]">
            Active pulses reflect live observed sockets · Shift+Click multi-select
          </div>
        </Panel>

        {/* Contextual Focus Inspector */}
        {selectedNodes.length > 0 && (
          <Panel className="xl:col-span-3 h-full" innerClassName="p-4 flex flex-col overflow-hidden">
            <div className="flex items-start justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="min-w-0">
                <div className="text-[10px] font-mono-tech uppercase text-[var(--accent-cyan)]">{selectedNodes[0].type}</div>
                <div className="font-display text-sm font-semibold truncate">{selectedNodes.length === 1 ? selectedNodes[0].label : `${selectedNodes.length} selected`}</div>
              </div>
              <button onClick={() => { setSelectedIds(new Set()); setIsolate(false); }} aria-label="Deselect" className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-3 text-xs">
              <div className="flex gap-1.5">
                <button onClick={() => setHopDepth((h) => (h === 1 ? 2 : 1))} className="flex-1 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  {hopDepth}-Hop
                </button>
                <button onClick={() => setIsolate((v) => !v)} className={`flex-1 py-1.5 rounded-lg border ${isolate ? 'border-[var(--accent-green)]/50 text-[var(--accent-green)] bg-[var(--accent-green)]/10' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'}`}>
                  {isolate ? 'Show all' : 'Isolate'}
                </button>
                <button onClick={() => focusNode(selectedNodes[0].id)} title="Refocus camera" className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  <Crosshair className="h-3.5 w-3.5" />
                </button>
              </div>
              {selectedNodes[0].risk && selectedNodes[0].risk !== 'none' && <SeverityBadge severity={selectedNodes[0].risk} />}
              <div className="space-y-1.5 font-mono-tech text-[11px] rounded-lg bg-[var(--bg-base)]/60 p-3 border border-[var(--border-subtle)]">
                <div className="flex justify-between"><span className="text-[var(--text-muted)]">Connected</span><span>{neighborhood?.nodes.size || 0}</span></div>
                <div className="flex justify-between"><span className="text-[var(--text-muted)]">Edges</span><span>{neighborhood?.edges.size || 0}</span></div>
                {selectedNodes[0].meta?.connections != null && <div className="flex justify-between"><span className="text-[var(--text-muted)]">Endpoints</span><span>{selectedNodes[0].meta.connections}</span></div>}
                {selectedNodes[0].classification && <div className="flex justify-between"><span className="text-[var(--text-muted)]">Scope</span><span>{selectedNodes[0].classification}</span></div>}
              </div>
              <button onClick={startCase} className="w-full py-2 rounded-lg bg-[var(--accent-cyan)]/14 border border-[var(--accent-cyan)]/35 text-[var(--accent-cyan)] font-medium flex items-center justify-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5" /> Start Investigation
              </button>
              {selectedNodes[0].type === 'application' && selectedNodes[0].meta?.source !== 'cloud_probe' && (
                <button onClick={() => nav(`/compare?a=${encodeURIComponent(selectedNodes[0].label)}`)} className="w-full py-2 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center gap-1.5 hover:bg-[var(--bg-surface)]">
                  <GitCompare className="h-3.5 w-3.5" /> Compare App
                </button>
              )}
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}
