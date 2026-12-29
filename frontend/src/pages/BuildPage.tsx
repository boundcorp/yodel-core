import { useState } from 'react';
import { Link } from 'react-router-dom';

import { CrewQrBuilder } from '../components/CrewQrBuilder';

const CODE_CLS =
  'rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--yodel-text)]';

const CHECKLIST_ITEMS = [
  'Flashed yodel-t1000e.uf2 onto your SenseCAP T1000-E via USB drag-and-drop',
  'Paired the T1000-E over BLE in Radio & Crew Hub and confirmed RSSI telemetry',
  'Paired your Bluetooth boom-mic headset and auditioned audio cues & signature chimes',
  'Tested live voice + selective NACK repair and enabled Pocket Volume-Down PTT (optional)',
  'Synced crew AES-256-GCM key, channels, and shared wake words via Crew QR Sync',
];

export function BuildPage() {
  const [checked, setChecked] = useState<Record<number, boolean>>({});

  const toggleCheck = (idx: number) => {
    setChecked((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const completedCount = Object.values(checked).filter(Boolean).length;

  return (
    <div className="space-y-10">
      <header className="space-y-3">
        <div className="text-xs font-black tracking-widest text-[var(--yodel-live)] uppercase">
          DIY Hardware · Getting Started Guide
        </div>
        <h1 className="text-3xl font-black tracking-tight md:text-4xl">
          Build Your Own Yodel Voice Mesh Radio
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--yodel-text-secondary)] md:text-base">
          Go from two off-the-shelf parts to encrypted off-grid LoRa voice chat in under 15 minutes
          — no soldering, no custom programmer, and zero monthly subscription. Want an all-in-one
          custom pod instead?{' '}
          <Link to="/device" className="font-bold text-[var(--yodel-beacon)] hover:underline">
            See the upcoming Yodel Pod →
          </Link>
        </p>
      </header>

      {/* Step 1: Visual 2-Piece Hardware Kit */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
              Step 1 · Two Off-The-Shelf Parts
            </div>
            <h2 className="mt-1 text-xl font-black tracking-tight">What You Need (~$65–$80 Total)</h2>
          </div>
          <span className="rounded-full border border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10 px-3 py-1 font-mono text-[11px] font-black text-[var(--yodel-live)]">
            ZERO SOLDERING · WORKS WITH YOUR PHONE
          </span>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          {/* Card 1: LoRa Radio Puck */}
          <div className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-beacon)]/40 bg-[var(--yodel-surface)] p-6">
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/12 text-[var(--yodel-beacon)]">
                    <svg viewBox="0 0 32 32" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="6" y="4" width="20" height="24" rx="4" />
                      <circle cx="16" cy="14" r="3.5" />
                      <path d="M11 22h10" strokeLinecap="round" />
                      <path d="M12.5 9.5a5 5 0 0 1 7 0" strokeLinecap="round" />
                    </svg>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-beacon)] uppercase">
                      Part 1 · LoRa Radio Puck
                    </div>
                    <h3 className="mt-0.5 text-base font-extrabold text-[var(--yodel-text)]">
                      Seeed SenseCAP T1000-E + Clip
                    </h3>
                  </div>
                </div>
                <span className="shrink-0 rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2.5 py-1 font-mono text-xs font-black text-[var(--yodel-beacon)]">
                  ~$40
                </span>
              </div>

              <p className="mt-4 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                Credit-card-sized waterproof 915 MHz LoRa transceiver that clips to your jacket
                strap. Connects to your phone over BLE and doubles as a physical push-to-talk button.
              </p>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[var(--yodel-border)]/70 pt-3.5 font-mono text-[10px] font-bold">
              {['nRF52840 + LR1110', '915 MHz · +22 dBm', 'IP65 Waterproof', 'Magnetic USB UF2'].map(
                (tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2 py-0.5 text-[var(--yodel-text-secondary)]"
                  >
                    {tag}
                  </span>
                ),
              )}
            </div>
          </div>

          {/* Card 2: Bluetooth Headset */}
          <div className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-repaired)]/40 bg-[var(--yodel-surface)] p-6">
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/12 text-[var(--yodel-repaired)]">
                    <svg viewBox="0 0 32 32" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M7 18v-2a9 9 0 0 1 18 0v2" />
                      <rect x="4" y="16" width="5" height="8" rx="2" />
                      <rect x="23" y="16" width="5" height="8" rx="2" />
                      <path d="M25 24c0 2.5-2.5 4-6 4h-3" strokeLinecap="round" />
                    </svg>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-repaired)] uppercase">
                      Part 2 · Audio Headset
                    </div>
                    <h3 className="mt-0.5 text-base font-extrabold text-[var(--yodel-text)]">
                      Bluetooth Boom-Mic Headset
                    </h3>
                  </div>
                </div>
                <span className="shrink-0 rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2.5 py-1 font-mono text-xs font-black text-[var(--yodel-repaired)]">
                  ~$25–$40
                </span>
              </div>

              <p className="mt-4 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                Any standard A2DP + HFP Bluetooth headset or earbuds work out of the box. A close
                boom mic paired with Yodel&apos;s 120 Hz HPF + RNNoise gives the cleanest voice
                pickup in heavy wind.
              </p>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[var(--yodel-border)]/70 pt-3.5 font-mono text-[10px] font-bold">
              {['Stereo A2DP Music', 'Auto Audio Ducking', 'HFP/SCO Mic on TX', 'RNNoise Wind-Cut'].map(
                (tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2 py-0.5 text-[var(--yodel-text-secondary)]"
                  >
                    {tag}
                  </span>
                ),
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Step 2: Single Clean Firmware Flash Path */}
      <section className="min-w-0 rounded-2xl border border-[var(--yodel-beacon)]/40 bg-[var(--yodel-surface)] p-6">
        <div className="text-[11px] font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
          Step 2 · 60-Second USB Drag-and-Drop
        </div>
        <h2 className="mt-1 text-lg font-extrabold">
          Flash Yodel <code className={CODE_CLS}>.uf2</code> Firmware onto Your T1000-E
        </h2>
        <p className="mt-2 max-w-3xl text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
          Unlocks real-time <code className={CODE_CLS}>SF7 / 500 kHz</code> 8 kbps Opus voice
          streaming, automatic long-range fallback, physical card-button PTT, and the USB-CDC Serial
          RF bridge for desktop testing.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--yodel-repaired)]">
{`# 1. Build the Yodel T1000-E firmware with PlatformIO:
cd firmware/t1000e
pio run -e t1000e

# 2. Plug T1000-E into USB and DOUBLE-TAP its button
#    A USB drive named TRACKER-T1000-E mounts automatically.

# 3. Drag & drop the .uf2 image onto the USB drive:
#    .pio/build/t1000e/yodel-t1000e.uf2`}
        </pre>
      </section>

      {/* Step 3 & Step 4: Mobile App Store Badges + Offline Crew QR */}
      <section className="grid gap-5 md:grid-cols-2">
        <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold">Step 3 · Install the Yodel App</h2>
              <span className="rounded-full border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2.5 py-0.5 font-mono text-[10px] font-black text-[var(--yodel-text-secondary)]">
                BETA · TESTFLIGHT & PLAY
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
              The companion mobile app handles native <code className={CODE_CLS}>libopus 1.5.2</code>{' '}
              + <code className={CODE_CLS}>RNNoise</code> audio processing, Unified Yodel-ARQ
              repair, offline Crew GPS radar, and automatic 5G/Wi-Fi uplink bridging alongside your
              T1000-E radio.
            </p>
          </div>

          {/* Greyed-Out Coming Soon Store Buttons */}
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="flex cursor-not-allowed items-center gap-3 rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]/70 px-4 py-3 text-left opacity-55"
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[var(--yodel-text-secondary)]" fill="currentColor" aria-hidden="true">
                <path d="M3.609 1.814 13.792 12 3.61 22.186a1.99 1.99 0 0 1-.61-1.436V3.25c0-.56.23-1.066.609-1.436zm11.244 11.245 2.755 2.755-10.744 6.139 7.989-8.894zm3.835-2.192 2.416 1.38c.928.53.928 1.976 0 2.506l-2.416 1.38-2.99-2.633 2.99-2.633zM6.864 2.047l10.744 6.14-2.755 2.754-7.989-8.894z" />
              </svg>
              <div>
                <div className="font-mono text-[9px] font-bold tracking-wider text-[var(--yodel-text-secondary)] uppercase">
                  Coming Soon on
                </div>
                <div className="text-sm font-black text-[var(--yodel-text)]">Google Play</div>
              </div>
            </button>

            <button
              type="button"
              disabled
              aria-disabled="true"
              className="flex cursor-not-allowed items-center gap-3 rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]/70 px-4 py-3 text-left opacity-55"
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[var(--yodel-text-secondary)]" fill="currentColor" aria-hidden="true">
                <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.96 6.33c.67-.81 1.12-1.94 1-3.08-.96.04-2.13.64-2.82 1.45-.61.7-.115 1.85-1 2.96 1.07.08 2.16-.52 2.82-1.33z" />
              </svg>
              <div>
                <div className="font-mono text-[9px] font-bold tracking-wider text-[var(--yodel-text-secondary)] uppercase">
                  Coming Soon on
                </div>
                <div className="text-sm font-black text-[var(--yodel-text)]">App Store</div>
              </div>
            </button>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">Step 4 · Pair Your Crew Offline in 5 Seconds</h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            Zero accounts, zero manual passphrase typing:
          </p>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            <li>
              • Open the <strong className="text-[var(--yodel-text)]">CREW</strong> tab on one
              phone (or generate a bundle below) to display a scannable{' '}
              <code className={CODE_CLS}>yodel://crew/v1</code> QR code.
            </li>
            <li>
              • Everyone else scans the QR with their phone camera — Yodel imports the shared
              AES-256-GCM key, channel list (<code className={CODE_CLS}>#MAIN</code>,{' '}
              <code className={CODE_CLS}>#SQUAD</code>, <code className={CODE_CLS}>#CAMP</code>,{' '}
              <code className={CODE_CLS}>#LONG-RANGE</code>), Opus bitrate, and shared wake rules
              instantly.
            </li>
            <li>
              • Curious how LoRa spreading factors affect range &amp; airtime?{' '}
              <Link to="/protocol" className="font-bold text-[var(--yodel-repaired)] hover:underline">
                Try the interactive LoRa Airtime Calculator →
              </Link>
            </li>
          </ul>
        </div>
      </section>

      {/* Interactive Offline Crew QR Sync Generator */}
      <CrewQrBuilder />

      {/* Step 5: Interactive Pre-Field Readiness Checklist */}
      <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold">Step 5 · Pre-Field Readiness Checklist</h2>
            <p className="mt-1 text-xs text-[var(--yodel-text-secondary)]">
              Run through these 5 quick checks before heading off-grid.
            </p>
          </div>
          <span className="rounded-full border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-1 font-mono text-xs font-black text-[var(--yodel-live)]">
            {completedCount} / {CHECKLIST_ITEMS.length} READY
          </span>
        </div>

        <div className="mt-4 space-y-2">
          {CHECKLIST_ITEMS.map((label, idx) => {
            const done = Boolean(checked[idx]);
            return (
              <button
                key={label}
                type="button"
                onClick={() => toggleCheck(idx)}
                className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-xs font-semibold transition ${
                  done
                    ? 'border-[var(--yodel-live)]/50 bg-[var(--yodel-live)]/10 text-[var(--yodel-text)]'
                    : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] text-[var(--yodel-text-secondary)] hover:border-[var(--yodel-text-secondary)]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-black ${
                    done
                      ? 'border-[var(--yodel-live)] bg-[var(--yodel-live)] text-[#0B1016]'
                      : 'border-[var(--yodel-border)]'
                  }`}
                >
                  {done ? '✓' : ''}
                </span>
                <span className={done ? 'line-through opacity-80' : ''}>{label}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
