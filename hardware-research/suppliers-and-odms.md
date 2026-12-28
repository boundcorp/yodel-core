# Pre-Certified Modules, Dev Kits & OEM/ODM Suppliers

## 1. Pre-Certified Radio & Audio Modules (FCC / CE Modular Grants)

| Category | Module | Core Silicon | Approx. Price | Distributor / Source | Notes |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **BLE LE Audio + MCU** | **Raytac MDBT53V / MDBT53V-P** | Nordic `nRF5340` | ~$6.50–$8.00 (1k) | DigiKey / Mouser / Raytac | Chip or PCB antenna; FCC/CE/TELEC/BT SIG certified; runs Zephyr / nRF Connect SDK |
| **BLE LE Audio + MCU** | **MinewSemi MS45SF1** | Nordic `nRF5340` | ~$6–$7 (1k) | MinewSemi / LCSC | Compact nRF5340 alternative |
| **BLE LE Audio (Alt)** | **Feasycom FSC-BT1114QI** | Qualcomm `QCC3081` | ~$10–$15 | Feasycom | High-end Snapdragon Sound / ANC, but heavier Qualcomm licensing/NDA overhead |
| **Sub-GHz LoRa** | **Seeed Wio-SX1262** | Semtech `SX1262` | ~$4.86 (1k) / ~$5.95 (1 pc) | DigiKey / Seeed Studio | US915 + EU868; TCXO + IPEX; FCC/CE certified |
| **Sub-GHz LoRa + FLRC** | **Seeed Wio-LR2021** | Semtech `LR2021` | ~$8.25–$13.25 | DigiKey / Seeed Studio | Dual-band Sub-GHz + 2.4 GHz; supports **FLRC up to 2.6 Mbps** alongside LoRa |

## 2. Phase 1 Bench Dev Kits
- **Nordic `nRF5340 Audio DK`** (~$130–$150, DigiKey/Mouser) — includes `nRF5340`, `nPM1100` PMIC, `Cirrus Logic CS47L63` DSP, 3.5 mm audio I/O, and official Nordic LE Audio headset/Auracast reference apps.
- **Seeed `Wio-SX1262`** breakout (~$10–$15) and/or **`Wio-LR2021` Dev Kit** (~$99).
- **ELIKIDSTO `B08GQ83MJF`** (~$25) — harvest the detachable 40 mm speaker + foam boom-mic harness for realistic helmet bench testing.

## 3. Shenzhen Open-Mold Helmet-Audio ODMs (Phase 2 / Phase 3)
When ready for 300–500 unit pilot runs without paying $15k+ for custom injection molds:
- **Search keywords (Alibaba / Global Sources):**
  - `"motorcycle helmet bluetooth headset OEM ODM Y10 Y15 IPX7"`
  - `"ultra thin 40mm 32 ohm helmet speaker 9mm driver"`
  - `"ski helmet bluetooth intercom ODM rotary dial"`
- **Checklist to request from ODM factories:**
  1. Mechanical STEP / 3D CAD of their **open-mold external pod shell** (check internal cavity >= 48 × 30 × 12 mm to fit PCB + 800–1000 mAh cell + 915 MHz flex antenna).
  2. Acoustic spec sheet for **<= 9.6 mm 40 mm 32 Ω drivers** (SPL >= 110 dB @ 1 kHz, cold-flex silicone wire jacket rated to -20 °C so cables don't crack in winter).
  3. Detachable waterproof USB-C / custom pogo-pin harness + **2-helmet quick-release slide mount kit** (3M VHB + clamp option).
  4. Low-temp LiPo cell option (rated discharge down to **-20 °C**) with built-in 10 kΩ NTC thermistor.
