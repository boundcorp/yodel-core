import { useMemo, useState } from 'react';

type ProfileId = 'SF7_500' | 'SF10_250' | 'MESH_SHORT_FAST' | 'MESH_LONG_FAST';
type BitrateKbps = 6 | 8 | 12;

interface ProfileSpec {
  id: ProfileId;
  label: string;
  sf: number;
  bwKhz: number;
  cr: number; // 1 = 4/5
  preamble: number;
  isMeshtastic: boolean;
  linkBudgetDb: string;
  typicalLos: string;
}

const PROFILES: ProfileSpec[] = [
  {
    id: 'SF7_500',
    label: 'Yodel SF7 · 500 kHz',
    sf: 7,
    bwKhz: 500,
    cr: 1,
    preamble: 8,
    isMeshtastic: false,
    linkBudgetDb: '141 dB',
    typicalLos: '2–6 km',
  },
  {
    id: 'SF10_250',
    label: 'Yodel SF10 · 250 kHz',
    sf: 10,
    bwKhz: 250,
    cr: 1,
    preamble: 8,
    isMeshtastic: false,
    linkBudgetDb: '152 dB',
    typicalLos: '10–30+ km',
  },
  {
    id: 'MESH_SHORT_FAST',
    label: 'Meshtastic ShortFast',
    sf: 7,
    bwKhz: 250,
    cr: 1,
    preamble: 16,
    isMeshtastic: true,
    linkBudgetDb: '144 dB',
    typicalLos: '4–10 km',
  },
  {
    id: 'MESH_LONG_FAST',
    label: 'Meshtastic LongFast',
    sf: 11,
    bwKhz: 250,
    cr: 1,
    preamble: 16,
    isMeshtastic: true,
    linkBudgetDb: '155 dB',
    typicalLos: '15–45+ km',
  },
];

// Measured mean Opus 1.5.2 60 ms payload sizes from scripts/run_dsp_bench.sh
const MEASURED_OPUS_BYTES: Record<BitrateKbps, number> = {
  6: 43,
  8: 59,
  12: 88,
};

/**
 * Semtech SX1262 / LR1110 exact LoRa Time-on-Air calculation (ms)
 * Explicit header (H=0), CRC enabled (CRC=1), LDRO enabled when T_sym >= 16 ms.
 */
function loraTimeOnAirMs(profile: ProfileSpec, payloadBytes: number, preambleOverride?: number): number {
  const tSymMs = Math.pow(2, profile.sf) / profile.bwKhz;
  const ldro = tSymMs >= 16.0 ? 1 : 0;
  const preamble = preambleOverride ?? profile.preamble;
  const tPreambleMs = (preamble + 4.25) * tSymMs;
  const numerator = 8 * payloadBytes - 4 * profile.sf + 28 + 16;
  const denom = 4 * (profile.sf - 2 * ldro);
  const payloadSym = 8 + Math.max(Math.ceil(numerator / denom) * (profile.cr + 4), 0);
  return tPreambleMs + payloadSym * tSymMs;
}

