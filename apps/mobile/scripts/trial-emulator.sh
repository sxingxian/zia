#!/usr/bin/env bash
# Opens the trial on a running emulator the way a person would: choose Singapore, download it, open the map,
# keep sharing when Zia is closed. Then closes it, walks about, and restarts the phone.
# With ONLY=ride it rides a pretend bus with Zia closed instead.
# With ONLY=flat it does with the 2D map what a family does with the map: people, buses, the way to someone, and then 3D instead.
# With ONLY=look it stops at the globe, after changing to Light 3D and back; with ONLY=directions it walks a pretend way to someone, and stops there;
# with ONLY=chat it writes messages, also without internet;
# with ONLY=plans it plans something, also without internet, and waits for a reminder;
# with ONLY=calendar it brings events in from the phone's own calendar;
# with ONLY=moments it looks at photos, adds one without internet, and puts it on the map;
# with ONLY=notes it moves a note, changes someone else's, draws one and ticks a list, also without internet, and gets Zia Plus;
# with ONLY=sos it sends an SOS, without internet first, and answers a pretend one;
# with ONLY=sharing it sends an invitation with its picture, starts an event and shares a trip;
# with ONLY=over it is installed over an older app with an old map, which must become the new one;
# with ONLY=reopen it is closed in the middle of the first download, without internet, and opened again: the map must not stay empty;
# with ONLY=year it makes the film of the year;
# with ONLY=malaysia or hongkong it finds a place there and drives to it.
# Keeps screenshots and the log. Fails if the app crashed or the map did not open.
set -euo pipefail
app=studio.midnightpoetry.zia.trial
mute=/tmp/mute # a line for each time in a row that the screen gave no answer
mkdir -p emulator; rm -f emulator/died "$mute"
ONLY=${ONLY:-}
# an emulator that hangs never answers adb, and the walk would wait for it until the job's own limit
adb() { timeout 300 adb "$@"; }
n=0
shot() { n=$((n + 1)); adb exec-out screencap -p > "emulator/$ONLY$n.png"; [ -s "emulator/$ONLY$n.png" ] || rm "emulator/$ONLY$n.png"; } # GitHub takes no empty file
finish() {
  local was=$?
  [ "$(timeout 20 adb get-state 2> /dev/null)" = device ] || { echo died > emulator/died; exit 3; }
  shot || true; adb logcat -d >> "emulator/${ONLY}log.txt" || true
  # what the screen says, as a picture may show what the list does not have
  [ "$was" = 0 ] || adb exec-out 'cat /sdcard/ui.xml 2> /dev/null' | grep -oE '(text|content-desc|bounds)="[^"]+"' | tail -300 > "emulator/${ONLY}list.txt" || true
  # another run may write over the pictures, so a walk that failed also says here what the app said last
  if [ "$was" != 0 ]; then adb logcat -d -b main,crash -s ReactNativeJS AndroidRuntime DEBUG libc ActivityManager:W | grep -v 'AndroidRuntime: \(>>>\|Using\|Leaving\|Calling\|Shutting\)' | tail -80 | cut -c1-300 || true; fi
  # it failed while the screen gave no answer, which says nothing about the app: one more try is allowed
  if [ "$was" != 0 ] && [ -f "$mute" ] && [ "$(wc -l < "$mute")" -ge 8 ]; then echo 'the emulator stopped answering'; echo died > emulator/died; fi
}
trap finish EXIT

# The emulator's graphics can take the emulator down. Then there is nothing to wait for
alive() { [ "$(timeout 20 adb get-state 2> /dev/null)" = device ] || { echo 'the emulator stopped'; exit 3; }; }
adb() { timeout 300 adb "$@"; } # it can also hang then

