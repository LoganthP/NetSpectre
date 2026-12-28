import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, QuadraticBezierLine, Stars } from '@react-three/drei';
import * as THREE from 'three';

type DemoNode = {
  id: string;
  label: string;
  role: 'host' | 'app' | 'dest' | 'finding';
  detail: string;
  pos: [number, number, number];
  color: string;
  targetRoute: string;
};

type DemoEdge = {
  id: string;
  from: [number, number, number];
  to: [number, number, number];
  fromId: string;
  toId: string;
  color: string;
};

function detectWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

function buildDemoGraph(): { nodes: DemoNode[]; edges: DemoEdge[] } {
  const host: DemoNode = {
    id: 'host',
    label: 'Demo Workstation',
    role: 'host',
    detail: 'Illustrative host core · Win32/Linux agent',
    pos: [0, 0, 0],
    color: '#39D8ED',
    targetRoute: '/agents',
  };

  const appSpecs = [
    { name: 'Browser Engine', detail: 'HTTPS/QUIC outbound cluster (demo)', color: '#568CFF', route: '/applications' },
    { name: 'Cloud Tunnel', detail: 'Persistent TLS endpoint (demo)', color: '#568CFF', route: '/network' },
    { name: 'Sync Service', detail: 'Scheduled background egress (demo)', color: '#568CFF', route: '/fingerprints' },
    { name: 'Code Runtime', detail: 'Dev loopback + package APIs (demo)', color: '#568CFF', route: '/applications' },
    { name: 'Local DB', detail: 'Loopback socket listener (demo)', color: '#8B5CF6', route: '/connections' },
    { name: 'Telemetry Agent', detail: 'Authenticated control stream (demo)', color: '#47E3A1', route: '/agents' },
    { name: 'Container Proxy', detail: 'Bridge & NAT sockets (demo)', color: '#568CFF', route: '/network' },
  ];

  const nodes: DemoNode[] = [host];
  const edges: DemoEdge[] = [];

  appSpecs.forEach((spec, i) => {
    const angle = (i / appSpecs.length) * Math.PI * 2 + 0.25;
    const r = 4.6 + (i % 2) * 0.7;
    const y = Math.sin(i * 1.65) * 1.55;
    const pos: [number, number, number] = [Math.cos(angle) * r, y, Math.sin(angle) * r];
    const id = `app-${i}`;
    nodes.push({ id, label: spec.name, role: 'app', detail: spec.detail, pos, color: spec.color, targetRoute: spec.route });
    edges.push({ id: `e-h-${id}`, from: host.pos, to: pos, fromId: host.id, toId: id, color: '#39D8ED' });

    const destCount = i % 3 === 0 ? 3 : 2;
    for (let j = 0; j < destCount; j++) {
      const da = angle + (j - (destCount - 1) / 2) * 0.36;
      const dr = 8.4 + ((i + j) % 3) * 1.15;
      const dy = y + Math.cos((i + j) * 2.1) * 1.45;
      const isFinding = i === 1 && j === 1;
      const dPos: [number, number, number] = [Math.cos(da) * dr, dy, Math.sin(da) * dr];
      const dId = `dest-${i}-${j}`;
      nodes.push({
        id: dId,
        label: isFinding ? 'Unusual Port Signal' : `Public Edge ${i + 1}.${j + 1}`,
        role: isFinding ? 'finding' : 'dest',
        detail: isFinding ? 'Observation-only finding (demo)' : 'Geolocated endpoint (illustrative)',
        pos: dPos,
        color: isFinding ? '#F4B860' : j === 0 ? '#47E3A1' : '#39D8ED',
        targetRoute: isFinding ? '/intelligence' : '/atlas',
      });
      edges.push({ id: `e-${id}-${dId}`, from: pos, to: dPos, fromId: id, toId: dId, color: isFinding ? '#F4B860' : '#47E3A1' });
    }
  });

  return { nodes, edges };
}

function ParallaxRig({ reducedMotion }: { reducedMotion: boolean }) {
  const { camera, pointer } = useThree();
  const base = useMemo(() => new THREE.Vector3(0, 5.2, 16.2), []);
  useFrame(() => {
    if (reducedMotion) return;
    const tx = base.x + pointer.x * 2.4;
    const ty = base.y + pointer.y * 1.3;
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, tx, 0.045);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, ty, 0.045);
    camera.lookAt(0, 0, 0);
  });
  return null;
}

