# Piece 49 proof: per-bot Auto Review that fails closed

Date: 2026-12-27
Backup branch: `backup-before-p49-bot-auto-review` at `edb2a1284fb2f7f46f05d0e7d02dbd43675ec1f4`.
Versions: phone `1.41.5` / versionCode `66`; desktop `0.25.0`, tag `desktop-v0.25.0`.

## What shipped

- Bot Settings on phone and desktop has a new **Auto Review** card with **Off** and **Reviewer for this bot**.
- Off is the default and behaves as before. Global Auto Review rules stay first and still apply.
- Reviewer for this bot can auto-approve (or auto-deny) only this bot's **low-risk** actions. Medium and high risk always wait in the Approval Inbox and chat card.
- Fails closed: missing reviewer/model, reviewer failure, timeout (12 s) or any reply other than exact one-word APPROVE or DENY leaves the action waiting.
- The run log and Approval Inbox history show `Auto Review (global)` or `Auto Review (this bot)`.
- Templates, duplicate, `.rookbot` export/import and sync carry `autoReview`; old files and records default to `off`.
- Abliterated keeps Auto Review off and approves nothing by itself; no auto log or history is written.
- Phone DB version 18 adds `bots.auto_review`, `auto_review_log.source`, `approval_history.source`.

## Tests run

- Phone: full `gradle testDebugUnitTest --no-daemon` passed: **497 tests, 55 classes, 0 failures, 0 errors, 0 skipped**. New `Piece49Test` has 13 tests covering low-risk auto-approve, clear deny, high/medium wait, failure, unclear reply, timeout, missing reviewer, bot off behaves as before, global rule first with label, Abliterated, exact reply parsing and defaults.
- Desktop: `npm test` passed: **256 tests, 253 pass, 3 skipped, 0 fail**. New `desktop/test/bot-auto-review.test.js` covers the same matrix at the gate level and Approval Inbox history source plus template/sync/Abliterated defaults.

## Real Electron GUI proof

Electron ran on Xvfb with the real desktop window (proof-only safeStorage stub and proof-only IPC hooks in a temporary copy; no proof hooks committed). Probe `docs/proof-p49/probe.js` ran **33 checks, 0 failed** at 1280x800 and 640x800, including viewport size and no horizontal overflow.

Screenshots (looked at with an image viewer):

- `inbox-clean-1280x800.png`, `inbox-clean-640x800.png`
- `inbox-with-items-1280x800.png`, `inbox-with-items-640x800.png` — waiting cards plus history showing both `Auto Review (global)` and `Auto Review (this bot)`.
- `bot-template-chips-1280x800.png`, `bot-template-chips-640x800.png` — Blank, Researcher, Writer, Coder, Planner, Errand runner chips.
- `auto-review-section-1280x800.png`, `auto-review-section-640x800.png` — Reviewer selected, help and source words.
- `bot-actions-card-1280x800.png`, `bot-actions-card-640x800.png` — paused state plus Resume, Duplicate, Export, Import.
- `paused-bot-chat-1280x800.png`, `paused-bot-chat-640x800.png` — Scout paused card with Resume.

### What the screenshots showed and what was fixed

- The first GUI run showed the **Bots page blank**. Cause: Piece 48 `rook:botTemplates` returned `BotTemplates.PauseRules`, which includes functions; Electron IPC could not clone it. Fixed by returning plain strings from `BotTemplates.publicPauseRules()` and added a test. After the fix the template chips and Bot Settings pages rendered.
- No overlap, clipped text or cramped cards were seen in the final 1280x800 or 640x800 screenshots. Cards wrap cleanly at 640; the new Auto Review card and Bot actions card need no style overrides beyond the added radio/help spacing.
- `inbox-with-items-640x800.png` scrolls naturally; the history card starts below the viewport because two waiting cards come first. Text inside every card is intact.

## What is still unverified

- No live reviewer model call was run with a real API key. The reviewer path was tested with fake reviewer replies plus failure/timeout/missing cases; missing model in the built app returns null and waits by code path.
- Android was not run on a device or emulator; phone UI is covered by build/tests only, not screenshots.
- Phone-to-desktop live sync of `autoReview` and history source was not exercised against a real sync folder; serialization/deserialization is covered by code and unit tests.
- Desktop installers are built by CI on Windows; the Linux Xvfb Electron run does not exercise the Windows installer.
