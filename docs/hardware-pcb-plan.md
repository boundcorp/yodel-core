# Yodel Hardware & Custom PCB Plan (Rev 0 → Rev 1 OEM)

**Goal:** Build a dedicated, cold-weather, glove-friendly **Yodel Helmet Pod** that merges **Bluetooth LE Audio (LC3)** helmet headphones with a **Sub-GHz LoRa / FLRC voice radio** — eliminating both the separate T1000-E card and Classic Bluetooth HFP audio degradation — while keeping FCC certification costs low via pre-certified radio modules.

---

## 1. Form Factor Decision: External Helmet-Shell Pod + Detachable Audio Harness

Instead of burying electronics inside an earpad puck (like Outdoor Tech Chips / Wildhorn Alta), **Yodel Pod** mounts on the **outside left helmet shell** (similar to motorcycle intercoms / Syphon SoundPro / ELIKIDSTO Y10) with a detachable **USB-C / 4-pole speaker + boom-mic harness** routed into the ear pockets:

| Design Factor | Inside-Earpad Puck | External Helmet-Shell Pod (Yodel) |
| :--- | :--- | :--- |
| **915 MHz RF Propagation** | Poor — rider's head absorbs/shadows 10–15 dB | **Excellent** — elevated, unobstructed sky/ridge LOS |
| **Ear Comfort** | Bulky (14–18 mm) — presses against ears | **Ultra-thin <= 10 mm** passive 40 mm drivers only |
| **Microphone Quality** | Pinhole inside fabric ear flap (muffled, wind-prone) | **Boom/flex MEMS mic** right by cheek/gaiter |
| **Glove Ergonomics** | Hard to press through ear flap | **Giant tactile PTT paddle + twist/rotary room ring** |
| **Battery Capacity** | ~200–350 mAh (dies fast at 15 °F) | **800–1,000 mAh low-temp LiPo** (multi-day cold life) |
| **Multi-Helmet Reuse** | Stuck in one helmet | **Quick-release clip** (swap between ski, MTB, moto) |

---

## 2. System Block Diagram

```text
                       +-------------------------------------------+
                       |         YODEL HELMET POD (2-Layer PCB)    |
                       |                                           |
 [915 MHz Chip/Flex] <-+-> [Seeed Wio-SX1262 or Wio-LR2021]        |
    (IPEX / u.FL)      |     (Pre-certified FCC/CE Sub-GHz RF)     |
                       |                     ^ SPI + DIO1/BUSY     |
                       |                     v                     |
 [Phone BLE LE Audio]<-+-> [Raytac MDBT53V / Minew MS45SF1]        |
  (LC3 Music + Control)|     Nordic nRF5340 (Dual Cortex-M33)      |
                       |     - Net Core: BLE 5.4 LE Audio (LC3)    |
                       |     - App Core: Yodel-ARQ, Opus/LC3 mix,  |
                       |       earcons, room switcher, USB DFU     |
                       |                     ^ I2S / PDM + I2C     |
                       |                     v                     |
 [USB-C Harness] <-----+-> [Audio Codec / DSP]                     |
  - 2x 40mm 32Ω (<10mm)|     Cirrus CS47L63 or TI TLV320AIC3254    |
  - Dual PDM MEMS Mics |     (or ES8311 for budget Rev 0)          |
                       |                                           |
 [Glove Controls] -----+-> Large PTT Paddle (GPIO)                 |
                       |   Twist/Rotary Room Dial (Quadrature)     |
                       |   RGB Status LED + Haptic/Audio Chimes    |
                       |                                           |
 [USB-C Charge / DFU] -+-> [Nordic nPM1300 PMIC + NTC Thermistor]  |
                       |     800–1000 mAh Cold-Rated LiPo (-20°C)  |
                       +-------------------------------------------+
```

---

## 3. Target BOM & Pre-Certified Module Architecture

Using **pre-certified modular RF components** avoids $15k–$30k in FCC Part 15C intentional-radiator lab testing and lets us qualify under **FCC Part 15B Unintentional Radiator + Modular Integration** (~$2k–$5k).

