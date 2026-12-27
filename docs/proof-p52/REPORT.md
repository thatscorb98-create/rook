# Piece 52 — Deal and Stripe invoice tracking

Date: 2026-12-27
Backup branch: `backup-before-p52-deal-invoices` at `005846e5939974b9481e58c19caa6d2156ef11d7`
Versions: phone **1.44.0** (versionCode **69**), desktop **0.28.0**

## What changed

- **Deal per lead:** shared rules in Kotlin `LrwDeals.kt` and JS `desktop/src/lib/lrw-deals.js`. `deals` lives in the existing `lrw-workspace` record, with lead name, what was sold, price, date won, Stripe payment link and status (`won`, `invoice_sent`, `paid`, `lost`). `Mark demo won` is one tap on each lead card and in the `Pipeline` list. A repeat tap returns the same deal and writes no new row. `Mark deal lost` writes `deal_lost` once with the price and is refused after paid.
- **Stripe payment link:** `lrw_create_payment_link` asks on the existing approval card with the exact amount and what it is for, then creates a real Payment Link with the existing restricted Stripe key and stores the real `id`, `url` and `active` value. The deal shows the link with `Copy link` and logs one `invoice_sent` with the price. A missing key, denied approval or Stripe error says the real reason in plain words and leaves the deal as `won` with no link.
- **Invoice state from Stripe:** `lrw_refresh_deals` reads real Stripe fields only: `GET /v1/payment_links/:id` (`active`) and `GET /v1/checkout/sessions?payment_link=...` (`payment_link`, `payment_status`, `amount_total`, `created`, `payment_intent`). A deal becomes `paid` only when a matching Checkout Session has `payment_status === 'paid'`, and the paid amount comes from `amount_total`. Repeated refresh or a duplicate webhook-style replay writes no second `invoice_paid` row because the event ref is the Stripe payment id. A failed read leaves the stored link and state intact with a plain reason.
- **Unpaid list:** deals with an unpaid invoice are listed oldest first, with `Unpaid for N days` (or `Unpaid for less than a day`). Each row has one tap `Send follow-up draft`. That sends a deterministic invoice reminder through the piece 51 `lrw_send_follow_up` route after approval, logs one `follow_up_sent`, and leaves the lead's sales follow-up count and schedule alone.
- **Events/dashboard:** `deal_won`, `invoice_sent`, `invoice_paid` and `deal_lost` carry the real dollar value and use the existing event log, so the piece 50 dashboard picks them up with no extra wiring. Abliterated refuses and reads no Stripe data.
- **Phone:** new `LrwDeals.kt`; `Lrw.kt` (default and normalize `deals`), `LrwTools.kt` (`lrw_create_payment_link`, `lrw_refresh_deals`, deal branch in `lrw_send_follow_up`), `LrwActivity.kt` (lead deal block, Pipeline list, Unpaid invoices list, Deals and invoices cards), `ReleaseNotes.kt`.
- **Desktop:** new `lrw-deals.js`; `lrw.js` (default/normalize `deals` and invoice follow-up draft fields), `lrw-tools.js`, `main.js` (5 new IPC handlers), `preload.js`, `renderer/app.js` (lead deal block, Pipeline, Unpaid invoices, Deals and invoices cards), `renderer/styles.css`, `whats-new.js`.
- **Versions/docs:** `app/build.gradle.kts`, `desktop/package.json`, `CHANGELOG.md`, release notes and What's new updated.

## Tests run on final tree

| Check | Command | Result |
|---|---|---|
| Desktop full suite | `cd desktop && npm test` | **275 tests, 272 pass, 3 skipped, 0 fail** |
| Phone full unit suite | `gradle testDebugUnitTest --no-daemon --console=plain` | **516 tests in 58 classes, 0 fail, 0 errors, 0 skipped** |
| Piece 52 focused desktop | `node --test test/deal-invoices.test.js` | **8 tests, 8 pass, 0 fail** |
| Piece 52 focused phone | `Piece52Test` (inside full suite) | **8 tests, 8 pass, 0 fail** |
| Electron proof driver | `node docs/proof-p52/probe.js` | **15 checks, 0 failed** |

The 8 desktop and 8 phone Piece 52 tests prove: a deal links to a real Payment Link object; paid state comes only from Stripe; duplicate webhook replay and repeated refresh do not double log; a Stripe failure or missing key leaves the deal intact with a plain reason; unpaid list ordering and age are right; invoice follow-up goes through the piece 51 route once; a paid deal cannot be lost; Abliterated refuses with no Stripe read; and the dashboard picks up the new events.

Fixes while building: desktop workspace normalization dropped the new `invoiceFollowUp` and `dealId` draft fields, so they were added; the phone unpaid-list loop shadowed the density value, so the loop variable was renamed; nullable service handling in Kotlin was fixed; and tests/probe expectations for URL-encoded Stripe form fields, event counts and the 30-day dashboard window were corrected.

## Electron screenshots and what I saw

Captured from the real Electron window on the temporary proof copy `/tmp/p52_gui_app` with a proof-only workspace in `/tmp/p52_config` (no sample data ships in the app). All six were opened and viewed.

- `pipeline-1280x800.png`, `pipeline-640x800.png` — Workshop → `Pipeline (6)` with each lead and deal state (`Deal: Paid · $349.00`, `Deal: Invoice sent · $349.00`, `Deal: Won · $349.00`, `Deal: Lost · $349.00`), and `Mark demo won` on the lead without a deal. Below it, `Unpaid invoices (2)` shows Beta Lawn Care (`Unpaid for 9 days`) above Gamma Auto Repair (`Unpaid for 2 days`), each with a link and `Send follow-up draft`.
- `unpaid-invoices-1280x800.png`, `unpaid-invoices-640x800.png` — `Unpaid invoices (2)` oldest first, then the start of `Deals and invoices (5)` including Alpha Barbershop (`Status: Paid`, `Invoice: Paid`, `Paid amount from Stripe: $349.00`, link and `Copy link`) and Beta Lawn Care (`Status: Invoice sent`, `Invoice: Unpaid`, link, `Copy link`, `Refresh from Stripe`, `Mark deal lost`).
- `deals-and-invoices-1280x800.png`, `deals-and-invoices-640x800.png` — full deal cards for Alpha, Beta, Gamma and the start of Delta at both widths. Cards show lead, what was sold, price, date won, status, invoice state, Stripe link, `Copy link`, and the right actions. The long Stripe link sits in its own row with `Copy link`; at 640 it stays inside the card with no horizontal overflow.

No layout change was needed after viewing the screenshots. The probe also checked no horizontal overflow on pipeline rows, deal blocks, unpaid rows, deal links, action rows and buttons at both widths.

## Still unverified

- No live Stripe API call was made in this proof because no real restricted key was available in the test or proof environment. Stripe request shapes and real field reads were checked through test doubles; the live proof build showed the plain `Stripe is not set in this build` path and left the deal intact.
- Reading Checkout Sessions needs the existing restricted Stripe key to allow reading Checkout Sessions (`checkout_session_read`). That permission was not confirmed against the live key; if the key lacks it, the app shows the real Stripe HTTP error and leaves the deal unchanged.
- No Stripe webhook endpoint was added. Status updates use the refresh path (`Refresh from Stripe`), which is idempotent for repeated reads and webhook-style replays.
- The phone UI was not run on an Android device or emulator; phone behavior is covered by the passing Kotlin unit suite and compile.
- The invoice follow-up approval dialog and the `Copy link` clipboard result were not clicked through live in Electron; they are covered by unit tests and the rendered buttons were checked.
- No APK, Windows installer, commit or push was made.
