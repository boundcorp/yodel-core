#!/usr/bin/env python3
"""
Yodel T1000-E PC Bench Rig — USB-Serial & UDP RF Sniffer, Solo Parrot Repeater,
Controlled NACK Drop Injector, and Haversine Range CSV Logger.

Speaks the exact T1000-E USB-CDC serial bridge protocol (`yodel_serial_bridge.h`):
  RX from puck:  YRX2,<tsMs>,<sf>,<rssiDbm>,<snrQuarterDb>,<HEX>*<CRC8>\n  (and legacy YRX,...)
  TX to puck:    YTX,<HEX>*<CRC8>\n  or  YTX10,<HEX>*<CRC8>\n (extended-preamble SF10)
  Radio config:  YCFG,<freqKhz>,<sf>,<bwKhz>,<txDbm>[*<CRC8>]\n
  Relay toggle:  YRELAY,<0|1>[*<CRC8>]\n
  Auto-CAD:      YCAD,<0|1>[*<CRC8>]\n
  Status query:  YSTAT[*<CRC8>]\n

Also supports UDP transport (`--udp-port 49152` or `--udp-host`) for hardware-free
bench testing with Android emulators or `peer_sim.py`.

Examples:
  python3 scripts/t1000e_bench.py self-test
  python3 scripts/t1000e_bench.py sniff --serial /dev/ttyACM0 --passphrase open-mesh
  python3 scripts/t1000e_bench.py parrot --serial /dev/ttyACM0 --drop-rate 0.25 --delay-ms 800
  python3 scripts/t1000e_bench.py range-csv --serial /dev/ttyACM0 --base-lat 39.5604 --base-lon -119.8129 --out range.csv
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import math
import os
import random
import socket
import struct
import sys
import time
from typing import Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import peer_sim as ps  # noqa: E402

PKT_TYPE_NAMES = {
    ps.TYPE_CLIP_FRAME: "CLIP_FRAME",
    ps.TYPE_CLIP_END: "CLIP_END",
    ps.TYPE_CLIP_NACK: "CLIP_NACK",
    ps.TYPE_BEACON: "BEACON",
    ps.TYPE_CLIP_TRANSCRIPT: "CLIP_TRANSCRIPT",
    ps.TYPE_LOCATION_PIN: "LOCATION_PIN",
    ps.TYPE_MEDIA_CHUNK: "MEDIA_CHUNK",
    ps.TYPE_MEDIA_END: "MEDIA_END",
    9: "SYNC_INVENTORY",
    10: "SYNC_REQUEST",
}


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in meters between two WGS84 coordinates."""
    r = 6_371_000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def crc8_smbus(data: bytes) -> int:
    """Standard CRC-8/SMBUS (poly=0x07, init=0x00) matching `yodel_serial_bridge.h`."""
    crc = 0
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = ((crc << 1) ^ 0x07) & 0xFF if (crc & 0x80) else (crc << 1) & 0xFF
    return crc


def verify_and_strip_crc8(line: str) -> Optional[str]:
    """Validate optional trailing `*XX` CRC-8/SMBUS checksum and return body, or None if invalid."""
    s = line.strip()
    if "*" not in s:
        return s
    body, _, chk = s.rpartition("*")
    if not body or len(chk) != 2:
        return None
    try:
        expected = int(chk, 16)
    except ValueError:
        return None
    if crc8_smbus(body.encode("ascii", errors="strict")) != expected:
        return None
    return body


def parse_yrx_frame(line: str) -> Optional[Tuple[Optional[int], int, int, float, bytes]]:
    """
    Parse either hardened `YRX2,<tsMs>,<sf>,<rssiDbm>,<snrQuarterDb>,<HEX>*<CRC8>`
    or legacy `YRX,<rssiDbm>,<snrQuarterDb>,<HEX>` into `(ts_ms, sf, rssi_dbm, snr_db, wire_bytes)`.
    """
    body = verify_and_strip_crc8(line)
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
        if len(wire) < 24:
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
        if len(wire) < 24:
            return None
        return None, 7, rssi, snr_q / 4.0, wire
    return None


