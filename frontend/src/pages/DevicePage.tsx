import { Link } from 'react-router-dom';

const POD_FEATURES = [
  {
    badge: 'ON-CHIP WAKE · ZERO MUSIC PAUSE',
    accent: 'text-[var(--yodel-repaired)]',
    title: 'Voice-Trained Wake Words + Stereo A2DP Mixing',
    body: 'Record 3 takes in the Yodel app and sync compact int8 templates over BLE directly into the Pod. Because the Pod reads your wired boom or collar mic locally, always-on wake detection never switches Bluetooth into mono HFP and never pauses Spotify — it smoothly hardware-ducks music by -18 dB while you talk.',
  },
  {
    badge: 'STANDALONE PHONE-FREE MODE',
    accent: 'text-[var(--yodel-beacon)]',
    title: 'Works Even Without Your Phone',
    body: 'Provision your crews, keys, and wake templates once via BLE. A 16 MB QSPI flash ring buffer + on-chip Opus/Wire v3 AES-256-GCM keep live 915 MHz LoRa voice, Auto-ARQ frame repair, and button replay running even if your phone stays in the truck or runs out of battery — syncing history back on reconnect.',
  },
  {
    badge: 'REFLECTIVE MIP LCD · -20 °C RATED',
    accent: 'text-[var(--yodel-live)]',
    title: 'Sunlight-Readable Glanceable Display',
    body: 'Uses the same Pebble / Garmin-class 1.28" Reflective Memory-in-Pixel (MIP) LCD technology: ultra-low ~10–50 µW static power like e-paper, razor-sharp in direct sun, 30–60 Hz smooth updates down to -20 °C (where e-paper ghosts), plus a warm side backlight for night visibility.',
  },
  {
    badge: 'ONE BASE UNIT · MODULAR PORT',
    accent: 'text-[var(--yodel-repairing)]',
    title: 'Built-In Collar Audio + Rugged Accessory Jack',
    body: 'Ships ready to clip onto a jacket, pack strap, or vest using its built-in waterproof MEMS mic and speaker — or plug any passive accessory (Helmet Kit, Headband, Shoulder Mic, or Handlebar PTT) into one sealed locking audio/PTT port with zero extra batteries.',
  },
];

const ACCESSORIES = [
  {
    tag: 'BASE UNIT · INCLUDED',
    accent: 'text-[var(--yodel-beacon)] border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/10',
    title: 'Yodel Pod Base Unit',
    body: 'Standalone clip-on voice mesh radio with built-in collar MEMS mic & speaker, 1.28" Reflective MIP LCD, rotary channel ring, glove-safe PTT paddle, 915 MHz LoRa, Dual-Mode A2DP + BLE, and on-chip wake words.',
    fit: 'Works out of the box on jackets, packs & vests',
  },
  {
    tag: 'ADD-ON · RIDERS',
    accent: 'text-[var(--yodel-repaired)] border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/10',
    title: 'Helmet Audio Kit',
    body: 'Ultra-thin ≤ 9.6 mm 40 mm 32 Ω drivers + wind-shielded boom mic + quick-release helmet clip & adhesive cradle. Plugs directly into the Pod for uninterrupted stereo music + hardware voice mixing.',
    fit: 'Snowboard, moto, ATV, MTB & SxS helmets',
  },
  {
    tag: 'ADD-ON · HELMETLESS',
    accent: 'text-[var(--yodel-live)] border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10',
    title: 'Audio Headband & Beanie Kit',
    body: 'Low-profile flat speakers integrated into a stretch fleece/merino headband with an inline cheek/boom mic — full stereo audio and hands-free wake words without wearing a helmet.',
    fit: 'Spring riding, hiking, trail crews & event staff',
  },
  {
    tag: 'ADD-ON · FLEET & FIELD',
    accent: 'text-[var(--yodel-repairing)] border-[var(--yodel-repairing)]/40 bg-[var(--yodel-repairing)]/10',
    title: 'Shoulder Mic & Handlebar PTT',
    body: 'Heavy-duty coiled IP67 lapel speaker-mic with secondary PTT & optional clear acoustic tube earpiece — plus a quick-release Handlebar / Dash mount with wired thumb-switch PTT.',
    fit: 'Taxi/delivery fleets, forestry, utility & field ops',
  },
];

