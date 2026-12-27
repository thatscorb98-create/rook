# Piece 53 — Lead pipeline and next-step board

Date: 2026-12-27
Backup branch: `backup-before-p53-pipeline-board` at `005846e5939974b9481e58c19caa6d2156ef11d7` (created before this piece; Pieces 50–52 changes were still uncommitted on local `main`, so the branch points at the last commit)
Versions: phone **1.45.0** (versionCode **70**), desktop **0.29.0**

## What changed

- **Shared rules:** new Kotlin `LrwPipeline.kt` and JS `desktop/src/lib/lrw-pipeline.js` with the same stages, filters, next steps, sorting, override rules, log actions and messages. The phone and desktop use these directly.
- **Pipeline board:** replaces the short Piece 52 `Pipeline` list in Workshop, right after `Leads found` and before `Unpaid invoices`. One row per lead shows name, phone, address, stage, last event with its date, next step with its date or `Due now`, and the deal dollars when there is a deal. Rows sort by what is most due first (due now, then dated steps by earliest date, then nothing due), then oldest contact.
- **Stages:** `Found`, `Demo built`, `Outreach sent`, `Replied`, `Call booked`, `Visit booked`, `Deal won`, `Paid`, `Lost`, `Cold`. Stages move by themselves from real events: `demo_built` or a saved demo → Demo built; send events → Outreach sent; `reply_received` → Replied; `call_made` or `meeting_booked` → Call booked; `visit_made` → Visit booked; a won deal → Deal won; a paid Stripe invoice → Paid; `deal_lost` → Lost; a stopped lead with two follow-ups and no reply → Cold. A later send does not drag a replied lead backward.
- **Hand override:** each row has a stage picker (`Automatic` plus the stages except Paid). The override is stored on the lead as `stageOverride` / `stageOverrideAt`, shown as `set by you`, and survives normalize, reload and the existing `lrw-workspace` sync record. Paid is refused by hand with `Paid comes only from Stripe. Pick another stage.` so paid state still comes only from Stripe.
- **Next step:** worked out from real lead, demo, outreach and deal data. No demo → `Build a demo`; demo ready, nothing sent → `Send the demo`; sent with no reply → `Send follow-up` on the follow-up date (or `Due now`); interested reply → `Book a call`; other reply → `Follow up on reply`; booked stage → `Call booked` / `Visit booked` with the call or visit date; won deal with no link → `Create payment link`; unpaid link → `Chase unpaid invoice`; expired link → `Fix expired payment link`; paid → `Nothing due`; lost or cold → `No next step`. The step button jumps to the matching card in Workshop and highlights it (lead card, demo card, unpaid row or deal card).
- **One-tap logging:** each row has an optional short note field and `Log call`, `Log visit`, `Log reply`, `Log meeting`, `Log deal won`, `Log deal lost`. They write the real `call_made`, `visit_made`, `reply_received`, `meeting_booked`, `deal_won` and `deal_lost` events with the note. A repeated request ref, or a repeated deal won/lost log, writes no second event. `Log reply` does not invent a sorter; it logs `reply_received` with an empty sorter, so it counts as a reply but not as an interested reply. `Log deal won` creates the deal and its real dollar value; a paid deal cannot be logged lost.
- **Filters:** `All`, `Due now`, `Needs a demo`, `Waiting on reply`, `Unpaid`, `Lost`, each with a count. Empty rows show `No leads here yet.`
- **Events/notes:** events now keep an optional `note` field (JS normalize/addEvent and Kotlin `LrwEvents.normalize/add`), synced through the existing `lrw-workspace` record. Leads normalize keeps `stageOverride`, `stageOverrideAt`, `callAt`, `visitAt`.
- **Desktop:** `main.js` adds `lrwPipelineBoard`, `lrwPipelineLog`, `lrwPipelineStage`; `preload.js` adds the matching methods. `renderer/app.js` builds the board, filters, stage picker, note field, log buttons and jump targets; `styles.css` adds the board styling and jump highlight. Lead, unpaid, deal and demo cards now carry jump targets.
- **Phone:** `LrwActivity.kt` builds the same board, filters, rows, stage dialog, note field, log buttons and scroll-to-target jump. `LrwActivity.kt` also adds a `scrollRoot` reference and tags lead, board, unpaid, deal and demo views.
- **Versions/docs:** `app/build.gradle.kts`, `desktop/package.json`, `CHANGELOG.md`, `ReleaseNotes.kt`, `whats-new.js`, and the desktop version tests updated.

