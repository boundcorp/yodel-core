"""
Yodel Base — Hardened USB-Serial T1000-E RF Gateway Driver & Swarm NACK Cache.

1. `SwarmNackCache`:
   - Zero-knowledge blind-by-default raw packet cache & FNV-1a loop-guard (64-bit FNV-1a
     over immutable header bytes `pkt[0..6] + pkt[8..11]`, skipping `pkt[7]` hopCount|maxHops,
     identical to `firmware/t1000e/include/yodel_relay_core.h`).
   - For explicitly invited crews (`BACKGROUND_STT` active subscription), indexes per-clip
     wire frames by `(topic, roomId, senderId, clipId, frameIndex)` and answers incoming
     8-byte 32-bit `CLIP_NACK (3)` requests by re-broadcasting the original sender's
     authentic sealed wire frames (with `hopCount` incremented if `< maxHops`), preserving
     original Ed25519 `CLIP_END` digests with zero key spoofing and zero nonce reuse!
   - For uninvited blind topics, NEVER attempts decryption — only tracks raw dedup/cache.

2. `T1000eSerialGateway`:
   - Speaks the Tick 10 hardened USB-CDC serial protocol (`yodel_serial_bridge.h`):
     - RX: `YRX2,<tsMs>,<sf>,<rssiDbm>,<snrQuarterDb>,<HEX>*<CRC8>\n` (+ legacy `YRX,...`)
     - TX: `YTX,<HEX>*<CRC8>\n` or `YTX10,<HEX>*<CRC8>\n` (extended-preamble SF10)
     - Telemetry: `YOK,Q,<depth>,<cap>`, `YOK,TX,<len>,<tsMs>`, `YERR,BAD_CRC`, `YSTAT,...`
   - Loop-safe bidirectional RF <-> IP bridge with FNV-1a dedup, hopCount increment,
     hard `<= 220 B` LoRa MTU filter (never dumps 512 KB IP HD photos onto LoRa), and
     serial TX ring backpressure (`puck_queue_depth < 6`).
"""

from __future__ import annotations

import asyncio
import struct
import time
from collections import OrderedDict, deque
from typing import Any, Awaitable, Callable, Dict, Iterable, List, Optional, Tuple

from .background_stt import (
    BACKGROUND_STT,
    PROTO_VERSION,
    TYPE_CLIP_FRAME,
    open_with_room_key,
)

TYPE_CLIP_NACK = 3
TYPE_MEDIA_CHUNK = 7
MAX_LORA_WIRE_BYTES = 220
MAX_ALLOWED_HOPS = 4
MIN_WIRE_BYTES = 24


def crc8_smbus(data: bytes) -> int:
    """Standard CRC-8/SMBUS (poly=0x07, init=0x00, vector '123456789' == 0xF4)."""
    crc = 0
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = ((crc << 1) ^ 0x07) & 0xFF if (crc & 0x80) else (crc << 1) & 0xFF
    return crc


def verify_and_strip_crc8(line: str) -> Optional[str]:
    s = line.strip()
    if not s:
        return None
    if "*" not in s:
        return s
    body, _, chk = s.rpartition("*")
    if not body or len(chk) != 2:
        return None
    try:
        expected = int(chk, 16)
    except ValueError:
        return None
    try:
        actual = crc8_smbus(body.encode("ascii", errors="strict"))
    except UnicodeEncodeError:
        return None
    return body if actual == expected else None


def format_serial_tx_command(wire: bytes, *, sf10: bool = False) -> str:
    prefix = "YTX10" if sf10 else "YTX"
    body = f"{prefix},{wire.hex().upper()}"
    return f"{body}*{crc8_smbus(body.encode('ascii')):02X}\n"


