"""Configurable, privacy-respecting IP geolocation & organization enrichment service.

Supports:
  1. Optional local MaxMind GeoLite2-City.mmdb / DB-IP Lite .mmdb file (NETSPECTRE_GEOIP_MMDB_PATH)
  2. Optional keyless external lookup via ipwho.is (when NETSPECTRE_ENABLE_EXTERNAL_INTEL=true)
  3. Optional RDAP registry metadata lookup via rdap.org

Never fabricates coordinates for private, loopback, link-local, multicast, reserved, or unenriched IPs.
"""
from __future__ import annotations

import logging
import os
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import classify_ip, utcnow
from app.models import DestinationIntel

logger = logging.getLogger("netspectre.geoip")

_mmdb_reader = None
_mmdb_checked_path = ""


def _get_mmdb_reader():
    global _mmdb_reader, _mmdb_checked_path
    path = (settings.netspectre_geoip_mmdb_path or "").strip()
    if not path:
        return None
    if path == _mmdb_checked_path and _mmdb_reader is not None:
        return _mmdb_reader
    _mmdb_checked_path = path
    if not os.path.exists(path):
        logger.warning("GeoIP MMDB file not found at %s", path)
        return None
    try:
        import geoip2.database  # type: ignore
        _mmdb_reader = geoip2.database.Reader(path)
        logger.info("Loaded local GeoIP MMDB database: %s", path)
        return _mmdb_reader
    except Exception as exc:
        logger.warning("Could not open GeoIP MMDB (install geoip2 package if using local DB): %s", exc)
        return None


def provider_status(db: Session) -> dict[str, Any]:
    mmdb_path = (settings.netspectre_geoip_mmdb_path or "").strip()
    mmdb_available = bool(mmdb_path and os.path.exists(mmdb_path) and _get_mmdb_reader() is not None)
    all_dests = db.execute(select(DestinationIntel)).scalars().all()
    public_dests = [d for d in all_dests if d.is_public]
    geolocated = [d for d in public_dests if isinstance(d.latitude, (int, float)) and isinstance(d.longitude, (int, float))]
    non_public = len(all_dests) - len(public_dests)
    last_enriched = max((d.enriched_at for d in all_dests if d.enriched_at), default=None)

    active_provider = "disabled"
    if mmdb_available and settings.netspectre_geoip_provider in ("auto", "mmdb"):
        active_provider = "local-mmdb"
    elif settings.netspectre_enable_external_intel and settings.netspectre_geoip_provider in ("auto", "ipwho"):
        active_provider = "ipwho.is"
    elif settings.netspectre_enable_external_intel and settings.netspectre_geoip_provider == "rdap":
        active_provider = "rdap.org"

    return {
        "active_provider": active_provider,
        "external_intel_enabled": settings.netspectre_enable_external_intel,
        "mmdb_configured": bool(mmdb_path),
        "mmdb_available": mmdb_available,
        "enrichment_available": active_provider != "disabled",
        "total_destinations": len(all_dests),
        "public_destinations": len(public_dests),
        "non_public_destinations": non_public,
        "geolocated_count": len(geolocated),
        "unresolved_public_count": max(0, len(public_dests) - len(geolocated)),
        "last_enriched_at": last_enriched.isoformat() if last_enriched else None,
        "host_location": (
            {
                "latitude": settings.netspectre_host_lat,
                "longitude": settings.netspectre_host_lon,
                "label": settings.netspectre_host_location_label or "Configured Host Location",
            }
            if settings.netspectre_host_lat is not None and settings.netspectre_host_lon is not None
            else None
        ),
        "setup_instructions": (
            "Attach a local MaxMind GeoLite2-City.mmdb / DB-IP Lite .mmdb via NETSPECTRE_GEOIP_MMDB_PATH "
            "or set NETSPECTRE_ENABLE_EXTERNAL_INTEL=true in .env to enable free ipwho.is + RDAP lookups."
        ),
    }


def _lookup_mmdb(ip: str) -> dict[str, Any] | None:
    reader = _get_mmdb_reader()
    if not reader:
        return None
    try:
        resp = reader.city(ip)
        if resp.location.latitude is None or resp.location.longitude is None:
            return None
        return {
            "latitude": float(resp.location.latitude),
            "longitude": float(resp.location.longitude),
            "country_code": resp.country.iso_code or "",
            "country_name": resp.country.name or "",
            "city": resp.city.name or "",
            "region": resp.subdivisions.most_specific.name if resp.subdivisions else "",
            "source": "local-mmdb",
        }
    except Exception:
        return None


