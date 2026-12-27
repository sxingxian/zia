package studio.midnightpoetry.lock

import android.content.Context
import android.net.Uri
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

// The chat backup: one file, locked on this phone, in a place that the person chose with Android's own file picker, such as
// their Google Drive. Each night on Wi-Fi while charging, also when Zia is closed. The lock does the work (Ask::Save)
object Backup {
  private fun notes(c: Context) = c.getSharedPreferences("zia.backup", Context.MODE_PRIVATE)
  private val turn = Any()

  fun lock(c: Context) = File(c.noBackupFilesDir, "lock.db").path

  fun plan(c: Context, uri: String?, photos: Boolean, me: String) {
    val work = WorkManager.getInstance(c)
    if (uri == null) {
      work.cancelUniqueWork("zia.backup")
      notes(c).getString("uri", null)?.let { old -> runCatching { c.contentResolver.releasePersistableUriPermission(Uri.parse(old), 3) } }
      return notes(c).edit().clear().apply()
    }
    notes(c).edit().putString("uri", uri).putString("me", me).putBoolean("photos", photos).apply()
    val night = Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).setRequiresCharging(true).build()
    work.enqueueUniquePeriodicWork("zia.backup", ExistingPeriodicWorkPolicy.UPDATE,
      PeriodicWorkRequestBuilder<Night>(1, TimeUnit.DAYS).setConstraints(night).setInitialDelay(6, TimeUnit.HOURS).build())
  }

  fun state(c: Context): String? {
    val n = notes(c)
    val uri = n.getString("uri", null) ?: return null
    return JSONObject().put("uri", uri).put("me", n.getString("me", "")).put("drive", Uri.parse(uri).authority?.startsWith("com.google.android.apps.docs") == true)
      .put("photos", n.getBoolean("photos", false)).put("at", n.getLong("at", 0)).put("bytes", n.getLong("bytes", 0)).put("failed", n.getBoolean("failed", false)).toString()
  }

  // Photos and files of the chat as the app keeps them (moments/files.ts, papers/disk.ts), under names that say where they belong
  private fun along(c: Context, me: String): JSONArray {
    val all = JSONArray()
    fun put(name: String, f: File) { all.put(JSONObject().put("name", name).put("path", f.path)) }
    File(c.filesDir, "chat/$me").listFiles()?.filter { it.name.endsWith(".jpg") }?.forEach { put(it.name, it) }
    File(c.filesDir, "files/$me").listFiles()?.forEach { one -> one.listFiles()?.firstOrNull { it.name != "half" }?.let { put("${one.name}.file", it) } }
    return all
  }

  fun run(c: Context): Boolean = synchronized(turn) {
    val n = notes(c)
    val uri = n.getString("uri", null) ?: return true
    val me = n.getString("me", null) ?: return true
    val made = File(c.noBackupFilesDir, "backup.made")
    try {
      val ask = JSONObject().put("do", "save").put("to", made.path).put("user", me)
      if (n.getBoolean("photos", false)) ask.put("files", along(c, me))
      val said = JSONObject(ZiaLock.ask(lock(c), ask.toString()))
      check(!said.has("fault")) { said.getString("fault") }
      checkNotNull(c.contentResolver.openOutputStream(Uri.parse(uri), "wt")).use { to -> made.inputStream().use { it.copyTo(to) } }
      n.edit().putLong("at", System.currentTimeMillis()).putLong("bytes", made.length()).putBoolean("failed", false).apply()
      true
    } catch (e: Exception) {
      n.edit().putBoolean("failed", true).apply()
      false
    } finally { made.delete() }
  }
}

class Night(c: Context, p: WorkerParameters) : Worker(c, p) {
  override fun doWork(): Result = if (Backup.run(applicationContext)) Result.success() else if (runAttemptCount < 3) Result.retry() else Result.failure()
}
