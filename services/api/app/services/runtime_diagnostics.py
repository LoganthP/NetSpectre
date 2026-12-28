"""In-process measurements for the current service instance; no synthetic telemetry."""
from collections import deque
from statistics import median
from app.core.security import utcnow

_samples = deque(maxlen=120)
_failures = 0
_last = None
_sequence = None


def record_sample(summary, duration_ms):
    global _last, _sequence
    _samples.append(round(duration_ms, 2))
    _last = utcnow()
    _sequence = summary.get("sequence")


def record_failure():
    global _failures
    _failures += 1


def diagnostics():
    values = sorted(_samples)
    return {
        "samples_in_window": len(values),
        "last_sample_at": _last.isoformat() if _last else None,
        "last_sequence": _sequence,
        "sample_age_seconds": round((utcnow() - _last).total_seconds(), 2) if _last else None,
        "collection_and_ingestion_p50_ms": median(values) if values else None,
        "collection_and_ingestion_p95_ms": values[max(0, (95 * len(values) + 99) // 100 - 1)] if values else None,
        "failed_samples_since_start": _failures,
    }
