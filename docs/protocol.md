# Yodel Wire Protocol v2 (Unified Yodel-ARQ)

Yodel eliminates the "Live vs Async" mode switch. **Every utterance streams live AND becomes a verifiably delivered historical clip via selective-repeat NACK repair.**

## 1. Radio Profiles (US915) & FCC §15.247 DTS Compliance
| Profile | Freq | SF | BW | CR | Preamble | TX Power | Mode & FCC Note |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `LIVE_SF7_BW500` (Default RX) | 915.0 MHz | 7 | 500 kHz | 4/5 | 8 sym (`3.14 ms` w/ 4.25 sync) | +22 dBm | **FCC §15.247 DTS** (`>= 500 kHz` 6 dB BW); 8 kbps Opus (60 ms or 180 ms aggregated frames) |
| `DEEP_SF9_BW500` (Production DTS Fallback) | 915.0 MHz | 9 | 500 kHz | 4/5 | 60 sym (`65.8 ms` w/ 4.25 sync) | +22 dBm | **FCC §15.247 DTS** compliant deep-range tier for captions, GPS beacons, pins & async clips |
| `DEEP_SF10_BW250` (Bench / FHSS-Only Legacy) | 902–928 MHz FHSS | 10 | 250 kHz | 4/5 | `<= 60` sym (FHSS `<= 400 ms` dwell) | +22 dBm | **Async/captions only** (not live 60 ms streaming); US915 production requires 50-ch FHSS (`<= 400 ms` dwell) — never fixed-freq `915.0 MHz` at `+22 dBm` |

- **Automatic Dual-Modem CAD Fallback (`yodel_cad_fallback.h`):** T1000-E nodes stay on `SF7 / 500 kHz` RX ~98% of the time for zero-latency 60 ms live voice, suppressing CAD peeks for `1500 ms` after any `SF7` RX/TX burst and whenever TX frames are queued. When idle on `SF7`, the LR1110 performs a ~10 ms hardware Channel Activity Detection (CAD) peek on `SF10 / 250 kHz` every **`500 ms`**:
  - `CAD_FREE` → immediately snaps back to `SF7 / 500 kHz` RX.
  - `CAD_DETECTED` → holds `SF10 / 250 kHz` RX dwell (up to `1200 ms`) to decode the incoming long-range packet (transmitted with a `150`-symbol / `614.4 ms` extended preamble), then snaps straight back to `SF7` on `RX_DONE`.
  - Blind relays preserve the received tier (`SF7` vs `SF10`) so `SF10` packets rebroadcast on `SF10` with the extended preamble.
  - USB-Serial bridge (`yodel_serial_bridge.h`) emits hardened CRC-8/SMBUS (`poly=0x07`) frames `YRX2,<tsMs>,<sf>,<rssiDbm>,<snrQuarterDb>,<HEX>*<CRC8>` and accepts optional `*<CRC8>` on all commands (`YTX`, `YTX10` extended-preamble `SF10`, `YCFG`, `YRELAY`, `YCAD`, `YSTAT`), returning `YERR,BAD_CRC` on checksum mismatch, immediate non-blocking queue depth `YOK,Q,<depth>,8`, and `YOK,TX,<len>,<tsMs>` completion timestamps (`CAD`/`CADP`/`CADD`/`RX10`/`TX10`/`CRCE`/`TS` in `YSTAT`).

## 2. Binary Frame Format (<= 220 bytes)
```text
+-------------------------------------------------------------------------+
| 12-byte Header (unencrypted, authenticated as AES-256-GCM AAD)          |
|  [0]     ver (4b=2) | type (4b: 1=FRAME 2=END 3=NACK 4=BCN 5=CAP 6=PIN) |
|  [1..2]  roomId (uint16 BE)                                             |
|  [3..4]  senderId (uint16 BE)                                           |
|  [5..6]  clipId (uint16 BE)                                             |
|  [7]     hopCount (4b) | maxHops (4b)   <-- hopCount masked out of AAD  |
|  [8..11] nonceSalt (int32 BE)                                           |
+-------------------------------------------------------------------------+
| AES-256-GCM Ciphertext + 12-byte Auth Tag (96-bit)                      |
+-------------------------------------------------------------------------+
```