export function LoraAirtimeCalculator() {
  const [profileId, setProfileId] = useState<ProfileId>('SF7_500');
  const [kbps, setKbps] = useState<BitrateKbps>(8);
  const [hops, setHops] = useState<number>(2);
  const [durationSec, setDurationSec] = useState<number>(4);
  const [useCadExtendedPreamble, setUseCadExtendedPreamble] = useState<boolean>(false);

  const profile = PROFILES.find((p) => p.id === profileId) ?? PROFILES[0];
  const activePreamble =
    profile.id === 'SF10_250' && useCadExtendedPreamble ? 150 : profile.preamble;

  const stats = useMemo(() => {
    const opusBytes = MEASURED_OPUS_BYTES[kbps];
    // 12B Yodel header + 12B GCM tag + 4B ClipFrame subheader = 28B.
    // Meshtastic adds 16B LoRa OTA header + ~18B PRIVATE_APP protobuf & "YD" magic = ~34B.
    const meshOverhead = profile.isMeshtastic ? 34 : 0;
    const overheadBytes = 28 + meshOverhead;
    const wireFrameBytes = opusBytes + overheadBytes;
    const frameToaMs = loraTimeOnAirMs(profile, wireFrameBytes, activePreamble);

    const frameCount = Math.round((durationSec * 1000) / 60);
    // Wire v3 signed control packets:
    // 2x CLIP_END (12B hdr + 5B base + 16B digest + 64B Ed25519 sig + 12B GCM = 109B)
    // 2x CLIP_TRANSCRIPT (12B hdr + 1B len + ~60B UTF-8 + 64B Ed25519 sig + 12B GCM = 149B)
    const endToaMs = loraTimeOnAirMs(profile, 109 + meshOverhead, activePreamble) * 2;
    const captionToaMs = loraTimeOnAirMs(profile, 149 + meshOverhead, activePreamble) * 2;

    const singleHopClipSec = (frameCount * frameToaMs + endToaMs + captionToaMs) / 1000;
    const totalMeshAirSec = singleHopClipSec * hops;
    const dutyRatio = frameToaMs / 60.0;

    let modeVerdict: { label: string; color: string; detail: string };
    if (frameToaMs <= 45) {
      modeVerdict = {
        label: 'LIVE REAL-TIME PTT ✓',
        color: 'text-[var(--yodel-live)]',
        detail: `${frameToaMs.toFixed(1)} ms air-time per 60 ms frame leaves ${(60 - frameToaMs).toFixed(0)} ms headroom for live audio + blind relays.`,
      };
    } else if (frameToaMs <= 95) {
      modeVerdict = {
        label: 'NEAR-LIVE + ARQ REPAIR',
        color: 'text-[var(--yodel-repaired)]',
        detail: `${frameToaMs.toFixed(1)} ms per 60 ms frame streams with a brief jitter buffer and automatic selective-NACK repair.`,
      };
    } else if (profile.id === 'MESH_LONG_FAST') {
      modeVerdict = {
        label: 'TEXT-ONLY DEFAULT (mtxt)',
        color: 'text-[var(--yodel-repairing)]',
        detail: `${frameToaMs.toFixed(0)} ms/frame on ${profile.label} (+34 B Meshtastic OTA/Protobuf overhead): Yodel defaults to Crew Text-Only (captions + GPS + pins) to protect shared town meshes; optional audio paces at 650 ms/pkt.`,
      };
    } else {
      modeVerdict = {
        label: activePreamble === 150 ? 'AUTO-CAD WAKE + LONG RANGE' : 'ASYNC CLIP + INSTANT CAPTIONS',
        color: 'text-[var(--yodel-repairing)]',
        detail:
          activePreamble === 150
            ? `${frameToaMs.toFixed(0)} ms/frame with 150-sym (614 ms) CAD wake preamble — wakes sleeping SF7/500k pucks on their 500 ms LR1110 CAD peek for emergency captions, pins, and short deep-range clips.`
            : `${frameToaMs.toFixed(0)} ms/frame on ${profile.label}: signed CLIP_TRANSCRIPT captions arrive first while audio frames transfer asynchronously with selective NACK repair.`,
      };
    }

    return {
      opusBytes,
      wireFrameBytes,
      frameToaMs,
      frameCount,
      singleHopClipSec,
      totalMeshAirSec,
      dutyRatio,
      modeVerdict,
    };
  }, [profile, kbps, hops, durationSec, activePreamble]);

  return (
    <section className="rounded-2xl border border-[var(--yodel-beacon)]/40 bg-[var(--yodel-surface)] p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
            Interactive Semtech SX1262 / LR1110 Estimator
          </div>
          <h2 className="mt-1 text-lg font-extrabold">LoRa Airtime &amp; Hop Budget Calculator</h2>
        </div>
        <span className={`font-mono text-xs font-black ${stats.modeVerdict.color}`}>
          {stats.modeVerdict.label}
        </span>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {/* Controls */}
        <div className="space-y-4">
          <div>
            <div className="text-xs font-bold text-[var(--yodel-text-secondary)] uppercase">
              RF Profile
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {PROFILES.map((p) => {
                const active = p.id === profileId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProfileId(p.id)}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                      active
                        ? 'border-[var(--yodel-beacon)] bg-[var(--yodel-beacon)]/15 text-[var(--yodel-text)]'
                        : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] text-[var(--yodel-text-secondary)] hover:border-[var(--yodel-text-secondary)]'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            {profile.id === 'SF10_250' && (
              <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-2 text-xs font-semibold text-[var(--yodel-text-secondary)]">
                <input
                  type="checkbox"
                  checked={useCadExtendedPreamble}
                  onChange={(e) => setUseCadExtendedPreamble(e.target.checked)}
                  className="accent-[var(--yodel-beacon)]"
                />
                <span>
                  Auto-CAD wake preamble (<code className="font-mono text-[var(--yodel-text)]">150 sym · 614 ms</code> for sleeping SF7 pucks)
                </span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs font-bold text-[var(--yodel-text-secondary)] uppercase">
                libopus Bitrate
              </div>
              <div className="mt-2 flex gap-1.5">
                {([6, 8, 12] as BitrateKbps[]).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setKbps(rate)}
                    className={`flex-1 rounded-lg border py-1.5 font-mono text-xs font-extrabold transition ${
                      kbps === rate
                        ? 'border-[var(--yodel-repaired)] bg-[var(--yodel-repaired)]/15 text-[var(--yodel-repaired)]'
                        : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] text-[var(--yodel-text-secondary)]'
                    }`}
                  >
                    {rate}k
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-[var(--yodel-text-secondary)] uppercase">
                Relay Hops (maxHops)
              </div>
              <div className="mt-2 flex gap-1.5">
                {[1, 2, 3].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHops(h)}
                    className={`flex-1 rounded-lg border py-1.5 font-mono text-xs font-extrabold transition ${
                      hops === h
                        ? 'border-[var(--yodel-beacon)] bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]'
                        : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] text-[var(--yodel-text-secondary)]'
                    }`}
                  >
                    {h}H
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs font-bold text-[var(--yodel-text-secondary)]">
              <span className="uppercase">Voice Clip Duration</span>
              <span className="font-mono text-[var(--yodel-text)]">
                {durationSec}s ({stats.frameCount} Opus frames)
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={15}
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--yodel-beacon)]"
            />
          </div>
        </div>

        {/* Computed Metrics */}
        <div className="space-y-3 rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4">
          <div className="grid grid-cols-2 gap-3 font-mono">
            <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-3">
              <div className="text-[10px] text-[var(--yodel-text-secondary)] uppercase">
                Wire Packet Size
              </div>
              <div className="mt-1 text-base font-black text-[var(--yodel-text)]">
                {stats.wireFrameBytes} B
              </div>
              <div className="text-[10px] text-[var(--yodel-text-secondary)]">
                {stats.opusBytes}B Opus + {stats.wireFrameBytes - stats.opusBytes}B hdr/GCM
              </div>
            </div>

            <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-3">
              <div className="text-[10px] text-[var(--yodel-text-secondary)] uppercase">
                ToA / 60 ms Frame
              </div>
              <div className="mt-1 text-base font-black text-[var(--yodel-repaired)]">
                {stats.frameToaMs.toFixed(1)} ms
              </div>
              <div className="text-[10px] text-[var(--yodel-text-secondary)]">
                {(stats.dutyRatio * 100).toFixed(0)}% of frame slot
              </div>
            </div>

            <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-3">
              <div className="text-[10px] text-[var(--yodel-text-secondary)] uppercase">
                1-Hop / {hops}-Hop Airtime
              </div>
              <div className="mt-1 text-base font-black text-[var(--yodel-beacon)]">
                {stats.singleHopClipSec.toFixed(1)}s / {stats.totalMeshAirSec.toFixed(1)}s
              </div>
              <div className="text-[10px] text-[var(--yodel-text-secondary)]">
                incl. 2× signed END (109B) + 2× CAP (149B)
              </div>
            </div>

            <div className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-3">
              <div className="text-[10px] text-[var(--yodel-text-secondary)] uppercase">
                Link Budget / LOS
              </div>
              <div className="mt-1 text-base font-black text-[var(--yodel-live)]">
                {profile.linkBudgetDb}
              </div>
              <div className="text-[10px] text-[var(--yodel-text-secondary)]">
                Typical LOS: {profile.typicalLos}
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
            {stats.modeVerdict.detail}
          </p>
        </div>
      </div>
    </section>
  );
}
