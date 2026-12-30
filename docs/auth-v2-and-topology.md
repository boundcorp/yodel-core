# Yodel Auth v2, Crew-First Topology & 3-State Presence Spec

> Locked architectural specification (approved 2026-12-29). Unifies **Yodel Cloud SaaS**, **sovereign self-hosted Django servers** (home bases, taxi dispatch, air-gapped county/BLM radio), and **100% off-grid LoRa crews** under one clean data model and Discord-style participation workflow.

---

## 1. Infrastructure Taxonomy (Clean Terminology)

| Primitive | Transport | Holds Crew Keys? | Auth Layer | Role |
| :--- | :--- | :---: | :---: | :--- |
| **Crew** *(Top-level)* | Transport-agnostic (`0..N` IP servers + LoRa) | **Yes** (`crewKey[epoch]` + signed Roster) | Crew Membership (`Owner`, `Member`, `BOT_STT`) | The encrypted communication group (`#MAIN`, `#DISPATCH`, etc.). Independent of any server. |
| **Blind RF Repeater** *(Ridge Relay Node)* | **LoRa RF only** (zero IP) | **Never** | **None** | Pure radio relay (e.g., solar T1000-E on a hill). Reads only 12 B cleartext header (`hopCount < maxHops`), deduplicates, and re-radiates. |
| **Yodel Base Server** *(Cloud or Self-Hosted Django)* | **Always IP** (WAN, LAN, Starlink, intranet) | **Blind by default** (unless invited as `🤖 BOT_STT`) | **Sovereign Django Auth** (`auth_mode`) | IP WebSocket broker (`wss://`), Web Console, Swarm NACK cache, Push, optional STT/Bots. |
| **RF-IP Gateway** *(Role on a Base Server)* | **LoRa USB + IP** | **Blind** (unless invited) | Enforced by host Yodel Base (`can_tx_lora` RBAC) | A Yodel Base server with a USB T1000-E attached, bridging local RF ↔ IP clients. |

---

## 2. Crew-First Data Model & Multi-Server Peering

Mobile promotes **Crew** to the top-level primitive (replacing the earlier `1 Server = 1 Crew` nesting):

```
RootIdentity (userEd25519 + optional Yodel Cloud @username)
├── ServerProfile[] (saved IP servers + per-server auth credential/binding)
│     ├── cloud.yodelchat.com  (Cloud JWT / Ed25519)
│     └── dispatch.county.lan  (Local Django enrollment binding)
└── Crew[] (top-level encrypted groups)
      ├── crewId, name, crewKey[epoch], rooms[], isPublic
      ├── participationMode: LIVE | IDLE | DISCONNECTED
      ├── notifyWhenIdle: boolean
      └── serverIds: string[]  (0 = off-grid LoRa only; 1 = single server; up to 2 = primary + failover)
```

- **Multi-server IP peering:** A Crew may attach up to **2 simultaneous IP Servers** (e.g. a local LAN/Starlink dispatch base + Yodel Cloud failover). Existing packet deduplication (`(senderId, clipId, frameIndex)`) and `source` loop guards prevent echoes and relay storms. Server-to-server federated trunks remain Phase 2.

---

## 3. Auth v2 — Three Composable Identity & Access Layers

### Layer 1: User Identity (Cloud Account *or* Off-Grid Local Key)
1. **Local-Only Keypair (Off-Grid / Zero Account):** Generated silently on-device (`userEd25519` in Android Keystore / iOS Secure Enclave). Zero signup, zero email, zero Cloud touch.
2. **Yodel Cloud Account (`@username` on `yodelchat.com` — Optional SaaS):** Global username registration (Passkey / Email / OAuth) cryptographically bound to `userEd25519`, with an optional client-encrypted recovery vault for restoring identity/crews onto new phones. Offered side-by-side with **"Continue Without Account (Local Key)"** during onboarding and upgradeable anytime in Settings.

### Layer 2: Per-Server Auth (`auth_mode` in `yodel-base.toml`)
Every self-hosted Yodel Base is a sovereign Django install with one explicit `auth_mode`:

| `auth_mode` | Target Use Case | `/ws?topic=<hex>` Access | `/console-ws` Access | Phone Onboarding |
| :--- | :--- | :--- | :--- | :--- |
| **`OPEN_KEYPAIR`** *(default)* | Home base, trail crews, open blind relay | Open (valid Wire v2/v3 packet bounds) | Django cookie **or** paired Ed25519 Bearer token | Zero-account Crew QR |
| **`LOCAL_ACCOUNTS`** | Air-gapped orgs (BLM County Radio, Taxi Dispatch — **zero Cloud sync**) | **Strict:** valid server Bearer token (bound to active local Django `User`) or Django cookie | Django cookie **or** bound Ed25519 Bearer token | 1-time Admin **Enrollment QR** (`POST /api/auth/enroll/create` → `/api/auth/enroll/redeem`) binds phone `userEd25519` to Django `User` |
| **`CLOUD_FEDERATED`** | Self-hosted server with optional *"Sign in with Yodel Cloud"* | **Strict:** valid server Bearer token (verified Cloud proof or local user) or Django cookie | Django cookie **or** verified Cloud/paired Bearer token | Cloud-signed identity proof auto-provisions local Django `User` subject to server allowlist/RBAC |

- **Immediate Revocation:** In `LOCAL_ACCOUNTS` / `CLOUD_FEDERATED` modes, disabling a user (`is_active = False`) in Django Admin immediately blocks `/ws`, `/console-ws`, and RF Gateway TX.

### Layer 3: Crew Encryption (`crewKey[epoch]` + Owner-Signed Roster)
- Completely orthogonal to Server Auth: even on a private `LOCAL_ACCOUNTS` server, audio and transcripts remain E2E `AES-256-GCM` encrypted unless the Crew Owner explicitly invites the server's `🤖 BOT_STT` key into the signed Crew Roster.

---

## 4. 3-State Crew Participation Model (Discord-Style)

Replaces the legacy binary `LIVE / PAUSED` toggle with three intuitive per-crew states:

| State | UI Badge | Network (`/ws` & RF) | Auto-Play Audio | Wake Words | Notifications | Roster Presence | Feed & Replay |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`LIVE`** | 🟢 `LIVE` | Connected | **ON** (real-time + ARQ) | **ON** | Background alerts | **Active / Bright** (`● LEE`) | Live TX + Full Feed |
| **`IDLE`** *(Spectate)* | ⚪ `IDLE` | Connected (receives beacons, captions, clips) | **OFF** (manual tap to play) | **OFF** (mic free) | **ON** (unless muted per-crew) | **Dimmed / Spectating** (`○ LEE · Idle`) | Sees live roster & reads/replays feed from outside |
| **`DISCONNECTED`** | ⭘ `OFFLINE` | **Closed** (drops crew `/ws` socket, stops IP RX) | **OFF** | **OFF** | **OFF** | **Hidden** (leaves online roster) | Local cached history only |

### Wire Presence Signal (`BEACON`)
- `BEACON` flags bit `0x08` (`FLAG_IDLE`, orthogonal to `0x01` GPS, `0x02` Wire v3 `DeviceCert`, `0x04` `inventoryHash`):
  - `0` → peer is **`LIVE`** (rendered active/bright in Roster & Map).
  - `1` → peer is **`IDLE`** (rendered dimmed/greyed with `Idle` badge so teammates know they can read captions/receive notifications but are not live on voice).
  - When transitioning to **`DISCONNECTED`**, the client closes the crew's WebSocket and ceases transmitting beacons; the server purges cached presence for that sender so they disappear immediately from the online roster.
