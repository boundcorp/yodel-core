# Yodel — Voice Mesh Radio

Off-grid LoRa voice mesh radio (**Unified Yodel-ARQ v2**: live half-duplex PTT + automatic selective-NACK repair into verified voice clips + encrypted crew GPS & rally pins), powered by **React Native (Expo) + local native Kotlin/C++ radio/audio module + SenseCAP T1000-E + Stock Meshtastic Bridge + Pebble + Bluetooth headsets**.

---

## Repository Structure (Monorepo — Frontend + Mobile + Firmware + Watchapp)

- **`frontend/`** — Portable static **Yodel Protocol, DIY Build & Docs Web Site** (Vite + React 19 + Tailwind CSS v4 + TypeScript; builds cleanly for both Octo `/` and GitHub Pages `/yodel/` via `VITE_BASE_PATH`):
  - **Overview (`/`)**: Interactive Unified Yodel-ARQ v2 12-frame packet & `CLIP_NACK` visualizer (`ArqLiveDemo.tsx`)
  - **Build DIY (`/build`)**: Hardware BOM, `.uf2` vs zero-flash Meshtastic paths, 6-item pre-field checklist, and **100% client-side Crew QR Generator** (`CrewQrBuilder.tsx`, generating scannable `yodel://crew/v1` SVGs matching `CrewSyncCodec.kt`)
  - **Protocol v2 (`/protocol`)**: Wire framing, interactive **Semtech LoRa Airtime Calculator** (`LoraAirtimeCalculator.tsx`), and **Encrypted Crew GPS & Rally Pin Explorer** (`CrewGpsProtocolDemo.tsx`)
  - **Docs (`/docs`)**, **Yodel Pod Coming Soon (`/device`)**, and **Brand Kit (`/brand`)** — all supporting Obsidian Dark ↔ Daylight High-Contrast (`?theme=daylight`)
- **`mobile/`** — Expo React Native app (`net.boundcorp.yodel`) synced to Penpot `r14` (**Obsidian Dark + Daylight High-Contrast**, 96px glove-safe Hero PTT bar, 4-tab nav `PTT / WAKE / GEAR / CREW`):
  - **`src/design/` & `src/components/yodel/`** — Reusable design tokens + SVG component library (`YodelBrand`, `YodelIcons`, `HeroPttBar`, `ArqFeedCard`, `CrewMapWidget`, `PeerRosterCard`, `ChannelPill`, `HardwareTelemetryBar`, `BottomNavBar`) + live `/design-system` showcase
  - **`src/app/`** — PTT Voice Console & inline Crew Map (`index.tsx`), Wake Words & Sensitivity Trainer (`wake-words.tsx`), Offline Crew QR Sync (`crew-sync.tsx`), Radio & Crew Hub with RF Diagnostics (`radio-setup.tsx`), and Design System Showcase (`design-system.tsx`)
  - **`modules/yodel-radio/`** — Local Expo Native Module running real-time radio/audio/crypto off the JS thread:
    - Persistent Android foreground service (`YodelForegroundService.kt`) with lock-screen `Mute` / `Replay Last` quick actions + opt-in **Pocket Volume-Down PTT** (`./plugins/withVolumePtt`)
    - **Native `libopus 1.5.2` + `Xiph RNNoise 0.1.1` + 120 Hz Butterworth HPF** (`android/src/main/cpp/`): 48 kHz wind/weather denoising with neural VAD before encoding 60 ms VoIP Opus frames at **6 / 8 / 12 kbps** (`43.2 / 58.9 / 87.8 B/fr`, **-27.68 dB** wind attenuation, **1.29 ms/frame**, In-Band FEC, PLC, DTX)
    - **3 Pluggable Transports**: Wi-Fi UDP Multicast Mock (multi-peer unicast fan-out + self-loopback + loss sim), **T1000-E BLE GATT** (`T1000eBleTransport.kt`), and **Stock Meshtastic BLE Bridge** (`MeshtasticBleTransport.kt` + `MeshtasticProtobuf.kt`, `PRIVATE_APP = 256` with polite `LongFast` 650 ms / `ShortFast` 45 ms pacing)
    - **Encrypted Crew GPS & Named Rally Pins**: Optional AES-256-GCM GPS inside `BEACON (4)` + 2× resilient `LOCATION_PIN (6)`, zero-Play-Services `YodelLocationProvider.kt`, 24h TTL persisted map cache (`yodel_map_cache.json`), and 100% offline `react-native-svg` tactical radar (`CrewMapWidget.tsx`)
    - **On-Device TX Captions + Two-Tier Wake Words** (`OnDeviceSpeechEngine.kt` + `SherpaModelPackManager.kt` + `WakeArbiter.kt`): 2× resilient `CLIP_TRANSCRIPT (5)`, SHA-256 verified optional `sherpa-onnx` offline Zipformer EN-20M pack (~42 MB), and per-rule sensitivity tuning (`0.50..0.95`) + wind-guard
    - **Core Devices Pebble Watchapp Bridge** (`PebbleBridge.kt`): 256 B AppMessage inbox HUD, live captions, encrypted Rally Pin bearing/distance wrist alerts (`"PIN:"`), and watch-initiated PTT / room switch / mute toggle
