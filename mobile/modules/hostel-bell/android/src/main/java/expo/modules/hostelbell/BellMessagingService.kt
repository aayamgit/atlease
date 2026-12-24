package expo.modules.hostelbell

import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

/**
 * Firebase messages land here first. A Hostel Bell ring (a data-only message with
 * kind = "hostel_bell") rings the phone; everything else goes to Expo exactly as before.
 */
class BellMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val data = remoteMessage.data
    if (data["kind"] == "hostel_bell") {
      BellRinger.ring(applicationContext, data["title"] ?: "Hostel Bell", data["body"] ?: "The office is calling you")
      return
    }
    super.onMessageReceived(remoteMessage)
  }
}
