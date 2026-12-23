#!/usr/bin/env bash
# Opens the speed trial on a running emulator and keeps screenshots and the log. Fails if the app crashed.
set -euo pipefail
app=studio.midnightpoetry.zia.trial
mkdir -p emulator
adb install -r apps/mobile/android/app/build/outputs/apk/release/*.apk
adb logcat -c
adb shell am start -W -a android.intent.action.VIEW -d zia://map-trial "$app"
for i in 1 2 3; do
  sleep 20
  adb exec-out screencap -p > "emulator/$i.png"
done
adb logcat -d > emulator/log.txt
adb shell pidof "$app"
! grep -E "FATAL EXCEPTION|Fatal signal|could not (start|open)" emulator/log.txt