# Prints the middle of whatever has this text or label, or nothing. With "last": the last one, as a switch comes after its text
where() {
  # it gives up while the screen is busy: without a new list there is no answer, never one from the list before
  adb shell 'rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml' > /dev/null 2>&1 || true
  local list; list=$(adb exec-out 'cat /sdcard/ui.xml 2> /dev/null' || true)
  # The emulator's drawing can get stuck, with every picture waiting three seconds; the app is too busy waiting to answer then.
  # Leaving it and coming back makes the map stop and begin again
  if [ -n "$list" ]; then rm -f "$mute"; else
    echo >> "$mute"
    if [ $(($(wc -l < "$mute") % 8)) = 0 ]; then
      echo 'no answer: leave the app and come back' >&2
      adb shell input keyevent 3; sleep 5
      adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1 || true; sleep 3
    fi
  fi
  python3 -c '
import re, sys
want = re.compile(sys.argv[1])
at = None
nodes = re.findall(r"<node [^>]*>", sys.stdin.read())
for node in nodes:
    a = dict(re.findall(r"([\w-]+)=\"([^\"]*)\"", node))
    if want.match(a.get("text", "")) or want.match(a.get("content-desc", "")):
        x0, y0, x1, y1 = map(int, re.findall(r"-?\d+", a["bounds"]))
        at = ((x0 + x1) // 2, (y0 + y1) // 2)
        if sys.argv[2:] != ["last"]: break
if at: print(*at)
elif nodes and sys.argv[2:] == ["or"]: print("gone")' "$@" <<< "$list"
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
    alive; at=$(where "$@")
    # shellcheck disable=SC2086
    if [ -n "$at" ] && [ "$at" = "$before" ]; then echo "tap $1 at $at"; adb shell input tap $at; return; fi
    before=${at:-$before}
    sleep 2
  done
  echo "never saw: $1"; return 1
}

# They may arrive just before the touch lands
leave() { tap 'End$|Done$'; sleep 5; [ -z "$(where 'Done$')" ] || tap 'Done$'; }

# Letter by letter, once the keyboard is up: Android drops keys that a busy app does not take within seconds
film() { tap 'Full map'; sleep 4; shot; sleep 12; shot; sees 'Play again'; shot; tap 'Back'; sleep 5; } # the way as a film
zoom() { # a busy screen gives no answer or one from a moment ago, so both buttons are looked for until one is there
  local at; for _ in $(seq 40); do
    [ -z "$(where "Zoom $1")" ] || break
    at=$(where 'More buttons')
    # shellcheck disable=SC2086
    [ -z "$at" ] || adb shell input tap $at
    sleep 2
  done
  tap "Zoom $1"
}
page() { adb shell am start -a android.intent.action.VIEW -d "'zia://$1'" "$app" > /dev/null; }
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
for _ in $(seq 40); do
  [ "$(ask "c['version']")" != "$newest" ] || break
  [ -z "$(where 'Keep sharing$')" ] || tap 'Keep sharing$' # the question comes before the map, once Zia has started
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
sees() { for _ in $(seq 30); do alive; [ -z "$(where "$1")" ] || { echo "saw: $1"; return; }; sleep 2; done; echo "never saw: $1"; return 1; }

if [[ "$ONLY" =~ ^(directions|malaysia|hongkong|station|flat)$ ]]; then # trains do not run at night: here it is ten in the morning, whatever the time
  h=$(( (34 - $(date -u +%-H)) % 24 )); if [ $h -le 12 ]; then h=-$h; else h=+$((24 - h)); fi # this kind of name counts the other way
  adb shell settings put global auto_time_zone 0; adb shell cmd alarm set-timezone "Etc/GMT$h" || adb shell service call alarm 3 s16 "Etc/GMT$h"
  adb shell date
fi
# The emulator starts without animations, which the app takes as a wish for less motion. A station is to be seen with its trains driving
[ "$ONLY" != station ] || adb shell settings put global transition_animation_scale 1
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null
abroad='' home=Singapore first='City centre first'
case "$ONLY" in
  station) home='Hong%sKong' ;;
  malaysia) abroad='101.7117 3.1579' home=Malaysia first='Kuala Lumpur first' word='b a t u %s c a v e s' goal='Batu Caves.*' far='k l %s s e n t r a l' station='.*KL Sentral.*' ;; # from beside the Petronas towers
  hongkong) abroad='114.1582 22.2820' home='Hong%sKong' word='f e r r y' goal='.*Ferry.*' far='n e w %s t o w n %s p l a z a' station='.*New Town Plaza.*' ;; # from Central
esac
choose_map() {
  tap 'Get the map'
  tap 'Choose your home country|Change home country'
  tap 'Country, state or city' # the hint in the search box
  adb shell input text "$home"
  sleep 2; shot
  adb shell input keyevent 4 # puts the keyboard away
  tap ".*$first"
  tap 'Next$'; sleep 3; shot
  sees '.*suits this phone'; shot # it was tried in the meantime
  if [ "$ONLY" = flat ]; then tap '2D, .*'; sleep 2; shot; else tap '3D, .*'; fi # the other walks look for what only the full map has
  tap 'Download, '
}
open_map() {
  choose_map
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
  # whether this phone rings for an SOS: the question covers the family. Over only once the family is there: Android's list
  # can lack both for minutes, and a busy screen gives none, or drops the touch
  local i; for i in $(seq 60); do
    if [ -n "$(where 'Not now$')" ]; then tap 'Not now$' || true; sleep 3
    elif [ -n "$(where 'Grandpa, ')" ]; then break
    elif [ $((i % 10)) = 0 ]; then echo "neither the question nor the family, but: $(adb exec-out 'cat /sdcard/ui.xml 2> /dev/null' | grep -oE '(package|text|content-desc)="[^"]+"' | sort -u | head -30 | tr '\n' ' ')"; fi
  done
}
# --- Closed in the middle of the first download, and opened again: ONLY=reopen ---
if [ "$ONLY" = reopen ]; then
  adb root; sleep 5; adb wait-for-device
  for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION ACCESS_BACKGROUND_LOCATION POST_NOTIFICATIONS; do adb shell pm grant "$app" "android.permission.$p"; done
  ask() { adb shell cat "/data/data/$app/files/maps.json" | python3 -c "import json,sys; s=json.load(sys.stdin); q=s['queue']; done=[i for i in q if i.get('done')]; print($1)" 2> /dev/null || true; }
  net() { adb shell svc wifi "$1"; adb shell svc data "$1"; sleep 5; }
  all_here() { for _ in $(seq 60); do [ "$(ask "len(q) > 0 and $(adb shell ls "/data/data/$app/cache/maps" | grep -c '\.zip' || true) >= len(s['blocks']) >= len(q) and len(done) == len(q) and not any(c.get('plan') for c in s['countries'].values())")" != True ] || return 0; sleep 5; done; echo "not all came: $(ask 'len(done), len(q)')"; return 1; }
  choose_map
  for _ in $(seq 120); do n1=$(ask 'len(done)'); [ "${n1:-0}" -lt 1 ] || break; done
  adb shell svc wifi disable; adb shell svc data disable; sleep 3
  echo "cut off after: $(ask 'len(done), len(q)')"
  [ "$(ask 'len(done) < len(q)')" = True ] || { echo 'all of it was here already: nothing to test'; exit 1; }
  adb shell am force-stop "$app"
  page map; sleep 20; tap 'Keep sharing$' || true; sleep 10; shot
  net enable; wifi; all_here; echo "after opening again: $(ask 'len(done), len(q)')"
  sleep 60; shot
  # put away; the phone clears its files, and Zia comes back
  adb shell input keyevent 3; sleep 5
  adb shell "rm /data/data/$app/cache/maps/*"
  page map; sleep 20; all_here; sleep 60; shot
  adb shell am force-stop "$app"; sleep 3; page map; sleep 90; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/reopenlog.txt
  clean emulator/reopenlog.txt '|ReactNativeJS.*(map: empty|map tile)'
  exit
fi
# Ending an app that draws a map can take the emulator down, so the walks that end it do so before there is a map
case "$ONLY" in
  chat | plans | calendar | notes) adb shell pm grant "$app" android.permission.POST_NOTIFICATIONS; sees 'Get the map' ;;
  moments) sees 'Get the map' ;;
  *) open_map ;;
