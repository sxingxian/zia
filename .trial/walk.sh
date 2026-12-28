cd .trial && mkdir -p out
for v in 13.5.5 13.6.1 13.8.1; do for t in false true; do
  adb install -r $v.apk; adb shell pm clear zia.labels; adb logcat -c
  adb shell am start -W -n zia.labels/.Main --ez texture $t
  sleep 35; adb exec-out screencap -p > out/$v-$t-1.png
  sleep 35; adb exec-out screencap -p > out/$v-$t-2.png
  adb logcat -d | grep -E "LABELS|Mbgl|Mln|mln|MapLibre|AndroidRuntime" > out/$v-$t.txt
  adb uninstall zia.labels
done; done
true
