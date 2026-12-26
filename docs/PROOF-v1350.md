# Piece 35 live proof: Vault and browser fill (phone 1.34.0, versionCode 53)

Date: 2026-12-26. Emulator `emulator-5554`, logical 390x844, API 35, release APK from GitHub Actions. Backup branch `backup-before-p35-vault` created first at `59a18bfaa3b9bb67a34b173d647ef92820b88fd0`. Desktop was left untouched this piece.

## Build and CI

- Code commit: `5d58c4d2` (Piece 35: Vault (gap 8)).
- Credential-prompt manifest fix: `bb3a0d43` (Vault: add USE_BIOMETRIC permission for the credential prompt).
- Build marker commit: `4a160ac8` (Trigger piece 35 build with Vault credential prompt fix).
- Final successful Android build: run `51997550523` (success). Earlier run `51995046616` failed at the unit-test step; the same full suite passed locally and in debug workflow run `51995964816`, and retry run `51996708834` passed. After that retry, the live prompt failed immediately because the manifest lacked `USE_BIOMETRIC`; `bb3a0d43` fixed it, and run `51997550523` built the final APK.
- Final APK: `pocket-agent.apk`, 5,231,817 bytes, SHA-256 `643d66f742f009780348749373aeaf7757c43a3f07114ba4cdd156a20f49dbc7`.
- Local checks: focused `Piece35Test` (12 tests) passed; full `testDebugUnitTest` passed (`BUILD SUCCESSFUL`).
- Desktop CI: none; desktop files were not changed. No live desktop Vault exists.

## Live steps at 390x844

A screen-lock PIN was set on the emulator with `locksettings set-pin` (test value not recorded here). The test login password used below is also not recorded here.

1. Installed the release APK over the existing app; app data stayed. Opened the side menu and saw the **Vault** row (`02_menu_vault.png`).
2. Tapped Vault. The locked screen showed one plain card, one **Unlock** button and no item titles (`03_vault_locked.png`).
3. Tapped **Unlock**. The real system BiometricPrompt window appeared (UI dump: `Unlock Vault` / `Use your phone screen lock`, saved in `unlock_prompt_ui.txt`) and accepted the phone PIN as device credential. The prompt window is FLAG_SECURE, so its screenshot is black (`04_unlock_prompt.png`, `11_unlock_prompt_secure.png`); the UI dump is the prompt evidence. The unlocked empty Vault then showed search, Add login and Lock vault (`05_vault_unlocked_empty.png`).
4. Tapped **Add login** and filled site, web address, username, password (masked in the UI dump as bullets) and note (`06_add_form.png`). Saved login card appeared with username and no password (`07_login_saved.png`).
5. Tapped **Copy password**. Status showed `Password copied. It clears from the clipboard in 30 seconds.` (`08_password_copied.png`). After waiting 31 s the status changed to `Clipboard cleared.` (`09_clipboard_cleared.png`). Note: `adb shell dumpsys clipboard` could not read the clipboard on API 35, so the clear is proven by the app's status line fired by the same 30 s timer that calls the clipboard clear.
6. Tapped **Lock vault**. The locked screen again showed only one Unlock button and no titles, even with a saved login stored (`10_locked_with_login.png`). Tapped Unlock, entered the phone PIN in the real prompt, and the saved login list returned (`12_unlocked_again.png`). The Vault also asked for the phone credential when Fill from vault was tapped while locked (`fill_unlock_prompt_ui.txt`).
7. Added a second saved login for `https://www.saucedemo.com/` (username `standard_user`, test password, note) (`14_add_saucedemo_form.png`, `15_two_logins_saved.png`). A local cleartext test page was tried first and the Rook browser correctly blocked it with `net::ERR_CLEARTEXT_NOT_PERMITTED`; the live fill used the public HTTPS SauceDemo login page instead.
8. Asked Rook in chat to open `https://www.saucedemo.com/`. The in-chat browser card loaded Swag Labs and showed the small **Fill from vault** bar with `Saved login for SauceDemo` (`16_fill_bar.png`).
9. Tapped **Fill from vault**. Because the Vault was locked, the credential prompt appeared; after the phone PIN, the page filled. The card showed `standard_user` and masked password bullets in the two fields (`17_filled_fields.png`, `18_filled_both.png`), and the step list showed only `Filled saved login for SauceDemo` with no password.
10. Expanded the browser full screen and tapped **Fill from vault** again. The full-screen sheet showed `Filled saved login for SauceDemo.`, the filled username `standard_user` and the password as 13 bullets in one screenshot (`20_sheet_filled.png`). Two identical step rows exist in chat because fill was exercised twice (card and sheet).

## Encrypted at rest and logs

Pulled with `adb root` from `/data/data/com.corbin.pocketagent/databases/fixer_memory.db` (122,880 bytes). Full output in `db_log_proof.txt` and `db_vault_row.txt`.

- `vault_items` schema has `password_enc TEXT NOT NULL`; rows show only 56-character ciphertext prefixes (for example `ho4lAFbHZS/YJw3SKVw4hDDl...` and `NjAuUG5Y+XzHHTSU38ZlkOuE...`). No password column plaintext is stored.
- `grep -a -c '<test-password>' fixer_memory.db` = **0**.
- `grep -r '<test-password>' shared_prefs` = **0 matching files**.
- `adb logcat -d | grep -c '<test-password>'` = **0**.
- `adb logcat -d | grep -c 'Rook vault password'` = **0**.
- The UI dump of the add form showed the password only as bullets.

## Abliterated

Switched to Abliterated. Side menu showed `Vault: off` (`21_abliterated_menu_vault_off.png`). Opening it showed only `Vault: off` and the off line; no search, no list, no Add login (`22_abliterated_vault_off.png`). The DB SHA-256 and the two `vault_items` rows were unchanged after opening Vault in Abliterated. Switched back to Normal afterwards.

## What is not verified live

- Desktop Vault: not built, left untouched on purpose because there is no Electron runtime here to verify `safeStorage` or the app lock safely.
- Legacy `BrowserActivity` link browser: no fill bar added; fill is in the in-chat browser card and full-screen sheet, which the live proof exercised.
- No-match searchable picker, cancel-stays-locked, 2-minute idle auto-lock, background auto-lock and Settings `Lock vault when app closes` toggle: covered by unit tests and code; not each exercised live. Background lock did lock the Vault once during the session between leaving and returning.
- Abliterated fill-bar suppression during a browser page: code path returns before detection/fill and is unit-tested for `Vault: off`; not separately captured live with a page open.
- BiometricPrompt screenshots are black because the system prompt window is secure; prompt presence is proven by the live UI dump text.
- Clipboard clearing was not readable through `adb shell dumpsys clipboard` on API 35; proof is the live 30 s `Clipboard cleared.` status.

## Files changed

- Phone: `app/src/main/java/com/corbin/pocketagent/Vault.kt` (new), `VaultActivity.kt` (new), `MemoryDb.kt`, `Session.kt`, `BrowserCard.kt`, `ChatAdapter.kt`, `MainActivity.kt`, `RookApp.kt`, `SettingsActivity.kt`, `app/src/main/AndroidManifest.xml`, `app/src/main/res/layout/activity_settings.xml`, `app/src/main/res/layout/item_browser_card.xml`, `app/build.gradle.kts`, `app/src/test/java/com/corbin/pocketagent/Piece35Test.kt` (new).
- Docs: `CHANGELOG.md`, `README.md`, `PROGRESS.md`, `docs/GROK-PARITY.md`, `docs/PROOF-v1350.md`, `docs/proof-p35/` (screenshots and DB/log text proof).
- Desktop: none.
