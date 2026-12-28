# Piece 71b - stop the update prompt that keeps coming back (phone 1.67.0 / desktop 0.51.0)

Backup branch before any Piece 71b change: `backup-before-p71b-update-loop` (local and remote `refs/heads/backup-before-p71b-update-loop`) at `8f7dac064a226c8421e8f04563fc7c22cd3e1b98`, the Piece 71 release state on `main`.

Corbin's report: "it keeps asking me to update" (2026-12-28 11:03). Platform and version were not named, so both updater paths were inspected and the whole class was fixed.

## Conditions that could show the update card (before this piece)

Desktop (`desktop/src/main/main.js`, `desktop/src/renderer/app.js`):

1. Automatic ready/focus/activate/second-instance/mode check found a newer `desktop-v*` release with a matching `Rook-Setup-<version>.exe` asset (`update.available = true`).
2. The same check found an available update, but a later check failed: the error branch spread the old `update` object, so stale `available: true` could remain after a failed check.
3. Background download failure or install failure set phase `error` but stayed in memory only; the next launch re-ran the same update and prompted again.
4. A failed check showed the `Could not check for updates` card (`phase: check-error`).
5. What's new showed on every startup when `whats-new.json` did not contain the exact current version; the old build also wrote the seen version at startup before the card was actually shown, even in Abliterated.
6. Later/Skip dismissal was memory-only for the session; Skip was saved in `update-skip.json`, but the 10 minute throttle and last check time were memory-only and reset on every restart.
7. The renderer had no self check refusing a card when the running version was already equal or higher than the release.

Phone (`Updater.kt`, `UpdateRules.kt`, `MainActivity.kt`):

1. `maybeCheckForUpdate` found a newer `v*` release and `maybeShowPendingUpdate` showed the card; a skipped version was cleared from `deferredUpdate` but check errors only kept memory state.
2. The update card was re-shown on resume from the permission screen (`showUpdateCard(pendingUpdate)`), and download/install errors stayed inline with a Retry button in the same session, then re-prompted after restart.
3. A failed check showed `Could not check for updates` card.
4. `Updater.pick` accepted the first `.apk`-named asset as a fallback, so a partial release with some other `.apk` could look like the update.
5. The installer intent used `FileProvider` + `ACTION_VIEW` without ClipData, and there was no pending-install record or result check after returning from Android's installer.
6. What's new used one seen string and equality; skip and last check were saved in SharedPreferences, but latest version, failed install and pending install were not.

## Root causes and fixes (in the requested order)

1. **Installed version was never really replaced**
   - Desktop installer script (`desktop/src/lib/updates.js`) now waits for this Rook PID to exit (`powershell Wait-Process -Id <pid> -Timeout 20`), runs the NSIS setup silently `/S` with `/D=<same install folder>` (the folder of the running exe), records `ROOK_INSTALL_CODE=%ERRORLEVEL%` and the target version into `updates/install-result.txt`, then starts the exe again. `startUpdate` records a pending install (release + time) before launching and quits Rook 400 ms later. On startup `reconcileUpdateOnStart` reads and removes the result file, compares the running packaged `VERSION` (from the bundled `package.json`, not a stale path) with the target, clears pending on success, and records one failure with the installer exit code if Rook is still old.
   - Phone `Updater.openInstaller` now attaches the APK URI as ClipData with read permission. `startUpdate` writes a `pending_install` record before opening Android's installer. `checkPendingInstallResult` runs on `onResume` and startup, compares the pending target with `BuildConfig.VERSION_NAME` (generated from the packaged manifest/PackageInfo version), clears on installed, and records one failure if Android closed the installer and Rook is still the old version. `Updater.pick` no longer falls back to any `.apk`; only `pocket-agent.apk` with a `v<x.y.z>` tag counts.

2. **State loss**
   - Desktop now saves `update-state.json` with `skippedVersion`, `lastCheckAt`, `latestVersion`, `lastCheckError`, `failedVersion`, `failedError`, `failedNoticeShown`, `failedRelease` and `pendingInstall`; old `update-skip.json` is migrated on read. Skip is compared by version (`candidate <= skipped` hides only that version or older), so a newer version shows again, and a skip stays hidden in the same session.
   - Phone `UpdatePrefs` now uses `commit()` and persists seen versions, latest version, last check error, failed version/error/notice-shown, pending install and a manual-check pending flag, in addition to the existing skipped version and last check time. Skip uses `isSkipped(candidate, skipped)` so a newer version still shows.

