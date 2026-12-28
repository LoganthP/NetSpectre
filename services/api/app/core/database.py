import logging
import time
from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import settings

logger = logging.getLogger("netspectre.db")

db_url = settings.normalized_database_url
connect_args = {}
if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}

engine = create_engine(
    db_url,
    pool_pre_ping=True,
    pool_size=10 if not db_url.startswith("sqlite") else 1,
    max_overflow=20 if not db_url.startswith("sqlite") else 0,
    future=True,
    connect_args=connect_args,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def wait_for_db(max_attempts: int = 10) -> None:
    """Retry database connectivity cleanly during container / Render cold starts."""
    if db_url.startswith("sqlite"):
        return
    delay = 1.0
    for attempt in range(1, max_attempts + 1):
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return
        except Exception as exc:
            logger.warning("Database not ready (attempt %d/%d): %s", attempt, max_attempts, exc)
            if attempt == max_attempts:
                raise
            time.sleep(min(delay, 6.0))
            delay *= 1.5


def ensure_schema_migrations() -> None:
    """Idempotently add new columns to existing PostgreSQL/SQLite tables without losing data."""
    is_pg = not db_url.startswith("sqlite")
    alterations = [
        # MonitoringPolicy extensions
        ("monitoring_policies", "description", "TEXT DEFAULT ''"),
        ("monitoring_policies", "app_scope", "VARCHAR(255) DEFAULT ''"),
        ("monitoring_policies", "dest_scope", "VARCHAR(255) DEFAULT ''"),
        ("monitoring_policies", "severity", "VARCHAR(32) DEFAULT 'medium'"),
        ("monitoring_policies", "evaluation_window_s", "INTEGER DEFAULT 300"),
        ("monitoring_policies", "suppression_seconds", "INTEGER DEFAULT 300"),
        ("monitoring_policies", "condition_json", "JSON DEFAULT '{}'" if is_pg else "TEXT DEFAULT '{}'"),
        ("monitoring_policies", "match_count", "INTEGER DEFAULT 0"),
        ("monitoring_policies", "last_matched_at", "TIMESTAMPTZ" if is_pg else "DATETIME"),
        ("monitoring_policies", "last_evaluated_at", "TIMESTAMPTZ" if is_pg else "DATETIME"),
        ("monitoring_policies", "last_error", "TEXT DEFAULT ''"),
        # Investigation extensions
        ("investigations", "objective", "TEXT DEFAULT ''"),
        ("investigations", "scope", "TEXT DEFAULT ''"),
        ("investigations", "priority", "VARCHAR(32) DEFAULT 'medium'"),
        ("investigations", "stage", "VARCHAR(32) DEFAULT 'collect'"),
        # DestinationIntel city/region metadata
        ("destination_intel", "city", "VARCHAR(128) DEFAULT ''"),
        ("destination_intel", "region", "VARCHAR(128) DEFAULT ''"),
        ("destination_intel", "geo_source", "VARCHAR(64) DEFAULT ''"),
        # CaptureImport 2.0 lifecycle & archive metadata
        ("capture_imports", "parent_id", "VARCHAR(36)"),
        ("capture_imports", "display_name", "VARCHAR(255) DEFAULT ''"),
        ("capture_imports", "description", "TEXT DEFAULT ''"),
        ("capture_imports", "category", "VARCHAR(64) DEFAULT 'general'"),
        ("capture_imports", "tags_json", "JSON DEFAULT '[]'" if is_pg else "TEXT DEFAULT '[]'"),
        ("capture_imports", "notes", "TEXT DEFAULT ''"),
        ("capture_imports", "status", "VARCHAR(32) DEFAULT 'completed'"),
        ("capture_imports", "sha256", "VARCHAR(64) DEFAULT ''"),
        ("capture_imports", "import_duration_ms", "INTEGER DEFAULT 0"),
        ("capture_imports", "archive_meta_json", "JSON DEFAULT '{}'" if is_pg else "TEXT DEFAULT '{}'"),
    ]
    with engine.begin() as conn:
        for table, col, ddl in alterations:
            try:
                if is_pg:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {ddl}"))
                else:
                    cols = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()}
                    if col not in cols:
                        conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}"))
            except Exception as exc:
                logger.warning("Migration skip %s.%s: %s", table, col, exc)
        # Index the live analytics time-window query on both database engines.
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_traffic_sampled_at ON traffic_samples (sampled_at)"))
        # Idempotent performance indexes for high-volume tables
        if is_pg:
            indexes = [
                "CREATE INDEX IF NOT EXISTS ix_conn_last_seen ON connections (last_seen_at DESC)",
                "CREATE INDEX IF NOT EXISTS ix_conn_active_pid_seen ON connections (is_active, pid, last_seen_at DESC)",
                "CREATE INDEX IF NOT EXISTS ix_connevt_ts ON connection_events (timestamp DESC)",
                "CREATE INDEX IF NOT EXISTS ix_snap_ts ON historical_snapshots (timestamp DESC)",
                "CREATE INDEX IF NOT EXISTS ix_capture_imports_parent ON capture_imports (parent_id)",
                "CREATE INDEX IF NOT EXISTS ix_capture_imports_sha256 ON capture_imports (sha256)",
                "CREATE INDEX IF NOT EXISTS ix_dest_public_lat ON destination_intel (is_public, latitude)",
            ]
            for idx_sql in indexes:
                try:
                    conn.execute(text(idx_sql))
                except Exception as exc:
                    logger.warning("Index skip: %s", exc)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