def parse_yrx_line(line: str) -> Optional[Tuple[int, float, bytes]]:
    """Parse `YRX2,...` or legacy `YRX,...` into `(rssi_dbm, snr_db, wire_bytes)`."""
    frame = parse_yrx_frame(line)
    if frame is None:
        return None
    _, _, rssi, snr, wire = frame
    return rssi, snr, wire


def format_ytx_line(wire: bytes, sf10: bool = False, with_crc: bool = True) -> str:
    """Format wire packet bytes as a T1000-E serial bridge `YTX` or `YTX10` command with CRC-8."""
    prefix = "YTX10" if sf10 else "YTX"
    body = f"{prefix},{wire.hex().upper()}"
    if with_crc:
        crc = crc8_smbus(body.encode("ascii"))
        return f"{body}*{crc:02X}\n"
    return f"{body}\n"


def decode_payload_summary(pkt_type: int, pt: bytes) -> Tuple[str, dict]:
    """Decode human-readable summary + structured fields for a decrypted Yodel v2 payload."""
    info: dict = {}
    if pkt_type == ps.TYPE_BEACON and len(pt) >= 2:
        batt = pt[0]
        nlen = min(pt[1], len(pt) - 2)
        name = pt[2 : 2 + nlen].decode("utf-8", errors="replace")
        info.update({"callsign": name, "battery_pct": batt})
        rest = pt[2 + nlen :]
        if len(rest) >= 11 and (rest[0] & 0x01):
            lat_e7, lon_e7, alt_m = struct.unpack(">iih", rest[1:11])
            info.update({"lat": lat_e7 / 1e7, "lon": lon_e7 / 1e7, "alt_m": alt_m})
            return f"callsign={name} batt={batt}% gps=({info['lat']:.5f},{info['lon']:.5f},{alt_m}m)", info
        return f"callsign={name} batt={batt}%", info

    if pkt_type == ps.TYPE_CLIP_FRAME and len(pt) >= 4:
        codec, frame_idx, flags = struct.unpack(">BHB", pt[:4])
        info.update({"codec": codec, "frame_idx": frame_idx, "is_repair": bool(flags & 1), "opus_bytes": len(pt) - 4})
        tag = "REPAIR" if info["is_repair"] else "LIVE"
        return f"fr={frame_idx} {tag} opus={len(pt) - 4}B", info

    if pkt_type == ps.TYPE_CLIP_END and len(pt) >= 5:
        codec, total_fr, dur_ms = struct.unpack(">BHH", pt[:5])
        info.update({"codec": codec, "total_frames": total_fr, "duration_ms": dur_ms})
        return f"frames={total_fr} dur={dur_ms}ms", info

    if pkt_type == ps.TYPE_CLIP_NACK and len(pt) >= 6:
        if len(pt) >= 8:
            orig_sender, base_idx, mask = struct.unpack(">HHI", pt[:8])
            bits = 32
        else:
            orig_sender, base_idx, mask = struct.unpack(">HHH", pt[:6])
            bits = 16
        missing = [base_idx + b for b in range(bits) if mask & (1 << b)]
        info.update({"orig_sender": orig_sender, "base_idx": base_idx, "mask": mask, "missing": missing})
        return f"orig=0x{orig_sender:04X} base={base_idx} mask=0x{mask:08X} missing={missing}", info

    if pkt_type == ps.TYPE_CLIP_TRANSCRIPT and len(pt) >= 1:
        tlen = min(pt[0], len(pt) - 1)
        text = pt[1 : 1 + tlen].decode("utf-8", errors="replace")
        info["text"] = text
        return f'"{text}"', info

    if pkt_type == ps.TYPE_LOCATION_PIN and len(pt) >= 11:
        lat_e7, lon_e7, alt_m, llen = struct.unpack(">iihB", pt[:11])
        label = pt[11 : 11 + min(llen, len(pt) - 11)].decode("utf-8", errors="replace")
        info.update({"lat": lat_e7 / 1e7, "lon": lon_e7 / 1e7, "alt_m": alt_m, "label": label})
        return f'pin="{label}" ({info["lat"]:.5f},{info["lon"]:.5f},{alt_m}m)', info

    if pkt_type == ps.TYPE_MEDIA_CHUNK and len(pt) >= 4:
        fmt_id, idx, flags = struct.unpack(">BHB", pt[:4])
        info.update({"fmt_id": fmt_id, "chunk_idx": idx, "flags": flags, "bytes": len(pt) - 4})
        return f"chunk={idx} fmt={fmt_id} {len(pt) - 4}B", info

    if pkt_type == ps.TYPE_MEDIA_END and len(pt) >= 16:
        fmt_id, flags, total_chunks, total_bytes, w, h, crc, clen = struct.unpack(">BBHIHHIB", pt[:17]) if len(pt) >= 17 else (0, 0, 0, 0, 0, 0, 0, 0)
        cap = pt[17 : 17 + min(clen, max(0, len(pt) - 17))].decode("utf-8", errors="replace") if len(pt) >= 17 else ""
        info.update({"total_chunks": total_chunks, "total_bytes": total_bytes, "width": w, "height": h, "caption": cap})
        return f"chunks={total_chunks} {w}x{h} {total_bytes}B cap=\"{cap}\"", info

    return f"payload={len(pt)}B", info


