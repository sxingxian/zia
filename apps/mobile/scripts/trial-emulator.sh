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

# Prints the middle of whatever has this text or label, or nothing
where() {
  # it gives up while the screen is busy: without a new list there is no answer, never one from the list before
  adb shell 'rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml' > /dev/null 2>&1 || true
  adb exec-out 'cat /sdcard/ui.xml 2> /dev/null' | python3 -c '
import re, sys
want = re.compile(sys.argv[1])
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    a = dict(re.findall(r"([\w-]+)=\"([^\"]*)\"", node))
    if want.match(a.get("text", "")) or want.match(a.get("content-desc", "")):
        x0, y0, x1, y1 = map(int, re.findall(r"-?\d+", a["bounds"]))
        print((x0 + x1) // 2, (y0 + y1) // 2)
        break' "$1"
}

# Waits until it is on screen and has stopped moving (the keyboard pushes buttons about), then taps it
tap() {
  local at before=
  for _ in $(seq 1 40); do
    at=$(where "$1")
    # shellcheck disable=SC2086
    if [ -n "$at" ] && [ "$at" = "$before" ]; then echo "tap $1 at $at"; adb shell input tap $at; return; fi
    before=${at:-$before}
    sleep 2
  done
  echo "never saw: $1"; return 1
}

# the emulator is slow, and "Pixel Launcher isn't responding" would cover the app
adb shell settings put global hide_error_dialogs 1
adb shell am force-stop com.google.android.apps.nexuslauncher
sleep 60 # just after starting, Android's own system screens hang and restart, and taps get lost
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
sleep 8; shot
# still there twice, five seconds apart: a slow emulator may just have reported the screen before
if [ -n "$(where 'Download, ')" ] && sleep 5 && [ -n "$(where 'Download, ')" ]; then echo 'the first tap on Download did nothing'; tap 'Download, ' || true; fi
tap 'Open the map'
sleep 60; shot
tap 'Grandpa, ' # the pretend family: fly to him, with his card open. He has a photo
sleep 60; shot
tap 'Close'
tap 'Zoom out'; tap 'Zoom out'
sleep 30; shot
tap 'Buses' # the pretend ones: the nearest stops, then the times at one
sleep 45; shot
tap 'Trial stop A'
sleep 45; shot
tap 'I.m on bus' # share a ride, look at it, and end it
tap 'Yes, share ride'
sleep 45; shot
tap 'I got off'
tap 'Hide buses'
tap 'Lena, ' # she is on a pretend bus most of the time
sleep 60; shot
tap 'Close'
adb shell input swipe 540 1500 540 700 3000
sleep 20
shot
for _ in 1 2 3 4 5 6 7; do tap 'Zoom out'; done # to the globe
sleep 60; shot
adb shell pidof "$app"
adb logcat -d > emulator/log.txt
# the app's own lines only: Android's "munmap: Invalid argument" is no failure of the map
! grep -E "FATAL EXCEPTION|Fatal signal|ReactNativeJS.*(map:|map tile)" emulator/log.txt
