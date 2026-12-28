package net.boundcorp.yodel.radio.protocol

import java.nio.ByteBuffer
import java.nio.ByteOrder

enum class PacketType(val code: Int) {
  CLIP_FRAME(1),
  CLIP_END(2),
  CLIP_NACK(3),
  BEACON(4),
  CLIP_TRANSCRIPT(5),
  LOCATION_PIN(6);

  companion object {
    fun fromCode(code: Int): PacketType? = entries.firstOrNull { it.code == code }
  }
}

enum class CodecId(val code: Int, val displayName: String) {
  IMA_ADPCM_8K(1, "ADPCM 8k"),
  OPUS_8K(2, "Opus 8k"),
  CODEC2_3200(3, "Codec2 3200"),
  CODEC2_1200(4, "Codec2 1200"),
  OPUS_6K(5, "Opus 6k");

  companion object {
    fun fromCode(code: Int): CodecId? = entries.firstOrNull { it.code == code }
  }
}

/**
 * Unencrypted 12-byte routing header (authenticated as AAD in AES-GCM).
 * Relays can inspect roomId / hopTtl and increment hopCount without holding crew keys.
 */
data class YodelHeader(
  val version: Int = PROTOCOL_VERSION,
  val type: PacketType,
  val roomId: Int,
  val senderId: Int,
  val clipId: Int,
  val hopCount: Int = 0,
  val maxHops: Int = 1,
  val nonceSalt: Int,
) {
  fun toBytes(): ByteArray {
    val buf = ByteBuffer.allocate(HEADER_SIZE).order(ByteOrder.BIG_ENDIAN)
    buf.put((((version and 0x0F) shl 4) or (type.code and 0x0F)).toByte())
    buf.putShort((roomId and 0xFFFF).toShort())
    buf.putShort((senderId and 0xFFFF).toShort())
    buf.putShort((clipId and 0xFFFF).toShort())
    buf.put((((hopCount and 0x0F) shl 4) or (maxHops and 0x0F)).toByte())
    buf.putInt(nonceSalt)
    return buf.array()
  }

  companion object {
    const val PROTOCOL_VERSION = 2
    const val HEADER_SIZE = 12

    fun fromBytes(bytes: ByteArray): YodelHeader? {
      if (bytes.size < HEADER_SIZE) return null
      val buf = ByteBuffer.wrap(bytes, 0, HEADER_SIZE).order(ByteOrder.BIG_ENDIAN)
      val verType = buf.get().toInt() and 0xFF
      val version = (verType ushr 4) and 0x0F
      if (version != PROTOCOL_VERSION) return null
      val type = PacketType.fromCode(verType and 0x0F) ?: return null
      val roomId = buf.short.toInt() and 0xFFFF
      val senderId = buf.short.toInt() and 0xFFFF
      val clipId = buf.short.toInt() and 0xFFFF
      val hopByte = buf.get().toInt() and 0xFF
      val hopCount = (hopByte ushr 4) and 0x0F
      val maxHops = hopByte and 0x0F
      val nonceSalt = buf.int
      return YodelHeader(
        version = version,
        type = type,
        roomId = roomId,
        senderId = senderId,
        clipId = clipId,
        hopCount = hopCount,
        maxHops = maxHops,
        nonceSalt = nonceSalt,
      )
    }
  }
}

sealed interface YodelPayload {
  val packetType: PacketType

  /**
   * Unified live + archival audio frame.
   * Receivers play live frames immediately AND cache them by (clipId, frameIndex).
   * When `isRepair = true`, receivers silently patch missing frames without glitching live audio.
   */
  data class ClipFrame(
    val codec: CodecId,
    val frameIndex: Int,
    val isRepair: Boolean,
    val frameData: ByteArray,
  ) : YodelPayload {
    override val packetType = PacketType.CLIP_FRAME

    override fun equals(other: Any?): Boolean =
      other is ClipFrame &&
        codec == other.codec &&
        frameIndex == other.frameIndex &&
        isRepair == other.isRepair &&
        frameData.contentEquals(other.frameData)

    override fun hashCode(): Int {
      var res = codec.hashCode()
      res = 31 * res + frameIndex
      res = 31 * res + isRepair.hashCode()
      res = 31 * res + frameData.contentHashCode()
      return res
    }
  }

