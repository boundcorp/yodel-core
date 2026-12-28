import { EventEmitter } from 'expo';

import {
  INITIAL_YODEL_STATE,
  RadioProfile,
  TransportKind,
  WakeActionType,
  WakeListenMode,
  YodelRadioModuleEvents,
  YodelRadioState,
} from './YodelRadio.types';

class YodelRadioWebStub extends EventEmitter<YodelRadioModuleEvents> {
  private state: YodelRadioState = {
    ...INITIAL_YODEL_STATE,
    transportStatus: 'CONNECTED',
    transportLabel: 'Web Preview',
    transportDetail: 'Use Android dev build for RF/Audio',
  };

  private emitState() {
    this.emit('onStateChange', { ...this.state });
  }

  startService() { this.emitState(); }
  getState(): YodelRadioState { return { ...this.state }; }
  onPttPressed() {
    this.state = { ...this.state, isTransmitting: true, micLevel: 0.65, statusBanner: 'LIVE TX (preview)' };
    this.emitState();
  }
  onPttReleased() {
    this.state = { ...this.state, isTransmitting: false, micLevel: 0, statusBanner: 'Ready · Live + Auto-Repair' };
    this.emitState();
  }
  selectRoom(index: number) { this.state = { ...this.state, activeRoomIndex: index }; this.emitState(); }
  addRoom(name: string) {
    const formatted = `#${name.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 14)}`;
    if (formatted.length <= 1) return;
    const nextId = Math.max(...this.state.rooms.map((r) => r.id), 100) + 1;
    const rooms = [...this.state.rooms, { id: nextId, name: formatted }];
    this.state = { ...this.state, rooms, activeRoomIndex: rooms.length - 1 };
    this.emitState();
  }
  deleteRoom(roomId: number) {
    if (this.state.rooms.length <= 1) return;
    const rooms = this.state.rooms.filter((r) => r.id !== roomId);
    this.state = { ...this.state, rooms, activeRoomIndex: Math.min(this.state.activeRoomIndex, rooms.length - 1) };
    this.emitState();
  }
  setMaxHops(hops: number) { this.state = { ...this.state, maxHops: Math.max(1, Math.min(3, hops)) }; this.emitState(); }
  scanBleDevices(): string { return 'BLE scanning requires Android/iOS build'; }
  connectBleDevice(_address: string) {}
  clearFeed() { this.state = { ...this.state, feed: [] }; this.emitState(); }
  previewCue(_cueName: string) {}
  switchTransport(kind: TransportKind) { this.state = { ...this.state, transportKind: kind }; this.emitState(); }
  setRadioProfile(profile: RadioProfile) { this.state = { ...this.state, radioProfile: profile }; this.emitState(); }
  setOpusBitrate(kbps: number) {
    this.state = { ...this.state, opusBitrateKbps: kbps, codecLabel: `libopus 1.5.2 · ${kbps}k · FEC` };
    this.emitState();
  }
  setWindDenoiseEnabled(enabled: boolean) {
    this.state = { ...this.state, windDenoiseEnabled: enabled, windDenoiseLabel: enabled ? 'HPF 120Hz + RNNoise' : 'Wind Denoise OFF' };
    this.emitState();
  }
  setMuted(muted: boolean) { this.state = { ...this.state, isMuted: muted }; this.emitState(); }
  setWakeListenMode(mode: WakeListenMode) { this.state = { ...this.state, wakeListenMode: mode }; this.emitState(); }
  addTextWakeRule(_label: string, _phrase: string, _actionType: WakeActionType, _roomId: number) {}
  recordTrainingSample(_label: string, _useDemoPhrase: boolean) {
    this.state = { ...this.state, trainingSampleCount: this.state.trainingSampleCount + 1 };
    this.emitState();
  }
  clearTrainingDraft() { this.state = { ...this.state, trainingSampleCount: 0 }; this.emitState(); }
  saveTrainedWakeRule(_label: string, _actionType: WakeActionType, _roomId: number) { this.clearTrainingDraft(); }
  toggleWakeRule(_ruleId: string, _enabled: boolean) {}
  deleteWakeRule(_ruleId: string) {}
  triggerWakeRuleTest(_ruleId: string) {}
  sendTestYodel() { this.state = { ...this.state, txPackets: this.state.txPackets + 10, lastFrameBytes: 58 }; this.emitState(); }
  updateIdentity(callsign: string, passphrase: string) { this.state = { ...this.state, callsign, groupPassphrase: passphrase }; this.emitState(); }
  setMockOptions(loopback: boolean, lossPct: number) { this.state = { ...this.state, loopbackSelf: loopback, simulatedLossPct: lossPct }; this.emitState(); }
  exportCrewUri(): string {
    return 'yodel://crew/v1?p=eyJ2IjoxLCJwYXNzIjoicG93ZGVyLWRheSIsInByb2YiOiJTRjciLCJrYnBzIjo4fQ';
  }
  importCrewUri(_uri: string): string {
    return 'Synced crew preview';
  }
  replayClip(_clipId: string) {}
  replayLastClip() {}
}

export default new YodelRadioWebStub();
