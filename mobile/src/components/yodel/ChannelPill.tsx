import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useYodelTheme } from '@/design/ThemeContext';
import { HIT_TARGETS, RADII } from '@/design/tokens';

/**
 * Penpot 56–64px Glove-Safe Channel Pill (`#CHAIR4` + `SF7 · 2 HOPS` metadata).
 */
export function ChannelPill({
  name,
  subLabel,
  active,
  onPress,
}: {
  name: string;
  subLabel: string;
  active: boolean;
  onPress: () => void;
}) {
  const { theme } = useYodelTheme();

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.pill,
        {
          backgroundColor: active ? theme.beaconTint : theme.surface,
          borderColor: active ? theme.beacon : theme.border,
          borderWidth: active ? 2 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.name,
          { color: active ? theme.text : theme.textSecondary },
        ]}
        numberOfLines={1}
      >
        {name}
      </Text>
      <Text
        style={[
          styles.sub,
          { color: active ? theme.beacon : theme.textMuted },
        ]}
        numberOfLines={1}
      >
        {subLabel}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: HIT_TARGETS.glovePill - 8,
    minWidth: 104,
    borderRadius: RADII.md,
    paddingHorizontal: 13,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  name: { fontSize: 14, fontWeight: '800', letterSpacing: 0.3 },
  sub: { fontSize: 10, fontWeight: '700', marginTop: 2, letterSpacing: 0.5 },
});
