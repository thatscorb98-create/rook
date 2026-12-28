# Piece 59 - look pass (phone 1.52.0 / desktop 0.36.0)

Final versions: phone **1.52.0** (versionCode **77**); desktop **0.36.0**. Backup branch `backup-before-p59-look` at `df3d52c`.

## What changed per screen

- **Bots (phone and desktop):** real bot contact list. Each bot has a two-letter avatar built from its name on its bot colour (no external images), one-line purpose, live status, and a waiting count when approvals exist. Status order is shared on both platforms: `Paused`, then `Waiting on you \u00b7 N waiting` with the count, then `Working`, then `Idle`. Desktop uses a contact sidebar (`.bot-sidebar`) beside the selected bot detail card and stacks under 760 px; phone keeps its list rows with the existing buttons, tags and metadata. Existing selectors, New bot, import, forms and actions are preserved.
- **Chat (phone and desktop):** added a bot name + avatar + status header, tidy `Today` / `Yesterday` / date day separators, one bubble spacing/type scale, and quiet progress notes for piece 57 person-voice notes. The tiny `...` raw-call icon is unchanged (`note-raw-btn`). Phone now loads message timestamps from `bot_messages.created_at`, shows day headers for restored history and adds one `TODAY` header for a live send. Phone chat header gets the `botAvatarText` avatar.
- **Approvals:** shared empty state with an `Open chat` button. On phone, `ApprovalInboxActivity` was missing from `AndroidManifest.xml` (the options hub target could not start); it is now registered with `exported=false`. Both approval cards and inbox use the unified card radius.
- **Options hub / Settings / Dashboard / This week / Client report / Pipeline (Local Reach Workshop) / Vault / Library:** one card radius (`18dp` phone / `--radius-card` 18px desktop), one padding/border/shadow family, one type scale; raw LRW colours tokenised; hub rows join the card family. Empty states now show a short line plus one clear button: approvals, vault (no logins -> `Add login`, no match -> `Clear search`), library (empty -> `Start a chat`, filter/search -> `Clear filters`), bots, dashboard/this week/client report (phone -> `Open Workshop`), desktop LRW Week/no-client report -> `Open Workshop` / `Open Local Reach Workshop`. This Week no longer shows zero cards when the week has no activity. Phone Dashboard / This week / Client report and desktop LRW Week have early empty-state returns.
- **Theme:** Normal remains dark black-blue with bright blue accent; Abliterated remains dark red with no pink. Phone screenshots include Bots in Abliterated (red, readable). Desktop proof ran Normal; Abliterated tokens are covered by `piece59.test.js` (no pink hex, red token block) and existing theme tests.

## Tests run and passed

- **Desktop:** `cd desktop && npm test` -> **332 tests, 329 passed, 0 failed, 3 skipped** (baseline was 325 tests; 7 new tests in `desktop/test/piece59.test.js` for bot presence rules: initials, status priority/count, waiting matching/purpose, contact sidebar wiring, chat header/day separators/quiet note/raw icon, token+card family/no pink, empty-state actions). Version expectations in `models-center.test.js` and `own-email.test.js` updated to `0.36.0`.
- **Phone:** `cd app && gradle -p . testDebugUnitTest assembleDebug --no-daemon --console=plain` -> **BUILD SUCCESSFUL**, **65 test classes, 564 tests, 0 failed, 0 skipped** (baseline was 559 tests in 64 classes; 5 new tests in `Piece59Test.kt` for initials, status priority/count, waiting matching/purpose, day separator grouping/Today, and phone look wiring + manifest registration).
- **Desktop Electron probe (`docs/proof-p59/probe.js`, `gui-results.json`):** **24 checks, 0 failed** at 1280x800 and 640x800 on the real Electron 32 window, real renderer and IPC, fresh `/tmp/p59home` seeded with bots, messages, approvals and the p58 LRW fixture workspace. Every screen had `docOverflow: false` and zero out-of-viewport elements. Pipeline (workshop) was checked separately at both sizes after the probe: `docOverflow:false`, 17 cards, no horizontal overflow (`pipeline-1280x800.png`, `pipeline-640x800.png`).
- Note: desktop probe screenshots render with the host's FreeSerif fallback because Windows Segoe UI/Helvetica fonts are not installed on the Linux Xvfb proof host; layout measurements and DOM are from the real renderer.