const BYO_SPEAKERS_MODES = [
  {
    tag: 'AIRPODS & BT · WITH PHONE',
    accent: 'text-[var(--yodel-live)] border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10',
    title: 'Keep AirPods Paired to Your Phone — Never Lose Wake Words',
    body: 'Clip the Yodel Pod to your collar or strap while your AirPods stay paired natively to your iPhone or Android for stereo Spotify. Because always-on wake detection and voice capture run on the Pod’s own wind-shielded collar mic, your phone never opens a mic session, Spotify never pauses or drops into mono phone-call mode, and incoming crew voice ducks cleanly over your music (falling back to the Pod’s collar speaker if your phone dies).',
    highlights: ['On-Device Wake Active', 'Native Stereo A2DP', 'Zero HFP Mono Drop'],
  },
  {
    tag: 'AIRPODS & BT · PHONE-FREE',
    accent: 'text-[var(--yodel-repaired)] border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/10',
    title: 'Leave Your Phone Behind — Pair Earbuds Straight to the Pod',
    body: 'Going completely phone-free? Pair AirPods or any Bluetooth headphones directly to the Yodel Pod as an output-only A2DP stereo receiver for crisp incoming crew audio, while the Pod’s collar mic handles wake words and voice TX over 915 MHz LoRa. You get clear audio without ever forcing earbuds into low-bandwidth HFP mic mode.',
    highlights: ['100% Phone-Free', 'Collar Mic TX + Wake', 'Crisp A2DP RX'],
  },
  {
    tag: 'WIRED 3.5 MM & LOCKING KITS',
    accent: 'text-[var(--yodel-beacon)] border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/10',
    title: 'Plug In Any Wired Headset, Helmet Kit, or Earbuds',
    body: 'Use Yodel’s locking Helmet Audio Kit, Audio Headband, or Shoulder Mic — or plug in your own favorite wired 3.5 mm TRRS earbuds or helmet speakers. The Pod receives stereo music from your phone over Bluetooth A2DP and hardware-ducks it by -18 dB the instant you key up or speak your wake word — with zero extra batteries to charge.',
    highlights: ['Hardware -18 dB Duck', 'Zero Extra Batteries', 'Works With Any 3.5 mm TRRS'],
  },
];

const ROADMAP = [
  {
    phase: 'PHASE 1 · ACTIVE NOW',
    status: 'IN PROGRESS',
    active: true,
    title: 'Open Protocol, Mobile DSP & Reference Harness',
    detail:
      'Shipped Wire v2/v3 crypto, 3-state presence, Online/Off-Grid crews, iOS & Android single-mic ONNX wake words, T1000-E .uf2 firmware, and live boom-mic + wind-rejection benchmarking.',
  },
  {
    phase: 'PHASE 2 · NEXT',
    status: 'UPCOMING',
    active: false,
    title: 'AIO Standalone Carrier PCB & MIP Display Bring-Up',
    detail:
      '4-layer carrier PCB uniting Dual-Mode BT A2DP + BLE audio DSP, always-on neural wake co-processor, pre-certified 915 MHz LoRa (SX1262 / LR2021), 16 MB QSPI clip flash, 1.28" Reflective MIP LCD, and sealed locking accessory port.',
  },
  {
    phase: 'PHASE 3 · TARGET',
    status: 'PLANNED',
    active: false,
    title: 'Modular Base Unit + Accessory Ecosystem Launch',
    detail:
      'Small-batch production of the standalone Yodel Pod base unit alongside modular Helmet, Headband, Shoulder Mic, and Handlebar PTT kits — 100% protocol-compatible with DIY T1000-E & Meshtastic bridges.',
  },
];

