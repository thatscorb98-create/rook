# Piece 81 proof report: draft cards you can read and send

Backup branch: `backup-before-p81-drafts` at `6187cd4b382df3f11e1c5d8ef9949d92ed3c5128`.

Production and proof commits on `main`:
- `a4b226b7deb1daf168d133896957c42d460cee6e` - Piece 81 phone and desktop code, tests, workflows.
- `ae9c51e7f91843a91f5ab50b8749f862d461faac` - phone receipt line uses readable cream on the dark chat background (found in the first phone proof screenshots).
- `fe55051` - real Electron proof screenshots and result.
- `786901f` - temp fix workflow removed.
- `ccb768d` - final real emulator phone proof screenshots and result.
- `22713f1` - first phone proof screenshots; `a6a8ecc` - first temp workflow removed.

## What changed

Phone (1.77.0, versionCode 102):
- `DraftCards.kt` (new): card model and plain rules for email, Slack, calendar and secret cards; plain waiting lines, discard line, receipts, plain errors, masked secret hint; `DraftCardSender` for phone/Google Calendar, Gmail and Slack sends; proof-only local sender.
- `Tools.kt`: a model's direct `gmail_send`, `mail_send`, `gmail_draft`, `slack_send`, `slack_reply`, `slack_dm`, `calendar_create`, `gcal_create` call becomes a waiting draft card before approval and always-allow checks; `ask_secret` and secret-looking `ask` become a locked secret card. Nothing sends or asks for approval then. Other tools keep their existing always-allow behavior.
- `ChatAdapter.kt`, `item_draft_card.xml` (new): cream card with navy outline, kind, real target, subject when present, full body in a readable white box, Edit with Save and Cancel, Send, Discard; grey discarded card, plain receipt line, Retry on errors; masked password field and Save on secret cards; secret values are never shown. The existing small raw detail button remains the only raw place.
- `MainActivity.kt`: edit, send, discard, secret save, reload and restart wiring; serialized sending so one card cannot send twice; proof-only local draft-send route when `MOCK_BASE_URL` is set.
- `MemoryDb.kt`: DB version 34, `draft_cards` table, `oldVersion < 34` migration with no old fields removed. `Sync.kt`: new `drafts` kind, newest-wins, no secret values. `Session.kt`, `Agent.kt`, `RunQueue.kt`, `ReleaseNotes.kt`, `app/build.gradle.kts` updated for persistence, run wiring, notes and version.
- Tests: `Piece81Test.kt` (new, 10 tests). Existing version/schema/sync tests updated without deleting or weakening any test.

Desktop (0.61.0):
- `desktop/src/lib/drafts.js` (new): same card fields, plain lines and `DraftSendService`; real Gmail account send, Slack connection send, calendar send hook, Vault save.
- `desktop/src/lib/{tools.js,agent.js,memory.js,sync.js,prompt.js,whats-new.js}`: interception before approvals/always-allow, cards saved in chat memory with schema 16 and `draftCards`, `drafts` sync kind newest-wins, `ask_secret` support, notes.
- `desktop/src/main/{main.js,preload.js}`, `desktop/src/renderer/{app.js,styles.css}`: IPC for edit/send/discard/save-secret, cards in the message flow at 390x844 and 1280x800, buttons, receipts, retry, secret masking, proof-only local send server support.
- `desktop/package.json`, `desktop/package-lock.json`: 0.61.0.
- Tests: `desktop/test/piece81.test.js` (new, 11 tests) and fixture files under `desktop/test/fixtures/phone-store/`. Existing tests updated for the new version/schema/behavior; none deleted.

Proof and CI:
- `docs/proof-p81/run_proof.js`, `desktop-result.json`, `shots/*` (10 PNGs at 390x844 and 1280x800).
- `docs/proof-p81/phone/{mock_server.py,run_phone_proof.py,emulator_script.sh,check_shots.py}`, `phone-result.json`, `shots/*` (5 PNGs at 1080x2340).
- `.github/workflows/phone-proof-p81.yml`, `.github/workflows/desktop-proof-p81.yml`.
- `CHANGELOG.md`: Piece 81 entry.

## Migration result

- Phone DB 34 adds `draft_cards` in `oldVersion < 34`; desktop schema 16 adds `draftCards` with an empty list default. No old table, column or key is removed. Proven by unit tests and full suites.
- No real user phone database or Windows memory file was upgraded in this run; migration is proven by unit tests and version/schema assertions only.

## What passed

