import { useMemo, useState } from 'react';

interface SamplePoint {
  id: string;
  kind: 'peer' | 'pin';
  label: string;
  dxM: number;
  dyM: number;
  altDeltaM: number;
  lat: number;
  lon: number;
  altM: number;
  color: string;
}

const SAMPLE_PEERS: SamplePoint[] = [
  {
    id: 'audrey',
    kind: 'peer',
    label: 'AUDREY',
    dxM: 344,
    dyM: 389,
    altDeltaM: 38,
    lat: 39.3315,
    lon: -119.881,
    altM: 2558,
    color: '#FBBF24',
  },
  {
    id: 'marco',
    kind: 'peer',
    label: 'MARCO',
    dxM: -410,
    dyM: 190,
    altDeltaM: -24,
    lat: 39.3297,
    lon: -119.8898,
    altM: 2496,
    color: '#2CEAA3',
  },
];

const PIN_PRESETS: SamplePoint[] = [
  {
    id: 'pin-meet',
    kind: 'pin',
    label: 'Meet Point',
    dxM: 155,
    dyM: 200,
    altDeltaM: 20,
    lat: 39.3298,
    lon: -119.8832,
    altM: 2540,
    color: '#FF6A2B',
  },
  {
    id: 'pin-camp',
    kind: 'pin',
    label: 'Staging Area',
    dxM: -210,
    dyM: -310,
    altDeltaM: -45,
    lat: 39.3252,
    lon: -119.8874,
    altM: 2475,
    color: '#FF6A2B',
  },
];