export function DevicePage() {
  return (
    <div className="space-y-12">
      {/* Hero */}
      <section className="rounded-3xl border border-[var(--yodel-beacon)]/50 bg-[var(--yodel-surface)] p-8 md:p-12">
        <div className="grid gap-10 md:grid-cols-[1.25fr_1fr] md:items-center">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--yodel-beacon)]/50 bg-[var(--yodel-beacon)]/15 px-3 py-1 font-mono text-xs font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              ● COMMITTED AIO HARDWARE · REV 0 ENGINEERING
            </div>
            <h1 className="text-4xl font-black tracking-tight md:text-5xl">
              The Yodel All-in-One Standalone Pod.
            </h1>
            <p className="text-base leading-relaxed text-[var(--yodel-text-secondary)]">
              One rugged, standalone{' '}
              <strong className="text-[var(--yodel-text)]">
                915 MHz LoRa + Dual-Mode A2DP Stereo + On-Chip Wake + Reflective MIP Display
              </strong>{' '}
              base unit built to work out of the box — and expand cleanly with modular{' '}
              <strong className="text-[var(--yodel-text)]">
                Helmet, Headband, Shoulder Mic, and Handlebar PTT
              </strong>{' '}
              kits. Open protocol inside, 100% interoperable with DIY T1000-E nodes from day one.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                to="/build"
                className="rounded-xl bg-[var(--yodel-beacon)] px-5 py-3 text-sm font-black tracking-wide text-white transition hover:opacity-90"
              >
                BUILD A DIY KIT TODAY →
              </Link>
              <Link
                to="/protocol"
                className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-panel)] px-5 py-3 text-sm font-extrabold text-[var(--yodel-text)] transition hover:border-[var(--yodel-beacon)]"
              >
                INSPECT WIRE PROTOCOL v2/v3
              </Link>
            </div>
          </div>

          {/* Crisp Vector Hardware Concept Blueprint (AIO Standalone + MIP Display) */}
          <div className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-6">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold tracking-widest text-[var(--yodel-text-secondary)] uppercase">
              <span>YODEL AIO POD · REV 0</span>
              <span className="text-[var(--yodel-beacon)]">915 MHz · A2DP · MIP</span>
            </div>
            <svg
              viewBox="0 0 340 245"
              className="mt-4 w-full"
              fill="none"
              role="img"
              aria-label="Yodel All-in-One Standalone Pod hardware blueprint with Reflective MIP LCD, PTT paddle, rotary dial, and locking accessory port"
            >
              {/* Antenna stub */}
              <rect x="68" y="12" width="16" height="36" rx="8" fill="#2E4054" stroke="#38BDF8" strokeWidth="2" />
              <path d="M56 22C64 12 88 12 96 22" stroke="#FF6A2B" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M48 14C60 2 92 2 104 14" stroke="#FF6A2B" strokeWidth="2.5" strokeLinecap="round" opacity="0.6" />

              {/* Pod chassis */}
              <rect x="38" y="46" width="144" height="176" rx="28" fill="#151E28" stroke="#3B5169" strokeWidth="2.5" />

              {/* 1.28" Reflective MIP Display */}
              <rect x="54" y="60" width="112" height="58" rx="10" fill="#DCE4E0" stroke="#38BDF8" strokeWidth="2" />
              <text x="61" y="74" fill="#0B1016" fontSize="9" fontFamily="monospace" fontWeight="900">#MAIN · LIVE</text>
              <text x="140" y="74" fill="#047857" fontSize="8" fontFamily="monospace" fontWeight="900">94%</text>
              <text x="61" y="89" fill="#0B1016" fontSize="8.5" fontFamily="monospace" fontWeight="800">KIRA · 1-HOP</text>
              <text x="61" y="101" fill="#334155" fontSize="7.5" fontFamily="monospace" fontWeight="700">“Regroup at ridge”</text>
              <text x="61" y="112" fill="#C23B06" fontSize="7.5" fontFamily="monospace" fontWeight="900">◆ PIN 250m NE</text>

              {/* Giant Glove-Safe PTT Paddle */}
              <rect x="56" y="128" width="108" height="50" rx="14" fill="#FF6A2B" />
              <circle cx="110" cy="153" r="13" stroke="#0B1016" strokeWidth="4" />
              <circle cx="110" cy="153" r="4.5" fill="#0B1016" />

              {/* Rotary Channel Ring */}
              <circle cx="186" cy="146" r="14" fill="#1E2B3A" stroke="#FF6A2B" strokeWidth="2.5" />

              {/* Built-in Collar Speaker Grille + Locking Accessory Jack */}
              <circle cx="78" cy="196" r="3" fill="#2CEAA3" />
              <rect x="92" y="191" width="44" height="10" rx="5" fill="#2E4054" stroke="#9EB3C8" strokeWidth="1" />
              <rect x="96" y="218" width="28" height="9" rx="4" fill="#0B1016" stroke="#38BDF8" strokeWidth="1.5" />

              {/* Callout labels (themed CSS vars for Obsidian Dark & Daylight contrast) */}
              <line x1="86" y1="30" x2="212" y2="30" stroke="var(--yodel-repaired)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="218" y="34" fill="var(--yodel-repaired)" fontSize="9.5" fontFamily="monospace" fontWeight="700">915 MHz LoRa</text>

              <line x1="168" y1="88" x2="212" y2="88" stroke="var(--yodel-live)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="218" y="92" fill="var(--yodel-live)" fontSize="9.5" fontFamily="monospace" fontWeight="700">1.28&quot; MIP LCD</text>

              <line x1="198" y1="146" x2="212" y2="146" stroke="var(--yodel-beacon)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="218" y="150" fill="var(--yodel-beacon)" fontSize="9.5" fontFamily="monospace" fontWeight="700">PTT + ROTARY</text>

              <line x1="138" y1="196" x2="212" y2="192" stroke="var(--yodel-text-secondary)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="218" y="196" fill="var(--yodel-text-secondary)" fontSize="9.5" fontFamily="monospace" fontWeight="700">WAKE + MIC/SPK</text>

              <line x1="126" y1="222" x2="212" y2="224" stroke="var(--yodel-repaired)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="218" y="228" fill="var(--yodel-repaired)" fontSize="9.5" fontFamily="monospace" fontWeight="700">LOCKING KIT PORT</text>
            </svg>
          </div>
        </div>
      </section>

      {/* Modular Base Unit + Accessory Ecosystem */}
      <section className="space-y-4">
        <div className="space-y-1">
          <div className="font-mono text-xs font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
            One Base Unit · Multiple Form Factors
          </div>
          <h2 className="text-2xl font-black tracking-tight">Modular Accessory Ecosystem</h2>
          <p className="max-w-3xl text-sm text-[var(--yodel-text-secondary)]">
            Every form factor shares the exact same certified Yodel Pod base unit and single
            waterproof locking audio/PTT connector — zero extra batteries to charge, instant
            swapping between helmet, headband, shoulder mic, and vehicle mounts.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {ACCESSORIES.map((acc) => (
            <div
              key={acc.title}
              className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6"
            >
              <div>
                <span
                  className={`inline-block rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-black tracking-widest ${acc.accent}`}
                >
                  {acc.tag}
                </span>
                <h3 className="mt-3 text-lg font-black">{acc.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  {acc.body}
                </p>
              </div>
              <div className="mt-4 border-t border-[var(--yodel-border)] pt-3 font-mono text-[11px] font-bold text-[var(--yodel-text)]">
                {acc.fit}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Bring Your Own Speakers (AirPods, Bluetooth & Wired 3.5 mm) */}
      <section className="space-y-4 rounded-3xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6 md:p-8">
        <div className="space-y-1">
          <div className="font-mono text-xs font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
            Bring Your Own Speakers · AirPods, Bluetooth &amp; Wired 3.5 mm
          </div>
          <h2 className="text-2xl font-black tracking-tight">
            Use the Headphones You Already Love — Without Losing Wake Words
          </h2>
          <p className="max-w-3xl text-sm text-[var(--yodel-text-secondary)]">
            Standard phone apps pause your music or degrade Bluetooth audio to robotic mono the
            moment you turn on always-on wake words. Because the Yodel Pod puts the wake-word DSP
            and wind-shielded MEMS microphone right on your collar, AirPods, Bluetooth earbuds, and
            wired headsets all keep crisp stereo audio.
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {BYO_SPEAKERS_MODES.map((mode) => (
            <div
              key={mode.title}
              className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-5"
            >
              <div>
                <span
                  className={`inline-block rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-black tracking-widest ${mode.accent}`}
                >
                  {mode.tag}
                </span>
                <h3 className="mt-3 text-base font-black leading-snug">{mode.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  {mode.body}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[var(--yodel-border)] pt-3">
                {mode.highlights.map((h) => (
                  <span
                    key={h}
                    className="rounded-md border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--yodel-text-secondary)]"
                  >
                    {h}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Core Hardware Pillars */}
      <section className="grid gap-5 md:grid-cols-2">
        {POD_FEATURES.map((f) => (
          <div
            key={f.title}
            className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6"
          >
            <div className={`font-mono text-[11px] font-black tracking-widest uppercase ${f.accent}`}>
              {f.badge}
            </div>
            <h2 className="mt-2 text-lg font-extrabold">{f.title}</h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
              {f.body}
            </p>
          </div>
        ))}
      </section>

      {/* Target Architecture Specs */}
      <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
        <h2 className="text-lg font-extrabold">Target Standalone Architecture (Rev 0 Spec)</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          {[
            ['Audio & Wake Compute', 'Dual-Mode BT A2DP + BLE + On-Chip Neural KWS'],
            ['Sub-GHz Transceiver', 'Pre-Certified 915 MHz LoRa (SX1262 / LR2021)'],
            ['Glanceable Display', '1.28" Reflective MIP LCD (-20 °C, Warm Backlight)'],
            ['Standalone Buffer', '16 MB QSPI Flash (ARQ Clips + Wake Templates)'],
            ['PMIC & Cold Power', 'JEITA PMIC + 1,000 mAh -20 °C Low-Temp LiPo'],
            ['Modular Audio Port', 'Built-In Collar Mic/Spk + Locking TRRS/USB-C Jack'],
          ].map(([k, v]) => (
            <div
              key={k}
              className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4"
            >
              <div className="text-[10px] font-bold tracking-wider text-[var(--yodel-text-secondary)] uppercase">
                {k}
              </div>
              <div className="mt-1 font-mono text-xs font-black text-[var(--yodel-text)]">{v}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Engineering Roadmap */}
      <section className="space-y-4">
        <h2 className="text-xl font-black">Hardware Venture Roadmap</h2>
        <div className="grid gap-5 md:grid-cols-3">
          {ROADMAP.map((r) => (
            <div
              key={r.phase}
              className={`rounded-2xl border p-6 ${
                r.active
                  ? 'border-[var(--yodel-beacon)]/60 bg-[var(--yodel-surface)]'
                  : 'border-[var(--yodel-border)] bg-[var(--yodel-surface)]/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-black tracking-widest">
                <span className="text-[var(--yodel-text-secondary)]">{r.phase}</span>
                <span
                  className={
                    r.active ? 'text-[var(--yodel-beacon)]' : 'text-[var(--yodel-text-secondary)]'
                  }
                >
                  {r.status}
                </span>
              </div>
              <h3 className="mt-2 text-base font-extrabold">{r.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                {r.detail}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
