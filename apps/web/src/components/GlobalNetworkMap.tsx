import React, { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Globe, Sparkles, AlertCircle } from 'lucide-react';
import { useAppStore } from '../stores/appStore';

function buildGraticule(): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (let lon = -180; lon <= 180; lon += 30) {
    const coords: [number, number][] = [];
    for (let lat = -75; lat <= 75; lat += 5) coords.push([lon, lat]);
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const coords: [number, number][] = [];
    for (let lon = -180; lon <= 180; lon += 5) coords.push([lon, lat]);
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
  }
  return { type: 'FeatureCollection', features };
}

function buildArcCoords(from: [number, number], to: [number, number], steps = 36): [number, number][] {
  const pts: [number, number][] = [];
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dist = Math.hypot(dx, dy);
  const arch = Math.min(28, dist * 0.24);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = from[0] + dx * t;
    const y = from[1] + dy * t + Math.sin(t * Math.PI) * arch;
    pts.push([x, Math.max(-78, Math.min(78, y))]);
  }
  return pts;
}

function buildLocalStyle(isLight: boolean): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      graticule: {
        type: 'geojson',
        data: buildGraticule(),
      },
      countries: {
        type: 'geojson',
        data: '/world-countries-110m.geojson',
      },
      'ns-arcs': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      },
    },
    layers: [
      {
        id: 'ocean-bg',
        type: 'background',
        paint: {
          'background-color': isLight ? '#e8f1f8' : '#08101a',
        },
      },
      {
        id: 'graticule-lines',
        type: 'line',
        source: 'graticule',
        paint: {
          'line-color': isLight ? '#c8daea' : '#132538',
          'line-width': 0.8,
          'line-opacity': isLight ? 0.75 : 0.7,
        },
      },
      {
        id: 'country-fill',
        type: 'fill',
        source: 'countries',
        paint: {
          'fill-color': isLight ? '#f9fcff' : '#122438',
          'fill-opacity': 1,
        },
      },
      {
        id: 'country-border',
        type: 'line',
        source: 'countries',
        paint: {
          'line-color': isLight ? '#9eb8d1' : '#264b6e',
          'line-width': 0.85,
          'line-opacity': 0.9,
        },
      },
      {
        id: 'ns-arcs-glow',
        type: 'line',
        source: 'ns-arcs',
        paint: {
          'line-color': ['coalesce', ['get', 'color'], ['case', ['==', ['get', 'active'], 1], '#42e8a3', '#39d8ed']],
          'line-width': ['coalesce', ['get', 'glowWidth'], 4.2],
          'line-opacity': ['coalesce', ['get', 'glowOpacity'], 0.24],
          'line-blur': 2.6,
        },
      },
      {
        id: 'ns-arcs-core',
        type: 'line',
        source: 'ns-arcs',
        paint: {
          'line-color': ['coalesce', ['get', 'color'], ['case', ['==', ['get', 'active'], 1], '#47e3a1', '#568cff']],
          'line-width': ['coalesce', ['get', 'coreWidth'], 1.5],
          'line-opacity': ['coalesce', ['get', 'coreOpacity'], 0.78],
        },
      },
      {
        id: 'ns-arcs-flow',
        type: 'line',
        source: 'ns-arcs',
        paint: {
          'line-color': '#ffffff',
          'line-width': ['coalesce', ['get', 'pulseWidth'], 1.2],
          'line-opacity': ['coalesce', ['get', 'pulseOpacity'], 0.45],
          'line-dasharray': [0.5, 4.5],
        },
      },
    ],
  };
}

export interface GlobalNetworkMapProps {
  pathsData?: any;
  height?: string;
  compact?: boolean;
  onEnrichBatch?: () => void;
  enriching?: boolean;
  enrichMessage?: string;
  selectedIp?: string | null;
  onSelectMarker?: (marker: any) => void;
}

