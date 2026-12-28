# Piece 69b proof report - What's new fits the screen

Date: 2026-12-28. Baseline `742f7dc549589d6696c93ec624d3f9ef282f6e32`; backup branch `backup-before-p69b-whatsnew` was cut from `main` first (local and remote, at `742f7dc5`). Phone 1.63.0 (versionCode 88), desktop 0.47.0.

Corbin's report: "the whats new box is so big the close button didnt fit on my screen".

## What changed

- **Desktop**
  - `desktop/src/renderer/index.html`: What's new is a constrained dialog card with a pinned header (title + Close button), a `.constrained-dialog-body` scrolling notes list, and a pinned bottom action row (Full release). The update and update-failure card now uses the same constrained structure: header title, scrolling body with line/progress/error, pinned Update/Later/Skip actions.
  - `desktop/src/renderer/styles.css`: shared `.constrained-dialog-layer` / `.constrained-dialog-card` / `.constrained-dialog-body` / `.dialog-head` / `.constrained-dialog-actions` wrapper. The layer is fixed to the viewport, width `min(860px, calc(100% - 24px))`, and the card is capped at window height minus a small margin (`calc(100vh - 160px)` for What's new under the top bars; `calc(100vh - 22px)` for update). The middle body has `overflow-y: auto`, `overscroll-behavior: contain`, momentum scrolling, and a visible thin scrollbar (thumb uses the mode accent). Close is at least 44x44px. Long unbroken lines wrap with `overflow-wrap: anywhere; word-break: break-word` on constrained cards and ordinary cards (video settings, vault cards, etc.).
  - `desktop/src/renderer/approval.html`: desktop bookings/payment approval window uses the constrained flex column (`approval-shell`, pinned `approval-head`, scrolling `approval-body`, pinned `approval-actions`) so a long exact request or preview scrolls while Deny/Approve stay on screen. Long lines wrap.
  - `desktop/src/renderer/styles.css` (skill sheet): `.skill-sheet` is capped at `calc(100vh - 12px)` and scrolls inside itself with long-line wrapping.
  - Look and copy are unchanged: normal black-blue variables, Abliterated dark-red variables with no pink, same "Close" and "Full release" labels, same card style.
- **Phone**
  - `app/src/main/res/layout/activity_main.xml`: `whatsNewCard` and `updateCard` are now top overlays outside the vertical content flow (so they cannot push chat/input off screen and are not themselves pushed off screen). What's new has a horizontal header row with the title and a 48dp-min Close button, a `ScrollView` (`whatsNewScroll`, vertical scrollbar always shown when scrollable, `ifContentScrolls` overscroll, normal momentum) around the notes TextView, and a pinned bottom action row with a 48dp-min Full release button. Body/title use `breakStrategy="simple"` for long URLs/hashes. The update card has the same pinned header, scrolling status body (`updateScroll`) and pinned Update/Skip row.
  - `app/src/main/java/com/corbin/pocketagent/Ui.kt`: new shared `Ui.constrainCardToScreen(activity, card, bodyScroll, marginDp = 12)` helper. It measures the card after layout and, when it is taller than the visible window minus 12dp top and bottom, shrinks only the scrolling body so the header and action row remain pinned and reachable. Also used by `Ui.bottomSheet` (pinned title/action, scrolling message with persistent scrollbar).
  - `app/src/main/java/com/corbin/pocketagent/MainActivity.kt`: wires `whatsNewScroll`/`updateScroll` and calls `Ui.constrainCardToScreen` when What's new and the update/failure card are shown; also applies the same helper to the Abliterated restart-confirm bottom sheet. Existing close/Full release clicks, Normal/Abliterated visibility and current copy are unchanged.
  - Phone video settings and vault unlock are full screens inside scrolling containers (`SettingsActivity` is a `ScrollView`, `VaultActivity` uses the scrollable `RookScreen` column), and bookings/payments are scrolling screens/cards; no modal height cap is needed there, and long strings wrap via Android TextView wrapping.
- **Release notes and versions**
  - `app/build.gradle.kts`: versionCode 87 -> 88, versionName 1.62.0 -> 1.63.0. `desktop/package.json` and `desktop/package-lock.json`: 0.46.0 -> 0.47.0. `CHANGELOG.md`, `app/src/main/java/com/corbin/pocketagent/ReleaseNotes.kt`, `desktop/src/lib/whats-new.js` carry the 1.63.0 / 0.47.0 notes. Existing version assertions in phone Piece62/66/67/69 tests and desktop models-center/own-email tests were updated.

## Shared constrained wrapper: screens that use it

| Platform | Screen / card | How it is constrained |
| --- | --- | --- |
| Desktop | What's new card | `.constrained-dialog-layer` / `.constrained-dialog-card`; pinned header + Close; scrolling notes body; pinned Full release action row |
| Desktop | Update and update-failure card | Same wrapper; pinned title; scrolling line/progress/error body; pinned Update/Later/Skip row |
| Desktop | Bookings/payment approval window | `.approval-shell` flex column with fixed header, scrolling body, pinned Deny/Approve action row, long-line wrap |
| Desktop | Save-as-skill sheet | `.skill-sheet` max-height `calc(100vh - 12px)`, internal scrolling, long-line wrap |
| Desktop | Video settings / Vault cards | Already inside scrolling Settings/Vault pages; long unbroken lines now wrap inside cards |
| Phone | What's new card | Shared `Ui.constrainCardToScreen`; overlay card; pinned header + 48dp Close; scrolling `whatsNewScroll`; pinned Full release row |
| Phone | Update and update-failure card | Same helper; overlay card; pinned title; scrolling `updateScroll`; pinned Update/Skip row |
| Phone | Shared bottom sheets and Abliterated restart confirm | Same helper; pinned title; scrolling message with persistent scrollbar; pinned action/footer row |
| Phone | Video settings, Vault unlock, bookings/payments | Already scrolling screens (`SettingsActivity` ScrollView, `RookScreen` column, booking/payment screens/cards); no modal overflow; long text wraps |

## Unit tests

- Desktop: `cd desktop && npm test` -> **427 tests, 424 pass, 0 fail, 3 skipped** (includes new `desktop/test/dialog-fit.test.js`: constrained wrapper structure, pinned Close/actions order, scrollable body, 44px Close, 100vh caps, approval shell, long-line wrapping, skill sheet).
- Phone: `gradle -p app testDebugUnitTest --offline` -> **655 tests, 0 fail, 0 errors, 0 skipped** (includes new `Piece69bTest.kt`: overlay card/pinned header/48dp Close/scrollable body/action order, update failure card, shared `Ui.constrainCardToScreen`, bottom sheets, copy/mode handling and 1.63.0 notes).

## Real Electron proof

Actual Electron app driven over CDP with 29 long release-notes items (including a long GitHub URL and a long SHA-256 line). Screenshots in `docs/proof-p69b/shots/`. Viewport sizes were set on the real Electron window with the existing proof resize IPC.

| Size | Card top..bottom | Close | Full release action | Body scroll | Body client/scroll height | Scrollbar gutter | Long line wrapped / no page h-scroll |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1280x800 | 158..788 (margin 12) | 63x44 | visible, 44px high | scrollTop 0 -> 414 | 494 / 1247 | 10px | yes / yes |
| 640x800 | 158..788 (margin 12) | 63x44 | visible, 44px high | scrollTop 0 -> 554 | 494 / 1501 | 10px | yes / yes |
| 390x844 | 158..832 (margin 12) | 63x44 | visible, 44px high | scrollTop 0 -> 991 | 538 / 2339 | 10px | yes / yes |

Screenshots: `whatsnew-1280x800.png`, `whatsnew-scrolled-1280x800.png`, `whatsnew-640x800.png`, `whatsnew-scrolled-640x800.png`, `whatsnew-390x844.png`, `whatsnew-scrolled-390x844.png`. All show the title and Close pinned at the top, the scrolling notes body with a visible blue scrollbar thumb, and Full release pinned at the bottom. Long URL and hash lines wrap inside the card. No clipped title, Close button, action row, or horizontal overflow was seen in the screenshots; the scrolled shots show the body moved while the header and action row stayed fixed.

Abliterated: `whatsnew-abliterated-1280x800.png`. What's new stays hidden in Abliterated by design (existing rule); for this palette check the card was forced visible in the real Abliterated app window at 1280x800. Card measured 158..788 and Close 63x44; computed card background `linear-gradient(rgb(33, 21, 24), rgb(23, 14, 16))`, border `rgb(58, 32, 36)`, scrollbar thumb dark red (`#C23038` token) - dark red, no pink. Normal mode remains black-blue.

Extra update-failure proof: `update-failure-640x800.png` with a very long error/URL/hash at 640x800. Card 20..786, body client/scroll height 669/1142 (scrolls inside), actions bottom 771 (visible), long line wrapped, no page horizontal scroll, Retry button shown.

## What is not verified

- Phone UI was not run on a device or emulator; the phone layout/helper is verified by source review, compilation, and the full JVM unit suite (layout/style/wiring assertions and existing tests). No phone screenshots were taken because no Android runtime/emulator is available in this environment.
- Desktop booking/payment approval and skill-sheet overflows are verified by source structure and unit tests, not separate screenshots; the approval window is a separate BrowserWindow using its own static layout.
- Desktop proof ran in Xvfb with the existing proof-only build; real Windows/macOS window chrome sizing was not exercised here.
- No physical-device momentum-scroll feel or accessibility screen-reader check was run.

## Release artifacts

CI builds from `main`: `android.yml` (phone tag `v1.63.0`, asset `pocket-agent.apk`) and `desktop.yml` (tag `desktop-v0.47.0`, assets `Rook-Setup-0.47.0.exe` and `Rook-0.47.0-win.zip`). Artifact sizes and sha256 from the completed CI runs (both hosted builds, commit `8d738588`).

- Phone `pocket-agent.apk` (v1.63.0, versionCode 88): 5,824,921 bytes, sha256 `4b640111e617588199ce550a82b5cb8f59b7f463699fdbfc5721509eb481cc41` (release tag `v1.63.0`, commit `8d738588`).
- Desktop `Rook-Setup-0.47.0.exe`: 88,171,347 bytes, sha256 `1392235660d088f5d1709292cf686f1de2c2ae9f50dc8974ad1f1237775ee162` (release tag `desktop-v0.47.0`, commit `8d738588`).
- Desktop `Rook-0.47.0-win.zip`: 122,087,020 bytes, sha256 `60cfe0699c06f4cbb33772b3f005df76c5cff7f85c23298469adc5df904aa4b7` (release tag `desktop-v0.47.0`, commit `8d738588`).

