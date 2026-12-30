# Yodel Bench Testing Regime & Self-Hosted "Yodel Base" Server

This document specifies how a **USB-tethered SenseCAP T1000-E** (Card #2 plugged into a Linux/macOS/Windows host over magnetic USB) powers both:
1. A **solo hardware bench & neighborhood testing rig** (`scripts/t1000e_bench.py`), and
2. A **self-hosted Yodel Base Server (`server/`)** acting as an **RF-IP Gateway** — combining a zero-knowledge `wss://` 5G/Wi-Fi packet broker, Auth v2 sovereign server modes, Web Walkie-Talkie Console, blind-by-default Swarm NACK cache, and optional `faster-whisper` STT bot.

---

## 1. T1000-E USB-CDC Serial RF Bridge Protocol (`yodel_serial_bridge.h`)

Both `yodel-t1000e.uf2` and `yodel-t1000e_relay.uf2` expose a newline-delimited ASCII-hex bridge over 115200 baud USB-CDC Serial alongside BLE/LoRa, hardened with **CRC-8/SMBUS (`*XX`, poly `0x07`)** integrity verification and hardware `tsMs` timestamps:

| Direction | Frame Format | Purpose |
| :--- | :--- | :--- |
| T1000-E → PC | `YRX2,<tsMs>,<sf>,<rssiDbm>,<snrQuarterDb>,<HEX>*<CRC8>\n` | Every received LoRa packet with hardware ms timestamp, SF tag (`7`/`10`), RF telemetry & CRC-8 integrity check |
| PC → T1000-E | `YTX,<HEX>*<CRC8>\n` / `YTX10,<HEX>*<CRC8>\n` | Non-blocking `SF7` live TX or `150`-symbol CAD-wake `SF10` TX (`>= 24 B`), marked in dedup ring (CRC suffix validated; returns `YERR,BAD_CRC` on tamper) |
| PC → T1000-E | `YCFG,<freqKhz>,<sf>,<bwKhz>,<txDbm>\n` | Live-retune LR1110 (e.g. `YCFG,915000,7,500,22` or `YCFG,915000,10,250,22`) |
| PC → T1000-E | `YCAD,<0\|1>\n` / `YRELAY,<0\|1>\n` | Toggle 500 ms periodic `SF10` CAD peek or onboard Blind RF Repeater (disable relay when host runs Parrot/Base) |
| PC → T1000-E | `YSTAT\n` | Query radio status & counters (`READY`, `FREQ`, `SF`, `BW`, `TXP`, `RELAY`, `CAD`, `CADP`, `CADD`, `RX`, `RX10`, `TX`, `TX10`, `CRCE`, `TS`) |
| T1000-E → PC | `YOK,Q,<depth>,8\n` / `YOK,TX,<len>,<tsMs>\n` / `YERR,<reason>\n` | Non-blocking TX queue depth telemetry, TX completion timestamp, or validation error (`BAD_CRC`, etc.) |

---

## 2. Solo Hardware Bench & Neighborhood Testing Regime (`scripts/t1000e_bench.py`)

Connect **Card #1** via BLE to your iOS or Android phone (+ headset + Pebble), and plug **Card #2** via USB into your PC (or test against Android emulator via `--udp 127.0.0.1:49152` before hardware arrives):

1. **Sniffer Mode (`--mode sniff`):** Validates `YRX2` CRC-8, decrypts and prints every `BEACON` (including `FLAG_IDLE 0x08` & GPS), `CLIP_FRAME`, `CLIP_END`, `CLIP_NACK`, `CLIP_TRANSCRIPT`, `LOCATION_PIN`, `MEDIA_CHUNK`/`END`, and `SYNC_INVENTORY`/`REQUEST` with `puck_ts_ms`, `sf`, RSSI, SNR, hop count, and loss %.
2. **Parrot / Echo Mode (`--mode parrot`, optional `--sf10`):** Receives your full Opus clip from Card #1 over real 915 MHz LoRa, requests 32-bit `CLIP_NACK` repairs if any frames drop, archives the clip, waits 2 seconds, and transmits it back over LoRa (`YTX` or `YTX10`) as `PARROT` so you hear real end-to-end audio quality, RNNoise wind rejection, and Bluetooth A2DP ducking solo.
3. **NACK Chaos Injection (`--drop-frames 2,5` or `--drop-pct 25`):** Intentionally withholds frames when parroting back and fulfills real over-the-air 32-bit `CLIP_NACK` requests from your phone to verify Unified Yodel-ARQ on your desk.
4. **Neighborhood Walk / Drive Range Test (`--base-lat ... --base-lon ... --csv range.csv`):** Leave Card #2 in a 2nd-story window plugged into your computer while walking or driving 0.25–3 miles away; logs true Haversine distance alongside `puck_ts_ms`, `sf`, RSSI, SNR, and packet loss % across `SF7/500k` vs Auto-CAD `SF10/250k`.
5. **Deterministic CI Self-Test (`python3 scripts/t1000e_bench.py self-test`):** Verifies CRC-8/`YRX2`/`YTX10`, AES-256-GCM interop, Haversine math, and 32-bit `CLIP_NACK` parrot repair locally and in `Yodel Core CI`.

---

## 3. Self-Hosted "Yodel Base Server" (`server/`)

Shipped as a containerized **Django 5 + Uvicorn ASGI** server (`server/Dockerfile`, `server/docker-compose.yml`, `server/README.md`) — always IP-hosted (home server, Raspberry Pi, LAN/Starlink dispatch box, or VPS) with an optional USB T1000-E attached as an **RF-IP Gateway**:

```text
  [Off-Grid Crew on LoRa] <── 915 MHz ──> [USB T1000-E (RF-IP Gateway)]
                                                   │ USB-CDC Serial (YRX2/YTX*CRC8)
                                                   ▼
                                        [Yodel Base Server (Django 5 ASGI)]
                         ┌─────────────────────────┼─────────────────────────┐
                         ▼                         ▼                         ▼
             [wss:// Blind Broker &       [Web Console (LIVE/IDLE/OFF,   [Opt-In 🤖 BOT_STT
              Swarm NACK Cache]            Setup Wizard & Enroll QR)]     (faster-whisper) &
              (Auth v2: OPEN_KEYPAIR /     (Django Auth or Ed25519        Phase 2 LiveKit /
               LOCAL_ACCOUNTS /             Phone QR Pairing)             django-ergo Bots]
               CLOUD_FEDERATED)
```

### Trust, Sovereignty & Privacy Boundary
- **Blind RF Repeaters** (`yodel-t1000e_relay.uf2`) remain **RF-only and zero-key** — they never connect to IP and never decrypt audio, captions, or GPS.
- **Yodel Base Server** (`server/`) is **blind by default** (`SwarmNackCache` and `BackgroundSttBot` are `O(1)` no-ops for any uninvited crew topic). A Crew Owner must explicitly invite the server's `botEd25519` key into a signed `CrewRosterEpoch` to activate Swarm NACK frame caching or `🤖 Yodel Base · STT` captions, and revoking the bot purges all cached state instantaneously.
- **Sovereign Auth v2 (`auth_mode`):** Independent installs choose `OPEN_KEYPAIR`, air-gapped `LOCAL_ACCOUNTS` (strict `/ws` Bearer/cookie auth + one-time `yodel://enroll/v2` Enrollment QR, zero Yodel Cloud sync), or `CLOUD_FEDERATED`. See [auth-v2-and-topology.md](auth-v2-and-topology.md) and [server/README.md](../server/README.md).