## Screenshots viewed and fixes after looking

Desktop (real Electron window, 1280x800 and 640x800): `chat`, `bots`, `options`, `approvals`, `settings`, `dashboard`, `this-week`, `client-report`, `vault`, `library`, `pipeline` at both sizes. Phone (fresh Android 35 emulator, Pixel 5 profile, `wm size 390x844`, `wm density 160`, debug APK from final source): `chat` top/bottom, `bots` Normal and Abliterated, `options`, `approvals`, `dashboard`, `this-week`, `client-report`, `pipeline`, `vault` (locked), `library`, `settings`.

Fixes made after looking:
1. Phone dashboard / client-report empty-state button text was clipped inside the fixed-width button; changed both labels to `Open Workshop`, rebuilt and re-viewed (`dashboard_empty.png`, `client-report_empty.png`).
2. Phone This week still showed `$0.00` zero cards when empty; added an early empty-state return with `Open Workshop` on phone and desktop, then re-viewed (`this-week_empty.png`, `this-week-640x800.png`, `this-week-1280x800.png`).
3. Found `ApprovalInboxActivity` missing from the phone manifest when trying to open approvals; added the declaration and a wiring assertion in `Piece59Test`.
4. Desktop proof initially produced missing-font boxes and the first run stalled on pipeline; fixed the proof host fontconfig and ran pipeline at both sizes separately. The 640 chat probe shot has two note rows because the probe adds its sample note on each run, not an app duplication.
5. Phone chat initially showed no day separators because restored messages had no timestamps; added `created_at` loading + `ChatDayRules`, confirmed `TODAY` and bubble spacing in the emulator screenshot.

## Still unverified / known gaps

- Phone **Abliterated chat** could not be entered on the fresh emulator because no Abliterated model is configured (the app requires a model before enabling it); Bots in Abliterated was screenshotted and is dark red with readable text. Desktop Abliterated was not screenshotted separately; token/no-pink tests cover it.
- Phone **Vault empty state** was not viewed: the Vault screen was locked (`vault_locked.png`). Its empty/no-match buttons compile and are covered by source assertions, not an emulator interaction. Desktop Vault showed the safeStorage-unavailable line rather than a saved-login list on this Linux host.
- Desktop **client report for an empty month** still shows the piece 58 month-at-a-glance zero cards under the "No activity recorded this month." line; the new button empty state covers the no-client case (and the desktop fixture's actual client list). Changing piece 58 empty-month metrics was left untouched to preserve its tested rule.
- No live model call, email send, Stripe or real Android device; emulator screenshots use seeded SQLite rows and the debug APK. Windows installer was built by CI on `windows-latest` and not run on Windows here.

## CI, commits and release artifacts

- Backup branch `backup-before-p59-look` created at `df3d52c`.
- Source commit: `d244ed1` (`Piece 59: look pass on phone and desktop v1.52.0 desktop 0.36.0`), pushed through temporary workflow `tmp-p59.yml`; temporary workflow removed in `0561030` (`[skip ci] remove tmp p59 workflow`). The temporary workflow was created and dispatched through the GitHub integration and uploaded the same local source/docs tar.
- CI on `0561030` (the removed-workflow commit with the same source tree) both completed **success** via `workflow_dispatch`:
  - Desktop build run `52213267144`: windows job success (unit tests, live image smoke, Windows installer/portable zip build, release guard, release attach). Release `desktop-v0.36.0`:
    - `Rook-Setup-0.36.0.exe` - 88,075,266 bytes - sha256 `a7425e890ba1913903e13c8052e749f90e2e8634a1038af2125b5bfca925ad94`
    - `Rook-0.36.0-win.zip` - 121,968,725 bytes - sha256 `634f127357d627f78d651cdd29beb47b58071db79816e12db7852704f8e88395`
  - Android build run `52213266802`: build job success (unit tests, release APK build, collect/upload artifact, attach to release). Release `v1.52.0`:
    - `pocket-agent.apk` - 5,538,529 bytes - sha256 `5bda9c3f9a62083aa5b9362bd468652eed250f577e714105c00d90201eb1632a`
- All three release assets were downloaded to `/tmp/p59_release` from the GitHub release URLs and their sha256 values recomputed locally; they match the GitHub release digests shown above.
- The proof report commit follows this source/CI state; local `main` was fast-forwarded to `origin/main` after the report commit.
