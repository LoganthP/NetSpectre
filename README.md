# NetSpectre

**See Beyond Every Connection.**

NetSpectre is a local-first, real-time application network inspector, network intelligence, and cybersecurity investigation platform deployed at **http://localhost:8083**.

---

## Architecture

NetSpectre uses a **hybrid native + Docker architecture**:
- **Native Host Agent (`agent/`, Go, `CGO_ENABLED=0`)**: Runs directly on your authorized Windows (or Linux) host using standard user privileges. Collects real processes, stable start-time instance keys (defeating PID reuse), IPv4/IPv6 TCP connections, UDP endpoints, and deduplicated 64-bit network interface byte counters. Never requires privileged Docker containers or silent driver installs.
- **FastAPI Backend (`services/api/`)**: Authenticated telemetry ingestion (SHA-256 hashed agent tokens), WebSocket live event engine, polling lifecycle diffing, explainable security findings, behavioral fingerprinting, destination intelligence cache, Network Time Machine replay, Investigation Studio evidence cases, metadata-only PCAP/PCAPNG/JSON/CSV import, and optional Ollama AI Analyst.
- **PostgreSQL 16**: Persistent Docker volume on an internal-only bridge network (never exposed on host ports).
- **React + TypeScript + Vite SPA (`apps/web/`)**: Served by Nginx on `127.0.0.1:8083:80` featuring:
  - **2D Live Network Topology** (Sigma.js + Graphology + ForceAtlas2)
  - **3D Network Universe** (Three.js + React Three Fiber + Drei with WebGL fallback)
  - **Global Network Atlas** (MapLibre GL JS with honest unresolved IP handling)
  - **Bandwidth & Network Analytics** (Apache ECharts)
  - **Spectral Midnight** (dark) & **Spectral Daylight** (light) themes
  - **Command Palette** (`Ctrl+K`), contextual inspector drawer, and exports (CSV / JSON / HTML).

---

## Quick Start (Windows)

### 1. Start Docker Services (http://localhost:8083)
```powershell
.\scripts\setup.ps1
```
Or directly:
```powershell
docker compose up --build -d
```

### 2. Pair & Start the Native Host Agent
1. Open **http://localhost:8083/agents**
2. Click **Generate Pairing Code**
3. Run the printed command in PowerShell:
```powershell
.\scripts\start-agent.ps1 -EnrollCode <YOUR_CODE>
```
Subsequent runs reuse your securely stored local credentials (`%APPDATA%\NetSpectre\agent.json`):
```powershell
.\scripts\start-agent.ps1
```

### 3. Stop / Diagnostics
```powershell
.\scripts\diagnostics.ps1
.\scripts\stop.ps1
```

---

## Honest Measurement & Capability Matrix

| Capability | Windows (Standard User) | Linux | macOS |
|---|---|---|---|
| Process enumeration & attribution | **Available** (`Toolhelp32` + `QueryFullProcessImageNameW`) | Limited (`/proc/<pid>/fd`) | Unverified |
| TCP / UDP (IPv4 & IPv6) | **Available** (`iphlpapi.dll`) | Available (`/proc/net/*`) | Unverified |
| Lifecycle events | Limited (`polling-diff`) | Limited (`polling-diff`) | Unverified |
| Interface bandwidth | **Available** (`GetIfTable2`, NDIS shims deduplicated) | Available (`/proc/net/dev`) | Unverified |
| Per-app / per-connection bytes | **Requires Elevation** (ETW/Npcap not enabled) | Unsupported (eBPF) | Unverified |
| DNS query visibility | Unsupported (no DoH/TLS interception) | Unsupported | Unverified |
| Capture import | Optional (PCAP/PCAPNG/JSON/CSV metadata-only) | Optional | Optional |

NetSpectre never fabricates connections, bandwidth values, IP geolocation coordinates, or threat alerts in live mode.

---

## License
MIT (see local project docs: [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md), [PRIVACY.md](PRIVACY.md), [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)).
