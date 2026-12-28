import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

import { DARK_THEME, DAYLIGHT_THEME, YodelTheme, YodelThemeMode } from './tokens';

interface YodelThemeContextValue {
  theme: YodelTheme;
  mode: YodelThemeMode;
  setMode: (mode: YodelThemeMode) => void;
  toggleMode: () => void;
}

const YodelThemeContext = createContext<YodelThemeContextValue>({
  theme: DARK_THEME,
  mode: 'obsidian',
  setMode: () => {},
  toggleMode: () => {},
});

export function YodelThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<YodelThemeMode>('obsidian');

  const toggleMode = useCallback(() => {
    setMode((prev) => (prev === 'obsidian' ? 'daylight' : 'obsidian'));
  }, []);

  const value = useMemo<YodelThemeContextValue>(
    () => ({
      theme: mode === 'daylight' ? DAYLIGHT_THEME : DARK_THEME,
      mode,
      setMode,
      toggleMode,
    }),
    [mode, toggleMode],
  );

  return <YodelThemeContext.Provider value={value}>{children}</YodelThemeContext.Provider>;
}

export function useYodelTheme() {
  return useContext(YodelThemeContext);
}