  /**
   * Sent when PTT ends so receivers can verify 0 until totalFrames and NACK any missing frames.
   */
  data class ClipEnd(
    val codec: CodecId,
    val totalFrames: Int,
    val durationMs: Int,
  ) : YodelPayload {
    override val packetType = PacketType.CLIP_END
  }

  /**
   * Selective-repeat NACK requesting up to 32 missing frames starting at baseFrameIndex.
   * Any peer (original sender or nearby/summit relay) caching the clip can fulfill it!
   */
  data class ClipNack(
    val targetSenderId: Int,
    val baseFrameIndex: Int,
    val missingBitmask: Int,
  ) : YodelPayload {
    override val packetType = PacketType.CLIP_NACK
  }

  data class Beacon(
    val batteryPct: Int,
    val callsign: String,
    val latE7: Int? = null,
    val lonE7: Int? = null,
    val altM: Int? = null,
  ) : YodelPayload {
    override val packetType = PacketType.BEACON
  }

  /**
   * Compact on-device TX transcript piggybacked onto a clipId (<=160 UTF-8 bytes)
   * for Pebble wrist captions, searchable Voice Feed, and low-SNR safety fallback.
   */
  data class ClipTranscript(
    val text: String,
  ) : YodelPayload {
    override val packetType = PacketType.CLIP_TRANSCRIPT
  }

  /**
   * Encrypted crew rally/meeting-point pin broadcast over LoRa (transmitted 2x for RF resilience).
   * Coordinates use 1e7 fixed-point microdegrees (~1.1 cm resolution) + int16 altitude in meters.
   */
  data class LocationPin(
    val latE7: Int,
    val lonE7: Int,
    val altM: Int,
    val label: String,
  ) : YodelPayload {
    override val packetType = PacketType.LOCATION_PIN
  }
}

data class YodelPacket(
  val header: YodelHeader,
  val payload: YodelPayload,
)

object YodelWireCodec {
  const val MAX_LORA_PACKET_BYTES = 220

  fun encodePayload(payload: YodelPayload): ByteArray = when (payload) {
    is YodelPayload.ClipFrame -> {
      val buf = ByteBuffer.allocate(4 + payload.frameData.size).order(ByteOrder.BIG_ENDIAN)
      buf.put(payload.codec.code.toByte())
      buf.putShort((payload.frameIndex and 0xFFFF).toShort())
      buf.put((if (payload.isRepair) 1 else 0).toByte())
      buf.put(payload.frameData)
      buf.array()
    }

    is YodelPayload.ClipEnd -> {
      ByteBuffer.allocate(5)
        .order(ByteOrder.BIG_ENDIAN)
        .put(payload.codec.code.toByte())
        .putShort((payload.totalFrames and 0xFFFF).toShort())
        .putShort((payload.durationMs and 0xFFFF).toShort())
        .array()
    }

    is YodelPayload.ClipNack -> {
      ByteBuffer.allocate(8)
        .order(ByteOrder.BIG_ENDIAN)
        .putShort((payload.targetSenderId and 0xFFFF).toShort())
        .putShort((payload.baseFrameIndex and 0xFFFF).toShort())
        .putInt(payload.missingBitmask)
        .array()
    }

    is YodelPayload.Beacon -> {
      val nameBytes = payload.callsign.trim().encodeToByteArray().take(16).toByteArray()
      val hasGps = payload.latE7 != null && payload.lonE7 != null
      val buf = ByteBuffer.allocate(2 + nameBytes.size + if (hasGps) 11 else 0).order(ByteOrder.BIG_ENDIAN)
      buf.put((payload.batteryPct.coerceIn(0, 100)).toByte())
      buf.put(nameBytes.size.toByte())
      buf.put(nameBytes)
      if (hasGps) {
        buf.put(0x01.toByte()) // flags: bit0 = hasGps
        buf.putInt(payload.latE7!!)
        buf.putInt(payload.lonE7!!)
        buf.putShort((payload.altM ?: 0).coerceIn(-32000, 32000).toShort())
      }
      buf.array()
    }

    is YodelPayload.ClipTranscript -> {
      val textBytes = payload.text.trim().encodeToByteArray().take(160).toByteArray()
      val buf = ByteBuffer.allocate(1 + textBytes.size)
      buf.put((textBytes.size and 0xFF).toByte())
      buf.put(textBytes)
      buf.array()
    }

    is YodelPayload.LocationPin -> {
      val labelBytes = payload.label.trim().encodeToByteArray().take(32).toByteArray()
      val buf = ByteBuffer.allocate(11 + labelBytes.size).order(ByteOrder.BIG_ENDIAN)
      buf.putInt(payload.latE7)
      buf.putInt(payload.lonE7)
      buf.putShort(payload.altM.coerceIn(-32000, 32000).toShort())
      buf.put((labelBytes.size and 0xFF).toByte())
      buf.put(labelBytes)
      buf.array()
    }
  }

