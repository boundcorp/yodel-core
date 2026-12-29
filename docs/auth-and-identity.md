# Yodel Auth & Identity Architecture (v3 Cutover Spec)

> Locked architectural blueprint from the 2026-12-28 design review. Designed to work identically **100% off-grid over 915 MHz LoRa** and **online with Yodel Base / Yodel Cloud servers**, while keeping onboarding under 15 seconds for non-technical family and team members.

---

## 1. Design Summary (7 Locked Decisions)

| # | Area | Locked Design |
| :--- | :--- | :--- |
| **Q1** | **Root Identity Anchor** | **Keypair-first (`userEd25519`)** generated on-device in Android Keystore / iOS Secure Enclave. Zero signup required; works completely off-grid with optional server/handle binding. |
| **Q2** | **Multi-Device & Browser Login** | **Dual-mode:** Delegated per-device keys (`deviceEd25519` signed by `userEd25519` root) paired via **WhatsApp Web–style QR scan** (X25519 ephemeral key transfer, individually revocable, zero passwords), **plus** optional Django username/password or Passkey on Yodel Base for admin break-glass & browser-only users. |
| **Q3** | **Zero-Knowledge vs. Server Powers** | **Blind relay by default** across both Yodel Cloud and self-hosted Yodel Base. To enable server-side STT (`faster-whisper`), WebRTC bridging, or AI bots, the Crew Owner explicitly invites the **Server / Bot Ed25519 identity as a visible Crew Member** (rendered in Roster with a `🤖 BOT / STT` badge and revocable anytime). |
| **Q4** | **Crew Keys & Revocation** | **MLS-lite epoch-rotated 256-bit `crewKey` (`keyEpoch: uint16`) + Crew Owner–signed Membership Roster.** Still 1 shared symmetric key per epoch (**0 extra bytes** on live 60 ms LoRa `CLIP_FRAME`s). Kicking a member or lost device rotates to `epoch + 1`, sealed via X25519 only to remaining members (via server mailbox or next LoRa contact). |
| **Q5** | **Trust, Handles & Spoof Guard** | **3-tier trust:** (1) Crew-pinned `userPubKey ↔ name` (`✓ Verified`), (2) Optional server-unique `@handle` bound to `userPubKey`, (3) TOFU-pinned strangers/public peers with short key tag (`ALEX#9F2A`). Any different key claiming a pinned name or `@handle` raises **`⚠ KEY COLLISION · UNVERIFIED`**. |
| **Q6** | **Onboarding & Recovery** | **Zero-signup launch** (silently generates keys, asks only for display name) + **1-tap Invite Link/QR** (`yodel://join/...` or `https://<server>/join/<token>`) with explicit confirmation modal + **Ed25519 challenge-response** server auth. Optional 1-tap encrypted Passkey / Keychain identity backup offered later in Settings. |
| **Q7** | **Wire Rollout** | **Clean pre-launch cutover (Wire v3):** Mandatory `keyEpoch` + 64 B Ed25519 signatures on `BEACON`, `CLIP_END`, `MEDIA_END`, `LOCATION_PIN`, and `CLIP_TRANSCRIPT` (**0 extra bytes** on 60 ms `CLIP_FRAME`s). Blind T1000-E relays forward packets untouched. |

---

## 2. Cryptographic Key Hierarchy

```mermaid
flowchart TD
    Root["userEd25519 Root Key\n(Primary Phone Keystore / Secure Enclave)"]
    Dev1["Device Cert #1\n(Pixel: deviceId + deviceEd25519 + X25519)"]
    Dev2["Device Cert #2\n(Desktop Browser: QR-paired, revocable)"]
    CrewOwner["Crew Owner Key\n(adminEd25519 = creator's userEd25519)"]
    Roster["Signed Crew Roster\n(crewId, keyEpoch, members[], revoked[])"]
    CrewKey["256-bit crewKey[epoch]\n(HKDF-SHA256 -> room AEAD keys + blind crewTopic)"]
    Bot["Yodel Base / AI Bot\n(Explicit optional Crew Member keypair)"]

    Root -->|signs| Dev1
    Root -->|signs via QR| Dev2
    CrewOwner -->|signs| Roster
    CrewOwner -->|X25519 sealed-box| CrewKey
    CrewKey -.->|granted only if invited| Bot
```

