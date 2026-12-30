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
    eyebrow: "PHONE (OPUS 8K) ⇄ BLE GATT ⇄ LORA PUCK / POD (915 MHz) ⇄ WIRED HEADSET OR ANY BT",
    caption:
      "True 8 kbps Opus voice over 915 MHz LoRa with selective-NACK frame repair and zero cell towers — plug in a wired headset on the Yodel Pod for on-chip wake words + inline PTT, or use any Bluetooth headset with puck/phone PTT.",
  },
  {
    id: "hybrid-backhaul",
    shortLabel: "2 · Ridge + Backhaul",
    eyebrow: "RF LINE-OF-SIGHT SEVERED BY TERRAIN · AUTO-BRIDGED OVER WSS:// BACKHAUL",
    caption:
      "When terrain blocks direct 915 MHz LoRa between Phone + Puck nodes, phones seamlessly route the exact same AES-256-GCM frames over 5G / Wi-Fi through Yodel Cloud or your self-hosted yodel-base with automatic frame dedup.",
  },
  {
    id: "team-home-base",
    shortLabel: "3 · Team + Home Base AI",
    eyebrow: "4 FIELD NODES (2× 915 MHz LORA + 2× CELL WSS://) ⇄ SELF-HOSTED YODEL-BASE + @SCOUT",
    caption:
      "Off-grid LoRa nodes and cellular/Wi-Fi nodes share one encrypted #main channel — bridged by a self-hosted yodel-base station (USB T1000-E gateway + Swarm NACK cache + @scout bot).",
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
      <div className="overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-5 sm:px-5 sm:py-6">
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
   SLIDE 1: TECHNICAL SINGLE-NODE SIGNAL PATH (PHONE <-> BLE <-> PUCK/POD <-> WIRED/BT + 915 MHz RF)
   ============================================================================ */
function BleGattBridge({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  const mid = (x1 + x2) / 2;
  return (
    <g>
      <line
        x1={x1}
        y1={y}
        x2={x2}
        y2={y}
        stroke="var(--yodel-repaired)"
        strokeWidth="2.8"
        strokeDasharray="6 4"
      />
      <circle cx={mid} cy={y} r="16" fill="var(--yodel-bg)" stroke="var(--yodel-repaired)" strokeWidth="2" />
      <path
        d={`M ${mid - 3.2} ${y - 7} L ${mid + 3.8} ${y - 2} L ${mid - 3.2} ${y + 2.2} L ${mid + 3.8} ${y + 6.8} L ${mid - 3.2} ${y + 10.5} M ${mid - 0.5} ${y - 7} L ${mid - 0.5} ${y + 10.5}`}
        transform="translate(0, -1.6)"
        fill="none"
        stroke="var(--yodel-repaired)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x={mid}
        y={y + 32}
        textAnchor="middle"
        fill="var(--yodel-repaired)"
        fontSize="10"
        fontFamily="monospace"
        fontWeight="900"
      >
        BLE GATT
      </text>
      <text
        x={mid}
        y={y + 45}
        textAnchor="middle"
        fill="var(--yodel-text-secondary)"
        fontSize="8.8"
        fontFamily="monospace"
      >
        Wire v2/v3
      </text>
    </g>
  );
}

function WiredAudioBridge({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  const mid = (x1 + x2) / 2;
  return (
    <g>
      <line
        x1={x1}
        y1={y}
        x2={x2}
        y2={y}
        stroke="var(--yodel-beacon)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <rect
        x={mid - 34}
        y={y - 14}
        width="68"
        height="28"
        rx="14"
        fill="var(--yodel-bg)"
        stroke="var(--yodel-beacon)"
        strokeWidth="2"
      />
      <text
        x={mid}
        y={y + 4}
        textAnchor="middle"
        fill="var(--yodel-beacon)"
        fontSize="10"
        fontFamily="monospace"
        fontWeight="900"
      >
        WIRED
      </text>
      <text
        x={mid}
        y={y + 32}
        textAnchor="middle"
        fill="var(--yodel-text-secondary)"
        fontSize="9"
        fontFamily="monospace"
        fontWeight="700"
      >
        TRRS / IP67
      </text>
    </g>
  );
}

function Slide1DirectMesh() {
  return (
    <svg
      viewBox="0 0 1120 390"
      className="h-auto w-full"
      role="img"
      aria-label="Direct LoRa signal path: Mobile Phone running Opus 8 kbps, RNNoise, and AES-256-GCM over BLE GATT to a 915 MHz LoRa Puck or Yodel Pod, wired to a headset with on-chip wake words and inline PTT, or using any Bluetooth headset in stereo A2DP with puck or phone PTT, radiating 915 MHz AES-256-GCM RF mesh waves"
    >
      <defs>
        <marker id="s1-rf" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-beacon)" />
        </marker>
      </defs>

      {/* Top Protocol Strip */}
      <rect
        x="278"
        y="10"
        width="564"
        height="28"
        rx="14"
        fill="var(--yodel-beacon)"
        fillOpacity="0.13"
        stroke="var(--yodel-beacon)"
        strokeOpacity="0.52"
      />
      <text
        x="560"
        y="28"
        textAnchor="middle"
        fill="var(--yodel-beacon)"
        fontSize="10.8"
        fontFamily="monospace"
        fontWeight="900"
        letterSpacing="0.7"
      >
        MODE 1 · DIRECT 915 MHz LORA MESH · AES-256-GCM + SELECTIVE-NACK ARQ
      </text>

      {/* NODE 1: MOBILE PHONE */}
      <g transform="translate(22, 56)">
        <rect
          x="0"
          y="0"
          width="228"
          height="186"
          rx="22"
          fill="var(--yodel-surface)"
          stroke="var(--yodel-live)"
          strokeOpacity="0.68"
          strokeWidth="2"
        />
        <circle cx="114" cy="64" r="42" fill="var(--yodel-live)" fillOpacity="0.08" />

        {/* Smartphone Icon */}
        <rect x="85" y="15" width="58" height="92" rx="11" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="2.4" />
        <line x1="104" y1="22.5" x2="124" y2="22.5" stroke="var(--yodel-text-secondary)" strokeWidth="2.2" strokeLinecap="round" />
        <rect x="95" y="36" width="4.5" height="14" rx="2" fill="var(--yodel-repaired)" />
        <rect x="103" y="30" width="4.5" height="26" rx="2" fill="var(--yodel-beacon)" />
        <rect x="111" y="34" width="4.5" height="18" rx="2" fill="var(--yodel-beacon)" />
        <rect x="119" y="28" width="4.5" height="30" rx="2" fill="var(--yodel-live)" />
        <rect x="127" y="35" width="4.5" height="16" rx="2" fill="var(--yodel-repaired)" />
        <rect x="93" y="72" width="42" height="24" rx="6" fill="var(--yodel-beacon)" />
        <circle cx="114" cy="84" r="4.5" fill="#0b1016" fillOpacity="0.3" />
        <circle cx="114" cy="84" r="2.2" fill="#ffffff" />

        <text x="114" y="135" textAnchor="middle" fill="var(--yodel-text)" fontSize="14.5" fontWeight="900">
          Mobile Phone
        </text>
        <text x="114" y="154" textAnchor="middle" fill="var(--yodel-live)" fontSize="10.2" fontFamily="monospace" fontWeight="800">
          Opus 8k · RNNoise · PTT
        </text>
        <text x="114" y="170" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9.4" fontFamily="monospace">
          AES-256-GCM · Ed25519
        </text>
      </g>

      {/* BLE GATT CONNECTOR */}
      <BleGattBridge x1={250} x2={342} y={149} />

      {/* NODE 2: LORA PUCK / YODEL POD */}
      <g transform="translate(342, 56)">
        <rect
          x="0"
          y="0"
          width="244"
          height="186"
          rx="22"
          fill="var(--yodel-surface)"
          stroke="var(--yodel-beacon)"
          strokeOpacity="0.9"
          strokeWidth="2.3"
        />
        <circle cx="122" cy="64" r="46" fill="var(--yodel-beacon)" fillOpacity="0.13" />

        {/* Rugged Puck / Pod Icon */}
        <path d="M 111 22 C 111 12 133 12 133 22" fill="none" stroke="var(--yodel-text-secondary)" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="86" y="23" width="72" height="84" rx="16" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeWidth="2.8" />
        <circle cx="122" cy="58" r="17" fill="var(--yodel-beacon)" fillOpacity="0.22" stroke="var(--yodel-beacon)" strokeWidth="2.4" />
        <circle cx="122" cy="58" r="6.5" fill="var(--yodel-beacon)" />
        <path d="M 105 42 a22 22 0 0 1 34 0" fill="none" stroke="var(--yodel-beacon)" strokeWidth="2" strokeLinecap="round" opacity="0.72" />
        <line x1="104" y1="88" x2="140" y2="88" stroke="var(--yodel-text-secondary)" strokeWidth="2.4" strokeLinecap="round" />
        <line x1="110" y1="95" x2="134" y2="95" stroke="var(--yodel-text-secondary)" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />

        <text x="122" y="135" textAnchor="middle" fill="var(--yodel-text)" fontSize="14.5" fontWeight="900">
          LoRa Puck / Yodel Pod
        </text>
        <text x="122" y="154" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="10.2" fontFamily="monospace" fontWeight="800">
          T1000-E (LR1110) / SX1262
        </text>
        <text x="122" y="170" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9.4" fontFamily="monospace">
          915 MHz SF7/500k · CAD SF10
        </text>
      </g>

      {/* WIRED AUDIO CONNECTOR */}
      <WiredAudioBridge x1={586} x2={690} y={149} />

      {/* NODE 3: WIRED HEADSET (POD ON-CHIP WAKE + INLINE PTT) */}
      <g transform="translate(690, 56)">
        <rect
          x="0"
          y="0"
          width="408"
          height="186"
          rx="22"
          fill="var(--yodel-surface)"
          stroke="var(--yodel-repaired)"
          strokeOpacity="0.75"
          strokeWidth="2"
        />
        <circle cx="88" cy="84" r="46" fill="var(--yodel-repaired)" fillOpacity="0.09" />

        {/* Helmet + Wired Speaker Cup + Boom Mic */}
        <g transform="translate(26, 26)">
          <path
            d="M 12 66 C 12 30 35 10 65 10 C 93 10 109 27 109 54 V 69 C 109 78 102 84 92 84 H 77 L 64 71 H 32 C 19 71 12 70 12 66 Z"
            fill="var(--yodel-panel)"
            stroke="var(--yodel-text)"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <path d="M 31 25 C 46 16 70 15 88 23" fill="none" stroke="var(--yodel-text-secondary)" strokeOpacity="0.55" strokeWidth="2.1" strokeLinecap="round" />
          <path
            d="M 68 36 H 105 C 108 45 108 55 104 62 H 70 C 61 62 56 56 56 49 C 56 42 61 36 68 36 Z"
            fill="var(--yodel-beacon)"
            fillOpacity="0.28"
            stroke="var(--yodel-beacon)"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <line x1="68" y1="44" x2="84" y2="44" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="2" strokeLinecap="round" />
          <line x1="15" y1="48" x2="56" y2="49" stroke="var(--yodel-text-secondary)" strokeWidth="5" strokeLinecap="round" />
          <circle cx="39" cy="67" r="13.5" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeWidth="2.5" />
          <circle cx="39" cy="67" r="4.8" fill="var(--yodel-beacon)" />
          <path d="M 39 80.5 V 100 Q 39 112 25 112 H 0" fill="none" stroke="var(--yodel-beacon)" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M 50 76 Q 70 92 92 88" fill="none" stroke="var(--yodel-repaired)" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="95" cy="88" r="4" fill="var(--yodel-repaired)" />
        </g>

        <text x="160" y="48" fill="var(--yodel-repaired)" fontSize="10" fontFamily="monospace" fontWeight="900" letterSpacing="0.8">
          WIRED TO YODEL POD DSP
        </text>
        <text x="160" y="73" fill="var(--yodel-text)" fontSize="17" fontWeight="900">
          Wired Headset
        </text>
        <text x="160" y="93" fill="var(--yodel-text-secondary)" fontSize="10.8" fontFamily="monospace">
          Helmet kit · Headband · 3.5 mm TRRS
        </text>

        <rect x="160" y="109" width="226" height="24" rx="12" fill="var(--yodel-beacon)" fillOpacity="0.16" stroke="var(--yodel-beacon)" strokeOpacity="0.6" />
        <text x="273" y="125" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="10.2" fontFamily="monospace" fontWeight="900">
          ✓ ON-CHIP NEURAL WAKE WORDS
        </text>

        <rect x="160" y="140" width="226" height="24" rx="12" fill="var(--yodel-live)" fillOpacity="0.14" stroke="var(--yodel-live)" strokeOpacity="0.55" />
        <text x="273" y="156" textAnchor="middle" fill="var(--yodel-live)" fontSize="10.2" fontFamily="monospace" fontWeight="900">
          ✓ INLINE PTT + -18 dB A2DP DUCK
        </text>
      </g>

      {/* BOTTOM LEFT: 915 MHz RF MESH RADIATING FROM PUCK */}
      <g>
        <line x1="464" y1="242" x2="464" y2="282" stroke="var(--yodel-beacon)" strokeWidth="3" markerEnd="url(#s1-rf)" />
        <rect
          x="22"
          y="286"
          width="564"
          height="82"
          rx="18"
          fill="var(--yodel-beacon)"
          fillOpacity="0.11"
          stroke="var(--yodel-beacon)"
          strokeOpacity="0.72"
          strokeWidth="2"
        />
        <g transform="translate(84, 327)">
          <circle cx="0" cy="0" r="5.5" fill="var(--yodel-beacon)" />
          <path d="M 13 -13 a19 19 0 0 1 0 26" fill="none" stroke="var(--yodel-beacon)" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M 22 -21 a30 30 0 0 1 0 42" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.9" strokeLinecap="round" opacity="0.6" />
          <path d="M -13 -13 a19 19 0 0 0 0 26" fill="none" stroke="var(--yodel-beacon)" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M -22 -21 a30 30 0 0 0 0 42" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.9" strokeLinecap="round" opacity="0.6" />
        </g>

        <text x="142" y="314" fill="var(--yodel-beacon)" fontSize="11" fontFamily="monospace" fontWeight="900" letterSpacing="0.7">
          915 MHz RF MESH · LIVE VOICE + SELECTIVE-NACK REPAIR
        </text>
        <text x="142" y="337" fill="var(--yodel-text)" fontSize="13.5" fontWeight="800">
          60 ms Opus frames · Blind multi-hop relays (zero crew key)
        </text>
        <text x="142" y="355" fill="var(--yodel-text-secondary)" fontSize="10.2" fontFamily="monospace">
          GPS beacons · Rally pins · Offline transcripts · Zero cell towers
        </text>
      </g>

      {/* BOTTOM RIGHT: OR ANY BLUETOOTH HEADSET (STEREO A2DP + PUCK/PHONE PTT) */}
      <g>
        <rect x="614" y="313" width="52" height="28" rx="14" fill="var(--yodel-surface)" stroke="var(--yodel-border)" strokeWidth="1.8" />
        <text x="640" y="331" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="10.8" fontFamily="monospace" fontWeight="900">
          OR
        </text>

        <rect
          x="690"
          y="286"
          width="408"
          height="82"
          rx="18"
          fill="var(--yodel-surface)"
          stroke="var(--yodel-repaired)"
          strokeOpacity="0.58"
          strokeWidth="1.8"
          strokeDasharray="6 4"
        />
        <text x="712" y="314" fill="var(--yodel-repaired)" fontSize="10.5" fontFamily="monospace" fontWeight="900" letterSpacing="0.7">
          OR USE ANY BLUETOOTH HEADSET (A2DP)
        </text>
        <text x="712" y="337" fill="var(--yodel-text)" fontSize="13.2" fontWeight="800">
          Push PTT on the LoRa Puck or Mobile Phone
        </text>
        <text x="712" y="355" fill="var(--yodel-text-secondary)" fontSize="9.5" fontFamily="monospace">
          Stereo A2DP · Zero HFP mono drop · Mic closed when idle
        </text>
      </g>
    </svg>
  );
}

/* ============================================================================
   SLIDE 2: HYBRID BACKHAUL (2 UNIFIED NODE BOXES + RIDGE OBSTRUCTION + WSS:// BRIDGE)
   ============================================================================ */
function TechnicalNodeBox({
  x,
  y,
  title,
  side,
  status,
  showFeed = false,
}: {
  x: number;
  y: number;
  title: string;
  side: string;
  status: string;
  showFeed?: boolean;
}) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect
        x="0"
        y="0"
        width="268"
        height="176"
        rx="22"
        fill="var(--yodel-surface)"
        stroke="var(--yodel-live)"
        strokeOpacity="0.72"
        strokeWidth="2"
      />
      <text x="20" y="28" fill="var(--yodel-text-secondary)" fontSize="10" fontFamily="monospace" fontWeight="900" letterSpacing="0.7">
        {side}
      </text>
      <text x="248" y="28" textAnchor="end" fill="var(--yodel-live)" fontSize="10" fontFamily="monospace" fontWeight="900">
        {status}
      </text>

      <g transform="translate(26, 42)">
        {/* Phone */}
        <rect x="0" y="0" width="58" height="86" rx="10" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="2.2" />
        <line x1="20" y1="8" x2="38" y2="8" stroke="var(--yodel-text-secondary)" strokeWidth="2" strokeLinecap="round" />
        {showFeed ? (
          <>
            <rect x="9" y="17" width="40" height="11" rx="3" fill="var(--yodel-live)" fillOpacity="0.86" />
            <rect x="9" y="33" width="28" height="8" rx="2.5" fill="var(--yodel-repaired)" fillOpacity="0.72" />
            <rect x="9" y="46" width="40" height="8" rx="2.5" fill="var(--yodel-panel)" />
            <rect x="9" y="60" width="40" height="16" rx="4" fill="var(--yodel-live)" />
          </>
        ) : (
          <>
            <rect x="11" y="21" width="4.5" height="13" rx="2" fill="var(--yodel-repaired)" />
            <rect x="19" y="16" width="4.5" height="24" rx="2" fill="var(--yodel-beacon)" />
            <rect x="27" y="19" width="4.5" height="18" rx="2" fill="var(--yodel-beacon)" />
            <rect x="35" y="14" width="4.5" height="28" rx="2" fill="var(--yodel-live)" />
            <rect x="43" y="20" width="4.5" height="15" rx="2" fill="var(--yodel-repaired)" />
            <rect x="9" y="54" width="40" height="22" rx="5.5" fill="var(--yodel-live)" />
            <circle cx="29" cy="65" r="4.2" fill="#0b1016" fillOpacity="0.3" />
          </>
        )}

        {/* BLE link */}
        <line x1="64" y1="44" x2="108" y2="44" stroke="var(--yodel-repaired)" strokeWidth="2.2" strokeDasharray="4 3" />
        <rect x="72" y="34" width="28" height="19" rx="5.5" fill="var(--yodel-bg)" stroke="var(--yodel-repaired)" strokeWidth="1.4" />
        <text x="86" y="46.8" textAnchor="middle" fill="var(--yodel-repaired)" fontSize="9.2" fontFamily="monospace" fontWeight="900">
          BLE
        </text>

        {/* LoRa Puck (Standby) */}
        <g transform="translate(114, 6)" opacity="0.82">
          <path d="M 20 6 C 20 -2 38 -2 38 6" fill="none" stroke="var(--yodel-text-secondary)" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="0" y="7" width="58" height="70" rx="13" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeWidth="2.2" />
          <circle cx="29" cy="35" r="13" fill="var(--yodel-beacon)" fillOpacity="0.18" stroke="var(--yodel-beacon)" strokeWidth="2" />
          <circle cx="29" cy="35" r="4.8" fill="var(--yodel-beacon)" />
          <line x1="16" y1="60" x2="42" y2="60" stroke="var(--yodel-text-secondary)" strokeWidth="2.2" strokeLinecap="round" />
        </g>

        {/* Mini Headset badge */}
        <g transform="translate(182, 17)">
          <circle cx="16" cy="27" r="15.5" fill="var(--yodel-bg)" stroke="var(--yodel-repaired)" strokeOpacity="0.55" strokeWidth="1.5" />
          <path d="M 8 32 C 8 23 13 18 20 18 C 26 18 29 22 29 28 V 32 C 29 34 27 35 25 35 H 13 C 9 35 8 34 8 32 Z" fill="var(--yodel-panel)" stroke="var(--yodel-text)" strokeWidth="1.4" />
          <rect x="20" y="24" width="9" height="6" rx="2" fill="var(--yodel-beacon)" fillOpacity="0.4" stroke="var(--yodel-beacon)" strokeWidth="1.1" />
        </g>
      </g>

      <text x="134" y="150" textAnchor="middle" fill="var(--yodel-text)" fontSize="13.8" fontWeight="900">
        {title} · Phone + LoRa Puck
      </text>
      <text x="134" y="166" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9.2" fontFamily="monospace">
        915 MHz Standby · wss:// Active
      </text>
    </g>
  );
}

