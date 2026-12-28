import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomNavBar, CrewMapWidget, PeerRosterCard } from '@/components/yodel';
import { useYodelTheme } from '@/design/ThemeContext';
import { useYodelRadio } from '@/hooks/use-yodel-radio';

const CUE_BUTTONS = [
  { id: 'START_TX', label: 'Start Yodel' },
  { id: 'STOP_TX', label: 'Stop Yodel' },
  { id: 'REPAIRED_READY', label: 'Repaired ✓' },
  { id: 'WAKE_DETECTED', label: 'Wake Hit' },
  { id: 'MUTE_ON', label: 'Mute On' },
  { id: 'CANCEL_TX', label: 'Cancel TX' },
];

export default function RadioSetupScreen() {
  const router = useRouter();
  const { theme } = useYodelTheme();
  const {
    state,
    switchTransport,
    setMaxHops,
    setVolumePttEnabled,
    setShareLocation,
    setMeshtasticTextOnly,
    dropLocationPin,
    clearPins,
    downloadSpeechPack,
    cancelSpeechPackDownload,
    deleteSpeechPack,
    scanBleDevices,
    connectBleDevice,
    addRoom,
    deleteRoom,
    clearFeed,
    clearRoomFeed,
    previewCue,
  } = useYodelRadio();

  const [newRoomName, setNewRoomName] = useState('');
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [diagExpanded, setDiagExpanded] = useState(false);

  const diagnosticsReport = useMemo(() => {
    const activeRoom = state.rooms[state.activeRoomIndex]?.name ?? '#MAIN';
    const repairedClips = state.feed.filter((f) => f.deliveryStatus === 'REPAIRED').length;
    const partialClips = state.feed.filter((f) => f.deliveryStatus === 'PARTIAL').length;
    return [
      `Yodel Voice Mesh Radio — Field Diagnostics`,
      `Callsign: ${state.callsign} | Room: ${activeRoom} (${state.rooms.length} rooms)`,
      `Transport: ${state.transportKind} (${state.transportStatus}) · ${state.transportDetail}`,
      `RF Profile: ${state.radioProfile} | maxHops: ${state.maxHops} | Last RSSI: ${state.lastRssiDbm} dBm`,
      `Audio DSP: ${state.codecLabel} | ${state.windDenoiseLabel} (cut -${state.windCutDb.toFixed(1)} dB)`,
      `ASR Backend: ${state.speechBackendLabel} (${state.speechPackState})`,
      `Counters: TX=${state.txPackets} RX=${state.rxPackets} REP=${state.framesRepaired} FEC=${state.fecRecovered} NACK=${state.nacksSent}`,
      `Feed: ${state.feed.length} clips (${repairedClips} repaired, ${partialClips} partial) | Peers: ${state.peers.length}`,
      `GPS: share=${state.shareLocation} (${state.selfLocation ? 'FIX' : 'NO FIX'}) | Pins: ${state.pins.length}`,
      `Hardware: VolumePTT=${state.volumePttEnabled} | Pebble=${state.pebbleConnected} | Wake=${state.wakeListenMode}`,
    ].join('\n');
  }, [state]);

  const handleShareDiag = async () => {
    try {
      await Share.share({
        title: 'Yodel RF Diagnostics',
        message: diagnosticsReport,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleScan = () => {
    const msg = scanBleDevices();
    setScanNote(msg);
  };

  const handleAddRoom = () => {
    if (!newRoomName.trim()) return;
    addRoom(newRoomName);
    setNewRoomName('');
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
        <Text style={[styles.title, { color: theme.text }]}>RADIO &amp; CREW HUB</Text>
        <View style={{ width: 62 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Transport & BLE T1000-E / Meshtastic Scanner */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Radio Transport</Text>
          <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
            Wi-Fi Mock for phone testing, T1000-E RF for fast live LoRa (`yodel-t1000e.uf2`), or
            Meshtastic Mesh to ride stock Meshtastic repeaters in town (`PRIVATE_APP`).
          </Text>

          <View style={styles.segmentRow}>
            {(
              [
                { kind: 'UDP_MOCK', label: 'Wi-Fi' },
                { kind: 'T1000E_BLE', label: 'T1000-E RF' },
                { kind: 'MESHTASTIC_BLE', label: 'Meshtastic' },
              ] as const
            ).map((opt) => {
              const active = state.transportKind === opt.kind;
              return (
                <Pressable
                  key={opt.kind}
                  style={[
                    styles.segmentBtn,
                    {
                      backgroundColor: active ? theme.repairedTint : theme.bg,
                      borderColor: active ? theme.repairedCyan : theme.border,
                    },
                  ]}
                  onPress={() => switchTransport(opt.kind)}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? theme.repairedCyan : theme.text },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.switchRow, { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: theme.border }]}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[styles.cardTitle, { color: theme.text, fontSize: 13 }]}>
                Meshtastic Text-Only (Crew Opt-In)
              </Text>
              <Text style={[styles.cardSub, { color: theme.textSecondary, marginBottom: 0 }]}>
                Sends only encrypted captions, GPS beacons, and rally pins over Meshtastic to avoid
                congesting public repeaters. Synced across crew via QR.
              </Text>
            </View>
            <Switch
              value={state.meshtasticTextOnly}
              onValueChange={setMeshtasticTextOnly}
              trackColor={{ false: theme.panel, true: theme.repairedCyan }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.rowBetween}>
            <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
              Status: {state.transportLabel} · {state.transportDetail}
            </Text>
            <Pressable
              style={[
                styles.scanBtn,
                { backgroundColor: theme.beaconTint, borderColor: theme.beacon },
              ]}
              onPress={handleScan}
            >
              <Text style={[styles.scanBtnText, { color: theme.beacon }]}>
                {state.isBleScanning ? 'SCANNING…' : 'SCAN BLE'}
              </Text>
            </Pressable>
          </View>

          {scanNote ? (
            <Text style={[styles.noteText, { color: theme.repairingAmber }]}>{scanNote}</Text>
          ) : null}

          {state.bleDevices.length > 0 ? (
            <View style={{ marginTop: 10, gap: 8 }}>
              {state.bleDevices.map((dev) => (
                <Pressable
                  key={dev.address}
                  style={[styles.deviceRow, { backgroundColor: theme.bg, borderColor: theme.border }]}
                  onPress={() => connectBleDevice(dev.address)}
                >
                  <View>
                    <Text style={[styles.deviceName, { color: theme.text }]}>{dev.name}</Text>
                    <Text style={[styles.deviceSub, { color: theme.textSecondary }]}>
                      {dev.address} · {dev.rssiDbm} dBm ·{' '}
                      {dev.isYodelFirmware ? 'Yodel RF' : 'Stock Meshtastic'}
                    </Text>
                  </View>
                  <Text style={[styles.connectLabel, { color: theme.liveMint }]}>CONNECT</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Text style={[styles.hintText, { color: theme.textMuted }]}>
              No BLE radios seen yet. Tap SCAN BLE to discover either Yodel-flashed T1000-Es or stock Meshtastic nodes.
            </Text>
          )}
        </View>

        {/* Pocket Hardware PTT */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.switchRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Pocket Volume-Down PTT</Text>
              <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
                Hold hardware Volume Down while Yodel is active to transmit hands-free without touching the screen.
              </Text>
            </View>
            <Switch
              value={state.volumePttEnabled}
              onValueChange={setVolumePttEnabled}
              trackColor={{ false: theme.panel, true: theme.beacon }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        {/* Relay Hop Limit */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Blind-Relay Hop Limit</Text>
          <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
            Controls `maxHops` in the unencrypted header so headless blind relays can repeat packets without your crew key.
          </Text>
          <View style={styles.hopRow}>
            {[
              { hops: 1, title: '1 Hop', sub: 'Direct RF' },
              { hops: 2, title: '2 Hops', sub: '1 Relay' },
              { hops: 3, title: '3 Hops', sub: 'Multi-Hop' },
            ].map((item) => {
              const active = state.maxHops === item.hops;
              return (
                <Pressable
                  key={item.hops}
                  style={[
                    styles.hopChip,
                    {
                      backgroundColor: active ? theme.beaconTint : theme.bg,
                      borderColor: active ? theme.beacon : theme.border,
                    },
                  ]}
                  onPress={() => setMaxHops(item.hops)}
                >
                  <Text
                    style={[
                      styles.hopTitle,
                      { color: active ? theme.beacon : theme.text },
                    ]}
                  >
                    {item.title}
                  </Text>
                  <Text style={[styles.hopSub, { color: theme.textSecondary }]}>{item.sub}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Custom Crew Rooms */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>
            Crew Rooms ({state.rooms.length})
          </Text>
          <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
            Rooms persist on-device and sync automatically via Crew QR codes.
          </Text>

          <View style={styles.addRow}>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border },
              ]}
              value={newRoomName}
              onChangeText={setNewRoomName}
              placeholder="#ALPHA"
              placeholderTextColor={theme.textMuted}
              autoCapitalize="characters"
            />
            <Pressable
              style={[styles.addBtn, { backgroundColor: theme.beacon }]}
              onPress={handleAddRoom}
            >
              <Text style={[styles.addBtnText, { color: theme.beaconText }]}>ADD</Text>
            </Pressable>
          </View>

          <View style={styles.roomList}>
            {state.rooms.map((r) => (
              <View
                key={r.id}
                style={[styles.roomPill, { backgroundColor: theme.bg, borderColor: theme.border }]}
              >
                <Text style={[styles.roomPillText, { color: theme.text }]}>{r.name}</Text>
                {state.rooms.length > 1 ? (
                  <Pressable onPress={() => deleteRoom(r.id)}>
                    <Text style={[styles.removeX, { color: theme.txRed }]}>✕</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        </View>

        {/* Offline Tactical Crew GPS Map & Encrypted Rally Pins */}
        <CrewMapWidget
          selfCallsign={state.callsign}
          selfLocation={state.selfLocation}
          shareLocation={state.shareLocation}
          peers={state.peers}
          pins={state.pins}
          onToggleShareLocation={setShareLocation}
          onDropPin={dropLocationPin}
          onClearPins={clearPins}
          onAuditionPeer={(senderId) => previewCue(`RIDER:${senderId}`)}
        />

        {/* Live Nearby Crew Roster with RSSI Signal Bars */}
        <PeerRosterCard
          peers={state.peers}
          onAuditionPeer={(senderId) => previewCue(`RIDER:${senderId}`)}
        />

        {/* Earcon Soundboard */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Radio Audio Cues</Text>
          <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
            Tap any cue to audition it in your headset.
          </Text>
          <View style={styles.cueGrid}>
            {CUE_BUTTONS.map((c) => (
              <Pressable
                key={c.id}
                style={[
                  styles.cueBtn,
                  { backgroundColor: theme.repairedTint, borderColor: theme.repairedCyan },
                ]}
                onPress={() => previewCue(c.id)}
              >
                <Text style={[styles.cueBtnText, { color: theme.repairedCyan }]}>♪ {c.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Offline Speech & Wake Model Pack (sherpa-onnx) */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.rowBetweenTop}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>
                Offline ASR &amp; Wake Pack
              </Text>
              <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
                Active backend: {state.speechBackendLabel}. Download the SHA-256 verified{' '}
                {state.speechPackSizeMb.toFixed(0)} MB `sherpa-onnx` Zipformer EN-20M pack over Wi-Fi
                for 100% offline captions &amp; zero-shot wake words.
              </Text>
            </View>
            <View
              style={[
                styles.packBadge,
                {
                  backgroundColor:
                    state.speechPackState === 'INSTALLED'
                      ? theme.liveTint
                      : state.speechPackState === 'ERROR'
                        ? theme.txTint
                        : theme.repairedTint,
                  borderColor:
                    state.speechPackState === 'INSTALLED'
                      ? theme.liveMint
                      : state.speechPackState === 'ERROR'
                        ? theme.txRed
                        : theme.repairedCyan,
                },
              ]}
            >
              <Text
                style={[
                  styles.packBadgeText,
                  {
                    color:
                      state.speechPackState === 'INSTALLED'
                        ? theme.liveMint
                        : state.speechPackState === 'ERROR'
                          ? theme.txRed
                          : theme.repairedCyan,
                  },
                ]}
              >
                {state.speechPackState === 'INSTALLED'
                  ? 'READY ✓'
                  : state.speechPackState === 'DOWNLOADING'
                    ? `${state.speechPackProgress}%`
                    : state.speechPackState === 'VERIFYING'
                      ? 'SHA-256…'
                      : state.speechPackState === 'ERROR'
                        ? 'ERROR'
                        : 'OS FALLBACK'}
              </Text>
            </View>
          </View>

          {state.speechPackState === 'DOWNLOADING' || state.speechPackState === 'VERIFYING' ? (
            <View style={[styles.progressTrack, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: theme.beacon,
                    width: `${Math.max(4, state.speechPackProgress)}%`,
                  },
                ]}
              />
            </View>
          ) : null}

          <View style={styles.rowBetween}>
            <Text style={[styles.metaLine, { color: theme.textSecondary }]}>
              {state.speechPackDetail}
            </Text>
            {state.speechPackState === 'DOWNLOADING' || state.speechPackState === 'VERIFYING' ? (
              <Pressable
                style={[styles.dangerBtn, { backgroundColor: theme.txTint, borderColor: theme.txRed }]}
                onPress={cancelSpeechPackDownload}
              >
                <Text style={[styles.dangerBtnText, { color: theme.txRed }]}>CANCEL</Text>
              </Pressable>
            ) : state.speechPackState === 'INSTALLED' ? (
              <Pressable
                style={[styles.dangerBtn, { backgroundColor: theme.txTint, borderColor: theme.txRed }]}
                onPress={deleteSpeechPack}
              >
                <Text style={[styles.dangerBtnText, { color: theme.txRed }]}>REMOVE PACK</Text>
              </Pressable>
            ) : (
              <Pressable
                style={[styles.scanBtn, { backgroundColor: theme.beaconTint, borderColor: theme.beacon }]}
                onPress={downloadSpeechPack}
              >
                <Text style={[styles.scanBtnText, { color: theme.beacon }]}>DOWNLOAD PACK</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* RF & DSP Diagnostics Export */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.rowBetweenTop}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>RF &amp; DSP Diagnostics</Text>
              <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
                Export anonymized link telemetry &amp; codec counters for field range logs (crew key never included).
              </Text>
            </View>
          </View>

          <View style={styles.diagGrid}>
            <View style={[styles.diagCell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.diagLabel, { color: theme.textMuted }]}>TX / RX PKTS</Text>
              <Text style={[styles.diagValue, { color: theme.text }]}>
                {state.txPackets} / {state.rxPackets}
              </Text>
            </View>
            <View style={[styles.diagCell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.diagLabel, { color: theme.textMuted }]}>ARQ REPAIRED</Text>
              <Text style={[styles.diagValue, { color: theme.repairedCyan }]}>
                +{state.framesRepaired} fr ({state.nacksSent} NACK)
              </Text>
            </View>
            <View style={[styles.diagCell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.diagLabel, { color: theme.textMuted }]}>OPUS / LAST FR</Text>
              <Text style={[styles.diagValue, { color: theme.liveMint }]}>
                {state.opusBitrateKbps}k · {state.lastFrameBytes || 59} B
              </Text>
            </View>
            <View style={[styles.diagCell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.diagLabel, { color: theme.textMuted }]}>WIND DENOISE</Text>
              <Text style={[styles.diagValue, { color: theme.beacon }]}>
                {state.windDenoiseEnabled
                  ? state.windCutDb > 0.1
                    ? `ON (-${state.windCutDb.toFixed(0)} dB)`
                    : 'ON (HPF+RNN)'
                  : 'OFF'}
              </Text>
            </View>
          </View>

          {diagExpanded ? (
            <Text
              style={[
                styles.diagPre,
                { backgroundColor: theme.bg, color: theme.textSecondary, borderColor: theme.border },
              ]}
            >
              {diagnosticsReport}
            </Text>
          ) : null}

          <View style={styles.diagActions}>
            <Pressable
              style={[
                styles.cueBtn,
                { flex: 1, alignItems: 'center', backgroundColor: theme.bg, borderColor: theme.border },
              ]}
              onPress={() => setDiagExpanded((e) => !e)}
            >
              <Text style={[styles.cueBtnText, { color: theme.textSecondary }]}>
                {diagExpanded ? 'HIDE REPORT' : 'PREVIEW REPORT'}
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.scanBtn,
                {
                  flex: 1,
                  alignItems: 'center',
                  paddingVertical: 8,
                  backgroundColor: theme.beaconTint,
                  borderColor: theme.beacon,
                },
              ]}
              onPress={handleShareDiag}
            >
              <Text style={[styles.scanBtnText, { color: theme.beacon }]}>EXPORT / SHARE</Text>
            </Pressable>
          </View>
        </View>

        {/* Storage Maintenance */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Persisted Voice Feed</Text>
              <Text style={[styles.cardSub, { color: theme.textSecondary }]}>
                {state.feed.length} verified clips saved offline on this phone.
              </Text>
            </View>
            <Pressable
              style={[
                styles.dangerBtn,
                { backgroundColor: theme.txTint, borderColor: theme.txRed },
              ]}
              onPress={clearFeed}
            >
              <Text style={[styles.dangerBtnText, { color: theme.txRed }]}>CLEAR ALL</Text>
            </Pressable>
          </View>
          {state.feed.length > 0 ? (
            <View style={styles.roomList}>
              {state.rooms.map((r) => {
                const count = state.feed.filter((item) => item.roomId === r.id).length;
                if (count === 0) return null;
                return (
                  <Pressable
                    key={r.id}
                    style={[styles.roomPill, { backgroundColor: theme.bg, borderColor: theme.border }]}
                    onPress={() => clearRoomFeed(r.id)}
                  >
                    <Text style={[styles.roomPillText, { color: theme.textSecondary }]}>
                      Clear {r.name} ({count})
                    </Text>
                    <Text style={[styles.removeX, { color: theme.txRed }]}>✕</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      </ScrollView>
      <BottomNavBar active="gear" />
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
  title: { fontWeight: '900', fontSize: 16, letterSpacing: 1.4 },
  scroll: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  card: {
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
  },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  cardSub: { fontSize: 12, lineHeight: 17, marginTop: 4 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  segmentRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  segmentBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  segmentText: { fontSize: 13, fontWeight: '800' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 12,
  },
  rowBetweenTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  packBadge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  packBadgeText: { fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
    marginTop: 10,
  },
  progressFill: { height: '100%', borderRadius: 999 },
  metaLine: { fontSize: 11, flex: 1 },
  scanBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  scanBtnText: { fontSize: 11, fontWeight: '800' },
  noteText: { fontSize: 11, marginTop: 8, fontWeight: '600' },
  hintText: { fontSize: 11, marginTop: 10, fontStyle: 'italic' },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
  },
  deviceName: { fontSize: 13, fontWeight: '700' },
  deviceSub: { fontSize: 11, marginTop: 2 },
  connectLabel: { fontSize: 11, fontWeight: '800' },
  hopRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  hopChip: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 10,
    alignItems: 'center',
  },
  hopTitle: { fontSize: 13, fontWeight: '800' },
  hopSub: { fontSize: 10, marginTop: 2 },
  addRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  addBtn: {
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  addBtnText: { fontWeight: '800', fontSize: 12 },
  roomList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  roomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  roomPillText: { fontSize: 12, fontWeight: '700' },
  removeX: { fontSize: 12, fontWeight: '900' },
  cueGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  cueBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  cueBtnText: { fontSize: 12, fontWeight: '700' },
  subSection: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  dangerBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dangerBtnText: { fontSize: 11, fontWeight: '800' },
  diagGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  diagCell: {
    width: '48%',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  diagLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  diagValue: { fontSize: 12, fontWeight: '800', marginTop: 2, fontFamily: 'monospace' },
  diagPre: {
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    fontSize: 10,
    lineHeight: 15,
    fontFamily: 'monospace',
  },
  diagActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
});
