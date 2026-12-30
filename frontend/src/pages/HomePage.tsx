import { useEffect, useState } from 'react';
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
    title: 'LIVE / IDLE / OFFLINE Presence',
    body: 'Stay LIVE for instant autoplay and wake words, switch to IDLE (Spectate) to read captions and get alerts without autoplay, or go OFFLINE to drop the crew socket cleanly.',
  },
];

const HERO_SCENES = [
  {
    id: 'snowboard',
    label: 'Snowboard Squad',
    image: 'hero/hero-snowboard.jpg',
    alt: 'Snowboarder carving down a sunlit snow slope at golden hour wearing a helmet and goggles',
    objectPosition: '70% 35%',
    useCaseIdx: 0,
  },
  {
    id: 'atv',
    label: 'ATV Off-Road',
    image: 'hero/hero-atv.jpg',
    alt: 'Off-road ATV rider tearing along a high-desert mountain dirt trail at golden hour',
    objectPosition: '70% 35%',
    useCaseIdx: 0,
  },
  {
    id: 'taxi',
    label: 'City Fleet',
    image: 'hero/hero-taxi.jpg',
    alt: 'City fleet driver at twilight wearing a discreet lapel comms clip in a modern cab',
    objectPosition: '70% 35%',
    useCaseIdx: 1,
  },
  {
    id: 'field',
    label: 'Field Ops',
    image: 'hero/hero-field.jpg',
    alt: 'Park service field worker on a forested ridge using a shoulder-mounted radio mic at golden hour',
    objectPosition: '26% 28%',
    useCaseIdx: 2,
  },
];

