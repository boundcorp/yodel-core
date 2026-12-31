import { useState } from 'react';
import { Link } from 'react-router-dom';

import { DocsSubNav } from '../components/DocsSubNav';

const CODE_CLS =
  'rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.88em] text-[var(--yodel-text)]';

interface NavSection {
  id: string;
  label: string;
  group: string;
}

const DOC_SECTIONS: NavSection[] = [
  { id: 'overview', label: 'Overview & Repo Split', group: 'Start Here' },
  { id: 'architecture', label: '3-Tier Connectivity', group: 'Start Here' },
  { id: 'transports', label: 'Pluggable Transports', group: 'Radio & Audio' },
  { id: 'dsp', label: 'Audio DSP & Wind Cut', group: 'Radio & Audio' },
  { id: 'peripherals', label: 'Headsets, PTT & Wake', group: 'Radio & Audio' },
  { id: 'firmware', label: 'T1000-E & USB Serial', group: 'Hardware & Server' },
  { id: 'yodel-base', label: 'Self-Hosted Yodel Base', group: 'Hardware & Server' },
  { id: 'verification', label: 'Testing & CI Gates', group: 'Hardware & Server' },
];

function CopyBlock({
  title,
  code,
  accent = 'cyan',
}: {
  title: string;
  code: string;
  accent?: 'cyan' | 'live';
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]">
      <div className="flex items-center justify-between border-b border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-3.5 py-2">
        <span className="font-mono text-[11px] font-bold text-[var(--yodel-text-secondary)]">
          {title}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="font-mono text-[10px] font-black text-[var(--yodel-repaired)] hover:underline"
        >
          {copied ? 'COPIED ✓' : 'COPY'}
        </button>
      </div>
      <pre
        className={`overflow-x-auto p-3.5 font-mono text-xs leading-relaxed ${
          accent === 'live' ? 'text-[var(--yodel-live)]' : 'text-[var(--yodel-repaired)]'
        }`}
      >
        {code}
      </pre>
    </div>
  );
}

