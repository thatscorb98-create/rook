# Piece 79 proof report: more than one account per connector

Backup branch: `backup-before-p79-accounts` at `3e0842464ccfd534042b99450641cfc6cdcf73a3`.
Production commit: `22820a1b3198ff68dd6a0f2dc559f48adc9959ee` (phone + desktop). Follow-up phone fix: `c15766e` (show the account question from the chat worker on the UI thread). Proof commits: `b7633f3` (desktop shots), `2838e7f` (phone shots), this report.

## What changed

Phone (1.75.0, versionCode 100):
- `app/src/main/java/com/corbin/pocketagent/ConnectorAccounts.kt` (new): pure account model and rules: label, address/handle, added time, default, signed-in flag, cap 8; add/remove/make default; plain question line; explicit phrase matching; per-chat remembered answer; source line; sync record and newest-wins merge; 8-account cap.
- `ConnectorAccountsService.kt` (new): phone DB/prefs service; migrates an existing single Gmail/Drive Google account and GitHub account into one-item default lists; add/remove/make default; clears removed Google/GitHub tokens; overlays real signed-in state from tokens on this device.
- `GoogleOAuth.kt`: multi-account token slots `acct.<email>.*` while keeping legacy keys; per-account status/access token/disconnect; first account stays default.
- `GitHubConnector.kt`: `GitHubAccountVault` per-handle tokens/scopes; legacy store kept; token falls back to legacy login.
- `GmailClient.kt`, `DeviceTools.kt`, `DriveTools.kt`: per-account Gmail and Drive calls (`*For(accountEmail, ...)`) with existing single-account methods kept.
- `MemoryDb.kt`: DB version 32; new `connector_accounts` table `(connector PRIMARY KEY, accounts TEXT, updated_at INTEGER)`; safe migration branch `oldVersion < 32`; read/write helpers; every old field and table kept.
- `Sync.kt`: `groups` records `settings-accounts-<connector>` mirror desktop; import/export uses newest `updatedAt`; signedIn is exported false so a signed-in session belongs only to the device that signed in.
- `Tools.kt`: ToolRunner takes `userRequest`, `chatKey`, `accountsProvider`; connector tools ask one plain line when 2+ accounts exist, remember per chat, honor up-front phrases, prefix results with `Source: <Connector> account <label> (<address>).`, and use the chosen Gmail/Drive/GitHub account without mixing accounts.
- `MainActivity.kt`, `RunQueue.kt`: pass the user request and chat key; `AskBridge.show` now posts the Ask card on the UI thread (fix `c15766e`).
- `ConnectorsActivity.kt`: account list above Gmail, Google Drive and GitHub connector cards: label, address, Default marker, Signed in / Not signed in, Sign in, Make default, Remove, Add account; Abliterated hides account lists and shows the block message; Google/GitHub sign-in records the account into the list/vault.
- `ProofSeed.kt`: proof-build-only seed of two Gmail and two Drive accounts (thatscorb98 and corbinjs98) for the emulator walk; real signed-in flags still come from device tokens, so proof shows Not signed in.
- `ReleaseNotes.kt`, `app/build.gradle.kts`, `CHANGELOG.md`: 1.75.0 notes and version.
- Tests: `app/src/test/java/com/corbin/pocketagent/Piece79Test.kt` (new, 9 tests); existing version/schema assertions updated in `Piece62Test.kt`, `Piece66Test.kt`, `Piece67Test.kt`, `Piece69Test.kt`, `Piece71Test.kt`, `Piece72Test.kt`, `Piece76Test.kt`, `Piece77Test.kt`, `Piece78Test.kt`.

Desktop (0.59.0):
- `desktop/src/lib/connector-accounts.js` (new): account lists, plain question, phrases, per-chat picker, defaults, remove/disable, source line, Abliterated block, sync record/merge, cap 8.
- `desktop/src/lib/{connections.js,memory.js,sync.js,tools.js,whats-new.js}`, `desktop/src/main/{main.js,preload.js}`, `desktop/src/renderer/app.js`: connector account storage and schema migration, picker in tools, Options account management, IPC, sync, 0.59.0 notes.
- `desktop/package.json`, `desktop/package-lock.json`, `CHANGELOG.md`: 0.59.0.
- Tests: `desktop/test/connector-accounts.test.js` (new, 17 tests); version/schema assertions updated in existing tests without deleting any test.
- Desktop scope note: these are the desktop connectors that exist in this codebase: Slack, Microsoft Teams, X and GitHub. Desktop has no Gmail or Google Drive connector tools, so account lists for Gmail and Drive are phone-only.

Proof and CI:
- `docs/proof-p79/run_proof.js`, `desktop-result.json`, `shots/*`: real Electron proof at 390x844 and 1280x800 (10 shots).
- `docs/proof-p79/phone/run_phone_proof.py`, `check_shots.py`, `emulator_script.sh`, `phone-result.json`, `shots/*`: real release APK on Android 35 emulator at 1080x2340 density 440 (3 shots).
- `docs/proof-p79/mock_server.py`: scripted local model server with the inbox path.
- `.github/workflows/phone-proof-p79.yml`, `.github/workflows/desktop-proof-p79.yml`: manual proof workflows.

## Migration result

- Phone database version 32: `oldVersion < 32` creates `connector_accounts`; an existing single Google account (from GoogleOAuth) and single GitHub account (from GitHubSession) are moved into a one-item account list with that account marked default. No old table, column or key is removed. Verified by `Piece79Test.schemaMigrationFromSingleAccountAndCapOfEight` (passed) and by the full phone suite.
- Desktop memory schema 14: a legacy single account migrates to a one-item list marked default and keeps all old fields. Verified by `desktop/test/connector-accounts.test.js` (passed) and the full desktop suite.
- No real user database on a physical phone or Windows PC was upgraded in this run; migration is proven by the unit tests and the safe schema/version assertions.

