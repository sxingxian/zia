package studio.midnightpoetry.roads

import com.valhalla.valhalla.ValhallaActor
import com.valhalla.valhalla.http.ValhallaHttpClient
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class ZiaRoadsModule : Module() {
  private var actor: ValhallaActor? = null
  private var opened: String? = null

  override fun definition() = ModuleDefinition {
    Name("ZiaRoads")

    // config: Valhalla's settings with the folder of the roads. The answer is Valhalla's JSON, also when it finds nothing.
    AsyncFunction("route") { config: String, question: String ->
      open(config).route(question)
    }

    // before the roads are removed or replaced
    AsyncFunction("close") { close() }

    OnDestroy { close() }
  }

  @Synchronized
  private fun open(config: String): ValhallaActor {
    actor?.let { if (config == opened) return it }
    close()
    // The settings name no server, so the client it insists on is never used
    val file = File(requireNotNull(appContext.reactContext).cacheDir, "roads.json").apply { writeText(config) }
    return ValhallaActor(file.path, ValhallaHttpClient()).also { actor = it; opened = config }
  }

  @Synchronized
  private fun close() {
    actor?.close()
    actor = null
    opened = null
  }
}
