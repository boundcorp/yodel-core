#!/usr/bin/env python3
"""
Yodel Base v0.1 — Self-Hosted Zero-Knowledge Crew Packet Broker & Browser Voice Console.

1. `/ws?topic=<32-hex-crew-topic>`:
   Blind binary WebSocket broker forwarding AES-256-GCM Yodel v2 frames between all
   connected mobile clients on the same opaque crewTopic, with a rolling 50-clip / 6h
   packet cache for catch-up. Never sees crew passphrases or plaintext.

2. `/` + `/console-ws`:
   Optional local/self-hosted Web Walkie-Talkie Console (WebAudio 48 kHz mono <-> real
   libopus 60 ms 8 kbps <-> AES-256-GCM Yodel v2) so a desktop browser can talk live
   with phones on the same crew passphrase, exchange captions, pins, and WebP photos!
"""

from __future__ import annotations

import asyncio
import base64
import ctypes
import hashlib
import hmac
import io
import json
import os
import secrets
import struct
import threading
import time
import urllib.error
import urllib.request
import uuid
import wave
import zlib
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

try:
    import numpy as np
except ImportError:
    np = None  # type: ignore[assignment]

try:
    from aiohttp import WSMsgType, web
except ImportError:
    WSMsgType = None  # type: ignore[assignment]
    web = None  # type: ignore[assignment]
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

PROTO_VERSION = 2
TYPE_CLIP_FRAME = 1
TYPE_CLIP_END = 2
TYPE_CLIP_NACK = 3
TYPE_BEACON = 4
TYPE_CLIP_TRANSCRIPT = 5
TYPE_LOCATION_PIN = 6
TYPE_MEDIA_CHUNK = 7
TYPE_MEDIA_END = 8
TYPE_SYNC_INVENTORY = 9
TYPE_SYNC_REQUEST = 10

BEACON_FLAG_GPS = 0x01
BEACON_FLAG_CERT = 0x02
BEACON_FLAG_INV_HASH = 0x04
BEACON_FLAG_IDLE = 0x08

CODEC_OPUS_8K = 2
OPUS_SAMPLE_RATE = 48_000
OPUS_CHANNELS = 1
OPUS_FRAME_SAMPLES = 2_880  # 60 ms @ 48 kHz
OPUS_APPLICATION_VOIP = 2048
OPUS_SET_BITRATE_REQUEST = 4002
OPUS_SET_SIGNAL_REQUEST = 4024
OPUS_SIGNAL_VOICE = 3001
OPUS_SET_INBAND_FEC_REQUEST = 4012

STATIC_DIR = Path(__file__).resolve().parent / "static"
SERVER_NAME = os.environ.get("YODEL_SERVER_NAME", "Yodel Base").strip()[:32] or "Yodel Base"


class NativeLibOpus:
    """Thin ctypes wrapper around system libopus.so.0 for exact 60 ms 48 kHz mono VoIP frames."""

    def __init__(self) -> None:
        self.lib = None
        for name in ("libopus.so.0", "libopus.so", "/usr/lib/x86_64-linux-gnu/libopus.so.0"):
            try:
                self.lib = ctypes.CDLL(name)
                break
            except OSError:
                continue
        if self.lib is not None:
            self.lib.opus_encoder_create.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.POINTER(ctypes.c_int)]
            self.lib.opus_encoder_create.restype = ctypes.c_void_p
            self.lib.opus_encoder_destroy.argtypes = [ctypes.c_void_p]
            self.lib.opus_encode.argtypes = [
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_int16),
                ctypes.c_int,
                ctypes.POINTER(ctypes.c_ubyte),
                ctypes.c_int32,
            ]
            self.lib.opus_encode.restype = ctypes.c_int32
            self.lib.opus_encoder_ctl.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int32]
            self.lib.opus_encoder_ctl.restype = ctypes.c_int

            self.lib.opus_decoder_create.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.POINTER(ctypes.c_int)]
            self.lib.opus_decoder_create.restype = ctypes.c_void_p
            self.lib.opus_decoder_destroy.argtypes = [ctypes.c_void_p]
            self.lib.opus_decode.argtypes = [
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_ubyte),
                ctypes.c_int32,
                ctypes.POINTER(ctypes.c_int16),
                ctypes.c_int,
                ctypes.c_int,
            ]
            self.lib.opus_decode.restype = ctypes.c_int

    @property
    def available(self) -> bool:
        return self.lib is not None

    def new_encoder(self, bitrate_bps: int = 8000):
        if not self.lib:
            return None
        err = ctypes.c_int(0)
        enc = self.lib.opus_encoder_create(OPUS_SAMPLE_RATE, OPUS_CHANNELS, OPUS_APPLICATION_VOIP, ctypes.byref(err))
        if err.value != 0 or not enc:
            return None
        self.lib.opus_encoder_ctl(enc, OPUS_SET_BITRATE_REQUEST, bitrate_bps)
        self.lib.opus_encoder_ctl(enc, OPUS_SET_SIGNAL_REQUEST, OPUS_SIGNAL_VOICE)
        self.lib.opus_encoder_ctl(enc, OPUS_SET_INBAND_FEC_REQUEST, 1)
        return enc

    def new_decoder(self):
        if not self.lib:
            return None
        err = ctypes.c_int(0)
        dec = self.lib.opus_decoder_create(OPUS_SAMPLE_RATE, OPUS_CHANNELS, ctypes.byref(err))
        return dec if err.value == 0 and dec else None

    def encode_60ms(self, enc, pcm_int16_bytes: bytes) -> bytes:
        if not self.lib or not enc or len(pcm_int16_bytes) != OPUS_FRAME_SAMPLES * 2:
            return b""
        pcm_arr = (ctypes.c_int16 * OPUS_FRAME_SAMPLES).from_buffer_copy(pcm_int16_bytes)
        out_buf = (ctypes.c_ubyte * 180)()
        n = self.lib.opus_encode(enc, pcm_arr, OPUS_FRAME_SAMPLES, out_buf, 180)
        return bytes(out_buf[:n]) if n > 0 else b""

    def decode_60ms(self, dec, opus_bytes: bytes) -> bytes:
        if not self.lib or not dec or not opus_bytes:
            return b""
        in_arr = (ctypes.c_ubyte * len(opus_bytes)).from_buffer_copy(opus_bytes)
        pcm_out = (ctypes.c_int16 * OPUS_FRAME_SAMPLES)()
        samples = self.lib.opus_decode(dec, in_arr, len(opus_bytes), pcm_out, OPUS_FRAME_SAMPLES, 0)
        if samples <= 0:
            return b""
        return ctypes.string_at(pcm_out, samples * 2)

    def destroy_encoder(self, enc) -> None:
        if self.lib and enc:
            self.lib.opus_encoder_destroy(enc)

    def destroy_decoder(self, dec) -> None:
        if self.lib and dec:
            self.lib.opus_decoder_destroy(dec)


