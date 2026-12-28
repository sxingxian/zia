package studio.midnightpoetry.send

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.CalendarContract
import android.provider.CalendarContract.Events

// Another app wants to add an event: its words go into Zia's own link for a new plan (src/plans/link.ts), where someone
// looks at them and saves them. Any app can call this, so nothing but these few words is read.
class AddActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try { open() } catch (e: RuntimeException) { /* what another app put in could not be read */ }
    finish()
  }

  private fun open() {
    val to = Uri.Builder().scheme("zia").authority("plan")
    for ((name, key) in listOf("title" to Events.TITLE, "place" to Events.EVENT_LOCATION, "note" to Events.DESCRIPTION)) {
      intent.getStringExtra(key)?.let { to.appendQueryParameter(name, it.take(1000)) }
    }
    for ((name, key) in listOf("begin" to CalendarContract.EXTRA_EVENT_BEGIN_TIME, "finish" to CalendarContract.EXTRA_EVENT_END_TIME)) {
      val at = intent.getLongExtra(key, 0)
      if (at > 0) to.appendQueryParameter(name, at.toString())
    }
    if (intent.getBooleanExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, false)) to.appendQueryParameter("whole", "1")
    startActivity(Intent(Intent.ACTION_VIEW, to.build()).setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}