def parse_serial_rx_frame(line: str) -> Optional[Tuple[Optional[int], int, int, float, bytes]]:
    """
    Parse hardened `YRX2,<tsMs>,<sf>,<rssiDbm>,<snrQuarterDb>,<HEX>*<CRC8>` (mandatory CRC-8)
    or legacy `YRX,<rssiDbm>,<snrQuarterDb>,<HEX>` into `(ts_ms, sf, rssi_dbm, snr_db, wire_bytes)`.
    """
    raw_s = line.strip()
    if raw_s.startswith("YRX2,") and "*" not in raw_s:
        return None
    body = verify_and_strip_crc8(raw_s)
    if body is None:
        return None
    if body.startswith("YRX2,"):
        parts = body.split(",", 5)
        if len(parts) != 6:
            return None
        try:
            ts_ms = int(parts[1])
            sf = int(parts[2])
            rssi = int(parts[3])
            snr_q = int(parts[4])
            wire = bytes.fromhex(parts[5].strip())
        except ValueError:
            return None
        if len(wire) < MIN_WIRE_BYTES:
            return None
        return ts_ms, sf, rssi, snr_q / 4.0, wire
    if body.startswith("YRX,"):
        parts = body.split(",", 3)
        if len(parts) != 4:
            return None
        try:
            rssi = int(parts[1])
            snr_q = int(parts[2])
            wire = bytes.fromhex(parts[3].strip())
        except ValueError:
            return None
        if len(wire) < MIN_WIRE_BYTES:
            return None
        return None, 7, rssi, snr_q / 4.0, wire
    return None


def packet_dedup_key(wire: bytes) -> int:
    """
    64-bit FNV-1a dedup key over immutable Wire v2 header bytes `wire[0..6] + wire[8..11]`
    (skipping `wire[7]` hopCount|maxHops), matching `firmware/t1000e/include/yodel_relay_core.h`.
    """
    h = 14695981039346656037
    mask64 = 0xFFFFFFFFFFFFFFFF
    for i in range(12):
        if i == 7:
            continue
        h ^= wire[i]
        h = (h * 1099511628211) & mask64
    return h


def increment_hop_if_allowed(wire: bytes) -> Optional[bytes]:
    """Increment hopCount in `wire[7]` (masked out of AES-GCM AAD) if hopCount < maxHops."""
    if len(wire) < MIN_WIRE_BYTES:
        return None
    ver = (wire[0] >> 4) & 0x0F
    if ver not in (PROTO_VERSION, 3):
        return None
    hop = (wire[7] >> 4) & 0x0F
    max_hops = wire[7] & 0x0F
    if max_hops == 0 or max_hops > MAX_ALLOWED_HOPS or hop >= max_hops:
        return None
    out = bytearray(wire)
    out[7] = (((hop + 1) & 0x0F) << 4) | (max_hops & 0x0F)
    return bytes(out)


class DedupRing:
    """Bounded FIFO dedup ring preventing RF <-> IP forwarding loops."""

    def __init__(self, capacity: int = 256) -> None:
        self._cap = capacity
        self._order: deque[int] = deque()
        self._seen: set[int] = set()

    def mark_seen_if_new(self, key: int) -> bool:
        if key in self._seen:
            return False
        if len(self._order) >= self._cap:
            evicted = self._order.popleft()
            self._seen.discard(evicted)
        self._order.append(key)
        self._seen.add(key)
        return True

    def clear(self) -> None:
        self._order.clear()
        self._seen.clear()


