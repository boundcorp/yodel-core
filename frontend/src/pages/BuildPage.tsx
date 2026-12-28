import { useState } from 'react';
import { Link } from 'react-router-dom';

import { CrewQrBuilder } from '../components/CrewQrBuilder';

const CODE_CLS = 'rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--yodel-text)]';

const BOM_ITEMS = [
  {
    role: 'LoRa Radio Puck (Required)',
    part: 'Seeed SenseCAP Card Tracker T1000-E + Clip',
    specs: 'nRF52840 + Semtech LR1110 · 915 MHz · IP65 · USB magnetic cable',
    price: '~$40',
    required: true,
  },
  {
    role: 'Headset / Mic (Required)',
    part: 'Bluetooth A2DP + HFP Boom-Mic Headset or Earbuds',
    specs: 'Any BT headset; boom-mic kits reject wind best paired with RNNoise',
    price: '~$25–$40',
    required: true,
  },
  {
    role: 'Companion Phone (Required)',
    part: 'Android Phone (Android 13+ recommended)',
    specs: 'Runs libopus 1.5.2, Xiph RNNoise, Yodel-ARQ, and offline captions',
    price: 'Owned',
    required: true,
  },
  {
    role: 'Wrist HUD & PTT (Optional)',
    part: 'Core Devices Pebble Watch (or Rebble)',
    specs: 'Tactile Select-hold PTT, Up/Down rooms, Long-Up replay, Long-Down mute',
    price: 'Optional',
    required: false,
  },
  {
    role: 'Blind Relay Node (Optional)',
    part: 'Extra T1000-E (flashed with yodel-t1000e_relay.uf2)',
    specs: 'Zero phone/BLE needed · 4-slot FIFO loop-safe repeater (no crew key)',
    price: '~$40',
    required: false,
  },
];

