# Yodel — Vision, Product Architecture & Roadmap

**Yodel — Voice Mesh Radio** (`yodel-chat/yodel-core`) is an off-grid LoRa voice mesh system built for teams — combining **realtime voice mesh with automatic async fallback**, **multi-room channels**, **true low-bitrate audio**, **zero-drop verified delivery**, and **encrypted team GPS & rally pins**.

---

## 1. Core Product Principles (Decided & Verified)

1. **True Audio Only (No STT → TTS Replacement):**
   - Hearing your crew's real voice, tone, and urgency is the whole point.
   - Powered by native **`libopus 1.5.2`** (48 kHz VoIP SILK, 60 ms frames, **6 / 8 / 12 kbps**, measured **43.2 / 58.9 / 87.8 B/fr**, In-Band FEC, PLC, DTX).
2. **TX-Side Wind & Weather Denoising:**
   - Shared 120 Hz 2nd-order Butterworth HPF (`yodel_hpf.h`) + native **Xiph RNNoise 0.1.1** (48 kHz) runs on the *transmitting* phone before Opus encodes so wind roar never wastes LoRa airtime.
   - Verified via `scripts/run_dsp_bench.sh`: **-27.68 dB** pure 25–35 mph wind attenuation (`VAD 0.15`), **1.29 ms / 60 ms frame** (46× real-time), FEC 2/2, PLC 1/1.
3. **Unified Yodel-ARQ v2 (No Live vs. Async Mode Switch):**
   - Every utterance streams live immediately (`CLIP_FRAME` tagged with `clipId + frameIndex`), ends with 2× `CLIP_END`, and receivers send selective `CLIP_NACK` bitmasks for any dropped frames.
   - Both the sender *and* nearby peers/relays caching `clipId` can repair missing frames (**swarm repair**).
   - If ≥15% of frames dropped live, Yodel chimes and auto-plays the clean verified clip ~1 second later. Every utterance becomes a replayable, persisted **Verified Voice Feed** entry with status filter pills (`ALL / INCOMING / REPAIRED`), per-room storage clear, and a tap-to-open **Clip Telemetry Inspector**.
4. **Encrypted TX Captions + Pebble Wrist HUD (`CLIP_TRANSCRIPT=5`):**
   - Optional on-device transcription runs on TX (`OnDeviceSpeechEngine` + SHA-256 verified optional `sherpa-onnx` offline Zipformer EN-20M pack) and sends **2× resilient** encrypted captions (~40–100 B, ~94% survival at 25% loss).
   - Receivers attach searchable captions to the Voice Feed and push wrist captions to paired Core Devices **Pebble** watches (`KEY_CAPTION_TEXT = 5`, 256 B inbox, Long-Down mute toggle).
5. **Encrypted Crew GPS & Named Rally Pins (`BEACON=4` + `LOCATION_PIN=6`):**
   - Opt-in AES-256-GCM GPS (`latE7`/`lonE7`/`altM`) rides inside `BEACON` packets alongside 2× resilient named `LOCATION_PIN` drops (`Rally`, `Staging`, `Hazard`, `Regroup`, or custom 32-char label).
   - Rendered on a 100% offline `react-native-svg` tactical radar (`CrewMapWidget`) with 24h TTL disk persistence (`yodel_map_cache.json`) and instant Pebble wrist alerts (`"PIN: Meet Point (252m NE - AUDREY)"` + deduped double-pulse vibration).
6. **Two-Tier Trainable Wake Words (State-Scoped):**
   - Unlimited **zero-shot typed phrases** + **5-take on-device wind-augmented few-shot acoustic prototypes** (`WakeArbiter` + `LogBandWakeEmbedder`) with per-rule sensitivity tuning (`0.50..0.95`) and automatic `+5%` wind-guard tightening.
   - Strictly state-scoped (`IDLE` / `ACTIVE_TX` / `MUTED`) to prevent accidental misfires.
7. **Musical Earcons & Deterministic Per-Rider Chimes:**
   - Synthesized cues for Start/Stop/Cancel TX, Mute/Unmute, Room Switch, Wake Hit, and Repaired Clip Ready, plus deterministic 2-note rider chimes (`♪E-C`, `♪D-A`, etc.) and live `PeerRosterCard` auditioning.
8. **Zero-Friction Offline Crew QR Sync (`yodel://crew/v1`):**
   - Scannable QR codes (generated in-app OR via the 100% client-side web generator on `/build`) sync crew AES-256-GCM key, rooms, LoRa RF profile, Opus bitrate, and shared zero-shot wake words completely offline.
9. **3 Pluggable Transports & Blind-Relay Architecture:**
   - **Wi-Fi UDP Multicast** (multi-peer unicast fan-out + loopback + loss sim), **T1000-E Native BLE GATT**, and **Stock Meshtastic BLE Bridge** (`PRIVATE_APP = 256`, polite 650 ms `LongFast` / 45 ms `ShortFast` pacing).
   - `hopCount` is masked out of AES-256-GCM AAD so headless blind relays (`yodel-t1000e_relay.uf2`) repeat packets (`maxHops <= 4`) with zero crew keys, 4-slot FIFO queue, and 64-entry FNV-1a dedup cache.

---

## 2. Verified Implementation Snapshot (`boundcorp/yodel`)

