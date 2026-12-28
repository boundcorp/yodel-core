import { useEffect, useMemo, useRef, useState } from 'react';

const TOTAL_FRAMES = 12;
const DEFAULT_DROPS = [2, 5, 8];

type FrameState = 'ok' | 'dropped' | 'repaired';

export function ArqLiveDemo() {
  const [dropped, setDropped] = useState<number[]>(DEFAULT_DROPS);
  const [repaired, setRepaired] = useState<number[]>([]);
  const [phase, setPhase] = useState<'live' | 'repairing' | 'verified'>('live');
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const missingNow = useMemo(
    () => dropped.filter((idx) => !repaired.includes(idx)).sort((a, b) => a - b),
    [dropped, repaired],
  );

  const bitmask = useMemo(() => {
    let m = 0;
    for (const idx of missingNow) m |= 1 << idx;
    return m;
  }, [missingNow]);

  const bitmaskHex = `0x${bitmask.toString(16).toUpperCase().padStart(4, '0')}`;
  const bitmaskBin = bitmask.toString(2).padStart(TOTAL_FRAMES, '0');
  const lossPct = Math.round((dropped.length / TOTAL_FRAMES) * 100);

  const toggleDrop = (idx: number) => {
    clearTimers();
    setRepaired([]);
    setPhase('live');
    setDropped((prev) =>
      prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx].sort((a, b) => a - b),
    );
  };

  const applyPreset = (indices: number[]) => {
    clearTimers();
    setRepaired([]);
    setDropped(indices);
    setPhase(indices.length === 0 ? 'verified' : 'live');
  };

  const runRepair = () => {
    clearTimers();
    if (dropped.length === 0) {
      setPhase('verified');
      return;
    }
    setRepaired([]);
    setPhase('repairing');

    dropped.forEach((frameIdx, step) => {
      const tid = window.setTimeout(() => {
        setRepaired((prev) => (prev.includes(frameIdx) ? prev : [...prev, frameIdx]));
        if (step === dropped.length - 1) {
          const doneId = window.setTimeout(() => setPhase('verified'), 220);
          timersRef.current.push(doneId);
        }
      }, 240 + step * 210);
      timersRef.current.push(tid);
    });
  };

  const getFrameState = (idx: number): FrameState => {
    if (!dropped.includes(idx)) return 'ok';
    return repaired.includes(idx) ? 'repaired' : 'dropped';
  };

  const feedStatusBadge =
    dropped.length === 0
      ? { label: 'LIVE ✓', cls: 'border-[var(--yodel-live)]/50 bg-[var(--yodel-live)]/15 text-[var(--yodel-live)]' }
      : phase === 'verified'
        ? {
            label: `REPAIRED ✓ +${dropped.length}fr`,
            cls: 'border-[var(--yodel-repaired)]/50 bg-[var(--yodel-repaired)]/15 text-[var(--yodel-repaired)]',
          }
        : phase === 'repairing'
          ? {
              label: `REPAIRING (${repaired.length}/${dropped.length})…`,
              cls: 'border-[var(--yodel-repairing)]/50 bg-[var(--yodel-repairing)]/15 text-[var(--yodel-repairing)]',
            }
          : {
              label: `NACK PENDING (${missingNow.length}fr)`,
              cls: 'border-[var(--yodel-beacon)]/50 bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]',
            };

  return (
    <section className="rounded-3xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl space-y-1.5">
          <div className="text-[11px] font-black tracking-widest text-[var(--yodel-repaired)] uppercase">
            Interactive Protocol Walkthrough · Unified Yodel-ARQ v2
          </div>
          <h2 className="text-2xl font-black tracking-tight">
            See How Live Voice Auto-Repairs Into a Zero-Drop Clip
          </h2>
          <p className="text-xs leading-relaxed text-[var(--yodel-text-secondary)] md:text-sm">
            Click any 60 ms Opus frame below to simulate RF shadow dropouts, inspect the exact
            selective-repeat <code className="rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--yodel-text)]">CLIP_NACK</code>{' '}
            bitmask, and trigger 1-hop swarm repair.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { label: '0% Clean', drops: [] },
            { label: '25% Drop', drops: [2, 5, 8] },
            { label: '42% Burst', drops: [1, 2, 6, 7, 10] },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyPreset(preset.drops)}
              className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-2.5 py-1.5 font-mono text-[11px] font-bold text-[var(--yodel-text-secondary)] transition hover:border-[var(--yodel-repaired)] hover:text-[var(--yodel-text)]"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* 12 x 60ms Opus Frame Timeline */}
      <div className="mt-6 rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <span className="font-bold text-[var(--yodel-text-secondary)]">
            TX STREAM · 12 × 60ms OPUS 8k (59 B/fr) · CLICK FRAMES TO TOGGLE RF DROP
          </span>
          <span className="font-bold text-[var(--yodel-beacon)]">
            {lossPct}% LIVE LOSS ({dropped.length}/{TOTAL_FRAMES} fr)
          </span>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-12">
          {Array.from({ length: TOTAL_FRAMES }, (_, idx) => {
            const st = getFrameState(idx);
            const prevDropped = dropped.includes(idx - 1);
            const fecCovered = st === 'dropped' && !prevDropped && idx < TOTAL_FRAMES - 1 && !dropped.includes(idx + 1);
            const tileStyle =
              st === 'ok'
                ? 'border-[var(--yodel-live)]/50 bg-[var(--yodel-live)]/12 text-[var(--yodel-live)]'
                : st === 'repaired'
                  ? 'border-[var(--yodel-repaired)] bg-[var(--yodel-repaired)]/20 text-[var(--yodel-repaired)]'
                  : 'border-[var(--yodel-beacon)] bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]';

            return (
              <button
                key={idx}
                type="button"
                onClick={() => toggleDrop(idx)}
                className={`flex flex-col items-center rounded-xl border px-2 py-2.5 font-mono transition hover:scale-[1.03] ${tileStyle}`}
              >
                <span className="text-[10px] font-bold opacity-75">f{idx}</span>
                <span className="mt-1 text-[11px] font-black">
                  {st === 'ok' ? 'LIVE' : st === 'repaired' ? 'REP ✓' : fecCovered ? 'FEC*' : 'DROP'}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--yodel-border)]/70 pt-3 font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-3 text-[var(--yodel-text-secondary)]">
            <span>
              <strong className="text-[var(--yodel-text)]">CLIP_NACK bitmask:</strong>{' '}
              <span className="text-[var(--yodel-repairing)]">{bitmaskHex}</span>{' '}
              <span className="opacity-70">({bitmaskBin})</span>
            </span>
            <span className="hidden sm:inline opacity-40">|</span>
            <span>
              <strong className="text-[var(--yodel-text)]">Repair airtime:</strong>{' '}
              <span className="text-[var(--yodel-repaired)]">
                {missingNow.length === 0 ? '0 ms' : `~${missingNow.length * 38} ms`}
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={runRepair}
            disabled={phase === 'repairing'}
            className="rounded-xl bg-[var(--yodel-beacon)] px-4 py-2 text-xs font-black tracking-wide text-white transition hover:opacity-90 disabled:opacity-50"
          >
            {phase === 'repairing'
              ? 'REPAIRING VIA 1-HOP…'
              : phase === 'verified' && dropped.length > 0
                ? 'REPLAY REPAIR ANIMATION ↻'
                : 'SIMULATE SELECTIVE NACK REPAIR →'}
          </button>
        </div>
      </div>

      {/* Resulting Receiver Mobile App Incoming Message Preview */}
      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <div className="overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] shadow-lg md:col-span-2">
          {/* Mini Mobile App Chrome Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--yodel-border)] bg-[var(--yodel-panel)]/70 px-4 py-2 font-mono text-[10px]">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  phase === 'verified'
                    ? 'bg-[var(--yodel-live)]'
                    : 'animate-pulse bg-[var(--yodel-beacon)]'
                }`}
              />
              <span className="font-black tracking-wider text-[var(--yodel-text)] uppercase">
                Yodel App · Incoming Voice Message
              </span>
              <span className="rounded bg-[var(--yodel-surface)] px-1.5 py-0.5 font-bold text-[var(--yodel-beacon)]">
                #MAIN
              </span>
            </div>
            <div className="flex items-center gap-2 text-[var(--yodel-text-secondary)]">
              <span>1-HOP · -74 dBm</span>
              <span className="inline-flex items-end gap-[2px]" aria-hidden="true">
                <span className="h-1.5 w-[3px] rounded-sm bg-[var(--yodel-live)]" />
                <span className="h-2 w-[3px] rounded-sm bg-[var(--yodel-live)]" />
                <span className="h-2.5 w-[3px] rounded-sm bg-[var(--yodel-live)]" />
                <span className="h-3 w-[3px] rounded-sm bg-[var(--yodel-live)]" />
              </span>
            </div>
          </div>

          {/* Authentic In-App Voice Feed Card */}
          <div className="p-4">
            <div className="relative overflow-hidden rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] pl-1.5">
              {/* Left Rider Color Accent Bar */}
              <div
                className="absolute inset-y-0 left-0 w-1.5 bg-[var(--yodel-repairing)]"
                aria-hidden="true"
              />
              <div className="p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[var(--yodel-repairing)] bg-[var(--yodel-repairing)]/15 font-mono text-xs font-black text-[var(--yodel-repairing)]">
                      A
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black text-[var(--yodel-text)]">AUDREY</span>
                        <span className="rounded border border-[var(--yodel-repaired)]/40 bg-[var(--yodel-repaired)]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--yodel-repaired)]">
                          ♪ E-C
                        </span>
                      </div>
                      <div className="font-mono text-[10px] text-[var(--yodel-text-secondary)]">
                        Just now · 0:01 · {TOTAL_FRAMES} Opus frames
                      </div>
                    </div>
                  </div>

                  <span
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-black ${feedStatusBadge.cls}`}
                  >
                    {feedStatusBadge.label}
                  </span>
                </div>

                {/* Mini Waveform + Caption Bubble */}
                <div className="mt-3 flex items-center gap-3 rounded-lg border border-[var(--yodel-border)]/70 bg-[var(--yodel-bg)] px-3 py-2.5">
                  <div className="flex h-6 shrink-0 items-center gap-[3px]" aria-hidden="true">
                    {[35, 70, 95, 55, 85, 45, 90, 60, 40].map((pct, i) => (
                      <span
                        key={i}
                        style={{ height: `${pct}%` }}
                        className={`w-[3px] rounded-full transition-colors ${
                          phase === 'verified'
                            ? 'bg-[var(--yodel-live)]'
                            : 'bg-[var(--yodel-repaired)]/80'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs italic leading-snug text-[var(--yodel-text)] sm:text-sm">
                    “Copy on #MAIN — moving to Meet Point, link is crystal clear!”
                  </p>
                </div>

                {/* App Card Footer */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[var(--yodel-text-secondary)]">
                  <span>
                    {lossPct}% live loss · 2× CLIP_TRANSCRIPT
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--yodel-live)]/40 bg-[var(--yodel-live)]/10 px-2.5 py-1 text-[10px] font-black text-[var(--yodel-live)]">
                    {phase === 'verified' && dropped.length >= 2
                      ? '▶ AUTO-REPLAY CLEAN CLIP ✓'
                      : phase === 'verified'
                        ? '▶ REPLAY VERIFIED CLIP ✓'
                        : '● PLAYING LIVE + BUFFERING…'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-bg)] p-4 text-xs text-[var(--yodel-text-secondary)]">
          <div>
            <div className="font-mono text-[10px] font-black tracking-wider text-[var(--yodel-live)] uppercase">
              Why Unified ARQ Wins
            </div>
            <p className="mt-1.5 leading-relaxed">
              Isolated 1-frame drops (<span className="font-mono text-[var(--yodel-beacon)]">FEC*</span>)
              are masked live in real time by Opus In-Band FEC. Longer bursts trigger a tiny 8-byte{' '}
              <span className="font-mono text-[var(--yodel-text)]">CLIP_NACK</span> so the clean clip
              auto-replays ~1 s later inside your Voice Feed.
            </p>
          </div>
          <div className="mt-3 font-mono text-[10px] text-[var(--yodel-repaired)]">
            AES-256-GCM · 12-byte header · zero mode switch
          </div>
        </div>
      </div>
    </section>
  );
}
