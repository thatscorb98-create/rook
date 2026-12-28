# Piece 56 proof report: Local Reach Workshop weekly money review

Date: 2026-12-28.

Versions: phone **1.49.0** (versionCode **74**); desktop **0.33.0**, tag `desktop-v0.33.0`.

Backup branch: `backup-before-p56-weekly-money` at `3a0c0bb`.

## What was built

One weekly money review inside Rook for phone and desktop, with the same words and the same numbers.

- **Entry point:** `Computer -> Local Reach Workshop -> This week`, next to `Dashboard` on desktop and next to the `Dashboard` button in the phone Workshop screen. Desktop adds the Computer hub row, `lrwWeekView`, the `rook:lrwWeekly` and `rook:lrwWeeklySave` IPC pair, and preload methods. Phone adds `LrwWeekActivity`, manifest entry, `This week` button, Computer nav row, Options map target, and `draft:` focus tags in `LrwActivity`.
- **Week window:** Monday 00:00 to Sunday 23:59:59.999 in the machine's local time. `<` and `>` step one week; `This week` returns to offset 0 and is disabled when already on the current week.
- **Numbers:** all money comes from real `lrw_events` with integer cents, shown as `$` plus two decimals. Event totals use `lead_found`, `message_sent`/`email_sent`/`follow_up_sent`, `reply_received` with `sorter=interested`, `call_made`/`visit_made`, `deal_won` (amount from `amountCents`, else the matching deal `priceCents`), `invoice_sent`, and `invoice_paid`. `Still unpaid` sums all open unpaid invoices from deal rows, not only this week.
- **Header:** local date range and one sentence built from real totals, for example `3 new leads, 2 replies, 1 deal closed, $450.00 invoiced, $450.00 paid.` An event-free week says exactly `No activity recorded this week.`
- **Money row (5 cards):** Invoiced this week, Paid this week, Still unpaid (all open invoices), Deals closed this week with total value, Average deal value. Average shows `Not enough data yet` with `No closed deals this week.` when there are no closed deals.
- **Work row (5 cards):** Leads found, Emails or drafts sent, Replies, Interested replies, Calls and visits logged. Each shows `Change from last week: +N`, `-N` or `same`, computed from the two local weeks.
- **Rates row (4 cards):** Reply rate (replies / sent), Interested rate of replies (interested replies / replies), Close rate (deals closed / replies), Lead to closed deal (deals closed / leads). Each shows a whole percentage and its counts (`2 of 3 sent`). A zero base shows `-` and `Not enough data yet - <missing>.` (`no leads yet`, `no emails or drafts sent yet`, or `no replies yet`). No division by zero and no NaN.
- **Week by week table:** 8 rows, current week first and newest first, with week label, leads, sent, replies, deals closed, invoiced and paid. On phone the table sits in a `HorizontalScrollView` inside its card. On desktop the wrapper has `overflow-x: auto` and the table has a minimum width, so it scrolls inside the card at narrow widths.
- **What needs you this week:** real rows only: unpaid invoices older than 14 days; open deals with no contact for 7 days or more; leads with a follow-up due and no `follow_up_sent` event at or after the due time; drafts with status `pending`, `approved`, `ready_to_contact` or `blocked` (not `sent`). Each line names the lead/client, the amount or age, and has one button that jumps to that lead, deal, invoice or draft. Empty list says exactly `Nothing needs you this week.`
- **Export:** `Copy the week as text` uses the same `copyText` lines as the cards; `Save as a file` writes `lrw-week-YYYY-MM-DD.md` markdown into Rook documents (`docsDir()` on desktop; app documents folder through `FileStore.write` on phone). Shared logic lives in `desktop/src/lib/lrw-weekly.js` and `app/src/main/java/com/corbin/pocketagent/LrwWeekly.kt`.

## Tests and results

Desktop full suite (`cd desktop && npm test`):

- **311 tests, 308 pass, 3 skipped, 0 fail.**
- New `desktop/test/piece56.test.js`: **9 tests, 9 pass**. It proves:
  1. Week boundaries land on Monday 00:00 local; Sunday 23:59:59.999 is in the old week and Monday 00:00 in the new week.
  2. A week with events gives exact totals, summary, money cards, work cards, rate counts and changes (`+2`, `-1`, `+1`, `+1`, `same`).
  3. An empty week gives `No activity recorded this week.` and `Not enough data yet` for average deal value.
  4. Zero-base rates show a dash with the missing reason and null pct; no `NaN` or `Infinity` anywhere.
  5. The 8-week table has 8 rows, newest first, current row first, with exact current and previous sums and older events excluded.
  6. `What needs you` lists only the real overdue rows (unpaid >14 days, no contact >=7 days, due follow-up, approved/pending drafts) and skips recent contact, recent unpaid, sent follow-up and sent draft; an empty workspace says `Nothing needs you this week.`
  7. Copy-as-text lines match every card, table row and needs line; markdown contains the same numbers.
  8. `Still unpaid` counts all open invoices, not only this week.
  9. Desktop wiring has the Computer row, IPC pair, preload methods, view and controls.
- Updated version expectations in `models-center.test.js` and `own-email.test.js` to 0.33.0.

Phone full suite (`gradle testDebugUnitTest --no-daemon --console=plain`):

- **545 tests in 62 classes, 0 failures, 0 errors, 0 skipped.**
- New `Piece56Test`: **9 tests, 9 pass**, using the same fixture values and expected words as desktop: Monday 00:00 local boundaries; exact totals/cards/rates/changes; empty week message; zero-base dash and no NaN; 8-week table newest first with sums; needs list only real overdue rows and empty message; copy text versus cards and markdown; all-open-invoices unpaid total; Computer nav row exposes `This week`.
- The first Kotlin run caught a real parity bug: `changeText` returned `"0"` for equal weeks instead of desktop's `"same"`. Fixed in `LrwWeekly.kt`; the suite now passes.

