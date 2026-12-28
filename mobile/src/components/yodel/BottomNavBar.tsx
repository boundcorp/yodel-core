import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useYodelTheme } from '@/design/ThemeContext';
import { RADII } from '@/design/tokens';

export type YodelTabId = 'ptt' | 'wake' | 'gear' | 'crew';

const TABS: { id: YodelTabId; label: string; route: '/' | '/wake-words' | '/radio-setup' | '/crew-sync' }[] = [
  { id: 'ptt', label: 'PTT', route: '/' },
  { id: 'wake', label: 'WAKE', route: '/wake-words' },
  { id: 'gear', label: 'GEAR', route: '/radio-setup' },
  { id: 'crew', label: 'CREW', route: '/crew-sync' },
];

/**
 * Penpot 4-Tab Yodel Bottom Navigation Bar (`PTT` · `WAKE` · `GEAR` · `CREW`).
 */
export function BottomNavBar({ active }: { active: YodelTabId }) {
  const router = useRouter();
  const { theme } = useYodelTheme();

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
        },
      ]}
    >
      {TABS.map((tab) => {
        const selected = tab.id === active;
        return (
          <Pressable
            key={tab.id}
            onPress={() => {
              if (!selected) {
                if (tab.route === '/') router.replace('/');
                else router.push(tab.route);
              }
            }}
            style={[
              styles.tab,
              selected && {
                backgroundColor: theme.beaconTint,
                borderColor: theme.beacon,
                borderWidth: 1.5,
              },
            ]}
          >
            <Text
              style={[
                styles.label,
                { color: selected ? theme.beacon : theme.textSecondary },
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
  },
});
