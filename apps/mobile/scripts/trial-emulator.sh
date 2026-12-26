#!/usr/bin/env bash
# Opens the trial on a running emulator the way a person would: choose Singapore, download it, open the map,
# keep sharing when Zia is closed. Then closes it, walks about, and restarts the phone.
# With ONLY=look it stops at the globe; with ONLY=directions it walks a pretend way to someone, and stops there.
# Keeps screenshots and the log. Fails if the app crashed or the map did not open.
set -euo pipefail
app=studio.midnightpoetry.zia.trial
mkdir -p emulator
n=0
shot() { n=$((n + 1)); adb exec-out screencap -p > "emulator/$n.png"; }
finish() { shot; adb logcat -d >> emulator/log.txt; }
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

# Letter by letter, once the keyboard is up: Android drops keys that a busy app does not take within seconds
type_in() { sleep 20; for k in "$@"; do adb shell input text "$k"; sleep 4; done; }

# the emulator is slow, and "Pixel Launcher isn't responding" would cover the app
adb shell settings put global hide_error_dialogs 1
adb shell am force-stop com.google.android.apps.nexuslauncher
sleep 60 # just after starting, Android's own system screens hang and restart, and taps get lost
adb install -r apk/*.apk
adb logcat -G 16M # the walk is counted from the log
adb logcat -c
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null
tap 'Choose your home country|Change home country'
tap 'Country, state or city' # the hint in the search box
adb shell input text Singapore
sleep 2; shot
adb shell input keyevent 4 # puts the keyboard away
tap '.*City centre first'
tap 'Download, '
sleep 8; shot
# still there twice, five seconds apart: a slow emulator may just have reported the screen before
if [ -n "$(where 'Download, ')" ] && sleep 5 && [ -n "$(where 'Download, ')" ]; then echo 'the first tap on Download did nothing'; tap 'Download, ' || true; fi
tap 'Open the map'
tap 'Keep sharing$'; sleep 3; shot
tap 'Open settings'
tap 'While using the app'
sleep 5; shot
tap 'Allow all the time'
sleep 2; shot
adb shell input keyevent 4
tap 'Allow$' # the notice
sleep 60; shot
tap 'Grandpa, ' # the pretend family: fly to him, with his card open. He has a photo
sleep 60; shot
if [ "${ONLY:-}" = directions ]; then
  tap 'Directions$'; sleep 5; shot
  tap 'Get them, '; sleep 10; shot
  # 41 MB take minutes on a machine this slow. Then a way is found, on the phone itself
  for _ in 1 2 3 4; do
    if tap 'Walk, [0-9]'; then break; fi
    shot
    if [ -n "$(where 'Try again')" ]; then tap 'Try again'; fi # this machine loses its connection now and then
  done
  sleep 30; shot
  tap 'Steps'; sleep 5; shot
  tap 'Hide steps'
  tap 'Start$'; sleep 45; shot
  sleep 60; shot
  tap 'End$'; tap 'Find a place'
  type_in l i b r a r y; sleep 10; shot # above the keyboard
  tap '.*Library.*'; tap 'Save to your places'; sleep 30; shot
  tap 'Back'; tap 'Find a place'; type_in u e %s s q; sleep 10; shot
  tap 'UE Square.*'; tap 'Bus, [0-9].*'; sleep 30; shot # with the pretend bus times
  tap 'Tell my family'; tap 'Start$'; sleep 60; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  ! grep -E "FATAL EXCEPTION|Fatal signal|ReactNativeJS.*(map:|map tile|way:|places:)" emulator/log.txt
  exit
fi
tap 'Close'
tap 'Zoom out'; tap 'Zoom out'
sleep 30; shot
tap 'Buses' # the pretend ones: the nearest stops, then the times at one
sleep 45; shot
tap 'Opposite High Street Centre'
sleep 45; shot
tap 'I.m on bus' # share a ride, look at it, and end it
tap 'Yes, share ride'
sleep 45; shot
tap 'I got off'
tap 'Hide buses'
tap 'Lena, ' # she is on a pretend bus most of the time
sleep 60; shot
tap 'Close'
adb shell input swipe 540 1500 540 700 3000 # one finger up: look towards the horizon
sleep 20
shot
for _ in 1 2 3 4 5 6 7; do tap 'Zoom out'; done # to the globe
sleep 60; shot
adb shell pidof "$app"
if [ "${ONLY:-}" = look ]; then
  adb logcat -d > emulator/log.txt
  ! grep -E "FATAL EXCEPTION|Fatal signal|ReactNativeJS.*(map:|map tile|globe:)" emulator/log.txt
  exit
fi

# --- Zia closed ---
sent() { adb logcat -d -s ReactNativeJS | grep -c 'trial: sent while closed' || true; }
lat=1290000
walk() { # minutes; about 1.3 m a second
  for _ in $(seq 1 $(($1 * 6))); do lat=$((lat + 120)); adb emu geo fix 103.850000 "${lat:0:1}.${lat:1}" > /dev/null; sleep 10; done
}
adb shell input keyevent 3
adb shell cmd statusbar expand-notifications; sleep 5; shot
# asked of Android itself: the list of what is on screen often fails on a machine this slow
adb shell dumpsys notification --noredact > emulator/notices.txt
grep -q 'Sharing with The Tans' emulator/notices.txt || { echo 'the notice is not there'; exit 1; }
adb shell cmd statusbar collapse
walk 5
behind=$(sent); echo "sent from behind: $behind"
adb shell input keyevent 187; sleep 5; shot
adb shell input swipe 540 1200 540 100 200; sleep 5; shot # swiped away
walk 5
away=$(sent); echo "and swiped away: $((away - behind))"
adb shell cmd statusbar expand-notifications; sleep 5; shot
adb logcat -d > emulator/log.txt
if [ "$behind" -lt 2 ] || [ "$away" -le "$behind" ]; then echo 'places are not sent while Zia is closed'; exit 1; fi
# the app's own lines only: Android's "munmap: Invalid argument" is no failure of the map
! grep -E "FATAL EXCEPTION|Fatal signal|ReactNativeJS.*(map:|map tile)" emulator/log.txt

# After a restart Android itself decides how often a closed app hears where it is, so this only reports
adb reboot
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 3; done
sleep 60
walk 6
echo "after a restart: $(sent)"
