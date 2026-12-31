import { NavLink } from 'react-router-dom';

const DOCS_TABS = [
  { to: '/docs', label: 'Architecture & API' },
  { to: '/self-host', label: 'Self-Host Server' },
  { to: '/bots', label: 'Voice Bots' },
  { to: '/protocol', label: 'Protocol v2/v3' },
];

export function DocsSubNav() {
  return (
    <nav
      aria-label="Documentation sections"
      className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-[var(--yodel-border)] bg-[var(--yodel-surface)]/80 p-1.5"
    >
      {DOCS_TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          className={({ isActive }) =>
            `shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
              isActive
                ? 'bg-[var(--yodel-beacon)] text-white shadow-sm'
                : 'text-[var(--yodel-text-secondary)] hover:bg-[var(--yodel-panel)] hover:text-[var(--yodel-text)]'
            }`
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
