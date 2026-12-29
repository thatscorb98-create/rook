#!/usr/bin/env bash
# Piece 78: runs inside reactivecircus/android-emulator-runner after the AVD is up.
set -euo pipefail
adb wait-for-device
BOOT=0
for i in $(seq 1 90); do
  if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; then BOOT=1; break; fi
  sleep 5
done
if [ "$BOOT" != "1" ]; then
  echo "Emulator did not boot"
  adb logcat -d | tail -100 || true
  exit 1
fi
echo "Emulator boot complete"
adb root || true
adb wait-for-device
adb shell settings put global hide_error_dialogs 1
adb shell settings put global anr_show_background 0
adb shell wm size 1080x2340
adb shell wm density 440
adb install -r app/build/outputs/apk/release/app-release.apk
set +e
python3 docs/proof-p78/phone/run_phone_proof.py
RC=$?
set -e
adb logcat -d > docs/proof-p78/phone/logcat.txt || true
exit $RC
