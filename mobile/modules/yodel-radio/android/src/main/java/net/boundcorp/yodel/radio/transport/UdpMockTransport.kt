package net.boundcorp.yodel.radio.transport

import android.content.Context
import android.net.wifi.WifiManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.util.concurrent.ConcurrentHashMap
import kotlin.random.Random

/**
 * Local Wi-Fi UDP multicast mock transport so two Android phones can test Yodel's full
 * audio, crypto, Pebble PTT, and async clip pipeline before T1000-E hardware arrives.
 *
 * Optionally simulates realistic LoRa airtime delay and packet loss for stress-testing.
 */
class UdpMockTransport(
  private val context: Context,
  private val scope: CoroutineScope,
  var simulatedAirtimeMs: Long = 35L,
  var simulatedLossPercent: Int = 0,
  var loopbackSelf: Boolean = false,
) : RadioTransport {

  companion object {
    const val MULTICAST_GROUP = "239.255.79.68" // "YD"
    const val UDP_PORT = 49152
  }

  private val _state = MutableStateFlow<TransportState>(TransportState.Disconnected)
  override val state: StateFlow<TransportState> = _state.asStateFlow()

  private val _incomingFrames = MutableSharedFlow<RadioFrame>(extraBufferCapacity = 64)
  override val incomingFrames: SharedFlow<RadioFrame> = _incomingFrames.asSharedFlow()

  private val _hardwareButtons = MutableSharedFlow<HardwareButtonEvent>(extraBufferCapacity = 16)
  override val hardwareButtons: SharedFlow<HardwareButtonEvent> = _hardwareButtons.asSharedFlow()

  private var socket: MulticastSocket? = null
  private var groupAddr: InetAddress? = null
  private var multicastLock: WifiManager.MulticastLock? = null
  private var listenJob: Job? = null
  private var currentProfile: RadioProfile = RadioProfile.LIVE_SF7_BW500
  private val unicastPeers = ConcurrentHashMap<InetSocketAddress, Long>()

  override suspend fun start(profile: RadioProfile) {
    stop()
    currentProfile = profile
    _state.value = TransportState.Connecting("Opening Wi-Fi UDP mesh…")
    withContext(Dispatchers.IO) {
      try {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        multicastLock = wifi?.createMulticastLock("yodel-udp-mock")?.apply {
          setReferenceCounted(true)
          acquire()
        }
        val group = InetAddress.getByName(MULTICAST_GROUP)
        val sock = MulticastSocket(UDP_PORT).apply {
          reuseAddress = true
          timeToLive = 2
          @Suppress("DEPRECATION")
          joinGroup(group)
        }
        groupAddr = group
        socket = sock
        _state.value = TransportState.Connected(
          label = "Wi-Fi Mock",
          detail = "${profile.label} · UDP $UDP_PORT",
        )
        listenJob = scope.launch(Dispatchers.IO) {
          val buffer = ByteArray(1024)
          while (isActive && !sock.isClosed) {
            try {
              val packet = DatagramPacket(buffer, buffer.size)
              sock.receive(packet)
              if (packet.address != null && !packet.address.isMulticastAddress && !packet.address.isLoopbackAddress && packet.port != UDP_PORT) {
                unicastPeers[InetSocketAddress(packet.address, packet.port)] = System.currentTimeMillis()
              }
              if (simulatedLossPercent > 0 && Random.nextInt(100) < simulatedLossPercent) {
                continue
              }
              val data = packet.data.copyOfRange(packet.offset, packet.offset + packet.length)
              _incomingFrames.tryEmit(
                RadioFrame(
                  payload = data,
                  rssiDbm = -72 - Random.nextInt(18),
                  snrDb = 8.5f,
                ),
              )
            } catch (_: Exception) {
              if (!isActive || sock.isClosed) break
            }
          }
        }
      } catch (e: Exception) {
        _state.value = TransportState.Error("UDP mock failed: ${e.message}")
      }
    }
  }

  override suspend fun setProfile(profile: RadioProfile) {
    currentProfile = profile
    if (_state.value is TransportState.Connected) {
      _state.value = TransportState.Connected(
        label = "Wi-Fi Mock",
        detail = "${profile.label} · UDP $UDP_PORT",
      )
    }
  }

  override suspend fun transmit(payload: ByteArray): Boolean = withContext(Dispatchers.IO) {
    val sock = socket ?: return@withContext false
    val group = groupAddr ?: return@withContext false
    try {
      if (simulatedAirtimeMs > 0) delay(simulatedAirtimeMs)
      val packet = DatagramPacket(payload, payload.size, group, UDP_PORT)
      sock.send(packet)
      val now = System.currentTimeMillis()
      val it = unicastPeers.entries.iterator()
      while (it.hasNext()) {
        val (peerAddr, seenMs) = it.next()
        if (now - seenMs > 60_000L) {
          it.remove()
        } else {
          runCatching { sock.send(DatagramPacket(payload, payload.size, peerAddr)) }
        }
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  override suspend fun stop() {
    listenJob?.cancel()
    listenJob = null
    withContext(Dispatchers.IO) {
      runCatching {
        val group = groupAddr
        if (group != null) {
          @Suppress("DEPRECATION")
          socket?.leaveGroup(group)
        }
        socket?.close()
      }
    }
    socket = null
    groupAddr = null
    runCatching {
      if (multicastLock?.isHeld == true) multicastLock?.release()
    }
    multicastLock = null
    _state.value = TransportState.Disconnected
  }
}
