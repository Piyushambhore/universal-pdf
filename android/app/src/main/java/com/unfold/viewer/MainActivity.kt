package com.unfold.viewer

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.modules.core.DeviceEventManagerModule

class MainActivity : ReactActivity() {

  companion object {
    @Volatile
    private var pendingSharedUri: String? = null

    fun consumeInitialSharedUri(): String? {
      val uri = pendingSharedUri
      pendingSharedUri = null
      return uri
    }
  }

  override fun getMainComponentName(): String = "Unfold"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
    captureIntentUri(intent, emitEvent = false)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    captureIntentUri(intent, emitEvent = true)
  }

  private fun captureIntentUri(intent: Intent?, emitEvent: Boolean) {
    if (intent == null) return
    val action = intent.action
    var uri: Uri? = null
    if (action == Intent.ACTION_VIEW) {
      uri = intent.data
    } else if (action == Intent.ACTION_SEND) {
      uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
      } else {
        @Suppress("DEPRECATION")
        intent.getParcelableExtra(Intent.EXTRA_STREAM)
      }
    }
    if (uri?.scheme != "content") return
    val uriStr = uri.toString()
    if (emitEvent) {
      val ctx = reactHost?.currentReactContext
      if (ctx != null && ctx.hasActiveReactInstance()) {
        ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit("UnfoldIncomingUri", uriStr)
        return
      }
    }
    pendingSharedUri = uriStr
  }
}
