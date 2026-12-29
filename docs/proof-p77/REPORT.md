# Piece 77 proof report: bots as coworkers (peer reads)

## What changed

Phone (1.73.0, versionCode 98):
- `app/src/main/java/com/corbin/pocketagent/BotPeer.kt` (new): `peer_bot` rules and controller (`list` and `read`), own visible bots only, hidden/archived/caller excluded, per-bot coworker switch gate, Abliterated blocked, plain-person wording with no raw tool names, paths or JSON, read only (never changes another bot's run or starts one).
- `app/src/main/java/com/corbin/pocketagent/MemoryDb.kt`: DB VERSION 30, `bots.peer_open` column default 1 and migration.
- `app/src/main/java/com/corbin/pocketagent/Agent.kt`, `Tools.kt`, `BotPermissions.kt`, `StepRules.kt`, `HonestActions.kt`: tool registration, prompt wording and voice guards.
- `app/src/main/java/com/corbin/pocketagent/Bots.kt`, `BotTemplates.kt`, `OptionsActivity.kt`, `Sync.kt`: `peerOpen` field, Options "Coworkers" switch (on by default), template/import/export and sync.
- `app/src/main/java/com/corbin/pocketagent/ProofSeed.kt`, `RunQueue.kt`, `BootReceiver.kt`: proof-only live run seed for Two kept after process-start and boot recovery (only when `MOCK_BASE_URL` is set; no effect in production).
- `app/src/main/java/com/corbin/pocketagent/ReleaseNotes.kt`, `app/build.gradle.kts`, `CHANGELOG.md`: 1.73.0 notes and version.
- `app/src/test/java/com/corbin/pocketagent/Piece77Test.kt` (new, 10 tests): own bots only, switch off blocks, Abliterated blocked, busy bot returns current state without hanging, waiting bot is not answered for, no raw tool/path/JSON text in reply. Existing version/schema assertions updated in `Piece62Test.kt`, `Piece66Test.kt`, `Piece67Test.kt`, `Piece69Test.kt`, `Piece71Test.kt`, `Piece72Test.kt`, `Piece76Test.kt`.

Desktop (0.57.0):
- `desktop/src/lib/bot-peer.js` (new): mirrored peer rules and controller.
- `desktop/src/lib/tools.js`, `prompt.js`, `bot-permissions.js`, `steps.js`: `peer_bot` tool, prompt and wording guards.
- `desktop/src/lib/memory.js`, `bot-templates.js`, `sync.js`: `peerOpen` storage, schema 12, templates/sync.
- `desktop/src/main/main.js`, `desktop/src/renderer/app.js`, `desktop/src/lib/nav.js`: IPC, peer operations, Coworkers switch in Options, UI wiring.
- `desktop/package.json`, `desktop/package-lock.json`, `desktop/src/lib/whats-new.js`, `CHANGELOG.md`: 0.57.0.
- `desktop/test/bot-peer.test.js` (new, 11 tests) and updated existing tests.

Proof and CI:
- `docs/proof-p77/run_proof.js`, `docs/proof-p77/desktop-result.json`, `docs/proof-p77/shots/*`: real Electron proof driver, result and 8 screenshots at 390x844 and 1280x800.
- `docs/proof-p75/mock_server.py`, `run_phone_proof.py`, `check_shots.py`: four new phone peer shots and scripted peer replies through the real app on the emulator.
- `.github/workflows/desktop-proof.yml`: manual desktop proof workflow points to Piece 77.

## What passed

- Desktop local `npm test`: 489 tests, 486 passed, 0 failed, 3 skipped (exit 0).
- Desktop CI `Desktop build` run 52449648752: success (unit tests, package build, release guard, release assets attached).
- Android local `gradle testDebugUnitTest`: BUILD SUCCESSFUL (full suite); after the proof-only seed hooks, `gradle testDebugUnitTest --tests "com.corbin.pocketagent.Piece77Test"`: 10 tests passed.
- Android CI `Android build` run 52449648633: success (all unit tests, release APK built and attached, APK artifact uploaded).
- Desktop proof CI run 52451230331: success. 8 real Electron screenshots at 390x844 and 1280x800 in `docs/proof-p77/shots/`. `docs/proof-p77/desktop-result.json`: `ok: true`, 0 layout problems.
  - Live state reply: "Two is still checking the shop hours. It is on step 4." plus the goal and what it found so far.
  - Finished reply: "Three finished and found 12 shops in Denver with repairs and weekend hours, here is the short version." plus goal and final answer.
  - Waiting reply: "Scout is waiting for you. It needs your answer on Send the venue invoice. I won't answer for it." (`waitingDoesNotAnswer: true`).
  - Coworkers switch off in Options: unchecked (`checked: false`), saved copy still shown.
  - Screenshots: `peer-live-390x844.png`, `peer-live-1280x800.png`, `peer-finished-390x844.png`, `peer-finished-1280x800.png`, `peer-waiting-390x844.png`, `peer-waiting-1280x800.png`, `peer-switch-off-390x844.png`, `peer-switch-off-1280x800.png`.
- Phone proof CI run 52458043356: success. Emulator API 35 (google_apis, x86_64, KVM) ran the real release proof APK at 1080x2340 density 440. `check_shots.py`: 37 required shots present and all 1080x2340.
  - New shots: `docs/proof-p75/shots/peer-live.png`, `peer-finished.png`, `peer-waiting.png`, `peer-switch-off.png`.
  - `docs/proof-p75/phone-result.json`: `ok: true`, 37 shots; old 33 shots still valid.

## Releases

- Desktop `desktop-v0.57.0`, built from commit 036e0039d8affbc02a8156cf67f15e36cb2bb818:
  - `Rook-0.57.0-win.zip`: size 122173709 bytes, sha256 `34beefa4666d0cd1dda997ba4127bcef02d62a3cbf601f2f44b23025a88d2bca`.
  - `Rook-Setup-0.57.0.exe`: size 88238482 bytes, sha256 `967ce6acbd9c8fd7d70dcab4903f637e39b209ea80a6a48d085e33f25492fd1e`.
- Phone `v1.73.0`, APK built from commit 036e0039d8affbc02a8156cf67f15e36cb2bb818:
  - `pocket-agent.apk`: size 6053917 bytes, sha256 `f41c49ea2d34f90e9d740771d15f4feda26cb9b528a9de283792a8bb093a7180`.
- All three assets were downloaded again and their sizes and sha256 values matched the release attachments. Main after the build differs only in proof-only seed handling (only active when `MOCK_BASE_URL` is set), proof scripts, screenshots and this report; production code is the same.

## Still unverified

- No physical Android phone or Windows desktop was used. Phone proof ran on the Android 35 emulator with the local scripted model and image server; desktop proof ran Electron on Xvfb with local test data.
- Live external model/provider calls were not made as part of Piece 77; the real model's tool-call behavior for `peer_bot` is covered by the scripted proof, prompt wiring and unit tests, not a paid live run.
- The phone proof shows the per-bot Coworkers switch off in Options and that it stays off after save; the block itself is covered by unit tests, not by an additional phone chat after switching it off.
- The desktop proof seeds a live run for Two and keeps it live for the proof window; no long-running background bot task was left running after the proof.
