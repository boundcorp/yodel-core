#!/usr/bin/env python3
"""
PlatformIO build script:
  1. Adds Adafruit nRF52 core linker directory to LIBPATH so our S140 v7.3.0
     linker script (`linker/nrf52840_s140_v7.ld`) can INCLUDE `nrf52_common.ld`.
  2. Converts Intel HEX firmware to a drag-and-drop UF2 for the SenseCAP T1000-E
     (nRF52840 UF2 bootloader, family ID 0xADA52840) and asserts the application
     base address is strictly `0x27000` (S140 v7.3.0 boundary, never 0x26000).
"""
import os
import struct

Import("env")  # type: ignore  # provided by PlatformIO SCons

UF2_MAGIC_START0 = 0x0A324655  # "UF2\n"
UF2_MAGIC_START1 = 0x9E5D5157
UF2_MAGIC_END = 0x0AB16F30
UF2_FLAG_FAMILY_ID = 0x00002000
NRF52840_FAMILY_ID = 0xADA52840
EXPECTED_APP_BASE = 0x27000  # SoftDevice S140 v7.3.0 occupies 0x01000..0x27000

# Ensure `INCLUDE "nrf52_common.ld"` resolves when using custom board_build.ldscript
framework_dir = env.PioPlatform().get_package_dir("framework-arduinoadafruitnrf52")  # type: ignore
if framework_dir:
    env.Append(LIBPATH=[os.path.join(framework_dir, "cores", "nRF5", "linker")])  # type: ignore


def parse_intel_hex(hex_path: str) -> list[tuple[int, bytes]]:
    upper_addr = 0
    chunks: dict[int, bytearray] = {}
    with open(hex_path, "r", encoding="ascii") as f:
        for line in f:
            line = line.strip()
            if not line.startswith(":"):
                continue
            byte_count = int(line[1:3], 16)
            addr = int(line[3:7], 16)
            rec_type = int(line[7:9], 16)
            data = bytes.fromhex(line[9 : 9 + byte_count * 2])
            if rec_type == 0x00:
                full_addr = upper_addr + addr
                for i, b in enumerate(data):
                    page = (full_addr + i) & ~0xFF
                    off = (full_addr + i) & 0xFF
                    if page not in chunks:
                        chunks[page] = bytearray(b"\xff" * 256)
                    chunks[page][off] = b
            elif rec_type == 0x04:
                upper_addr = int.from_bytes(data, "big") << 16
            elif rec_type == 0x02:
                upper_addr = int.from_bytes(data, "big") << 4
            elif rec_type == 0x01:
                break
    return [(addr, bytes(chunks[addr])) for addr in sorted(chunks.keys())]


def hex_to_uf2(hex_path: str, uf2_path: str) -> tuple[int, int]:
    blocks = parse_intel_hex(hex_path)
    if not blocks:
        raise RuntimeError(f"Empty Intel HEX file: {hex_path}")
    min_addr = blocks[0][0]
    if min_addr != EXPECTED_APP_BASE:
        raise RuntimeError(
            f"Unsafe T1000-E flash base 0x{min_addr:X}: expected 0x{EXPECTED_APP_BASE:X} "
            f"(SoftDevice S140 v7.3.0 boundary). Refusing to generate UF2!"
        )
    num_blocks = len(blocks)
    with open(uf2_path, "wb") as out:
        for block_no, (addr, payload) in enumerate(blocks):
            padded = payload + b"\x00" * (476 - len(payload))
            header = struct.pack(
                "<IIIIIIII",
                UF2_MAGIC_START0,
                UF2_MAGIC_START1,
                UF2_FLAG_FAMILY_ID,
                addr,
                len(payload),
                block_no,
                num_blocks,
                NRF52840_FAMILY_ID,
            )
            footer = struct.pack("<I", UF2_MAGIC_END)
            out.write(header + padded + footer)
    return num_blocks, min_addr


def build_uf2_callback(source, target, env):  # type: ignore
    hex_path = str(target[0])
    env_name = env["PIOENV"]
    uf2_path = os.path.join(os.path.dirname(hex_path), f"yodel-{env_name}.uf2")
    blocks, min_addr = hex_to_uf2(hex_path, uf2_path)
    print(
        f"[Yodel UF2] Generated {uf2_path} ({blocks} blocks, base=0x{min_addr:X}, "
        f"S140 v7.3.0 verified, family 0xADA52840)"
    )


env.AddPostAction("$BUILD_DIR/${PROGNAME}.hex", build_uf2_callback)  # type: ignore
