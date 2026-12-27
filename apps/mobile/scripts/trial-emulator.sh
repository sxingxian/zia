#!/usr/bin/env bash
# Opens the trial on a running emulator the way a person would: choose Singapore, download it, open the map,
# keep sharing when Zia is closed. Then closes it, walks about, and restarts the phone.
# With ONLY=ride it rides a pretend bus with Zia closed instead.
# With ONLY=look it stops at the globe; with ONLY=directions it walks a pretend way to someone, and stops there;
# with ONLY=sos it sends an SOS, without internet first, and answers a pretend one;
# with ONLY=over it is installed over an older app with an old map, which must become the new one;
# with ONLY=malaysia or hongkong it finds a place there and drives to it.
# Keeps screenshots and the log. Fails if the app crashed or the map did not open.
set -euo pipefail
app=studio.midnightpoetry.zia.trial
mkdir -p emulator
ONLY=${ONLY:-}
n=0
shot() { n=$((n + 1)); adb exec-out screencap -p > "emulator/$ONLY$n.png"; [ -s "emulator/$ONLY$n.png" ] || rm "emulator/$ONLY$n.png"; } # GitHub takes no empty file
finish() { shot || true; adb logcat -d >> "emulator/${ONLY}log.txt" || true; }
trap finish EXIT

