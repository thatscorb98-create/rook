# Piece 82 report - pick the machine that runs the job

Phone 1.78.0 (versionCode 103), desktop 0.62.0.

Backup branch `backup-before-p82-machines` is on the remote at `f387e05`. Main has the Piece 82 work. No Rivet files were touched. No tests were deleted or weakened.

## What changed

- **Machine list on phone and desktop.** Only real heartbeat records appear: this phone, this laptop and paired copies that have really been seen. Each row shows the name the user set, platform, app version, last seen time and whether it can run a long job now. Rook never invents a machine or a name. Phone: Settings > Machines. Desktop: Settings > Machines.
- **Two clear states.** A fresh heartbeat shows "Reachable now" with the time. A machine that is off or quiet shows "Not reachable" with last-seen time and "Not offered for work". Stale machines are never picked for work.
- **Machine choice on every job.** A job can choose this device, a named machine or auto. Auto sends local-file work or long runs to a reachable laptop and keeps a quick job on the phone, with one plain reason line. An explicit choice overrides auto. A chosen machine that is not reachable gives a plain error and is not used.
- **Lost machine card.** When the machine running a job goes stale, the job stops once and the card says: `<name> went away during this job. Nothing is running on either machine now.` It shows Retry here and Retry there. Retry there stays disabled while that machine is not reachable. The lost job is marked interrupted, so it cannot keep running or start a duplicate copy.
- **Machine in chat.** Every job card or finished job bubble shows `On <machine>` in small plain text. Asking "which machine is this on" uses a new `which_machine` tool and answers from the latest real run record in one line.
- **Machine sync.** A new sync kind `machines` carries machine entries (including removal tombstones) and each job's machine newest-wins. A rename or removal survives sync and a later heartbeat cannot bring a removed machine back. Removing a machine removes only the list entry; files, memory and other data on that machine stay where they are.
- **Secrets.** Passwords and keys never leave the machine where they were entered. Machine records hold only id, name, platform, app version, last seen, long-job ability and name/update times. They never hold passwords, tokens or keys.
- **Migration.** Phone DB goes from 34 to 35: adds the `machines` table and `machine_id`, `machine_name`, `machine_choice`, `machine_reason`, `machine_lost` on `run_queue`; old columns stay and old jobs get this phone as their machine. Desktop schema goes from 16 to 17: adds `machines` and `localMachineId`; old fields stay and old jobs get this laptop as their machine.

### Main files

- Phone: `app/src/main/java/com/corbin/pocketagent/Machines.kt` (new), `MachinesActivity.kt` (new), `MemoryDb.kt`, `RunQueue.kt`, `Sync.kt`, `Tools.kt`, `Agent.kt`, `MainActivity.kt`, `ChatAdapter.kt`, `Session.kt`, `ProofSeed.kt`, `Nav.kt`, `OptionsActivity.kt`, `item_agent.xml`, `AndroidManifest.xml`, `ReleaseNotes.kt`, `app/build.gradle.kts`; tests `Piece82Test.kt` (new) and updated existing tests.
- Desktop: `desktop/src/lib/machines.js` (new), `memory.js`, `run-queue.js`, `sync.js`, `tools.js`, `prompt.js`, `nav.js`, `whats-new.js`, `src/main/main.js`, `src/main/preload.js`, `src/renderer/app.js`, `index.html`, `styles.css`, `package.json`, `package-lock.json`; tests `desktop/test/piece82.test.js` (new), fixture files and updated existing tests.
- Proof and release: `docs/proof-p82/run_proof.js`, `docs/proof-p82/desktop-result.json`, `docs/proof-p82/shots/*`, `docs/proof-p82/phone/*`, `.github/workflows/phone-proof-p82.yml`, `.github/workflows/desktop-proof-p82.yml`, `CHANGELOG.md`.
- The initial Piece 82 commit changed 81 files. A one-file follow-up fixed the phone proof keyboard back press.

## Test counts

- Phone full local suite: **767 tests, 0 failures, 0 errors, 0 skipped** (90 XML result files). `Piece82Test`: **11 passed**.
- Desktop local `npm test`: **547 tests, 544 passed, 0 failed, 3 skipped**. `desktop/test/piece82.test.js`: **11 passed**.
- Local release build succeeded; CI Android build ran the full phone suite again and succeeded.

## CI runs on main

- Android build: run `52524440054`, **success**.
- Desktop build: run `52524439870`, **success**.
- Desktop proof P82: run `52524439999`, **success**, result `ok: true`, `layoutProblems: []`.
- Phone proof P82: run `52527185077`, **success**, result `ok: true`. An earlier run `52524439298` failed only because the proof script pressed back when the keyboard was hidden and left the app; the script was fixed and the rerun passed.
- Note: the older generic `Phone proof` workflow also auto-runs on pushes to main and failed on a proof screenshot push (`52525744275`). The requested Piece 82 proof workflow and both build workflows above are green.

