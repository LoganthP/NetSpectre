import React, { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, OrbitControls, QuadraticBezierLine } from '@react-three/drei';
import * as THREE from 'three';
import type { TopologyData, TopologyNode } from '../types';
import { useAppStore } from '../stores/appStore';

/**
 * Deterministic sector-clustered 3D layout:
 * - Host sits at center (0, 0, 0).
 * - Applications occupy evenly spaced 3D sectors around the host with gentle vertical depth.
 * - Each destination is positioned directly behind its PRIMARY owning application's sector,
 *   dramatically reducing edge crossings and visual clutter.
 */
export function computeClustered3D(
  data: TopologyData,
  layoutMode: 'cluster' | 'hierarchy' | 'protocol' = 'cluster'
): Record<string, [number, number, number]> {
  const pos: Record<string, [number, number, number]> = {};
  const hosts = data.nodes.filter((n) => n.type === 'host');
  const apps = [...data.nodes.filter((n) => n.type === 'application')].sort(
    (a, b) => (b.meta?.connections || 0) - (a.meta?.connections || 0)
  );
  const dests = data.nodes.filter((n) => n.type === 'destination');

  hosts.forEach((h) => {
    pos[h.id] = layoutMode === 'hierarchy' ? [0, -7, 0] : [0, 0, 0];
  });

  // Assign each destination its primary owning application
  const ownerOf: Record<string, string> = {};
  const bestWeight: Record<string, number> = {};
  for (const e of data.edges) {
    if (e.type === 'owns') continue;
    const isAppSrc = e.source.startsWith('app:') && e.target.startsWith('ip:');
    const appId = isAppSrc ? e.source : e.target;
    const destId = isAppSrc ? e.target : e.source;
    if ((e.weight || 1) > (bestWeight[destId] || 0)) {
      bestWeight[destId] = e.weight || 1;
      ownerOf[destId] = appId;
    }
  }

  const appAngles: Record<string, number> = {};
  const appElevation: Record<string, number> = {};

  apps.forEach((a, i) => {
    const angle = (i / Math.max(apps.length, 1)) * Math.PI * 2;
    const elev = ((i % 3) - 1) * 2.2;
    appAngles[a.id] = angle;
    appElevation[a.id] = elev;

    if (layoutMode === 'hierarchy') {
      const r = 7.8 + (i % 2) * 1.8;
      pos[a.id] = [Math.cos(angle) * r, 0, Math.sin(angle) * r];
    } else {
      const r = 7.2 + (i % 2) * 1.6;
      pos[a.id] = [Math.cos(angle) * r, elev, Math.sin(angle) * r];
    }
  });

  // Group destinations by owner app so they fan neatly inside that app's outer sector
  const byOwner: Record<string, TopologyNode[]> = {};
  for (const d of dests) {
    const own = ownerOf[d.id] || 'unowned';
    (byOwner[own] ||= []).push(d);
  }

  Object.entries(byOwner).forEach(([ownerId, group]) => {
    const baseAngle = appAngles[ownerId] ?? 0;
    const baseElev = appElevation[ownerId] ?? 0;
    const spread = Math.min(0.85, 0.2 + group.length * 0.08);
    group.forEach((d, idx) => {
      const offset = group.length === 1 ? 0 : ((idx / (group.length - 1)) - 0.5) * spread;
      const ang = baseAngle + offset;
      const radial = 13.5 + (idx % 3) * 2.1;
      if (layoutMode === 'protocol') {
        const proto = d.meta?.protocols?.[0] || 'tcp4';
        const py = proto.startsWith('udp') ? 5.2 : proto.endsWith('6') ? -4.8 : 0.4;
        pos[d.id] = [Math.cos(ang) * radial, py, Math.sin(ang) * radial];
      } else if (layoutMode === 'hierarchy') {
        pos[d.id] = [Math.cos(ang) * radial, 6.8 + ((idx % 2) - 0.5) * 2.2, Math.sin(ang) * radial];
      } else {
        const dy = baseElev + ((idx % 3) - 1) * 1.9;
        pos[d.id] = [Math.cos(ang) * radial, dy, Math.sin(ang) * radial];
      }
    });
  });

  return pos;
}

