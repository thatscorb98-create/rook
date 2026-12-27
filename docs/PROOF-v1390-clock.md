# Piece 40 proof — real Clock app alarms and timers (phone v1.39.0)

- Release tag: `v1.39.0` (phone versionName `1.39.0`, versionCode `58`). Desktop left untouched at `0.17.0` (one prompt line only).
- Final APK: `pocket-agent.apk`, **5,318,729 bytes**, sha256 **`1088ad9521c1dcc2cd9faad110794aeb26528f35b905db22513983bc793e929f`**.
- Release URL: <https://github.com/thatscorb98-create/rook/releases/download/v1.39.0/pocket-agent.apk>
- Backup branch: `backup-before-p40-clock-alarms` at `321e48bdbbca72e4b8eb5c466da9cf35b2878815` (live main after v1.38.0).
- Code commits: `7590411fe5c3cc9d2b661a3cf7810a655cf8be75` ("Piece 40: real Clock app alarms and timers"), `2506117df33666e2480b3d04f297f10adf1b07fe` ("Piece 40: wait for cold Clock start and keep clock card on return"), `79c80daf10d4f694c47d5fda94be30ea3ae68e25` ("Piece 40: answer alarm list questions plainly").
- Final marker commit: `25e1c4c3a6f040542cf0ef09e2fa5b4aaf5d9408` (temporary `.p40-marker` to trigger the release build; removed by the docs cleanup commit).
- Final Android CI run: **`52032577707`** — success (full unit suite passed, release APK built and attached to `v1.39.0`). The release APK was downloaded, sha256 checked, installed over the previous version, and the emulator reports versionName `1.39.0`, versionCode `58`.
- Emulator: `emulator-5554`, logical 390x844 (override 780x1688 at density 320), API 35. Screenshots are in `docs/proof-p40/`.

## What passed live on the final APK

1. **Alarm with skip-UI allowed** — sent `set an alarm for 7am labeled wake up` in Normal with Google Clock (`com.google.android.deskclock`) enabled and cleared.
   - `logcat -s RookClock` showed `start action=android.intent.action.SET_ALARM hour=7 minute=0 length=-1 message=wake up skip_ui=true`, then `result type=alarm ok=true fallback=false no_clock=false card=Alarm set for 7:00 am, 'wake up'`.
   - Google Clock logged `HandleSetApiCalls: Created new alarm: Alarm {id=3, enabled=true, hour=7, minute=0, ...}` and `AlarmManager` showed next alarm `2026-12-27 07:00:00`.
   - The chat showed the step `Setting a 7:00 am alarm in the Clock app`, result `Alarm set in Clock app`, and the card **`Clock app` / `Alarm set for 7:00 am, 'wake up'`**. Screenshot: `01_alarm_skip_ui_allowed.png`.
2. **10 minute timer** — sent `set a 10 minute timer for tea`.
   - `RookClock` showed `start action=android.intent.action.SET_TIMER hour=-1 minute=-1 length=600 message=tea skip_ui=true`, then `result type=timer ok=true fallback=false` and card `Timer set for 10 minutes, 'tea'`.
   - Google Clock logged `Events: [Timer] [Create] [Intent]` and `Events: [Timer] [Start] [Intent]`; the running timer notification was present on the Timers channel with `Σ0:10:00`.
   - The chat showed `Setting a 10 minute timer in the Clock app`, `Timer set in Clock app`, and the card **`Clock app` / `Timer set for 10 minutes, 'tea'`**. Screenshot: `02_timer_10_minutes_card.png`.
3. **Fallback when skip-UI is refused** — Google Clock honors `SKIP_UI`, so for this path only, Google Clock was temporarily disabled and a small local test Clock app (`com.corbin.clocktest`, removed after proof) was installed. It accepts `ACTION_SET_ALARM` but finishes without creating an alarm when `SKIP_UI=true`, and opens a pre-filled screen when `SKIP_UI=false`.
   - Sent `set an alarm for 7:15am labeled fallback test`.
   - Logcat showed `RookClock: start ... hour=7 minute=15 ... message=fallback test skip_ui=true`; `TestClock: skip_ui refused: no alarm created`; `RookClock: skip_ui alarm not confirmed in AlarmManager; retrying normal`; `RookClock: start ... skip_ui=false`; `TestClock: normal alarm intent opened pre-filled hour=7 minute=15 message=fallback test`; and `RookClock: result type=alarm ok=true fallback=true no_clock=false card=Alarm set for 7:15 am, 'fallback test'`.
   - The test Clock screen showed **`Alarm pre-filled for 7:15` / `fallback test` / `SKIP_UI=false. Ready to save.`** (`03_fallback_skip_refused_prefilled_clock.png`). Back in Rook the chat showed the card **`Alarm set for 7:15 am, 'fallback test'`** (`04_fallback_card.png`). Google Clock was re-enabled and the test app uninstalled afterwards.
