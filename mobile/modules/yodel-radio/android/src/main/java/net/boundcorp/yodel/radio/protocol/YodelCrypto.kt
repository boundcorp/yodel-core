package net.boundcorp.yodel.radio.protocol

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.GeneralSecurityException
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Authenticated AES-256-GCM framing for Yodel packets.
 *
 * Key derivation: SHA-256("yodel-v1:" || passphrase || ":" || roomId)
 * Nonce (12 bytes): [2B roomId][2B senderId][2B seqOrClipId][1B type][1B 0][4B nonceSalt]
 * AAD: unencrypted 12-byte YodelHeader (prevents header spoofing while allowing blind relay).
 */
class YodelCrypto(
  private val groupPassphrase: String,
) {
  companion object {
    const val TAG_BITS = 96 // 12-byte tag keeps LoRa payloads compact
    const val TAG_BYTES = TAG_BITS / 8
  }

  private fun deriveKey(roomId: Int): SecretKeySpec {
    val digest = MessageDigest.getInstance("SHA-256")
    digest.update("yodel-v1:".encodeToByteArray())
    digest.update(groupPassphrase.encodeToByteArray())
    digest.update(":".encodeToByteArray())
    digest.update(roomId.toString().encodeToByteArray())
    return SecretKeySpec(digest.digest(), "AES")
  }

  private fun buildNonce(header: YodelHeader): ByteArray {
    return ByteBuffer.allocate(12)
      .order(ByteOrder.BIG_ENDIAN)
      .putShort((header.roomId and 0xFFFF).toShort())
      .putShort((header.senderId and 0xFFFF).toShort())
      .putShort((header.clipId and 0xFFFF).toShort())
      .put((header.type.code and 0xFF).toByte())
      .put(0)
      .putInt(header.nonceSalt)
      .array()
  }

  fun seal(packet: YodelPacket): ByteArray {
    val headerBytes = packet.header.toBytes()
    val plaintext = YodelWireCodec.encodePayload(packet.payload)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(
      Cipher.ENCRYPT_MODE,
      deriveKey(packet.header.roomId),
      GCMParameterSpec(TAG_BITS, buildNonce(packet.header)),
    )
    // Mask hopCount out of AAD so 1-hop relays can increment hopCount without breaking GCM auth.
    val aad = headerBytes.copyOf().also { it[7] = (it[7].toInt() and 0x0F).toByte() }
    cipher.updateAAD(aad)
    val ciphertextAndTag = cipher.doFinal(plaintext)

    val out = ByteArray(headerBytes.size + ciphertextAndTag.size)
    headerBytes.copyInto(out, 0)
    ciphertextAndTag.copyInto(out, headerBytes.size)
    return out
  }

  fun open(wireBytes: ByteArray): YodelPacket? {
    if (wireBytes.size < YodelHeader.HEADER_SIZE + TAG_BYTES) return null
    val header = YodelHeader.fromBytes(wireBytes) ?: return null
    val headerBytes = wireBytes.copyOfRange(0, YodelHeader.HEADER_SIZE)
    val ciphertextAndTag = wireBytes.copyOfRange(YodelHeader.HEADER_SIZE, wireBytes.size)
    val aad = headerBytes.copyOf().also { it[7] = (it[7].toInt() and 0x0F).toByte() }

    val plaintext = try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(
        Cipher.DECRYPT_MODE,
        deriveKey(header.roomId),
        GCMParameterSpec(TAG_BITS, buildNonce(header)),
      )
      cipher.updateAAD(aad)
      cipher.doFinal(ciphertextAndTag)
    } catch (_: GeneralSecurityException) {
      return null
    }

    val payload = YodelWireCodec.decodePayload(header.type, plaintext) ?: return null
    return YodelPacket(header = header, payload = payload)
  }
}
