import { Link } from 'react-router-dom';

const POD_FEATURES = [
  {
    badge: 'BLE LE AUDIO (LC3)',
    accent: 'text-[var(--yodel-repaired)]',
    title: 'Zero HFP Music Quality Drop',
    body: 'Powered by a pre-certified Raytac MDBT53V (Nordic nRF5340 dual-core SoC). Supports native Bluetooth LE Audio (LC3) so stereo music ducks smoothly for voice with none of Classic Bluetooth HFP’s muffled telephone fallback.',
  },
  {
    badge: 'SUB-GHZ LORA + FLRC',
    accent: 'text-[var(--yodel-beacon)]',
    title: 'Long-Range + High-Speed Radio',
    body: 'Designed around pre-certified Seeed Wio-SX1262 or Wio-LR2021 RF modules: 915 MHz LoRa for 10–30+ km line-of-sight multi-hop reach, plus 2.6 Mbps FLRC capability for ultra-low-latency close-range crew audio.',
  },
  {
    badge: 'EXTERNAL CLIP-ON POD',
    accent: 'text-[var(--yodel-live)]',
    title: 'Glove-Safe Controls & Clear RF',
    body: 'Clips cleanly to a jacket collar, strap, or external mount so the 915 MHz antenna sits clear of head shadowing. Features an oversized tactile PTT paddle, clicky rotary channel ring, and ultra-thin ≤ 9.6 mm 40 mm drivers with a detachable boom mic.',
  },
  {
    badge: 'ALL-WEATHER POWER',
    accent: 'text-[var(--yodel-repairing)]',
    title: 'Cold-Rated Battery & Sealed Pogo',
    body: 'Nordic nPM1300 JEITA PMIC paired with an 800–1000 mAh -20 °C rated LiPo cell and waterproof magnetic charge pins—engineered for all-day operation in rain, wind, dust, and sub-freezing weather.',
  },
];

const ROADMAP = [
  {
    phase: 'PHASE 1 · ACTIVE NOW',
    status: 'IN PROGRESS',
    active: true,
    title: 'Rev 0 Architecture & Reference Harness',
    detail:
      'Open-source Protocol v2/v3, iOS & Android libopus + RNNoise DSP stack, T1000-E .uf2 firmware, and real-world boom-mic / wind-rejection benchmarking on off-the-shelf speaker harnesses.',
  },
  {
    phase: 'PHASE 2 · NEXT',
    status: 'UPCOMING',
    active: false,
    title: 'Custom Carrier PCB & 3D-Printed Enclosure',
    detail:
      '4-layer carrier board uniting pre-certified MDBT53V + Wio-SX1262/LR2021 + nPM1300 (minimizing FCC/CE modular certification friction) with gloved PTT ergonomics testing.',
  },
  {
    phase: 'PHASE 3 · TARGET',
    status: 'PLANNED',
    active: false,
    title: 'Small-Batch Hardware Kits & OEM Run',
    detail:
      'Ready-to-clip Yodel Pods and drop-in DIY speaker/mic hardware kits offered through our dedicated hardware venture — 100% protocol-compatible with DIY T1000-E nodes.',
  },
];

