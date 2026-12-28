export type YodelThemeMode = 'obsidian' | 'daylight';

export interface YodelTheme {
  mode: YodelThemeMode;
  bg: string;
  surface: string;
  panel: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  beacon: string;
  beaconText: string;
  beaconTint: string;
  txRed: string;
  txTint: string;
  liveMint: string;
  liveTint: string;
  repairedCyan: string;
  repairedTint: string;
  repairingAmber: string;
  repairingTint: string;
  wakeViolet: string;
}

/**
 * Penpot `Yodel · Mobile Design System & UI Sketches` (`r14`) exact color tokens.
 */
export const DARK_THEME: YodelTheme = {
  mode: 'obsidian',
  bg: '#0B1016',
  surface: '#151E28',
  panel: '#1E2B3A',
  border: '#2E4054',
  borderStrong: '#3B5169',
  text: '#F4F7FA',
  textSecondary: '#A8BBD0',
  textMuted: '#7B93AB',
  beacon: '#FF6A2B',
  beaconText: '#0B1016',
  beaconTint: '#2E180F',
  txRed: '#DC2626',
  txTint: '#361316',
  liveMint: '#2CEAA3',
  liveTint: '#0D3328',
  repairedCyan: '#38BDF8',
  repairedTint: '#0F2A3A',
  repairingAmber: '#FBBF24',
  repairingTint: '#34260D',
  wakeViolet: '#A78BFA',
};

/**
 * High-contrast Daylight Snow-Glare pair (Penpot QA-verified >= 4.5:1 contrast).
 */
export const DAYLIGHT_THEME: YodelTheme = {
  mode: 'daylight',
  bg: '#F4F7FA',
  surface: '#FFFFFF',
  panel: '#E8EEF5',
  border: '#CBD5E1',
  borderStrong: '#0B1016',
  text: '#0B1016',
  textSecondary: '#334155',
  textMuted: '#475569',
  beacon: '#C23B06',
  beaconText: '#FFFFFF',
  beaconTint: '#FFF1EB',
  txRed: '#B91C1C',
  txTint: '#FEE2E2',
  liveMint: '#047857',
  liveTint: '#D1FAE5',
  repairedCyan: '#0369A1',
  repairedTint: '#E0F2FE',
  repairingAmber: '#B45309',
  repairingTint: '#FEF3C7',
  wakeViolet: '#6D28D9',
};

export interface RiderBadgeStyle {
  color: string;
  chimeLabel: string;
}

export const RIDER_PALETTE: RiderBadgeStyle[] = [
  { color: '#2CEAA3', chimeLabel: 'COWBELL' },
  { color: '#38BDF8', chimeLabel: 'BELL' },
  { color: '#FBBF24', chimeLabel: 'WOODBLOCK' },
  { color: '#FB7185', chimeLabel: 'CHIRP' },
  { color: '#A78BFA', chimeLabel: 'MARIMBA' },
  { color: '#A3E635', chimeLabel: 'WHISTLE' },
];

export function riderAccentColor(seed: string | number): string {
  const str = String(seed);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return RIDER_PALETTE[hash % RIDER_PALETTE.length].color;
}

export const HIT_TARGETS = {
  heroPtt: 96,
  glovePill: 64,
  minTouch: 48,
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const RADII = {
  sm: 10,
  md: 14,
  lg: 18,
  hero: 26,
  pill: 999,
} as const;
