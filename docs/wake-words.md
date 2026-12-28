# Yodel Wake-Word & Voice-Command System Spec

This document specifies **Yodel's always-available, multi-phrase, user-trainable wake-word engine** for hands-free snowboarding comms—allowing riders to map virtually unlimited wake words to **specific rooms** (to switch/talk hands-free) and **radio actions** (end TX, cancel clip, mute/unmute, replay, switch LoRa range).

---

## 1. Design Goals & Mountain Constraints

1. **Virtually unlimited wake words with flat O(1) battery cost:** Adding 5, 30, or 100+ custom triggers must not linearly increase CPU/battery drain.
2. **Two ways to add wake words:**
   * **Zero-shot (type any phrase):** Instant setup at the base lodge—no recordings needed.
   * **Few-shot (record 3–5 samples on-device):** Train crew nicknames, slang, non-English words, whistles, or literal yodels in ~20 seconds directly on the phone.
3. **100% offline on the transmitting device:** Zero cloud dependency; runs directly on the **120 Hz HPF + RNNoise**-cleaned audio stream already in `YodelAudioEngine`.
4. **Chairlift & wind-storm false-trigger armor:** Must not randomly open the radio during normal conversation or 35 mph wind gusts.
5. **Respect Bluetooth A2DP stereo music:** Handle the Android Bluetooth A2DP vs HFP/SCO tradeoff explicitly.

---

## 2. Two-Tier Hybrid Detection Architecture

Running $N$ independent wake-word models wastes battery. Instead, Yodel runs **one RNNoise-gated front-end** feeding two lightweight shared-backbone engines:

```text
[48 kHz Mic] ─► [120 Hz HPF + RNNoise] ─► [VAD Gate (skip when VAD < 0.35)]
                                                │
                                     [3:1 Decimate -> 16 kHz]
                                       /                 \
                                      ▼                   ▼
              ┌─────────────────────────────────┐ ┌────────────────────────────────────┐
              │ Tier 1: Open-Vocabulary KWS     │ │ Tier 2: Few-Shot Acoustic KWS      │
              │ sherpa-onnx Zipformer 3.3M int8 │ │ Frozen speech_embedding.onnx (96d) │
              │ • Type ANY phrase (zero-shot)   │ │ • Record 3–5 samples on-device     │
              │ • 1 acoustic pass + BPE trie    │ │ • 1 backbone pass / 80 ms          │
              │ • Great for rooms & commands    │ │ • [N × D] matmul (<0.2 ms for 200) │
              │   ("hey chair four", "mute")    │ │ • Great for slang, names & yodels  │
              └─────────────────────────────────┘ └────────────────────────────────────┘
                                       \                 /
                                        ▼               ▼
                           [WakeArbiter: State Scope + Cooldown + Chime]
                                                │
                                                ▼
                               [YodelController Action Dispatcher]
```

### Tier 1 — Zero-Shot Text Wake Words (`sherpa-onnx` Streaming KWS)
* **Model:** `sherpa-onnx-kws-zipformer-gigaspeech-3.3M` (~13 MB int8 ONNX, Apache 2.0, runs fully offline via ONNX Runtime on Android/iOS).
* **How it scales:** Every text-defined rule compiles into a single keyword trie with per-phrase `boostScore` (default `1.5`) and `triggerThreshold` (default `0.30`). Adding 50+ phrases adds negligible runtime overhead.
* **Best for:** Standard room names and commands (`"hey chair four"`, `"switch to trees"`, `"backcountry"`, `"mute yodel"`, `"replay"`, `"over"`).

### Tier 2 — Few-Shot Trainable Acoustic Wake Words (Shared Embedding + On-Device Head)
* **Backbone:** Frozen `melspectrogram.onnx` + `embedding_model.onnx` (openWakeWord / Google 96-dim speech embedding, ~3 MB). Runs **once** every 80 ms over a rolling 16-frame (~1.4s) embedding buffer (`16 × 96 = 1,536` dims).
* **Per-word model (~6 KB – 50 KB each):**
  * **Mode A — Instant Multi-Prototype Cosine Scorer (default, trains in <50 ms):** Stores L2-normalized embedding prototypes for the user's recordings (plus augmented copies) and scores incoming windows against positive prototypes minus a bundled bank of ~500 hard negative background embeddings (wind, ski scrape, chairlift speech).
  * **Mode B — Tiny On-Device Linear/MLP Classifier (trains in ~1–2s on phone):** A compact `1536 → 1` logistic (or `1536 → 24 → 1` MLP) head trained via mini-batch SGD/Adam right on-device against augmented positives + bundled negatives, stored as a tiny float16 weight file.
