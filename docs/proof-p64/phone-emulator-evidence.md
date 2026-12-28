# Phone alarm emulator evidence (API 35, AVD p59, 390x844, screen off)

Package: com.corbin.pocketagent, debug build versionName 1.57.0 versionCode 82, installed with `adb install -r`.
Timezone on the emulator: Etc/UTC. All times below are local emulator times.

## Real ring (AlarmManager, not a chat message)
- Seeded a one-time alarm "wake up" at 06:33 and a 20 minute timer, plus weekdays 08:00 and weekly Monday 09:00.
- The emulator screen was off. At 06:33:51 the real AlarmManager alarm fired by itself.
- `dumpsys window | grep mCurrentFocus` showed `com.corbin.pocketagent/com.corbin.pocketagent.AlarmRingActivity`.
- `dumpsys notification` showed notification key `0|com.corbin.pocketagent|9701|null|10209`, channel `rook_alarms`, importance 4, category `alarm`, sound `content://settings/system/alarm_alert`, with a full-screen intent.
- Screenshot: `shots/phone-ring-fullscreen.png`.

## Snooze and dismiss
- Tapped Snooze 5 on the full-screen card. The card closed, notification count became 0.
- SharedPreferences after snooze: alarm id 1 `enabled=true`, `snoozeUntil=1798439958305` (06:39:18), `lastRangAt=1798439631406`; saved in `phone-prefs-after-snooze.xml`.
- `dumpsys alarm` then showed exact RTC_WAKEUP entries: alarm at 06:39:18.305, timer at 06:53:29.404, weekdays at 08:00:00.000, all `exactAllowReason=permission` and tag `*walarm*:com.corbin.pocketagent.ALARM_RING`.
- Dismiss was exercised in desktop Electron proof; phone unit tests cover dismiss/disable state.

## Exact-alarm denied path
- `adb shell cmd appops set com.corbin.pocketagent SCHEDULE_EXACT_ALARM deny`.
- The Alarms screen showed the plain blocked card (text read from the UI tree and screenshot `shots/phone-alarms-empty-exact-denied.png`): the alarm stays saved and the screen says exact alarms are blocked, with the system settings path.
- Unit test `Piece64Test.exactAlarmDeniedPathIsPlain` also checks this path.

## Reboot re-arm (real `adb reboot`)
- Ran `adb shell reboot`. The emulator booted and Android delivered BOOT_COMPLETED.
- `logcat` at 06:35:27 shows `RookAlarms: system event android.intent.action.BOOT_COMPLETED`, then `rearmed alarm=1 next=6:39 am exact=true`, alarm=2 next=8:00 am, alarm=3 next=9:00 am, alarm=4 next=6:53 am, and `BOOT rescheduled Piece 64 alarms` (Saved in `phone-emulator-logs.txt`).
- `dumpsys alarm` after boot showed the exact RTC_WAKEUP entries again: 06:39:18.305, 06:53:29.404 and 08:00:00.000, all `exactAllowReason=permission`.
- The app was not launched before the reboot alarm was re-armed by the boot receiver.

## Phone Alarms screen and chat (latest debug APK)
- `shots/phone-alarms-cards.png`: alarm cards with label, time, repeat, On toggle, next fire, last rang, Turn off, Snooze 5, Snooze 10, Delete; the timer card shows `16:18 left`.
- `shots/phone-alarms-empty.png`: empty state "No alarms yet." with "Set an alarm" button above the add form.
- `shots/phone-chat-confirm.png`: typed "wake me at 7:00 pm" in chat; Rook answered "alarm set for 7:00 pm, i'll wake you"; timer banner in chat reads `timer · 20 minute timer: 16:47 left`.

## Phone pieces that are unit tested only on the emulator
- Bot wake-up success run and failure line on phone (needs a live or custom model endpoint in the app; the debug build has no model key). Engine, run-finish handler and failure fallback are covered by `Piece64Test`.
- App-update re-arm (`MY_PACKAGE_REPLACED`): manifest receiver + unit test only; not re-installed over an existing alarm in emulator.
- Timezone change receiver (`TIMEZONE_CHANGED`): unit tests recompute next fire in the new zone; not changed in emulator after scheduling.
- Dismiss button on the phone ring card: unit tests cover dismiss state; emulator proof tapped Snooze 5.
