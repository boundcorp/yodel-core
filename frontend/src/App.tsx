import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';

import { BotsPage } from './pages/BotsPage';
import { BuildPage } from './pages/BuildPage';
import { DevicePage } from './pages/DevicePage';
import { DocsPage } from './pages/DocsPage';
import { HomePage } from './pages/HomePage';
import { ProtocolPage } from './pages/ProtocolPage';
import { SelfHostPage } from './pages/SelfHostPage';
import { assetUrl } from './utils/assetUrl';

const NAV_ITEMS = [
  { to: '/', label: 'Overview' },
  { to: '/build', label: 'Build DIY' },
  { to: '/docs', label: 'Docs' },
];

const DOCS_ROUTES = ['/docs', '/self-host', '/bots', '/protocol'];

const YODEL_CLOUD_URL = 'https://yodelchat.com';

export default function App() {
  const location = useLocation();
  const isDocsRoute = DOCS_ROUTES.some((p) => location.pathname.startsWith(p));
  const [daylight, setDaylight] = useState(() => {
    if (typeof window === 'undefined') return false;
    const isDay = new URLSearchParams(window.location.search).get('theme') === 'daylight';
    document.documentElement.classList.toggle('daylight', isDay);
    return isDay;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('daylight', daylight);
  }, [daylight]);

  return (
    <div className="min-h-screen text-[var(--yodel-text)]">
      <header className="sticky top-0 z-20 border-b border-[var(--yodel-border)] bg-[var(--yodel-bg)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5">
          <NavLink to="/" className="flex items-center gap-3">
            <img
              src={assetUrl(
                daylight ? 'brand/yodel-beacon-mark-daylight.svg' : 'brand/yodel-beacon-mark.svg',
              )}
              alt="Yodel"
              className="h-9 w-9"
            />
            <img
              src={assetUrl(
                daylight ? 'brand/yodel-wordmark-light.svg' : 'brand/yodel-wordmark-dark.svg',
              )}
              alt="YODEL"
              className="h-5 w-auto"
            />
          </NavLink>

          <nav className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => {
                  const active = isActive || (item.to === '/docs' && isDocsRoute);
                  return `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold transition ${
                    active
                      ? 'bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]'
                      : 'text-[var(--yodel-text-secondary)] hover:text-[var(--yodel-text)]'
                  }`;
                }}
              >
                <span>{item.label}</span>
              </NavLink>
            ))}
            <a
              href={YODEL_CLOUD_URL}
              target="_blank"
              rel="noreferrer"
              className="ml-1 inline-flex items-center gap-1 rounded-lg border border-[var(--yodel-beacon)]/40 bg-[var(--yodel-beacon)]/10 px-3 py-1.5 text-sm font-extrabold text-[var(--yodel-beacon)] transition hover:bg-[var(--yodel-beacon)]/20"
            >
              YodelChat.com ↗
            </a>
          </nav>

          <button
            type="button"
            onClick={() => setDaylight((d) => !d)}
            className="rounded-lg border border-[var(--yodel-border)] bg-[var(--yodel-surface)] px-3 py-1.5 text-xs font-extrabold tracking-wide text-[var(--yodel-beacon)] hover:border-[var(--yodel-beacon)]"
          >
            {daylight ? 'OBSIDIAN DARK' : 'DAYLIGHT MODE'}
          </button>
        </div>

        {/* Mobile navigation row */}
        <nav className="flex items-center gap-1 overflow-x-auto border-t border-[var(--yodel-border)]/60 px-4 py-2 md:hidden">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => {
                const active = isActive || (item.to === '/docs' && isDocsRoute);
                return `shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  active
                    ? 'bg-[var(--yodel-beacon)]/15 text-[var(--yodel-beacon)]'
                    : 'text-[var(--yodel-text-secondary)]'
                }`;
              }}
            >
              {item.label}
            </NavLink>
          ))}
          <a
            href={YODEL_CLOUD_URL}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 rounded-lg bg-[var(--yodel-beacon)]/15 px-2.5 py-1 text-xs font-extrabold text-[var(--yodel-beacon)]"
          >
            YodelChat.com ↗
          </a>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-10">
        <Routes>
          <Route path="/" element={<HomePage daylight={daylight} />} />
          <Route path="/build" element={<BuildPage />} />
          <Route path="/self-host" element={<SelfHostPage />} />
          <Route path="/bots" element={<BotsPage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/protocol" element={<ProtocolPage />} />
          <Route path="/device" element={<DevicePage />} />
          <Route path="/brand" element={<Navigate to="/" replace />} />
          <Route path="/hardware" element={<Navigate to="/build" replace />} />
        </Routes>
      </main>

      <footer className="border-t border-[var(--yodel-border)] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 text-xs text-[var(--yodel-text-secondary)] sm:flex-row">
          <div>Yodel · Open-Source Voice Mesh Radio · Bound Corp</div>
          <div className="flex flex-wrap items-center gap-4 font-bold">
            <Link to="/build" className="hover:text-[var(--yodel-text)]">
              Build DIY
            </Link>
            <Link to="/self-host" className="hover:text-[var(--yodel-text)]">
              Self-Host
            </Link>
            <Link to="/bots" className="hover:text-[var(--yodel-text)]">
              Voice Bots
            </Link>
            <Link to="/docs" className="hover:text-[var(--yodel-text)]">
              Docs
            </Link>
            <Link to="/protocol" className="hover:text-[var(--yodel-text)]">
              Protocol v2/v3
            </Link>
            <Link to="/device" className="text-[var(--yodel-beacon)] hover:underline">
              Yodel Pod (Coming Soon)
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
