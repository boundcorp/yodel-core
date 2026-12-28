import { NativeModule, requireNativeModule } from 'expo';

import {
  RadioProfile,
  TransportKind,
  WakeActionType,
  WakeListenMode,
  YodelRadioModuleEvents,
  YodelRadioState,
} from './YodelRadio.types';

declare class YodelRadioNativeModule extends NativeModule<YodelRadioModuleEvents> {
  startService(): void;
  getState(): YodelRadioState;
  onPttPressed(): void;
  onPttReleased(): void;
  selectRoom(index: number): void;
  addRoom(name: string): void;
  deleteRoom(roomId: number): void;
  setMaxHops(hops: number): void;
  scanBleDevices(): string;
  connectBleDevice(address: string): void;
  clearFeed(): void;
  clearRoomFeed(roomId: number): void;
  previewCue(cueName: string): void;
  switchTransport(kind: TransportKind): void;
  setRadioProfile(profile: RadioProfile): void;
  setOpusBitrate(kbps: number): void;
  setWindDenoiseEnabled(enabled: boolean): void;
  setVolumePttEnabled(enabled: boolean): void;
  setShareLocation(enabled: boolean): void;
  setMeshtasticTextOnly(enabled: boolean): void;
  sendTextMessage(text: string): void;
  dropLocationPin(label: string): void;
  clearPins(): void;
  downloadSpeechPack(): void;
  cancelSpeechPackDownload(): void;
  deleteSpeechPack(): void;
  setMuted(muted: boolean): void;
  setWakeListenMode(mode: WakeListenMode): void;
  addTextWakeRule(label: string, phrase: string, actionType: WakeActionType, roomId: number): void;
  recordTrainingSample(label: string, useDemoPhrase: boolean): void;
  clearTrainingDraft(): void;
  saveTrainedWakeRule(label: string, actionType: WakeActionType, roomId: number): void;
  toggleWakeRule(ruleId: string, enabled: boolean): void;
  setWakeRuleThreshold(ruleId: string, threshold: number): void;
  deleteWakeRule(ruleId: string): void;
  triggerWakeRuleTest(ruleId: string): void;
  sendTestYodel(): void;
  updateIdentity(callsign: string, passphrase: string): void;
  setMockOptions(loopback: boolean, lossPct: number): void;
  exportCrewUri(): string;
  importCrewUri(uri: string): string;
  replayClip(clipId: string): void;
  replayLastClip(): void;
}

export default requireNativeModule<YodelRadioNativeModule>('YodelRadio');
