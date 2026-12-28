package net.boundcorp.yodel.radio.service

import net.boundcorp.yodel.radio.protocol.ClipDeliveryStatus
import net.boundcorp.yodel.radio.transport.RadioProfile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

data class PersistedConfig(
  val callsign: String,
  val groupPassphrase: String,
  val rooms: List<YodelRoom>,
  val activeRoomIndex: Int,
  val radioProfile: RadioProfile,
  val opusBitrateKbps: Int,
  val windDenoiseEnabled: Boolean,
  val maxHops: Int,
  val volumePttEnabled: Boolean = true,
  val shareLocation: Boolean = true,
  val meshtasticTextOnly: Boolean = true,
  val localSenderId: Int = 0,
)

data class PersistedMapCache(
  val peers: List<PeerRider> = emptyList(),
  val pins: List<CrewPin> = emptyList(),
)

/**
 * Persists Yodel crew config (`yodel_config.json`), verified Voice Feed clips + PCM audio
 * (`yodel_feed/index.json` + `.pcm` files), and last-known crew GPS beacons & rally pins
 * (`yodel_map_cache.json`) so field state survives Android process restarts.
 */
class YodelStore(
  private val rootDir: File,
) {
  private val configFile = File(rootDir, "yodel_config.json")
  private val mapCacheFile = File(rootDir, "yodel_map_cache.json")
  private val feedDir = File(rootDir, "yodel_feed")
  private val feedIndexFile = File(feedDir, "index.json")

  fun loadConfig(): PersistedConfig? {
    if (!configFile.exists()) return null
    return runCatching {
      val obj = JSONObject(configFile.readText())
      val rooms = mutableListOf<YodelRoom>()
      val roomsArr = obj.optJSONArray("rooms")
      if (roomsArr != null) {
        for (i in 0 until roomsArr.length()) {
          val r = roomsArr.getJSONObject(i)
          rooms += YodelRoom(r.getInt("id"), r.getString("name"))
        }
      }
      val profName = obj.optString("radioProfile", RadioProfile.LIVE_SF7_BW500.name)
      val prof = runCatching { RadioProfile.valueOf(profName) }.getOrDefault(RadioProfile.LIVE_SF7_BW500)
      PersistedConfig(
        callsign = obj.optString("callsign", "CREW-01").ifBlank { "CREW-01" },
        groupPassphrase = obj.optString("groupPassphrase", "open-mesh").ifBlank { "open-mesh" },
        rooms = if (rooms.isNotEmpty()) rooms else YodelUiState.DEFAULT_ROOMS,
        activeRoomIndex = obj.optInt("activeRoomIndex", 0),
        radioProfile = prof,
        opusBitrateKbps = obj.optInt("opusBitrateKbps", 8).coerceIn(6, 24),
        windDenoiseEnabled = obj.optBoolean("windDenoiseEnabled", true),
        maxHops = obj.optInt("maxHops", 2).coerceIn(1, 3),
        volumePttEnabled = obj.optBoolean("volumePttEnabled", true),
        shareLocation = obj.optBoolean("shareLocation", true),
        meshtasticTextOnly = obj.optBoolean("meshtasticTextOnly", true),
        localSenderId = obj.optInt("localSenderId", 0),
      )
    }.getOrNull()
  }

  fun saveConfig(cfg: PersistedConfig) {
    runCatching {
      rootDir.mkdirs()
      val roomsArr = JSONArray()
      for (r in cfg.rooms) {
        roomsArr.put(JSONObject().put("id", r.id).put("name", r.name))
      }
      val obj = JSONObject()
        .put("callsign", cfg.callsign)
        .put("groupPassphrase", cfg.groupPassphrase)
        .put("rooms", roomsArr)
        .put("activeRoomIndex", cfg.activeRoomIndex)
        .put("radioProfile", cfg.radioProfile.name)
        .put("opusBitrateKbps", cfg.opusBitrateKbps)
        .put("windDenoiseEnabled", cfg.windDenoiseEnabled)
        .put("maxHops", cfg.maxHops)
        .put("volumePttEnabled", cfg.volumePttEnabled)
        .put("shareLocation", cfg.shareLocation)
        .put("meshtasticTextOnly", cfg.meshtasticTextOnly)
        .put("localSenderId", cfg.localSenderId)
      configFile.writeText(obj.toString())
    }
  }

  fun loadFeed(maxItems: Int = 40): List<VoiceFeedItem> {
    if (!feedIndexFile.exists()) return emptyList()
    return runCatching {
      val arr = JSONArray(feedIndexFile.readText())
      val out = mutableListOf<VoiceFeedItem>()
      for (i in 0 until minOf(arr.length(), maxItems)) {
        val o = arr.getJSONObject(i)
        val id = o.getString("id")
        val pcmFile = File(feedDir, "${sanitizeFileName(id)}.pcm")
        val pcm = if (pcmFile.exists()) readPcm(pcmFile) else ShortArray(0)
        val status = runCatching { ClipDeliveryStatus.valueOf(o.getString("deliveryStatus")) }
          .getOrDefault(ClipDeliveryStatus.LIVE_CLEAN)
        out += VoiceFeedItem(
          id = id,
          clipId = o.getInt("clipId"),
          roomId = o.getInt("roomId"),
          senderId = o.getInt("senderId"),
          senderCallsign = o.getString("senderCallsign"),
          chimeName = o.optString("chimeName", "C-E"),
          transcript = o.optString("transcript", "").ifBlank { null },
          isOutgoing = o.getBoolean("isOutgoing"),
          deliveryStatus = status,
          repairedFrames = o.optInt("repairedFrames", 0),
          totalFrames = o.optInt("totalFrames", 0),
          durationMs = o.optInt("durationMs", 0),
          rssiDbm = if (o.has("rssiDbm") && !o.isNull("rssiDbm")) o.getInt("rssiDbm") else null,
          hopCount = o.optInt("hopCount", 0),
          liveLossPct = o.optInt("liveLossPct", 0),
          timestampMs = o.getLong("timestampMs"),
          pcmAudio = pcm,
        )
      }
      out
    }.getOrDefault(emptyList())
  }

  fun saveFeed(items: List<VoiceFeedItem>) {
    runCatching {
      feedDir.mkdirs()
      val keepFiles = HashSet<String>()
      val arr = JSONArray()
      for (item in items.take(40)) {
        val fname = "${sanitizeFileName(item.id)}.pcm"
        keepFiles += fname
        val pcmFile = File(feedDir, fname)
        if (item.pcmAudio.isNotEmpty() && (!pcmFile.exists() || pcmFile.length().toInt() != item.pcmAudio.size * 2)) {
          writePcm(pcmFile, item.pcmAudio)
        }
        val o = JSONObject()
          .put("id", item.id)
          .put("clipId", item.clipId)
          .put("roomId", item.roomId)
          .put("senderId", item.senderId)
          .put("senderCallsign", item.senderCallsign)
          .put("chimeName", item.chimeName)
          .put("transcript", item.transcript ?: "")
          .put("isOutgoing", item.isOutgoing)
          .put("deliveryStatus", item.deliveryStatus.name)
          .put("repairedFrames", item.repairedFrames)
          .put("totalFrames", item.totalFrames)
          .put("durationMs", item.durationMs)
          .put("hopCount", item.hopCount)
          .put("liveLossPct", item.liveLossPct)
          .put("timestampMs", item.timestampMs)
        if (item.rssiDbm != null) o.put("rssiDbm", item.rssiDbm)
        arr.put(o)
      }
      feedIndexFile.writeText(arr.toString())
      // Prune orphaned PCM files
      feedDir.listFiles()?.forEach { f ->
        if (f.name.endsWith(".pcm") && f.name !in keepFiles) {
          f.delete()
        }
      }
    }
  }

  fun clearFeed() {
    runCatching {
      feedDir.listFiles()?.forEach { it.delete() }
    }
  }

  fun loadMapCache(
    nowMs: Long = System.currentTimeMillis(),
    maxAgeMs: Long = 24L * 60L * 60L * 1000L,
  ): PersistedMapCache {
    if (!mapCacheFile.exists()) return PersistedMapCache()
    return runCatching {
      val root = JSONObject(mapCacheFile.readText())
      val cutoff = nowMs - maxAgeMs

      val peers = mutableListOf<PeerRider>()
      val peersArr = root.optJSONArray("peers")
      if (peersArr != null) {
        for (i in 0 until minOf(peersArr.length(), 24)) {
          val o = peersArr.getJSONObject(i)
          val lastSeen = o.optLong("lastSeenMs", 0L)
          if (lastSeen < cutoff) continue
          peers += PeerRider(
            senderId = o.getInt("senderId"),
            callsign = o.getString("callsign"),
            chimeName = o.optString("chimeName", "C-E"),
            rssiDbm = o.optInt("rssiDbm", -90),
            lastSeenMs = lastSeen,
            lat = if (o.has("lat") && !o.isNull("lat")) o.getDouble("lat") else null,
            lon = if (o.has("lon") && !o.isNull("lon")) o.getDouble("lon") else null,
            altM = if (o.has("altM") && !o.isNull("altM")) o.getInt("altM") else null,
            gpsUpdatedAtMs = if (o.has("gpsUpdatedAtMs") && !o.isNull("gpsUpdatedAtMs")) {
              o.getLong("gpsUpdatedAtMs")
            } else {
              null
            },
          )
        }
      }

      val pins = mutableListOf<CrewPin>()
      val pinsArr = root.optJSONArray("pins")
      if (pinsArr != null) {
        for (i in 0 until minOf(pinsArr.length(), 12)) {
          val o = pinsArr.getJSONObject(i)
          val ts = o.optLong("timestampMs", 0L)
          if (ts < cutoff) continue
          pins += CrewPin(
            id = o.getString("id"),
            senderId = o.getInt("senderId"),
            senderCallsign = o.getString("senderCallsign"),
            label = o.getString("label"),
            lat = o.getDouble("lat"),
            lon = o.getDouble("lon"),
            altM = o.optInt("altM", 0),
            timestampMs = ts,
          )
        }
      }

      PersistedMapCache(peers = peers, pins = pins)
    }.getOrDefault(PersistedMapCache())
  }

  fun saveMapCache(peers: List<PeerRider>, pins: List<CrewPin>) {
    runCatching {
      rootDir.mkdirs()
      val peersArr = JSONArray()
      for (p in peers.take(24)) {
        val o = JSONObject()
          .put("senderId", p.senderId)
          .put("callsign", p.callsign)
          .put("chimeName", p.chimeName)
          .put("rssiDbm", p.rssiDbm)
          .put("lastSeenMs", p.lastSeenMs)
        if (p.lat != null && p.lon != null) {
          o.put("lat", p.lat).put("lon", p.lon)
        }
        if (p.altM != null) o.put("altM", p.altM)
        if (p.gpsUpdatedAtMs != null) o.put("gpsUpdatedAtMs", p.gpsUpdatedAtMs)
        peersArr.put(o)
      }

      val pinsArr = JSONArray()
      for (pin in pins.take(12)) {
        pinsArr.put(
          JSONObject()
            .put("id", pin.id)
            .put("senderId", pin.senderId)
            .put("senderCallsign", pin.senderCallsign)
            .put("label", pin.label)
            .put("lat", pin.lat)
            .put("lon", pin.lon)
            .put("altM", pin.altM)
            .put("timestampMs", pin.timestampMs),
        )
      }

      val root = JSONObject()
        .put("peers", peersArr)
        .put("pins", pinsArr)
      mapCacheFile.writeText(root.toString())
    }
  }

  private fun sanitizeFileName(raw: String): String =
    raw.replace(Regex("[^a-zA-Z0-9_-]"), "_")

  private fun writePcm(file: File, pcm: ShortArray) {
    val buf = ByteBuffer.allocate(pcm.size * 2).order(ByteOrder.LITTLE_ENDIAN)
    for (s in pcm) buf.putShort(s)
    file.writeBytes(buf.array())
  }

  private fun readPcm(file: File): ShortArray {
    val bytes = file.readBytes()
    val count = bytes.size / 2
    val out = ShortArray(count)
    val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    for (i in 0 until count) out[i] = buf.short
    return out
  }
}