## What passed

- Phone local full unit suite: **736 tests, 0 failures, 0 errors, 0 skipped** (`app/build/test-results/testDebugUnitTest`, 87 XML files). Final CI Android build run `52486490608` (commit `c15766e`): success, including full unit tests, release APK build and release attach.
- Phone local release APK build: `BUILD SUCCESSFUL in 3m 58s` before the UI-thread follow-up; final APK rebuilt by CI at `c15766e`.
- Android local focused/lint compile after the final fix is covered by CI run `52486490608`.
- Desktop local `npm test`: **512 tests, 509 passed, 0 failed, 3 skipped** (exit 0). Desktop CI build run `52484348251` (commit `22820a1`): success, including tests, Windows installer/portable build and release attach.
- Desktop proof CI run `52484237265`: success. 10 real Electron shots at 390x844 and 1280x800 in `docs/proof-p79/shots/`; `desktop-result.json`: `ok: true`, `layoutProblems: []`.
  - Options account card shows Slack with Work (Default) and Personal accounts, Add account, Make default, Remove, and connector-off state after removing the last account.
  - Picker shows one plain line: `Which Slack workspace: Work (Acme Workspace) or Personal (Personal Workspace)?`; replying `use work` gives a result sourced from Work only; layout has no sideways scroll at 390.
- Phone proof CI run `52486490701`: success. Real release proof APK on Android API 35 (google_apis, x86_64, KVM), 1080x2340 density 440, 3 shots in `docs/proof-p79/phone/shots/`; `phone-result.json`: `ok: true`.
  - `account-picker.png`: chat asks `Which email: thatscorb98 (thatscorb98@gmail.com) or corbinjs98 (corbinjs98@gmail.com)?` with one plain Answer field/button. No tool name, JSON or id.
  - `account-picker-answered.png`: chat shows `Answered: use corbinjs98`; because the seeded accounts are not signed in on this clean emulator, the honest reply says that inbox is not signed in on this phone and points to Options > Connectors > Sign in.
  - `options-accounts.png`: Connectors shows Gmail accounts `thatscorb98 (thatscorb98@gmail.com) · Default` and `corbinjs98 (corbinjs98@gmail.com)`, Not signed in, one-tap Sign in, Make default, Remove, Add account; Google Drive accounts are below in the same list. No sideways scroll at 1080 width.
  - The first phone proof run `52484237156` failed because the worker posted the Ask item directly off the main thread; fixed in `c15766e` by posting through `runOnUiThread`, then re-run `52486490701` passed with the real card visible.

## Releases (real assets, sizes and sha256)

- Phone `v1.75.0`, tag target `22820a1b3198ff68dd6a0f2dc559f48adc9959ee`; final APK rebuilt from commit `c15766e` by Android CI run `52486490608` and attached to the existing release:
  - `pocket-agent.apk`: size 6091405 bytes, sha256 `281630801fbf0e6b44dbf9e05a11fa9ca07805a0732ce3bc546d65541b5f0e96`.
- Desktop `desktop-v0.59.0`, tag target `22820a1b3198ff68dd6a0f2dc559f48adc9959ee`; assets built by Desktop CI run `52484348251` from that commit and attached to the existing release:
  - `Rook-0.59.0-win.zip`: size 122188446 bytes, sha256 `51b97220b7a7812db504bc7c02a9d3580ea7345a311c722a7da8bd123cdc06f3`.
  - `Rook-Setup-0.59.0.exe`: size 88250596 bytes, sha256 `55c95d1c5b01f0b233c8ba101305cbc4eb82509695442d71adcfbe89bf3ac9a9`.
- All three assets were downloaded again from the release URLs; sizes matched the release API and sha256 values are the values above.
- Release shell workaround: GitHub Actions `GITHUB_TOKEN` returned `403 Resource not accessible by integration` for release creation in this repo, as in Piece 78. Release shells `v1.75.0` and `desktop-v0.59.0` were created through the connected GitHub account (`GITHUB_CREATE_A_RELEASE`) targeting `22820a1b3198ff68dd6a0f2dc559f48adc9959ee`; CI (with `contents: write`) then attached the assets to those existing releases. No secret is missing for the app itself.
- The `v1.75.0` tag points at `22820a1`, while its APK was rebuilt from the phone-only follow-up `c15766e`; desktop assets match their tag target `22820a1` exactly.

## Still unverified

- No live Google, GitHub, Slack, Teams or X sign-in was exercised. Phone proof used seeded accounts with no device tokens, so they correctly show Not signed in; the desktop proof used real app account UI with a local scripted Slack/Gemini server and synthetic workspace tokens. Real adding-a-second-live-account OAuth/token flows are covered by unit tests and code inspection, not by a live provider sign-in.
- No physical Android phone or Windows desktop was used. Desktop proof ran Electron on Xvfb; phone proof ran on the Android 35 emulator with the local scripted model server. No live external model or provider calls were made.
- The phone proof shows the account question, remembered answer and Options account list; it does not show a successful live Gmail read because that requires Corbin's Google sign-in on the device. Abliterated, sync newest-wins, removed-stays-removed, schema migration and the 8-account cap are proven by unit tests (phone and desktop), not by extra proof screenshots.
- Status: anything needed from Corbin: nothing blocking. To confirm live behavior, sign in to a second Google/GitHub account on his own phone/desktop and run one task against each account.
