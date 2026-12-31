"""
Yodel Base — Hosted Online Crew Persistent Message & Voice Clip Archiver.

Persists live channel history (voice clips with compact Opus frames + transcripts,
text messages, and Rally Pins) into Django `CrewMessageRecord` for hosted `ONLINE`
crews so reloading the Web Console, switching devices, or asking `@scout`
("what did I miss?") always has full server-backed history AND clickable audio replay.

Zero-Knowledge Boundary:
- ONLY subscribes to topics belonging to `Crew` rows configured as `crew_type="ONLINE"`
  on this server (whose crew key is server-managed for browser console & RBAC).
- Off-grid / blind-relay topics with no matching hosted `ONLINE` crew are ignored
  completely and remain 100% zero-knowledge.
"""

from __future__ import annotations

import asyncio
import base64
import io
import struct
import time
import wave
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from asgiref.sync import sync_to_async

from .background_stt import compute_crew_topic_hex
from .models import Crew, CrewMessageRecord

TYPE_CLIP_FRAME = 1
TYPE_CLIP_END = 2
TYPE_BEACON = 4
TYPE_CLIP_TRANSCRIPT = 5
TYPE_LOCATION_PIN = 6

CODEC_OPUS_8K = 2
CODEC_OPUS_12K = 5

AUDIO_MAGIC = b"YCA1"
AUDIO_MAGIC_B64_PREFIX = "WUNBMQ"  # base64(b"YCA1") starts with "WUNBMQ"
MAX_INFLIGHT_CLIPS = 64
MAX_FRAMES_PER_CLIP = 500  # 500 * 60 ms = 30 s max archived clip
STALE_CLIP_SEC = 90.0


def has_clip_audio(wire_b64: str) -> bool:
    return bool(wire_b64 and wire_b64.startswith(AUDIO_MAGIC_B64_PREFIX))


def pack_clip_audio_b64(codec_id: int, frames_by_idx: Dict[int, bytes]) -> str:
    """Pack ordered Opus frames into compact YCA1 binary envelope, base64-encoded."""
    if not frames_by_idx:
        return ""
    ordered = [frames_by_idx[i] for i in sorted(frames_by_idx.keys())[:MAX_FRAMES_PER_CLIP] if frames_by_idx[i]]
    if not ordered:
        return ""
    out = bytearray(AUDIO_MAGIC)
    out.extend(struct.pack(">BH", codec_id & 0xFF, len(ordered)))
    for fr in ordered:
        out.extend(struct.pack(">H", len(fr)))
        out.extend(fr)
    return base64.b64encode(bytes(out)).decode("ascii")


def unpack_clip_audio_b64(wire_b64: str) -> Optional[Tuple[int, List[bytes]]]:
    """Unpack a YCA1 base64 envelope into (codec_id, [opus_frame_bytes, ...])."""
    if not has_clip_audio(wire_b64):
        return None
    try:
        raw = base64.b64decode(wire_b64.encode("ascii"))
    except Exception:
        return None
    if len(raw) < 7 or raw[:4] != AUDIO_MAGIC:
        return None
    codec_id, count = struct.unpack(">BH", raw[4:7])
    off = 7
    frames: List[bytes] = []
    for _ in range(min(count, MAX_FRAMES_PER_CLIP)):
        if off + 2 > len(raw):
            break
        flen = struct.unpack(">H", raw[off : off + 2])[0]
        off += 2
        if off + flen > len(raw):
            break
        frames.append(raw[off : off + flen])
        off += flen
    if not frames:
        return None
    return codec_id, frames


def decode_clip_audio_to_wav(wire_b64: str) -> Optional[bytes]:
    """Decode an archived YCA1 Opus clip into a 48 kHz mono 16-bit PCM WAV for browser replay."""
    unpacked = unpack_clip_audio_b64(wire_b64)
    if unpacked is None:
        return None
    codec_id, frames = unpacked
    if codec_id not in (CODEC_OPUS_8K, CODEC_OPUS_12K):
        return None

    import yodel_base  # lazy import to avoid circular setup during Django boot

    dec = yodel_base.OPUS.new_decoder()
    if dec is None:
        return None
    pcm_parts: List[bytes] = []
    try:
        for fr in frames:
            pcm = yodel_base.OPUS.decode_60ms(dec, fr)
            if pcm:
                pcm_parts.append(pcm)
    finally:
        yodel_base.OPUS.destroy_decoder(dec)

    if not pcm_parts:
        return None
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(48000)
        wf.writeframes(b"".join(pcm_parts))
    return buf.getvalue()


@dataclass
class _HostedCrewMeta:
    crew_id: int
    slug: str
    passphrase: str


@dataclass
class _ClipAudioBuf:
    codec_id: int = CODEC_OPUS_8K
    frames: Dict[int, bytes] = field(default_factory=dict)
    updated_at: float = field(default_factory=time.time)


