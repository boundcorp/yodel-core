#!/usr/bin/env python3
"""
Yodel Protocol v2 Two-Way AES-256-GCM Peer Simulator.

Speaks real encrypted Yodel v2 packets over Wi-Fi UDP multicast (`239.255.79.68:49152`) OR
unicast (`127.0.0.1:49152` via `adb emu redir add udp:49152:49152`) so you can simulate a
remote crew member (e.g. AUDREY) including 1-hop blind relays and live selective-NACK repair:
  - Sends encrypted BEACON packets (callsign + battery) for Peer Roster & signature chimes
  - Sends a multi-frame Opus voice clip with optional intentionally dropped frames
  - Listens for incoming encrypted CLIP_NACK packets from Yodel Android and retransmits
    exact missing repair frames (`isRepair=1`)!
"""

import argparse
import hashlib
import socket
import struct
import sys
import time
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

MULTICAST_GROUP = "239.255.79.68"
UDP_PORT = 49152
PROTO_VERSION = 2

TYPE_CLIP_FRAME = 1
TYPE_CLIP_END = 2
TYPE_CLIP_NACK = 3
TYPE_BEACON = 4
TYPE_CLIP_TRANSCRIPT = 5
TYPE_LOCATION_PIN = 6
TYPE_MEDIA_CHUNK = 7
TYPE_MEDIA_END = 8

MEDIA_FMT_WEBP = 1
MEDIA_FMT_AVIF = 2
MEDIA_FMT_JPEG = 3

CODEC_OPUS_8K = 2
# RFC 6716 valid 60 ms WB SILK mono Opus silence frame (config=11, s=0, c=0 -> 0x58)
OPUS_SILENCE_60MS = bytes([0x58, 0x00, 0x00])


def derive_key(passphrase: str, room_id: int) -> bytes:
    h = hashlib.sha256()
    h.update(f"yodel-v1:{passphrase}:{room_id}".encode("utf-8"))
    return h.digest()


def build_header(
    pkt_type: int,
    room_id: int,
    sender_id: int,
    clip_id: int,
    hop: int,
    max_hops: int,
    salt: int,
) -> bytes:
    b0 = ((PROTO_VERSION & 0x0F) << 4) | (pkt_type & 0x0F)
    b7 = ((hop & 0x0F) << 4) | (max_hops & 0x0F)
    return struct.pack(
        ">BHHHBI",
        b0,
        room_id & 0xFFFF,
        sender_id & 0xFFFF,
        clip_id & 0xFFFF,
        b7,
        salt & 0xFFFFFFFF,
    )


def parse_header(wire: bytes):
    if len(wire) < 12:
        return None
    b0, room_id, sender_id, clip_id, b7, salt = struct.unpack(">BHHHBI", wire[:12])
    version = (b0 >> 4) & 0x0F
    if version != PROTO_VERSION:
        return None
    return {
        "version": version,
        "type": b0 & 0x0F,
        "room_id": room_id,
        "sender_id": sender_id,
        "clip_id": clip_id,
        "hop_count": (b7 >> 4) & 0x0F,
        "max_hops": b7 & 0x0F,
        "salt": salt,
    }


def build_nonce(pkt_type: int, room_id: int, sender_id: int, clip_id: int, salt: int) -> bytes:
    return struct.pack(
        ">HHHBBI",
        room_id & 0xFFFF,
        sender_id & 0xFFFF,
        clip_id & 0xFFFF,
        pkt_type & 0xFF,
        0,
        salt & 0xFFFFFFFF,
    )


def seal_packet(
    passphrase: str,
    pkt_type: int,
    room_id: int,
    sender_id: int,
    clip_id: int,
    payload: bytes,
    salt: int,
    hop_count: int = 0,
    max_hops: int = 2,
) -> bytes:
    hdr = build_header(pkt_type, room_id, sender_id, clip_id, hop_count, max_hops, salt)
    aad = bytearray(hdr)
    aad[7] &= 0x0F  # mask hopCount out of AAD for blind relays
    nonce = build_nonce(pkt_type, room_id, sender_id, clip_id, salt)
    enc = Cipher(
        algorithms.AES(derive_key(passphrase, room_id)),
        modes.GCM(nonce, min_tag_length=12),
    ).encryptor()
    enc.authenticate_additional_data(bytes(aad))
    ct = enc.update(payload) + enc.finalize()
    return hdr + ct + enc.tag[:12]


