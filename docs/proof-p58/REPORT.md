# Piece 58 proof report: Local Reach Workshop monthly client report

Date: 2026-12-28.

Versions: phone **1.51.0** (versionCode **76**); desktop **0.35.0**.

Backup branch: `backup-before-p58-monthly-report` at `908bff5`.

## What was built

One monthly client report inside Rook for phone and desktop, reusing the weekly review primitives instead of copying their rules.

- **Entry point:** `Computer -> Local Reach Workshop -> Client report`, next to Dashboard and This week. Desktop adds the Computer hub row, `lrwReportView`/`lrwReportBody`, the `rook:lrwMonthly` and `rook:lrwReportSave` IPC pair (writing through the existing `docsDir()` Rook documents path) and preload methods. Phone adds `LrwReportActivity`, manifest entry, `Client report` button next to Dashboard and This week in the Workshop quick row, `Nav.TARGET_REPORT`, Options map route and the `report` Computer row.
- **Shared primitives reused:** desktop `lrw-monthly.js` imports `lrw-weekly.js` for local calendar helpers, integer-cents `money`, `moneyRowsFor`, `workRowsFor`, `rateRowsFor`, zero-base `Not enough data yet` wording, `needsWork` and the markdown/export patterns. Phone `LrwMonthly` calls `LrwWeekly.totals`, `moneyRows`, `workRows`, `rateRows`, `needsWork`, `money`, `startOfMonthLocal`, `monthStartForOffset`, `monthKey`, `monthLabel` and `monthShortLabel`. Weekly behavior is unchanged; `lrw-weekly` gained only month helpers and extracted card builders it already used.
- **Shared fixture:** `fixtures/lrw-monthly-fixture.json` is used by both `desktop/test/piece58.test.js` and `app/src/test/.../Piece58Test.kt`. It has two real clients, November 2026 as the primary month, and edge rows at Oct 31 23:59:59.999, Nov 1 00:00 and Dec 1 00:00 local time. Both sides prove the same totals, cover sentence, did lines, strip rows and file name.
- **Picker:** one client chosen from names that have real rows, and one local calendar month. `<` and `>` step one month, `This month` returns to offset 0 and disables itself on the current month. The header shows the full month and year, for example `November 2026`. December/January rollover is tested both ways.
- **Report order on screen:**
  1. Cover line: client name, month, and one sentence from real totals, for example `in november you got 6 new leads, 2 replies and 1 closed deal for $450.00 paid.`
  2. The month at a glance: the same five money cards and five work cards as This week, with `month` titles and `Change from last month` / `Change from last month: +5` wording, same integer-cents dollars and two decimals.
  3. What we did for you: plain client lines counted from real events only: `found 6 shops with weak websites in your area`, `sent 4 approved emails`, `logged 3 calls and 1 visit`, `built 2 demo sites`. No event rows says `Nothing recorded this month.`
  4. Results: Replies, Interested replies, Deals closed, Dollars invoiced, Dollars paid, each with a plain sentence and the counts behind every rate, for example `2 replies. Reply rate 50% (2 of 4 sent).` Zero bases say `Not enough data yet — <reason>.` and never NaN.
  5. Where the month ended: pipeline totals at month end by stage (lead count and dollars), open deals with value and status, and unpaid invoices with amount and age (`$199.00 · Unpaid for 22 days`). Each empty list has its own plain line.
  6. What we did not get to: shown only when real rows exist: due follow-ups not sent, and drafts still waiting. Lines name the client and the real age, for example `Follow-up due for 5 days` and `Draft not sent · Waiting 10 days · A simple site for Bob's`.
  7. Month by month: the last 6 months, newest first, with leads, replies, deals closed, invoiced and paid. On phone it sits in a `HorizontalScrollView`; on desktop the table sits in a horizontal-scroll wrapper with a minimum width.
  8. Footer: exact complete source line `Everything above comes from our own workspace records for November 2026. No numbers are estimated.` when every figure is real and complete. If a figure is missing it instead shows one plain line naming the missing figures and reasons, for example `Figures missing from this report: average deal value (no closed deals this month); reply rate (no emails or drafts sent yet); ...`.