function toHex(bytes: number[]): string {
  return bytes.map((b) => (b & 0xff).toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

function int32Bytes(v: number): number[] {
  return [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
}

function int16Bytes(v: number): number[] {
  return [(v >>> 8) & 0xff, v & 0xff];
}

export function CrewGpsProtocolDemo() {
  const [packetMode, setPacketMode] = useState<'BEACON_GPS' | 'LOCATION_PIN'>('BEACON_GPS');
  const [includeGps, setIncludeGps] = useState(true);
  const [isIdle, setIsIdle] = useState(false);
  const [activePinIdx, setActivePinIdx] = useState(0);
  const [relayView, setRelayView] = useState(false);

  const activePin = PIN_PRESETS[activePinIdx];

  const wireInfo = useMemo(() => {
    const encoder = new TextEncoder();
    if (packetMode === 'BEACON_GPS') {
      const name = 'AUDREY';
      const nameBytes = Array.from(encoder.encode(name));
      const base = [94, nameBytes.length, ...nameBytes];
      const latE7 = Math.round(SAMPLE_PEERS[0].lat * 1e7);
      const lonE7 = Math.round(SAMPLE_PEERS[0].lon * 1e7);
      const flags = (includeGps ? 0x01 : 0x00) | (isIdle ? 0x08 : 0x00);
      const tail =
        flags === 0
          ? []
          : includeGps
            ? [flags, ...int32Bytes(latE7), ...int32Bytes(lonE7), ...int16Bytes(2558)]
            : [flags];
      const plaintext = [...base, ...tail];
      const totalWire = 12 + plaintext.length + 12; // 12B hdr + plaintext + 12B GCM tag
      const flagsHex = `0x${flags.toString(16).toUpperCase().padStart(2, '0')}`;
      const presenceTag = isIdle ? 'IDLE (FLAG_IDLE 0x08 · spectate)' : 'LIVE (autoplay + wake)';
      return {
        typeCode: '4 · BEACON',
        plaintextBytes: plaintext,
        totalWire,
        toaSf7Ms: (22.5 + totalWire * 0.25).toFixed(1),
        summary: includeGps
          ? `Callsign "${name}" · 94% bat · flags=${flagsHex} (${presenceTag}) + encrypted GPS (39.3315, -119.8810, 2558m)`
          : isIdle
            ? `Callsign "${name}" · 94% bat · flags=0x08 (IDLE spectate, GPS opted-out — 0 extra GPS bytes)`
            : `Legacy BEACON: Callsign "${name}" + 94% bat (LIVE, GPS opted-out; backward-compatible)`,
      };
    }

    const labelBytes = Array.from(encoder.encode(activePin.label));
    const latE7 = Math.round(activePin.lat * 1e7);
    const lonE7 = Math.round(activePin.lon * 1e7);
    const plaintext = [...int32Bytes(latE7), ...int32Bytes(lonE7), ...int16Bytes(activePin.altM), labelBytes.length, ...labelBytes];
    const totalWire = 12 + plaintext.length + 12;
    return {
      typeCode: '6 · LOCATION_PIN',
      plaintextBytes: plaintext,
      totalWire,
      toaSf7Ms: (22.5 + totalWire * 0.25).toFixed(1),
      summary: `2× Broadcast Pin "${activePin.label}" @ ${activePin.lat.toFixed(4)}, ${activePin.lon.toFixed(4)} (${activePin.altM}m)`,
    };
  }, [packetMode, includeGps, isIdle, activePin]);

  const cx = 130;
  const cy = 112;
  const maxR = 84;
  const rangeM = 1000;
  const project = (dxM: number, dyM: number) => ({
    x: cx + (dxM / rangeM) * maxR,
    y: cy - (dyM / rangeM) * maxR,
  });

  return (
    <section className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <div className="text-[11px] font-black tracking-widest text-[var(--yodel-live)] uppercase">
            Offline Tactical Crew Map · Zero-Tile GPS Over LoRa
          </div>
          <h2 className="text-lg font-extrabold">
            2b. Encrypted Crew GPS Beacons &amp; Rally Pins Explorer
          </h2>
          <p className="text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            Coordinates encode as 1e-7 microdegrees (~1.1 cm resolution) alongside 3-state{' '}
            <code className="rounded bg-[var(--yodel-panel)] px-1 py-0.5 font-mono text-[10px]">FLAG_IDLE (0x08)</code>{' '}
            presence inside the AES-256-GCM ciphertext. Blind RF Repeaters route packets across hops
            without ever seeing where your crew is.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPacketMode('BEACON_GPS')}
            className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-extrabold transition ${
              packetMode === 'BEACON_GPS'
                ? 'border-[var(--yodel-repaired)] bg-[var(--yodel-repaired)]/15 text-[var(--yodel-repaired)]'
                : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] text-[var(--yodel-text-secondary)]'
            }`}
          >
            4 · BEACON
          </button>
          <button
            type="button"
            onClick={() => setPacketMode('LOCATION_PIN')}
            className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-extrabold transition ${
              packetMode === 'LOCATION_PIN'
                ? 'border-[var(--yodel-beacon)] bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]'
                : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] text-[var(--yodel-text-secondary)]'
            }`}
          >
            6 · LOCATION_PIN
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {/* Offline SVG Radar Plot */}
        <div className="rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4">
          <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
            <span className="font-black text-[var(--yodel-text)]">OFFLINE RADAR PLOT · R=1km</span>
            <button
              type="button"
              onClick={() => setRelayView((v) => !v)}
              className={`rounded border px-2 py-0.5 font-extrabold transition ${
                relayView
                  ? 'border-[var(--yodel-beacon)] bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]'
                  : 'border-[var(--yodel-live)]/50 bg-[var(--yodel-live)]/10 text-[var(--yodel-live)]'
              }`}
            >
              {relayView ? 'BLIND RF REPEATER VIEW' : 'CREW KEY VIEW (DECRYPTED)'}
            </button>
          </div>

          <div className="mt-2 flex justify-center">
            <svg viewBox="0 0 260 224" className="h-52 w-full max-w-[280px]">
              {[0.5, 1.0].map((frac, idx) => (
                <circle
                  key={idx}
                  cx={cx}
                  cy={cy}
                  r={maxR * frac}
                  fill="none"
                  stroke="var(--yodel-border)"
                  strokeWidth={idx === 1 ? 1.2 : 0.9}
                  strokeDasharray={idx === 1 ? undefined : '4 4'}
                />
              ))}
              <line x1={cx} y1={cy - maxR - 6} x2={cx} y2={cy + maxR + 6} stroke="var(--yodel-border)" strokeWidth="0.9" strokeDasharray="3 4" />
              <line x1={cx - maxR - 6} y1={cy} x2={cx + maxR + 6} y2={cy} stroke="var(--yodel-border)" strokeWidth="0.9" strokeDasharray="3 4" />

              <text x={cx} y={cy - maxR - 10} fill="var(--yodel-beacon)" fontSize="9" fontWeight="900" textAnchor="middle">N</text>
              <text x={cx} y={cy + maxR + 15} fill="var(--yodel-text-secondary)" fontSize="8" fontWeight="700" textAnchor="middle">S</text>
              <text x={cx + maxR + 12} y={cy + 3} fill="var(--yodel-text-secondary)" fontSize="8" fontWeight="700" textAnchor="middle">E</text>
              <text x={cx - maxR - 12} y={cy + 3} fill="var(--yodel-text-secondary)" fontSize="8" fontWeight="700" textAnchor="middle">W</text>
              <text x={cx + maxR * 0.5 + 3} y={cy - 4} fill="var(--yodel-text-secondary)" fontSize="8" fontWeight="700">500m</text>

              {relayView ? (
                <g>
                  <rect x={cx - 72} y={cy - 22} width="144" height="44" rx="8" fill="var(--yodel-surface)" stroke="var(--yodel-beacon)" strokeWidth="1.2" />
                  <text x={cx} y={cy - 3} fill="var(--yodel-beacon)" fontSize="9.5" fontWeight="900" textAnchor="middle">
                    AES-256-GCM OPAQUE
                  </text>
                  <text x={cx} y={cy + 11} fill="var(--yodel-text-secondary)" fontSize="8" fontFamily="monospace" textAnchor="middle">
                    Relay sees roomId + hopCount only
                  </text>
                </g>
              ) : (
                <>
                  {/* Self */}
                  <circle cx={cx} cy={cy} r="10" fill="var(--yodel-repaired)" opacity="0.2" />
                  <circle cx={cx} cy={cy} r="4.5" fill="var(--yodel-repaired)" />
                  <text x={cx} y={cy + 16} fill="var(--yodel-repaired)" fontSize="8" fontWeight="800" textAnchor="middle">SELF</text>

                  {/* Peers */}
                  {includeGps &&
                    SAMPLE_PEERS.map((peer) => {
                      const pt = project(peer.dxM, peer.dyM);
                      const dimmed = peer.id === 'audrey' && isIdle;
                      return (
                        <g key={peer.id} opacity={dimmed ? 0.5 : 1}>
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r="5"
                            fill={dimmed ? 'var(--yodel-text-secondary)' : peer.color}
                            stroke="var(--yodel-bg)"
                            strokeWidth="1.5"
                          />
                          <text
                            x={pt.x}
                            y={pt.y - 8}
                            fill={dimmed ? 'var(--yodel-text-secondary)' : 'var(--yodel-text)'}
                            fontSize="8.5"
                            fontWeight="900"
                            textAnchor="middle"
                          >
                            {dimmed ? `${peer.label} (Idle)` : peer.label}
                          </text>
                        </g>
                      );
                    })}

                  {/* Active Rally Pin */}
                  {(() => {
                    const pt = project(activePin.dxM, activePin.dyM);
                    const s = 5.5;
                    const pts = `${pt.x},${pt.y - s} ${pt.x + s},${pt.y} ${pt.x},${pt.y + s} ${pt.x - s},${pt.y}`;
                    return (
                      <g>
                        <polygon points={pts} fill="var(--yodel-beacon)" stroke="var(--yodel-bg)" strokeWidth="1.2" />
                        <text x={pt.x + 8} y={pt.y + 3} fill="var(--yodel-beacon)" fontSize="8.5" fontWeight="800">
                          {activePin.label}
                        </text>
                      </g>
                    );
                  })()}
                </>
              )}
            </svg>
          </div>
        </div>

        {/* Live Wire Frame Breakdown */}
        <div className="flex flex-col justify-between rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-black text-[var(--yodel-beacon)]">
                {wireInfo.typeCode}
              </span>
              {packetMode === 'BEACON_GPS' ? (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIncludeGps((v) => !v)}
                    className="rounded-md border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-2.5 py-1 font-mono text-[10px] font-extrabold text-[var(--yodel-repaired)]"
                  >
                    {includeGps ? 'GPS: ON (0x01)' : 'GPS: OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsIdle((v) => !v)}
                    className={`rounded-md border px-2.5 py-1 font-mono text-[10px] font-extrabold ${
                      isIdle
                        ? 'border-[var(--yodel-repairing)] bg-[var(--yodel-repairing)]/15 text-[var(--yodel-repairing)]'
                        : 'border-[var(--yodel-live)]/50 bg-[var(--yodel-live)]/10 text-[var(--yodel-live)]'
                    }`}
                  >
                    {isIdle ? 'PRESENCE: IDLE (0x08)' : 'PRESENCE: LIVE (0x00)'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setActivePinIdx((i) => (i + 1) % PIN_PRESETS.length)}
                  className="rounded-md border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-2.5 py-1 font-mono text-[10px] font-extrabold text-[var(--yodel-beacon)]"
                >
                  CYCLE PIN: {activePin.label} ↻
                </button>
              )}
            </div>

            <p className="text-xs text-[var(--yodel-text-secondary)]">{wireInfo.summary}</p>

            <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-3 font-mono text-[11px]">
              <div className="text-[10px] font-bold text-[var(--yodel-text-secondary)] uppercase">
                Plaintext Payload ({wireInfo.plaintextBytes.length} B before AES-256-GCM)
              </div>
              <div className="mt-1.5 break-all leading-relaxed text-[var(--yodel-repaired)]">
                {toHex(wireInfo.plaintextBytes)}
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 font-mono text-center text-[11px]">
            <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-2">
              <div className="font-black text-[var(--yodel-text)]">{wireInfo.totalWire} B</div>
              <div className="text-[10px] text-[var(--yodel-text-secondary)]">Wire Frame</div>
            </div>
            <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-2">
              <div className="font-black text-[var(--yodel-live)]">~{wireInfo.toaSf7Ms} ms</div>
              <div className="text-[10px] text-[var(--yodel-text-secondary)]">SF7 / 500k</div>
            </div>
            <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-2">
              <div className="font-black text-[var(--yodel-beacon)]">1.1 cm</div>
              <div className="text-[10px] text-[var(--yodel-text-secondary)]">1e-7 Precision</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