### Key Primitives
- **Identity & Signing:** `Ed25519` (32 B public key, 64 B signature, ~0.15 ms verify on mobile).
- **Key Wrapping / Device Pairing / Epoch Distribution:** `X25519` + `HKDF-SHA256` + `AES-256-GCM` (sealed-box).
- **Symmetric Channel AEAD:** `AES-256-GCM` (12 B nonce, 12 B auth tag) keyed by:
  - `roomKey = HKDF-SHA256(ikm = crewKey[epoch], salt = crewId, info = "yodel-v3-room:" || roomId || ":" || keyEpoch)`
  - `crewTopic = HMAC-SHA256(key = crewId, msg = "yodel-uplink-v3")[0..16]` (opaque to blind relays).
- **Nonce Safety:** Each device has its own unique `deviceId` (`uint16`) and persisted monotonic `nonceCounter` (`uint32` saved atomically before use / bumped by `+1000` on cold boot), eliminating GCM nonce reuse across restarts and across multiple devices owned by the same user.
- **Swarm Repair Integrity:** Helper nodes never forge the original sender's `senderId`. Repair frames use the helper's own `deviceId` + nonce space while referencing `(origSenderId, origClipId)` in the repair payload; receivers verify the final reconstructed clip against the original sender's Ed25519 signature in `CLIP_END` (`SHA-256` over ordered Opus frames).

---

## 3. Core Flows

### A. Zero-Friction Family Onboarding ("The 15-Second Flow")
```mermaid
sequenceDiagram
    participant Lee as Crew Owner (Lee)
    participant Srv as Yodel Base (Blind Relay)
    participant New as New Member (Audrey)

    New->>New: First launch: generate userEd25519 + deviceEd25519 in Keystore
    New->>New: Ask only: "What should your crew call you?"
    Lee->>New: Share 1-tap Invite Link / QR (crewId, crewKey[epoch], serverUrl, inviteSig)
    New->>New: Show explicit Confirmation Modal (Crew, Inviter, Server, Bot/STT badge)
    New->>Srv: POST /api/auth/challenge (userPubKey + deviceCert)
    Srv-->>New: 32-byte nonce
    New->>Srv: POST /api/auth/verify (Ed25519 sig over nonce)
    Srv-->>New: Short-lived session JWT + WebSocket access
    New->>Lee: Announce userPubKey (via Server or LoRa BEACON)
    Lee->>Srv: Publish updated Owner-signed Roster (pins Audrey's key)
```

### B. Desktop Browser QR Pairing (WhatsApp Web Model)
1. Desktop browser opens `https://base.yodelchat.com/` and generates an ephemeral `WebCrypto` `Ed25519` + `X25519` keypair in IndexedDB (non-extractable) and displays a pairing QR containing `(sessionNonce, browserEd25519Pub, browserX25519Pub, serverOrigin)`.
2. User scans the QR from their phone's Yodel app and taps **Approve Device ("Chrome on Linux")**.
3. Phone signs a `DeviceCert(userPubKey, browserEd25519Pub, deviceId, label, issuedAt, expiresAt)`, seals the user's active `crewKey[epoch]` bundle to `browserX25519Pub`, and relays the encrypted bundle via the server's ephemeral pairing channel.
4. Browser decrypts the crew keys locally, authenticates its WebSocket with `DeviceCert` + challenge signature, and immediately joins the crew with the user's identity (`LEEWARD · Browser`) — **zero passwords typed**.
5. Admin break-glass: Django `/login/` (username/password or Passkey) remains available on self-hosted Yodel Base for server administration and browser-only accounts.

