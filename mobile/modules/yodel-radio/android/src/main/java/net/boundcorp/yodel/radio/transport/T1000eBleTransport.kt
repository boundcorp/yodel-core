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
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.UUID

data class BleRadioDevice(
  val address: String,
  val name: String,
  val rssiDbm: Int,
  val isYodelFirmware: Boolean,
  val isMeshtasticFirmware: Boolean = false,
  val lastSeenMs: Long,
)

/**
 * BLE GATT transport talking directly to the SenseCAP T1000-E running Yodel bridge firmware
 * (`firmware/t1000e`). Requests MTU 247 + BLE 2M PHY for low-latency audio streaming and
 * forwards the T1000-E's physical button directly as PTT events.
 */
@SuppressLint("MissingPermission")
class T1000eBleTransport(
  private val context: Context,
  private val targetAddress: String? = null,
) : RadioTransport {

  companion object {
    val SERVICE_UUID: UUID = UUID.fromString("796f6465-6c00-4a10-8000-000000000001")
    val CHAR_CONFIG_UUID: UUID = UUID.fromString("796f6465-6c01-4a10-8000-000000000001")
    val CHAR_PACKET_UUID: UUID = UUID.fromString("796f6465-6c02-4a10-8000-000000000001")
    val CHAR_BUTTON_UUID: UUID = UUID.fromString("796f6465-6c03-4a10-8000-000000000001")
    private val CCCD_UUID: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
  }

  private val _state = MutableStateFlow<TransportState>(TransportState.Disconnected)
  override val state: StateFlow<TransportState> = _state.asStateFlow()

  private val _incomingFrames = MutableSharedFlow<RadioFrame>(extraBufferCapacity = 64)
  override val incomingFrames: SharedFlow<RadioFrame> = _incomingFrames.asSharedFlow()

  private val _hardwareButtons = MutableSharedFlow<HardwareButtonEvent>(extraBufferCapacity = 16)
  override val hardwareButtons: SharedFlow<HardwareButtonEvent> = _hardwareButtons.asSharedFlow()

  private val _discoveredDevices = MutableStateFlow<List<BleRadioDevice>>(emptyList())
  val discoveredDevices: StateFlow<List<BleRadioDevice>> = _discoveredDevices.asStateFlow()

  private var autoConnectOnDiscovery = true

  private var gatt: BluetoothGatt? = null
  private var configChar: BluetoothGattCharacteristic? = null
  private var packetChar: BluetoothGattCharacteristic? = null
  private var buttonChar: BluetoothGattCharacteristic? = null
  private var activeProfile: RadioProfile = RadioProfile.LIVE_SF7_BW500
  private var scanning = false

  private val adapter: BluetoothAdapter?
    get() = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

  private val scanCallback = object : ScanCallback() {
    override fun onScanResult(callbackType: Int, result: ScanResult) {
      val dev = result.device ?: return
      val name = dev.name ?: result.scanRecord?.deviceName ?: "Yodel T1000-E"
      val hasYodelUuid = result.scanRecord?.serviceUuids?.any { it.uuid == SERVICE_UUID } == true
      val hasMeshUuid = result.scanRecord?.serviceUuids?.any { it.uuid == MeshtasticBleTransport.SERVICE_UUID } == true
      val item = BleRadioDevice(
        address = dev.address,
        name = name,
        rssiDbm = result.rssi,
        isYodelFirmware = hasYodelUuid || name.contains("Yodel", ignoreCase = true),
        isMeshtasticFirmware = hasMeshUuid || name.contains("Meshtastic", ignoreCase = true) || name.contains("T1000", ignoreCase = true),
        lastSeenMs = System.currentTimeMillis(),
      )
      _discoveredDevices.value = (_discoveredDevices.value.filterNot { it.address == item.address } + item)
        .sortedByDescending { it.rssiDbm }

      if (autoConnectOnDiscovery && (targetAddress == null || dev.address.equals(targetAddress, ignoreCase = true))) {
        stopScan()
        connectDevice(dev)
      }
    }

    override fun onScanFailed(errorCode: Int) {
      scanning = false
      _state.value = TransportState.Error("BLE scan failed ($errorCode)")
    }
  }

  private val gattCallback = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
      if (newState == BluetoothProfile.STATE_CONNECTED) {
        _state.value = TransportState.Connecting("Negotiating MTU & services…")
        g.requestMtu(247)
      } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
        _state.value = TransportState.Disconnected
        configChar = null
        packetChar = null
        buttonChar = null
      }
    }

    override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
      g.setPreferredPhy(BluetoothDevice.PHY_LE_2M_MASK, BluetoothDevice.PHY_LE_2M_MASK, BluetoothDevice.PHY_OPTION_NO_PREFERRED)
      g.discoverServices()
    }

    override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
      val svc = g.getService(SERVICE_UUID)
      if (svc == null) {
        _state.value = TransportState.Error("Yodel GATT service not found on device")
        return
      }
      configChar = svc.getCharacteristic(CHAR_CONFIG_UUID)
      packetChar = svc.getCharacteristic(CHAR_PACKET_UUID)
      buttonChar = svc.getCharacteristic(CHAR_BUTTON_UUID)

      packetChar?.let { enableNotify(g, it) }
      // Enable button notify on descriptor write callback or directly after
      _state.value = TransportState.Connected(
        label = g.device.name ?: "T1000-E",
        detail = activeProfile.label,
      )
    }

    override fun onDescriptorWrite(
      g: BluetoothGatt,
      descriptor: BluetoothGattDescriptor,
      status: Int,
    ) {
      if (descriptor.characteristic.uuid == CHAR_PACKET_UUID) {
        buttonChar?.let { enableNotify(g, it) }
      } else if (descriptor.characteristic.uuid == CHAR_BUTTON_UUID) {
        writeProfile(activeProfile)
      }
    }

    @Deprecated("Deprecated in API 33")
    override fun onCharacteristicChanged(
      g: BluetoothGatt,
      characteristic: BluetoothGattCharacteristic,
    ) {
      @Suppress("DEPRECATION")
      handleCharacteristicBytes(characteristic.uuid, characteristic.value ?: return)
    }

    override fun onCharacteristicChanged(
      g: BluetoothGatt,
      characteristic: BluetoothGattCharacteristic,
      value: ByteArray,
    ) {
      handleCharacteristicBytes(characteristic.uuid, value)
    }
  }

  private fun handleCharacteristicBytes(uuid: UUID, bytes: ByteArray) {
    when (uuid) {
      CHAR_PACKET_UUID -> {
        if (bytes.size <= 3) return
        val buf = ByteBuffer.wrap(bytes, 0, 3).order(ByteOrder.BIG_ENDIAN)
        val rssi = buf.short.toInt()
        val snr = buf.get().toInt() / 4.0f
        val payload = bytes.copyOfRange(3, bytes.size)
        _incomingFrames.tryEmit(RadioFrame(payload = payload, rssiDbm = rssi, snrDb = snr))
      }

      CHAR_BUTTON_UUID -> {
        val code = bytes.firstOrNull()?.toInt() ?: return
        val event = when (code) {
          1 -> HardwareButtonEvent.PTT_DOWN
          0 -> HardwareButtonEvent.PTT_UP
          2 -> HardwareButtonEvent.DOUBLE_TAP
          else -> return
        }
        _hardwareButtons.tryEmit(event)
      }
    }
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

  fun startDiscovery(autoConnect: Boolean = false): String {
    stopScan()
    autoConnectOnDiscovery = autoConnect
    val bt = adapter
    if (bt == null || !bt.isEnabled) {
      return "Bluetooth adapter unavailable or off"
    }
    _discoveredDevices.value = emptyList()
    val settings = ScanSettings.Builder()
      .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
      .build()
    scanning = true
    return runCatching {
      val yodelFilter = ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE_UUID)).build()
      val meshFilter = ScanFilter.Builder().setServiceUuid(ParcelUuid(MeshtasticBleTransport.SERVICE_UUID)).build()
      bt.bluetoothLeScanner?.startScan(listOf(yodelFilter, meshFilter), settings, scanCallback)
      "Scanning for Yodel & Meshtastic radios…"
    }.getOrElse {
      scanning = false
      "BLE scan error: ${it.message}"
    }
  }

  fun connectByAddress(address: String): Boolean {
    val bt = adapter ?: return false
    stopScan()
    return runCatching {
      val device = bt.getRemoteDevice(address)
      connectDevice(device)
      true
    }.getOrDefault(false)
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
      if (connectByAddress(targetAddress)) return
    }
    _state.value = TransportState.Connecting("Scanning for Yodel T1000-E…")
    startDiscovery(autoConnect = true)
  }

  override suspend fun setProfile(profile: RadioProfile) {
    activeProfile = profile
    writeProfile(profile)
    val current = _state.value
    if (current is TransportState.Connected) {
      _state.value = current.copy(detail = profile.label)
    }
  }

  private fun writeProfile(profile: RadioProfile) {
    val g = gatt ?: return
    val ch = configChar ?: return
    val cfg = ByteBuffer.allocate(8)
      .order(ByteOrder.BIG_ENDIAN)
      .putInt(profile.freqKhz)
      .put(profile.sf.toByte())
      .putShort(profile.bwKhz.toShort())
      .put(profile.txPowerDbm.toByte())
      .array()
    writeChar(g, ch, cfg, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT)
  }

  override suspend fun transmit(payload: ByteArray): Boolean {
    val g = gatt ?: return false
    val ch = packetChar ?: return false
    return writeChar(g, ch, payload, BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE)
  }

  private fun writeChar(
    g: BluetoothGatt,
    ch: BluetoothGattCharacteristic,
    bytes: ByteArray,
    writeType: Int,
  ): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      g.writeCharacteristic(ch, bytes, writeType) == BluetoothGatt.GATT_SUCCESS
    } else {
      @Suppress("DEPRECATION")
      ch.writeType = writeType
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
    configChar = null
    packetChar = null
    buttonChar = null
    _state.value = TransportState.Disconnected
  }
}
