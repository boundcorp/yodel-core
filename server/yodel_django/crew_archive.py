"""
Yodel Base — Hosted Online Crew Persistent Message Archiver.

Persists live channel history (voice clip metadata + transcripts, text messages,
and Rally Pins) into Django `CrewMessageRecord` for hosted `ONLINE` crews so
reloading the Web Console, switching devices, or asking `@scout` ("what did I miss?")
always has full server-backed history.

Zero-Knowledge Boundary:
- ONLY subscribes to topics belonging to `Crew` rows configured as `crew_type="ONLINE"`
  on this server (whose crew key is server-managed for browser console & RBAC).
- Off-grid / blind-relay topics with no matching hosted `ONLINE` crew are ignored
  completely and remain 100% zero-knowledge.
"""

from __future__ import annotations

import asyncio
import struct
import time
from dataclasses import dataclass
from typing import Dict, Optional, Tuple

from asgiref.sync import sync_to_async

from .background_stt import compute_crew_topic_hex
from .models import Crew, CrewMessageRecord

TYPE_CLIP_END = 2
TYPE_BEACON = 4
TYPE_CLIP_TRANSCRIPT = 5
TYPE_LOCATION_PIN = 6


@dataclass
class _HostedCrewMeta:
    crew_id: int
    slug: str
    passphrase: str


