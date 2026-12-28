export function HeroMeshDiagram() {
  return (
    <div className="mt-8 border-t border-[var(--yodel-border)]/80 pt-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
          How It Connects · End-to-End Encrypted Signal Path
        </span>
        <span className="font-mono text-[10px] font-bold text-[var(--yodel-text-secondary)]">
          PHONE ⇄ BLE ⇄ LORA PUCK ⇄ 915 MHz MESH ⇄ LORA PUCK ⇄ BLE ⇄ PHONE
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-4 sm:px-5">
        <svg
          viewBox="0 0 920 176"
          className="h-auto w-full"
          role="img"
          aria-label="Yodel mesh signal path: Phone and headset over Bluetooth to LoRa puck, encrypted 915 MHz LoRa voice and async repair to teammate's LoRa puck, over Bluetooth to teammate's phone and headset, with optional 5G uplink"
        >
          <defs>
            <marker
              id="arrowCyan"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-repaired)" />
            </marker>
            <marker
              id="arrowBeacon"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-beacon)" />
            </marker>
            <marker
              id="arrowLive"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--yodel-live)" />
            </marker>
          </defs>

          {/* Optional 5G / Wi-Fi Direct Uplink Arc (Phone A <-> Phone B) */}
          <path
            d="M 86 28 Q 460 -6 834 28"
            fill="none"
            stroke="var(--yodel-live)"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            opacity="0.65"
            markerStart="url(#arrowLive)"
            markerEnd="url(#arrowLive)"
          />
          <rect
            x="342"
            y="3"
            width="236"
            height="20"
            rx="10"
            fill="var(--yodel-surface)"
            stroke="var(--yodel-live)"
            strokeOpacity="0.45"
            strokeWidth="1"
          />
          <text
            x="460"
            y="16.5"
            textAnchor="middle"
            fill="var(--yodel-live)"
            fontSize="9.5"
            fontFamily="monospace"
            fontWeight="800"
          >
            OPTIONAL 5G / WI-FI UPLINK (WHEN IN CELL)
          </text>

          {/* NODE 1: PHONE A */}
          <g transform="translate(18, 42)">
            <rect
              x="0"
              y="0"
              width="136"
              height="96"
              rx="14"
              fill="var(--yodel-surface)"
              stroke="var(--yodel-border)"
              strokeWidth="1.5"
            />
            {/* Phone glyph */}
            <rect
              x="53"
              y="12"
              width="30"
              height="44"
              rx="5"
              fill="var(--yodel-bg)"
              stroke="var(--yodel-text)"
              strokeWidth="1.8"
            />
            <circle cx="68" cy="34" r="6" fill="var(--yodel-beacon)" />
            <line
              x1="62"
              y1="17"
              x2="74"
              y2="17"
              stroke="var(--yodel-text-secondary)"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            {/* Headset badge */}
            <path
              d="M 94 28 v-3 a6 6 0 0 1 12 0 v3"
              fill="none"
              stroke="var(--yodel-repaired)"
              strokeWidth="1.6"
            />
            <rect x="92" y="27" width="3.5" height="6" rx="1.5" fill="var(--yodel-repaired)" />
            <rect x="104.5" y="27" width="3.5" height="6" rx="1.5" fill="var(--yodel-repaired)" />

            <text
              x="68"
              y="72"
              textAnchor="middle"
              fill="var(--yodel-text)"
              fontSize="11.5"
              fontWeight="800"
            >
              Phone + Headset
            </text>
            <text
              x="68"
              y="86"
              textAnchor="middle"
              fill="var(--yodel-text-secondary)"
              fontSize="9"
              fontFamily="monospace"
            >
              Opus 8k · RNNoise
            </text>
          </g>

          {/* LINK 1: BLE A */}
          <g>
            <line
              x1="160"
              y1="90"
              x2="216"
              y2="90"
              stroke="var(--yodel-repaired)"
              strokeWidth="2"
              strokeDasharray="4 3"
              markerStart="url(#arrowCyan)"
              markerEnd="url(#arrowCyan)"
            />
            <rect
              x="169"
              y="66"
              width="38"
              height="16"
              rx="5"
              fill="var(--yodel-surface)"
              stroke="var(--yodel-repaired)"
              strokeOpacity="0.45"
            />
            <text
              x="188"
              y="77.5"
              textAnchor="middle"
              fill="var(--yodel-repaired)"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="800"
            >
              BLE
            </text>
          </g>

          {/* NODE 2: LORA PUCK A */}
          <g transform="translate(222, 42)">
            <rect
              x="0"
              y="0"
              width="126"
              height="96"
              rx="14"
              fill="var(--yodel-surface)"
              stroke="var(--yodel-beacon)"
              strokeOpacity="0.65"
              strokeWidth="1.6"
            />
            {/* Card puck glyph */}
            <rect
              x="44"
              y="12"
              width="38"
              height="44"
              rx="7"
              fill="var(--yodel-bg)"
              stroke="var(--yodel-beacon)"
              strokeWidth="1.8"
            />
            <circle cx="63" cy="31" r="6" fill="var(--yodel-beacon)" fillOpacity="0.22" stroke="var(--yodel-beacon)" strokeWidth="1.6" />
            <circle cx="63" cy="31" r="2.2" fill="var(--yodel-beacon)" />
            <line
              x1="54"
              y1="46"
              x2="72"
              y2="46"
              stroke="var(--yodel-text-secondary)"
              strokeWidth="1.6"
              strokeLinecap="round"
            />

            <text
              x="63"
              y="72"
              textAnchor="middle"
              fill="var(--yodel-text)"
              fontSize="11.5"
              fontWeight="800"
            >
              LoRa Puck
            </text>
            <text
              x="63"
              y="86"
              textAnchor="middle"
              fill="var(--yodel-beacon)"
              fontSize="9"
              fontFamily="monospace"
              fontWeight="700"
            >
              T1000-E · 915 MHz
            </text>
          </g>

          {/* CENTER LINK: 915 MHz LoRa RF MESH */}
          <g>
            {/* Subtle radio wave arcs */}
            <path d="M 362 76 a18 18 0 0 1 0 28" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.6" opacity="0.55" />
            <path d="M 370 70 a26 26 0 0 1 0 40" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.4" opacity="0.32" />
            <path d="M 558 76 a18 18 0 0 0 0 28" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.6" opacity="0.55" />
            <path d="M 550 70 a26 26 0 0 0 0 40" fill="none" stroke="var(--yodel-beacon)" strokeWidth="1.4" opacity="0.32" />

            <line
              x1="358"
              y1="90"
              x2="562"
              y2="90"
              stroke="var(--yodel-beacon)"
              strokeWidth="2.5"
              markerStart="url(#arrowBeacon)"
              markerEnd="url(#arrowBeacon)"
            />

            {/* Top Pill: Encrypted LoRa */}
            <rect
              x="384"
              y="56"
              width="152"
              height="22"
              rx="11"
              fill="var(--yodel-beacon)"
              fillOpacity="0.16"
              stroke="var(--yodel-beacon)"
              strokeOpacity="0.6"
            />
            <text
              x="460"
              y="70.5"
              textAnchor="middle"
              fill="var(--yodel-beacon)"
              fontSize="10"
              fontFamily="monospace"
              fontWeight="900"
            >
              915 MHz · AES-256-GCM
            </text>

            {/* Bottom label: Realtime + Async Fallback */}
            <text
              x="460"
              y="112"
              textAnchor="middle"
              fill="var(--yodel-text)"
              fontSize="10"
              fontFamily="monospace"
              fontWeight="800"
            >
              LIVE VOICE + ASYNC REPAIR
            </text>
            <text
              x="460"
              y="126"
              textAnchor="middle"
              fill="var(--yodel-text-secondary)"
              fontSize="9"
              fontFamily="monospace"
            >
              Multi-hop relays · GPS · Captions
            </text>
          </g>

          {/* NODE 3: LORA PUCK B */}
          <g transform="translate(572, 42)">
            <rect
              x="0"
              y="0"
              width="126"
              height="96"
              rx="14"
              fill="var(--yodel-surface)"
              stroke="var(--yodel-beacon)"
              strokeOpacity="0.65"
              strokeWidth="1.6"
            />
            <rect
              x="44"
              y="12"
              width="38"
              height="44"
              rx="7"
              fill="var(--yodel-bg)"
              stroke="var(--yodel-beacon)"
              strokeWidth="1.8"
            />
            <circle cx="63" cy="31" r="6" fill="var(--yodel-beacon)" fillOpacity="0.22" stroke="var(--yodel-beacon)" strokeWidth="1.6" />
            <circle cx="63" cy="31" r="2.2" fill="var(--yodel-beacon)" />
            <line
              x1="54"
              y1="46"
              x2="72"
              y2="46"
              stroke="var(--yodel-text-secondary)"
              strokeWidth="1.6"
              strokeLinecap="round"
            />

            <text
              x="63"
              y="72"
              textAnchor="middle"
              fill="var(--yodel-text)"
              fontSize="11.5"
              fontWeight="800"
            >
              LoRa Puck
            </text>
            <text
              x="63"
              y="86"
              textAnchor="middle"
              fill="var(--yodel-beacon)"
              fontSize="9"
              fontFamily="monospace"
              fontWeight="700"
            >
              T1000-E · 915 MHz
            </text>
          </g>

          {/* LINK 2: BLE B */}
          <g>
            <line
              x1="704"
              y1="90"
              x2="760"
              y2="90"
              stroke="var(--yodel-repaired)"
              strokeWidth="2"
              strokeDasharray="4 3"
              markerStart="url(#arrowCyan)"
              markerEnd="url(#arrowCyan)"
            />
            <rect
              x="713"
              y="66"
              width="38"
              height="16"
              rx="5"
              fill="var(--yodel-surface)"
              stroke="var(--yodel-repaired)"
              strokeOpacity="0.45"
            />
            <text
              x="732"
              y="77.5"
              textAnchor="middle"
              fill="var(--yodel-repaired)"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="800"
            >
              BLE
            </text>
          </g>

          {/* NODE 4: PHONE B */}
          <g transform="translate(766, 42)">
            <rect
              x="0"
              y="0"
              width="136"
              height="96"
              rx="14"
              fill="var(--yodel-surface)"
              stroke="var(--yodel-border)"
              strokeWidth="1.5"
            />
            <rect
              x="53"
              y="12"
              width="30"
              height="44"
              rx="5"
              fill="var(--yodel-bg)"
              stroke="var(--yodel-text)"
              strokeWidth="1.8"
            />
            {/* Incoming message bars on Phone B */}
            <rect x="58" y="22" width="20" height="7" rx="2" fill="var(--yodel-live)" fillOpacity="0.85" />
            <rect x="58" y="32" width="15" height="5" rx="1.5" fill="var(--yodel-repaired)" fillOpacity="0.7" />
            <rect x="58" y="40" width="20" height="5" rx="1.5" fill="var(--yodel-text-secondary)" fillOpacity="0.45" />

            {/* Headset badge */}
            <path
              d="M 94 28 v-3 a6 6 0 0 1 12 0 v3"
              fill="none"
              stroke="var(--yodel-live)"
              strokeWidth="1.6"
            />
            <rect x="92" y="27" width="3.5" height="6" rx="1.5" fill="var(--yodel-live)" />
            <rect x="104.5" y="27" width="3.5" height="6" rx="1.5" fill="var(--yodel-live)" />

            <text
              x="68"
              y="72"
              textAnchor="middle"
              fill="var(--yodel-text)"
              fontSize="11.5"
              fontWeight="800"
            >
              Phone + Headset
            </text>
            <text
              x="68"
              y="86"
              textAnchor="middle"
              fill="var(--yodel-live)"
              fontSize="9"
              fontFamily="monospace"
              fontWeight="700"
            >
              Verified Feed ✓
            </text>
          </g>

          {/* Bottom Caption Line */}
          <text
            x="460"
            y="162"
            textAnchor="middle"
            fill="var(--yodel-text-secondary)"
            fontSize="10"
            fontFamily="monospace"
          >
            Zero cell towers required · Blind relays extend range without your crew key
          </text>
        </svg>
      </div>
    </div>
  );
}
