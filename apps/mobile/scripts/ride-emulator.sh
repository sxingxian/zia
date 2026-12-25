#!/usr/bin/env bash
# The ride test on an emulator: start it, turn the screen off, ride 7 minutes, stand still, close the app, ride again.
# Fails if exact places did not start by themselves both times, or were silent.
set -euo pipefail
app=studio.midnightpoetry.zia.ridetest
mkdir -p emulator
n=0
shot() { n=$((n + 1)); adb exec-out screencap -p > "emulator/ride-$n.png"; }
finish() { shot; adb logcat -d > emulator/ride-log.txt; adb shell dumpsys jobscheduler "$app" > emulator/ride-jobs.txt || true; }
trap finish EXIT
where() {
  adb shell 'rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml' > /dev/null 2>&1 || true
  adb exec-out 'cat /sdcard/ui.xml 2> /dev/null' | python3 -c '
import re, sys
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    a = dict(re.findall(r"([\w-]+)=\"([^\"]*)\"", node))
    if re.match(sys.argv[1], a.get("text", "")) or re.match(sys.argv[1], a.get("content-desc", "")):
        x0, y0, x1, y1 = map(int, re.findall(r"-?\d+", a["bounds"]))
        print((x0 + x1) // 2, (y0 + y1) // 2)
        break' "$1"
}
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
lat=1290000
go() { # minutes, millionths of a degree each 5 s
  local until=$(($(date +%s) + $1 * 60))
  while [ "$(date +%s)" -lt "$until" ]; do lat=$((lat + $2)); adb emu geo fix 103.850000 "${lat:0:1}.${lat:1}" > /dev/null; sleep 5; done
}
last() { adb logcat -d -s ReactNativeJS | grep -o 'ride-test: .*' | tail -1; }

adb shell settings put global hide_error_dialogs 1
adb shell am force-stop com.google.android.apps.nexuslauncher
sleep 60
adb install -r apk/*.apk
adb logcat -G 16M; adb logcat -c
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null
tap 'Start$'; sleep 3
tap 'While using the app'; sleep 5
tap 'Allow all the time'; sleep 2
adb shell input keyevent 4
tap 'Allow$'; sleep 5; shot
adb shell dumpsys battery unplug
adb shell input keyevent 26 # the screen goes off
sleep 2; adb shell dumpsys power | grep -m1 mWakefulness=
echo 'still'; go 4 0; last
echo 'ride 1'; go 7 400; last # about 9 m a second
echo 'still'; go 5 0; last
adb shell input keyevent 26; sleep 2; adb shell input keyevent 82; sleep 3; shot
adb shell input keyevent 187; sleep 5; adb shell input swipe 540 1200 540 100 200; sleep 5; shot # swiped away
adb shell input keyevent 26
echo 'ride 2, swiped away'; go 8 400
last | tee emulator/ride-sum.txt
last | sed 's/^ride-test: //' | python3 -c '
import json, sys
rides = [r for r in json.load(sys.stdin)["rides"] if r["minutes"] >= 3]
ok = len(rides) >= 2 and all(r["places"] >= r["due"] * 0.8 and r["gap"] <= 40 for r in rides)
sys.exit(0 if ok else "exact places did not come both times")'
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null; sleep 5
adb shell input keyevent 82
tap 'End$'; sleep 5; shot