- **`firmware/t1000e/`** — PlatformIO firmware for **SenseCAP Card Tracker T1000-E** (`nRF52840 + Semtech LR1110 + RadioLib + Bluefruit BLE`) with validated Protocol v2 relay core (`include/yodel_relay_core.h`) & 10/10 strict C++17 host tests (`tests/test_relay_core.cpp`):
  - `pio run -e t1000e` → `yodel-t1000e.uf2` (300 KB rider puck: BLE↔LoRa bridge + physical card button PTT / double-tap room switch)
  - `pio run -e t1000e_relay` → `yodel-t1000e_relay.uf2` (163 KB headless blind relay: zero-key packet repeater with 4-slot FIFO queue & 64-entry FNV-1a dedup cache)
- **`pebble/`** — PebbleOS C watchapp (`Select` hold = PTT, `Up/Down` = switch room, `Long-Up` = replay last clip, `Long-Down` = mute toggle, deduped `"PIN:"` double-pulse vibration, live `KEY_CAPTION_TEXT` HUD) + strict C11 host simulation test (`pebble/tests/pebble_sim_test.c`)
- **`brand/`** — Standalone SVG brandmarks (geometric triangle + negative-space `Y` + LoRa waves), geometric wordmarks, and horizontal/vertical `VOICE MESH RADIO` lockups
- **`yodel/`** (plus `manage.py`, `infra/`, `Dockerfile`, `Makefile`) — Deferred **Django 5.2 + django-ninja** SaaS backend scaffold (Postgres 16, Garage, Vite) reserved for future optional OIDC auth & social friend discovery
- **`docs/` & `hardware-research/`** — [protocol.md](docs/protocol.md), [wake-words.md](docs/wake-words.md), [hardware-pcb-plan.md](docs/hardware-pcb-plan.md), [VISION_AND_ROADMAP.md](docs/VISION_AND_ROADMAP.md), [AUTONOMOUS_GRIND_PLAN.md](docs/AUTONOMOUS_GRIND_PLAN.md), and [competitors.md](hardware-research/competitors.md)
- **`scripts/`** — One-command zero-regression gate (`verify_all.sh`), 12-check 2-peer Android emulator UX tour (`ux_tour.py`), two-way AES-256-GCM peer simulator (`peer_sim.py`), and native RNNoise + libopus wind benchmark (`run_dsp_bench.sh`)

---

## Quick Start

### 1. Run the Full Zero-Regression Verification Suite Locally
```bash
./scripts/verify_all.sh                  # All 7 deterministic CI gates (~35s)
./scripts/verify_all.sh --firmware-uf2   # Also build both ARM nRF52840 .uf2 images
```
Matches our 8-job GitHub Actions workflow (`.github/workflows/yodel-ci.yml`): brand-copy lint, frontend `/` & `/yodel/` Vite builds, mobile TypeScript, **19/19** Android JUnit tests, strict Pebble C11 sim, **10/10** T1000-E C++17 relay tests, native RNNoise+libopus DSP wind benchmark, and Python AES-GCM blind-relay interop.

### 2. Run the Android App Today (Over Wi-Fi or Emulator)
```bash
cd mobile
npm install
npx expo prebuild --platform android
JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 npx expo run:android
```
*(Because Yodel uses custom native BLE, audio routing, `libopus`, `RNNoise`, and a foreground service, run it as an **Expo Development Build** rather than Expo Go.)*

Turn on **Self-loopback** in Settings (⚙) for 1-phone testing, connect two phones on the same Wi-Fi, or run the 12-check 2-peer emulator UX tour:
```bash
python3 scripts/ux_tour.py --device emulator-5554
```

### 3. Run the Open-Source Frontend Site Locally
```bash
cd frontend
npm install
npm run dev
```

### 4. Flash SenseCAP T1000-E Firmware (`.uf2`)
```bash
cd firmware/t1000e
pio run -e t1000e -e t1000e_relay
```
Double-tap the T1000-E button over magnetic USB to mount `TRACKER-T1000-E`, then drag-and-drop:
- **Handheld puck:** `.pio/build/t1000e/yodel-t1000e.uf2`
- **Headless blind relay:** `.pio/build/t1000e_relay/yodel-t1000e_relay.uf2`

*(Or keep stock Meshtastic firmware on any T1000-E / Meshtastic radio and select **Meshtastic** in Yodel's Radio & Crew Hub.)*

---

## Upcoming Hardware Milestones
1. Flash `yodel-t1000e.uf2` to physical SenseCAP T1000-E cards and field-test `SF7/500k` vs `SF10/250k` and blind relay (`yodel-t1000e_relay.uf2`)
2. Benchmark ELIKIDSTO `B08GQ83MJF` Bluetooth boom-mic headset wind rejection (`HPF 120Hz + RNNoise`) & inspect detachable connector for Rev 0 custom Yodel Pod PCB reuse
3. Sideload `pebble/` `.pbw` watchapp onto Core Devices Pebble and verify live PTT + captions + Rally Pin wrist alerts
4. Port `mobile/modules/yodel-radio/ios/` (`CoreBluetooth` + `AVAudioEngine` + `libopus`/`RNNoise`) after Android field validation