function Slide2HybridBackhaul() {
  return (
    <svg
      viewBox="0 0 1120 365"
      className="h-auto w-full"
      role="img"
      aria-label="Hybrid backhaul topology: Direct 915 MHz LoRa link between West and East Phone + Puck nodes is blocked by a ridge, while both phones seamlessly bridge the exact same AES-256-GCM packets over Cell or Wi-Fi via Yodel Cloud or self-hosted yodel-base"
    >
      <defs>
        <marker id="s2-live" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-live)" />
        </marker>
      </defs>

      {/* ACTIVE TOP WSS:// BACKHAUL LANE */}
      <g>
        <path
          d="M 186 138 L 186 64 Q 186 48 202 48 L 368 48"
          fill="none"
          stroke="var(--yodel-live)"
          strokeWidth="3"
          markerStart="url(#s2-live)"
          markerEnd="url(#s2-live)"
        />
        <rect x="218" y="34" width="118" height="27" rx="13.5" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeWidth="1.6" />
        <text x="277" y="51.5" textAnchor="middle" fill="var(--yodel-live)" fontSize="10.2" fontFamily="monospace" fontWeight="900">
          5G / WI-FI WSS
        </text>

        <path
          d="M 752 48 L 918 48 Q 934 48 934 64 L 934 138"
          fill="none"
          stroke="var(--yodel-live)"
          strokeWidth="3"
          markerStart="url(#s2-live)"
          markerEnd="url(#s2-live)"
        />
        <rect x="784" y="34" width="118" height="27" rx="13.5" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeWidth="1.6" />
        <text x="843" y="51.5" textAnchor="middle" fill="var(--yodel-live)" fontSize="10.2" fontFamily="monospace" fontWeight="900">
          5G / WI-FI WSS
        </text>

        {/* Center Server Node */}
        <rect x="378" y="12" width="364" height="74" rx="18" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeWidth="2.2" />
        <rect x="394" y="25" width="48" height="48" rx="12" fill="var(--yodel-live)" fillOpacity="0.14" stroke="var(--yodel-live)" strokeOpacity="0.55" />
        <path
          d="M 407 49 H 430 A 5.2 5.2 0 0 0 430.8 38.8 A 7.4 7.4 0 0 0 416.2 37 A 5.7 5.7 0 0 0 409 42.6 A 5.2 5.2 0 0 0 407 49 Z"
          fill="none"
          stroke="var(--yodel-live)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect x="407" y="54" width="23" height="5" rx="1.5" fill="var(--yodel-live)" fillOpacity="0.9" />
        <rect x="407" y="61" width="23" height="5" rx="1.5" fill="var(--yodel-live)" fillOpacity="0.55" />

        <text x="456" y="36" fill="var(--yodel-live)" fontSize="9.8" fontFamily="monospace" fontWeight="900" letterSpacing="0.7">
          ACTIVE BACKHAUL · AUTO-BRIDGED
        </text>
        <text x="456" y="56" fill="var(--yodel-text)" fontSize="14.5" fontWeight="900">
          Yodel Cloud or Self-Host Base
        </text>
        <text x="456" y="72" fill="var(--yodel-text-secondary)" fontSize="9.8" fontFamily="monospace">
          Zero-knowledge wss:// · E2E encrypted
        </text>
      </g>

      {/* WEST NODE */}
      <TechnicalNodeBox x={52} y={146} title="Node A" side="WEST SECTOR" status="5G UPLINK ✓" />

      {/* CENTER TERRAIN OBSTRUCTION */}
      <g>
        <line x1="330" y1="234" x2="444" y2="234" stroke="var(--yodel-beacon)" strokeWidth="2.8" strokeDasharray="6 5" opacity="0.62" />
        <line x1="676" y1="234" x2="790" y2="234" stroke="var(--yodel-beacon)" strokeWidth="2.8" strokeDasharray="6 5" opacity="0.62" />

        <polygon points="418,300 496,174 544,230 612,156 702,300" fill="var(--yodel-panel)" stroke="var(--yodel-border)" strokeWidth="2" strokeLinejoin="round" />
        <polygon points="456,300 560,124 664,300" fill="var(--yodel-surface)" stroke="var(--yodel-text-secondary)" strokeOpacity="0.7" strokeWidth="2.2" strokeLinejoin="round" />
        <polygon points="527,180 560,124 593,180 575,168 560,184 545,168" fill="var(--yodel-text)" fillOpacity="0.22" />

        <circle cx="560" cy="234" r="20" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeWidth="2.6" />
        <path d="M 552 226 L 568 242 M 568 226 L 552 242" stroke="var(--yodel-beacon)" strokeWidth="3" strokeLinecap="round" />

        <rect x="462" y="305" width="196" height="25" rx="12.5" fill="var(--yodel-beacon)" fillOpacity="0.16" stroke="var(--yodel-beacon)" strokeOpacity="0.6" />
        <text x="560" y="321" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="10" fontFamily="monospace" fontWeight="900">
          RF LINE-OF-SIGHT SEVERED
        </text>
      </g>

      {/* EAST NODE */}
      <TechnicalNodeBox x={800} y={146} title="Node B" side="EAST SECTOR" status="BRIDGED ✓" showFeed />

      <text x="560" y="354" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="11" fontFamily="monospace">
        Same AES-256-GCM room key · Packet-ID dedup across RF &amp; IP · Zero manual channel switching
      </text>
    </svg>
  );
}