| Layer | Status | Verification |
| :--- | :--- | :--- |
| **Expo React Native App (SDK 58)** | Penpot `r14` Obsidian Dark + Daylight High-Contrast, 4-tab nav, 96px Hero PTT, Crew Map, Telemetry Sheet | `npx tsc --noEmit` + **12/12** 2-peer emulator UX tour (`scripts/ux_tour.py`) |
| **Native C++ Audio (`libopus` + `RNNoise`)** | Compiled (`x86_64` + `arm64-v8a`), shared `yodel_hpf.h` | `scripts/run_dsp_bench.sh` (**-27.68 dB** wind, **1.29 ms/fr**, FEC/PLC 100%) |
| **Kotlin Radio / ARQ / Meshtastic / GPS / Store** | 3 transports, encrypted GPS/Pins, `SherpaModelPackManager`, Volume-Down PTT | **19/19** JUnit (`:yodel-radio:testDebugUnitTest`) + debug APK |
| **SenseCAP T1000-E `.uf2` Firmware** | `yodel-t1000e.uf2` (300 KB) & `yodel-t1000e_relay.uf2` (163 KB) | **10/10** strict C++17 host suites + PlatformIO ARM builds |
| **Pebble Watchapp** | 256 B inbox HUD, `KEY_CAPTION_TEXT=5`, `CMD_MUTE_TOGGLE=7`, deduped `PIN:` double-vibe | Strict `gcc -std=c11 -Wall -Wextra -Werror` host sim PASS |
| **Open-Source Vite Frontend (`frontend/`)** | `/`, `/build` (Crew QR Builder), `/docs`, `/protocol` (Airtime + GPS Demos), `/device`, `/brand` | Portable `/` & `/yodel/` Vite builds + Dark/Daylight/Mobile Chrome audits |
| **CI & Zero-Regression Automation** | `.github/workflows/yodel-ci.yml` (8 parallel jobs) + `scripts/verify_all.sh` | Local full gate PASS + GitHub Actions CI |
| **Custom OEM Hardware Research** | Rev 0 Yodel Pod PCB plan + competitor matrix (incl. Naro GlideMax & Rocky Talkie) | [hardware-pcb-plan.md](hardware-pcb-plan.md), [competitors.md](../hardware-research/competitors.md) |

---

## 3. Roadmap & Remaining Milestones

### Completed P0 (Watch #1 — 100% Verified)
- Meshtastic BLE Bridge (`MeshtasticBleTransport` + `MeshtasticProtobuf`)
- Penpot `r14` Design & Component Library + Daylight High-Contrast Mode + Universal `VOICE MESH RADIO` Rebrand
- 2× Resilient `CLIP_TRANSCRIPT` + Per-Clip Hop/Loss Telemetry + Clip Telemetry Inspector + Status Filters + Per-Room Feed Clear
- Pocket Volume-Down Hardware PTT + Live TX/RX Waveform Bars + Lock-Screen Notification Quick Actions
- SHA-256 Verified Offline `sherpa-onnx` Model Pack Manager + Per-Rule Wake Sensitivity Tuning & Wind-Guard
- Encrypted Crew GPS (`BEACON` + `LOCATION_PIN`), Offline `CrewMapWidget` with Named Pin Composer, 24h Map Persistence, and Pebble Pin Alerts
- Native RNNoise + libopus Wind Stress Benchmark, 10/10 T1000-E C++ Relay Tests, Pebble C11 Host Sim, Simultaneous 2-Peer Stress Tour, Portable Vite Frontend + Interactive Demos + Client-Side Crew QR Builder, and 8-Job GitHub Actions CI

### P1 — Physical Hardware Bring-Up (Blocked on Hardware Arrival — See `NEEDS_LEE.md`)
1. **T1000-E Live BLE & Range Soak Test:** Flash physical SenseCAP T1000-E cards with `yodel-t1000e.uf2`, verify BLE MTU 247 + 2M PHY + physical card button PTT + battery % reporting, and benchmark `SF7/500k` vs `SF10/250k` & blind relay (`yodel-t1000e_relay.uf2`).
2. **Headset Boom-Mic Wind Benchmark:** Pair ELIKIDSTO `B08GQ83MJF`, disable 10s auto-answer, A/B test boom mic at 20–35 mph with `HPF 120Hz + RNNoise` on/off + Spotify A2DP ducking, and inspect detachable connector for Rev 0 PCB reuse.
3. **Pebble `.pbw` Live Watch Verification:** Compile/sideload `pebble/` watchapp onto Core Devices Pebble and verify `Select` hold PTT, Long-Down mute, live captions, and Rally Pin double-pulse vibration.

### P2 — Cross-Platform, Optional Hosting & Custom Hardware Venture
1. **iOS Native Module (`mobile/modules/yodel-radio/ios/`):** Port `YodelProtocol`, `CoreBluetooth` T1000-E & Meshtastic transports, and `AVAudioEngine` + `libopus` + `RNNoise` XCFramework.
2. **Frontend Static Publishing:** Deploy `frontend/dist` to GitHub Pages (`/yodel/`) or Octo (`/`) when Lee greenlights public release.
3. **Optional SaaS Backend (`yodel/`):** Activate the deferred `cookiecutter-django-boundcorp` Docker stack (Django 5.2, Postgres 16, Garage) when OIDC auth & social friend discovery are prioritized.
4. **Yodel Pod Rev 0 Bench Prototype:** `Nordic nRF5340 Audio DK` + `Seeed Wio-SX1262/LR2021` + harvested 40 mm speaker & boom-mic harness.
