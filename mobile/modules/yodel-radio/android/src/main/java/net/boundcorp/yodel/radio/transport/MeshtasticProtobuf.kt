package net.boundcorp.yodel.radio.transport

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.random.Random

data class MeshtasticRxPacket(
  val yodelBytes: ByteArray,
  val fromNodeId: Long,
  val channelIndex: Int,
  val rssiDbm: Int,
  val snrDb: Float,
)

/**
 * Zero-dependency Protobuf3 wire codec for stock Meshtastic BLE GATT (`ToRadio` / `FromRadio` /
 * `MeshPacket` / `Data`), encapsulating Yodel Protocol v2 frames inside `PortNum.PRIVATE_APP (256)`
 * with a 2-byte `"YD"` magic prefix so Yodel rides cleanly over public Meshtastic repeaters
 * without colliding with other `PRIVATE_APP` traffic.
 */
object MeshtasticProtobuf {
  const val PORTNUM_PRIVATE_APP = 256
  const val BROADCAST_NODE_ID = 0xFFFFFFFFL
  private val YODEL_MAGIC = byteArrayOf(0x59, 0x44) // "YD"

  /**
   * Builds a `ToRadio { want_config_id = nonce }` handshake packet so stock Meshtastic nodes
   * start emitting queued `FromRadio` mesh packets over BLE.
   */
  fun encodeWantConfig(nonce: Int = Random.nextInt(1, 0x7FFFFFFF)): ByteArray {
    val out = ByteArrayOutputStream()
    writeTag(out, fieldNumber = 3, wireType = 0) // want_config_id (uint32)
    writeVarint(out, nonce.toLong() and 0xFFFFFFFFL)
    return out.toByteArray()
  }

  /**
   * Wraps a raw sealed Yodel v2 packet inside `ToRadio { packet = MeshPacket { decoded = Data } }`.
   */
  fun encodeToRadio(
    yodelBytes: ByteArray,
    channelIndex: Int = 0,
    hopLimit: Int = 3,
    packetId: Int = Random.nextInt(1, 0x7FFFFFFF),
  ): ByteArray {
    val meshPacket = encodeMeshPacket(
      yodelBytes = yodelBytes,
      channelIndex = channelIndex,
      hopLimit = hopLimit,
      packetId = packetId,
    )
    val toRadio = ByteArrayOutputStream()
    writeTag(toRadio, fieldNumber = 1, wireType = 2) // ToRadio.packet
    writeBytesField(toRadio, meshPacket)
    return toRadio.toByteArray()
  }

  internal fun encodeMeshPacket(
    yodelBytes: ByteArray,
    channelIndex: Int = 0,
    hopLimit: Int = 3,
    packetId: Int = Random.nextInt(1, 0x7FFFFFFF),
    fromNodeId: Long = 0L,
    rssiDbm: Int = 0,
    snrDb: Float = 0f,
  ): ByteArray {
    // 1. Data message: field 1 = portnum (256), field 2 = "YD" + yodelBytes
    val prefixed = ByteArray(YODEL_MAGIC.size + yodelBytes.size)
    YODEL_MAGIC.copyInto(prefixed, 0)
    yodelBytes.copyInto(prefixed, YODEL_MAGIC.size)

    val dataMsg = ByteArrayOutputStream()
    writeTag(dataMsg, fieldNumber = 1, wireType = 0) // Data.portnum
    writeVarint(dataMsg, PORTNUM_PRIVATE_APP.toLong())
    writeTag(dataMsg, fieldNumber = 2, wireType = 2) // Data.payload
    writeBytesField(dataMsg, prefixed)

    // 2. MeshPacket message
    val pkt = ByteArrayOutputStream()
    if (fromNodeId != 0L) {
      writeTag(pkt, fieldNumber = 1, wireType = 5) // MeshPacket.from (fixed32)
      writeFixed32(pkt, fromNodeId.toInt())
    }
    writeTag(pkt, fieldNumber = 2, wireType = 5) // MeshPacket.to (fixed32 broadcast)
    writeFixed32(pkt, BROADCAST_NODE_ID.toInt())
    if (channelIndex > 0) {
      writeTag(pkt, fieldNumber = 3, wireType = 0) // MeshPacket.channel
      writeVarint(pkt, channelIndex.toLong())
    }
    writeTag(pkt, fieldNumber = 4, wireType = 2) // MeshPacket.decoded (Data)
    writeBytesField(pkt, dataMsg.toByteArray())
    writeTag(pkt, fieldNumber = 6, wireType = 5) // MeshPacket.id (fixed32)
    writeFixed32(pkt, packetId)
    if (snrDb != 0f) {
      writeTag(pkt, fieldNumber = 8, wireType = 5) // MeshPacket.rx_snr (float)
      writeFixed32(pkt, java.lang.Float.floatToRawIntBits(snrDb))
    }
    writeTag(pkt, fieldNumber = 9, wireType = 0) // MeshPacket.hop_limit
    writeVarint(pkt, hopLimit.coerceIn(0, 7).toLong())
    if (rssiDbm != 0) {
      writeTag(pkt, fieldNumber = 12, wireType = 0) // MeshPacket.rx_rssi (int32)
      writeVarint(pkt, rssiDbm.toLong())
    }
    return pkt.toByteArray()
  }