/* ============================================================================
   SLIDE 3: 4 FIELD NODES (2× 915 MHz LORA + 2× CELL WSS://) + SELF-HOSTED HOME BASE + @SCOUT
   ============================================================================ */
function FieldNodeTile({
  x,
  y,
  name,
  badge,
  withPuck,
  accent,
}: {
  x: number;
  y: number;
  name: string;
  badge: string;
  withPuck: boolean;
  accent: string;
}) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x="0" y="0" width="180" height="82" rx="14" fill="var(--yodel-surface)" stroke={accent} strokeOpacity="0.6" strokeWidth="1.6" />

      <g transform={withPuck ? "translate(28, 12)" : "translate(46, 12)"}>
        <path
          d="M 2 24 C 2 12 10 5 20 5 C 29 5 35 11 35 20 V 26 C 35 29 32 31 29 31 H 23 L 19 26 H 8 C 4 26 2 25 2 24 Z"
          fill="var(--yodel-panel)"
          stroke="var(--yodel-text)"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <rect x="21" y="13" width="13" height="9" rx="3" fill="var(--yodel-beacon)" fillOpacity="0.35" stroke="var(--yodel-beacon)" strokeWidth="1.3" />
        <circle cx="11" cy="25" r="4.5" fill="var(--yodel-bg)" stroke="var(--yodel-repaired)" strokeWidth="1.6" />

        <g transform="translate(46, 1)">
          <rect x="0" y="0" width="22" height="36" rx="4.5" fill="var(--yodel-bg)" stroke="var(--yodel-text)" strokeWidth="1.7" />
          <circle cx="11" cy="22" r="4.5" fill={accent} />
          <line x1="7" y1="6" x2="15" y2="6" stroke="var(--yodel-text-secondary)" strokeWidth="1.4" strokeLinecap="round" />
        </g>

        {withPuck && (
          <g transform="translate(78, 5)">
            <rect x="0" y="0" width="22" height="30" rx="5.5" fill="var(--yodel-beacon)" fillOpacity="0.18" stroke="var(--yodel-beacon)" strokeWidth="1.7" />
            <circle cx="11" cy="13" r="3.8" fill="var(--yodel-beacon)" />
            <line x1="6" y1="23" x2="16" y2="23" stroke="var(--yodel-beacon)" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        )}
      </g>

      <line x1="14" y1="54" x2="166" y2="54" stroke="var(--yodel-border)" strokeOpacity="0.65" strokeWidth="1" />
      <text x="14" y="71" fill="var(--yodel-text)" fontSize="11.8" fontWeight="900">
        {name}
      </text>
      <text x="166" y="71" textAnchor="end" fill={accent} fontSize="9.4" fontFamily="monospace" fontWeight="900">
        {badge}
      </text>
    </g>
  );
}

