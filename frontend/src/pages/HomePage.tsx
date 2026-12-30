import { Link } from 'react-router-dom';

import { AppScreenshotShowcase } from '../components/AppScreenshotShowcase';
import { ArqLiveDemo } from '../components/ArqLiveDemo';
import { HeroMeshDiagram } from '../components/HeroMeshDiagram';
import { assetUrl } from '../utils/assetUrl';

const CODE_CLS = 'rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.88em] text-[var(--yodel-text)]';

const PILLARS = [
  {
    badge: 'TRUE AUDIO',
    accent: 'text-[var(--yodel-live)] border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10',
    title: 'libopus 1.5.2 + Xiph RNNoise',
    body: 'Real voices, never robotic TTS. A 120 Hz Butterworth HPF + neural RNNoise strip 27.7 dB of turbulent wind before encoding 60 ms VoIP Opus frames (43–59 bytes/frame) with In-Band FEC and PLC.',
  },
  {
    badge: 'UNIFIED ARQ v2',
    accent: 'text-[var(--yodel-repaired)] border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/10',
    title: 'Live Stream + Zero-Drop Repair',
    body: 'No Live vs. Async mode toggle. Every utterance streams live AND receivers selectively NACK any dropped frames via bitmask—peers or relays patch holes into a verified Voice Feed clip ~1s later.',
  },
  {
    badge: 'RF + MESHTASTIC',
    accent: 'text-[var(--yodel-beacon)] border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/10',
    title: 'Blind RF Repeaters & Town Mesh Bridge',
    body: 'AES-256-GCM masks hopCount out of the authenticated header so headless 4-slot FIFO Blind RF Repeaters extend range without your crew key—or bridge over stock Meshtastic repeaters via PRIVATE_APP.',
  },
  {
    badge: 'HANDS-FREE',
    accent: 'text-[var(--yodel-repairing)] border-[var(--yodel-repairing)]/40 bg-[var(--yodel-repairing)]/10',
    title: 'Pocket PTT & Neural Wake Words',
    body: 'Key up via T1000-E card button, hardware Volume-Down, Pebble watch, or single-mic on-device neural wake words—while music stays stereo A2DP until you transmit.',
  },
  {
    badge: 'AUTH v2 · SOVEREIGN',
    accent: 'text-[var(--yodel-live)] border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10',
    title: 'Zero-Signup Keys or Private Django Base',
    body: 'Start off-grid with a hardware-backed Ed25519 Local Key, optionally claim a passwordless @username, or enroll phones onto air-gapped LOCAL_ACCOUNTS Yodel Base servers via one-time QR.',
  },
  {
    badge: '3-STATE PRESENCE',
    accent: 'text-[var(--yodel-repaired)] border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/10',
    title: 'Discord-Style LIVE / IDLE / OFFLINE',
    body: 'Stay LIVE for instant autoplay and wake words, switch to IDLE (Spectate) to read captions and get alerts without autoplay, or go OFFLINE to drop the crew socket cleanly.',
  },
];

