package net.boundcorp.yodel.radio.transport

import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow

enum class RadioProfile(
  val label: String,
  val freqKhz: Int,
  val sf: Int,
  val bwKhz: Int,
  val txPowerDbm: Int,
) {
  LIVE_SF7_BW500("SF7 · 500 kHz (Live)", 915_000, sf = 7, bwKhz = 500, txPowerDbm = 22),
  DEEP_SF10_BW250("SF10 · 250 kHz (Deep)", 915_000, sf = 10, bwKhz = 250, txPowerDbm = 22),
}

data class RadioFrame(
  val payload: ByteArray,
  val rssiDbm: Int,
  val snrDb: Float,
  val receivedAtMs: Long = System.currentTimeMillis(),
) {
  override fun equals(other: Any?): Boolean =
    other is RadioFrame &&
      rssiDbm == other.rssiDbm &&
      snrDb == other.snrDb &&
      payload.contentEquals(other.payload)

  override fun hashCode(): Int = 31 * rssiDbm + payload.contentHashCode()
}

enum class HardwareButtonEvent {
  PTT_DOWN,
  PTT_UP,
  DOUBLE_TAP,
}

sealed interface TransportState {
  data object Disconnected : TransportState
  data class Connecting(val detail: String) : TransportState
  data class Connected(val label: String, val detail: String) : TransportState
  data class Error(val message: String) : TransportState
}

interface RadioTransport {
  val state: StateFlow<TransportState>
  val incomingFrames: SharedFlow<RadioFrame>
  val hardwareButtons: SharedFlow<HardwareButtonEvent>

  suspend fun start(profile: RadioProfile = RadioProfile.LIVE_SF7_BW500)
  suspend fun setProfile(profile: RadioProfile)
  suspend fun transmit(payload: ByteArray): Boolean
  suspend fun stop()
}