  /**
   * Helper for tests / simulators: wraps a `MeshPacket` inside `FromRadio { packet = ... }`.
   */
  fun encodeFromRadioPacket(meshPacketBytes: ByteArray): ByteArray {
    val out = ByteArrayOutputStream()
    writeTag(out, fieldNumber = 2, wireType = 2) // FromRadio.packet
    writeBytesField(out, meshPacketBytes)
    return out.toByteArray()
  }

  /**
   * Parses a `FromRadio` BLE read response and returns a [MeshtasticRxPacket] if and only if
   * it carries a `MeshPacket` with `portnum == PRIVATE_APP (256)` and `"YD"` magic prefix.
   */
  fun decodeFromRadio(bytes: ByteArray): MeshtasticRxPacket? {
    if (bytes.isEmpty()) return null
    val reader = ProtoReader(bytes)
    while (reader.hasRemaining()) {
      val tag = reader.readVarint() ?: return null
      val field = (tag ushr 3).toInt()
      val wire = (tag and 0x07).toInt()
      if (field == 2 && wire == 2) {
        val pktBytes = reader.readLengthDelimited() ?: return null
        return decodeMeshPacket(pktBytes)
      } else {
        if (!reader.skipField(wire)) return null
      }
    }
    return null
  }

  private fun decodeMeshPacket(bytes: ByteArray): MeshtasticRxPacket? {
    val reader = ProtoReader(bytes)
    var fromId = 0L
    var channel = 0
    var rssi = -85
    var snr = 0f
    var decodedData: ByteArray? = null

    while (reader.hasRemaining()) {
      val tag = reader.readVarint() ?: return null
      val field = (tag ushr 3).toInt()
      val wire = (tag and 0x07).toInt()
      when {
        field == 1 && wire == 5 -> fromId = (reader.readFixed32() ?: return null).toLong() and 0xFFFFFFFFL
        field == 3 && wire == 0 -> channel = (reader.readVarint() ?: return null).toInt()
        field == 4 && wire == 2 -> decodedData = reader.readLengthDelimited() ?: return null
        field == 8 && wire == 5 -> snr = java.lang.Float.intBitsToFloat(reader.readFixed32() ?: return null)
        field == 12 && wire == 0 -> rssi = (reader.readVarint() ?: return null).toInt()
        else -> if (!reader.skipField(wire)) return null
      }
    }

    val dataBytes = decodedData ?: return null
    val dReader = ProtoReader(dataBytes)
    var portnum = 0
    var payload: ByteArray? = null
    while (dReader.hasRemaining()) {
      val tag = dReader.readVarint() ?: return null
      val field = (tag ushr 3).toInt()
      val wire = (tag and 0x07).toInt()
      when {
        field == 1 && wire == 0 -> portnum = (dReader.readVarint() ?: return null).toInt()
        field == 2 && wire == 2 -> payload = dReader.readLengthDelimited() ?: return null
        else -> if (!dReader.skipField(wire)) return null
      }
    }

    if (portnum != PORTNUM_PRIVATE_APP) return null
    val raw = payload ?: return null
    if (raw.size <= YODEL_MAGIC.size) return null
    if (raw[0] != YODEL_MAGIC[0] || raw[1] != YODEL_MAGIC[1]) return null

    return MeshtasticRxPacket(
      yodelBytes = raw.copyOfRange(YODEL_MAGIC.size, raw.size),
      fromNodeId = fromId,
      channelIndex = channel,
      rssiDbm = rssi,
      snrDb = snr,
    )
  }

  private fun writeTag(out: ByteArrayOutputStream, fieldNumber: Int, wireType: Int) {
    writeVarint(out, ((fieldNumber shl 3) or (wireType and 0x07)).toLong())
  }

  private fun writeVarint(out: ByteArrayOutputStream, value: Long) {
    var v = value
    while (true) {
      if ((v and 0x7FL.inv()) == 0L) {
        out.write(v.toInt())
        return
      }
      out.write(((v.toInt() and 0x7F) or 0x80))
      v = v ushr 7
    }
  }

  private fun writeFixed32(out: ByteArrayOutputStream, value: Int) {
    val buf = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(value).array()
    out.write(buf)
  }

  private fun writeBytesField(out: ByteArrayOutputStream, bytes: ByteArray) {
    writeVarint(out, bytes.size.toLong())
    out.write(bytes)
  }

  private class ProtoReader(private val data: ByteArray) {
    private var pos = 0

    fun hasRemaining(): Boolean = pos < data.size

    fun readVarint(): Long? {
      var shift = 0
      var result = 0L
      while (pos < data.size && shift < 64) {
        val b = data[pos++].toInt() and 0xFF
        result = result or ((b and 0x7F).toLong() shl shift)
        if ((b and 0x80) == 0) return result
        shift += 7
      }
      return null
    }

    fun readFixed32(): Int? {
      if (pos + 4 > data.size) return null
      val v = ByteBuffer.wrap(data, pos, 4).order(ByteOrder.LITTLE_ENDIAN).int
      pos += 4
      return v
    }

    fun readLengthDelimited(): ByteArray? {
      val len = readVarint()?.toInt() ?: return null
      if (len < 0 || pos + len > data.size) return null
      val slice = data.copyOfRange(pos, pos + len)
      pos += len
      return slice
    }

    fun skipField(wireType: Int): Boolean = when (wireType) {
      0 -> readVarint() != null
      1 -> if (pos + 8 <= data.size) { pos += 8; true } else false
      2 -> readLengthDelimited() != null
      5 -> readFixed32() != null
      else -> false
    }
  }
}