4. **No Clock app line** — with both Clock handlers removed, sent `set an alarm for 8am`.
   - `RookClock` showed `result type=alarm ok=false fallback=false no_clock=true card=`.
   - The tool step showed `Setting a 8:00 am alarm in the Clock app` / `No Clock app for this`, and Rook's reply was one plain line: **`The phone does not have a Clock app available for alarms. I can set a Rook reminder that fires at 8:00 am instead — would you like me to do that?`** No alarm was set and the app did not crash. Screenshot: `05_no_clock_app_line.png`.
5. **Reading alarms back** — enabled Google Clock, sent `show my alarms`.
   - Rook answered immediately (no model call, no screen control, no invented list): **`The phone does not let an app list the alarms in your Clock app.`** Screenshot: `06_reading_alarms_plain_line.png`.
6. **Missing time asks one short question** — sent `set an alarm`.
   - Rook asked **`What time would you like the alarm for, and what label should it have?`** and `dumpsys alarm` showed no next alarm clock (no alarm was set). Screenshot: `07_missing_time_short_question.png`.
7. **Abliterated works and writes nothing** — switched to Abliterated (fresh incognito chat) and sent `set an alarm for 9am`.
   - `RookClock` showed `start action=android.intent.action.SET_ALARM hour=9 minute=0 length=-1 message=9am skip_ui=true`, `result type=alarm ok=true fallback=false`, and `card added ... mode=ABLITERATED`. Google Clock logged `HandleSetApiCalls: Created new alarm: Alarm {id=5, enabled=true, hour=9, minute=0, ...}`.
   - The Abliterated chat showed the step `Setting a 9:00 am alarm in the Clock app`, `Alarm set in Clock app`, and the card **`Clock app` / `Alarm set for 9:00 am, '9am'`**. Screenshot: `08_abliterated_alarm_no_writes.png`.
   - Before and after the Abliterated alarm: SQLite `fixer_memory.db` sha256 stayed **`0ff111998a23079310678e14b4f10ce8e3ff59d54b9c503016f82df37db70588`** both times (all table row counts equal; `tasks=5`, `timers=0`, `facts=0`, `custom_providers=0`); app files stayed `profileInstalled` (`b6046961...`) and `sync/tasks.json` (`592c42ff...`), both unchanged; no new files were created. The alarm card lived only in the unsaved incognito chat.
8. **Desktop left at 0.17.0** — only a one-line prompt rule was added in `desktop/src/lib/prompt.js` saying this is a phone feature and offering a Rook reminder; `node --check` passed. Desktop was not built or run live.

## Passed in unit tests and CI

`app/src/test/java/com/corbin/pocketagent/Piece40Test.kt` (11 tests) passed locally and in CI run `52032577707`, along with the full unit suite (`gradle testDebugUnitTest`):
- alarm time parsing and formatting (`7:00 am`, midnight, noon), readable step/card wording;
- timer duration parsing (`10 minutes`, `1 hour 30 minutes`, hours/minutes/seconds, numeric seconds), invalid and zero durations refused;
- missing/wrong time and bad type ask one short question, never guess;
- `ACTION_SET_ALARM` / `ACTION_SET_TIMER` intent specs with skip-UI true and normal variants;
- skip refusal retries normal once for both alarm and timer; unconfirmed skip alarm falls back; two refusals fail plainly without another retry;
- resolveActivity false and vanished handler give the plain no-Clock-app line and Rook reminder offer (and the Abliterated version);
- ToolRunner wires `set_clock_alarm`, returns the question when time is missing, and Abliterated leaves facts, tasks and files empty;
- list questions (`show my alarms`, etc.) are recognized without catching set/cancel requests; prompts include the clock rules, list limit and desktop phone-feature rule.

## Unverified or not done, and why

- **Reading alarms/timers back is not possible**: Android has no public API to list Clock app alarms or timers. Rook says so plainly and does not fake it.
- **Timer fallback live was not exercised**: the live fallback proof used an alarm because `AlarmManager.nextAlarmClock` lets Rook confirm an alarm landed. Android exposes no public timer list, so a Clock app that silently ignores `SKIP_UI` for a timer cannot be detected; the timer retry path is covered by unit tests (refused start) and the same runner code.
- **Live fallback used a local test Clock app**: real Google Clock honors `SKIP_UI`, so it cannot demonstrate refusal. The test app was installed only for that step and removed; Google Clock was restored. The final emulator state has Google Clock enabled and no test app.
- **Abliterated model reliability**: on two earlier labeled phrasings (`6:45am labeled abliterated wake`, `8:15am labeled abliterated wake`) the Abliterated model returned plain text without calling the tool (one reply even claimed the alarm was set). The chat was reset and `set an alarm for 9am` called the tool, created the real alarm and showed the card; no memory, file or sync writes occurred. This is model behavior, not a tool failure, but it means labeled Abliterated phrasings were not consistently handled by the model in this run.
- **Desktop runtime**: desktop stays 0.17.0 and was not launched here; only the one-line prompt change was syntax-checked.
