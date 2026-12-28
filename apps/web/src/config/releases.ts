export interface ReleaseEntry {
  version: string;
  codename: string;
  date: string;
  badge: 'LATEST' | 'MAJOR' | 'INITIAL';
  summary: string;
  highlights: string[];
  improvements: string[];
}

export const CURRENT_VERSION = __NETSPECTRE_VERSION__ || '2.1.0';
export const BUILD_ID = __NETSPECTRE_BUILD_ID__ || 'local';
export const BUILD_TIME = __NETSPECTRE_BUILD_TIME__ || '';

export const RELEASES: ReleaseEntry[] = [
  {
    version: '2.1.0',
    codename: 'Observatory Atlas & Policies',
    date: '2026-12-28',
    badge: 'LATEST',
    summary:
      'Instant bundled world map with live curved connection paths, genuine 3D Network Universe default on /network, 5-stage Investigation Studio, expanded behavioral fingerprints, observation-only policy engine, and Render cloud deployment support.',
    highlights: [
      'Instant Natural Earth 110m map with glowing curved arcs across 70+ real geolocated public destinations via ipwho.is / optional local MMDB.',
      'True X/Y/Z 3D Network Universe default on /network with active-only pulses, camera focus flight, scope/protocol filters, and cluster isolation.',
      '5-stage guided Investigation Studio with evidence-based next steps, Auto-Layout, and exportable Markdown reports.',
      'Observation-only Monitoring Policies engine with suppression windows, historical dry-run testing, and starter templates.',
      'Render-ready multi-stage Dockerfile, render.yaml Blueprint, /ready probe, and authenticated outbound agent WebSocket gateway.',
    ],
    improvements: [
      'Strictly separated Baseline Learning Progress from Anomaly Confidence in Application Fingerprints.',
      'Added 24h activity strip, protocol/port bar charts, destination churn, and evidence-grounded insights.',
      'Fixed MapLibre styledata loop on Overview and restricted StartupSplash to first session boot.',
      'Moved landing page link to the top-left brand logo and decluttered the More dropdown.',
    ],
  },
  {
    version: '2.0.0',
    codename: 'Spectral Observatory Overhaul',
    date: '2026-12-28',
    badge: 'MAJOR',
    summary:
      'Complete UX restructuring into 5 primary workspaces, automatic Ollama contextual analysis, PostgreSQL auto-populated investigation cases, and Network Time Machine analytical visualizations.',
    highlights: [
      'Streamlined global navigation to 5 primary destinations (Overview, Network, Applications, Intelligence, Analytics) plus a single grouped More menu.',
      'Auto-triggered Ollama contextual analysis via /api/v1/ai/entity-context with 3-tier routing (~20ms instant DB lookups + streamed CPU/GPU inference).',
      'Auto-populated multi-node investigation creation via POST /api/v1/investigations/from-entity.',
      'Upgraded Network Time Machine with compact 5-metric ribbon and rolling ECharts throughput, top apps, and socket state views.',
    ],
    improvements: [
      'Renamed PID 0 residual sockets accurately to Kernel TIME_WAIT (Unattributed).',
      'Embedded verifiable build identity (version, build ID, timestamp) inside Settings → Diagnostics.',
      'Fixed /api/v1/replay/snapshots to return the most recent snapshots chronologically with explicit loading states.',
    ],
  },
  {
    version: '1.0.0',
    codename: 'Initial Foundation',
    date: '2026-12-28',
    badge: 'INITIAL',
    summary:
      'Core hybrid architecture: native Go host monitoring agent, FastAPI + SQLAlchemy 2.0 + PostgreSQL 16 backend, and React + Vite + Tailwind v4 observatory UI.',
    highlights: [
      'Native Windows Win32 IP Helper API collector (TCP/UDP IPv4 & IPv6 tables, NDIS shim-deduplicated GetIfTable2 counters, start-time PID reuse keys) and Linux /proc collector.',
      'SHA-256 hashed agent tokens, WebSocket live event channel, metadata-only PCAP/PCAPNG/JSON/CSV import.',
      'Sigma.js/Graphology 2D topology, Three.js/R3F 3D graph foundation, ECharts analytics, and Docker Compose stack on port 8083.',
    ],
    improvements: [
      'Established non-negotiable provenance rules (live, historical, imported, unavailable, requires_elevation, unsupported).',
    ],
  },
];