function SpatialCore({
  data,
  onSelect,
  selectedId,
  paused,
  showAllLabels,
  layoutMode,
}: {
  data: TopologyData;
  onSelect: (n: TopologyNode | null) => void;
  selectedId: string | null;
  paused: boolean;
  showAllLabels?: boolean;
  layoutMode: 'cluster' | 'hierarchy' | 'protocol';
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const theme = useAppStore((s) => s.theme);
  const isLight = theme === 'light';

  const positions = useMemo(() => computeClustered3D(data, layoutMode), [data, layoutMode]);

  const topAppIds = useMemo(() => {
    return new Set(
      [...data.nodes.filter((n) => n.type === 'application')]
        .sort((a, b) => (b.meta?.connections || 0) - (a.meta?.connections || 0))
        .slice(0, 4)
        .map((n) => n.id)
    );
  }, [data.nodes]);

  const activeSet = useMemo(() => {
    if (!selectedId) return null;
    const s = new Set<string>([selectedId]);
    for (const e of data.edges) {
      if (e.source === selectedId) s.add(e.target);
      if (e.target === selectedId) s.add(e.source);
    }
    return s;
  }, [selectedId, data.edges]);

  useFrame((_, delta) => {
    if (paused || !ringRef.current) return;
    ringRef.current.rotation.z += delta * 0.1;
  });

  const labelBg = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(8,14,22,0.88)';
  const labelText = isLight ? '#0b1726' : '#e6eef7';

  return (
    <>
      <gridHelper args={[44, 22, isLight ? '#cbd7e5' : '#182b3d', isLight ? '#e2eaf3' : '#0f1b28']} position={[0, -8.5, 0]} />

      <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]} position={[0, layoutMode === 'hierarchy' ? 0 : 0, 0]}>
        <torusGeometry args={[7.8, 0.025, 10, 120]} />
        <meshBasicMaterial color={isLight ? '#088296' : '#38dcf2'} transparent opacity={0.22} />
      </mesh>

      {/* Clean, low-clutter edges */}
      {data.edges.map((e) => {
        const a = positions[e.source];
        const b = positions[e.target];
        if (!a || !b) return null;
        const focusEdge = !activeSet || e.source === selectedId || e.target === selectedId;
        const mid: [number, number, number] = [
          (a[0] + b[0]) * 0.5,
          (a[1] + b[1]) * 0.5 + (e.type === 'owns' ? 0.6 : 1.15),
          (a[2] + b[2]) * 0.5,
        ];
        const col = activeSet && focusEdge
          ? (isLight ? '#088296' : '#38dcf2')
          : e.type === 'owns'
            ? (isLight ? '#6483a3' : '#3c5d7d')
            : (isLight ? '#4f79c4' : '#4f75b8');
        return (
          <QuadraticBezierLine
            key={e.id}
            start={a}
            end={b}
            mid={mid}
            color={col}
            transparent
            opacity={activeSet ? (focusEdge ? 0.85 : 0.04) : e.type === 'owns' ? 0.34 : 0.24}
            lineWidth={activeSet && focusEdge ? 2.0 : 1.0}
          />
        );
      })}

      {/* Nodes */}
      {data.nodes.map((n) => {
        const p = positions[n.id];
        if (!p) return null;
        const inFocus = !activeSet || activeSet.has(n.id);
        const isSel = selectedId === n.id;
        const isHov = hoveredId === n.id;
        const opacity = inFocus ? 1 : 0.12;

        // Calm label policy: never spam overlapping boxes
        const showLabel =
          showAllLabels ||
          isSel ||
          isHov ||
          n.type === 'host' ||
          (!selectedId && topAppIds.has(n.id)) ||
          (selectedId && inFocus && n.type !== 'destination');

        if (n.type === 'host') {
          return (
            <group key={n.id} position={p}>
              <mesh
                onClick={(ev) => { ev.stopPropagation(); onSelect(isSel ? null : n); }}
                onPointerOver={() => { setHoveredId(n.id); document.body.style.cursor = 'pointer'; }}
                onPointerOut={() => { setHoveredId(null); document.body.style.cursor = 'auto'; }}
              >
                <octahedronGeometry args={[1.45, 0]} />
                <meshStandardMaterial color={isLight ? '#088296' : '#38dcf2'} emissive={isLight ? '#088296' : '#38dcf2'} emissiveIntensity={0.45} metalness={0.45} roughness={0.28} transparent opacity={opacity} />
              </mesh>
              {showLabel && inFocus && (
                <Html zIndexRange={[10, 0]} distanceFactor={34} center style={{ pointerEvents: 'none', transform: 'translateY(-28px)' }}>
                  <div className="px-2 py-0.5 rounded-md font-mono-tech text-[10px] font-medium whitespace-nowrap border" style={{ background: labelBg, color: isLight ? '#088296' : '#38dcf2', borderColor: isLight ? 'rgba(8,130,150,0.35)' : 'rgba(56,220,242,0.4)' }}>
                    {n.label}
                  </div>
                </Html>
              )}
            </group>
          );
        }

        if (n.type === 'application') {
          const col = isSel ? '#42e8a3' : isLight ? '#245cd1' : '#5b8fff';
          const sc = Math.min(1.45, 0.85 + Math.log2((n.meta?.connections || 1) + 1) * 0.14) * (isHov ? 1.18 : 1);
          return (
            <group key={n.id} position={p}>
              <mesh
                scale={sc}
                onClick={(ev) => { ev.stopPropagation(); onSelect(isSel ? null : n); }}
                onPointerOver={() => { setHoveredId(n.id); document.body.style.cursor = 'pointer'; }}
                onPointerOut={() => { setHoveredId(null); document.body.style.cursor = 'auto'; }}
              >
                <cylinderGeometry args={[0.5, 0.5, 0.65, 6]} />
                <meshStandardMaterial color={col} emissive={col} emissiveIntensity={isSel || isHov ? 0.6 : 0.22} metalness={0.4} roughness={0.3} transparent opacity={opacity} />
              </mesh>
              {showLabel && (
                <Html zIndexRange={[10, 0]} distanceFactor={32} center style={{ pointerEvents: 'none', transform: 'translateY(-20px)' }}>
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
              scale={isSel ? 1.6 : isHov ? 1.45 : 1}
              onClick={(ev) => { ev.stopPropagation(); onSelect(isSel ? null : n); }}
              onPointerOver={() => { setHoveredId(n.id); document.body.style.cursor = 'pointer'; }}
              onPointerOut={() => { setHoveredId(null); document.body.style.cursor = 'auto'; }}
            >
              <sphereGeometry args={[0.32, 14, 14]} />
              <meshStandardMaterial color={col} emissive={col} emissiveIntensity={isSel || isHov ? 0.75 : 0.2} roughness={0.38} transparent opacity={opacity} />
            </mesh>
            {showLabel && (
              <Html zIndexRange={[10, 0]} distanceFactor={28} center style={{ pointerEvents: 'none', transform: 'translateY(-14px)' }}>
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

export function InlineUniverse3D({ data, height = '460px' }: { data: TopologyData; height?: string }) {
  const selectEntity = useAppStore((s) => s.selectEntity);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const theme = useAppStore((s) => s.theme);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const isLight = theme === 'light';

  return (
    <div style={{ width: '100%', height }}>
      <Canvas
        camera={{ position: [0, 10, 26], fov: 42 }}
        dpr={[1, 1.6]}
        onPointerMissed={() => setSelectedId(null)}
      >
        <color attach="background" args={[isLight ? '#f4f8fc' : '#070c14']} />
        <fog attach="fog" args={[isLight ? '#f4f8fc' : '#070c14', 28, 68]} />
        <ambientLight intensity={isLight ? 0.9 : 0.65} />
        <pointLight position={[16, 20, 14]} intensity={isLight ? 0.7 : 1.1} color="#ffffff" />
        <pointLight position={[-14, -8, -12]} intensity={0.6} color="#5b8fff" />
        <SpatialCore
          data={data}
          selectedId={selectedId}
          paused={reducedMotion}
          layoutMode="cluster"
          onSelect={(n) => {
            setSelectedId(n ? n.id : null);
            if (n) {
              selectEntity({
                type: n.type,
                id: n.meta?.application_id || n.meta?.ip || n.id,
                label: n.label,
                meta: { ...n.meta, classification: n.classification, risk: n.risk, provenance: data.provenance },
              });
            }
          }}
        />
        <OrbitControls
          enableDamping
          dampingFactor={0.07}
          minDistance={7}
          maxDistance={48}
          autoRotate={!selectedId && !reducedMotion}
          autoRotateSpeed={0.28}
        />
      </Canvas>
    </div>
  );
}