3. **What's new once per version**
   - Desktop `whats-new.json` now stores `{ version, seen: [...] }`, keeps any old single `version`, and `publicWhatsNew` marks the current version as seen only when the card is returned in Normal mode.
   - Phone `UpdatePrefs.seenVersions` keeps a per-version set plus the legacy `seen_version` string, and `UpdateRules.shouldShowWhatsNew(Set, current, abliterated)` hides any version already in the set. A fresh install still shows once; restarts, downgrades and Abliterated do not repeat it.

4. **Latest-version lookup**
   - Both platforms still ask `thatscorb98-create/rook` releases and filter desktop `desktop-v` / phone `v` tags. Draft, prerelease, wrong-tag, missing-asset and partial releases cannot look newer. `Updater.pick` was tightened to remove the generic `.apk` fallback.
   - A failed check now clears any old available state, saves one plain `lastCheckError`, and shows the check-error card with Retry. `cardKind` / `publicUpdate().selfCheckBlocked` (desktop) and phone's `Updater.isNewer`/picker refusal stop an update card when the running version is already equal to or higher than the latest release.

5. **Settings > About state line and manual check**
   - Desktop Settings > About has one plain state line: `Your version: ... · Latest version: ... · Last checked: <UTC or never>` (plus `Last update failed: ...` when applicable) and `Check for updates`. The old App updates card was merged into About.
   - Phone Settings > About card has the same state line and `Check for updates` button; a manual available result sets a pending manual check so opening Rook shows the update or failure card.

