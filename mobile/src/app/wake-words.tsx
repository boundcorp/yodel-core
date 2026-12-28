import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomNavBar } from '@/components/yodel';
import { useYodelTheme } from '@/design/ThemeContext';
import { WakeActionType, WakeListenMode, WakeRuleItem } from '../../modules/yodel-radio';
import { useYodelRadio } from '@/hooks/use-yodel-radio';

const ACTION_OPTIONS: { type: WakeActionType; label: string; needsRoom?: boolean }[] = [
  { type: 'SPEAK_IN_ROOM', label: 'Speak in Room', needsRoom: true },
  { type: 'SWITCH_ROOM', label: 'Switch Room', needsRoom: true },
  { type: 'END_TX', label: 'End TX' },
  { type: 'CANCEL_TX', label: 'Cancel TX' },
  { type: 'TOGGLE_MUTE', label: 'Toggle Mute' },
  { type: 'REPLAY_LAST', label: 'Replay Last' },
  { type: 'SET_PROFILE', label: 'Deep SF10' },
  { type: 'PING_CREW', label: 'Ping Crew' },
];

export default function WakeWordsScreen() {
  const router = useRouter();
  const { theme } = useYodelTheme();
  const {
    state,
    setWakeListenMode,
    addTextWakeRule,
    recordTrainingSample,
    clearTrainingDraft,
    saveTrainedWakeRule,
    toggleWakeRule,
    setWakeRuleThreshold,
    deleteWakeRule,
    triggerWakeRuleTest,
  } = useYodelRadio();

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardTab, setWizardTab] = useState<'TEXT' | 'TRAIN'>('TRAIN');
  const [draftLabel, setDraftLabel] = useState('Squad Call');
  const [draftPhrase, setDraftPhrase] = useState('hey squad');
  const [draftAction, setDraftAction] = useState<WakeActionType>('SPEAK_IN_ROOM');
  const [draftRoomId, setDraftRoomId] = useState<number>(102);

  const selectedActionMeta = ACTION_OPTIONS.find((a) => a.type === draftAction);

  const openWizard = () => {
    clearTrainingDraft();
    setWizardOpen(true);
  };

  const handleSave = () => {
    const roomArg = selectedActionMeta?.needsRoom ? draftRoomId : 0;
    if (wizardTab === 'TEXT') {
      addTextWakeRule(draftLabel, draftPhrase, draftAction, roomArg);
    } else {
      saveTrainedWakeRule(draftLabel, draftAction, roomArg);
    }
    setWizardOpen(false);
  };

  const renderRule = ({ item }: { item: WakeRuleItem }) => {
    const isTrained = item.engine === 'FEW_SHOT_ACOUSTIC';
    const pct = Math.round(item.threshold * 100);
    const sensitivityLabel = pct <= 65 ? 'Sensitive' : pct <= 80 ? 'Balanced' : 'Strict';
    const windGuardActive = state.windCutDb >= 12;

    const adjustThreshold = (delta: number) => {
      const next = Math.max(0.5, Math.min(0.95, Math.round((item.threshold + delta) * 100) / 100));
      setWakeRuleThreshold(item.id, next);
    };

    return (
      <View style={[styles.ruleCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.ruleTop}>
          <View style={styles.ruleTitleCol}>
            <View style={styles.ruleTitleRow}>
              <Text style={[styles.ruleLabel, { color: theme.text }]}>“{item.label}”</Text>
              <View
                style={[
                  styles.engineBadge,
                  {
                    borderColor: isTrained ? theme.beacon : theme.repairedCyan,
                    backgroundColor: isTrained ? theme.beaconTint : theme.repairedTint,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.engineBadgeText,
                    { color: isTrained ? theme.beacon : theme.repairedCyan },
                  ]}
                >
                  {isTrained ? `TRAINED (${item.sampleCount}×)` : 'ZERO-SHOT'}
                </Text>
              </View>
            </View>
            <Text style={[styles.ruleAction, { color: theme.textSecondary }]}>
              → {item.actionSummary} · [{item.allowedStates.join(', ')}]
            </Text>
          </View>
          <Switch
            value={item.enabled}
            onValueChange={(v) => toggleWakeRule(item.id, v)}
            trackColor={{ false: theme.panel, true: theme.liveMint }}
            thumbColor="#FFFFFF"
          />
        </View>

        {/* Per-Rule Threshold & Wind-Guard Tuning Row */}
        <View style={[styles.threshRow, { backgroundColor: theme.bg, borderColor: theme.border }]}>
          <View style={styles.threshInfo}>
            <Text style={[styles.threshLabel, { color: theme.textMuted }]}>THRESHOLD</Text>
            <Text style={[styles.threshValue, { color: theme.text }]}>
              {pct}% · {sensitivityLabel}
              {windGuardActive ? ' (+5% WIND)' : ''}
            </Text>
          </View>
          <View style={styles.threshBtns}>
            <Pressable
              accessibilityLabel={`Lower threshold for ${item.label}`}
              style={[styles.stepBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => adjustThreshold(-0.05)}
            >
              <Text style={[styles.stepBtnText, { color: theme.repairedCyan }]}>−5%</Text>
            </Pressable>
            <Pressable
              accessibilityLabel={`Raise threshold for ${item.label}`}
              style={[styles.stepBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => adjustThreshold(+0.05)}
            >
              <Text style={[styles.stepBtnText, { color: theme.beacon }]}>+5%</Text>
            </Pressable>
          </View>
        </View>

        <View style={[styles.ruleBottom, { borderTopColor: theme.border }]}>
          <Pressable
            style={[
              styles.testChip,
              { backgroundColor: theme.repairedTint, borderColor: theme.repairedCyan },
            ]}
            onPress={() => triggerWakeRuleTest(item.id)}
          >
            <Text style={[styles.testChipText, { color: theme.repairedCyan }]}>
              ▶ SIMULATE TRIGGER
            </Text>
          </Pressable>
          <Pressable style={styles.delBtn} onPress={() => deleteWakeRule(item.id)}>
            <Text style={[styles.delBtnText, { color: theme.txRed }]}>Remove</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]} edges={['top', 'left', 'right']}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Pressable
            style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          >
            <Text style={[styles.backBtnText, { color: theme.repairedCyan }]}>← YODEL</Text>
          </Pressable>
          <Text style={[styles.title, { color: theme.text }]}>WAKE WORDS</Text>
          <Pressable style={[styles.addBtn, { backgroundColor: theme.beacon }]} onPress={openWizard}>
            <Text style={[styles.addBtnText, { color: theme.beaconText }]}>+ ADD / TRAIN</Text>
          </Pressable>
        </View>

        {/* Listen Mode Selector */}
        <View style={[styles.modeCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
            MIC LISTEN PROFILE (A2DP SAFE)
          </Text>
          <View style={styles.modeRow}>
            {(['OFF', 'IN_TX_ONLY', 'ALWAYS_ON'] as WakeListenMode[]).map((mode) => {
              const active = state.wakeListenMode === mode;
              const label =
                mode === 'OFF' ? 'Off' : mode === 'IN_TX_ONLY' ? 'In-TX Only' : 'Always-On';
              return (
                <Pressable
                  key={mode}
                  style={[
                    styles.modeBtn,
                    {
                      backgroundColor: active ? theme.repairedTint : theme.bg,
                      borderColor: active ? theme.repairedCyan : theme.border,
                    },
                  ]}
                  onPress={() => setWakeListenMode(mode)}
                >
                  <Text
                    style={[
                      styles.modeBtnText,
                      { color: active ? theme.repairedCyan : theme.textSecondary },
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {state.lastWakeEvent ? (
            <Text style={[styles.lastEvent, { color: theme.liveMint }]} numberOfLines={2}>
              Last event: {state.lastWakeEvent}
            </Text>
          ) : (
            <Text style={[styles.modeHint, { color: theme.textSecondary }]}>
              In-TX keeps stereo Spotify A2DP untouched; Always-On enables hands-free channel triggers.
            </Text>
          )}
          <Pressable
            style={[
              styles.asrStrip,
              { backgroundColor: theme.bg, borderColor: theme.border },
            ]}
            onPress={() => router.push('/radio-setup')}
          >
            <Text style={[styles.asrText, { color: theme.textSecondary }]} numberOfLines={1}>
              ASR: {state.speechBackendLabel}
            </Text>
            <Text style={[styles.asrAction, { color: theme.repairedCyan }]}>
              {state.speechPackState === 'INSTALLED' ? 'OFFLINE READY ✓' : 'OFFLINE PACK →'}
            </Text>
          </Pressable>
        </View>

        <Text style={[styles.listHeader, { color: theme.textMuted }]}>
          ACTIVE TRIGGERS ({state.wakeRules.filter((r) => r.enabled).length} / {state.wakeRules.length})
        </Text>

        <FlatList
          data={state.wakeRules}
          keyExtractor={(item) => item.id}
          renderItem={renderRule}
          contentContainerStyle={styles.listContent}
        />
      </View>

      <BottomNavBar active="wake" />

      {/* Add / Train Wake Word Wizard */}
      <Modal
        visible={wizardOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setWizardOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>New Wake Word</Text>

              <View style={styles.tabRow}>
                <Pressable
                  style={[
                    styles.tabBtn,
                    {
                      backgroundColor: wizardTab === 'TRAIN' ? theme.beaconTint : theme.bg,
                      borderColor: wizardTab === 'TRAIN' ? theme.beacon : theme.border,
                    },
                  ]}
                  onPress={() => setWizardTab('TRAIN')}
                >
                  <Text
                    style={[
                      styles.tabBtnText,
                      { color: wizardTab === 'TRAIN' ? theme.beacon : theme.text },
                    ]}
                  >
                    Train Sound (5×)
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.tabBtn,
                    {
                      backgroundColor: wizardTab === 'TEXT' ? theme.beaconTint : theme.bg,
                      borderColor: wizardTab === 'TEXT' ? theme.beacon : theme.border,
                    },
                  ]}
                  onPress={() => setWizardTab('TEXT')}
                >
                  <Text
                    style={[
                      styles.tabBtnText,
                      { color: wizardTab === 'TEXT' ? theme.beacon : theme.text },
                    ]}
                  >
                    Type Phrase (0-Shot)
                  </Text>
                </Pressable>
              </View>

              <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Wake Word Name</Text>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border },
                ]}
                value={draftLabel}
                onChangeText={setDraftLabel}
                placeholder="e.g. Squad Call or Hey Main"
                placeholderTextColor={theme.textMuted}
              />

              {wizardTab === 'TEXT' ? (
                <>
                  <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
                    Spoken Phrase (Zero-Shot)
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      { backgroundColor: theme.bg, color: theme.text, borderColor: theme.border },
                    ]}
                    value={draftPhrase}
                    onChangeText={setDraftPhrase}
                    placeholder="hey squad"
                    placeholderTextColor={theme.textMuted}
                    autoCapitalize="none"
                  />
                </>
              ) : (
                <View
                  style={[styles.trainerBox, { backgroundColor: theme.bg, borderColor: theme.border }]}
                >
                  <Text style={[styles.trainerProgress, { color: theme.liveMint }]}>
                    Recorded takes: {state.trainingSampleCount} / 5 (wind-augmented on-device)
                  </Text>
                  <View style={styles.takeBarRow}>
                    {[1, 2, 3, 4, 5].map((slot) => (
                      <View
                        key={slot}
                        style={[
                          styles.takeSlot,
                          {
                            backgroundColor:
                              slot <= state.trainingSampleCount ? theme.liveMint : theme.surface,
                            borderColor:
                              slot <= state.trainingSampleCount ? theme.liveMint : theme.border,
                          },
                        ]}
                      />
                    ))}
                  </View>
                  <View style={[styles.windStrip, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                    <Text style={[styles.windStripText, { color: theme.textSecondary }]}>
                      Wind Filter: {state.windDenoiseEnabled ? 'HPF+RNNoise ON' : 'OFF'}
                      {state.windCutDb > 0.1 ? ` (-${state.windCutDb.toFixed(1)} dB)` : ''}
                    </Text>
                    <Text
                      style={[
                        styles.windGuardTag,
                        { color: state.windCutDb >= 12 ? theme.repairingAmber : theme.liveMint },
                      ]}
                    >
                      {state.windCutDb >= 12 ? '+5% WIND GUARD' : 'CALM AIR'}
                    </Text>
                  </View>
                  <View style={styles.trainerBtns}>
                    <Pressable
                      style={[
                        styles.recBtn,
                        { backgroundColor: theme.txRed },
                        state.isRecordingSample && { opacity: 0.6 },
                      ]}
                      onPress={() => recordTrainingSample(draftLabel, false)}
                    >
                      <Text style={styles.recBtnText}>
                        {state.isRecordingSample ? 'RECORDING…' : '🎙 RECORD TAKE'}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.demoRecBtn,
                        { backgroundColor: theme.repairedTint, borderColor: theme.repairedCyan },
                      ]}
                      onPress={() => recordTrainingSample(draftLabel, true)}
                    >
                      <Text style={[styles.demoRecBtnText, { color: theme.repairedCyan }]}>
                        + DEMO TAKE
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}

              <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Mapped Action</Text>
              <View style={styles.chipWrap}>
                {ACTION_OPTIONS.map((opt) => {
                  const active = draftAction === opt.type;
                  return (
                    <Pressable
                      key={opt.type}
                      style={[
                        styles.selChip,
                        {
                          backgroundColor: active ? theme.beaconTint : theme.bg,
                          borderColor: active ? theme.beacon : theme.border,
                        },
                      ]}
                      onPress={() => setDraftAction(opt.type)}
                    >
                      <Text
                        style={[
                          styles.selChipText,
                          { color: active ? theme.beacon : theme.text },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {selectedActionMeta?.needsRoom && (
                <>
                  <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
                    Target Channel
                  </Text>
                  <View style={styles.chipWrap}>
                    {state.rooms.map((r) => {
                      const active = draftRoomId === r.id;
                      return (
                        <Pressable
                          key={r.id}
                          style={[
                            styles.selChip,
                            {
                              backgroundColor: active ? theme.beaconTint : theme.bg,
                              borderColor: active ? theme.beacon : theme.border,
                            },
                          ]}
                          onPress={() => setDraftRoomId(r.id)}
                        >
                          <Text
                            style={[
                              styles.selChipText,
                              { color: active ? theme.beacon : theme.text },
                            ]}
                          >
                            {r.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}

              <View style={styles.modalActions}>
                <Pressable style={styles.cancelBtn} onPress={() => setWizardOpen(false)}>
                  <Text style={[styles.cancelBtnText, { color: theme.textMuted }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.saveBtn,
                    { backgroundColor: theme.beacon },
                    wizardTab === 'TRAIN' && state.trainingSampleCount === 0 && { opacity: 0.45 },
                  ]}
                  disabled={wizardTab === 'TRAIN' && state.trainingSampleCount === 0}
                  onPress={handleSave}
                >
                  <Text style={[styles.saveBtnText, { color: theme.beaconText }]}>
                    {wizardTab === 'TRAIN' ? 'Train & Save' : 'Save Rule'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 8 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  backBtnText: { fontWeight: '800', fontSize: 12 },
  title: { fontWeight: '900', fontSize: 16, letterSpacing: 1.5 },
  addBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: { fontWeight: '900', fontSize: 11 },
  modeCard: {
    marginTop: 14,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 8,
  },
  modeRow: { flexDirection: 'row', gap: 8 },
  modeBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  modeBtnText: { fontSize: 12, fontWeight: '700' },
  modeHint: { fontSize: 11, marginTop: 8, lineHeight: 16 },
  lastEvent: { fontSize: 12, fontWeight: '700', marginTop: 8 },
  asrStrip: {
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  asrText: { fontSize: 11, fontWeight: '700', flex: 1 },
  asrAction: { fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
  listHeader: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 16,
    marginBottom: 8,
  },
  listContent: { gap: 10, paddingBottom: 28 },
  ruleCard: {
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
  },
  ruleTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ruleTitleCol: { flex: 1, marginRight: 8 },
  ruleTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  ruleLabel: { fontWeight: '800', fontSize: 14 },
  engineBadge: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  engineBadgeText: { fontSize: 9, fontWeight: '900' },
  ruleAction: { fontSize: 12, marginTop: 4 },
  threshRow: {
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  threshInfo: { flex: 1 },
  threshLabel: { fontSize: 9, fontWeight: '900', letterSpacing: 0.8 },
  threshValue: { fontSize: 11.5, fontWeight: '800', fontFamily: 'monospace', marginTop: 1 },
  threshBtns: { flexDirection: 'row', gap: 6 },
  stepBtn: {
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  stepBtnText: { fontSize: 11, fontWeight: '900', fontFamily: 'monospace' },
  ruleBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  testChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  testChipText: { fontSize: 11, fontWeight: '800' },
  delBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  delBtnText: { fontSize: 11, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.78)', justifyContent: 'center' },
  modalScroll: { flexGrow: 1, justifyContent: 'center', padding: 18 },
  modalCard: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', marginBottom: 12 },
  tabRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tabBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  tabBtnText: { fontSize: 12, fontWeight: '800' },
  fieldLabel: { fontSize: 12, marginTop: 10, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  trainerBox: {
    marginTop: 10,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
  },
  trainerProgress: { fontSize: 12, fontWeight: '700', marginBottom: 8 },
  takeBarRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  takeSlot: { flex: 1, height: 6, borderRadius: 999, borderWidth: 1 },
  windStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 10,
  },
  windStripText: { fontSize: 10, fontWeight: '700' },
  windGuardTag: { fontSize: 9.5, fontWeight: '900', fontFamily: 'monospace' },
  trainerBtns: { flexDirection: 'row', gap: 8 },
  recBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  recBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  demoRecBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  demoRecBtnText: { fontSize: 11, fontWeight: '800' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  selChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  selChipText: { fontSize: 11, fontWeight: '700' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 18 },
  cancelBtn: { paddingHorizontal: 14, paddingVertical: 10 },
  cancelBtnText: { fontWeight: '700' },
  saveBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
  saveBtnText: { fontWeight: '900' },
});
