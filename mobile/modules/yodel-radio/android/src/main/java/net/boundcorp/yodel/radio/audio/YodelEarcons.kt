package net.boundcorp.yodel.radio.audio

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.sin

enum class YodelCue {
  START_TX,
  STOP_TX,
  CANCEL_TX,
  MUTE_ON,
  MUTE_OFF,
  REPAIRED_READY,
  WAKE_DETECTED,
}

/**
 * Synthesizes crisp, musical alpine earcons (warm fundamental + gentle 2nd harmonic + smooth
 * exponential decay) for radio actions, rooms, and unique per-rider chimes so snowboarders
 * know exactly who is talking and what happened without ever pulling out their phone.
 */
object YodelEarcons {

  // 12 distinct two-note alpine bell motifs (C-major / G-major pentatonic intervals)
  private val RIDER_MOTIFS: Array<Pair<Double, Double>> = arrayOf(
    523.25 to 659.25,  // C5 -> E5
    587.33 to 783.99,  // D5 -> G5
    659.25 to 880.00,  // E5 -> A5
    783.99 to 1046.50, // G5 -> C6
    880.00 to 1174.66, // A5 -> D6
    659.25 to 523.25,  // E5 -> C5
    783.99 to 587.33,  // G5 -> D5
    880.00 to 659.25,  // A5 -> E5
    1046.50 to 783.99, // C6 -> G5
    523.25 to 783.99,  // C5 -> G5
    587.33 to 880.00,  // D5 -> A5
    698.46 to 1046.50, // F5 -> C6
  )

  fun synthesizeActionCue(cue: YodelCue, sampleRateHz: Int): ShortArray = when (cue) {
    YodelCue.START_TX -> sequence(sampleRateHz, listOf(587.33 to 45, 880.00 to 55), amplitude = 7500.0)
    YodelCue.STOP_TX -> sequence(sampleRateHz, listOf(783.99 to 45, 523.25 to 60), amplitude = 7000.0)
    YodelCue.CANCEL_TX -> sequence(sampleRateHz, listOf(330.00 to 55, 246.94 to 80), amplitude = 7500.0)
    YodelCue.MUTE_ON -> sequence(sampleRateHz, listOf(659.25 to 50, 440.00 to 50, 329.63 to 75), amplitude = 6800.0)
    YodelCue.MUTE_OFF -> sequence(sampleRateHz, listOf(440.00 to 45, 554.37 to 45, 659.25 to 70), amplitude = 7200.0)
    YodelCue.REPAIRED_READY -> sequence(sampleRateHz, listOf(783.99 to 40, 1046.50 to 40, 1318.51 to 65), amplitude = 6500.0)
    YodelCue.WAKE_DETECTED -> sequence(sampleRateHz, listOf(880.00 to 35, 1174.66 to 55), amplitude = 7500.0)
  }

  /** Distinct 2-note chime per TeamSpeak room so switching channels blind feels obvious. */
  fun synthesizeRoomCue(roomId: Int, sampleRateHz: Int): ShortArray {
    val notes = when (roomId) {
      101 -> listOf(523.25 to 45, 659.25 to 55)   // #CHAIR4
      102 -> listOf(587.33 to 45, 880.00 to 55)   // #TREES
      103 -> listOf(440.00 to 45, 659.25 to 55)   // #BASE
      104 -> listOf(392.00 to 50, 783.99 to 70)   // #BACKCOUNTRY
      else -> listOf(523.25 to 45, 783.99 to 55)
    }
    return sequence(sampleRateHz, notes, amplitude = 6800.0)
  }

  /** Deterministic signature chime per rider (based on senderId / callsign). */
  fun synthesizeRiderChime(riderKey: Int, sampleRateHz: Int): ShortArray {
    val idx = abs(riderKey) % RIDER_MOTIFS.size
    val (f1, f2) = RIDER_MOTIFS[idx]
    return sequence(sampleRateHz, listOf(f1 to 55, f2 to 80), amplitude = 7200.0)
  }

  fun riderChimeName(riderKey: Int): String {
    val names = arrayOf(
      "C-E", "D-G", "E-A", "G-C", "A-D", "E-C",
      "G-D", "A-E", "C-G", "C-G↑", "D-A", "F-C",
    )
    return names[abs(riderKey) % names.size]
  }

  private fun sequence(
    sampleRateHz: Int,
    notes: List<Pair<Double, Int>>,
    amplitude: Double,
  ): ShortArray {
    val gapSamples = (sampleRateHz * 14) / 1000
    val chunks = notes.map { (freq, durMs) -> bellTone(freq, durMs, sampleRateHz, amplitude) }
    val total = chunks.sumOf { it.size } + gapSamples * (chunks.size - 1).coerceAtLeast(0)
    val out = ShortArray(total)
    var pos = 0
    for ((i, c) in chunks.withIndex()) {
      c.copyInto(out, pos)
      pos += c.size
      if (i < chunks.lastIndex) pos += gapSamples
    }
    return out
  }

  private fun bellTone(
    freqHz: Double,
    durationMs: Int,
    sampleRateHz: Int,
    amplitude: Double,
  ): ShortArray {
    val samples = (sampleRateHz * durationMs) / 1000
    val out = ShortArray(samples)
    var p1 = 0.0
    var p2 = 0.0
    val attack = (samples * 0.12).coerceAtLeast(1.0)
    for (i in 0 until samples) {
      val env = if (i < attack) {
        i / attack
      } else {
        exp(-3.2 * (i - attack) / (samples - attack).coerceAtLeast(1.0))
      }
      p1 += 2.0 * PI * freqHz / sampleRateHz
      p2 += 2.0 * PI * (freqHz * 2.0) / sampleRateHz
      val wave = sin(p1) * 0.82 + sin(p2) * 0.18
      out[i] = (wave * env * amplitude).toInt().coerceIn(-32768, 32767).toShort()
    }
    return out
  }
}
