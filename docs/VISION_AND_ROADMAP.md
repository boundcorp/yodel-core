# Yodel — Vision, Product Architecture & Roadmap

**Yodel — Voice Mesh Radio** (`yodel-chat/yodel-core`) is an open-source off-grid LoRa + hybrid 5G/Wi-Fi voice mesh system built for teams — combining **realtime voice mesh with automatic async fallback**, **Auth v2 sovereign servers & off-grid keys**, **Discord-style 3-state crew presence (`LIVE` / `IDLE` / `OFFLINE`)**, **true low-bitrate audio**, **zero-drop verified delivery**, and **encrypted team GPS & rally pins**.

---

## 1. Core Product Principles (Decided & Verified)

1. **True Audio Only (No STT → TTS Replacement):**
   - Hearing your crew's real voice, tone, and urgency is the whole point.
   - Powered by native **`libopus 1.5.2`** (48 kHz VoIP SILK, 60 ms frames, **6 / 8 / 12 kbps**, measured **43.2 / 58.9 / 87.8 B/fr**, In-Band FEC, PLC, DTX).
2. **TX-Side Wind & Weather Denoising:**
   - Shared 120 Hz 2nd-order Butterworth HPF (`yodel_hpf.h`) + native **Xiph RNNoise 0.1.1** (48 kHz) runs on the *transmitting* phone before Opus encodes so wind roar never wastes LoRa airtime.
   - Verified via `scripts/run_dsp_bench.sh`: **-27.68 dB** pure 25–35 mph wind attenuation (`VAD 0.15`), **1.29 ms / 60 ms frame** (46× real-time), FEC 2/2, PLC 1/1.