async def enrich_single_ip(db: Session, ip: str, force: bool = False) -> dict[str, Any]:
    di = db.execute(select(DestinationIntel).where(DestinationIntel.ip == ip)).scalar_one_or_none()
    if not di:
        info = classify_ip(ip)
        di = DestinationIntel(
            ip=ip,
            ip_version=info["ip_version"],
            classification=info["classification"],
            is_public=info["is_public"],
            sources_json=["local-ip-classifier"],
        )
        db.add(di)
        db.flush()

    if not di.is_public:
        return {"ok": True, "skipped": True, "ip": ip, "message": f"IP {ip} is {di.classification}; geolocation not applicable."}

    if not force and isinstance(di.latitude, (int, float)) and isinstance(di.longitude, (int, float)):
        return {"ok": True, "cached": True, "ip": ip, "latitude": di.latitude, "longitude": di.longitude, "organization": di.organization}

    # 1. Local MMDB first (private, offline, zero rate limit)
    if settings.netspectre_geoip_provider in ("auto", "mmdb"):
        hit = _lookup_mmdb(ip)
        if hit:
            di.latitude = hit["latitude"]
            di.longitude = hit["longitude"]
            di.country_code = hit["country_code"] or di.country_code
            di.country_name = hit["country_name"] or di.country_name
            di.city = hit["city"]
            di.region = hit["region"]
            di.geo_source = "local-mmdb"
            di.enriched_at = utcnow()
            if "local-mmdb" not in (di.sources_json or []):
                di.sources_json = list(di.sources_json or []) + ["local-mmdb"]
            di.limitations = "Local MMDB geolocation is city/region approximate and never identifies an individual person."
            db.commit()
            return {"ok": True, "ip": ip, "source": "local-mmdb", "latitude": di.latitude, "longitude": di.longitude, "country_name": di.country_name, "city": di.city}

    # 2. Optional external intel (disabled by default for privacy)
    if not settings.netspectre_enable_external_intel:
        return {
            "ok": False,
            "ip": ip,
            "message": "Enrichment disabled by default. Set NETSPECTRE_ENABLE_EXTERNAL_INTEL=true or configure NETSPECTRE_GEOIP_MMDB_PATH.",
        }

    errors: list[str] = []
    async with httpx.AsyncClient(timeout=7.0) as client:
        # 2a. Free keyless geolocation + ASN/ISP via ipwho.is
        if settings.netspectre_geoip_provider in ("auto", "ipwho"):
            try:
                r = await client.get(f"https://ipwho.is/{ip}")
                if r.status_code == 200:
                    data = r.json()
                    if data.get("success"):
                        lat = data.get("latitude")
                        lon = data.get("longitude")
                        if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
                            di.latitude = float(lat)
                            di.longitude = float(lon)
                        di.country_code = data.get("country_code") or di.country_code
                        di.country_name = data.get("country") or di.country_name
                        di.city = data.get("city") or di.city
                        di.region = data.get("region") or di.region
                        conn_info = data.get("connection") or {}
                        di.asn = f"AS{conn_info['asn']}" if conn_info.get("asn") else di.asn
                        di.organization = conn_info.get("org") or conn_info.get("isp") or di.organization
                        di.geo_source = "ipwho.is"
                        if "ipwho.is" not in (di.sources_json or []):
                            di.sources_json = list(di.sources_json or []) + ["ipwho.is"]
                        di.enriched_at = utcnow()
                        di.limitations = "IP geolocation via ipwho.is is approximate (region/city/anycast CDN); never identifies an individual person."
                        db.commit()
                        return {
                            "ok": True,
                            "ip": ip,
                            "source": "ipwho.is",
                            "latitude": di.latitude,
                            "longitude": di.longitude,
                            "country_code": di.country_code,
                            "country_name": di.country_name,
                            "city": di.city,
                            "organization": di.organization,
                            "asn": di.asn,
                        }
                    else:
                        errors.append(str(data.get("message") or "ipwho.is returned success=false"))
                else:
                    errors.append(f"ipwho.is HTTP {r.status_code}")
            except Exception as exc:
                errors.append(f"ipwho.is error: {exc}")

        # 2b. Fallback RDAP org/country metadata
        if settings.netspectre_geoip_provider in ("auto", "rdap"):
            try:
                r = await client.get(f"https://rdap.org/ip/{ip}")
                if r.status_code == 200:
                    payload = r.json()
                    di.organization = payload.get("name", "") or di.organization
                    di.country_code = payload.get("country", "") or di.country_code
                    if "rdap.org" not in (di.sources_json or []):
                        di.sources_json = list(di.sources_json or []) + ["rdap.org"]
                    di.enriched_at = utcnow()
                    di.limitations = "RDAP registry metadata reflects allocation owner; no coordinates returned."
                    db.commit()
                    return {"ok": True, "ip": ip, "source": "rdap.org", "organization": di.organization, "country_code": di.country_code}
            except Exception as exc:
                errors.append(f"rdap.org error: {exc}")

    return {"ok": False, "ip": ip, "message": "; ".join(errors) or "No enrichment provider returned data."}