esac
# The question about a bus slides in at the top of any screen, and would take the next touch there
case "$ONLY" in chat | plans | calendar | notes | moments) adb shell am start -a android.intent.action.VIEW -d "'zia://family/rides?space=trial'" "$app" > /dev/null; tap 'Share my bus rides' last; sleep 3 ;; esac
# A station from inside: found by its name, opened, turned, and one level by itself. On the 2D map the same page is a list
look_inside() { # what to type, its name
  page stops; tap 'Name, .*number|Name or number'; type_in $1; adb shell input keyevent 4; tap "$2.*"; sleep 10; shot
  tap '3D view$|Levels$'; sees '.*Street'; sleep 25; shot
  if [ "$ONLY" = flat ]; then sees '.*Ticket halls?'; tap 'Back'; sees 'Levels$'; adb shell input keyevent 4; sleep 5; return; fi # the card of the station closes too
  adb shell input swipe 300 1000 700 1050 900; sleep 6; shot
  adb shell input swipe 540 1000 540 700 900; sleep 6; shot
  tap '.*Ticket hall$'; sees 'Gates.*tickets.*'; sleep 6; shot
  tap '.*Platforms? .*|.* Line.*'; sees 'To .*|Trains end here'; sleep 6; shot; sleep 25; shot; sleep 25; shot # a train comes and goes
  tap 'Back'; sees '3D view$'; sleep 10; shot # the map is still there
  tap '3D view$'; sleep 20; shot; tap 'Back' # and it opens again
  # its name on the map opens it as well, and never the directions. It is part of the picture, in the middle, so a finger has to find it
  tap 'Close'; sleep 8; shot
  # The next try comes only once the screen said that nothing opened: while it is busy it says nothing, and a second finger would land on the card
  local y at; for y in 1240 1160 1320 1080 1400; do
    adb shell input tap 540 $y; sleep 8; at=''
    for _ in $(seq 20); do at=$(where '3D view$' or); [ -z "$at" ] || break; sleep 2; done
    [ "$at" = gone ] || break
  done
  sees '3D view$'; shot
}
# The names of the stations stay with their signs while the map moves and from further up
wander() {
  local s
  zoom out; sleep 6; zoom out; sleep 8; shot
  for s in '700 1100 400 1000' '700 900 400 1100' '540 800 540 1100'; do adb shell input swipe $s 900; sleep 1; shot; sleep 6; shot; done
  zoom out; sleep 8; shot; zoom 'in'; sleep 8; shot
  # and many of them coming and going at once, as with a hurried finger, do not close the app
  for _ in $(seq 6); do for s in '800 1000 200 1300' '300 800 700 1500' '300 1300 900 900' '700 1500 300 800'; do adb shell input swipe $s 150; sleep 1; done; done
  sleep 10; shot
}
if [ "$ONLY" = station ]; then
  look_inside 'a d m i r a l t y' 'Admiralty'
  tap 'Close'; sleep 3; wander
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|station:)'
  exit
fi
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
  leave; tap 'Find a place'
  # shellcheck disable=SC2086
  type_in $far; sleep 20; shot
  tap "$station"; tap 'M?T.* and bus, [0-9].*'; sleep 30; shot # by train
  film; tap 'Steps$'; sleep 5; shot
  look_inside 'c a u s e w a y %s b a y' 'Causeway Bay' # drawn from its whole plan
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|way:|places:|roads:)'
  exit
