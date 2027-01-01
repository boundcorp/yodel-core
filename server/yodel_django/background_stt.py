"""
Yodel Base — Phone-Only Background STT Bot (`🤖 Yodel Base · STT`).

Strict Zero-Knowledge Blind-by-Default Design (Auth & Identity v3, Q3):
- Every crew topic on `/ws?topic=<hex>` is 100% BLIND by default.
- This worker ONLY subscribes to a crew topic when the Crew Owner has explicitly
  published a verified `CrewRosterEpoch` listing this server's `botEd25519` key
  as `role="BOT_STT"` (and unrevoked).
- When active, it observes incoming `CLIP_FRAME (1)`, `CLIP_END (2)`, and
  `CLIP_TRANSCRIPT (5)` frames even when ZERO browser consoles are open:
  - Decodes 60 ms Opus frames per `(topic, roomId, senderId, clipId)`.
  - Waits `grace_sec` (default 2.0s) after `CLIP_END` for the phone's own on-device
    transcript; if the phone already sent `CLIP_TRANSCRIPT`, skips STT cleanly.
  - Otherwise transcribes via offline `faster-whisper` and broadcasts 2× encrypted
    `CLIP_TRANSCRIPT` frames (40 ms apart) using high-bit non-colliding nonce salts
    (`0x80000000 | random31`) so phones and consoles attach captions automatically.
- Immediately purges all decoders, buffers, and pending tasks upon bot revocation.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import secrets
import struct
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Dict, List, Optional, Set, Tuple

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

PROTO_VERSION = 2
TYPE_CLIP_FRAME = 1
TYPE_CLIP_END = 2
TYPE_CLIP_TRANSCRIPT = 5
CODEC_OPUS_8K = 2
CODEC_OPUS_12K = 5


def compute_crew_topic_hex(passphrase: str) -> str:
    root = hashlib.sha256(f"yodel-crew-root:{passphrase}".encode("utf-8")).digest()
    return hmac.new(root, b"yodel-uplink-v1", hashlib.sha256).digest()[:16].hex()


_PBKDF2_STT_CACHE: Dict[str, bytes] = {}


def derive_room_key_v2(passphrase: str, room_id: int) -> bytes:
    """Hardened Wire v3 KDF matching YodelCrypto.kt, YodelRadioModule.swift, and yodel_base.py."""
    master = _PBKDF2_STT_CACHE.get(passphrase)
    if master is None:
        master = hashlib.pbkdf2_hmac(
            "sha256",
            passphrase.encode("utf-8"),
            b"yodel-kdf-v3-salt",
            100_000,
            dklen=32,
        )
        if len(_PBKDF2_STT_CACHE) > 32:
            _PBKDF2_STT_CACHE.clear()
        _PBKDF2_STT_CACHE[passphrase] = master
    prk = hmac.new(b"\x00" * 32, master, hashlib.sha256).digest()
    info = f"yodel-v3-room:{room_id & 0xFFFF}:0".encode("utf-8") + b"\x01"
    return hmac.new(prk, info, hashlib.sha256).digest()


def derive_room_key_v3(epoch_key_32: bytes, room_id: int) -> bytes:
    return HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=None,
        info=f"yodel-v3-room:{room_id}".encode("utf-8"),
    ).derive(epoch_key_32)


def _build_header(pkt_type: int, room_id: int, sender_id: int, clip_id: int, salt: int, max_hops: int = 2) -> bytes:
    b0 = ((PROTO_VERSION & 0x0F) << 4) | (pkt_type & 0x0F)
    b7 = max_hops & 0x0F
    return struct.pack(">BHHHBI", b0, room_id & 0xFFFF, sender_id & 0xFFFF, clip_id & 0xFFFF, b7, salt & 0xFFFFFFFF)


def _build_nonce(pkt_type: int, room_id: int, sender_id: int, clip_id: int, salt: int) -> bytes:
    return struct.pack(">HHHBBI", room_id & 0xFFFF, sender_id & 0xFFFF, clip_id & 0xFFFF, pkt_type & 0xFF, 0, salt & 0xFFFFFFFF)


def seal_with_room_key(
    room_key: bytes,
    pkt_type: int,
    room_id: int,
    sender_id: int,
    clip_id: int,
    payload: bytes,
    salt: int,
    max_hops: int = 2,
) -> bytes:
    hdr = _build_header(pkt_type, room_id, sender_id, clip_id, salt, max_hops=max_hops)
    aad = bytearray(hdr)
    aad[7] &= 0x0F
    enc = Cipher(
        algorithms.AES(room_key),
        modes.GCM(_build_nonce(pkt_type, room_id, sender_id, clip_id, salt), min_tag_length=12),
    ).encryptor()
    enc.authenticate_additional_data(bytes(aad))
    ct = enc.update(payload) + enc.finalize()
    return hdr + ct + enc.tag[:12]


def open_with_room_key(room_key: bytes, wire: bytes) -> Optional[Tuple[dict, bytes]]:
    if len(wire) < 24:
        return None
    b0, room_id, sender_id, clip_id, b7, salt = struct.unpack(">BHHHBI", wire[:12])
    if ((b0 >> 4) & 0x0F) != PROTO_VERSION:
        return None
    pkt_type = b0 & 0x0F
    aad = bytearray(wire[:12])
    aad[7] &= 0x0F
    try:
        dec = Cipher(
            algorithms.AES(room_key),
            modes.GCM(_build_nonce(pkt_type, room_id, sender_id, clip_id, salt), wire[-12:], min_tag_length=12),
        ).decryptor()
        dec.authenticate_additional_data(bytes(aad))
        pt = dec.update(wire[12:-12]) + dec.finalize()
        return {
            "type": pkt_type,
            "room_id": room_id,
            "sender_id": sender_id,
            "clip_id": clip_id,
            "hop_count": (b7 >> 4) & 0x0F,
            "max_hops": b7 & 0x0F,
            "salt": salt,
        }, pt
    except Exception:
        return None


@dataclass
class BotCrewSubscription:
    crew_slug: str
    topic: str
    key_epoch: int
    passphrase: Optional[str] = None
    epoch_key: Optional[bytes] = None

    def candidate_keys(self, room_id: int) -> List[Tuple[str, bytes]]:
        keys: List[Tuple[str, bytes]] = []
        if self.passphrase:
            keys.append(("v2", derive_room_key_v2(self.passphrase, room_id)))
        if self.epoch_key and len(self.epoch_key) == 32:
            keys.append(("v3", derive_room_key_v3(self.epoch_key, room_id)))
        return keys


@dataclass
class _ClipBuffer:
    topic: str
    room_id: int
    sender_id: int
    clip_id: int
    key_mode: str
    decoder: Any = None
    pcm_chunks: List[bytes] = field(default_factory=list)
    updated_at: float = field(default_factory=time.time)
    scheduled: bool = False


class BackgroundSttBot:
    """
    Phone-only background STT worker for explicitly invited crews.
    Works with zero browser consoles connected and stays 100% blind on uninvited topics.
    """

    MAX_INFLIGHT_CLIPS = 32
    MAX_FRAMES_PER_CLIP = 500
    STALE_CLIP_SEC = 90.0

    def __init__(self, grace_sec: float = 2.0) -> None:
        self.grace_sec = grace_sec
        self._subs_by_topic: Dict[str, BotCrewSubscription] = {}
        self._topic_by_slug: Dict[str, str] = {}
        self._clips: Dict[Tuple[str, int, int, int], _ClipBuffer] = {}
        self._transcribed: Dict[Tuple[str, int, int, int], float] = {}
        self._tasks: Dict[Tuple[str, int, int, int], asyncio.Task] = {}

        # Injectable runtime hooks (bound to yodel_base.OPUS / STT / BROKER in asgi.py)
        self._new_decoder: Optional[Callable[[], Any]] = None
        self._decode_60ms: Optional[Callable[[Any, bytes], bytes]] = None
        self._destroy_decoder: Optional[Callable[[Any], None]] = None
        self._transcribe_pcm48k: Optional[Callable[[bytes], Optional[dict]]] = None
        self._broadcast_wire: Optional[Callable[[str, bytes], Awaitable[None]]] = None

        # Telemetry
        self.clips_transcribed: int = 0
        self.clips_skipped_existing_transcript: int = 0
        self.blind_packets_ignored: int = 0

    def configure_runtime(
        self,
        *,
        new_decoder: Callable[[], Any],
        decode_60ms: Callable[[Any, bytes], bytes],
        destroy_decoder: Callable[[Any], None],
        transcribe_pcm48k: Callable[[bytes], Optional[dict]],
        broadcast_wire: Callable[[str, bytes], Awaitable[None]],
    ) -> None:
        self._new_decoder = new_decoder
        self._decode_60ms = decode_60ms
        self._destroy_decoder = destroy_decoder
        self._transcribe_pcm48k = transcribe_pcm48k
        self._broadcast_wire = broadcast_wire

    def is_topic_active(self, topic: str) -> bool:
        return topic in self._subs_by_topic

    @property
    def active_topic_count(self) -> int:
        return len(self._subs_by_topic)

    def active_crew_slugs(self) -> List[str]:
        return sorted(self._topic_by_slug.keys())

    def register_crew(
        self,
        crew_slug: str,
        *,
        key_epoch: int,
        passphrase: Optional[str] = None,
        epoch_key: Optional[bytes] = None,
        topic: Optional[str] = None,
    ) -> Optional[str]:
        slug = crew_slug.strip().lower()
        resolved_topic = (topic or (compute_crew_topic_hex(passphrase) if passphrase else "")).strip().lower()
        if not resolved_topic:
            return None
        old_topic = self._topic_by_slug.get(slug)
        if old_topic and old_topic != resolved_topic:
            self._purge_topic_buffers(old_topic)
            self._subs_by_topic.pop(old_topic, None)
        sub = BotCrewSubscription(
            crew_slug=slug,
            topic=resolved_topic,
            key_epoch=key_epoch,
            passphrase=passphrase or None,
            epoch_key=epoch_key if (epoch_key and len(epoch_key) == 32) else None,
        )
        self._subs_by_topic[resolved_topic] = sub
        self._topic_by_slug[slug] = resolved_topic
        return resolved_topic

    def unregister_crew(self, crew_slug: str) -> None:
        slug = crew_slug.strip().lower()
        topic = self._topic_by_slug.pop(slug, None)
        if topic:
            self._subs_by_topic.pop(topic, None)
            self._purge_topic_buffers(topic)

    def sync_crew_subscription(
        self,
        crew_slug: str,
        *,
        bot_invited: bool,
        key_epoch: int,
        passphrase: Optional[str] = None,
        epoch_key: Optional[bytes] = None,
    ) -> bool:
        if not bot_invited:
            self.unregister_crew(crew_slug)
            return False
        return self.register_crew(
            crew_slug,
            key_epoch=key_epoch,
            passphrase=passphrase,
            epoch_key=epoch_key,
        ) is not None

    def mark_handled(self, topic: str, room_id: int, sender_id: int, clip_id: int) -> None:
        """Prevent duplicate STT when another path (e.g. browser console TX) already transcribes this clip."""
        ckey = (topic, room_id, sender_id, clip_id)
        self._transcribed[ckey] = time.time()
        self._release_clip(ckey)

    def sync_from_django_db(self, bot_identity: Any, *, include_hosted_online: bool = False) -> int:
        """
        Hydrate active bot subscriptions from persisted CrewRosterEpoch rows at boot.
        When `include_hosted_online=True` (e.g. Fast Server STT enabled by server host),
        also subscribes hosted `ONLINE` crews automatically while leaving off-grid
        blind-relay topics 100% blind.
        """
        from .models import Crew, CrewRosterEpoch

        count = 0
        for st in CrewRosterEpoch.objects.select_related("crew").filter(bot_stt_invited=True):
            epoch_key = None
            sealed_b64 = (st.sealed_epoch_keys_json or {}).get(bot_identity.x25519_pub_hex)
            if sealed_b64:
                unwrapped = bot_identity.open_sealed_crew_key(sealed_b64)
                if unwrapped and len(unwrapped) == 32:
                    epoch_key = unwrapped
            if self.register_crew(
                st.crew.slug,
                key_epoch=st.key_epoch,
                passphrase=st.crew.passphrase,
                epoch_key=epoch_key,
            ):
                count += 1

        if include_hosted_online:
            for c in Crew.objects.filter(crew_type=Crew.CREW_TYPE_ONLINE):
                if not c.passphrase or c.slug.strip().lower() in self._topic_by_slug:
                    continue
                if self.register_crew(c.slug, key_epoch=0, passphrase=c.passphrase):
                    count += 1
        return count

    def reset_all(self) -> None:
        for topic in list(self._subs_by_topic.keys()):
            self._purge_topic_buffers(topic)
        self._subs_by_topic.clear()
        self._topic_by_slug.clear()
        self._transcribed.clear()
        self.clips_transcribed = 0
        self.clips_skipped_existing_transcript = 0
        self.blind_packets_ignored = 0

    def _release_clip(self, key: Tuple[str, int, int, int]) -> None:
        buf = self._clips.pop(key, None)
        if buf is not None and buf.decoder is not None and self._destroy_decoder is not None:
            try:
                self._destroy_decoder(buf.decoder)
            except Exception:
                pass

    def _purge_topic_buffers(self, topic: str) -> None:
        for key in [k for k in self._clips.keys() if k[0] == topic]:
            self._release_clip(key)
        for key in [k for k in self._tasks.keys() if k[0] == topic]:
            t = self._tasks.pop(key, None)
            if t is not None and not t.done():
                t.cancel()
        for key in [k for k in self._transcribed.keys() if k[0] == topic]:
            self._transcribed.pop(key, None)

    def _prune_stale(self, now: float) -> None:
        cutoff = now - self.STALE_CLIP_SEC
        for key in [k for k, v in self._clips.items() if v.updated_at < cutoff]:
            self._release_clip(key)
        t_cutoff = now - 600.0
        for key in [k for k, ts in self._transcribed.items() if ts < t_cutoff]:
            self._transcribed.pop(key, None)

    def _open_for_sub(self, sub: BotCrewSubscription, wire: bytes) -> Optional[Tuple[str, dict, bytes]]:
        if len(wire) < 24:
            return None
        room_id = (wire[1] << 8) | wire[2]
        for mode, rkey in sub.candidate_keys(room_id):
            opened = open_with_room_key(rkey, wire)
            if opened is not None:
                return mode, opened[0], opened[1]
        return None

    async def on_wire_packet(self, topic: str, wire: bytes) -> None:
        """
        Observe a sealed wire packet passing through the broker.
        Strictly returns in O(1) without decrypting for any crew where BOT_STT is NOT invited.
        """
        sub = self._subs_by_topic.get(topic)
        if sub is None:
            self.blind_packets_ignored += 1
            return
        if len(wire) < 24:
            return
        # Quick pre-filter on unencrypted header byte 0 (ver=2, type in {1, 2, 5})
        ver = (wire[0] >> 4) & 0x0F
        ptype = wire[0] & 0x0F
        if ver != PROTO_VERSION or ptype not in (TYPE_CLIP_FRAME, TYPE_CLIP_END, TYPE_CLIP_TRANSCRIPT):
            return

        opened = self._open_for_sub(sub, wire)
        if opened is None:
            return
        key_mode, hdr, pt = opened
        now = time.time()
        self._prune_stale(now)
        ckey = (topic, hdr["room_id"], hdr["sender_id"], hdr["clip_id"])

        if ptype == TYPE_CLIP_TRANSCRIPT and len(pt) >= 1:
            self._transcribed[ckey] = now
            self._release_clip(ckey)
            return

        if ptype == TYPE_CLIP_FRAME and len(pt) >= 4:
            if ckey in self._transcribed:
                return
            codec_id, _frame_idx, flags = struct.unpack(">BHB", pt[:4])
            is_repair = bool(flags & 0x01)
            if is_repair or codec_id not in (CODEC_OPUS_8K, CODEC_OPUS_12K):
                return
            if self._new_decoder is None or self._decode_60ms is None:
                return
            buf = self._clips.get(ckey)
            if buf is None:
                if len(self._clips) >= self.MAX_INFLIGHT_CLIPS:
                    oldest_key = min(self._clips.items(), key=lambda kv: kv[1].updated_at)[0]
                    self._release_clip(oldest_key)
                dec = self._new_decoder()
                if dec is None:
                    return
                buf = _ClipBuffer(
                    topic=topic,
                    room_id=hdr["room_id"],
                    sender_id=hdr["sender_id"],
                    clip_id=hdr["clip_id"],
                    key_mode=key_mode,
                    decoder=dec,
                    updated_at=now,
                )
                self._clips[ckey] = buf
            buf.updated_at = now
            if len(buf.pcm_chunks) < self.MAX_FRAMES_PER_CLIP:
                pcm = self._decode_60ms(buf.decoder, pt[4:])
                if pcm:
                    buf.pcm_chunks.append(pcm)
            return

        if ptype == TYPE_CLIP_END and len(pt) >= 5:
            buf = self._clips.get(ckey)
            if buf is None or buf.scheduled or ckey in self._transcribed or not buf.pcm_chunks:
                return
            buf.scheduled = True
            task = asyncio.create_task(self._run_fallback_stt(ckey))
            self._tasks[ckey] = task

    async def _run_fallback_stt(self, ckey: Tuple[str, int, int, int]) -> None:
        topic, room_id, orig_sender_id, clip_id = ckey
        try:
            if self.grace_sec > 0:
                await asyncio.sleep(self.grace_sec)
            if ckey in self._transcribed:
                self.clips_skipped_existing_transcript += 1
                self._release_clip(ckey)
                return
            sub = self._subs_by_topic.get(topic)
            buf = self._clips.get(ckey)
            if sub is None or buf is None or not buf.pcm_chunks or self._transcribe_pcm48k is None:
                self._release_clip(ckey)
                return

            pcm_all = b"".join(buf.pcm_chunks)
            key_mode = buf.key_mode
            self._release_clip(ckey)

            res = await asyncio.to_thread(self._transcribe_pcm48k, pcm_all)
            # Re-verify subscription and dedup after STT finishes (could be revoked mid-STT)
            sub = self._subs_by_topic.get(topic)
            if sub is None or ckey in self._transcribed or not res or res.get("unclear"):
                return
            wire_text = str(res.get("wireText") or res.get("text") or "").strip()
            if not wire_text:
                return

            self._transcribed[ckey] = time.time()
            raw_t = wire_text.encode("utf-8")[:160]
            pl = struct.pack(">B", len(raw_t)) + raw_t

            # Select matching room key (v2 passphrase or v3 epoch key)
            room_key = None
            for mode, rk in sub.candidate_keys(room_id):
                if mode == key_mode:
                    room_key = rk
                    break
            if room_key is None:
                cands = sub.candidate_keys(room_id)
                if not cands:
                    return
                room_key = cands[0][1]

            if self._broadcast_wire is None:
                return
            self.clips_transcribed += 1
            for i in range(2):
                # High-bit random 31-bit nonce salt prevents AES-GCM nonce collision with sender's counter
                salt = 0x80000000 | secrets.randbelow(0x7FFFFFFF)
                wire = seal_with_room_key(
                    room_key,
                    TYPE_CLIP_TRANSCRIPT,
                    room_id,
                    orig_sender_id,
                    clip_id,
                    pl,
                    salt,
                )
                await self._broadcast_wire(topic, wire)
                if i == 0:
                    await asyncio.sleep(0.04)
        except asyncio.CancelledError:
            self._release_clip(ckey)
            raise
        except Exception as exc:
            print(f"[yodel-base] background STT error: {exc}", flush=True)
            self._release_clip(ckey)
        finally:
            self._tasks.pop(ckey, None)


BACKGROUND_STT = BackgroundSttBot()