def open_packet(passphrase: str, wire: bytes):
    if len(wire) < 24:
        return None
    hdr = parse_header(wire)
    if not hdr:
        return None
    aad = bytearray(wire[:12])
    aad[7] &= 0x0F
    nonce = build_nonce(hdr["type"], hdr["room_id"], hdr["sender_id"], hdr["clip_id"], hdr["salt"])
    ct = wire[12:-12]
    tag = wire[-12:]
    try:
        dec = Cipher(
            algorithms.AES(derive_key(passphrase, hdr["room_id"])),
            modes.GCM(nonce, tag, min_tag_length=12),
        ).decryptor()
        dec.authenticate_additional_data(bytes(aad))
        pt = dec.update(ct) + dec.finalize()
        return hdr, pt
    except Exception:
        return None


def encode_beacon(
    callsign: str,
    battery_pct: int = 94,
    lat: float | None = None,
    lon: float | None = None,
    alt_m: int = 0,
) -> bytes:
    raw = callsign.encode("utf-8")[:16]
    base = struct.pack(">BB", battery_pct & 0xFF, len(raw)) + raw
    if lat is not None and lon is not None:
        lat_e7 = int(round(lat * 1e7))
        lon_e7 = int(round(lon * 1e7))
        alt_clamped = max(-32000, min(32000, int(round(alt_m))))
        return base + struct.pack(">Biih", 0x01, lat_e7, lon_e7, alt_clamped)
    return base


def encode_location_pin(lat: float, lon: float, alt_m: int, label: str) -> bytes:
    raw = label.encode("utf-8")[:32]
    lat_e7 = int(round(lat * 1e7))
    lon_e7 = int(round(lon * 1e7))
    alt_clamped = max(-32000, min(32000, int(round(alt_m))))
    return struct.pack(">iihB", lat_e7, lon_e7, alt_clamped, len(raw)) + raw


def encode_clip_frame(codec_id: int, frame_idx: int, is_repair: bool, data: bytes) -> bytes:
    return struct.pack(">BHB", codec_id & 0xFF, frame_idx & 0xFFFF, 1 if is_repair else 0) + data


def encode_clip_end(codec_id: int, total_frames: int, duration_ms: int) -> bytes:
    return struct.pack(">BHH", codec_id & 0xFF, total_frames & 0xFFFF, duration_ms & 0xFFFF)


def encode_transcript(text: str) -> bytes:
    raw = text.encode("utf-8")[:160]
    return struct.pack(">B", len(raw)) + raw


def encode_media_chunk(
    fmt: int,
    chunk_idx: int,
    data: bytes,
    is_repair: bool = False,
    is_full_res: bool = False,
) -> bytes:
    flags = (1 if is_repair else 0) | (2 if is_full_res else 0)
    return struct.pack(">BHB", fmt & 0xFF, chunk_idx & 0xFFFF, flags) + data


def encode_media_end(
    fmt: int,
    total_chunks: int,
    total_bytes: int,
    width: int,
    height: int,
    crc32_val: int,
    caption: str = "",
    is_full_res: bool = False,
) -> bytes:
    flags = 2 if is_full_res else 0
    cap = caption.encode("utf-8")[:96]
    return (
        struct.pack(
            ">BBHIHHIB",
            fmt & 0xFF,
            flags,
            total_chunks & 0xFFFF,
            total_bytes & 0xFFFFFFFF,
            width & 0xFFFF,
            height & 0xFFFF,
            crc32_val & 0xFFFFFFFF,
            len(cap),
        )
        + cap
    )


