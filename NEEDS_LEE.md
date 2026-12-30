# Needs Lee — Decisions, Open Questions & Human Gates

> **Rule for Autonomous Grind Ticks:** Every item requiring Lee's decision, purchase, visual sign-off, or physical hardware belongs **here** — never buried in prose or repeated across ticks. Reply with short codes like `"Q1-A, Q2-B"` and the agent will apply them and move items to **Resolved**.

---

## 🔴 High-Priority Decisions (Reply Anytime to Steer the Grind)

*(Zero open high-priority blockers — both iOS TestFlight `v0.1.0 (2)` and Google Play Internal Testing `v0.1.0 (3)` (`releaseStatus=completed`) are LIVE and 100% CI-automated!)*

---

## ❓ Open Product Questions (Low-Urgency / Safe Defaults Active)

*(All open product questions resolved — zero open questions!)*

---

## 📦 Hardware Arrival Gates (Blocked on Physical Delivery)

- [ ] **ELIKIDSTO `B08GQ83MJF` Bluetooth Boom-Mic Helmet Kit** (ordered for Lee)
  - *Action when arrived:* Pair with Android phone, disable 10s auto-answer in kit settings, benchmark boom mic wind rejection (`HPF 120Hz + RNNoise`) + A2DP Spotify ducking, and inspect detachable speaker/mic connector for Rev 0 custom PCB reuse.
- [ ] **2× SenseCAP Card Tracker T1000-E + clips** (ordered; ETA ~1–2 weeks)
  - *Action when arrived:* Double-tap button on USB → drag-and-drop `yodel-t1000e.uf2` → pair in **Radio & Crew Hub** → run Mt. Rose `SF7/500k` vs `SF10/250k` range test.
- [ ] **Pebble `.pbw` install & live watch test**
  - *Action when ready:* Sideload `pebble/` watchapp onto new Core Devices Pebble and verify `Select` hold PTT + `KEY_CAPTION_TEXT = 5` wrist captions.
- [ ] **Optional 3rd T1000-E / External-Antenna Relay Node**
  - *Action if pursuing Mt. Rose ↔ North Reno Yagi link:* Flash `yodel-t1000e_relay.uf2` (already compiled) and test 2-hop / 3-hop blind relay.

---