  fun decodePayload(type: PacketType, bytes: ByteArray): YodelPayload? {
    val buf = ByteBuffer.wrap(bytes).order(ByteOrder.BIG_ENDIAN)
    return when (type) {
      PacketType.CLIP_FRAME -> {
        if (bytes.size < 4) return null
        val codec = CodecId.fromCode(buf.get().toInt() and 0xFF) ?: return null
        val frameIndex = buf.short.toInt() and 0xFFFF
        val flags = buf.get().toInt() and 0xFF
        val data = ByteArray(buf.remaining()).also { buf.get(it) }
        YodelPayload.ClipFrame(
          codec = codec,
          frameIndex = frameIndex,
          isRepair = (flags and 0x01) != 0,
          frameData = data,
        )
      }

      PacketType.CLIP_END -> {
        if (bytes.size < 5) return null
        val codec = CodecId.fromCode(buf.get().toInt() and 0xFF) ?: return null
        val totalFrames = buf.short.toInt() and 0xFFFF
        val durationMs = buf.short.toInt() and 0xFFFF
        YodelPayload.ClipEnd(codec, totalFrames, durationMs)
      }

      PacketType.CLIP_NACK -> {
        if (bytes.size < 8) return null
        val targetSenderId = buf.short.toInt() and 0xFFFF
        val baseFrameIndex = buf.short.toInt() and 0xFFFF
        val missingBitmask = buf.int
        YodelPayload.ClipNack(targetSenderId, baseFrameIndex, missingBitmask)
      }

      PacketType.BEACON -> {
        if (bytes.size < 2) return null
        val battery = buf.get().toInt() and 0xFF
        val len = (buf.get().toInt() and 0xFF).coerceAtMost(buf.remaining())
        val nameBytes = ByteArray(len).also { buf.get(it) }
        var latE7: Int? = null
        var lonE7: Int? = null
        var altM: Int? = null
        if (buf.remaining() >= 11) {
          val flags = buf.get().toInt() and 0xFF
          if ((flags and 0x01) != 0) {
            latE7 = buf.int
            lonE7 = buf.int
            altM = buf.short.toInt()
          }
        }
        YodelPayload.Beacon(battery, nameBytes.decodeToString(), latE7, lonE7, altM)
      }

      PacketType.CLIP_TRANSCRIPT -> {
        if (bytes.isEmpty()) return null
        val len = (buf.get().toInt() and 0xFF).coerceAtMost(buf.remaining())
        val textBytes = ByteArray(len).also { buf.get(it) }
        YodelPayload.ClipTranscript(textBytes.decodeToString())
      }

      PacketType.LOCATION_PIN -> {
        if (bytes.size < 11) return null
        val latE7 = buf.int
        val lonE7 = buf.int
        val altM = buf.short.toInt()
        val len = (buf.get().toInt() and 0xFF).coerceAtMost(buf.remaining())
        val labelBytes = ByteArray(len).also { buf.get(it) }
        YodelPayload.LocationPin(
          latE7 = latE7,
          lonE7 = lonE7,
          altM = altM,
          label = labelBytes.decodeToString().ifBlank { "Rally Pin" },
        )
      }
    }
  }
}
