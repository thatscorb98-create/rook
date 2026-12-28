# Piece 60 proof report: updates that install themselves

Date: 2026-12-28. Phone 1.53.0 (versionCode 78), desktop 0.37.0.
Backup branch: `backup-before-p60-updater` at `55d8ba4`.
Source commit with all Piece 60 changes: `b31624e`; workflow removal commit: `444c489` (both CI builds ran on `444c489`).

## 1. What the old code did and what was broken

The old updater already existed in two places:

- Phone: `MainActivity.checkForUpdateOnStart` / `onResume` called `Updater.checkForUpdate`, showed an update card and had a `startUpdate` path that downloaded an APK and opened the installer.
- Desktop: `main.js checkForUpdate` + IPC `rook:updateCheck` called `updates.js checkForUpdate`, and `rook:updateStart` called `updates.js downloadUpdate` + `runInstaller`.

Real gaps found by inspection:

1. **Wrong repository, so real checks could never find a release.** Both `app/.../Updater.kt` and `desktop/src/lib/updates.js` used `thatscorb98-create/pocket-agent`. Rook releases live at `thatscorb98-create/rook`. Every live check returned "no update".
2. **Throttle was too soft.** Desktop and phone allowed a check sooner than 10 minutes after a short trip away. It was changed to a strict minimum of 10 minutes between checks, and busy/download/turn checks stay blocked.
3. **Desktop did not download in the background.** Update only downloaded after the tap, and the hash was not checked against GitHub's published digest before install. There was no separate verified path and no re-check before running the installer.
4. **No digest fallback.** Neither updater read the asset digest API when the release asset had no digest field, so verification could be skipped.
5. **Phone had no unknown-apps permission handling.** Tapping Update just failed with the raw installer error instead of a plain sentence and one button for Rook's exact "install unknown apps" page.
6. **Phone pick counted releases without an APK and pre-releases.** The newest release without an APK could hide an older usable APK.
7. **Check failure was silent or blocking.** A failed check did not show one plain sentence with Retry; Skip/Later semantics on the error card were unclear.
8. **What's new card had no link to the full release**, and the desktop card needed a full release URL (`desktop-vX.Y.Z`).
9. **Download failure left a partial file behind** on mismatch, and there was no single overall download deadline on phone.

## 2. What changed

- **Repository fixed** in `Updater.kt` and `updates.js` to `thatscorb98-create/rook`. Phone picks the newest non-draft, non-prerelease `vX.Y.Z` release that has an APK. Desktop picks the newest `desktop-vX.Y.Z` setup.
- **Strict 10-minute throttle** in phone `UpdateRules.shouldCheck` and desktop `updates.js`; checks do not run while a turn or download is active. Cards are hidden in Abliterated/incognito mode.
- **Desktop:** after check finds a newer version, `checkForUpdate` starts a background download into `AppData/Roaming/Rook/updates`. `downloadUpdate({expectedSha256})` reads the release/asset digest, computes sha256, removes a mismatched file, and only renames a verified file. `startUpdate` awaits/retries the download, re-verifies sha256, then calls `installPlan`. `runInstaller`/`installPlan` accept a `platform` override so the win32 install plan can be tested on Linux with a fake spawn. Chats `memory.json`, the SQLite file, the vault and documents live outside the install folder (`installPlan` dataPaths).
- **Phone:** `Updater` reads digest from release asset or asset API fallback, downloads with timeouts and a 300000 ms overall deadline, verifies sha256, deletes `.part` on mismatch, and reports one plain sentence. New `needsInstallPermission` / `openInstallPermission` open `ACTION_MANAGE_UNKNOWN_APP_SOURCES` for the Rook package. The card button becomes `Allow installs`; on resume the card resets when permission is granted.
- **Failure path:** check failure shows a non-blocking "Could not check for updates" card with one sentence and Retry (phone `updateCheckFailed`, desktop `phase === 'check-error'`). Download/install failure shows Retry; Skip is remembered per version and the card never blocks the app.
- **What's new:** shown once per new version in Normal mode, plain language from bundled release notes matching `CHANGELOG.md`, with Close and a `Full release` button opening the GitHub release (`vX.Y.Z` phone, `desktop-vX.Y.Z` desktop).
- **Versions/docs:** phone 1.53.0 / versionCode 78, desktop 0.37.0; `CHANGELOG.md` entry, `ReleaseNotes.kt`, `whats-new.js`, `package.json`, `package-lock.json`, and version test expectations updated.

## 3. Tests and results

