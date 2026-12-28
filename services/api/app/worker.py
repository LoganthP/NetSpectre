"""Standalone Render Background Worker entrypoint: `python -m app.worker`.

Runs continuous authorized HTTP/HTTPS, DNS, and TCP monitoring jobs against
PostgreSQL-configured CloudMonitorTarget rows and updates CloudWorkerHeartbeat.
"""
from __future__ import annotations

import logging
import os
import signal
import time

from app.core.database import Base, SessionLocal, engine, ensure_schema_migrations, wait_for_db
import app.models  # noqa: F401
from app.services.cloud_monitor import run_cloud_monitor_cycle

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("netspectre.worker")

_RUNNING = True


def _handle_stop(_signum, _frame):
    global _RUNNING
    logger.info("Received shutdown signal; exiting cleanly after current cycle.")
    _RUNNING = False


def main() -> None:
    signal.signal(signal.SIGTERM, _handle_stop)
    signal.signal(signal.SIGINT, _handle_stop)

    interval_s = max(int(os.environ.get("NETSPECTRE_WORKER_INTERVAL_SECONDS", "30")), 15)
    worker_name = os.environ.get("RENDER_SERVICE_NAME", "netspectre-render-worker")

    logger.info("Starting NetSpectre Render Background Worker (%s, interval=%ss)...", worker_name, interval_s)
    wait_for_db()
    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations()

    while _RUNNING:
        db = SessionLocal()
        try:
            res = run_cloud_monitor_cycle(db, worker_name=worker_name, mode="render_worker")
            logger.info(
                "Cycle complete: checked=%d errors=%d duration=%.1fms",
                res["targets_checked"],
                res["errors"],
                res["duration_ms"],
            )
        except Exception as exc:
            logger.exception("Worker cycle error: %s", exc)
        finally:
            db.close()

        for _ in range(interval_s):
            if not _RUNNING:
                break
            time.sleep(1)

    logger.info("NetSpectre Background Worker stopped.")


if __name__ == "__main__":
    main()