function Slide3TeamHomeBase() {
  return (
    <svg
      viewBox="0 0 1120 374"
      className="h-auto w-full"
      role="img"
      aria-label="Full crew and Home Base topology: Four nodes across mixed 915 MHz LoRa and cellular wss:// transports all sharing one unified #main chat, bridged by a self-hosted Yodel Home Base station and @scout AI bot"
    >
      <defs>
        <marker id="s3-beacon" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-beacon)" />
        </marker>
        <marker id="s3-live" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-live)" />
        </marker>
        <marker id="s3-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-repaired)" />
        </marker>
      </defs>

      {/* LEFT PANEL: ONE UNIFIED #MAIN CHAT SPANNING ALL 4 NODES */}
      <rect
        x="16"
        y="12"
        width="544"
        height="332"
        rx="20"
        fill="var(--yodel-surface)"
        fillOpacity="0.45"
        stroke="var(--yodel-repaired)"
        strokeOpacity="0.6"
        strokeWidth="1.8"
      />
      {/* Unified #main Chat Header Pill */}
      <rect
        x="30"
        y="22"
        width="216"
        height="22"
        rx="11"
        fill="var(--yodel-repaired)"
        fillOpacity="0.16"
        stroke="var(--yodel-repaired)"
        strokeOpacity="0.6"
      />
      <text x="138" y="36.5" textAnchor="middle" fill="var(--yodel-repaired)" fontSize="9.8" fontFamily="monospace" fontWeight="900" letterSpacing="0.7">
        #MAIN · 1 SHARED CHAT (4/4)
      </text>
      <text x="546" y="36.5" textAnchor="end" fill="var(--yodel-text-secondary)" fontSize="9.5" fontFamily="monospace" fontWeight="700">
        MIXED RF + CELL TRANSPORTS
      </text>

      {/* TOP SECTOR: OFF-GRID 915 MHz LORA */}
      <g>
        <rect x="30" y="54" width="516" height="114" rx="15" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeOpacity="0.5" strokeWidth="1.4" />
        <text x="44" y="72" fill="var(--yodel-beacon)" fontSize="9.4" fontFamily="monospace" fontWeight="900">
          OFF-GRID RIDGE · 915 MHz LORA
        </text>
        <text x="532" y="72" textAnchor="end" fill="var(--yodel-repaired)" fontSize="9" fontFamily="monospace" fontWeight="800">
          IN #MAIN
        </text>

        <FieldNodeTile x={44} y={79} name="Node 1" badge="T1000-E RF" withPuck accent="var(--yodel-beacon)" />

        <line x1="230" y1="120" x2="346" y2="120" stroke="var(--yodel-beacon)" strokeWidth="2.8" markerStart="url(#s3-beacon)" markerEnd="url(#s3-beacon)" />
        <rect x="244" y="96" width="88" height="20" rx="10" fill="var(--yodel-beacon)" fillOpacity="0.18" stroke="var(--yodel-beacon)" strokeOpacity="0.6" />
        <text x="288" y="110" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="9.4" fontFamily="monospace" fontWeight="900">
          915 MHz RF
        </text>

        <FieldNodeTile x={352} y={79} name="Node 2" badge="T1000-E RF" withPuck accent="var(--yodel-beacon)" />
      </g>

      {/* BOTTOM SECTOR: CELLULAR / WI-FI WSS */}
      <g>
        <rect x="30" y="178" width="516" height="114" rx="15" fill="var(--yodel-bg)" stroke="var(--yodel-live)" strokeOpacity="0.5" strokeWidth="1.4" />
        <text x="44" y="196" fill="var(--yodel-live)" fontSize="9.4" fontFamily="monospace" fontWeight="900">
          LOWER SECTOR · CELLULAR / WI-FI WSS://
        </text>
        <text x="532" y="196" textAnchor="end" fill="var(--yodel-repaired)" fontSize="9" fontFamily="monospace" fontWeight="800">
          IN #MAIN
        </text>

        <FieldNodeTile x={44} y={203} name="Node 3" badge="5G / WSS" withPuck={false} accent="var(--yodel-live)" />

        <line x1="230" y1="244" x2="346" y2="244" stroke="var(--yodel-live)" strokeWidth="2.6" strokeDasharray="5 4" markerStart="url(#s3-live)" markerEnd="url(#s3-live)" />
        <rect x="246" y="220" width="84" height="20" rx="10" fill="var(--yodel-live)" fillOpacity="0.16" stroke="var(--yodel-live)" strokeOpacity="0.6" />
        <text x="288" y="234" textAnchor="middle" fill="var(--yodel-live)" fontSize="9.4" fontFamily="monospace" fontWeight="900">
          WSS:// IP
        </text>

        <FieldNodeTile x={352} y={203} name="Node 4" badge="5G / WSS" withPuck={false} accent="var(--yodel-live)" />
      </g>

      {/* UNIFIED SHARED CHAT SYNC BAR INSIDE THE LEFT PANEL */}
      <rect
        x="30"
        y="302"
        width="516"
        height="30"
        rx="10"
        fill="var(--yodel-repaired)"
        fillOpacity="0.12"
        stroke="var(--yodel-repaired)"
        strokeOpacity="0.5"
      />
      <text x="288" y="321" textAnchor="middle" fill="var(--yodel-text)" fontSize="10.4" fontFamily="monospace" fontWeight="900">
        SHARED #MAIN STREAM: Node 1 ⇄ Node 2 ⇄ Node 3 ⇄ Node 4 ⇄ @scout
      </text>

      {/* CENTER BRIDGE LANES (CONVERGING INTO HOME BASE #MAIN BRIDGE) */}
      <g>
        <line x1="566" y1="114" x2="714" y2="114" stroke="var(--yodel-beacon)" strokeWidth="3" markerStart="url(#s3-beacon)" markerEnd="url(#s3-beacon)" />
        <rect x="577" y="84" width="128" height="24" rx="12" fill="var(--yodel-surface)" stroke="var(--yodel-beacon)" strokeWidth="1.6" />
        <text x="641" y="100" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="9.5" fontFamily="monospace" fontWeight="900">
          #MAIN · LORA RF
        </text>
        <text x="641" y="134" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9.6" fontFamily="monospace">
          Roof Yagi / Relay
        </text>

        <line x1="566" y1="238" x2="714" y2="238" stroke="var(--yodel-live)" strokeWidth="2.8" strokeDasharray="6 4" markerStart="url(#s3-live)" markerEnd="url(#s3-live)" />
        <rect x="580" y="208" width="122" height="24" rx="12" fill="var(--yodel-surface)" stroke="var(--yodel-live)" strokeWidth="1.6" />
        <text x="641" y="224" textAnchor="middle" fill="var(--yodel-live)" fontSize="9.5" fontFamily="monospace" fontWeight="900">
          #MAIN · WSS://
        </text>
        <text x="641" y="258" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="9.6" fontFamily="monospace">
          TLS Encrypted
        </text>
      </g>

      {/* RIGHT PANEL: SELF-HOSTED YODEL HOME BASE */}
      <g transform="translate(722, 12)">
        <rect x="0" y="0" width="382" height="332" rx="20" fill="var(--yodel-surface)" stroke="var(--yodel-repaired)" strokeOpacity="0.75" strokeWidth="2" />

        <rect x="20" y="18" width="42" height="42" rx="12" fill="var(--yodel-repaired)" fillOpacity="0.14" stroke="var(--yodel-repaired)" strokeOpacity="0.55" />
        <path d="M 30 41 L 41 30 L 52 41 M 33 39 V 50 H 49 V 39" fill="none" stroke="var(--yodel-repaired)" strokeWidth="2.2" strokeLinejoin="round" />
        <text x="74" y="36" fill="var(--yodel-text)" fontSize="15.5" fontWeight="900">
          Yodel Home Base
        </text>
        <text x="74" y="53" fill="var(--yodel-repaired)" fontSize="9.6" fontFamily="monospace" fontWeight="800">
          UNITES RF + CELL INTO 1 #MAIN CHAT
        </text>

        <g transform="translate(20, 74)">
          <rect x="0" y="0" width="152" height="66" rx="14" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeOpacity="0.65" strokeWidth="1.5" />
          <circle cx="20" cy="23" r="5.5" fill="var(--yodel-beacon)" />
          <text x="33" y="27" fill="var(--yodel-text)" fontSize="12" fontWeight="900">USB LoRa Radio</text>
          <text x="16" y="49" fill="var(--yodel-text-secondary)" fontSize="9.6" fontFamily="monospace">T1000-E Gateway</text>

          <line x1="158" y1="33" x2="184" y2="33" stroke="var(--yodel-repaired)" strokeWidth="2.2" markerStart="url(#s3-cyan)" markerEnd="url(#s3-cyan)" />

          <rect x="190" y="0" width="152" height="66" rx="14" fill="var(--yodel-bg)" stroke="var(--yodel-live)" strokeOpacity="0.65" strokeWidth="1.5" />
          <circle cx="210" cy="23" r="5.5" fill="var(--yodel-live)" />
          <text x="223" y="27" fill="var(--yodel-text)" fontSize="12" fontWeight="900">#main Bridge</text>
          <text x="206" y="49" fill="var(--yodel-text-secondary)" fontSize="9.6" fontFamily="monospace">RF ⇄ WSS + NACK</text>
        </g>

        {/* Compact AI Agent Row (no noisy quote bubble) */}
        <g transform="translate(20, 154)">
          <rect x="0" y="0" width="342" height="54" rx="14" fill="var(--yodel-bg)" stroke="var(--yodel-repairing)" strokeOpacity="0.65" strokeWidth="1.6" />
          <circle cx="26" cy="27" r="10" fill="var(--yodel-repairing)" fillOpacity="0.2" stroke="var(--yodel-repairing)" strokeWidth="1.6" />
          <circle cx="26" cy="27" r="3.6" fill="var(--yodel-repairing)" />
          <text x="46" y="24" fill="var(--yodel-repairing)" fontSize="10.8" fontFamily="monospace" fontWeight="900">
            AI AGENT · @SCOUT
          </text>
          <text x="46" y="40" fill="var(--yodel-text-secondary)" fontSize="9.6" fontFamily="monospace">
            Weather · GPS · Missed-clip recaps
          </text>
          <rect x="256" y="16" width="72" height="22" rx="11" fill="var(--yodel-repaired)" fillOpacity="0.16" stroke="var(--yodel-repaired)" strokeOpacity="0.55" />
          <text x="292" y="30.5" textAnchor="middle" fill="var(--yodel-repaired)" fontSize="9.2" fontFamily="monospace" fontWeight="900">
            #MAIN / DM
          </text>
        </g>

        {/* Unified 1-Chat Room Hub */}
        <g transform="translate(20, 222)">
          <rect x="0" y="0" width="342" height="90" rx="14" fill="var(--yodel-repaired)" fillOpacity="0.1" stroke="var(--yodel-repaired)" strokeOpacity="0.65" strokeWidth="1.6" />
          <text x="16" y="24" fill="var(--yodel-repaired)" fontSize="10" fontFamily="monospace" fontWeight="900" letterSpacing="0.7">
            #MAIN · 1 SHARED CHANNEL (ALL 4 NODES)
          </text>
          <text x="16" y="42" fill="var(--yodel-text-secondary)" fontSize="9.6" fontFamily="monospace">
            Every voice clip &amp; transcript syncs across RF + 5G:
          </text>

          {/* 4 Participant Pills + Bot Pill */}
          <rect x="16" y="54" width="60" height="22" rx="6" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeOpacity="0.7" />
          <text x="46" y="68.5" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="9.2" fontFamily="monospace" fontWeight="900">Node 1</text>

          <rect x="82" y="54" width="60" height="22" rx="6" fill="var(--yodel-bg)" stroke="var(--yodel-beacon)" strokeOpacity="0.7" />
          <text x="112" y="68.5" textAnchor="middle" fill="var(--yodel-beacon)" fontSize="9.2" fontFamily="monospace" fontWeight="900">Node 2</text>

          <rect x="148" y="54" width="60" height="22" rx="6" fill="var(--yodel-bg)" stroke="var(--yodel-live)" strokeOpacity="0.7" />
          <text x="178" y="68.5" textAnchor="middle" fill="var(--yodel-live)" fontSize="9.2" fontFamily="monospace" fontWeight="900">Node 3</text>

          <rect x="214" y="54" width="60" height="22" rx="6" fill="var(--yodel-bg)" stroke="var(--yodel-live)" strokeOpacity="0.7" />
          <text x="244" y="68.5" textAnchor="middle" fill="var(--yodel-live)" fontSize="9.2" fontFamily="monospace" fontWeight="900">Node 4</text>

          <rect x="280" y="54" width="48" height="22" rx="6" fill="var(--yodel-bg)" stroke="var(--yodel-repairing)" strokeOpacity="0.7" />
          <text x="304" y="68.5" textAnchor="middle" fill="var(--yodel-repairing)" fontSize="8.8" fontFamily="monospace" fontWeight="900">@scout</text>
        </g>
      </g>

      <text x="560" y="364" textAnchor="middle" fill="var(--yodel-text-secondary)" fontSize="10.6" fontFamily="monospace">
        One encrypted #main channel — any voice clip or transcript from RF, 5G, or @scout reaches all 4 clients
      </text>
    </svg>
  );
}