## Tests run on final tree

| Check | Command | Result |
|---|---|---|
| Desktop full suite | `cd desktop && npm test` | **282 tests, 279 pass, 3 skipped, 0 fail** |
| Phone full unit suite | `gradle testDebugUnitTest --no-daemon --console=plain` | **523 tests in 59 classes, 0 fail, 0 errors, 0 skipped** |
| Piece 53 focused desktop | `node --test test/pipeline-board.test.js` | **7 tests, 7 pass, 0 fail** |
| Piece 53 focused phone | `Piece53Test` (inside full suite) | **7 tests, 7 pass, 0 fail** |
| Electron proof driver | `node docs/proof-p53/probe.js` | **13 checks, 0 failed** |

The 7 desktop and 7 phone Piece 53 tests prove: stage moves from real events for every stage; a hand override wins, survives a disk reload and a real desktop `SyncService` round trip (and a phone workspace sync-record round trip), and Paid cannot be set by hand; next step is right for every stage including dates, `Due now`, targets and closed states; each one-tap log writes exactly one real event with its note and same-ref or fresh-ref retries do not double deals or losses, plus a paid deal cannot be logged lost; filters, counts, row fields and order match a known set of nine leads; an unknown filter falls back to all and an empty board is empty; and the dashboard counts every one-tap event with its real dollar value.

Fixes while building: the phone board used a `nowMs` that was scoped inside the lead loop, so it was changed to read the clock directly; the phone stage row showed `Change stage` twice, so the label was changed to `Stage`; a fresh-request ref retry of `Log deal lost` on a lead with no deal could add a second event, so both engines now return the existing `deal_lost` event; and the dashboard test expectation for `dollarsInvoicedCents` was corrected because `deal_won` carries its own amount while invoiced dollars count `invoice_sent` only.

On the first full phone run, the older `Piece30Test` inbox timing check failed once while all Piece 53 tests passed. `Piece30Test` passed 10/10 alone on rerun, and the full phone suite then passed 523/523 on rerun.

## Electron screenshots and what I saw

Captured from the real Electron window on the temporary proof copy `/tmp/p53_gui_app` with a proof-only workspace in `/tmp/p53_config` (no sample data ships in the app). All four were opened and viewed.

- `board-top-1280x800.png`, `board-top-640x800.png` — Workshop → `Pipeline board (9)` with filter buttons `All (9)`, `Due now (4)`, `Needs a demo (1)`, `Waiting on reply (1)`, `Unpaid (1)`, `Lost (1)`. The first row is Unpaid Deal with phone, address, `Stage: Deal won`, `Last event: Invoice sent · Dec 22, 22:15`, `Next step: Chase unpaid invoice · Due now`, `Deal: $349.00`, the step button, `Change stage: Automatic`, the note field, and the six log buttons. Next is Demo Ready (`Stage: Demo built`, `Next step: Send the demo · Due now`) and the start of Interested Lead (`Stage: Replied`, `Next step: Book a call · Due now`). At 640 the same order and words fit inside the card, with filters on one wrapped row and all six log buttons on one row.
- `board-row-1280x800.png`, `board-row-640x800.png` — the board scrolled to the first row action area at both widths, showing every action line, the stage picker, the note input and all six log buttons with no overlap or horizontal overflow.

The probe also clicked the filters and saw `Needs a demo` show only Found Fresh and `Unpaid` show only Unpaid Deal; clicked `Chase unpaid invoice` and saw it jump to and highlight the unpaid invoice card; logged a call with a note and retried the same ref and saw one `call_made` row plus one Dashboard call; set a stage by hand and saw `Stage: Call booked · set by you`, then cleared it back to automatic.

No layout change was needed after viewing the screenshots.

## Still unverified

- The phone UI was not run on an Android device or emulator. Phone behavior is covered by the passing Kotlin unit and compile suite; the phone board, stage dialog, scroll jumps and log buttons were not tapped live.
- Abliterated was not exercised live in the Electron proof or on a phone. The desktop IPC handlers refuse in Abliterated, the phone Workshop screen returns before building the board, and the shared rules only run in Normal mode; no Piece 53 test launches an Abliterated window.
- The note field was filled through the IPC call in the proof, not typed into the rendered input. The rendered input and the stored note were both checked.
- A `Log reply` writes `reply_received` with an empty sorter and does not open the Piece 51 reply sorter; sorting a reply interested/no still happens through the existing reply path.
- No APK, Windows installer, commit or push was made.
