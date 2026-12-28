import base64
import hmac
import re
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api.routes import router
from app.core.config import settings
from app.core.database import Base, engine, ensure_schema_migrations, wait_for_db
import app.models  # noqa: F401 — ensure ORM metadata is registered

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("netspectre")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    import asyncio
    from starlette.concurrency import run_in_threadpool
    from app.core.database import SessionLocal
    from app.services.cloud_monitor import run_cloud_monitor_cycle

    logger.info("Connecting to database (%s mode)...", settings.netspectre_env)
    wait_for_db()
    logger.info("Initializing NetSpectre database schema & additive migrations...")
    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations()

    stop_event = asyncio.Event()
    scheduler_task = None
    embedded_enabled = os.environ.get("NETSPECTRE_EMBEDDED_WORKER", "true").lower() in ("1", "true", "yes")
    if embedded_enabled:
        def _cycle_sync():
            db = SessionLocal()
            try:
                return run_cloud_monitor_cycle(db, worker_name="netspectre-embedded-worker", mode="embedded_scheduler")
            finally:
                db.close()

        async def _cloud_loop():
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=3.0)
                return
            except asyncio.TimeoutError:
                pass
            while not stop_event.is_set():
                try:
                    res = await run_in_threadpool(_cycle_sync)
                    # Enrichment is opt-in and bounded; retry old unresolved observations too.
                    if settings.netspectre_enable_external_intel or settings.netspectre_geoip_mmdb_path:
                        from sqlalchemy import select
                        from app.models import DestinationIntel, CloudProbeResult
                        from app.services.geoip import enrich_single_ip
                        with SessionLocal() as db:
                            ips = db.execute(select(DestinationIntel.ip).where(
                                DestinationIntel.is_public.is_(True),
                                DestinationIntel.ip.in_(select(CloudProbeResult.resolved_ip)),
                                DestinationIntel.latitude.is_(None),
                            ).order_by(DestinationIntel.last_seen_at.desc()).limit(2)).scalars().all()
                        for ip in ips:
                            with SessionLocal() as db:
                                try:
                                    await enrich_single_ip(db, ip)
                                except Exception:
                                    logger.warning("Destination enrichment failed", exc_info=True)
                    if res.get("targets_checked", 0) > 0:
                        logger.info("Cloud monitor cycle: checked=%d errors=%d %.1fms", res["targets_checked"], res["errors"], res["duration_ms"])
                        try:
                            from app.services.hub import hub
                            await hub.emit("cloud.probe.completed", res, provenance="live")
                        except Exception:
                            pass
                except Exception as exc:
                    logger.warning("Embedded cloud monitor cycle error: %s", exc)
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=10.0)
                except asyncio.TimeoutError:
                    continue

        scheduler_task = asyncio.create_task(_cloud_loop())
        logger.info("Embedded Cloud Monitor scheduler started (10s tick).")

    runtime_task = None
    if os.getenv("RENDER") == "true" and os.getenv("NETSPECTRE_RUNTIME_COLLECTOR", "true").lower() in ("true", "1", "yes"):
        from app.services.render_runtime import sample_runtime

        runtime_interval = 2.5

        def _runtime_sync():
            with SessionLocal() as db:
                return sample_runtime(db, interval_ms=int(runtime_interval * 1000))

        async def _runtime_loop():
            from app.services.hub import hub
            while not stop_event.is_set():
                started = asyncio.get_running_loop().time()
                try:
                    summary = await run_in_threadpool(_runtime_sync)
                    if summary is not None:
                        from app.services.runtime_diagnostics import record_sample
                        record_sample(summary, (asyncio.get_running_loop().time() - started) * 1000)
                        await hub.emit("traffic.sampled", summary, provenance="live")
                except Exception:
                    from app.services.runtime_diagnostics import record_failure
                    record_failure()
                    logger.exception("Render runtime sample failed")
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=max(0.25, runtime_interval - (asyncio.get_running_loop().time() - started)))
                except asyncio.TimeoutError:
                    continue

        runtime_task = asyncio.create_task(_runtime_loop())
        logger.info("Built-in Render service telemetry collector started (2.5s tick).")

    logger.info("NetSpectre API ready.")
    yield
    stop_event.set()
    if runtime_task:
        runtime_task.cancel()
        try:
            await runtime_task
        except asyncio.CancelledError:
            pass
    if scheduler_task:
        scheduler_task.cancel()
        try:
            await scheduler_task
        except (asyncio.CancelledError, Exception):
            pass
    logger.info("NetSpectre API shutting down cleanly.")


app = FastAPI(
    title="NetSpectre API",
    description="Real-Time Application Network Inspector & Cybersecurity Investigation Platform",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class RenderAccess:
    """Protect dashboard HTTP and live sockets while preserving agent auth."""

    def __init__(self, app):
        self.app = app
        password = os.environ.get("NETSPECTRE_ADMIN_PASSWORD", "")
        if len(password) < 24:
            raise RuntimeError("Set a generated NETSPECTRE_ADMIN_PASSWORD on Render")
        self.expected = b"Basic " + base64.b64encode(("admin:" + password).encode())

    async def __call__(self, scope, receive, send):
        kind = scope["type"]
        if kind not in {"http", "websocket"}:
            return await self.app(scope, receive, send)
        path = scope["path"]
        method = scope.get("method")
        if ((method == "GET" and path == "/ready")
                or (kind == "websocket" and path == "/api/v1/ws/agent")
                or (method == "POST" and (
                    path in {"/api/v1/agents/enroll", "/api/v1/ingest/batch"}
                    or re.fullmatch(r"/api/v1/agents/[^/]+/heartbeat", path)))):
            return await self.app(scope, receive, send)

        headers = dict(scope["headers"])
        origin = headers.get(b"origin")
        if origin and origin != b"https://" + headers.get(b"host", b""):
            if kind == "websocket":
                return await send({"type": "websocket.close", "code": 1008})
            return await JSONResponse({"detail": "Forbidden"}, 403)(scope, receive, send)
        if hmac.compare_digest(headers.get(b"authorization", b""), self.expected):
            return await self.app(scope, receive, send)
        if kind == "websocket":
            return await send({"type": "websocket.close", "code": 1008})
        response = JSONResponse({"detail": "Sign in required"}, 401,
                                headers={"WWW-Authenticate": 'Basic realm="NetSpectre"',
                                         "Cache-Control": "no-store"})
        await response(scope, receive, send)


if os.getenv("RENDER") == "true":
    app.add_middleware(RenderAccess)


@app.get("/ready")
def readiness_check():
    """Render / Kubernetes readiness probe checking PostgreSQL connectivity."""
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"ready": True, "env": settings.netspectre_env}
    except Exception:
        return JSONResponse(status_code=503, content={"ready": False})


app.include_router(router)

# Optional single-container static SPA serving for Render deployment
_static_dir = (settings.netspectre_serve_static_dir or "").strip()
if _static_dir and os.path.isdir(_static_dir):
    assets_dir = os.path.join(_static_dir, "assets")
    if os.path.isdir(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        candidate = os.path.realpath(os.path.join(_static_dir, full_path or "index.html"))
        if not candidate.startswith(os.path.realpath(_static_dir) + os.sep):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        if os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(_static_dir, "index.html"))
