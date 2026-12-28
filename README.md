<div align="center">

<img src="assets/banner.svg" alt="NetSpectre. See beyond every connection." width="100%"/>

<a href="#-quick-start">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=21&pause=1000&color=39D8ED&center=true&vCenter=true&width=820&lines=See+which+app+opened+which+connection.;Fly+through+your+network+in+3D.;Replay+what+your+PC+was+doing+earlier.;Open+a+PCAP+without+storing+its+payloads.;Everything+stays+on+your+own+machine." alt="See which app opened which connection, explore in 3D, replay the past, open captures"/>
</a>

<br/>

<img src="https://img.shields.io/badge/Go-1.23-00ADD8?style=for-the-badge&logo=go&logoColor=white" alt="Go 1.23"/>
<img src="https://img.shields.io/badge/Python-3.11-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.11"/>
<img src="https://img.shields.io/badge/FastAPI-0.115-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI 0.115"/>
<img src="https://img.shields.io/badge/SQLAlchemy-2-D71F00?style=for-the-badge&logo=sqlalchemy&logoColor=white" alt="SQLAlchemy 2"/>
<img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL 16"/>
<br/>
<img src="https://img.shields.io/badge/React-18-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 18"/>
<img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5"/>
<img src="https://img.shields.io/badge/Vite-6-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 6"/>
<img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4"/>
<img src="https://img.shields.io/badge/TanStack_Query-5-FF4154?style=for-the-badge&logo=reactquery&logoColor=white" alt="TanStack Query 5"/>
<br/>
<img src="https://img.shields.io/badge/Three.js-0.170-000000?style=for-the-badge&logo=threedotjs&logoColor=white" alt="Three.js 0.170"/>
<img src="https://img.shields.io/badge/Sigma.js-3-1B3A5C?style=for-the-badge" alt="Sigma.js 3"/>
<img src="https://img.shields.io/badge/MapLibre_GL-4-396CB2?style=for-the-badge&logo=maplibre&logoColor=white" alt="MapLibre GL 4"/>
<img src="https://img.shields.io/badge/Apache_ECharts-5-AA344D?style=for-the-badge&logo=apacheecharts&logoColor=white" alt="Apache ECharts 5"/>
<br/>
<img src="https://img.shields.io/badge/Docker_Compose-v2-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Compose v2"/>
<img src="https://img.shields.io/badge/Nginx-1.27-009639?style=for-the-badge&logo=nginx&logoColor=white" alt="Nginx 1.27"/>
<img src="https://img.shields.io/badge/Ollama-optional-1B1F27?style=for-the-badge&logo=ollama&logoColor=white" alt="Ollama, optional"/>
<img src="https://img.shields.io/badge/GitHub_Actions-CI-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" alt="GitHub Actions"/>

<br/><br/>

