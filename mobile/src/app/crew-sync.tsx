import { useRouter } from 'expo-router';
import QRCode from 'qrcode';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomNavBar } from '@/components/yodel';
import { useYodelTheme } from '@/design/ThemeContext';
import { useYodelRadio } from '@/hooks/use-yodel-radio';

function QrMatrixView({
  value,
  size = 196,
  borderColor,
}: {
  value: string;
  size?: number;
  borderColor: string;
}) {
  const matrix = useMemo(() => {
    if (!value) return null;
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const count = qr.modules.size;
      // Run-length encode dark spans per row so React Native renders ~5x fewer Views
      const rowSpans: { start: number; len: number }[][] = [];
      for (let r = 0; r < count; r++) {
        const spans: { start: number; len: number }[] = [];
        let runStart = -1;
        for (let c = 0; c <= count; c++) {
          const dark = c < count && qr.modules.get(r, c) === 1;
          if (dark && runStart < 0) {
            runStart = c;
          } else if (!dark && runStart >= 0) {
            spans.push({ start: runStart, len: c - runStart });
            runStart = -1;
          }
        }
        rowSpans.push(spans);
      }
      return { count, rowSpans };
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) {
    return (
      <View style={[styles.qrFrame, { width: size + 24, height: size + 24, borderColor }]}>
        <Text style={{ color: '#0B1016', fontWeight: '700' }}>Generating QR…</Text>
      </View>
    );
  }

  const cellSize = Math.floor(size / matrix.count);
  const actualSize = cellSize * matrix.count;

  return (
    <View
      style={[styles.qrFrame, { padding: 14, borderColor }]}
      accessible
      accessibilityLabel="Crew Sync QR Code"
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={{ width: actualSize, height: actualSize, backgroundColor: '#FFFFFF' }}
        importantForAccessibility="no-hide-descendants"
      >
        {matrix.rowSpans.map((spans, rIdx) => (
          <View key={rIdx} style={{ position: 'relative', height: cellSize, width: actualSize }}>
            {spans.map((sp, sIdx) => (
              <View
                key={sIdx}
                style={{
                  position: 'absolute',
                  left: sp.start * cellSize,
                  width: sp.len * cellSize,
                  height: cellSize,
                  backgroundColor: '#0B1016',
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

export default function CrewSyncScreen() {
  const router = useRouter();
  const { theme } = useYodelTheme();
  const { state, exportCrewUri, importCrewUri } = useYodelRadio();

  const [refreshTick, setRefreshTick] = useState(0);
  const [importDraft, setImportDraft] = useState('');
  const [syncResult, setSyncResult] = useState<string | null>(null);

  const crewUri = useMemo(() => {
    void refreshTick;
    void state.groupPassphrase;
    void state.radioProfile;
    void state.opusBitrateKbps;
    void state.rooms.length;
    void state.wakeRules.length;
    return exportCrewUri();
  }, [
    exportCrewUri,
    refreshTick,
    state.groupPassphrase,
    state.radioProfile,
    state.opusBitrateKbps,
    state.rooms.length,
    state.wakeRules.length,
  ]);

  const sharedWakeCount = state.wakeRules.filter(
    (r) => r.engine === 'TEXT_KWS' && r.enabled,
  ).length;

  const maskedPass =
    state.groupPassphrase.length <= 4
      ? '••••'
      : `${state.groupPassphrase.slice(0, 3)}•••${state.groupPassphrase.slice(-2)}`;

  const handleImport = (uri: string) => {
    const trimmed = uri.trim();
    if (!trimmed) return;
    const msg = importCrewUri(trimmed);
    setSyncResult(msg);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable
          style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        >
          <Text style={[styles.backText, { color: theme.repairedCyan }]}>← Back</Text>
        </Pressable>
        <Text style={[styles.title, { color: theme.text }]}>CREW QR SYNC</Text>
        <Pressable
          style={[styles.refreshBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
          onPress={() => setRefreshTick((t) => t + 1)}
        >
          <Text style={[styles.refreshText, { color: theme.repairingAmber }]}>↻</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Scannable Crew QR Card */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Scan to Join Crew</Text>
          <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
            Point any crew member&apos;s stock camera at this QR to sync your AES-256-GCM key,
            rooms, LoRa profile, and shared wake words offline.
          </Text>

          <View style={styles.qrCenter}>
            <QrMatrixView value={crewUri} size={196} borderColor={theme.border} />
          </View>

          <View style={styles.metaGrid}>
            <View style={[styles.metaChip, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.metaLabel, { color: theme.textMuted }]}>CREW KEY</Text>
              <Text style={[styles.metaValue, { color: theme.text }]}>{maskedPass}</Text>
            </View>
            <View style={[styles.metaChip, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.metaLabel, { color: theme.textMuted }]}>RF PROFILE</Text>
              <Text style={[styles.metaValue, { color: theme.text }]}>
                {state.radioProfile === 'LIVE_SF7_BW500' ? 'SF7 · 500k' : 'SF10 · 250k'}
              </Text>
            </View>
            <View style={[styles.metaChip, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.metaLabel, { color: theme.textMuted }]}>OPUS</Text>
              <Text style={[styles.metaValue, { color: theme.text }]}>
                {state.opusBitrateKbps} kbps
              </Text>
            </View>
            <View style={[styles.metaChip, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.metaLabel, { color: theme.textMuted }]}>SHARED</Text>
              <Text style={[styles.metaValue, { color: theme.text }]}>
                {state.rooms.length} rooms · {sharedWakeCount} wakes
              </Text>
            </View>
          </View>

          <Text
            style={[
              styles.uriPreview,
              { backgroundColor: theme.bg, color: theme.textSecondary, borderColor: theme.border },
            ]}
            numberOfLines={2}
          >
            {crewUri}
          </Text>
        </View>

        {/* Import / Paste Deep Link Card */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Import Crew Link</Text>
          <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
            Scanning the QR opens `yodel://crew/v1?p=...` automatically, or paste a crew link below.
          </Text>

          <TextInput
            style={[
              styles.input,
              { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border },
            ]}
            value={importDraft}
            onChangeText={setImportDraft}
            placeholder="yodel://crew/v1?p=..."
            placeholderTextColor={theme.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
          />

          {syncResult ? (
            <View
              style={[
                styles.resultBanner,
                { backgroundColor: theme.liveTint, borderColor: theme.liveMint },
              ]}
            >
              <Text style={[styles.resultText, { color: theme.liveMint }]}>{syncResult}</Text>
            </View>
          ) : null}

          <View style={styles.actionRow}>
            <Pressable
              style={[
                styles.secondaryBtn,
                { backgroundColor: theme.repairedTint, borderColor: theme.repairedCyan },
              ]}
              onPress={() => {
                setImportDraft(crewUri);
                handleImport(crewUri);
              }}
            >
              <Text style={[styles.secondaryBtnText, { color: theme.repairedCyan }]}>
                TEST ROUND-TRIP
              </Text>
            </Pressable>

            <Pressable
              style={[styles.primaryBtn, { backgroundColor: theme.beacon }]}
              onPress={() => handleImport(importDraft)}
            >
              <Text style={[styles.primaryBtnText, { color: theme.beaconText }]}>
                IMPORT CREW
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
      <BottomNavBar active="crew" />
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
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  backText: { fontWeight: '700', fontSize: 13 },
  title: { fontWeight: '900', fontSize: 17, letterSpacing: 1.5 },
  refreshBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshText: { fontSize: 18, fontWeight: '800' },
  scroll: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  card: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
  },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  cardSub: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  qrCenter: { alignItems: 'center', marginVertical: 10 },
  qrFrame: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  metaChip: {
    width: '48%',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
  },
  metaLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  metaValue: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  uriPreview: {
    marginTop: 12,
    fontSize: 10,
    fontFamily: 'monospace',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  input: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryBtnText: { fontSize: 12, fontWeight: '800' },
  primaryBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryBtnText: { fontSize: 12, fontWeight: '800' },
  resultBanner: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  resultText: { fontSize: 12, fontWeight: '700' },
});
