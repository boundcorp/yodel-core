package net.boundcorp.yodel.radio.audio

import net.boundcorp.yodel.radio.protocol.CodecId

/**
 * Low-level JNI bridge into libopus 1.5.2 (`libyodel_opus.so`).
 */
object NativeOpus {
  val isLoaded: Boolean = try {
    System.loadLibrary("yodel_opus")
    true
  } catch (_: UnsatisfiedLinkError) {
    false
  }

  external fun nativeGetVersion(): String
  external fun nativeCreateEncoder(
    sampleRate: Int,
    channels: Int,
    bitrateBps: Int,
    packetLossPerc: Int,
    enableFec: Boolean,
    enableDtx: Boolean,
  ): Long

  external fun nativeSetBitrate(handle: Long, bitrateBps: Int): Int
  external fun nativeEncode(
    handle: Long,
    pcm: ShortArray,
    frameSize: Int,
    maxOutBytes: Int,
  ): ByteArray

  external fun nativeDestroyEncoder(handle: Long)
  external fun nativeCreateDecoder(sampleRate: Int, channels: Int): Long
  external fun nativeDecode(
    handle: Long,
    packet: ByteArray?,
    frameSize: Int,
    decodeFec: Boolean,
  ): ShortArray

  external fun nativeDestroyDecoder(handle: Long)
}

/**
 * Real libopus VoIP speech codec tuned for sub-GHz LoRa PTT & async voice clips:
 * - 16 kHz wideband mono speech (SILK voice mode)
 * - 60 ms frames (960 samples): ~60 bytes/frame @ 8 kbps (SF7 live), ~45 bytes @ 6 kbps (SF10 deep)
 * - In-band FEC + PLC so dropped LoRa packets recover cleanly without clicks or retries
 * - DTX skips silent frames to save LoRa airtime & T1000-E battery
 */
class OpusVoiceCodec(
  bitrateBps: Int = 8_000,
  override val sampleRateHz: Int = 48_000,
  override val frameSamples: Int = 2_880, // 60 ms @ 48 kHz (6 x 480-sample RNNoise frames)
) : VoiceCodec {

  @Volatile
  private var currentBitrateBps: Int = bitrateBps

  override val id: CodecId
    get() = if (currentBitrateBps <= 6_500) CodecId.OPUS_6K else CodecId.OPUS_8K

  override val label: String
    get() = "${versionString()} · ${currentBitrateBps / 1000}k · FEC"

  private var encoderHandle: Long = 0L
  private var decoderHandle: Long = 0L

  init {
    require(NativeOpus.isLoaded) { "libyodel_opus.so not loaded" }
    encoderHandle = NativeOpus.nativeCreateEncoder(
      sampleRate = sampleRateHz,
      channels = 1,
      bitrateBps = bitrateBps,
      packetLossPerc = 15,
      enableFec = true,
      enableDtx = true,
    )
    decoderHandle = NativeOpus.nativeCreateDecoder(
      sampleRate = sampleRateHz,
      channels = 1,
    )
    require(encoderHandle != 0L && decoderHandle != 0L) { "Failed to initialize libopus" }
  }

  @Synchronized
  override fun setBitrateBps(bitrateBps: Int) {
    val clamped = bitrateBps.coerceIn(6_000, 24_000)
    currentBitrateBps = clamped
    if (encoderHandle != 0L) {
      NativeOpus.nativeSetBitrate(encoderHandle, clamped)
    }
  }

  @Synchronized
  override fun encodeFrame(pcm16: ShortArray): ByteArray {
    if (encoderHandle == 0L || pcm16.size != frameSamples) return ByteArray(0)
    return NativeOpus.nativeEncode(encoderHandle, pcm16, frameSamples, 180)
  }

  @Synchronized
  override fun decodeFrame(encoded: ByteArray): ShortArray {
    if (decoderHandle == 0L || encoded.isEmpty()) return ShortArray(0)
    return NativeOpus.nativeDecode(decoderHandle, encoded, frameSamples, decodeFec = false)
  }

  @Synchronized
  override fun decodeFec(nextEncoded: ByteArray): ShortArray {
    if (decoderHandle == 0L || nextEncoded.isEmpty()) return ShortArray(0)
    return NativeOpus.nativeDecode(decoderHandle, nextEncoded, frameSamples, decodeFec = true)
  }

  @Synchronized
  override fun decodePlc(): ShortArray {
    if (decoderHandle == 0L) return ShortArray(0)
    return NativeOpus.nativeDecode(decoderHandle, null, frameSamples, decodeFec = false)
  }

  @Synchronized
  override fun release() {
    if (encoderHandle != 0L) {
      NativeOpus.nativeDestroyEncoder(encoderHandle)
      encoderHandle = 0L
    }
    if (decoderHandle != 0L) {
      NativeOpus.nativeDestroyDecoder(decoderHandle)
      decoderHandle = 0L
    }
  }

  companion object {
    fun createOrFallback(bitrateBps: Int = 8_000): VoiceCodec =
      if (NativeOpus.isLoaded) OpusVoiceCodec(bitrateBps = bitrateBps) else ImaAdpcmCodec()

    fun versionString(): String {
      if (!NativeOpus.isLoaded) return "IMA-ADPCM"
      val raw = NativeOpus.nativeGetVersion()
      return if (raw.contains("unknown", ignoreCase = true)) "libopus 1.5.2" else raw
    }
  }
}
