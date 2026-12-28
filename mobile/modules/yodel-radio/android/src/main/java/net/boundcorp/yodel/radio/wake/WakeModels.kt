package net.boundcorp.yodel.radio.wake

import net.boundcorp.yodel.radio.transport.RadioProfile

enum class WakeEngineType {
  TEXT_KWS,
  FEW_SHOT_ACOUSTIC,
}

enum class WakeListenMode(val label: String) {
  OFF("Wake Off"),
  IN_TX_ONLY("In-TX Words"),
  ALWAYS_ON("Always-On"),
}

enum class WakeStateScope {
  IDLE,
  ACTIVE_TX,
  MUTED,
}

enum class WakeActionType {
  SPEAK_IN_ROOM,
  SWITCH_ROOM,
  END_TX,
  CANCEL_TX,
  SET_MUTE,
  TOGGLE_MUTE,
  REPLAY_LAST,
  SET_PROFILE,
  PING_CREW,
}

data class WakeAction(
  val type: WakeActionType,
  val roomId: Int? = null,
  val muted: Boolean? = null,
  val profile: RadioProfile? = null,
) {
  fun summary(roomNameLookup: (Int) -> String): String = when (type) {
    WakeActionType.SPEAK_IN_ROOM -> "Speak in ${roomNameLookup(roomId ?: 101)}"
    WakeActionType.SWITCH_ROOM -> "Switch to ${roomNameLookup(roomId ?: 101)}"
    WakeActionType.END_TX -> "End TX & send"
    WakeActionType.CANCEL_TX -> "Cancel TX"
    WakeActionType.SET_MUTE -> if (muted == true) "Mute radio" else "Unmute radio"
    WakeActionType.TOGGLE_MUTE -> "Toggle mute"
    WakeActionType.REPLAY_LAST -> "Replay last clip"
    WakeActionType.SET_PROFILE ->
      if (profile == RadioProfile.DEEP_SF10_BW250) "Switch to SF10 Deep" else "Switch to SF7 Live"
    WakeActionType.PING_CREW -> "Ping crew"
  }
}

data class WakeRule(
  val id: String,
  val label: String,
  val engine: WakeEngineType,
  val phrase: String,
  val threshold: Float = 0.72f,
  val cooldownMs: Long = 1_500L,
  val allowedStates: Set<WakeStateScope>,
  val action: WakeAction,
  val enabled: Boolean = true,
  val sampleCount: Int = 0,
  val prototypes: List<FloatArray> = emptyList(),
)

data class WakeDetection(
  val ruleId: String,
  val label: String,
  val confidence: Float,
  val action: WakeAction,
  val timestampMs: Long = System.currentTimeMillis(),
)

object DefaultWakeRules {
  fun alpinePack(): List<WakeRule> = listOf(
    WakeRule(
      id = "main-talk",
      label = "Hey Main",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "hey main",
      threshold = 0.68f,
      allowedStates = setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX),
      action = WakeAction(WakeActionType.SPEAK_IN_ROOM, roomId = 101),
    ),
    WakeRule(
      id = "squad-talk",
      label = "Hey Squad",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "hey squad",
      threshold = 0.68f,
      allowedStates = setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX),
      action = WakeAction(WakeActionType.SPEAK_IN_ROOM, roomId = 102),
    ),
    WakeRule(
      id = "camp-talk",
      label = "Hey Camp",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "hey camp",
      threshold = 0.68f,
      allowedStates = setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX),
      action = WakeAction(WakeActionType.SPEAK_IN_ROOM, roomId = 103),
    ),
    WakeRule(
      id = "longrange-talk",
      label = "Hey Long Range",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "hey long range",
      threshold = 0.68f,
      allowedStates = setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX),
      action = WakeAction(WakeActionType.SPEAK_IN_ROOM, roomId = 104),
    ),
    WakeRule(
      id = "end-over",
      label = "Over",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "over",
      threshold = 0.74f,
      cooldownMs = 1_000L,
      allowedStates = setOf(WakeStateScope.ACTIVE_TX),
      action = WakeAction(WakeActionType.END_TX),
    ),
    WakeRule(
      id = "cancel-tx",
      label = "Cancel",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "cancel",
      threshold = 0.74f,
      cooldownMs = 1_000L,
      allowedStates = setOf(WakeStateScope.ACTIVE_TX),
      action = WakeAction(WakeActionType.CANCEL_TX),
    ),
    WakeRule(
      id = "mute-yodel",
      label = "Mute Yodel",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "mute yodel",
      threshold = 0.72f,
      cooldownMs = 2_000L,
      allowedStates = setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX),
      action = WakeAction(WakeActionType.SET_MUTE, muted = true),
    ),
    WakeRule(
      id = "unmute-yodel",
      label = "Unmute Yodel",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "unmute yodel",
      threshold = 0.72f,
      cooldownMs = 2_000L,
      allowedStates = setOf(WakeStateScope.MUTED),
      action = WakeAction(WakeActionType.SET_MUTE, muted = false),
    ),
    WakeRule(
      id = "replay-last",
      label = "Replay Last",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "replay last",
      threshold = 0.70f,
      allowedStates = setOf(WakeStateScope.IDLE),
      action = WakeAction(WakeActionType.REPLAY_LAST),
    ),
    WakeRule(
      id = "deep-range",
      label = "Long Range",
      engine = WakeEngineType.TEXT_KWS,
      phrase = "long range",
      threshold = 0.72f,
      allowedStates = setOf(WakeStateScope.IDLE),
      action = WakeAction(WakeActionType.SET_PROFILE, profile = RadioProfile.DEEP_SF10_BW250),
    ),
  )
}
