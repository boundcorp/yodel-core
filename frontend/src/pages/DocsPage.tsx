import { Link } from 'react-router-dom';

const CODE_CLS = 'rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--yodel-text)]';

export function DocsPage() {
  return (
    <div className="space-y-10">
      <header className="space-y-4">
        <div className="text-xs font-black tracking-widest text-[var(--yodel-live)] uppercase">
          Developer &amp; Crew Documentation
        </div>
        <h1 className="text-3xl font-black tracking-tight md:text-4xl">
          Build, Flash &amp; Field-Test Yodel
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--yodel-text-secondary)] md:text-base">
          Yodel lives as a single open monorepo: Expo React Native + C++ NDK mobile app (
          <code className={CODE_CLS}>mobile/</code>), SenseCAP T1000-E{' '}
          <code className={CODE_CLS}>.uf2</code> firmware (
          <code className={CODE_CLS}>firmware/t1000e/</code>), Pebble watchapp (
          <code className={CODE_CLS}>pebble/</code>), and Vite docs site (
          <code className={CODE_CLS}>frontend/</code>), with the Docker stack (
          <code className={CODE_CLS}>infra/dev/</code> — Vite, Postgres, Garage, Django) ready
          whenever optional hosted services come online later.
        </p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          <Link
            to="/build"
            className="rounded-lg bg-[var(--yodel-beacon)] px-3.5 py-2 text-xs font-black text-white hover:opacity-90"
          >
            DIY HARDWARE GUIDE →
          </Link>
          <Link
            to="/protocol"
            className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-3.5 py-2 text-xs font-extrabold hover:border-[var(--yodel-repaired)]"
          >
            WIRE PROTOCOL v2 &amp; AIRTIME CALCULATOR →
          </Link>
          <Link
            to="/device"
            className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-3.5 py-2 text-xs font-extrabold text-[var(--yodel-text-secondary)] hover:text-[var(--yodel-text)]"
          >
            YODEL POD (COMING SOON)
          </Link>
        </div>
      </header>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">
            1. Flash SenseCAP T1000-E (<code className={CODE_CLS}>.uf2</code>)
          </h2>
          <p className="mt-2 text-xs text-[var(--yodel-text-secondary)]">
            Two drag-and-drop PlatformIO targets compile cleanly with zero custom programmer needed:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-3 font-mono text-xs text-[var(--yodel-repaired)]">
{`cd firmware/t1000e
pio run -e t1000e -e t1000e_relay

# Double-tap T1000-E button on USB -> drag & drop:
# Crew puck:   .pio/build/t1000e/yodel-t1000e.uf2
# Blind relay: .pio/build/t1000e_relay/yodel-t1000e_relay.uf2`}
          </pre>
        </section>

        <section className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">2. Run Android App &amp; UX Harness</h2>
          <p className="mt-2 text-xs text-[var(--yodel-text-secondary)]">
            Test live PTT, Opus FEC, RNNoise wind-cut, and Yodel-ARQ over Wi-Fi multicast before
            radios even arrive:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-3 font-mono text-xs text-[var(--yodel-live)]">
{`cd mobile
npm install
JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 npx expo run:android

# Run automated emulator UX tour + persistence checks:
python3 scripts/ux_tour.py --device emulator-5554`}
          </pre>
        </section>

        <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">3. Two-Tier Wake Words</h2>
          <ul className="mt-2 space-y-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            <li>
              <strong className="text-[var(--yodel-text)]">Zero-Shot Typed Triggers:</strong> Map
              unlimited phrases (<code className={CODE_CLS}>&quot;hey main&quot;</code>,{' '}
              <code className={CODE_CLS}>&quot;over&quot;</code>,{' '}
              <code className={CODE_CLS}>&quot;mute yodel&quot;</code>) to rooms or actions with
              zero training audio.
            </li>
            <li>
              <strong className="text-[var(--yodel-text)]">5-Take Acoustic Trainer:</strong> Record
              custom callouts or whistle cues right on-device; wind-augmented prototype embeddings
              run in O(N) dot products.
            </li>
            <li>
              <strong className="text-[var(--yodel-text)]">Strict State Scoping:</strong> Triggers
              only fire in allowed states (<code className={CODE_CLS}>IDLE</code>,{' '}
              <code className={CODE_CLS}>ACTIVE_TX</code>, <code className={CODE_CLS}>MUTED</code>)
              so background chatter never misfires{' '}
              <code className={CODE_CLS}>&quot;cancel&quot;</code> or{' '}
              <code className={CODE_CLS}>&quot;over&quot;</code>.
            </li>
          </ul>
        </section>

        <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">4. Pebble Watchapp &amp; Pocket Hardware PTT</h2>
          <ul className="mt-2 space-y-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            <li>
              <strong className="text-[var(--yodel-text)]">
                Wrist Controls (<code className={CODE_CLS}>pebble/</code>):
              </strong>{' '}
              <code className={CODE_CLS}>Select</code> hold PTT,{' '}
              <code className={CODE_CLS}>Up/Down</code> room switch,{' '}
              <code className={CODE_CLS}>Long-Up</code> replay last clip,{' '}
              <code className={CODE_CLS}>Long-Down</code> mute toggle (
              <code className={CODE_CLS}>CMD_MUTE_TOGGLE = 7</code>).
            </li>
            <li>
              <strong className="text-[var(--yodel-text)]">256-Byte HUD Inbox:</strong> Displays
              room, live speaker (<code className={CODE_CLS}>RX:</code> with double-vibe), unread
              count, RSSI, and 72-char captions (
              <code className={CODE_CLS}>KEY_CAPTION_TEXT = 5</code>), host-verified via{' '}
              <code className={CODE_CLS}>pebble/tests/pebble_sim_test.c</code>.
            </li>
            <li>
              <strong className="text-[var(--yodel-text)]">Pocket Volume-Down PTT:</strong> Opt-in
              hardware Volume-Down hold-to-talk + lock-screen notification{' '}
              <code className={CODE_CLS}>Mute</code> / <code className={CODE_CLS}>Replay Last</code>{' '}
              actions for screen-off operation.
            </li>
          </ul>
        </section>

        <section className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">5. Offline ASR Pack &amp; DSP Stress Suite</h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            To keep the APK lean, Radio Hub offers a 1-tap Wi-Fi download of the SHA-256 verified{' '}
            <code className={CODE_CLS}>sherpa-onnx</code> Zipformer EN-20M int8 pack (~42 MB) with
            automatic fallback to Android On-Device ASR. Verify the native DSP stack locally
            anytime:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-3 font-mono text-xs text-[var(--yodel-repaired)]">
{`# Real C++ HPF 120Hz + Xiph RNNoise 0.1.1 + libopus 1.5.2 benchmark:
./scripts/run_dsp_bench.sh

# Strict Pebble watchapp C host simulation:
gcc -Wall -Wextra -Werror -Ipebble/tests pebble/tests/pebble_sim_test.c -o /tmp/p && /tmp/p`}
          </pre>
        </section>

        <section className="min-w-0 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
          <h2 className="text-lg font-extrabold">6. Local Docker Stack (Vite · Postgres · Garage)</h2>
          <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            Core voice mesh chat is 100% offline-first and serverless. The repo includes the
            cookiecutter Docker Compose stack (<code className={CODE_CLS}>infra/dev/compose.yml</code>{' '}
            with Vite, Postgres 16, Garage S3, and Django) ready for future optional OIDC + friend
            discovery when needed.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-3 font-mono text-xs text-[var(--yodel-live)]">
{`# Run Vite frontend standalone:
cd frontend && npm install && npm run dev

# Or run the full container stack (Vite + Postgres + Garage):
bin/dc up -d`}
          </pre>
        </section>
      </div>
    </div>
  );
}
