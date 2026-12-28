package net.boundcorp.yodel.radio.protocol

import net.boundcorp.yodel.radio.service.YodelRoom
import net.boundcorp.yodel.radio.transport.RadioProfile
import net.boundcorp.yodel.radio.wake.WakeAction
import net.boundcorp.yodel.radio.wake.WakeActionType
import net.boundcorp.yodel.radio.wake.WakeEngineType
import net.boundcorp.yodel.radio.wake.WakeRule
import net.boundcorp.yodel.radio.wake.WakeStateScope
import org.json.JSONArray
import org.json.JSONObject
import java.util.Base64

data class CrewSyncPack(
  val groupPassphrase: String,
  val radioProfile: RadioProfile,
  val opusBitrateKbps: Int,
  val rooms: List<YodelRoom>,
  val textWakeRules: List<WakeRule>,
  val meshtasticTextOnly: Boolean = true,
)

/**
 * Encodes/decodes compact `yodel://crew/v1?p=<base64url>` QR & deep-link sync bundles so a
 * crew can share AES-256-GCM passphrase, channels, LoRa profile, and zero-shot
 * wake-word rules with one camera scan offline.
 */
object CrewSyncCodec {
  const val URI_PREFIX = "yodel://crew/v1?p="

  fun encode(pack: CrewSyncPack): String {
    val root = JSONObject()
      .put("v", 1)
      .put("pass", pack.groupPassphrase)
      .put("prof", if (pack.radioProfile == RadioProfile.DEEP_SF10_BW250) "SF10" else "SF7")
      .put("kbps", pack.opusBitrateKbps)
      .put("mtxt", pack.meshtasticTextOnly)

    val roomsArr = JSONArray()
    for (r in pack.rooms) {
      roomsArr.put(JSONArray().put(r.id).put(r.name))
    }
    root.put("rooms", roomsArr)

    val wakeArr = JSONArray()
    for (w in pack.textWakeRules.filter { it.engine == WakeEngineType.TEXT_KWS && it.enabled }.take(16)) {
      wakeArr.put(
        JSONArray()
          .put(w.label)
          .put(w.phrase)
          .put(w.action.type.name)
          .put(w.action.roomId ?: 0)
          .put(if (w.action.muted == false) 0 else 1),
      )
    }
    root.put("wake", wakeArr)

    val b64 = Base64.getUrlEncoder().withoutPadding().encodeToString(root.toString().encodeToByteArray())
    return URI_PREFIX + b64
  }

  fun decode(uri: String): CrewSyncPack? {
    val trimmed = uri.trim()
    val payloadB64 = when {
      trimmed.startsWith(URI_PREFIX) -> trimmed.removePrefix(URI_PREFIX)
      trimmed.contains("?p=") -> trimmed.substringAfter("?p=").substringBefore("&")
      else -> return null
    }
    return runCatching {
      val jsonStr = Base64.getUrlDecoder().decode(payloadB64).decodeToString()
      val root = JSONObject(jsonStr)
      val pass = root.getString("pass").ifBlank { return null }
      val prof = if (root.optString("prof") == "SF10") {
        RadioProfile.DEEP_SF10_BW250
      } else {
        RadioProfile.LIVE_SF7_BW500
      }
      val kbps = root.optInt("kbps", 8).coerceIn(6, 24)
      val meshtasticTextOnly = root.optBoolean("mtxt", true)

      val rooms = mutableListOf<YodelRoom>()
      val roomsArr = root.optJSONArray("rooms")
      if (roomsArr != null) {
        for (i in 0 until roomsArr.length()) {
          val entry = roomsArr.getJSONArray(i)
          rooms += YodelRoom(entry.getInt(0), entry.getString(1))
        }
      }

      val wakeRules = mutableListOf<WakeRule>()
      val wakeArr = root.optJSONArray("wake")
      if (wakeArr != null) {
        for (i in 0 until wakeArr.length()) {
          val e = wakeArr.getJSONArray(i)
          val label = e.getString(0)
          val phrase = e.getString(1)
          val actType = runCatching { WakeActionType.valueOf(e.getString(2)) }
            .getOrDefault(WakeActionType.SPEAK_IN_ROOM)
          val roomId = e.optInt(3, 0).let { if (it > 0) it else null }
          val mutedFlag = e.optInt(4, if (phrase.contains("unmute", ignoreCase = true)) 0 else 1) != 0
          val action = when (actType) {
            WakeActionType.SPEAK_IN_ROOM, WakeActionType.SWITCH_ROOM -> WakeAction(actType, roomId = roomId ?: 101)
            WakeActionType.SET_MUTE -> WakeAction(actType, muted = mutedFlag)
            WakeActionType.SET_PROFILE -> WakeAction(actType, profile = RadioProfile.DEEP_SF10_BW250)
            else -> WakeAction(actType)
          }
          val states = when (actType) {
            WakeActionType.END_TX, WakeActionType.CANCEL_TX -> setOf(WakeStateScope.ACTIVE_TX)
            WakeActionType.SET_MUTE ->
              if (!mutedFlag) setOf(WakeStateScope.MUTED)
              else setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX)
            WakeActionType.SPEAK_IN_ROOM, WakeActionType.SWITCH_ROOM -> setOf(WakeStateScope.IDLE, WakeStateScope.ACTIVE_TX)
            else -> setOf(WakeStateScope.IDLE)
          }
          wakeRules += WakeRule(
            id = "crew-$i-${phrase.hashCode() and 0xFFFF}",
            label = label,
            engine = WakeEngineType.TEXT_KWS,
            phrase = phrase,
            allowedStates = states,
            action = action,
          )
        }
      }

      CrewSyncPack(
        groupPassphrase = pass,
        radioProfile = prof,
        opusBitrateKbps = kbps,
        rooms = rooms,
        textWakeRules = wakeRules,
        meshtasticTextOnly = meshtasticTextOnly,
      )
    }.getOrNull()
  }
}