[**⚡ Quick start**](#-quick-start) &nbsp;·&nbsp;
[**✨ Features**](#-features) &nbsp;·&nbsp;
[**🧱 Architecture**](#-architecture) &nbsp;·&nbsp;
[**🧰 Tech stack**](#-tech-stack) &nbsp;·&nbsp;
[**🔧 Configuration**](#-configuration) &nbsp;·&nbsp;
[**🔌 API**](#-api) &nbsp;·&nbsp;
[**🔐 Privacy**](#-privacy-and-security) &nbsp;·&nbsp;
[**🩹 Troubleshooting**](#-troubleshooting)

</div>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🧭 About

<img src="assets/netspectre-mark.svg" align="right" width="112" alt="NetSpectre logo"/>

**NetSpectre** shows you what your computer is connected to, and which application opened each connection. A small agent reads the operating system's own socket tables every 2.5 seconds. The web app turns those readings into a live map, a 3D network, behaviour profiles, findings you can investigate, and a history you can replay.

It is an observatory, not a firewall: it watches and explains, and never blocks traffic. When something can't be measured, such as bytes per application without administrator rights, it says **unavailable** instead of guessing.

The agent, API, database and web app all run on your own machine at **http://localhost:8083**. There is no cloud account.

<br clear="right"/>

<div align="center">
  <img src="apps/web/public/showcase/overview.png" alt="The Overview page: live counters, a world map with connection paths, recent activity and throughput" width="92%"/>
  <br/><br/>
  <img src="assets/pipeline.svg" alt="Read socket tables, attribute to a process, send, compare with the last sample, explain, replay" width="100%"/>
</div>

<img src="assets/divider.svg" width="100%" alt=""/>

## ✨ Features

<table>
<tr>
<td width="33%" valign="top">

### 📡 Live overview
Active apps, connections, download and upload rates, public destinations and open findings, updated over a WebSocket.

</td>
<td width="33%" valign="top">

### 🌌 3D Network Universe
Your host in the centre, apps around it, destinations beyond. Search, filter by scope or protocol, and focus on one node.

</td>
<td width="33%" valign="top">

### 🕸 2D topology
The same network as a flat graph, laid out with ForceAtlas2. Easier to read when there are many nodes.

</td>
</tr>
<tr>
<td valign="top">

### 🌍 Network Atlas
Public destinations on a world map that ships with the app. An address without a known location is listed, never placed on a made-up spot.

</td>
<td valign="top">

### 🧬 Fingerprints
How each app normally behaves: protocols, ports, destinations and active hours. Learning progress and anomaly confidence are separate scores.

</td>
<td valign="top">

### ⏪ Time Machine
Step through recorded snapshots or play them at 0.5x to 4x. **Story Mode** tells a session as six short chapters.

</td>
</tr>
<tr>
<td valign="top">

### 🚨 Findings and policies
Each finding shows its rule, evidence, next steps and limits. Policies only observe, and you can test one against history first.

</td>
<td valign="top">

### 🔎 Investigation Studio
Build a case in five stages, from objective to report. Start one from an app or destination and its evidence is filled in for you.

</td>
<td valign="top">

### 📥 Capture import
Open PCAP, PCAPNG, JSON, CSV or a ZIP of them. Only connection details are kept, separate from live data.

</td>
</tr>
<tr>
<td valign="top">

### 🤖 AI Analyst
Optional, using a local Ollama model. Simple counts are answered straight from the database, with no model needed.

</td>
<td valign="top">

### ⚖ Compare apps
Put two applications side by side: shared and unique destinations, protocols and behaviour.

</td>
<td valign="top">

### 📤 Reports
Export connections, applications and findings as CSV or JSON, a summary as HTML, and cases as Markdown.

</td>
</tr>
</table>

### 📸 Screenshots

<table>
<tr>
<td width="50%"><img src="apps/web/public/showcase/universe.png" alt="3D Network Universe"/><p align="center"><b>3D Network Universe</b></p></td>
<td width="50%"><img src="apps/web/public/showcase/atlas.png" alt="Global Network Atlas"/><p align="center"><b>Network Atlas</b></p></td>
</tr>
<tr>
<td><img src="apps/web/public/showcase/time-machine.png" alt="Network Time Machine"/><p align="center"><b>Time Machine</b></p></td>
<td><img src="apps/web/public/showcase/investigations.png" alt="Investigation Studio"/><p align="center"><b>Investigation Studio</b></p></td>
</tr>
</table>

<details>
<summary><b>More screenshots</b> (fingerprints, analytics, policies, capture import, light theme)</summary>

<br/>

| Application fingerprints | Analytics |
| :---: | :---: |
| <img src="apps/web/public/showcase/fingerprints.png" alt="Application fingerprints"/> | <img src="artifacts/ux-restructure/after/analytics.png" alt="Analytics Studio"/> |
| **Monitoring policies** | **Capture import** |
| <img src="apps/web/public/showcase/policies.png" alt="Monitoring policies"/> | <img src="artifacts/capture-import-v2/01-overview.png" alt="Capture import overview"/> |
| **Imported capture in 3D** | **Light theme** |
| <img src="artifacts/capture-import-v2/03-network-3d.png" alt="Imported capture as a 3D network"/> | <img src="artifacts/ux-restructure/after/overview-light.png" alt="Overview in the light theme"/> |

</details>

### 📏 What it can measure

| | Windows (standard user) | Linux | macOS |
| --- | --- | --- | --- |
| Running processes | ✅ | ✅ | ❌ |
| Which process owns a connection | ✅ | ⚠️ Your own processes, or all as root | ❌ |
| TCP and UDP, IPv4 and IPv6 | ✅ | ✅ | ❌ |
| Connection opened and closed | ⚠️ By comparing samples | ⚠️ By comparing samples | ❌ |
| Bandwidth per network interface | ✅ | ✅ | ❌ |
| Bandwidth per app or connection | ❌ | ❌ | ❌ |
| DNS queries | ❌ | ❌ | ❌ |

A connection that opens and closes between two samples can be missed. The macOS agent is a placeholder and collects nothing yet; the web app and capture import don't depend on it.

<img src="assets/divider.svg" width="100%" alt=""/>

## ⚡ Quick start

The web app, API and database run in Docker. The agent runs directly on your computer, because a container can't see the host's processes.

### What you need

| | Notes |
| --- | --- |
| **Docker Desktop** or Docker Engine | With Docker Compose v2. It also builds the agent, so you don't need Go |
| **Git** | To download the project |
| **Windows 10/11 or Linux** | For live monitoring |
| **Port 8083** | Must be free |
| **Ollama** | Optional, only for the AI Analyst |

### 1. Get the code

```bash
git clone https://github.com/LoganthP/NetSpectre.git
cd NetSpectre
```

### 2. Create your settings file

<table>
<tr><th>Windows PowerShell</th><th>Linux</th></tr>
<tr>
<td>

```powershell
Copy-Item .env.example .env
notepad .env
```

</td>
<td>

```bash
cp .env.example .env
nano .env
```

</td>
</tr>
</table>

Change `POSTGRES_PASSWORD` before the first start, because PostgreSQL remembers the first one. Use only letters and digits: the password becomes part of a connection URL, where characters like `@`, `/` and `#` break it.

### 3. Start NetSpectre

<table>
<tr><th>Windows PowerShell</th><th>Linux</th></tr>
<tr>
<td>

```powershell
.\scripts\setup.ps1
```

</td>
<td>

```bash
docker compose up --build -d
```

</td>
</tr>
</table>

The first build takes a few minutes. Then open **http://localhost:8083**. The pages stay empty until you connect an agent.

> [!TIP]
> If PowerShell says that running scripts is disabled, allow them for this window only, then try again:
> `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`

### 4. Connect the agent

1. Open **http://localhost:8083/agents** and click **Generate Pairing Code**. A code works once and expires after 24 hours.
2. Start the agent with your code:

**Windows PowerShell**

```powershell
.\scripts\start-agent.ps1 -EnrollCode <YOUR_CODE>
```

The first run builds the agent with Docker.

**Linux**

```bash
docker run --rm -v "$PWD/agent":/src -w /src golang:1.23-alpine \
  sh -c "CGO_ENABLED=0 go build -o bin/netspectre-agent-linux ./cmd/netspectre-agent"

./agent/bin/netspectre-agent-linux --enroll-code <YOUR_CODE>
```

Add `sudo` to the last command to see which process owns every connection, not only your own.

If the agent prints a `422` error about `ips`, see [Troubleshooting](#-troubleshooting).

3. Go back to the Overview. Your apps and connections appear within a few seconds.

Keep the agent window open while you want to monitor, and press `Ctrl+C` to stop. The agent saves its sign-in, so next time you don't need a code.

### Everyday commands

| To do this | Windows PowerShell | Any system |
| --- | --- | --- |
| Start | `.\scripts\start.ps1` | `docker compose up -d` |
| Start the agent again | `.\scripts\start-agent.ps1` | `./agent/bin/netspectre-agent-linux` (Linux) |
| Check that it works | `.\scripts\diagnostics.ps1` | `docker compose ps` |
| Read the logs | | `docker compose logs -f api` |
| Update after `git pull` | `.\scripts\setup.ps1` | `docker compose up --build -d` |
| Rebuild the agent | `.\scripts\build-agent.ps1` | |
| Stop, keep the data | `.\scripts\stop.ps1` | `docker compose down` |

> [!WARNING]
> `docker compose down -v` also deletes the database, with all recorded history and cases.

### No agent? Import a capture

Open **More → Capture Import** and drop in a `.pcap`, `.pcapng`, `.json`, `.csv` or `.zip` file, up to 50 MB. This works on any system. Only import captures you are allowed to analyse.

<img src="assets/divider.svg" width="100%" alt=""/>

## 🧱 Architecture

Only the web server is reachable from your computer, and only on `127.0.0.1`. The API and database stay on a private Docker network.

```mermaid
flowchart TB
    U(["Browser"])

    subgraph HOST["Your computer"]
        OS[["Windows IP Helper API<br/>or Linux /proc"]] --> AG["NetSpectre agent · Go"]
        OL["Ollama · optional"]
    end

    subgraph DK["Docker Compose"]
        NG["web · Nginx + React app<br/>127.0.0.1:8083"]
        API["api · FastAPI<br/>ingest, findings, replay, import"]
        DB[("db · PostgreSQL 16")]
        NG <-->|"/api and WebSocket"| API
        API <--> DB
    end

    EXT{{"ipwho.is · rdap.org<br/>off by default"}}

    U <--> NG
    AG -->|"samples + bearer token"| NG
    API -.-> OL
    API -.-> EXT

    classDef host fill:#0D2B38,stroke:#39D8ED,color:#EDF4FB
    classDef dock fill:#13254B,stroke:#568CFF,color:#EDF4FB
    classDef opt fill:#231C40,stroke:#9D7DFF,color:#EDF4FB
    class OS,AG host
    class NG,API,DB dock
    class OL,EXT opt
```

### Pairing and live monitoring

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant UI as Web app
    participant API as API
    participant DB as PostgreSQL
    participant AG as Agent

    You->>UI: Generate Pairing Code
    UI->>API: POST /agents/enrollment-codes
    API->>DB: store only the code's SHA-256 hash
    API-->>UI: one-time code, valid 24 hours
    You->>AG: start with the code
    AG->>API: POST /agents/enroll
    API-->>AG: agent ID and token
    AG->>AG: save the sign-in locally
    loop every 2.5 seconds
        AG->>API: heartbeat
        API-->>AG: active, paused or stop
        AG->>AG: read processes, sockets, interfaces
        AG->>API: POST /ingest/batch
        API->>DB: save changes and a snapshot
        API-->>UI: live event over WebSocket
    end
```

If the API can't be reached, the agent keeps up to 20 samples and sends them when it is back.

### What happens to each sample

```mermaid
flowchart TD
    S["Sample arrives"] --> A["Group processes into applications"]
    A --> D{"Compared with<br/>the last sample"}
    D -->|new| N["connection.observed"]
    D -->|changed| C["connection.updated"]
    D -->|gone| X["connection.closed"]
    N --> K["Classify the address<br/>public, private, loopback, multicast"]
    K --> P["Check policies and alert rules"]
    A --> P
    P --> F["Finding with evidence,<br/>next steps and limits"]
    S --> R["Interface counters → bits per second<br/>loopback left out, resets handled"]
    C --> H[("Snapshot for the Time Machine")]
    X --> H
    N --> H
    R --> H

    classDef step fill:#13254B,stroke:#568CFF,color:#EDF4FB
    classDef ev fill:#0D2B38,stroke:#39D8ED,color:#EDF4FB
    classDef out fill:#0F2F26,stroke:#47E3A1,color:#EDF4FB
    class S,A,K,P,R step
    class N,C,X ev
    class F,H out
```

### How a destination gets a place on the map

This runs only when you ask for it, with **Enrich More** on the map or the button beside a destination.

```mermaid
flowchart LR
    I["IP address"] --> Q{"Public?"}
    Q -->|no| Z["No location<br/>applies"]
    Q -->|yes| L{"Local .mmdb<br/>file set up?"}
    L -->|yes| M["Look up offline"]
    L -->|"no, or not found"| E{"External lookups<br/>switched on?"}
    E -->|no| U["Listed as unresolved"]
    E -->|yes| W["ipwho.is<br/>place, network, owner"]
    W -->|fails| R["rdap.org<br/>owner only"]

    classDef ok fill:#0F2F26,stroke:#47E3A1,color:#EDF4FB
    classDef no fill:#121E2B,stroke:#5D7690,color:#EDF4FB
    classDef st fill:#13254B,stroke:#568CFF,color:#EDF4FB
    class M,W,R ok
    class Z,U no
    class I st
```

### Asking the AI Analyst

```mermaid
flowchart LR
    Q["Your question"] --> T{"A simple count<br/>or lookup?"}
    T -->|yes| D["Answer from<br/>PostgreSQL"]
    T -->|no| E["Gather a small set<br/>of evidence"]
    E --> O{"Ollama<br/>reachable?"}
    O -->|yes| S["Stream an answer<br/>based on the evidence"]
    O -->|no| F["Say so, and show<br/>the current counts"]

    classDef st fill:#13254B,stroke:#568CFF,color:#EDF4FB
    classDef ok fill:#0F2F26,stroke:#47E3A1,color:#EDF4FB
    classDef no fill:#3A2A12,stroke:#F7BE63,color:#EDF4FB
    class Q,E st
    class D,S ok
    class F no
```

<img src="assets/divider.svg" width="100%" alt=""/>

## 🧰 Tech stack

| Layer | Technology | What it does |
| --- | --- | --- |
| **Agent** | Go 1.23, `golang.org/x/sys` | Reads processes, sockets and interface counters. One file, no driver to install |
| **Windows data** | `iphlpapi.dll`, Toolhelp32, `GetIfTable2` | Connections with their owner, process details, 64-bit byte counters |
| **Linux data** | `/proc/net`, `/proc/<pid>/fd` | The same information from the kernel's files |
| **API** | Python 3.11, FastAPI, Pydantic 2, Uvicorn | REST, WebSocket events, detection, import and export |
| **Database** | PostgreSQL 16, SQLAlchemy 2, Psycopg 3 | Connections, events, snapshots, findings and cases |
| **Web app** | React 18, TypeScript 5, Vite 6 | The interface, with heavy pages loaded on demand |
| **Styling** | Tailwind CSS 4, Framer Motion, Lucide | Dark and light themes, reduced-motion setting |
| **State** | TanStack Query 5, Zustand 5, React Router 7 | Server data, interface state, navigation |
| **3D** | Three.js, React Three Fiber, Drei | Network Universe and imported captures |
| **2D graph** | Sigma.js 3, Graphology, ForceAtlas2 | Live topology |
| **Map** | MapLibre GL 4, Natural Earth 110m | Atlas, with the world map bundled in |
| **Charts** | Apache ECharts 5 | Throughput, protocols, fingerprints |
| **AI** | Ollama, optional | Answers from a model on your computer |
| **Running it** | Docker Compose, Nginx 1.27 | Three containers, one local port |
| **Tests** | pytest, Go test, GitHub Actions | API flow, agent data format, builds |

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔧 Configuration

Settings live in `.env`. Run `docker compose up -d` after changing them.

| Setting | Default | What it does |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | placeholder | Database password. **Change it before the first start** |
| `POSTGRES_DB`, `POSTGRES_USER` | `netspectre` | Database name and user |
| `NETSPECTRE_CORS_ORIGINS` | `http://localhost:8083`, `http://127.0.0.1:8083` | Addresses allowed to call the API from a browser |
| `NETSPECTRE_ENABLE_EXTERNAL_INTEL` | `false` | Allows lookups at ipwho.is and rdap.org |
| `NETSPECTRE_GEOIP_PROVIDER` | `auto` | `auto`, `mmdb`, `ipwho`, `rdap` or `none` |
| `NETSPECTRE_HOST_LAT`, `NETSPECTRE_HOST_LON` | empty | Your position, so the map can draw paths from it |
| `NETSPECTRE_HOST_LOCATION_LABEL` | empty | A name for that position |
| `NETSPECTRE_OLLAMA_URL` | `http://host.docker.internal:11434` | Where Ollama listens |
| `NETSPECTRE_OLLAMA_DEFAULT_MODEL` | empty | Model to use. When empty, the smallest installed one |

<details>
<summary><b>Settings in <code>.env.example</code> that don't change anything yet</b></summary>

<br/>

| Setting | Why |
| --- | --- |
| `NETSPECTRE_RETENTION_DAYS` | Old data is not deleted automatically. Use **Settings → Purge All Recorded Telemetry** |
| `NETSPECTRE_INGEST_RATE_LIMIT_PER_MIN` | No rate limit is applied |
| `NETSPECTRE_MAX_IMPORT_MB` | Works in the API, but `compose.yaml` doesn't pass it on, so the limit stays 50 MB. Nginx also stops at 55 MB |
| `NETSPECTRE_SECRET_KEY` | Not used by the current code |
| `NETSPECTRE_OLLAMA_ENABLED` | Ollama is used whenever its address answers |
| `ABUSEIPDB_API_KEY`, `VIRUSTOTAL_API_KEY` | Reputation lookups are not built yet |

</details>

<details>
<summary><b>Use an offline location database (.mmdb)</b></summary>

<br/>

The Docker image needs two additions before it can read a GeoLite2 City or DB-IP Lite file:

1. Add `geoip2` to `services/api/requirements.txt`.
2. Make the file visible to the `api` service in `compose.yaml`:

```yaml
    volumes:
      - ./geo:/geo:ro
```

3. Put the file in a `geo` folder, set `NETSPECTRE_GEOIP_MMDB_PATH=/geo/GeoLite2-City.mmdb` in `.env`, and run `docker compose up --build -d`.

</details>

<details>
<summary><b>Set up the AI Analyst</b></summary>

<br/>

1. Install [Ollama](https://ollama.com) and download a model: `ollama pull llama3.2`
2. Open **More → AI Analyst**. The model appears by itself, and you can load, unload or benchmark it there.

On Linux, Ollama listens only to the computer itself by default. Set `OLLAMA_HOST` so that Docker containers can reach it.

</details>

### Agent options

| Option | Default | What it does |
| --- | --- | --- |
| `--server` | `http://127.0.0.1:8083` | Address of NetSpectre |
| `--enroll-code` | | One-time pairing code |
| `--name` | computer name | Name shown on the Agents page |
| `--interval` | `2500` | Milliseconds between samples, until the server sends its own value (2500, changed with `PATCH /agents/{id}/control`) |
| `--config` | see below | Where the sign-in is saved |
| `--once` | | Print one sample as JSON and exit. Nothing is sent |
| `--print-capabilities` | | Print what this computer can measure |

The sign-in is saved in `%APPDATA%\NetSpectre\agent.json` on Windows and `~/.config/netspectre/agent.json` on Linux.

`Ctrl+K` or `⌘+K` opens the command palette on any page.

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔌 API

Everything is under `http://localhost:8083/api/v1`. These are the most useful endpoints:

| Method | Path | Returns |
| --- | --- | --- |
| `GET` | `/health` | API status |
| `GET` | `/overview` | Counters, top apps and recent activity |
| `GET` | `/topology` | Nodes and links for the graphs |
| `GET` | `/applications`, `/connections` | Apps and connections, with filters |
| `GET` | `/fingerprints/{app_id}` | Behaviour profile of one app |
| `GET` | `/findings` | Findings with their evidence |
| `GET` | `/replay/snapshots` | History for the Time Machine |
| `POST` | `/policies/{id}/test` | Tests a policy against recorded history |
| `POST` | `/imports` | Uploads a capture |
| `GET` | `/investigations/{id}/report` | A case as JSON and Markdown |
| `GET` | `/exports/{kind}?fmt=csv` | `connections`, `applications` or `findings` |
| `WS` | `/ws/live` | Live events |

```bash
curl http://localhost:8083/api/v1/overview
curl -o connections.csv "http://localhost:8083/api/v1/exports/connections?fmt=csv"
curl -F "file=@capture.pcap" http://localhost:8083/api/v1/imports
```

In PowerShell, type `curl.exe` instead of `curl`.

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔐 Privacy and security

- **Local by default.** The web app listens on `127.0.0.1` only. The API and database have no port of their own.
- **No packet contents.** The agent reads socket tables, not traffic. Capture import keeps addresses, ports and counts, and drops the payload.
- **Lookups are off.** No destination address is sent anywhere until you switch on external lookups *and* press an enrich button.
- **Fonts.** The page loads its fonts from Google Fonts, so your browser contacts Google when you are online.
- **Pairing.** Codes work once. The server stores only SHA-256 hashes of codes and tokens. Deleting an agent on the Agents page cuts it off at once.
- **Your data.** **Settings → Purge All Recorded Telemetry** clears recorded activity, findings and imports. Cases, AI chats, policies, paired agents and the audit log stay.

> [!CAUTION]
> There is no user login. Anyone who can open the web app can read your network history, pair or stop agents, and purge data. Don't put it on a public address or a shared network without a sign-in in front of it.

> [!IMPORTANT]
> Monitor only computers and import only captures that you own or have permission to analyse.

### Hosting it on Render

The repository has a `render.yaml` Blueprint and a root `Dockerfile` that serve the web app and the API from one container.

1. Read the caution above: the hosted address would be open to anyone who finds it.
2. In Render, choose **New → Blueprint** and pick this repository.
3. If your address isn't `netspectre.onrender.com`, change `NETSPECTRE_PUBLIC_URL` and `NETSPECTRE_CORS_ORIGINS`.
4. The built-in Render runtime collector starts automatically on Render, collecting the API process's sockets and container interface counters every five seconds while the service is awake. No local software is required. For optional Windows-specific monitoring only, open **More → Cloud Monitor** on your deployed site and choose **Pair this computer** under **Host Telemetry Agents**. Copy the generated PowerShell command and run it from your cloned NetSpectre repository on the Windows computer you want to monitor. The generated command targets the configured `NETSPECTRE_PUBLIC_URL` (for example, `https://netspectre.onrender.com`), not `localhost:8083`, and stores its credentials separately in `%APPDATA%\\NetSpectre\\render-agent.json` so an existing local pairing is preserved. Keep the agent process running. The page also provides a restart command that reuses the saved Render credentials without consuming another enrollment code.

<img src="assets/divider.svg" width="100%" alt=""/>

## 🧪 Development

**Web app** (Node.js 22), with the Docker stack running so that the API answers:

```bash
cd apps/web
npm install
npm run dev          # http://localhost:5173
npm run typecheck
npm run build
```

**API tests** (Python 3.11). They use a temporary SQLite file, so no database is needed:

```bash
cd services/api
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m pytest -v
```

**Agent** (Go 1.23):

```bash
cd agent
go test ./...
go run ./cmd/netspectre-agent --once
```

### Project structure

```text
NetSpectre/
├── agent/                 Go agent
│   ├── cmd/               start-up, pairing, sampling loop
│   ├── collectors/        windows, linux, darwin (placeholder)
│   ├── capabilities/      what each system can measure
│   └── transport/         sending, retry and buffer
├── apps/web/              React app and Nginx config
│   └── src/
│       ├── features/      one file per page
│       └── components/    3D, 2D graph, map, charts
├── services/api/          FastAPI service
│   ├── app/api/           endpoints
│   ├── app/services/      ingestion, policies, import, AI, location
│   ├── app/models/        database tables
│   └── tests/
├── scripts/               PowerShell helpers
├── assets/                logo and README artwork
├── compose.yaml           local stack
├── Dockerfile             single container for hosting
└── render.yaml            Render Blueprint
```

<img src="assets/divider.svg" width="100%" alt=""/>

## 🩹 Troubleshooting

<details>
<summary><b>The pages are empty</b></summary>

<br/>

No agent is sending data. Open **More → Agents**. If yours is offline, start it with `.\scripts\start-agent.ps1` and leave the window open. If it is paused, resume it there.

</details>

<details>
<summary><b>"Invalid or already used enrollment code"</b></summary>

<br/>

Each code works once. Generate a new one on the Agents page.

</details>

<details>
<summary><b>The agent stops as soon as it starts</b></summary>

<br/>

It was stopped with **Stop** on the Agents page, and the server remembers that. Press **Pause** there, then **Resume**, and start the agent again.

</details>

<details>
<summary><b>The agent says 401</b></summary>

<br/>

The server no longer knows this agent, because it was deleted or revoked, or the database was reset. Generate a new code and start the agent with it.

</details>

<details>
<summary><b>On Linux, the agent says 422 and mentions "ips"</b></summary>

<br/>

The API refuses a sample when one of the network interfaces has no IP address, and the pages then stay empty. This is a known problem in the Linux agent. Until it is fixed, monitoring works only while every interface has an address. Capture import is not affected.

</details>

<details>
<summary><b>The API keeps restarting after I changed the database password</b></summary>

<br/>

PostgreSQL keeps the password from its first start. Put the old one back in `.env`. If you don't need the recorded data, run `docker compose down -v` and start again.

</details>

<details>
<summary><b>Port 8083 is already in use</b></summary>

<br/>

In `compose.yaml`, change `"127.0.0.1:8083:80"` to another port, such as `"127.0.0.1:8090:80"`, and add that address to `NETSPECTRE_CORS_ORIGINS`. Start the agent with `-Server http://127.0.0.1:8090`.

</details>

<details>
<summary><b>The map has no paths</b></summary>

<br/>

Set `NETSPECTRE_ENABLE_EXTERNAL_INTEL=true` in `.env`, run `docker compose up -d`, then press **Enrich More** on the map. Each press looks up a batch of addresses. To draw paths from your own position, also set `NETSPECTRE_HOST_LAT` and `NETSPECTRE_HOST_LON`.

</details>

<details>
<summary><b>Bandwidth per app says unavailable</b></summary>

<br/>

That is expected. The agent can measure bytes per network interface, but not per app, and NetSpectre doesn't estimate it.

</details>

<img src="assets/divider.svg" width="100%" alt=""/>

## 📄 License-MIT

<div align="center">

<img src="assets/netspectre-mark.svg" width="56" alt="NetSpectre logo"/>

**NetSpectre** · See beyond every connection

Made by **[LoganthP](https://github.com/LoganthP)**

<sub>If NetSpectre showed you a connection you didn't expect, a ⭐ is much appreciated.</sub>

</div>
