package studio.midnightpoetry.phone

import android.content.Context
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// For the ride test only: how full the battery is, finer than whole percents, and whether the phone is asleep
class ZiaPhoneModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ZiaPhone")

    Function("state") {
      val context = requireNotNull(appContext.reactContext)
      val battery = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      val charge = battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER) // µAh; not every phone has it
      mapOf(
        "mah" to if (charge > 0) charge / 1000.0 else null,
        "level" to battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY),
        "charging" to battery.isCharging,
        "screen" to power.isInteractive,
        "saver" to power.isPowerSaveMode,
        "doze" to (power.isDeviceIdleMode || (Build.VERSION.SDK_INT >= 33 && power.isDeviceLightIdleMode)),
      )
    }
  }
}
