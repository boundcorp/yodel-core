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

const BOT_SECTIONS: NavSection[] = [
  { id: 'building-bots', label: 'Folder-Based Bots', group: 'Bot Architecture' },
  { id: 'sysadmin-bot', label: 'System-Admin Bot (PRs)', group: 'Bot Architecture' },
  { id: 'snowboard-buddy', label: '1 · Snowboard Buddy Bot', group: 'Walkthroughs' },
  { id: 'security-patrol', label: '2 · Security Patrol Bot', group: 'Walkthroughs' },
  { id: 'taxi-dispatch', label: '3 · Advanced Taxi Dispatch', group: 'Walkthroughs' },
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

const SNOWBOARD_EXCHANGES = [
  {
    id: 'run-merge',
    label: 'Run Intersections',
    actor: 'RIDER (DM → @scout)',
    voice: '"Where does Around the World meet up with Northwest Express?"',
    toolCall: 'mountain_kb.query("Around the World", "Northwest Express")',
    reply:
      'Around the World (Green) wraps from the top of Northwest Express & Lakeview Express and intersects Show-Off, Ponderosa, and Kit Carson Bowl before feeding back to Main Lodge / Northwest Express base.',
    badge: 'MOUNTAIN KB',
  },
  {
    id: 'lodge-check',
    label: 'Lodges & Live Web',
    actor: 'RIDER (DM → @scout)',
    voice: '"Is Timbers open late tonight and how windy is the summit?"',
    toolCall: 'web_search("Mt. Rose Ski Tahoe Open Late") + get_weather(39.3286, -119.8858)',
    reply:
      'Timbers Bar stays open until 6:00 PM on Open Late nights (Lakeview deck food/drinks until 5:00 PM). Summit conditions: 24°F, light snow, wind 18 mph SW (gusts 28 mph).',
    badge: 'LLM + WEB SEARCH',
  },
  {
    id: 'self-learn',
    label: 'Self-Learn Resort',
    actor: 'RIDER (DM → @scout)',
    voice: '"Learn about Palisades Tahoe lifts and lodges for tomorrow."',
    toolCall: 'web_search("Palisades Tahoe lifts lodges hours") → save_mountain_note("palisades_tahoe")',
    reply:
      'Saved Palisades Tahoe (KT-22, Funitel, Base-to-Base Gondola, Olympic House & Alpine Lodge hours) to durable mountain memory for tomorrow’s crew.',
    badge: 'SELF-LEARNING KB',
  },
] as const;

const SECURITY_EXCHANGES = [
  {
    id: 'sector-clear',
    label: 'Sector Check-In',
    actor: 'ALPHA-2 (VOICE → @watch)',
    voice: '"Alpha-2 checking in, Sector 4 West Loading Dock is clear."',
    toolCall: 'log_patrol_checkpoint(squad="ALPHA", officer="alpha_2", sector="S4-WEST-DOCK", status="CLEAR")',
    reply:
      '✓ Sector 4 West Loading Dock logged CLEAR at 22:14 (Alpha Squad: 4/5 checkpoints complete). Next scheduled sweep: Sector 5 Fuel Yard by 22:30.',
    badge: 'PATROL SCHEDULE',
  },
  {
    id: 'missed-checkin',
    label: 'Overdue Escalation',
    actor: 'SCHEDULER → #COMMAND',
    voice: '[Automated 15-min patrol timer expired for Bravo-1 at Sector 2 North Gate]',
    toolCall: 'escalate_overdue_checkpoint(squad="BRAVO", officer="bravo_1", last_gps=(39.5312, -119.8140))',
    reply:
      '⚠️ OVERDUE CHECK-IN: @bravo_1 missed Sector 2 North Gate (due 22:15). Last GPS beacon 6m ago near Gate B. Pinging @bravo_1 via DM and alerting #COMMAND.',
    badge: 'WELFARE TIMER',
  },
  {
    id: 'incident-pin',
    label: 'Incident + Shift Handoff',
    actor: 'BRAVO-3 (VOICE → @watch)',
    voice: '"Drop an incident pin here: propped fire door on Bay 7, secured and locked."',
    toolCall: 'create_incident_report(sector="BAY-7", severity="MEDIUM", drop_pin=True)',
    reply:
      '📍 Incident #108 logged & Rally Pin dropped at Bay 7. Added to 06:00 shift-handoff digest for incoming Day Squad.',
    badge: 'INCIDENT + PIN',
  },
] as const;

const TAXI_EXCHANGES = [
  {
    id: 'driver-clear',
    label: 'Zone Check-In',
    actor: 'UNIT 14 · DRIVER (DM → @dispatch)',
    voice: '"Unit 14 clear at Union Station, ready for next fare."',
    toolCall: 'set_driver_state(handle="unit_14", state="AVAILABLE", zone="DOWNTOWN", gps=(47.5984, -122.3299))',
    reply:
      '✓ Unit 14 AVAILABLE in DOWNTOWN queue (#2 of 6). Airport queue currently 18 min wait (4 open requests).',
    badge: 'QUEUE STATE',
  },
  {
    id: 'assign-fare',
    label: 'GPS ETA Dispatch',
    actor: 'DISPATCHER (VOICE → @dispatch)',
    voice: '"Send nearest cab to 410 Pine St for a 4-passenger airport run, VIP account."',
    toolCall:
      'assign_best_cab(pickup="410 Pine St", dest="Airport", pax=4, vip=True, notify_webhook=True)',
    reply:
      '🚕 Assigned Unit 14 (0.4 mi · 3 min ETA) → 410 Pine St → Airport (4 pax). Pickup Rally Pin dropped, driver DM sent, and customer SMS ETA dispatched.',
    badge: 'GPS + WEBHOOK',
  },
  {
    id: 'sysadmin-pr',
    label: 'System-Admin PR',
    actor: 'FLEET ADMIN (DM → @sysadmin)',
    voice:
      '"Add a tool to @dispatch that monitors airport terminal queue length every 10 minutes and broadcasts a TxGrant alert to #AIRPORT if wait exceeds 20 minutes."',
    toolCall:
      'sysadmin.create_tool_pr(bot="dispatch", tool="airport_surge_alert", run_tests=True)',
    reply:
      '🔀 Opened PR #42: feat(dispatch): add airport_surge_alert tool + unit tests (4/4 passing). Review & merge to enable on radio.',
    badge: 'AUTO PR · CI',
  },
] as const;

export function BotsPage() {
  const [activeId, setActiveId] = useState<string>('building-bots');
  const [activeSnow, setActiveSnow] = useState<string>(SNOWBOARD_EXCHANGES[0].id);
  const [activeSec, setActiveSec] = useState<string>(SECURITY_EXCHANGES[0].id);
  const [activeTaxi, setActiveTaxi] = useState<string>(TAXI_EXCHANGES[0].id);

  const groups = Array.from(new Set(BOT_SECTIONS.map((s) => s.group)));
  const currentSnow = SNOWBOARD_EXCHANGES.find((e) => e.id === activeSnow) ?? SNOWBOARD_EXCHANGES[0];
  const currentSec = SECURITY_EXCHANGES.find((e) => e.id === activeSec) ?? SECURITY_EXCHANGES[0];
  const currentTaxi = TAXI_EXCHANGES.find((e) => e.id === activeTaxi) ?? TAXI_EXCHANGES[0];

  return (
    <div className="space-y-8">
      <DocsSubNav />

      {/* Page Header */}
      <header className="border-b border-[var(--yodel-border)] pb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
              Voice Bots &amp; Automation · yodel-base
            </div>
            <h1 className="mt-1.5 text-3xl font-black tracking-tight md:text-4xl">
              Building Voice Bots for Yodel
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Turn real-world radio workflows into voice-driven apps: build DM-first crew
              assistants with mountain knowledge bases, security patrol schedules, or full fleet
              dispatch — and let your <strong>system-administration bot</strong> open PRs to extend
              its own tools.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/self-host"
              className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-3.5 py-2 text-xs font-extrabold text-[var(--yodel-text)] hover:border-[var(--yodel-repaired)]"
            >
              ← SELF-HOST SERVER
            </Link>
            <a
              href="https://github.com/yodel-chat/yodel-core/tree/main/server/bots"
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-[var(--yodel-beacon)] px-3.5 py-2 text-xs font-black text-white hover:opacity-90"
            >
              SERVER/BOTS/ ON GITHUB ↗
            </a>
          </div>
        </div>

        {/* Mobile Section Jump Strip */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1 lg:hidden">
          {BOT_SECTIONS.map((s) => (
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
                  {BOT_SECTIONS.filter((s) => s.group === group).map((s) => (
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
        <article className="min-w-0 space-y-14">
          {/* 1. FOLDER-BASED BOTS */}
          <section id="building-bots" className="scroll-mt-24 space-y-4">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              01 · Bot Architecture
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Folder-Based Crew &amp; DM Bots
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Yodel Base ships with a modular folder-based bot runtime under{' '}
              <code className={CODE_CLS}>server/bots/&lt;name&gt;/</code>. Bots are{' '}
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
├── scout/              # Snowboard buddy + mountain KB + web search
│   ├── bot.yaml
│   ├── agents.md
│   ├── knowledge/      # Markdown mountain & trail KBs (e.g. mt_rose.md)
│   └── tools/yodel_tools.py
├── watch/              # Site & patrol security schedules + check-ins
│   ├── bot.yaml
│   └── tools/patrol_tools.py
├── dispatch/           # Advanced multi-zone taxi fleet dispatcher
│   ├── bot.yaml
│   └── tools/dispatch_tools.py
└── sysadmin/           # System-administration bot (opens tool PRs)
    └── bot.yaml`}
              />
              <CopyBlock
                title="server/bots/scout/bot.yaml (reference)"
                accent="live"
                code={`name: scout
description: DM-first mountain & crew assistant (trail KB, web search, weather, bearings, pins).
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
          </section>

          {/* 2. SYSTEM-ADMINISTRATION BOT (VOICE-TO-PR) */}
          <section id="sysadmin-bot" className="scroll-mt-24 space-y-4">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
              02 · System-Administration Bot
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Tell Your System-Administration Bot to Build New Tools — via PR
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Server admins can connect the <strong>system-administration bot</strong> (
              <code className={CODE_CLS}>@sysadmin</code>) to their git repository and ask it by
              voice or DM to build a new tool. It scaffolds the Python tool, updates{' '}
              <code className={CODE_CLS}>bot.yaml</code>, runs{' '}
              <code className={CODE_CLS}>manage.py test</code>, and opens a reviewed{' '}
              <strong>GitHub Pull Request</strong> — never mutating production unreviewed.
            </p>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  step: 'STEP 01',
                  title: 'Admin Voice / DM Request',
                  accent: 'text-[var(--yodel-beacon)]',
                  body: 'Admin tells @sysadmin what capability is missing (DB lookup, patrol timer, webhook, or alert).',
                },
                {
                  step: 'STEP 02',
                  title: 'Scaffold Tool & Tests',
                  accent: 'text-[var(--yodel-repaired)]',
                  body: 'Bot writes tools/<name>.py, registers it in bot.yaml, enforces crew RBAC, and runs tests.',
                },
                {
                  step: 'STEP 03',
                  title: 'Open Reviewed PR',
                  accent: 'text-[var(--yodel-live)]',
                  body: 'Bot pushes a feature branch and opens a PR with diffs, test output, and permission scopes.',
                },
                {
                  step: 'STEP 04',
                  title: 'Merge → Live on Radio',
                  accent: 'text-[var(--yodel-beacon)]',
                  body: 'Admin reviews & merges. CI / GitOps rolls out the new image and the voice tool goes live.',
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
          </section>

          {/* 3. EXAMPLE 1: SNOWBOARD BUDDY BOT */}
          <section id="snowboard-buddy" className="scroll-mt-24 space-y-5">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
              03 · Beginner Walkthrough · Outdoor &amp; Resorts
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Example 1: Snowboard Buddy Bot (<code className={CODE_CLS}>@scout</code>)
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Give your ski or snowboard crew a hands-free mountain guide that knows every chairlift,
              run intersection, lodge, and cafeteria on your home mountain — plus live web search for
              snow reports and durable self-learning memory whenever you visit a new resort.
            </p>

            <CopyBlock
              title="server/bots/scout/knowledge/mt_rose_ski_tahoe.md (excerpt)"
              accent="live"
              code={`# Mt. Rose Ski Tahoe — Mountain Knowledge Base
- Location: 39.3286, -119.8858 · Base 8,260 ft · Summit 9,700 ft
- Daily Lifts: 9:00 AM – 4:00 PM (Zephyr Express 8:30 AM passholder early open)
- Lodges: Main Lodge (Lodgepole Cafe, Higher Grounds, Timbers Bar), Winters Creek Lodge

## Runs & Trail Intersections (OSM Verified)
- Around the World [Green] · Lifts: Northwest Express, Lakeview Express · Meets: Show-Off, Ponderosa, Kit Carson Bowl
- Chuter [Black] · Lifts: Chuter · Meets: Ramsey's, El Cap, Slide Bowl connector`}
            />

            <div className="overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--yodel-border)] bg-[var(--yodel-panel)]/70 px-4 py-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {SNOWBOARD_EXCHANGES.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => setActiveSnow(ex.id)}
                      className={`cursor-pointer rounded-lg px-3 py-1 font-mono text-[11px] font-extrabold transition ${
                        activeSnow === ex.id
                          ? 'bg-[var(--yodel-beacon)] text-white'
                          : 'border border-[var(--yodel-border)] bg-[var(--yodel-surface)] text-[var(--yodel-text-secondary)] hover:text-[var(--yodel-text)]'
                      }`}
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
                <span className="rounded-full border border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/10 px-2.5 py-0.5 font-mono text-[10px] font-black text-[var(--yodel-repaired)]">
                  {currentSnow.badge}
                </span>
              </div>
              <div className="space-y-3 p-5">
                <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]/80 p-3.5">
                  <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-beacon)]">
                    🎙 {currentSnow.actor}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[var(--yodel-text)]">
                    {currentSnow.voice}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--yodel-repaired)]/30 bg-[var(--yodel-repaired)]/5 px-3.5 py-2 font-mono text-[11px] text-[var(--yodel-repaired)]">
                  ⚙ {currentSnow.toolCall}
                </div>
                <div className="rounded-xl border border-[var(--yodel-live)]/35 bg-[var(--yodel-live)]/8 p-3.5">
                  <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-live)]">
                    🧭 @SCOUT REPLY
                  </div>
                  <div className="mt-1 text-sm font-medium text-[var(--yodel-text)]">
                    {currentSnow.reply}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4. EXAMPLE 2: SITE & PATROL SECURITY BOT */}
          <section id="security-patrol" className="scroll-mt-24 space-y-5">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
              04 · Intermediate Walkthrough · Site &amp; Patrol Security
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Example 2: Multi-Squad Security &amp; Patrol Check-In Bot (<code className={CODE_CLS}>@watch</code>)
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              Warehouse, campus, and event security teams split into squads (
              <code className={CODE_CLS}>#ALPHA-PERIMETER</code>,{' '}
              <code className={CODE_CLS}>#BRAVO-DOCK</code>,{' '}
              <code className={CODE_CLS}>#COMMAND</code>) with scheduled sector sweeps. Instead of
              paper clipboards or manual dispatch logs, officers simply call out sector clears by
              voice — while <code className={CODE_CLS}>@watch</code> tracks compliance, escalates
              missed welfare check-ins, and compiles automatic shift-handoff digests.
            </p>

            <CopyBlock
              title="server/bots/watch/tools/patrol_tools.py"
              accent="cyan"
              code={`def log_patrol_checkpoint(ctx, squad: str, sector: str, status: str = "CLEAR", note: str = ""):
    """Record a voice sector check-in with timestamp + officer GPS and reset the welfare timer."""
    entry = PatrolLog.objects.create(
        crew=ctx.crew,
        squad=squad.upper(),
        officer_handle=ctx.actor_handle,
        sector=sector.upper(),
        status=status.upper(),
        lat=ctx.latest_lat,
        lon=ctx.latest_lon,
        note=note[:240],
    )
    remaining = PatrolSchedule.remaining_for_squad(ctx.crew, squad)
    return f"✓ {entry.sector} logged {entry.status}. Next due: {remaining[0] if remaining else 'Shift complete'}."`}
            />

            <div className="overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--yodel-border)] bg-[var(--yodel-panel)]/70 px-4 py-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {SECURITY_EXCHANGES.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => setActiveSec(ex.id)}
                      className={`cursor-pointer rounded-lg px-3 py-1 font-mono text-[11px] font-extrabold transition ${
                        activeSec === ex.id
                          ? 'bg-[var(--yodel-beacon)] text-white'
                          : 'border border-[var(--yodel-border)] bg-[var(--yodel-surface)] text-[var(--yodel-text-secondary)] hover:text-[var(--yodel-text)]'
                      }`}
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
                <span className="rounded-full border border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10 px-2.5 py-0.5 font-mono text-[10px] font-black text-[var(--yodel-live)]">
                  {currentSec.badge}
                </span>
              </div>
              <div className="space-y-3 p-5">
                <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]/80 p-3.5">
                  <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-beacon)]">
                    🎙 {currentSec.actor}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[var(--yodel-text)]">
                    {currentSec.voice}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--yodel-repaired)]/30 bg-[var(--yodel-repaired)]/5 px-3.5 py-2 font-mono text-[11px] text-[var(--yodel-repaired)]">
                  ⚙ {currentSec.toolCall}
                </div>
                <div className="rounded-xl border border-[var(--yodel-live)]/35 bg-[var(--yodel-live)]/8 p-3.5">
                  <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-live)]">
                    🛡️ @WATCH REPLY
                  </div>
                  <div className="mt-1 text-sm font-medium text-[var(--yodel-text)]">
                    {currentSec.reply}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 5. EXAMPLE 3: ADVANCED TAXI DISPATCHER */}
          <section id="taxi-dispatch" className="scroll-mt-24 space-y-5">
            <div className="font-mono text-[11px] font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
              05 · Advanced Walkthrough · Sovereign Commercial Fleet
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Example 3: Comprehensive Voice-Controlled Taxi Dispatcher (
              <code className={CODE_CLS}>@dispatch</code>)
            </h2>
            <p className="text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
              A full-stack, air-gapped (<code className={CODE_CLS}>LOCAL_ACCOUNTS</code>) fleet
              dispatch architecture combining multi-zone driver queues (Downtown / Airport /
              Midtown), live Yodel GPS ETA matching, fare state machines (
              <code className={CODE_CLS}>ASSIGNED → EN_ROUTE → ONBOARD → CLEAR</code>), customer
              SMS/webhook alerts, RBAC <code className={CODE_CLS}>TxGrant</code> dispatch-only
              announcements on <code className={CODE_CLS}>#DISPATCH</code>, and{' '}
              <code className={CODE_CLS}>@sysadmin</code> self-extending PRs.
            </p>

            <div className="space-y-4">
              <CopyBlock
                title="server/yodel-base.toml · Metro Cab Dispatch (LOCAL_ACCOUNTS + RBAC)"
                accent="cyan"
                code={`[server]
name = "Metro Cab Dispatch"
owner_username = "dispatch_admin"
auth_mode = "LOCAL_ACCOUNTS"   # Zero cloud dependency; QR-enroll drivers locally
require_browser_auth = true
allow_registration = false
allow_public_crews = false
stt_model = "small.en"         # Set OPENAI_API_KEY for sub-second server STT

[[crews]]
slug = "metro-fleet"
name = "Metro Cab Fleet"
owner_username = "dispatch_admin"
passphrase = "replace-with-strong-fleet-secret"
is_public = false
rooms = [
  { id = 101, name = "#DISPATCH" },     # Restricted TX (dispatchers + @dispatch TxGrant)
  { id = 102, name = "#DRIVERS" },      # Open driver chatter
  { id = 103, name = "#AIRPORT" },      # Terminal queue & surge updates
  { id = 104, name = "#MAINTENANCE" },  # Garage & tow requests
]`}
              />

              <CopyBlock
                title="server/bots/dispatch/tools/dispatch_tools.py · Queue, GPS ETA & Fare State Machine"
                accent="live"
                code={`from yodel_django.models import CrewMessageRecord, DirectMessage

def set_driver_state(ctx, state: str, zone: str = "DOWNTOWN"):
    """Driver voice check-in: AVAILABLE | EN_ROUTE | ONBOARD | BREAK."""
    drv, _ = DriverState.objects.update_or_create(
        crew=ctx.crew,
        handle=ctx.actor_handle,
        defaults={
            "state": state.upper(),
            "zone": zone.upper(),
            "lat": ctx.latest_lat,
            "lon": ctx.latest_lon,
        },
    )
    pos = DriverState.queue_position(ctx.crew, drv.zone, drv.handle)
    return f"✓ @{drv.handle} {drv.state} in {drv.zone} (#{pos} in queue)."

def assign_best_cab(ctx, pickup: str, dest: str, pax: int = 1, vip: bool = False):
    """Match closest AVAILABLE driver from live Yodel GPS beacons, drop pin, DM driver & trigger SMS."""
    if not ctx.actor_is_dispatcher():
        return "Permission denied: dispatcher role required to assign fares."
    candidates = DriverState.available_with_recent_gps(ctx.crew, min_seats=pax)
    best = rank_by_eta_and_queue(candidates, pickup)
    if not best:
        return "No available cabs within 10 mi. Broadcast open call to #DRIVERS?"

    fare = FareJob.objects.create(
        crew=ctx.crew, driver=best, pickup=pickup, dest=dest, pax=pax, vip=vip, status="ASSIGNED"
    )
    ctx.drop_rally_pin(label=f"🚕 #{fare.id} {pickup} ({pax}p)", query=pickup)
    DirectMessage.objects.create(
        sender_handle="dispatch",
        recipient_handle=best.handle,
        body=f"ASSIGNED #{fare.id}: {pickup} → {dest} ({pax} pax). Say 'accept' or 'pass'.",
    )
    notify_customer_eta_webhook(fare_id=fare.id, eta_min=best.eta_min, cab=best.handle)
    return f"🚕 Assigned @{best.handle} ({best.eta_min}m ETA) to #{fare.id} {pickup} → {dest}."`}
              />
            </div>

            <div className="overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--yodel-border)] bg-[var(--yodel-panel)]/70 px-4 py-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {TAXI_EXCHANGES.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => setActiveTaxi(ex.id)}
                      className={`cursor-pointer rounded-lg px-3 py-1 font-mono text-[11px] font-extrabold transition ${
                        activeTaxi === ex.id
                          ? 'bg-[var(--yodel-beacon)] text-white'
                          : 'border border-[var(--yodel-border)] bg-[var(--yodel-surface)] text-[var(--yodel-text-secondary)] hover:text-[var(--yodel-text)]'
                      }`}
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
                <span className="rounded-full border border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10 px-2.5 py-0.5 font-mono text-[10px] font-black text-[var(--yodel-live)]">
                  {currentTaxi.badge}
                </span>
              </div>
              <div className="space-y-3 p-5">
                <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)]/80 p-3.5">
                  <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-beacon)]">
                    🎙 {currentTaxi.actor}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[var(--yodel-text)]">
                    {currentTaxi.voice}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--yodel-repaired)]/30 bg-[var(--yodel-repaired)]/5 px-3.5 py-2 font-mono text-[11px] text-[var(--yodel-repaired)]">
                  ⚙ {currentTaxi.toolCall}
                </div>
                <div className="rounded-xl border border-[var(--yodel-live)]/35 bg-[var(--yodel-live)]/8 p-3.5">
                  <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-live)]">
                    🚕 @DISPATCH REPLY
                  </div>
                  <div className="mt-1 text-sm font-medium text-[var(--yodel-text)]">
                    {currentTaxi.reply}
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