Electron GUI proof (`docs/proof-p56/gui-results.json`):

- **25 checks, 0 failed.** Real Electron window on Xvfb at port 9339, real renderer, real preload IPC and real workspace file in `/tmp/p56home` (no sample data ships).
- Checks cover: Computer hub has `This week` next to `Dashboard` and `Local Reach Workshop`; the hub row opens the view; header date range and exact summary; all 5 money cards; all 5 work cards with changes; all 4 rate cards with counts; 8 table rows newest first with current first and exact sums; 4 real needs rows with buttons/targets; export buttons; `This week` disabled on current week; `Copy the week as text` toast and API copy text matching every DOM card/table/needs line; `Save as a file` writes `/tmp/p56home/Rook/lrw-week-2026-12-28.md` with the exact markdown; `Open invoice` jumps to the real Workshop `unpaid:dana-plumbing` row with highlight; `<` goes to last week with real totals; `>` to the empty week says `No activity recorded this week.`; zero cards and dash reasons with no NaN; `This week` returns to current; wide table inside card with no page overflow; narrow 640 layout uses 2-column cards and fits; narrow table scrolls sideways inside its card (`clientWidth=564`, `scrollWidth=680`, wrapper `right=597` inside card `right=612` and viewport `640`, no page overflow).
- Screenshots (`1280x800` and `640x800`, all viewed personally): `week-data-1280x800.png`, `week-data-640x800.png`, `week-empty-1280x800.png`, `week-empty-640x800.png`, `week-table-1280x800.png`, `week-table-640x800.png`.

## What the screenshots showed and what was fixed

- **First desktop GUI probe copy check failed one time:** the probe tried to replace `window.rook.copy` to capture the copied string, but the preload object is read-only across the Electron context bridge, so the capture stayed empty while the toast `Week copied as text.` still appeared. Changed the probe to verify the toast and compare `window.rook.lrwWeekly` copy text with every DOM card, table row and needs line. No app defect; rerun passed 25/25.
- **Kotlin parity bug fixed from tests:** equal-week changes showed `0` instead of `same`. Fixed in `LrwWeekly.kt`; all 9 phone tests and the GUI `same` card now agree with desktop.
- **No visual defects found in the final screenshots.** The wide data screen shows the date range, header sentence, five money cards, five work cards with `+2`, `-1`, `same`, four rate cards with counts, and the start of the 8-week table. The empty week shows `Weekly review`, `No activity recorded this week.`, zero money cards, `Not enough data yet` for average deal value with `No closed deals this week.`, and dash rate cards with their missing reasons. The 640 screens show 2-column cards with no clipping; the 8-week table shows a visible horizontal scrollbar inside its card, with the `What needs you` rows and buttons below. The wide table screenshot shows the current week row highlighted and all 8 rows with two-decimal dollar amounts.
- **Fixture wording:** the proof workspace uses real event, deal, invoice and draft rows for the current week ending Jan 3, 2027; no production data was touched.

## Still unverified

- **Phone UI was not run on a device or emulator.** Phone code compiled and passed 545 unit tests, but `LrwWeekActivity` layout, 2-column cards, table sideways scroll, copy/save toasts, and the `focus` scroll/highlight jump in `LrwActivity` were not looked at on screen. Check these on a real phone.
- **Electron clipboard paste into another app was not visually verified.** The proof checked the toast and the exact text returned by the same renderer data path that `Copy` receives; it did not paste into a third-party app.
- **Electron GUI proof used a real workspace file and real IPC, but not a live model run.** It exercised the real navigation, renderer, IPC and saved markdown file; it did not run the model or Stripe.
- **DST transition weeks were not explicitly tested.** Week boundaries use local `Date`/`Calendar` arithmetic and were tested on a normal week and a year boundary; a spring-forward/fall-back week was not run.
- **Windows installer was not run on Windows**; CI builds the Windows installer/zip on `windows-latest`.
- **Phone save path was verified through `FileStore.write` unit behavior only**, not on a device's documents folder.

## CI, commits and release artifacts

- Backup branch `backup-before-p56-weekly-money` created at `3a0c0bb`.
- Main source commit: `23fc0f1` (`Piece 56 weekly money review v1.49.0 desktop 0.33.0`), pushed through temporary workflow `tmp-p56.yml`; the temporary workflow was removed in `bac080a` (`[skip ci] remove tmp p56 workflow`).
- Desktop CI: run `52197166811` on `bac080a` completed **success** (unit tests, live image smoke, installer/zip build, release guard). Release `desktop-v0.33.0`:
  - `Rook-Setup-0.33.0.exe` - 88,063,131 bytes - sha256 `d4ea58da1fb4155773c08cb26f621e703d644c504c9ac12e7821d780c7ffc6af`
  - `Rook-0.33.0-win.zip` - 121,952,194 bytes - sha256 `110f80a019a6e19f85a1cf1e0c38993c984eedebca3e9bcbb49a849f7c31e070`
- Android CI: run `52197166006` on `bac080a` completed **success** (545 unit tests, release APK build, release attach). Release `v1.49.0`:
  - `pocket-agent.apk` - 5,504,761 bytes - sha256 `fa0c91a6e2eb20e9f522d7927c56a547def265ab40913edb4abec8aee980d89d`
- All three assets were downloaded and their sha256 values were recomputed locally; they match GitHub release digests.
