import * as Linking from 'expo-linking';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { YodelThemeProvider, useYodelTheme } from '@/design/ThemeContext';
import YodelRadio from '../../modules/yodel-radio';

function ThemedNavigator() {
  const { theme, mode } = useYodelTheme();

  const navTheme = {
    ...(mode === 'daylight' ? DefaultTheme : DarkTheme),
    colors: {
      ...(mode === 'daylight' ? DefaultTheme.colors : DarkTheme.colors),
      background: theme.bg,
      card: theme.surface,
      text: theme.text,
      primary: theme.beacon,
    },
  };

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={mode === 'daylight' ? 'dark' : 'light'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="wake-words" />
        <Stack.Screen name="crew-sync" />
        <Stack.Screen name="radio-setup" />
        <Stack.Screen name="design-system" />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  useEffect(() => {
    const handleCrewUrl = (url: string | null) => {
      if (url && url.startsWith('yodel://crew/')) {
        try {
          YodelRadio.importCrewUri(url);
        } catch {
          // Ignore malformed external links
        }
      }
    };

    Linking.getInitialURL().then(handleCrewUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => handleCrewUrl(url));
    return () => sub.remove();
  }, []);

  return (
    <YodelThemeProvider>
      <ThemedNavigator />
    </YodelThemeProvider>
  );
}
