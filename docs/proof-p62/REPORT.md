# Piece 62 proof report — background jobs and durable run queue

Date: 2026-12-28. Main source commit: `191be83191` ("Piece 62: background jobs and durable run queue").
Backup branch created first: `backup-before-p62-background-jobs` at `c0566a8`.

## What changed

**Phone (1.55.0, versionCode 80)**
- Plain Normal chat turns now start a foreground `RunWorker` through WorkManager (`beginUniqueWork` with `KEEP`) instead of an in-activity coroutine. A process-wide `RunWorkerGuard` prevents a second copy of the same active job/prompt.
- Scheduled `JobWorker` runs are enqueued as durable WorkManager work with `KEEP` policies and set a foreground notification while they run. WorkManager re-arms active jobs in `RookApp.onCreate` and `BootReceiver` independently of the activity. The in-app minute scheduler stays for in-app precision.
- SQLite `MemoryDb` version 20 -> 21 adds `run_queue` (id, bot_id, bot_name, prompt, started_at, step, last_note, status, result, finished_at, notified, delivered, away, source). On start/boot, queued rows re-enqueue; stale running rows become `interrupted` with the plain phone line. Completed/interrupted rows stop the worker from running again.
- One notification per finished job (`Rook: done · <job>`, `Rook: needs you`, `Rook: failed`) with the real result line; tap opens that job's chat/bot. No step notifications. Respects `Notifier.canNotify` and per-bot `BotNotifyRules`; Abliterated mode clears the queue and exits without data or notifications.
- Chat shows the kept-going card ("I kept going while your phone slept. Here's where I got to:"), the interrupted card with "Run it again", and a live running step line ("running in the background"). Bots page and Tasks job list show background runs and the honest status lines.

**Desktop (0.39.0)**
- New `RunQueue` in `desktop/src/lib/run-queue.js` persisted in `memory.json` schema 4 -> 5 under `runQueue` (same fields as the phone). There is no SQLite on desktop; `memory.json` is the existing store and is migrated atomically on load. This is the honest difference from the phone's SQLite migration.
- New `desktop/src/lib/atomic.js` writes `memory.json`, sync files and `ids.json` via temp file + fsync + rename.
- Running jobs are queued before the provider call. A hidden tray window keeps the process alive; a run finishing while hidden gets "I kept going while Rook stayed in the tray. Here's where I got to:" saved and shown. Explicit Quit aborts an active turn, persists it as `interrupted` with "that run stopped when Rook closed, tap to run it again", and on next launch recovery shows the card and "Run it again". Stale rows never stay spinning.
- Bots page shows a "Background runs" card plus per-bot "running in the background"/interrupted status. Chat shows running, done, needs you, interrupted and retried states. Abliterated mode is blocked while a run is active.

Rivet and voice were not touched.

## Tests

- Phone: `gradle testDebugUnitTest --offline` on the final source: **BUILD SUCCESSFUL in 3m 25s**; XML results: 68 suites, **585 tests, 0 failures, 0 errors, 0 skipped** (includes new `Piece62Test` with 7 tests).
- Desktop: `cd desktop && npm test`: **352 tests, 349 pass, 0 fail, 3 skipped** (includes new `piece62.test.js` with 8 tests).
- Note: phone unit tests run against a local JVM; Android framework pieces (WorkManager, SQLiteOpenHelper) are exercised where the project's existing Robolectric/JVM test setup allows. See "Still unverified" for what was not run end to end.

## Desktop proof — real Electron app

Proof was done against a copy of the current `desktop/src` in `/tmp/p62_proof_app` with two proof-only hooks (not in the product source): an endpoint override to a local scripted OpenAI-compatible provider (`ROOK_SCRIPT_MODEL_BASE`, port 9360) and a quit-file watcher that triggers the same `isQuitting=true; app.quit()` path as the tray Quit (`ROOK_PROOF_QUIT_FILE`). The Electron app, IPC, renderer, tray, memory store and atomic writes are the real product code. Script and drivers are in this folder: `src/../scripted-model.js`, `driver1.js`, `driver2.js`; model call log is `desktop/scripted-model-calls.json`.

Proof sessions covered:
1. Start run -> Bots/chat show "running in the background".
2. Needs-you run -> needs-you bubble and Bots card.
3. Tray: close window (hide) while a 12-second run is active -> process stays alive, run finishes while hidden -> result saved with kept-going prefix and shown on reopen:
   `I kept going while Rook stayed in the tray. Here's where I got to:\n\nThe tray run finished and the answer is 42.`
   Saved row has `away=true`.
4. Quit mid-run -> process exits cleanly, persisted row `interrupted` with exact line `that run stopped when Rook closed, tap to run it again`; relaunch shows the card with "Run it again"; retry succeeds -> `done` with `The retried run is done and the answer is 7.`
5. Final `memory.json` had schema key and 5 `runQueue` rows: done (away false), needs_you, interrupted (retried true), done (retry), done (away true).