6. **Failure card and no loop**
   - Desktop and phone show one card `Update did not finish` with the plain reason, `Try again` and `Later` (no Skip on failure). The failure is persisted with notice-shown; automatic checks and later launches suppress it, while an explicit `Check for updates` can show it again. A newer release is not treated as the failed version.
   - Abliterated mode never reads/writes update prefs or shows update cards on either platform (desktop checks mode before update state changes and startUpdate refuses; phone skips update checks/cards in Abliterated; What's new is not marked seen in Abliterated).

## Files changed for Piece 71b

- Added: `desktop/test/piece71b.test.js`, `app/src/test/java/com/corbin/pocketagent/Piece71bTest.kt`, `docs/proof-p71b/run_proof.js`, `docs/proof-p71b/desktop-result.json`, `docs/proof-p71b/REPORT.md` and 18 PNGs in `docs/proof-p71b/shots/`.
- Modified desktop: `desktop/src/lib/updates.js`, `desktop/src/lib/whats-new.js`, `desktop/src/main/main.js`, `desktop/src/renderer/app.js`, `desktop/src/renderer/styles.css`, `desktop/package.json`, `desktop/package-lock.json`, `desktop/test/own-email.test.js`, `desktop/test/models-center.test.js`.
- Modified phone: `app/build.gradle.kts`, `app/src/main/java/com/corbin/pocketagent/Updater.kt`, `UpdateRules.kt`, `MainActivity.kt`, `SettingsActivity.kt`, `ReleaseNotes.kt`, `app/src/main/res/layout/activity_settings.xml`, `app/src/test/java/com/corbin/pocketagent/Piece62Test.kt`, `Piece66Test.kt`, `Piece67Test.kt`, `Piece69Test.kt`, `Piece71Test.kt`.
- Modified docs: `CHANGELOG.md`.

## Unit tests

- Desktop focused (`node --test desktop/test/piece71b.test.js desktop/test/updates.test.js desktop/test/whats-new.test.js desktop/test/piece60.test.js`): 24/24 pass.
- Desktop full (`cd desktop && npm test`): **459 tests, 456 pass, 0 fail, 3 skipped** (8 new Piece 71b tests).
- Phone full (`gradle -p app testDebugUnitTest --offline --no-daemon`): **683 tests in 81 classes, 0 failures, 0 errors, 0 skipped** (BUILD SUCCESSFUL; 8 new Piece71bTest tests).

Covered paths on both platforms: same version shows nothing / self check refusal, newer shows once, draft/prerelease/partial release ignored, skip persists restart and a newer version still shows, throttle and last check persist, failed install shows one failure card then stays quiet on later launches (and clears when the new version runs), About state line content, installer script wait + `/D=` + result parsing (desktop), installer ClipData and pending-install wiring (phone), What's new once per version across restarts and downgrades.

## Real desktop UI proof (Electron + Xvfb)

Environment: real Electron (`desktop/node_modules/electron`) in Xvfb `:99`, isolated config `/tmp/p71b_proof/config_*` and home, fontconfig `/tmp/p70_fonts.conf`, local mock GitHub releases API on `127.0.0.1:9612` (`ROOK_UPDATE_API_BASE`). Proof-only patches in the copied app: plaintext safeStorage for Xvfb and a resize IPC for exact content sizes. No model or external network service was called. Driver: `docs/proof-p71b/run_proof.js`. Result: `docs/proof-p71b/desktop-result.json` with **21 checks, all true** and 18 exact-size PNGs.

Scenario A - current build 0.51.0, mock latest 0.52.0:
- First launch showed `What's new in Rook 0.51.0` once (`whats-new-{1280x800,640x800,390x844}.png`). Close; second launch did not show it.
- Auto check showed `Rook 0.52.0 is ready`, update line `Update downloaded and verified. Tap Update to install in place and keep your chats.` (`update-card-*`).
- Settings > About showed `Your version: 0.51.0 · Latest version: 0.52.0 · Last checked: 2026-12-28 16:48 UTC` and `Check for updates` (`state-line-*`). The manual button brought the update card back.
- Tapping Update on Linux (real installPlan refusal path) showed the failure card: `Update did not finish`, `Rook is still version 0.51.0.`, `Update install is available on Windows only.`, button `Try again`, no Skip (`failure-card-*`).
- Relaunch with the same app data and feed: What's new hidden, update card hidden (no automatic re-prompt), state line kept `Last update failed: Update install is available on Windows only.` Manual `Check for updates` re-showed the failure card on explicit request.

Scenario B - real install-over from the previous 0.50.0 build to this 0.51.0 build:
- Extracted the previous build from `backup-before-p71b-update-loop` (`desktop/package.json` version `0.50.0`) into an app folder; launched with isolated app data and mock latest 0.51.0. It showed the update card `Rook 0.51.0 is ready` and its About card `Rook desktop 0.50.0` (`install-over-before-about-*`).
- Seeded preserved data through the real APIs: a marker file in the Rook folder, memory snapshot, and a Vault entry (`Install audit`) with PIN.
- Replaced the app folder contents with this 0.51.0 build, keeping the app folder path, `node_modules` link and all app data. Launched again:
  - What's new showed `What's new in Rook 0.51.0` once; the next launch hid it.
  - No update card appeared for latest 0.51.0 (prompt stopped).
  - About state line changed to `Your version: 0.51.0 · Latest version: 0.51.0 · Last checked: 2026-12-28 16:48 UTC` (`install-over-after-state-*`).
  - Memory snapshot matched before/after; marker file kept; Vault entry unlocked and listed `Install audit`; `vault.json` contained no plaintext secret.

All 18 screenshots were verified as exact 1280x800, 640x800 and 390x844 PNGs.

## What is not verified

- The Windows NSIS setup itself was not executed on this Linux proof machine, so a native `.exe` install-over was not run here. The install-over proof swapped the previous 0.50.0 app folder for this 0.51.0 build with the same app data. The generated installer script (wait for PID, `/S /D=<folder>`, result file, restart) is covered by unit tests and will be exercised by the Windows CI build; it should be accepted on a real Windows machine as the remaining live check.
- Phone UI was not run on a device or emulator in this round. Phone screenshots at 390x844/640x800/1280x800 are not included; the real UI proof is desktop Electron at the three required sizes. The Android installer intent, pending-install check and Settings > About card are verified by compilation and JVM unit tests only.
- The real Android system installer (PackageInstaller consent screen) was not clicked on a device here; pending-install result logic is covered by pure tests and source wiring checks.
- Chat history preservation through install-over was not separately exercised with a live model turn; the install-over proof checked memory data, a Rook-folder file and a Vault entry, and the updater never deletes chat/memory/files/vault paths (data paths are listed in the installer plan and app data lives outside the install folder).

## Release artifacts

CI builds from `main`: `android.yml` (phone tag `v1.67.0`, asset `pocket-agent.apk`, run 52341116773, success) and `desktop.yml` (tag `desktop-v0.51.0`, assets `Rook-Setup-0.51.0.exe` and `Rook-0.51.0-win.zip`, run 52341119833, success), both on commit `da8579647519fed36262a282717d28a8721f971b` (Piece 71b applied on top of `8f7dac0`). Sizes and sha256 below were read from the completed GitHub release assets downloaded and hashed again here; `aapt2 dump badging` on the downloaded APK reports `package: name='com.corbin.pocketagent' versionCode='92' versionName='1.67.0'`.

- Phone `pocket-agent.apk` (v1.67.0, versionCode 92): 5,931,545 bytes, sha256 `7b9f99370716682e204f635853da22d2db1d899ce520c848a282812aa05c5333`.
- Desktop `Rook-Setup-0.51.0.exe`: 88,200,618 bytes, sha256 `ca4b77385920589d5ffb3159e7b058618e5813d1d4cf210fd4f0e866ecb3d6c3`.
- Desktop `Rook-0.51.0-win.zip`: 122,124,746 bytes, sha256 `485d86b783ec4b06ec46ca8f9176e49d1d820adbbb9a404f2a0bbc251f026842`.
