package net.boundcorp.yodel.radio.audio

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

object NativeRnnoise {
  val isLoaded: Boolean = try {
    System.loadLibrary("yodel_rnnoise")
    true
  } catch (_: UnsatisfiedLinkError) {
    false
  }

  external fun nativeCreate(hpfCutoffHz: Double): Long
  external fun nativeSetModes(handle: Long, enableHpf: Boolean, enableRnnoise: Boolean)
  external fun nativeProcessInPlace(handle: Long, pcm48k: ShortArray): FloatArray
  external fun nativeDestroy(handle: Long)
}

data class DenoiseResult(
  val vadProbability: Float,
  val reductionDb: Float,
)

/**
 * Pure-Kotlin 2nd-order Butterworth HPF matching `yodel_hpf.h` (used as fallback when JNI
 * `libyodel_rnnoise.so` is unavailable, e.g. on JVM unit tests).
 */
internal class KotlinBiquadHpf(
  sampleRateHz: Double = 48_000.0,
  cutoffHz: Double = 120.0,
) {
  private val b0: Double
  private val b1: Double
  private val b2: Double
  private val a1: Double
  private val a2: Double
  private var x1 = 0.0
  private var x2 = 0.0
  private var y1 = 0.0
  private var y2 = 0.0

  init {
    val w0 = 2.0 * PI * cutoffHz / sampleRateHz
    val cosW0 = cos(w0)
    val sinW0 = sin(w0)
    val q = 0.7071067811865476
    val alpha = sinW0 / (2.0 * q)
    val a0 = 1.0 + alpha
    b0 = ((1.0 + cosW0) * 0.5) / a0
    b1 = -(1.0 + cosW0) / a0
    b2 = b0
    a1 = (-2.0 * cosW0) / a0
    a2 = (1.0 - alpha) / a0
  }

  fun processSample(x: Double): Double {
    val y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
}

/**
 * 120 Hz Butterworth HPF + Xiph RNNoise wind/weather denoiser running at 48 kHz (10 ms subframes).
 * Runs directly on TX PCM before libopus encodes so wind roar never wastes LoRa bitrate.
 */
class WindDenoiser(
  hpfCutoffHz: Double = 120.0,
  sampleRateHz: Double = 48_000.0,
) {
  private var handle: Long = if (NativeRnnoise.isLoaded) {
    NativeRnnoise.nativeCreate(hpfCutoffHz)
  } else {
    0L
  }

  private val fallbackHpf = KotlinBiquadHpf(sampleRateHz = sampleRateHz, cutoffHz = hpfCutoffHz)

  @Volatile
  var enabled: Boolean = true
    private set

  val isNativeAvailable: Boolean
    get() = handle != 0L

  val label: String
    get() = when {
      !enabled -> "Wind Denoise OFF"
      isNativeAvailable -> "HPF 120Hz + RNNoise"
      else -> "HPF 120Hz (JVM)"
    }

  @Synchronized
  fun setEnabled(enable: Boolean) {
    enabled = enable
    if (handle != 0L) {
      NativeRnnoise.nativeSetModes(handle, enableHpf = enable, enableRnnoise = enable)
    }
  }

  @Synchronized
  fun processInPlace(pcm48k: ShortArray): DenoiseResult {
    if (!enabled || pcm48k.size < 480) {
      return DenoiseResult(vadProbability = 1.0f, reductionDb = 0f)
    }
    if (handle != 0L) {
      val metrics = NativeRnnoise.nativeProcessInPlace(handle, pcm48k)
      return DenoiseResult(
        vadProbability = metrics.getOrElse(0) { 1f },
        reductionDb = metrics.getOrElse(1) { 0f },
      )
    }

    // Pure-Kotlin Butterworth HPF fallback (matches yodel_hpf.h)
    var sumSqIn = 0.0
    var sumSqOut = 0.0
    for (i in pcm48k.indices) {
      val raw = pcm48k[i].toDouble()
      sumSqIn += raw * raw
      val out = fallbackHpf.processSample(raw).coerceIn(-32768.0, 32767.0)
      pcm48k[i] = out.roundToInt().toShort()
      sumSqOut += out * out
    }
    val rmsIn = sqrt(sumSqIn / pcm48k.size)
    val rmsOut = sqrt(sumSqOut / pcm48k.size)
    val reductionDb = if (rmsIn > 1.0 && rmsOut > 0.1 && rmsIn > rmsOut) {
      (20.0 * log10(rmsIn / rmsOut)).toFloat()
    } else {
      0f
    }
    return DenoiseResult(
      vadProbability = if (rmsOut > 300.0) 0.9f else 0.1f,
      reductionDb = min(45f, max(0f, reductionDb)),
    )
  }

  @Synchronized
  fun release() {
    if (handle != 0L) {
      NativeRnnoise.nativeDestroy(handle)
      handle = 0L
    }
  }
}