- **Empty month and unknown client:** a month with no events says exactly `No activity recorded this month.` and `Nothing recorded this month.` for the work list; zeros and `Not enough data yet` are from real empty totals, with the missing-figures footer. A client name with no rows returns `hasClientRows: false`, the same honest empty wording, no zeros-plus-praise and no estimated number. The picker does not offer clients with no rows.
- **Export:** `Copy as text` copies `copyText`; `Save as a file` writes `markdown` through the existing Rook documents write path. The file is named `lrw-report-<client>-<YYYY-MM>.md`; the client slug removes unsafe characters, replaces `&` with `and`, strips accents, collapses other runs to `-`, trims and caps at 40 characters, falling back to `client`. Examples: `Bob's Auto` -> `lrw-report-bobs-auto-2026-11.md`; `Ghost / Co & Sons` -> `lrw-report-ghost-co-and-sons-2026-11.md`; `../* O'Brien Café` -> `lrw-report-obrien-cafe-2026-01.md`. Phone and desktop screen numbers are proven equal to copy text and markdown in tests and in the Electron probe.
- **Send to client is left out on purpose:** the existing approval path only handles a persisted outreach draft with a lead/valid email and cannot carry a report markdown file. No invented API or unsafe send button was added. The proof checks that no Send button is present.

## Files

- Desktop: `src/lib/lrw-weekly.js` (month helpers and shared card builders), new `src/lib/lrw-monthly.js`, `src/main/main.js`, `src/main/preload.js`, `src/lib/nav.js`, `src/renderer/index.html`, `src/renderer/app.js`, `src/renderer/styles.css`, `src/lib/whats-new.js`, `package.json`, `package-lock.json`; tests new `test/piece58.test.js`, updated version expectations in `test/models-center.test.js` and `test/own-email.test.js`.
- Phone: `LrwWeekly.kt` (month helpers, shared builders, exposed helpers), new `LrwMonthly.kt`, new `LrwReportActivity.kt`, `Nav.kt`, `OptionsActivity.kt`, `LrwActivity.kt`, `AndroidManifest.xml`, `ReleaseNotes.kt`, `app/build.gradle.kts`; test new `Piece58Test.kt`.
- Docs and fixture: `CHANGELOG.md`, `fixtures/lrw-monthly-fixture.json`, `docs/proof-p58/`.

## Tests and results

- **Desktop full suite** (`cd desktop && npm test`): **325 tests, 322 pass, 3 skipped, 0 fail.** The 3 skipped are existing environment-gated tests.
- **Desktop new `piece58.test.js`:** **8 tests, 8 pass.** Proves:
  1. Fixed shared-fixture totals match expected cents and counts, cover sentence, did lines, strip rows, results sentences, footer and file name.
  2. Month edge rows land in the right month (Nov 1 in November, Oct 31 in October, Dec 1 in December); a single edge row gives the same count in weekly and monthly views.
  3. A client with only some rows (Ann's Diner) gets the correct report and empty lines; a partial month (Bob's Auto in September) gets `Not enough data yet`, missing footer reasons, no NaN.
  4. Month picker rollover both ways across December 2026 / January 2027 and January 2027 / December 2026.
  5. Money stays integer cents with two decimals (`12345` cents -> `$573.45` total / `$123.45` formatter); no `NaN`, `Infinity`, `undefined`, `null`, `TBD`, `N/A`, placeholders, or extra estimate wording.
  6. Copy as text and markdown contain every screen money/work/result/strip/footer number exactly; report file can be built from the same name.
  7. Odd client names produce safe, readable slugs and file names (apostrophes, `/`, `..`, wildcard characters, accents, `&`, fallback empty and overlong names).
  8. Monthly reuses the weekly primitives and desktop hub/IPC/preload/renderer wiring is present.
- **Phone full suite** (`gradle testDebugUnitTest --no-daemon --console=plain`): **559 tests in 64 classes, 0 failures, 0 errors, 0 skipped.** New `Piece58Test` **8 tests, 8 pass**, mirroring the same shared fixture cases and phone wiring.
- **Electron GUI proof** (`docs/proof-p58/gui-results.json`, driver `docs/proof-p58/probe.js`): **32 checks, 0 failed.** Real Electron 32 window on Xvfb `:99` at port 9342, fresh `/tmp/p58home`, real workspace file built from the shared fixture, real renderer and real preload IPC. Checks cover:
  - Hub row `Client report` next to Dashboard and This week; opening it hides Workshop and This week.
  - Real client picker lists only Ann's Diner and Bob's Auto, not a ghost; November 2026 header; exact cover sentence; five money cards; five work cards; four did lines; five result sentences; pipeline by stage, open deals and unpaid ages; the two real follow-up/draft lines; exact 6-row strip newest first; exact complete footer.
  - No Send button; export buttons; no NaN/placeholder screen text; no page horizontal overflow at 1280 or 640.
  - Copy as text toast and text match every screen number; Save as a file writes `/tmp/p58home/Rook/lrw-report-bobs-auto-2026-11.md` equal to report markdown with the same numbers.
  - Ann's Diner partial report and right empty lines; picker steps forward to December 2026 (This month disabled), forward across to January 2027 (empty month), back across to December 2026, This month returns to December 2026 and disables itself.
  - Empty month: exact `No activity recorded this month.`, `Nothing recorded this month.`, missing-figures footer, real zero/Not enough data cards, no NaN; real pending follow-up/draft rows still exist at month end and are allowed.
  - 6-month strip and ending section scrolled into view at both widths.

