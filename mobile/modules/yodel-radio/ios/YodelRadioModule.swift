import ExpoModulesCore

public class YodelRadioModule: Module {
  public func definition() -> ModuleDefinition {
    Name("YodelRadio")

    Events("onStateChange")

    Function("startService") {}

    Function("getState") { () -> [String: Any] in
      return [
        "callsign": "CREW-IOS",
        "groupPassphrase": "open-mesh",
        "rooms": [
          ["id": 101, "name": "#MAIN"],
          ["id": 102, "name": "#SQUAD"],
          ["id": 103, "name": "#CAMP"],
          ["id": 104, "name": "#LONG-RANGE"],
        ],
        "activeRoomIndex": 0,
        "transportKind": "UDP_MOCK",
        "transportStatus": "DISCONNECTED",
        "transportLabel": "iOS Preview",
        "transportDetail": "CoreBluetooth engine pending",
        "radioProfile": "LIVE_SF7_BW500",
        "maxHops": 2,
        "isBleScanning": false,
        "bleDevices": [],
        "codecLabel": "libopus 1.5.2 · 8k · FEC",
        "opusBitrateKbps": 8,
        "windDenoiseEnabled": true,
        "windDenoiseLabel": "HPF 120Hz + RNNoise",
        "vadProbability": 0.0,
        "windCutDb": 0.0,
        "speechBackendLabel": "iOS On-Device ASR",
        "isMuted": false,
        "wakeListenMode": "IN_TX_ONLY",
        "trainingSampleCount": 0,
        "isRecordingSample": false,
        "wakeRules": [],
        "txPackets": 0,
        "rxPackets": 0,
        "fecRecovered": 0,
        "nacksSent": 0,
        "framesRepaired": 0,
        "lastFrameBytes": 0,
        "isTransmitting": false,
        "micLevel": 0.0,
        "lastRssiDbm": 0,
        "loopbackSelf": false,
        "simulatedLossPct": 0,
        "pebbleConnected": false,
        "peers": [],
        "feed": [],
        "statusBanner": "Ready · Live + Auto-Repair",
      ]
    }

    Function("onPttPressed") {}
    Function("onPttReleased") {}
    Function("selectRoom") { (_: Int) in }
    Function("addRoom") { (_: String) in }
    Function("deleteRoom") { (_: Int) in }
    Function("setMaxHops") { (_: Int) in }
    Function("scanBleDevices") { () -> String in "iOS CoreBluetooth scanner pending" }
    Function("connectBleDevice") { (_: String) in }
    Function("clearFeed") {}
    Function("previewCue") { (_: String) in }
    Function("switchTransport") { (_: String) in }
    Function("setRadioProfile") { (_: String) in }
    Function("setOpusBitrate") { (_: Int) in }
    Function("setWindDenoiseEnabled") { (_: Bool) in }
    Function("setMuted") { (_: Bool) in }
    Function("setWakeListenMode") { (_: String) in }
    Function("addTextWakeRule") { (_: String, _: String, _: String, _: Int) in }
    Function("recordTrainingSample") { (_: String, _: Bool) in }
    Function("clearTrainingDraft") {}
    Function("saveTrainedWakeRule") { (_: String, _: String, _: Int) in }
    Function("toggleWakeRule") { (_: String, _: Bool) in }
    Function("deleteWakeRule") { (_: String) in }
    Function("triggerWakeRuleTest") { (_: String) in }
    Function("sendTestYodel") {}
    Function("updateIdentity") { (_: String, _: String) in }
    Function("setMockOptions") { (_: Bool, _: Int) in }
    Function("exportCrewUri") { () -> String in "" }
    Function("importCrewUri") { (_: String) -> String in "iOS Crew Sync pending" }
    Function("replayClip") { (_: String) in }
    Function("replayLastClip") {}
  }
}
