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

const SELF_HOST_SECTIONS: NavSection[] = [
  { id: 'quickstart', label: 'Quick Start & Docker', group: 'Deploy Yodel Base' },
  { id: 'auth-rbac', label: 'Auth Modes & RBAC', group: 'Deploy Yodel Base' },
  { id: 'stt-rf', label: 'Fast STT & RF Gateway', group: 'Deploy Yodel Base' },
  { id: 'next-bots', label: 'Next: Voice Bots', group: 'Extend' },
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
          className="cursor-pointer font-mono text-[10px] font-black text-[var(--yodel-repaired)] hover:underline"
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

export function SelfHostPage() {
  const [activeId, setActiveId] = useState<string>('quickstart');
  const groups = Array.from(new Set(SELF_HOST_SECTIONS.map((s) => s.group)));

  return (
    <div className="space-y-8">
      <DocsSubNav />

      {/* Page Header */}
      <header className="border-b border-[var(--yodel-border)] pb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              Self-Hosting Guide · yodel-base
            </div>
            <h1 className="mt-1.5 text-3xl font-black tracking-tight md:text-4xl">
              Self-Host Yodel Base
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Run your own sovereign <code className={CODE_CLS}>yodel-base</code> crew server with
              Django + Uvicorn, zero-cloud local accounts, per-channel RBAC, optional fast server
              STT, and a USB-CDC LoRa RF-IP gateway.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/bots"
              className="rounded-lg border border-[var(--yodel-live)]/50 bg-[var(--yodel-live)]/10 px-3.5 py-2 text-xs font-extrabold text-[var(--yodel-live)] hover:bg-[var(--yodel-live)]/20"
            >
              BUILD VOICE BOTS →
            </Link>
            <a
              href="https://github.com/yodel-chat/yodel-core/tree/main/server"
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-[var(--yodel-beacon)] px-3.5 py-2 text-xs font-black text-white hover:opacity-90"
            >
              SERVER/ ON GITHUB ↗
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
              ASGI server providing the native <code className={CODE_CLS}>wss://</code> Wire v2/v3
              voice broker, persistent online-crew message &amp; audio archive, browser
              Walkie-Talkie Console, RBAC, and the built-in voice bot runtime. SQLite works out of
              the box; set <code className={CODE_CLS}>DATABASE_URL</code> for PostgreSQL in
              production.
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

            <CopyBlock
              title="server/yodel-base.toml · sovereign server example"
              accent="cyan"
              code={`[server]
name = "My Yodel Base"
owner_username = "admin"
auth_mode = "LOCAL_ACCOUNTS"   # OPEN_KEYPAIR | LOCAL_ACCOUNTS | CLOUD_FEDERATED
require_browser_auth = true
allow_registration = false
allow_public_crews = false
stt_model = "small.en"

[[crews]]
slug = "ops"
name = "Field Ops Crew"
owner_username = "admin"
passphrase = "replace-with-strong-passphrase"
is_public = false
rooms = [
  { id = 101, name = "#MAIN" },
  { id = 102, name = "#SQUAD" },
  { id = 103, name = "#CAMP" },
  { id = 104, name = "#LONG-RANGE" },
]`}
            />

            <p className="text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
              Online crews enforce server-side RBAC: owners can restrict who joins a channel, add
              members directly, issue short-lived broadcast <code className={CODE_CLS}>TxGrant</code>{' '}
              leases, and handle offline netsplits gracefully by flagging late-synced messages as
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

          {/* 4. NEXT: VOICE BOTS */}
          <section
            id="next-bots"
            className="scroll-mt-24 rounded-2xl border border-[var(--yodel-live)]/35 bg-[var(--yodel-surface)] p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-xl space-y-1.5">
                <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
                  Next Step · Automation
                </div>
                <h2 className="text-xl font-black tracking-tight">
                  Add Custom Voice Bots &amp; Self-Extending Tools
                </h2>
                <p className="text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
                  Once your server is running, add folder-based crew bots, let the{' '}
                  <strong>system-administration bot</strong> build new tools via GitHub PRs, or
                  follow the end-to-end voice-controlled taxi dispatcher walkthrough.
                </p>
              </div>
              <Link
                to="/bots"
                className="rounded-xl bg-[var(--yodel-beacon)] px-4 py-2.5 text-xs font-black text-white hover:opacity-90"
              >
                OPEN VOICE BOTS GUIDE →
              </Link>
            </div>
          </section>
        </article>
      </div>
    </div>
  );
}
