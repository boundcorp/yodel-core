package net.boundcorp.yodel.radio.transport

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Build
import android.os.ParcelUuid
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.UUID

/**
 * Stock Meshtastic BLE GATT transport (`6ba1b218-15a8-461f-9fa8-5dcae273eafd`) allowing Yodel
 * to ride existing town/community Meshtastic repeaters out-of-the-box without flashing custom
 * firmware onto a SenseCAP T1000-E or other Meshtastic node.
 *
 * Uses `PortNum.PRIVATE_APP (256)` with polite airtime pacing on `LongFast` (`DEEP_SF10_BW250`)
 * and low-latency pacing on `ShortFast` / `ShortTurbo` (`LIVE_SF7_BW500`).
 */
@SuppressLint("MissingPermission")
class MeshtasticBleTransport(
  private val context: Context,
  private val targetAddress: String? = null,
  var channelIndex: Int = 0,
  var hopLimit: Int = 3,
) : RadioTransport {

  companion object {
    val SERVICE_UUID: UUID = UUID.fromString("6ba1b218-15a8-461f-9fa8-5dcae273eafd")
    val CHAR_TORADIO_UUID: UUID = UUID.fromString("f75c76d2-129e-4dad-a1dd-7866124401e7")
    val CHAR_FROMRADIO_UUID: UUID = UUID.fromString("2c55e69e-4993-11ed-b878-0242ac120002")
    val CHAR_FROMNUM_UUID: UUID = UUID.fromString("ed9da18c-a800-4f66-a670-aa7547e34453")
    private val CCCD_UUID: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
  }

  private val _state = MutableStateFlow<TransportState>(TransportState.Disconnected)
  override val state: StateFlow<TransportState> = _state.asStateFlow()

  private val _incomingFrames = MutableSharedFlow<RadioFrame>(extraBufferCapacity = 64)
  override val incomingFrames: SharedFlow<RadioFrame> = _incomingFrames.asSharedFlow()

  private val _hardwareButtons = MutableSharedFlow<HardwareButtonEvent>(extraBufferCapacity = 16)
  override val hardwareButtons: SharedFlow<HardwareButtonEvent> = _hardwareButtons.asSharedFlow()

  private var gatt: BluetoothGatt? = null
  private var toRadioChar: BluetoothGattCharacteristic? = null
  private var fromRadioChar: BluetoothGattCharacteristic? = null
  private var fromNumChar: BluetoothGattCharacteristic? = null
  private var activeProfile: RadioProfile = RadioProfile.LIVE_SF7_BW500
  private var scanning = false
  private var lastTxMs = 0L

  private val adapter: BluetoothAdapter?
    get() = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

  private val scanCallback = object : ScanCallback() {
    override fun onScanResult(callbackType: Int, result: ScanResult) {
      val dev = result.device ?: return
      if (targetAddress == null || dev.address.equals(targetAddress, ignoreCase = true)) {
        stopScan()
        connectDevice(dev)
      }
    }

    override fun onScanFailed(errorCode: Int) {
      scanning = false
      _state.value = TransportState.Error("Meshtastic BLE scan failed ($errorCode)")
    }
  }

  private val gattCallback = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
      if (newState == BluetoothProfile.STATE_CONNECTED) {
        _state.value = TransportState.Connecting("Negotiating Meshtastic MTU…")
        g.requestMtu(512)
      } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
        _state.value = TransportState.Disconnected
        toRadioChar = null
        fromRadioChar = null
        fromNumChar = null
      }
    }

    override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
      g.discoverServices()
    }

    override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
      val svc = g.getService(SERVICE_UUID)
      if (svc == null) {
        _state.value = TransportState.Error("Meshtastic GATT service not found")
        return
      }
      toRadioChar = svc.getCharacteristic(CHAR_TORADIO_UUID)
      fromRadioChar = svc.getCharacteristic(CHAR_FROMRADIO_UUID)
      fromNumChar = svc.getCharacteristic(CHAR_FROMNUM_UUID)

      fromNumChar?.let { enableNotify(g, it) }
      _state.value = TransportState.Connected(
        label = g.device.name ?: "Meshtastic Node",
        detail = profileStatusDetail(),
      )
    }

    override fun onDescriptorWrite(
      g: BluetoothGatt,
      descriptor: BluetoothGattDescriptor,
      status: Int,
    ) {
      if (descriptor.characteristic.uuid == CHAR_FROMNUM_UUID) {
        // Complete Meshtastic BLE handshake so node pushes queued FromRadio packets
        toRadioChar?.let { writeChar(g, it, MeshtasticProtobuf.encodeWantConfig()) }
        drainFromRadio(g)
      }
    }

    @Deprecated("Deprecated in API 33")
    override fun onCharacteristicChanged(
      g: BluetoothGatt,
      characteristic: BluetoothGattCharacteristic,
    ) {
      if (characteristic.uuid == CHAR_FROMNUM_UUID) {
        drainFromRadio(g)
      }
    }

    override fun onCharacteristicChanged(
      g: BluetoothGatt,
      characteristic: BluetoothGattCharacteristic,
      value: ByteArray,
    ) {
      if (characteristic.uuid == CHAR_FROMNUM_UUID) {
        drainFromRadio(g)
      }
    }

    @Deprecated("Deprecated in API 33")
    override fun onCharacteristicRead(
      g: BluetoothGatt,
      characteristic: BluetoothGattCharacteristic,
      status: Int,
    ) {
      if (status == BluetoothGatt.GATT_SUCCESS && characteristic.uuid == CHAR_FROMRADIO_UUID) {
        @Suppress("DEPRECATION")
        handleFromRadioBytes(g, characteristic.value ?: ByteArray(0))
      }
    }

    override fun onCharacteristicRead(
      g: BluetoothGatt,
      characteristic: BluetoothGattCharacteristic,
      value: ByteArray,
      status: Int,
    ) {
      if (status == BluetoothGatt.GATT_SUCCESS && characteristic.uuid == CHAR_FROMRADIO_UUID) {
        handleFromRadioBytes(g, value)
      }
    }
  }

  private fun handleFromRadioBytes(g: BluetoothGatt, bytes: ByteArray) {
    if (bytes.isEmpty()) return // Queue drained
    MeshtasticProtobuf.decodeFromRadio(bytes)?.let { rx ->
      _incomingFrames.tryEmit(
        RadioFrame(
          payload = rx.yodelBytes,
          rssiDbm = rx.rssiDbm,
          snrDb = rx.snrDb,
        ),
      )
    }
    // Keep draining until FROMRADIO returns 0 bytes
    drainFromRadio(g)
  }

  private fun drainFromRadio(g: BluetoothGatt) {
    val ch = fromRadioChar ?: return
    runCatching { g.readCharacteristic(ch) }
  }

  private fun profileStatusDetail(): String =
    if (activeProfile == RadioProfile.DEEP_SF10_BW250) {
      "Town Mesh · LongFast Paced · Ch $channelIndex"
    } else {
      "Fast Mesh · ShortFast/Turbo · Ch $channelIndex"
    }

  private fun enableNotify(g: BluetoothGatt, char: BluetoothGattCharacteristic) {
    g.setCharacteristicNotification(char, true)
    val cccd = char.getDescriptor(CCCD_UUID) ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      g.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
    } else {
      @Suppress("DEPRECATION")
      cccd.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
      @Suppress("DEPRECATION")
      g.writeDescriptor(cccd)
    }
  }

  private fun connectDevice(device: BluetoothDevice) {
    _state.value = TransportState.Connecting("Connecting to ${device.name ?: device.address}…")
    gatt = device.connectGatt(context, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
  }

  private fun stopScan() {
    if (!scanning) return
    scanning = false
    runCatching { adapter?.bluetoothLeScanner?.stopScan(scanCallback) }
  }

  override suspend fun start(profile: RadioProfile) {
    stop()
    activeProfile = profile
    val bt = adapter
    if (bt == null || !bt.isEnabled) {
      _state.value = TransportState.Error("Bluetooth is off")
      return
    }
    if (!targetAddress.isNullOrBlank()) {
      runCatching {
        connectDevice(bt.getRemoteDevice(targetAddress))
        return
      }
    }
    _state.value = TransportState.Connecting("Scanning for Meshtastic node…")
    val filter = ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE_UUID)).build()
    val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
    scanning = true
    bt.bluetoothLeScanner?.startScan(listOf(filter), settings, scanCallback)
  }

  override suspend fun setProfile(profile: RadioProfile) {
    activeProfile = profile
    val current = _state.value
    if (current is TransportState.Connected) {
      _state.value = current.copy(detail = profileStatusDetail())
    }
  }

  override suspend fun transmit(payload: ByteArray): Boolean {
    val g = gatt ?: return false
    val ch = toRadioChar ?: return false
    // Polite airtime pacing on public LongFast vs rapid pacing on ShortFast/ShortTurbo
    val minSpacingMs = if (activeProfile == RadioProfile.DEEP_SF10_BW250) 650L else 45L
    val now = System.currentTimeMillis()
    val waitMs = (lastTxMs + minSpacingMs) - now
    if (waitMs > 0) delay(waitMs)
    lastTxMs = System.currentTimeMillis()

    val wrapped = MeshtasticProtobuf.encodeToRadio(
      yodelBytes = payload,
      channelIndex = channelIndex,
      hopLimit = hopLimit,
    )
    return writeChar(g, ch, wrapped)
  }

  private fun writeChar(g: BluetoothGatt, ch: BluetoothGattCharacteristic, bytes: ByteArray): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      g.writeCharacteristic(ch, bytes, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == BluetoothGatt.GATT_SUCCESS
    } else {
      @Suppress("DEPRECATION")
      ch.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
      @Suppress("DEPRECATION")
      ch.value = bytes
      @Suppress("DEPRECATION")
      g.writeCharacteristic(ch)
    }
  }

  override suspend fun stop() {
    stopScan()
    runCatching {
      gatt?.disconnect()
      gatt?.close()
    }
    gatt = null
    toRadioChar = null
    fromRadioChar = null
    fromNumChar = null
    _state.value = TransportState.Disconnected
  }
}
