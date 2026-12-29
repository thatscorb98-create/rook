# Piece 78 proof report: always-allow approvals

Backup branch: `backup-before-p78-always-allow` at `feefe3125`.
Production commit: `ff9cd17` (phone + desktop). Follow-up fixes: `0b93ebd` (phone chat worker shows approval cards) and proof commits.

## What changed

Phone (1.74.0, versionCode 99):
- `app/src/main/java/com/corbin/pocketagent/Approvals.kt`: narrow `AlwaysAllowRules` (same bot + tool + scope; never kinds list; parse/encode `"tool|Scope"`; card, chat and Options lines); `AlwaysAllowStore`; gate skip after Auto Review only when a matching rule exists, never in Abliterated.
- `ApprovalInbox.kt`: `web_action` treated as high risk on phone too.
- `MainActivity.kt`: `decideApproval(id, approve, always)` saves the narrow rule, syncs, appends the plain chat line; restored cards show the plain always line; Abliterated guard.
- `ChatAdapter.kt`, `app/src/main/res/layout/item_approval.xml`: third choice `Always allow this` and the plain line before tap.
- `OptionsActivity.kt`: Coworkers-style `Always allowed` card with one plain line per rule, `Remove` per rule, `Clear all`, empty line, and Abliterated off message.
- `MemoryDb.kt`: DB version 31, `bots.always_allow` migration, read/write/sync, add/remove/clear.
- `Bots.kt`, `Session.kt`, `Sync.kt`: `Bot.alwaysAllow`, UI line field, sync export/import and preservation when old records omit the field.
- `RunQueue.kt`: user `chat` runs in the durable worker no longer get the scheduled-job tool block, so chat approval cards show; scheduled, trigger and alarm runs keep the block.
- `ReleaseNotes.kt`, `app/build.gradle.kts`, `CHANGELOG.md`: 1.74.0 notes and version.
- Tests: `Piece78Test.kt` (new); version/schema assertions updated in `Piece62Test.kt`, `Piece66Test.kt`, `Piece67Test.kt`, `Piece69Test.kt`, `Piece71Test.kt`, `Piece72Test.kt`, `Piece76Test.kt`, `Piece77Test.kt`.

Desktop (0.58.0):
- `desktop/src/lib/always-allow.js` (new): mirrored narrow rules, never kinds, card/chat/Options lines, parse/encode, match/add/remove.
- `desktop/src/lib/approval-inbox.js`, `control.js`, `memory.js`, `nav.js`, `sync.js`: approval always fields and service method, `read_file`/`list_folder` details with tool and path, schema 13 `alwaysAllow`, sync preservation when missing.
- `desktop/src/main/main.js`, `preload.js`, `approval-preload.js`, `desktop/src/renderer/app.js`, `approval.html`, `approval.js`: Electron modal third choice, rule save + sync + chat notice, Options `Always allowed` card with Remove/Clear all, IPC.
- `desktop/src/lib/whats-new.js`, `desktop/package.json`, `desktop/package-lock.json`, `CHANGELOG.md`: 0.58.0.
- Tests: `desktop/test/always-allow.test.js` (new); version/schema tests updated in `bot-peer.test.js`, `chat-org.test.js`, `memory.test.js`, `models-center.test.js`, `own-email.test.js`, `piece62.test.js`, `piece68.test.js`, `piece72.test.js`.

Proof and CI:
- `docs/proof-p78/run_proof.js`: real Electron proof driver for the modal card, chat line, Options rule, Remove, and card back.
- `docs/proof-p78/mock_server.py`: scripted local model server with the calendar event path.
- `docs/proof-p78/phone/run_phone_proof.py`, `check_shots.py`, `emulator_script.sh`: real release APK workflow on the Android 35 emulator at 1080x2340.
- `.github/workflows/desktop-proof-p78.yml`, `.github/workflows/phone-proof-p78.yml`: manual proof workflows.
- `docs/proof-p78/desktop-result.json`, `docs/proof-p78/phone/phone-result.json`, `docs/proof-p78/shots/*`, `docs/proof-p78/phone/shots/*`, this report.

## What passed