### Packet Payloads
1. **`CLIP_FRAME` (`type=1`):** `[1B codecId][2B frameIndex uint16 BE][1B flags (bit0=isRepair)][opusFrameBytes]`
   * `isRepair=0`: Played live immediately (with `libopus` In-Band FEC / PLC on gaps) AND cached in `ClipBuffer[clipId]`.
   * `isRepair=1`: Silently patches missing slots in `ClipBuffer[clipId]` without disrupting live playback.
2. **`CLIP_END` (`type=2`):** `[1B codecId][2B totalFrames uint16 BE][2B durationMs uint16 BE]`
   * Sent 2× (40 ms apart) when PTT releases. Receivers immediately verify `0 until totalFrames`.
3. **`CLIP_NACK` (`type=3`):** `[2B targetSenderId uint16 BE][2B baseFrameIndex uint16 BE][4B missingBitmask uint32 BE]`
   * Sent by any receiver with missing frames after a 50–120 ms jittered backoff (up to 3 retries).
   * **Swarm repair:** Both the original transmitter *and* any nearby teammate or blind relay caching `clipId` can retransmit the requested frames!
4. **`BEACON` (`type=4`):** `[1B batteryPct][1B callsignLen][UTF-8 callsign]` + optional `[1B flags (bit0=hasGps 0x01, bit1=hasDeviceCert 0x02, bit2=hasInventoryHash 0x04, bit3=isIdle 0x08)][10B GPS][134B DeviceCert][4B inventoryHash uint32 BE]`
   * Opt-in encrypted GPS coordinates (`latE7`/`lonE7` in `1e-7` degrees, `altM` signed meters), delegated 134 B root-signed Ed25519 `DeviceCert`, canonical 4-byte FNV-1a `inventoryHash` over the device's rolling 50-message / 6-hour `(roomId, senderId, msgId)` set, and the zero-extra-byte `FLAG_IDLE` (`0x08`) presence bit (`0` = `LIVE`, `1` = `IDLE` spectate; `DISCONNECTED` closes `/ws` and ceases beacons) ride inside the AES-256-GCM ciphertext (`<= 191 B` total wire frame, well within the 220 B LoRa MTU). Blind RF Repeaters cannot read coordinates, presence flags, or inventory hashes; legacy beacons without extensions remain 100% compatible.
5. **`CLIP_TRANSCRIPT` (`type=5`):** `[1B textLen (<=110 signed / <=160 unsigned)][UTF-8 caption][optional 0x01 + 64B Ed25519 sig]`
   * Codepoint-safe UTF-8 truncation guarantees `<= 220 B` LoRa MTU even with the 64 B Ed25519 signature (`12 + 12 + 1 + 110 + 65 = 200 B`).
   * Encrypted with the same crew AES-256-GCM key and tagged with the utterance's `(roomId, senderId, clipId)`.
   * Transmitted **2× (40 ms apart)** after `CLIP_END` (~94% survival at 25% RF packet loss) so receivers attach searchable captions to the Verified Voice Feed card AND push a live wrist caption to paired Pebble watches (`KEY_CAPTION_TEXT = 10005`, 256 B inbox).
6. **`LOCATION_PIN` (`type=6`):** `[4B latE7 int32 BE][4B lonE7 int32 BE][2B altM int16 BE][1B labelLen (<=32)][UTF-8 label]`
   * Encrypted crew rally / meeting-point pin broadcast **2× (40 ms apart)** across rooms (same crew passphrase) so teammates see the waypoint immediately on the offline Crew Map widget.
7. **`MEDIA_CHUNK` (`type=7`):** `[1B formatId (1=WEBP, 2=AVIF, 3=JPEG)][2B chunkIndex uint16 BE][1B flags (bit0=isRepair, bit1=isFullResTier)][<=180B chunkData]`
   * Chunked encrypted progressive image frame (`<= 208 B` total wire on LoRa). Hard LoRa caps: **`<= 5 KB` (`SF7/500k`)**, **`<= 2 KB` (`SF10/250k`)**, strictly **blocked in Meshtastic Text-Only Mode (`mtxt=true`)**, and **preempted immediately** by any live PTT voice frame (`CLIP_FRAME`). Full-resolution images (`<= 512 KB`, `bit1=1`) traverse Cell/Wi-Fi IP uplink only and seamlessly upgrade an existing LoRa preview in-place under the same `(senderId, clipId)`.
