# Piece 76 proof report: proactive follow-ups

## What changed

Phone (1.72.0, versionCode 97):
- `app/src/main/java/com/corbin/pocketagent/FollowUps.kt` (new): follow-up rules, controller, SQLite-backed screen, combined list and per-bot list, Do it / Not now / Drop, snooze choices, quiet hours, daily cap. Abliterated mode writes and shows nothing.
- `app/src/main/java/com/corbin/pocketagent/MemoryDb.kt`: DB VERSION 29, `follow_ups` and follow-up settings tables, store methods.
- `app/src/main/java/com/corbin/pocketagent/Nav.kt`, `OptionsActivity.kt`, `AndroidManifest.xml`: Follow-ups entry points (each bot and combined under Approvals), activity registration.
- `app/src/main/java/com/corbin/pocketagent/ProofSeed.kt`: real seeded events for proof (accepted draft, failed run, waiting approval, missed reminder).
- `app/src/main/java/com/corbin/pocketagent/ReleaseNotes.kt`, `app/build.gradle.kts`, `CHANGELOG.md`: 1.72.0 notes and version.
- `app/src/test/java/com/corbin/pocketagent/Piece76Test.kt` (new, 12 tests): real events only, no duplicates, cap 2 per bot, daily max 3, snooze hides until due, drop permanent, Abliterated writes nothing. Existing version tests updated.

Desktop (0.56.0):
- `desktop/src/lib/follow-ups.js` (new): mirrored rules.
- `desktop/src/lib/memory.js`: memory schema 11 and follow-up storage.
- `desktop/src/main/main.js`, `desktop/src/main/preload.js`, `desktop/src/lib/nav.js`: IPC, store, navigation.
- `desktop/src/renderer/app.js`, `desktop/src/renderer/index.html`, `desktop/src/renderer/styles-followups.css`: combined and per-bot screens, buttons, snooze popover.
- `desktop/package.json`, `desktop/package-lock.json`, `desktop/src/lib/whats-new.js`, `CHANGELOG.md`: 0.56.0.
- `desktop/test/follow-ups.test.js` (new, 11 tests) and updated existing tests.

Proof and CI:
- `docs/proof-p75/run_phone_proof.py`, `docs/proof-p75/check_shots.py`: six new phone shots; first-launch wait now tolerates a fresh-boot activity relaunch.
- `docs/proof-p76/run_proof.js`, `docs/proof-p76/desktop-result.json`, `docs/proof-p76/shots/*`: desktop proof driver and 12 screenshots.
- `.github/workflows/desktop-proof.yml`: manual desktop proof workflow on Node 22.

## What passed

- Desktop CI `Desktop build` run 52435981586: success (npm test, package build, release guard, release assets).
- Desktop local `npm test`: 474 passed, 3 skipped, 1 local-only failure in `tools.test.js` because the local symlinked `node_modules` lacks `xlsx`; CI passes in a clean install.
- Desktop proof CI run 52435827779: success. 12 real Electron screenshots at 390x844 and 1280x800 in `docs/proof-p76/shots/`. Result in `docs/proof-p76/desktop-result.json`: 3 combined items, daily limit 3 of 3, snooze leaves 2 open and 1 snoozed, drop leaves 1 open and 1 dropped, Abliterated writes nothing, 0 layout problems.
- Android CI `Android build` run 52437487477 (rerun): success. All unit tests passed (712 tests; the earlier single failure was the test path fixed in commit 666bef2e). Release APK built, attached, and APK artifact uploaded.
- Phone proof CI run 52442101857: success. Emulator API 35 (google_apis, x86_64, KVM) ran the real release proof APK at 1080x2340 density 440. `check_shots.py`: 33 required shots present and all 1080x2340.
  - New shots: `docs/proof-p75/shots/followups-card.png`, `followups-buttons.png`, `followups-list.png`, `followups-snooze.png`, `followups-drop.png`, `followups-cap.png`.
  - `docs/proof-p75/phone-result.json`: `ok: true`, 33 shots; old 27 shots still valid.

## Releases

- Desktop `desktop-v0.56.0`, target `2a99be2ebbe4a09e0831231f167b7e2d1120b59c`, published 2026-12-29T02:52:18Z:
  - `Rook-0.56.0-win.zip`: size 122168897 bytes, sha256 `c0ca8d10e31f169e1cc5fd62e4e156ee5d7d046f9b202e4647dbfffd1a15c473`.
  - `Rook-Setup-0.56.0.exe`: size 88236150 bytes, sha256 `bce431bc801d15b47713c969d31cdcb964239fd9bb40dabaeca4d720769259cb`.
- Phone `v1.72.0`, published 2026-12-29T03:09:09Z, APK built from commit 666bef2e:
  - `pocket-agent.apk`: size 6042805 bytes, sha256 `c3d2d1f25261e3adbfb18c3aed141ae9807f4a25c797986c8c7b8e25aafecb1f`.

## Still unverified

- No physical Android phone or Windows desktop was used. Phone proof ran on the Android 35 emulator with the local scripted model and image server; desktop proof ran Electron on Xvfb with local test data.
- The phone proof checks the most recently active card for snooze and drop (the failed run, then the waiting approval). Other card/button combinations, quiet hours taps and Do it on every event type are covered by unit tests, not separate screenshots.
- No live external model or provider call was made as part of Piece 76 follow-ups. First live use on a real device is not verified here.
- The checked-out main after the proof and report commits differs from the APK build commit 666bef2e only by proof scripts, screenshots, tests and this report.
