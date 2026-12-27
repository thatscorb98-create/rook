# Piece 46 proof: per-bot Apps, Vault entries and tool permissions (desktop-v0.22.0 / v1.41.2)

## What was built
- Phone: new pure `BotPermissions.kt` with the shared app catalog (7), the full tool list (102 names), parse/encode helpers, the plain-word summary lines and the block lines. Each bot row has `denyApps`, `denyVault`, `denyTools` (comma-separated, empty = everything allowed). DB version **15** migration adds the three columns with default `''` for old databases (versions 4 to 14); sync bots kind carries the three fields and older records default to `''`.
- Desktop: new pure `src/lib/bot-permissions.js` with the same apps, tools, words and block lines. Memory normalization and `Nav.applyBotUpdate` store the three deny lists; sync bots kind exports and imports them with empty defaults for older records.
- Tool enforcement: `ToolRunner` on both platforms checks the bot before any dispatch. A blocked app, Vault entry or tool returns one clear line and stops; it is not retried. The line is also added to the chat and to the Auto Review run log as rule `Permissions`, outcome `blocked`:
  - `Blocked for <bot>: tool <tool> is off for this bot.`
  - `Blocked for <bot>: app <Label> is off for this bot (<tool>).`
  - `Blocked for <bot>: Vault item "<site>" is off for this bot.`
- New `vault_get` tool on both platforms reads saved Vault metadata only (site, username, URL, note) and never returns the password. Per-entry deny lists are checked against Vault ids. A query that matches a blocked entry is refused without showing any entry data. The prompt lists `vault_get` and says the password stays hidden.
- Per-bot Settings page (phone + desktop): a **Permissions** card sits right after the bot form card. It shows the summary line in plain words, a help line, then **Apps** (7 checkboxes), **Vault** (one checkbox per saved entry, or `No saved Vault entries yet.`) and **Tools** (102 checkboxes). Summary default: `Everything is allowed for this bot. Turn off anything it should not use.` After any switch is turned off: `Only the ticked apps, Vault entries and tools are allowed for this bot.` Help: `Chats, group chats, helpers, schedules, triggers and workflows all follow these switches.` Save bot saves the three deny lists. The bot Settings links list also has a Permissions row that points at the card.
- Abliterated: the card shows `Apps: off`, `Vault: off`, `Tools: off`; no permissions are read or written. Normal and Abliterated accents stay from piece 44.
- Shared blocking paths: desktop `ToolRunner` callers for main chat, group replies, delegated/helper runs, targets, workflows and approved tool runs pass the bot's permissions and an `onBlocked` callback into the chat/run log. Phone passes the same through `MainActivity` and `BotScreens` group replies. `Agent`/`BotPrompt` prompts list `vault_get`.
- Versions: phone `1.41.2` / versionCode `63`; desktop `0.22.0` with What's new notes. Backup branch `backup-before-p46-bot-permissions` is at `7aa727dfc8a09f0d4beeb3373abf65d2cf40ede2`.

## What ran
- Desktop unit tests: `npm test` in `desktop/` -> **236 tests, 233 pass, 0 fail, 3 skipped** (the existing real-image smoke tests skip without image keys). New `desktop/test/bot-permissions.test.js` adds 5 tests, all pass:
  - shared rules, words, old bot/sync defaults, new sync roundtrip;
  - blocked tool `remember` returns the exact line and does not save a fact, while another bot is still allowed;
  - blocked app Gmail returns the exact line and the fake Gmail ops are never called, while a writer bot's Gmail call runs once;
  - blocked Vault item Bank returns the exact line and no username, while SauceDemo on the same bot still works and another bot can read Bank;
  - blocked Local Reach Workshop app (`mail_send`) stops before the fake fetch, while another bot's workshop tool calls the fake fetch.
- Phone Kotlin tests: new `app/src/test/java/com/corbin/pocketagent/Piece46Test.kt` with 4 tests:
  - default existing bot allows everything and uses the shared words; `vault_get` is in the tool list; old sync rows default blank; Permissions row exists;
  - blocked tool `remember` is refused and logged through `onBlocked`, no fact saved, while Writer bot still remembers;
  - blocked Gmail app never calls `FakeGmailOps`, while Writer bot calls it once;
  - blocked Vault item Bank is refused without leaking `corbin-bank`, SauceDemo on Scout still reads metadata with `Password stays hidden`, an empty query matching both is refused, and Writer bot can read Bank.
  - Full Android unit test task (`gradle testDebugUnitTest`) passed in CI on the final commit: 471 test methods across 52 test classes in `app/src/test`, including the 4 new `Piece46Test` tests. An earlier CI run failed to compile because `MainActivity.permissionBlocked` referred to a local `activeMode`; fixed in commit `687e8b8` and rerun green.
- Real Electron window on Xvfb `:99` (1600x1000 virtual screen) at **1280x800** and **640x800**, driven through CDP against the desktop source in `/tmp/p46_gui_app` (a copy of `repo46/desktop` with a proof-only local model reply stub and stub built-in keys/safeStorage for GUI proof only; no real key). `docs/proof-p46/probe.js` is the exact UI driver; `gui-results.json` holds all checks; screenshots are in this folder.
- The VM had no Xvfb/fonts/GTK packages installed for this user; they were unpacked into `/tmp/xvfbroot` for the proof only. Nothing from `/tmp` is committed or shipped.

