# Yodel Core — Voice Mesh Radio

Open-source hardware firmware, watchapp, wire protocol, documentation site, RF bench tools, and self-hosted **Yodel Base** crew server for **Yodel — Voice Mesh Radio**.

*(The private mobile app and SaaS cloud backend live separately in `boundcorp/yodel` / `yodel-cloud`.)*

---

## Repository Structure

- **`firmware/t1000e/`** — PlatformIO firmware for **SenseCAP Card Tracker T1000-E** (`nRF52840 + Semtech LR1110`, dedicated `tracker_t1000e` S140 v7.3.0 @ `0x27000`), including the loop-safe **Blind RF Repeater** core (`yodel_relay_core.h`), Auto `SF7/500k` + CAD-scanned `SF10/250k` long-range fallback (`yodel_cad_fallback.h`), CRC-8/`YRX2` USB-CDC **RF-IP Gateway** serial bridge (`yodel_serial_bridge.h`), and **25/25** strict C++17 host tests (`tests/test_relay_core.cpp`).
- **`pebble/`** — PebbleOS C watchapp (`Select` hold PTT, room cycle, replay last, mute toggle, live captions & Rally Pin alerts, `PBL_ROUND` layout, `APP_MSG_BUSY` retry queue) + strict C11 rect & round host simulation tests (`pebble/tests/pebble_sim_test.c`).
- **`server/`** — Self-hosted **Yodel Base Server** (Django 5 + Uvicorn ASGI): zero-knowledge `wss://` 5G/Wi-Fi packet broker, **Auth v2** sovereign modes (`OPEN_KEYPAIR`, air-gapped `LOCAL_ACCOUNTS` with one-time `yodel://enroll/v2` QR, `CLOUD_FEDERATED`), browser Web Console with 3-state `LIVE | IDLE | OFFLINE` presence (`BEACON FLAG_IDLE 0x08`) & first-run Setup wizard, USB-Serial T1000-E **RF-IP Gateway**, blind-by-default Swarm NACK cache, opt-in `faster-whisper` background STT bot, and **23/23** Django test suites.
- **`frontend/`** — Portable static Vite + React 19 + Tailwind CSS v4 protocol, DIY build, annotated app showcase, interactive demos (`ArqLiveDemo`, `LoraAirtimeCalculator`, `CrewGpsProtocolDemo` with `FLAG_IDLE 0x08`, client-side 130-bit CSPRNG `CrewQrBuilder`), and GitHub Pages site (`https://yodel-chat.github.io/yodel-core/`).
- **`brand/`** — Standalone SVG brandmarks (geometric triangle + negative-space `Y` + LoRa waves), geometric wordmarks, and horizontal/vertical `VOICE MESH RADIO` lockups.
- **`docs/`** — [protocol.md](docs/protocol.md), [auth-v2-and-topology.md](docs/auth-v2-and-topology.md), [auth-and-identity.md](docs/auth-and-identity.md), [yodel-base-and-bench.md](docs/yodel-base-and-bench.md), [wake-words.md](docs/wake-words.md), [hardware-pcb-plan.md](docs/hardware-pcb-plan.md), and [VISION_AND_ROADMAP.md](docs/VISION_AND_ROADMAP.md). *(Private competitor, RF-band & ODM research lives in `boundcorp/yodel`.)*
- **`scripts/`** — Local 6-gate zero-regression verifier (`verify_all.sh`), AES-256-GCM two-way peer simulator (`peer_sim.py` with `--idle` `0x08` support), and PC-tethered T1000-E RF bench rig (`t1000e_bench.py` with `YRX2`/`YTX10` + CRC-8 validation & solo parrot mode).

---

## Core Taxonomy (Auth v2)

| Primitive | Transport | Holds Crew Keys? | Role |
| :--- | :--- | :---: | :--- |
| **Crew** | `0..2` IP servers + LoRa RF | **Yes** (`crewKey[epoch]`) | Top-level encrypted group with 3-state `LIVE` / `IDLE` / `OFFLINE` participation |
| **Yodel Base Server** | Always IP (LAN, WAN, Starlink) | Blind by default | Sovereign Django server (`OPEN_KEYPAIR`, `LOCAL_ACCOUNTS`, or `CLOUD_FEDERATED`) |
| **RF-IP Gateway** | LoRa USB + IP | Blind unless invited | Yodel Base server with a USB T1000-E bridging RF ↔ IP clients |
| **Blind RF Repeater** | LoRa RF only (zero IP) | **Never** | Headless solar/ridge T1000-E repeating frames without crew keys |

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
