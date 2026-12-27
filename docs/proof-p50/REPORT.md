# Piece 50 proof: Local Reach Workshop event log and dashboard

Date: 2026-12-27
Backup branch: `backup-before-p50-lrw-dashboard` at `3ec8d4fc2625eaa71cfe266b4f2d759c7d8bd4cd`.
Versions: phone `1.42.0` / versionCode `67`; desktop `0.26.0`.

## What changed

- **Event log (phone + desktop).** One row per real LRW action: time, bot, lead or client name, kind, outcome, dollar value when there is one, plus reply sorter (`interested`, `not_now`, `no`) for `reply_received`. Kinds covered: `lead_found`, `site_checked`, `demo_built`, `demo_sent`, `draft_written`, `message_sent`, `email_sent`, `reply_received`, `follow_up_sent`, `call_made`, `visit_made`, `meeting_booked`, `deal_won`, `deal_lost`, `invoice_sent`, `invoice_paid`, `run_ok`, `run_failed`.
- **Phone storage.** Workspace `events` list plus SQLite table `lrw_events`; DB version bumped **18 → 19** (`MemoryDb.VERSION = 19`, `createLrwEventsTable` on create and upgrade). `LrwStore` mirrors the workspace event list into SQLite on save. Older workspaces without `events` load with an empty list.
- **Desktop storage and sync.** Workspace `events` list in `workspace.json`, saved and read through the existing `lrw-workspace` record in the existing tasks sync kind. Older records without `events` default to an empty list; no new sync kind.
- **Real code paths that write events.** Both platforms: `lrw_save_lead` → `lead_found` (only for a new lead), `lrw_make_demo` → `demo_built`, `lrw_save_draft` → `draft_written`, approved `mail_send` → `email_sent` (matched to the draft's lead name), Stripe payment link → `invoice_sent` (with amount and link id ref), Stripe paid payment read/list → `invoice_paid` (with amount, logged once per payment id), `recordRun`/`markRun` → `run_ok` or `run_failed`. New `lrw_log_event` tool writes the other real LRW kinds from live work (site checked, replies with sorter, follow-ups, calls, visits, meetings, deal won/lost, invoices) and rejects unknown kinds and bad sorters. Abliterated refuses all writes.
- **Metrics rules (new `LrwMetricsRules` on phone, `lrw-metrics.js` on desktop; same JSON and words).** Periods: Today, 7 days, 30 days, 90 days (UTC day boundaries, matching existing dashboard date rules). Top numbers from events only: leads found, demos sent, messages and emails sent, replies, interested replies, calls, visits, deals won, dollars invoiced, dollars paid. Rates: reply rate = replies ÷ messages and emails sent; interested rate = interested replies ÷ replies; close rate = deals won ÷ demos sent; dollars per lead = dollars paid ÷ leads found. Each rate shows `—` and a plain reason when the denominator is zero. “What changed” compares total LRW actions in the period with the period just before, in plain words. Five trend graphs from the same events: leads found; demos and messages sent; replies and interested replies; deals and dollars; runs ok against runs failed.
- **Dashboard UI (phone `DashboardActivity`, desktop `renderDashboard`).** The existing Dashboard area row opens the real metrics page. It has the four period tabs in the same order, top number cards, rate cards, the what-changed line, and five graphs drawn with Canvas/2D context (no chart library). Empty log shows exactly `No LRW activity yet. Run something and it will show here.` and no metric cards, graphs or sample rows. Abliterated shows the dashboard as off and reads nothing.

## Tests run

- **Phone:** full `gradle testDebugUnitTest --no-daemon` passed: **500 tests, 56 classes, 0 failures, 0 errors, 0 skipped**. New `Piece50Test` has **3 tests**: exact empty line and zero graphs; periods, top numbers, rates, what changed and graph buckets against known rows; real tool/run paths writing events with no doubles plus Abliterated refusal and old workspace compatibility.
- **Desktop:** `npm test` passed: **259 tests, 256 passed, 3 skipped, 0 failed**. New `desktop/test/lrw-dashboard.test.js` has **3 tests** covering the same empty, known-row and real-path matrix, including old workspaces without events, duplicate lead not doubled, repeat Stripe payment logged once, repeated ref not doubled, and Abliterated refusal.
- **Real Electron GUI proof:** Electron ran on Xvfb with the real desktop window (temporary copy `/tmp/p50_gui_app` with proof-only safeStorage stub, no proof hooks committed). Probe `docs/proof-p50/probe.js` ran **24 checks, 0 failed** at 1280x800 and 640x800, including viewport size and no horizontal overflow, exact empty state, no metric/graph nodes when empty, 7/30/90-day numbers from the proof event log, five canvas graphs with painted pixels, and tab/graph title order.

## Screenshots (looked at with an image viewer)

- `dashboard-empty-1280x800.png`, `dashboard-empty-640x800.png` — exact empty line, four period tabs, no cards or graphs.
- `dashboard-metrics-1280x800.png`, `dashboard-metrics-640x800.png` — top number cards, rate cards and what-changed line for 7 days.
- `dashboard-graphs-1280x800.png`, `dashboard-graphs-640x800.png` — all five trend graphs with legends and real totals.
- `dashboard-30d-1280x800.png`, `dashboard-30d-640x800.png` — 30 days selected, numbers and what-changed updated.

### What the screenshots showed and what was fixed

- Empty state is one clear card with the exact sentence and no invented rows, graphs or zeros.
- At 1280x800 the top cards sit in one grid row of five and rates in one row of four. At 640x800 they reflow to two columns and stay readable; long labels wrap without cut text or overlap.
- Graph cards reflow from two columns to one at 640 and each graph, legend and label stays inside the card. No horizontal overflow was seen at either size.
- First graph screenshots showed the blue and orange lines sitting on top of each other when both series had equal values (replies/interested, deals/dollars). Fixed by drawing the second series dashed on desktop and phone; reran the probe and checked the updated screenshots. Both lines are now visible when values match.

## What is still unverified

- Android was not run on a device or emulator; phone UI (period tabs, cards, custom Canvas graphs) is covered by build and unit tests only, not screenshots.
- The SQLite migration 18 → 19 was compiled and its table/helpers are in place, but no on-device upgrade from an existing v18 database was run in this VM; workspace event persistence is covered by unit tests.
- Live phone-to-desktop sync of `events` through a real sync folder was not exercised; shared JSON shape, normalization and old-record default are covered by code and tests.
- Live LRW model/Stripe/AgentMail calls with real keys were not run; tool paths were tested with local fakes. The new `lrw_log_event` tool is available to real runs, but no real model run was made to confirm it chooses to call it for calls, visits, replies, deals or invoices.
- No APK or Windows installer was built or released for this piece in this run.

## Next three LRW pieces after this one (best first)

1. **Approved outreach and follow-up loop** — send approved drafts through their real route and run scheduled follow-ups, writing `message_sent`, `email_sent`, `follow_up_sent` and reply sorter events so the dashboard fills from real work.
2. **Deal and Stripe invoice tracking** — link a won demo to a Stripe payment link, auto-log `deal_won`, `invoice_sent` and `invoice_paid` from real Stripe data, and show unpaid invoices with one-tap follow-up.
3. **Lead pipeline and next-step board** — one list per lead showing its latest event and next action, with one-tap logging for calls, visits, meetings, replies and deal outcomes.
