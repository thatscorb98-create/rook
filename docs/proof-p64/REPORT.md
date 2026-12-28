# Piece 64 proof report: alarms, timers and wake-ups that really ring

Commit built by CI: `e7c26aee2cc3c4bdefa1bdedc8fe5a8e1ad270b4` ("Piece 64: alarms, timers and wake-ups that really ring").
Backup branch: `backup-before-p64-alarms` at `06f908e`.

## What changed

- **Desktop (0.41.0)**: new `desktop/src/lib/alarms.js` alarm store and engine (one-time, daily, weekdays, weekly, timers, snooze, bot wake-ups, timezone recompute, catch-up due while closed), stored in `appDataDir()/alarms.json`. Main process schedules, rings a full-window overlay even when the window is hidden or in the tray, plays an alarm sound, exposes `rook:alarms*` IPC, intercepts plain-words alarm/timer chat deterministically before any model call, and runs the chosen bot at wake time with the answer posted to chat. New Alarms screen in Options with cards (label, time, repeat, on/off, next fire, last rang, Snooze 5/10, Delete), empty state with "Set an alarm", and a chat timer banner. The screen states plainly that alarms cannot ring while Rook is fully quit.
- **Phone (1.57.0, versionCode 82)**: new `Alarms.kt` (parser, repeat and timezone rules, SharedPreferences store `rook_alarms`/`alarms_v1`, exact AlarmManager scheduling, ringing notification with full-screen intent, sound, boot/package-replaced/timezone/time-change receivers, bot wake bridge, `set_alarm`/`list_alarms`/`cancel_alarm` tools), `AlarmsActivity` (same cards, empty state, add form, plain exact-alarm permission card), and `AlarmRingActivity` (full-screen card over lock screen with Snooze 5/10, Dismiss and wake status). Chat intercepts the same plain-words requests with the same confirmation lines, and shows the timer banner. `SCHEDULE_EXACT_ALARM` replaces `USE_EXACT_ALARM` so the honest blocked line is reachable.
- **Versions and notes**: phone 1.57.0 / 82, desktop 0.41.0, `CHANGELOG.md`, `ReleaseNotes.kt`, `desktop/src/lib/whats-new.js` updated. Rivet untouched; no voice added.

## What was run and passed

| Check | Result |
| --- | --- |
| Desktop suite `cd desktop && npm test` (local) | 367 tests, 364 pass, 3 skipped, 0 fail |
| Desktop suite on CI (`npm test`, including live smoke tests) | passed (Desktop build run `52241257622`) |
| Phone `gradle testDebugUnitTest --offline` (local, all suites) | 605 tests, 0 failures, 0 errors, 70 suites; `Piece64Test`: 10 tests, 0 failures |
| Phone `gradle testDebugUnitTest --no-daemon` (CI) | passed (Android build run `52241257431`) |
| Phone debug build `assembleDebug --offline` (local, used in emulator) | BUILD SUCCESSFUL |
| Android release build + release upload (CI) | success, tag `v1.57.0` |
| Desktop Windows installer + zip + release upload (CI) | success, tag `desktop-v0.41.0` |

`Piece64Test` covers plain-words parsing ("wake me at 7", "6:30 tomorrow", "remind me to call Mike at 3", "in 20 minutes remind me the oven is on", "every weekday at 8", "every Monday at 9 tell me the week's leads", "set a 20 minute timer", ambiguous "at 7" question), repeats, timezone change next-fire recompute, due-while-closed catch-up, exact-alarm-denied path, timer countdown, bot wake success/failure fallback and boot/package-replaced re-arm.

`desktop/test/alarms.test.js` (11 tests) covers the same alarm rules on desktop: parsing, confirmation lines, repeats, timezone recompute, due-while-closed, timers, snooze, bot wake prompt/failure fallback.

## Desktop proof in Electron (real app, screenshots viewed)

Proof app copy: `/tmp/p64_proof_app` with the same renderer/main code and proof hooks (`ROOK_SCRIPT_MODEL_BASE` on port 9391 and `ROOK_PROOF_QUIT_FILE`). Model replies came from a local scripted model endpoint, not a live provider key.

- **Catch-up due while closed**: stored an alarm due in the past, launched Rook; the full-window ring card appeared with the label "wake up" and the plain line "this was due at 6:18 am while rook was closed" plus the sound line. Screenshots viewed: `shots/desktop-catchup-1280x800.png`, `shots/desktop-catchup-390x844.png` (also `640x800`).
- **Ring while hidden**: the window was hidden (`document.hidden=true`) before the alarm fired; after firing the window was shown again (`hiddenAfter=false`) and the overlay was visible (`shots/desktop-ring-hidden-1280x800.png`). The ring card has the label in big text, Snooze 5, Snooze 10, and Dismiss.
- **Bot wake-up at ring**: alarm with a bot prompt showed "wake Scout"; the scripted model returned "Three new leads are ready for you: Acme, Northside and Harbor. I put them in one short list."; the card displayed the answer and the chat received it. Screenshots viewed: `shots/desktop-ring-wake-1280x800.png`, `shots/desktop-ring-wake-390x844.png`, `shots/desktop-ring-wake-640x800.png`, `shots/desktop-chat-wake-answer-1280x800.png`.
- **Snooze / dismiss**: Snooze 5 moved the next due time +5 minutes (`desktop-alarms-snoozed-1280x800.png`); Dismiss disabled the alarm and closed the overlay (`desktop-alarms-after-1280x800.png`).
- **Alarms screen cards**: label, time, repeat, On toggle, next fire, last rang, Snooze 5/10, Delete, with alarm cards above the add form. Latest screenshots viewed: `shots/p64cards-1280x800.png`, `shots/p64cards-390x844.png`, `shots/p64cards-640x800.png`.
- **Empty state**: "No alarms yet." with "Set an alarm" above the add form. Latest screenshots viewed: `shots/p64empty-390x844.png` (also `640x800` and `1280x800`).
- **Chat plain words and timer**: keyboard/chat input "set a 20 minute timer" and alarm requests produced plain confirmations and a chat timer banner "20 minute timer: 19:58 left". Screenshots viewed: `shots/desktop-chat-1280x800.png`, `shots/desktop-chat-390x844.png` (also `640x800`).
- **Fully quit line**: the Alarms screen shows one plain line saying alarms cannot ring while Rook is fully quit. This was read in the app UI; a fully quit app cannot display a ring by definition.