## Screenshots viewed

All in `docs/proof-p58/`, viewed directly at 1280x800 and 640x800:

- `report-data-1280x800.png` and `report-data-640x800.png`: Bob's Auto, November 2026 with cover, monthly cards and did list.
- `report-ending-1280x800.png` and `report-ending-640x800.png`: Where the month ended (Paid pipeline tile `1 lead · $450.00`, open deals, unpaid `$199.00 · Unpaid for 22 days`), What we did not get to, and start of Month by month.
- `report-empty-1280x800.png` and `report-empty-640x800.png`: Bob's Auto, January 2027, `No activity recorded this month.`, real `$199.00` still unpaid, `$0.00` month money, `Not enough data yet`.
- `report-strip-1280x800.png` and `report-strip-640x800.png`: full 6-month strip newest first, footer and export buttons; no page horizontal overflow at 640.

Fixes from tests and looking at screenshots:

- Fixed the desktop pipeline stage tile to show the count with the unit (`1 lead · $450.00`), not just `lead · $450.00`.
- Fixed the zero-base result sentence to read `0 replies. Not enough data yet — ...` instead of injecting the rate label before the missing wording.
- Found and fixed probe-side scroll/screenshot issues (the app scrolls inside `.chat-scroll`, not the window; the save toast covered the first 640 screenshot). Re-ran the probe (32/32) and re-viewed the clean screenshots.
- Corrected an initial probe expectation that an empty month can never have a real pending draft/follow-up; at January 2027 end the fixture still has Bob's real draft and due follow-up, so the section is shown in line with the rule "only when there are real rows that say so."

## Unverified

- No real Android device or emulator run; phone UI was compiled and unit-tested, not screenshotted.
- Electron proof used the real window, renderer, IPC and workspace file with the shared fixture, but no live model, Stripe or email send.
- Clipboard paste into another app was not visually checked; the probe checked the toast and exact `copyText` through the same IPC.
- Windows installer was not run on Windows; CI builds it on `windows-latest`.
- Month helpers use local `Date`/`Calendar` arithmetic; December/January year rollover and month-edge timestamps were tested, but a DST spring-forward/fall-back month transition was not separately exercised.
- Phone documents-folder write was verified through shared `FileStore.write` behavior and unit tests, not on a device documents folder.

## CI, commits and release artifacts

- Backup branch `backup-before-p58-monthly-report` created at `908bff5`.
- Source commit: `aabe720` (`Piece 58: LRW monthly client report v1.51.0 desktop 0.35.0`), pushed through temporary workflow `tmp-p58.yml`; temporary workflow removed in `88dd964` (`[skip ci] remove tmp p58 workflow`). Local `main` was synced to `origin/main` after the proof report update.
- CI on `88dd964` (the removed-workflow commit with the same source tree) both completed **success** via `workflow_dispatch`:
  - Desktop build run `52206455908`: unit tests, live image smoke, Windows installer/portable zip build, release guard all passed. Release `desktop-v0.35.0`:
    - `Rook-Setup-0.35.0.exe` - 88,071,428 bytes - sha256 `cda384d502c992bd2d44ce8b1a3815694014722e99c6f07e8ac9acc08e2fcbf3`
    - `Rook-0.35.0-win.zip` - 121,963,854 bytes - sha256 `49d9bdda799fa5d2838d3e4e43232ffcb73d4a199c0e2a77d16138b98436ddd4`
  - Android build run `52206456167`: 559 unit tests, release APK build and release attach all passed. Release `v1.51.0`:
    - `pocket-agent.apk` - 5,532,697 bytes - sha256 `2e68c21abb8aac8643c3a49b60b4ffdc18bc95c01fa1be1886d7388f232f8e3d`
- All three release assets were downloaded to `/tmp/p58_release` and their sha256 values recomputed locally; they match the GitHub release digests.