export function GlobalNetworkMap({
  pathsData,
  height = '440px',
  compact = false,
  onEnrichBatch,
  enriching = false,
  enrichMessage = '',
  selectedIp = null,
  onSelectMarker,
}: GlobalNetworkMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const selectEntity = useAppStore((s) => s.selectEntity);
  const theme = useAppStore((s) => s.theme);
  const isLight = theme === 'light';
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState('');

  const markers: any[] = pathsData?.markers || [];
  const paths: any[] = pathsData?.paths || [];
  const host = pathsData?.host || null;
  const provider = pathsData?.provider || {};
  const isSynthetic = Boolean(pathsData?.synthetic_mode);
  const lastArcKeyRef = useRef<string>('');

  const arcKey = useMemo(
    () => `${selectedIp || ''}|` + paths.map((p: any) => `${p.dst_ip || p.ip}:${p.protocol || ''}:${p.packets || p.count || 1}:${p.active ? 1 : 0}`).join('|'),
    [paths, selectedIp]
  );

  const arcGeoJson = useMemo(() => {
    const maxW = Math.max(...paths.map((p: any) => Number(p.packets || p.weight || p.count || 1)), 1);
    return {
      type: 'FeatureCollection' as const,
      features: paths
        .filter((p: any) => Array.isArray(p.from) && Array.isArray(p.to))
        .map((p: any) => {
          const ip = p.dst_ip || p.ip || '';
          const proto = String(p.protocol || '').toUpperCase();
          const weight = Number(p.packets || p.weight || p.count || 1);
          const norm = Math.log2(weight + 1) / Math.log2(maxW + 1);
          const focused = !selectedIp || selectedIp === ip;
          const color = proto === 'TCP'
            ? '#39D8ED'
            : proto === 'UDP'
            ? '#A78BFA'
            : p.active
            ? '#47e3a1'
            : '#568cff';
          return {
            type: 'Feature' as const,
            properties: {
              ip,
              protocol: proto,
              active: p.active ? 1 : 0,
              color,
              coreWidth: focused ? 1.15 + norm * 2.1 : 0.9,
              glowWidth: focused ? 3.2 + norm * 4.5 : 1.8,
              coreOpacity: selectedIp ? (focused ? 0.96 : 0.14) : 0.72 + norm * 0.22,
              glowOpacity: selectedIp ? (focused ? 0.34 : 0.03) : 0.18 + norm * 0.16,
              pulseWidth: focused ? 1.2 + norm * 0.8 : 0.6,
              pulseOpacity: selectedIp ? (focused ? 0.65 : 0.02) : 0.42,
            },
            geometry: {
              type: 'LineString' as const,
              coordinates: buildArcCoords(p.from, p.to),
            },
          };
        }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arcKey]);

  useEffect(() => {
    if (!containerRef.current) return;
    setMapError('');
    setMapReady(false);
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildLocalStyle(isLight),
      center: [22, 22],
      zoom: compact ? 1.25 : 1.35,
      minZoom: 0.7,
      maxZoom: 8,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: !compact }), 'bottom-right');
    map.on('load', () => {
      lastArcKeyRef.current = '';
      setMapReady(true);
    });
    map.on('error', (e) => {
      if (e?.error?.message?.includes('world-countries')) {
        setMapError('Could not load bundled Natural Earth world map GeoJSON.');
      }
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [isLight, compact]);

  // Render glowing curved GeoJSON connection arcs ONCE per data change (zero styledata loop!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (lastArcKeyRef.current === arcKey) return;
    const src = map.getSource('ns-arcs') as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData(arcGeoJson as any);
      lastArcKeyRef.current = arcKey;
    }
  }, [arcGeoJson, arcKey, mapReady]);

  // Animate subtle directional pulse along arcs when paths exist
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || paths.length === 0) return;
    let raf = 0;
    let step = 0;
    const seq = [
      [0, 4, 3],
      [0.5, 4, 2.5],
      [1, 4, 2],
      [1.5, 4, 1.5],
      [2, 4, 1],
      [2.5, 4, 0.5],
      [3, 4, 0],
      [0, 0.5, 3, 3.5],
      [0, 1, 3, 3],
      [0, 1.5, 3, 2.5],
      [0, 2, 3, 2],
      [0, 2.5, 3, 1.5],
      [0, 3, 3, 1],
      [0, 3.5, 3, 0.5],
    ];
    let last = 0;
    const tick = (ts: number) => {
      if (ts - last > 95) {
        step = (step + 1) % seq.length;
        try {
          if (map.getLayer('ns-arcs-flow')) {
            map.setPaintProperty('ns-arcs-flow', 'line-dasharray', seq[step]);
          }
        } catch {
          // ignore during teardown
        }
        last = ts;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mapReady, paths.length]);

  // Render host origin & real/synthetic destination markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const domMarkers: maplibregl.Marker[] = [];

    if (host && typeof host.latitude === 'number' && typeof host.longitude === 'number') {
      const wrap = document.createElement('div');
      wrap.className = 'relative flex items-center justify-center';
      const ring = document.createElement('div');
      ring.className = host.synthetic
        ? 'absolute h-8 w-8 rounded-full bg-[#F4B860]/30 animate-ping'
        : 'absolute h-7 w-7 rounded-full bg-[#39d8ed]/25 animate-ping';
      const dot = document.createElement('div');
      dot.className = host.synthetic
        ? 'h-4 w-4 rounded-full bg-[#F4B860] border-2 border-[#060a10] shadow-lg'
        : 'h-3.5 w-3.5 rounded-full bg-[#39d8ed] border-2 border-[#060a10] shadow-lg';
      wrap.appendChild(ring);
      wrap.appendChild(dot);
      wrap.title = host.label || 'Configured Host Origin (approx.)';
      domMarkers.push(new maplibregl.Marker({ element: wrap }).setLngLat([host.longitude, host.latitude]).addTo(map));
    }

    markers.forEach((m) => {
      const el = document.createElement('div');
      const isAct = (m.active_connections || 0) > 0;
      const isSyn = Boolean(m.synthetic);
      const isSel = selectedIp === m.ip;
      const sz = Math.min(20, Math.max(9.5, 8.5 + Math.log2((m.total_observations || m.packets || 1) + 1) * 1.9));
      el.style.width = `${isSel ? sz + 4 : sz}px`;
      el.style.height = `${isSel ? sz + 4 : sz}px`;
      const hasUdp = Array.isArray(m.protocols) && m.protocols.includes('UDP') && !m.protocols.includes('TCP');
      el.style.backgroundColor = isSyn ? (hasUdp ? '#A78BFA' : '#39D8ED') : isAct ? '#47e3a1' : '#568cff';
      el.style.boxShadow = isSel
        ? '0 0 0 5px rgba(244,184,96,0.42), 0 0 18px rgba(57,216,237,0.9)'
        : isSyn
        ? hasUdp
          ? '0 0 0 4px rgba(167,139,250,0.28), 0 0 12px rgba(167,139,250,0.65)'
          : '0 0 0 4px rgba(57,216,237,0.28), 0 0 12px rgba(57,216,237,0.65)'
        : isAct
        ? '0 0 0 4px rgba(71,227,161,0.28), 0 0 12px rgba(71,227,161,0.7)'
        : '0 0 0 3px rgba(86,140,255,0.24)';
      el.className = 'rounded-full border-2 border-[#060a10] cursor-pointer transition-transform hover:scale-125';
      el.title = `${isSyn ? '[SYNTHETIC] ' : ''}${m.ip}${m.city ? ` · ${m.city}` : ''}${m.country_name ? `, ${m.country_name}` : m.country_code ? `, ${m.country_code}` : ''}${m.organization ? ` (${m.organization})` : ''}`;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (onSelectMarker) {
          onSelectMarker(m);
        } else {
          selectEntity({
            type: 'destination',
            id: m.ip,
            label: m.ip,
            meta: { ...m, classification: isSyn ? 'documentation' : 'public', provenance: isSyn ? 'imported' : 'live' },
          });
        }
      });
      domMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([m.longitude, m.latitude]).addTo(map));
    });

    return () => domMarkers.forEach((mk) => mk.remove());
  }, [markers, host, selectEntity, onSelectMarker, selectedIp]);

  const geolocated = provider.geolocated_count ?? markers.length;
  const unresolved = provider.unresolved_public_count ?? 0;
  const activeProv = provider.active_provider || 'disabled';

  return (
    <div className="relative w-full overflow-hidden rounded-xl" style={{ height }}>
      {mapError ? (
        <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-[var(--text-secondary)] bg-[var(--bg-elevated)]">
          <AlertCircle className="h-6 w-6 text-[var(--accent-amber)] mb-2" />
          <div className="font-semibold text-[var(--text-primary)]">{mapError}</div>
        </div>
      ) : (
        <div ref={containerRef} className="w-full h-full" />
      )}

      {/* Compact status pill */}
      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-full ns-glass border border-[var(--border-subtle)] font-mono-tech text-[10px] text-[var(--text-primary)]">
        <Globe className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
        {isSynthetic ? (
          <>
            <span className="px-1.5 py-0.5 rounded bg-[var(--accent-amber)]/20 text-[var(--accent-amber)] font-semibold">SYNTHETIC TEST DATA</span>
            <span className="text-[var(--accent-cyan)]">{markers.length} fixture dests</span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="text-[#A78BFA]">{paths.length} arcs</span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#39D8ED]" />TCP</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#A78BFA]" />UDP</span>
          </>
        ) : (
          <>
            <span className="text-[var(--accent-green)]">{geolocated} geolocated</span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-cyan)]">{paths.length} paths</span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-secondary)]">{unresolved} unresolved</span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className={activeProv === 'disabled' ? 'text-[var(--accent-amber)]' : 'text-[var(--accent-green)]'}>
              {activeProv}
            </span>
          </>
        )}
      </div>

      {/* Optional batch enrich CTA */}
      {onEnrichBatch && provider.enrichment_available && unresolved > 0 && (
        <button
          type="button"
          onClick={onEnrichBatch}
          disabled={enriching}
          className={`absolute top-3 ${compact ? 'right-24' : 'right-3'} flex items-center gap-1.5 px-3 py-1.5 rounded-full ns-glass border border-[var(--accent-cyan)]/45 text-[var(--accent-cyan)] text-[10.5px] font-medium hover:bg-[var(--accent-cyan)]/15 disabled:opacity-60`}
        >
          <Sparkles className={`h-3 w-3 ${enriching ? 'animate-spin' : ''}`} />
          {enriching ? 'Enriching…' : 'Enrich More'}
        </button>
      )}

      {/* Compact diagnostic / attribution footer */}
      <div className="absolute bottom-2.5 left-3 flex flex-wrap items-center gap-2">
        {enrichMessage ? (
          <div className="px-2.5 py-1 rounded-lg ns-glass border border-[var(--border-subtle)] text-[10px] text-[var(--text-primary)]">
            {enrichMessage}
          </div>
        ) : geolocated === 0 && (pathsData?.documentation_count ?? 0) > 0 && unresolved === 0 ? (
          <div className="px-2.5 py-1 rounded-lg ns-glass border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)]">
            No eligible public IPs in this capture · RFC 5737/3849 documentation ranges are never plotted.
          </div>
        ) : geolocated === 0 && !provider.enrichment_available ? (
          <div className="px-2.5 py-1 rounded-lg ns-glass border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)]">
            Geolocation offline. Enable <code className="font-mono-tech text-[var(--accent-cyan)]">NETSPECTRE_ENABLE_EXTERNAL_INTEL=true</code> or mount GeoLite2 <code className="font-mono-tech">.mmdb</code>.
          </div>
        ) : (
          <div className="px-2.5 py-1 rounded-lg ns-glass border border-[var(--border-subtle)] text-[9.5px] font-mono-tech text-[var(--text-muted)]">
            Natural Earth 110m · Logical paths (approx. IP city/ISP)
          </div>
        )}
      </div>
    </div>
  );
}