export function DocsPage() {
  const [activeId, setActiveId] = useState<string>('overview');

  const groups = Array.from(new Set(DOC_SECTIONS.map((s) => s.group)));

  return (
    <div className="space-y-8">
      <DocsSubNav />
      {/* Compact Page Title Bar */}
      <header className="border-b border-[var(--yodel-border)] pb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
              Technical Documentation · yodel-chat/yodel-core
            </div>
            <h1 className="mt-1.5 text-3xl font-black tracking-tight md:text-4xl">
              Yodel Documentation
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              System architecture, pluggable RF &amp; 5G transports, native Opus/RNNoise DSP
              benchmarks, T1000-E firmware + USB-Serial bridge, and the self-hosted Yodel Base crew
              server.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/build"
              className="rounded-lg bg-[var(--yodel-beacon)] px-3.5 py-2 text-xs font-black text-white hover:opacity-90"
            >
              DIY HARDWARE GUIDE →
            </Link>
            <Link
              to="/self-host"
              className="rounded-lg border border-[var(--yodel-live)]/50 bg-[var(--yodel-live)]/10 px-3.5 py-2 text-xs font-extrabold text-[var(--yodel-live)] hover:bg-[var(--yodel-live)]/20"
            >
              SELF-HOST →
            </Link>
            <Link
              to="/bots"
              className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-3.5 py-2 text-xs font-extrabold text-[var(--yodel-text)] hover:border-[var(--yodel-repaired)]"
            >
              VOICE BOTS →
            </Link>
          </div>
        </div>

        {/* Mobile Section Jump Strip */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1 lg:hidden">
          {DOC_SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              onClick={() => setActiveId(s.id)}
              className={`shrink-0 rounded-full border px-3 py-1 font-mono text-[11px] font-bold transition ${
                activeId === s.id
                  ? 'border-[var(--yodel-beacon)] bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]'
                  : 'border-[var(--yodel-border)] bg-[var(--yodel-surface)] text-[var(--yodel-text-secondary)]'
              }`}
            >
              {s.label}
            </a>
          ))}
        </div>
      </header>

      {/* Main 2-Column Technical Docs Layout */}
      <div className="grid gap-10 lg:grid-cols-[230px_minmax(0,1fr)]">
        {/* Sticky Left Sidebar */}
        <aside className="hidden lg:block">
          <nav className="sticky top-24 space-y-6">
            {groups.map((group) => (
              <div key={group}>
                <div className="mb-2 font-mono text-[10px] font-black tracking-widest text-[var(--yodel-text-secondary)] uppercase">
                  {group}
                </div>
                <ul className="space-y-1 border-l border-[var(--yodel-border)] pl-3">
                  {DOC_SECTIONS.filter((s) => s.group === group).map((s) => {
                    const isActive = activeId === s.id;
                    return (
                      <li key={s.id}>
                        <a
                          href={`#${s.id}`}
                          onClick={() => setActiveId(s.id)}
                          className={`block rounded-md px-2 py-1.5 text-xs font-bold transition ${
                            isActive
                              ? 'bg-[var(--yodel-beacon)]/12 text-[var(--yodel-beacon)]'
                              : 'text-[var(--yodel-text-secondary)] hover:bg-[var(--yodel-surface)] hover:text-[var(--yodel-text)]'
                          }`}
                        >
                          {s.label}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}

            <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-3.5 text-xs">
              <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-repaired)] uppercase">
                Interactive Tools
              </div>
              <ul className="mt-2 space-y-1.5 font-semibold text-[var(--yodel-text-secondary)]">
                <li>
                  <Link to="/protocol" className="hover:text-[var(--yodel-text)]">
                    LoRa Airtime Calculator →
                  </Link>
                </li>
                <li>
                  <Link to="/protocol" className="hover:text-[var(--yodel-text)]">
                    Crew GPS Packet Explorer →
                  </Link>
                </li>
                <li>
                  <Link to="/build" className="hover:text-[var(--yodel-text)]">
                    Client-Side Crew QR Builder →
                  </Link>
                </li>
              </ul>
            </div>
          </nav>
        </aside>

        {/* Right Long-Form Reading Column */}
        <article className="min-w-0 max-w-3xl space-y-14">
          {/* 1. Overview & Repo Split */}
          <section id="overview" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-black tracking-tight">Overview &amp; Repository Layout</h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Yodel separates its open-source radio, protocol, and self-hosted server core
              from the commercial store-distributed mobile app so anyone can audit the wire crypto,
              flash hardware, or run their own crew server independently.
            </p>

            <div className="min-w-0 overflow-x-auto rounded-xl border border-[var(--yodel-border)]">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="border-b border-[var(--yodel-border)] bg-[var(--yodel-surface)] font-mono text-[10px] tracking-wider text-[var(--yodel-text-secondary)] uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Directory</th>
                    <th className="px-4 py-2.5">Scope</th>
                    <th className="px-4 py-2.5">Primary Stack</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--yodel-border)] text-[var(--yodel-text-secondary)]">
                  <tr>
                    <td className="px-4 py-2.5 font-mono font-bold text-[var(--yodel-text)]">
                      firmware/t1000e/
                    </td>
                    <td className="px-4 py-2.5">
                      Handheld puck &amp; headless Blind RF Repeater firmware + USB-Serial RF-IP Gateway bridge
                    </td>
                    <td className="px-4 py-2.5 font-mono">nRF52840 · LR1110 · C++17</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-mono font-bold text-[var(--yodel-text)]">
                      server/
                    </td>
                    <td className="px-4 py-2.5">
                      Self-hosted Yodel Base Server (Auth v2 sovereign modes, 5G broker, USB RF-IP Gateway, Web Console)
                    </td>
                    <td className="px-4 py-2.5 font-mono">Django 5 · ASGI · Python</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-mono font-bold text-[var(--yodel-text)]">
                      frontend/
                    </td>
                    <td className="px-4 py-2.5">
                      Portable docs, protocol visualizers, airtime calculator &amp; QR builder
                    </td>
                    <td className="px-4 py-2.5 font-mono">Vite · React 19 · Tailwind v4</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-mono font-bold text-[var(--yodel-text)]">
                      scripts/ &amp; docs/
                    </td>
                    <td className="px-4 py-2.5">
                      Two-way AES-GCM peer simulator, RF bench rig, CI gate &amp; wire specs
                    </td>
                    <td className="px-4 py-2.5 font-mono">Python 3 · Bash · Markdown</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 2. 3-Tier Connectivity Architecture */}
          <section
            id="architecture"
            className="scroll-mt-24 space-y-4 border-t border-[var(--yodel-border)] pt-10"
          >
            <h2 className="text-2xl font-black tracking-tight">
              3-Tier Adaptive Connectivity
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Every Yodel packet is E2E encrypted (<code className={CODE_CLS}>AES-256-GCM</code>)
              into a compact <code className={CODE_CLS}>≤ 220 B</code> frame <em>above</em> the
              transport layer. That lets crews seamlessly combine cellular/Wi-Fi reach with off-grid
              LoRa without changing workflows or trusting relay servers with keys:
            </p>

            <ol className="space-y-3">
              {[
                {
                  tier: 'TIER 1 · 5G / WI-FI UPLINK',
                  accent: 'text-[var(--yodel-repaired)]',
                  title: 'Zero-Knowledge Blind Packet Broker (Default On, Optional Per Crew)',
                  desc: 'When cellular or Wi-Fi is present, phones bridge encrypted packets over wss:// using an opaque HMAC crewTopic (never plaintext room IDs). Works across arbitrary distance, with self-hosted server override in the Crew QR.',
                },
                {
                  tier: 'TIER 2 · LIVE OFF-GRID RF',
                  accent: 'text-[var(--yodel-live)]',
                  title: '915 MHz LoRa SF7 / 500 kHz (~38.5 ms per 60 ms Opus Frame)',
                  desc: 'Primary off-grid listen profile. Streams real-time half-duplex Opus voice + selective CLIP_NACK repair + encrypted GPS beacons with zero cell infrastructure.',
                },
                {
                  tier: 'TIER 3 · DEEP-RANGE FALLBACK',
                  accent: 'text-[var(--yodel-beacon)]',
                  title: 'Auto CAD-Scanned SF10 / 250 kHz + Optional Meshtastic Text-Only',
                  desc: 'Instead of forcing crews to statically pick SF7 vs SF10, periodic LR1110 Channel Activity Detection (~500 ms interval) catches ~600 ms extended-preamble SF10 captions, GPS pins, and bundled async clips — or routes encrypted text/GPS over public town Meshtastic repeaters.',
                },
              ].map((item) => (
                <li
                  key={item.tier}
                  className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4"
                >
                  <div className={`font-mono text-[10px] font-black tracking-widest ${item.accent}`}>
                    {item.tier}
                  </div>
                  <div className="mt-1 text-sm font-extrabold">{item.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                    {item.desc}
                  </p>
                </li>
              ))}
            </ol>
          </section>

          {/* 3. Pluggable Transports */}
          <section
            id="transports"
            className="scroll-mt-24 space-y-4 border-t border-[var(--yodel-border)] pt-10"
          >
            <h2 className="text-2xl font-black tracking-tight">Pluggable Transports</h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Why does Yodel maintain its own ultra-thin BLE GATT alongside stock Meshtastic
              support? Because live voice requires ~16.7 packets/second with sub-50 ms airtime and
              physical button press/release events — whereas public Meshtastic{' '}
              <code className={CODE_CLS}>LongFast</code> meshes (~1 kbps) should only carry light
              encrypted text, GPS beacons, and rally pins.
            </p>

            <div className="min-w-0 overflow-x-auto rounded-xl border border-[var(--yodel-border)]">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="border-b border-[var(--yodel-border)] bg-[var(--yodel-surface)] font-mono text-[10px] tracking-wider text-[var(--yodel-text-secondary)] uppercase">
                  <tr>
                    <th className="px-3.5 py-2.5">Transport</th>
                    <th className="px-3.5 py-2.5">Live Voice</th>
                    <th className="px-3.5 py-2.5">Text / GPS / Pins</th>
                    <th className="px-3.5 py-2.5">Best Used For</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--yodel-border)] text-[var(--yodel-text-secondary)]">
                  <tr>
                    <td className="px-3.5 py-2.5 font-bold text-[var(--yodel-text)]">
                      T1000-E Native RF
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--yodel-live)]">
                      Yes (SF7/500k)
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--yodel-live)]">Yes</td>
                    <td className="px-3.5 py-2.5">
                      Low-latency off-grid PTT, NACK repair &amp; physical card-button PTT
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2.5 font-bold text-[var(--yodel-text)]">
                      Meshtastic BLE Bridge
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--yodel-beacon)]">
                      Blocked by default (mtxt)
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--yodel-live)]">
                      Yes (PRIVATE_APP 256)
                    </td>
                    <td className="px-3.5 py-2.5">
                      Zero-flash public town repeater coverage (opt-in crew Text-Only default)
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2.5 font-bold text-[var(--yodel-text)]">
                      5G / Wi-Fi Uplink
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--yodel-live)]">
                      Yes (wss://)
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--yodel-live)]">Yes</td>
                    <td className="px-3.5 py-2.5">
                      Seamless out-of-RF-range bridging via cloud or self-hosted Yodel Base
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2.5 font-bold text-[var(--yodel-text)]">
                      Wi-Fi UDP Multicast
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--yodel-live)]">Yes</td>
                    <td className="px-3.5 py-2.5 font-mono text-[var(--yodel-live)]">Yes</td>
                    <td className="px-3.5 py-2.5">
                      Local emulator &amp; desk testing with simulated packet loss
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 4. Audio DSP & Wind Rejection */}
          <section
            id="dsp"
            className="scroll-mt-24 space-y-4 border-t border-[var(--yodel-border)] pt-10"
          >
            <h2 className="text-2xl font-black tracking-tight">Audio DSP &amp; Wind Rejection</h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Denoising happens strictly on the <strong>transmitting device</strong> before Opus
              encodes so wind turbulence never wastes LoRa airtime. Every 60 ms frame passes through
              a 2nd-order 120 Hz Butterworth HPF (<code className={CODE_CLS}>yodel_hpf.h</code>) →
              48 kHz <code className={CODE_CLS}>Xiph RNNoise 0.1.1</code> neural VAD →{' '}
              <code className={CODE_CLS}>libopus 1.5.2</code> VoIP encoder with In-Band FEC, PLC,
              and DTX.
            </p>

            <div className="min-w-0 overflow-x-auto rounded-xl border border-[var(--yodel-border)]">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="border-b border-[var(--yodel-border)] bg-[var(--yodel-surface)] font-mono text-[10px] tracking-wider text-[var(--yodel-text-secondary)] uppercase">
                  <tr>
                    <th className="px-3.5 py-2.5">Profile / Stress Test</th>
                    <th className="px-3.5 py-2.5">Mean Opus</th>
                    <th className="px-3.5 py-2.5">Peak</th>
                    <th className="px-3.5 py-2.5">Recovery / Cut</th>
                    <th className="px-3.5 py-2.5">CPU / 60 ms</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--yodel-border)] font-mono text-[var(--yodel-text-secondary)]">
                  <tr>
                    <td className="px-3.5 py-2.5 font-sans font-bold text-[var(--yodel-text)]">
                      Pure 25–35 mph Turbulent Wind
                    </td>
                    <td className="px-3.5 py-2.5">DTX quiet</td>
                    <td className="px-3.5 py-2.5">—</td>
                    <td className="px-3.5 py-2.5 text-[var(--yodel-live)]">-27.68 dB (VAD 0.15)</td>
                    <td className="px-3.5 py-2.5">&lt; 1.0 ms</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2.5 font-sans font-bold text-[var(--yodel-text)]">
                      6 kbps (Deep Range / Bundled)
                    </td>
                    <td className="px-3.5 py-2.5 text-[var(--yodel-text)]">43.2 B</td>
                    <td className="px-3.5 py-2.5">51 B</td>
                    <td className="px-3.5 py-2.5">FEC 2/2 · PLC 1/1</td>
                    <td className="px-3.5 py-2.5">1.30 ms</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2.5 font-sans font-bold text-[var(--yodel-text)]">
                      8 kbps (Default SF7 Live)
                    </td>
                    <td className="px-3.5 py-2.5 text-[var(--yodel-text)]">58.9 B</td>
                    <td className="px-3.5 py-2.5">68 B</td>
                    <td className="px-3.5 py-2.5">FEC 2/2 · PLC 1/1</td>
                    <td className="px-3.5 py-2.5 text-[var(--yodel-live)]">1.29 ms (46× RT)</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2.5 font-sans font-bold text-[var(--yodel-text)]">
                      12 kbps (Hi-Fi / 5G Uplink)
                    </td>
                    <td className="px-3.5 py-2.5 text-[var(--yodel-text)]">87.8 B</td>
                    <td className="px-3.5 py-2.5">108 B</td>
                    <td className="px-3.5 py-2.5">FEC 2/2 · PLC 1/1</td>
                    <td className="px-3.5 py-2.5">1.43 ms</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 5. Peripherals, Headsets & Wake Words */}
          <section
            id="peripherals"
            className="scroll-mt-24 space-y-4 border-t border-[var(--yodel-border)] pt-10"
          >
            <h2 className="text-2xl font-black tracking-tight">
              Headsets, Pocket PTT &amp; Wake Words
            </h2>

            <div className="space-y-4 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              <div>
                <h3 className="text-sm font-extrabold text-[var(--yodel-text)]">
                  Bluetooth Audio Ducking &amp; Pocket Hardware PTT
                </h3>
                <p className="mt-1 text-xs leading-relaxed">
                  Stereo music stays on high-quality A2DP while idle; incoming voice clips duck
                  playback via <code className={CODE_CLS}>AudioFocusRequest</code>, and HFP/SCO mic
                  capture engages only while PTT is active. Opt-in{' '}
                  <strong>Pocket Volume-Down PTT</strong> and lock-screen notification quick actions
                  let you operate completely screen-off.
                </p>
              </div>

              <div>
                <h3 className="text-sm font-extrabold text-[var(--yodel-text)]">
                  Single-Mic Neural Wake Words &amp; Phonetic 0-Shot KWS
                </h3>
                <p className="mt-1 text-xs leading-relaxed">
                  One RNNoise-cleaned <code className={CODE_CLS}>AudioRecord</code> stream owns the
                  microphone cleanly (zero dual-mic contention) and feeds a speech-endpointed
                  utterance detector into bundled{' '}
                  <code className={CODE_CLS}>openWakeWord</code> 288-dim neural ONNX embeddings for
                  5-take custom triggers plus zero-mic-contention phonetic 0-shot KWS (
                  <code className={CODE_CLS}>&quot;hey main&quot;</code>,{' '}
                  <code className={CODE_CLS}>&quot;over&quot;</code>,{' '}
                  <code className={CODE_CLS}>&quot;mute yodel&quot;</code>), strict state scoping (
                  <code className={CODE_CLS}>IDLE</code> /{' '}
                  <code className={CODE_CLS}>ACTIVE_TX</code> /{' '}
                  <code className={CODE_CLS}>MUTED</code>), and a live diagnostic score HUD.
                </p>
              </div>
            </div>
          </section>

          {/* 6. T1000-E Firmware & USB-CDC Serial Bridge */}
          <section
            id="firmware"
            className="scroll-mt-24 space-y-4 border-t border-[var(--yodel-border)] pt-10"
          >
            <h2 className="text-2xl font-black tracking-tight">
              SenseCAP T1000-E Firmware &amp; USB-Serial RF Bridge
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Both PlatformIO targets (<code className={CODE_CLS}>t1000e</code> handheld puck and{' '}
              <code className={CODE_CLS}>t1000e_relay</code> headless repeater) compile to
              drag-and-drop <code className={CODE_CLS}>.uf2</code> images and expose an ASCII-hex{' '}
              <strong>USB-CDC Serial RF Bridge</strong> (115200 baud) for PC bench sniffing, solo
              parrot echo testing, and home-server gateways.
            </p>

            <CopyBlock
              title="Build & Flash T1000-E Firmware (PlatformIO)"
              code={`cd firmware/t1000e
pio run -e t1000e -e t1000e_relay

# Double-tap T1000-E button over magnetic USB -> drag & drop:
# Crew puck:    .pio/build/t1000e/yodel-t1000e.uf2
# Blind relay:  .pio/build/t1000e_relay/yodel-t1000e_relay.uf2`}
            />

            <div className="min-w-0 overflow-x-auto rounded-xl border border-[var(--yodel-border)]">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="border-b border-[var(--yodel-border)] bg-[var(--yodel-surface)] font-mono text-[10px] tracking-wider text-[var(--yodel-text-secondary)] uppercase">
                  <tr>
                    <th className="px-3.5 py-2">Direction</th>
                    <th className="px-3.5 py-2">Command / Frame</th>
                    <th className="px-3.5 py-2">Function</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--yodel-border)] text-[var(--yodel-text-secondary)]">
                  <tr>
                    <td className="px-3.5 py-2 font-mono">Card → PC</td>
                    <td className="px-3.5 py-2 font-mono text-[var(--yodel-repaired)]">
                      YRX2,&lt;tsMs&gt;,&lt;sf&gt;,&lt;rssi&gt;,&lt;snrQ&gt;,&lt;HEX&gt;*&lt;CRC8&gt;
                    </td>
                    <td className="px-3.5 py-2">
                      Stream every received LoRa packet with hardware ms timestamp, SF tag, RF stats
                      &amp; CRC-8/SMBUS integrity check
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2 font-mono">PC → Card</td>
                    <td className="px-3.5 py-2 font-mono text-[var(--yodel-live)]">
                      YTX / YTX10,&lt;HEX&gt;*&lt;CRC8&gt;
                    </td>
                    <td className="px-3.5 py-2">
                      Non-blocking SF7 live TX or 150-sym CAD-wake SF10 TX (replies{' '}
                      <code className={CODE_CLS}>YOK,Q,&lt;depth&gt;,8</code>)
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2 font-mono">PC → Card</td>
                    <td className="px-3.5 py-2 font-mono text-[var(--yodel-live)]">
                      YCFG,&lt;kHz&gt;,&lt;sf&gt;,&lt;bw&gt;,&lt;dBm&gt; / YCAD,&lt;0|1&gt;
                    </td>
                    <td className="px-3.5 py-2">
                      Live-retune LR1110 or toggle 500 ms SF10 CAD peek without rebooting
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2 font-mono">PC → Card</td>
                    <td className="px-3.5 py-2 font-mono text-[var(--yodel-live)]">
                      YRELAY,&lt;0|1&gt; / YSTAT
                    </td>
                    <td className="px-3.5 py-2">
                      Toggle onboard blind-relay or read live RX/TX/CAD/CRC error counters
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 7. Self-Hosted Yodel Base */}
          <section
            id="yodel-base"
            className="scroll-mt-24 space-y-4 border-t border-[var(--yodel-border)] pt-10"
          >
            <h2 className="text-2xl font-black tracking-tight">
              Self-Hosted Yodel Base Server (<code className={CODE_CLS}>server/</code>)
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Run an independent Django 5 <strong>Yodel Base Server</strong> (optionally paired with
              a USB T1000-E <strong>RF-IP Gateway</strong>) to give crews 0–2 peered IP servers,
              3-state <strong>LIVE / IDLE / OFFLINE</strong> participation, and sovereign
              per-server auth (<code className={CODE_CLS}>OPEN_KEYPAIR</code>, air-gapped{' '}
              <code className={CODE_CLS}>LOCAL_ACCOUNTS</code> with 1-time{' '}
              <code className={CODE_CLS}>yodel://enroll/v2</code> phone QR, or{' '}
              <code className={CODE_CLS}>CLOUD_FEDERATED</code>):
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4">
                <div className="font-mono text-[10px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
                  Shipped · Auth v2, RF-IP Gateway &amp; Opt-In STT
                </div>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  <li>
                    • Zero-knowledge <code className={CODE_CLS}>wss://</code> 5G/Wi-Fi blind packet
                    broker + Auth v2 sovereign modes (<code className={CODE_CLS}>OPEN_KEYPAIR</code>
                    , air-gapped <code className={CODE_CLS}>LOCAL_ACCOUNTS</code>,{' '}
                    <code className={CODE_CLS}>CLOUD_FEDERATED</code>) &amp; Ed25519 QR pairing
                  </li>
                  <li>
                    • 3-state Web Console presence (<code className={CODE_CLS}>LIVE | IDLE | OFFLINE</code>
                    {' '}via <code className={CODE_CLS}>BEACON FLAG_IDLE 0x08</code>) + first-run Setup &amp;
                    Enrollment QR drawer
                  </li>
                  <li>
                    • Hardened USB-Serial T1000-E <strong>RF-IP Gateway</strong> (
                    <code className={CODE_CLS}>YRX2</code>/<code className={CODE_CLS}>*CRC8</code>),
                    blind-by-default Swarm NACK cache, and opt-in{' '}
                    <code className={CODE_CLS}>faster-whisper</code> STT bot
                  </li>
                </ul>
              </div>
              <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4">
                <div className="font-mono text-[10px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
                  Crew Bots &amp; Native WSS Voice
                </div>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  <li>
                    • Unified native <code className={CODE_CLS}>wss://</code> Opus voice + ARQ
                    transport (no WebRTC/LiveKit sidecar needed — single wire protocol across RF,
                    mobile &amp; browser)
                  </li>
                  <li>
                    • Folder-based crew bots (<code className={CODE_CLS}>@scout</code> &amp; the{' '}
                    <code className={CODE_CLS}>@sysadmin</code> system-administration bot) over 1:1
                    DMs and hosted channels
                    with pluggable LLM tools &amp; auto-summarization
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* 8. Verification & CI */}
          <section
            id="verification"
            className="scroll-mt-24 space-y-4 border-t border-[var(--yodel-border)] pt-10"
          >
            <h2 className="text-2xl font-black tracking-tight">Local Verification &amp; CI Gates</h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Run the exact same deterministic checks enforced by{' '}
              <code className={CODE_CLS}>.github/workflows/yodel-ci.yml</code> (brand-copy lint,
              portable Vite builds for <code className={CODE_CLS}>/</code> &amp;{' '}
              <code className={CODE_CLS}>/yodel-core/</code>, 25 C++17 T1000-E relay/CAD/serial
              suites, 27 Django Yodel Base Auth v2 &amp; gateway tests, Pebble rect+round sims, and
              Python AES-256-GCM interop):
            </p>

            <CopyBlock
              title="Run All yodel-core Zero-Regression Gates"
              accent="live"
              code={`# Full deterministic check (~10s):
./scripts/verify_all.sh

# Include PlatformIO ARM nRF52840 .uf2 builds:
./scripts/verify_all.sh --firmware-uf2

# Two-way encrypted UDP peer simulator (interoperates with Android):
python3 scripts/peer_sim.py --target 127.0.0.1 --callsign KIRA --drop-frames 2,5 --wait-nack 6`}
            />
          </section>
        </article>
      </div>
    </div>
  );
}
