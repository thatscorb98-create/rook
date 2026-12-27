# Piece 48 proof: Bot templates, duplicate, pause and export (desktop-v0.24.0 / v1.41.4)

## What was built
- **Templates (phone + desktop):** `New bot` starts with six chips: **Blank, Researcher, Writer, Coder, Planner, Errand runner**. Choosing one fills name, a one-line job, multi-line instructions, colour, model (`gemini` for most, `nvidia` for Coder, shared chain for Blank) and the app/tool permission switches. Everything stays editable before **Create bot / Create**. The same template data and words live in phone `BotTemplates.kt` and desktop `desktop/src/lib/bot-templates.js`.
- **Instructions:** bots gained a multi-line `instructions` field separate from the one-line job. It is sent to the model in single chat, handed-out tasks and group chats (`BotPrompt` / `Prompt`), saved on phone DB version **17** (`instructions`, `paused` columns; migration from versions 4–16), carried in the sync bots kind (KINDS still 10), and stored/normalized on desktop.
- **Duplicate (one bot's Settings page):** `Duplicate bot` copies instructions, job, colour, model, permissions and notify into a new active bot named with a clear copy suffix (`Scout copy`, then `Scout copy 2`). It does not copy chats, memory, library items or run history. Lead is false, paused is false.
- **Pause (one bot's Settings page):** `Pause bot` / `Resume` on phone `BotSettingsActivity` and desktop bot Settings (`Bot actions` card). Phone hub cards and desktop hub cards show a `Paused` tag and line; the bot's chat shows `This bot is paused.` with a `Resume` button (phone chat banner, desktop bot chat card). Pausing stops routines, scheduled jobs, triggers, workflows, Local Reach Workshop and lead check-ins without deleting anything; phone cancels/re-arms the WorkManager/alarm/check-in work, desktop gates the LRW auto-start/manual run, custom workflow runner, workflow run IPC, trigger instruction/workflow runner and timer tick, and the lead check-in timer. Resume brings them back on.
- **Export / import:** `Export bot` writes one `.rookbot` JSON file (format `rook-bot`, version 1) with name, job, instructions, colour, model, notify, lead, paused and permissions (`denyApps`, `denyVault`, `denyTools`). Phone uses the system save/open picker; desktop uses native save/open dialogs. Import on a name clash becomes `<name> copy`. The export line is `Exported <name> to <file>. No keys, no chats, no memory and no Vault values are in the file.` and the same no-secrets line shows under the buttons and on import. No keys, chats, memory, library, run history or Vault values are read or written into the file.
- **Abliterated:** keeps Bots off on both platforms (new IPC handlers and screens refuse/underline Bots off as before).
- **Versions:** phone `1.41.4` / versionCode `65` with offline What's new notes; desktop `0.24.0` / tag `desktop-v0.24.0` with offline What's new notes. `docs/GROK-ALTERNATIVES.md` item 4 marked done and section 13 added.

## What was tested and passed
- Desktop: `cd desktop && npm test` -> **249 tests, 246 pass, 0 fail, 3 skipped** (the existing real-image smoke tests skip without image keys). Baseline was 244 total; new `desktop/test/bot-templates.test.js` adds **5 tests**, all pass:
  1. six templates and words match the phone; Blank empty, five ready-made have job/instructions/colour/model/tool denies; pause words match;
  2. Researcher template bot makes a real reply through `Agent.run` with the real `Prompt` and fake chat transport; system carries the instructions and the reply comes back intact; group prompt also carries them;
  3. duplicate copies every setting/permission/instruction with `Scout copy` / `Scout copy 2`, and a real `MemoryFile` proves the copy has zero facts, messages, skills and library rows while Scout's rows are unchanged;
  4. pause gate / paused persistence keeps the bot record and resume flips it back without deleting it;
  5. export then import round-trips all settings and sorted permissions; clash gets `Planner copy`; exported JSON has no keys/chats/memory/Vault/library/run fields; bad files are refused.
- Phone: `gradle testDebugUnitTest --no-daemon` -> **484 tests, 54 classes, 0 failures, 0 errors, 0 skipped**. Baseline was 478 tests / 53 classes; new `Piece48Test.kt` adds **6 tests**, all pass:
  1. six templates, ready-made fields, no-secrets line and pause words;
  2. Researcher template bot makes a real reply through `Agent.run` with `BotPrompt.single`, using a fake `ModelClient`; system carries the instructions and the reply arrives;
  3. duplicate keeps settings/permissions/instructions, names `Scout copy`/`Scout copy 2`, no chat/memory/library/run fields, copy is active and non-lead;
  4. a paused bot's due routine does not run (no model call, no run row, no chat rows, routine still exists) and resume makes the same routine run and write its result;
  5. exported then imported bot matches the original field-for-field (paused included); name clash becomes `Planner copy`; export line has the no-secrets sentence; bad files refused;
  6. pause/resume/blocked lines match.
- Phone compile after version/notes bump: `gradle compileDebugKotlin --no-daemon` -> **BUILD SUCCESSFUL**.
- Desktop renderer/main/lib syntax: `node --check` on `app.js`, `main.js`, `bot-templates.js` -> OK.
- Backup branch `backup-before-p48-bot-templates` was created first from main `005846e5939974b9481e58c19caa6d2156ef11d7`.

## What is still unverified
- **Phone UI was not viewed on a phone or emulator**: template chips, instructions field, model/permission toggles, Bot actions card, paused tag and the paused chat banner with Resume compiled and their logic is tested, but no screen was opened.
- **Desktop GUI was not viewed in Electron for this piece**: renderer wiring is syntax-checked and its pure logic tested, but no screenshot/click-through proof was produced; buttons, dialogs and layout should be checked by hand.
- **Phone SQLite migration 16 -> 17 was not run against an old database file** on a device/emulator; the migration compiled and JVM tests pass; CI runs JVM tests, not instrumentation.
- **Real phone automation workers were not fired**: pause/resume gating is proven at `RoutineEngine` level and compile-level for WorkManager, trigger, job, workflow, LRW and lead check-in hooks, not by a real Android scheduled job.
- **Desktop pause gates were checked by code and pure gate tests**, not by firing the real timers/trigger service in a running app.
- **Real file picker/save dialogs were not clicked** on either platform; export/import JSON round-trip is tested.
- **Windows installer was not run on this Linux VM**; CI builds and attaches it from the tag.

## CI, versions and tags
- Phone: `1.41.4` / versionCode `65`. Desktop: `0.24.0`, tag `desktop-v0.24.0`.
- Main source commit: `7cdee54bc55f0d1fca9b30e201fbba5d4519864c` (pushed through temporary workflow `tmp-p48.yml`, commit `8b1013cec443a249eefd3b4c7921d9c279ec0f4a`; the Android build started on that temporary commit, run `52167406030`, was cancelled).
- Desktop workflow (`desktop.yml`, run `52167559525` on `7cdee54`): **success**. Release `desktop-v0.24.0` (target `7cdee54`) has:
  - `Rook-Setup-0.24.0.exe` — 88,025,316 bytes — sha256 `8dabfe799ca705ee5cb9785f77dc4cc88758e2c4b60135bdaf7fe080de23b756`
  - `Rook-0.24.0-win.zip` — 121,905,073 bytes — sha256 `84dad7d781632b8c246aed0e258e49cd446ceff54c062acce83cca7b54febeef`
- Android workflow (`android.yml`, run `52167559469` on `7cdee54`): **success** (unit tests, release APK build and release attach). Release `v1.41.4` (target `7cdee54`) has:
  - `pocket-agent.apk` — 5,396,993 bytes — sha256 `130560b84933bbfbfd3a7b1e1e9fa8a6e8e6c21866f17dbadb2ca6f177800e5b`
- These hashes were computed from the downloaded release assets on this VM.
