package expo.modules.hostelbell

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** "Stop", a swipe, or the one-minute timer: silence the bell and restore the volume. */
class BellStopReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    BellRinger.stop(context)
  }
}
