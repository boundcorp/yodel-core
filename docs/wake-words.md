# Yodel Single-Mic Neural Wake-Word & Voice-Command System

This document describes **Yodel's 100% offline, single-microphone wake-word engine** for hands-free voice mesh radio operation — allowing crew members to map unlimited wake words to **specific channels** (to switch/talk hands-free) and **radio actions** (end TX, cancel clip, mute/unmute, replay, switch LoRa range, ping crew).

---

## 1. Design Principles & Field Constraints

1. **Strict Single-Mic Ownership (Zero Dual-Mic Contention):**
   * Android's `AudioPolicyService` silently zero-fills one stream when two clients (`AudioRecord` + `SpeechRecognizer`) open the microphone simultaneously.
   * Yodel opens **one** `VOICE_RECOGNITION` `AudioRecord` stream across both `IDLE` (`ALWAYS_ON`) and `ACTIVE_TX`, passing every 60 ms frame through the same **120 Hz Butterworth HPF + Xiph RNNoise** denoiser used for training and voice transmission.
2. **Two Complementary Wake Tiers:**
   * **Tier 2 — Few-Shot Neural Acoustic (3–5 on-device takes):** Powered by bundled Google `openWakeWord` v0.5.1 ONNX models (`melspectrogram.onnx` 1.04 MiB + `embedding_model.onnx` 1.27 MiB, zero user download required) running via `onnxruntime-android`. Works for crew nicknames, callsigns, slang, non-English phrases, whistles, or literal yodels.
   * **Tier 1 — Zero-Shot Typed Phrases:** Type any phrase (`"hey main"`, `"hey squad"`, `"over"`, `"cancel"`, `"mute yodel"`, `"replay last"`). Uses zero-mic-contention offline PCM transcription (`sherpa-onnx` Zipformer when installed, or Android 13+ `SpeechRecognizer.createOnDeviceSpeechRecognizer()` fed via `ParcelFileDescriptor` `EXTRA_AUDIO_SOURCE` pipe) + phonetic/Levenshtein fuzzy matching.
3. **Wind & Crowd False-Trigger Armor:**
   * Speech-endpointed utterance detection (`WakeUtteranceDetector`) tracks an adaptive quiet floor, preserves 240 ms pre-roll so initial syllables (`"Hey…"`) are never clipped, and flushes completed utterances on a 300 ms trailing-silence pause.
   * Automatic **+5% Wind Guard** tightens trigger thresholds whenever RNNoise wind attenuation exceeds `12 dB`.
4. **Bluetooth A2DP Safe:**
   * Idle wake listening uses `VOICE_RECOGNITION` without switching `AudioManager` into `MODE_IN_COMMUNICATION`, keeping stereo A2DP music playback untouched until PTT engages.

---

## 2. Single-Mic Unified Pipeline

```text
[48 kHz Single AudioRecord (VOICE_RECOGNITION)]
         │
         ▼
[120 Hz HPF + Xiph RNNoise (60 ms frames)]
         │
         ▼
[WakeUtteranceDetector]
  • Adaptive noise floor EMA (0.002..0.025)
  • 240 ms pre-roll ring + 300 ms end-of-speech flush
  • Optional rolling ~1.2s tail snapshots during ACTIVE_TX ("over" / "cancel")
         │
         ├───────────────────────────────┐
         ▼                               ▼
┌─────────────────────────────────┐ ┌─────────────────────────────────────────┐
│ Tier 2: Neural ONNX Embeddings  │ │ Tier 1: Zero-Shot Phonetic Pipe KWS     │
│ openWakeWord v0.5.1 (2.31 MiB)  │ │ Offline PCM Pipe / sherpa-onnx Zipformer│
│ • Resample -> 16 kHz + trim     │ │ • Zero mic contention (EXTRA_AUDIO_SRC) │
│ • melspectrogram.onnx (/10 + 2) │ │ • WakePhraseMatcher (Metaphone + edit)  │
│ • 3 temporal anchors × 96d=288d │ │ • "hey yoda"->"hey yodel",              │
│ • Subtract calibrated bg_mu[96] │ │   "hey man"->"hey main"                 │
│ • O(N) cosine dot (~15 ms CPU)  │ │ • Trailing-only TX guard ("over")       │
└─────────────────────────────────┘ └─────────────────────────────────────────┘
         │                               │
         └───────────────┬───────────────┘
                         ▼
         [WakeArbiter: State Scope + Wind Guard + Cooldown]
                         │
                         ▼
         [YodelController Action Dispatcher + Live Diagnostics HUD]
```