3. **Unified Yodel-ARQ v2/v3 (No Live vs. Async Mode Switch):**
   - Every utterance streams live immediately (`CLIP_FRAME` tagged with `clipId + frameIndex`), ends with 2× signed `CLIP_END` (`109 B` Wire v3), and receivers send selective 32-bit `CLIP_NACK` bitmasks for any dropped frames.
   - Both the sender *and* nearby peers/relays caching `clipId` can repair missing frames (**swarm repair** under the helper's own `senderId` + optional `targetSenderId`, zero key/nonce spoofing).
   - Every utterance becomes a replayable, persisted **Verified Voice Feed** entry with status filter pills (`ALL / INCOMING / REPAIRED`), per-room storage clear, progressive encrypted photos (`MEDIA_CHUNK=7` / `MEDIA_END=8`), rolling 50-msg/6h netsplit inventory sync (`SYNC_INVENTORY=9` / `SYNC_REQUEST=10`), and a tap-to-open **Clip Telemetry Inspector**.
4. **Encrypted TX Captions + Opt-In Server Background STT (`CLIP_TRANSCRIPT=5`):**
   - On-device transcription runs on TX (`OnDeviceSpeechEngine` + Android 13+ zero-contention pipe PCM fallback + SHA-256 verified optional `sherpa-onnx` offline Zipformer EN-20M pack) and sends **2× resilient** signed captions (~149 B, ~94% survival at 25% loss).
   - Self-hosted **Yodel Base Servers** stay blind by default, and optionally run offline `faster-whisper` background STT (`🤖 Yodel Base · STT`) *only* when explicitly invited by a Crew Owner into a signed `CrewRosterEpoch`.
   - Receivers attach searchable captions to the Voice Feed and push wrist captions to paired Core Devices **Pebble** watches (`KEY_CAPTION_TEXT = 5`, 256 B inbox, Long-Down mute toggle).
5. **Encrypted Crew GPS, Offline Maps & Named Rally Pins (`BEACON=4` + `LOCATION_PIN=6`):**
   - Opt-in AES-256-GCM GPS (`latE7`/`lonE7`/`altM`), 3-state presence (`FLAG_IDLE = 0x08`), Wire v3 `DeviceCert` (`0x02`), and `inventoryHash` (`0x04`) ride inside `BEACON` packets alongside 2× resilient signed `LOCATION_PIN` drops (`Rally`, `Staging`, `Hazard`, `Regroup`, or custom 32-char label).
   - Rendered on Esri ArcGIS Dark/Daylight map tiles (1-tap **5 km offline region cache**) with an instant **`MAP | RADAR`** toggle to our 100% zero-tile SVG tactical radar (`CrewMapWidget`), 24h TTL persistence, and Pebble wrist pin alerts.
6. **Single-Mic Neural Wake Words & Phonetic 0-Shot KWS:**
   - One RNNoise-cleaned `AudioRecord` stream feeds both bundled **`openWakeWord` ONNX** (`melspectrogram.onnx` + `embedding_model.onnx`, 3-take few-shot training with auto-calibrated thresholds) and phonetic Metaphone + Levenshtein 0-shot KWS — eliminating Android dual-mic contention completely.
   - Strictly state-scoped (`IDLE` / `ACTIVE_TX` / `MUTED`) with live single-mic diagnostics HUD and 3-state Crew presence awareness.
7. **Auth v2, Crew-First Topology & 3-State Presence (`docs/auth-v2-and-topology.md`):**
   - **Crew** is the top-level E2EE primitive owning `0..2` peered IP servers (`0` strict off-grid LoRa, `1` single server, `2` primary + failover) and 3-state Discord-style participation: **`LIVE`** (autoplay + wake ON), **`IDLE`** (spectate — roster/feed live, notifications ON, autoplay/wake OFF, `FLAG_IDLE 0x08`), and **`OFFLINE`** (drops `/ws` socket & leaves roster).
   - **Onboarding:** Side-by-side **`Local Key (Off-Grid)`** (zero signup) vs **`Cloud Account (@username)`** (passwordless Ed25519 challenge-verify), plus air-gapped **`LOCAL_ACCOUNTS`** Django server enrollment via one-time **`yodel://enroll/v2`** QR.
   - **4-Role Taxonomy:** `Crew`, `Yodel Base Server` (always IP), `RF-IP Gateway` (USB T1000-E + Base), and `Blind RF Repeater` (RF-only, zero IP/keys).
8. **Pluggable RF & IP Transports:**
   - **Composable IP Fallback** (independent Wi-Fi + Cellular checkboxes, `0..2` simultaneous `wss://` blind packet brokers), **T1000-E Native BLE GATT** (Auto `SF7/500k` + 500 ms CAD-scanned `SF10/250k` fallback), **Stock Meshtastic BLE Bridge** (`PRIVATE_APP = 256`, Crew Text-Only opt-in default), and **Wi-Fi UDP Multicast** for emulator/desk testing.

---

## 2. Verified Implementation Snapshot

| Layer | Status | Verification |
| :--- | :--- | :--- |
| **Mobile App (`boundcorp/yodel/mobile`, Expo 58)** | iOS & Android (`com.yodelchat.app`), Auth v2 onboarding, 3-state `LIVE/IDLE/OFF`, 0–2 peered servers, `MAP\|RADAR` + 5 km cache, WCAG Obsidian Dark & Daylight High-Contrast | `tsc --noEmit`, **28/28** TS tests, **11/11** EAS CI tests, **15/15** headless emulator UX tour (`scripts/ux_tour.py`), **TestFlight & Play Internal LIVE** |
| **Android Native Module (Kotlin + C++ NDK)** | `libopus 1.5.2` + `Xiph RNNoise 0.1.1` + `onnxruntime-android` (`openWakeWord`), Google Tink Ed25519/X25519, `BleGattQueue`, dual-server `CompositeTransport`, `OfflinePcmTranscriber` | **53/53** Android JUnit PASS + `:app:assembleDebug` + `scripts/run_dsp_bench.sh` (**-27.68 dB** wind, **1.29 ms/fr**) |
| **iOS Native Module (Swift — Q6-B Complete)** | 7 Swift files: `CoreBluetooth` T1000-E/Meshtastic, `AVAudioEngine` + `AudioToolbox` Opus/ADPCM, `CryptoKit` AES-GCM/Ed25519, `CoreLocation`, `NWPathMonitor`, atomic disk store | **63/63** exact Android↔iOS Expo API parity, all 10 Wire v2/v3 packet types, EAS iOS production build verified on TestFlight |
| **Self-Hosted Yodel Base Server (`server/`)** | Django 5 + Uvicorn ASGI: `OPEN_KEYPAIR`/`LOCAL_ACCOUNTS`/`CLOUD_FEDERATED`, `/ws` + `/console-ws` auth, 1-time `yodel://enroll/v2`, 3-state Web Console + Setup Wizard, USB `RF-IP Gateway`, Swarm NACK cache, opt-in `faster-whisper` STT | **27/27** Django Auth v2 & gateway tests PASS + live Docker deployment at `https://base.yodelchat.com/` |
| **SenseCAP T1000-E `.uf2` Firmware (`firmware/t1000e/`)** | Dedicated `tracker_t1000e` S140 v7.3.0 @ `0x27000`, Auto `SF7/500k` + 500 ms CAD `SF10/250k`, CRC-8/`YRX2`/`YTX10` USB-CDC bridge, 4-slot FIFO Blind RF Repeater | **25/25** strict C++17 host suites + PlatformIO ARM `.uf2` builds (`yodel-t1000e.uf2` & `yodel-t1000e_relay.uf2`) |
| **Pebble Watchapp (`pebble/`)** | SDK 3/4 `messageKeys` `10000..10005`, 256 B inbox, `APP_MSG_BUSY` retry queue, `PBL_ROUND` layout, UTF-8 safe copy, `PIN:` double-vibe | Strict `gcc -std=c11 -Wall -Wextra -Werror` rect & round host sim PASS |
| **Open-Source Frontend (`frontend/`)** | `/`, `/build` (130-bit CSPRNG `CrewQrBuilder`), `/docs`, `/protocol` (Airtime + `FLAG_IDLE` GPS Demos), `/device`, `/brand` + annotated mobile showcase | Portable `/` & `/yodel/` Vite builds, Dark/Daylight/Mobile Chrome audits, live at `https://yodel-chat.github.io/yodel-core/` |
| **CI & Zero-Regression Automation** | Dual-repo GitHub Actions (`Yodel Core CI`, `Deploy GitHub Pages`, `Yodel CI`, `Mobile EAS Build`) + local `./scripts/verify_all.sh` | Both repos **100% GREEN** on GitHub Actions |
| **Custom Hardware Plan** | Rev 0 Yodel Pod PCB plan *(private competitor, ODM, standalone Pod & LR1121/HaLow RF research in `boundcorp/yodel/hardware-research/`)* | [hardware-pcb-plan.md](hardware-pcb-plan.md) |

---

## 3. Roadmap & Next Milestones

### P1 — Physical Hardware Bring-Up (Blocked on Hardware Arrival — See `NEEDS_LEE.md`)
1. **T1000-E Live BLE & Range Soak Test:** Flash physical SenseCAP T1000-E cards with `yodel-t1000e.uf2`, verify BLE MTU 247 + 2M PHY + physical card button PTT + battery % reporting, and benchmark `SF7/500k` vs Auto-CAD `SF10/250k` & Blind RF Repeater (`yodel-t1000e_relay.uf2`) with `scripts/t1000e_bench.py`.
2. **Headset Boom-Mic Wind Benchmark:** Pair ELIKIDSTO `B08GQ83MJF`, disable 10s auto-answer, A/B test boom mic at 20–35 mph with `HPF 120Hz + RNNoise` on/off + Spotify A2DP ducking, and inspect detachable connector for Rev 0 PCB reuse.
3. **Pebble `.pbw` Live Watch Verification:** Sideload `pebble/` watchapp onto Core Devices Pebble and verify `Select` hold PTT, Long-Down mute, live captions, and Rally Pin double-pulse vibration.

### P2 — Phase 2 Server Extensions & Custom Hardware Venture
1. **Full `django-ergo` LLM Bots over Native `wss://` (`server/`):** Expand `@scout` & `@ergo` DM and per-channel AI assistants with pluggable LLM tools, TTS voice replies, and auto-summarization over our native `wss://` Wire v2/v3 broker *(earlier LiveKit/WebRTC sidecar plans deprecated — native `wss://` covers mobile & browser cleanly without WebRTC complexity)*.
2. **Yodel Cloud SaaS Recovery Vault & Federated Trunks (`boundcorp/yodel`):** Optional client-encrypted key/crew recovery backup and server-to-server federated crew trunks.
3. **Yodel Pod Rev 0 Bench Prototype:** `Nordic nRF5340 Audio DK` + `Semtech LR1121` (915 MHz LoRa + 2.4 GHz FLRC) + harvested 40 mm speaker & boom-mic harness.
