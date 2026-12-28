# Yodel Core — Voice Mesh Radio

Open-source hardware firmware, watchapp, wire protocol, documentation site, RF bench tools, and self-hosted **Yodel Base** crew server for **Yodel — Voice Mesh Radio**.

*(The private mobile app and SaaS cloud backend live separately in `boundcorp/yodel` / `yodel-cloud`.)*

---

## Repository Structure

- **`firmware/t1000e/`** — PlatformIO firmware for **SenseCAP Card Tracker T1000-E** (`nRF52840 + Semtech LR1110`), including the loop-safe blind relay core (`yodel_relay_core.h`), USB-CDC Serial RF Bridge (`yodel_serial_bridge.h`), and 13/13 strict C++17 host tests (`tests/test_relay_core.cpp`).
- **`pebble/`** — PebbleOS C watchapp (`Select` hold PTT, room cycle, replay last, mute toggle, live captions & Rally Pin alerts) + strict C11 host simulation test (`pebble/tests/pebble_sim_test.c`).
- **`server/`** — Self-hosted **Yodel Base** home/ridge crew server (Phase 1: zero-knowledge `wss://` 5G/Wi-Fi packet broker, USB-Serial T1000-E gateway, Swarm NACK cache, LiveKit WebRTC PTT/VAD bridge; Phase 2: `django-ergo` room bots).
- **`frontend/`** — Portable static Vite + React 19 + Tailwind CSS v4 protocol, DIY build, interactive demos (`ArqLiveDemo`, `LoraAirtimeCalculator`, `CrewGpsProtocolDemo`, client-side `CrewQrBuilder`), and GitHub Pages site (`VITE_BASE_PATH=/yodel/`).
- **`brand/`** — Standalone SVG brandmarks (geometric triangle + negative-space `Y` + LoRa waves), geometric wordmarks, and horizontal/vertical `VOICE MESH RADIO` lockups.
- **`docs/` & `hardware-research/`** — [protocol.md](docs/protocol.md), [yodel-base-and-bench.md](docs/yodel-base-and-bench.md), [wake-words.md](docs/wake-words.md), [hardware-pcb-plan.md](docs/hardware-pcb-plan.md), [VISION_AND_ROADMAP.md](docs/VISION_AND_ROADMAP.md), and [competitors.md](hardware-research/competitors.md).
- **`scripts/`** — Local zero-regression verifier (`verify_all.sh`), AES-256-GCM two-way peer simulator (`peer_sim.py`), and upcoming PC-tethered T1000-E bench rig (`t1000e_bench.py`).

---

## Quick Start

```bash
# Run all deterministic yodel-core verification gates (~10s)
./scripts/verify_all.sh

# Also compile ARM nRF52840 .uf2 images via PlatformIO
./scripts/verify_all.sh --firmware-uf2

# Run the docs/protocol site locally
cd frontend && npm install && npm run dev
```
