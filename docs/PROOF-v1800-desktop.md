# Piece 42 desktop proof: Vault, Models, Rules and sync parity (desktop-v0.18.0)

Date: 2026-12-27. Desktop 0.18.0. Phone stays at 1.40.0 (versionCode 59): no shared phone file needed a change, so no phone bump was made.

## Release and commits

- Backup branch `backup-before-p42-desktop-parity` created first at `ad764b77ab655a5157b43534c86e017f8b5cfc69` (main after v1.40.0).
- Desktop code commit `0de0e0a7f959dec74edc33098dd5e2d12ac6543f`; CI fix commit `7c00deed8c21d9e97b3b773dd511a598063b55fa` (hold the 45 s budget timer open until the call settles).
- Release tag `desktop-v0.18.0` points at `7c00deed8c21d9e97b3b773dd511a598063b55fa` (verified with `git ls-remote`; not a stale tag).
- Desktop workflow run `52043622076`: **success** (unit tests + real model smoke, live image proof, Windows NSIS installer + portable zip, release guard, upload artifacts and attach to release).
- First run `52043149139` failed only on Windows Node 20 with `Promise resolution is still pending but the event loop has already resolved` in `models-center.test.js` because `callWithBudget` unref'd its timeout timer. Fix: do not unref the 45 s budget timeout; clear it on settle. Windows run after the fix passed all steps.

## Artifacts

Release: <https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.18.0>

| Asset | Bytes | sha256 |
| --- | ---: | --- |
| `Rook-Setup-0.18.0.exe` | 87,990,349 | `9d30513a45f84a1a1b8746cd3c12dcb76fff4d1602c2cb1971db49d6d8273757` |
| `Rook-0.18.0-win.zip` | 121,859,198 | `410b204738cb22f041aef1559ef91526cfc80a971e5ae72f58fc00e50f53da06` |

`package.json`, `package-lock.json`, `latest.yml`, both artifact names and the installer ProductVersion were checked by the workflow release guard step (success) against `0.18.0` and tag `desktop-v0.18.0`.

## What changed per screen

### Vault (Normal only)
- New Vault tab (`desktop/src/lib/vault.js`, `main.js`, `preload.js`, `renderer/app.js`, `index.html`, `styles.css`).
- Encrypted with Electron `safeStorage` in `appDataDir()/vault.json` (`passwordEnc` per row). Passwords never appear in the list, IPC result, logs or sync.
- Add, edit (blank password keeps old one), delete with confirm, search across site/url/username/note, Copy username and Copy password with a 30 second clipboard clear (clears only if the clipboard still holds that value), Lock and Unlock.
- Auto-lock when the window is hidden or closed, and after 2 minutes idle (checked every 5 s and on read/unlock). Clipboard is also cleared on lock/hide/quit and when switching to Abliterated.
- If `safeStorage` reports encryption unavailable: nothing is stored and one plain line is shown: `Vault encryption is unavailable on this machine. Nothing was stored.`
- Abliterated shows `Vault: off` and reads/writes nothing.

### Models
- New Models tab (`desktop/src/lib/models-center.js`, `main.js`, `preload.js`, renderer/styles).
- Same provider list as phone: Gemini, NVIDIA, Kitani (built-ins), then enabled custom providers. Status labels: Not checked, Working, Busy, Out of quota (5 minute cooldown after 2 failures, daily failure count, average latency, last answer).
- Test models button runs each endpoint with the shared 45 second budget and records health + a recent entry. Last calls shows the newest 20 calls, plain fields only (time, provider, purpose, ms, outcome), including `action retry: no tool call` from the agent loop.
- Add provider for one OpenAI-compatible provider: name, https base URL, model, API key. Validation messages match the phone (`Base URL must start with https://.`, etc.). Key encrypted with `safeStorage` in `memory.json.providers[].keyEnc`, masked as `••••` + last 4 in the list, replaceable (blank edit keeps old key), deletable with confirm, on/off toggle. If encryption is unavailable nothing is stored and the same plain line is shown.
- Same fallback order (`Gemini -> NVIDIA -> Kitani` then custom in id order) and the same 45 second per-call budget (timeout errors are not retried on the same model). Custom endpoint id `custom:<id>`, `supportsImages = false`.
- Abliterated shows `Models: off` and writes nothing.

### Rules (Auto Review)
- New Rules tab (`desktop/src/lib/auto-review.js`, `main.js`, `preload.js`, renderer/styles).
- Reads/writes the same rules shape as the phone in `memory.json.rules`: `name, enabled, actionType, match, outcome, createdAt, updatedAt`.
- Same wording and behaviour: exact match only, deny wins over approve, payment/delete/public page publish are deny-only, duplicate names rejected, enable/disable, edit, delete with confirm.
- Same plain run log in `appDataDir()/rules-log.json`, newest first, max 50, each line `MM-dd HH:mm` (renderer formats as `YYYY-MM-DD HH:mm`) `· rule · action · outcome`.
- Wired into real approval path: `askApproval` checks Auto Review before opening a card and logs the decision; public page share checks an enabled public-page deny rule before publishing. Abliterated shows `Rules: off` and never auto-approves.

### Sync
- `SyncRules.KINDS` now includes `rules` and `providers`.
- `DesktopMirror` exports/applies `rules` (restricted approve is forced to deny on both export and apply; local ids/tombstones use the shared ids map) and `providers` (metadata only: name, baseUrl, model, enabled, timestamps; `keyEnc` is never exported and the local key is kept when remote metadata updates).
- Phone fixture extended with canonical `rules` and `providers` files and counts (no key present); all existing fixture checks still pass.