fi
if [ "$ONLY" = chat ]; then
  adb shell am force-stop "$app"
  # back in the chat until this is well in view
  older() {
    for _ in $(seq 10); do if [ -n "$(where "$1")" ]; then adb shell input swipe 540 1000 540 1300 800; sleep 3; echo "saw: $1"; return; fi; adb shell input swipe 540 1000 540 1600 800; sleep 3; done
    echo "never saw, also further up: $1"; return 1
  }
  page chat; sees 'Lena: Dinner.*'; shot
  adb logcat -d -s ReactNativeJS | grep 'trial: lock works' || { adb logcat -d -s ReactNativeJS | grep 'trial: lock'; exit 1; } # the real one, on a real Android
  for i in $(seq 30); do adb logcat -d -s ReactNativeJS | grep -q 'trial: video' && break; sleep 2; done # it takes a few seconds
  adb logcat -d -s ReactNativeJS | grep 'trial: video works' || { adb logcat -d -s ReactNativeJS | grep 'trial: video' || echo 'the video check never ended'; exit 1; }
  tap 'Chicken rice, 2 votes'; sees 'Chicken rice, 3 votes'; shot # a poll
  tap 'Grandpa mentioned you.*'; sees 'Grandpa: @You.*'; sleep 3; [ -z "$(where 'Grandpa mentioned you.*')" ] || { echo 'the mention still counts as missed'; exit 1; }; shot
  # a message is pulled to the left to answer it; let go early, nothing happens
  pull() { local x y; read -r x y <<< "$(where 'Grandpa: @You.*')"; adb shell input motionevent DOWN "$x" "$y"; for d in 40 $2; do adb shell input motionevent MOVE $((x - d)) "$y"; done; [ -z "$3" ] || shot; adb shell input motionevent UP $((x - $1)) "$y"; sleep 3; }
  pull 90 '60 90' ''; [ -z "$(where 'Do not answer this message')" ] || { echo 'a short pull answered'; exit 1; }
  pull 260 '120 200 260' yes; sees 'Do not answer this message'; shot; tap 'Do not answer this message'; adb shell input keyevent 4; sleep 3
  tap 'Message to The Tans'; type_in h e l l o; shot # above the keyboard
  tap 'Send$'; adb shell input keyevent 4; sees 'You: hello.*'; sees 'Dad: .*'; shot
  # a mention, chosen from the list; what is typed next stands behind it
  tap 'Message to The Tans'; type_in @ g; sees 'Mention Grandpa'; shot; tap 'Mention Grandpa'; type_in h i; tap 'Send$'; adb shell input keyevent 4; sees 'You: @Grandpa hi.*'; shot
  # without internet it waits, also through a restart, and then goes by itself
  adb shell cmd connectivity airplane-mode enable; sees 'No internet.*'
  tap 'Message to The Tans'; type_in l a t e r; tap 'Send$'; adb shell input keyevent 4; sees 'Waiting to be sent'; shot
  adb shell am force-stop "$app"; page chat; sees 'You: later.*'; sees 'Waiting to be sent'; shot
  adb shell cmd connectivity airplane-mode disable
  for _ in $(seq 40); do [ -n "$(where 'Waiting to be sent')" ] || break; sleep 3; done
  [ -z "$(where 'Waiting to be sent')" ] || { echo 'it was not sent'; exit 1; }
  sees 'You: later.*'; shot
  at=$(where 'Lena: Dinner.*'); adb shell input swipe $at $at 1500; sees 'Who has seen it'; shot; adb shell input keyevent 4
  # a photo: looked at closely, and one sent without internet
  older 'Dad: Photo.*'; tap 'Dad: Photo.*'; sees 'Look what we saw!'; adb shell input tap 540 1000; adb shell input tap 540 1000; sleep 3; shot; tap 'Back'
  adb push "emulator/${ONLY}1.png" /sdcard/Pictures/walk.png > /dev/null
  adb shell content call --method scan_volume --uri content://media --arg external_primary > /dev/null; sleep 5
  adb shell cmd connectivity airplane-mode enable; sees 'No internet.*'
  tap 'Send a photo, a file or a poll'; tap 'Choose a photo or video'; sleep 8; tap '.*[Pp]hoto taken.*|.*taken on.*'; sleep 8
  [ -n "$(where 'To The Tans')" ] || tap 'Done.*|Add.*|Select.*'
  sees 'To The Tans'; shot; tap 'Send$'; sees 'You: Photo.*'; sees 'Waiting to be sent'; shot
  adb shell cmd connectivity airplane-mode disable
  for _ in $(seq 40); do [ -n "$(where 'Waiting to be sent')" ] || break; sleep 3; done
  [ -z "$(where 'Waiting to be sent')" ] || { echo 'the photo was not sent'; exit 1; }
  for _ in $(seq 10); do ! adb logcat -d -s ReactNativeJS | grep 'trial: photo handed on' || break; sleep 2; done
  adb logcat -d -s ReactNativeJS | grep 'trial: photo handed on'; shot
  # a file from Android's own file picker
  printf '%%PDF-1.4\n%%walk\n' > emulator/walk.pdf; adb push emulator/walk.pdf /sdcard/Download/walk.pdf > /dev/null; rm emulator/walk.pdf
  adb shell content call --method scan_volume --uri content://media --arg external_primary > /dev/null; sleep 5
  tap 'Send a photo, a file or a poll'; tap 'Choose a file'; sleep 8; shot; tap 'walk.pdf'; sees 'Send to The Tans.'; shot; tap 'Send$'; sees 'You: File walk,.*'; shot
  tap 'Chat settings'; sees 'Quiet for 1 hour'; shot; tap 'Back'
  # photos of the chat are kept here: not asked for again after a restart
  given() { adb logcat -d -s ReactNativeJS | grep -c 'trial: photo given big'; }
  [ "$(given)" = 1 ] || { echo "asked for $(given) times"; exit 1; }
  adb shell am force-stop "$app"; page chat; sees 'Lena: Dinner.*'; older 'Dad: Photo.*'; sleep 8; shot
  [ "$(given)" = 1 ] || { echo 'the photo was not kept'; exit 1; }
  page account; tap 'Sign out'; sees 'Sign out[?]'; shot; tap 'Stay'
  # and handing the space over: the pretend family says yes, and asks to give it back
  page account; tap 'Hand over The Tans,.*'; sees 'Who takes over.'; shot; tap 'Ask Dad'; sees 'You asked Dad'; tap 'Done$'
  sleep 45; adb shell input keyevent 3; sleep 3; page account; tap 'Take over$'; sees 'Hand over The Tans,.*'; shot
  page family; sees 'Invite someone'; shot; tap 'Home$'; sees 'Get the map'; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|push:)'
  exit
