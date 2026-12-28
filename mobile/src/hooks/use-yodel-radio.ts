import { useCallback, useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import YodelRadio, {
  INITIAL_YODEL_STATE,
  RadioProfile,
  TransportKind,
  WakeActionType,
  WakeListenMode,
  YodelRadioState,
} from '../../modules/yodel-radio';

async function requestAndroidRadioPermissions() {
  if (Platform.OS !== 'android') return;
  const perms: string[] = [
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
  ];
  if (typeof Platform.Version === 'number' && Platform.Version >= 31) {
    perms.push(
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    );
  }
  if (typeof Platform.Version === 'number' && Platform.Version >= 33) {
    perms.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }
  try {
    await PermissionsAndroid.requestMultiple(perms as never);
  } catch {
    // Non-fatal in preview environments
  }
}

export function useYodelRadio() {
  const [state, setState] = useState<YodelRadioState>(() => {
    try {
      return YodelRadio.getState() ?? INITIAL_YODEL_STATE;
    } catch {
      return INITIAL_YODEL_STATE;
    }
  });

  useEffect(() => {
    const sub = YodelRadio.addListener('onStateChange', (nextState) => {
      setState(nextState);
    });

    (async () => {
      await requestAndroidRadioPermissions();
      YodelRadio.startService();
      setState(YodelRadio.getState());
    })();

    return () => {
      sub.remove();
    };
  }, []);

  const pressPtt = useCallback(() => YodelRadio.onPttPressed(), []);
  const releasePtt = useCallback(() => YodelRadio.onPttReleased(), []);
  const selectRoom = useCallback((index: number) => YodelRadio.selectRoom(index), []);
  const addRoom = useCallback((name: string) => YodelRadio.addRoom(name), []);
  const deleteRoom = useCallback((roomId: number) => YodelRadio.deleteRoom(roomId), []);
  const setMaxHops = useCallback((hops: number) => YodelRadio.setMaxHops(hops), []);
  const scanBleDevices = useCallback(() => YodelRadio.scanBleDevices(), []);
  const connectBleDevice = useCallback((address: string) => YodelRadio.connectBleDevice(address), []);
  const clearFeed = useCallback(() => YodelRadio.clearFeed(), []);
  const clearRoomFeed = useCallback((roomId: number) => YodelRadio.clearRoomFeed(roomId), []);
  const previewCue = useCallback((cueName: string) => YodelRadio.previewCue(cueName), []);
  const switchTransport = useCallback((kind: TransportKind) => YodelRadio.switchTransport(kind), []);
  const setRadioProfile = useCallback((profile: RadioProfile) => YodelRadio.setRadioProfile(profile), []);
  const setOpusBitrate = useCallback((kbps: number) => YodelRadio.setOpusBitrate(kbps), []);
  const setWindDenoiseEnabled = useCallback((enabled: boolean) => YodelRadio.setWindDenoiseEnabled(enabled), []);
  const setVolumePttEnabled = useCallback((enabled: boolean) => YodelRadio.setVolumePttEnabled(enabled), []);
  const setShareLocation = useCallback((enabled: boolean) => YodelRadio.setShareLocation(enabled), []);
  const setMeshtasticTextOnly = useCallback(
    (enabled: boolean) => YodelRadio.setMeshtasticTextOnly(enabled),
    [],
  );
  const sendTextMessage = useCallback((text: string) => YodelRadio.sendTextMessage(text), []);
  const dropLocationPin = useCallback((label: string) => YodelRadio.dropLocationPin(label), []);
  const clearPins = useCallback(() => YodelRadio.clearPins(), []);
  const downloadSpeechPack = useCallback(() => YodelRadio.downloadSpeechPack(), []);
  const cancelSpeechPackDownload = useCallback(() => YodelRadio.cancelSpeechPackDownload(), []);
  const deleteSpeechPack = useCallback(() => YodelRadio.deleteSpeechPack(), []);
  const setMuted = useCallback((muted: boolean) => YodelRadio.setMuted(muted), []);
  const setWakeListenMode = useCallback((mode: WakeListenMode) => YodelRadio.setWakeListenMode(mode), []);
  const addTextWakeRule = useCallback(
    (label: string, phrase: string, actionType: WakeActionType, roomId?: number) =>
      YodelRadio.addTextWakeRule(label, phrase, actionType, roomId ?? 0),
    [],
  );
  const recordTrainingSample = useCallback(
    (label: string, useDemoPhrase = false) => YodelRadio.recordTrainingSample(label, useDemoPhrase),
    [],
  );
  const clearTrainingDraft = useCallback(() => YodelRadio.clearTrainingDraft(), []);
  const saveTrainedWakeRule = useCallback(
    (label: string, actionType: WakeActionType, roomId?: number) =>
      YodelRadio.saveTrainedWakeRule(label, actionType, roomId ?? 0),
    [],
  );
  const toggleWakeRule = useCallback((id: string, enabled: boolean) => YodelRadio.toggleWakeRule(id, enabled), []);
  const setWakeRuleThreshold = useCallback(
    (id: string, threshold: number) => YodelRadio.setWakeRuleThreshold(id, threshold),
    [],
  );
  const deleteWakeRule = useCallback((id: string) => YodelRadio.deleteWakeRule(id), []);
  const triggerWakeRuleTest = useCallback((id: string) => YodelRadio.triggerWakeRuleTest(id), []);
  const sendTestYodel = useCallback(() => YodelRadio.sendTestYodel(), []);
  const updateIdentity = useCallback((c: string, p: string) => YodelRadio.updateIdentity(c, p), []);
  const setMockOptions = useCallback((l: boolean, loss: number) => YodelRadio.setMockOptions(l, loss), []);
  const exportCrewUri = useCallback(() => YodelRadio.exportCrewUri(), []);
  const importCrewUri = useCallback((uri: string) => YodelRadio.importCrewUri(uri), []);
  const replayClip = useCallback((clipId: string) => YodelRadio.replayClip(clipId), []);

  return {
    state,
    pressPtt,
    releasePtt,
    selectRoom,
    addRoom,
    deleteRoom,
    setMaxHops,
    scanBleDevices,
    connectBleDevice,
    clearFeed,
    clearRoomFeed,
    previewCue,
    switchTransport,
    setRadioProfile,
    setOpusBitrate,
    setWindDenoiseEnabled,
    setVolumePttEnabled,
    setShareLocation,
    setMeshtasticTextOnly,
    sendTextMessage,
    dropLocationPin,
    clearPins,
    downloadSpeechPack,
    cancelSpeechPackDownload,
    deleteSpeechPack,
    setMuted,
    setWakeListenMode,
    addTextWakeRule,
    recordTrainingSample,
    clearTrainingDraft,
    saveTrainedWakeRule,
    toggleWakeRule,
    setWakeRuleThreshold,
    deleteWakeRule,
    triggerWakeRuleTest,
    sendTestYodel,
    updateIdentity,
    setMockOptions,
    exportCrewUri,
    importCrewUri,
    replayClip,
  };
}