* **Best for:** Anything text KWS struggles with—crew nicknames (`"Sendy"`, `"Chutes"`), non-English phrases, vocalizations, or a literal `"yodel-ay-hee-hoo"`.

---

## 3. On-Device Training Pipeline (Few-Shot UX)

To train a new acoustic wake word in ~20 seconds right inside the Yodel app:

1. **Name & Map:** User enters a label (e.g., `"Shred Squad"`) and picks the target **Action** + **Room** + **State Scope**.
2. **Capture 5 Samples:** Guided recorder prompts for 5 utterances (~1.5s each):
   * 3× normal speaking voice
   * 1× loud / excited (simulating riding speed)
   * 1× quiet / muffled (simulating neck gaiter / balaclava)
   * *Quality check:* Rejects clipped audio, silent takes, or samples shorter than 300 ms; warns if phrase is <2 syllables (higher false-positive risk).
3. **On-Device Mountain Augmentation (5 → ~50 positive windows):**
   * Time shifts (±60 ms, ±120 ms)
   * Slight gain & speed jitter (±5%)
   * Synthetic ski-wind rumble + broadband hiss mixed at +6 dB / +12 dB SNR
   * **Crucial:** Every augmented clip passes through the **exact same `120 Hz HPF + RNNoise`** pipeline used at runtime so training matches on-mountain acoustics 1:1.
4. **Fit & Auto-Calibrate Threshold:**
   * Extract `16 × 96` embeddings for all augmented positives.
   * Score against the bundled 500-clip negative bank to automatically pick a `triggerThreshold` targeting **<1 false trigger per 8-hour ski day**, while still allowing a per-word sensitivity slider (`Strict` / `Balanced` / `Hair-Trigger`).
5. **Live Test Pad:** Immediate 5-second test meter where the rider says their new wake word twice to see the live confidence bar cross the threshold before saving.

---

## 4. Wake-Word → Room & Action Mapping Schema

Stored locally as JSON (`wake_rules.json`) + optional tiny binary weight blobs (`wake_weights/<ruleId>.bin`), exportable/shareable with your crew:

```json
{
  "version": 1,
  "global": {
    "vadGateThreshold": 0.35,
    "consecutiveHitsRequired": 2,
    "windThresholdBoost": 0.05,
    "autoEndSilenceMs": 1800
  },
  "rules": [
    {
      "id": "chair4-talk",
      "label": "Hey Chair Four",
      "engine": "TEXT_KWS",
      "phrase": "hey chair four",
      "boostScore": 1.5,
      "threshold": 0.32,
      "cooldownMs": 1500,
      "allowedStates": ["IDLE", "ACTIVE_TX"],
      "action": { "type": "SPEAK_IN_ROOM", "roomId": 101, "mode": "AUTO" },
      "earcon": "CHIRP_C5_E5"
    },
    {
      "id": "trees-talk",
      "label": "Hey Trees",
      "engine": "TEXT_KWS",
      "phrase": "hey trees",
      "threshold": 0.32,
      "cooldownMs": 1500,
      "allowedStates": ["IDLE", "ACTIVE_TX"],
      "action": { "type": "SPEAK_IN_ROOM", "roomId": 102, "mode": "AUTO" },
      "earcon": "CHIRP_D5_A5"
    },
    {
      "id": "custom-yodel",
      "label": "Yodel Call",
      "engine": "FEW_SHOT_EMBEDDING",
      "weightsFile": "wake_weights/custom-yodel.bin",
      "threshold": 0.78,
      "cooldownMs": 2000,
      "allowedStates": ["IDLE"],
      "action": { "type": "SPEAK_IN_ROOM", "roomId": 104, "mode": "ASYNC" },
      "earcon": "CHIRP_G4_G5"
    },
    {
      "id": "end-over",
      "label": "Over",
      "engine": "TEXT_KWS",
      "phrase": "over",
      "threshold": 0.38,
      "cooldownMs": 1000,
      "allowedStates": ["ACTIVE_TX"],
      "action": { "type": "END_TX", "commit": true }
    },
    {
      "id": "cancel-tx",
      "label": "Cancel",
      "engine": "TEXT_KWS",
      "phrase": "cancel",
      "threshold": 0.38,
      "cooldownMs": 1000,
      "allowedStates": ["ACTIVE_TX"],
      "action": { "type": "END_TX", "commit": false }
    },
    {
      "id": "mute-radio",
      "label": "Mute Yodel",
      "engine": "TEXT_KWS",
      "phrase": "mute yodel",
      "threshold": 0.35,
      "cooldownMs": 2000,
      "allowedStates": ["IDLE", "ACTIVE_TX"],
      "action": { "type": "SET_MUTE", "muted": true }
    },
    {
      "id": "unmute-radio",
      "label": "Unmute Yodel",
      "engine": "TEXT_KWS",
      "phrase": "unmute yodel",
      "threshold": 0.35,
      "cooldownMs": 2000,
      "allowedStates": ["MUTED"],
      "action": { "type": "SET_MUTE", "muted": false }
    },
    {
      "id": "replay-last",
      "label": "Replay",
      "engine": "TEXT_KWS",
      "phrase": "replay last",
      "threshold": 0.35,
      "cooldownMs": 1500,
      "allowedStates": ["IDLE"],
      "action": { "type": "REPLAY_LAST" }
    }
  ]
}
```

