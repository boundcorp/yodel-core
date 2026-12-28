import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  FlatList,
  Modal,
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

import {
  ArqFeedCard,
  BottomNavBar,
  ChannelPill,
  CrewMapWidget,
  HardwareTelemetryBar,
  HeroPttBar,
  YodelIcon,
  YodelLogoHorizontal,
} from '@/components/yodel';
import { useYodelTheme } from '@/design/ThemeContext';
import { RADII } from '@/design/tokens';
import { useYodelRadio } from '@/hooks/use-yodel-radio';
import type { VoiceFeedItem } from '../../modules/yodel-radio';

type FeedFilterMode = 'ALL' | 'INCOMING' | 'REPAIRED';

export default function YodelScreen() {
  const router = useRouter();
  const { theme, mode, toggleMode } = useYodelTheme();
  const {
    state,
    pressPtt,
    releasePtt,
    selectRoom,
    setRadioProfile,
    setOpusBitrate,
    setWindDenoiseEnabled,
    setShareLocation,
    sendTextMessage,
    dropLocationPin,
    clearPins,
    previewCue,
    setMuted,
    sendTestYodel,
    updateIdentity,
    setMockOptions,
    replayClip,
  } = useYodelRadio();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [feedQuery, setFeedQuery] = useState('');
  const [feedFilter, setFeedFilter] = useState<FeedFilterMode>('ALL');
  const [filterActiveRoomOnly, setFilterActiveRoomOnly] = useState(false);
  const [inspectedClip, setInspectedClip] = useState<VoiceFeedItem | null>(null);
  const [draftCallsign, setDraftCallsign] = useState(state.callsign);
  const [draftPassphrase, setDraftPassphrase] = useState(state.groupPassphrase);
  const [draftLoopback, setDraftLoopback] = useState(state.loopbackSelf);
  const [draftLoss, setDraftLoss] = useState(String(state.simulatedLossPct));

  const activeRoom = state.rooms[state.activeRoomIndex] ?? { id: 101, name: '#MAIN' };
  const profileShort = state.radioProfile === 'LIVE_SF7_BW500' ? 'SF7/500K' : 'SF10/250K';
  const isMeshtasticTextOnly = state.transportKind === 'MESHTASTIC_BLE' && state.meshtasticTextOnly;

  const handleSendText = () => {
    const clean = textDraft.trim();
    if (!clean) return;
    sendTextMessage(clean);
    setTextDraft('');
  };

  const incomingCount = state.feed.filter((item) => !item.isOutgoing).length;
  const repairedCount = state.feed.filter((item) => item.deliveryStatus === 'REPAIRED').length;

  const visibleFeed = state.feed.filter((item) => {
    if (filterActiveRoomOnly && item.roomId !== activeRoom.id) return false;
    if (feedFilter === 'INCOMING' && item.isOutgoing) return false;
    if (feedFilter === 'REPAIRED' && item.deliveryStatus !== 'REPAIRED') return false;
    const q = feedQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      item.senderCallsign.toLowerCase().includes(q) ||
      (item.transcript ?? '').toLowerCase().includes(q)
    );
  });

  const handleShareClipTelemetry = async (clip: VoiceFeedItem) => {
    const roomLabel = state.rooms.find((r) => r.id === clip.roomId)?.name ?? `#${clip.roomId}`;
    const hops = clip.isOutgoing
      ? 'LOCAL TX'
      : (clip.hopCount ?? 0) === 0
        ? 'DIRECT'
        : `${clip.hopCount}-HOP RELAY`;
    const msg = [
      `Yodel Clip Telemetry · #${clip.clipId}`,
      `From: ${clip.senderCallsign} | Room: ${roomLabel} | Chime: ♪${clip.chimeName}`,
      `Status: ${clip.deliveryStatus} (+${clip.repairedFrames}/${clip.totalFrames} fr repaired, ${clip.liveLossPct ?? 0}% live loss)`,
      `Link: ${hops}${clip.rssiDbm != null ? ` · ${clip.rssiDbm} dBm` : ''}`,
      clip.transcript ? `Caption: "${clip.transcript}"` : null,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await Share.share({ title: `Yodel Clip #${clip.clipId}`, message: msg });
    } catch {
      // User dismissed share sheet
    }
  };

  const openSettings = () => {
    setDraftCallsign(state.callsign);
    setDraftPassphrase(state.groupPassphrase);
    setDraftLoopback(state.loopbackSelf);
    setDraftLoss(String(state.simulatedLossPct));
    setSettingsOpen(true);
  };

  const saveSettings = () => {
    updateIdentity(draftCallsign, draftPassphrase);
    const parsedLoss = Math.max(0, Math.min(50, parseInt(draftLoss, 10) || 0));
    setMockOptions(draftLoopback, parsedLoss);
    setSettingsOpen(false);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={['top', 'left', 'right']}>
      <View style={styles.container}>
        {/* Top Brand + Glare Toggle + RF Badge + Settings */}
        <View style={styles.header}>
          <Pressable
            accessibilityLabel="Open Yodel Design System"
            onPress={() => router.push('/design-system')}
          >
            <YodelLogoHorizontal markSize={32} />
          </Pressable>

          <View style={styles.headerActions}>
            <Pressable
              style={[
                styles.rfBadge,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
              onPress={() =>
                setRadioProfile(
                  state.radioProfile === 'LIVE_SF7_BW500' ? 'DEEP_SF10_BW250' : 'LIVE_SF7_BW500',
                )
              }
            >
              <Text style={[styles.rfBadgeText, { color: theme.repairedCyan }]}>
                {profileShort} · {state.opusBitrateKbps}K
              </Text>
            </Pressable>

            <Pressable
              accessibilityLabel="Toggle Daylight Glare Mode"
              style={[
                styles.iconBtn,
                {
                  backgroundColor: mode === 'daylight' ? theme.beaconTint : theme.surface,
                  borderColor: mode === 'daylight' ? theme.beacon : theme.border,
                },
              ]}
              onPress={toggleMode}
            >
              <YodelIcon
                name={mode === 'daylight' ? 'moon' : 'sun'}
                size={16}
                color={mode === 'daylight' ? theme.beacon : theme.repairingAmber}
              />
            </Pressable>

            <Pressable
              accessibilityLabel="⚙"
              style={[styles.iconBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={openSettings}
            >
              <Text style={[styles.iconBtnText, { color: theme.text }]}>⚙</Text>
            </Pressable>
          </View>
        </View>

        {/* Penpot Multi-Device Hardware Telemetry Bar */}
        <HardwareTelemetryBar
          transportKind={state.transportKind}
          transportStatus={state.transportStatus}
          lastRssiDbm={state.lastRssiDbm}
          pebbleConnected={state.pebbleConnected}
          windDenoiseEnabled={state.windDenoiseEnabled}
          onPress={() => router.push('/radio-setup')}
        />

        {/* Glove-Safe Channel Pills (Penpot 01) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.roomRow}
          style={styles.roomScroll}
        >
          {state.rooms.map((room, idx) => (
            <ChannelPill
              key={room.id}
              name={room.name}
              subLabel={
                idx === state.activeRoomIndex
                  ? `${state.maxHops} HOP · ${state.radioProfile === 'LIVE_SF7_BW500' ? 'SF7' : 'SF10'}`
                  : `ROOM #${room.id}`
              }
              active={idx === state.activeRoomIndex}
              onPress={() => selectRoom(idx)}
            />
          ))}
        </ScrollView>

        {/* Compact DSP + Mute + Test Yodel Strip */}
        <View style={[styles.dspStrip, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Pressable
            style={[
              styles.smallChip,
              {
                backgroundColor: state.windDenoiseEnabled ? theme.repairedTint : theme.bg,
                borderColor: state.windDenoiseEnabled ? theme.repairedCyan : theme.border,
              },
            ]}
            onPress={() => setWindDenoiseEnabled(!state.windDenoiseEnabled)}
          >
            <Text
              style={[
                styles.smallChipText,
                { color: state.windDenoiseEnabled ? theme.repairedCyan : theme.textMuted },
              ]}
            >
              {state.windDenoiseEnabled
                ? state.windCutDb > 0.1
                  ? `RNNoise -${state.windCutDb.toFixed(0)}dB`
                  : 'HPF+RNNoise'
                : 'Denoise OFF'}
            </Text>
          </Pressable>

          <View style={styles.bitrateRow}>
            {[6, 8, 12].map((kbps) => (
              <Pressable
                key={kbps}
                style={[
                  styles.kbpsChip,
                  {
                    backgroundColor: state.opusBitrateKbps === kbps ? theme.beaconTint : theme.bg,
                    borderColor: state.opusBitrateKbps === kbps ? theme.beacon : theme.border,
                  },
                ]}
                onPress={() => setOpusBitrate(kbps)}
              >
                <Text
                  style={[
                    styles.kbpsText,
                    { color: state.opusBitrateKbps === kbps ? theme.beacon : theme.textSecondary },
                  ]}
                >
                  {kbps}k
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            style={[
              styles.smallChip,
              {
                backgroundColor: state.isMuted ? theme.txTint : theme.liveTint,
                borderColor: state.isMuted ? theme.txRed : theme.liveMint,
              },
            ]}
            onPress={() => setMuted(!state.isMuted)}
          >
            <Text
              style={[
                styles.smallChipText,
                { color: state.isMuted ? theme.txRed : theme.liveMint },
              ]}
            >
              {state.isMuted ? 'MUTED' : 'AUDIO'}
            </Text>
          </Pressable>

          <Pressable
            style={[styles.smallChip, { backgroundColor: theme.panel, borderColor: theme.repairedCyan }]}
            onPress={sendTestYodel}
          >
            <Text style={[styles.smallChipText, { color: theme.repairedCyan }]}>TEST YODEL</Text>
          </Pressable>
        </View>

        {/* Live Telemetry & Caption Status Line */}
        <View style={styles.statusRow}>
          <Text style={[styles.statusLine, { color: theme.textSecondary }]} numberOfLines={1}>
            {state.statusBanner}
          </Text>
          <Text style={[styles.telemetryMini, { color: theme.textMuted }]}>
            TX {state.txPackets} · RX {state.rxPackets} · REP {state.framesRepaired}
          </Text>
        </View>

        {/* Verified Voice Feed Header + Crew Map Toggle + Room Filter */}
        <View style={styles.feedHeader}>
          <Text style={[styles.feedHeaderTitle, { color: theme.textMuted }]}>
            VERIFIED FEED ({visibleFeed.length}/{state.feed.length})
          </Text>
          <View style={styles.feedHeaderActions}>
            <Pressable
              accessibilityLabel="Toggle Crew Map"
              style={[
                styles.roomFilterBtn,
                {
                  backgroundColor: showMap ? theme.beaconTint : theme.surface,
                  borderColor: showMap
                    ? theme.beacon
                    : state.peers.some((p) => p.lat != null) || state.pins.length > 0
                      ? theme.liveMint
                      : theme.border,
                },
              ]}
              onPress={() => setShowMap((v) => !v)}
            >
              <Text
                style={[
                  styles.roomFilterText,
                  {
                    color: showMap
                      ? theme.beacon
                      : state.peers.some((p) => p.lat != null) || state.pins.length > 0
                        ? theme.liveMint
                        : theme.repairedCyan,
                  },
                ]}
              >
                {showMap
                  ? 'HIDE MAP'
                  : `MAP${state.peers.filter((p) => p.lat != null).length > 0 ? ` (${state.peers.filter((p) => p.lat != null).length})` : ''}`}
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.roomFilterBtn,
                {
                  backgroundColor: filterActiveRoomOnly ? theme.beaconTint : theme.surface,
                  borderColor: filterActiveRoomOnly ? theme.beacon : theme.border,
                },
              ]}
              onPress={() => setFilterActiveRoomOnly(!filterActiveRoomOnly)}
            >
              <Text
                style={[
                  styles.roomFilterText,
                  { color: filterActiveRoomOnly ? theme.beacon : theme.repairedCyan },
                ]}
              >
                {filterActiveRoomOnly ? `${activeRoom.name} ONLY` : 'ALL ROOMS'}
              </Text>
            </Pressable>
          </View>
        </View>

        {showMap ? (
          <View style={styles.mapDrawer}>
            <CrewMapWidget
              compact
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
          </View>
        ) : null}

        {/* Meshtastic Crew Text-Only Quick Composer */}
        {isMeshtasticTextOnly ? (
          <View style={[styles.textComposerRow, { backgroundColor: theme.surface, borderColor: theme.repairedCyan }]}>
            <TextInput
              style={[styles.textComposerInput, { color: theme.text }]}
              value={textDraft}
              onChangeText={setTextDraft}
              onSubmitEditing={handleSendText}
              returnKeyType="send"
              maxLength={160}
              placeholder={`Encrypted text to ${activeRoom.name} (Meshtastic)…`}
              placeholderTextColor={theme.textMuted}
            />
            <Pressable
              style={[styles.textSendBtn, { backgroundColor: theme.repairedCyan }]}
              onPress={handleSendText}
            >
              <Text style={styles.textSendBtnText}>SEND</Text>
            </Pressable>
          </View>
        ) : null}

        {state.feed.length > 0 ? (
          <View style={styles.feedControlsWrap}>
            {!showMap ? (
              <View style={styles.filterPillRow}>
                {(
                  [
                    { id: 'ALL', label: `ALL (${state.feed.length})` },
                    { id: 'INCOMING', label: `INCOMING (${incomingCount})` },
                    { id: 'REPAIRED', label: `REPAIRED (${repairedCount})` },
                  ] as const
                ).map((pill) => {
                  const active = feedFilter === pill.id;
                  return (
                    <Pressable
                      key={pill.id}
                      style={[
                        styles.filterPill,
                        {
                          backgroundColor: active ? theme.repairedTint : theme.surface,
                          borderColor: active ? theme.repairedCyan : theme.border,
                        },
                      ]}
                      onPress={() => setFeedFilter(pill.id)}
                    >
                      <Text
                        style={[
                          styles.filterPillText,
                          { color: active ? theme.repairedCyan : theme.textSecondary },
                        ]}
                      >
                        {pill.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            <TextInput
              style={[
                styles.feedSearchInput,
                { backgroundColor: theme.surface, color: theme.text, borderColor: theme.border },
              ]}
              value={feedQuery}
              onChangeText={setFeedQuery}
              placeholder="Search captions or callsign…"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        ) : null}

        {/* Replayable Yodel-ARQ Feed */}
        <FlatList
          data={visibleFeed}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <ArqFeedCard item={item} onReplay={replayClip} onInspect={setInspectedClip} />
          )}
          contentContainerStyle={styles.feedList}
          ListEmptyComponent={
            state.feed.length > 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>
                  No clips match current filter
                </Text>
                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                  {state.feed.length} verified clip{state.feed.length === 1 ? '' : 's'} saved in feed. Reset filters to view all rooms or send a test clip on {activeRoom.name}.
                </Text>
                <View style={styles.emptyActionRow}>
                  <Pressable
                    style={[
                      styles.emptyBtn,
                      { backgroundColor: theme.repairedTint, borderColor: theme.repairedCyan },
                    ]}
                    onPress={() => {
                      setFeedFilter('ALL');
                      setFilterActiveRoomOnly(false);
                      setFeedQuery('');
                    }}
                  >
                    <Text style={[styles.emptyBtnText, { color: theme.repairedCyan }]}>
                      RESET FILTERS
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.emptyBtn,
                      { backgroundColor: theme.beaconTint, borderColor: theme.beacon },
                    ]}
                    onPress={sendTestYodel}
                  >
                    <Text style={[styles.emptyBtnText, { color: theme.beacon }]}>TEST YODEL</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>
                  Live PTT + Auto-Repaired Voice Feed
                </Text>
                <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
                  Every Yodel streams live via libopus 1.5.2 and repairs any dropped frames via selective NACK. Tap TEST YODEL or hold the button below!
                </Text>
              </View>
            )
          }
        />

        {/* Penpot 96px Thick-Mitten-Safe Hero PTT Bar */}
        <View style={styles.pttFooter}>
          <HeroPttBar
            roomName={activeRoom.name}
            profileLabel={profileShort}
            opusBitrateKbps={state.opusBitrateKbps}
            isTransmitting={state.isTransmitting}
            activeSpeaker={state.activeSpeaker}
            micLevel={state.micLevel}
            rxLevel={state.rxLevel}
            windCutDb={state.windCutDb}
            vadProbability={state.vadProbability}
            textOnlyMode={isMeshtasticTextOnly}
            onPressIn={pressPtt}
            onPressOut={releasePtt}
          />
          <Text style={[styles.pocketHint, { color: theme.textMuted }]}>
            {state.volumePttEnabled ? 'VOL-DOWN PTT · ' : ''}T1000-E · PEBBLE · WAKE ({state.wakeRules.filter((r) => r.enabled).length})
          </Text>
        </View>
      </View>

      {/* Penpot 4-Tab Bottom Navigation Bar */}
      <BottomNavBar active="ptt" />

      {/* Clip Telemetry Inspector Modal */}
      <Modal
        visible={inspectedClip !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setInspectedClip(null)}
      >
        <View style={styles.modalBackdrop}>
          {inspectedClip ? (
            <View style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.inspectHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inspectEyebrow, { color: theme.repairedCyan }]}>
                    CLIP TELEMETRY · #{inspectedClip.clipId}
                  </Text>
                  <Text style={[styles.modalTitle, { color: theme.text, marginBottom: 2 }]}>
                    {inspectedClip.senderCallsign}
                    {inspectedClip.isOutgoing ? ' (you)' : ''}
                  </Text>
                  <Text style={[styles.inspectSub, { color: theme.textSecondary }]}>
                    {state.rooms.find((r) => r.id === inspectedClip.roomId)?.name ??
                      `#${inspectedClip.roomId}`}{' '}
                    · ♪ {inspectedClip.chimeName} ·{' '}
                    {new Date(inspectedClip.timestampMs).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </Text>
                </View>
                <View
                  style={[
                    styles.inspectStatusPill,
                    {
                      backgroundColor:
                        inspectedClip.deliveryStatus === 'REPAIRED'
                          ? theme.repairedTint
                          : inspectedClip.deliveryStatus === 'LIVE_CLEAN'
                            ? theme.liveTint
                            : theme.beaconTint,
                      borderColor:
                        inspectedClip.deliveryStatus === 'REPAIRED'
                          ? theme.repairedCyan
                          : inspectedClip.deliveryStatus === 'LIVE_CLEAN'
                            ? theme.liveMint
                            : theme.beacon,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.inspectStatusText,
                      {
                        color:
                          inspectedClip.deliveryStatus === 'REPAIRED'
                            ? theme.repairedCyan
                            : inspectedClip.deliveryStatus === 'LIVE_CLEAN'
                              ? theme.liveMint
                              : theme.beacon,
                      },
                    ]}
                  >
                    {inspectedClip.deliveryStatus}
                  </Text>
                </View>
              </View>

              {inspectedClip.transcript ? (
                <View style={[styles.inspectCaptionBox, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <Text style={[styles.inspectCaption, { color: theme.text }]}>
                    “{inspectedClip.transcript}”
                  </Text>
                </View>
              ) : null}

              <View style={styles.inspectGrid}>
                <View style={[styles.inspectCell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <Text style={[styles.inspectCellLabel, { color: theme.textMuted }]}>ROUTING</Text>
                  <Text style={[styles.inspectCellValue, { color: theme.text }]}>
                    {inspectedClip.isOutgoing
                      ? 'LOCAL TX'
                      : (inspectedClip.hopCount ?? 0) === 0
                        ? 'DIRECT RF'
                        : `${inspectedClip.hopCount}-HOP RELAY`}
                  </Text>
                </View>
                <View style={[styles.inspectCell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <Text style={[styles.inspectCellLabel, { color: theme.textMuted }]}>SIGNAL RSSI</Text>
                  <Text style={[styles.inspectCellValue, { color: theme.liveMint }]}>
                    {inspectedClip.rssiDbm != null ? `${inspectedClip.rssiDbm} dBm` : 'N/A (TX)'}
                  </Text>
                </View>
                <View style={[styles.inspectCell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <Text style={[styles.inspectCellLabel, { color: theme.textMuted }]}>OPUS FRAMES</Text>
                  <Text style={[styles.inspectCellValue, { color: theme.text }]}>
                    {inspectedClip.totalFrames} fr · {(inspectedClip.durationMs / 1000).toFixed(1)}s
                  </Text>
                </View>
                <View style={[styles.inspectCell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <Text style={[styles.inspectCellLabel, { color: theme.textMuted }]}>ARQ REPAIR</Text>
                  <Text style={[styles.inspectCellValue, { color: theme.repairedCyan }]}>
                    +{inspectedClip.repairedFrames} fr · {inspectedClip.liveLossPct ?? 0}% lost
                  </Text>
                </View>
              </View>

              <View style={styles.modalActions}>
                <Pressable
                  style={[styles.modalBtn, { backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border }]}
                  onPress={() => handleShareClipTelemetry(inspectedClip)}
                >
                  <Text style={[styles.modalBtnMuted, { color: theme.repairedCyan }]}>Share Log</Text>
                </Pressable>
                <Pressable
                  style={[styles.modalBtn, { backgroundColor: theme.beacon }]}
                  onPress={() => replayClip(inspectedClip.id)}
                >
                  <Text style={[styles.modalBtnPrimaryText, { color: theme.beaconText }]}>▶ Replay</Text>
                </Pressable>
                <Pressable style={styles.modalBtn} onPress={() => setInspectedClip(null)}>
                  <Text style={[styles.modalBtnMuted, { color: theme.textMuted }]}>Close</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Settings Modal */}
      <Modal
        visible={settingsOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>Yodel Radio Settings</Text>

            <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Callsign</Text>
            <TextInput
              style={[styles.input, { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border }]}
              value={draftCallsign}
              onChangeText={setDraftCallsign}
              placeholder="CREW-01"
              placeholderTextColor={theme.textMuted}
              autoCapitalize="characters"
            />

            <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Crew Passphrase (AES-256-GCM)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border }]}
              value={draftPassphrase}
              onChangeText={setDraftPassphrase}
              placeholder="open-mesh"
              placeholderTextColor={theme.textMuted}
              autoCapitalize="none"
            />

            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: theme.text }]}>Self-loopback (1-phone test)</Text>
              <Switch
                value={draftLoopback}
                onValueChange={setDraftLoopback}
                trackColor={{ false: theme.panel, true: theme.beacon }}
                thumbColor="#FFFFFF"
              />
            </View>

            <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Mock packet loss % (0–50)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border }]}
              value={draftLoss}
              onChangeText={setDraftLoss}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={theme.textMuted}
            />

            <View style={styles.modalActions}>
              <Pressable style={styles.modalBtn} onPress={() => setSettingsOpen(false)}>
                <Text style={[styles.modalBtnMuted, { color: theme.textMuted }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.modalBtn, { backgroundColor: theme.beacon }]}
                onPress={saveSettings}
              >
                <Text style={[styles.modalBtnPrimaryText, { color: theme.beaconText }]}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, paddingHorizontal: 14, paddingTop: 6 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  rfBadge: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  rfBadgeText: { fontSize: 11, fontWeight: '800', fontFamily: 'monospace' },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnText: { fontSize: 16 },
  roomScroll: { height: 60, flexGrow: 0, flexShrink: 0, marginTop: 10 },
  roomRow: { gap: 8, alignItems: 'center' },
  dspStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 8,
    paddingVertical: 7,
    marginTop: 10,
  },
  smallChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  smallChipText: { fontSize: 10, fontWeight: '800' },
  bitrateRow: { flexDirection: 'row', gap: 4 },
  kbpsChip: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  kbpsText: { fontSize: 10, fontWeight: '800' },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    gap: 8,
  },
  statusLine: { fontSize: 11, fontWeight: '700', flex: 1 },
  telemetryMini: { fontSize: 10, fontWeight: '700', fontFamily: 'monospace' },
  feedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 6,
  },
  feedHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mapDrawer: {
    marginBottom: 8,
  },
  feedHeaderTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  roomFilterBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  roomFilterText: { fontSize: 10, fontWeight: '800' },
  feedControlsWrap: {
    gap: 6,
    marginBottom: 8,
  },
  filterPillRow: {
    flexDirection: 'row',
    gap: 6,
  },
  filterPill: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 5,
    alignItems: 'center',
  },
  filterPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.4,
    fontFamily: 'monospace',
  },
  feedSearchInput: {
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
    fontSize: 12,
  },
  textComposerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingLeft: 10,
    paddingRight: 5,
    paddingVertical: 4,
    marginBottom: 8,
  },
  textComposerInput: {
    flex: 1,
    fontSize: 12,
    paddingVertical: 4,
  },
  textSendBtn: {
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  textSendBtnText: {
    color: '#0B1016',
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  feedList: { gap: 8, paddingBottom: 10 },
  emptyCard: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 16,
  },
  emptyTitle: { fontSize: 14, fontWeight: '800', marginBottom: 4 },
  emptyText: { fontSize: 12, lineHeight: 18 },
  emptyActionRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  emptyBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  emptyBtnText: { fontSize: 10.5, fontWeight: '900', letterSpacing: 0.4 },
  pttFooter: {
    paddingTop: 8,
    paddingBottom: 6,
  },
  pocketHint: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
    textAlign: 'center',
    marginTop: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14 },
  fieldLabel: { fontSize: 12, marginTop: 8, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 4,
  },
  switchLabel: { fontSize: 14 },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 18,
  },
  modalBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
  modalBtnMuted: { fontWeight: '700' },
  modalBtnPrimaryText: { fontWeight: '800' },
  inspectHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  inspectEyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1, fontFamily: 'monospace' },
  inspectSub: { fontSize: 11, fontFamily: 'monospace', marginBottom: 8 },
  inspectStatusPill: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  inspectStatusText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.6 },
  inspectCaptionBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 6,
    marginBottom: 10,
  },
  inspectCaption: { fontSize: 13, fontStyle: 'italic', lineHeight: 19 },
  inspectGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  inspectCell: {
    width: '48%',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  inspectCellLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  inspectCellValue: { fontSize: 12, fontWeight: '800', fontFamily: 'monospace', marginTop: 2 },
});
