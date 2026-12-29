# Piece 84 report: command palette

Date: 2026-12-29. Versions: phone 1.80.0 (versionCode 105), desktop 0.64.0. Final code commit: `b3df1a54e737d156911234ab05e63b7053de5c60`. Backup branch before work: `backup-before-p84-palette` at `b1bdd2f6575b6025badc4abb985d98ee46be307d`.

## What changed

- **Phone:** `CommandPalette.kt` has the pure matching, ranking, recents and safety rules. `MainActivity.kt` adds a search button in the top bar, a "Command palette" row in the side menu, the cream/navy overlay, keyboard-aware sizing, recents in `rook_palette` SharedPreferences, hardware Back closing the palette (including while the keyboard is open), and routing to real existing targets.
- **Desktop:** `desktop/src/lib/palette.js` has the pure rules and `window.RookPalette`. `desktop/src/renderer/app.js` adds Ctrl/Cmd+K to open, Esc to close, ArrowUp/ArrowDown and Enter, the top-bar search button, recents in `localStorage` `rook_palette_recents`, and routing through the existing `window.rook.nav()` rows and real actions.
- Palette entries are built from current device data: bots, chats, teams, saved skills, real screen rows from `OptionsMap` / desktop nav rows, and main actions. Hidden bots are excluded. Abliterated mode filters out the Vault action and Vault screen/rows and refuses them on choose. Result text is title + section only (no message bodies, keys, tokens or secrets).
- Existing version assertions were updated to 1.80.0 / versionCode 105 / 0.64.0, and `desktop/src/lib/machines.js` APP_VERSION was bumped to 0.64.0.
- `CHANGELOG.md` has the Piece 84 entry. No `.github/workflows` changes were kept.

## Tests that passed

- Phone focused: `:app:testDebugUnitTest --tests com.corbin.pocketagent.Piece84Test` — 8/8 pass (matching, ranking, recents, Abliterated Vault exclusion, hidden bots, sensitive text filtering).
- Desktop focused: `node --test test/piece84.test.js` — 6/6 pass.
- Full local suites after the version fixes: Android `:app:testDebugUnitTest` BUILD SUCCESSFUL; desktop `npm test` 564 tests, 561 pass, 3 skipped, 0 fail.
- CI release builds on commit `b3df1a54`:
  - Android build run `52564140585` — success (unit tests + release APK + release attach).
  - Desktop build run `52564140751` — success (unit tests + installer/zip + release attach).
- `python3 docs/proof-p84/check_proof.py` — `PIECE 84 PROOF CHECK OK` (phone 5 shots, desktop 4 shots).

## What was seen on screen (real proof runs)

### Phone: real release APK 1.80.0 on Android 15 (API 35) emulator

Emulator: 1080x2340, density 440 (about 393dp wide). Shots in `docs/proof-p84/phone/shots/`:

- `palette-open.png`: top-bar search button opened the cream card with navy outline; "Jump to..." heading, search box, close X, six touch rows at 56dp each; keyboard visible below the card with no overlap; no sideways overflow (`overflowNodes: []`).
- `palette-search-alarms.png`: typing `alarms` shows two rows, `Alarms` with badge `Automations` and `Alarms` with badge `Actions`.
- `after-jump.png`: tapping `Alarms, Automations` opened the real Alarms screen with its real state ("No alarms yet.", notifications off, set-alarm form).
- `side-menu-entry.png`: side menu contains a "Command palette" row with search icon.
- `back-closed.png`: after opening from the side menu and pressing hardware Back while the keyboard was open, the palette closed and the main Rook screen was back.

### Desktop: real Electron app 0.64.0 at 640x800 and 1280x800

Shots in `docs/proof-p84/shots/`: `palette-open-640x800.png`, `after-jump-640x800.png`, `palette-open-1280x800.png`, `after-jump-1280x800.png`.

- Palette opens with Ctrl+K; cream card, navy outlines, rows with section badges.
- Real seeded data shown: Rook, Planner, chat "Run the Local Reach Workshop money", New chat, Launch team, Weekly review skill, screen rows; seeded hidden bot "Hidden Helper" was excluded (`hiddenBotExcluded: true`).
- Typing `alarms` showed screen row `Alarms (Automations)` and action row `Alarms (Actions)`; ArrowDown moved selection to the action row; Enter opened Alarms.
- After reopening with an empty box, the recent `Alarms` row came first. Typing `market` and choosing Marketplace opened the real Marketplace screen; Esc closed the palette and left the app on Marketplace.
- `layoutProblems: []` at both sizes. Recorded in `docs/proof-p84/desktop-result.json`.

## Only unit tested, not shown in screenshots

- Abliterated mode hiding/blocking Vault and hidden-bot exclusion on phone (desktop hidden-bot exclusion was checked in the real Electron run).
- Sensitive text filtering (keys, tokens, secrets, message bodies) across all data types.
- Fuzzy matching and ranking edge cases, recents ordering rules beyond the desktop recent check.
- Phone jumps to bot rows, chat rows, teams, skills, action rows (including Start a job focusing the composer, Toggle mode) other than the Alarms screen jump.
- Desktop Cmd+K on macOS (Ctrl+K was exercised in Electron on Ubuntu; the Cmd path uses the same modifier check).

## Not verified here

- A real physical Android phone (emulator only; width about 393dp, not a device exactly 390dp wide).
- A real Windows PC running the packaged installer/zip (CI built and the assets were downloaded and hashed; the Electron proof ran on Ubuntu at 640x800 and 1280x800).
- macOS Cmd+K on a real Mac.
- Live model/provider calls (none needed or used for this piece).

## Releases and hashes

- Phone `v1.80.0`: https://github.com/thatscorb98-create/rook/releases/tag/v1.80.0
  - `pocket-agent.apk`, size 6,200,657 bytes, sha256 `4ef2ff1d6cb6e5af3b295a7a7f6fa0909644e6152fa053461b79c8297a514e9d`
  - `aapt dump badging`: `com.corbin.pocketagent` versionCode `105`, versionName `1.80.0`
  - https://github.com/thatscorb98-create/rook/releases/download/v1.80.0/pocket-agent.apk
- Desktop `desktop-v0.64.0`: https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.64.0
  - `Rook-Setup-0.64.0.exe`, size 88,287,098 bytes, sha256 `d7932ba1c6f8cb636f7effd5869ca5e3c9e10fd6b93965717dfa32f693af9590`
  - https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.64.0/Rook-Setup-0.64.0.exe
  - `Rook-0.64.0-win.zip`, size 122,234,167 bytes, sha256 `ed3be507bf2712cf2c63bbc654e5a7f8e2c864f0989c0b48cff58ea31c819eaf`
  - https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.64.0/Rook-0.64.0-win.zip

## What Corbin needs to do

1. Install `pocket-agent.apk` (1.80.0) on the real Android phone and the desktop 0.64.0 installer on the Windows laptop.
2. On the phone, try the top-bar search button, the side-menu "Command palette" row, typing a few letters, opening a bot/chat/team/skill, and hardware Back with the keyboard open.
3. On the laptop, try Ctrl+K, arrows + Enter, Esc, and Abliterated mode to confirm Vault does not appear.
