# Piece 51 — Approved outreach and follow-up loop

Date: 2026-12-27
Backup branch: `backup-before-p51-outreach-loop` at `3ec8d4fc2625eaa71cfe266b4f2d759c7d8bd4cd`
Versions: phone **1.43.0** (versionCode **68**), desktop **0.27.0**

## What changed

- **Send approved drafts:** new tools `lrw_send_draft` and `lrw_send_follow_up` on phone and desktop. Email drafts send through Rook's existing email path only after approval. A channel with no wired send route returns plain words (`No message route is wired for the <type> channel yet. Nothing was sent. The draft stays waiting.`), leaves the draft pending and writes no sent event. A failed send leaves the draft pending with `lastError` and writes no sent event.
- **Follow-up loop:** shared rules in Kotlin `LrwOutreach.kt` and JS `desktop/src/lib/lrw-outreach.js` use the same states (`active`/`paused`/`stopped`), gaps (3 days after the first send, then 7 days after that, then stop), maximum 2 follow-ups, deterministic event refs and the same card words. Lead cards show state, last send, next follow-up time, follow-ups sent count, reply sort and auto-send line. One tap sends a due follow-up, pauses/resumes or stops. `Follow-up auto-send` is a per-bot setting, off by default; the lead card says `Off. Each follow-up waits for your approval.` or `On. Due follow-ups send without a new approval.`
- **Reply sorter:** `reply_received` accepts `interested`, `not_now`, `no` and `unclear`, stores the sorter on the lead, stops the loop on `interested`/`no`, keeps the loop and flags a person on `unclear`.
- **Events/dashboard:** added `follow_up_scheduled` and `follow_up_stopped` event kinds; existing `draft_written`, `message_sent`, `email_sent`, `reply_received` and `follow_up_sent` use the same `lrw-workspace` event log, so Piece 50's dashboard picks them up with no extra wiring. `follow_up_sent` counts in dashboard messages/emails sent. Deterministic refs prevent a double row on retry or repeated send of the same draft. Abliterated refuses and writes nothing.
- **Phone:** `LrwTools.kt`, `LrwMetrics.kt`, `LrwActivity.kt`, `LrwRunEngine.kt`, `LrwBackground.kt`, `MemoryDb.kt` (v20 column `follow_up_auto_send`), `Bots.kt`, `BotTemplates.kt`, `Sync.kt`, `OptionsActivity.kt`, `Tools.kt`, `ReleaseNotes.kt`.
- **Desktop:** `lrw-tools.js`, `lrw.js`, `lrw-outreach.js`, `main.js`, `preload.js`, `renderer/app.js`, `renderer/styles.css`, `memory.js`, `nav.js`, `sync.js`, `bot-templates.js`, `whats-new.js`.
- **Versions/docs:** `app/build.gradle.kts`, `desktop/package.json`, `CHANGELOG.md`, release notes and What's new updated.

## Tests run on final tree

| Check | Command | Result |
|---|---|---|
| Desktop full suite | `cd desktop && npm test` | **267 tests, 264 pass, 3 skipped, 0 fail** |
| Phone full unit suite | `gradle testDebugUnitTest --no-daemon --console=plain` | **508 tests in 57 classes, 0 fail, 0 errors, 0 skipped** |
| Piece 51 focused desktop | `node --test test/outreach-loop.test.js` | **8 tests, 8 pass, 0 fail** |
| Piece 51 focused phone | `Piece51Test` (inside full suite) | **8 tests, 8 pass, 0 fail** |
| Electron proof driver | `node docs/proof-p51/probe.js` | **15 checks, 0 failed** |

The 8 desktop and 8 phone Piece 51 tests prove: approval leads to exactly one send event; a failed send leaves the draft waiting and writes no sent event; a channel with no route says so and writes no sent event; schedule gaps, max two and stop rules are right; replies stop the right loops; `unclear` keeps the loop and flags a person; auto-send is off by default; repeated sends and retries do not double count; Abliterated refuses; dashboard picks up the new events.

## Electron screenshots and what I saw

All captured from the real Electron window on the temporary proof copy `/tmp/p51_gui_app` with a proof-only workspace in `/tmp/p51_config` (no sample data ships in the app). All six were opened and viewed.

- `followup-leads-1280x800.png`, `followup-leads-640x800.png` — Workshop → Leads found, scrolled to Alpha Barbershop. Card shows Follow-up loop, Active, Last send, Next follow-up with `(due now)`, `Follow-ups sent: 0 of 2`, `Reply sort: Not sorted yet`, `Auto-send follow-ups: Off. Each follow-up waits for your approval.`, and buttons `Send follow-up now`, `Pause follow-ups`, `Stop follow-ups`. At 640 wide the buttons wrap cleanly and cards keep their margins.
- `followup-paused-stopped-1280x800.png`, `followup-paused-stopped-640x800.png` — Gamma Auto Repair shows `Paused`, `Next follow-up: Paused` with `Resume follow-ups` and `Stop follow-ups`; Delta Bakery shows `Stopped — reply was interested`, `Next follow-up: Not scheduled`, `Reply sort: interested` and no follow-up buttons.
- `outreach-drafts-1280x800.png`, `outreach-drafts-640x800.png` — Workshop → Outreach drafts. Sent card shows `Status: sent` and `Sent after approval.`; pending email card shows `Status: pending`, `Approve & send`, and `Shows the approval card first. Nothing is sent without your yes.`; the phone-only draft shows `To: (no public email yet)` in the viewport at 1280 and remains readable at 640.

Fixes from proof: the first capture scrolled to the follow-up block and clipped the Alpha Barbershop card heading; I changed the probe to scroll to the lead card heading and re-captured both widths. The probe also initially expected 5 loop blocks, but every lead card (including the unsent lead) correctly shows one loop block, so the check was corrected to 6. No horizontal overflow on cards, action rows, draft text or buttons at either width. Earlier compile fix: `OptionsActivity` used `textColor` on a TextView; changed to `setTextColor`.

## Still unverified

- The phone UI was not run on an Android device or emulator for screenshots; phone behavior is covered by the passing Kotlin unit suite and compile.
- No live SMTP/AgentMail email was sent and no live inbound reply was received during this proof. The approval→send→event path and failed-send path were exercised with the existing test doubles, and desktop no-route send was exercised live in Electron.
- Desktop's auto follow-up timer was not observed firing after a real 60-second tick with auto-send on; the shared rules and auto-send gating are covered by unit tests.
- The live Approval Inbox card click for an LRW approval was not clicked through in Electron; replay is covered by tool-name unit tests.
- Non-email channels other than email are still not wired to send routes; this is intentional and reported in plain words.
- No APK, Windows installer, commit or push was made.
