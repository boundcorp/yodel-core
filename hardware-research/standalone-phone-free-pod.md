# Investigation: Standalone (Phone-Free) Yodel Pod Mode

> **Status:** Architectural Investigation · **Deferred beyond Phase 1** (keep Rev 0 PCB hardware-ready via $0.50 QSPI NOR flash; ship Phase 1 phone-assisted first, unlock standalone mode via firmware update later).

## 1. Core Question

If the custom **Yodel Pod** already integrates speakers, a microphone, a Sub-GHz LoRa radio, and an MCU/DSP, can it operate **independently of a smartphone** after initial BLE provisioning (crew key, rooms, radio profile, and delegated Ed25519 `DeviceCert` stored in flash)?

**Conclusion:** **Yes.** Our planned **`Nordic nRF5340` + `Cirrus Logic CS47L63` + `Seeed Wio-SX1262` / `Wio-LR2021`** architecture in [hardware-pcb-plan.md](../docs/hardware-pcb-plan.md) is already capable of phone-free encrypted LoRa voice **without swapping the core MCU**, provided we add a tiny **$0.40–$0.60 16 MB QSPI NOR flash (`W25Q128`)** on the Rev 0 PCB.

---

## 2. Capability Boundary: Phone-Free vs. Phone-Connected

| Capability | Standalone (Phone-Free) | Phone-Connected (BLE LE Audio + App) |
| :--- | :---: | :---: |
| **Encrypted Live PTT Voice (`CLIP_FRAME` / `CLIP_END`)** | **Yes** — Opus VOIP 6–8 kbps (or LC3) + hardware AES-256-GCM + Ed25519 signing on `nRF5340`, wired straight to local mic/speakers (zero HFP latency) | **Yes** — mixes seamlessly with phone LE Audio music |
| **Yodel-ARQ Auto-Repair & Offline Replay** | **Yes (with QSPI Flash)** — buffers ~15–30 min of 8 kbps Opus clips locally, fires `CLIP_NACK` for dropped frames, button replay, and bulk-syncs history back to phone on reconnect | **Yes** — full Voice Feed UI, search, per-clip telemetry |
| **Screen-Free Channel & Identity UX** | **Yes** — PTT paddle + rotary room dial + per-room & deterministic per-rider musical earcons | **Yes** — plus visual feed, roster, and Pebble wrist HUD |
| **Wind Filtering** | **Partial** — 120 Hz HPF + `CS47L63` on-chip DSP noise/wind gating (or quantized micro-NS) | **Full** — 120 Hz HPF + full neural Xiph RNNoise on phone |
| **Multi-Device Cryptographic Identity** | **Yes** — Pod holds its own root-signed Wire v3 `DeviceCert` + unique `deviceId` (`USER · Pod`), zero AES-GCM nonce collisions | **Yes** — unified under same root Ed25519 identity |
| **Speech-to-Text Captions & Open Wake Words** | **No** (`sherpa-onnx` ~42 MB needs phone RAM/CPU; a single-phrase tiny KWS is feasible later) | **Yes** — live STT transcripts + trainable & zero-shot wake words |
| **Stereo Music Streaming (A2DP / LE Audio)** | **No** (no phone source) | **Yes** — native `nRF5340` BLE LE Audio (LC3) mixing |
| **Hybrid 5G/Wi-Fi Uplink (`Yodel Base`), Maps & Photos** | **No** (LoRa RF only; optional GNSS chip for standalone GPS `BEACON`s) | **Yes** — full `CompositeTransport`, offline maps, progressive `MEDIA_CHUNK` photos, Crew QR setup & key rotation |

---

## 3. Hardware Part-Swap Ramifications

### Option A (Recommended for Rev 0): Add 16 MB QSPI NOR Flash (`W25Q128JV`) to `nRF5340` BOM
- **COGS impact:** **+$0.40 – $0.60** (1k qty).
- **PCB & power impact:** Tiny 5×6 mm WSON-8 package (`nRF5340` has a dedicated hardware QSPI controller); ~1 µA deep power-down current (negligible effect on 800–1,000 mAh battery).
- **Regulatory / FCC impact:** **Zero.**
- **Why do it on Rev 0 even if Phase 1 is phone-assisted:** Future-proofs the PCB so full standalone clip buffering, `CLIP_NACK` repair, and phone catch-up sync can ship purely via USB/BLE DFU firmware update with zero board respin.

### Option B (Not Recommended): Swap `nRF5340` → `ESP32-S3`
- **Pros:** ~$2–$3 lower module cost, 240 MHz dual-core + vector SIMD headroom (can run full neural RNNoise + Opus + tiny wake-word on-chip), plus integrated Wi-Fi (could reach `Yodel Base` directly from a Wi-Fi hotspot without a phone).
- **Critical downsides:**
  1. **Loses Bluetooth LE Audio (LC3) & Classic A2DP music streaming.** `ESP32-S3` is BLE 5.0 only (no Classic A2DP and no BLE Isochronous Channels), killing the core "music in your headset + seamlessly mixed LoRa voice" value proposition.
  2. **~3–5× higher idle power draw** (~15–30 mA vs. `nRF5340` ~3–5 mA), reducing multi-day cold-weather battery life to roughly ~1 day without aggressive sleep compromises.
  3. **Wider FCC / RF co-existence matrix** if 2.4 GHz Wi-Fi runs alongside 915 MHz LoRa.
- **Verdict:** **Keep `nRF5340` + `CS47L63`.** Do not sacrifice LE Audio music and standby battery life.

### Option C (Optional / Rev 1): Add Standalone GNSS Receiver (`ATGM336H` or `u-blox MAX-M10S`)
- *Technical note:* Semtech's `LR1110` alone captures raw GNSS almanac scans that require cloud or phone assistance to solve into lat/lon (the SenseCAP T1000-E pairs an `LR1110` with a separate `AG3335` GNSS chip for standalone coordinates).
- **COGS impact:** **+$3.50 – $8.00** (GNSS module + ceramic patch antenna).
- **PCB / enclosure impact:** Requires a ~12×12 mm sky-facing ceramic antenna keepout on top of the pod (~5–10 mm extra board length).
- **Power impact:** Duty-cycled (2–3 s hot fix every 60 s) averages **< 1.5 mA** — easily handled by an 800–1,000 mAh battery.
- **Regulatory / FCC impact:** **Zero** intentional-radiator cost (GNSS is receive-only; stays within ~$2k–$5k FCC Part 15B budget).
- **Verdict:** Defer to Rev 1 unless phone-free crew GPS tracking becomes a top field request.

### Note on `nRF52840`
- Keep `nRF52840` solely for dumb BLE-to-LoRa bridges like the SenseCAP T1000-E (`firmware/t1000e`). It lacks the RAM/CPU headroom to run simultaneous Opus/LC3 encode+decode + Wire v3 crypto + BLE audio for a standalone Pod.

---

## 4. Firmware Complexity & Phased Rollout Strategy

The largest cost of standalone mode is **firmware engineering scope**, not BOM cost:
- **Phase 1 (Phone-Assisted Pod):** Thin Zephyr firmware on `nRF5340` (`LE Audio LC3` music mixing + SPI LoRa bridge + physical PTT/dial + audio chimes). Fast to bring up on the `nRF5340 Audio DK`.
- **Phase 2+ (Standalone Firmware Upgrade on Same Rev 0 PCB):** Port Opus/LC3 voice encode+decode, Wire v3 AES-256-GCM + Ed25519 `DeviceCert` signing, `ClipRepairManager`, QSPI clip ring buffer, and BLE catch-up sync into Zephyr C/C++ — shipped via firmware update to existing Rev 0 units.
