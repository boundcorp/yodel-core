import { useState } from 'react';
import { Link } from 'react-router-dom';

const CODE_CLS =
  'rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.88em] text-[var(--yodel-text)]';

interface NavSection {
  id: string;
  label: string;
  group: string;
}

const SELF_HOST_SECTIONS: NavSection[] = [
  { id: 'quickstart', label: 'Quick Start & Docker', group: 'Deploy Yodel Base' },
  { id: 'auth-rbac', label: 'Auth Modes & RBAC', group: 'Deploy Yodel Base' },
  { id: 'stt-rf', label: 'Fast STT & RF Gateway', group: 'Deploy Yodel Base' },
  { id: 'building-bots', label: 'Building Crew Bots', group: 'Bots & Automation' },
  { id: 'self-extending-bots', label: 'Self-Extending Ergo Bots', group: 'Bots & Automation' },
  { id: 'taxi-dispatch', label: 'Example: Taxi Dispatch', group: 'Walkthrough' },
];

function CopyBlock({
  title,
  code,
  accent = 'cyan',
}: {
  title: string;
  code: string;
  accent?: 'cyan' | 'live' | 'beacon';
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

  const textCls =
    accent === 'live'
      ? 'text-[var(--yodel-live)]'
      : accent === 'beacon'
        ? 'text-[var(--yodel-beacon)]'
        : 'text-[var(--yodel-repaired)]';

  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]">
      <div className="flex items-center justify-between border-b border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-3.5 py-2">
        <span className="font-mono text-[11px] font-bold text-[var(--yodel-text-secondary)]">
          {title}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="cursor-pointer font-mono text-[10px] font-black text-[var(--yodel-repaired)] hover:underline"
        >
          {copied ? 'COPIED ✓' : 'COPY'}
        </button>
      </div>
      <pre className={`overflow-x-auto p-3.5 font-mono text-xs leading-relaxed ${textCls}`}>
        {code}
      </pre>
    </div>
  );
}

const TAXI_EXCHANGES = [
  {
    id: 'driver-clear',
    label: 'Driver Check-In',
    actor: 'UNIT 14 · DRIVER (DM → @dispatch)',
    voice: '"Unit 14 clear at Union Station, ready for next fare."',
    toolCall: 'mark_driver_status(handle="unit_14", status="AVAILABLE", lat=47.5984, lon=-122.3299)',
    reply:
      '✓ Unit 14 marked AVAILABLE near Union Station · #2 in Downtown queue. Waiting for next pickup.',
    badge: 'PRIVATE DM',
  },
  {
    id: 'assign-fare',
    label: 'Voice Dispatch',
    actor: 'DISPATCHER (VOICE → @dispatch)',
    voice: '"Send nearest cab to 410 Pine St for a 4-passenger airport run."',
    toolCall:
      'assign_nearest_cab(pickup="410 Pine St", dest="Airport", passengers=4, drop_pin=True)',
    reply:
      '🚕 Assigned Unit 14 (0.4 mi, 3 min ETA) → 410 Pine St → Airport (4 pax). Pickup Rally Pin dropped & DM sent to @unit_14.',
    badge: 'GPS + RALLY PIN',
  },
  {
    id: 'ergo-pr',
    label: 'Self-Built Tool PR',
    actor: 'FLEET ADMIN (DM → @ergo)',
    voice:
      '"Add a tool to @dispatch that checks airport terminal wait times and alerts #AIRPORT if queues exceed 20 minutes."',
    toolCall:
      'ergo.create_tool_pr(bot="dispatch", tool="airport_queue_alert", run_tests=True)',
    reply:
      '🔀 Opened PR #42: feat(dispatch): add airport_queue_alert tool + unit tests (3/3 passing). Review & merge to enable on radio.',
    badge: 'AUTO PR · CI',
  },
] as const;

