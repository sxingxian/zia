#!/usr/bin/env bash
# Opens the trial on a running emulator the way a person would: choose Singapore, download it, open the map.
# Keeps screenshots and the log. Fails if the app crashed or the map did not open.
set -euo pipefail
app=studio.midnightpoetry.zia.trial
mkdir -p emulator
n=0
shot() { n=$((n + 1)); adb exec-out screencap -p > "emulator/$n.png"; }
finish() { shot; adb logcat -d > emulator/log.txt; }
trap finish EXIT

# Waits until something with this text or label is on screen, then taps it
tap() {
  local at
  for _ in $(seq 1 40); do
    adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
    at=$(adb exec-out cat /sdcard/ui.xml | python3 -c '
import re, sys
want = re.compile(sys.argv[1])
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    a = dict(re.findall(r"([\w-]+)=\"([^\"]*)\"", node))
    if want.match(a.get("text", "")) or want.match(a.get("content-desc", "")):
        x0, y0, x1, y1 = map(int, re.findall(r"-?\d+", a["bounds"]))
        print((x0 + x1) // 2, (y0 + y1) // 2)
        break' "$1")
    # shellcheck disable=SC2086
    if [ -n "$at" ]; then adb shell input tap $at; return; fi
    sleep 3
  done
  echo "never saw: $1"; return 1
}

# the emulator is slow, and "Pixel Launcher isn't responding" would cover the app
adb shell settings put global hide_error_dialogs 1
adb shell am force-stop com.google.android.apps.nexuslauncher
adb install -r apk/*.apk
adb logcat -c
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null
tap 'Choose your home country|Change home country'
tap 'Search countries'
adb shell input text Singapore
sleep 2; shot
adb shell input keyevent 4 # puts the keyboard away
tap '.*City centre first'
tap 'Download, '
sleep 5; shot
tap 'Open the map'
sleep 45; shot
tap 'Zoom out'; tap 'Zoom out'
sleep 30; shot
adb shell input swipe 540 1500 540 700 400
sleep 20
adb shell pidof "$app"
adb logcat -d > emulator/log.txt
! grep -E "FATAL EXCEPTION|Fatal signal|map:|map tile" emulator/log.txt
