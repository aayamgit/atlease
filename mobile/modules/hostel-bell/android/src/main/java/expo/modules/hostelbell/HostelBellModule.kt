package expo.modules.hostelbell

import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.UpdateAvailability
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JavaScript side: set up and stop the bell, and Google Play in-app updates. */
class HostelBellModule : Module() {
  private val context
    get() = requireNotNull(appContext.reactContext) { "No app context" }

  override fun definition() = ModuleDefinition {
    Name("HostelBell")

    Function("ensureChannel") { BellRinger.ensureChannel(context) }

    Function("stop") { BellRinger.stop(context) }

    /** Whether Google Play has a newer version (only when installed from Play). */
    AsyncFunction("checkForUpdate") { promise: Promise ->
      val manager = AppUpdateManagerFactory.create(context)
      manager.appUpdateInfo
        .addOnSuccessListener { info ->
          val available = info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE ||
            info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
          promise.resolve(mapOf("available" to available, "versionCode" to if (available) info.availableVersionCode() else null))
        }
        .addOnFailureListener { promise.resolve(mapOf("available" to false, "versionCode" to null)) }
    }

    /** Opens Google Play's update screen; the app restarts on the new version when done. */
    AsyncFunction("startUpdate") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      val manager = AppUpdateManagerFactory.create(context)
      manager.appUpdateInfo
        .addOnSuccessListener { info ->
          val options = AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build()
          if (info.isUpdateTypeAllowed(options)) {
            manager.startUpdateFlow(info, activity, options)
              .addOnSuccessListener { promise.resolve(true) }
              .addOnFailureListener { promise.resolve(false) }
          } else {
            promise.resolve(false)
          }
        }
        .addOnFailureListener { promise.resolve(false) }
    }
  }
}
