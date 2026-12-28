import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useYodelTheme } from '@/design/ThemeContext';
import { HIT_TARGETS, RADII } from '@/design/tokens';

/**
 * Penpot `01` + `01B` 96px Thick-Mitten-Safe Hero PTT Bar.
 * Adapts across 3 states:
 *   - Idle (Beacon Flare #FF6A2B / Daylight #C23B06)
 *   - Live TX (TX Crimson #DC2626 + live waveform bars + Wind-Cut / VAD telemetry)
 *   - Live RX (Live Mint + speaker badge + Spotify-ducked indicator)
 */
export function HeroPttBar({
  roomName,
  profileLabel,
  opusBitrateKbps,
  isTransmitting,
  activeSpeaker,
  micLevel,
  rxLevel = 0,
  windCutDb,
  vadProbability,
  textOnlyMode = false,
  onPressIn,
  onPressOut,
}: {
  roomName: string;
  profileLabel: string;
  opusBitrateKbps: number;
  isTransmitting: boolean;
  activeSpeaker: string | null;
  micLevel: number;
  rxLevel?: number;
  windCutDb: number;
  vadProbability: number;
  textOnlyMode?: boolean;
  onPressIn: () => void;
  onPressOut: () => void;
}) {
  const { theme } = useYodelTheme();

  const isRx = !isTransmitting && Boolean(activeSpeaker);
  const bg = isTransmitting
    ? theme.txRed
    : isRx
      ? theme.liveTint
      : theme.beacon;
  const borderColor = isTransmitting
    ? '#FFFFFF'
    : isRx
      ? theme.liveMint
      : theme.mode === 'daylight'
        ? '#0B1016'
        : 'transparent';
  const primaryTextColor = isTransmitting
    ? '#FFFFFF'
    : isRx
      ? theme.liveMint
      : theme.beaconText;
  const subTextColor = isTransmitting
    ? '#FEE2E2'
    : isRx
      ? theme.text
      : theme.beaconText;

  const activeLevel = isTransmitting ? micLevel : isRx ? Math.max(rxLevel, 0.25) : 0;
  const waveHeights = [0.42, 0.78, 1.0, 0.7, 0.45].map((w) =>
    Math.max(10, Math.round((12 + activeLevel * 28) * w)),
  );

  return (
    <Pressable
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.bar,
        {
          backgroundColor: bg,
          borderColor,
          borderWidth: borderColor === 'transparent' ? 0 : 2,
          transform: [{ scale: isTransmitting ? 0.98 : 1 }],
        },
      ]}
    >
      {isRx ? (
        <View style={[styles.rxAvatar, { backgroundColor: theme.liveMint }]}>
          <Text style={styles.rxAvatarText}>
            {(activeSpeaker ?? 'R').slice(0, 1).toUpperCase()}
          </Text>
        </View>
      ) : (
        <View
          style={[
            styles.pttRing,
            {
              borderColor: isTransmitting ? '#FFFFFF' : theme.beaconText,
            },
          ]}
        >
          <View
            style={[
              styles.pttDot,
              { backgroundColor: isTransmitting ? '#FFFFFF' : theme.beaconText },
            ]}
          />
        </View>
      )}

      <View style={styles.textCol}>
        <Text style={[styles.title, { color: primaryTextColor }]} numberOfLines={1}>
          {isTransmitting
            ? textOnlyMode
              ? 'DICTATING · TEXT-ONLY TX'
              : 'LIVE TX · TRANSMITTING'
            : isRx
              ? `${activeSpeaker} · LIVE RX`
              : textOnlyMode
                ? 'HOLD TO TEXT · MESHTASTIC'
                : 'HOLD TO YODEL'}
        </Text>
        <Text style={[styles.sub, { color: subTextColor }]} numberOfLines={1}>
          {isTransmitting
            ? textOnlyMode
              ? 'ENCRYPTED CAPTION ONLY · NO AUDIO BURST'
              : `WIND-CUT -${windCutDb.toFixed(0)}dB · VAD ${Math.round(vadProbability * 100)}% · ${opusBitrateKbps} KBPS`
            : isRx
              ? 'SPOTIFY DUCKED · YODEL-ARQ LIVE'
              : textOnlyMode
                ? `${roomName} · TEXT-ONLY MESH · POCKET OR PEBBLE`
                : `${roomName} · ${profileLabel} · POCKET OR PEBBLE`}
        </Text>
      </View>

      {isTransmitting || isRx ? (
        <View style={styles.waveRow}>
          {waveHeights.map((h, i) => (
            <View
              key={i}
              style={[
                styles.waveBar,
                { height: h, backgroundColor: isTransmitting ? '#FFFFFF' : theme.liveMint },
              ]}
            />
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: HIT_TARGETS.heroPtt,
    borderRadius: RADII.hero,
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  pttRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pttDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  rxAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rxAvatarText: {
    color: '#0B1016',
    fontSize: 20,
    fontWeight: '900',
  },
  textCol: { flex: 1 },
  title: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  sub: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginTop: 3,
    opacity: 0.9,
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  waveBar: {
    width: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
});