# Prints the middle of whatever has this text or label, or nothing. With "last": the last one, as a switch comes after its text
where() {
  # it gives up while the screen is busy: without a new list there is no answer, never one from the list before
  adb shell 'rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml' > /dev/null 2>&1 || true
  adb exec-out 'cat /sdcard/ui.xml 2> /dev/null' | python3 -c '
import re, sys
want = re.compile(sys.argv[1])
at = None
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    a = dict(re.findall(r"([\w-]+)=\"([^\"]*)\"", node))
    if want.match(a.get("text", "")) or want.match(a.get("content-desc", "")):
        x0, y0, x1, y1 = map(int, re.findall(r"-?\d+", a["bounds"]))
        at = ((x0 + x1) // 2, (y0 + y1) // 2)
        if sys.argv[2:] != ["last"]: break
if at: print(*at)' "$@"
}

# Fails if the app crashed, or said one of these. Android's own tool for listing the screen crashes now and then too
clean() { ! grep -E "FATAL EXCEPTION|Fatal signal$2" "$1" | grep -v 'FATAL EXCEPTION: UiAutomation'; }

# Takes the app off the list of open apps, with the call Android's own list makes when it is swiped away there: a swipe
# by adb is often too slow for it. Then makes sure it is gone from there
away() {
  adb shell input keyevent 3; sleep 3
  adb shell dumpsys activity recents > emulator/open.txt
  adb shell am stack remove "$(grep -oE "Task\{[^ ]+ #[0-9]+ .*$app" emulator/open.txt | head -1 | grep -oE '#[0-9]+' | tr -d '#')"; sleep 5
  adb shell dumpsys activity recents > emulator/open.txt
  if grep -q "Task{.*$app" emulator/open.txt; then echo 'it could not be swiped away'; return 1; fi
  echo 'swiped away'
}

# Waits until it is on screen and has stopped moving (the keyboard pushes buttons about), then taps it
tap() {
  local at before=
  for _ in $(seq 1 40); do
    at=$(where "$@")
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
# maps wait for Wi-Fi, and now and then the emulator does not find its own
wifi() { for _ in $(seq 15); do adb shell cmd wifi status > emulator/wifi.txt; ! grep -q 'Wifi is connected' emulator/wifi.txt || return 0; sleep 2; done; return 1; }
wifi || { adb shell svc wifi disable; sleep 5; adb shell svc wifi enable; sleep 10; wifi; } || { adb shell cmd wifi connect-network AndroidWifi open; wifi; } || echo 'no Wi-Fi'
adb install -r apk/*.apk
adb logcat -G 16M # the walk is counted from the log
adb logcat -c

# --- A bus ride with Zia closed: ONLY=ride ---
# On an emulator of its own: ending an app that draws a map can take the emulator's graphics down with it.
if [ "$ONLY" = ride ]; then
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION ACCESS_BACKGROUND_LOCATION POST_NOTIFICATIONS; do adb shell pm grant "$app" "android.permission.$p"; done
page() { adb shell am start -a android.intent.action.VIEW -d "'zia://$1'" "$app" > /dev/null; }
page 'family/closed?space=trial'
tap 'Keep sharing$'
sleep 5; shot
page 'family/rides?space=trial'
tap 'Also when Zia is closed' last
sleep 10; shot
away; shot
# A pretend bus 7: five minutes at its first stop, then along the line with a halt at each stop
go() { adb emu geo fix "103.$1" 1.33 > /dev/null; sleep 5; }
notices() { adb shell dumpsys notification --noredact > emulator/notices.txt; grep -q "$1" emulator/notices.txt; }
rode() { adb logcat -d -s ReactNativeJS | grep -c 'sent while closed.*{"ride":{' || true; }
for _ in $(seq 60); do go 830000; done
asked=
for i in $(seq 0 117); do
  go $((830000 + i * 444))
  if [ $((i % 9)) = 0 ]; then go $((830000 + i * 444)); go $((830000 + i * 444 + 5)); go $((830000 + i * 444)); fi
  if [ -z "$asked" ] && notices 'Are you on bus 7'; then
    asked=1; before=$(rode); echo "asked at step $i; rides sent before the yes: $before"
    adb shell cmd statusbar expand-notifications; sleep 3; shot
    tap 'Yes, share ride'; sleep 5; shot
    notices 'Your family sees you on bus 7' || echo 'the notice did not change'
    adb shell cmd statusbar collapse
  fi
done
rides=$(rode); echo "rides sent: $rides, and $(adb logcat -d -s ReactNativeJS | grep -c 'sent while closed.*{"lon' || true) places"
notices 'on bus 7' && echo 'the notice is still there after the ride'
adb logcat -d > emulator/ridelog.txt
if [ -z "$asked" ] || [ "$before" != 0 ] || [ "$rides" -lt 2 ]; then echo 'the bus ride was not noticed, or shared too early'; exit 1; fi
clean emulator/ridelog.txt ''
exit
fi

# --- Installed over an older app, with an old map on the phone: ONLY=over ---
if [ "$ONLY" = over ]; then
page() { adb shell am start -a android.intent.action.VIEW -d "'zia://$1'" "$app" > /dev/null; }
notes() { adb shell cat "/data/data/$app/files/maps.json"; }
ask() { notes | python3 -c "import json,sys; s=json.load(sys.stdin); c=s['countries'].get('SG',{}); print($1)" 2> /dev/null || true; }
newest=$(gh api "repos/$GITHUB_REPOSITORY_OWNER/zia-maps/git/matching-refs/tags/sg-" --jq '.[].ref' | sed 's/.*sg-//' | sort -V | tail -1)
adb root; sleep 5; adb wait-for-device
adb uninstall "$app"
gh release download look-trial --pattern zia-map-trial.apk --dir old
adb install old/zia-map-trial.apk
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION ACCESS_BACKGROUND_LOCATION POST_NOTIFICATIONS; do adb shell pm grant "$app" "android.permission.$p"; done
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null
tap 'Choose your home country|Change home country'
tap 'Country, state or city'
adb shell input text Singapore; sleep 2
adb shell input keyevent 4
tap '.*City centre first'
tap 'Download, '
for _ in $(seq 60); do [ "$(ask "bool(c.get('version')) and bool(s['queue']) and all(i.get('done') for i in s['queue'])")" != True ] || break; sleep 5; done
adb shell am force-stop "$app"
mkdir -p phone; adb pull "/data/data/$app/files/maps.json" phone/ > /dev/null; adb pull "/data/data/$app/cache/maps" phone/ > /dev/null
python3 apps/mobile/scripts/age-map.py phone
owner=$(adb shell stat -c %U:%G "/data/data/$app/files/maps.json" | tr -d '\r')
adb shell rm -r "/data/data/$app/cache/maps"
adb push phone/maps "/data/data/$app/cache/" > /dev/null; adb push phone/maps.json "/data/data/$app/files/" > /dev/null
adb shell "chown -R $owner /data/data/$app/cache/maps /data/data/$app/files/maps.json; restorecon -R /data/data/$app"
echo "before: $(ask "c['version']"), and the newest is $newest"
adb install -r apk/*.apk # as a person does it
page map
[ -z "$(where 'Keep sharing$')" ] || tap 'Keep sharing$'
for _ in $(seq 40); do
  [ "$(ask "c['version']")" != "$newest" ] || break
  [ -z "$(where 'Show it$')" ] || { shot; tap 'Show it$'; } # it came while the map was open
  sleep 5
done
echo "after: $(ask "c['version']")"; sleep 20; shot
page maps; sleep 10; adb shell input swipe 500 1900 500 300; sleep 5; shot
[ "$(ask "c['version']")" = "$newest" ] || { echo 'the new map did not come'; exit 1; }
adb logcat -d > emulator/overlog.txt
clean emulator/overlog.txt '|ReactNativeJS.*(map:|map tile)'
exit
fi

# the SOS button is held, not tapped
hold() { local at; for _ in $(seq 60); do at=$(where 'SOS$'); [ -z "$at" ] || break; sleep 2; done; [ -n "$at" ] || { echo 'no SOS button'; return 1; }; echo "hold at $at for $1 ms"; adb shell input swipe $at $at "$1"; }
sees() { for _ in $(seq 30); do [ -z "$(where "$1")" ] || { echo "saw: $1"; return; }; sleep 2; done; echo "never saw: $1"; return 1; }

adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null
tap 'Choose your home country|Change home country'
tap 'Country, state or city' # the hint in the search box
abroad='' home=Singapore first='City centre first'
case "$ONLY" in
  malaysia) abroad='101.7117 3.1579' home=Malaysia first='Kuala Lumpur first' word='b a t u %s c a v e s' goal='Batu Caves.*' ;; # from beside the Petronas towers
  hongkong) abroad='114.1582 22.2820' home='Hong%sKong' word='f e r r y' goal='.*Ferry.*' ;; # from Central
esac
adb shell input text "$home"
sleep 2; shot
adb shell input keyevent 4 # puts the keyboard away
tap ".*$first"
tap 'Download, '
sleep 8; shot
# still there twice, five seconds apart: a slow emulator may just have reported the screen before
if [ -n "$(where 'Download, ')" ] && sleep 5 && [ -n "$(where 'Download, ')" ]; then echo 'the first tap on Download did nothing'; tap 'Download, ' || true; fi
[ -z "$(where 'Use mobile data')" ] || tap 'Use mobile data'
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
tap 'Not now' # whether this phone rings for an SOS: the question covers the family
if [ -n "$abroad" ]; then
  tap 'Find a place'; sleep 5; shot
  tap 'Get them, '
  # up to 211 MB; the search opens by itself once they are here
  for _ in $(seq 20); do
    sleep 30
    if [ -n "$(where 'Name, street or postcode|Find a place$' last)" ] && [ -z "$(where 'Stop$|Try again')" ]; then break; fi
    if [ -n "$(where 'Try again')" ]; then tap 'Try again'; fi
  done
  shot
  # shellcheck disable=SC2086
  adb emu geo fix $abroad
  for _ in $(seq 40); do ! adb logcat -d -s ReactNativeJS | grep 'names: ' || break; sleep 5; done # busy opening them, it drops keys
  # shellcheck disable=SC2086
  type_in $word; sleep 20; shot
  # shellcheck disable=SC2086
  tap "$goal"; adb emu geo fix $abroad; tap 'Drive, [0-9].*'; sleep 30; shot
  tap 'Steps'; sleep 5; shot
  tap 'Hide steps'; tap 'Start$'; sleep 60; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|way:|places:|roads:)'
  exit
fi
if [ "$ONLY" = sos ]; then
  # on the home screen: a map that is loading stops this machine for a minute at a time, and `input` then holds the finger down for seconds
  adb shell am force-stop "$app"
  adb shell am start -a android.intent.action.VIEW -d 'zia://home' "$app" > /dev/null; sleep 20
  hold 300; shot; sleep 5
  adb logcat -d -s ReactNativeJS | grep 'trial: button let go'
  if adb logcat -d -s ReactNativeJS | grep -q "'trial: sos', 'start'"; then echo 'a short touch sent it'; exit 1; fi
  adb shell cmd connectivity airplane-mode enable; sleep 5
  hold 1800; sees 'Not sent yet.*'; shot
  adb shell cmd connectivity airplane-mode disable
  sees 'Your family knows'; shot; sees 'On the way.*'; shot
  tap 'Dim screen'; sleep 3; shot; adb shell input tap 500 900; sleep 3
  # behind other apps it goes on saying where this phone is
  adb shell input keyevent 3; sleep 5
  for i in $(seq 9); do adb emu geo fix 103.85 "1.29$i" > /dev/null; sleep 5; done
  adb shell dumpsys notification --noredact > emulator/notices.txt
  grep -q 'Your SOS is on' emulator/notices.txt || { echo 'the notice is not there'; exit 1; }
  n1=$(adb logcat -d -s ReactNativeJS | grep -c 'trial: sent while closed' || true); echo "places from behind: $n1, SOS service: $(adb logcat -d | grep -c "Finished task 'zia.sos'" || true)"
  if [ "$n1" -lt 2 ]; then exit 1; fi
  adb shell cmd statusbar expand-notifications; sleep 5; shot; adb shell cmd statusbar collapse
  adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null
  tap 'I.m safe'; sleep 5; shot
  sees 'Lena needs help'; shot
  adb shell dumpsys notification --noredact > emulator/notices.txt
  grep -q 'SOS from Lena' emulator/notices.txt || { echo 'no alarm'; exit 1; }
  grep -E "mId='sos'.*" emulator/notices.txt | grep -m1 -oE 'mSound=[^,]*|mAudioAttributes=[^,]*USAGE[A-Z_]*|mImportance=[0-9]' || true
  adb shell cmd statusbar expand-notifications; sleep 5; shot; adb shell cmd statusbar collapse
  tap 'Lena needs help'; tap 'I.m coming'; sleep 5; shot
  adb shell am force-stop com.google.android.apps.maps; adb shell am force-stop com.android.chrome
  adb shell am start -n "$(adb shell cmd package resolve-activity --brief "$app" | tail -1)" > /dev/null; sleep 90; shot # her red ring, once the map is there
  adb shell pidof "$app"
  for _ in $(seq 90); do [ -z "$(where 'Lena is safe')" ] || break; sleep 3; done
  sees 'Lena is safe'; shot; tap 'Done'
  # the map rests behind another screen, and draws again afterwards
  adb shell am start -a android.intent.action.VIEW -d 'zia://numbers' "$app" > /dev/null; sees 'Emergency numbers'; adb shell input keyevent 4; sleep 5
  tap 'Zoom out'; sleep 60; shot
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|sos:|push:)'
  exit
fi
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
  tap 'UE Square.*'; tap 'MRT and bus, [0-9].*'; sleep 30; shot # with the pretend bus times
  tap 'Back'; tap 'Find a place'; type_in a n g %s m o %s k i o %s h u b; sleep 10; shot
  tap 'Ang Mo Kio Hub.*|AMK Hub.*'; tap 'MRT and bus, [0-9].*'; sleep 30; shot # never between midnight and 5:30: no trains
  tap 'Steps$'; sleep 5; shot
  tap 'Start$'; sleep 60; shot
  for _ in 1 2 3 4 5 6 7 8; do if tap 'I.m on the train'; then break; fi; done # once the pretend walk is at the station
  sleep 30; shot
  tap 'I.m at .*'; sleep 30; shot # changing trains, or out in the street
  tap 'End$'
  for _ in 1 2 3 4 5 6 7 8 9; do if [ -n "$(where 'Earth$')" ]; then break; fi; tap 'Zoom out'; done # a place can be looked for from the globe too
  sleep 30; shot
  tap 'Find a place'; type_in l i b r a r y; sleep 10; shot
  tap '.*Library.*'; tap 'Walk, [0-9].*'; sleep 45; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|way:|places:)'
  exit
fi
tap 'Close'
tap 'Zoom out'; tap 'Zoom out'
sleep 30; shot
tap 'Buses' # the pretend ones: the nearest stops, then the times at one
sleep 45
[ -z "$(where 'Not on it')" ] || tap 'Not on it' # Zia may have noticed the pretend bus, and its question covers the list
# the question whether you are on a bus leaves by itself, and the buttons move down with it: the tap may have missed
if [ -z "$(where 'Buses near you')" ]; then tap 'Buses'; sleep 45; fi
shot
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
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|globe:)'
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
away; shot
walk 5
away=$(sent); echo "and swiped away: $((away - behind))"
adb shell cmd statusbar expand-notifications; sleep 5; shot
adb logcat -d > emulator/log.txt
if [ "$behind" -lt 2 ] || [ "$away" -le "$behind" ]; then echo 'places are not sent while Zia is closed'; exit 1; fi
# the app's own lines only: Android's "munmap: Invalid argument" is no failure of the map
clean emulator/log.txt '|ReactNativeJS.*(map:|map tile)'

# After a restart Android itself decides how often a closed app hears where it is, so this only reports
adb reboot
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 3; done
sleep 60
walk 6
echo "after a restart: $(sent)"
