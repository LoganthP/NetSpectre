# NetSpectre — Render-Native Cloud Architecture Report

## Status & Deployment
- **Local verified URL:** http://localhost:8083/cloud *(and `/agents` backward-compatible alias)*
- **Verified Web Bundle:** `assets/index-BoLQI8wt.js` (`299.8 KB` / `81.9 KB` gzip) · `assets/index-BHSns-Ty.css`
- **Production Blueprint:** [render.yaml](file:///c:/Users/logan/Downloads/NetSpectre/render.yaml) targeting `https://netspectre.onrender.com`
- **Automated Tests (`pytest -v`):** **3/3 PASSED** in `1.51s`
- **Browser Errors (Playwright):** **0 console errors · 0 page errors · 0 HTTP errors**
- **Note on previous Cloudflare quick tunnel:** `gateway-mic-amino-sheriff.trycloudflare.com` returned HTTP `530` (expired quick tunnel session). Deploy directly to Render using `render.yaml` for the permanent cloud URL.

---

## Key Changes Implemented

### 1. Eliminated Mandatory Windows Agent Dependency (UI & Navigation)
- Replaced the legacy pairing workflow in [AgentsPage.tsx](file:///c:/Users/logan/Downloads/NetSpectre/apps/web/src/features/AgentsPage.tsx) with the **Cloud Infrastructure Monitor**.
- Removed all `Generate Pairing Code`, `Enroll Windows Host`, `Start Native Agent`, and `start-agent.ps1` instructions.
- Renamed nav item in [TopNav.tsx](file:///c:/Users/logan/Downloads/NetSpectre/apps/web/src/components/TopNav.tsx) to **Cloud Monitor** and added `/cloud` route alias in [App.tsx](file:///c:/Users/logan/Downloads/NetSpectre/apps/web/src/App.tsx) (keeping `/agents` working for zero broken links).

### 2. Cloud-Native Monitoring Engine & Background Worker
- **New ORM models** ([models/\_\_init\_\_.py](file:///c:/Users/logan/Downloads/NetSpectre/services/api/app/models/__init__.py)):
  - `CloudMonitorTarget` (explicitly configured, authorized HTTP/HTTPS, DNS, and TCP targets)
  - `CloudProbeResult` (persisted measured latency, status code, resolved IP, and errors)
  - `CloudWorkerHeartbeat` (tracks `render_worker` or `embedded_scheduler` health)
- **Monitoring service** ([cloud_monitor.py](file:///c:/Users/logan/Downloads/NetSpectre/services/api/app/services/cloud_monitor.py)):
  - Real `httpx` HTTP/HTTPS, `socket.getaddrinfo` DNS, and `socket.create_connection` TCP handshake probes with SSRF guard blocking loopback/private/metadata hosts.
  - Auto-seeds 4 authorized baseline targets when empty (`Cloudflare Trace`, `Google Public DNS`, `Cloudflare DNS TCP 53`, `GitHub API Zen`).
  - Exposes live measured status for `NetSpectre Web & API` (with Linux `/proc/self/statm` RSS memory when available), `PostgreSQL Database` (`SELECT 1` latency), `Cloud Monitor Worker`, `Live WebSocket Broker`, and `AI Inference Provider`.
  - Publishes transparent **Render Cloud Capability Matrix** clearly distinguishing what works on Render vs what requires an OS-level host agent.
- **Standalone Render Background Worker** ([worker.py](file:///c:/Users/logan/Downloads/NetSpectre/services/api/app/worker.py)):
  - Entrypoint `python -m app.worker` with graceful `SIGTERM`/`SIGINT` shutdown, DB retry, and continuous interval probing.
- **Embedded async scheduler** ([main.py](file:///c:/Users/logan/Downloads/NetSpectre/services/api/app/main.py)):
  - Runs automatically inside `run_in_threadpool` every `30s` when `NETSPECTRE_EMBEDDED_WORKER=true` so **Render Free tier** runs continuous cloud monitoring out-of-the-box with zero Windows setup.
- **Additive REST API** ([routes.py](file:///c:/Users/logan/Downloads/NetSpectre/services/api/app/api/routes.py)):
  - `GET /api/v1/cloud/overview`
  - `GET /api/v1/cloud/targets` · `POST /api/v1/cloud/targets`
  - `PATCH /api/v1/cloud/targets/{id}` · `DELETE /api/v1/cloud/targets/{id}`
  - `POST /api/v1/cloud/targets/{id}/probe` · `POST /api/v1/cloud/probe-all`
  - `GET /api/v1/cloud/probes`
  - All 69 existing API routes preserved unchanged.

### 3. Updated Render Blueprint ([render.yaml](file:///c:/Users/logan/Downloads/NetSpectre/render.yaml))
- Sets `NETSPECTRE_CLOUD_MODE=true` and `NETSPECTRE_EMBEDDED_WORKER=true` on the `netspectre` Free web service (`healthCheckPath: /ready`, dynamic `$PORT`, Render PostgreSQL 16).
- Documents the optional paid **Render Background Worker** (`netspectre-worker` running `python -m app.worker` — uncomment and set `NETSPECTRE_EMBEDDED_WORKER=false` when upgrading from Free tier).

---

## Live Verification Results
- `GET /api/v1/cloud/overview`: `architecture: "render_cloud_native"`, `worker_status: "online"`, `worker_mode: "embedded_scheduler"`, `db: online (1.3 ms)`, `process_rss_mb: 76.6 MB`, `ai: unavailable` (honestly reflects unconfigured Ollama).
- Live CRUD + Probe test: created `Smoke DNS` (`example.com`, `dns`) → probed **`up` in `15.3 ms`** (`104.20.23.154`) → patched `enabled=false` → deleted cleanly.
- Default targets probed honestly from Docker bridge: `Google Public DNS (DNS)` **`up` (20.4 ms)**, `GitHub API Zen (HTTPS)` **`up` (431.2 ms)**, `Cloudflare DNS (TCP 53)` / `Cloudflare Trace (HTTPS)` **`down`** (real network timeout from local container — never faked as `up`).
- Screenshot: [01-cloud-monitor.png](file:///c:/Users/logan/Downloads/NetSpectre/artifacts/cloud-monitor/01-cloud-monitor.png)

## Transparent Render Cloud Limitations
- **Host OS process & socket enumeration** and **per-application kernel byte counters** are NOT exposed by Render's container runtime and are explicitly labeled `unavailable` in the Cloud Capability Matrix.
- **Render Free tier** spins down web services after inactivity and does not include dedicated background workers; the embedded scheduler runs whenever the web service is awake. For 24/7 uninterrupted probing, upgrade to a paid Render Web + Starter Worker (`python -m app.worker`).
- **Live local Ollama** is unreachable from Render unless replaced with a hosted inference endpoint configured via `NETSPECTRE_OLLAMA_URL` (instant PostgreSQL queries remain available regardless).
