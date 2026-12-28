import { useState } from "react";

interface SlideMeta {
  id: string;
  shortLabel: string;
  eyebrow: string;
  caption: string;
}

const SLIDES: SlideMeta[] = [
  {
    id: "direct-mesh",
    shortLabel: "1 · Direct LoRa",
    eyebrow: "PHONE ⇄ BLE ⇄ LORA PUCK ⇄ 915 MHz MESH ⇄ LORA PUCK ⇄ BLE ⇄ PHONE",
    caption:
      "100% off-grid voice mesh — direct 915 MHz LoRa voice + automatic selective-NACK repair with zero cell towers.",
  },
  {
    id: "hybrid-backhaul",
    shortLabel: "2 · Ridge + Backhaul",
    eyebrow: "TERRAIN BLOCKED ON RF · AUTO-BRIDGED OVER CELL / WI-FI SERVER",
    caption:
      "When a ridge severs direct LoRa line-of-sight, phones seamlessly bridge E2E-encrypted packets via Yodel Cloud or your self-hosted server.",
  },
  {
    id: "team-home-base",
    shortLabel: "3 · Team + Home Base AI",
    eyebrow: "4 FIELD PHONES (MIXED LORA + CELL) ⇄ SELF-HOSTED HOME BASE + AI AGENT",
    caption:
      "Two phones on off-grid LoRa and two on Cell / Wi-Fi share one channel — bridged by Home Base + an AI weather bot.",
  },
];

function getInitialSlide(): number {
  if (typeof window === "undefined") return 0;
  const raw = new URLSearchParams(window.location.search).get("slide");
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= SLIDES.length) {
    return parsed - 1;
  }
  return 0;
}