8. **`MEDIA_END` (`type=8`):** `[1B formatId][1B flags (bit1=isFullResTier)][2B totalChunks uint16 BE][4B totalBytes uint32 BE][2B width uint16 BE][2B height uint16 BE][4B crc32 uint32 BE][1B captionLen (<=96)][UTF-8 caption]`
   * Transmitted **2× (40 ms apart)** on RF so receivers verify IEEE CRC-32 and selectively request missing chunks using the exact same `CLIP_NACK` bitmask + swarm repair cache.
9. **`SYNC_INVENTORY` (`type=9`):** `[1B pageByte (hi4=pageIndex, lo4=totalPages)][1B count (<=25)][4B inventoryHash uint32 BE][count × 7B: roomId u16, senderId u16, msgId u16, kindFlags u8]`
   * Compact rolling 50-message / 6-hour netsplit inventory page (`<= 205 B` total wire frame; splits 50 messages into at most 2 LoRa packets). Exchanged on `BEACON.inventoryHash` drift with polite background relay backoff (`35–79 ms`) so live voice always wins the channel.
10. **`SYNC_REQUEST` (`type=10`):** `[2B targetSenderId u16][1B flags (bit0=includeAudio, bit1=requestInventory)][1B count (<=24)][count × 6B: roomId u16, senderId u16, msgId u16]`
   * Requests either a peer's `SYNC_INVENTORY` (`bit1=1`) or exact missing `(roomId, senderId, msgId)` items (`<= 172 B` total wire frame). Over Cell/Wi-Fi IP uplink, clients auto-backfill with `includeAudio=1`; on RF-only LoRa, clients auto-pull lightweight captions/pins (`includeAudio=0`) and surface a 1-tap **`↻ N MISSED · SYNC`** banner to pull missed voice clips on demand.

## 2b. Offline QR Crew Sync URI (`yodel://crew/v1`)
To pair a whole crew offline without typing passphrases or channel lists, Yodel encodes a compact base64url JSON bundle into a scannable QR code:
```text
yodel://crew/v1?p=<base64url({"v":1,"pass":"open-mesh","prof":"SF7"|"SF10","kbps":8,"rooms":[[101,"#MAIN"],...],"wake":[[label,phrase,action,roomId,mutedFlag],...]})>
```
Scanning the QR with the stock Android/iOS camera launches `yodel://crew/v1?p=...`, which `RootLayout` intercepts (with an explicit confirmation modal) and passes to `YodelRadio.importCrewUri()` to apply the crew AES-256-GCM key, rooms, RF profile, and Opus bitrate immediately.

### Auth v2 Air-Gapped Server Enrollment URI (`yodel://enroll/v2`)
For sovereign `LOCAL_ACCOUNTS` Yodel Base servers (e.g., dispatch or private organizations running with zero Yodel Cloud sync), a server owner mints a single-use enrollment QR via `POST /api/auth/enroll/create`:
```text
yodel://enroll/v2?srv=wss://base.example.com/ws&tok=<oneTimeToken>&user=<localUsername>
```
The mobile app redeems it at `POST /api/auth/enroll/redeem` with its signed 134-byte Wire v3 `DeviceCert`, binding the hardware-backed Ed25519 key to the local Django account and receiving a Bearer session token for `/ws` and `/console-ws`. See [auth-v2-and-topology.md](auth-v2-and-topology.md).

### Clean Auto-Replay Behavior
* **0% lost:** Clip is immediately logged as **`Live ✓`** with zero extra packets.
* **Dropped frames repaired:** Clip upgrades from **`Repairing…`** → **`Repaired ✓ (+N fr)`**. If ≥15% of frames had dropped during live playback, Yodel chimes and auto-plays the clean verified clip ~1 second later.

## 3. T1000-E BLE GATT Interface
- **Service UUID:** `796f6465-6c00-4a10-8000-000000000001`
- **`CONFIG` (`...6c01...`, Read/Write):** `[4B freqKhz uint32 BE][1B sf][2B bwKhz uint16 BE][1B txPowerDbm int8]`
- **`PACKET` (`...6c02...`, WriteNoResp/Notify):**
  - Phone → T1000-E: raw sealed Yodel packet
  - T1000-E → Phone notify: `[2B rssiDbm int16 BE][1B snrQuarterDb int8][raw sealed Yodel packet]`
- **`BUTTON` (`...6c03...`, Notify):** `0x01` = PTT down, `0x00` = PTT up, `0x02` = double tap

