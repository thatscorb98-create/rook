# Piece 44 proof: options cleanup on desktop and phone (desktop-v0.20.0 / v1.41.0)

## What ran
- Desktop unit tests: `npm test` in `desktop/` -> 225 tests, 222 pass, 0 fail, 3 skipped (the existing real-image smoke tests skip without image keys). New `desktop/test/nav.test.js` adds 9 tests for the area map, hub rows, one-bot page rows, bot rules, old-view wiring, versions and palette.
- Phone Kotlin: new `app/src/test/java/com/corbin/pocketagent/Piece44Test.kt` with 8 tests for `OptionsMap` areas, AI/Computer/Apps/Automations/Approvals/Settings rows, the per-bot page rows, target-to-area mapping and bot validation. Full Android tests and APK build run in Android CI (see below).
- Real Electron window on Xvfb `:99` (1600x1000 virtual screen) at **1280x800** and **640x800**, driven through CDP against the desktop source in `repo44`, with a local canned model reply stub (`ROOK_GUI_STUB=1`; no model keys in the VM). `probe.js` is the exact UI driver; `gui-results.json` holds all 85 checks; screenshots are in this folder.
- The VM had no Xvfb/fonts/GTK packages installed for this user; they were unpacked into `/tmp/xvfbroot` for the proof only. Nothing from `/tmp` is committed or shipped.

## GUI result
**85 checks, 85 pass, 0 fail.**

What was actually seen in the Electron window:
- Top bar showed exactly `Chat`, `Bots`, `AI`, `Computer`, `Apps`, `Automations`, `Approvals`, `Settings`; Normal accent computed `#2E9BFF` (black-blue).
- Every area hub opened from its top tab at 1280x800 and 640x800, with its plain title, subtitle and every expected row:
  - **Bots**: New bot, Rook card with Open chat / Settings / Library, Conversations with Group chats.
  - **AI**: Models, Test models, Last calls, Add your own provider.
  - **Computer**: Browser card control, Vault, My email, Library, Files, plus Workshop and Dashboard rows.
  - **Apps**: Connected apps, MCP server URL.
  - **Automations**: Schedules and timers, Triggers, Workflows, Group lead check-in, Local Reach Workshop.
  - **Approvals**: Approval cards, Auto Review rules, Run log.
  - **Settings**: Look and Abliterated, Updates and What's new, Sync, Data and wipe, All app settings.
- In Bots: opened the New bot form, created **Scout** ("Research and page checks"), saw the card with `Notify me: on` and a success line. Opened Scout's **Settings** page: Instructions with Name, One-line job, Colour chips, Lead bot and Notify me, Save bot, plus rows for Chat with this bot, Model, Memory, Skills, Working folder and Library, Pages, Apps it can use, Vault access, and Notify me. Changed job to "Research, pages and briefs", colour to Teal, turned Notify me off and clicked Save bot; the page showed `Saved.`, the checkbox was off, and `window.rook.memory()` returned Scout with the new job, `color: teal`, `notify: false`.
- Bot page links opened real screens: Memory (Bots tab active); Working folder and Library opened Library filtered to Scout (`Scout` chip active, count "Scout: 0 item(s)"); Pages opened Library with both `Scout` and `Pages 0` chips active; Apps it can use opened the Apps hub; Vault access opened Vault.
- Hub rows opened old screens: AI -> Models showed Test models and Last calls; Computer -> Vault showed Vault; Computer -> My email and Apps -> Connected apps opened Settings; Computer -> Files opened the files/data screen; Automations -> Schedules/Triggers/Workflows opened Timers/Triggers/Workflows; Automations -> Group lead check-in opened Rules, which still showed Lead check-in, Auto Review rules and run log; Approvals -> Auto Review rules opened Rules, Approval cards opened chat; Settings -> All app settings opened Settings with App updates, Sync and Check connection.
- 1280x800 and 640x800: no horizontal overflow and no overlapping header/card/row regions on any of the 7 area hubs, on Bots cards, or on the Scout settings page (checked by DOM rectangles and document scroll width; screenshots saved).
- Abliterated: top switch showed dark red accent `#C23038`; Bots hub said `Bots are off in Abliterated mode. Nothing is read or written.`; Settings hub still listed its rows; computed colours on hubs had no pink. Switched back to Normal.

Screenshots: `bots`, `ai`, `computer`, `apps`, `automations`, `approvals`, `settings` at both `-1280x800.png` and `-640x800.png`; plus `bots-new-form-1280x800.png`, `bots-list-1280x800.png`, `bot-settings-1280x800.png`, `bot-settings-640x800.png`, `bot-memory-1280x800.png`, `bot-library-1280x800.png`, `bot-vault-1280x800.png`, `ai-models-1280x800.png`, `automations-rules-1280x800.png`, `settings-all-1280x800.png`, `bots-abliterated-640x800.png`, `settings-abliterated-640x800.png`.

## Limits seen in the VM (honest notes)
- **Models / Add provider**: Electron safeStorage was unavailable in this VM, so the Models screen showed its existing honest line `Provider encryption is unavailable on this machine. Nothing was stored.` and hid the Add provider button (same existing behaviour as before piece 44). The AI hub still lists Add your own provider; on Windows with safeStorage it opens the existing form.
- **My email**: the Settings card showed `Email is not available right now` in this VM (no AgentMail key/network), so the Copy button was absent here. The own-email unit tests cover the address/Copy wiring.
- **MCP server URL**: desktop has no MCP screen (MCP is on the phone build); clicking the Apps row showed the honest note `Nothing to open here on this build.` No feature was removed.
- **Approval cards / group check-in**: clicking these rows opens the existing chat / Rules screen, so the top tab follows that screen (Chat or Approvals). The rows themselves live in Approvals and Automations.
- **No real model replies**: GUI used canned local text; prompt/model/network paths were not re-tested here.
- **Phone UI is not verified on this VM**: there is no Android SDK or emulator here. Kotlin compilation/tests and APK build are verified by Android CI only.

## CI, versions and tags
- Source pushed to `main` at commit `f7bef6db8b792dd8b7a67a06e981935a0bb7fba5` (backup branch `backup-before-p44-options` was created first from `5cd453c8`).
- Desktop workflow (`desktop.yml`, run 52144685334 on `f7bef6db`): **success**. Release `desktop-v0.20.0` published at `f7bef6db` with:
  - `Rook-Setup-0.20.0.exe` — 88,010,438 bytes — sha256 `8b76c1313d9d179f48f5b322a19ae3d6cf4b1f0a3019824a1f006de77db0c0b2`
  - `Rook-0.20.0-win.zip` — 121,884,381 bytes — sha256 `9b16dacbb4866726aae68f3966aad6b82de999f908ebe8f1d59dfee33ea6a8a0`
- Android workflow (`android.yml`, run 52145318251 on `f7bef6db`): **success** (unit tests including `Piece44Test`, release APK build and release attach). An earlier dispatch 52144685274 failed in the unrelated existing `Piece30Test.reportBlockShowsEveryFindingLinksAndSourceCount` (timing-sensitive team test, untouched by piece 44); the rerun passed. Release `v1.41.0` published at `f7bef6db` with:
  - `pocket-agent.apk` — 5,342,625 bytes — sha256 `6768ecaa1a2f16a315d9084d39d5043b294b657f18b72d8725bd1bf1f1e19dfd`
- Phone: `1.41.0` / versionCode `61`. Desktop: `0.20.0`. The Windows installer itself was not run on this Linux VM; CI built and attached it from the tagged version.
