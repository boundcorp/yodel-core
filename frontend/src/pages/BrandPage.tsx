import { assetUrl } from '../utils/assetUrl';

export function BrandPage() {
  return (
    <div className="space-y-10">
      <header className="space-y-3">
        <div className="text-xs font-black tracking-widest text-[var(--yodel-beacon)] uppercase">
          Design System &amp; SVG Identity
        </div>
        <h1 className="text-3xl font-black tracking-tight md:text-4xl">
          Yodel — Voice Mesh Radio Brand Kit
        </h1>
        <p className="max-w-3xl text-sm text-[var(--yodel-text-secondary)]">
          Geometric triangle beacon mark with negative-space{' '}
          <code className="rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--yodel-text)]">
            Y
          </code>{' '}
          + radiating radio arcs and vector wordmark. High-contrast Obsidian dark default paired
          with Daylight High-Contrast mode (
          <code className="rounded bg-[var(--yodel-panel)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--yodel-text)]">
            #C23B06
          </code>{' '}
          ≥ 4.5:1 outdoor readability).
        </p>
      </header>

      <section className="grid gap-5 md:grid-cols-3">
        {[
          { label: 'Primary (On Obsidian)', src: assetUrl('brand/yodel-beacon-mark.svg'), bg: 'bg-[#0B1016]' },
          { label: 'Daylight High-Contrast', src: assetUrl('brand/yodel-beacon-mark-daylight.svg'), bg: 'bg-[#F4F7FA]' },
          { label: 'Monochrome / Silkscreen', src: assetUrl('brand/yodel-beacon-mark-mono.svg'), bg: 'bg-[#0B1016]' },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-2xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)] p-5"
          >
            <div className={`flex h-40 items-center justify-center rounded-xl ${item.bg}`}>
              <img src={item.src} alt={item.label} className="h-24 w-24" />
            </div>
            <div className="mt-3 flex items-center justify-between text-xs font-bold">
              <span>{item.label}</span>
              <a
                href={item.src}
                download
                className="text-[var(--yodel-beacon)] hover:underline"
              >
                SVG ↓
              </a>
            </div>
          </div>
        ))}
      </section>

      <section className="grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-[var(--yodel-border)] bg-[#0B1016] p-8 text-center">
          <div className="mb-4 text-[10px] font-black tracking-widest text-[#7B93AB]">
            HORIZONTAL LOCKUP · DARK
          </div>
          <img
            src={assetUrl('brand/yodel-lockup-horizontal-dark.svg')}
            alt="Yodel Horizontal Dark"
            className="mx-auto h-20 w-auto"
          />
        </div>
        <div className="rounded-2xl border border-[var(--yodel-border)] bg-[#F4F7FA] p-8 text-center">
          <div className="mb-4 text-[10px] font-black tracking-widest text-[#475569]">
            HORIZONTAL LOCKUP · DAYLIGHT
          </div>
          <img
            src={assetUrl('brand/yodel-lockup-horizontal-light.svg')}
            alt="Yodel Horizontal Light"
            className="mx-auto h-20 w-auto"
          />
        </div>
      </section>
    </div>
  );
}