---

## 3. Few-Shot Neural Training Flow (On-Device)

1. **Record 3–5 Takes (~1.44s each):** Captured via `VOICE_RECOGNITION` + `120 Hz HPF + RNNoise` so training audio matches live idle monitoring 1:1. Silent/too-quiet takes (`peakFrameRms < 0.006`) are rejected immediately.
2. **Frame-Energy Speech Trimming & Augmentation:** Each take is trimmed via 20 ms frame-RMS energy (60 ms consonant margins) and augmented with simulated outdoor wind/hiss and arm's-length gain attenuation.
3. **288-Dim Neural Speech Embedding (`OpenWakeWordOnnxEmbedder`):**
   * Runs `melspectrogram.onnx` at native int16 float scale `[-32768..32767]`, applies `mel / 10.0 + 2.0`, and extracts 3 temporally-ordered 76-frame windows (`start`, `center`, `end`) in a single batched `embedding_model.onnx` inference (`[3, 76, 32, 1] -> [3, 96]`).
   * Subtracts the calibrated per-channel background mean vector `BACKGROUND_MEAN[96]` (removing static ReLU channel DC bias so background noise scores `<= 0.0` while matching utterances score strongly positive) and L2-normalizes to 288 dims.
4. **Auto-Calibrated Threshold:** Leave-one-out inter-take similarity automatically chooses a per-rule threshold (clamped to `[0.56, 0.78]` for neural embeddings), adjustable anytime in 5% steps (`50%–95%`) on each rule card.
5. **Embedder Versioning:** Each saved rule records `embedderId` (`oww-neural-288`). Any legacy pre-neural (`logband-128`) rule is safely skipped from vector dot-products and flagged with a `RE-RECORD FOR NEURAL` badge in the Wake Words screen.

---

## 4. State Scoping & Phonetic Hygiene

| Action | Default `allowedStates` | Notes |
| --- | --- | --- |
| `SPEAK_IN_ROOM` | `IDLE`, `ACTIVE_TX` | Selects target room and opens hands-free TX (auto-releases on 2.6s trailing silence or 25s cap) |
| `SWITCH_ROOM` | `IDLE`, `ACTIVE_TX` | Switches active channel with deterministic room chime |
| `END_TX` | `ACTIVE_TX` | Trailing-word guard (`"heading over the bridge"` ignored; `"heading down, over"` ends TX & strips trailing `"over"` from outgoing transcript) |
| `CANCEL_TX` | `ACTIVE_TX` | Aborts current TX without sending `CLIP_END` |
| `SET_MUTE` (true) | `IDLE`, `ACTIVE_TX` | Mutes incoming playback |
| `SET_MUTE` (false) | `MUTED` | Unmutes radio hands-free |
| `REPLAY_LAST` | `IDLE` | Replays most recent verified clip |
| `SET_PROFILE` | `IDLE` | Switches between `LIVE_SF7_BW500` and `DEEP_SF10_BW250` |
| `PING_CREW` | `IDLE` | Broadcasts immediate signed `BEACON` |

---

## 5. Live Diagnostics HUD

The **Wake Words** screen displays a real-time **Single-Mic Wake Monitor** strip:
* **Status dot & label:** `LISTENING · 1-MIC`, `LIVE TX MONITOR`, `SERVER PAUSED`, or `IDLE OFF`.
* **Active engine badge:** e.g. `Neural ONNX · 1-Mic Pipe KWS`.
* **Live mic/VAD activity bar:** Confirms the single `AudioRecord` stream is hearing speech cleanly.
* **Last utterance readout:** Shows either the exact matched rule or the closest near-miss score / heard text (e.g. `Closest: "Yodel" 61% / 64%` or `Heard "hey mane" · Hey Main 86%/68%`) for fast field tuning.