- Desktop local `npm test`: 496 tests, 493 passed, 0 failed, 3 skipped (exit 0).
- Desktop proof CI run 52468888623: success. 10 real Electron shots at 390x844 and 1280x800 in `docs/proof-p78/shots/`; `desktop-result.json`: `ok: true`, `layoutProblems: []`.
  - Card line: `always allow Two to read files in Documents`; buttons include `Always allow this`.
  - Saved rule: `["read_file|Documents"]`.
  - Options shows `Two can read files in Documents`, `Remove`, `Clear all`; after Remove: `No always-allowed rules yet.`; the card comes back with the same plain line.
- Desktop build CI run 52468915749: unit tests, live smoke test, installer/portable build and release guard passed. Its release-attach step hit a GitHub token 403 for creating releases, so the assets built by that run were uploaded to the created `desktop-v0.58.0` release by workflow `upload-p78` (run 52471262198: success).
- Android full unit tests passed in final CI run 52472986692: success; release APK built with the final chat-worker fix and attached to `v1.74.0`.
- Android local focused `Piece62Test` + `Piece78Test` after the chat-worker fix: BUILD SUCCESSFUL.
- Phone proof CI run 52474735227: success. Real release proof APK on Android API 35 (google_apis, x86_64, KVM), 1080x2340 density 440, 5 shots in `docs/proof-p78/phone/shots/`; `phone-result.json`: `ok: true`.
  - `approval-card-always.png`: card shows `always allow Writer to create calendar events in Phone calendar`, with `Approve`, `Deny`, `Always allow this`.
  - `chat-always-line.png`: chat shows `Writer can create calendar events in Phone calendar without asking now. Change that in Options.` and the approved card.
  - `options-always-rule.png`: `Always allowed` card shows `Writer can create calendar events in Phone calendar`, `Remove`, `Clear all`.
  - `options-after-remove.png`: `No always-allowed rules yet.`
  - `approval-card-back.png`: the same prompt shows the approval card again with the plain always line.
  - Earlier phone failures were real: `calendar_create` was blocked in the durable chat worker as a scheduled job, and one screenshot pressed Back to the home screen. Both were fixed and re-run; the final shots above are from run 52474735227.

## Releases (real assets, sizes and sha256)

- Desktop `desktop-v0.58.0`, tag target `1a31656c4141ff62ffdeb8f9fe23455ca76236d9`:
  - `Rook-0.58.0-win.zip`: size 122178240 bytes, sha256 `dda490df3c0456c8c8b89be011f4c473ab36c4c32907c6b21a02f1836897d074`.
  - `Rook-Setup-0.58.0.exe`: size 88242718 bytes, sha256 `e1f77904cd0b2c2f8865bce3377dbb1d9ac5f1f176de7fa89e281ccf986f4307`.
- Phone `v1.74.0`, tag target `1a31656c4141ff62ffdeb8f9fe23455ca76236d9`; final APK rebuilt from commit `0b93ebd` by Android CI run 52472986692:
  - `pocket-agent.apk`: size 6062889 bytes, sha256 `c080c0a40e56c83540c73938ce9315cf87d6d973116cd43f07cd3d1bedd6a545`.
- All three assets were downloaded again from the release URLs and their sizes and sha256 values matched.

## Still unverified

- No physical Android phone or Windows desktop was used. Desktop proof ran Electron on Xvfb with local test data. Phone proof ran on the Android 35 emulator with the local scripted model server; no live external model or provider calls were made.
- The phone proof uses the `Writer` bot because `Two` is kept with a seeded live run from Piece 77 in the proof build. The rules and lines are the same shape as the `Two` example.
- Abliterated behavior, never-remember kinds (send/delete/pay/etc.), schema bump and restart survival are proven by unit tests, not by extra proof screenshots.
- The desktop release was built from `1a31656`; desktop code after that commit is unchanged. The phone release APK was rebuilt after the phone-only chat-worker fix (`0b93ebd`) but the `v1.74.0` tag still points at `1a31656`.
- GitHub Actions `GITHUB_TOKEN` returned `403 Resource not accessible by integration` when creating a new release in this repo, even with `contents: write`; release shells were created through the GitHub account and assets were uploaded from CI artifacts. No secret or credential is missing for the app itself.
