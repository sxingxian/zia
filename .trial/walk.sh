cd .trial && mkdir -p out
adb shell getprop | grep -iE "egl|gles|vulkan" > out/gl-$N.txt
for v in 12.3.1 13.6.1; do for t in false true; do
  adb install -r $v.apk; adb logcat -c
  adb shell am start -W -n zia.labels/.Main --ez only $t
  sleep 32; adb exec-out screencap -p > out/$N-$v-$t.png
  adb logcat -d | grep -E "LABELS|Mbgl|Mln|mln|AndroidRuntime|GLES|emugl|EGL_" > out/$N-$v-$t.txt
  adb uninstall zia.labels
done; done
true
