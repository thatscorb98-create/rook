# Piece 75 — real phone proof for Rook

This proof installs the release APK on an Android 35 emulator and walks the real screens with
`adb` and `uiautomator`. A small local scripted server answers model and image calls. All screenshots
below are real emulator captures at 1080x2340 (density 440), taken by the phone proof workflow.

## Final proof run

- Workflow run: https://github.com/thatscorb98-create/rook/actions/runs/52427457967
- Artifact: `phone-proof-shots` (id `18106641148`): https://github.com/thatscorb98-create/rook/actions/artifacts/18106641148
- Shots committed by the workflow in `e163676` under `docs/proof-p75/shots/`.
- Proof result file: `docs/proof-p75/phone-result.json` (`"ok": true`, 27 shots, 1080x2340).
- Device: Android API 35, google_apis, x86_64, KVM, headless, no snapshot, `-gpu swiftshader_indirect`.
- Build proven: release APK from Android build run https://github.com/thatscorb98-create/rook/actions/runs/52426387048
  (code commit `d093342`). Phone version 1.71.0, versionCode 96.

The first attempt of this workflow run failed during app start on an emulator flake
(`timed out waiting for text: What's new in Rook`). The rerun (attempt 2) passed all 27 shots.

## How the proof runs

Workflow file: `.github/workflows/phone-proof.yml`.

- Manual start with `workflow_dispatch`, or automatic after an Android build succeeds (`workflow_run`).
- Normal pull request and push test runs do not wait on the emulator.
- Steps: boot the emulator, `adb root`, set window size 1080x2340 and density 440, install the freshly
  built release APK, start the local mock server, run `docs/proof-p75/run_phone_proof.py`, then run
  `docs/proof-p75/check_shots.py`.
- `check_shots.py` fails the workflow if any of the 27 named shots is missing, if a shot is not
  1080x2340, or if `phone-result.json` is not `ok: true`.
- On success the workflow commits the shots under `docs/proof-p75/shots/` with `[skip ci]`.
- `ProofSeed` fills the proof-only data and is gated by `BuildConfig.MOCK_BASE_URL`. Production builds
  have that value blank. Cleartext HTTP is allowed only through the manifest placeholder used when the
  mock URL is set.

## Screenshots

### Chat and start

![whats-new](shots/whats-new.png)

![start](shots/start.png)

![chat-keyboard](shots/chat-keyboard.png)

![chat-reply](shots/chat-reply.png)

![image-card](shots/image-card.png)

![skill-chip](shots/skill-chip.png)

### Navigation

![side-menu](shots/side-menu.png)

![chats-list](shots/chats-list.png)

![find-chat](shots/find-chat.png)

![bots-list](shots/bots-list.png)

### Bot options per section

![options-model](shots/options-model.png)

![options-routines](shots/options-routines.png)

![options-advanced](shots/options-advanced.png)

![options-permissions](shots/options-permissions.png)

![options-apps](shots/options-apps.png)

![options-vault](shots/options-vault.png)

![options-skills](shots/options-skills.png)

![options-memory](shots/options-memory.png)

### Marketplace, teams, approvals, vault, library and settings

![marketplace](shots/marketplace.png)

![teams](shots/teams.png)

![teams-history](shots/teams-history.png)

![team-run](shots/team-run.png)

![approvals](shots/approvals.png)

![vault](shots/vault.png)

![library](shots/library.png)

![settings](shots/settings.png)

![about](shots/about.png)

## What was wrong on the phone and what changed

Changes driven by the real emulator shots:

- **White dialogs with white text.** `Theme.Pocket` used a light AppCompat parent, so alert dialogs
  (Chats, Find in chat) had unreadable text on API 35. Changed the parent to
  `Theme.AppCompat.NoActionBar` in `values/themes.xml` and `values-v31/themes.xml`. Dialogs are now
  dark with readable text and blue buttons.
- **Marketplace, Teams and Team chat could not be opened from the side menu.** The activities were not
  declared in `AndroidManifest.xml`; added `.MarketplaceActivity`, `.TeamsActivity` and
  `.TeamChatActivity`.
- **Background run skill chip was missing.** `RunWorker` did not collect used skills. It now collects
  `usedSkills` through `onSkillUsed` and appends `SkillRules.feedbackLine`; the `skill-chip` shot shows
  `Skill used: Morning plan`.
- **Top bar title could clip or push other controls.** Gave the title weight and ellipsize in the main
  screen layout.
- **What's new card sat under the status bar.** Added the top safe-area inset and kept the card clear
  of the system bars.
- **Files, Tools and Settings were hard to reach on a small screen.** Moved them to side-menu rows and
  made the menu list scrollable so Chats and Find in chat stay reachable.
- **Small touch targets.** Raised interactive rows and icon buttons to 44dp targets.
- **`Snooze Tomorrow` in the Approval Inbox was clipped at the right edge.** Moved it to a second button
  row beside `Dismiss` (two buttons per row) in `ApprovalInbox.kt`; all buttons now fit.
- **Scrolled Settings rows drew under the status bar.** Set `clipToPadding="true"` on the Settings
  `ScrollView` (`activity_settings.xml`); the scrolled Settings content now clips below the status bar
  and above the gesture bar. The `about` shot shows the About card with version and update state.

Proof harness fixes (these are driver/tooling fixes, not app layout fixes):

- Added `ProofSeed` data for bots, chats, a team run, a waiting approval, a vault login, library items
  and marketplace items. Disabled the proof-only daily Local Reach Workshop auto-run so chat stays
  clean.
