import { useState } from 'react';

import { assetUrl } from '../utils/assetUrl';

interface AppShot {
  id: string;
  num: string;
  shortTitle: string;
  badge: string;
  accent: string;
  src: string;
  alt: string;
  caption: string;
}

const APP_SHOTS: AppShot[] = [
  {
    id: 'voice-feed',
    num: '01',
    shortTitle: 'Voice Feed & PTT',
    badge: 'UNIFIED ARQ',
    accent: 'text-[var(--yodel-beacon)]',
    src: 'screenshots/app-voice-feed.png',
    alt: 'Yodel Android app Voice Feed showing live libopus stream, selective NACK repaired clip with transcript, and Hold to Yodel PTT bar',
    caption: 'Live libopus 1.5.2 streaming with selective-NACK frame repair, searchable transcripts, and a 96 px Hold-to-Yodel PTT bar.',
  },
  {
    id: 'crew-map',
    num: '02',
    shortTitle: 'Crew Map & Radar',
    badge: 'OFFLINE 5 KM',
    accent: 'text-[var(--yodel-repaired)]',
    src: 'screenshots/app-crew-map.png',
    alt: 'Yodel Android app Crew Map showing encrypted peer pins, MAP and RADAR toggle, and 1-tap 5 km offline tile cache',
    caption: 'End-to-end encrypted peer GPS, rally pins, 1-tap 5 km offline tile caching, and instant zero-tile tactical radar.',
  },
  {
    id: 'wake-words',
    num: '03',
    shortTitle: 'Neural Wake Words',
    badge: 'OPENWAKEWORD',
    accent: 'text-[var(--yodel-live)]',
    src: 'screenshots/app-wake-words.png',
    alt: 'Yodel Android app Wake Words showing single-mic Neural ONNX diagnostics, 0-shot KWS rules with TRAIN button, and trained Neural rules with RETRAIN button',
    caption: '100% offline single-mic wake detection combining bundled openWakeWord ONNX embeddings with phonetic 0-shot phrases.',
  },
  {
    id: 'radio-hub',
    num: '04',
    shortTitle: 'Hybrid Radio Hub',
    badge: '5G + LORA',
    accent: 'text-[var(--yodel-repaired)]',
    src: 'screenshots/app-radio-hub.png',
    alt: 'Yodel Android app Radio and Crew Hub showing Wi-Fi and Cellular IP fallback checkboxes, Yodel LoRa and optional Meshtastic protocols, and Pocket Volume-Down PTT',
    caption: 'Composable Wi-Fi/5G uplink and LoRa radio controls — run Yodel native RF, opt into Meshtastic, or go strictly off-grid.',
  },
];

export function AppScreenshotShowcase() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const active = APP_SHOTS[activeIdx];

  const step = (delta: number) => {
    setActiveIdx((prev) => (prev + delta + APP_SHOTS.length) % APP_SHOTS.length);
  };

  return (
    <section className="rounded-3xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-6 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="font-mono text-xs font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
            Inside the Mobile App · Live Android Capture
          </div>
          <h2 className="mt-1.5 text-2xl font-black tracking-tight md:text-3xl">
            Built for gloves, wind, and zero signal.
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--yodel-text-secondary)]">
            Every screen below is captured directly from the live Yodel app running two-way
            AES-256-GCM NACK repair, offline map caching, and on-device openWakeWord ONNX inference.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => step(-1)}
            className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-1.5 font-mono text-xs font-extrabold text-[var(--yodel-text)] transition hover:border-[var(--yodel-beacon)]"
          >
            ← PREV
          </button>
          <button
            type="button"
            onClick={() => step(+1)}
            className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-bg)] px-3 py-1.5 font-mono text-xs font-extrabold text-[var(--yodel-text)] transition hover:border-[var(--yodel-beacon)]"
          >
            NEXT →
          </button>
        </div>
      </div>

      {/* 4-Screen Selector Tabs */}
      <div className="mt-6 grid grid-cols-2 gap-2.5 md:grid-cols-4">
        {APP_SHOTS.map((shot, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={shot.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`rounded-xl border px-3.5 py-2.5 text-left transition ${
                isActive
                  ? 'border-[var(--yodel-beacon)] bg-[var(--yodel-beacon)]/12'
                  : 'border-[var(--yodel-border)] bg-[var(--yodel-bg)] hover:border-[var(--yodel-text-secondary)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-black tracking-wider">
                <span className={isActive ? 'text-[var(--yodel-beacon)]' : 'text-[var(--yodel-text-secondary)]'}>
                  {shot.num}
                </span>
                <span className={shot.accent}>{shot.badge}</span>
              </div>
              <div className="mt-1 text-xs font-extrabold text-[var(--yodel-text)] md:text-sm">
                {shot.shortTitle}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Annotated Stage */}
      <div className="mt-5 overflow-hidden rounded-2xl border border-[var(--yodel-border)] bg-[#070D14]">
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="group relative block w-full cursor-zoom-in text-left focus:outline-none"
          aria-label={`Expand ${active.shortTitle} screenshot`}
        >
          <img
            src={assetUrl(active.src)}
            alt={active.alt}
            className="h-auto w-full object-contain"
          />
          <span className="pointer-events-none absolute right-4 bottom-4 rounded-lg border border-white/15 bg-black/70 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-200 opacity-85 transition group-hover:opacity-100">
            CLICK TO ZOOM ⤢
          </span>
        </button>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-[var(--yodel-text-secondary)]">
        <strong className="text-[var(--yodel-text)]">{active.num} · {active.shortTitle}:</strong>{' '}
        {active.caption}
      </p>

      {/* Quick 4-Card Visual Thumbnail Strip */}
      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {APP_SHOTS.map((shot, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={shot.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`overflow-hidden rounded-xl border bg-[#070D14] text-left transition ${
                isActive
                  ? 'border-[var(--yodel-beacon)] ring-1 ring-[var(--yodel-beacon)]'
                  : 'border-[var(--yodel-border)] opacity-80 hover:opacity-100'
              }`}
            >
              <img
                src={assetUrl(shot.src)}
                alt={shot.shortTitle}
                loading="lazy"
                className="aspect-[1440/1040] w-full object-cover"
              />
            </button>
          );
        })}
      </div>

      {/* Fullscreen Lightbox */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[94vh] max-w-6xl overflow-hidden rounded-2xl border border-slate-700 bg-[#070D14] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
              <span className="font-mono text-xs font-black text-slate-200">
                {active.num} · {active.shortTitle}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => step(-1)}
                  className="rounded-md border border-slate-700 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-200 hover:border-orange-500"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={() => step(+1)}
                  className="rounded-md border border-slate-700 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-200 hover:border-orange-500"
                >
                  →
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  className="rounded-md bg-slate-800 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                >
                  CLOSE ✕
                </button>
              </div>
            </div>
            <img
              src={assetUrl(active.src)}
              alt={active.alt}
              className="max-h-[85vh] w-auto object-contain"
            />
          </div>
        </div>
      )}
    </section>
  );
}
