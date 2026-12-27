package studio.midnightpoetry.send

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ZiaSendModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ZiaSend")

    // uri: a content address of the app's own file. Only the app that is chosen may read it
    AsyncFunction("send") { uri: String, text: String ->
      val file = Uri.parse(uri)
      require(file.scheme == "content")
      val intent = Intent(Intent.ACTION_SEND).apply {
        type = "image/jpeg"
        putExtra(Intent.EXTRA_STREAM, file)
        putExtra(Intent.EXTRA_TEXT, text)
        clipData = ClipData.newRawUri(null, file)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      appContext.throwingActivity.startActivity(Intent.createChooser(intent, null))
    }
  }
}
