#!/usr/bin/env bash
# Piece 83: runs inside reactivecircus/android-emulator-runner after the API 35 AVD is up.
# One release APK on the emulator and one real Electron app run together and talk through
# the local encrypted sync channel served by docs/proof-p83/mock_server.py on port 8765.
set -euo pipefail
adb wait-for-device
BOOT=0
for i in $(seq 1 90); do
  if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; then BOOT=1; break; fi
  sleep 5
done
if [ "$BOOT" != "1" ]; then
  echo "Emulator did not boot"
  adb logcat -d | tail -120 || true
  exit 1
fi
echo "Emulator boot complete"
adb root || true
adb wait-for-device
adb shell settings put global hide_error_dialogs 1
adb shell settings put global anr_show_background 0
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell wm size 1080x2340
adb shell wm density 440
adb install -r app/build/outputs/apk/release/app-release.apk
adb shell pm clear com.corbin.pocketagent >/dev/null || true

set +e
if command -v xvfb-run >/dev/null 2>&1; then
  xvfb-run -a -s "-screen 0 1600x1000x24" node docs/proof-p83/desktop_peer.js
else
  node docs/proof-p83/desktop_peer.js
fi
RC=$?
set -e
mkdir -p docs/proof-p83/phone
adb logcat -d > docs/proof-p83/phone/logcat.txt || true
exit $RC
