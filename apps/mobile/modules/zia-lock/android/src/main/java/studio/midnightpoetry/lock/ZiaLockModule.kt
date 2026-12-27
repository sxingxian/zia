package studio.midnightpoetry.lock

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

object ZiaLock {
  init { System.loadLibrary("zia_lock") }

  @JvmStatic external fun ask(path: String, question: String): String
}

class ZiaLockModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ZiaLock")

    // One question and its answer, both JSON (rust/src/lib.rs). The keys lie where Android's own backup never looks:
    // two phones with the same keys would break the lock
    AsyncFunction("ask") { question: String ->
      ZiaLock.ask(File(requireNotNull(appContext.reactContext).noBackupFilesDir, "lock.db").path, question)
    }
  }
}