class ParrotRepeater:
    """
    Solo RF Parrot Repeater + Controlled NACK Drop Injector.

    Records incoming encrypted voice clips, echoes them back under `parrot_sender_id`,
    optionally drops a fraction (`drop_rate`) of initial live frames, and responds to
    incoming `CLIP_NACK` packets with `isRepair=1` repair frames.
    """

    def __init__(
        self,
        passphrase: str,
        parrot_sender_id: int = 0x5041,  # "PA"
        drop_rate: float = 0.0,
        seed: Optional[int] = None,
    ) -> None:
        self.passphrase = passphrase
        self.parrot_sender_id = parrot_sender_id
        self.drop_rate = max(0.0, min(0.85, drop_rate))
        self.rng = random.Random(seed)
        self.nonce_counter = 50_000
        self.next_clip_id = 9001
        self.rx_clips: Dict[Tuple[int, int, int], Dict[int, bytes]] = {}
        self.echoed_clips: Dict[Tuple[int, int], Dict[int, bytes]] = {}

    def _next_salt(self) -> int:
        self.nonce_counter += 1
        return self.nonce_counter

    def on_packet(self, wire: bytes) -> List[bytes]:
        opened = ps.open_packet(self.passphrase, wire)
        if not opened:
            return []
        hdr, pt = opened
        ptype = hdr["type"]
        room_id = hdr["room_id"]
        sid = hdr["sender_id"]
        clip_id = hdr["clip_id"]

        if sid == self.parrot_sender_id:
            return []

        if ptype == ps.TYPE_CLIP_FRAME and len(pt) >= 4:
            _, frame_idx, _ = struct.unpack(">BHB", pt[:4])
            self.rx_clips.setdefault((room_id, sid, clip_id), {})[frame_idx] = pt[4:]
            return []

        if ptype == ps.TYPE_CLIP_END and len(pt) >= 5:
            codec, total_fr, dur_ms = struct.unpack(">BHH", pt[:5])
            frames = self.rx_clips.pop((room_id, sid, clip_id), {})
            if not frames:
                return []
            echo_clip = self.next_clip_id
            self.next_clip_id = ((self.next_clip_id + 1) & 0x7FFF) or 1
            self.echoed_clips[(room_id, echo_clip)] = dict(frames)

            out: List[bytes] = []
            ordered_indices = sorted(frames.keys())
            for idx in ordered_indices:
                # Never drop frame 0 so receiver always initializes session cleanly
                if idx > 0 and self.drop_rate > 0.0 and self.rng.random() < self.drop_rate:
                    continue
                pl = struct.pack(">BHB", codec, idx, 0) + frames[idx]
                out.append(
                    ps.seal_packet(
                        self.passphrase,
                        ps.TYPE_CLIP_FRAME,
                        room_id,
                        self.parrot_sender_id,
                        echo_clip,
                        pl,
                        self._next_salt(),
                    )
                )
            end_pl = struct.pack(">BHH", codec, max(total_fr, len(ordered_indices)), dur_ms)
            for _ in range(2):
                out.append(
                    ps.seal_packet(
                        self.passphrase,
                        ps.TYPE_CLIP_END,
                        room_id,
                        self.parrot_sender_id,
                        echo_clip,
                        end_pl,
                        self._next_salt(),
                    )
                )
            return out

        if ptype == ps.TYPE_CLIP_NACK and len(pt) >= 6:
            if len(pt) >= 8:
                orig_sender, base_idx, mask = struct.unpack(">HHI", pt[:8])
                bits = 32
            else:
                orig_sender, base_idx, mask = struct.unpack(">HHH", pt[:6])
                bits = 16
            if orig_sender != self.parrot_sender_id:
                return []
            stored = self.echoed_clips.get((room_id, clip_id))
            if not stored:
                return []
            repairs: List[bytes] = []
            for bit in range(bits):
                if mask & (1 << bit):
                    fidx = base_idx + bit
                    if fidx in stored:
                        pl = struct.pack(">BHB", ps.CODEC_OPUS_8K, fidx, 0x01) + stored[fidx]
                        repairs.append(
                            ps.seal_packet(
                                self.passphrase,
                                ps.TYPE_CLIP_FRAME,
                                room_id,
                                self.parrot_sender_id,
                                clip_id,
                                pl,
                                self._next_salt(),
                            )
                        )
            return repairs

        return []