Screenshots at 1280x800, 640x800 and 390x844 were captured and the key ones were actually viewed. Authoritative post-fix sets in `desktop/`:
- `chat-running-tray-{1280x800,640x800,390x844}.png` — running line visible.
- `chat-tray-kept-going-{1280x800,640x800,390x844}.png` — done + kept-going prefix.
- `chat-needs-{1280x800,640x800,390x844}.png` — needs you.
- `chat-interrupted-{1280x800,640x800,390x844}.png` — interrupted + Run it again.
- `chat-retried-{1280x800,640x800,390x844}.png` — retried done.
- `bots-states-*`, `bots-running-final-*` — Bots page background runs and per-bot status.
Text dumps: `chat-tray-kept-going.txt`, `chat-needs.txt`, `chat-interrupted.txt`, `chat-retried.txt`, `bots-running-final.txt`, `bots-states.txt`.

## Phone proof — real Android emulator (AVD p59)

Environment: AVD `p59`, Android 35 x86_64, `wm size 390x844`, `wm density 160` (exact 390x844 presentation viewport).

1. **Real upgrade/migration**: emulator had the previous app installed (`versionCode 78`, `1.53.0`). The new debug APK (`versionCode 80`, `1.55.0`) was installed with `adb install -r` over it and launched. App launched without crash; SQLite reported `PRAGMA user_version = 21` and the new `run_queue` table (see `phone/sqlite-migration-and-rows.txt`). `What's new in Rook 1.55.0` shown in `phone/p62_phone_launch.png`.
2. **Recovery on real Android**: a seeded `running` row was present when the app process started; `RookApp.onCreate` recovery marked it `interrupted` with the exact phone line, and the second interrupted card appeared in chat.
3. **UI states**: `run_queue` rows (done/needs_you/interrupted, and a running row inserted to show the live state) were seeded with the emulator's `sqlite3` via `run-as`. Viewed screenshots:
   - `phone/p62_phone_first.png` — chat kept-going done + needs-you cards and interrupted card with `RUN IT AGAIN`.
   - `phone/p62_phone_chat_running2.png` — chat running step line `running in the background` + working.
   - `phone/p62_phone_bots_running.png` — Bots page "Background runs" with running and interrupted lines, and Rook row `running in the background`.
   - `phone/p62_phone_tasks.png` — Tasks job list showing running, needs you, done, interrupted.
   - `phone/p62_phone_launch.png` — release notes.
4. **What was NOT run on the emulator**: there is no built-in model key in the debug build and no live provider credentials in this VM, so the actual foreground `RunWorker` provider call, WorkManager deferral across process death, periodic `JobWorker` firing while the app was never opened, and the finished notification/tap flow were not exercised end to end on Android. Those paths are compiled into the APK and covered by JVM unit tests only (see below).

## Still unverified / limits
- Phone background WorkManager execution end to end (foreground service survival, kill/restart mid-provider call, scheduled job firing with app never opened, notification permission/post/tap) is not emulator-proven; UI/recovery/migration/visual states are emulator-proven, worker logic is unit-tested only.
- Desktop proof used a scripted provider, not a live model; the Electron tray/quit/atomic/UI paths are real.
- Desktop CI artifacts are Windows binaries; they were not run on Windows here.
- Desktop has no SQLite DB; the durable queue migration is `memory.json` schema 4 -> 5 (reported above).

## CI builds and release artifacts

Source commit `191be83191`; both workflows dispatched on `main`:
- Android build run `52228745325`: **success** (workflow_dispatch, main, commit 191be83)
- Desktop build run `52228745184`: **success** (workflow_dispatch, main, commit 191be83).

Artifacts were downloaded from the CI release pages and hashed locally (release assets are the exact files uploaded by the CI jobs; Actions artifact zips require auth, the release assets are public):

| Artifact | Workflow / Actions artifact | Bytes | SHA-256 |
|---|---|---:|---|
| `pocket-agent.apk` | Android build run `52228745325` / `pocket-agent-apk`, release `v1.55.0` | 5,569,725 | `7a2c28a64676dd848f1d43acdf1c42d5fd140503244adcbbbed15226ea331e67` |
| `Rook-Setup-0.39.0.exe` | Desktop build run `52228745184` / `rook-desktop-windows`, release `desktop-v0.39.0` | 88,091,203 | `ae3382554adce98026ef06f57b3cb6c365db5d705fc01ea0bb144e5381966f5e` |
| `Rook-0.39.0-win.zip` | Desktop build run `52228745184` / `rook-desktop-windows`, release `desktop-v0.39.0` | 121,987,007 | `9c7da70d883a9e9c70883adbb95fa80859489abdf8efb12eb263cc88a1846ff3` |
| `rook-desktop-live-image` (Actions artifact) | Desktop build run `52228745184` | 48,723 (Actions zip) | not downloaded (not a user artifact) |

Release pages: `https://github.com/thatscorb98-create/rook/releases/tag/v1.55.0` and `https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.39.0`.