## GUI result
**24 checks, 24 pass, 0 fail.**

What was actually seen in the Electron window:
- Vault had two saved entries for the proof (`SauceDemo`, `Bank`). Created **Scout** ("Research and page checks"): started with `denyApps: ""`, `denyVault: ""`, `denyTools: ""`, the default summary line, and all 7 apps, both Vault entries and 102 tools checked.
- Permissions card sat right after the bot form card on Scout Settings. It had the shared default line, the shared help line, and **Apps**, **Vault** and **Tools** headings with their help lines. Screenshot `permissions-default-1280x800.png`.
- Changed switches on Scout (Gmail app, Bank Vault, `remember` tool) and the summary changed to the off line. Saved: `window.rook.memory()` returned Scout with `denyApps: "gmail"`, `denyVault: "2"`, `denyTools: "remember"`. Reopened Settings: those three switches were unchecked and the off summary showed. Screenshots `permissions-scout-off-1280x800.png`, `permissions-scout-off-640x800.png`.
- Rook saved with `denyVault: "2"` (Bank) and `denyTools: "remember"`, apps all allowed. Chat with `remember GUI permission test` showed one clear line `Blocked for Rook: tool remember is off for this bot.` and the tool did not run. Chat with `vault Bank` showed `Blocked for Rook: Vault item "Bank" is off for this bot.` and did not reveal Bank username or password. Chat with `vault SauceDemo` still read `Saved login: SauceDemo`, `Username: corbin`, URL and note, with `Password stays hidden`; therefore the bot was allowed on one entry and blocked on another. Screenshots `chat-blocked-tool-1280x800.png`, `chat-vault-allowed-1280x800.png`.
- Rules screen/run log showed rows `Permissions · Blocked for Rook: ... · blocked`, one row for each blocked attempt. Screenshot `run-log-blocked-1280x800.png`.
- 1280x800 and 640x800: no horizontal overflow and no overlapping header/card regions on Scout Settings (DOM rectangles and scroll width).
- Abliterated: `botPermissionOptions()` returned `off: true`, `offLines: { apps: "Apps: off", vault: "Vault: off", tools: "Tools: off" }`.

Screenshots: `permissions-default-1280x800.png`, `permissions-scout-off-1280x800.png`, `permissions-scout-off-640x800.png`, `chat-blocked-tool-1280x800.png`, `chat-vault-allowed-1280x800.png`, `run-log-blocked-1280x800.png`.

## Limits seen in the VM (honest notes)
- **Windows installer itself** was not run on this Linux VM; CI built and attached it from the tagged version.
- **Phone UI is not verified on this VM**: there is no Android SDK or emulator here. Kotlin compilation and all unit tests passed in Android CI only; the phone Permissions card and chat line were not viewed on a device.
- **Phone background runtimes without a live device**: `ToolRunner` checks permissions for chat, group replies, helpers, schedules, triggers and workflows by shared code, and the Kotlin tests cover real blocking through that runner; no real Android scheduled job or trigger was executed on a device here. The DB 14→15 migration compiled in CI but was not run against an old database file here.
- **GUI model replies used the local stub**: the desktop GUI proof used the real desktop window, renderer, IPC, ToolRunner, vault lookup and run log, but model replies were a proof-only stub and safeStorage was stubbed because the VM keyring is unavailable. Real blocking of Gmail/workshop apps and another-bot allowances is covered by the desktop Node tests and Kotlin tests.
- **Desktop release tag**: the first successful build on `9986388` created `desktop-v0.22.0`; the final successful run `52157867901` rebuilt the installer from `687e8b8` (renderer summary fix) and replaced the assets, and the tag/release target was moved to `687e8b8`.

## CI, versions and tags
- Main source/proof commit: `687e8b8421cf34ad33b5c6c83b4f48b83098a733` (feature/version bump, renderer summary fix, phone `permissionBlocked` compile fix, GUI proof files). Backup branch `backup-before-p46-bot-permissions` is at `7aa727dfc8a09f0d4beeb3373abf65d2cf40ede2`.
- Desktop workflow (`desktop.yml`, run `52157867901` on `687e8b8`): **success**. Release `desktop-v0.22.0` (target `687e8b8`) has:
  - `Rook-Setup-0.22.0.exe` — 88,015,775 bytes — sha256 `7c9f13d20d3ad071cef56eee4ee508e50e7baeabb5e37f69e56b7e1f8559bb00`
  - `Rook-0.22.0-win.zip` — 121,892,656 bytes — sha256 `85216a2abfc65829213e630470d4c780b33fac9597c3ad044a96bd62272e9a07`
- Android workflow (`android.yml`, run `52157868118` on `687e8b8`): **success** (unit tests, release APK build and release attach). Release `v1.41.2` (target `687e8b8`) has:
  - `pocket-agent.apk` — 5,360,941 bytes — sha256 `9fa612eb57d37d6d6fd29dc275384177695f0ea184beab1fe4d88d179491f040`
- Phone: `1.41.2` / versionCode `63`. Desktop: `0.22.0`, tag `desktop-v0.22.0`. The Windows installer itself was not run on this Linux VM; CI built and attached it from the tagged version.