class BenchTransport:
    """Unified USB-Serial (`YRX`/`YTX`) or UDP bench transport."""

    def __init__(self, serial_dev: Optional[str], baud: int, udp_port: int, udp_host: str) -> None:
        self.serial = None
        self.sock = None
        self.udp_target = (udp_host, udp_port)
        if serial_dev:
            try:
                import serial as pyserial  # type: ignore
            except ImportError as exc:
                raise RuntimeError("pyserial is required for --serial mode (`pip install pyserial`).") from exc
            self.serial = pyserial.Serial(serial_dev, baudrate=baud, timeout=0.25)
        else:
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            self.sock.bind(("0.0.0.0", udp_port))
            self.sock.settimeout(0.25)

    def recv_frame(self) -> Optional[Tuple[Optional[int], int, int, float, bytes]]:
        if self.serial is not None:
            raw = self.serial.readline()
            if not raw:
                return None
            return parse_yrx_frame(raw.decode("utf-8", errors="replace"))
        assert self.sock is not None
        try:
            data, _ = self.sock.recvfrom(1024)
            if len(data) >= 24:
                return None, 7, -72, 9.5, data
        except socket.timeout:
            return None
        return None

    def recv(self) -> Optional[Tuple[int, float, bytes]]:
        frame = self.recv_frame()
        if frame is None:
            return None
        _, _, rssi, snr, wire = frame
        return rssi, snr, wire

    def send(self, wire: bytes, sf10: bool = False) -> None:
        if self.serial is not None:
            self.serial.write(format_ytx_line(wire, sf10=sf10, with_crc=True).encode("ascii"))
            self.serial.flush()
        elif self.sock is not None:
            self.sock.sendto(wire, self.udp_target)

    def close(self) -> None:
        if self.serial is not None:
            self.serial.close()
        if self.sock is not None:
            self.sock.close()


