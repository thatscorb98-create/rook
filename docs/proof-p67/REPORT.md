# Piece 67 proof report — Vault, handoff and release

Date: 2026-12-28. Baseline `d4431bc`; backup branch `backup-before-p67-vault` created from `main` first.

## What changed

- **Desktop Vault (0.44.0, memory schema 6, `vault.json` rows with botId/kind/name/lastUsedAt):**
  - Full Vault screen rewrite in `desktop/src/renderer/app.js`: PIN setup and unlock, `Lock now`, per-bot selector, add login/key form, masked list (name, site, username, web address, note, last used, `Secret: •••••••• (hidden)`), confirm-before-copy inline card, encrypted export/import, plain JSON refusal, honest 1Password handoff card. The bot and type choices are buttons; Chromium in the proof Xvfb environment crashes the renderer when a `<select>` is laid out, so the Vault screens avoid `<select>`.
  - `desktop/src/lib/vault.js`: PBKDF2-HMAC-SHA256 PIN hash (120000 iterations, random salt), 5 wrong tries -> 60s lockout, `VaultLockMachine` (locked by default, lock now, app close lock, idle lock), per-bot store, 1Password credential encrypted at rest and API read only at use time, PBKDF2+AES-256-GCM portable export/import, plain JSON export refused, form fill and sign-in script, vault approval text.
  - `desktop/src/main/main.js`, `preload.js`, `approval.js`, `index.html`: Vault IPC, PIN hashing, encrypted export/import, 1Password credential, browser fill-and-sign-in, vault-use approval card with label `Saved login details (secret never shown)` and line `Vault use: saved login on a page`, sign-in save offer event.
  - `desktop/src/lib/tools.js`: `vault_use` resolves metadata first, checks permission and Approval inbox before decrypting/filling, logs `signing in to <site> as <user>`, handles missing entry with the Piece 66 sign-in handoff, blocks Abliterated. Added `vaultCanFillPage` so opening a login page does not force manual handoff when the bot has permission and a saved entry for the page; the model can then call `vault_use` and ask approval.
  - `bot-permissions.js` tool list includes `vault_get`/`vault_use`; `prompt.js` mentions `vault_use`; `memory.js` schema 6 adds `vault: []`.
- **Phone Vault (1.60.0, versionCode 85, DB user_version 24):**
  - `MemoryDb.kt`: `vault_items` adds `bot_id`, `kind`, `name`, `last_used_at`; migration for oldVersion 9..23; new `vault_meta` table; `touchVaultLastUsed`.
  - `Vault.kt` / `VaultPiece67.kt`: PIN hashing/lockout store, portable PBKDF2+AES-256-GCM export/import, 1Password credential and `op://` rules, per-bot store, submit-capable fill script, encrypted export, plain JSON refusal.
  - `VaultActivity.kt`: PIN setup/unlock/lockout/Lock now, bot choice, add login/key, masked list, confirm-copy dialog, export/import, 1Password card, sign-in offer prefill; Abliterated off.
  - `Tools.kt`: `vault_use` permission/approval/metadata-first flow, per-bot lookup, missing entry offers Piece 66 sign-in, real fill-and-sign-in; `vaultCanFillPage` keeps the manual handoff away only when a permitted saved entry matches the page. `BrowserCard.kt`/`MainActivity.kt`/`Agent.kt`/`BotPermissions.kt`/`StepRules.kt` updated for vault save offer, fill and wording.
- **Release notes:** `CHANGELOG.md` 1.60.0 section, `app/src/main/java/com/corbin/pocketagent/ReleaseNotes.kt`, `desktop/src/lib/whats-new.js`; versions in `app/build.gradle.kts`, `desktop/package.json`, `desktop/package-lock.json`.

## Unit tests

- Desktop: `cd desktop && npm test` -> **403 tests, 400 pass, 0 fail, 3 skipped** (piece 67 tests in `desktop/test/piece67.test.js`; vault tests and permissions/schema tests updated). Full output `/tmp/p67_desktop_tests.log`.
- Phone: `gradle testDebugUnitTest --offline` (after the last `Tools.kt` edit) -> **BUILD SUCCESSFUL**, 639 tests, 0 failures, 0 errors, 0 skipped (all 74 test classes). Piece 67 tests are in `app/src/test/java/com/corbin/pocketagent/Piece67Test.kt` (PIN rules/hash, lockout, portable export/import, plain refusal, 1Password rules, words/scripts, `vault_use` permission/approval/deny/missing/incognito, wiring and version). Existing `Piece62Test`/`Piece66Test` updated to version 24/85/1.60.0.

## Real Electron proof

Environment: Electron built from `desktop/` with `ROOK_SCRIPT_MODEL_BASE` pointing to the scripted local model (`docs/proof-p67/scripted-model.js`), local proof login page served from `docs/proof-p67/pages/` on `127.0.0.1:9397`, isolated app data, Xvfb `:99`, fonts from the Xvfb root with `FONTCONFIG_FILE=/tmp/p67_fonts.conf`. Proof-only patches on the copied app: scripted model endpoint, `safeStorage.setUsePlainTextEncryption(true)` because Linux Electron has no keyring here, a small content-size resize IPC so screenshots are exact sizes. Driver: `docs/proof-p67/drive_desktop.js`; raw result `/tmp/p67_desktop_result.json`. Shots are in `docs/proof-p67/shots/` (30 PNGs; every size 1280x800, 640x800 and 390x844; all three modes checked visually for readable text).

What the real app did:

- Vault started **locked, PIN not set**; setting a short PIN was refused with `Vault PIN needs at least 6 digits.`; setting the 6-digit proof PIN wrote `vault-pin.json` containing only salt/hash/iterations/failed/lockUntil (no PIN). A wrong PIN showed `Wrong PIN. Tap Unlock to try again.` and the correct PIN unlocked the Vault.
- Added `Namecheap login` (login, username `corbin@example.com`, web address `http://127.0.0.1:9397/namecheap-login.html`) and `Example API key` (key/token) by hand through the real form. Masked list showed both entries with `Secret: •••••••• (hidden)` and `Last used: never`; the DOM text and vault payload contained neither secret. No secret was rendered in any list or chat.
- Clicking `Copy secret` opened the inline confirm card; Cancel closed it without copying.
- Encrypted export wrote `vault-export.rookvault` (`rookVaultExport: 1`, PBKDF2+AES-GCM ciphertext); the file did not contain either secret. Plain JSON export showed `Plain JSON export is refused because it would write secrets in the open. Use an encrypted export with your PIN.` and wrote no file. Importing the encrypted file back with the PIN reported `Imported 2 saved entries.` and doubled the list to 4 entries.
- 1Password card showed `No 1Password credential is set. Nothing happens until you add one.` and did nothing else.
- Run task `sign in to namecheap with the saved login`: scripted model opened the local login page, read it, then called `vault_use`. Opening the page did **not** force the manual handoff because a permitted saved entry matched it. The real Approval window appeared with the title `Namecheap as corbin@example.com`, line **`Vault use: saved login on a page`**, label `Saved login details (secret never shown)`, and details listing site, address, entry, username, `Secret: saved password or token (never shown)` and what happens. Approve was clicked.
- The real local login page then had username `corbin@example.com`, the saved password matched the proof secret (checked in page JS and reported only as a boolean), the form submitted, and the page showed `Welcome back — Signed in as corbin@example.com` / `You are signed in to Namecheap.` The browser card said `signed in with the saved login`; the chat reply said it signed in as `corbin@example.com`.
- Run record screenshot (`Hub -> Bots -> Background runs -> Web steps`) shows: opened page, read page, `approved — Vault use: saved login on a page`, **`signing in to Namecheap as corbin@example.com`**. The run log, chat text, DOM, vault payload and result JSON contained neither secret/key. The saved entry's `lastUsedAt` became set; the other entry stayed never.
- Abliterated mode: Vault showed `Vault: off` and `Abliterated mode: saved logins are off here. Nothing is read, written or filled.`, with no PIN input, no entries, `off: true`, `locked: true`, `available: false`.
- Secret-leak scan: proof secret/key values were supplied at runtime via environment (`P67_PROOF_SECRET`, `P67_PROOF_KEY`) and are not in the repo, proof pages, driver, screenshots, result JSON, app data or encrypted export. Grep for both values under `docs/proof-p67`, `/tmp/p67_desktop_result.json` and `/tmp/p67_config/Rook` returned nothing.

## Screenshot index (`docs/proof-p67/shots/`)

For each of `1280x800`, `640x800`, `390x844`:

- `normal-vault-pin-setup-*` (locked, PIN setup)
- `normal-vault-locked-*` (PIN entry)
- `normal-vault-masked-*` (two masked entries, no secret)
- `normal-vault-copy-confirm-*` (confirm before copy)
- `normal-vault-export-*` (encrypted export, plain refusal, import)
- `normal-vault-onepassword-*` (honest no-credential card)
- `normal-vault-approval-*` (real approval window, vault-use line)
- `normal-vault-signed-in-*` (real local login page signed in)
- `normal-vault-actionlog-*` (run record / web steps, secret absent)
- `abliterated-vault-*` (Vault off)

## Unverified / limits

- Phone UI was compiled and unit-tested only; no emulator/device run was done in this pass, so phone Vault screens and phone browser fill are not visually verified here.
- 1Password's live API was not called (no 1Password credential available); the API read path is unit-tested with an injected fetch and the UI was verified only for the honest no-credential state.
- Desktop proof ran on Linux Xvfb with Electron's plaintext safeStorage fallback and scripted model; Windows Electron safeStorage/DPAPI and the packaged Setup/zip UI were not manually run here. CI build output is reported below.
- The Electron proof environment renders `<select>` by crashing Chromium, so the Vault screens use button choices; this is a workaround in the shipped UI, not just the proof.
- No live model was used; the scripted local provider drove deterministic tool calls while the browser, DOM, approval window and Vault operations were real.

## Release artifacts

Source commit on `main`: `b8ff44345d` (CI apply workflow), desktop build run 52281929127 success, Android build run 52281929450 success. All three assets were downloaded from the public GitHub releases and hashed locally.

| Release | Asset | Size | sha256 |
|---|---|---|---|
| phone `v1.60.0` (1.60.0, versionCode 85) | `pocket-agent.apk` | 5,757,053 bytes (5.49 MiB) | `9ce10631b4a3de1fb7ef8ce39c07069cdbe95cac43f2ec4cdee8d049ab7d7d9d` |
| desktop `desktop-v0.44.0` | `Rook-Setup-0.44.0.exe` | 88,149,115 bytes (84.07 MiB) | `f329f564f8e77ee2050afce2406ab913258545120bf54b0a9071e96c010fa236` |
| desktop `desktop-v0.44.0` | `Rook-0.44.0-win.zip` | 122,059,355 bytes (116.40 MiB) | `a88d380c13d9aeae9a2c96cd4797589a393494eca05f4a23df96eb64b1eddf0b` |

CI runs also ran the full desktop/phone test suites on the build runner; both build jobs finished green. The APK is signed with the project's normal CI signing flow; the installer and zip were produced by the existing `desktop.yml` release guard flow. The temp apply workflow was removed from `.github/workflows` before the build runs.