- Phone local full unit suite: **756 tests, 0 failures, 0 errors, 0 skipped**, 89 XML files. New `Piece81Test`: 10 tests, 0 failures. This full run was before the receipt color-only change; after that change, focused `Piece81Test` passed and Android CI run `52513793361` (commit `ae9c51e`) passed the full unit tests and release APK build.
- Desktop local `npm test`: **536 tests, 533 passed, 0 failed, 3 skipped** (exit 0). Focused `desktop/test/piece81.test.js`: 11 passed, 0 failed.
- No TypeScript is used in this repo (no `tsconfig`, no `tsc` script); no `tsc` check applies.
- Desktop proof CI run `52511793272` (commit `a6a8ecc`, desktop code from `a4b226b7`): success. 10 real Electron shots at 390x844 and 1280x800 in `docs/proof-p81/shots/`; `desktop-result.json`: `ok: true`, `layoutProblems: []`, one local send with the edited body, receipt `sent to michael@mareinandbradley.com at 11:34 AM`. The proof showed email card, edited body, receipt, Slack card and calendar card.
- Phone proof CI run `52513793490` (commit `ae9c51e`): success. Real release proof APK on Android API 35 (google_apis, x86_64, KVM), 1080x2340 density 440, 5 shots in `docs/proof-p81/phone/shots/`; `phone-result.json`: `ok: true`. Shots show email draft card, edited body, plain receipt `sent to michael@mareinandbradley.com at 11:53 AM`, Slack card `#general`, and calendar card `2026-12-30 09:00 to 2026-12-30 09:30`. Exactly one local send happened (the email Send tap); the Slack and calendar cards were still waiting and did not send. The first phone proof run `52511793170` also passed, but its receipt line was too dark; that was fixed in `ae9c51e` and re-proven in `52513793490`.
- Both build CI workflows on the final phone fix/desktop code are green: Android build run `52513793361` (commit `ae9c51e`) and Desktop build run `52511793013` (commit `a6a8ecc`, desktop code unchanged from `a4b226b7`).
- No live provider was called in either proof. Both used local scripted model servers and local draft-send servers with fake local keys only. No live email, Slack or calendar provider was contacted.

## Releases (real assets, sizes and sha256)

- Phone release: https://github.com/thatscorb98-create/rook/releases/tag/v1.77.0
  - `pocket-agent.apk`: https://github.com/thatscorb98-create/rook/releases/download/v1.77.0/pocket-agent.apk
  - size 6130125 bytes, sha256 `b9afab650921f83131c0b91c35ce19deb52524cc0f3b123fac7ad87aa624af28`.
  - Built by Android CI run `52513793361` from `ae9c51e` (includes the receipt contrast fix) and attached to the existing release. The release tag itself targets `a4b226b7`.
- Desktop release: https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.61.0
  - `Rook-0.61.0-win.zip`: https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.61.0/Rook-0.61.0-win.zip
    - size 122205351 bytes, sha256 `b0bbf0493c66dc3ef02a2f16831479b522df19eaaa74d07475d8291f90e8a921`.
  - `Rook-Setup-0.61.0.exe`: https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.61.0/Rook-Setup-0.61.0.exe
    - size 88262957 bytes, sha256 `56b4375fc407e53996c8afd2b4278dd14a1e97facdc3bf5bdd91b2020b85759c`.
  - Built by Desktop CI run `52511793013` from desktop code at `a4b226b7`.
- All three assets were downloaded again from the release URLs; sizes matched the release API and sha256 values are the values above.
- Release shell workaround: GitHub Actions `GITHUB_TOKEN` cannot create releases in this repo (`403 Resource not accessible by integration`, same as earlier pieces). The shells `v1.77.0` and `desktop-v0.61.0` were created through the connected GitHub account (`GITHUB_CREATE_A_RELEASE`) targeting `a4b226b7`; CI with `contents: write` then attached the assets to those existing releases. No secret is missing for the app itself.

## Confirmed on screen

- Phone real emulator shots (viewed): email card shows `Email draft`, `michael@mareinandbradley.com`, `Saturday plan`, the body and Edit/Send/Discard on a cream card with navy outline; edited body shows `See you Saturday.`; receipt shows the plain line `sent to michael@mareinandbradley.com at 11:53 AM` clearly; Slack card shows `Slack message`, `#general` and the body; calendar card shows `Calendar event`, time range, `Standup` and `Daily standup with the team`. No sideways scroll at 1080x2340.
- Desktop real Electron shots (viewed locally and from CI): email card, edited body, plain receipt `sent to michael@mareinandbradley.com at 11:34 AM`, Slack card and calendar card at 390x844 and 1280x800, with `layoutProblems: []`. In the local proof result and tests the exact email target/subject/body are present and no raw tool name appears on the card.

## Still only unit-tested, not shown by proof

- Locked secret card UI (masked field, Save, hint e.g. `ends in 4f2a`), no value in chat/history/logs, and Vault storage.
- Discard greying the card and never sending; error plain words with Retry.
- Reload/restart persistence of waiting, sent, discarded and saved cards, including receipts after restart.
- Sync newest-wins for drafts and the rule that an unsent draft on one device never sends from the other.
- Phone DB 34 and desktop schema 16 migration with existing data kept.
- Always-allow approvals staying intact for other tools and never auto-confirming a draft card.
- Model direct-send interception on phone and desktop (phone/desktop unit tests cover email, Slack and calendar tool names).
- Desktop calendar send success path exists only through the injected send hook / local proof server in tests; the desktop proof did not tap Send on the calendar card.

## Unverified and limits

- Desktop production has no calendar writer in this build. A calendar card on desktop can be read, edited and discarded, and Send shows the plain error `Calendar events can only be added on the phone in this build.` with Retry; it does not add an event to a calendar. Phone Send does use the real phone and Google Calendar paths. This limit is stated in the changelog and desktop code.
- No physical Android phone or Windows desktop was used. Phone proof ran on an Android 35 emulator; desktop proof ran Electron on Xvfb. No live email, Slack, calendar, model or provider call was made; real account sending on either platform is not verified here.
- No real user database on Corbin's devices was touched or upgraded.

## Anything needed from Corbin

Nothing blocking. To confirm live behavior, use real connected Gmail/Slack/calendar accounts on his own phone and desktop and check Send, receipts, secret saving and restart. If desktop Send for calendar events should really add events, it needs a desktop calendar connection/writer in a later piece; the card already waits and shows a plain line on this build.