function DemoUniverse({
  onNavigate,
  reducedMotion,
}: {
  onNavigate: (route: string) => void;
  reducedMotion: boolean;
}) {
  const grp = useRef<THREE.Group>(null);
  const ringA = useRef<THREE.Mesh>(null);
  const ringB = useRef<THREE.Mesh>(null);
  const pulseRefs = useRef<(THREE.Mesh | null)[]>([]);
  const [hovered, setHovered] = useState<string | null>(null);
  const { nodes, edges } = useMemo(() => buildDemoGraph(), []);

  const linkedSet = useMemo(() => {
    if (!hovered) return null;
    const s = new Set<string>([hovered]);
    edges.forEach((e) => {
      if (e.fromId === hovered) s.add(e.toId);
      if (e.toId === hovered) s.add(e.fromId);
    });
    return s;
  }, [hovered, edges]);

  useFrame(({ clock }, delta) => {
    if (reducedMotion) return;
    if (grp.current && !hovered) grp.current.rotation.y += delta * 0.095;
    if (ringA.current) ringA.current.rotation.z += delta * 0.28;
    if (ringB.current) ringB.current.rotation.x += delta * 0.16;

    const tBase = clock.getElapsedTime();
    edges.forEach((e, i) => {
      const m = pulseRefs.current[i];
      if (!m) return;
      const t = (tBase * (0.28 + (i % 5) * 0.04) + i * 0.17) % 1;
      const mx = (e.from[0] + e.to[0]) * 0.5;
      const my = (e.from[1] + e.to[1]) * 0.5 + 1.25;
      const mz = (e.from[2] + e.to[2]) * 0.5;
      const inv = 1 - t;
      m.position.set(
        inv * inv * e.from[0] + 2 * inv * t * mx + t * t * e.to[0],
        inv * inv * e.from[1] + 2 * inv * t * my + t * t * e.to[1],
        inv * inv * e.from[2] + 2 * inv * t * mz + t * t * e.to[2]
      );
    });
  });

  return (
    <>
      <ParallaxRig reducedMotion={reducedMotion} />
      <group ref={grp}>
        {/* Observatory plane & subtle orbital rings */}
        <gridHelper args={[30, 18, '#173650', '#0a1929']} position={[0, -4.8, 0]} />
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[4.9, 0.02, 10, 128]} />
          <meshBasicMaterial color="#39D8ED" transparent opacity={0.18} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[9.0, 0.018, 10, 160]} />
          <meshBasicMaterial color="#568CFF" transparent opacity={0.13} />
        </mesh>

        {/* Central host dual rings */}
        <mesh ref={ringA} rotation={[Math.PI / 2.3, 0.25, 0]}>
          <torusGeometry args={[1.75, 0.032, 12, 72]} />
          <meshBasicMaterial color="#39D8ED" transparent opacity={0.55} />
        </mesh>
        <mesh ref={ringB} rotation={[Math.PI / 4, -0.5, 0]}>
          <torusGeometry args={[2.15, 0.018, 10, 72]} />
          <meshBasicMaterial color="#47E3A1" transparent opacity={0.32} />
        </mesh>

        {/* Communication paths */}
        {edges.map((e) => {
          const isLit = !linkedSet || e.fromId === hovered || e.toId === hovered;
          const mid: [number, number, number] = [
            (e.from[0] + e.to[0]) * 0.5,
            (e.from[1] + e.to[1]) * 0.5 + 1.25,
            (e.from[2] + e.to[2]) * 0.5,
          ];
          return (
            <QuadraticBezierLine
              key={e.id}
              start={e.from}
              end={e.to}
              mid={mid}
              color={isLit ? e.color : '#22384f'}
              transparent
              opacity={linkedSet ? (isLit ? 0.85 : 0.08) : 0.38}
              lineWidth={linkedSet && isLit ? 2.0 : 1.05}
            />
          );
        })}

        {/* Live traveling telemetry pulses */}
        {!reducedMotion &&
          edges.map((e, i) => (
            <mesh key={`p-${e.id}`} ref={(el) => { pulseRefs.current[i] = el; }}>
              <sphereGeometry args={[0.09, 8, 8]} />
              <meshBasicMaterial color={e.color} transparent opacity={!linkedSet || e.fromId === hovered || e.toId === hovered ? 0.92 : 0.12} />
            </mesh>
          ))}

        {/* Interactive nodes */}
        {nodes.map((n) => {
          const isDim = linkedSet && !linkedSet.has(n.id);
          const isHov = hovered === n.id;
          return (
            <group key={n.id} position={n.pos}>
              <mesh
                scale={isHov ? 1.28 : 1}
                onPointerOver={(ev) => {
                  ev.stopPropagation();
                  setHovered(n.id);
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  setHovered(null);
                  document.body.style.cursor = 'auto';
                }}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onNavigate(n.targetRoute);
                }}
              >
                {n.role === 'host' ? (
                  <octahedronGeometry args={[1.15, 0]} />
                ) : n.role === 'app' ? (
                  <cylinderGeometry args={[0.42, 0.42, 0.56, 6]} />
                ) : n.role === 'finding' ? (
                  <octahedronGeometry args={[0.36, 0]} />
                ) : (
                  <sphereGeometry args={[0.24, 14, 14]} />
                )}
                <meshStandardMaterial
                  color={n.color}
                  emissive={n.color}
                  emissiveIntensity={isHov ? 1.05 : n.role === 'host' ? 0.72 : 0.45}
                  metalness={0.45}
                  roughness={0.22}
                  transparent
                  opacity={isDim ? 0.18 : 1}
                />
              </mesh>
              {isHov && (
                <Html zIndexRange={[20, 0]} distanceFactor={22} center style={{ pointerEvents: 'none', transform: 'translateY(-30px)' }}>
                  <div className="px-3 py-1.5 rounded-lg bg-[#08121f]/95 border border-[#39D8ED]/50 shadow-2xl whitespace-nowrap backdrop-blur-md">
                    <div className="font-display text-[11px] font-semibold text-white">{n.label}</div>
                    <div className="font-mono-tech text-[9.5px] text-[#39D8ED]">{n.detail}</div>
                  </div>
                </Html>
              )}
            </group>
          );
        })}
      </group>
    </>
  );
}

