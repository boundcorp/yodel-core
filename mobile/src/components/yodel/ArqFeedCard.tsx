import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useYodelTheme } from '@/design/ThemeContext';
import { RADII, riderAccentColor } from '@/design/tokens';
import { ClipDeliveryStatus, VoiceFeedItem } from '../../../modules/yodel-radio';

export function ArqFeedCard({
  item,
  onReplay,
  onInspect,
}: {
  item: VoiceFeedItem;
  onReplay: (clipId: string) => void;
  onInspect?: (item: VoiceFeedItem) => void;
}) {
  const { theme } = useYodelTheme();
  const riderBarColor = item.isOutgoing ? theme.beacon : riderAccentColor(item.senderCallsign);
  const isTextOnly = item.totalFrames === 0;

  const badge = (() => {
    if (isTextOnly) {
      return item.isOutgoing
        ? { label: 'TEXT SENT ✓', color: theme.beacon, bg: theme.beaconTint }
        : { label: 'TEXT ✓', color: theme.repairedCyan, bg: theme.repairedTint };
    }
    switch (item.deliveryStatus as ClipDeliveryStatus) {
      case 'LIVE_CLEAN':
        return { label: 'LIVE ✓', color: theme.liveMint, bg: theme.liveTint };
      case 'REPAIRED':
        return {
          label: `REPAIRED ✓ +${item.repairedFrames}fr`,
          color: theme.repairedCyan,
          bg: theme.repairedTint,
        };
      case 'REPAIRING':
        return { label: 'REPAIRING…', color: theme.repairingAmber, bg: theme.repairingTint };
      case 'PARTIAL':
        return { label: 'PARTIAL', color: theme.repairingAmber, bg: theme.repairingTint };
      case 'SENT':
      default:
        return { label: 'SENT ✓', color: theme.beacon, bg: theme.beaconTint };
    }
  })();

  const time = new Date(item.timestampMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const secStr = `0:${String(Math.max(1, Math.round(item.durationMs / 1000))).padStart(2, '0')}`;

  return (
    <Pressable
      onPress={() => (isTextOnly ? onInspect?.(item) : onReplay(item.id))}
      onLongPress={() => onInspect?.(item)}
      style={[
        styles.card,
        {
          backgroundColor: theme.surface,
          borderColor:
            item.deliveryStatus === 'REPAIRING' ? theme.repairingAmber : theme.border,
        },
      ]}
    >
      <View style={[styles.riderBar, { backgroundColor: riderBarColor }]} />
      <View style={styles.body}>
        <View style={styles.topRow}>
          <Text style={[styles.sender, { color: theme.text }]} numberOfLines={1}>
            {item.isOutgoing ? `${item.senderCallsign} (you)` : item.senderCallsign} ·{' '}
            {isTextOnly ? 'TEXT' : secStr}
          </Text>
          <Pressable
            accessibilityLabel={`Inspect clip ${item.clipId}`}
            hitSlop={6}
            onPress={() => onInspect?.(item)}
            style={[styles.badge, { backgroundColor: badge.bg }]}
          >
            <Text style={[styles.badgeText, { color: badge.color }]}>{badge.label}</Text>
          </Pressable>
        </View>

        {item.transcript ? (
          <Text style={[styles.transcript, { color: theme.text }]} numberOfLines={2}>
            “{item.transcript}”
          </Text>
        ) : null}

        <View style={styles.footerRow}>
          <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
            {time} · ♪{item.chimeName} · {isTextOnly ? 'TEXT-ONLY' : `${item.totalFrames}fr`}
            {!item.isOutgoing
              ? ` · ${(item.hopCount ?? 0) === 0 ? 'DIRECT' : `${item.hopCount}-HOP`}`
              : ''}
            {item.rssiDbm != null ? ` · ${item.rssiDbm} dBm` : ''}
            {!item.isOutgoing && (item.liveLossPct ?? 0) > 0
              ? ` · ${item.liveLossPct}% lost`
              : ''}
          </Text>
          <Text style={[styles.replayCta, { color: badge.color }]}>
            {isTextOnly ? 'DETAILS' : item.deliveryStatus === 'REPAIRING' ? 'SYNCING…' : 'REPLAY ▶'}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 12,
    gap: 10,
  },
  riderBar: {
    width: 4,
    borderRadius: 2,
  },
  body: { flex: 1 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sender: { fontSize: 13, fontWeight: '800', flex: 1 },
  badge: {
    borderRadius: RADII.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  badgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  transcript: {
    fontSize: 13,
    fontStyle: 'italic',
    marginTop: 5,
    lineHeight: 18,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  meta: { fontSize: 11, fontWeight: '600', flex: 1 },
  replayCta: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
});