- Driver dismisses background ANR dialogs, scrolls long screens, waits for the image card and skill
  chip, reopens the side menu after dialogs, and scrolls the bots list to Scout.
- Vault proof unlocks with the real PIN form (`246813`) instead of relying on the process-wide session,
  because the two-minute idle lock closes the Vault before that screen is reached.
- Bot Settings is reopened from the top for each options section, with enough swipes to pass the long
  Tools list, so each section shot shows its own section.
- Teams history scrolls to the cost line below the fold, so `teams-history` differs from `teams`.
- Team chat scrolls to `Run team goal` before capture.

## Files changed

Proof workflow and tooling:

- `.github/workflows/phone-proof.yml`
- `docs/proof-p75/run_phone_proof.py`
- `docs/proof-p75/emulator_script.sh`
- `docs/proof-p75/mock_server.py`
- `docs/proof-p75/check_shots.py`
- `docs/proof-p75/phone-result.json`
- `docs/proof-p75/REPORT.md`
- `docs/proof-p75/shots/*.png` (27 files)

Android app and tests:

- `app/src/main/AndroidManifest.xml`
- `app/src/main/java/com/corbin/pocketagent/ProofSeed.kt` (new)
- `app/src/main/java/com/corbin/pocketagent/MainActivity.kt`
- `app/src/main/java/com/corbin/pocketagent/RunQueue.kt`
- `app/src/main/java/com/corbin/pocketagent/ApprovalInbox.kt`
- `app/src/main/java/com/corbin/pocketagent/Ui.kt`
- `app/src/main/java/com/corbin/pocketagent/ImageGen.kt`
- `app/src/main/java/com/corbin/pocketagent/ReleaseNotes.kt`
- `app/src/main/res/layout/activity_main.xml`
- `app/src/main/res/layout/activity_settings.xml`
- `app/src/main/res/values/themes.xml`
- `app/src/main/res/values-v31/themes.xml`
- `app/build.gradle.kts` (phone version 1.71.0, versionCode 96)
- `app/src/test/java/com/corbin/pocketagent/Piece62Test.kt`
- `app/src/test/java/com/corbin/pocketagent/Piece66Test.kt`
- `app/src/test/java/com/corbin/pocketagent/Piece67Test.kt`
- `app/src/test/java/com/corbin/pocketagent/Piece69Test.kt`
- `app/src/test/java/com/corbin/pocketagent/Piece71Test.kt`
- `app/src/test/java/com/corbin/pocketagent/Piece72Test.kt`

Desktop and changelog:

- `desktop/package.json`, `desktop/package-lock.json` (desktop 0.55.0)
- `desktop/src/lib/whats-new.js`
- `desktop/test/models-center.test.js`
- `desktop/test/own-email.test.js`
- `CHANGELOG.md`

## Checks passed

- **Android build** run 52426387048 on final code commit `d093342`: `Run unit tests` passed,
  `Build release APK` passed, APK attached to release `v1.71.0`.
- **Phone proof** run 52427457967 attempt 2: `PHONE PROOF OK 27 shots`; `check_shots.py` passed;
  shots committed to `docs/proof-p75/shots/`; `phone-result.json` has `"ok": true`. All 27 PNGs have
  different SHA-256 hashes.
- **Desktop build** run 52417897400 on `a8628c9`: unit tests and Windows packaging passed; release
  `desktop-v0.55.0` published. Desktop files did not change after that commit; only the proof driver
  changed later.
- Full test suites remain green in the build workflows: Android unit tests in the Android build run,
  desktop test suite in the Desktop build run.

## Releases

Final Android release asset (from build run 52426387048 on code commit `d093342`):

| Release | Asset | Size (bytes) | SHA-256 |
| --- | --- | ---: | --- |
| `v1.71.0` (versionCode 96) | `pocket-agent.apk` | 6,021,577 | `ee4ec423b7543a182b5a9c2cf38c0ea475a5e87ff4c3061f0b98af9d1805d0a4` |

Download: https://github.com/thatscorb98-create/rook/releases/download/v1.71.0/pocket-agent.apk

Desktop release `desktop-v0.55.0` (published from `a8628c9`):

| Release | Asset | Size (bytes) | SHA-256 |
| --- | --- | ---: | --- |
| `desktop-v0.55.0` | `Rook-0.55.0-win.zip` | 122,161,432 | `27f649467a67e3c36ba62f77938c8879c2cc8c47c76b87161eecca25ee40f865` |
| `desktop-v0.55.0` | `Rook-Setup-0.55.0.exe` | 88,230,764 | `f50a9cf22efffa5962101ca1ce18972d845b9bd4cd93ff3071d65e67f8742733` |

Download: https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.55.0

## Still unverified

- No physical Android phone was used. This proof covers the Android 35 emulator only.
- Other Android versions, OEM skins, screen sizes, font scales and TalkBack were not checked.
- Real network calls to model, image, Gmail, GitHub and update services were not tested; the emulator
  has no internet, so the mock server handled model and image calls. The `about` shot shows the update
  check failing to resolve `api.github.com`, which is expected offline.
- The desktop app UI was not visually re-proven in this piece. Desktop tests and the Windows build
  passed; the desktop UI changed only its version and What's new text.
- The proof runs against seeded `ProofSeed` data, not a fresh first-run user with real accounts.
- Notification permission dialogs, system share sheets and other OS dialogs were not covered.