## Phone proof on the Android emulator (real AlarmManager path)

Details and raw logs are in `phone-emulator-evidence.md`, `phone-emulator-logs.txt`, `phone-prefs-after-snooze.xml`.

- API 35 emulator, AVD `p59`, 390x844, screen off, debug build 1.57.0/82.
- **Real ring**: a seeded one-time alarm at 06:33 fired by itself through AlarmManager at 06:33:51; `AlarmRingActivity` became the resumed window; notification `0|com.corbin.pocketagent|9701|null|10209`, channel `rook_alarms`, importance 4, category `alarm`, sound `content://settings/system/alarm_alert` and a full-screen intent. Screenshot viewed: `shots/phone-ring-fullscreen.png`.
- **Snooze**: tapped Snooze 5; card and notification closed; prefs showed `snoozeUntil=1798439958305` (06:39:18) and AlarmManager had exact RTC_WAKEUP entries at 06:39:18.305, 06:53:29.404 and 08:00:00.000 with `exactAllowReason=permission`.
- **Exact-alarm denied**: with `cmd appops set ... SCHEDULE_EXACT_ALARM deny`, the Alarms screen showed the plain blocked card saying exact alarms are blocked and where to allow them; screenshot viewed: `shots/phone-alarms-empty-exact-denied.png`.
- **Reboot re-arm**: ran real `adb reboot`; after boot `BOOT_COMPLETED` reached `AlarmSystemReceiver`, logcat shows `rearmed alarm=1 next=6:39 am exact=true` through alarm=4 and `BOOT rescheduled Piece 64 alarms` without launching the app; `dumpsys alarm` showed the exact entries again at 06:39:18.305, 06:53:29.404 and 08:00:00.000.
- **Alarms screen**: cards with label, time, repeat, On toggle, next fire, last rang, Turn off, Snooze 5/10, Delete, timer card "16:18 left", cards above add form (`shots/phone-alarms-cards.png`, viewed); empty state "No alarms yet." with "Set an alarm" above the add form (`shots/phone-alarms-empty.png`, viewed).
- **Chat and timer banner**: typed "wake me at 7:00 pm" in chat; Rook replied "alarm set for 7:00 pm, i'll wake you"; chat timer banner showed "timer · 20 minute timer: 16:47 left" (`shots/phone-chat-confirm.png`, viewed).

## What could only be unit tested / not verified live

- **Phone bot wake-up success and failure line**: not run in the emulator because the debug build has no model key or custom endpoint configured. Engine scheduling, prompt hand-off, run-finish handler and failure fallback are covered by `Piece64Test`.
- **Desktop live-model wake answer**: the Electron wake proof used a scripted local model, not a live model provider key. The prompt/run/answer path and failure fallback are covered by unit tests and the scripted Electron proof.
- **Phone app-update re-arm** (`MY_PACKAGE_REPLACED`): manifest receiver and unit test only; not re-installed over existing alarms on the emulator.
- **Phone timezone-change receiver** (`TIMEZONE_CHANGED`): next-fire recompute in a new zone is unit tested; emulator timezone was not changed after scheduling.
- **Phone Dismiss button**: dismiss/disable state is unit tested; the emulator proof tapped Snooze 5. Desktop Dismiss was exercised in Electron.
- **Audible sound**: desktop and phone use the system/alarm sound and HTML audio path; the ring card shows the sound line and the notification has the alarm sound URI. Sound was not acoustically recorded or listened to in the VM/emulator.
- **Emulator build vs CI release APK**: emulator proof used the locally built debug APK (1.57.0/82). The CI release APK below was downloaded and hashed, but not installed on the emulator.

## CI releases and recomputed artifact hashes

Both workflows ran from commit `e7c26aee2cc3c4bdefa1bdedc8fe5a8e1ad270b4` on `thatscorb98-create/rook`:

- Android build run `52241257431`: success. Release `v1.57.0`. Actions artifact `pocket-agent-apk`.
- Desktop build run `52241257622`: success. Release `desktop-v0.41.0`. Actions artifacts `rook-desktop-windows` (installer + zip) and `rook-desktop-live-image`.

Files downloaded from the public GitHub releases and hashed locally:

| Release asset | URL | Bytes | SHA-256 (recomputed from downloaded file) |
| --- | --- | ---: | --- |
| `pocket-agent.apk` | https://github.com/thatscorb98-create/rook/releases/download/v1.57.0/pocket-agent.apk | 5,669,561 | `b40d6bb8b7e6aba64bab4c38c67aecd8f3efb3371936f1162702d8d26ea830e5` |
| `Rook-Setup-0.41.0.exe` | https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.41.0/Rook-Setup-0.41.0.exe | 88,115,714 | `1cdeaf0defc0718debc5bf96e9d7a662b78b1f304fef121715a8650b9f125726` |
| `Rook-0.41.0-win.zip` | https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.41.0/Rook-0.41.0-win.zip | 122,017,073 | `99ac50178bfd3d7d9741e8916dee52087fdbf3b74524bfea7ebb32ca63dbfc74` |

No Rivet files were changed. No voice feature was added.
