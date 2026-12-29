# Piece 80 proof report: per-bot model allowlist and provider restriction

Backup branch: `backup-before-p80-models` at `45e2c5b477d69f74850d4adf2c7e2af7df78483b`.
Production commit: `9a1578ca27e18d915f09bbea57f139c78073d655` (phone + desktop). Temporary apply workflow commits `797c713` and `09228b1` were removed in `e404c8f`. Proof commits: `0b508ee` (desktop shots), `f6570c2` (phone proof scroll fix), `7e55c76` (phone shots), then this report.

## What changed

Phone (1.76.0, versionCode 101):
- `ModelAllowlist.kt` (new): pure allowlist rules, provider restriction, plain blocked and stop lines, dropped-key notes, unattended result line, Abliterated precedence. `LastModelUsed.kt` (new): small storage for the chat header's last model label.
- `Agent.kt`, `RunQueue.kt`, `Jobs.kt`, `TriggerRunner.kt`, `TeamChatActivity.kt`, `Automation.kt`, `LrwRunEngine.kt`, `Routines.kt`, `Bots.kt`: resolve the bot's policy before any model call, use only allowed endpoints, put the plain blocked or stop line in chat and in recorded scheduled/trigger results, and let peer helpers keep their own allowlist.
- `OptionsActivity.kt`, `BotScreens.kt`, `app/src/main/res/layout/activity_main.xml`: Options bot screen now has Allowed models and Allowed providers checkboxes, Select all, None, Use global list, global fallback line and the plain no-models warning. Chat header shows the last step model.
- `MemoryDb.kt`: DB version 33; `oldVersion in 4 until 33` adds `allowed_models` and `allowed_providers` TEXT columns with default `''`; new bots table includes both columns. `Sync.kt`: exports/imports both fields newest-wins and drops unknown saved keys with a plain note.
- `ReleaseNotes.kt`, `app/build.gradle.kts`, `CHANGELOG.md`: 1.76.0 notes and version.
- Tests: `app/src/test/java/com/corbin/pocketagent/Piece80Test.kt` (new, 10 tests); existing version/schema assertions updated in `Piece62Test.kt`, `Piece66Test.kt`, `Piece67Test.kt`, `Piece69Test.kt`, `Piece71Test.kt`, `Piece72Test.kt`, `Piece76Test.kt`, `Piece77Test.kt`, `Piece78Test.kt`, `Piece79Test.kt` without removing tests.

Desktop (0.60.0):
- `desktop/src/lib/model-allowlist.js` (new): same encoding and plain lines as the phone: blank = global list, `"none"` = stop, CSV = only those keys; provider restriction, dropped-key note, Abliterated precedence, header line.
- `desktop/src/lib/{agent.js,memory.js,nav.js,sync.js,whats-new.js}`, `desktop/src/main/{main.js,preload.js}`, `desktop/src/renderer/app.js`: enforce before model calls, last-model header, Options controls, bot create/update, sync newest-wins, schema migration, 0.60.0 notes.
- `desktop/package.json`, `desktop/package-lock.json`: 0.60.0.
- Tests: `desktop/test/piece80.test.js` (new, 12 tests, all pass); existing version/schema assertions updated without removing tests.

Proof and CI:
- `docs/proof-p80/run_proof.js`, `desktop-result.json`, `shots/*`: real Electron proof at 390x844 and 1280x800 (8 shots).
- `docs/proof-p80/phone/run_phone_proof.py`, `check_shots.py`, `emulator_script.sh`, `phone-result.json`, `shots/*`: real release APK on Android 35 emulator at 1080x2340 density 440 (3 shots).
- `docs/proof-p80/mock_server.py`: local scripted model server with `/gemini` and `/nvidia` routes.
- `.github/workflows/phone-proof-p80.yml`, `.github/workflows/desktop-proof-p80.yml`: manual proof workflows.
- Proof-only seed changes: `ProofSeed.kt` (Writer has no allowed models; Three allows only `proof-alt`), `Settings.kt` mock endpoints add local `mock-model` and `Proof Alt / mock-model-2`, `MainActivity.kt` proof-only direct bot-settings route. Desktop proof sets Rook's chosen model to `gemini` and allowlist to `nvidia` against the local mock, because desktop main chat always runs Rook (id 1); bot chat is an existing-history view.

## Migration result

- Phone DB 33: `oldVersion in 4 until 33` adds `allowed_models` and `allowed_providers` with default `''`; existing bots therefore keep the global list. No old table, column or key is removed. Verified by the full phone suite and the Piece 80 tests (including unknown saved model drop and Abliterated precedence).
- Desktop schema 15: existing bots normalize to blank allowlists and keep all old fields. Verified by `desktop/test/piece80.test.js` (schema 15 migration and sync newest-wins tests passed) and the full desktop suite.
- No real user database on a physical phone or Windows PC was upgraded in this run; migration is proven by unit tests and version/schema assertions.

## What passed