export function DevicePage() {
  return (
    <div className="space-y-12">
      {/* Hero */}
      <section className="rounded-3xl border border-[var(--yodel-beacon)]/50 bg-[var(--yodel-surface)] p-8 md:p-12">
        <div className="grid gap-10 md:grid-cols-[1.3fr_1fr] md:items-center">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--yodel-beacon)]/50 bg-[var(--yodel-beacon)]/15 px-3 py-1 font-mono text-xs font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              ● COMING SOON · REV 0 ENGINEERING
            </div>
            <h1 className="text-4xl font-black tracking-tight md:text-5xl">
              The Yodel Voice Mesh Pod.
            </h1>
            <p className="text-base leading-relaxed text-[var(--yodel-text-secondary)]">
              An all-in-one, clip-on{' '}
              <strong className="text-[var(--yodel-text)]">
                Bluetooth LE Audio + 915 MHz LoRa/FLRC radio pod
              </strong>{' '}
              built to replace tangled dongles and proprietary $200+ intercoms. Open protocol inside,
              interoperable with every DIY SenseCAP T1000-E node from day one.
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

          {/* Crisp Vector Hardware Concept Blueprint */}
          <div className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-6">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold tracking-widest text-[var(--yodel-text-secondary)] uppercase">
              <span>YODEL POD · REV 0 CONCEPT</span>
              <span className="text-[var(--yodel-beacon)]">915 MHz · LE AUDIO</span>
            </div>
            <svg
              viewBox="0 0 320 230"
              className="mt-4 w-full"
              fill="none"
              role="img"
              aria-label="Yodel External Voice Mesh Pod hardware diagram"
            >
              {/* Antenna stub */}
              <rect x="76" y="16" width="16" height="40" rx="8" fill="#2E4054" stroke="#38BDF8" strokeWidth="2" />
              <path d="M64 26C72 16 96 16 104 26" stroke="#FF6A2B" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M56 18C68 5 100 5 112 18" stroke="#FF6A2B" strokeWidth="2" strokeLinecap="round" opacity="0.6" />

              {/* Pod chassis */}
              <rect x="44" y="52" width="144" height="148" rx="28" fill="#151E28" stroke="#3B5169" strokeWidth="2.5" />

              {/* Giant Glove-Safe PTT Paddle */}
              <rect x="62" y="70" width="108" height="72" rx="18" fill="#FF6A2B" />
              <circle cx="116" cy="106" r="18" stroke="#0B1016" strokeWidth="5" />
              <circle cx="116" cy="106" r="6" fill="#0B1016" />

              {/* Rotary Channel Ring + Status LED */}
              <circle cx="192" cy="96" r="14" fill="#1E2B3A" stroke="#FF6A2B" strokeWidth="2.5" />
              <circle cx="116" cy="166" r="5" fill="#2CEAA3" />
              <rect x="92" y="182" width="48" height="6" rx="3" fill="#2E4054" />

              {/* Callout labels (themed CSS vars for Obsidian Dark & Daylight contrast) */}
              <line x1="94" y1="34" x2="210" y2="34" stroke="var(--yodel-repaired)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="216" y="38" fill="var(--yodel-repaired)" fontSize="10" fontFamily="monospace" fontWeight="700">915 MHz RF</text>

              <line x1="170" y1="106" x2="210" y2="106" stroke="var(--yodel-beacon)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="216" y="110" fill="var(--yodel-beacon)" fontSize="10" fontFamily="monospace" fontWeight="700">PTT + ROTARY</text>

              <line x1="122" y1="166" x2="210" y2="166" stroke="var(--yodel-live)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="216" y="170" fill="var(--yodel-live)" fontSize="10" fontFamily="monospace" fontWeight="700">nRF5340 LC3</text>

              <line x1="140" y1="185" x2="210" y2="196" stroke="var(--yodel-text-secondary)" strokeWidth="1" strokeDasharray="3 3" />
              <text x="216" y="200" fill="var(--yodel-text-secondary)" fontSize="10" fontFamily="monospace" fontWeight="700">POGO + BOOM MIC</text>
            </svg>
          </div>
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
        <h2 className="text-lg font-extrabold">Target Hardware Architecture (Rev 0 Spec)</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-4">
          {[
            ['MCU / BLE Audio', 'Raytac MDBT53V (nRF5340)'],
            ['Sub-GHz Transceiver', 'Seeed Wio-SX1262 / LR2021'],
            ['PMIC & Cold Power', 'Nordic nPM1300 + -20°C LiPo'],
            ['Audio Harness', '≤ 9.6 mm 40 mm + Boom Mic'],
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