export function SelfHostPage() {
  const [activeId, setActiveId] = useState<string>('quickstart');
  const [activeExchange, setActiveExchange] = useState<string>(TAXI_EXCHANGES[0].id);

  const groups = Array.from(new Set(SELF_HOST_SECTIONS.map((s) => s.group)));
  const currentExchange =
    TAXI_EXCHANGES.find((e) => e.id === activeExchange) ?? TAXI_EXCHANGES[0];

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <header className="border-b border-[var(--yodel-border)] pb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              Self-Hosting &amp; Bots · yodel-base
            </div>
            <h1 className="mt-1.5 text-3xl font-black tracking-tight md:text-4xl">
              Self-Host Yodel &amp; Build Voice Bots
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Run your own sovereign <code className={CODE_CLS}>yodel-base</code> crew server with
              Django + Uvicorn, plug in <code className={CODE_CLS}>django-ergo</code> bots that can
              author PRs to extend their own toolsets, and wire up voice-driven workflows like a
              fleet taxi dispatcher.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/docs"
              className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-3.5 py-2 text-xs font-extrabold text-[var(--yodel-text)] hover:border-[var(--yodel-repaired)]"
            >
              ← ALL DOCS
            </Link>
            <a
              href="https://github.com/yodel-chat/yodel-core/tree/main/server"
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-[var(--yodel-beacon)] px-3.5 py-2 text-xs font-black text-white hover:opacity-90"
            >
              VIEW SERVER/ ON GITHUB ↗
            </a>
          </div>
        </div>

        {/* Mobile Section Jump Strip */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1 lg:hidden">
          {SELF_HOST_SECTIONS.map((s) => (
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

      {/* Main Two-Column Layout */}
      <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Sticky Left TOC */}
        <aside className="hidden lg:block">
          <nav className="sticky top-24 space-y-5">
            {groups.map((group) => (
              <div key={group}>
                <div className="mb-2 font-mono text-[10px] font-black tracking-widest text-[var(--yodel-text-secondary)]/70 uppercase">
                  {group}
                </div>
                <ul className="space-y-1 border-l border-[var(--yodel-border)] pl-3">
                  {SELF_HOST_SECTIONS.filter((s) => s.group === group).map((s) => (
                    <li key={s.id}>
                      <a
                        href={`#${s.id}`}
                        onClick={() => setActiveId(s.id)}
                        className={`block rounded-md px-2 py-1 text-xs font-semibold transition ${
                          activeId === s.id
                            ? 'bg-[var(--yodel-beacon)]/12 font-bold text-[var(--yodel-beacon)]'
                            : 'text-[var(--yodel-text-secondary)] hover:text-[var(--yodel-text)]'
                        }`}
                      >
                        {s.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        {/* Right Documentation Content */}
        <article className="min-w-0 space-y-12">
          {/* 1. QUICK START */}
          <section id="quickstart" className="scroll-mt-24 space-y-4">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
              01 · Quick Start
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Deploy Yodel Base in 3 Minutes
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              <code className={CODE_CLS}>yodel-base</code> is a single-container Django 5 + Uvicorn
              ASGI server that provides the native <code className={CODE_CLS}>wss://</code> Wire
              v2/v3 voice broker, persistent online-crew message &amp; audio archive, browser
              Walkie-Talkie Console, RBAC, and the <code className={CODE_CLS}>django-ergo</code> bot
              runtime. SQLite works out of the box; set <code className={CODE_CLS}>DATABASE_URL</code>{' '}
              for PostgreSQL in production.
            </p>

            <CopyBlock
              title="terminal · docker compose quickstart"
              accent="live"
              code={`git clone https://github.com/yodel-chat/yodel-core.git
cd yodel-core/server

cp .env.example .env
cp yodel-base.example.toml yodel-base.toml
chmod 600 .env

# Local HTTP on http://localhost:8787
docker compose up -d --build

# Or expose over HTTPS/WSS with Cloudflare Tunnel (set CLOUDFLARE_TUNNEL_TOKEN in .env)
docker compose --profile tunnel up -d --build`}
            />

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4">
                <div className="font-mono text-[11px] font-black text-[var(--yodel-beacon)]">
                  1. SIGN IN &amp; PAIR
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  Open <code className={CODE_CLS}>/login/</code> with your admin account or scan the
                  QR code to pair a phone directly.
                </p>
              </div>
              <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4">
                <div className="font-mono text-[11px] font-black text-[var(--yodel-live)]">
                  2. ENROLL PHONES
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  Click <strong>Join QR</strong> in the console navbar to mint a crew invite or
                  single-use <code className={CODE_CLS}>yodel://enroll/v2</code> device token.
                </p>
              </div>
              <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4">
                <div className="font-mono text-[11px] font-black text-[var(--yodel-repaired)]">
                  3. TALK &amp; ARCHIVE
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  Mobile apps, browser consoles, and RF-bridged pucks share one encrypted stream
                  with replayable voice clips and auto-STT captions.
                </p>
              </div>
            </div>
          </section>

          {/* 2. AUTH MODES & RBAC */}
          <section id="auth-rbac" className="scroll-mt-24 space-y-4">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
              02 · Auth v2 &amp; RBAC
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Sovereign Auth Modes — Zero Cloud Required
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Every Yodel Base node owns its own Django database and chooses an{' '}
              <code className={CODE_CLS}>auth_mode</code> in{' '}
              <code className={CODE_CLS}>yodel-base.toml</code>. Organizations like taxi fleets,
              county radio networks, or air-gapped field ops run{' '}
              <code className={CODE_CLS}>LOCAL_ACCOUNTS</code> with zero external identity
              dependencies.
            </p>

            <div className="overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)]">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="border-b border-[var(--yodel-border)] bg-[var(--yodel-panel)] font-mono text-[10px] uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Mode</th>
                    <th className="px-4 py-2.5">Best For</th>
                    <th className="px-4 py-2.5">Mobile /ws Auth</th>
                    <th className="px-4 py-2.5">Cloud Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--yodel-border)]">
                  <tr>
                    <td className="px-4 py-3 font-mono font-bold text-[var(--yodel-live)]">
                      OPEN_KEYPAIR
                    </td>
                    <td className="px-4 py-3 text-[var(--yodel-text-secondary)]">
                      Home servers, friend crews, field demos
                    </td>
                    <td className="px-4 py-3 text-[var(--yodel-text-secondary)]">
                      Zero-knowledge crew key holder
                    </td>
                    <td className="px-4 py-3 font-mono">None</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-mono font-bold text-[var(--yodel-beacon)]">
                      LOCAL_ACCOUNTS
                    </td>
                    <td className="px-4 py-3 text-[var(--yodel-text-secondary)]">
                      Taxi dispatch, commercial fleets, air-gapped field teams
                    </td>
                    <td className="px-4 py-3 text-[var(--yodel-text-secondary)]">
                      Strict Django-bound Ed25519 Bearer token (instant revoke)
                    </td>
                    <td className="px-4 py-3 font-mono text-[var(--yodel-live)]">Zero Cloud</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-mono font-bold text-[var(--yodel-repaired)]">
                      CLOUD_FEDERATED
                    </td>
                    <td className="px-4 py-3 text-[var(--yodel-text-secondary)]">
                      Teams using global <code className={CODE_CLS}>@handle</code> Yodel Cloud
                      identities
                    </td>
                    <td className="px-4 py-3 text-[var(--yodel-text-secondary)]">
                      Verified federated JWT or local enrolled token
                    </td>
                    <td className="px-4 py-3 font-mono">JWKS</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p className="text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
              Online crews enforce server-side RBAC: owners can restrict who joins a channel, add
              members directly, issue short-lived broadcast <code className={CODE_CLS}>TxGrant</code>{' '}
              leases (e.g. dispatch-only announcements on <code className={CODE_CLS}>#DISPATCH</code>
              ), and handle offline netsplits gracefully by flagging late-synced messages as
              detached.
            </p>
          </section>

          {/* 3. FAST STT & RF GATEWAY */}
          <section id="stt-rf" className="scroll-mt-24 space-y-4">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
              03 · Server STT &amp; RF Bridge
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Fast Server Transcription &amp; Optional LoRa Gateway
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4">
                <div className="font-mono text-[11px] font-black text-[var(--yodel-repaired)]">
                  FAST SERVER STT (OPTIONAL)
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  On-device Whisper works offline everywhere, but self-hosted servers can optionally
                  provide sub-second transcription for online crews and voice bots by setting{' '}
                  <code className={CODE_CLS}>OPENAI_API_KEY</code> (defaults to{' '}
                  <code className={CODE_CLS}>gpt-4o-mini-transcribe</code>) or running local{' '}
                  <code className={CODE_CLS}>faster-whisper</code>.
                </p>
              </div>
              <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4">
                <div className="font-mono text-[11px] font-black text-[var(--yodel-beacon)]">
                  USB-CDC T1000-E RF-IP GATEWAY
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  Plug a flashed SenseCAP T1000-E into your server host and set{' '}
                  <code className={CODE_CLS}>YODEL_SERIAL_PORT=/dev/ttyACM0</code> to bridge 915 MHz
                  LoRa field radios directly into your IP channels and voice bots — even when field
                  units have zero cellular signal.
                </p>
              </div>
            </div>
          </section>

          {/* 4. BUILDING CREW BOTS */}
          <section id="building-bots" className="scroll-mt-24 space-y-4">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              04 · Building Bots (django-ergo)
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Folder-Based Crew &amp; DM Bots
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Yodel Base includes a <code className={CODE_CLS}>django-ergo</code>-compatible bot
              runtime under <code className={CODE_CLS}>server/bots/&lt;name&gt;/</code>. Bots are{' '}
              <strong>DM-first by default</strong> (<code className={CODE_CLS}>DM_ONLY</code>) so
              personal voice queries don&apos;t clog shared radio channels, and every tool call is
              gated by Django crew membership RBAC before it can read transcripts, GPS beacons, or
              drop Rally Pins.
            </p>

            <div className="grid gap-4 md:grid-cols-2">
              <CopyBlock
                title="server/bots/<name>/ folder layout"
                accent="cyan"
                code={`server/bots/
├── scout/              # Built-in weather, bearings, catch-up
│   ├── bot.yaml
│   ├── agents.md
│   └── tools/yodel_tools.py
├── ergo/               # Built-in Ergonaut bridge & tool builder
│   ├── bot.yaml
│   ├── agents.md
│   └── tools/ergonaut_bridge.py
└── dispatch/           # Your custom bot!
    ├── bot.yaml        # Name, permissions, tool list
    ├── agents.md       # System prompt & radio brevity rules
    └── tools/dispatch_tools.py`}
              />
              <CopyBlock
                title="server/bots/scout/bot.yaml (reference)"
                accent="live"
                code={`name: scout
description: DM-first voice mesh assistant for catch-up, bearings, weather, and rally pins.
icon: "🧭"
color: cyan
instructions: agents.md
timezone: America/Los_Angeles
max_turns: 8
tools:
  - tools/yodel_tools.py
toolkits:
  - yodel_django.bots_runtime:make_yodel_toolkit
permissions:
  yodel_default_trigger: DM_ONLY
  yodel_default_reply: CAPTION_ONLY
  yodel_default_can_drop_pins: true
  yodel_default_can_tx_channel: false`}
              />
            </div>

            <p className="text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
              Bind any bot to a crew via <code className={CODE_CLS}>yodel-base.toml</code> or{' '}
              <code className={CODE_CLS}>POST /api/crews/&lt;slug&gt;/bots</code>. Once bound, crew
              members can message <code className={CODE_CLS}>@scout</code>,{' '}
              <code className={CODE_CLS}>@ergo</code>, or your custom{' '}
              <code className={CODE_CLS}>@dispatch</code> directly in the <strong>✉ DMs</strong> tab
              or by voice on mobile.
            </p>
          </section>

          {/* 5. SELF-EXTENDING ERGO BOTS (VOICE-TO-PR) */}
          <section id="self-extending-bots" className="scroll-mt-24 space-y-4">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
              05 · Self-Extending Ergo Bots
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Tell Your Ergo Bots to Build Their Own Tools — via PR
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Instead of hand-coding every integration yourself, server admins can connect{' '}
              <code className={CODE_CLS}>@ergo</code> to their git repository and simply ask the bot
              (by voice or DM) to build itself a new tool. The bot writes the Python tool, updates{' '}
              <code className={CODE_CLS}>bot.yaml</code> and{' '}
              <code className={CODE_CLS}>agents.md</code>, runs the Django test suite, and opens a{' '}
              <strong>GitHub Pull Request</strong> for human review — never silently mutating
              production code.
            </p>

            {/* 4-Step Visual Pipeline */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  step: 'STEP 01',
                  title: 'Admin Voice / DM Request',
                  accent: 'text-[var(--yodel-beacon)]',
                  body: 'Admin tells @ergo what capability is missing (e.g., query a dispatch DB, check a webhook, or alert a channel).',
                },
                {
                  step: 'STEP 02',
                  title: 'Scaffold Tool & Tests',
                  accent: 'text-[var(--yodel-repaired)]',
                  body: '@ergo writes tools/<name>.py, registers it in bot.yaml, enforces crew RBAC, and runs manage.py test.',
                },
                {
                  step: 'STEP 03',
                  title: 'Open Reviewed PR',
                  accent: 'text-[var(--yodel-live)]',
                  body: 'Bot pushes a feature branch and opens a PR with exact diffs, test output, and permission scopes.',
                },
                {
                  step: 'STEP 04',
                  title: 'Merge → Live on Radio',
                  accent: 'text-[var(--yodel-beacon)]',
                  body: 'Admin reviews & merges. CI / GitOps deploys the new container and the voice tool goes live immediately.',
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-4"
                >
                  <div className={`font-mono text-[10px] font-black tracking-wider ${card.accent}`}>
                    {card.step}
                  </div>
                  <div className="mt-1 text-sm font-black">{card.title}</div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                    {card.body}
                  </p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-[var(--yodel-live)]/30 bg-[var(--yodel-live)]/5 p-4 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
              <strong className="text-[var(--yodel-live)]">Security Guardrail:</strong> Only users
              with server admin / crew owner permissions can trigger tool-creation workflows, and
              every generated tool still runs inside Yodel&apos;s RBAC boundary (
              <code className={CODE_CLS}>yodel_default_can_tx_channel</code>,{' '}
              <code className={CODE_CLS}>yodel_default_can_drop_pins</code>, and per-crew
              membership checks) — so a PR reviewer can audit permissions in seconds before merging.
            </div>
          </section>

          {/* 6. END-TO-END EXAMPLE: TAXI DISPATCHER */}
          <section id="taxi-dispatch" className="scroll-mt-24 space-y-5">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              06 · End-to-End Walkthrough
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Example: Voice-Controlled Taxi Dispatcher Service
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Here&apos;s how to stand up a private, air-gapped taxi dispatch network where drivers
              use hands-free PTT on the road, dispatchers assign fares by voice, and fleet admins
              let <code className={CODE_CLS}>@ergo</code> submit PRs to add new dispatch tools as
              operations grow.
            </p>

            {/* Step 1: TOML */}
            <div className="space-y-2">
              <h3 className="text-base font-extrabold">
                Step 1 · Configure a Sovereign Fleet Server (<code className={CODE_CLS}>yodel-base.toml</code>)
              </h3>
              <CopyBlock
                title="server/yodel-base.toml · Metro Cab Dispatch"
                accent="cyan"
                code={`[server]
name = "Metro Cab Dispatch"
owner_username = "dispatch_admin"
auth_mode = "LOCAL_ACCOUNTS"   # Zero cloud dependency; QR-enroll drivers locally
require_browser_auth = true
allow_registration = false
allow_public_crews = false
stt_model = "small.en"         # Or set OPENAI_API_KEY for sub-second API STT

[[crews]]
slug = "metro-fleet"
name = "Metro Cab Fleet"
owner_username = "dispatch_admin"
passphrase = "replace-with-strong-fleet-secret"
is_public = false
rooms = [
  { id = 101, name = "#DISPATCH" },     # Restricted TX (dispatchers + @dispatch)
  { id = 102, name = "#DRIVERS" },      # Open driver chatter
  { id = 103, name = "#AIRPORT" },      # Terminal queue & surge updates
  { id = 104, name = "#MAINTENANCE" },  # Garage & tow requests
]`}
              />
            </div>

            {/* Step 2: Bot YAML + Python Tool */}
            <div className="space-y-3">
              <h3 className="text-base font-extrabold">
                Step 2 · Define the <code className={CODE_CLS}>@dispatch</code> Bot &amp; Voice Tools
              </h3>
              <div className="space-y-4">
                <CopyBlock
                  title="server/bots/dispatch/bot.yaml"
                  accent="live"
                  code={`name: dispatch
description: Voice-first taxi dispatcher — tracks driver GPS, assigns fares, and drops pickup Rally Pins.
icon: "🚕"
color: orange
instructions: agents.md
timezone: America/Los_Angeles
max_turns: 6
tools:
  - tools/dispatch_tools.py
toolkits:
  - yodel_django.bots_runtime:make_yodel_toolkit
permissions:
  yodel_default_trigger: DM_ONLY
  yodel_default_reply: CAPTION_ONLY
  yodel_default_can_drop_pins: true
  yodel_default_can_tx_channel: true`}
                />
                <CopyBlock
                  title="server/bots/dispatch/tools/dispatch_tools.py"
                  accent="cyan"
                  code={`from yodel_django.models import CrewMessageRecord, DirectMessage

def assign_nearest_cab(ctx, pickup: str, dest: str, passengers: int = 1):
    """Find closest available driver from recent Yodel GPS beacons & DM them."""
    beacons = (
        CrewMessageRecord.objects
        .filter(crew=ctx.crew, lat__isnull=False, lon__isnull=False)
        .order_by("-sent_at_ms")[:50]
    )
    nearest = pick_closest_available(beacons, pickup)
    if not nearest:
        return "No available cabs within 10 mi. Broadcast to #DRIVERS?"

    # Drop a pickup Rally Pin on the crew map & DM the assigned driver
    ctx.drop_rally_pin(label=f"🚕 {pickup} ({passengers} pax)", query=pickup)
    DirectMessage.objects.create(
        sender_handle="dispatch",
        recipient_handle=nearest.handle,
        body=f"ASSIGNED: {pickup} → {dest} ({passengers} pax). Say 'accept' or 'pass'.",
    )
    return f"Assigned @{nearest.handle} ({nearest.eta_min} min ETA) to {pickup}."`}
                />
              </div>
            </div>

            {/* Step 3: Interactive Voice Command Transcripts */}
            <div className="space-y-3">
              <h3 className="text-base font-extrabold">
                Step 3 · Operate &amp; Extend by Voice
              </h3>
              <div className="overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--yodel-border)] bg-[var(--yodel-panel)]/70 px-4 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {TAXI_EXCHANGES.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => setActiveExchange(ex.id)}
                        className={`cursor-pointer rounded-lg px-3 py-1 font-mono text-[11px] font-extrabold transition ${
                          activeExchange === ex.id
                            ? 'bg-[var(--yodel-beacon)] text-white'
                            : 'border border-[var(--yodel-border)] bg-[var(--yodel-surface)] text-[var(--yodel-text-secondary)] hover:text-[var(--yodel-text)]'
                        }`}
                      >
                        {ex.label}
                      </button>
                    ))}
                  </div>
                  <span className="rounded-full border border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10 px-2.5 py-0.5 font-mono text-[10px] font-black text-[var(--yodel-live)]">
                    {currentExchange.badge}
                  </span>
                </div>

                <div className="space-y-3 p-5">
                  <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]/80 p-3.5">
                    <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-beacon)]">
                      🎙 {currentExchange.actor}
                    </div>
                    <div className="mt-1 text-sm font-semibold text-[var(--yodel-text)]">
                      {currentExchange.voice}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--yodel-repaired)]/30 bg-[var(--yodel-repaired)]/5 px-3.5 py-2 font-mono text-[11px] text-[var(--yodel-repaired)]">
                    ⚙ {currentExchange.toolCall}
                  </div>

                  <div className="rounded-xl border border-[var(--yodel-live)]/35 bg-[var(--yodel-live)]/8 p-3.5">
                    <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-live)]">
                      🤖 BOT REPLY (CAPTION + OPTIONAL TTS)
                    </div>
                    <div className="mt-1 text-sm font-medium text-[var(--yodel-text)]">
                      {currentExchange.reply}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </article>
      </div>
    </div>
  );
}