class SwarmNackCache:
    """
    Zero-Knowledge Blind-by-Default Swarm Repair Cache for Yodel Base.

    - Caches raw wire packets per invited clip `(topic, roomId, senderId, clipId)` indexed
      by `frameIndex`, bounded to `max_clips` (default 32) and `ttl_sec` (default 600s).
    - On `CLIP_NACK (3)` for an explicitly invited crew, replays the exact original
      authenticated wire frames for every bit set in the 32-bit `missingBitmask`.
    - Stays 100% blind on uninvited topics (never attempts decryption).
    """

    def __init__(
        self,
        *,
        max_clips: int = 32,
        ttl_sec: float = 600.0,
        stt_bot: Any = None,
    ) -> None:
        self.max_clips = max_clips
        self.ttl_sec = ttl_sec
        self._stt_bot = stt_bot if stt_bot is not None else BACKGROUND_STT
        # key=(topic, roomId, senderId, clipId) -> (updated_at, {frame_idx: raw_wire})
        self._clip_frames: "OrderedDict[Tuple[str, int, int, int], Tuple[float, Dict[int, bytes]]]" = OrderedDict()
        self._broadcast_wire: Optional[Callable[..., Awaitable[None]]] = None

        self.nacks_repaired: int = 0
        self.frames_replayed: int = 0
        self.blind_nacks_ignored: int = 0

    def configure_broadcast(self, broadcast_wire: Callable[..., Awaitable[None]]) -> None:
        self._broadcast_wire = broadcast_wire

    def reset(self) -> None:
        self._clip_frames.clear()
        self.nacks_repaired = 0
        self.frames_replayed = 0
        self.blind_nacks_ignored = 0

    @property
    def cached_clip_count(self) -> int:
        return len(self._clip_frames)

    def purge_topic(self, topic: str) -> None:
        for k in [k for k in self._clip_frames.keys() if k[0] == topic]:
            self._clip_frames.pop(k, None)

    def _prune(self, now: float) -> None:
        cutoff = now - self.ttl_sec
        while self._clip_frames:
            oldest_k = next(iter(self._clip_frames))
            if self._clip_frames[oldest_k][0] < cutoff or len(self._clip_frames) > self.max_clips:
                self._clip_frames.pop(oldest_k, None)
            else:
                break

    def _open_if_invited(self, topic: str, wire: bytes) -> Optional[Tuple[dict, bytes]]:
        sub = self._stt_bot._subs_by_topic.get(topic)
        if sub is None:
            return None
        room_id = (wire[1] << 8) | wire[2]
        for _mode, rkey in sub.candidate_keys(room_id):
            opened = open_with_room_key(rkey, wire)
            if opened is not None:
                return opened
        return None

    async def on_wire_packet(self, topic: str, wire: bytes, source: str = "ip") -> None:
        if len(wire) < MIN_WIRE_BYTES:
            return
        ver = (wire[0] >> 4) & 0x0F
        ptype = wire[0] & 0x0F
        if ver != PROTO_VERSION or ptype not in (TYPE_CLIP_FRAME, TYPE_CLIP_NACK):
            return

        if not self._stt_bot.is_topic_active(topic):
            if ptype == TYPE_CLIP_NACK:
                self.blind_nacks_ignored += 1
            return

        opened = self._open_if_invited(topic, wire)
        if opened is None:
            return
        hdr, pt = opened
        now = time.time()

        if ptype == TYPE_CLIP_FRAME and len(pt) >= 4:
            _codec, frame_idx, flags = struct.unpack(">BHB", pt[:4])
            is_repair = bool(flags & 0x01)
            if is_repair:
                # Avoid re-caching helper-sealed repair packets over originals
                return
            ckey = (topic, hdr["room_id"], hdr["sender_id"], hdr["clip_id"])
            entry = self._clip_frames.get(ckey)
            if entry is None:
                frames_map: Dict[int, bytes] = {}
            else:
                frames_map = entry[1]
            if len(frames_map) < 500:
                frames_map[frame_idx] = wire
            self._clip_frames[ckey] = (now, frames_map)
            self._clip_frames.move_to_end(ckey)
            self._prune(now)
            return

        if ptype == TYPE_CLIP_NACK and len(pt) >= 6:
            if len(pt) >= 8:
                target_sender, base_idx, mask = struct.unpack(">HHI", pt[:8])
                bits = 32
            else:
                target_sender, base_idx, mask = struct.unpack(">HHH", pt[:6])
                bits = 16
            ckey = (topic, hdr["room_id"], target_sender, hdr["clip_id"])
            entry = self._clip_frames.get(ckey)
            if entry is None or self._broadcast_wire is None:
                return
            frames_map = entry[1]
            to_send: List[bytes] = []
            for bit in range(bits):
                if mask & (1 << bit):
                    fidx = base_idx + bit
                    orig_wire = frames_map.get(fidx)
                    if orig_wire is not None:
                        # Increment hopCount when allowed (blind-relay safe, preserves AAD & signature)
                        bumped = increment_hop_if_allowed(orig_wire)
                        to_send.append(bumped if bumped is not None else orig_wire)
            if not to_send:
                return
            self.nacks_repaired += 1
            for fw in to_send:
                self.frames_replayed += 1
                await self._broadcast_wire(topic, fw)


