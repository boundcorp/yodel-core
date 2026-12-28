package net.boundcorp.yodel.radio.audio

import net.boundcorp.yodel.radio.protocol.CodecId
import kotlin.math.abs

/**
 * Pluggable speech codec abstraction.
 *
 * v0.1 ships with pure-Kotlin IMA-ADPCM (zero native toolchain friction so you can test
 * end-to-end audio today). Next milestone drops in JNI bindings for libopus (8 kbps live SF7)
 * and Codec2 (1200 bps deep-bowl SF10) behind this exact interface.
 */
interface VoiceCodec {
  val id: CodecId
  val label: String
  val sampleRateHz: Int
  val frameSamples: Int

  fun setBitrateBps(bitrateBps: Int) {}
  fun encodeFrame(pcm16: ShortArray): ByteArray
  fun decodeFrame(encoded: ByteArray): ShortArray
  fun decodeFec(nextEncoded: ByteArray): ShortArray = ShortArray(0)
  fun decodePlc(): ShortArray = ShortArray(frameSamples)
  fun release() {}

  companion object {
    /**
     * Length-prefixed framing for variable-bitrate codecs (like VBR Opus) inside Async Clips.
     * Format: repeated [2B uint16 BE frameLen][frameBytes].
     */
    fun packFrames(frames: List<ByteArray>): ByteArray {
      val total = frames.sumOf { 2 + it.size }
      val out = ByteArray(total)
      var offset = 0
      for (frame in frames) {
        val len = frame.size.coerceAtMost(0xFFFF)
        out[offset++] = ((len ushr 8) and 0xFF).toByte()
        out[offset++] = (len and 0xFF).toByte()
        frame.copyInto(out, offset, 0, len)
        offset += len
      }
      return out
    }

    fun unpackFrames(packed: ByteArray): List<ByteArray> {
      val result = mutableListOf<ByteArray>()
      var offset = 0
      while (offset + 2 <= packed.size) {
        val len = ((packed[offset].toInt() and 0xFF) shl 8) or (packed[offset + 1].toInt() and 0xFF)
        offset += 2
        if (len <= 0 || offset + len > packed.size) break
        result += packed.copyOfRange(offset, offset + len)
        offset += len
      }
      return result
    }
  }
}

/**
 * Self-contained 4-bit IMA-ADPCM block codec (JVM fallback when native libopus isn't loaded).
 */
class ImaAdpcmCodec(
  override val sampleRateHz: Int = 8_000,
  override val frameSamples: Int = 320, // 40 ms @ 8 kHz
) : VoiceCodec {
  override val id: CodecId = CodecId.IMA_ADPCM_8K
  override val label: String = "IMA-ADPCM 8k (fallback)"

  override fun encodeFrame(pcm16: ShortArray): ByteArray {
    if (pcm16.isEmpty()) return ByteArray(0)
    var predictor = pcm16[0].toInt()
    val initDiff = if (pcm16.size > 1) abs(pcm16[1].toInt() - predictor) else 0
    var stepIndex = STEP_TABLE.indexOfFirst { it >= initDiff }.let { if (it < 0) 88 else it }
    val sampleCount = pcm16.size - 1
    val nibbleBytes = (sampleCount + 1) / 2
    val out = ByteArray(3 + nibbleBytes)
    out[0] = (predictor and 0xFF).toByte()
    out[1] = ((predictor ushr 8) and 0xFF).toByte()
    out[2] = stepIndex.toByte()

    var bytePos = 3
    var highNibble = false
    var packed = 0

    for (i in 1 until pcm16.size) {
      val sample = pcm16[i].toInt()
      var diff = sample - predictor
      var sign = 0
      if (diff < 0) {
        sign = 8
        diff = -diff
      }

      val step = STEP_TABLE[stepIndex]
      var delta = 0
      var vpdiff = step ushr 3

      if (diff >= step) {
        delta = delta or 4
        diff -= step
        vpdiff += step
      }
      if (diff >= (step ushr 1)) {
        delta = delta or 2
        diff -= (step ushr 1)
        vpdiff += (step ushr 1)
      }
      if (diff >= (step ushr 2)) {
        delta = delta or 1
        vpdiff += (step ushr 2)
      }

      predictor = if (sign != 0) predictor - vpdiff else predictor + vpdiff
      predictor = predictor.coerceIn(-32768, 32767)

      val code = delta or sign
      stepIndex = (stepIndex + INDEX_TABLE[code]).coerceIn(0, 88)

      if (!highNibble) {
        packed = code and 0x0F
        highNibble = true
      } else {
        out[bytePos++] = (packed or ((code and 0x0F) shl 4)).toByte()
        highNibble = false
      }
    }
    if (highNibble && bytePos < out.size) {
      out[bytePos] = packed.toByte()
    }
    return out
  }

  override fun decodeFrame(encoded: ByteArray): ShortArray {
    if (encoded.size < 3) return ShortArray(0)
    var predictor = (encoded[0].toInt() and 0xFF) or (encoded[1].toInt() shl 8)
    var stepIndex = (encoded[2].toInt() and 0xFF).coerceIn(0, 88)
    val nibbleCount = (encoded.size - 3) * 2
    val out = ShortArray(1 + nibbleCount)
    out[0] = predictor.toShort()

    var outIdx = 1
    for (i in 3 until encoded.size) {
      val b = encoded[i].toInt() and 0xFF
      for (shift in intArrayOf(0, 4)) {
        val code = (b ushr shift) and 0x0F
        val step = STEP_TABLE[stepIndex]
        var vpdiff = step ushr 3
        if ((code and 4) != 0) vpdiff += step
        if ((code and 2) != 0) vpdiff += (step ushr 1)
        if ((code and 1) != 0) vpdiff += (step ushr 2)

        predictor = if ((code and 8) != 0) predictor - vpdiff else predictor + vpdiff
        predictor = predictor.coerceIn(-32768, 32767)
        stepIndex = (stepIndex + INDEX_TABLE[code]).coerceIn(0, 88)

        if (outIdx < out.size) {
          out[outIdx++] = predictor.toShort()
        }
      }
    }
    return out
  }

  companion object {
    private val INDEX_TABLE = intArrayOf(
      -1, -1, -1, -1, 2, 4, 6, 8,
      -1, -1, -1, -1, 2, 4, 6, 8,
    )

    private val STEP_TABLE = intArrayOf(
      7, 8, 9, 10, 11, 12, 13, 14, 16, 17,
      19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
      50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
      130, 143, 157, 173, 190, 209, 230, 253, 279, 307,
      337, 371, 408, 449, 494, 544, 598, 658, 724, 796,
      876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
      2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358,
      5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
      15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
    )

    fun rmsLevel(pcm: ShortArray): Float {
      if (pcm.isEmpty()) return 0f
      var sum = 0.0
      for (s in pcm) {
        val norm = abs(s.toInt()) / 32768.0
        sum += norm * norm
      }
      return kotlin.math.sqrt(sum / pcm.size).toFloat().coerceIn(0f, 1f)
    }
  }
}