const USE_CASES = [
  {
    badge: 'SQUAD CHAT · OFF-GRID RF',
    accent: 'text-[var(--yodel-beacon)] border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/10',
    borderAccent: 'border-[var(--yodel-beacon)]/40 hover:border-[var(--yodel-beacon)]',
    iconColor: 'var(--yodel-beacon)',
    sceneIdx: 0,
    title: 'Snowboard & Moto Squads',
    body: 'Zero-signup off-grid crews for riders on trails, tracks, and slopes. Scan a QR code with your buddies, keep music streaming in stereo A2DP, and talk hands-free with pocket PTT or neural wake words — even at speed in heavy wind.',
    tags: ['Off-Grid QR Crews', '-27.7 dB Wind Cut', 'Auto-ARQ Repair'],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
        <path
          d="M4.5 14.5a7.5 7.5 0 0 1 15 0v2a2 2 0 0 1-2 2h-1.5v-5H19M5 13.5h3v5H6.5a2 2 0 0 1-2-2v-2Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M8.5 7.5c1-1.3 2.2-2 3.5-2s2.5.7 3.5 2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M12 18.5v2.5m-2.5 0h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    badge: 'FLEET & DISPATCH · SERVER RBAC',
    accent: 'text-[var(--yodel-repaired)] border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/10',
    borderAccent: 'border-[var(--yodel-repaired)]/40 hover:border-[var(--yodel-repaired)]',
    iconColor: 'var(--yodel-repaired)',
    sceneIdx: 2,
    title: 'Fleet Management & Dispatch',
    body: 'Cloud-based online crews for taxi, delivery, courier, and commercial fleets. Manage verified user profiles, per-channel membership, revocable invites, short-lived broadcast TX grants, 1:1 DMs, and live dispatch console audio.',
    tags: ['Online Crew RBAC', 'TxGrant Leases', '1:1 DMs & Console'],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
        <rect x="3" y="4" width="7" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
        <rect x="14" y="4" width="7" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
        <rect x="8.5" y="14" width="7" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
        <path d="M6.5 10v2.5h11V10M12 12.5V14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    badge: 'REMOTE FIELD OPS · AIR-GAPPED',
    accent: 'text-[var(--yodel-live)] border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10',
    borderAccent: 'border-[var(--yodel-live)]/40 hover:border-[var(--yodel-live)]',
    iconColor: 'var(--yodel-live)',
    sceneIdx: 3,
    title: 'Field & Public-Land Operations',
    body: 'Sovereign comms for remote field teams — forestry, rangers, wildland crews, utility lineworkers, and patrol units. Run an air-gapped base server with one-time QR enrollment, Blind RF Repeaters, encrypted GPS rally pins, and Detached Netsplit Sync.',
    tags: ['Air-Gapped Base', 'Detached Netsplit Sync', 'Encrypted GPS Pins'],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
        <path d="M12 3v18M8.5 21h7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M8.2 7.2a5.4 5.4 0 0 0 0 7.6M15.8 7.2a5.4 5.4 0 0 1 0 7.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M5.4 4.4a9.4 9.4 0 0 0 0 13.2M18.6 4.4a9.4 9.4 0 0 1 0 13.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
];

export function HomePage({ daylight }: { daylight: boolean }) {
  const [sceneIdx, setSceneIdx] = useState(() => {
    if (typeof window === 'undefined') return 0;
    const requested = new URLSearchParams(window.location.search).get('scene');
    const found = requested ? HERO_SCENES.findIndex((s) => s.id === requested) : -1;
    return found >= 0 ? found : 0;
  });
  const [pausedCycle, setPausedCycle] = useState(false);

  useEffect(() => {
    if (pausedCycle) return;
    const id = window.setInterval(() => {
      setSceneIdx((prev) => (prev + 1) % HERO_SCENES.length);
    }, 5500);
    return () => window.clearInterval(id);
  }, [pausedCycle]);

  const activeScene = HERO_SCENES[sceneIdx];

  return (
    <div className="space-y-16">
      {/* Splash Hero: Rotating Photographic Backdrop + 3 Clear Use Cases */}
      <section
        className="relative overflow-hidden rounded-3xl border border-[var(--yodel-border)] bg-[#0b1016] p-7 text-[#f4f7fa] md:p-12"
        onMouseEnter={() => setPausedCycle(true)}
        onMouseLeave={() => setPausedCycle(false)}
      >
        {/* Crossfading Full-Bleed Background Photographs */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {HERO_SCENES.map((scene, idx) => {
            const isActive = idx === sceneIdx;
            return (
              <img
                key={scene.id}
                src={assetUrl(scene.image)}
                alt={scene.alt}
                className="absolute inset-0 h-full w-full object-cover transition-all duration-[1200ms] ease-out"
                style={{
                  objectPosition: scene.objectPosition,
                  opacity: isActive ? 0.9 : 0,
                  transform: isActive ? 'scale(1.03)' : 'scale(1.0)',
                }}
              />
            );
          })}
          {/* Directional legibility scrim: balanced dark left + bottom floor while letting the photo shine */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(95deg, rgba(11,16,22,0.82) 0%, rgba(11,16,22,0.52) 42%, rgba(11,16,22,0.08) 100%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(11,16,22,0.08) 0%, rgba(11,16,22,0.22) 55%, rgba(11,16,22,0.88) 100%)',
            }}
          />
        </div>

        <div className="relative space-y-7">
          {/* Top Bar: Positioning Eyebrow + Single-Row Scene Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#ff6a2b]/50 bg-[#0b1016]/75 px-3 py-1 text-xs font-extrabold tracking-widest text-[#ff824d] uppercase backdrop-blur-sm">
              Open-Source Voice Mesh Radio · Off-Grid RF + Cloud &amp; Self-Hosted Servers
            </div>

            {/* Interactive Scene Switcher Pills */}
            <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-white/15 bg-[#0b1016]/75 p-1.5 backdrop-blur-md">
              {HERO_SCENES.map((scene, idx) => {
                const active = idx === sceneIdx;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => setSceneIdx(idx)}
                    className={`cursor-pointer whitespace-nowrap rounded-xl px-2.5 py-1.5 font-mono text-[10px] font-black tracking-wider uppercase transition ${
                      active
                        ? 'bg-[#ff6a2b] text-[#0b1016]'
                        : 'text-[#b7c7d8] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {scene.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-w-3xl space-y-5">
            <h1 className="text-4xl font-black tracking-tight text-white drop-shadow-sm md:text-6xl md:leading-[1.05]">
              Talk anywhere. Off-grid, on-road, or in the field.
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-[#d4e0ec] md:text-lg">
              <strong className="text-white">Yodel</strong> unifies pocket{' '}
              <strong className="text-white">915 MHz LoRa voice mesh</strong> with cloud-based
              online crews, server RBAC, and automatic detached netsplit sync — so riders,
              commercial fleets, and remote field teams stay connected whether they have five bars
              or zero.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                to="/build"
                className="rounded-xl bg-[#ff6a2b] px-5 py-3 text-sm font-black tracking-wide text-[#0b1016] transition hover:bg-[#ff7f49]"
              >
                BUILD DIY HARDWARE →
              </Link>
              <Link
                to="/docs"
                className="rounded-xl border border-white/25 bg-[#0b1016]/70 px-5 py-3 text-sm font-extrabold text-white backdrop-blur-sm transition hover:border-[#ff6a2b]"
              >
                READ DOCS &amp; PROTOCOL
              </Link>
              <a
                href="https://yodelchat.com/pod"
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-[#ff6a2b]/60 bg-[#ff6a2b]/15 px-5 py-3 text-sm font-extrabold text-[#ff9366] backdrop-blur-sm transition hover:bg-[#ff6a2b]/25"
              >
                YODEL POD &amp; CLOUD ↗
              </a>
            </div>
          </div>

          {/* 3 Use-Case Splash Cards */}
          <div className="grid gap-4 lg:grid-cols-3">
            {USE_CASES.map((uc, idx) => {
              const isHighlighted = activeScene.useCaseIdx === idx;
              return (
                <div
                  key={uc.title}
                  onMouseEnter={() => setSceneIdx(uc.sceneIdx)}
                  onClick={() => setSceneIdx(uc.sceneIdx)}
                  className={`flex min-w-0 cursor-pointer flex-col justify-between rounded-2xl border bg-[var(--yodel-surface)]/92 p-5 text-[var(--yodel-text)] backdrop-blur-md transition ${
                    isHighlighted ? `${uc.borderAccent} ring-1 ring-[#ff6a2b]/40` : uc.borderAccent
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-black tracking-widest ${uc.accent}`}
                      >
                        {uc.badge}
                      </span>
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]"
                        style={{ color: uc.iconColor }}
                      >
                        {uc.icon}
                      </span>
                    </div>
                    <h2 className="mt-3.5 text-xl font-black tracking-tight text-[var(--yodel-text)]">
                      {uc.title}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
                      {uc.body}
                    </p>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[var(--yodel-border)] pt-3">
                    {uc.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--yodel-text-secondary)]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Protocol & Topology Overview (Previously Hero — Moved Above Inside Mobile App) */}
      <section className="rounded-3xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-8 md:p-12">
        <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/10 px-3 py-1 text-xs font-extrabold tracking-widest text-[var(--yodel-repaired)] uppercase">
              Protocol v2/v3 Architecture · How Yodel Works
            </div>
            <h2 className="text-3xl font-black tracking-tight md:text-5xl">
              Realtime voice mesh, async fallback.
            </h2>
            <p className="text-base leading-relaxed text-[var(--yodel-text-secondary)] md:text-lg">
              <strong className="text-[var(--yodel-text)]">Yodel is built for teams.</strong> Pair
              your phone and Bluetooth headset with a pocket-sized{' '}
              <strong className="text-[var(--yodel-text)]">915 MHz LoRa radio</strong> — stream true
              Opus voice live across <code className={CODE_CLS}>#MAIN</code> and{' '}
              <code className={CODE_CLS}>#SQUAD</code>, auto-repair dropped frames into verified
              async clips, plot encrypted team GPS &amp; rally pins offline, and sync your whole
              team with a single QR scan.
            </p>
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
            <h3 className="mt-2 text-2xl font-black">Yodel All-in-One Standalone Pod</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              One standalone clip-on base unit combining 915 MHz LoRa, Dual-Mode A2DP stereo music
              mixing, on-chip voice-trained wake words, a sunlight-readable Reflective MIP LCD, and
              a single waterproof locking port for modular Helmet, Headband, Shoulder Mic, and
              Handlebar PTT kits.
            </p>
          </div>
          <div className="mt-6">
            <a
              href="https://yodelchat.com/pod"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--yodel-beacon)] px-4 py-2.5 text-xs font-black tracking-wider text-white uppercase hover:opacity-90"
            >
              VIEW YODEL POD ON YODELCHAT.COM ↗
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