export function HomePage({ daylight }: { daylight: boolean }) {
  return (
    <div className="space-y-16">
      {/* Hero */}
      <section className="rounded-3xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-8 md:p-12">
        <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/10 px-3 py-1 text-xs font-extrabold tracking-widest text-[var(--yodel-beacon)] uppercase">
              Open-Source Voice Mesh Radio · Protocol v2/v3
            </div>
            <h1 className="text-4xl font-black tracking-tight md:text-5xl">
              Realtime voice mesh, async fallback.
            </h1>
            <p className="text-base leading-relaxed text-[var(--yodel-text-secondary)] md:text-lg">
              <strong className="text-[var(--yodel-text)]">Yodel is built for teams.</strong> Pair
              your phone and Bluetooth headset with a pocket-sized{' '}
              <strong className="text-[var(--yodel-text)]">915 MHz LoRa radio</strong> — stream true
              Opus voice live across <code className={CODE_CLS}>#MAIN</code> and{' '}
              <code className={CODE_CLS}>#SQUAD</code>, auto-repair dropped frames into verified
              async clips, plot encrypted team GPS &amp; rally pins offline, and sync your whole
              team with a single QR scan.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/build"
                className="rounded-xl bg-[var(--yodel-beacon)] px-5 py-3 text-sm font-black tracking-wide text-white transition hover:opacity-90"
              >
                BUILD DIY HARDWARE →
              </Link>
              <Link
                to="/docs"
                className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-panel)] px-5 py-3 text-sm font-extrabold text-[var(--yodel-text)] transition hover:border-[var(--yodel-beacon)]"
              >
                READ DOCS &amp; PROTOCOL
              </Link>
              <Link
                to="/device"
                className="rounded-xl border border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/10 px-5 py-3 text-sm font-extrabold text-[var(--yodel-beacon)] transition hover:bg-[var(--yodel-beacon)]/20"
              >
                YODEL POD · COMING SOON
              </Link>
            </div>
          </div>

          <div className="flex flex-col items-center rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-6">
            <img
              src={assetUrl(
                daylight
                  ? 'brand/yodel-lockup-vertical-light.svg'
                  : 'brand/yodel-lockup-vertical-dark.svg',
              )}
              alt="Yodel Voice Mesh Radio Lockup"
              className="h-44 w-auto"
            />
            <div className="mt-4 grid w-full grid-cols-3 gap-2 text-center font-mono text-[11px]">
              <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-2">
                <div className="font-black text-[var(--yodel-live)]">58.9 B</div>
                <div className="text-[var(--yodel-text-secondary)]">8k Opus</div>
              </div>
              <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-2">
                <div className="font-black text-[var(--yodel-repaired)]">-27.7 dB</div>
                <div className="text-[var(--yodel-text-secondary)]">Wind Cut</div>
              </div>
              <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-2">
                <div className="font-black text-[var(--yodel-beacon)]">1.29 ms</div>
                <div className="text-[10px] text-[var(--yodel-text-secondary)]">DSP / 60ms</div>
              </div>
            </div>
          </div>
        </div>

        <HeroMeshDiagram />
      </section>

      {/* Real Annotated Mobile App Showcase */}
      <AppScreenshotShowcase />

      {/* Interactive Unified Yodel-ARQ Demo */}
      <ArqLiveDemo />

      {/* Architecture Pillars */}
      <section className="grid gap-5 md:grid-cols-2">
        {PILLARS.map((p) => (
          <div
            key={p.title}
            className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6"
          >
            <span
              className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-black tracking-widest ${p.accent}`}
            >
              {p.badge}
            </span>
            <h2 className="mt-3 text-xl font-extrabold">{p.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              {p.body}
            </p>
          </div>
        ))}
      </section>

      {/* Two Hardware Paths: DIY Today vs Custom Yodel Pod Coming Soon */}
      <section className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <div>
            <div className="text-xs font-black tracking-widest text-[var(--yodel-live)] uppercase">
              Build Today · ~$65–$100 Off-the-Shelf
            </div>
            <h3 className="mt-2 text-2xl font-black">DIY Voice Mesh Kit</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Grab a credit-card-sized SenseCAP T1000-E LoRa tracker (~$40), any Bluetooth boom-mic
              headset, and your iOS or Android phone. Drag-and-drop our{' '}
              <code className={CODE_CLS}>.uf2</code> firmware over USB — or keep stock Meshtastic
              firmware for zero-flash town mesh bridging.
            </p>
          </div>
          <div className="mt-6">
            <Link
              to="/build"
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--yodel-live)]/50 bg-[var(--yodel-live)]/10 px-4 py-2.5 text-xs font-black tracking-wider text-[var(--yodel-live)] uppercase hover:bg-[var(--yodel-live)]/20"
            >
              OPEN DIY GETTING STARTED GUIDE →
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-beacon)]/50 bg-[var(--yodel-surface)] p-6">
          <div>
            <div className="text-xs font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              Dedicated Hardware Venture · Coming Soon
            </div>
            <h3 className="mt-2 text-2xl font-black">Yodel External Voice Mesh Pod</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              We are engineering a purpose-built external radio audio pod combining Nordic nRF5340
              BLE LE Audio (LC3), Sub-GHz 915 MHz LoRa + FLRC, a giant tactile PTT paddle, rotary
              channel ring, and cold-weather battery management.
            </p>
          </div>
          <div className="mt-6">
            <Link
              to="/device"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--yodel-beacon)] px-4 py-2.5 text-xs font-black tracking-wider text-white uppercase hover:opacity-90"
            >
              PREVIEW THE YODEL POD →
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
