package expo.modules.hostelbell

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Hostel Bell on the tenant's phone. A ring turns the alarm volume all the way up and plays the
 * bell over and over (an "insistent" notification on the alarm audio stream), so it is heard on
 * silent, on vibrate and at low volume. It stops when the tenant taps or swipes it, opens the app,
 * or after a minute; then the volume goes back to what it was. Do Not Disturb is respected unless
 * the tenant lets atLease through.
 */
object BellRinger {
  private const val TAG = "HostelBell"
  /** New id: Android keeps a channel's sound once made, so the loud channel gets its own. */
  const val CHANNEL_ID = "hostel_bell_ring"
  private const val NOTIFICATION_ID = 7301
  private const val RING_MS = 60_000L
  private const val PREFS = "hostel_bell"
  private const val KEY_VOLUME = "alarm_volume_before"

  private fun soundUri(context: Context): Uri {
    val id = context.resources.getIdentifier("hostel_bell", "raw", context.packageName)
    return if (id != 0) {
      Uri.parse("android.resource://${context.packageName}/$id")
    } else {
      RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    }
  }

  /** Makes the loud channel. Safe to call often. */
  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(CHANNEL_ID, "Hostel Bell", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Rings loudly when the warden or owner calls you from the office"
      setSound(
        soundUri(context),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ALARM)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 800, 400, 800, 400, 800)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setBypassDnd(true)
      setShowBadge(true)
    }
    manager.createNotificationChannel(channel)
  }

  private fun stopIntent(context: Context, reason: String): PendingIntent {
    val intent = Intent(context, BellStopReceiver::class.java).setAction("expo.modules.hostelbell.STOP.$reason")
    return PendingIntent.getBroadcast(context, reason.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun openAppIntent(context: Context): PendingIntent? {
    // Opens the tenant's Hostel Bell tab; the app stops the ring when it opens.
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("atlease://student/calls")).setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    if (intent.resolveActivity(context.packageManager) == null) {
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
      return PendingIntent.getActivity(context, 7302, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    return PendingIntent.getActivity(context, 7303, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  /** Turns the alarm volume up to full, remembering the old level once per ring. */
  private fun volumeUp(context: Context) {
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    try {
      if (!prefs.contains(KEY_VOLUME)) prefs.edit().putInt(KEY_VOLUME, audio.getStreamVolume(AudioManager.STREAM_ALARM)).apply()
      audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0)
    } catch (e: Exception) {
      // Some phones refuse while Do Not Disturb is on.
      Log.w(TAG, "Could not raise the alarm volume", e)
    }
  }

  private fun volumeBack(context: Context) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (!prefs.contains(KEY_VOLUME)) return
    val before = prefs.getInt(KEY_VOLUME, -1)
    prefs.edit().remove(KEY_VOLUME).apply()
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    try {
      if (before >= 0) audio.setStreamVolume(AudioManager.STREAM_ALARM, before, 0)
    } catch (e: Exception) {
      Log.w(TAG, "Could not restore the alarm volume", e)
    }
  }

  fun ring(context: Context, title: String, body: String) {
    ensureChannel(context)
    volumeUp(context)
    val builder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_hostel_bell)
      .setColor(0xFF1F2266.toInt())
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setSound(soundUri(context), AudioManager.STREAM_ALARM)
      .setVibrate(longArrayOf(0, 800, 400, 800, 400, 800))
      .setAutoCancel(true)
      .setOnlyAlertOnce(false)
      .setTimeoutAfter(RING_MS)
      .setDeleteIntent(stopIntent(context, "dismissed"))
      .addAction(0, "Stop", stopIntent(context, "stop"))
    openAppIntent(context)?.let { builder.setContentIntent(it) }
    val notification = builder.build().apply { flags = flags or Notification.FLAG_INSISTENT }
    try {
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
    } catch (e: SecurityException) {
      // Notifications are turned off for the app: nothing can ring.
      Log.w(TAG, "Notifications are off", e)
      volumeBack(context)
      return
    }
    // Put the volume back when the minute is up, even if nobody touches the phone.
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
    alarms?.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + RING_MS + 2_000, stopIntent(context, "timeout"))
  }

  /** Silences the bell and puts the volume back. */
  fun stop(context: Context) {
    NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
    volumeBack(context)
  }
}