const CHECKLIST_ITEMS = [
  'Flashed yodel-t1000e.uf2 (or verified stock Meshtastic firmware for Bridge mode)',
  'Paired radio over BLE in Radio & Crew Hub (Gear tab) and confirmed RSSI telemetry',
  'Auditioned audio cues & signature chimes in your Bluetooth headset',
  'Enabled Pocket Volume-Down PTT (optional) and tested TEST YODEL with 25% mock loss',
  'Downloaded the ~42 MB SHA-256 verified sherpa-onnx offline ASR pack over Wi-Fi',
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
          Go from off-the-shelf parts to encrypted multi-hop LoRa voice chat in under 15 minutes —
          no soldering, no custom programmer, and zero monthly subscription. Want an all-in-one
          custom pod instead?{' '}
          <Link to="/device" className="font-bold text-[var(--yodel-beacon)] hover:underline">
            See the upcoming Yodel Pod →
          </Link>
        </p>
      </header>

      {/* Step 1: BOM */}
      <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-extrabold">Step 1 · Parts List (~$65–$100 per user)</h2>
          <span className="font-mono text-xs text-[var(--yodel-live)]">NO SOLDERING REQUIRED</span>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-sm">
            <thead className="border-b border-[var(--yodel-border)] text-xs text-[var(--yodel-text-secondary)] uppercase">
              <tr>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Recommended Hardware</th>
                <th className="py-2 pr-4">Notes</th>
                <th className="py-2 text-right">Est. Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--yodel-border)]/60 text-xs">
              {BOM_ITEMS.map((item) => (
                <tr key={item.role}>
                  <td className="py-3 pr-4 font-bold text-[var(--yodel-text)]">{item.role}</td>
                  <td className="py-3 pr-4 font-semibold text-[var(--yodel-repaired)]">{item.part}</td>
                  <td className="py-3 pr-4 text-[var(--yodel-text-secondary)]">{item.specs}</td>
                  <td className="py-3 text-right font-mono font-bold text-[var(--yodel-beacon)]">
                    {item.price}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Step 2: Choose Firmware Path */}
      <section className="grid gap-5 md:grid-cols-2">
        <div className="min-w-0 rounded-2xl border border-[var(--yodel-beacon)]/50 bg-[var(--yodel-surface)] p-6">
          <div className="text-[11px] font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
            Path A · Recommended for Live Voice
          </div>
          <h2 className="mt-1 text-lg font-extrabold">
            Flash Yodel Native <code className={CODE_CLS}>.uf2</code> Firmware
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            Unlocks real-time <code className={CODE_CLS}>SF7 / 500 kHz</code> 8 kbps Opus streaming
            (~30 ms/frame), deep-range <code className={CODE_CLS}>SF10 / 250 kHz</code> 6 kbps
            mode, T1000-E physical button PTT, and our 4-slot FIFO blind relay engine.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-3 font-mono text-xs text-[var(--yodel-repaired)]">
{`# 1. Build both .uf2 images with PlatformIO:
cd firmware/t1000e
pio run -e t1000e -e t1000e_relay

# 2. Plug T1000-E into USB and DOUBLE-TAP its button
#    A USB drive named T1000-E mounts automatically.

# 3. Drag & drop the .uf2 file onto the USB drive:
#    Crew puck:   .pio/build/t1000e/yodel-t1000e.uf2
#    Blind relay: .pio/build/t1000e_relay/yodel-t1000e_relay.uf2`}
          </pre>
        </div>

        <div className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <div className="text-[11px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
            Path B · Zero Flashing Required
          </div>
          <h2 className="mt-1 text-lg font-extrabold">Stock Meshtastic Town Mesh Bridge</h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            Already have a stock Meshtastic T1000-E or Heltec node and want to ride existing
            community repeaters in town? Leave stock Meshtastic firmware installed:
          </p>
          <ol className="mt-4 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            <li>
              Open Yodel → <strong className="text-[var(--yodel-text)]">GEAR (Radio Hub)</strong> →
              select <strong className="text-[var(--yodel-repaired)]">Meshtastic</strong>.
            </li>
            <li>
              Tap <strong className="text-[var(--yodel-beacon)]">SCAN BLE</strong> and connect to
              your stock Meshtastic node (<code className={CODE_CLS}>6ba1b218-...</code> GATT
              service).
            </li>
            <li>
              Yodel encapsulates sealed AES-256-GCM packets inside{' '}
              <code className={CODE_CLS}>PortNum.PRIVATE_APP (256)</code> with polite 650 ms{' '}
              <code className={CODE_CLS}>LongFast</code> pacing (instant captions + async voice) or
              45 ms on private <code className={CODE_CLS}>ShortFast</code> channels.
            </li>
          </ol>
        </div>
      </section>

      {/* Step 3: App Setup & Crew QR Sync */}
      <section className="grid gap-5 md:grid-cols-2">
        <div className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">Step 3 · Build &amp; Pair the Android App</h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            No radios on your desk yet? Yodel ships with a built-in Wi-Fi UDP multicast mock mode
            plus <code className={CODE_CLS}>scripts/peer_sim.py</code> so you can test live Opus,
            RNNoise wind-cut, encrypted GPS pins, and selective NACK repair right away.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-3 font-mono text-xs text-[var(--yodel-live)]">
{`cd mobile
npm install
npx expo run:android

# Optional: run a simulated remote peer (AUDREY) over Wi-Fi:
python3 scripts/peer_sim.py --callsign AUDREY --drop-frames 2,5 --wait-nack 8`}
          </pre>
        </div>

        <div className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">Step 4 · Pair Your Crew Offline in 5 Seconds</h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            Zero servers, zero accounts, zero manual passphrase typing:
          </p>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            <li>
              • Open the <strong className="text-[var(--yodel-text)]">CREW</strong> tab on one
              phone to display your scannable <code className={CODE_CLS}>yodel://crew/v1</code> QR
              code.
            </li>
            <li>
              • Everyone else points their stock phone camera at the QR — Yodel imports the shared
              AES-256-GCM key, channel list (<code className={CODE_CLS}>#MAIN</code>,{' '}
              <code className={CODE_CLS}>#SQUAD</code>, <code className={CODE_CLS}>#CAMP</code>,{' '}
              <code className={CODE_CLS}>#LONG-RANGE</code>), RF profile, Opus bitrate, and
              zero-shot wake rules immediately.
            </li>
            <li>
              • Need to verify range &amp; airtime before choosing{' '}
              <code className={CODE_CLS}>SF7/500k</code> vs{' '}
              <code className={CODE_CLS}>SF10/250k</code>?{' '}
              <Link to="/protocol" className="font-bold text-[var(--yodel-repaired)] hover:underline">
                Try the interactive LoRa Airtime Calculator →
              </Link>
            </li>
          </ul>
        </div>
      </section>

      {/* Interactive Offline Crew QR Sync Generator */}
      <CrewQrBuilder />

      {/* Step 5: Interactive Pre-Flight Field Checklist */}
      <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold">Step 5 · Pre-Field Readiness Checklist</h2>
            <p className="mt-1 text-xs text-[var(--yodel-text-secondary)]">
              Run through these 6 checks on Wi-Fi before heading off-grid.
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
