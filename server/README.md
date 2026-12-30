# Yodel Base — Self-Hosted Crew Server (`server/`)

Self-hosted IP crew broker, **RF-IP Gateway** (optional USB-CDC SenseCAP T1000-E bridge), and interactive browser Walkie-Talkie Console powered by Django 5 + Uvicorn ASGI.

## Quick Start (Docker + Optional Cloudflare Tunnel)

1. Copy the environment & server config templates:
   ```bash
   cp .env.example .env
   cp yodel-base.example.toml yodel-base.toml
   chmod 600 .env
   ```
2. Run locally on `http://localhost:8787`:
   ```bash
   docker compose up -d --build
   ```
3. Or expose over HTTPS/WSS via Cloudflare Tunnel (set `CLOUDFLARE_TUNNEL_TOKEN` in `.env`, which is gitignored):
   ```bash
   docker compose --profile tunnel up -d --build
   ```
4. Sign in at `/login/` (password or **Pair With Phone** QR) and click **`🚀 SETUP`** (auto-opens on first visit) to inspect live readiness, share a **Crew Join QR**, or mint a 1-time **Enroll Phone QR**.

---

## Auth v2 — Sovereign Per-Server Modes (`yodel-base.toml`)

Every Yodel Base server runs its own sovereign Django database and picks one of three `auth_mode` policies:

| `auth_mode` | Best For | Mobile `/ws` Auth | Browser `/console-ws` Auth | Cloud Sync? |
| :--- | :--- | :--- | :--- | :---: |
| **`OPEN_KEYPAIR`** *(default)* | Home servers, friend crews, field demos | Zero-knowledge `crewTopic` (any holder of the crew AES-256-GCM key) | Django session cookie **or** QR-paired Ed25519 Bearer token | None |
| **`LOCAL_ACCOUNTS`** | Air-gapped organizations (County Radio, Taxi Dispatch, Search & Rescue) | **Strict:** valid local Django-bound Ed25519 Bearer token required (`4401` if missing/disabled) | Django session cookie **or** enrolled Ed25519 Bearer token | **Zero Cloud** |
| **`CLOUD_FEDERATED`** | Teams using global `@username` Yodel Cloud identities | Verified Yodel Cloud / federated JWT or local token (`4401` otherwise) | Session cookie or verified Bearer token | Optional JWKS |

### Air-Gapped Phone Enrollment (`LOCAL_ACCOUNTS`)
1. Server owner/staff opens **`🚀 SETUP`** in the Web Console (or calls `POST /api/auth/enroll/create` with `{ "username": "unit7" }`).
2. Yodel Base mints a single-use `yodel://enroll/v2?srv=wss://.../ws&tok=...&user=unit7` QR code (default 30 min TTL).
3. The phone scans the QR, displays the **SERVER ENROLLMENT · AUTH V2** confirmation modal, and redeems it at `POST /api/auth/enroll/redeem` with its signed 134-byte Wire v3 `DeviceCert`.
4. The phone receives a bound Bearer token (`?token=...` + `Authorization: Bearer ...`) and connects immediately — zero passwords, zero email/SMS, zero Yodel Cloud dependency. Disabling the Django user immediately revokes `/ws` access.

---

## Shipped Features & Roadmap

- **Live Now:**
  - **Zero-Knowledge Binary Broker (`/ws?topic=<crewTopicHex>`):** Blindly relays AES-256-GCM Yodel v2/v3 wire frames; supports 0–2 peered servers per crew (primary + failover).
  - **3-State Console Presence (`LIVE | IDLE | OFFLINE`):** Encodes/decodes `BEACON_FLAG_IDLE = 0x08` (orthogonal to `0x01` GPS, `0x02` `DeviceCert`, `0x04` `inventoryHash`) with dimmed `IDLE` spectators and real WebSocket teardown on `OFFLINE`.
  - **Opt-In Background STT & Swarm NACK Cache:** Strictly blind by default; Crew Owner explicitly invites the server's `🤖 BOT_STT` key into the signed MLS-lite Crew Roster to enable offline `faster-whisper` transcription and missing-frame ARQ repair.
  - **USB-CDC T1000-E RF-IP Gateway:** Loop-safe `YRX2` / `YTX10` + CRC-8 serial bridge linking LoRa crews to IP clients (`YODEL_RF_GATEWAY_PORT`).
- **Planned:**
  - **Native `wss://` Voice + `django-ergo` Crew Bots:** Unified `wss://` binary Opus transport (LiveKit/WebRTC sidecar deprecated — our native `wss://` Wire v2/v3 implementation covers mobile + browser cleanly) with `@scout` / `@ergo` DM & channel bots, pluggable LLM tools, and fast server STT.

See [../docs/auth-v2-and-topology.md](../docs/auth-v2-and-topology.md) and [../docs/yodel-base-and-bench.md](../docs/yodel-base-and-bench.md) for the full specs.