## 3b. Stock Meshtastic BLE Bridge (`MeshtasticBleTransport`)
To leverage existing town/community Meshtastic repeaters without flashing custom firmware onto a T1000-E or other Meshtastic node, Yodel speaks stock Meshtastic BLE GATT + Protobuf3 (`MeshtasticProtobuf.kt`):
- **Service UUID:** `6ba1b218-15a8-461f-9fa8-5dcae273eafd`
  - `TORADIO` (`f75c76d2-129e-4dad-a1dd-7866124401e7`, Write): serialized `ToRadio` (`want_config_id` handshake on connect, then `MeshPacket`)
  - `FROMRADIO` (`2c55e69e-4993-11ed-b878-0242ac120002`, Read drain loop until 0 bytes)
  - `FROMNUM` (`ed9da18c-a800-4f66-a670-aa7547e34453`, Notify)
- **Encapsulation:** `MeshPacket.decoded.portnum = PRIVATE_APP (256)`, `payload = 0x59 0x44 ("YD") || rawSealedYodelV2Bytes`
- **Polite Airtime Pacing:**
  - `DEEP_SF10_BW250` (Public `LongFast` town mesh): minimum **650 ms** inter-packet spacing so instant `CLIP_TRANSCRIPT` captions and paced async voice clips never congest public repeaters.
  - `LIVE_SF7_BW500` (Private `ShortFast` / `ShortTurbo` crew channel): **45 ms** spacing for live 6–8 kbps Opus voice.

## 4. Verified Native DSP & Codec Benchmarks (`scripts/run_dsp_bench.sh`)
Measured directly against the vendored C/C++ production pipeline (`yodel_hpf.h` 120 Hz Butterworth HPF → Xiph RNNoise 0.1.1 → libopus 1.5.2 VoIP + In-Band FEC + DTX, 48 kHz mono, 60 ms frames):

| Scenario / Profile | Mean Frame | Peak Frame | Wind Cut / Recovery | Latency / 60 ms Frame |
| :--- | :--- | :--- | :--- | :--- |
| Pure 25–35 mph Turbulent Wind | DTX suppressed | — | **-27.68 dB** (`VAD 0.15`) | `< 1.0 ms` |
| 6 kbps (`SF10 / 250 kHz`) | **43.2 B** (`<= 50 B`) | 51 B | FEC 2/2 · PLC 1/1 | `1.30 ms` |
| 8 kbps (`SF7 / 500 kHz`) | **58.9 B** (`<= 68 B`) | 68 B | FEC 2/2 · PLC 1/1 | `1.29 ms` (46× RT) |
| 12 kbps (Hi-Fi Voice) | **87.8 B** (`<= 100 B`) | 108 B | FEC 2/2 · PLC 1/1 | `1.43 ms` |

## 5. Pebble Watchapp AppMessage Bridge (`pebble/` + `PebbleBridge.kt`)
- **AppMessage Buffer Budget:** **256 B inbox / 64 B outbox** (fits all 5 HUD keys simultaneously with UTF-8 byte-bounded strings: room `<= 22 B`, status `<= 30 B`, caption `<= 72 B` → max `171 B` binary dict).
- **Pebble SDK 3/4 `messageKeys` Array (`pebble/package.json` → auto-assigned `10000..10005`):**
  - **Watch → Phone:** `KEY_COMMAND (10000)` — `1=PTT_DOWN`, `2=PTT_UP` (priority-queued across `APP_MSG_BUSY`), `3=ASYNC_TOGGLE` *(reserved)*, `4=ROOM_NEXT`, `5=ROOM_PREV`, `6=REPLAY_LAST`, `7=MUTE_TOGGLE` (`Long-Down`).
  - **Phone → Watch:** `KEY_ROOM_NAME (10001)`, `KEY_STATUS_TEXT (10002)`, `KEY_UNREAD_COUNT (10003)`, `KEY_RSSI_DBM (10004)`, `KEY_CAPTION_TEXT (10005)`.
- **Rally Pin Wrist Alerts:** Incoming encrypted `LOCATION_PIN (6)` packets format into UTF-8 byte-bounded distance + 8-point cardinal bearing (`PIN: Meet Point (252m NE - KIRA)`) on `KEY_CAPTION_TEXT (10005)`; the watchapp fires a deduped `vibes_double_pulse()` on new `"PIN:"` or `"RX:"` alerts.
