package net.boundcorp.yodel.radio.service

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import net.boundcorp.yodel.radio.audio.YodelAudioEngine
import net.boundcorp.yodel.radio.audio.YodelCue
import net.boundcorp.yodel.radio.audio.YodelEarcons
import net.boundcorp.yodel.radio.pebble.PebbleBridge
import net.boundcorp.yodel.radio.pebble.PebbleCommand
import net.boundcorp.yodel.radio.protocol.ClipDeliveryStatus
import net.boundcorp.yodel.radio.protocol.ClipKey
import net.boundcorp.yodel.radio.protocol.ClipRepairManager
import net.boundcorp.yodel.radio.protocol.CrewSyncCodec
import net.boundcorp.yodel.radio.protocol.CrewSyncPack
import net.boundcorp.yodel.radio.protocol.NackWindow
import net.boundcorp.yodel.radio.protocol.PacketType
import net.boundcorp.yodel.radio.protocol.VerifiedClip
import net.boundcorp.yodel.radio.protocol.YodelCrypto
import net.boundcorp.yodel.radio.protocol.YodelHeader
import net.boundcorp.yodel.radio.protocol.YodelPacket
import net.boundcorp.yodel.radio.protocol.YodelPayload
import net.boundcorp.yodel.radio.speech.OnDeviceSpeechEngine
import net.boundcorp.yodel.radio.speech.SherpaPackState
import net.boundcorp.yodel.radio.speech.SherpaPackStatus
import net.boundcorp.yodel.radio.transport.BleRadioDevice
import net.boundcorp.yodel.radio.transport.HardwareButtonEvent
import net.boundcorp.yodel.radio.transport.MeshtasticBleTransport
import net.boundcorp.yodel.radio.transport.RadioFrame
import net.boundcorp.yodel.radio.transport.RadioProfile
import net.boundcorp.yodel.radio.transport.RadioTransport
import net.boundcorp.yodel.radio.transport.T1000eBleTransport
import net.boundcorp.yodel.radio.transport.TransportState
import net.boundcorp.yodel.radio.transport.UdpMockTransport
import net.boundcorp.yodel.radio.wake.WakeAction
import net.boundcorp.yodel.radio.wake.WakeActionType
import net.boundcorp.yodel.radio.wake.WakeArbiter
import net.boundcorp.yodel.radio.wake.WakeDetection
import net.boundcorp.yodel.radio.wake.WakeEngineType
import net.boundcorp.yodel.radio.wake.WakeListenMode
import net.boundcorp.yodel.radio.wake.WakeRule
import net.boundcorp.yodel.radio.wake.WakeStateScope
import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import kotlin.random.Random

enum class TransportKind(val label: String) {
  UDP_MOCK("Wi-Fi Mock"),
  T1000E_BLE("T1000-E BLE"),
  MESHTASTIC_BLE("Meshtastic Mesh"),
}

data class YodelRoom(
  val id: Int,
  val name: String,
)

data class PeerRider(
  val senderId: Int,
  val callsign: String,
  val chimeName: String,
  val rssiDbm: Int,
  val lastSeenMs: Long,
  val lat: Double? = null,
  val lon: Double? = null,
  val altM: Int? = null,
  val gpsUpdatedAtMs: Long? = null,
)

data class CrewPin(
  val id: String,
  val senderId: Int,
  val senderCallsign: String,
  val label: String,
  val lat: Double,
  val lon: Double,
  val altM: Int,
  val timestampMs: Long,
)

data class VoiceFeedItem(
  val id: String,
  val clipId: Int,
  val roomId: Int,
  val senderId: Int,
  val senderCallsign: String,
  val chimeName: String,
  val transcript: String? = null,
  val isOutgoing: Boolean,
  val deliveryStatus: ClipDeliveryStatus,
  val repairedFrames: Int,
  val totalFrames: Int,
  val durationMs: Int,
  val rssiDbm: Int?,
  val hopCount: Int = 0,
  val liveLossPct: Int = 0,
  val timestampMs: Long,
  val pcmAudio: ShortArray,
) {
  override fun equals(other: Any?): Boolean =
    other is VoiceFeedItem &&
      id == other.id &&
      deliveryStatus == other.deliveryStatus &&
      repairedFrames == other.repairedFrames &&
      transcript == other.transcript

  override fun hashCode(): Int = id.hashCode()
}

data class YodelUiState(
  val callsign: String = "CREW-${(10..99).random()}",
  val groupPassphrase: String = "open-mesh",
  val rooms: List<YodelRoom> = DEFAULT_ROOMS,
  val activeRoomIndex: Int = 0,
  val transportKind: TransportKind = TransportKind.UDP_MOCK,
  val transportState: TransportState = TransportState.Disconnected,
  val radioProfile: RadioProfile = RadioProfile.LIVE_SF7_BW500,
  val maxHops: Int = 2,
  val bleDevices: List<BleRadioDevice> = emptyList(),
  val isBleScanning: Boolean = false,
  val codecLabel: String = "libopus 1.5.2 · 8k · FEC",
  val opusBitrateKbps: Int = 8,
  val windDenoiseEnabled: Boolean = true,
  val windDenoiseLabel: String = "HPF 120Hz + RNNoise",
  val vadProbability: Float = 0f,
  val windCutDb: Float = 0f,
  val speechBackendLabel: String = "Android On-Device ASR",
  val speechPackState: SherpaPackState = SherpaPackState.NOT_INSTALLED,
  val speechPackProgress: Int = 0,
  val speechPackDetail: String = "OS ASR fallback active · ~42 MB Wi-Fi pack",
  val speechPackSizeMb: Double = SherpaPackStatus.DEFAULT_TOTAL_BYTES / (1024.0 * 1024.0),
  val lastCaption: String? = null,
  val isMuted: Boolean = false,
  val wakeListenMode: WakeListenMode = WakeListenMode.IN_TX_ONLY,
  val wakeRules: List<WakeRule> = emptyList(),
  val lastWakeEvent: String? = null,
  val trainingSampleCount: Int = 0,
  val isRecordingSample: Boolean = false,
  val txPackets: Int = 0,
  val rxPackets: Int = 0,
  val fecRecovered: Int = 0,
  val nacksSent: Int = 0,
  val framesRepaired: Int = 0,
  val lastFrameBytes: Int = 0,
  val isTransmitting: Boolean = false,
  val activeSpeaker: String? = null,
  val micLevel: Float = 0f,
  val rxLevel: Float = 0f,
  val volumePttEnabled: Boolean = true,
  val lastRssiDbm: Int = 0,
  val loopbackSelf: Boolean = false,
  val simulatedLossPct: Int = 0,
  val autoReplayRepaired: Boolean = true,
  val pebbleConnected: Boolean = false,
  val shareLocation: Boolean = true,
  val meshtasticTextOnly: Boolean = true,
  val selfLocation: GpsFix? = null,
  val peers: List<PeerRider> = emptyList(),
  val pins: List<CrewPin> = emptyList(),
  val feed: List<VoiceFeedItem> = emptyList(),
  val statusBanner: String = "Ready · Live + Auto-Repair",
) {
  val activeRoom: YodelRoom get() = rooms[activeRoomIndex.coerceIn(rooms.indices)]

  companion object {
    val DEFAULT_ROOMS = listOf(
      YodelRoom(101, "#MAIN"),
      YodelRoom(102, "#SQUAD"),
      YodelRoom(103, "#CAMP"),
      YodelRoom(104, "#LONG-RANGE"),
    )
  }
}