### Supported Actions
| Action Type | Parameters | Behavior |
| :--- | :--- | :--- |
| `SPEAK_IN_ROOM` | `roomId`, `mode: LIVE \| ASYNC \| AUTO` | Switches room, plays room earcon + Pebble buzz, opens TX immediately (stripping the wake phrase), auto-closes on `END_TX` wake word or `autoEndSilenceMs` VAD silence |
| `SWITCH_ROOM` | `roomId` | Switches active listening/TX room silently + updates Pebble HUD |
| `END_TX` | `commit: true \| false` | Ends TX immediately (`commit: false` cancels an in-progress async clip without sending; `commit: true` trims the trailing ~400 ms end-word from async clips) |
| `SET_MUTE` / `TOGGLE_MUTE` | `muted` | Mutes incoming live audio & music ducking (incoming async clips still buffer quietly in Voice Feed) |
| `REPLAY_LAST` | — | Replays the most recent incoming clip into headphones |
| `SET_PROFILE` | `LIVE_SF7_BW500 \| DEEP_SF10_BW250` | Flips between high-speed live SF7 (8k Opus) and deep backcountry SF10 (6k Opus) |
| `PING_CREW` | — | Sends an immediate presence beacon and announces/buzzes rider count |

---

## 5. State-Scoped Detection & Bluetooth A2DP Reality

### State Machine (`IDLE` / `ACTIVE_TX` / `MUTED`)
Scoping rules to states solves 90% of false-trigger pain:
* **`IDLE`:** Short command words like `"over"` or `"cancel"` are **inactive**, so chatting on the lift never fires them.
* **`ACTIVE_TX`:** Saying `"over"` ends TX cleanly; saying `"hey trees"` seamlessly switches rooms mid-session; if you forget to say `"over"`, **1.8 seconds of RNNoise VAD silence** automatically ends TX and hands audio back to Spotify.
* **`MUTED`:** Only `"unmute yodel"` (or Pebble/T1000-E button) wakes the radio.

### Handling Bluetooth Headphones (A2DP vs HFP/SCO)
Standard Bluetooth Classic earbuds cannot simultaneously play hi-fi stereo A2DP music and stream the headset mic over HFP. Yodel exposes **3 Mic-Listen Profiles**:
1. **In-TX Commands Only (Zero Music Compromise — default for Classic BT):** Keeps earbuds in stereo A2DP while riding; use Pebble / T1000-E button to start TX, then use wake words (`"over"`, `"cancel"`, `"switch to trees"`) while HFP is already open.
2. **Always-Listening Hands-Free (BLE Audio / Wired Collar Mic / Phone Pocket Mic):** Full zero-touch wake words at all times without degrading A2DP (works natively on modern LE Audio earbuds or a $15 wired collar mic).
3. **Classic BT Always-Listen (HFP Hold):** Optional toggle for riders who aren't listening to music and want 100% hands-free wake words on standard Bluetooth helmet speakers.

---

## 6. Phased Implementation Plan for `boundcorp/yodel`

1. **Phase 1 — Action & Rule Engine + State Machine (`yodel-radio`):** Implement `WakeRule`, `WakeAction`, `WakeArbiter` (state scoping, cooldowns, auto-end VAD silence timer, distinct room earcons) + React Native **Wake Words** management screen.
2. **Phase 2 — Tier 1 Zero-Shot KWS (`sherpa-onnx`):** Add `sherpa-onnx` Android AAR + `sherpa-onnx-kws-zipformer-gigaspeech-3.3M` fed directly from our RNNoise-cleaned 48 kHz → 16 kHz stream. Instant unlimited typed wake words!
3. **Phase 3 — Tier 2 Few-Shot On-Device Trainer (`openWakeWord` Embeddings):** Add `melspectrogram.onnx` + `embedding_model.onnx`, the 5-sample recording wizard with wind-noise augmentation, multi-prototype / tiny logistic head training, and crew pack export/import.
