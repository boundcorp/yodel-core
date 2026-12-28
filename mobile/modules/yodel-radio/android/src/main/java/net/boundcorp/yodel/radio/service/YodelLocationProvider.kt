package net.boundcorp.yodel.radio.service

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Looper
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlin.math.roundToInt

data class GpsFix(
  val lat: Double,
  val lon: Double,
  val altM: Int,
  val accuracyM: Float,
  val timestampMs: Long,
) {
  val latE7: Int get() = (lat * 1e7).roundToInt()
  val lonE7: Int get() = (lon * 1e7).roundToInt()
}

/**
 * Offline-first Android GPS provider using platform LocationManager (zero Play Services dependency).
 * Feeds encrypted BEACON coordinates and crew LOCATION_PIN broadcasts.
 */
class YodelLocationProvider(
  private val context: Context,
) {
  private val locationManager: LocationManager? =
    context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager

  private val _lastFix = MutableStateFlow<GpsFix?>(null)
  val lastFix: StateFlow<GpsFix?> = _lastFix.asStateFlow()

  private var listening = false

  private val listener = object : LocationListener {
    override fun onLocationChanged(location: Location) {
      publish(location)
    }

    @Deprecated("Deprecated in API 29")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {}
  }

  fun hasPermission(): Boolean {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
    return fine == PackageManager.PERMISSION_GRANTED || coarse == PackageManager.PERMISSION_GRANTED
  }

  @SuppressLint("MissingPermission")
  fun start() {
    val lm = locationManager ?: return
    if (!hasPermission()) return

    // Always pull freshest cached fix immediately so UI & beacons don't wait for cold satellite lock
    val providers = listOf(
      LocationManager.GPS_PROVIDER,
      LocationManager.NETWORK_PROVIDER,
      LocationManager.PASSIVE_PROVIDER,
    )
    var best: Location? = null
    for (p in providers) {
      val loc = runCatching { lm.getLastKnownLocation(p) }.getOrNull() ?: continue
      if (best == null || loc.time > best.time) {
        best = loc
      }
    }
    best?.let { publish(it) }

    if (listening) return
    var registeredAny = false
    for (p in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)) {
      val enabled = runCatching { lm.isProviderEnabled(p) }.getOrDefault(false)
      if (!enabled) continue
      val ok = runCatching {
        lm.requestLocationUpdates(p, 4_000L, 2f, listener, Looper.getMainLooper())
        true
      }.getOrDefault(false)
      if (ok) registeredAny = true
    }
    listening = registeredAny
  }

  fun stop() {
    if (!listening) return
    runCatching { locationManager?.removeUpdates(listener) }
    listening = false
  }

  private fun publish(loc: Location) {
    if (loc.latitude == 0.0 && loc.longitude == 0.0) return
    val fix = GpsFix(
      lat = loc.latitude,
      lon = loc.longitude,
      altM = if (loc.hasAltitude()) loc.altitude.roundToInt() else 0,
      accuracyM = if (loc.hasAccuracy()) loc.accuracy else 15f,
      timestampMs = if (loc.time > 0L) loc.time else System.currentTimeMillis(),
    )
    _lastFix.value = fix
  }
}