### C. Explicit Server / Bot Crew Membership (Transparent STT & AI)
- By default, a Yodel Base or Yodel Cloud server **cannot decrypt** any crew packet.
- If a Crew Owner toggles **"Enable Server STT / AI Bot"** for a crew:
  1. The phone fetches the server's `botEd25519Pub` + `botX25519Pub` from `/api/server`.
  2. The phone seals `crewKey[epoch]` to `botX25519Pub` and adds `botEd25519Pub` to the Owner-signed Roster with role `BOT_STT`.
  3. Every crew member immediately sees **`🤖 Yodel Base · STT`** in the Crew Roster — full transparency, zero hidden decryption, and 1-tap revocable (triggers `epoch + 1` rotation!).

### D. Member / Device Revocation (MLS-Lite Epoch Rotation)
1. Crew Owner taps **Remove Member** or **Revoke Device**.
2. Owner generates random 256-bit `crewKey[epoch + 1]`, updates the signed Roster (`revoked[]`), and creates a compact `EPOCH_KEY_UPDATE` bundle sealing `crewKey[epoch + 1]` via X25519 to each remaining active member.
3. Online members receive `EPOCH_KEY_UPDATE` immediately from the server mailbox; off-grid LoRa members catch up automatically on next RF contact via `BEACON` `keyEpoch` mismatch detection.
4. Revoked members lose server WebSocket auth immediately and cannot decrypt any `epoch + 1` LoRa or IP packets.

---

## 4. Wire v3 Packet Impact (LoRa Airtime Budget)

| Packet Type | Extra Overhead vs. v2 | Notes |
| :--- | :--- | :--- |
| `CLIP_FRAME` (60 ms Opus) | **+0 B** | Keyed by `roomKey[epoch]`; verified in batch via `CLIP_END` SHA-256 digest! |
| `BEACON` | +66 B (`keyEpoch` + `userKeyHash` + `sig` or `deviceCert`) | Still fits comfortably under 220 B LoRa MTU (`~120 B` total, ~58 ms on `SF7/500k`). |
| `CLIP_END` | +82 B (`keyEpoch` + 16 B frames SHA-256 prefix + 64 B Ed25519 sig) | Proves authenticity + tamper-free integrity of all live + repaired Opus frames! |
| `CLIP_TRANSCRIPT` | +66 B (`keyEpoch` + 64 B Ed25519 sig) | Caps wire caption to 110 B (or signs digest inside `CLIP_END` when co-transmitted). |
| `LOCATION_PIN` / `MEDIA_END` | +66 B (`keyEpoch` + 64 B Ed25519 sig) | Authenticates GPS pins and full-image CRC-32 / SHA-256 metadata. |
| **T1000-E Blind Relay Firmware** | **No change required** | Only inspects 12 B cleartext header (`version`, `type`, `hopCount`, `maxHops`); forwards v3 payloads blindly! |

---

## 5. Phased Implementation Plan (Watch #3)

1. **Phase A (Hardening Foundation):** Helper-signed swarm repair + persisted monotonic `nonceCounter` + per-sender replay window + explicit `yodel://crew/v1` confirmation modal + `allowBackup="false"` + Sherpa HTTPS/SHA-256.
2. **Phase B (Wire v3 Identity & Signatures):** On-device `userEd25519` + `deviceEd25519` Keystore/Secure Enclave generation, signed `BEACON`/`CLIP_END`/`CLIP_TRANSCRIPT`/`LOCATION_PIN`/`MEDIA_END`, 3-tier trust UI & `⚠ KEY COLLISION · UNVERIFIED` alerts.
3. **Phase C (MLS-Lite Epochs & Explicit Bot Membership):** `keyEpoch` rotation + Owner-signed Roster + X25519 sealed-box invite/rotation + explicit `🤖 Yodel Base · STT` member invite flow on server & mobile.
4. **Phase D (Server Challenge-Response Auth + Browser QR Pairing):** `/api/auth/challenge`, `/api/auth/verify`, `/api/handles`, WhatsApp Web–style QR device pairing on `base.yodelchat.com`, and optional Passkey encrypted backup in mobile Settings.