def run_self_test() -> int:
    """Deterministic hardware-free bench verification."""
    # 0. CRC-8/SMBUS standard test vector ("123456789" == 0xF4)
    assert crc8_smbus(b"123456789") == 0xF4

    # 1. Serial bridge hardened YRX2 (tsMs + SF10 + CRC-8) & YTX/YTX10 round-trip
    b_pl = ps.encode_beacon("LEE-PIXEL", battery_pct=96, lat=39.56044, lon=-119.81287, alt_m=1493)
    wire = ps.seal_packet("open-mesh", ps.TYPE_BEACON, 101, 0x1234, 0, b_pl, salt=42)
    ytx = format_ytx_line(wire, sf10=False, with_crc=True)
    assert ytx.startswith("YTX,") and "*" in ytx and verify_and_strip_crc8(ytx) is not None
    ytx10 = format_ytx_line(wire, sf10=True, with_crc=True)
    assert ytx10.startswith("YTX10,") and verify_and_strip_crc8(ytx10) is not None

    yrx2_body = f"YRX2,987654,10,-104,-14,{wire.hex().upper()}"
    yrx2 = f"{yrx2_body}*{crc8_smbus(yrx2_body.encode('ascii')):02X}\n"
    frame = parse_yrx_frame(yrx2)
    assert frame is not None
    ts_ms, sf, rssi, snr, rx_wire = frame
    assert ts_ms == 987654 and sf == 10 and rssi == -104 and abs(snr - (-3.5)) < 1e-6 and rx_wire == wire
    # Corrupted CRC-8 must be rejected
    bad_yrx2 = yrx2[:-2] + ("0\n" if yrx2[-2] != "0" else "1\n")
    assert parse_yrx_frame(bad_yrx2) is None
    # Legacy YRX remains supported
    assert parse_yrx_line(f"YRX,-84,38,{wire.hex().upper()}\n") == (-84, 9.5, wire)

    opened = ps.open_packet("open-mesh", rx_wire)
    assert opened is not None
    summary, info = decode_payload_summary(opened[0]["type"], opened[1])
    assert info["callsign"] == "LEE-PIXEL" and abs(info["lat"] - 39.56044) < 1e-5 and "LEE-PIXEL" in summary

    # 2. Haversine distance sanity (~111.2 km per degree of latitude)
    dist = haversine_m(39.0, -119.8, 40.0, -119.8)
    assert 110_500.0 < dist < 112_000.0, f"unexpected haversine: {dist}"

    # 3. Parrot Repeater + Controlled Drop Injection + Canonical 8-byte 32-bit CLIP_NACK Repair
    parrot = ParrotRepeater("open-mesh", parrot_sender_id=0x5041, drop_rate=0.5, seed=7)
    for i in range(6):
        f_pl = struct.pack(">BHB", ps.CODEC_OPUS_8K, i, 0) + bytes([0x58, i, 0x00])
        assert parrot.on_packet(ps.seal_packet("open-mesh", ps.TYPE_CLIP_FRAME, 101, 0xCAFE, 77, f_pl, 100 + i)) == []
    end_pl = struct.pack(">BHH", ps.CODEC_OPUS_8K, 6, 360)
    echo_pkts = parrot.on_packet(ps.seal_packet("open-mesh", ps.TYPE_CLIP_END, 101, 0xCAFE, 77, end_pl, 199))
    # Expect frame 0 + subset of frames 1..5 + 2x CLIP_END
    received_indices = set()
    echo_clip_id = None
    for ep in echo_pkts:
        op = ps.open_packet("open-mesh", ep)
        assert op is not None
        h, p = op
        echo_clip_id = h["clip_id"]
        if h["type"] == ps.TYPE_CLIP_FRAME:
            _, idx, _ = struct.unpack(">BHB", p[:4])
            received_indices.add(idx)
    assert 0 in received_indices and len(received_indices) < 6, f"expected drops, got {received_indices}"
    missing = sorted(set(range(6)) - received_indices)
    mask = 0
    for m in missing:
        mask |= 1 << m
    nack_pl = struct.pack(">HHI", 0x5041, 0, mask)
    repairs = parrot.on_packet(ps.seal_packet("open-mesh", ps.TYPE_CLIP_NACK, 101, 0xCAFE, echo_clip_id, nack_pl, 250))
    repaired_indices = set()
    for rp in repairs:
        op = ps.open_packet("open-mesh", rp)
        assert op is not None and op[0]["type"] == ps.TYPE_CLIP_FRAME
        _, idx, flags = struct.unpack(">BHB", op[1][:4])
        assert (flags & 0x01) == 1
        repaired_indices.add(idx)
    assert repaired_indices == set(missing), f"repair mismatch: {repaired_indices} vs {missing}"

    print(
        f"T1000E_BENCH_SELF_TEST PASS (YRX2/YTX10+CRC8 + AES-256-GCM + Haversine {dist:.0f}m + Parrot 32b-NACK repair +{len(repairs)}fr)"
    )
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Yodel T1000-E PC Bench Rig (Sniffer / Parrot / Range CSV)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("self-test", help="Run deterministic hardware-free self-test")

    for name in ("sniff", "parrot", "range-csv"):
        p = sub.add_parser(name)
        p.add_argument("--serial", default=None, help="T1000-E USB-CDC device (e.g. /dev/ttyACM0)")
        p.add_argument("--baud", type=int, default=115200)
        p.add_argument("--udp-host", default="127.0.0.1")
        p.add_argument("--udp-port", type=int, default=ps.UDP_PORT)
        p.add_argument("--passphrase", default="open-mesh")
        if name == "parrot":
            p.add_argument("--delay-ms", type=int, default=650, help="Delay before echoing clip back")
            p.add_argument("--drop-rate", type=float, default=0.0, help="Intentional drop rate 0.0..0.85 for NACK stress tests")
            p.add_argument("--sf10", action="store_true", help="Transmit echoed packets via extended-preamble SF10 (YTX10)")
        if name == "range-csv":
            p.add_argument("--base-lat", type=float, required=True)
            p.add_argument("--base-lon", type=float, required=True)
            p.add_argument("--out", default="yodel_range_log.csv")

    args = ap.parse_args()
    if args.cmd == "self-test":
        return run_self_test()

    tr = BenchTransport(args.serial, args.baud, args.udp_port, args.udp_host)
    parrot = ParrotRepeater(args.passphrase, drop_rate=getattr(args, "drop_rate", 0.0)) if args.cmd == "parrot" else None
    csv_file = None
    csv_writer = None
    if args.cmd == "range-csv":
        is_new = not os.path.exists(args.out)
        csv_file = open(args.out, "a", newline="", encoding="utf-8")
        csv_writer = csv.writer(csv_file)
        if is_new:
            csv_writer.writerow(["utc_iso", "puck_ts_ms", "sf", "rssi_dbm", "snr_db", "pkt_type", "room_id", "sender_id", "hops", "callsign", "lat", "lon", "alt_m", "dist_m"])

    print(f"[t1000e-bench] mode={args.cmd} transport={'serial:' + args.serial if args.serial else f'udp:{args.udp_port}'}")
    try:
        while True:
            item = tr.recv_frame()
            if item is None:
                continue
            puck_ts_ms, sf, rssi, snr, wire = item
            opened = ps.open_packet(args.passphrase, wire)
            ts = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            if not opened:
                print(f"{ts}  SF{sf} RSSI={rssi}dBm SNR={snr:+.1f}dB  [UNDECRYPTABLE {len(wire)}B]")
                continue
            hdr, pt = opened
            tname = PKT_TYPE_NAMES.get(hdr["type"], f"TYPE_{hdr['type']}")
            summary, info = decode_payload_summary(hdr["type"], pt)
            print(
                f"{ts}  SF{sf} RSSI={rssi}dBm SNR={snr:+.1f}dB  {tname:<15} room={hdr['room_id']} "
                f"sender=0x{hdr['sender_id']:04X} hop={hdr['hop_count']}/{hdr['max_hops']}  {summary}"
            )
            if csv_writer is not None:
                dist = ""
                if "lat" in info and "lon" in info:
                    dist = f"{haversine_m(args.base_lat, args.base_lon, info['lat'], info['lon']):.1f}"
                csv_writer.writerow([
                    ts, "" if puck_ts_ms is None else puck_ts_ms, sf, rssi, f"{snr:.2f}", tname, hdr["room_id"],
                    f"0x{hdr['sender_id']:04X}", hdr["hop_count"], info.get("callsign", ""),
                    info.get("lat", ""), info.get("lon", ""), info.get("alt_m", ""), dist,
                ])
                csv_file.flush()
            if parrot is not None:
                replies = parrot.on_packet(wire)
                if replies:
                    if hdr["type"] == ps.TYPE_CLIP_END and args.delay_ms > 0:
                        time.sleep(args.delay_ms / 1000.0)
                    use_sf10 = bool(getattr(args, "sf10", False)) or (sf == 10)
                    for rw in replies:
                        tr.send(rw, sf10=use_sf10)
                        time.sleep(0.055)
                    print(f"  ↳ PARROT TX {len(replies)} packet(s) SF{10 if use_sf10 else 7} (drop_rate={args.drop_rate:.0%})")
    except KeyboardInterrupt:
        return 0
    finally:
        tr.close()
        if csv_file is not None:
            csv_file.close()


if __name__ == "__main__":
    raise SystemExit(main())
