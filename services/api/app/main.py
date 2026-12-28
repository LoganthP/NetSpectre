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
                    if res.get("targets_checked", 0) > 0:
                        logger.info("Cloud monitor cycle: checked=%d errors=%d %.1fms", res["targets_checked"], res["errors"], res["duration_ms"])
                except Exception as exc:
                    logger.warning("Embedded cloud monitor cycle error: %s", exc)
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=30.0)
                except asyncio.TimeoutError:
                    continue

        scheduler_task = asyncio.create_task(_cloud_loop())
        logger.info("Embedded Cloud Monitor scheduler started (30s tick).")

    logger.info("NetSpectre API ready.")
    yield
    stop_event.set()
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


@app.get("/ready")
def readiness_check():
    """Render / Kubernetes readiness probe checking PostgreSQL connectivity."""
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"ready": True, "env": settings.netspectre_env}
    except Exception as exc:
        return JSONResponse(status_code=503, content={"ready": False, "error": str(exc)})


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
        candidate = os.path.join(_static_dir, full_path)
        if full_path and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(_static_dir, "index.html"))
