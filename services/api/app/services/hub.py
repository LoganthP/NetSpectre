import asyncio
import json
import uuid
from typing import Any

from fastapi import WebSocket

from app.core.security import utcnow


class EventHub:
    """In-memory WebSocket broadcast hub for real-time typed telemetry events."""

    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()
        self._seq: int = 0
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self._clients.add(ws)

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self._clients.discard(ws)

    async def emit(self, event_type: str, payload: dict[str, Any], agent_id: str = "", provenance: str = "live") -> None:
        self._seq += 1
        envelope = {
            "schema_version": "1.0",
            "event_id": str(uuid.uuid4()),
            "event_type": event_type,
            "agent_id": agent_id,
            "sequence": self._seq,
            "timestamp": utcnow().isoformat(),
            "provenance": provenance,
            "payload": payload,
        }
        data = json.dumps(envelope, default=str)
        async with self._lock:
            clients = list(self._clients)
        async def deliver(ws: WebSocket):
            try:
                await asyncio.wait_for(ws.send_text(data), timeout=1.0)
                return None
            except Exception:
                return ws
        stale = [ws for ws in await asyncio.gather(*(deliver(ws) for ws in clients)) if ws is not None]
        if stale:
            async with self._lock:
                for ws in stale:
                    self._clients.discard(ws)

    @property
    def client_count(self) -> int:
        return len(self._clients)


hub = EventHub()
