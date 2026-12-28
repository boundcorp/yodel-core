import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ArqFeedCard,
  ChannelPill,
  HeroPttBar,
  YodelBeaconMark,
  YodelIcon,
  YodelIconName,
  YodelLogoHorizontal,
  YodelLogoVertical,
  YodelWordmark,
} from '@/components/yodel';
import { useYodelTheme } from '@/design/ThemeContext';
import { RADII, RIDER_PALETTE } from '@/design/tokens';

const ICONS: { name: YodelIconName; label: string; color: string }[] = [
  { name: 'ptt', label: 'PTT MIC', color: '#FF6A2B' },
  { name: 't1000e', label: 'T1000-E', color: '#2CEAA3' },
  { name: 'helmet', label: 'HEADSET BT', color: '#38BDF8' },
  { name: 'pebble', label: 'PEBBLE', color: '#FBBF24' },
  { name: 'wake', label: 'WAKE WORD', color: '#A78BFA' },
  { name: 'relay', label: 'RELAY HOP', color: '#F4F7FA' },
];

export default function DesignSystemScreen() {
  const router = useRouter();
  const { theme, mode, toggleMode } = useYodelTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={styles.header}>
        <Pressable
          style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          onPress={() => router.back()}
        >
          <Text style={[styles.backText, { color: theme.repairedCyan }]}>← Back</Text>
        </Pressable>
        <Text style={[styles.title, { color: theme.text }]}>YODEL DESIGN KIT</Text>
        <Pressable
          style={[styles.modeBtn, { backgroundColor: theme.beaconTint, borderColor: theme.beacon }]}
          onPress={toggleMode}
        >
          <YodelIcon name={mode === 'daylight' ? 'moon' : 'sun'} size={15} color={theme.beacon} />
          <Text style={[styles.modeBtnText, { color: theme.beacon }]}>
            {mode === 'daylight' ? 'DARK' : 'LIGHT'}
          </Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Brandmarks */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Beacon Brandmark (SVG)</Text>
          <Text style={[styles.sectionSub, { color: theme.textSecondary }]}>
            Geometric triangle + negative-space Y + LoRa waves (Primary, Daylight, Mono &amp; 32px/18px checks).
          </Text>
          <View style={styles.brandRow}>
            <View style={styles.brandTile}>
              <YodelBeaconMark size={64} variant="primary" />
              <Text style={[styles.tileLabel, { color: theme.textMuted }]}>PRIMARY</Text>
            </View>
            <View style={styles.brandTile}>
              <YodelBeaconMark size={64} variant="daylight" />
              <Text style={[styles.tileLabel, { color: theme.textMuted }]}>DAYLIGHT</Text>
            </View>
            <View style={styles.brandTile}>
              <YodelBeaconMark size={64} variant="mono" />
              <Text style={[styles.tileLabel, { color: theme.textMuted }]}>MONO</Text>
            </View>
            <View style={styles.brandTile}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 64 }}>
                <YodelBeaconMark size={32} />
                <YodelBeaconMark size={18} />
              </View>
              <Text style={[styles.tileLabel, { color: theme.textMuted }]}>32 / 18PX</Text>
            </View>
          </View>
        </View>

        {/* Wordmark + Horizontal & Vertical Lockups */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Wordmark & Lockups</Text>

          <View style={[styles.lockupBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <Text style={[styles.boxTag, { color: theme.textMuted }]}>WORDMARK ONLY</Text>
            <YodelWordmark height={26} />
          </View>

          <View style={[styles.lockupBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <Text style={[styles.boxTag, { color: theme.textMuted }]}>HORIZONTAL LOCKUP</Text>
            <YodelLogoHorizontal markSize={42} showTagline />
          </View>

          <View style={[styles.lockupBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
            <Text style={[styles.boxTag, { color: theme.textMuted }]}>VERTICAL STACKED LOCKUP</Text>
            <YodelLogoVertical markSize={62} showTagline />
          </View>
        </View>

        {/* Voice Mesh Iconography */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Voice Mesh Icon Kit (24px)</Text>
          <View style={styles.iconGrid}>
            {ICONS.map((ic) => (
              <View
                key={ic.name}
                style={[styles.iconTile, { backgroundColor: theme.bg, borderColor: theme.border }]}
              >
                <YodelIcon
                  name={ic.name}
                  size={24}
                  color={ic.name === 'relay' ? theme.text : ic.color}
                />
                <Text style={[styles.tileLabel, { color: theme.textSecondary }]}>{ic.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 6 Per-Member Chime Colors */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>6 Per-Member Chime Colors</Text>
          <View style={styles.riderGrid}>
            {RIDER_PALETTE.map((r, i) => (
              <View key={r.chimeLabel} style={[styles.riderPill, { backgroundColor: r.color }]}>
                <Text style={styles.riderPillText}>
                  R{i + 1} · {r.chimeLabel}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Hero PTT States */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, gap: 10 }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Hero PTT Bar States (96px)</Text>
          <HeroPttBar
            roomName="#MAIN"
            profileLabel="SF7/500K"
            opusBitrateKbps={8}
            isTransmitting={false}
            activeSpeaker={null}
            micLevel={0}
            windCutDb={0}
            vadProbability={0}
            onPressIn={() => {}}
            onPressOut={() => {}}
          />
          <HeroPttBar
            roomName="#MAIN"
            profileLabel="SF7/500K"
            opusBitrateKbps={8}
            isTransmitting
            activeSpeaker={null}
            micLevel={0.78}
            windCutDb={9.2}
            vadProbability={0.94}
            onPressIn={() => {}}
            onPressOut={() => {}}
          />
          <HeroPttBar
            roomName="#MAIN"
            profileLabel="SF7/500K"
            opusBitrateKbps={8}
            isTransmitting={false}
            activeSpeaker="AUDREY"
            micLevel={0}
            windCutDb={0}
            vadProbability={0}
            onPressIn={() => {}}
            onPressOut={() => {}}
          />
        </View>

        {/* Channel Pills + ARQ Feed Card */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, gap: 10 }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Channel Pills &amp; ARQ Card</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <ChannelPill name="#MAIN" subLabel="4 · SF7" active onPress={() => {}} />
            <ChannelPill name="#SQUAD" subLabel="2 · 1 HOP" active={false} onPress={() => {}} />
          </View>
          <ArqFeedCard
            item={{
              id: 'demo-1',
              clipId: 14,
              roomId: 101,
              senderCallsign: 'AUDREY',
              chimeName: 'D-G',
              transcript: 'Radio check on #MAIN — loud and clear!',
              isOutgoing: false,
              deliveryStatus: 'REPAIRED',
              repairedFrames: 3,
              totalFrames: 12,
              durationMs: 4200,
              rssiDbm: -82,
              timestampMs: Date.now(),
            }}
            onReplay={() => {}}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  backText: { fontWeight: '800', fontSize: 12 },
  title: { fontWeight: '900', fontSize: 15, letterSpacing: 1.4 },
  modeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    borderWidth: 1.5,
  },
  modeBtnText: { fontSize: 11, fontWeight: '900', letterSpacing: 0.6 },
  scroll: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 16,
  },
  sectionTitle: { fontSize: 15, fontWeight: '900' },
  sectionSub: { fontSize: 12, lineHeight: 17, marginTop: 4 },
  brandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
  },
  brandTile: { alignItems: 'center', gap: 6 },
  tileLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  lockupBox: {
    marginTop: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    gap: 10,
  },
  boxTag: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  iconTile: {
    width: '31%',
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 6,
  },
  riderGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  riderPill: {
    borderRadius: RADII.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  riderPillText: { color: '#0B1016', fontSize: 11, fontWeight: '900' },
});