fi
if [ "$ONLY" = plans ]; then
  adb shell am force-stop "$app"
  adb shell appops set "$app" SCHEDULE_EXACT_ALARM allow # else Android may let it ring some minutes late
  page plans; sees 'Football,.*'; shot
  tap 'December.*|January.*|.*Show the month'; sees '.*Show the week'; shot; tap '.*Show the week'
  # without internet it waits, also through a restart, and then goes by itself
  adb shell cmd connectivity airplane-mode enable; sees 'No internet.*'
  tap 'New plan'; tap 'What is planned.'; type_in s w i m; adb shell input keyevent 4; tap 'Aiden$'; shot
  tap 'Repeat, .*'; tap 'Every week$'; tap 'Wednesday'; tap 'Friday'; tap 'Less often'; shot; tap 'Done$'
  tap 'Remind, .*'; tap '1 day before'; shot; tap 'Done$'
  tap 'Can edit, .*'; tap 'Aiden'; shot; tap 'Done$'
  tap 'Starts at, .*'; sees 'Starts at.$'; shot; at=$(where '([01][0-9]|2[0-3])$' last); adb shell input swipe $at ${at% *} $((${at#* } - 300)) 600; sleep 3; shot; tap 'Done$'
  tap 'Save$'; sees 'Swim,.*|swim,.*'; shot
  adb shell am force-stop "$app"; page plans; sees 'swim,.*Waiting for internet|Swim,.*Waiting for internet'; shot
  adb shell cmd connectivity airplane-mode disable
  for _ in $(seq 40); do [ -n "$(where '.*Waiting for internet')" ] || break; sleep 3; done
  [ -z "$(where '.*Waiting for internet')" ] || { echo 'it was not sent'; exit 1; }
  # the phone's own reminder comes while Zia is closed, ten minutes after it first opened
  adb shell dumpsys alarm | grep -A4 "$app" | grep -E 'RTC|origWhen|window' | head -6 || true
  adb shell input keyevent 3
  for _ in $(seq 150); do adb shell dumpsys notification --noredact > emulator/notices.txt; ! grep -q 'Tea with Lena' emulator/notices.txt || break; sleep 5; done
  grep -q 'Tea with Lena' emulator/notices.txt || { echo 'no reminder'; exit 1; }
  adb shell cmd statusbar expand-notifications; sleep 5; shot; tap 'Tea with Lena.*'; sees 'Planned by Lena'; shot
  page plans; tap 'Football,.*'; sees 'Bring both shirts'; shot
  # into the chat, and back from there
  tap 'Send to the chat'; sees 'Send to the chat.$'; shot; tap 'Send$'; sees 'You: Plan: Football.*'; sleep 3; shot
  tap 'You: Plan: Football.*'; sees 'Planned by Dad'
  # from outside: a shortcut's link, another app that adds to a calendar, and the icon's own menu. Nothing is there before Save
  page 'plan?title=Camp%20fire&day=tomorrow&from=20:00'; sees 'From outside Zia'; shot
  adb shell am start -a android.intent.action.INSERT -t vnd.android.cursor.dir/event -p "$app" --es title Haircut --es eventLocation Salon --el beginTime "$(date -d 'tomorrow 02:00 UTC' +%s)000" --el endTime "$(date -d 'tomorrow 02:45 UTC' +%s)000"
  sees 'Haircut'; shot; page plans; sees 'Football,.*'; [ -z "$(where 'Haircut,.*|Camp fire,.*')" ] || { echo 'saved by itself'; exit 1; }
  adb shell am start -a android.intent.action.INSERT -t vnd.android.cursor.dir/event -p "$app" --es title Haircut --el beginTime "$(date -d 'tomorrow 02:00 UTC' +%s)000"
  sees 'Haircut'; tap 'Save$'; sees 'Haircut,.*'; shot
  adb shell dumpsys shortcut | grep -A3 "$app" | grep -q 'id=plan' || adb shell dumpsys shortcut | grep -q 'id=plan' || { echo 'no shortcut'; exit 1; }
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|push:|plans:)'
  exit
fi
if [ "$ONLY" = calendar ]; then
  # a calendar on this phone: once, every Monday and Wednesday, whole days, over midnight, and with a link that must not come along
  who='account_name=walk&account_type=LOCAL'
  adb shell "content insert --uri 'content://com.android.calendar/calendars?caller_is_syncadapter=true&$who' --bind account_name:s:walk --bind account_type:s:LOCAL --bind name:s:own --bind calendar_displayName:s:Own --bind calendar_color:i:-16776961 --bind calendar_access_level:i:700 --bind ownerAccount:s:walk --bind visible:i:1 --bind sync_events:i:1"
  cal=$(adb shell "content query --uri content://com.android.calendar/calendars --projection _id --where \"account_name='walk'\"" | grep -o '_id=[0-9]*' | cut -d= -f2)
  day() { echo $(($(TZ=Asia/Singapore date -d "$(TZ=Asia/Singapore date -d "$1" +%F) $2" +%s) * 1000)); }
  put() { adb shell "content insert --uri content://com.android.calendar/events --bind calendar_id:i:$cal --bind eventTimezone:s:Asia/Singapore $1"; }
  put "--bind title:s:Checkup --bind dtstart:l:$(day '2 days' 09:00) --bind dtend:l:$(day '2 days' 09:45) --bind eventLocation:s:meet.example.com/secret --bind description:s:private"
  put "--bind title:s:Swimming --bind dtstart:l:$(day 'next monday' 16:00) --bind duration:s:P3600S --bind rrule:s:'FREQ=WEEKLY;BYDAY=MO,WE'"
  start=$(($(date -u -d "$(TZ=Asia/Singapore date -d '3 days' +%F)" +%s) * 1000))
  put "--bind title:s:Holiday --bind allDay:i:1 --bind dtstart:l:$start --bind dtend:l:$((start + 3 * 86400000)) --bind eventTimezone:s:UTC"
  put "--bind title:s:Party --bind dtstart:l:$(day '4 days' 22:00) --bind dtend:l:$(day '5 days' 02:00)"
  adb shell "content query --uri content://com.android.calendar/events --projection title:dtstart:rrule"
  ! adb shell dumpsys package "$app" | grep WRITE_CALENDAR || { echo 'it asks for more than reading'; exit 1; }
  adb shell am force-stop "$app"
  page plans; sees 'Football,.*'; tap 'New plan'; sees 'What is planned.'; adb shell input keyevent 4; shot
  tap 'Choose from this phone.s calendar'; sees 'Bring in your events'; shot
  tap 'Show my events'; sees "Don.t allow|Don.t Allow"; shot; tap 'Allow$'
  sees 'Checkup,.*'; shot; [ -z "$(where '.*(secret|private).*')" ] || { echo 'too much is shown'; exit 1; }
  sees 'Swimming,.*Every Mon and Wed.*'; sees 'Holiday,.*All day, 3 days.*'; sees 'Party,.*Until 2:00.*'
  tap 'Checkup,.*'; tap 'Swimming,.*'; tap 'Holiday,.*'; tap 'Party,.*'; shot
  tap 'Add 4 events'; sees 'Who are they for.'; shot; tap 'Add to The Tans'; sees 'Checkup,.*'; shot
  page 'plans/bring?space=trial'; sees 'Checkup,.*In Zia already'; sees 'Swimming,.*In Zia already'; sees 'Holiday,.*In Zia already'; sees 'Party,.*In Zia already'; shot
  # it moves on the phone: Zia notices once someone looks again
  adb shell "content update --uri content://com.android.calendar/events --bind dtstart:l:$(day '2 days' 11:00) --bind dtend:l:$(day '2 days' 11:45) --where \"title='Checkup'\""
  adb shell input keyevent 3; sleep 3; page 'plans/bring?space=trial'; sees 'Checkup,.*Changed on your phone'; tap 'Checkup,.*'; shot
  tap 'Update 1 event'; sees 'Checkup, 11:00.*'; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|push:|plans:|calendar:|things:)'
  exit
fi
if [ "$ONLY" = moments ]; then
  adb shell am force-stop "$app"
  shot; adb push "emulator/${ONLY}1.png" /sdcard/Pictures/walk.png > /dev/null # a photo to choose
  adb shell content call --method scan_volume --uri content://media --arg external_primary > /dev/null; sleep 5
  page moments; sees 'Photo from Aiden.*'; shot
  tap 'Photo from Aiden.*'; sees 'We won.*'; shot; tap 'Send a heart.*'; tap 'More$'; sleep 3; shot; tap 'Save or send'; sleep 6; shot; adb shell input keyevent 4; sleep 3
  # without internet it waits, also through a restart, and then goes by itself
  page moments; adb shell cmd connectivity airplane-mode enable; sees 'No internet.*'
  tap 'Add a moment'; tap 'Choose from this phone'; sleep 8; shot; tap '.*[Pp]hoto taken.*|.*taken on.*'; sleep 8; shot
  [ -n "$(where 'New moment')" ] || tap 'Done.*|Add.*|Select.*'
  sees 'New moment'; shot; tap 'Share$'
  sees '.*Waiting for internet'; shot
  adb shell am force-stop "$app"; page moments; sees '.*Waiting for internet'; shot
  adb shell cmd connectivity airplane-mode disable
  for _ in $(seq 40); do [ -n "$(where '.*Waiting for internet')" ] || break; sleep 3; done
  [ -z "$(where '.*Waiting for internet')" ] || { echo 'it was not sent'; exit 1; }
  adb logcat -d -s ReactNativeJS | grep 'trial: photo sent'; shot
  # and with a map: seen on it, and put on it
  page map; open_map
  page moments; tap 'Photo from Aiden.*'; tap 'See it on the map'; sleep 60; shot
  for _ in 1 2 3; do page moments; tap 'Add a moment'; sleep 5; [ -z "$(where 'Choose from this phone')" ] || break; done # Lena may just have arrived: told at the top too
  tap 'Choose from this phone'; sleep 8; tap '.*[Pp]hoto taken.*|.*taken on.*'; sleep 8
  [ -n "$(where 'New moment')" ] || tap 'Done.*|Add.*|Select.*'
  sees 'New moment'; tap 'Where$|Where,.*'; tap 'Show it on the map'; sleep 40; shot; tap 'Put it here'; sees 'New moment'; shot; tap 'Share$'
  page map; sleep 60; shot
  # photos hidden on this phone's own map
  tap 'More buttons'; tap 'Show on my map'; tap 'Photos' last; sees '.*something is hidden'; sleep 10; shot; tap 'Close'; sleep 10; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|push:|moments:)'
  exit