class OnlineCrewArchiver:
    def __init__(self) -> None:
        self._topic_to_crew: Dict[str, _HostedCrewMeta] = {}
        self._last_sync_ts: float = 0.0
        # (topic, sender_id) -> (callsign, handle)
        self._sender_names: Dict[Tuple[str, int], Tuple[str, str]] = {}
        # (crew_id, room_id, sender_id, label) -> last_pin_ts (dedup 2x resilient pins)
        self._recent_pins: Dict[Tuple[int, int, int, str], float] = {}
        # (topic, room_id, sender_id, clip_id) -> buffered Opus frames until CLIP_END
        self._clip_frames: Dict[Tuple[str, int, int, int], _ClipAudioBuf] = {}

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

    def _prune_stale_frames(self, now: float) -> None:
        cutoff = now - STALE_CLIP_SEC
        for k in [key for key, v in self._clip_frames.items() if v.updated_at < cutoff]:
            self._clip_frames.pop(k, None)

    def _buffer_frame_mem(self, topic: str, meta: _HostedCrewMeta, wire: bytes) -> bool:
        """Pure in-memory decryption & buffering of TYPE_CLIP_FRAME packets (zero DB I/O)."""
        import yodel_base

        opened = yodel_base.open_packet(meta.passphrase, wire)
        if opened is None:
            return False
        hdr, payload = opened
        if hdr["type"] != TYPE_CLIP_FRAME or len(payload) < 5:
            return False
        codec_id, frame_idx, _flags = struct.unpack(">BHB", payload[:4])
        if codec_id not in (CODEC_OPUS_8K, CODEC_OPUS_12K):
            return False
        frame_data = payload[4:]
        if not frame_data:
            return False

        now = time.time()
        ckey = (topic, hdr["room_id"], hdr["sender_id"], hdr["clip_id"])
        buf = self._clip_frames.get(ckey)
        if buf is None:
            if len(self._clip_frames) >= MAX_INFLIGHT_CLIPS:
                self._prune_stale_frames(now)
                if len(self._clip_frames) >= MAX_INFLIGHT_CLIPS:
                    oldest_key = min(self._clip_frames.items(), key=lambda kv: kv[1].updated_at)[0]
                    self._clip_frames.pop(oldest_key, None)
            buf = _ClipAudioBuf(codec_id=codec_id, updated_at=now)
            self._clip_frames[ckey] = buf
        buf.codec_id = codec_id
        buf.updated_at = now
        if len(buf.frames) < MAX_FRAMES_PER_CLIP or frame_idx in buf.frames:
            buf.frames[frame_idx] = frame_data
        return True

    def process_wire_sync(self, topic: str, wire: bytes, *, pre_packed_audio_b64: Optional[str] = None) -> bool:
        """Synchronous handler (used in tests and via asyncio.to_thread from ASGI observer)."""
        if len(wire) < 24:
            return False
        b0 = wire[0]
        pkt_type = b0 & 0x0F
        if pkt_type not in (TYPE_CLIP_FRAME, TYPE_CLIP_END, TYPE_BEACON, TYPE_CLIP_TRANSCRIPT, TYPE_LOCATION_PIN):
            return False

        meta = self._lookup_crew_sync(topic)
        if meta is None:
            return False

        if pkt_type == TYPE_CLIP_FRAME:
            return self._buffer_frame_mem(topic, meta, wire)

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
            codec_id, _total_frames, duration_ms = struct.unpack(">BHH", payload[:5])
            audio_b64 = pre_packed_audio_b64 or ""
            if not audio_b64:
                buf = self._clip_frames.pop((topic, room_id, sender_id, clip_id), None)
                if buf and buf.frames:
                    audio_b64 = pack_clip_audio_b64(buf.codec_id or codec_id, buf.frames)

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
                if audio_b64 and not has_clip_audio(existing.wire_b64):
                    existing.wire_b64 = audio_b64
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
                wire_b64=audio_b64,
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
        if pkt_type == TYPE_CLIP_FRAME:
            meta = self._topic_to_crew.get(topic)
            if meta is not None:
                try:
                    self._buffer_frame_mem(topic, meta, wire)
                except Exception:
                    pass
            return

        if pkt_type not in (TYPE_CLIP_END, TYPE_BEACON, TYPE_CLIP_TRANSCRIPT, TYPE_LOCATION_PIN):
            return

        pre_packed_audio_b64: Optional[str] = None
        if pkt_type == TYPE_CLIP_END:
            meta = self._topic_to_crew.get(topic)
            if meta is not None:
                _, room_id, sender_id, clip_id, _, _ = struct.unpack(">BHHHBI", wire[:12])
                buf = self._clip_frames.pop((topic, room_id, sender_id, clip_id), None)
                if buf and buf.frames:
                    pre_packed_audio_b64 = pack_clip_audio_b64(buf.codec_id, buf.frames)

        # Schedule DB archival without blocking live packet forwarding
        asyncio.create_task(self._archive_async(topic, bytes(wire), pre_packed_audio_b64))

    def _process_wire_with_db_cleanup(
        self, topic: str, wire: bytes, *, pre_packed_audio_b64: Optional[str] = None
    ) -> bool:
        from django.db import close_old_connections

        close_old_connections()
        try:
            return self.process_wire_sync(topic, wire, pre_packed_audio_b64=pre_packed_audio_b64)
        finally:
            close_old_connections()

    async def _archive_async(self, topic: str, wire: bytes, pre_packed_audio_b64: Optional[str] = None) -> None:
        try:
            await sync_to_async(self._process_wire_with_db_cleanup, thread_sensitive=True)(
                topic, wire, pre_packed_audio_b64=pre_packed_audio_b64
            )
        except Exception as exc:
            print(f"[yodel-base] crew archive err: {exc}", flush=True)


ONLINE_CREW_ARCHIVE = OnlineCrewArchiver()
