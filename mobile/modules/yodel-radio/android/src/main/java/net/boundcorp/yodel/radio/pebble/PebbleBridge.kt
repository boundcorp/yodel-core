package net.boundcorp.yodel.radio.pebble

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt

enum class PebbleCommand {
  PTT_DOWN,
  PTT_UP,
  ASYNC_TOGGLE,
  ROOM_NEXT,
  ROOM_PREV,
  REPLAY_LAST,
  MUTE_TOGGLE,
}

/**
 * Bridge to the Core Devices Pebble Android companion app via standard PebbleKit AppMessage
 * broadcast intents (compatible with modern Core Devices Pebble 2 Duo / Pebble Time 2 and Rebble).
 *
 * Watchapp keys (`pebble/package.json`):
 *  - 0 (KEY_COMMAND): int32 command from watch -> phone
 *  - 1 (KEY_ROOM_NAME): cstring room name phone -> watch
 *  - 2 (KEY_STATUS_TEXT): cstring speaker/status phone -> watch
 *  - 3 (KEY_UNREAD_COUNT): int32 unread clips phone -> watch
 *  - 4 (KEY_RSSI_DBM): int32 last RSSI phone -> watch
 */
class PebbleBridge(
  private val context: Context,
) {
  companion object {
    val WATCHAPP_UUID: UUID = UUID.fromString("796f6465-6c00-4b1e-9a10-000000000001")

    private const val ACTION_RECEIVE = "com.getpebble.action.app.RECEIVE"
    private const val ACTION_SEND = "com.getpebble.action.app.SEND"
    private const val ACTION_SEND_ACK = "com.getpebble.action.app.SEND_ACK"
    private const val EXTRA_APP_UUID = "uuid"
    private const val EXTRA_TRANSACTION_ID = "transaction_id"
    private const val EXTRA_MSG_DATA = "msg_data"

    const val KEY_COMMAND = 0
    const val KEY_ROOM_NAME = 1
    const val KEY_STATUS_TEXT = 2
    const val KEY_UNREAD_COUNT = 3
    const val KEY_RSSI_DBM = 4
    const val KEY_CAPTION_TEXT = 5

    const val CMD_PTT_DOWN = 1
    const val CMD_PTT_UP = 2
    const val CMD_ASYNC_TOGGLE = 3
    const val CMD_ROOM_NEXT = 4
    const val CMD_ROOM_PREV = 5
    const val CMD_REPLAY_LAST = 6
    const val CMD_MUTE_TOGGLE = 7

    const val PEBBLE_INBOX_MAX_BYTES = 256

    fun decodeCommandPayload(jsonStr: String): PebbleCommand? {
      val cmdVal = parseIntKey(jsonStr, KEY_COMMAND) ?: return null
      return when (cmdVal) {
        CMD_PTT_DOWN -> PebbleCommand.PTT_DOWN
        CMD_PTT_UP -> PebbleCommand.PTT_UP
        CMD_ASYNC_TOGGLE -> PebbleCommand.ASYNC_TOGGLE
        CMD_ROOM_NEXT -> PebbleCommand.ROOM_NEXT
        CMD_ROOM_PREV -> PebbleCommand.ROOM_PREV
        CMD_REPLAY_LAST -> PebbleCommand.REPLAY_LAST
        CMD_MUTE_TOGGLE -> PebbleCommand.MUTE_TOGGLE
        else -> null
      }
    }

    fun encodeWatchStatePayload(
      roomName: String,
      statusText: String,
      unreadCount: Int,
      rssiDbm: Int,
      captionText: String? = null,
    ): JSONArray = JSONArray().apply {
      put(jsonStringTuple(KEY_ROOM_NAME, roomName.take(22)))
      put(jsonStringTuple(KEY_STATUS_TEXT, statusText.take(30)))
      put(jsonIntTuple(KEY_UNREAD_COUNT, unreadCount))
      put(jsonIntTuple(KEY_RSSI_DBM, rssiDbm))
      if (!captionText.isNullOrBlank()) {
        put(jsonStringTuple(KEY_CAPTION_TEXT, captionText.take(72)))
      }
    }

    /**
     * Formats an ASCII-clean Pebble wrist alert for an incoming encrypted Rally Pin.
     * Prefixed with "PIN:" so `pebble/src/c/yodel.c` fires a double-pulse wrist vibration once.
     */
    fun formatPinAlertCaption(
      senderCallsign: String,
      label: String,
      selfLat: Double?,
      selfLon: Double?,
      pinLat: Double,
      pinLon: Double,
    ): String {
      val cleanLabel = label.trim().ifBlank { "Rally Pin" }.take(24)
      val cleanSender = senderCallsign.trim().ifBlank { "CREW" }.take(12)
      if (selfLat == null || selfLon == null) {
        return "PIN: $cleanLabel ($cleanSender)".take(72)
      }
      val mPerLat = 111_320.0
      val mPerLon = (111_320.0 * cos(selfLat * PI / 180.0)).coerceAtLeast(1_000.0)
      val dy = (pinLat - selfLat) * mPerLat
      val dx = (pinLon - selfLon) * mPerLon
      val distM = hypot(dx, dy)
      val bearingDeg = ((atan2(dx, dy) * 180.0 / PI) + 360.0) % 360.0
      val cardinals = arrayOf("N", "NE", "E", "SE", "S", "SW", "W", "NW")
      val cardinal = cardinals[((bearingDeg / 45.0).roundToInt()) % 8]
      val distStr = if (distM < 1000.0) {
        "${distM.roundToInt()}m"
      } else {
        String.format(java.util.Locale.US, "%.1fkm", distM / 1000.0)
      }
      return "PIN: $cleanLabel ($distStr $cardinal - $cleanSender)".take(72)
    }

    /** Computes exact Pebble binary AppMessage dictionary size (1B count + 7B header per tuple + payload). */
    fun estimateBinaryDictBytes(payload: JSONArray): Int {
      var total = 1
      for (i in 0 until payload.length()) {
        val obj = payload.getJSONObject(i)
        total += 7
        total += when (obj.optString("type")) {
          "string" -> obj.optString("value").toByteArray(Charsets.UTF_8).size + 1
          "int" -> obj.optInt("length", 4)
          else -> 0
        }
      }
      return total
    }

    private fun jsonStringTuple(key: Int, value: String): JSONObject =
      JSONObject()
        .put("key", key)
        .put("type", "string")
        .put("value", value)

    private fun jsonIntTuple(key: Int, value: Int): JSONObject =
      JSONObject()
        .put("key", key)
        .put("type", "int")
        .put("length", 4)
        .put("value", value)

    private fun parseIntKey(jsonStr: String, targetKey: Int): Int? = runCatching {
      val arr = JSONArray(jsonStr)
      for (i in 0 until arr.length()) {
        val obj = arr.getJSONObject(i)
        if (obj.optInt("key", -1) == targetKey) {
          return obj.optInt("value")
        }
      }
      null
    }.getOrNull()
  }

  private val _commands = MutableSharedFlow<PebbleCommand>(extraBufferCapacity = 16)
  val commands: SharedFlow<PebbleCommand> = _commands.asSharedFlow()

  private val _lastWatchSeenMs = MutableStateFlow<Long?>(null)
  val lastWatchSeenMs: StateFlow<Long?> = _lastWatchSeenMs.asStateFlow()

  private var registered = false
  private var txCounter = 1

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
      if (intent.action != ACTION_RECEIVE) return
      val uuid = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        intent.getSerializableExtra(EXTRA_APP_UUID, UUID::class.java)
      } else {
        @Suppress("DEPRECATION")
        intent.getSerializableExtra(EXTRA_APP_UUID) as? UUID
      }
      if (uuid != WATCHAPP_UUID) return

      val txId = intent.getIntExtra(EXTRA_TRANSACTION_ID, -1)
      val jsonStr = intent.getStringExtra(EXTRA_MSG_DATA) ?: return
      _lastWatchSeenMs.value = System.currentTimeMillis()
      sendAck(txId)

      val command = decodeCommandPayload(jsonStr)
      if (command != null) _commands.tryEmit(command)
    }
  }

  fun start() {
    if (registered) return
    val filter = IntentFilter(ACTION_RECEIVE)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
    } else {
      @Suppress("DEPRECATION")
      context.registerReceiver(receiver, filter)
    }
    registered = true
  }

  fun stop() {
    if (!registered) return
    runCatching { context.unregisterReceiver(receiver) }
    registered = false
  }

  fun pushWatchState(
    roomName: String,
    statusText: String,
    unreadCount: Int,
    rssiDbm: Int,
    captionText: String? = null,
  ) {
    val payload = encodeWatchStatePayload(roomName, statusText, unreadCount, rssiDbm, captionText)
    val intent = Intent(ACTION_SEND).apply {
      putExtra(EXTRA_APP_UUID, WATCHAPP_UUID)
      putExtra(EXTRA_TRANSACTION_ID, (txCounter++) and 0xFF)
      putExtra(EXTRA_MSG_DATA, payload.toString())
    }
    context.sendBroadcast(intent)
  }

  private fun sendAck(txId: Int) {
    if (txId < 0) return
    val intent = Intent(ACTION_SEND_ACK).apply {
      putExtra(EXTRA_TRANSACTION_ID, txId)
    }
    context.sendBroadcast(intent)
  }
}