fi
if [ "$ONLY" = notes ]; then
  adb shell am force-stop "$app"
  page family; sees 'Fridge door, .*'; shot
  page notes; sees '.*Shopping.*'; shot
  # a note comes off when it is held, and lies on top where it is let go
  at=$(where '.*Love you.*'); read -r x y <<< "$at"
  adb shell input draganddrop "$x" "$y" $((x + 120)) $((y - 300)) 3000; sleep 3; shot
  [ "$(where '.*Love you.*')" != "$at" ] || { echo 'the note did not move'; exit 1; }
  page notes; tap '.*Shopping.*'; tap 'milk$'; sleep 3; shot
  # Lena wrote it, and anyone may change it
  tap 'Edit$'; tap 'Line 5'; type_in r i c e; shot; adb shell input keyevent 4; tap 'Save$'; sees '.*Edited by you'; shot
  adb shell cmd connectivity airplane-mode enable
  page notes; sees 'No internet.*'; tap 'New note'; sees 'Put it up'
  for s in '300 900 500 1300' '500 1300 800 850' '400 1450 850 1450'; do adb shell input swipe $s 700; sleep 2; done; shot
  tap 'Blue pen'; adb shell input swipe 300 700 800 700 700; tap 'Pink paper'; shot; tap 'Put it up'
  sees '.*A drawing, Waiting for internet'; shot
  tap 'New note'; tap 'List'; tap 'Title'; type_in c a m p; shot; tap 'Line 1'; type_in t e n t; tap 'Line 2'; type_in r o p e; shot; adb shell input keyevent 4; tap 'Put it up'
  sees '.*camp, tent, rope.*Waiting for internet|.*Camp, .*Waiting for internet'; shot
  adb shell am force-stop "$app"; page notes; sees '.*A drawing, Waiting for internet'
  adb shell cmd connectivity airplane-mode disable
  for _ in $(seq 40); do [ -n "$(where '.*Waiting for internet')" ] || break; sleep 3; done
  [ -z "$(where '.*Waiting for internet')" ] || { echo 'it was not sent'; exit 1; }
  shot
  # Zia Plus, from the pretend till: nothing is paid
  page account; sees 'Zia Plus,.*'; shot; tap 'Zia Plus,.*'; sees 'Get Zia Plus'; shot; tap 'Get Zia Plus'; sees 'Zia Plus is on'; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|push:)'
  exit