class YodelController(
  private val appContext: Context,
) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private var localSenderId: Int = Random.nextInt(1, 0xFFFE)
  private val clipCounter = AtomicInteger(Random.nextInt(1, 0x7FFF))
  private val nonceCounter = AtomicInteger(Random.nextInt(1, 1_000_000))

  private val audioEngine = YodelAudioEngine(appContext, scope)
  private val speechEngine = OnDeviceSpeechEngine(appContext)
  private val pebbleBridge = PebbleBridge(appContext)
  private val locationProvider = YodelLocationProvider(appContext)
  private val repairManager = ClipRepairManager()
  private val store = YodelStore(appContext.filesDir)
  private val wakeArbiter = WakeArbiter(
    storageFile = File(appContext.filesDir, "yodel_wake_rules.json"),
  )
  private val bleScanner = T1000eBleTransport(appContext)

  private val transcriptsByClip = HashMap<ClipKey, String>()
  private val hopCountByClip = HashMap<ClipKey, Int>()
  private val seenPinKeys = LinkedHashSet<String>()
  private var lastPushedCaption: String? = null

  private var crypto = YodelCrypto(YodelUiState().groupPassphrase)
  private var transport: RadioTransport? = null
  private var transportCollectorJobs = mutableListOf<Job>()
  private var beaconJob: Job? = null
  private var activeSpeakerClearJob: Job? = null
  private val activeNackJobs = HashMap<ClipKey, Job>()

  // Ensures we play each rider's signature chime once at the start of their live clip
  private val chimedLiveClips = LinkedHashSet<ClipKey>()

  // Rolling ~1.1s PCM buffer for live few-shot acoustic wake detection
  private val liveWakeWindow = ArrayDeque<ShortArray>()
  private val trainingDraftSamples = mutableListOf<ShortArray>()

  // Active outgoing clip buffers
  private var currentTxClipId: Int = 0
  private var currentTxFrameIdx: Int = 0
  private var currentTxRoomId: Int = 101
  private val txEncodedFrames = mutableListOf<ByteArray>()
  private val txPcmBuffer = mutableListOf<ShortArray>()
  private var txStartedAtMs: Long = 0L

  private val _uiState = MutableStateFlow(buildInitialState())
  val uiState: StateFlow<YodelUiState> = _uiState.asStateFlow()

  private fun buildInitialState(): YodelUiState {
    val cfg = store.loadConfig()
    val savedFeed = store.loadFeed()
    val savedClipIds = savedFeed.map { it.clipId }.toHashSet()
    while (clipCounter.get() in savedClipIds) {
      clipCounter.set(((clipCounter.get() + 17) and 0x7FFF).coerceAtLeast(1))
    }
    val savedMap = store.loadMapCache()
    synchronized(seenPinKeys) {
      savedMap.pins.forEach { seenPinKeys.add(it.id) }
    }
    if (cfg != null) {
      if (cfg.localSenderId in 1..0xFFFE) localSenderId = cfg.localSenderId
      val filteredPeers = savedMap.peers.filterNot {
        it.senderId == localSenderId || it.callsign.equals(cfg.callsign, ignoreCase = true)
      }
      crypto = YodelCrypto(cfg.groupPassphrase)
      audioEngine.codec.setBitrateBps(cfg.opusBitrateKbps * 1000)
      audioEngine.windDenoiser.setEnabled(cfg.windDenoiseEnabled)
      return YodelUiState(
        callsign = cfg.callsign,
        groupPassphrase = cfg.groupPassphrase,
        rooms = cfg.rooms,
        activeRoomIndex = cfg.activeRoomIndex.coerceIn(cfg.rooms.indices),
        radioProfile = cfg.radioProfile,
        maxHops = cfg.maxHops,
        volumePttEnabled = cfg.volumePttEnabled,
        shareLocation = cfg.shareLocation,
        meshtasticTextOnly = cfg.meshtasticTextOnly,
        opusBitrateKbps = cfg.opusBitrateKbps,
        codecLabel = audioEngine.codec.label,
        windDenoiseEnabled = cfg.windDenoiseEnabled,
        windDenoiseLabel = audioEngine.windDenoiser.label,
        speechBackendLabel = speechEngine.backendLabel,
        speechPackState = speechEngine.packManager.status.value.state,
        speechPackProgress = speechEngine.packManager.status.value.progressPct,
        speechPackDetail = speechEngine.packManager.status.value.detail,
        speechPackSizeMb = speechEngine.packManager.status.value.sizeMb,
        wakeRules = wakeArbiter.getRules(),
        peers = filteredPeers,
        pins = savedMap.pins,
        feed = savedFeed,
        statusBanner = if (savedFeed.isNotEmpty()) "Restored ${savedFeed.size} clips · Ready" else "Ready · Live + Auto-Repair",
      )
    }
    return YodelUiState(
      codecLabel = audioEngine.codec.label,
      windDenoiseEnabled = audioEngine.windDenoiser.enabled,
      windDenoiseLabel = audioEngine.windDenoiser.label,
      speechBackendLabel = speechEngine.backendLabel,
      speechPackState = speechEngine.packManager.status.value.state,
      speechPackProgress = speechEngine.packManager.status.value.progressPct,
      speechPackDetail = speechEngine.packManager.status.value.detail,
      speechPackSizeMb = speechEngine.packManager.status.value.sizeMb,
      wakeRules = wakeArbiter.getRules(),
      peers = savedMap.peers,
      pins = savedMap.pins,
      feed = savedFeed,
    )
  }

  private fun persistConfigNow() {
    val st = _uiState.value
    store.saveConfig(
      PersistedConfig(
        callsign = st.callsign,
        groupPassphrase = st.groupPassphrase,
        rooms = st.rooms,
        activeRoomIndex = st.activeRoomIndex,
        radioProfile = st.radioProfile,
        opusBitrateKbps = st.opusBitrateKbps,
        windDenoiseEnabled = st.windDenoiseEnabled,
        maxHops = st.maxHops,
        volumePttEnabled = st.volumePttEnabled,
        shareLocation = st.shareLocation,
        meshtasticTextOnly = st.meshtasticTextOnly,
        localSenderId = localSenderId,
      ),
    )
  }

  private var started = false

  fun start() {
    if (started) return
    started = true
    pebbleBridge.start()
    locationProvider.start()

    scope.launch {
      locationProvider.lastFix.collect { fix ->
        val hadFix = _uiState.value.selfLocation != null
        _uiState.update { it.copy(selfLocation = fix) }
        if (!hadFix && fix != null && _uiState.value.shareLocation) {
          sendBeaconNow()
        }
      }
    }

    scope.launch {
      audioEngine.micLevel.collect { level -> _uiState.update { it.copy(micLevel = level) } }
    }
    scope.launch {
      audioEngine.rxLevel.collect { level -> _uiState.update { it.copy(rxLevel = level) } }
    }
    scope.launch {
      audioEngine.vadLevel.collect { vad -> _uiState.update { it.copy(vadProbability = vad) } }
    }
    scope.launch {
      audioEngine.windCutDb.collect { cutDb -> _uiState.update { it.copy(windCutDb = cutDb) } }
    }
    scope.launch {
      speechEngine.packManager.status.collect { pack ->
        _uiState.update {
          it.copy(
            speechBackendLabel = speechEngine.backendLabel,
            speechPackState = pack.state,
            speechPackProgress = pack.progressPct,
            speechPackDetail = pack.detail,
            speechPackSizeMb = pack.sizeMb,
          )
        }
      }
    }
    scope.launch {
      pebbleBridge.lastWatchSeenMs.collect { seen -> _uiState.update { it.copy(pebbleConnected = seen != null) } }
    }
    scope.launch {
      bleScanner.discoveredDevices.collect { devices ->
        _uiState.update { it.copy(bleDevices = devices) }
      }
    }
    scope.launch {
      pebbleBridge.commands.collect { cmd ->
        when (cmd) {
          PebbleCommand.PTT_DOWN -> onPttPressed()
          PebbleCommand.PTT_UP -> onPttReleased()
          PebbleCommand.ASYNC_TOGGLE -> if (_uiState.value.isTransmitting) onPttReleased() else onPttPressed()
          PebbleCommand.ROOM_NEXT -> cycleRoom(+1)
          PebbleCommand.ROOM_PREV -> cycleRoom(-1)
          PebbleCommand.REPLAY_LAST -> replayLastClip()
          PebbleCommand.MUTE_TOGGLE -> setMuted(!_uiState.value.isMuted)
        }
      }
    }

    switchTransport(_uiState.value.transportKind)
    startBeacons()
  }

  private fun currentWakeScope(): WakeStateScope = when {
    _uiState.value.isTransmitting -> WakeStateScope.ACTIVE_TX
    _uiState.value.isMuted -> WakeStateScope.MUTED
    else -> WakeStateScope.IDLE
  }

  fun switchTransport(kind: TransportKind, targetBleAddress: String? = null) {
    scope.launch {
      transportCollectorJobs.forEach { it.cancel() }
      transportCollectorJobs.clear()
      transport?.stop()

      val newTransport: RadioTransport = when (kind) {
        TransportKind.UDP_MOCK -> UdpMockTransport(
          context = appContext,
          scope = scope,
          simulatedLossPercent = _uiState.value.simulatedLossPct,
          loopbackSelf = _uiState.value.loopbackSelf,
        )
        TransportKind.T1000E_BLE -> T1000eBleTransport(appContext, targetAddress = targetBleAddress)
        TransportKind.MESHTASTIC_BLE -> MeshtasticBleTransport(
          context = appContext,
          targetAddress = targetBleAddress,
          hopLimit = _uiState.value.maxHops,
        )
      }
      transport = newTransport
      _uiState.update { it.copy(transportKind = kind) }

      transportCollectorJobs += scope.launch {
        newTransport.state.collect { st ->
          _uiState.update { it.copy(transportState = st) }
          pushWatchHud()
        }
      }
      transportCollectorJobs += scope.launch {
        newTransport.incomingFrames.collect { frame -> handleIncomingFrame(frame) }
      }
      transportCollectorJobs += scope.launch {
        newTransport.hardwareButtons.collect { btn ->
          when (btn) {
            HardwareButtonEvent.PTT_DOWN -> onPttPressed()
            HardwareButtonEvent.PTT_UP -> onPttReleased()
            HardwareButtonEvent.DOUBLE_TAP -> cycleRoom(+1)
          }
        }
      }

      newTransport.start(_uiState.value.radioProfile)
    }
  }

  fun selectRoom(index: Int, playCue: Boolean = true) {
    val rooms = _uiState.value.rooms
    val targetIdx = index.coerceIn(rooms.indices)
    _uiState.update { it.copy(activeRoomIndex = targetIdx) }
    persistConfigNow()
    if (playCue) audioEngine.playRoomCue(rooms[targetIdx].id)
    pushWatchHud()
  }

  fun addRoom(rawName: String) {
    val cleaned = rawName.trim().uppercase().replace(Regex("[^A-Z0-9_-]"), "")
    if (cleaned.isEmpty()) return
    val formatted = "#${cleaned.take(14)}"
    val currentRooms = _uiState.value.rooms
    if (currentRooms.any { it.name.equals(formatted, ignoreCase = true) }) return
    val nextId = ((currentRooms.maxOfOrNull { it.id } ?: 100) + 1).coerceAtMost(65000)
    val nextRooms = currentRooms + YodelRoom(nextId, formatted)
    _uiState.update {
      it.copy(
        rooms = nextRooms,
        activeRoomIndex = nextRooms.lastIndex,
        statusBanner = "Created room $formatted",
      )
    }
    persistConfigNow()
    audioEngine.playRoomCue(nextId)
    pushWatchHud()
  }

  fun deleteRoom(roomId: Int) {
    val currentRooms = _uiState.value.rooms
    if (currentRooms.size <= 1) return
    val nextRooms = currentRooms.filterNot { it.id == roomId }
    if (nextRooms.size == currentRooms.size) return
    _uiState.update {
      it.copy(
        rooms = nextRooms,
        activeRoomIndex = it.activeRoomIndex.coerceIn(nextRooms.indices),
        statusBanner = "Removed room #$roomId",
      )
    }
    persistConfigNow()
    pushWatchHud()
  }

  fun setMaxHops(hops: Int) {
    val clamped = hops.coerceIn(1, 3)
    _uiState.update {
      it.copy(
        maxHops = clamped,
        statusBanner = when (clamped) {
          1 -> "Direct RF (1 hop)"
          2 -> "1 Relay Hop enabled (max 2 hops)"
          else -> "Multi-Hop Mesh enabled (max 3 hops)"
        },
      )
    }
    (transport as? MeshtasticBleTransport)?.hopLimit = clamped
    persistConfigNow()
  }

  fun scanBleDevices(): String {
    _uiState.update { it.copy(isBleScanning = true) }
    val msg = bleScanner.startDiscovery(autoConnect = false)
    _uiState.update { it.copy(statusBanner = msg) }
    scope.launch {
      delay(6_000)
      bleScanner.stop()
      _uiState.update { it.copy(isBleScanning = false) }
    }
    return msg
  }

  fun connectBleDevice(address: String) {
    scope.launch { bleScanner.stop() }
    val dev = _uiState.value.bleDevices.firstOrNull { it.address.equals(address, ignoreCase = true) }
    val kind = if (dev != null && !dev.isYodelFirmware && dev.isMeshtasticFirmware) {
      TransportKind.MESHTASTIC_BLE
    } else {
      TransportKind.T1000E_BLE
    }
    _uiState.update { it.copy(isBleScanning = false, statusBanner = "Connecting (${kind.label}) to $address…") }
    switchTransport(kind, targetBleAddress = address)
  }

  fun clearFeed() {
    store.clearFeed()
    _uiState.update { it.copy(feed = emptyList(), lastCaption = null, statusBanner = "Voice Feed cleared") }
    pushWatchHud()
  }

  fun clearRoomFeed(roomId: Int) {
    val st = _uiState.value
    val remaining = st.feed.filterNot { it.roomId == roomId }
    val removed = st.feed.size - remaining.size
    val roomName = st.rooms.firstOrNull { it.id == roomId }?.name ?: "#$roomId"
    if (removed <= 0) return
    store.saveFeed(remaining)
    _uiState.update {
      it.copy(
        feed = remaining,
        statusBanner = "Cleared $removed clip${if (removed == 1) "" else "s"} in $roomName",
      )
    }
    pushWatchHud()
  }

  fun previewCue(cueName: String) {
    if (cueName.startsWith("RIDER:")) {
      val riderId = cueName.removePrefix("RIDER:").toIntOrNull() ?: localSenderId
      audioEngine.playRiderChime(riderId)
      _uiState.update { it.copy(statusBanner = "Preview chime ♪${YodelEarcons.riderChimeName(riderId)}") }
      return
    }
    val cue = runCatching { YodelCue.valueOf(cueName) }.getOrNull() ?: return
    audioEngine.playCue(cue)
    _uiState.update { it.copy(statusBanner = "Preview cue: ${cue.name.lowercase().replace('_', ' ')}") }
  }

  fun selectRoomById(roomId: Int, playCue: Boolean = true) {
    val idx = _uiState.value.rooms.indexOfFirst { it.id == roomId }
    if (idx >= 0) selectRoom(idx, playCue = playCue)
  }

  fun cycleRoom(delta: Int) {
    val rooms = _uiState.value.rooms
    val next = (_uiState.value.activeRoomIndex + delta + rooms.size) % rooms.size
    selectRoom(next, playCue = true)
  }

  fun setMuted(muted: Boolean) {
    _uiState.update {
      it.copy(
        isMuted = muted,
        statusBanner = if (muted) "Radio Muted (clips still queue quietly)" else "Unmuted · Ready",
      )
    }
    audioEngine.playCue(if (muted) YodelCue.MUTE_ON else YodelCue.MUTE_OFF)
    pushWatchHud()
  }

  fun setWakeListenMode(mode: WakeListenMode) {
    _uiState.update { it.copy(wakeListenMode = mode) }
  }

  fun setRadioProfile(profile: RadioProfile) {
    val targetKbps = if (profile == RadioProfile.DEEP_SF10_BW250) 6 else 8
    audioEngine.codec.setBitrateBps(targetKbps * 1000)
    _uiState.update {
      it.copy(
        radioProfile = profile,
        opusBitrateKbps = targetKbps,
        codecLabel = audioEngine.codec.label,
      )
    }
    persistConfigNow()
    scope.launch { transport?.setProfile(profile) }
  }

  fun setOpusBitrate(kbps: Int) {
    val cleanKbps = kbps.coerceIn(6, 24)
    audioEngine.codec.setBitrateBps(cleanKbps * 1000)
    _uiState.update { it.copy(opusBitrateKbps = cleanKbps, codecLabel = audioEngine.codec.label) }
    persistConfigNow()
  }

  fun setWindDenoiseEnabled(enabled: Boolean) {
    audioEngine.windDenoiser.setEnabled(enabled)
    _uiState.update { it.copy(windDenoiseEnabled = enabled, windDenoiseLabel = audioEngine.windDenoiser.label) }
    persistConfigNow()
  }

  fun isVolumePttEnabled(): Boolean = _uiState.value.volumePttEnabled

  fun setVolumePttEnabled(enabled: Boolean) {
    _uiState.update {
      it.copy(
        volumePttEnabled = enabled,
        statusBanner = if (enabled) "Pocket PTT enabled (hold Volume Down)" else "Pocket Volume-Down PTT off",
      )
    }
    persistConfigNow()
  }

  fun refreshLocation() {
    locationProvider.start()
  }

  fun isMeshtasticTextOnlyActive(): Boolean {
    val st = _uiState.value
    return st.transportKind == TransportKind.MESHTASTIC_BLE && st.meshtasticTextOnly
  }

  fun setMeshtasticTextOnly(enabled: Boolean) {
    _uiState.update {
      it.copy(
        meshtasticTextOnly = enabled,
        statusBanner = if (enabled) {
          "Meshtastic Text-Only ON (captions, GPS & pins only)"
        } else {
          "Meshtastic Voice+Text enabled (for private ShortFast/Turbo channels)"
        },
      )
    }
    persistConfigNow()
  }

  fun sendTextMessage(text: String) {
    val clean = text.trim().take(160)
    if (clean.isEmpty()) return
    val st = _uiState.value
    val clipId = clipCounter.getAndIncrement() and 0xFFFF
    val roomId = st.activeRoom.id
    audioEngine.playCue(YodelCue.STOP_TX)
    upsertFeedItem(
      VoiceFeedItem(
        id = "out-$localSenderId-$clipId",
        clipId = clipId,
        roomId = roomId,
        senderId = localSenderId,
        senderCallsign = st.callsign,
        chimeName = YodelEarcons.riderChimeName(localSenderId),
        transcript = clean,
        isOutgoing = true,
        deliveryStatus = ClipDeliveryStatus.SENT,
        repairedFrames = 0,
        totalFrames = 0,
        durationMs = 0,
        rssiDbm = null,
        timestampMs = System.currentTimeMillis(),
        pcmAudio = ShortArray(0),
      ),
    )
    _uiState.update {
      it.copy(
        lastCaption = "${st.callsign}: $clean",
        statusBanner = "Sent encrypted text #$clipId on ${st.activeRoom.name}",
      )
    }
    pushWatchHud()
    scope.launch { sendClipTranscript(roomId, clipId, clean) }
  }

  fun setShareLocation(enabled: Boolean) {
    _uiState.update {
      it.copy(
        shareLocation = enabled,
        statusBanner = if (enabled) "Encrypted GPS beacons ON" else "GPS location sharing OFF",
      )
    }
    persistConfigNow()
    if (enabled) {
      locationProvider.start()
      scope.launch { sendBeaconNow() }
    }
  }

  fun dropLocationPin(label: String) {
    locationProvider.start()
    val st = _uiState.value
    val fix = st.selfLocation
    if (fix == null) {
      _uiState.update { it.copy(statusBanner = "Waiting for GPS fix before dropping pin…") }
      return
    }
    val pinSeq = clipCounter.getAndIncrement() and 0xFFFF
    val cleanLabel = label.trim().ifBlank { "Rally Pin" }.take(32)
    val pinKey = "pin-$localSenderId-$pinSeq"
    synchronized(seenPinKeys) { seenPinKeys.add(pinKey) }
    val pin = CrewPin(
      id = pinKey,
      senderId = localSenderId,
      senderCallsign = st.callsign,
      label = cleanLabel,
      lat = fix.lat,
      lon = fix.lon,
      altM = fix.altM,
      timestampMs = System.currentTimeMillis(),
    )
    upsertPin(pin)
    audioEngine.playCue(YodelCue.WAKE_DETECTED)
    _uiState.update { it.copy(statusBanner = "Broadcast encrypted pin: $cleanLabel") }

    scope.launch {
      repeat(2) {
        transmitSealed(
          YodelPacket(
            header = YodelHeader(
              type = PacketType.LOCATION_PIN,
              roomId = st.activeRoom.id,
              senderId = localSenderId,
              clipId = pinSeq,
              hopCount = 0,
              maxHops = _uiState.value.maxHops,
              nonceSalt = nonceCounter.getAndIncrement(),
            ),
            payload = YodelPayload.LocationPin(
              latE7 = fix.latE7,
              lonE7 = fix.lonE7,
              altM = fix.altM,
              label = cleanLabel,
            ),
          ),
        )
        delay(40)
      }
    }
  }

  fun clearPins() {
    synchronized(seenPinKeys) { seenPinKeys.clear() }
    _uiState.update { it.copy(pins = emptyList(), statusBanner = "Cleared map pins") }
    store.saveMapCache(_uiState.value.peers, emptyList())
  }

  fun downloadSpeechPack() {
    _uiState.update { it.copy(statusBanner = "Downloading offline sherpa-onnx pack…") }
    speechEngine.packManager.startDownload(scope)
  }

  fun cancelSpeechPackDownload() {
    speechEngine.packManager.cancelDownload()
    _uiState.update { it.copy(statusBanner = "Model pack download cancelled") }
  }

  fun deleteSpeechPack() {
    speechEngine.packManager.uninstall()
    _uiState.update {
      it.copy(
        speechBackendLabel = speechEngine.backendLabel,
        statusBanner = "Removed offline sherpa-onnx pack (using OS ASR fallback)",
      )
    }
  }

  fun updateIdentity(callsign: String, passphrase: String) {
    val cleanCall = callsign.trim().ifEmpty { "CREW" }.take(16)
    val cleanPass = passphrase.ifEmpty { "open-mesh" }
    val passChanged = cleanPass != _uiState.value.groupPassphrase
    crypto = YodelCrypto(cleanPass)
    _uiState.update {
      if (passChanged) {
        synchronized(seenPinKeys) { seenPinKeys.clear() }
        it.copy(callsign = cleanCall, groupPassphrase = cleanPass, peers = emptyList(), pins = emptyList())
      } else {
        it.copy(callsign = cleanCall, groupPassphrase = cleanPass)
      }
    }
    if (passChanged) store.saveMapCache(emptyList(), emptyList())
    persistConfigNow()
  }

  fun setMockOptions(loopback: Boolean, lossPct: Int) {
    _uiState.update { it.copy(loopbackSelf = loopback, simulatedLossPct = lossPct.coerceIn(0, 50)) }
    val t = transport
    if (t is UdpMockTransport) {
      t.loopbackSelf = loopback
      t.simulatedLossPercent = lossPct.coerceIn(0, 50)
    }
  }

  // --- QR Crew Sync (yodel://crew/v1?p=...) ---

  fun exportCrewUri(): String {
    val st = _uiState.value
    return CrewSyncCodec.encode(
      CrewSyncPack(
        groupPassphrase = st.groupPassphrase,
        radioProfile = st.radioProfile,
        opusBitrateKbps = st.opusBitrateKbps,
        rooms = st.rooms,
        textWakeRules = st.wakeRules,
        meshtasticTextOnly = st.meshtasticTextOnly,
      ),
    )
  }

  fun importCrewUri(uri: String): String {
    val pack = CrewSyncCodec.decode(uri) ?: return "Invalid Yodel crew QR/link"
    crypto = YodelCrypto(pack.groupPassphrase)
    audioEngine.codec.setBitrateBps(pack.opusBitrateKbps * 1000)
    for (r in pack.textWakeRules) {
      wakeArbiter.upsertRule(r)
    }
    val nextRooms = if (pack.rooms.isNotEmpty()) pack.rooms else YodelUiState.DEFAULT_ROOMS
    _uiState.update {
      it.copy(
        groupPassphrase = pack.groupPassphrase,
        radioProfile = pack.radioProfile,
        opusBitrateKbps = pack.opusBitrateKbps,
        meshtasticTextOnly = pack.meshtasticTextOnly,
        codecLabel = audioEngine.codec.label,
        rooms = nextRooms,
        activeRoomIndex = 0,
        wakeRules = wakeArbiter.getRules(),
        statusBanner = "Synced crew (${nextRooms.size} rooms · ${pack.textWakeRules.size} wake rules)",
      )
    }
    scope.launch { transport?.setProfile(pack.radioProfile) }
    persistConfigNow()
    audioEngine.playCue(YodelCue.REPAIRED_READY)
    pushWatchHud()
    return "Synced crew (${nextRooms.size} rooms, ${pack.textWakeRules.size} wake words)!"
  }

  // --- Wake Word Registry & On-Device Few-Shot Training ---

  fun addTextWakeRule(label: String, phrase: String, actionTypeName: String, roomId: Int?) {
    val actionType = runCatching { WakeActionType.valueOf(actionTypeName) }.getOrDefault(WakeActionType.SPEAK_IN_ROOM)
    val action = buildAction(actionType, roomId)
    val states = defaultStatesForAction(action)
    val cleanLabel = label.trim().ifEmpty { phrase.trim() }.ifEmpty { "Custom Wake" }
    val cleanPhrase = phrase.trim().lowercase().ifEmpty { cleanLabel.lowercase() }
    val rule = WakeRule(
      id = "txt-${System.currentTimeMillis()}",
      label = cleanLabel,
      engine = WakeEngineType.TEXT_KWS,
      phrase = cleanPhrase,
      threshold = 0.70f,
      allowedStates = states,
      action = action,
    )
    wakeArbiter.upsertRule(rule)
    _uiState.update {
      it.copy(
        wakeRules = wakeArbiter.getRules(),
        lastWakeEvent = "Added wake word \"$cleanLabel\"",
      )
    }
  }

  fun clearTrainingDraft() {
    synchronized(trainingDraftSamples) { trainingDraftSamples.clear() }
    _uiState.update { it.copy(trainingSampleCount = 0, isRecordingSample = false) }
  }

  fun recordTrainingSample(label: String, useDemoPhrase: Boolean) {
    if (_uiState.value.isRecordingSample) return
    scope.launch {
      _uiState.update { it.copy(isRecordingSample = true) }
      val idx = synchronized(trainingDraftSamples) { trainingDraftSamples.size }
      val pcm = audioEngine.captureWakeTrainingSample(
        label = label.ifBlank { "yodel" },
        sampleIndex = idx,
        useDemoPhrase = useDemoPhrase,
      )
      val count = synchronized(trainingDraftSamples) {
        trainingDraftSamples.add(pcm)
        trainingDraftSamples.size
      }
      audioEngine.playCue(YodelCue.WAKE_DETECTED)
      _uiState.update {
        it.copy(
          isRecordingSample = false,
          trainingSampleCount = count,
          lastWakeEvent = "Recorded training take $count/5 for \"$label\"",
        )
      }
    }
  }

  fun saveTrainedWakeRule(label: String, actionTypeName: String, roomId: Int?) {
    val samples = synchronized(trainingDraftSamples) { trainingDraftSamples.toList() }
    if (samples.isEmpty()) return
    val actionType = runCatching { WakeActionType.valueOf(actionTypeName) }.getOrDefault(WakeActionType.SPEAK_IN_ROOM)
    val action = buildAction(actionType, roomId)
    val cleanLabel = label.trim().ifEmpty { "Custom Sound" }
    val rule = wakeArbiter.trainFewShotRule(
      id = "trn-${System.currentTimeMillis()}",
      label = cleanLabel,
      action = action,
      allowedStates = defaultStatesForAction(action),
      samplesPcm = samples,
      sampleRateHz = audioEngine.codec.sampleRateHz,
    )
    clearTrainingDraft()
    audioEngine.playCue(YodelCue.REPAIRED_READY)
    _uiState.update {
      it.copy(
        wakeRules = wakeArbiter.getRules(),
        lastWakeEvent = "Trained \"${rule.label}\" (${rule.sampleCount} takes · ${rule.prototypes.size} prototypes)",
      )
    }
  }

  fun toggleWakeRule(ruleId: String, enabled: Boolean) {
    wakeArbiter.setRuleEnabled(ruleId, enabled)
    _uiState.update { it.copy(wakeRules = wakeArbiter.getRules()) }
  }

  fun setWakeRuleThreshold(ruleId: String, threshold: Float) {
    val applied = wakeArbiter.setRuleThreshold(ruleId, threshold) ?: return
    val updatedRules = wakeArbiter.getRules()
    val label = updatedRules.firstOrNull { it.id == ruleId }?.label ?: ruleId
    val pct = (applied * 100f).toInt()
    _uiState.update {
      it.copy(
        wakeRules = updatedRules,
        lastWakeEvent = "Threshold for \"$label\" → $pct%",
      )
    }
  }

  fun deleteWakeRule(ruleId: String) {
    wakeArbiter.removeRule(ruleId)
    _uiState.update { it.copy(wakeRules = wakeArbiter.getRules()) }
  }

  fun triggerWakeRuleTest(ruleId: String) {
    val scopeState = currentWakeScope()
    val (detection, error) = wakeArbiter.triggerRuleByIdForTest(ruleId, scopeState)
    if (detection != null) {
      dispatchWakeDetection(detection)
    } else if (error != null) {
      audioEngine.playCue(YodelCue.CANCEL_TX)
      _uiState.update { it.copy(lastWakeEvent = error, statusBanner = error) }
    }
  }

  private fun dispatchWakeDetection(detection: WakeDetection) {
    audioEngine.playCue(YodelCue.WAKE_DETECTED)
    val pct = (detection.confidence * 100).toInt()
    val summary = detection.action.summary { rid ->
      _uiState.value.rooms.firstOrNull { it.id == rid }?.name ?: "#$rid"
    }
    _uiState.update {
      it.copy(
        lastWakeEvent = "\"${detection.label}\" ($pct%) → $summary",
        statusBanner = "Wake: ${detection.label} → $summary",
      )
    }

    when (detection.action.type) {
      WakeActionType.SPEAK_IN_ROOM -> {
        detection.action.roomId?.let { selectRoomById(it, playCue = false) }
        if (!_uiState.value.isTransmitting) onPttPressed()
      }
      WakeActionType.SWITCH_ROOM -> {
        detection.action.roomId?.let { selectRoomById(it, playCue = true) }
      }
      WakeActionType.END_TX -> onPttReleased(commit = true)
      WakeActionType.CANCEL_TX -> onPttReleased(commit = false)
      WakeActionType.SET_MUTE -> setMuted(detection.action.muted ?: true)
      WakeActionType.TOGGLE_MUTE -> setMuted(!_uiState.value.isMuted)
      WakeActionType.REPLAY_LAST -> replayLastClip()
      WakeActionType.SET_PROFILE -> {
        detection.action.profile?.let { setRadioProfile(it) }
      }
      WakeActionType.PING_CREW -> scope.launch { sendBeaconNow() }
    }
  }

  private fun buildAction(type: WakeActionType, roomId: Int?): WakeAction = when (type) {
    WakeActionType.SPEAK_IN_ROOM, WakeActionType.SWITCH_ROOM ->
      WakeAction(type, roomId = roomId ?: _uiState.value.activeRoom.id)
    WakeActionType.SET_MUTE -> WakeAction(type, muted = true)
    WakeActionType.SET_PROFILE -> WakeAction(type, profile = RadioProfile.DEEP_SF10_BW250)
    else -> WakeAction(type)
  }

  private fun defaultStatesForAction(action: WakeAction): Set<WakeStateScope> = when (action.type) {
    WakeActionType.END_TX, WakeActionType.CANCEL_TX -> setOf(WakeStateScope.ACTIVE_TX)
    WakeActionType.SET_MUTE ->
      if (action.muted == false) setOf(WakeStateScope.MUTED)
      else setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX)
    WakeActionType.SPEAK_IN_ROOM, WakeActionType.SWITCH_ROOM ->
      setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX)
    else -> setOf(WakeStateScope.IDLE)
  }

  // --- Unified Yodel-ARQ Streaming & Selective Repair ---

  fun sendTestYodel() {
    scope.launch {
      val st = _uiState.value
      val sampleCaption = when (st.activeRoom.id) {
        102 -> "Checking in on #SQUAD, moving to waypoint two!"
        104 -> "Long-range link check on #LONG-RANGE, copy?"
        else -> "Radio check on ${st.activeRoom.name} — loud and clear!"
      }
      if (isMeshtasticTextOnlyActive()) {
        sendTextMessage(sampleCaption)
        return@launch
      }
      val (frames, peakVad, meanCutDb) = audioEngine.synthesizeTestYodelFrames()
      if (frames.isEmpty()) return@launch

      val clipId = clipCounter.getAndIncrement() and 0xFFFF
      val roomId = st.activeRoom.id
      val encodedList = frames.map { it.first }
      val pcmMerged = mergePcm(frames.map { it.second })
      val durationMs = (frames.size * audioEngine.codec.frameSamples * 1000) / audioEngine.codec.sampleRateHz
      val avgBytes = encodedList.sumOf { it.size } / encodedList.size

      repairManager.storeForRepair(ClipKey(roomId, localSenderId, clipId), encodedList)
      audioEngine.playCue(YodelCue.START_TX)

      _uiState.update {
        it.copy(
          isTransmitting = true,
          lastFrameBytes = avgBytes,
          vadProbability = peakVad,
          windCutDb = meanCutDb,
          statusBanner = "Live TX #$clipId · ${avgBytes}B/fr · -${"%.1f".format(meanCutDb)}dB wind",
        )
      }

      for ((idx, enc) in encodedList.withIndex()) {
        transmitSealed(
          YodelPacket(
            header = YodelHeader(
              type = PacketType.CLIP_FRAME,
              roomId = roomId,
              senderId = localSenderId,
              clipId = clipId,
              hopCount = 0,
              maxHops = _uiState.value.maxHops,
              nonceSalt = nonceCounter.getAndIncrement(),
            ),
            payload = YodelPayload.ClipFrame(
              codec = audioEngine.codec.id,
              frameIndex = idx,
              isRepair = false,
              frameData = enc,
            ),
          ),
        )
        _uiState.update { cur ->
          val level = 0.35f + 0.55f * ((idx % 4) / 3f)
          cur.copy(lastFrameBytes = enc.size, micLevel = level)
        }
        delay(40)
      }

      sendClipEnd(roomId, clipId, encodedList.size, durationMs)
      sendClipTranscript(roomId, clipId, sampleCaption)
      audioEngine.playCue(YodelCue.STOP_TX)

      upsertFeedItem(
        VoiceFeedItem(
          id = "out-$localSenderId-$clipId",
          clipId = clipId,
          roomId = roomId,
          senderId = localSenderId,
          senderCallsign = "${st.callsign} [TEST]",
          chimeName = YodelEarcons.riderChimeName(localSenderId),
          transcript = sampleCaption,
          isOutgoing = true,
          deliveryStatus = ClipDeliveryStatus.SENT,
          repairedFrames = 0,
          totalFrames = encodedList.size,
          durationMs = durationMs,
          rssiDbm = null,
          timestampMs = System.currentTimeMillis(),
          pcmAudio = pcmMerged,
        ),
      )

      _uiState.update {
        it.copy(
          isTransmitting = false,
          micLevel = 0f,
          statusBanner = "Sent #$clipId (${encodedList.size} fr · ${avgBytes}B/fr) · awaiting any NACKs",
        )
      }
      pushWatchHud()
    }
  }

  fun onPttPressed() {
    val st = _uiState.value
    if (st.isTransmitting) return

    currentTxClipId = clipCounter.getAndIncrement() and 0xFFFF
    currentTxFrameIdx = 0
    currentTxRoomId = st.activeRoom.id
    synchronized(txEncodedFrames) { txEncodedFrames.clear() }
    synchronized(txPcmBuffer) { txPcmBuffer.clear() }
    synchronized(liveWakeWindow) { liveWakeWindow.clear() }
    txStartedAtMs = System.currentTimeMillis()

    val textOnlyTx = isMeshtasticTextOnlyActive()
    audioEngine.playCue(YodelCue.START_TX)
    _uiState.update {
      it.copy(
        isTransmitting = true,
        statusBanner = if (textOnlyTx) {
          "DICTATING TEXT-ONLY on ${st.activeRoom.name} (#$currentTxClipId)"
        } else {
          "LIVE TX on ${st.activeRoom.name} (#$currentTxClipId)"
        },
      )
    }
    pushWatchHud()

    val clipId = currentTxClipId
    val roomId = currentTxRoomId

    // Run parallel on-device ASR for live zero-shot wake commands ("over", "cancel") + Pebble captions
    speechEngine.startCaptionSession(
      onPartialText = { partial ->
        if (_uiState.value.wakeListenMode != WakeListenMode.OFF) {
          wakeArbiter.evaluatePhrase(
            spokenText = partial,
            confidence = 0.85f,
            currentState = currentWakeScope(),
            windCutDb = _uiState.value.windCutDb,
          )?.let { det -> dispatchWakeDetection(det) }
        }
      },
      onFinalText = { finalText ->
        val clean = finalText.take(160)
        scope.launch { sendClipTranscript(roomId, clipId, clean) }
        if (textOnlyTx) {
          upsertFeedItem(
            VoiceFeedItem(
              id = "out-$localSenderId-$clipId",
              clipId = clipId,
              roomId = roomId,
              senderId = localSenderId,
              senderCallsign = _uiState.value.callsign,
              chimeName = YodelEarcons.riderChimeName(localSenderId),
              transcript = clean,
              isOutgoing = true,
              deliveryStatus = ClipDeliveryStatus.SENT,
              repairedFrames = 0,
              totalFrames = 0,
              durationMs = 0,
              rssiDbm = null,
              timestampMs = System.currentTimeMillis(),
              pcmAudio = ShortArray(0),
            ),
          )
          _uiState.update {
            it.copy(
              lastCaption = "${it.callsign}: $clean",
              statusBanner = "Sent text-only #$clipId over Meshtastic",
            )
          }
          pushWatchHud()
        } else {
          attachTranscriptToFeed("out-$localSenderId-$clipId", clean)
        }
      },
    )

    if (textOnlyTx) return

    audioEngine.startCapture { encodedFrame, pcmFrame ->
      val frameIdx = synchronized(txEncodedFrames) {
        txPcmBuffer.add(pcmFrame)
        txEncodedFrames.add(encodedFrame)
        currentTxFrameIdx++
      }

      transmitSealed(
        YodelPacket(
          header = YodelHeader(
            type = PacketType.CLIP_FRAME,
            roomId = roomId,
            senderId = localSenderId,
            clipId = clipId,
            hopCount = 0,
            maxHops = 1,
            nonceSalt = nonceCounter.getAndIncrement(),
          ),
          payload = YodelPayload.ClipFrame(
            codec = audioEngine.codec.id,
            frameIndex = frameIdx,
            isRepair = false,
            frameData = encodedFrame,
          ),
        ),
      )
      _uiState.update { cur -> cur.copy(lastFrameBytes = encodedFrame.size) }

      // Evaluate Tier 2 few-shot acoustic wake rules on a rolling ~1.1s window while speaking
      if (_uiState.value.wakeListenMode != WakeListenMode.OFF && _uiState.value.vadProbability >= 0.35f) {
        val windowPcm = synchronized(liveWakeWindow) {
          liveWakeWindow.addLast(pcmFrame)
          if (liveWakeWindow.size > 18) liveWakeWindow.removeFirst()
          if (liveWakeWindow.size >= 14 && frameIdx % 4 == 0) mergePcm(liveWakeWindow.toList()) else null
        }
        if (windowPcm != null) {
          wakeArbiter.evaluateAudioWindow(
            pcmWindow = windowPcm,
            sampleRateHz = audioEngine.codec.sampleRateHz,
            currentState = currentWakeScope(),
            windCutDb = _uiState.value.windCutDb,
          )?.let { det -> dispatchWakeDetection(det) }
        }
      }
    }
  }

  fun onPttReleased(commit: Boolean = true) {
    if (!_uiState.value.isTransmitting) return
    audioEngine.stopCapture()
    speechEngine.stopCaptionSession()
    audioEngine.playCue(if (commit) YodelCue.STOP_TX else YodelCue.CANCEL_TX)

    val durationMs = (System.currentTimeMillis() - txStartedAtMs).toInt().coerceAtLeast(100)
    val (encodedCopy, pcmMerged) = synchronized(txEncodedFrames) {
      txEncodedFrames.toList() to mergePcm(txPcmBuffer)
    }
    val clipId = currentTxClipId
    val roomId = currentTxRoomId
    val st = _uiState.value

    if (!commit) {
      _uiState.update { it.copy(isTransmitting = false, statusBanner = "Canceled #$clipId") }
      pushWatchHud()
      return
    }

    _uiState.update {
      it.copy(
        isTransmitting = false,
        statusBanner = if (encodedCopy.isEmpty() && isMeshtasticTextOnlyActive()) {
          "Finalizing text-only #$clipId over Meshtastic…"
        } else {
          "Sent #$clipId (${encodedCopy.size} fr) · auto-repair ready"
        },
      )
    }
    pushWatchHud()

    if (encodedCopy.isNotEmpty()) {
      repairManager.storeForRepair(ClipKey(roomId, localSenderId, clipId), encodedCopy)
      scope.launch { sendClipEnd(roomId, clipId, encodedCopy.size, durationMs) }

      upsertFeedItem(
        VoiceFeedItem(
          id = "out-$localSenderId-$clipId",
          clipId = clipId,
          roomId = roomId,
          senderId = localSenderId,
          senderCallsign = st.callsign,
          chimeName = YodelEarcons.riderChimeName(localSenderId),
          isOutgoing = true,
          deliveryStatus = ClipDeliveryStatus.SENT,
          repairedFrames = 0,
          totalFrames = encodedCopy.size,
          durationMs = durationMs,
          rssiDbm = null,
          timestampMs = System.currentTimeMillis(),
          pcmAudio = pcmMerged,
        ),
      )
    }
  }

  private suspend fun sendClipEnd(roomId: Int, clipId: Int, totalFrames: Int, durationMs: Int) {
    repeat(2) {
      transmitSealed(
        YodelPacket(
          header = YodelHeader(
            type = PacketType.CLIP_END,
            roomId = roomId,
            senderId = localSenderId,
            clipId = clipId,
            hopCount = 0,
            maxHops = _uiState.value.maxHops,
            nonceSalt = nonceCounter.getAndIncrement(),
          ),
          payload = YodelPayload.ClipEnd(
            codec = audioEngine.codec.id,
            totalFrames = totalFrames,
            durationMs = durationMs,
          ),
        ),
      )
      delay(40)
    }
  }

  private fun handleIncomingFrame(frame: RadioFrame) {
    val packet = crypto.open(frame.payload) ?: return
    val isSelf = packet.header.senderId == localSenderId
    if (isSelf && !_uiState.value.loopbackSelf) return
    if (
      packet.header.roomId != _uiState.value.activeRoom.id &&
      packet.header.type != PacketType.BEACON &&
      packet.header.type != PacketType.LOCATION_PIN
    ) {
      return
    }

    _uiState.update { it.copy(lastRssiDbm = frame.rssiDbm, rxPackets = it.rxPackets + 1) }
    val senderName = resolveCallsign(packet.header.senderId)

    when (val payload = packet.payload) {
      is YodelPayload.ClipFrame -> {
        val outcome = repairManager.ingestFrame(packet.header, payload)
        val clipKey = ClipKey(packet.header.roomId, packet.header.senderId, packet.header.clipId)
        hopCountByClip[clipKey] = maxOf(hopCountByClip[clipKey] ?: 0, packet.header.hopCount)
        if (!payload.isRepair && !outcome.wasDuplicate) {
          if (!_uiState.value.isMuted) {
            // Play this rider's unique signature chime once at the start of their live transmission!
            val shouldChime = synchronized(chimedLiveClips) {
              if (chimedLiveClips.add(clipKey)) {
                if (chimedLiveClips.size > 32) chimedLiveClips.remove(chimedLiveClips.first())
                true
              } else false
            }
            if (shouldChime) audioEngine.playRiderChime(packet.header.senderId)

            val fecHit = audioEngine.playEncodedFrame(
              payload.frameData,
              missedFrames = outcome.missedBeforeThisLiveFrame,
            )
            if (fecHit) _uiState.update { it.copy(fecRecovered = it.fecRecovered + 1) }
          }
          markActiveSpeaker(senderName)
        } else if (payload.isRepair && !outcome.wasDuplicate) {
          _uiState.update { it.copy(framesRepaired = it.framesRepaired + 1) }
        }
        outcome.completedClip?.let { onClipVerified(it, senderName, frame.rssiDbm) }
      }

      is YodelPayload.ClipEnd -> {
        val endOutcome = repairManager.ingestEnd(packet.header, payload)
        val key = ClipKey(packet.header.roomId, packet.header.senderId, packet.header.clipId)
        if (endOutcome.completedClip != null) {
          onClipVerified(endOutcome.completedClip, senderName, frame.rssiDbm)
        } else if (endOutcome.nackWindows.isNotEmpty()) {
          upsertFeedItem(
            VoiceFeedItem(
              id = "in-${key.senderId}-${key.clipId}",
              clipId = key.clipId,
              roomId = key.roomId,
              senderId = key.senderId,
              senderCallsign = senderName,
              chimeName = YodelEarcons.riderChimeName(key.senderId),
              isOutgoing = false,
              deliveryStatus = ClipDeliveryStatus.REPAIRING,
              repairedFrames = 0,
              totalFrames = endOutcome.totalFrames,
              durationMs = payload.durationMs,
              rssiDbm = frame.rssiDbm,
              timestampMs = System.currentTimeMillis(),
              pcmAudio = ShortArray(0),
            ),
          )
          scheduleSelectiveNack(key, endOutcome.nackWindows, senderName, frame.rssiDbm)
        }
      }

      is YodelPayload.ClipNack -> {
        val targetKey = ClipKey(packet.header.roomId, payload.targetSenderId, packet.header.clipId)
        val missingFrames = repairManager.getFramesForNack(
          key = targetKey,
          baseFrameIndex = payload.baseFrameIndex,
          missingBitmask = payload.missingBitmask,
        )
        if (missingFrames.isNotEmpty()) {
          scope.launch {
            delay(Random.nextLong(20, 60))
            for ((idx, frameBytes) in missingFrames) {
              transmitSealed(
                YodelPacket(
                  header = YodelHeader(
                    type = PacketType.CLIP_FRAME,
                    roomId = targetKey.roomId,
                    senderId = targetKey.senderId,
                    clipId = targetKey.clipId,
                    hopCount = 0,
                    maxHops = 2,
                    nonceSalt = nonceCounter.getAndIncrement(),
                  ),
                  payload = YodelPayload.ClipFrame(
                    codec = audioEngine.codec.id,
                    frameIndex = idx,
                    isRepair = true,
                    frameData = frameBytes,
                  ),
                ),
              )
              delay(25)
            }
          }
        }
      }

      is YodelPayload.Beacon -> {
        // Never add our own looped-back beacon into the remote crew roster or map cache
        if (isSelf) return
        val existing = _uiState.value.peers.firstOrNull { it.senderId == packet.header.senderId }
        val hasGps = payload.latE7 != null && payload.lonE7 != null
        upsertPeer(
          PeerRider(
            senderId = packet.header.senderId,
            callsign = payload.callsign.ifBlank { senderName },
            chimeName = YodelEarcons.riderChimeName(packet.header.senderId),
            rssiDbm = frame.rssiDbm,
            lastSeenMs = frame.receivedAtMs,
            lat = if (hasGps) payload.latE7!! / 1e7 else existing?.lat,
            lon = if (hasGps) payload.lonE7!! / 1e7 else existing?.lon,
            altM = if (hasGps) (payload.altM ?: 0) else existing?.altM,
            gpsUpdatedAtMs = if (hasGps) frame.receivedAtMs else existing?.gpsUpdatedAtMs,
          ),
        )
      }

      is YodelPayload.ClipTranscript -> {
        val key = ClipKey(packet.header.roomId, packet.header.senderId, packet.header.clipId)
        transcriptsByClip[key] = payload.text
        val feedId = "in-${key.senderId}-${key.clipId}"
        val alreadyInFeed = _uiState.value.feed.any { it.id == feedId }
        if (alreadyInFeed) {
          attachTranscriptToFeed(feedId, payload.text)
        } else {
          // Standalone text-only message (e.g. Meshtastic Text-Only mode) — render directly in feed
          upsertFeedItem(
            VoiceFeedItem(
              id = feedId,
              clipId = key.clipId,
              roomId = key.roomId,
              senderId = key.senderId,
              senderCallsign = senderName,
              chimeName = YodelEarcons.riderChimeName(key.senderId),
              transcript = payload.text,
              isOutgoing = false,
              deliveryStatus = ClipDeliveryStatus.LIVE_CLEAN,
              repairedFrames = 0,
              totalFrames = 0,
              durationMs = 0,
              rssiDbm = frame.rssiDbm,
              hopCount = packet.header.hopCount,
              liveLossPct = 0,
              timestampMs = frame.receivedAtMs,
              pcmAudio = ShortArray(0),
            ),
          )
          if (!_uiState.value.isMuted) {
            val shouldChime = synchronized(chimedLiveClips) {
              if (chimedLiveClips.add(key)) {
                if (chimedLiveClips.size > 32) chimedLiveClips.remove(chimedLiveClips.first())
                true
              } else false
            }
            if (shouldChime) audioEngine.playRiderChime(packet.header.senderId)
          }
        }
        val wristCaption = "$senderName: ${payload.text}"
        lastPushedCaption = wristCaption
        _uiState.update { it.copy(lastCaption = wristCaption) }
        pushWatchHud()
      }

      is YodelPayload.LocationPin -> {
        val pinKey = "pin-${packet.header.senderId}-${packet.header.clipId}"
        val isNew = synchronized(seenPinKeys) {
          if (seenPinKeys.add(pinKey)) {
            if (seenPinKeys.size > 48) seenPinKeys.remove(seenPinKeys.first())
            true
          } else {
            false
          }
        }
        if (isNew) {
          val pin = CrewPin(
            id = pinKey,
            senderId = packet.header.senderId,
            senderCallsign = senderName,
            label = payload.label,
            lat = payload.latE7 / 1e7,
            lon = payload.lonE7 / 1e7,
            altM = payload.altM,
            timestampMs = frame.receivedAtMs,
          )
          upsertPin(pin)
          if (!_uiState.value.isMuted) audioEngine.playCue(YodelCue.WAKE_DETECTED)
          val selfLoc = _uiState.value.selfLocation
          val wristPin = PebbleBridge.formatPinAlertCaption(
            senderCallsign = senderName,
            label = payload.label,
            selfLat = selfLoc?.lat,
            selfLon = selfLoc?.lon,
            pinLat = pin.lat,
            pinLon = pin.lon,
          )
          lastPushedCaption = wristPin
          _uiState.update { it.copy(statusBanner = "Pin from $senderName: ${payload.label}") }
          pushWatchHud()
        }
      }
    }
  }

  private suspend fun sendClipTranscript(roomId: Int, clipId: Int, text: String) {
    if (text.isBlank()) return
    val clean = text.take(160)
    // Transmit twice (40 ms apart, matching CLIP_END) so captions survive ~25% RF packet loss cleanly
    repeat(2) {
      transmitSealed(
        YodelPacket(
          header = YodelHeader(
            type = PacketType.CLIP_TRANSCRIPT,
            roomId = roomId,
            senderId = localSenderId,
            clipId = clipId,
            hopCount = 0,
            maxHops = _uiState.value.maxHops,
            nonceSalt = nonceCounter.getAndIncrement(),
          ),
          payload = YodelPayload.ClipTranscript(clean),
        ),
      )
      delay(40)
    }
  }

  private fun attachTranscriptToFeed(feedId: String, text: String) {
    _uiState.update { st ->
      val idx = st.feed.indexOfFirst { it.id == feedId }
      if (idx < 0) st
      else {
        val updated = st.feed.toMutableList()
        updated[idx] = updated[idx].copy(transcript = text)
        st.copy(feed = updated)
      }
    }
    store.saveFeed(_uiState.value.feed)
  }

  private fun scheduleSelectiveNack(
    key: ClipKey,
    initialWindows: List<NackWindow>,
    senderName: String,
    rssiDbm: Int,
  ) {
    if (activeNackJobs[key]?.isActive == true) return
    activeNackJobs[key] = scope.launch {
      var windows = initialWindows
      for (attempt in 1..3) {
        if (windows.isEmpty()) return@launch
        val missingTotal = windows.sumOf { it.missingCount }
        _uiState.update {
          it.copy(statusBanner = "Repairing #${key.clipId}: requesting $missingTotal dropped fr (try $attempt)…")
        }
        delay(Random.nextLong(50, 120))
        for (w in windows) {
          transmitSealed(
            YodelPacket(
              header = YodelHeader(
                type = PacketType.CLIP_NACK,
                roomId = key.roomId,
                senderId = localSenderId,
                clipId = key.clipId,
                hopCount = 0,
                maxHops = 2,
                nonceSalt = nonceCounter.getAndIncrement(),
              ),
              payload = YodelPayload.ClipNack(
                targetSenderId = key.senderId,
                baseFrameIndex = w.baseFrameIndex,
                missingBitmask = w.missingBitmask,
              ),
            ),
          )
          _uiState.update { it.copy(nacksSent = it.nacksSent + 1) }
          delay(25)
        }
        delay(550)
        windows = repairManager.computePendingNacks(key)
      }
      repairManager.finalizePartial(key)?.let { partial -> onClipVerified(partial, senderName, rssiDbm) }
    }
  }

  private fun onClipVerified(clip: VerifiedClip, senderName: String, rssiDbm: Int) {
    activeNackJobs.remove(clip.key)?.cancel()
    val decodedChunks = clip.orderedFrames.map { audioEngine.codec.decodeFrame(it) }.filter { it.isNotEmpty() }
    val pcm = mergePcm(decodedChunks)

    upsertFeedItem(
      VoiceFeedItem(
        id = "in-${clip.key.senderId}-${clip.key.clipId}",
        clipId = clip.key.clipId,
        roomId = clip.key.roomId,
        senderId = clip.key.senderId,
        senderCallsign = senderName,
        chimeName = YodelEarcons.riderChimeName(clip.key.senderId),
        transcript = transcriptsByClip[clip.key],
        isOutgoing = false,
        deliveryStatus = clip.status,
        repairedFrames = clip.repairedFrameCount,
        totalFrames = clip.totalFrames,
        durationMs = clip.durationMs,
        rssiDbm = rssiDbm,
        hopCount = hopCountByClip[clip.key] ?: 0,
        liveLossPct = (clip.liveDropRatio * 100f).toInt().coerceIn(0, 100),
        timestampMs = clip.completedAtMs,
        pcmAudio = pcm,
      ),
    )

    val banner = when (clip.status) {
      ClipDeliveryStatus.LIVE_CLEAN -> "Verified Live ✓ #${clip.key.clipId} from $senderName"
      ClipDeliveryStatus.REPAIRED -> "Repaired ✓ #${clip.key.clipId} (+${clip.repairedFrameCount} dropped fr patched!)"
      ClipDeliveryStatus.PARTIAL -> "Partial clip #${clip.key.clipId} from $senderName"
      ClipDeliveryStatus.SENT, ClipDeliveryStatus.REPAIRING -> "Clip #${clip.key.clipId}"
    }
    _uiState.update { it.copy(statusBanner = banner) }
    pushWatchHud()

    if (
      !_uiState.value.isMuted &&
      clip.status == ClipDeliveryStatus.REPAIRED &&
      clip.liveDropRatio >= 0.15f &&
      _uiState.value.autoReplayRepaired &&
      pcm.isNotEmpty()
    ) {
      // Plays this rider's signature chime before auto-playing their clean repaired clip!
      audioEngine.playPcmClip(pcm, playChirpFirst = true, riderKey = clip.key.senderId)
    }
  }

  private suspend fun sendBeaconNow() {
    val st = _uiState.value
    if (st.transportState !is TransportState.Connected) return
    val fix = if (st.shareLocation) st.selfLocation else null
    transmitSealed(
      YodelPacket(
        header = YodelHeader(
          type = PacketType.BEACON,
          roomId = st.activeRoom.id,
          senderId = localSenderId,
          clipId = 0,
          hopCount = 0,
          maxHops = st.maxHops,
          nonceSalt = nonceCounter.getAndIncrement(),
        ),
        payload = YodelPayload.Beacon(
          batteryPct = 100,
          callsign = st.callsign,
          latE7 = fix?.latE7,
          lonE7 = fix?.lonE7,
          altM = fix?.altM,
        ),
      ),
    )
  }

  private suspend fun transmitSealed(packet: YodelPacket) {
    // Crew opt-in Meshtastic Text-Only guard: never transmit audio/ARQ bursts onto public Meshtastic repeaters
    if (isMeshtasticTextOnlyActive()) {
      when (packet.header.type) {
        PacketType.CLIP_FRAME, PacketType.CLIP_END, PacketType.CLIP_NACK -> return
        PacketType.BEACON, PacketType.CLIP_TRANSCRIPT, PacketType.LOCATION_PIN -> Unit
      }
    }
    transport?.transmit(crypto.seal(packet))
    _uiState.update { cur -> cur.copy(txPackets = cur.txPackets + 1) }
  }

  fun replayClip(item: VoiceFeedItem) {
    if (item.pcmAudio.isEmpty()) return
    audioEngine.playPcmClip(item.pcmAudio, playChirpFirst = false, riderKey = item.senderId)
    _uiState.update {
      it.copy(statusBanner = "Replaying #${item.clipId} (${item.senderCallsign} · ♪${item.chimeName})")
    }
  }

  fun replayLastClip() {
    val last = _uiState.value.feed.firstOrNull { !it.isOutgoing && it.pcmAudio.isNotEmpty() }
      ?: _uiState.value.feed.firstOrNull { it.pcmAudio.isNotEmpty() }
    if (last != null) replayClip(last)
  }

  private fun markActiveSpeaker(name: String) {
    _uiState.update { it.copy(activeSpeaker = name) }
    pushWatchHud()
    activeSpeakerClearJob?.cancel()
    activeSpeakerClearJob = scope.launch {
      delay(450)
      audioEngine.clearRxLevel()
      _uiState.update { it.copy(activeSpeaker = null, rxLevel = 0f) }
      pushWatchHud()
    }
  }

  private fun startBeacons() {
    beaconJob?.cancel()
    beaconJob = scope.launch {
      while (isActive) {
        delay(15_000)
        if (!_uiState.value.isTransmitting) sendBeaconNow()
      }
    }
  }

  private fun resolveCallsign(senderId: Int): String {
    if (senderId == localSenderId) return "${_uiState.value.callsign} (you)"
    return _uiState.value.peers.firstOrNull { it.senderId == senderId }?.callsign
      ?: "NODE-${senderId.toString(16).uppercase().takeLast(4)}"
  }

  private fun upsertPeer(peer: PeerRider) {
    _uiState.update { st ->
      val updated = (st.peers.filterNot { it.senderId == peer.senderId } + peer)
        .sortedByDescending { it.lastSeenMs }
        .take(24)
      st.copy(peers = updated)
    }
    store.saveMapCache(_uiState.value.peers, _uiState.value.pins)
  }

  private fun upsertPin(pin: CrewPin) {
    _uiState.update { st ->
      val updated = (listOf(pin) + st.pins.filterNot { it.id == pin.id }).take(12)
      st.copy(pins = updated)
    }
    store.saveMapCache(_uiState.value.peers, _uiState.value.pins)
  }

  private fun upsertFeedItem(item: VoiceFeedItem) {
    _uiState.update { st ->
      val existingIdx = st.feed.indexOfFirst { it.id == item.id }
      val nextFeed = if (existingIdx >= 0) {
        val existing = st.feed[existingIdx]
        if (item.timestampMs - existing.timestampMs > 60_000L) {
          (listOf(item) + st.feed.filterIndexed { i, _ -> i != existingIdx }).take(40)
        } else {
          st.feed.toMutableList().also { it[existingIdx] = item }
        }
      } else {
        (listOf(item) + st.feed).take(40)
      }
      st.copy(feed = nextFeed)
    }
    store.saveFeed(_uiState.value.feed)
  }

  private fun pushWatchHud() {
    val st = _uiState.value
    val status = when {
      st.isTransmitting -> "LIVE TX"
      st.isMuted -> "MUTED"
      st.activeSpeaker != null -> "RX: ${st.activeSpeaker}"
      st.transportState is TransportState.Connected -> "READY"
      else -> "OFFLINE"
    }
    pebbleBridge.pushWatchState(
      roomName = st.activeRoom.name,
      statusText = status,
      unreadCount = st.feed.count { !it.isOutgoing },
      rssiDbm = st.lastRssiDbm,
      captionText = lastPushedCaption,
    )
  }

  private fun mergePcm(chunks: List<ShortArray>): ShortArray {
    val total = chunks.sumOf { it.size }
    val out = ShortArray(total)
    var pos = 0
    for (c in chunks) {
      c.copyInto(out, pos)
      pos += c.size
    }
    return out
  }

  fun shutdown() {
    beaconJob?.cancel()
    activeNackJobs.values.forEach { it.cancel() }
    locationProvider.stop()
    pebbleBridge.stop()
    audioEngine.release()
    scope.launch { transport?.stop() }
    scope.cancel()
  }

  companion object {
    @Volatile
    private var instance: YodelController? = null

    fun get(context: Context): YodelController =
      instance ?: synchronized(this) {
        instance ?: YodelController(context.applicationContext).also { instance = it }
      }
  }
}