- **Desktop unit tests:** `cd desktop && npm test` -> 337 tests, 334 pass, 0 fail, 3 skipped. Includes new `desktop/test/piece60.test.js` (5 tests): local HTTP fake release feed full check -> background download -> sha256 verify -> `installPlan` -> memory.json and SQLite byte-for-byte unchanged; bad-hash file removed and one-sentence error; asset API digest fallback; strict throttle; repo wiring.
- **Phone unit tests:** `gradle -p . testDebugUnitTest` -> 570 tests, 0 failures, 0 errors, 0 skipped. New `Piece60Test.kt` (6 tests): version compare, newest release pick ignoring draft/prerelease/desktop/no-APK, sha256 vector (`abc` = `ba7816bf...20015ad`, empty file vector), throttling, repo/digest fallback parsing, Skip/permission/UI wiring.
- **Live GitHub API check** (`docs/proof-p60/live-check.js`, output `live-check.json`): ran twice. Before the new releases, newest desktop was `desktop-v0.36.0` and newest phone was `v1.52.0`; the APK was really downloaded (5,538,529 bytes) and its sha256 `5bda9c3f...e1632a` matched the published digest. After the releases, the same real check from 0.36.0 found **`desktop-v0.37.0`** (Rook-Setup-0.37.0.exe, digest `sha256:1d0cb86d...66b79`) and **`v1.53.0`** (pocket-agent.apk, digest `sha256:e2b99a56...301c0c`); the APK was downloaded for real (5,541,377 bytes) and recomputed sha256 `e2b99a56154f20310394c1c44b7b3ffcf8237b3a94cb7201e777473641301c0c` matched the published digest (`matches: true`).
- **Electron proof** (`electron-probe.js` + `fake-feed.js`, results `electron-results.json`): 12/12 checks passed in a real Electron window against a local HTTP fake release feed with a fake `desktop-v0.99.0` setup. Auto check found it, background download finished, downloaded setup sha256 matched the fake feed digest, `memory.json` sha256 `4d115008...fc852` and SQLite `sync/rook.db` sha256 `c0994852...ea08c` were unchanged before/after, update card showed `Rook 0.99.0 is ready` + Update, What's new showed 0.37.0 with notes and Full release, and both cards were hidden in Abliterated.
- **Permission page check (emulator):** tapping `Allow installs` on the phone card opened `com.android.settings/.spa.SpaActivity` (Android 15's unknown-app-sources settings page host for the Rook package).

## 4. Screenshots looked at and fixes made after looking

All screenshots were opened and viewed in the session.

- Desktop Normal, update card ready: `update-normal-1280x800.png`, `update-normal-640x800.png`. Readable, buttons Update/Later/Skip fit, no horizontal overflow. No fix needed.
- Desktop Normal, What's new card: `whatsnew-normal-1280x800.png`, `whatsnew-normal-640x800.png`. Notes, Close and Full release fit at both widths. No fix needed.
- Desktop Abliterated: `cards-abliterated-1280x800.png`, `cards-abliterated-640x800.png`. Red theme, no update card and no What's new card. No fix needed.
- Phone Normal, What's new and update card: `phone-whatsnew-normal-390x844.png`, `phone-update-normal-390x844.png`, `phone-update-and-whatsnew-normal-390x844.png`. **Fix made after looking:** the phone `Full release` button had no style call and rendered as a light grey default button with white text (looked disabled, low contrast). Added `Ui.quietButton(whatsNewRelease, p, d, 12f)` in `MainActivity.kt` so it matches the dark outlined secondary buttons; rebuilt and re-shot.
- Phone Abliterated: `phone-cards-abliterated-390x844.png`. Red theme, no update/What's new cards. Good.
- Phone proof build note: debug screenshots used a debug-only build with `usesCleartextTraffic` temporarily true and `ROOK_UPDATE_API_BASE=http://10.0.2.2:9346` so the emulator could reach a local fake `v1.99.0` feed. `usesCleartextTraffic` was reverted to `false` before final tests/CI. Debug builds without secrets show the existing "No built-in model key" red notice; release CI builds include repo secrets.

## 5. New versions, files, sizes and sha256

All release files were downloaded from the GitHub release and sha256 recomputed locally. Each matches the published GitHub asset digest.

| Release | File | Bytes | sha256 |
|---|---|---:|---|
| `desktop-v0.37.0` (target `444c489`) | Rook-Setup-0.37.0.exe | 88,076,848 | `1d0cb86d862f9146c78ccd65d2bffc66cb13a74b878e9762f03a186252d66b79` |
| `desktop-v0.37.0` | Rook-0.37.0-win.zip | 121,970,404 | `cd4ef10f9f71c988b8aa831bbf51550fec67917a872d83a0659be0d447844b93` |
| `v1.53.0` (phone 1.53.0, code 78, target `444c489`) | pocket-agent.apk | 5,541,377 | `e2b99a56154f20310394c1c44b7b3ffcf8237b3a94cb7201e777473641301c0c` |

## 6. CI run ids

- Desktop build: **52216789634** (windows job, success, commit `444c489`). Dispatch of `desktop.yml`.
- Android build: **52216738139** (build job, success, commit `444c489`). Triggered by workflow-removal push.
- Temporary source push run: 52216624560 (`tmp piece60`, success), which pushed source commit `b31624e`.
- Duplicate Android run 52216621144 (started on the temp workflow commit before source arrived) was cancelled so it could not touch releases.
- Workflow removal commit: `444c489`; temp workflow `tmp-p60.yml` is deleted from `main`.

## 7. What could not be verified without a real Windows machine or a real phone

- **Real Windows machine:** the actual NSIS silent installer running over an existing 0.37.0 install (elevation, file locks, shortcut/start-menu update), Rook relaunching after install, and real OS window-focus/activate events with the real GitHub feed were not run. On Linux the Electron proof exercised the real check/download/verify/card/electron UI against a fake feed and the win32 `installPlan` via unit tests with a fake spawn; `runInstaller` was not really spawned on Windows.
- **Real phone:** opening Android's system installer on a real device, toggling "install unknown apps" for Rook in the real Settings page, the system package-replace install over 1.53.0, and onResume after granting permission were not run on a real phone. On the emulator the card, `Allow installs` intent to `com.android.settings/.spa.SpaActivity`, permission block, fake-feed download card and Abliterated hiding were observed; the system installer replace itself was not completed because the feed served a fake APK.
- **Neither:** data survival across a real in-place install was shown by plan/path proof (data lives outside install folder) and byte-for-byte unchanged files across the Electron check/download flow, not by installing on top of a real profile on Windows/Android.
- **Debug phone screenshots** used a local fake feed (debug cleartext flag temporary, reverted); release APK checks the real GitHub API.

Proof directory contents: `live-check.js/json`, `fake-feed.js`, `electron-probe.js`, `electron-results.json`, `fake-phone-feed.js`, and all PNG screenshots listed above.