class T1000eSerialGateway:
    """
    Bidirectional USB-Serial T1000-E RF <-> IP Gateway Driver.
    Dormant (`enabled=False`) unless `YODEL_SERIAL_PORT` is configured.
    """

    def __init__(
        self,
        *,
        port: str = "",
        baud: int = 115200,
        default_sf10: bool = False,
    ) -> None:
        self.port = port.strip()
        self.baud = baud
        self.default_sf10 = default_sf10
        self.enabled = bool(self.port)
        self.connected = False

        self._dedup = DedupRing(capacity=256)
        self._serial_write_fn: Optional[Callable[[str], None]] = None
        self._broadcast_rf_to_ip: Optional[Callable[[bytes], Awaitable[None]]] = None
        self._reader_task: Optional[asyncio.Task] = None
        self._stop_event = asyncio.Event()

        # Telemetry
        self.rx_rf_packets: int = 0
        self.tx_rf_packets: int = 0
        self.tx_rf_dropped_mtu: int = 0
        self.tx_rf_dropped_backpressure: int = 0
        self.crc_errors: int = 0
        self.last_rssi_dbm: Optional[int] = None
        self.last_snr_db: Optional[float] = None
        self.last_sf: Optional[int] = None
        self.last_puck_ts_ms: Optional[int] = None
        self.puck_queue_depth: int = 0
        self.puck_queue_cap: int = 8

    def configure_hooks(
        self,
        *,
        broadcast_rf_to_ip: Callable[[bytes], Awaitable[None]],
        serial_write_fn: Optional[Callable[[str], None]] = None,
    ) -> None:
        self._broadcast_rf_to_ip = broadcast_rf_to_ip
        if serial_write_fn is not None:
            self._serial_write_fn = serial_write_fn
            self.connected = True

    def reset_stats(self) -> None:
        self._dedup.clear()
        self.rx_rf_packets = 0
        self.tx_rf_packets = 0
        self.tx_rf_dropped_mtu = 0
        self.tx_rf_dropped_backpressure = 0
        self.crc_errors = 0
        self.last_rssi_dbm = None
        self.last_snr_db = None
        self.last_sf = None
        self.last_puck_ts_ms = None
        self.puck_queue_depth = 0

    def status_dict(self) -> Dict[str, Any]:
        return {
            "enabled": self.enabled,
            "connected": self.connected,
            "port": self.port or None,
            "baud": self.baud,
            "rxRf": self.rx_rf_packets,
            "txRf": self.tx_rf_packets,
            "txDroppedMtu": self.tx_rf_dropped_mtu,
            "txDroppedBackpressure": self.tx_rf_dropped_backpressure,
            "crcErrors": self.crc_errors,
            "lastRssiDbm": self.last_rssi_dbm,
            "lastSnrDb": self.last_snr_db,
            "lastSf": self.last_sf,
            "lastPuckTsMs": self.last_puck_ts_ms,
            "puckQueueDepth": self.puck_queue_depth,
        }

    async def handle_serial_line(self, line: str) -> bool:
        """Process a single ASCII line received from the T1000-E USB-CDC serial bridge."""
        s = line.strip()
        if not s:
            return False

        # Handle non-blocking queue/TX status telemetry lines
        if s.startswith("YOK,Q,"):
            parts = s.split(",")
            if len(parts) >= 4:
                try:
                    self.puck_queue_depth = int(parts[2])
                    self.puck_queue_cap = max(1, int(parts[3]))
                except ValueError:
                    pass
            return True
        if s.startswith("YOK,TX,"):
            self.puck_queue_depth = max(0, self.puck_queue_depth - 1)
            return True
        if s.startswith("YERR,BAD_CRC"):
            self.crc_errors += 1
            return False
        if s.startswith("YERR,TX_QUEUE_FULL"):
            self.puck_queue_depth = self.puck_queue_cap
            return False
        if s.startswith("YSTAT,") or s.startswith("YOK,"):
            return True

        # Must be YRX2 or YRX
        if not (s.startswith("YRX2,") or s.startswith("YRX,")):
            return False

        parsed = parse_serial_rx_frame(s)
        if parsed is None:
            if "*" in s:
                self.crc_errors += 1
            return False

        ts_ms, sf, rssi, snr, wire = parsed
        self.last_puck_ts_ms = ts_ms
        self.last_sf = sf
        self.last_rssi_dbm = rssi
        self.last_snr_db = snr

        dkey = packet_dedup_key(wire)
        if not self._dedup.mark_seen_if_new(dkey):
            return False

        self.rx_rf_packets += 1
        # Increment hopCount when forwarding RF -> IP if allowed, or pass raw if hopCount == maxHops
        fwd = increment_hop_if_allowed(wire) or wire
        if self._broadcast_rf_to_ip is not None:
            await self._broadcast_rf_to_ip(fwd)
        return True

    async def on_ip_wire_packet(self, topic: str, wire: bytes, source: str = "ip") -> bool:
        """Forward an IP-originated Yodel v2/v3 packet out to the attached T1000-E LoRa puck."""
        if not self.connected or self._serial_write_fn is None:
            return False
        if source == "rf":
            # Never loop RF-originated packets back out onto LoRa
            return False
        allowed = getattr(self, "allowed_topics", None)
        if allowed and topic not in allowed:
            return False
        # Per-second LoRa TX airtime rate-limit (protects 915 MHz ISM from IP flood)
        now = time.monotonic()
        win = getattr(self, "_tx_rate_window", None)
        if win is None:
            win = deque()
            self._tx_rate_window = win
        while win and now - win[0] > 1.0:
            win.popleft()
        if len(win) >= getattr(self, "max_tx_per_sec", 20):
            self.tx_rf_dropped_backpressure += 1
            return False
        if len(wire) < MIN_WIRE_BYTES:
            return False
        if len(wire) > MAX_LORA_WIRE_BYTES:
            # Never dump IP-only 512 KB HD media chunks onto LoRa
            self.tx_rf_dropped_mtu += 1
            return False
        if self.puck_queue_depth >= max(1, self.puck_queue_cap - 2):
            self.tx_rf_dropped_backpressure += 1
            return False

        dkey = packet_dedup_key(wire)
        if not self._dedup.mark_seen_if_new(dkey):
            return False

        fwd = increment_hop_if_allowed(wire)
        if fwd is None:
            return False

        cmd = format_serial_tx_command(fwd, sf10=self.default_sf10)
        try:
            self._serial_write_fn(cmd)
            win.append(now)
            self.tx_rf_packets += 1
            self.puck_queue_depth = min(self.puck_queue_cap, self.puck_queue_depth + 1)
            return True
        except Exception as exc:
            print(f"[yodel-base] RF serial write error: {exc}", flush=True)
            self.connected = False
            return False

    def start(self) -> None:
        if not self.enabled or self._reader_task is not None:
            return
        self._stop_event.clear()
        self._reader_task = asyncio.create_task(self._serial_loop())

    async def stop(self) -> None:
        self._stop_event.set()
        if self._reader_task is not None:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass
            self._reader_task = None
        self.connected = False

    async def _serial_loop(self) -> None:
        try:
            import serial as pyserial  # type: ignore
        except ImportError:
            print("[yodel-base] YODEL_SERIAL_PORT set but pyserial not installed; RF gateway disabled", flush=True)
            self.enabled = False
            return

        while not self._stop_event.is_set():
            ser = None
            try:
                ser = await asyncio.to_thread(pyserial.Serial, self.port, baudrate=self.baud, timeout=0.25)
                self._serial_write_fn = lambda text, _s=ser: (_s.write(text.encode("ascii")), _s.flush())
                self.connected = True
                print(f"[yodel-base] T1000-E RF serial gateway connected on {self.port} @ {self.baud}", flush=True)
                while not self._stop_event.is_set():
                    raw = await asyncio.to_thread(ser.readline)
                    if raw:
                        await self.handle_serial_line(raw.decode("utf-8", errors="replace"))
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.connected = False
                self._serial_write_fn = None
                print(f"[yodel-base] RF serial gateway reconnect in 3s ({exc})", flush=True)
                await asyncio.sleep(3.0)
            finally:
                if ser is not None:
                    try:
                        ser.close()
                    except Exception:
                        pass
                self.connected = False
                self._serial_write_fn = None


SWARM_NACK_CACHE = SwarmNackCache()
RF_GATEWAY = T1000eSerialGateway()
