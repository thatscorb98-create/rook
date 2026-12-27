# Piece 54 proof: follow-up and draft performance

Date: 2026-12-27
Versions: phone **1.46.0** (versionCode **71**), desktop **0.30.0**
Backup branch: `backup-before-p54-draft-performance` at `005846e5939974b9481e58c19caa6d2156ef11d7`

## What was built

- **Performance engine, same rules on both apps:** `desktop/src/lib/lrw-performance.js` and `app/src/main/java/com/corbin/pocketagent/LrwPerformance.kt`. All numbers come from `workspace.events`; nothing is stored as a counter or invented.
  - Sends are `email_sent`, `message_sent` and `follow_up_sent` events whose ref is `draft:<draftId>:send`.
  - The draft step comes from the draft record: `invoiceFollowUp` is `Invoice reminder`, `followUp` with `followUpIndex` 2 is `Step 2` and otherwise `Step 1`; an initial draft is `First send`.
  - Replies (`reply_received`), `deal_won` and `invoice_paid` attribute to the latest send for the same lead at or before that event. Events with no earlier send stay in totals and show as `Not linked to a send`; they never land on a draft or step.
  - Each wording root is grouped by `fromWording`; copies share the root's numbers and show `Drafts using this wording: N`.
  - Rates: reply rate = replies ÷ sends, close rate = deals won ÷ replies (dash when no replies), dollars per send = dollars paid ÷ sends. Labels use exact integer ratios, not rounded percentages.
- **Labels and stated thresholds:** fewer than 5 sends = `Not enough sends yet`; `Best so far` = reply rate 20% or more **and** dollars per send $10.00 or more; `Weak — replace it` = reply rate under 10% **and** no dollars paid; everything else with enough sends = `Steady`. The threshold, formula and grouping lines are printed in the comparison card.
- **Draft cards:** each Outreach draft card gets a `Wording performance` block with `Label: ...`, all eight numbers, pinned/dropped state, draft count and buttons `Keep this wording` / `Drop this wording`. Placed in Workshop → Outreach drafts, directly after the comparison card.
- **Step comparison card:** `Follow-up step comparison` sits immediately before Outreach drafts. It shows `Which step brings replies: ...`, `Which step brings money: ...`, rows for First send, Step 1 and Step 2 (plus `Invoice reminder` only when it has activity), the all-wording total, unlinked line when needed, thresholds and rate formulas.
- **Keep / drop:** `Keep this wording` pins the root wording (`kept`, `keptAt`, clears dropped). New first-outreach drafts for a lead with no prior draft use the newest kept, non-dropped wording, with the old lead name replaced by the new lead name in subject and text, and store `fromWording`. `Drop this wording` sets `dropped`, clears kept, and removes it from selection. Neither deletes drafts or events, so all numbers stay. Draft normalization gained `kept/keptAt/dropped/droppedAt/fromWording` on desktop; phone stores raw JSON.
- **Phone wording/order:** phone section title changed from `Drafts written` to `Outreach drafts` to match desktop; phone has the same comparison title, labels, stat lines, button words and order.
- **Abliterated:** desktop IPC handlers refuse before reading or writing; phone keeps the whole Workshop screen off before loading the workspace. No new storage key or external API was added.

## Tests

Desktop full suite (`cd desktop && npm test`):

- **289 tests, 286 pass, 3 skipped, 0 fail.**
- Focused `node --test test/draft-performance.test.js`: **7/7 pass**.
  - Known set of 15 sends, 3 replies (2 interested), 3 deals and $798.00 paid gives exact draft/step/copy numbers, `Best so far`, `Weak — replace it`, `Not enough sends yet` and top lines `First send (2 replies)` / `Step 1 ($449.00)`.
  - Threshold tests at exact, one-cent and one-send boundaries: 4 sends too few, 5 sends enough; 20% reply and $10.00 per send exact/just below/just above; 9.1% / 10% / 11.1%; under 10% with money paid is `Steady`.
  - `Not enough sends yet` at 4 real send events, label changes at the 5th.
  - Keep/drop via real `lrw_save_draft`: kept wording adapts to new lead and records `fromWording`; dropped wording is not picked; history draft/event counts unchanged and every draft's performance fields identical before and after drop.
  - Newest kept wording wins; dropping it falls back to another kept wording.
  - Dashboard metrics from `LrwMetrics.computeLrwMetrics` agree with performance totals on sent, replies, interested, deals and dollars paid.
  - Replies before any send stay in totals and show as unlinked.

Phone full suite (`gradle testDebugUnitTest --no-daemon --console=plain`):

- **530 tests in 60 classes, 0 failures, 0 errors, 0 skipped.**
- Focused `Piece54Test`: **7/7 pass** with the same known-set numbers, threshold boundaries, 4/5-send cutoff, keep/drop new-lead behavior and history preservation, newest-kept fallback, unlinked outcomes and dashboard agreement (`LrwMetricsRules.compute`).

Electron GUI proof (`docs/proof-p54/gui-results.json`): **16 checks, 0 failed**, including live Keep/Drop through the real IPC, 20 performance cards, dashboard agreement (20 sends, 4 replies, 3 interested, 3 deals, $798.00) and no horizontal overflow at 1280x800 or 640x800.

## Screenshots

All captured from the real Electron window with a temporary proof-only workspace in `/tmp`; no sample data ships in the app. All were viewed personally.

- `steps-1280x800.png`, `steps-640x800.png` — Follow-up step comparison card above Outreach drafts.
- `best-1280x800.png`, `best-640x800.png` — first draft card with `Label: Best so far`, numbers, pinned state and both buttons.
- `weak-1280x800.png`, `weak-640x800.png` — Weak wording card with `Label: Weak — replace it`, zero replies/money, and its copy below.

What the screenshots showed: the comparison card is at the top of the visible workflow area right before `Outreach drafts (20)`; both top lines are immediately readable; rows wrap cleanly at 640px; the draft card shows label, two stat lines, state, draft count and both buttons on one row on desktop and cleanly below each other on narrow width; no clipping or horizontal overflow.

## Fixes made while testing

- Step rows originally reused `label` for both the step name and the performance label, so `p.other.label` overwrote `Invoice reminder`. Split display name into `name`; UI and top-step text now use `name`, cards keep `label` for the performance label.
- Kotlin compile error on nullable `cur` in `draftRootId`; gave it an explicit non-null `JSONObject` type.
- Phone test compared JSON numeric types (`Integer` vs `Long`) after store round-trip; compared via `optInt`/`optLong`.
- Proof seed timestamps originally put the last seeded send/reply a few seconds in the future, so the dashboard 7-day window dropped the last send and reply. Moved the proof event base back 60 seconds; dashboard now agrees exactly.
- Proof seed copy drafts now show adapted lead names (`Hi Gamma2`, `Hello Beta2`) rather than the root lead name.
- No layout fix was needed after viewing the screenshots.

## Still unverified

- Phone UI was compiled and unit-tested, not run on an emulator or device; phone screenshots were not taken.
- No live AgentMail/SMTP send was performed; keep/drop and draft reuse were verified through real engine and `lrw_save_draft` calls against local stores.
- Keep/drop does not pin a follow-up template for new leads; it applies to first-outreach wording selection. Follow-up drafts still show their own performance card and keep/drop state.
