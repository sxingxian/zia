package studio.midnightpoetry.lock

import android.app.Activity
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

object ZiaLock {
  init { System.loadLibrary("zia_lock") }

  @JvmStatic external fun ask(path: String, question: String): String
}

private const val NEW = 7201
private const val OLD = 7202
private const val BOTH = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

class ZiaLockModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private var asked: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("ZiaLock")

    // One question and its answer, both JSON (rust/src/lib.rs). The keys lie where Android's own backup never looks:
    // two phones with the same keys would break the lock
    AsyncFunction("ask") { question: String -> ZiaLock.ask(Backup.lock(context), question) }

    // Android's own file picker: a place for the backup, or a backup that is there. Null: nothing was chosen
    AsyncFunction("newFile") { name: String, promise: Promise ->
      pick(NEW, Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, name), promise)
    }
    AsyncFunction("oldFile") { promise: Promise -> pick(OLD, Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*"), promise) }
    OnActivityResult { _, r ->
      if (r.requestCode != NEW && r.requestCode != OLD) return@OnActivityResult
      val uri = r.data?.data
      if (r.resultCode != Activity.RESULT_OK || uri == null) asked?.resolve(null)
      else {
        if (r.requestCode == NEW) runCatching { context.contentResolver.takePersistableUriPermission(uri, BOTH) }
        asked?.resolve(uri.toString())
      }
      asked = null
    }
    AsyncFunction("copyIn") { uri: String, path: String ->
      requireNotNull(context.contentResolver.openInputStream(Uri.parse(uri))).use { from -> File(path).outputStream().use { from.copyTo(it) } }
    }

    AsyncFunction("plan") { uri: String?, photos: Boolean, me: String -> Backup.plan(context, uri, photos, me) }
    AsyncFunction("backUp") { Backup.run(context) }
    AsyncFunction("state") { Backup.state(context) }
  }

  private fun pick(which: Int, what: Intent, promise: Promise) {
    asked?.resolve(null)
    asked = promise
    try {
      requireNotNull(appContext.currentActivity).startActivityForResult(what.addCategory(Intent.CATEGORY_OPENABLE).addFlags(BOTH or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), which)
    } catch (e: Exception) {
      asked = null
      promise.reject(CodedException("ERR_PICK", "This phone has no file picker.", e))
    }
  }
}