OPUS = NativeLibOpus()


class LocalSttEngine:
    """
    Pluggable speech-to-text engine:
    1. Fast OpenAI-compatible HTTP API (`YODEL_STT_API_KEY` or `OPENAI_API_KEY`, default
       `https://api.openai.com/v1/audio/transcriptions` with `gpt-4o-mini-transcribe` — ~250–450 ms).
    2. Automatic offline CPU fallback (`faster-whisper` int8, `beam_size=1`) when no API key is
       configured or if the remote endpoint is unreachable.
    """

    DEFAULT_API_URL = "https://api.openai.com/v1/audio/transcriptions"
    DEFAULT_API_MODEL = "gpt-4o-mini-transcribe"

    def __init__(self) -> None:
        self.model_name = os.environ.get("YODEL_STT_MODEL", "small.en")
        self.cache_dir = os.environ.get("YODEL_STT_CACHE", "/data/stt-models")
        self.api_url = (os.environ.get("YODEL_STT_API_URL") or self.DEFAULT_API_URL).strip()
        self.api_key = (os.environ.get("YODEL_STT_API_KEY") or os.environ.get("OPENAI_API_KEY") or "").strip()
        self.api_model = (os.environ.get("YODEL_STT_API_MODEL") or self.DEFAULT_API_MODEL).strip()
        try:
            self.api_timeout = float(os.environ.get("YODEL_STT_API_TIMEOUT", "8.0") or "8.0")
        except ValueError:
            self.api_timeout = 8.0
        self._api_transcriber = None  # injectable hook for tests: (wav_bytes, model) -> str
        self._model = None
        self._lock = threading.Lock()
        self.status = f"ready:api:{self.api_model}" if self.fast_api_enabled else "loading"

    @property
    def fast_api_enabled(self) -> bool:
        return bool(self.api_key or self._api_transcriber is not None)

    def provider_info(self) -> dict:
        return {
            "fast": self.fast_api_enabled,
            "mode": "api" if self.fast_api_enabled else "local",
            "model": self.api_model if self.fast_api_enabled else self.model_name,
            "status": self.status,
        }

    def preload(self) -> None:
        if self.fast_api_enabled:
            self.status = f"ready:api:{self.api_model}"
            return
        threading.Thread(target=self._ensure_loaded, daemon=True).start()

    @staticmethod
    def _encode_wav_16k_mono_pcm16(pcm16_bytes: bytes) -> bytes:
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(16000)
            wf.writeframes(pcm16_bytes)
        return buf.getvalue()

    @staticmethod
    def _encode_wav_16k_mono(audio_16k_f32) -> bytes:
        pcm16 = np.clip(audio_16k_f32 * 32767.0, -32768.0, 32767.0).astype("<i2").tobytes()
        return LocalSttEngine._encode_wav_16k_mono_pcm16(pcm16)

    @staticmethod
    def _prepare_16k_pcm_no_numpy(pcm_bytes: bytes) -> Optional[bytes]:
        import array
        import math

        samples = array.array("h")
        samples.frombytes(pcm_bytes[: (len(pcm_bytes) // 2) * 2])
        trim = (len(samples) // 3) * 3
        if trim < 4800:
            return None
        down = [(samples[i] + samples[i + 1] + samples[i + 2]) / (3.0 * 32768.0) for i in range(0, trim, 3)]
        mean = sum(down) / len(down)
        centered = [x - mean for x in down]
        peak = max(abs(x) for x in centered)
        rms = math.sqrt(sum(x * x for x in centered) / len(centered))
        if peak < 0.015 or rms < 0.003:
            return None
        gain = min(10.0, 0.72 / peak) if peak > 0 else 1.0
        scale = gain if gain > 1.05 else 1.0
        out = array.array("h", (max(-32768, min(32767, int(x * scale * 32767.0))) for x in centered))
        return out.tobytes()

    def _post_openai_compatible_stt(self, wav_bytes: bytes) -> Optional[str]:
        if self._api_transcriber is not None:
            return self._api_transcriber(wav_bytes, self.api_model)
        if not self.api_key:
            return None
        boundary = f"----YodelSttBoundary{uuid.uuid4().hex}"
        crlf = b"\r\n"
        parts: list[bytes] = []

        def add_field(name: str, val: str) -> None:
            parts.append(
                f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{val}\r\n".encode("utf-8")
            )

        add_field("model", self.api_model)
        add_field("language", "en")
        add_field("response_format", "json")
        add_field("prompt", "Short push-to-talk voice radio clip.")
        parts.append(
            (
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="file"; filename="clip.wav"\r\n'
                f"Content-Type: audio/wav\r\n\r\n"
            ).encode("utf-8")
            + wav_bytes
            + crlf
        )
        parts.append(f"--{boundary}--\r\n".encode("utf-8"))
        body = b"".join(parts)

        req = urllib.request.Request(
            self.api_url,
            data=body,
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "Accept": "application/json",
                "User-Agent": "YodelBaseSTT/1.0",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=self.api_timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8") or "{}")
        return str(payload.get("text") or "").strip()

    def _ensure_loaded(self):
        if self._model is not None:
            return self._model
        with self._lock:
            if self._model is not None:
                return self._model
            try:
                from faster_whisper import WhisperModel
                os.makedirs(self.cache_dir, exist_ok=True)
                self._model = WhisperModel(
                    self.model_name,
                    device="cpu",
                    compute_type="int8",
                    cpu_threads=min(6, os.cpu_count() or 4),
                    download_root=self.cache_dir,
                )
                self.status = f"ready:{self.model_name}"
            except Exception as e:
                self.status = f"unavailable:{type(e).__name__}"
                print(f"[yodel-base] STT load failed: {e}", flush=True)
            return self._model

    def transcribe_pcm48k(self, pcm_bytes: bytes) -> Optional[dict]:
        if len(pcm_bytes) < 2880 * 2 * 3:
            return None
        if np is None and not self.fast_api_enabled:
            return None
        try:
            audio_16k = None
            wav_bytes = None
            if np is not None:
                samples = np.frombuffer(pcm_bytes, dtype=np.int16)
                trim = (len(samples) // 3) * 3
                if trim < 4800:
                    return None
                audio_16k = samples[:trim].reshape(-1, 3).mean(axis=1).astype(np.float32) / 32768.0
                audio_16k -= float(np.mean(audio_16k))
                peak = float(np.max(np.abs(audio_16k)))
                rms = float(np.sqrt(np.mean(audio_16k * audio_16k)))
                if peak < 0.015 or rms < 0.003:
                    return None
                # Gentle peak normalization for arm's-length phone recordings (capped at 10x gain)
                gain = min(10.0, 0.72 / peak)
                if gain > 1.05:
                    audio_16k = np.clip(audio_16k * gain, -1.0, 1.0)
            else:
                pcm16 = self._prepare_16k_pcm_no_numpy(pcm_bytes)
                if pcm16 is None:
                    return None
                wav_bytes = self._encode_wav_16k_mono_pcm16(pcm16)

            # Fast OpenAI-compatible remote STT path (~250-450 ms)
            if self.fast_api_enabled:
                t0 = time.monotonic()
                try:
                    if wav_bytes is None:
                        wav_bytes = self._encode_wav_16k_mono(audio_16k)
                    text = (self._post_openai_compatible_stt(wav_bytes) or "").strip()
                    latency_ms = int(round((time.monotonic() - t0) * 1000))
                    low = text.lower().strip(".!?, ")
                    if not low or low in ("thank you", "thanks for watching", "you", "bye", "mbc"):
                        return {"unclear": True, "confidence": 0, "text": "", "wireText": "", "words": [], "provider": "api", "latencyMs": latency_ms}
                    clean = text[:160]
                    words = [{"w": tok, "p": 0.96, "unintelligible": False} for tok in clean.split()[:48]]
                    return {
                        "unclear": False,
                        "confidence": 96,
                        "lowConfidence": False,
                        "text": clean,
                        "wireText": clean,
                        "words": words,
                        "provider": "api",
                        "model": self.api_model,
                        "latencyMs": latency_ms,
                    }
                except Exception as api_err:
                    print(f"[yodel-base] Fast STT API error (falling back to local CPU): {api_err}", flush=True)

            if np is None or audio_16k is None:
                return None
            model = self._ensure_loaded()
            if model is None:
                return None

            with self._lock:
                segments, _ = model.transcribe(
                    audio_16k,
                    language="en",
                    beam_size=1,
                    vad_filter=True,
                    word_timestamps=True,
                    condition_on_previous_text=False,
                    no_speech_threshold=0.55,
                    log_prob_threshold=-1.05,
                    compression_ratio_threshold=2.2,
                )
                seg_list = list(segments)

            words_out = []
            raw_parts = []
            wire_parts = []
            in_unintelligible_run = False

            def push_token(tok: str, prob: float) -> None:
                nonlocal in_unintelligible_run
                if prob < 0.40:
                    if not in_unintelligible_run:
                        words_out.append({"w": "[… unintelligible …]", "p": round(prob, 2), "unintelligible": True})
                        raw_parts.append("[… unintelligible …]")
                        wire_parts.append("[… unintelligible …]")
                        in_unintelligible_run = True
                else:
                    in_unintelligible_run = False
                    words_out.append({"w": tok, "p": round(prob, 2), "unintelligible": False})
                    raw_parts.append(tok)
                    if prob < 0.72:
                        wire_parts.append(f"~{tok}~")
                    else:
                        wire_parts.append(tok)

            for seg in seg_list:
                if getattr(seg, "no_speech_prob", 0.0) > 0.58:
                    continue
                if getattr(seg, "compression_ratio", 1.0) > 2.3:
                    continue
                if getattr(seg, "avg_logprob", 0.0) < -1.15:
                    continue
                seg_words = getattr(seg, "words", None) or []
                if seg_words:
                    for w in seg_words:
                        tok = (w.word or "").strip()
                        if not tok:
                            continue
                        prob = float(max(0.0, min(1.0, getattr(w, "probability", 0.8))))
                        push_token(tok, prob)
                else:
                    t = seg.text.strip()
                    if t:
                        p = float(max(0.0, min(1.0, np.exp(getattr(seg, "avg_logprob", -0.3)))))
                        for tok in t.split():
                            push_token(tok, p)

            intelligible = [x for x in words_out if not x.get("unintelligible")]
            clean_text = " ".join(raw_parts).strip()
            low = clean_text.lower().strip(".!?, ")
            if not intelligible:
                return {"unclear": True, "confidence": 0, "text": "", "wireText": "", "words": []}
            if low in ("", "thank you", "thanks for watching", "you", "bye", "mbc", "uh", "um", "hmm", "okay", "yeah"):
                if len(intelligible) <= 2 and (sum(x["p"] for x in intelligible) / len(intelligible) < 0.75):
                    return {"unclear": True, "confidence": 0, "text": "", "wireText": "", "words": []}

            avg_prob = sum(x["p"] for x in words_out) / len(words_out)
            conf_pct = int(round(avg_prob * 100))
            if conf_pct < 38:
                return {"unclear": True, "confidence": conf_pct, "text": "", "wireText": "", "words": []}

            wire_text = " ".join(wire_parts).strip()[:160]
            return {
                "unclear": False,
                "confidence": conf_pct,
                "lowConfidence": conf_pct < 78,
                "text": clean_text[:160],
                "wireText": wire_text,
                "words": words_out[:48],
            }
        except Exception as e:
            print(f"[yodel-base] STT transcribe error: {e}", flush=True)
            return None


STT = LocalSttEngine()


def compute_crew_topic_hex(passphrase: str) -> str:
    root = hashlib.sha256(f"yodel-crew-root:{passphrase}".encode("utf-8")).digest()
    return hmac.new(root, b"yodel-uplink-v1", hashlib.sha256).digest()[:16].hex()


_PBKDF2_CACHE: Dict[str, bytes] = {}


def derive_master_key_pbkdf2(passphrase: str) -> bytes:
    cached = _PBKDF2_CACHE.get(passphrase)
    if cached is not None:
        return cached
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        passphrase.encode("utf-8"),
        b"yodel-kdf-v3-salt",
        100_000,
        dklen=32,
    )
    if len(_PBKDF2_CACHE) > 32:
        _PBKDF2_CACHE.clear()
    _PBKDF2_CACHE[passphrase] = derived
    return derived


def derive_room_key(passphrase: str, room_id: int) -> bytes:
    """Hardened Wire v3 KDF: cached PBKDF2-HMAC-SHA256 (100k) -> RFC 5869 HKDF-SHA256 room key."""
    master = derive_master_key_pbkdf2(passphrase)
    prk = hmac.new(b"\x00" * 32, master, hashlib.sha256).digest()
    info = f"yodel-v3-room:{room_id & 0xFFFF}:0".encode("utf-8") + b"\x01"
    return hmac.new(prk, info, hashlib.sha256).digest()


def build_header(pkt_type: int, room_id: int, sender_id: int, clip_id: int, salt: int, max_hops: int = 2) -> bytes:
    b0 = ((PROTO_VERSION & 0x0F) << 4) | (pkt_type & 0x0F)
    b7 = max_hops & 0x0F
    return struct.pack(">BHHHBI", b0, room_id & 0xFFFF, sender_id & 0xFFFF, clip_id & 0xFFFF, b7, salt & 0xFFFFFFFF)


def build_nonce(pkt_type: int, room_id: int, sender_id: int, clip_id: int, salt: int) -> bytes:
    return struct.pack(">HHHBBI", room_id & 0xFFFF, sender_id & 0xFFFF, clip_id & 0xFFFF, pkt_type & 0xFF, 0, salt & 0xFFFFFFFF)


def seal_packet(passphrase: str, pkt_type: int, room_id: int, sender_id: int, clip_id: int, payload: bytes, salt: int) -> bytes:
    hdr = build_header(pkt_type, room_id, sender_id, clip_id, salt)
    aad = bytearray(hdr)
    aad[7] &= 0x0F
    enc = Cipher(algorithms.AES(derive_room_key(passphrase, room_id)), modes.GCM(build_nonce(pkt_type, room_id, sender_id, clip_id, salt), min_tag_length=12)).encryptor()
    enc.authenticate_additional_data(bytes(aad))
    ct = enc.update(payload) + enc.finalize()
    return hdr + ct + enc.tag[:12]


def open_packet(passphrase: str, wire: bytes):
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
            algorithms.AES(derive_room_key(passphrase, room_id)),
            modes.GCM(build_nonce(pkt_type, room_id, sender_id, clip_id, salt), wire[-12:], min_tag_length=12),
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


@dataclass(eq=False)
class ConsoleSession:
    ws: web.WebSocketResponse
    passphrase: str = "open-mesh"
    topic: str = ""
    callsign: str = "BASE-DESK"
    room_id: int = 101
    participation_mode: str = "LIVE"
    sender_id: int = field(default_factory=lambda: secrets.randbelow(0xFFFD) + 1)
    clip_counter: int = field(default_factory=lambda: secrets.randbelow(0x7000) + 100)
    nonce_counter: int = field(default_factory=lambda: secrets.randbelow(900_000) + 1000)
    encoder: object = None
    decoder: object = None
    active_clip_id: Optional[int] = None
    active_frame_idx: int = 0
    active_tx_pcm: List[bytes] = field(default_factory=list)
    tx_started_ms: float = 0.0
    device_cert_bytes: Optional[bytes] = None
    peers: Dict[int, str] = field(default_factory=dict)
    media_chunks: Dict[tuple, Dict[int, bytes]] = field(default_factory=dict)
    rx_clip_pcm: Dict[Tuple[int, int, int], List[bytes]] = field(default_factory=dict)
    transcribed_clips: Set[Tuple[int, int, int]] = field(default_factory=set)
    stt_scheduled: Set[Tuple[int, int, int]] = field(default_factory=set)


class CrewBroker:
    """In-memory blind packet router + bounded 6h packet cache per crewTopic."""

    def __init__(self) -> None:
        self.raw_clients: Dict[str, Set[web.WebSocketResponse]] = {}
        self.console_clients: Dict[str, Set[ConsoleSession]] = {}
        self.recent_packets: Dict[str, deque] = {}
        self.public_channels: Dict[int, dict] = {}
        self.total_relayed: int = 0
        self._wire_observers: List = []

    def add_wire_observer(self, cb) -> None:
        if cb not in self._wire_observers:
            self._wire_observers.append(cb)

    def remove_wire_observer(self, cb) -> None:
        if cb in self._wire_observers:
            self._wire_observers.remove(cb)

    async def set_public_channel(self, room_id: int, name: str, is_public: bool, callsign: str) -> None:
        if is_public:
            self.public_channels[room_id] = {
                "id": room_id,
                "name": name[:24],
                "hostCallsign": callsign[:16],
                "updatedAt": int(time.time() * 1000),
            }
        else:
            self.public_channels.pop(room_id, None)
        payload = {"kind": "public_channels", "channels": list(self.public_channels.values())}
        for group in list(self.console_clients.values()):
            for sess in list(group):
                if not sess.ws.closed:
                    try:
                        await sess.ws.send_json(payload)
                    except Exception:
                        pass

    def add_raw(self, topic: str, ws: web.WebSocketResponse) -> None:
        self.raw_clients.setdefault(topic, set()).add(ws)

    def remove_raw(self, topic: str, ws: web.WebSocketResponse) -> None:
        s = self.raw_clients.get(topic)
        if s:
            s.discard(ws)
            if not s:
                self.raw_clients.pop(topic, None)

    def add_console(self, topic: str, sess: ConsoleSession) -> None:
        self.console_clients.setdefault(topic, set()).add(sess)

    def remove_console(self, topic: str, sess: ConsoleSession) -> None:
        s = self.console_clients.get(topic)
        if s:
            s.discard(sess)
            if not s:
                self.console_clients.pop(topic, None)

    async def broadcast_wire(
        self,
        topic: str,
        wire: bytes,
        exclude_raw: Optional[web.WebSocketResponse] = None,
        exclude_console: Optional[ConsoleSession] = None,
        source: str = "ip",
    ) -> None:
        self.total_relayed += 1
        q = self.recent_packets.setdefault(topic, deque(maxlen=400))
        q.append((time.time(), wire))

        dead_raw = []
        for client in list(self.raw_clients.get(topic, ())):
            if client is exclude_raw:
                continue
            try:
                await client.send_bytes(wire)
            except Exception:
                dead_raw.append(client)
        for d in dead_raw:
            self.remove_raw(topic, d)

        dead_con = []
        for sess in list(self.console_clients.get(topic, ())):
            if sess is exclude_console:
                continue
            try:
                await deliver_wire_to_console(sess, wire)
            except Exception:
                dead_con.append(sess)
        for d in dead_con:
            self.remove_console(topic, d)

        for obs in list(self._wire_observers):
            try:
                await obs(topic, wire, source)
            except TypeError:
                await obs(topic, wire)
            except Exception as exc:
                print(f"[yodel-base] wire observer error: {exc}", flush=True)


BROKER = CrewBroker()


async def deliver_wire_to_console(sess: ConsoleSession, wire: bytes) -> None:
    opened = open_packet(sess.passphrase, wire)
    if not opened:
        return
    hdr, pt = opened
    ptype = hdr["type"]
    sid = hdr["sender_id"]
    callsign = sess.peers.get(sid, f"NODE-{sid:04X}")

    if ptype == TYPE_BEACON and len(pt) >= 2:
        batt = pt[0]
        nlen = min(pt[1], len(pt) - 2)
        name = pt[2 : 2 + nlen].decode("utf-8", errors="replace").strip() or callsign
        sess.peers[sid] = name
        lat = lon = alt = None
        rest = pt[2 + nlen :]
        flags = rest[0] if rest else 0
        is_idle = bool(flags & BEACON_FLAG_IDLE)
        if len(rest) >= 11 and (flags & BEACON_FLAG_GPS):
            lat_e7, lon_e7, alt_m = struct.unpack(">iih", rest[1:11])
            lat, lon, alt = lat_e7 / 1e7, lon_e7 / 1e7, alt_m
        await sess.ws.send_json({
            "kind": "beacon",
            "senderId": sid,
            "callsign": name,
            "batteryPct": batt,
            "isIdle": is_idle,
            "presenceMode": "IDLE" if is_idle else "LIVE",
            "lat": lat,
            "lon": lon,
            "altM": alt,
            "roomId": hdr["room_id"],
        })
    elif ptype == TYPE_CLIP_FRAME and len(pt) >= 4:
        codec_id, frame_idx, flags = struct.unpack(">BHB", pt[:4])
        is_repair = bool(flags & 0x01)
        frame_data = pt[4:]
        if not is_repair and codec_id in (CODEC_OPUS_8K, 5) and sess.decoder:
            pcm = OPUS.decode_60ms(sess.decoder, frame_data)
            if pcm:
                ckey = (hdr["room_id"], sid, hdr["clip_id"])
                buf = sess.rx_clip_pcm.setdefault(ckey, [])
                if len(buf) < 500:
                    buf.append(pcm)
                await sess.ws.send_bytes(b"PCM0" + pcm)
        await sess.ws.send_json({
            "kind": "clip_frame",
            "senderId": sid,
            "callsign": callsign,
            "roomId": hdr["room_id"],
            "clipId": hdr["clip_id"],
            "frameIndex": frame_idx,
            "bytes": len(frame_data),
            "isRepair": is_repair,
        })
    elif ptype == TYPE_CLIP_END and len(pt) >= 5:
        _, total_frames, duration_ms = struct.unpack(">BHH", pt[:5])
        ckey = (hdr["room_id"], sid, hdr["clip_id"])
        await sess.ws.send_json({
            "kind": "clip_end",
            "senderId": sid,
            "callsign": callsign,
            "roomId": hdr["room_id"],
            "clipId": hdr["clip_id"],
            "totalFrames": total_frames,
            "durationMs": duration_ms,
        })
        if ckey not in sess.stt_scheduled and ckey not in sess.transcribed_clips and sess.rx_clip_pcm.get(ckey):
            # If the server's invited BackgroundSttBot already handles this topic, avoid duplicate STT work
            bg_active = False
            try:
                from yodel_django.background_stt import BACKGROUND_STT
                bg_active = BACKGROUND_STT.is_topic_active(sess.topic)
            except Exception:
                bg_active = False
            if not bg_active:
                sess.stt_scheduled.add(ckey)
                asyncio.create_task(maybe_fallback_stt_for_rx_clip(sess, ckey, callsign))
    elif ptype == TYPE_CLIP_TRANSCRIPT and len(pt) >= 1:
        tlen = min(pt[0], len(pt) - 1)
        text = pt[1 : 1 + tlen].decode("utf-8", errors="replace")
        ckey = (hdr["room_id"], sid, hdr["clip_id"])
        sess.transcribed_clips.add(ckey)
        sess.rx_clip_pcm.pop(ckey, None)
        await sess.ws.send_json({
            "kind": "transcript",
            "senderId": sid,
            "callsign": callsign,
            "roomId": hdr["room_id"],
            "clipId": hdr["clip_id"],
            "text": text,
        })
    elif ptype == TYPE_LOCATION_PIN and len(pt) >= 11:
        lat_e7, lon_e7, alt_m, llen = struct.unpack(">iihB", pt[:11])
        label = pt[11 : 11 + llen].decode("utf-8", errors="replace")
        await sess.ws.send_json({
            "kind": "pin",
            "senderId": sid,
            "callsign": callsign,
            "roomId": hdr["room_id"],
            "lat": lat_e7 / 1e7,
            "lon": lon_e7 / 1e7,
            "altM": alt_m,
            "label": label,
        })
    elif ptype == TYPE_MEDIA_CHUNK and len(pt) >= 4:
        fmt_id, chunk_idx, _ = struct.unpack(">BHB", pt[:4])
        mkey = (hdr["room_id"], sid, hdr["clip_id"])
        sess.media_chunks.setdefault(mkey, {})[chunk_idx] = pt[4:]
    elif ptype == TYPE_MEDIA_END and len(pt) >= 17:
        fmt_id, flags, total_chunks, total_bytes, width, height, crc_val, clen = struct.unpack(">BBHIHHIB", pt[:17])
        caption = pt[17 : 17 + clen].decode("utf-8", errors="replace")
        mkey = (hdr["room_id"], sid, hdr["clip_id"])
        chunks = sess.media_chunks.get(mkey, {})
        if len(chunks) >= total_chunks and all(i in chunks for i in range(total_chunks)):
            raw = b"".join(chunks[i] for i in range(total_chunks))
            if len(raw) == total_bytes and (zlib.crc32(raw) & 0xFFFFFFFF) == crc_val:
                mime = {1: "image/webp", 2: "image/avif", 3: "image/jpeg"}.get(fmt_id, "image/webp")
                await sess.ws.send_json({
                    "kind": "photo",
                    "senderId": sid,
                    "callsign": callsign,
                    "roomId": hdr["room_id"],
                    "clipId": hdr["clip_id"],
                    "width": width,
                    "height": height,
                    "bytes": total_bytes,
                    "tier": "HD" if (flags & 0x02) else "LORA",
                    "caption": caption,
                    "dataUrl": f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}",
                })
                sess.media_chunks.pop(mkey, None)


async def maybe_fallback_stt_for_rx_clip(sess: ConsoleSession, ckey: Tuple[int, int, int], callsign: str) -> None:
    """Wait briefly for background/device transcript; if missing, run server STT."""
    try:
        # When fast API STT is enabled, let BACKGROUND_STT handle hosted crews immediately (3.5s safety net);
        # otherwise use a snappy 0.4s wait on fast API or 2.0s on local CPU.
        wait_s = 2.0
        try:
            from yodel_django.background_stt import BACKGROUND_STT
            if BACKGROUND_STT.is_topic_active(sess.topic):
                wait_s = 3.5
            elif STT.fast_api_enabled:
                wait_s = 0.25
        except Exception:
            if STT.fast_api_enabled:
                wait_s = 0.25
        await asyncio.sleep(wait_s)
        if ckey in sess.transcribed_clips:
            sess.rx_clip_pcm.pop(ckey, None)
            return
        chunks = sess.rx_clip_pcm.pop(ckey, None)
        if not chunks:
            return
        pcm_all = b"".join(chunks)
        res = await asyncio.to_thread(STT.transcribe_pcm48k, pcm_all)
        if not res or ckey in sess.transcribed_clips:
            return
        sess.transcribed_clips.add(ckey)
        room_id, orig_sender_id, clip_id = ckey
        if res.get("unclear"):
            if not sess.ws.closed:
                await sess.ws.send_json({
                    "kind": "transcript",
                    "senderId": orig_sender_id,
                    "callsign": callsign,
                    "roomId": room_id,
                    "clipId": clip_id,
                    "unclear": True,
                    "confidence": res.get("confidence", 0),
                    "text": "",
                    "source": "base-stt",
                })
            return
        wire_text = res["wireText"]
        raw_t = wire_text.encode("utf-8")[:160]
        pl = struct.pack(">B", len(raw_t)) + raw_t
        for _ in range(2):
            sess.nonce_counter += 1
            wire = seal_packet(sess.passphrase, TYPE_CLIP_TRANSCRIPT, room_id, orig_sender_id, clip_id, pl, sess.nonce_counter)
            await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
        if not sess.ws.closed:
            await sess.ws.send_json({
                "kind": "transcript",
                "senderId": orig_sender_id,
                "callsign": callsign,
                "roomId": room_id,
                "clipId": clip_id,
                "text": res["text"],
                "wireText": wire_text,
                "confidence": res["confidence"],
                "lowConfidence": res["lowConfidence"],
                "words": res["words"],
                "source": "base-stt",
            })
    except Exception as e:
        print(f"[yodel-base] rx STT fallback err: {e}", flush=True)


async def transcribe_and_broadcast_tx(sess: ConsoleSession, room_id: int, clip_id: int, pcm_chunks: List[bytes]) -> None:
    """Run offline Yodel Base STT on a browser console TX clip and broadcast CLIP_TRANSCRIPT."""
    try:
        pcm_all = b"".join(pcm_chunks)
        res = await asyncio.to_thread(STT.transcribe_pcm48k, pcm_all)
        if not res:
            return
        if res.get("unclear"):
            if not sess.ws.closed:
                await sess.ws.send_json({
                    "kind": "transcript",
                    "senderId": sess.sender_id,
                    "callsign": sess.callsign,
                    "roomId": room_id,
                    "clipId": clip_id,
                    "unclear": True,
                    "confidence": res.get("confidence", 0),
                    "text": "",
                    "isSelf": True,
                    "source": "base-stt",
                })
            return
        wire_text = res["wireText"]
        raw_t = wire_text.encode("utf-8")[:160]
        pl = struct.pack(">B", len(raw_t)) + raw_t
        for _ in range(2):
            sess.nonce_counter += 1
            wire = seal_packet(sess.passphrase, TYPE_CLIP_TRANSCRIPT, room_id, sess.sender_id, clip_id, pl, sess.nonce_counter)
            await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
        if not sess.ws.closed:
            await sess.ws.send_json({
                "kind": "transcript",
                "senderId": sess.sender_id,
                "callsign": sess.callsign,
                "roomId": room_id,
                "clipId": clip_id,
                "text": res["text"],
                "wireText": wire_text,
                "confidence": res["confidence"],
                "lowConfidence": res["lowConfidence"],
                "words": res["words"],
                "isSelf": True,
                "source": "base-stt",
            })
    except Exception as e:
        print(f"[yodel-base] tx STT err: {e}", flush=True)


async def handle_healthz(_request: web.Request) -> web.Response:
    return web.json_response({
        "ok": True,
        "service": "yodel-base",
        "serverName": SERVER_NAME,
        "opus": OPUS.available,
        "stt": STT.status,
        "topics": len(set(BROKER.raw_clients.keys()) | set(BROKER.console_clients.keys())),
        "rawClients": sum(len(v) for v in BROKER.raw_clients.values()),
        "consoleClients": sum(len(v) for v in BROKER.console_clients.values()),
        "publicChannels": list(BROKER.public_channels.values()),
        "packetsRelayed": BROKER.total_relayed,
    })


async def handle_server_info(_request: web.Request) -> web.Response:
    return web.json_response({
        "serverName": SERVER_NAME,
        "publicChannels": list(BROKER.public_channels.values()),
        "stt": STT.status,
        "opus": OPUS.available,
    })


async def handle_index(_request: web.Request) -> web.FileResponse:
    return web.FileResponse(STATIC_DIR / "index.html")


async def handle_raw_ws(request: web.Request) -> web.WebSocketResponse:
    topic = request.query.get("topic", "").strip().lower()
    if len(topic) < 16 or len(topic) > 64 or not all(c in "0123456789abcdef" for c in topic):
        return web.Response(status=400, text="Missing or invalid hex topic")
    ws = web.WebSocketResponse(heartbeat=20.0, max_msg_size=1024 * 1024)
    await ws.prepare(request)
    BROKER.add_raw(topic, ws)
    try:
        async for msg in ws:
            if msg.type == WSMsgType.BINARY and len(msg.data) >= 24:
                await BROKER.broadcast_wire(topic, msg.data, exclude_raw=ws)
    finally:
        BROKER.remove_raw(topic, ws)
    return ws


async def handle_console_ws(request: web.Request) -> web.WebSocketResponse:
    ws = web.WebSocketResponse(heartbeat=20.0, max_msg_size=2 * 1024 * 1024)
    await ws.prepare(request)
    sess = ConsoleSession(
        ws=ws,
        encoder=OPUS.new_encoder(8000),
        decoder=OPUS.new_decoder(),
    )
    sess.topic = compute_crew_topic_hex(sess.passphrase)
    BROKER.add_console(sess.topic, sess)
    await ws.send_json({
        "kind": "ready",
        "serverName": SERVER_NAME,
        "opusAvailable": OPUS.available,
        "sttStatus": STT.status,
        "senderId": sess.sender_id,
        "topic": sess.topic,
        "rawClients": len(BROKER.raw_clients.get(sess.topic, ())),
        "publicChannels": list(BROKER.public_channels.values()),
    })

    try:
        async for msg in ws:
            if msg.type == WSMsgType.TEXT:
                data = json.loads(msg.data)
                act = data.get("action")
                if act == "configure":
                    BROKER.remove_console(sess.topic, sess)
                    sess.passphrase = str(data.get("passphrase", "open-mesh") or "open-mesh")
                    sess.callsign = str(data.get("callsign", "BASE-DESK") or "BASE-DESK")[:16]
                    sess.room_id = int(data.get("roomId", 101))
                    sess.topic = compute_crew_topic_hex(sess.passphrase)
                    BROKER.add_console(sess.topic, sess)
                    await send_console_beacon(sess, data.get("lat"), data.get("lon"), data.get("altM"))
                    await ws.send_json({
                        "kind": "configured",
                        "topic": sess.topic,
                        "callsign": sess.callsign,
                        "roomId": sess.room_id,
                        "sttStatus": STT.status,
                        "rawClients": len(BROKER.raw_clients.get(sess.topic, ())),
                    })
                elif act == "ptt_start":
                    sess.clip_counter = (sess.clip_counter + 1) & 0x7FFF or 1
                    sess.active_clip_id = sess.clip_counter
                    sess.active_frame_idx = 0
                    sess.active_tx_pcm = []
                    sess.tx_started_ms = time.time() * 1000.0
                elif act == "ptt_stop":
                    if sess.active_clip_id is not None and sess.active_frame_idx > 0:
                        clip_id = sess.active_clip_id
                        room_id = sess.room_id
                        dur_ms = max(60, int(time.time() * 1000.0 - sess.tx_started_ms))
                        end_pl = struct.pack(">BHH", CODEC_OPUS_8K, sess.active_frame_idx, min(dur_ms, 65000))
                        for _ in range(2):
                            sess.nonce_counter += 1
                            wire = seal_packet(sess.passphrase, TYPE_CLIP_END, room_id, sess.sender_id, clip_id, end_pl, sess.nonce_counter)
                            await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                        await ws.send_json({
                            "kind": "tx_done",
                            "clipId": clip_id,
                            "roomId": room_id,
                            "frames": sess.active_frame_idx,
                            "durationMs": dur_ms,
                        })
                        if sess.active_tx_pcm:
                            asyncio.create_task(transcribe_and_broadcast_tx(sess, room_id, clip_id, list(sess.active_tx_pcm)))
                    sess.active_clip_id = None
                    sess.active_tx_pcm = []
                elif act == "text":
                    txt = str(data.get("text", "")).strip()[:160]
                    if txt:
                        sess.clip_counter = (sess.clip_counter + 1) & 0x7FFF or 1
                        raw_t = txt.encode("utf-8")[:160]
                        pl = struct.pack(">B", len(raw_t)) + raw_t
                        sess.nonce_counter += 1
                        wire = seal_packet(sess.passphrase, TYPE_CLIP_TRANSCRIPT, sess.room_id, sess.sender_id, sess.clip_counter, pl, sess.nonce_counter)
                        await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                elif act == "pin":
                    lat = float(data.get("lat", 0.0))
                    lon = float(data.get("lon", 0.0))
                    alt_m = int(data.get("altM", 0))
                    label = str(data.get("label", "Rally Point")).strip()[:48] or "Rally Point"
                    raw_l = label.encode("utf-8")[:48]
                    pl = struct.pack(">iihB", int(round(lat * 1e7)), int(round(lon * 1e7)), max(-32000, min(32000, alt_m)), len(raw_l)) + raw_l
                    sess.nonce_counter += 1
                    wire = seal_packet(sess.passphrase, TYPE_LOCATION_PIN, sess.room_id, sess.sender_id, 0, pl, sess.nonce_counter)
                    await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                elif act == "photo":
                    b64 = str(data.get("base64", ""))
                    raw = base64.b64decode(b64) if b64 else b""
                    if 0 < len(raw) <= 512 * 1024:
                        fmt_id = int(data.get("formatId", 1))
                        width = int(data.get("width", 640))
                        height = int(data.get("height", 480))
                        caption = str(data.get("caption", "")).strip()[:80]
                        sess.clip_counter = (sess.clip_counter + 1) & 0x7FFF or 1
                        clip_id = sess.clip_counter
                        chunk_sz = 180
                        chunks = [raw[i : i + chunk_sz] for i in range(0, len(raw), chunk_sz)]
                        is_hd = len(raw) > 5120
                        flags = 0x02 if is_hd else 0x00
                        for idx, ch in enumerate(chunks):
                            pl = struct.pack(">BHB", fmt_id, idx, flags) + ch
                            sess.nonce_counter += 1
                            wire = seal_packet(sess.passphrase, TYPE_MEDIA_CHUNK, sess.room_id, sess.sender_id, clip_id, pl, sess.nonce_counter)
                            await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                        crc_val = zlib.crc32(raw) & 0xFFFFFFFF
                        raw_c = caption.encode("utf-8")[:80]
                        end_pl = struct.pack(">BBHIHHIB", fmt_id, flags, len(chunks), len(raw), width, height, crc_val, len(raw_c)) + raw_c
                        for _ in range(2):
                            sess.nonce_counter += 1
                            wire = seal_packet(sess.passphrase, TYPE_MEDIA_END, sess.room_id, sess.sender_id, clip_id, end_pl, sess.nonce_counter)
                            await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
                elif act == "set_channel_visibility":
                    rid = int(data.get("roomId", sess.room_id))
                    rname = str(data.get("name", f"#{rid}")).strip()[:24] or f"#{rid}"
                    is_pub = bool(data.get("isPublic", False))
                    await BROKER.set_public_channel(rid, rname, is_pub, sess.callsign)
                elif act == "beacon":
                    await send_console_beacon(sess, data.get("lat"), data.get("lon"), data.get("altM"))
            elif msg.type == WSMsgType.BINARY and msg.data.startswith(b"PCM0"):
                if sess.active_clip_id is None or not sess.encoder:
                    continue
                pcm = msg.data[4:]
                if len(sess.active_tx_pcm) < 500:
                    sess.active_tx_pcm.append(pcm)
                opus_frame = OPUS.encode_60ms(sess.encoder, pcm)
                if opus_frame:
                    pl = struct.pack(">BHB", CODEC_OPUS_8K, sess.active_frame_idx, 0) + opus_frame
                    sess.nonce_counter += 1
                    wire = seal_packet(sess.passphrase, TYPE_CLIP_FRAME, sess.room_id, sess.sender_id, sess.active_clip_id, pl, sess.nonce_counter)
                    sess.active_frame_idx += 1
                    await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)
    finally:
        BROKER.remove_console(sess.topic, sess)
        OPUS.destroy_encoder(sess.encoder)
        OPUS.destroy_decoder(sess.decoder)
    return ws


async def send_console_beacon(sess: ConsoleSession, lat=None, lon=None, alt_m=None) -> None:
    raw_name = sess.callsign.encode("utf-8")[:16]
    pl = struct.pack(">BB", 100, len(raw_name)) + raw_name
    has_gps = lat is not None and lon is not None
    has_cert = isinstance(sess.device_cert_bytes, (bytes, bytearray)) and len(sess.device_cert_bytes) == 134
    idle_bit = BEACON_FLAG_IDLE if sess.participation_mode == "IDLE" else 0x00
    flags = (BEACON_FLAG_GPS if has_gps else 0) | (BEACON_FLAG_CERT if has_cert else 0) | idle_bit
    if flags:
        pl += struct.pack(">B", flags)
        if has_gps:
            pl += struct.pack(
                ">iih",
                int(round(float(lat) * 1e7)),
                int(round(float(lon) * 1e7)),
                int(alt_m or 0),
            )
        if has_cert:
            pl += bytes(sess.device_cert_bytes)
    sess.nonce_counter += 1
    wire = seal_packet(sess.passphrase, TYPE_BEACON, sess.room_id, sess.sender_id, 0, pl, sess.nonce_counter)
    await BROKER.broadcast_wire(sess.topic, wire, exclude_console=sess)


def create_app() -> web.Application:
    STT.preload()
    app = web.Application()
    app.router.add_get("/", handle_index)
    app.router.add_get("/healthz", handle_healthz)
    app.router.add_get("/api/server", handle_server_info)
    app.router.add_get("/ws", handle_raw_ws)
    app.router.add_get("/console-ws", handle_console_ws)
    return app


if __name__ == "__main__":
    host = os.environ.get("YODEL_HOST", "0.0.0.0")
    port = int(os.environ.get("YODEL_PORT", "8787"))
    web.run_app(create_app(), host=host, port=port)