def main():
    parser = argparse.ArgumentParser(description="Yodel v2 Two-Way Peer Simulator")
    parser.add_argument("--target", default=MULTICAST_GROUP, help="Multicast group or 127.0.0.1 (emulator redir)")
    parser.add_argument("--port", type=int, default=UDP_PORT)
    parser.add_argument("--callsign", default="AUDREY")
    parser.add_argument("--passphrase", default="open-mesh")
    parser.add_argument("--room", type=int, default=101)
    parser.add_argument("--sender-id", type=int, default=0xA001)
    parser.add_argument("--clip-id", type=int, default=0, help="Clip ID (0 = auto from clock)")
    parser.add_argument("--clip-frames", type=int, default=8, help="Number of 60ms Opus frames to send")
    parser.add_argument("--drop-frames", default="", help="Comma-separated frame indices to withhold until NACKed (e.g. 2,5)")
    parser.add_argument("--hop-count", type=int, default=0, help="Simulated relay hopCount (0=DIRECT, 1=1-HOP)")
    parser.add_argument("--max-hops", type=int, default=2)
    parser.add_argument("--caption", default="Copy from AUDREY on #MAIN, relay link is crisp!")
    parser.add_argument("--beacons", type=int, default=2)
    parser.add_argument("--lat", type=float, default=None, help="Optional peer GPS latitude for BEACON")
    parser.add_argument("--lon", type=float, default=None, help="Optional peer GPS longitude for BEACON")
    parser.add_argument("--alt", type=int, default=0, help="Optional peer GPS altitude (m) for BEACON")
    parser.add_argument("--pin-label", default="", help="Optional encrypted LOCATION_PIN label to broadcast")
    parser.add_argument("--pin-lat", type=float, default=None)
    parser.add_argument("--pin-lon", type=float, default=None)
    parser.add_argument("--pin-alt", type=int, default=0)
    parser.add_argument("--wait-nack", type=float, default=0.0, help="Seconds to listen for CLIP_NACK & send repairs")
    parser.add_argument("--require-nack", action="store_true", help="Exit 1 if no CLIP_NACK was fulfilled")
    args = parser.parse_args()

    drop_set = {int(x.strip()) for x in args.drop_frames.split(",") if x.strip().isdigit()}
    clip_id = args.clip_id if args.clip_id > 0 else ((int(time.time()) & 0x7FFF) | 0x0100)

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    sock.bind(("0.0.0.0", 0))
    if args.target.startswith("239."):
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
    sock.settimeout(0.25)

    dest = (args.target, args.port)
    salt = int(time.time() * 10) & 0xFFFFFF

    def next_salt():
        nonlocal salt
        salt += 1
        return salt

    # 1. Send encrypted BEACONs so receiver registers peer callsign, chime, & optional GPS
    for i in range(args.beacons):
        pkt = seal_packet(
            args.passphrase,
            TYPE_BEACON,
            args.room,
            args.sender_id,
            0,
            encode_beacon(args.callsign, lat=args.lat, lon=args.lon, alt_m=args.alt),
            next_salt(),
            hop_count=args.hop_count,
            max_hops=args.max_hops,
        )
        sock.sendto(pkt, dest)
        gps_note = f" @ {args.lat:.4f},{args.lon:.4f} ({args.alt}m)" if args.lat is not None and args.lon is not None else ""
        print(f"[TX] BEACON #{i + 1} as {args.callsign}{gps_note} ({len(pkt)}B) -> {args.target}:{args.port}", flush=True)
        time.sleep(0.15)

    # 1b. Optional encrypted LOCATION_PIN broadcast (2x for RF resilience)
    if args.pin_label and (args.pin_lat is not None or args.lat is not None):
        p_lat = args.pin_lat if args.pin_lat is not None else args.lat
        p_lon = args.pin_lon if args.pin_lon is not None else args.lon
        p_alt = args.pin_alt if args.pin_lat is not None else args.alt
        pin_id = (clip_id ^ 0x0055) & 0xFFFF
        for _ in range(2):
            pin_pkt = seal_packet(
                args.passphrase,
                TYPE_LOCATION_PIN,
                args.room,
                args.sender_id,
                pin_id,
                encode_location_pin(p_lat, p_lon, p_alt, args.pin_label),
                next_salt(),
                hop_count=args.hop_count,
                max_hops=args.max_hops,
            )
            sock.sendto(pin_pkt, dest)
            time.sleep(0.04)
        print(f"[TX] 2x LOCATION_PIN {args.pin_label!r} @ {p_lat:.4f},{p_lon:.4f} ({p_alt}m)", flush=True)

    # 2. Send live Opus frames (withholding any indices in drop_set to exercise selective NACK)
    cached_frames = {}
    if args.clip_frames > 0:
        for idx in range(args.clip_frames):
            cached_frames[idx] = OPUS_SILENCE_60MS
            if idx in drop_set:
                print(f"[DROP] Withholding frame #{idx} of clip #{clip_id} to trigger NACK", flush=True)
                continue
            pkt = seal_packet(
                args.passphrase,
                TYPE_CLIP_FRAME,
                args.room,
                args.sender_id,
                clip_id,
                encode_clip_frame(CODEC_OPUS_8K, idx, False, cached_frames[idx]),
                next_salt(),
                hop_count=args.hop_count,
                max_hops=args.max_hops,
            )
            sock.sendto(pkt, dest)
            time.sleep(0.045)

        duration_ms = args.clip_frames * 60
        for _ in range(2):
            end_pkt = seal_packet(
                args.passphrase,
                TYPE_CLIP_END,
                args.room,
                args.sender_id,
                clip_id,
                encode_clip_end(CODEC_OPUS_8K, args.clip_frames, duration_ms),
                next_salt(),
                hop_count=args.hop_count,
                max_hops=args.max_hops,
            )
            sock.sendto(end_pkt, dest)
            time.sleep(0.04)
        print(f"[TX] CLIP_END #{clip_id} ({args.clip_frames} fr, hop={args.hop_count})", flush=True)

    # 3. Send 2x resilient CLIP_TRANSCRIPT
    if args.caption:
        for _ in range(2):
            cap_pkt = seal_packet(
                args.passphrase,
                TYPE_CLIP_TRANSCRIPT,
                args.room,
                args.sender_id,
                clip_id,
                encode_transcript(args.caption),
                next_salt(),
                hop_count=args.hop_count,
                max_hops=args.max_hops,
            )
            sock.sendto(cap_pkt, dest)
            time.sleep(0.04)
        print(f"[TX] 2x CLIP_TRANSCRIPT #{clip_id}: {args.caption!r}", flush=True)

    # 4. Listen for real encrypted CLIP_NACKs from Yodel and retransmit missing repair frames
    repaired_indices = set()
    nacks_rx = 0
    if args.wait_nack > 0:
        deadline = time.time() + args.wait_nack
        while time.time() < deadline:
            try:
                data, addr = sock.recvfrom(2048)
            except socket.timeout:
                if drop_set and drop_set.issubset(repaired_indices):
                    break
                continue
            opened = open_packet(args.passphrase, data)
            if not opened:
                continue
            hdr, pt = opened
            if hdr["type"] == TYPE_CLIP_NACK and hdr["clip_id"] == clip_id and len(pt) >= 8:
                target_sender, base_idx, mask = struct.unpack(">HHI", pt[:8])
                if target_sender != args.sender_id:
                    continue
                nacks_rx += 1
                missing = [base_idx + bit for bit in range(32) if (mask & (1 << bit)) != 0]
                print(f"[RX NACK] from {addr} for clip #{clip_id} missing={missing}", flush=True)
                for idx in missing:
                    if idx in cached_frames:
                        rep_pkt = seal_packet(
                            args.passphrase,
                            TYPE_CLIP_FRAME,
                            args.room,
                            args.sender_id,
                            clip_id,
                            encode_clip_frame(CODEC_OPUS_8K, idx, True, cached_frames[idx]),
                            next_salt(),
                            hop_count=args.hop_count,
                            max_hops=args.max_hops,
                        )
                        sock.sendto(rep_pkt, dest)
                        repaired_indices.add(idx)
                        print(f"[TX REPAIR] frame #{idx} of clip #{clip_id} ({len(rep_pkt)}B)", flush=True)
                        time.sleep(0.03)
                if drop_set and drop_set.issubset(repaired_indices):
                    time.sleep(0.3)
                    break

    sock.close()
    print(f"[DONE] nacks_rx={nacks_rx}, repaired={sorted(repaired_indices)}", flush=True)
    if args.require_nack and (nacks_rx == 0 or not drop_set.issubset(repaired_indices)):
        sys.exit(1)


if __name__ == "__main__":
    main()
