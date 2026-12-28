package net.boundcorp.yodel.radio.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Keeps BLE links (T1000-E / Meshtastic), Pebble AppMessage triggers, and Bluetooth audio routing
 * alive in your pocket, with lock-screen quick actions for Mute and Replay Last.
 */
class YodelForegroundService : Service() {

  companion object {
    private const val CHANNEL_ID = "yodel_radio_channel"
    private const val NOTIF_ID = 7901
    private const val ACTION_TOGGLE_MUTE = "net.boundcorp.yodel.ACTION_TOGGLE_MUTE"
    private const val ACTION_REPLAY_LAST = "net.boundcorp.yodel.ACTION_REPLAY_LAST"

    fun start(context: Context) {
      val intent = Intent(context, YodelForegroundService::class.java)
      ContextCompat.startForegroundService(context, intent)
    }
  }

  override fun onCreate() {
    super.onCreate()
    createNotificationChannel()
    val notification = buildNotification(isMuted = false)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIF_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE or
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
      )
    } else {
      startForeground(NOTIF_ID, notification)
    }
    YodelController.get(this).start()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val ctrl = YodelController.get(this)
    when (intent?.action) {
      ACTION_TOGGLE_MUTE -> {
        val nextMuted = !ctrl.uiState.value.isMuted
        ctrl.setMuted(nextMuted)
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(NOTIF_ID, buildNotification(isMuted = nextMuted))
      }
      ACTION_REPLAY_LAST -> {
        ctrl.replayLastClip()
      }
    }
    return START_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun createNotificationChannel() {
    val channel = NotificationChannel(
      CHANNEL_ID,
      "Yodel Voice Mesh Radio",
      NotificationManager.IMPORTANCE_LOW,
    ).apply {
      description = "Keeps LoRa radio, headset routing, and Pebble PTT active in your pocket"
    }
    val nm = getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(channel)
  }

  private fun buildNotification(isMuted: Boolean): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: Intent()
    val openIntent = PendingIntent.getActivity(
      this,
      0,
      launchIntent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val muteIntent = PendingIntent.getService(
      this,
      1,
      Intent(this, YodelForegroundService::class.java).setAction(ACTION_TOGGLE_MUTE),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val replayIntent = PendingIntent.getService(
      this,
      2,
      Intent(this, YodelForegroundService::class.java).setAction(ACTION_REPLAY_LAST),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(if (isMuted) "Yodel Radio (Muted)" else "Yodel Voice Mesh Active")
      .setContentText("Listening on LoRa · Pocket & Pebble PTT ready")
      .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
      .setContentIntent(openIntent)
      .addAction(
        android.R.drawable.ic_lock_silent_mode,
        if (isMuted) "Unmute" else "Mute",
        muteIntent,
      )
      .addAction(
        android.R.drawable.ic_media_play,
        "Replay Last",
        replayIntent,
      )
      .setOngoing(true)
      .build()
  }
}
