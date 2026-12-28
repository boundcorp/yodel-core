import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useYodelTheme } from '@/design/ThemeContext';
import { RADII } from '@/design/tokens';
import { TransportKind, TransportStatus } from '../../../modules/yodel-radio';

export function HardwareTelemetryBar({
  transportKind,
  transportStatus,
  lastRssiDbm,
  pebbleConnected,
  windDenoiseEnabled,
  onPress,
}: {
  transportKind: TransportKind;
  transportStatus: TransportStatus;
  lastRssiDbm: number;
  pebbleConnected: boolean;
  windDenoiseEnabled: boolean;
  onPress?: () => void;
}) {
  const { theme } = useYodelTheme();
  const radioColor =
    transportStatus === 'CONNECTED'
      ? theme.liveMint
      : transportStatus === 'CONNECTING'
        ? theme.repairingAmber
        : theme.txRed;

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.bar,
        {
          backgroundColor: theme.surface,
          borderColor: theme.border,
        },
      ]}
    >
      <View style={styles.item}>
        <View style={[styles.dot, { backgroundColor: radioColor }]} />
        <Text style={[styles.label, { color: theme.text }]}>
          {transportKind === 'T1000E_BLE'
            ? 'T1000-E RF'
            : transportKind === 'MESHTASTIC_BLE'
              ? 'MESHTASTIC'
              : 'WI-FI MESH'}
        </Text>
      </View>

      <Text style={[styles.rssi, { color: theme.repairedCyan }]}>
        {lastRssiDbm !== 0 ? `${lastRssiDbm} dBm` : 'READY'}
      </Text>

      <View style={styles.item}>
        <View
          style={[
            styles.dot,
            { backgroundColor: windDenoiseEnabled ? theme.liveMint : theme.textMuted },
          ]}
        />
        <Text style={[styles.label, { color: theme.textSecondary }]}>HEADSET</Text>
      </View>

      <View style={styles.item}>
        <View
          style={[
            styles.dot,
            { backgroundColor: pebbleConnected ? theme.liveMint : theme.textMuted },
          ]}
        />
        <Text style={[styles.label, { color: theme.textSecondary }]}>PEBBLE</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 10,
  },
  item: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  rssi: { fontSize: 11, fontWeight: '800', fontFamily: 'monospace' },
});
