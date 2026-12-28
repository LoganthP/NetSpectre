import hashlib
import hmac
import ipaddress
import secrets
from datetime import datetime, timezone


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def generate_enrollment_code() -> str:
    return "NS-" + secrets.token_urlsafe(12).upper().replace("-", "A").replace("_", "B")[:12]


def generate_agent_token() -> str:
    return "nst_" + secrets.token_urlsafe(32)


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def verify_token(raw: str, stored_hash: str) -> bool:
    return hmac.compare_digest(hash_token(raw), stored_hash)


def classify_ip(ip_str: str) -> dict:
    """Strictly factual IP classification — never invents geolocation or ownership."""
    if not ip_str or ip_str in ("*", "0.0.0.0", "::", "::0"):
        return {
            "classification": "unspecified",
            "ip_version": 6 if ":" in (ip_str or "") else 4,
            "is_public": False,
        }
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return {"classification": "invalid", "ip_version": 0, "is_public": False}

    ver = addr.version
    if addr.is_loopback:
        cls = "loopback"
    elif addr.is_link_local:
        cls = "link_local"
    elif addr.is_multicast:
        cls = "multicast"
    elif addr.is_private:
        cls = "private"
    elif addr.is_reserved:
        cls = "reserved"
    elif addr.is_global:
        cls = "public"
    else:
        cls = "special"

    return {
        "classification": cls,
        "ip_version": ver,
        "is_public": cls == "public",
    }
