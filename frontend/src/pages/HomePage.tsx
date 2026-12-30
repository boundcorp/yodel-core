import { Link } from 'react-router-dom';

import { AppScreenshotShowcase } from '../components/AppScreenshotShowcase';
import { ArqLiveDemo } from '../components/ArqLiveDemo';
import { HeroMeshDiagram } from '../components/HeroMeshDiagram';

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
    title: 'LIVE / IDLE / OFFLINE Presence',
    body: 'Stay LIVE for instant autoplay and wake words, switch to IDLE (Spectate) to read captions and get alerts without autoplay, or go OFFLINE to drop the crew socket cleanly.',
  },
];

export function HomePage({ daylight = false }: { daylight?: boolean }) {
  return (
    <div className="space-y-14">
      {/* Technical Overview & Interactive Mesh Topology */}
      <section className="grid gap-10 rounded-3xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-8 md:grid-cols-[1.15fr_1fr] md:items-center md:p-11">
        <div className="space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/10 px-3 py-1 font-mono text-xs font-extrabold tracking-widest text-[var(--yodel-beacon)] uppercase">
            yodel-core · Open-Source Protocol, Firmware &amp; Self-Hosted Base
          </div>
          <h1 className="text-4xl font-black tracking-tight md:text-5xl md:leading-[1.08]">
            Realtime voice mesh, async fallback.
          </h1>
          <p className="text-base leading-relaxed text-[var(--yodel-text-secondary)]">
            <strong className="text-[var(--yodel-text)]">yodel-core</strong> is the open-source
            protocol, nRF52840/LR1110 LoRa firmware, Pebble watchapp, RF bench rig, and self-hosted
            Django <code className={CODE_CLS}>yodel-base</code> server powering Yodel — uniting
            encrypted 915 MHz LoRa voice with selective-NACK frame repair and IP uplink bridging.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              to="/build"
              className="rounded-xl bg-[var(--yodel-beacon)] px-5 py-3 text-sm font-black tracking-wide text-white transition hover:opacity-90"
            >
              BUILD DIY HARDWARE →
            </Link>
            <Link
              to="/protocol"
              className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-panel)] px-5 py-3 text-sm font-extrabold text-[var(--yodel-text)] transition hover:border-[var(--yodel-beacon)]"
            >
              WIRE PROTOCOL v2/v3
            </Link>
            <Link
              to="/docs"
              className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-5 py-3 text-sm font-extrabold text-[var(--yodel-text)] transition hover:border-[var(--yodel-repaired)]"
            >
              SELF-HOST &amp; DOCS
            </Link>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2 font-mono text-[11px] text-[var(--yodel-text-secondary)]">
            <span>• 915 MHz SF7/500k + CAD SF10/250k</span>
            <span>• AES-256-GCM + Ed25519</span>
            <span>• MIT / Apache-2.0 Core</span>
          </div>
        </div>

        <HeroMeshDiagram />
      </section>

      {/* Interactive Yodel-ARQ Packet Reconstruction Demo */}
      <ArqLiveDemo />

      {/* Technical Architecture Pillars */}
      <section className="space-y-4">
        <div className="space-y-1">
          <div className="font-mono text-xs font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
            Core Architecture
          </div>
          <h2 className="text-2xl font-black tracking-tight">
            Protocol, DSP, Firmware &amp; Server Primitives
          </h2>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {PILLARS.map((p) => (
            <div
              key={p.title}
              className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6"
            >
              <span
                className={`inline-block rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-black tracking-widest ${p.accent}`}
              >
                {p.badge}
              </span>
              <h3 className="mt-3 text-xl font-extrabold">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
                {p.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Reference Mobile Client Screenshots */}
      <AppScreenshotShowcase />

      {/* Open-Source Entry Points */}
      <section className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <div>
            <div className="font-mono text-xs font-black tracking-widest text-[var(--yodel-live)] uppercase">
              DIY Hardware · Ready Today
            </div>
            <h3 className="mt-2 text-2xl font-black">Flash a SenseCAP T1000-E or Bridge Meshtastic</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Build a working off-grid voice mesh rig using a{' '}
              <code className={CODE_CLS}>$40</code> T1000-E card, drag-and-drop{' '}
              <code className={CODE_CLS}>.uf2</code> firmware, and our client-side Crew QR
              generator — or bridge over stock Meshtastic repeaters.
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

        <div className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <div>
            <div className="font-mono text-xs font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
              Self-Host &amp; Commercial Cloud
            </div>
            <h3 className="mt-2 text-2xl font-black">Run Yodel Base or Use YodelChat.com</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Deploy <code className={CODE_CLS}>server/</code> via Docker Compose for air-gapped{' '}
              <code className={CODE_CLS}>LOCAL_ACCOUNTS</code>, USB T1000-E RF-IP gatewaying, and{' '}
              <code className={CODE_CLS}>django-ergo</code> bots — or visit{' '}
              <strong className="text-[var(--yodel-text)]">YodelChat.com</strong> for managed Cloud
              accounts and Yodel Pod hardware.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to="/docs"
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--yodel-repaired)]/50 bg-[var(--yodel-repaired)]/10 px-4 py-2.5 text-xs font-black tracking-wider text-[var(--yodel-repaired)] uppercase hover:bg-[var(--yodel-repaired)]/20"
            >
              READ SELF-HOST DOCS →
            </Link>
            <a
              href="https://yodelchat.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-4 py-2.5 text-xs font-extrabold tracking-wider text-[var(--yodel-text)] uppercase hover:border-[var(--yodel-beacon)]"
            >
              YODELCHAT.COM ↗
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