### Look and layout
- All new screens use the existing palette variables: Normal dark black-blue (`--accent-top #2E9BFF`), Abliterated dark red (`--accent-top #C23038`), no pink.
- View tabs now wrap; new screens stack cards and wrap action buttons. Real Electron checks at 1280x800 and 640x800 showed no document horizontal overflow, no card overlap, and all tabs/buttons inside the viewport.

## Tests

- Desktop `node --test` (local Linux, Node 24.22.1): **204 tests, 201 pass, 3 skipped (real-model smoke), 0 fail**.
- Windows CI run `52043622076` step `Run unit tests and real model smoke test`: success.
- New test files: `desktop/test/vault.test.js` (7), `desktop/test/auto-review.test.js` (6), `desktop/test/models-center.test.js` (7); `desktop/test/sync.test.js` gained 3 rules/providers tests; `desktop/test/own-email.test.js` version expectation updated to 0.18.0.
- Covered: safeStorage unavailable stores nothing, password ciphertext only on disk, edit/delete/search, lock/idle/hide, clipboard 30 s clear; rules validation/deny-wins/restricted deny-only/run log max 50/sync round trip; provider validation/mask/replace/delete/toggle/chain order/health/cooldown/45 s budget timeout & abort/Test models; sync export excludes keys, remote restricted approve becomes deny, local key preserved, tombstones/ids; wiring checks for preload/IPC/renderer/version 0.18.0.

## Real Electron GUI run (Xvfb)

No Xvfb was installed and installing via apt was not permitted in this VM. I downloaded the free Ubuntu noble packages with non-root apt state into `/tmp/p42_sysroot` (Xvfb, GTK/GLib/NSS/etc., DejaVu/Liberation fonts), patched a local copy of Xvfb's xkbcomp path, and ran the **real Electron 32 app** from `desktop/` on `DISPLAY=127.0.0.1:99` with `--no-sandbox --disable-gpu --password-store=basic --remote-debugging-port=9222`, temp `XDG_CONFIG_HOME`, and dummy built-in provider keys so the Models list had its three providers.

What was actually seen and driven through the renderer (CDP):

- Window resized to **1280x800** and **640x800**; inner size matched both. Tabs, cards and buttons stayed in the viewport with no horizontal scroll (`scrollWidth == innerWidth`, scroll overflow 0) on Chat, Vault, Models and Rules at both sizes; Models cards did not overlap at 640.
- Normal mode class and accent `#2E9BFF`; Abliterated mode class and accent `#C23038` (screenshots below show the red palette).
- Vault: since this minimal VM has no keyring/DBus, Electron `safeStorage` reported unavailable. The Vault screen showed exactly one plain line, `Vault encryption is unavailable on this machine. Nothing was stored.`, with no input or saved rows.
- Models: showed `Gemini -> NVIDIA -> Kitani` with model names and `Not checked`, Test models button, the encryption-unavailable line, and Last calls. No provider was added in the GUI on this VM because safeStorage was unavailable; add/edit/delete/key-mask logic was exercised in Node tests.
- Rules: drove the real UI to add `Block newsletter` (Send email, `news.example.com`, Auto-deny), saw the phone wording (`Applies to: Send email`, `Matches: Domain: news.example.com`, `Does: Auto-deny`), restricted Payment form showed `Auto-deny only` with no outcome select, edited the rule name, toggled it off, and deleted it with the confirm handler; run log area showed `No automatic decisions yet.`
- Abliterated: Vault showed `Vault: off`, Models `Models: off`, Rules `Rules: off` with no inputs or buttons; screenshots captured.
- Screenshots saved in `docs/proof-p42/`: `chat-1280x800.png`, `vault-1280x800.png`, `vault-640x800.png`, `models-1280x800.png`, `models-640x800.png`, `rules-1280x800-empty.png`, `rules-1280x800-one.png`, `rules-640x800.png`, `rules-640x800-form.png`, `vault-1280x800-abliterated.png`, `models-1280x800-abliterated.png`, `rules-1280x800-abliterated.png`.

## Still unverified / not done

- **Vault add/edit/delete/copy and Models Add provider UI in the real Electron window** could not be exercised on this VM because Electron safeStorage was unavailable without a keyring/DBus. Those flows are covered by Node tests against the real modules and main-process wiring; the real-GUI encrypted flow on Windows was not seen here.
- **Clipboard clear timer in the live Electron window** was not observed (Node tests use a fake clipboard/timer); logic clears only the copied value after 30 s.
- **Auto Review decision from a live approval card** was not triggered in the GUI; the Node tests and real `askApproval`/`pagesShare` wiring cover it.
- **Windows installer was not executed** in this Linux VM. It was built on Windows CI, and the release guard verified the tag, package version 0.18.0 and installer ProductVersion; sha256/size are from the downloaded release assets.
- **Two-device sync with a real phone** was not run live; sync was proven with the phone fixture and deterministic fake remote tests, including keys staying local.
- **Real model calls in the desktop GUI** were not run from this Linux build (dummy built-in keys were used for the GUI snapshot); the CI unit/smoke step on Windows used the baked repo secrets and passed.
- Group chat and check-ins were intentionally left out of this piece.