fi
if [ "$ONLY" = sos ]; then
  # on the family tab: a map that is loading stops this machine for a minute at a time, and `input` then holds the finger down for seconds
  # and ending the app while it draws a map froze the emulator twice: the map rests first, behind the family tab
  adb shell am start -a android.intent.action.VIEW -d 'zia://family' "$app" > /dev/null; sleep 20
  adb shell am force-stop "$app"
  adb shell am start -a android.intent.action.VIEW -d 'zia://family' "$app" > /dev/null; sleep 20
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
  # the way opens in the phone's own map app; on a busy machine that takes a while, and it would cover Zia later
  for _ in $(seq 40); do adb shell dumpsys activity activities | grep -qE 'ResumedActivity.*(apps\.maps|chrome)' && break; sleep 3; done
  adb shell am force-stop com.google.android.apps.maps; adb shell am force-stop com.android.chrome
  adb shell am start -n "$(adb shell cmd package resolve-activity --brief "$app" | tail -1)" > /dev/null; sleep 90; shot # her red ring, once the map is there
  adb shell pidof "$app"
  for _ in $(seq 90); do [ -z "$(where 'Lena is safe')" ] || break; sleep 3; done
  sees 'Lena is safe'; shot; tap 'Done'
  # the map rests behind another screen, and draws again afterwards
  adb shell am start -a android.intent.action.VIEW -d 'zia://numbers' "$app" > /dev/null; sees 'Emergency numbers'; adb shell input keyevent 4; sleep 5
  zoom out; sleep 60; shot
  # before it is needed: whose phone would ring, a practice, and the shortcut for the phone's home screen
  adb shell am start -a android.intent.action.VIEW -d 'zia://ready' "$app" > /dev/null; sees 'Would the alarm ring.*'; shot
  tap 'Practice run'; sees 'Got it'; shot; tap 'End the practice'; sees 'Practice SOS from Lena.*'; shot
  adb shell dumpsys shortcut > emulator/shortcuts.txt; grep -q 'zia://press' emulator/shortcuts.txt || { echo 'no shortcut'; exit 1; }
  adb shell am start -a android.intent.action.VIEW -d 'zia://press' "$app" > /dev/null; sees 'Do you need help.*'; shot
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|sos:|push:)'
  exit