## Proof results

### Phone (real release APK on Android API 35 emulator, 1080x2340)

Result: `ok: true`. Three shots committed under `docs/proof-p82/phone/shots/`:

- `machine-list.png` - This phone (Reachable now, 1.78.0, cannot run long job), Spare tablet (Not reachable, last seen 720s ago, not offered for work), Corbin laptop (Reachable now, 0.62.0, can run a long job now). Removal and secret notes are visible.
- `job-card-machine.png` - "Check the weather" result shown on This phone with the small line `On This phone`.
- `lost-machine-retry.png` - `Corbin laptop went away during this job. Nothing is running on either machine now.`, `On Corbin laptop`, Retry here enabled, Retry there disabled, `Corbin laptop is not reachable now.`, and exactly one lost card.

Proof checks recorded: machines shown `This phone`, `Corbin laptop`, `Spare tablet`; job machine `On This phone`; lost cards `1`; scripted laptop peer lost `true`.

### Desktop (real Electron app on Xvfb, 390x844 and 1280x800)

Result: `ok: true`, `layoutProblems: []`, 6 shots committed under `docs/proof-p82/shots/`:

- `machine-list-390x844.png` and `machine-list-1280x800.png` - This laptop, Corbin laptop reachable and long-capable, Spare tablet stale and not offered.
- `job-card-machine-390x844.png` and `job-card-machine-1280x800.png` - job card with `On This laptop` and `This laptop was picked because this job is quick.`
- `lost-machine-retry-390x844.png` and `lost-machine-retry-1280x800.png` - lost line, `On Corbin laptop`, Retry here, disabled Retry there with `Corbin laptop is not reachable now.`, one lost card.

Proof checks recorded: `staleTabletOffered: false`, `lostCardCount: 1`, `retryThereDisabled: true`, `layoutProblems: []`.

**No real second machine was used.** Both proofs used two local scripted peers only (one fresh laptop peer and one stale tablet peer) and a local scripted model. No live provider was called.

## Release links and SHA-256

- Phone v1.78.0 (versionCode 103): https://github.com/thatscorb98-create/rook/releases/download/v1.78.0/pocket-agent.apk
  - Size 6,157,601 bytes
  - SHA-256 `a051f7a8b5041b43e0a6f40f1a34bb3d65d71beea4be61a5d94ec78af245b885`
- Desktop v0.62.0 installer: https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.62.0/Rook-Setup-0.62.0.exe
  - Size 88,273,594 bytes
  - SHA-256 `44b8cc45aa2b5d0326afaa7ff712021ed9f01249fe78859bfaad4ae8ecb5f804`
- Desktop v0.62.0 portable zip: https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.62.0/Rook-0.62.0-win.zip
  - Size 122,217,898 bytes
  - SHA-256 `5a2e4b32f8ee21e4635298c83118607c178302bb1d5bc90c6dc12fd67a52cdfa`

## Confirmed on screen

- Phone emulator shots: machine list with reachable and stale states, job result with `On This phone`, lost-machine card with lost line, `On Corbin laptop`, Retry here enabled, Retry there disabled and the not-reachable note.
- Desktop Electron shots at both sizes: machine list, job card with `On This laptop` and real quick-job reason, lost-machine card with Retry here and disabled Retry there, no layout problems.
- Release assets are attached to their releases and were downloaded to compute the hashes above.

## Unit-tested only

- A machine appears only after a real heartbeat; stale machines are not offered.
- Explicit choice overrides auto; auto picks laptop for local-file files/long runs and current machine for quick jobs, with the real reason.
- Lost-machine check stops a job once and does not run it twice.
- Rename, remove, tombstones and newest-wins machine/job-machine sync; removing a machine does not delete data.
- Phone DB 35 and desktop schema 17 migration keep old fields and assign old jobs to the current device.
- `which_machine` answer line from the latest run record.

## Unverified and limitation

- **No real second machine was used and cross-machine execution is not wired yet.** A job explicitly sent to another reachable machine is recorded, queued and shown as waiting for that machine, but this build has no transport to carry the job to that machine. The lost-machine proof used a seeded active job assigned to the scripted laptop peer. Real cross-machine job execution needs a real paired peer and a follow-up transport piece.
- Phone proof ran on the Android API 35 emulator, not a physical phone. The Windows installer was built by CI but not installed on Windows in this workspace.
- Sync was tested through the sync code and unit tests, not between two live devices.

## Needs from Corbin

- A real second paired machine to test live cross-machine execution when that transport is added.
- A quick install check of the phone APK and Windows installer on his real devices.
