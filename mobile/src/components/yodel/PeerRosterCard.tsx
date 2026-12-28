import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useYodelTheme } from '@/design/ThemeContext';
import { RADII, riderAccentColor } from '@/design/tokens';
import type { PeerRider } from '../../../modules/yodel-radio';

function rssiBarCount(rssiDbm: number): number {
  if (rssiDbm >= -80) return 4;
  if (rssiDbm >= -95) return 3;
  if (rssiDbm >= -108) return 2;
  return 1;
}

function formatAge(lastSeenMs: number): string {
  const sec = Math.max(0, Math.round((Date.now() - lastSeenMs) / 1000));
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  return `${min}m ago`;
}

export function PeerRosterCard({
  peers,
  onAuditionPeer,
}: {
  peers: PeerRider[];
  onAuditionPeer: (senderId: number) => void;
}) {
  const { theme } = useYodelTheme();

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: theme.text }]}>
          Nearby Crew Roster ({peers.length})
        </Text>
        <Text style={[styles.badge, { color: peers.length > 0 ? theme.liveMint : theme.textMuted }]}>
          {peers.length > 0 ? '● LIVE BEACONS' : 'LISTENING'}
        </Text>
      </View>
      <Text style={[styles.sub, { color: theme.textSecondary }]}>
        Tap any crew member to audition their deterministic 2-note signature chime.
      </Text>

      {peers.length === 0 ? (
        <View style={[styles.emptyRow, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <Text style={[styles.emptyText, { color: theme.textMuted }]}>
            No nearby beacons yet. Crew members appear automatically when their radio beacons.
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {peers.map((p) => {
            const accent = riderAccentColor(p.senderId);
            const bars = rssiBarCount(p.rssiDbm);
            const barColor =
              bars >= 4
                ? theme.liveMint
                : bars === 3
                  ? theme.repairedCyan
                  : bars === 2
                    ? theme.repairingAmber
                    : theme.txRed;

            return (
              <Pressable
                key={p.senderId}
                style={[styles.peerRow, { backgroundColor: theme.bg, borderColor: theme.border }]}
                onPress={() => onAuditionPeer(p.senderId)}
              >
                <View style={[styles.avatar, { backgroundColor: `${accent}26`, borderColor: accent }]}>
                  <Text style={[styles.avatarText, { color: accent }]}>
                    {p.callsign.slice(0, 1).toUpperCase()}
                  </Text>
                </View>

                <View style={styles.peerMain}>
                  <View style={styles.nameRow}>
                    <Text style={[styles.callsign, { color: theme.text }]}>{p.callsign}</Text>
                    <View
                      style={[
                        styles.chimePill,
                        { backgroundColor: theme.repairedTint, borderColor: theme.repairedCyan },
                      ]}
                    >
                      <Text style={[styles.chimeText, { color: theme.repairedCyan }]}>
                        ♪ {p.chimeName}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.meta, { color: theme.textSecondary }]}>
                    ID 0x{p.senderId.toString(16).toUpperCase().padStart(4, '0')} · {formatAge(p.lastSeenMs)}
                  </Text>
                </View>

                <View style={styles.signalCol}>
                  <View style={styles.barsRow}>
                    {[1, 2, 3, 4].map((idx) => (
                      <View
                        key={idx}
                        style={[
                          styles.bar,
                          {
                            height: 5 + idx * 3,
                            backgroundColor: idx <= bars ? barColor : theme.border,
                          },
                        ]}
                      />
                    ))}
                  </View>
                  <Text style={[styles.rssiText, { color: barColor }]}>{p.rssiDbm} dBm</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADII.lg,
    padding: 16,
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { fontSize: 15, fontWeight: '800' },
  badge: { fontSize: 10, fontWeight: '900', letterSpacing: 0.7 },
  sub: { fontSize: 12, lineHeight: 17, marginTop: 4 },
  emptyRow: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: RADII.sm,
    padding: 12,
  },
  emptyText: { fontSize: 11, fontStyle: 'italic' },
  list: { marginTop: 12, gap: 8 },
  peerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15, fontWeight: '900' },
  peerMain: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  callsign: { fontSize: 13, fontWeight: '800' },
  chimePill: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  chimeText: { fontSize: 10, fontWeight: '800' },
  meta: { fontSize: 10, marginTop: 2, fontFamily: 'monospace' },
  signalCol: { alignItems: 'flex-end', gap: 3 },
  barsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  bar: { width: 4, borderRadius: 1.5 },
  rssiText: { fontSize: 10, fontWeight: '800', fontFamily: 'monospace' },
});