## ✅ Resolved Decisions
- **2026-12-29 (Auth v2, Crew-First Topology & 3-State Crew Presence — Spec: `docs/auth-v2-and-topology.md`):**
  - **Crew-First Data Model:** Promote **Crew** to top-level primitive (owning `crewKey[epoch]`, rooms, participation mode, and `0..2` attached IP Servers — `0` off-grid LoRa, `1` single server, `2` primary + failover). Clean taxonomy: `Crew`, `Yodel Base Server` (always IP), `RF-IP Gateway`, `Blind RF Repeater` (RF-only, zero IP/keys).
  - **Global Cloud Account + Off-Grid Local Key:** Offer **`Sign In / Create Yodel Cloud Account (@username)`** side-by-side with **`Continue Without Account (Local Key)`** during onboarding (upgradeable later in Settings).
  - **Sovereign Per-Server Auth (`auth_mode`):** Independent Django servers choose `OPEN_KEYPAIR`, `LOCAL_ACCOUNTS` (air-gapped BLM/Taxi Dispatch with 1-time phone Enrollment QR, zero Cloud sync), or `CLOUD_FEDERATED`; enforce strict `/ws` token auth in `LOCAL_ACCOUNTS`/`CLOUD_FEDERATED` and dual cookie + Ed25519 Bearer auth on `/console-ws`.
  - **3-State Crew Participation (`LIVE` / `IDLE` / `DISCONNECTED`):** Discord-style voice participation — `LIVE` (connected, autoplay ON, wake ON, bright in roster), `IDLE` (connected/spectate, autoplay OFF, wake OFF, notifications ON unless muted, greyed out in roster, can see who's talking & read feed), `DISCONNECTED` (closes `/ws`, leaves online roster, stops receiving IP traffic).
- **2026-12-29 (Google Play Internal Testing LIVE & Play CI API Verified for `com.yodelchat.app`):**
  - Created fresh Play listing **Yodel Chat** bound to `com.yodelchat.app`, uploaded `v0.1.0 (2)` (`completed` on `internal` track), and verified live Google Play Developer API read/write edit access (`POST /edits` 200, `GET /tracks` 200). Both TestFlight and Play Internal releases are now 100% CI-automated!
- **2026-12-28 (First Production EAS Builds + Live iOS TestFlight `v0.1.0 (1)`):**
  - Minted, SOPS-archived, and wired both EAS remote signing credentials (Android upload keystore + Apple `IOS_DISTRIBUTION` cert & `IOS_APP_STORE` profile with `EXPO_NO_CAPABILITY_SYNC=1`).
  - Built both **iOS `v0.1.0 (1)`** and **Android `v0.1.0 (2)`** cleanly on EAS `production` (`boundcorp/yodel@d5df28e`), and uploaded iOS `v0.1.0 (1)` to **App Store Connect / TestFlight (`VALID`)**.
- **2026-12-28 (Store CI Credentials — All 4/4 Minted, SOPS-Archived & Wired):**
  - Expo CI robot token (`mobile-release` env), App Store Connect Team API Key (`App Manager`), Google Play Release Service Account (app-level Play release rights only), and Firebase iOS APNs `.p8` key are all wired and SOPS-archived in private `boundcorp/yodel/secrets/` (full details in private `boundcorp/yodel/docs/release-ci.md`).
- **2026-12-28 (Auth & Identity v3 Architecture — Full 7-Branch `/grill-me`, Spec: `docs/auth-and-identity.md`):**
  - **Q1 (Root Anchor):** Keypair-first (`userEd25519` in Android Keystore / iOS Secure Enclave) with optional server/handle binding — works 100% off-grid with zero signup.
  - **Q2 (Multi-Device & Browser):** Dual-mode — Delegated per-device keys (`deviceEd25519` signed by root) + WhatsApp Web–style QR pairing (X25519 crew key transfer, individually revocable, no passwords), plus optional Django password/Passkey on Yodel Base for admin break-glass & browser-only users.
  - **Q3 (Zero-Knowledge vs. Server STT/Bots):** Blind relay by default on Cloud & Self-Hosted; to enable server STT/WebRTC/AI bots, Crew Owner explicitly invites the Server/Bot key as a visible, revocable Crew Member (`🤖 Yodel Base · STT`).
  - **Q4 (Crew Keys & Revocation):** MLS-lite epoch-rotated 256-bit `crewKey[epoch]` + Owner-signed Roster (0 extra bytes on 60 ms LoRa `CLIP_FRAME`s; kicks rotate to `epoch + 1` sealed via X25519 to remaining members).
  - **Q5 (Trust & Anti-Spoofing):** 3-tier trust — Crew-pinned `✓ Verified`, optional server-unique `@handle`, TOFU strangers with key tag (`ALEX#9F2A`), and **`⚠ KEY COLLISION · UNVERIFIED`** alerts on any mismatch.
  - **Q6 (Onboarding & Recovery):** Zero-signup launch (display name only) + 1-tap Invite Link/QR with explicit confirmation modal + Ed25519 challenge-response server auth; optional 1-tap Passkey/Keychain recovery backup offered later in Settings.
  - **Q7 (Wire Rollout):** Clean pre-launch cutover to Wire v3 (mandatory `keyEpoch` + Ed25519 signatures on `BEACON`/`CLIP_END`/`MEDIA_END`/`LOCATION_PIN`/`CLIP_TRANSCRIPT`, 0 B added to `CLIP_FRAME`; blind T1000-E relays forward untouched).
- **2026-12-28 (Multi-Device Cryptographic Identity & Spoof Detection):**
  - **1 User Identity Key (`userEd25519`) + Unique `deviceId` per Device:** Share one Ed25519 user identity key (or signed device cert) across multiple devices (phone, tablet, Home Base) while each device keeps its own unique `deviceId` (`senderId`) so AES-256-GCM nonces never collide.
  - **Root Signing (0 B added to live 60 ms `CLIP_FRAME`s):** Attach 64 B Ed25519 signatures (~0.15 ms verify) on `CLIP_END` (signing frames SHA-256 digest), `MEDIA_END`, `LOCATION_PIN`, `CLIP_TRANSCRIPT`, and `BEACON` (`userPubKey + callsign + deviceId + deviceLabel`).
  - **UI & Spoof Guard:** Teammates see both devices distinctly on Roster/Map (`LEE · Pixel`, `LEE · Base`) with verified checkmarks, feed messages group under `LEE`, and any other/missing key claiming `"LEE"` triggers a **`⚠ KEY COLLISION · UNVERIFIED`** alert.
- **2026-12-28 (Dual-Tier Progressive Images — `MEDIA_CHUNK` / `MEDIA_END`):**
  - Added encrypted progressive image support (`PacketType.MEDIA_CHUNK = 7`, `MEDIA_END = 8`, codec-agnostic `1=WEBP, 2=AVIF, 3=JPEG` with IEEE CRC-32 & selective `CLIP_NACK` repair).
  - Hard LoRa size ceilings: **`<= 5 KB` on `SF7/500k`** (`<= 2 KB` on `SF10/250k`), blocked in Meshtastic Text-Only Mode (`mtxt=true`), lowest TX priority (immediately yields to live PTT); full-res tier (`<= 512 KB`, `isFullResTier=true`) rides IP uplink only and upgrades existing LoRa previews in-place.
- **2026-12-28 (Q4-A, Q5-A, Q6-B):**
  - **Q4-A:** Keep mobile app lean with 1-tap Wi-Fi download for the `sherpa-onnx` offline ASR/wake pack (`SherpaModelPackManager`).
  - **Q5-A:** Keep opt-in **Hold Volume Down = PTT** when Yodel is foreground/active (alongside Pebble & T1000-E button).
  - **Q6-B:** Port the iOS native module (`CoreBluetooth` T1000-E & Meshtastic BLE, `AVAudioEngine` + Opus/RNNoise, `CryptoKit` AES-256-GCM, `NWConnection` uplink) in parallel with Android during Watch #2!
- **2026-12-28 (Netsplit Recovery — Message ID Inventory + Catch-Up):**
  - Devices track a rolling **6-hour / 50-message** inventory of `(senderId, msgId)` sent & seen, advertising a 4-byte `inventoryHash` in `BEACON` and exchanging exact missing ID lists (`SYNC_INVENTORY` / `SYNC_REQUEST`) on drift.
  - **Auto-Receive (up to 50 msgs / 6h):** Full auto-backfill (audio + transcripts + pins) over Cell/Wi-Fi (`wss://` Cloud or Home Base); lightweight text/transcript + pin auto-sync over LoRa (always yielding immediately to live PTT, never dumping IP backlogs onto LoRa).
  - **Manual Catch-Up Button:** Whenever peers advertise un-fetched message IDs (especially full audio clips over LoRa), the UI surfaces a 1-tap **`↻ N MISSED · SYNC`** banner + per-clip **`FETCH AUDIO`** action to pull missing messages on demand.
- **2026-12-28 (Grill #1–#6 + Hybrid 5G Uplink):**
  - **Offline Vector Map Tiles (Option 1):** Add `@maplibre/maplibre-react-native` + OpenFreeMap/Protomaps vector tiles + `OfflineManager` 1-tap region downloader alongside `MAP | RADAR` toggle (preserving our zero-tile SVG radar as fallback).
  - **Auto SF7 + CAD-Scanned SF10 Fallback:** Eliminate static manual crew SF7/SF10 profile choice — default `SF7/500k` RX with periodic LR1110 CAD peek on `SF10/250k` (~500 ms) + ~600 ms extended-preamble `SF10` TX for long-range captions, GPS/Pins, and bundled async clips.
  - **Repo split:** `boundcorp/yodel` (private `yodel-cloud`: `mobile/` Expo app, `hardware-research/` competitor/ODM/Pod strategy, + deferred SaaS Django backend) vs `yodel-chat/yodel-core` (PUBLIC open-source: `firmware/`, `pebble/`, `server/` self-hosted Yodel Base, `frontend/` GH Pages at `https://yodel-chat.github.io/yodel-core/`, `brand/`, `docs/`, and RF bench `scripts/`).
  - **Hybrid 5G/Wi-Fi Uplink:** Enabled by default on mobile (`CompositeTransport` = active RF + `wss://` blind packet broker via opaque `crewTopic` HMAC, configurable `serverHost` per crew in `yodel://crew/v1`, optional off-grid RF-only) so real phones can chat immediately over 5G before T1000-Es arrive.
  - **Yodel Base (`server/`):** Based on `cookiecutter-django-boundcorp`; Phase 1 = `wss://` broker + USB-Serial T1000-E gateway + Swarm NACK cache + **LiveKit** WebRTC sidecar (listen-only spectators by default, `can_tx_lora` RBAC, PTT-gated + bridge VAD); Phase 2 = **`django-ergo`** bots (configurable rooms, pluggable LLM, wake phrase, last-`X` context + tunable auto-summarization).
  - **Security posture:** Confirmation sheet before any `yodel://crew/v1` deep-link mutates crew config, `crypto.getRandomValues()` high-entropy keys + cached PBKDF2-HMAC-SHA256 (100k rounds), and per-sender replay window.
- **2026-12-28:** Keep both RF transports (`T1000-E` custom GATT for fast live voice/button PTT + `Meshtastic` BLE bridge) and default Meshtastic to **Crew Opt-In Text-Only Mode** (`meshtasticTextOnly = true`, synced in `yodel://crew/v1` QR `"mtxt"`) so public town Meshtastic repeaters carry encrypted captions, GPS beacons, and rally pins without audio bursts.
- **2026-12-27:** Deferred Django backend API work (keeping cookiecutter Docker stack with Vite, Postgres, and Garage ready to host later); focused Vite frontend on Landing (`/`), Build DIY Getting Started (`/build`), Docs (`/docs` + `/protocol`), and Yodel Pod Coming Soon (`/device`).
- **2026-12-27:** Restored the original geometric mountain-triangle + negative-space `Y` + LoRa arcs brandmark across `brand/`, `frontend/`, and `mobile/` while keeping the **`VOICE MESH RADIO`** tagline and zero mountain/snowboarding copy.
- **2026-12-27 (Q3):** Lee ordered the **ELIKIDSTO `B08GQ83MJF`** Bluetooth boom-mic kit; added to Hardware Arrival Checkpoints for mic/wind benchmark & Rev 0 harness inspection.
- **2026-12-27 (Q7-A):** Approved `MeshtasticBleTransport` (`PRIVATE_APP` portnum over stock Meshtastic BLE GATT) as a P0 3rd transport to leverage public Meshtastic coverage in town.
- **2026-12-27 (Q2-A):** Approved rolling 24h hourly autonomous grind windows (24 ticks/window) with daily digest + immediate bubble-up for new `NEEDS_LEE.md` blockers.
- **2026-12-27:** Brand tagline updated to **`VOICE MESH RADIO`**; removed all mountain & snowboarding references across the app, brand SVGs, and open-source frontend.
- **2026-12-27 (Q1-A):** Synced Yodel UI/UX to Penpot `r14` (Obsidian Dark + Daylight High-Contrast `#F4F7FA`/`#C23B06`, SVG brandmark/wordmark/lockups, reusable component library, 4-tab bottom nav, 96px Hero PTT bar).
- **2026-12-27:** Generated `cookiecutter-django-boundcorp` at repo root (`yodel/` Django backend + `frontend/` Vite React 19 open-source protocol/docs site); hardware kits planned as a separate venture.
- **2026-12-27:** Skip adjacent scat/poop project integration; proceed with Yodel standalone autonomous grind + explicit `NEEDS_LEE.md` human-attention bubbling.
- **2026-12-27:** True audio only (`libopus 1.5.2` + `Xiph RNNoise`), Unified Yodel-ARQ (no Live vs Async toggle), trainable + zero-shot wake words, musical per-action & per-rider chimes, encrypted `CLIP_TRANSCRIPT` captions, and Offline Crew QR Sync.
