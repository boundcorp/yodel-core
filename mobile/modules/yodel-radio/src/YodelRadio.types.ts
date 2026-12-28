export type TransportKind = 'UDP_MOCK' | 'T1000E_BLE' | 'MESHTASTIC_BLE';
export type TransportStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'ERROR';
export type RadioProfile = 'LIVE_SF7_BW500' | 'DEEP_SF10_BW250';
export type ClipDeliveryStatus = 'SENT' | 'LIVE_CLEAN' | 'REPAIRING' | 'REPAIRED' | 'PARTIAL';
export type WakeListenMode = 'OFF' | 'IN_TX_ONLY' | 'ALWAYS_ON';
export type SherpaPackState = 'NOT_INSTALLED' | 'DOWNLOADING' | 'VERIFYING' | 'INSTALLED' | 'ERROR';
export type WakeEngineType = 'TEXT_KWS' | 'FEW_SHOT_ACOUSTIC';
export type WakeActionType =
  | 'SPEAK_IN_ROOM'
  | 'SWITCH_ROOM'
  | 'END_TX'
  | 'CANCEL_TX'
  | 'SET_MUTE'
  | 'TOGGLE_MUTE'
  | 'REPLAY_LAST'
  | 'SET_PROFILE'
  | 'PING_CREW';

export interface YodelRoom {
  id: number;
  name: string;
}

export interface GpsFix {
  lat: number;
  lon: number;
  altM: number;
  accuracyM: number;
  timestampMs: number;
}

export interface PeerRider {
  senderId: number;
  callsign: string;
  chimeName: string;
  rssiDbm: number;
  lastSeenMs: number;
  lat?: number | null;
  lon?: number | null;
  altM?: number | null;
  gpsUpdatedAtMs?: number | null;
}

export interface CrewPin {
  id: string;
  senderId: number;
  senderCallsign: string;
  label: string;
  lat: number;
  lon: number;
  altM: number;
  timestampMs: number;
}

export interface BleRadioDevice {
  address: string;
  name: string;
  rssiDbm: number;
  isYodelFirmware: boolean;
  isMeshtasticFirmware?: boolean;
  lastSeenMs: number;
}

export interface WakeRuleItem {
  id: string;
  label: string;
  engine: WakeEngineType;
  phrase: string;
  threshold: number;
  enabled: boolean;
  sampleCount: number;
  allowedStates: string[];
  actionType: WakeActionType;
  actionSummary: string;
  roomId: number | null;
}

export interface VoiceFeedItem {
  id: string;
  clipId: number;
  roomId: number;
  senderCallsign: string;
  chimeName: string;
  transcript: string | null;
  isOutgoing: boolean;
  deliveryStatus: ClipDeliveryStatus;
  repairedFrames: number;
  totalFrames: number;
  durationMs: number;
  rssiDbm: number | null;
  hopCount?: number;
  liveLossPct?: number;
  timestampMs: number;
}

export interface YodelRadioState {
  callsign: string;
  groupPassphrase: string;
  rooms: YodelRoom[];
  activeRoomIndex: number;
  transportKind: TransportKind;
  transportStatus: TransportStatus;
  transportLabel: string;
  transportDetail: string;
  radioProfile: RadioProfile;
  maxHops: number;
  isBleScanning: boolean;
  bleDevices: BleRadioDevice[];
  codecLabel: string;
  opusBitrateKbps: number;
  windDenoiseEnabled: boolean;
  windDenoiseLabel: string;
  vadProbability: number;
  windCutDb: number;
  speechBackendLabel: string;
  speechPackState: SherpaPackState;
  speechPackProgress: number;
  speechPackDetail: string;
  speechPackSizeMb: number;
  lastCaption: string | null;
  isMuted: boolean;
  wakeListenMode: WakeListenMode;
  lastWakeEvent: string | null;
  trainingSampleCount: number;
  isRecordingSample: boolean;
  wakeRules: WakeRuleItem[];
  txPackets: number;
  rxPackets: number;
  fecRecovered: number;
  nacksSent: number;
  framesRepaired: number;
  lastFrameBytes: number;
  isTransmitting: boolean;
  activeSpeaker: string | null;
  micLevel: number;
  rxLevel: number;
  volumePttEnabled: boolean;
  lastRssiDbm: number;
  loopbackSelf: boolean;
  simulatedLossPct: number;
  pebbleConnected: boolean;
  shareLocation: boolean;
  meshtasticTextOnly: boolean;
  selfLocation: GpsFix | null;
  peers: PeerRider[];
  pins: CrewPin[];
  feed: VoiceFeedItem[];
  statusBanner: string;
}

export type YodelRadioModuleEvents = {
  onStateChange: (state: YodelRadioState) => void;
};

export const INITIAL_YODEL_STATE: YodelRadioState = {
  callsign: 'CREW-01',
  groupPassphrase: 'open-mesh',
  rooms: [
    { id: 101, name: '#MAIN' },
    { id: 102, name: '#SQUAD' },
    { id: 103, name: '#CAMP' },
    { id: 104, name: '#LONG-RANGE' },
  ],
  activeRoomIndex: 0,
  transportKind: 'UDP_MOCK',
  transportStatus: 'DISCONNECTED',
  transportLabel: 'Wi-Fi Mock',
  transportDetail: 'Tap to connect',
  radioProfile: 'LIVE_SF7_BW500',
  maxHops: 2,
  isBleScanning: false,
  bleDevices: [],
  codecLabel: 'libopus 1.5.2 · 8k · FEC',
  opusBitrateKbps: 8,
  windDenoiseEnabled: true,
  windDenoiseLabel: 'HPF 120Hz + RNNoise',
  vadProbability: 0,
  windCutDb: 0,
  speechBackendLabel: 'Android On-Device ASR',
  speechPackState: 'NOT_INSTALLED',
  speechPackProgress: 0,
  speechPackDetail: 'OS ASR fallback active · ~42 MB Wi-Fi pack',
  speechPackSizeMb: 41.6,
  lastCaption: null,
  isMuted: false,
  wakeListenMode: 'IN_TX_ONLY',
  lastWakeEvent: null,
  trainingSampleCount: 0,
  isRecordingSample: false,
  wakeRules: [],
  txPackets: 0,
  rxPackets: 0,
  fecRecovered: 0,
  nacksSent: 0,
  framesRepaired: 0,
  lastFrameBytes: 0,
  isTransmitting: false,
  activeSpeaker: null,
  micLevel: 0,
  rxLevel: 0,
  volumePttEnabled: true,
  lastRssiDbm: 0,
  loopbackSelf: false,
  simulatedLossPct: 0,
  pebbleConnected: false,
  shareLocation: true,
  meshtasticTextOnly: true,
  selfLocation: null,
  peers: [],
  pins: [],
  feed: [],
  statusBanner: 'Ready · Live + Auto-Repair',
};
