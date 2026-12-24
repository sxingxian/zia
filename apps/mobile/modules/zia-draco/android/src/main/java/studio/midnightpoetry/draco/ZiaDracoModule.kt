package studio.midnightpoetry.draco

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ZiaDracoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ZiaDraco")

    AsyncFunction("unpack") { bin: ByteArray, specs: List<Int>, cx: Double, cz: Double ->
      unpack(bin, specs.toIntArray(), cx, cz)
    }
  }

  private external fun unpack(bin: ByteArray, specs: IntArray, cx: Double, cz: Double): ByteArray

  companion object {
    init { System.loadLibrary("zia_draco") }
  }
}