- Phone local full unit suite: **746 tests, 0 failures, 0 errors, 0 skipped** (`app/build/test-results/testDebugUnitTest`, 88 XML files). New `Piece80Test`: 10 tests, 0 failures. Final CI Android build run `52496284092` (commit `9a1578c`): success, including full unit tests, release APK build and release attach.
- Desktop local `npm test`: **525 tests, 522 passed, 0 failed, 3 skipped** (exit 0). Focused `desktop/test/piece80.test.js`: 12 passed, 0 failed. Desktop CI build run `52496284085` (commit `9a1578c`): success, including tests, Windows installer/portable zip build and release attach.
- Desktop proof CI run `52496284177` (commit `9a1578c`): success. 8 real Electron shots at 390x844 and 1280x800 in `docs/proof-p80/shots/`; `desktop-result.json`: `ok: true`, `layoutProblems: []`.
  - `allowlist-global`: Options shows Allowed models and Allowed providers with checkboxes, Select all / None / Use global list, and the plain global fallback line.
  - `blocked-model-line`: chat shows `Rook is not allowed to use that model, so I used the NVIDIA one.` followed by the scripted reply; the mock server received the request through the NVIDIA route, not Gemini.
  - `bot-chat-last-model`: bot chat header shows `Last step: NVIDIA (qwen/qwen4-35b-a3b)`.
  - `allowlist-no-models`: Writer shows `This bot has no allowed models, so it will stop instead of calling a model.`
- Phone proof CI run `52498628822` (commit `f6570c2`, with phone app source at `9a1578c`): success. Real release proof APK on Android API 35 (google_apis, x86_64, KVM), 1080x2340 density 440, 3 shots in `docs/proof-p80/phone/shots/`; `phone-result.json`: `ok: true`.
  - `blocked-model-line`: chat with Three shows `Three is not allowed to use that model, so I used Proof Alt.` and the header shows `Last step: Proof Alt (mock-model-...)`; no live key was used.
  - `allowlist-global`: Scout's Options screen shows Allowed models, the global fallback line `No models picked for this bot, so it uses the global model list.`, checkboxes, Select all / None / Use global list, and Allowed providers below.
  - `allowlist-no-models`: Writer's Options screen shows `This bot has no allowed models, so it will stop instead of calling a model.`
  - The first phone proof run `52496284116` failed because the proof script scrolled the wrong way in Options and did not reach the allowlist; the script was fixed in `f6570c2` and the rerun passed. No app behavior change was needed for that fix.

## Releases (real assets, sizes and sha256)

- Phone `v1.76.0`, tag target `9a1578ca27e18d915f09bbea57f139c78073d655`; built by Android CI run `52496284092` and attached to the existing release:
  - `pocket-agent.apk`: size 6106629 bytes, sha256 `10fd57cb0a7f7029b0fac2c09fc8414942aee39c696aab90ae24f3ac573fb0c5`.
- Desktop `desktop-v0.60.0`, tag target `9a1578ca27e18d915f09bbea57f139c78073d655`; assets built by Desktop CI run `52496284085` and attached to the existing release:
  - `Rook-0.60.0-win.zip`: size 122194779 bytes, sha256 `3bd27d8878cd28c7378419a87491acd874b24e0c8d512c36ebc42263c9c3c480`.
  - `Rook-Setup-0.60.0.exe`: size 88255031 bytes, sha256 `812cffdbfda397e1b230984ff86f4327564686b4a280f6fc65a3959c42b5e456`.
- All three assets were downloaded again from the release URLs; sizes matched the release API and sha256 values are the values above.
- Release shell workaround: GitHub Actions `GITHUB_TOKEN` returned `403 Resource not accessible by integration` for release creation in this repo, as in earlier pieces. Release shells `v1.76.0` and `desktop-v0.60.0` were created through the connected GitHub account (`GITHUB_CREATE_A_RELEASE`) targeting `9a1578ca27e18d915f09bbea57f139c78073d655`; CI (with `contents: write`) then attached the assets to those existing releases. No secret is missing for the app itself.

## Still unverified

- No physical Android phone or Windows desktop was used. Desktop proof ran Electron on Xvfb; phone proof ran on the Android 35 emulator. No live external model or provider calls were made; both proofs used local scripted model servers and fake local keys.
- Abliterated precedence, sync newest-wins, unknown saved model drop, provider restriction, scheduled/trigger recorded results, peer helper allowlists and schema migration are proven by unit tests on phone and desktop, not by extra proof screenshots.
- Phone proof shows the blocked line and both Options allowlist states; it does not show a scheduled or trigger run on the emulator, nor a real provider-key call. Desktop proof used Rook's own allowlist because main chat runs Rook; per-bot behavior for other desktop bots is covered by unit tests and shared resolve logic.
- Status: anything needed from Corbin: nothing blocking. To confirm live behavior, use a real provider key and set one bot to a different allowed model or provider on his own phone/desktop, then check the header and the plain blocked line.
