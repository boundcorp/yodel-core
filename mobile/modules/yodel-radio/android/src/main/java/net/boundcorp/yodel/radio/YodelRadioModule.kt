package net.boundcorp.yodel.radio

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import net.boundcorp.yodel.radio.service.TransportKind
import net.boundcorp.yodel.radio.service.YodelController
import net.boundcorp.yodel.radio.service.YodelForegroundService
import net.boundcorp.yodel.radio.service.YodelUiState
import net.boundcorp.yodel.radio.transport.RadioProfile
import net.boundcorp.yodel.radio.transport.TransportState
import net.boundcorp.yodel.radio.wake.WakeListenMode

class YodelRadioModule : Module() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private var stateJob: Job? = null

  private val controller: YodelController?
    get() = appContext.reactContext?.let { YodelController.get(it) }

  override fun definition() = ModuleDefinition {
    Name("YodelRadio")

    Events("onStateChange")

    OnStartObserving {
      val ctrl = controller ?: return@OnStartObserving
      ctrl.start()
      stateJob?.cancel()
      stateJob = scope.launch {
        ctrl.uiState.collect { st ->
          sendEvent("onStateChange", serializeState(st))
        }
      }
    }

    OnStopObserving {
      stateJob?.cancel()
      stateJob = null
    }

    OnDestroy {
      stateJob?.cancel()
      scope.cancel()
    }

    Function("startService") {
      val ctx = appContext.reactContext
      if (ctx != null) {
        val ctrl = YodelController.get(ctx)
        ctrl.start()
        ctrl.refreshLocation()
        runCatching { YodelForegroundService.start(ctx) }
      }
      Unit
    }

    Function("getState") {
      val st = controller?.uiState?.value ?: YodelUiState()
      serializeState(st)
    }

    Function("onPttPressed") {
      controller?.onPttPressed()
      Unit
    }

    Function("onPttReleased") {
      controller?.onPttReleased(commit = true)
      Unit
    }

    Function("selectRoom") { index: Int ->
      controller?.selectRoom(index)
      Unit
    }

    Function("addRoom") { name: String ->
      controller?.addRoom(name)
      Unit
    }

    Function("deleteRoom") { roomId: Int ->
      controller?.deleteRoom(roomId)
      Unit
    }

    Function("setMaxHops") { hops: Int ->
      controller?.setMaxHops(hops)
      Unit
    }

    Function("scanBleDevices") {
      controller?.scanBleDevices() ?: "Radio not initialized"
    }

    Function("connectBleDevice") { address: String ->
      controller?.connectBleDevice(address)
      Unit
    }

    Function("clearFeed") {
      controller?.clearFeed()
      Unit
    }

    Function("clearRoomFeed") { roomId: Int ->
      controller?.clearRoomFeed(roomId)
      Unit
    }

    Function("previewCue") { cueName: String ->
      controller?.previewCue(cueName)
      Unit
    }

    Function("switchTransport") { kindName: String ->
      val kind = runCatching { TransportKind.valueOf(kindName) }.getOrDefault(TransportKind.UDP_MOCK)
      controller?.switchTransport(kind)
      Unit
    }

    Function("setRadioProfile") { profileName: String ->
      val profile = runCatching { RadioProfile.valueOf(profileName) }.getOrDefault(RadioProfile.LIVE_SF7_BW500)
      controller?.setRadioProfile(profile)
      Unit
    }

    Function("setOpusBitrate") { kbps: Int ->
      controller?.setOpusBitrate(kbps)
      Unit
    }

    Function("setWindDenoiseEnabled") { enabled: Boolean ->
      controller?.setWindDenoiseEnabled(enabled)
      Unit
    }

    Function("setVolumePttEnabled") { enabled: Boolean ->
      controller?.setVolumePttEnabled(enabled)
      Unit
    }

    Function("setShareLocation") { enabled: Boolean ->
      controller?.setShareLocation(enabled)
      Unit
    }

    Function("setMeshtasticTextOnly") { enabled: Boolean ->
      controller?.setMeshtasticTextOnly(enabled)
      Unit
    }

    Function("sendTextMessage") { text: String ->
      controller?.sendTextMessage(text)
      Unit
    }

    Function("dropLocationPin") { label: String ->
      controller?.dropLocationPin(label)
      Unit
    }

    Function("clearPins") {
      controller?.clearPins()
      Unit
    }

    Function("downloadSpeechPack") {
      controller?.downloadSpeechPack()
      Unit
    }

    Function("cancelSpeechPackDownload") {
      controller?.cancelSpeechPackDownload()
      Unit
    }

    Function("deleteSpeechPack") {
      controller?.deleteSpeechPack()
      Unit
    }

    Function("setMuted") { muted: Boolean ->
      controller?.setMuted(muted)
      Unit
    }

    Function("setWakeListenMode") { modeName: String ->
      val mode = runCatching { WakeListenMode.valueOf(modeName) }.getOrDefault(WakeListenMode.IN_TX_ONLY)
      controller?.setWakeListenMode(mode)
      Unit
    }

    Function("addTextWakeRule") { label: String, phrase: String, actionType: String, roomId: Int ->
      controller?.addTextWakeRule(label, phrase, actionType, if (roomId > 0) roomId else null)
      Unit
    }

    Function("recordTrainingSample") { label: String, useDemoPhrase: Boolean ->
      controller?.recordTrainingSample(label, useDemoPhrase)
      Unit
    }

    Function("clearTrainingDraft") {
      controller?.clearTrainingDraft()
      Unit
    }

    Function("saveTrainedWakeRule") { label: String, actionType: String, roomId: Int ->
      controller?.saveTrainedWakeRule(label, actionType, if (roomId > 0) roomId else null)
      Unit
    }

    Function("toggleWakeRule") { ruleId: String, enabled: Boolean ->
      controller?.toggleWakeRule(ruleId, enabled)
      Unit
    }

    Function("setWakeRuleThreshold") { ruleId: String, threshold: Double ->
      controller?.setWakeRuleThreshold(ruleId, threshold.toFloat())
      Unit
    }

    Function("deleteWakeRule") { ruleId: String ->
      controller?.deleteWakeRule(ruleId)
      Unit
    }

    Function("triggerWakeRuleTest") { ruleId: String ->
      controller?.triggerWakeRuleTest(ruleId)
      Unit
    }

    Function("sendTestYodel") {
      controller?.sendTestYodel()
      Unit
    }

    Function("updateIdentity") { callsign: String, passphrase: String ->
      controller?.updateIdentity(callsign, passphrase)
      Unit
    }

    Function("setMockOptions") { loopback: Boolean, lossPct: Int ->
      controller?.setMockOptions(loopback, lossPct)
      Unit
    }

    Function("exportCrewUri") {
      controller?.exportCrewUri() ?: ""
    }

    Function("importCrewUri") { uri: String ->
      controller?.importCrewUri(uri) ?: "Radio not initialized"
    }

    Function("replayClip") { clipId: String ->
      val ctrl = controller
      val item = ctrl?.uiState?.value?.feed?.firstOrNull { it.id == clipId }
      if (ctrl != null && item != null) ctrl.replayClip(item)
      Unit
    }

    Function("replayLastClip") {
      controller?.replayLastClip()
      Unit
    }
  }

  private fun serializeState(st: YodelUiState): Map<String, Any?> {
    val (tsKind, tsLabel, tsDetail) = when (val ts = st.transportState) {
      is TransportState.Connected -> Triple("CONNECTED", ts.label, ts.detail)
      is TransportState.Connecting -> Triple("CONNECTING", "Connecting", ts.detail)
      is TransportState.Error -> Triple("ERROR", "Error", ts.message)
      TransportState.Disconnected -> Triple("DISCONNECTED", "Offline", "Disconnected")
    }
    val roomNames = st.rooms.associate { it.id to it.name }

    return mapOf(
      "callsign" to st.callsign,
      "groupPassphrase" to st.groupPassphrase,
      "rooms" to st.rooms.map { mapOf("id" to it.id, "name" to it.name) },
      "activeRoomIndex" to st.activeRoomIndex,
      "transportKind" to st.transportKind.name,
      "transportStatus" to tsKind,
      "transportLabel" to tsLabel,
      "transportDetail" to tsDetail,
      "radioProfile" to st.radioProfile.name,
      "maxHops" to st.maxHops,
      "isBleScanning" to st.isBleScanning,
      "bleDevices" to st.bleDevices.map {
        mapOf(
          "address" to it.address,
          "name" to it.name,
          "rssiDbm" to it.rssiDbm,
          "isYodelFirmware" to it.isYodelFirmware,
          "isMeshtasticFirmware" to it.isMeshtasticFirmware,
          "lastSeenMs" to it.lastSeenMs.toDouble(),
        )
      },
      "codecLabel" to st.codecLabel,
      "opusBitrateKbps" to st.opusBitrateKbps,
      "windDenoiseEnabled" to st.windDenoiseEnabled,
      "windDenoiseLabel" to st.windDenoiseLabel,
      "vadProbability" to st.vadProbability.toDouble(),
      "windCutDb" to st.windCutDb.toDouble(),
      "speechBackendLabel" to st.speechBackendLabel,
      "speechPackState" to st.speechPackState.name,
      "speechPackProgress" to st.speechPackProgress,
      "speechPackDetail" to st.speechPackDetail,
      "speechPackSizeMb" to st.speechPackSizeMb,
      "lastCaption" to st.lastCaption,
      "isMuted" to st.isMuted,
      "wakeListenMode" to st.wakeListenMode.name,
      "lastWakeEvent" to st.lastWakeEvent,
      "trainingSampleCount" to st.trainingSampleCount,
      "isRecordingSample" to st.isRecordingSample,
      "wakeRules" to st.wakeRules.map { r ->
        mapOf(
          "id" to r.id,
          "label" to r.label,
          "engine" to r.engine.name,
          "phrase" to r.phrase,
          "threshold" to r.threshold.toDouble(),
          "enabled" to r.enabled,
          "sampleCount" to r.sampleCount,
          "allowedStates" to r.allowedStates.map { it.name },
          "actionType" to r.action.type.name,
          "actionSummary" to r.action.summary { id -> roomNames[id] ?: "#$id" },
          "roomId" to r.action.roomId,
        )
      },
      "txPackets" to st.txPackets,
      "rxPackets" to st.rxPackets,
      "fecRecovered" to st.fecRecovered,
      "nacksSent" to st.nacksSent,
      "framesRepaired" to st.framesRepaired,
      "lastFrameBytes" to st.lastFrameBytes,
      "isTransmitting" to st.isTransmitting,
      "activeSpeaker" to st.activeSpeaker,
      "micLevel" to st.micLevel.toDouble(),
      "rxLevel" to st.rxLevel.toDouble(),
      "volumePttEnabled" to st.volumePttEnabled,
      "lastRssiDbm" to st.lastRssiDbm,
      "loopbackSelf" to st.loopbackSelf,
      "simulatedLossPct" to st.simulatedLossPct,
      "pebbleConnected" to st.pebbleConnected,
      "shareLocation" to st.shareLocation,
      "meshtasticTextOnly" to st.meshtasticTextOnly,
      "selfLocation" to st.selfLocation?.let { loc ->
        mapOf(
          "lat" to loc.lat,
          "lon" to loc.lon,
          "altM" to loc.altM,
          "accuracyM" to loc.accuracyM.toDouble(),
          "timestampMs" to loc.timestampMs.toDouble(),
        )
      },
      "peers" to st.peers.map {
        mapOf(
          "senderId" to it.senderId,
          "callsign" to it.callsign,
          "chimeName" to it.chimeName,
          "rssiDbm" to it.rssiDbm,
          "lastSeenMs" to it.lastSeenMs.toDouble(),
          "lat" to it.lat,
          "lon" to it.lon,
          "altM" to it.altM,
          "gpsUpdatedAtMs" to it.gpsUpdatedAtMs?.toDouble(),
        )
      },
      "pins" to st.pins.map {
        mapOf(
          "id" to it.id,
          "senderId" to it.senderId,
          "senderCallsign" to it.senderCallsign,
          "label" to it.label,
          "lat" to it.lat,
          "lon" to it.lon,
          "altM" to it.altM,
          "timestampMs" to it.timestampMs.toDouble(),
        )
      },
      "feed" to st.feed.map {
        mapOf(
          "id" to it.id,
          "clipId" to it.clipId,
          "roomId" to it.roomId,
          "senderCallsign" to it.senderCallsign,
          "chimeName" to it.chimeName,
          "transcript" to it.transcript,
          "isOutgoing" to it.isOutgoing,
          "deliveryStatus" to it.deliveryStatus.name,
          "repairedFrames" to it.repairedFrames,
          "totalFrames" to it.totalFrames,
          "durationMs" to it.durationMs,
          "rssiDbm" to it.rssiDbm,
          "hopCount" to it.hopCount,
          "liveLossPct" to it.liveLossPct,
          "timestampMs" to it.timestampMs.toDouble(),
        )
      },
      "statusBanner" to st.statusBanner,
    )
  }
}
