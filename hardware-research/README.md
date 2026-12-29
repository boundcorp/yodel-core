# Yodel Hardware Research

Market research, competitor teardowns, acoustic benchmarks, and OEM/ODM supplier notes for building custom **Yodel** snow-sports LoRa + Bluetooth LE Audio helmet hardware.

## Directory Contents
- [competitors.md](competitors.md) — Competitive matrix tracking premium helmet audio & snow/moto intercoms (including **Syphon SoundPro**, Outdoor Tech Chips, Wildhorn Alta, ELIKIDSTO open-mold reference, Cardo Packtalk Outdoor, Aleck Off Grid)
- [suppliers-and-odms.md](suppliers-and-odms.md) — Pre-certified RF/audio module options, dev kits, and Shenzhen open-mold ODM sourcing guide
- [standalone-phone-free-pod.md](standalone-phone-free-pod.md) — Investigation into standalone (phone-free) Yodel Pod operation, QSPI flash / `nRF5340` vs. `ESP32-S3` / GNSS swap ramifications, and phased firmware rollout (deferred beyond Phase 1)
- [../docs/hardware-pcb-plan.md](../docs/hardware-pcb-plan.md) — Full Yodel custom PCB architecture, BOM, COGS, and Phase 0 → Phase 3 roadmap

## Open Research Questions to Validate on Snow
1. **Mic placement:** Hard boom mic tucked inside neck gaiter vs. soft Velcro mic on chinstrap vs. cheek-mounted dual MEMS beamforming — which yields the cleanest RNNoise output at 30 mph?
2. **Driver thickness vs. loudness:** Can we source <= 9.6 mm 40 mm 32 Ω drivers (Syphon SoundPro spec) from Shenzhen ODMs that still hit 110+ dB cleanly?
3. **Standalone vs. Phone-Assisted:** Can nRF5340 run LC3/Opus + AES-256-GCM + Yodel-ARQ standalone for live Pod-to-Pod voice while syncing Voice Feed + captions to the phone when connected?
4. **Mount ergonomics:** Goggle-strap clearance on Smith / Giro / Anon / Oakley helmets for left-side external pods with a rotary/twist ring.