fi
if [ "$ONLY" = year ]; then # the film of the year, with 2 pictures a second: 30 would take hours here
  adb shell am start -a android.intent.action.VIEW -d "'zia://family'" "$app" > /dev/null; tap 'Invite someone'; tap 'Next$'; sees 'A 3D picture of a town.*'; sleep 5; shot; tap 'Done$' # the other picture of the map, without its stops too
  tap 'Moments$'; sees 'Your 20[0-9]*, from above.*'; shot
  adb shell am start -a android.intent.action.VIEW -d "'zia://moments/year?space=trial&fps=2'" "$app" > /dev/null
  sees 'Your year in 30 seconds'; sleep 5; shot
  tap 'Make the film$'; sleep 90; shot; sleep 60; shot
  for _ in $(seq 60); do [ -z "$(where 'Your 20[0-9]* is ready|The film couldn.t be made.*')" ] || break; alive; sleep 10; done
  sees 'Your 20[0-9]* is ready'; sleep 5; shot
  tap 'Save$'; sees 'Saved with your videos.'; shot
  film=$(mktemp -d); adb pull /sdcard/Movies/Zia "$film"; mv "$film"/Zia/*.mp4 emulator/film.mp4; ls -l emulator/film.mp4 # the page takes files, no folders
  tap 'Send$'; for _ in $(seq 20); do ! adb shell dumpsys activity activities | grep -qE 'ResumedActivity.*Chooser' || break; sleep 2; done; adb shell dumpsys activity activities | grep -E 'ResumedActivity.*Chooser'; sleep 4; shot; adb shell input keyevent 4
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|year:)'
  exit
fi
if [ "$ONLY" = sharing ]; then
  chooser() { for _ in $(seq 20); do ! adb shell dumpsys activity activities | grep -qE 'ResumedActivity.*(Chooser|Resolver)' || { echo 'the chooser is open'; sleep 6; shot; adb shell input keyevent 4; sleep 3; return; }; sleep 2; done; echo 'no chooser'; return 1; }
  # an invitation, with its picture
  page family; tap 'Invite someone'; tap 'Next$'; sees 'A 3D picture of a town.*'; sleep 5; shot
  tap 'Send$'; chooser
  tap 'Our city'; sleep 5; sees 'A 3D picture of a town.*'; shot
  tap 'No picture'; tap 'Send$'; chooser; tap 'Done$'
  # an event with a place
  page events/new; tap 'Name$' last; type_in p a r t y; adb shell input keyevent 4; tap 'Choose a place'; sleep 30; shot
  tap 'Put it here'; sees 'Start the event'; shot; tap 'Start the event'; sees 'QR code to join'; shot
  tap 'Share the link'; chooser; tap 'Next$'; sleep 5; shot
  tap 'Turn on location'; sees 'Keep sharing when Zia is closed'; shot; tap 'Not now$'; sleep 5
  page map; sleep 45; shot
  # and a trip
  page 'map?space=trial'; tap 'Grandpa, '; sleep 40; tap 'Directions$'; sleep 5; tap 'Get them, '
  for _ in 1 2 3 4; do
    if tap 'Walk, [0-9]'; then break; fi
    if [ -n "$(where 'Try again')" ]; then tap 'Try again'; fi
  done
  tap 'Start$'; tap 'Share my trip.*'; sleep 5; shot; tap 'Share the link'; chooser; sleep 5; shot
  tap 'Stop.*'; sees 'Share my trip.*'; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|way:|invite:|trip:)'
  exit
fi
tap 'Grandpa, ' # the pretend family: fly to him, with his card open. He has a photo
sleep 60; shot
if [ "$ONLY" = flat ]; then
  tap 'Close'; sleep 20; shot
  look_inside 'd h o b y' 'Dhoby Ghaut'
  wander
  zoom in; sleep 20; shot
  for _ in 1 2 3 4 5; do zoom out; done; sleep 30; shot
  for _ in 1 2 3 4; do zoom out; done; sleep 30; shot; for _ in 1 2 3 4; do zoom in; done # all of Singapore: another level of the map
  adb shell input swipe 700 1100 300 900 1500; sleep 20; shot # one finger moves it
  tap 'Buses$|Trains and buses$'; sleep 45
  [ -z "$(where 'Not on it')" ] || tap 'Not on it'
  if [ "$(where 'Buses near you|Trains and buses near you' or)" = gone ]; then tap 'Buses$|Trains and buses$'; sleep 45; fi
  shot
  tap 'Opposite High Street Centre'; sleep 45; shot
  tap 'Hide buses|Hide trains and buses'
  tap 'Grandpa, '; sleep 20
  tap 'Directions$'; sleep 5; tap 'Get them, '
  for _ in 1 2 3 4 5; do if tap 'Walk, [0-9]'; then break; fi; if [ -n "$(where 'Try again')" ]; then tap 'Try again'; fi; done
  sleep 20; shot
  film; tap 'Start$'; sleep 45; shot
  adb shell cmd uimode night yes; sleep 20; shot
  adb shell pidof "$app"
  adb shell am start -a android.intent.action.VIEW -d "'zia://maps'" "$app" > /dev/null; tap 'Change map'; tap '3D, .*'; sleep 2; shot; tap 'Download, .*'; sleep 60
  adb shell am start -a android.intent.action.VIEW -d "'zia://map'" "$app" > /dev/null; sleep 60; shot
  # the names of the family go with their beacons while the 3D map moves, side by side and from further up
  tap 'Grandpa, '; sleep 45; shot; tap 'Close'; sleep 5
  zoom out; sleep 6; shot; zoom out; sleep 8; shot
  for at in '700 1100 500 1000' '500 900 650 1050' '540 800 540 1100'; do adb shell input swipe $at 3000 & sleep 1; shot; sleep 1; shot; wait $!; sleep 4; shot; done
  zoom out; sleep 8; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|way:)'
  exit
fi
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
  leave; tap 'Find a place'
  type_in l i b r a r y; sleep 10; shot # above the keyboard
  tap '.*Library.*'; tap 'Save to your places'; sleep 30; shot
  tap 'Back'; tap 'Find a place'; type_in u e %s s q; sleep 10; shot
  tap 'UE Square.*'; tap 'MRT and bus, [0-9].*'; sleep 30; shot # with the pretend bus times
  tap 'Back'; tap 'Find a place'; type_in a n g %s m o %s k i o %s h u b; sleep 10; shot
  tap 'Ang Mo Kio Hub.*|AMK Hub.*'; tap 'MRT and bus, [0-9].*'; sleep 30; shot
  film; tap 'Steps$'; sleep 5; shot
  tap 'Start$'; sleep 60; shot
  for _ in 1 2 3 4 5 6 7 8; do if tap 'I.m on the train'; then break; fi; done # once the pretend walk is at the station
  sleep 30; shot
  tap 'I.m at .*'; sleep 30; shot # changing trains, or out in the street
  leave
  for _ in 1 2 3 4 5 6 7 8 9; do if [ -n "$(where 'Earth$')" ]; then break; fi; zoom out; done # a place can be looked for from the globe too
  sleep 30; shot
  tap 'Find a place'; type_in l i b r a r y; sleep 10; shot
  tap '.*Library.*'; tap 'Walk, [0-9].*'; sleep 45; shot
  adb shell pidof "$app"
  adb logcat -d > emulator/log.txt
  clean emulator/log.txt '|ReactNativeJS.*(map:|map tile|way:|places:)'
  exit
fi
tap 'Close'
zoom out; zoom out
sleep 30; shot
tap 'Buses$|Trains and buses$' # the pretend ones: the nearest stops, then the times at one
sleep 45
[ -z "$(where 'Not on it')" ] || tap 'Not on it' # Zia may have noticed the pretend bus, and its question covers the list
# the question whether you are on a bus leaves by itself, and the buttons move down with it: the tap may have missed
if [ "$(where 'Buses near you|Trains and buses near you' or)" = gone ]; then tap 'Buses$|Trains and buses$'; sleep 45; fi
shot
tap 'Opposite High Street Centre'
sleep 45; shot
tap 'I.m on bus' # share a ride, look at it, and end it
tap 'Yes, share ride'
sleep 45; shot
tap 'I got off'
tap 'Hide buses|Hide trains and buses'
tap 'Lena, (?!.*Open the chat|\d+:\d\d)' # not her last message, which stands above the family; she is on a pretend bus most of the time
sleep 60; shot
tap 'Close'
adb shell input swipe 540 1500 540 700 3000 # one finger up: look towards the horizon
sleep 20
shot
# To the globe. A card that says what is being downloaded comes and goes, and moves the buttons: a tap may land on the buses
for _ in $(seq 12); do
  if [ -n "$(where 'Earth$')" ]; then break; fi
  if [ -n "$(where 'Hide buses|Hide trains and buses')" ]; then tap 'Hide buses|Hide trains and buses'; fi
  zoom out
done
sees 'Earth$'
sleep 60; shot
adb shell pidof "$app"
if [ "${ONLY:-}" = look ]; then
  # Light 3D and back: there at once, and the full map again after its download
  other() { page maps; tap 'Change map'; tap "$1, .*"; sleep 2; shot; tap "$2"; sleep 5; page map; sleep 60; shot; }
  other 'Light 3D' 'Use Light 3D'
  other '3D' 'Download, .*|Use 3D'
  adb shell pidof "$app"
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
