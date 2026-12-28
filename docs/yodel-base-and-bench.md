# Yodel Bench Testing Regime & Self-Hosted "Yodel Base" Crew Server

This document specifies how a **USB-tethered SenseCAP T1000-E** (Card #2 plugged into a Linux/macOS/Windows computer over magnetic USB) powers both:
1. A **solo hardware bench & neighborhood testing rig** (`scripts/t1000e_bench.py`), and
2. A **self-hosted Yodel Base crew server** (`base/`) that turns a home relay node into a swarm NACK helper, archive/map dashboard, off-grid `#AI` copilot, and zero-transcoding WebRTC audio bridge.

---

## 1. T1000-E USB-CDC Serial RF Bridge Protocol v1 (`yodel_serial_bridge.h`)

Both `yodel-t1000e.uf2` and `yodel-t1000e_relay.uf2` expose a newline-delimited ASCII-hex bridge over 115200 baud USB-CDC Serial alongside BLE/LoRa:

| Direction | Frame Format | Purpose |
| :--- | :--- | :--- |
| T1000-E → PC | `YRX,<rssiDbm>,<snrQuarterDb>,<HEX>\n` | Every received LoRa packet with RF telemetry |
| PC → T1000-E | `YTX,<HEX>\n` | Transmit raw sealed Yodel v2 packet over LoRa (`>= 24 B`), marked in dedup ring |
| PC → T1000-E | `YCFG,<freqKhz>,<sf>,<bwKhz>,<txDbm>\n` | Live-retune LR1110 (e.g. `YCFG,915000,7,500,22` or `YCFG,915000,10,250,22`) |
| PC → T1000-E | `YRELAY,<0\|1>\n` | Toggle onboard blind-relay dynamically (disable when PC runs Parrot/Base) |
| PC → T1000-E | `YSTAT\n` | Query radio status & counters (`YSTAT,READY=...,FREQ=...,SF=...,BW=...,TXP=...,RELAY=...,RELAYED=...,RX=...,TX=...`) |
| T1000-E → PC | `YOK,<kind>,...\n` / `YERR,<reason>\n` | Command acknowledgement or validation error |

---

## 2. Solo Hardware Bench & Neighborhood Testing Regime (`scripts/t1000e_bench.py`)

Connect **Card #1** via BLE to your Android phone (+ headset + Pebble), and plug **Card #2** via USB into your PC (or test against Android emulator via `--udp 127.0.0.1:49152` before hardware arrives):

1. **Sniffer Mode (`--mode sniff`):** Decrypts and prints every `BEACON`, `CLIP_FRAME`, `CLIP_END`, `CLIP_NACK`, `CLIP_TRANSCRIPT`, and `LOCATION_PIN` with RSSI, SNR, hop count, frame loss %, and writes structured JSONL/CSV logs.
2. **Parrot / Echo Mode (`--mode parrot`):** Receives your full Opus clip from Card #1 over real 915 MHz LoRa, requests `CLIP_NACK` repairs if any frames drop, archives the clip, waits 2 seconds, and transmits it back over LoRa as `PARROT` so you hear real end-to-end audio quality, RNNoise wind rejection (box fan / cracked car window), and Bluetooth A2DP ducking solo.
3. **NACK Chaos Injection (`--drop-frames 2,5` or `--drop-pct 25`):** Intentionally withholds frames when parroting back and fulfills real over-the-air `CLIP_NACK` requests from your phone to verify Unified Yodel-ARQ on your desk.
4. **Neighborhood Walk / Drive Range Test (`--base-lat ... --base-lon ... --csv range.csv`):** Leave Card #2 in a 2nd-story window plugged into your computer while walking or driving 0.25–3 miles away; logs true Haversine distance from every `BEACON`/`LOCATION_PIN` against RSSI, SNR, and packet loss % across `SF7/500k` vs `SF10/250k`.

---

## 3. Self-Hosted "Yodel Base" Crew Server (`base/`)

Reuses the exact same USB-Serial `T1000eSerialTransport` (plus `UdpTransport` for dev/CI) with your crew's explicit opt-in AES-256-GCM passphrase:

```text
  [Off-Grid Crew on LoRa] <── 915 MHz ──> [Roof/Window T1000-E]
                                                   │ USB-CDC Serial (YRX/YTX)
                                                   ▼
                                         [Yodel Base Server]
                          ┌────────────────────────┼────────────────────────┐
                          ▼                        ▼                        ▼
              [Swarm NACK Cache &         [#AI Agent Channel]      [Zero-Transcode
               Local Map/Audio UI]        (CLIP_TRANSCRIPT ->      WebRTC Bridge]
                                           LLM/Tools -> Reply)     (48k Opus <-> RTP)
```

### Trust & Privacy Boundary
- **Dumb blind relays** (`yodel-t1000e_relay.uf2`) remain **zero-key** — they never decrypt audio, captions, or GPS.
- **Yodel Base** is **self-hosted & opt-in per crew**: only runs on hardware you control (Rigel, Raspberry Pi, home server) with your crew key configured locally.