| Subsystem | Primary Part | Alternate | Unit Est. (1k qty) | Notes |
| :--- | :--- | :--- | :---: | :--- |
| **BLE LE Audio MCU** | **Raytac MDBT53V** (Nordic nRF5340) | MinewSemi MS45SF1 | $6.50 – $8.00 | FCC/CE/BT SIG certified; dual-core Cortex-M33; open Zephyr nRF Connect SDK |
| **Sub-GHz Radio** | **Seeed Wio-SX1262** (915 MHz LoRa) | **Seeed Wio-LR2021** (Sub-GHz LoRa + 2.6 Mbps FLRC) | $4.90 (SX1262) / $8.25–$13 (LR2021) | Pre-certified modular grant; LR2021 unlocks wideband FLRC live audio |
| **Audio Codec / Amp** | **Cirrus Logic CS47L63** (matches Audio DK) | TI TLV320AIC3254 / Everest ES8311 + TPA6132A2 | $2.00 – $4.50 | Drives 40 mm 32 Ω speakers loud (110+ dB); hardware AEC/wind-filtering |
| **Power / PMIC** | **Nordic nPM1300** + USB-C PD/ESD | BQ25620 + LDO | $2.50 – $3.50 | Built-in JEITA cold-temp charge cutoff (`< 0°C` safety) + fuel gauge |
| **Battery** | 800–1,000 mAh **-20 °C Low-Temp LiPo** w/ NTC | Standard 1000 mAh LiPo | $2.50 – $4.00 | Pouch cell with integrated NTC thermistor wired to PMIC |
| **915 MHz Antenna** | 915 MHz Flex-PCB or Ceramic Chip + IPEX | External stubby rubber duck | $0.80 – $1.50 | Keep ground-plane keepout zone along top edge of pod |
| **Controls / Passive** | IP67 Tactile PTT switch + Magnetic/Optical Rotary Encoder + Passives | Tactile Up/Down buttons | $2.50 – $3.50 | Borrow Syphon SoundPro's glove-friendly twist ring UX |
| **PCB + PCBA** | 4-layer FR4 (ENIG, 45 × 28 mm) | 2-layer for Rev 0 | $2.50 – $4.00 | JLCPCB / Seeed Fusion turnkey assembly |
| **Acoustics & Shell** | Open-mold helmet pod + **<= 9.6 mm 40 mm drivers** + boom mic + 2-helmet clip | 3D-printed MJF Nylon / TPU (beta) | $6.50 – $10.00 | Source from Shenzhen Y10/Y15 helmet-audio ODM |

- **Estimated COGS @ 1,000 units:** **~$31 – $44 USD** (with Wio-SX1262) or **~$35 – $50 USD** (with Wio-LR2021).
- **Target Retail Price:** **$149 – $199** (same tier as solo Bluetooth-only Syphon SoundPro, *with* multi-mile off-grid LoRa voice chat included).

*(Why Nordic nRF5340 over Qualcomm QCC3081/QCC3086? While Feasycom makes pre-certified QCC modules, Qualcomm requires heavy NDAs/ADK licensing and proprietary toolchains. Nordic's nRF Connect SDK / Zephyr is completely open, supports native LE Audio LC3 + Auracast, and pairs cleanly with RadioLib/Semtech drivers.)*

---

## 4. Phased Execution Roadmap

### Phase 0 — Software + Field Baseline (Now, $0 PCB Cost)
- Ride on Mt. Rose with **2× SenseCAP T1000-E** (`yodel-t1000e.uf2`) + **ELIKIDSTO B08GQ83MJF** boom-mic helmet kit (and/or Outdoor Tech Chips 3.0) + Pebble watch.
- Measure real-world wind-cut dB, `SF7/500k` vs `SF10/250k` range across chairlifts/trees, and validate **Yodel-ARQ** repair rates.
- Harvest the ELIKIDSTO detachable speaker + boom-mic harness as our Rev 0 acoustic test rig.

### Phase 1 — Bench Dev-Kit Prototype (~$180–$250)
- **Hardware:** `Nordic nRF5340 Audio DK` + `Seeed Wio-SX1262` (and/or `Wio-LR2021`) breakout over SPI + ELIKIDSTO 40 mm helmet speakers & boom mic.
- **Firmware Goals:**
  1. Stream phone Spotify over **BLE LE Audio (LC3)** while mixing live **Yodel-ARQ** LoRa voice audio on-chip (zero HFP downgrade!).
  2. Wire physical PTT button + room dial directly on the DK.
  3. Benchmark standalone **phone-free** mode (direct Pod ↔ Pod LoRa voice using LC3/Opus on the nRF5340 app core, with the phone app optional for Voice Feed history, captions, and Crew QR sync).

### Phase 2 — Pilot PCB + Open-Mold / MJF Beta (25–50 Units, ~$3k–$5k)
- Design 4-layer KiCad PCB (`Raytac MDBT53V` + `Seeed Wio-SX1262/LR2021` + `CS47L63` + `nPM1300`).
- Order 25–50 assembled boards via **JLCPCB / Seeed Fusion**.
- House beta units in **MJF Nylon + TPU gasket** enclosures (or Shenzhen open-mold Y10/Y15 shells) with ultra-thin <= 10 mm 40 mm drivers + foam boom mic.

### Phase 3 — Low-MOQ OEM Production (300–500 Units)
- Partner with a Shenzhen helmet-audio ODM for open-mold shells, ultra-thin 40 mm drivers, IP67 gaskets, and 2-helmet mount kits.
- Complete **FCC Part 15B** + modular radio integration verification (~$2k–$5k) and **Bluetooth SIG** listing (inheriting Raytac's QDID).
