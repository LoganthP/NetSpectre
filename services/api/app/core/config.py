import os
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://netspectre:netspectre_local_dev_change_me@db:5432/netspectre"
    netspectre_secret_key: str = "dev-local-only-change-in-env-32-chars-minimum"
    netspectre_cors_origins: str = "http://localhost:8083,http://127.0.0.1:8083,http://localhost:5173"
    netspectre_retention_days: int = 30
    netspectre_max_import_mb: int = 50
    netspectre_ingest_rate_limit_per_min: int = 600
    netspectre_enable_external_intel: bool = False
    netspectre_geoip_mmdb_path: str = ""
    netspectre_geoip_provider: str = "auto"  # auto | mmdb | ipwho | rdap | none
    netspectre_host_lat: float | None = None
    netspectre_host_lon: float | None = None
    netspectre_host_location_label: str = ""

    @field_validator("netspectre_host_lat", "netspectre_host_lon", mode="before")
    @classmethod
    def _empty_str_to_none(cls, v):
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        return v
    abuseipdb_api_key: str = ""
    virustotal_api_key: str = ""
    netspectre_ollama_enabled: bool = False
    netspectre_ollama_url: str = "http://host.docker.internal:11434"
    netspectre_ollama_default_model: str = ""
    netspectre_public_url: str = "http://localhost:8083"
    netspectre_serve_static_dir: str = ""
    netspectre_env: str = "local"

    @property
    def normalized_database_url(self) -> str:
        url = self.database_url or ""
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://"):]
        if url.startswith("postgresql://") and "+psycopg" not in url:
            return "postgresql+psycopg://" + url[len("postgresql://"):]
        return url

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [o.strip() for o in self.netspectre_cors_origins.split(",") if o.strip()]
        if self.netspectre_public_url and self.netspectre_public_url not in origins:
            origins.append(self.netspectre_public_url.rstrip("/"))
        return origins


settings = Settings()
