package studio.midnightpoetry.roads

import com.valhalla.valhalla.Valhalla
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.zip.GZIPInputStream

class ZiaRoadsModule : Module() {
  private var finder: Valhalla? = null
  private var opened: String? = null

  override fun definition() = ModuleDefinition {
    Name("ZiaRoads")

    // config: Valhalla's settings with the folder of the roads. The answer is Valhalla's JSON; it fails when there is no way.
    AsyncFunction("route") { config: String, question: String ->
      open(config).routeRaw(question)
    }

    // what each stretch of a way is: its kind of road, its lanes, its side of the traffic
    AsyncFunction("trace") { config: String, question: String ->
      open(config).traceAttributesRaw(question)
    }

    // the names of places in one packed file
    AsyncFunction("names") { path: String ->
      GZIPInputStream(File(path).inputStream()).bufferedReader().use { it.readText() }
    }

    // before the roads are removed or replaced
    AsyncFunction("close") { close() }

    OnDestroy { close() }
  }

  @Synchronized
  private fun open(config: String): Valhalla {
    finder?.let { if (config == opened) return it }
    close()
    // It wants a file. The settings in it name no server, so nothing is ever fetched
    val file = File(requireNotNull(appContext.reactContext).cacheDir, "roads.json").apply { writeText(config) }
    return Valhalla(file.path).also { finder = it; opened = config }
  }

  @Synchronized
  private fun close() {
    finder?.close()
    finder = null
    opened = null
  }
}