export function HeroMeshDiagram() {
  const [slideIdx, setSlideIdx] = useState<number>(getInitialSlide);
  const current = SLIDES[slideIdx];

  const prev = () => setSlideIdx((i) => (i - 1 + SLIDES.length) % SLIDES.length);
  const next = () => setSlideIdx((i) => (i + 1) % SLIDES.length);

  return (
    <div className="mt-8 border-t border-[var(--yodel-border)]/80 pt-6">
      {/* Header & Slide Tabs */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="block font-mono text-[10px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
            How It Connects · End-to-End Encrypted Signal Path
          </span>
          <span className="mt-0.5 block font-mono text-[10px] font-bold text-[var(--yodel-text-secondary)]">
            {current.eyebrow}
          </span>
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-1"
          role="tablist"
          aria-label="Yodel topology diagrams"
        >
          {SLIDES.map((s, idx) => {
            const active = idx === slideIdx;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSlideIdx(idx)}
                className={`cursor-pointer rounded-lg px-2.5 py-1.5 font-mono text-[10.5px] font-bold transition-colors ${
                  active
                    ? "bg-[var(--yodel-beacon)] text-white shadow-sm"
                    : "text-[var(--yodel-text-secondary)] hover:bg-[var(--yodel-panel)] hover:text-[var(--yodel-text)]"
                }`}
              >
                {s.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Diagram Frame */}
      <div className="overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-4 sm:px-5">
        {slideIdx === 0 && <Slide1DirectMesh />}
        {slideIdx === 1 && <Slide2HybridBackhaul />}
        {slideIdx === 2 && <Slide3TeamHomeBase />}
      </div>

      {/* Footer Caption + Slider Controls */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 md:flex-nowrap">
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
          {current.caption}
        </p>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={prev}
            aria-label="Previous topology diagram"
            className="cursor-pointer rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--yodel-text)] transition-colors hover:border-[var(--yodel-beacon)]"
          >
            ←
          </button>
          <div className="flex items-center gap-1.5 px-1">
            {SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSlideIdx(idx)}
                aria-label={`Show diagram ${idx + 1}: ${s.shortLabel}`}
                className={`h-2 cursor-pointer rounded-full transition-all ${
                  idx === slideIdx
                    ? "w-6 bg-[var(--yodel-beacon)]"
                    : "w-2 bg-[var(--yodel-border)] hover:bg-[var(--yodel-text-secondary)]"
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={next}
            aria-label="Next topology diagram"
            className="cursor-pointer rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--yodel-text)] transition-colors hover:border-[var(--yodel-beacon)]"
          >
            →
          </button>
          <span className="ml-1 font-mono text-[10px] font-bold text-[var(--yodel-text-secondary)]">
            {slideIdx + 1} / {SLIDES.length}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   SLIDE 1: PURE OFF-GRID DIRECT LORA MESH (Phone <-> Puck <-> Puck <-> Phone)
   ============================================================================ */
function Slide1DirectMesh() {
  return (
    <svg
      viewBox="0 0 920 248"
      className="h-auto w-full"
      role="img"
      aria-label="Direct off-grid LoRa mesh: Phone and headset over Bluetooth to LoRa puck, encrypted 915 MHz LoRa voice and async repair to teammate's LoRa puck, over Bluetooth to teammate's phone and headset"
    >
      <defs>
        <marker id="s1-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-repaired)" />
        </marker>
        <marker id="s1-beacon" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-beacon)" />
        </marker>
      </defs>

      {/* Top Mode Badge */}
      <rect
        x="292"
        y="16"
        width="336"
        height="24"
        rx="12"
        fill="var(--yodel-beacon)"
        fillOpacity="0.12"
        stroke="var(--yodel-beacon)"
        strokeOpacity="0.45"
      />
      <text
        x="460"
        y="31.8"
        textAnchor="middle"
        fill="var(--yodel-beacon)"
        fontSize="10"
        fontFamily="monospace"
        fontWeight="900"
      >
        MODE 1 · PURE OFF-GRID · ZERO CELL TOWERS
      </text>

      {/* NODE 1: PHONE A */}
      <g transform="translate(18, 78)">
        <rect x="0" y="0" width="136" height="98" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-border)" strokeWidth="1.5" />
        <rect x="53" y="13" width="30" height="44" rx="5" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.8" />
        <circle cx="68" cy="35" r="6" fill="var(--yodel-beacon)" />
        <line x1="62" y1="18" x2="74" y2="18" stroke="var(--yodel-text-secondary)" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M 94 29 v-3 a6 6 0 0 1 12 0 v3" fill="none" stroke="var(--yodel-repaired)" strokeWidth="1.6" />
        <rect x="92" y="28" width="3.5" height="6" rx="1.5" fill="var(--yodel-repaired)" />
        <rect x="104.5" y="28" width="3.5" height="6" rx="1.5" fill="var(--yodel-repaired)" />
        <text x="68" y="73" textAnchor="middle" fill="var(--yodel-text)" fontSize="11.5" fontWeight="800">
          Phone + Headset
        </text>
        <text x="68" y="88" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9" fontFamily="monospace">
          Opus 8k · RNNoise
        </text>
      </g>

      {/* LINK 1: BLE A */}
      <g>
        <line x1="160" y1="127" x2="216" y2="127" stroke="var(--yodel-repaired)" strokeWidth="2" strokeDasharray="4 3" markerStart="url(#s1-cyan)" markerEnd="url(#s1-cyan)" />
        <rect x="169" y="102" width="38" height="17" rx="5" fill="var(--yodel-surface)" stroke="var(--yodel-repaired)" strokeOpacity="0.45" />
        <text x="188" y="114" textAnchor="middle" fill="var(--yodel-repaired)" fontSize="9.5" fontFamily="monospace" fontWeight="800">
          BLE
        </text>
      </g>

      {/* NODE 2: LORA PUCK A */}
      <g transform="translate(222, 78)">
        <rect x="0" y="0" width="126" height="98" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-beacon)" strokeOpacity="0.7" strokeWidth="1.6" />
        <rect x="44" y="13" width="38" height="44" rx="7" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeWidth="1.8" />
        <circle cx="63" cy="32" r="6" fill="var(--yodel-beacon)" fillOpacity="0.22" stroke="var(--yodel-beacon)" strokeWidth="1.6" />
        <circle cx="63" cy="32" r="2.2" fill="var(--yodel-beacon)" />
        <line x1="54" y1="47" x2="72" y2="47" stroke="var(--yodel-text-secondary)" strokeWidth="1.6" strokeLinecap="round" />
        <text x="63" y="73" textAnchor="middle" fill="var(--yodel-text)" fontSize="11.5" fontWeight="800">
          LoRa Puck
        </text>
        <text x="63" y="88" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="9" fontFamily="monospace" fontWeight="700">
          T1000-E · 915 MHz
        </text>
      </g>

      {/* CENTER LINK: 915 MHz RF MESH */}
      <g>
        <path d="M 362 113 a18 18 0 0 1 0 28" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.6" opacity="0.55" />
        <path d="M 370 107 a26 26 0 0 1 0 40" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.4" opacity="0.32" />
        <path d="M 558 113 a18 18 0 0 0 0 28" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.6" opacity="0.55" />
        <path d="M 550 107 a26 26 0 0 0 0 40" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.4" opacity="0.32" />
        <line x1="358" y1="127" x2="562" y2="127" stroke="var(--yodel-beacon)" strokeWidth="2.6" markerStart="url(#s1-beacon)" markerEnd="url(#s1-beacon)" />
        <rect x="384" y="92" width="152" height="22" rx="11" fill="var(--yodel-beacon)" fillOpacity="0.16" stroke="var(--yodel-beacon)" strokeOpacity="0.6" />
        <text x="460" y="106.5" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="10" fontFamily="monospace" fontWeight="900">
          915 MHz · AES-256-GCM
        </text>
        <text x="460" y="150" textAnchor="middle" fill="var(--yodel-text)" fontSize="10" fontFamily="monospace" fontWeight="800">
          LIVE VOICE + ASYNC REPAIR
        </text>
        <text x="460" y="165" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9" fontFamily="monospace">
          Multi-hop relays · GPS · Captions
        </text>
      </g>

      {/* NODE 3: LORA PUCK B */}
      <g transform="translate(572, 78)">
        <rect x="0" y="0" width="126" height="98" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-beacon)" strokeOpacity="0.7" strokeWidth="1.6" />
        <rect x="44" y="13" width="38" height="44" rx="7" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeWidth="1.8" />
        <circle cx="63" cy="32" r="6" fill="var(--yodel-beacon)" fillOpacity="0.22" stroke="var(--yodel-beacon)" strokeWidth="1.6" />
        <circle cx="63" cy="32" r="2.2" fill="var(--yodel-beacon)" />
        <line x1="54" y1="47" x2="72" y2="47" stroke="var(--yodel-text-secondary)" strokeWidth="1.6" strokeLinecap="round" />
        <text x="63" y="73" textAnchor="middle" fill="var(--yodel-text)" fontSize="11.5" fontWeight="800">
          LoRa Puck
        </text>
        <text x="63" y="88" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="9" fontFamily="monospace" fontWeight="700">
          T1000-E · 915 MHz
        </text>
      </g>

      {/* LINK 2: BLE B */}
      <g>
        <line x1="704" y1="127" x2="760" y2="127" stroke="var(--yodel-repaired)" strokeWidth="2" strokeDasharray="4 3" markerStart="url(#s1-cyan)" markerEnd="url(#s1-cyan)" />
        <rect x="713" y="102" width="38" height="17" rx="5" fill="var(--yodel-surface)" stroke="var(--yodel-repaired)" strokeOpacity="0.45" />
        <text x="732" y="114" textAnchor="middle" fill="var(--yodel-repaired)" fontSize="9.5" fontFamily="monospace" fontWeight="800">
          BLE
        </text>
      </g>

      {/* NODE 4: PHONE B */}
      <g transform="translate(766, 78)">
        <rect x="0" y="0" width="136" height="98" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-border)" strokeWidth="1.5" />
        <rect x="53" y="13" width="30" height="44" rx="5" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.8" />
        <rect x="58" y="23" width="20" height="7" rx="2" fill="var(--yodel-live)" fillOpacity="0.85" />
        <rect x="58" y="33" width="15" height="5" rx="1.5" fill="var(--yodel-repaired)" fillOpacity="0.7" />
        <rect x="58" y="41" width="20" height="5" rx="1.5" fill="var(--yodel-text-secondary)" fillOpacity="0.45" />
        <path d="M 94 29 v-3 a6 6 0 0 1 12 0 v3" fill="none" stroke="var(--yodel-live)" strokeWidth="1.6" />
        <rect x="92" y="28" width="3.5" height="6" rx="1.5" fill="var(--yodel-live)" />
        <rect x="104.5" y="28" width="3.5" height="6" rx="1.5" fill="var(--yodel-live)" />
        <text x="68" y="73" textAnchor="middle" fill="var(--yodel-text)" fontSize="11.5" fontWeight="800">
          Phone + Headset
        </text>
        <text x="68" y="88" textAnchor="middle" fill="var(--yodel-live)" fontSize="9" fontFamily="monospace" fontWeight="700">
          Verified Feed ✓
        </text>
      </g>

      {/* Bottom Caption */}
      <text x="460" y="218" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="10.5" fontFamily="monospace">
        True 8 kbps Opus voice over 915 MHz · Blind relays extend range without holding your crew key
      </text>
    </svg>
  );
}

/* ============================================================================
   SLIDE 2: HYBRID BACKHAUL (RF Blocked by Ridge Peak -> Cloud / Self-Host Bridge)
   ============================================================================ */
function Slide2HybridBackhaul() {
  return (
    <svg
      viewBox="0 0 920 248"
      className="h-auto w-full"
      role="img"
      aria-label="Hybrid backhaul topology: Direct LoRa puck-to-puck link is blocked by a steep ridge in the center, while Phone A and Phone B seamlessly bridge over Cell or Wi-Fi through Yodel Cloud or a self-hosted server"
    >
      <defs>
        <marker id="s2-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-repaired)" />
        </marker>
        <marker id="s2-live" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-live)" />
        </marker>
      </defs>

      {/* ACTIVE TOP BACKHAUL LANE */}
      <g>
        <path
          d="M 86 96 L 86 54 Q 86 42 98 42 L 312 42"
          fill="none"
          stroke="var(--yodel-live)"
          strokeWidth="2.4"
          markerStart="url(#s2-live)"
          markerEnd="url(#s2-live)"
        />
        <rect x="150" y="30" width="102" height="23" rx="11.5" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeWidth="1.4" />
        <text x="201" y="45" textAnchor="middle" fill="var(--yodel-live)" fontSize="9.8" fontFamily="monospace" fontWeight="900">
          CELL / WI-FI
        </text>

        <path
          d="M 608 42 L 822 42 Q 834 42 834 54 L 834 96"
          fill="none"
          stroke="var(--yodel-live)"
          strokeWidth="2.4"
          markerStart="url(#s2-live)"
          markerEnd="url(#s2-live)"
        />
        <rect x="668" y="30" width="102" height="23" rx="11.5" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeWidth="1.4" />
        <text x="719" y="45" textAnchor="middle" fill="var(--yodel-live)" fontSize="9.8" fontFamily="monospace" fontWeight="900">
          CELL / WI-FI
        </text>

        {/* Center Server Node */}
        <rect x="320" y="12" width="280" height="60" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeWidth="1.8" />
        <rect x="333" y="23" width="38" height="38" rx="9" fill="var(--yodel-live)" fillOpacity="0.14" stroke="var(--yodel-live)" strokeOpacity="0.5" />
        {/* Cloud + Server rack icon */}
        <path
          d="M 343 42 h17 a4.5 4.5 0 0 0 0.6-8.9 a6.2 6.2 0 0 0-11.8-1.5 a4.8 4.8 0 0 0-5.8 4.7 a4.7 4.7 0 0 0 0 5.7 z"
          fill="none"
          stroke="var(--yodel-live)"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <rect x="342" y="46.5" width="20" height="4.5" rx="1.5" fill="var(--yodel-live)" fillOpacity="0.9" />
        <circle cx="345.5" cy="48.75" r="0.9" fill="var(--yodel-bg)" />
        <rect x="342" y="52.5" width="20" height="4.5" rx="1.5" fill="var(--yodel-live)" fillOpacity="0.55" />
        <circle cx="345.5" cy="54.75" r="0.9" fill="var(--yodel-bg)" />

        <text x="382" y="29" textAnchor="start" fill="var(--yodel-live)" fontSize="8.8" fontFamily="monospace" fontWeight="900" letterSpacing="0.7">
          ACTIVE BACKHAUL · AUTO-BRIDGED
        </text>
        <text x="382" y="45" textAnchor="start" fill="var(--yodel-text)" fontSize="12" fontWeight="800">
          Yodel Cloud or Self-Host
        </text>
        <text x="382" y="59.5" textAnchor="start" fill="var(--yodel-text-secondary)" fontSize="9" fontFamily="monospace">
          Zero-knowledge wss:// · E2E encrypted
        </text>
      </g>

      {/* NODE 1: PHONE A */}
      <g transform="translate(18, 106)">
        <rect x="0" y="0" width="136" height="96" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeOpacity="0.65" strokeWidth="1.6" />
        <rect x="53" y="12" width="30" height="44" rx="5" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.8" />
        <circle cx="68" cy="34" r="6" fill="var(--yodel-live)" />
        <line x1="62" y1="17" x2="74" y2="17" stroke="var(--yodel-text-secondary)" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M 94 28 v-3 a6 6 0 0 1 12 0 v3" fill="none" stroke="var(--yodel-repaired)" strokeWidth="1.6" />
        <rect x="92" y="27" width="3.5" height="6" rx="1.5" fill="var(--yodel-repaired)" />
        <rect x="104.5" y="27" width="3.5" height="6" rx="1.5" fill="var(--yodel-repaired)" />
        <text x="68" y="72" textAnchor="middle" fill="var(--yodel-text)" fontSize="11.5" fontWeight="800">
          Phone + Headset
        </text>
        <text x="68" y="86" textAnchor="middle" fill="var(--yodel-live)" fontSize="9" fontFamily="monospace" fontWeight="700">
          West Side · 5G On
        </text>
      </g>

      {/* BLE A */}
      <g>
        <line x1="160" y1="154" x2="216" y2="154" stroke="var(--yodel-repaired)" strokeWidth="2" strokeDasharray="4 3" markerStart="url(#s2-cyan)" markerEnd="url(#s2-cyan)" />
        <rect x="169" y="130" width="38" height="16" rx="5" fill="var(--yodel-surface)" stroke="var(--yodel-repaired)" strokeOpacity="0.45" />
        <text x="188" y="141.5" textAnchor="middle" fill="var(--yodel-repaired)" fontSize="9.5" fontFamily="monospace" fontWeight="800">
          BLE
        </text>
      </g>

      {/* PUCK A */}
      <g transform="translate(222, 106)">
        <rect x="0" y="0" width="122" height="96" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-border)" strokeWidth="1.5" opacity="0.88" />
        <rect x="42" y="12" width="38" height="44" rx="7" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeOpacity="0.7" strokeWidth="1.6" />
        <circle cx="61" cy="31" r="6" fill="var(--yodel-beacon)" fillOpacity="0.16" stroke="var(--yodel-beacon)" strokeWidth="1.5" />
        <circle cx="61" cy="31" r="2.1" fill="var(--yodel-beacon)" />
        <text x="61" y="72" textAnchor="middle" fill="var(--yodel-text)" fontSize="11.5" fontWeight="800">
          LoRa Puck
        </text>
        <text x="61" y="86" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9" fontFamily="monospace">
          915 MHz · Standby
        </text>
      </g>

      {/* CENTER OBSTRUCTION: STEEP RIDGE PEAK SEVERING RF */}
      <g>
        {/* Broken RF segments hitting the flanks */}
        <line x1="350" y1="154" x2="404" y2="154" stroke="var(--yodel-beacon)" strokeWidth="2" strokeDasharray="4 4" opacity="0.55" />
        <line x1="516" y1="154" x2="570" y2="154" stroke="var(--yodel-beacon)" strokeWidth="2" strokeDasharray="4 4" opacity="0.55" />

        {/* Layered Geometric Ridge Silhouette */}
        <polygon
          points="386,192 436,118 468,154 494,104 536,192"
          fill="var(--yodel-panel)"
          stroke="var(--yodel-border)"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Main central peak ridge */}
        <polygon
          points="406,192 460,96 516,192"
          fill="var(--yodel-surface)"
          stroke="var(--yodel-text-secondary)"
          strokeOpacity="0.65"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* Crisp peak facet cap */}
        <polygon
          points="444,124 460,96 476,124 467,118 460,126 453,118"
          fill="var(--yodel-text-secondary)"
          fillOpacity="0.28"
        />

        {/* Severed Link X Badge */}
        <circle cx="460" cy="154" r="14" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeWidth="2" />
        <path d="M 454 148 L 466 160 M 466 148 L 454 160" stroke="var(--yodel-beacon)" strokeWidth="2.4" strokeLinecap="round" />

        {/* Blocked pill */}
        <rect x="386" y="196" width="148" height="20" rx="10" fill="var(--yodel-beacon)" fillOpacity="0.16" stroke="var(--yodel-beacon)" strokeOpacity="0.55" />
        <text x="460" y="209.5" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="9.2" fontFamily="monospace" fontWeight="900">
          RF LINE-OF-SIGHT SEVERED
        </text>
      </g>

      {/* PUCK B */}
      <g transform="translate(576, 106)">
        <rect x="0" y="0" width="122" height="96" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-border)" strokeWidth="1.5" opacity="0.88" />
        <rect x="42" y="12" width="38" height="44" rx="7" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeOpacity="0.7" strokeWidth="1.6" />
        <circle cx="61" cy="31" r="6" fill="var(--yodel-beacon)" fillOpacity="0.16" stroke="var(--yodel-beacon)" strokeWidth="1.5" />
        <circle cx="61" cy="31" r="2.1" fill="var(--yodel-beacon)" />
        <text x="61" y="72" textAnchor="middle" fill="var(--yodel-text)" fontSize="11.5" fontWeight="800">
          LoRa Puck
        </text>
        <text x="61" y="86" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9" fontFamily="monospace">
          915 MHz · Standby
        </text>
      </g>

      {/* BLE B */}
      <g>
        <line x1="704" y1="154" x2="760" y2="154" stroke="var(--yodel-repaired)" strokeWidth="2" strokeDasharray="4 3" markerStart="url(#s2-cyan)" markerEnd="url(#s2-cyan)" />
        <rect x="713" y="130" width="38" height="16" rx="5" fill="var(--yodel-surface)" stroke="var(--yodel-repaired)" strokeOpacity="0.45" />
        <text x="732" y="141.5" textAnchor="middle" fill="var(--yodel-repaired)" fontSize="9.5" fontFamily="monospace" fontWeight="800">
          BLE
        </text>
      </g>

      {/* NODE 4: PHONE B */}
      <g transform="translate(766, 106)">
        <rect x="0" y="0" width="136" height="96" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeOpacity="0.65" strokeWidth="1.6" />
        <rect x="53" y="12" width="30" height="44" rx="5" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.8" />
        <rect x="58" y="22" width="20" height="7" rx="2" fill="var(--yodel-live)" fillOpacity="0.88" />
        <rect x="58" y="32" width="15" height="5" rx="1.5" fill="var(--yodel-repaired)" fillOpacity="0.7" />
        <rect x="58" y="40" width="20" height="5" rx="1.5" fill="var(--yodel-text-secondary)" fillOpacity="0.45" />
        <path d="M 94 28 v-3 a6 6 0 0 1 12 0 v3" fill="none" stroke="var(--yodel-live)" strokeWidth="1.6" />
        <rect x="92" y="27" width="3.5" height="6" rx="1.5" fill="var(--yodel-live)" />
        <rect x="104.5" y="27" width="3.5" height="6" rx="1.5" fill="var(--yodel-live)" />
        <text x="68" y="72" textAnchor="middle" fill="var(--yodel-text)" fontSize="11.5" fontWeight="800">
          Phone + Headset
        </text>
        <text x="68" y="86" textAnchor="middle" fill="var(--yodel-live)" fontSize="9" fontFamily="monospace" fontWeight="700">
          East Side · Bridged ✓
        </text>
      </g>

      <text x="460" y="236" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="10" fontFamily="monospace">
        Same AES-256-GCM crew key · Automatic dedup · Zero manual channel switching
      </text>
    </svg>
  );
}

/* ============================================================================
   SLIDE 3: 4 FIELD PHONES (2 PUCK-TO-PUCK + 2 CELL) + HOME BASE + AI WEATHER AGENT
   ============================================================================ */
function Slide3TeamHomeBase() {
  return (
    <svg
      viewBox="0 0 920 248"
      className="h-auto w-full"
      role="img"
      aria-label="Full crew and Home Base topology: Four phones across terrain, two communicating puck-to-puck over 915 MHz LoRa and two communicating via cellular backhaul, all bridged by a self-hosted Yodel Home Base station running an AI weather agent"
    >
      <defs>
        <marker id="s3-beacon" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-beacon)" />
        </marker>
        <marker id="s3-live" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-live)" />
        </marker>
        <marker id="s3-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-repaired)" />
        </marker>
      </defs>

      {/* ================================================================
          LEFT HALF: FIELD TERRAIN WITH 4 PHONES (2 OFF-GRID LORA + 2 CELL)
         ================================================================ */}
      <rect
        x="14"
        y="12"
        width="392"
        height="214"
        rx="16"
        fill="var(--yodel-surface)"
        fillOpacity="0.45"
        stroke="var(--yodel-border)"
        strokeWidth="1.2"
      />
      {/* Subtle geometric ridge silhouette behind field sectors */}
      <path
        d="M 20 118 L 88 54 L 144 96 L 214 38 L 286 102 L 344 64 L 400 118"
        fill="none"
        stroke="var(--yodel-border)"
        strokeWidth="1.3"
        opacity="0.5"
      />
      <text x="28" y="30" fill="var(--yodel-text-secondary)" fontSize="9" fontFamily="monospace" fontWeight="900" letterSpacing="0.8">
        FIELD CREW · 4 PHONES ACROSS THE RIDGE
      </text>

      {/* --- TOP SECTOR: 2 PHONES TALKING PUCK-TO-PUCK (915 MHz) --- */}
      <g>
        <rect x="24" y="39" width="372" height="82" rx="12" fill="var(--yodel-bg)" fillOpacity="0.82" stroke="var(--yodel-beacon)" strokeOpacity="0.45" strokeWidth="1.2" />
        <text x="36" y="54" fill="var(--yodel-beacon)" fontSize="8.5" fontFamily="monospace" fontWeight="900">
          OFF-GRID RIDGE · LORA PUCK-TO-PUCK
        </text>

        {/* Phone 1 + Puck */}
        <g transform="translate(34, 62)">
          <rect x="0" y="0" width="112" height="49" rx="10" fill="var(--yodel-surface)" stroke="var(--yodel-beacon)" strokeOpacity="0.65" strokeWidth="1.3" />
          <rect x="10" y="9" width="16" height="24" rx="3" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.4" />
          <circle cx="18" cy="21" r="2.8" fill="var(--yodel-beacon)" />
          {/* Mini puck chip */}
          <rect x="30" y="13" width="13" height="16" rx="3" fill="var(--yodel-beacon)" fillOpacity="0.2" stroke="var(--yodel-beacon)" strokeWidth="1.2" />
          <circle cx="36.5" cy="21" r="2" fill="var(--yodel-beacon)" />
          <text x="50" y="21" fill="var(--yodel-text)" fontSize="10.5" fontWeight="800">Phone 1</text>
          <text x="50" y="34" fill="var(--yodel-beacon)" fontSize="8.3" fontFamily="monospace" fontWeight="700">+ Puck</text>
        </g>

        {/* 915 MHz Link between Phone 1 & Phone 2 */}
        <line x1="152" y1="86" x2="266" y2="86" stroke="var(--yodel-beacon)" strokeWidth="2.2" markerStart="url(#s3-beacon)" markerEnd="url(#s3-beacon)" />
        <rect x="172" y="68" width="74" height="16" rx="8" fill="var(--yodel-beacon)" fillOpacity="0.18" stroke="var(--yodel-beacon)" strokeOpacity="0.6" />
        <text x="209" y="79" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="8.5" fontFamily="monospace" fontWeight="900">
          915 MHz RF
        </text>
        <text x="209" y="102" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="8" fontFamily="monospace">
          Direct Voice
        </text>

        {/* Phone 2 + Puck */}
        <g transform="translate(272, 62)">
          <rect x="0" y="0" width="112" height="49" rx="10" fill="var(--yodel-surface)" stroke="var(--yodel-beacon)" strokeOpacity="0.65" strokeWidth="1.3" />
          <rect x="10" y="9" width="16" height="24" rx="3" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.4" />
          <circle cx="18" cy="21" r="2.8" fill="var(--yodel-beacon)" />
          <rect x="30" y="13" width="13" height="16" rx="3" fill="var(--yodel-beacon)" fillOpacity="0.2" stroke="var(--yodel-beacon)" strokeWidth="1.2" />
          <circle cx="36.5" cy="21" r="2" fill="var(--yodel-beacon)" />
          <text x="50" y="21" fill="var(--yodel-text)" fontSize="10.5" fontWeight="800">Phone 2</text>
          <text x="50" y="34" fill="var(--yodel-beacon)" fontSize="8.3" fontFamily="monospace" fontWeight="700">+ Puck</text>
        </g>
      </g>

      {/* --- BOTTOM SECTOR: 2 PHONES TALKING VIA CELLULAR / WI-FI --- */}
      <g>
        <rect x="24" y="132" width="372" height="82" rx="12" fill="var(--yodel-bg)" fillOpacity="0.82" stroke="var(--yodel-live)" strokeOpacity="0.45" strokeWidth="1.2" />
        <text x="36" y="147" fill="var(--yodel-live)" fontSize="8.5" fontFamily="monospace" fontWeight="900">
          LOWER SECTOR · CELLULAR / WI-FI UPLINK
        </text>

        {/* Phone 3 */}
        <g transform="translate(34, 155)">
          <rect x="0" y="0" width="112" height="49" rx="10" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeOpacity="0.65" strokeWidth="1.3" />
          <rect x="12" y="9" width="16" height="24" rx="3" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.4" />
          <circle cx="20" cy="21" r="2.8" fill="var(--yodel-live)" />
          <text x="38" y="21" fill="var(--yodel-text)" fontSize="10.5" fontWeight="800">Phone 3</text>
          <text x="38" y="34" fill="var(--yodel-live)" fontSize="8.3" fontFamily="monospace" fontWeight="700">5G / Cell</text>
        </g>

        {/* Cell Link between Phone 3 & Phone 4 */}
        <line x1="152" y1="179" x2="266" y2="179" stroke="var(--yodel-live)" strokeWidth="2.1" strokeDasharray="4 3" markerStart="url(#s3-live)" markerEnd="url(#s3-live)" />
        <rect x="171" y="161" width="76" height="16" rx="8" fill="var(--yodel-live)" fillOpacity="0.16" stroke="var(--yodel-live)" strokeOpacity="0.55" />
        <text x="209" y="172" textAnchor="middle" fill="var(--yodel-live)" fontSize="8.5" fontFamily="monospace" fontWeight="900">
          CELL / WI-FI
        </text>
        <text x="209" y="195" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="8" fontFamily="monospace">
          wss:// Stream
        </text>

        {/* Phone 4 */}
        <g transform="translate(272, 155)">
          <rect x="0" y="0" width="112" height="49" rx="10" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeOpacity="0.65" strokeWidth="1.3" />
          <rect x="12" y="9" width="16" height="24" rx="3" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.4" />
          <circle cx="20" cy="21" r="2.8" fill="var(--yodel-live)" />
          <text x="38" y="21" fill="var(--yodel-text)" fontSize="10.5" fontWeight="800">Phone 4</text>
          <text x="38" y="34" fill="var(--yodel-live)" fontSize="8.3" fontFamily="monospace" fontWeight="700">5G / Cell</text>
        </g>
      </g>

      {/* ================================================================
          CENTER BRIDGE ARROWS (RF Relay + Cell Backhaul into Home Base)
         ================================================================ */}
      <g>
        {/* Top Orange RF Relay Link -> Home Base LoRa Gateway */}
        <line x1="412" y1="86" x2="554" y2="86" stroke="var(--yodel-beacon)" strokeWidth="2.4" markerStart="url(#s3-beacon)" markerEnd="url(#s3-beacon)" />
        <rect x="424" y="64" width="118" height="18" rx="9" fill="var(--yodel-surface)" stroke="var(--yodel-beacon)" strokeOpacity="0.65" />
        <text x="483" y="76" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="8.7" fontFamily="monospace" fontWeight="900">
          LONG-RANGE LORA
        </text>
        <text x="483" y="102" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="8.2" fontFamily="monospace">
          Roof Yagi / Relay
        </text>

        {/* Bottom Green Cell/IP Link -> Home Base wss:// Broker */}
        <line x1="412" y1="179" x2="554" y2="179" stroke="var(--yodel-live)" strokeWidth="2.2" strokeDasharray="5 3" markerStart="url(#s3-live)" markerEnd="url(#s3-live)" />
        <rect x="428" y="157" width="110" height="18" rx="9" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeOpacity="0.65" />
        <text x="483" y="169" textAnchor="middle" fill="var(--yodel-live)" fontSize="8.7" fontFamily="monospace" fontWeight="900">
          CELL / WSS://
        </text>
        <text x="483" y="195" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="8.2" fontFamily="monospace">
          Encrypted Uplink
        </text>
      </g>

      {/* ================================================================
          RIGHT HALF: SELF-HOSTED HOME BASE STATION + AI WEATHER AGENT
         ================================================================ */}
      <g transform="translate(562, 12)">
        <rect x="0" y="0" width="344" height="214" rx="16" fill="var(--yodel-surface)" stroke="var(--yodel-repaired)" strokeOpacity="0.7" strokeWidth="1.6" />

        {/* Home Base Header */}
        <rect x="14" y="12" width="24" height="24" rx="6" fill="var(--yodel-repaired)" fillOpacity="0.16" stroke="var(--yodel-repaired)" strokeOpacity="0.5" />
        {/* Home roof + antenna glyph */}
        <path d="M 19 25 L 26 18 L 33 25 M 21 24 v6 h10 v-6" fill="none" stroke="var(--yodel-repaired)" strokeWidth="1.5" strokeLinejoin="round" />
        <text x="46" y="23" fill="var(--yodel-text)" fontSize="12" fontWeight="800">
          Yodel Home Base
        </text>
        <text x="46" y="35" fill="var(--yodel-repaired)" fontSize="8.5" fontFamily="monospace" fontWeight="800">
          SELF-HOSTED RELAY · BRIDGE · BOTS
        </text>

        {/* Row 1 inside Home Base: USB LoRa Gateway <-> Packet Broker */}
        <g transform="translate(14, 48)">
          <rect x="0" y="0" width="142" height="50" rx="10" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeOpacity="0.55" strokeWidth="1.2" />
          <circle cx="14" cy="17" r="4" fill="var(--yodel-beacon)" />
          <text x="24" y="20" fill="var(--yodel-text)" fontSize="10" fontWeight="800">USB LoRa Radio</text>
          <text x="12" y="37" fill="var(--yodel-text-secondary)" fontSize="8.4" fontFamily="monospace">T1000-E Gateway</text>

          {/* Internal bridge arrow */}
          <line x1="146" y1="25" x2="170" y2="25" stroke="var(--yodel-repaired)" strokeWidth="1.8" markerStart="url(#s3-cyan)" markerEnd="url(#s3-cyan)" />

          <rect x="174" y="0" width="142" height="50" rx="10" fill="var(--yodel-bg)" stroke="var(--yodel-live)" strokeOpacity="0.55" strokeWidth="1.2" />
          <circle cx="188" cy="17" r="4" fill="var(--yodel-live)" />
          <text x="198" y="20" fill="var(--yodel-text)" fontSize="10" fontWeight="800">Packet Bridge</text>
          <text x="186" y="37" fill="var(--yodel-text-secondary)" fontSize="8.4" fontFamily="monospace">RF ⇄ Cell + NACK</text>
        </g>

        {/* Row 2 inside Home Base: AI Weather Agent Card */}
        <g transform="translate(14, 110)">
          <rect x="0" y="0" width="316" height="90" rx="12" fill="var(--yodel-bg)" stroke="var(--yodel-repairing)" strokeOpacity="0.65" strokeWidth="1.4" />

          {/* Agent header strip */}
          <circle cx="18" cy="20" r="8" fill="var(--yodel-repairing)" fillOpacity="0.18" stroke="var(--yodel-repairing)" strokeWidth="1.2" />
          {/* Sun / cloud weather sparkle */}
          <circle cx="18" cy="20" r="3" fill="var(--yodel-repairing)" />
          <text x="32" y="19" fill="var(--yodel-repairing)" fontSize="9.2" fontFamily="monospace" fontWeight="900">
            AI AGENT · WEATHER BRIEFING
          </text>
          <rect x="234" y="10" width="72" height="16" rx="8" fill="var(--yodel-repaired)" fillOpacity="0.16" stroke="var(--yodel-repaired)" strokeOpacity="0.5" />
          <text x="270" y="21" textAnchor="middle" fill="var(--yodel-repaired)" fontSize="8" fontFamily="monospace" fontWeight="800">
            #MAIN BOT
          </text>

          {/* Spoken weather transcript bubble */}
          <rect x="12" y="33" width="292" height="46" rx="8" fill="var(--yodel-surface)" stroke="var(--yodel-border)" strokeWidth="1" />
          <text x="22" y="51" fill="var(--yodel-text)" fontSize="9.8" fontStyle="italic" fontWeight="600">
            “Ridge winds SW 26 kt · 24°F · heavy squall
          </text>
          <text x="22" y="67" fill="var(--yodel-text)" fontSize="9.8" fontStyle="italic" fontWeight="600">
            moving in at 15:00 — broadcast to all 4 phones.”
          </text>
        </g>
      </g>

      <text x="460" y="241" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9.6" fontFamily="monospace">
        All 4 phones hear the same #MAIN channel — LoRa RF, Cell/Wi-Fi, and Home Base AI replies stay in sync
      </text>
    </svg>
  );
}