class OnlineCrewArchiver:
    def __init__(self) -> None:
        self._topic_to_crew: Dict[str, _HostedCrewMeta] = {}
        self._last_sync_ts: float = 0.0
        # (topic, sender_id) -> (callsign, handle)
        self._sender_names: Dict[Tuple[str, int], Tuple[str, str]] = {}
        # (crew_id, room_id, sender_id, label) -> last_pin_ts (dedup 2x resilient pins)
        self._recent_pins: Dict[Tuple[int, int, int, str], float] = {}

    def sync_from_db(self) -> int:
        mapping: Dict[str, _HostedCrewMeta] = {}
        for c in Crew.objects.filter(crew_type=Crew.CREW_TYPE_ONLINE):
            if not c.passphrase:
                continue
            topic = compute_crew_topic_hex(c.passphrase)
            mapping[topic] = _HostedCrewMeta(crew_id=c.id, slug=c.slug, passphrase=c.passphrase)
        self._topic_to_crew = mapping
        self._last_sync_ts = time.time()
        return len(mapping)

    def register_sender(self, topic: str, sender_id: int, callsign: str, handle: str = "") -> None:
        clean_cs = (callsign or "").strip()[:32]
        clean_h = (handle or "").strip().lower().lstrip("@")[:32]
        if clean_cs:
            prev_cs, prev_h = self._sender_names.get((topic, sender_id), ("", ""))
            self._sender_names[(topic, sender_id)] = (clean_cs or prev_cs, clean_h or prev_h)

    def _lookup_crew_sync(self, topic: str) -> Optional[_HostedCrewMeta]:
        meta = self._topic_to_crew.get(topic)
        if meta is None and (time.time() - self._last_sync_ts) > 10.0:
            self.sync_from_db()
            meta = self._topic_to_crew.get(topic)
        return meta

    def process_wire_sync(self, topic: str, wire: bytes) -> bool:
        """Synchronous handler (used in tests and via asyncio.to_thread from ASGI observer)."""
        if len(wire) < 24:
            return False
        b0 = wire[0]
        pkt_type = b0 & 0x0F
        if pkt_type not in (TYPE_CLIP_END, TYPE_BEACON, TYPE_CLIP_TRANSCRIPT, TYPE_LOCATION_PIN):
            return False

        meta = self._lookup_crew_sync(topic)
        if meta is None:
            return False

        import yodel_base  # lazy import to avoid circular setup during Django boot

        opened = yodel_base.open_packet(meta.passphrase, wire)
        if opened is None:
            return False

        hdr, payload = opened
        ptype = hdr["type"]
        room_id = hdr["room_id"]
        sender_id = hdr["sender_id"]
        clip_id = hdr["clip_id"]
        now_ms = int(time.time() * 1000)

        if ptype == TYPE_BEACON:
            # BEACON payload: [batteryPct:1B][callsignLen:1B][callsign:N][flags:1B]...
            if len(payload) >= 2:
                clen = payload[1]
                if 2 + clen <= len(payload):
                    cs = payload[2 : 2 + clen].decode("utf-8", errors="ignore").strip()[:32]
                    if cs:
                        prev_h = self._sender_names.get((topic, sender_id), ("", ""))[1]
                        self._sender_names[(topic, sender_id)] = (cs, prev_h)
            return False

        callsign, handle = self._sender_names.get((topic, sender_id), (f"NODE-{sender_id:04X}", ""))

        if ptype == TYPE_CLIP_END:
            if len(payload) < 5:
                return False
            _codec_id, _total_frames, duration_ms = struct.unpack(">BHH", payload[:5])
            existing = CrewMessageRecord.objects.filter(
                crew_id=meta.crew_id,
                room_id=room_id,
                sender_id=sender_id,
                clip_id=clip_id,
            ).first()
            if existing is not None:
                changed = False
                if duration_ms and not existing.duration_ms:
                    existing.duration_ms = duration_ms
                    changed = True
                if existing.kind != CrewMessageRecord.KIND_VOICE:
                    existing.kind = CrewMessageRecord.KIND_VOICE
                    changed = True
                if callsign and existing.sender_callsign.startswith("NODE-"):
                    existing.sender_callsign = callsign
                    changed = True
                if handle and not existing.sender_handle:
                    existing.sender_handle = handle
                    changed = True
                if changed:
                    existing.save()
                return True
            CrewMessageRecord.objects.create(
                crew_id=meta.crew_id,
                room_id=room_id,
                sender_id=sender_id,
                clip_id=clip_id,
                sender_callsign=callsign,
                sender_handle=handle,
                kind=CrewMessageRecord.KIND_VOICE,
                transcript="",
                duration_ms=int(duration_ms),
                sent_at_ms=now_ms,
                synced_at_ms=now_ms,
                is_detached=False,
            )
            return True

        if ptype == TYPE_CLIP_TRANSCRIPT:
            if len(payload) < 1:
                return False
            tlen = payload[0]
            if 1 + tlen > len(payload):
                return False
            text = payload[1 : 1 + tlen].decode("utf-8", errors="ignore").strip()[:500]
            if not text:
                return False
            existing = CrewMessageRecord.objects.filter(
                crew_id=meta.crew_id,
                room_id=room_id,
                sender_id=sender_id,
                clip_id=clip_id,
            ).first()
            if existing is not None:
                if text != existing.transcript:
                    existing.transcript = text
                    if callsign and existing.sender_callsign.startswith("NODE-"):
                        existing.sender_callsign = callsign
                    if handle and not existing.sender_handle:
                        existing.sender_handle = handle
                    existing.save()
                return True
            CrewMessageRecord.objects.create(
                crew_id=meta.crew_id,
                room_id=room_id,
                sender_id=sender_id,
                clip_id=clip_id,
                sender_callsign=callsign,
                sender_handle=handle,
                kind=CrewMessageRecord.KIND_TEXT,
                transcript=text,
                duration_ms=0,
                sent_at_ms=now_ms,
                synced_at_ms=now_ms,
                is_detached=False,
            )
            return True

        if ptype == TYPE_LOCATION_PIN:
            if len(payload) < 11:
                return False
            lat_e7, lon_e7, _alt_m, llen = struct.unpack(">iihB", payload[:11])
            if 11 + llen > len(payload):
                return False
            label = payload[11 : 11 + llen].decode("utf-8", errors="ignore").strip()[:64] or "Rally Point"
            dedup_key = (meta.crew_id, room_id, sender_id, label)
            now_s = time.time()
            if now_s - self._recent_pins.get(dedup_key, 0.0) < 5.0:
                return False
            self._recent_pins[dedup_key] = now_s
            eff_clip_id = clip_id if clip_id else ((now_ms // 100) & 0x7FFF or 1)
            CrewMessageRecord.objects.update_or_create(
                crew_id=meta.crew_id,
                room_id=room_id,
                sender_id=sender_id,
                clip_id=eff_clip_id,
                defaults={
                    "sender_callsign": callsign,
                    "sender_handle": handle,
                    "kind": CrewMessageRecord.KIND_PIN,
                    "transcript": f"Rally Pin: {label}",
                    "lat": lat_e7 / 1e7,
                    "lon": lon_e7 / 1e7,
                    "pin_label": label,
                    "sent_at_ms": now_ms,
                    "synced_at_ms": now_ms,
                    "is_detached": False,
                },
            )
            return True

        return False

    async def on_wire_packet(self, topic: str, wire: bytes, source: str = "ip") -> None:
        if len(wire) < 24:
            return
        pkt_type = wire[0] & 0x0F
        if pkt_type not in (TYPE_CLIP_END, TYPE_BEACON, TYPE_CLIP_TRANSCRIPT, TYPE_LOCATION_PIN):
            return
        # Schedule DB archival without blocking live packet forwarding
        asyncio.create_task(self._archive_async(topic, bytes(wire)))

    async def _archive_async(self, topic: str, wire: bytes) -> None:
        try:
            await sync_to_async(self.process_wire_sync, thread_sensitive=True)(topic, wire)
        except Exception as exc:
            print(f"[yodel-base] crew archive err: {exc}", flush=True)


ONLINE_CREW_ARCHIVE = OnlineCrewArchiver()