export function HeroUniverseCanvas({ onNavigate }: { onNavigate: (route: string) => void }) {
  const [webgl, setWebgl] = useState(true);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    setWebgl(detectWebGL());
    setReduced(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  }, []);

  if (!webgl) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[radial-gradient(circle_at_center,rgba(57,216,237,0.16),transparent_65%)]">
        <svg viewBox="0 0 420 300" className="w-full max-w-md opacity-90" aria-label="Illustrative network topology fallback">
          <circle cx="210" cy="150" r="95" fill="none" stroke="#39D8ED" strokeOpacity="0.22" strokeDasharray="4 6" />
          <circle cx="210" cy="150" r="52" fill="none" stroke="#568CFF" strokeOpacity="0.28" />
          {[[115, 95], [305, 90], [95, 200], [320, 210], [210, 52]].map(([x, y], i) => (
            <g key={i}>
              <line x1="210" y1="150" x2={x} y2={y} stroke="#39D8ED" strokeOpacity="0.45" strokeWidth="1.4" />
              <circle cx={x} cy={y} r="7" fill="#568CFF" />
            </g>
          ))}
          <polygon points="210,126 232,150 210,174 188,150" fill="#39D8ED" />
        </svg>
      </div>
    );
  }

  return (
    <div className="w-full h-full">
      <Canvas camera={{ position: [0, 5.2, 16.2], fov: 42 }} dpr={[1, 1.6]}>
        <color attach="background" args={['#040810']} />
        <fog attach="fog" args={['#040810', 18, 42]} />
        <ambientLight intensity={0.62} />
        <pointLight position={[12, 14, 12]} intensity={1.45} color="#39D8ED" />
        <pointLight position={[-12, -8, -10]} intensity={0.9} color="#8B5CF6" />
        <Stars radius={48} depth={26} count={reduced ? 400 : 1200} factor={2.2} fade speed={reduced ? 0 : 0.35} />
        <DemoUniverse onNavigate={onNavigate} reducedMotion={reduced} />
      </Canvas>
    </div>
  );
}
