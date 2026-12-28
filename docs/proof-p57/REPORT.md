# Piece 57 proof report: Rook sounds like a person working

Date: 2026-12-28
Backup branch: `backup-before-p57-person-voice` at `ffe63cb`
Phone: `1.50.0` (versionCode `75`)
Desktop: `0.34.0`

## What changed

- **Progress notes in Rook's own voice.** The model can add one short lower-case `note` field to any tool call (desktop `agent.js` `noteFrom` / `Steps.cleanNote`; phone `Agent.kt` / `StepRules.cleanNote`). The chat shows that note under Rook's avatar with a quiet `working` marker and no bubble border. Consecutive calls merge by group (three web calls get one note), and a live `NoteGate` limits non-helper notes to at most one every three steps. If the model gives no note, `fallbackNote` / `StepRules.progressNote` uses human fallback words (`looking that up`, `writing this up for you`, `saving that`).
- **Helper calls sound like a coworker.** Spawn and bot calls become `i'm asking helper 2 to check the opening hours`; inbox/join results become `helper 2 says two of them are closed on sundays`. A missing helper or failed hand-off becomes `no helper for that, i'll do it`. Visible text never contains `delegat*` or `helper is not available`.
- **Quiet raw view.** Desktop `addStep` renders `.note-row` with avatar `R`, `.note-text`, `.note-working`, a tiny `...` button, and an empty hidden `<pre>`. Phone `item_step.xml` adds `stepWorking` and `ChatAdapter` renders `UiItem.Step.note` only; the raw call fills in on tap. Raw text is not in the default DOM, is selectable/copyable when opened, and starts closed for each step with no reload persistence.
- **Plain final/failure words.** Step-limit and repeated-timeout stops on desktop are one plain line plus partial findings. Failed steps show `that hit a wall, so i'm trying another way` and the partial result, with no stack trace, code block or tool summary.
- **Shared prompt wording.** The same personality, helper and final-answer paragraphs were added to desktop `prompt.js` and phone `AgentPrompt.SYSTEM` in `Agent.kt`.
- **Piece 55 kept.** `stepLabel`, markdown tables, file cards and the rendered viewer are unchanged. The old `Show command` link is replaced by the quiet `...` control.

## Files

- Desktop: `src/lib/steps.js`, `src/lib/agent.js`, `src/lib/prompt.js`, `src/main/main.js`, `src/renderer/app.js`, `src/renderer/styles.css`, `src/lib/whats-new.js`, `package.json`, `package-lock.json`, tests `test/piece57.test.js`, updated `test/agent.test.js`, `test/stuck-run.test.js`, `test/models-center.test.js`, `test/own-email.test.js`.
- Phone: `Agent.kt`, `StepRules.kt`, `MainActivity.kt`, `ChatAdapter.kt`, `Session.kt`, `ReleaseNotes.kt`, `res/layout/item_step.xml`, `app/build.gradle.kts`, test `Piece57Test.kt`, and a thread-safe call counter in `Piece30Test.kt`.
- Docs: `CHANGELOG.md`, `docs/proof-p57/`.

## Tests

- Desktop: `npm test` -> 317 tests, 314 pass, 0 fail, 3 skipped. New `piece57.test.js` 6/6 covers: multi-step run notes with zero machine text; raw starts closed and is real call JSON; helper ask/report with no `delegat`; missing helper replaced; failed step plain sentence + partial result; merge rule and phone/desktop wording parity.
- Phone: `gradle testDebugUnitTest` -> 551 tests in 63 classes, 0 failures, 0 errors, 0 skipped. New `Piece57Test` 6/6 mirrors the same six cases.
- CI note: `Piece30Test.reportBlockShowsEveryFindingLinksAndSourceCount` failed on CI twice because its helper callback counted calls in an unsynchronized list while helpers ran concurrently. Changed the test's call counter to synchronized access; local full suite and Android CI run `52202375315` then passed all 551 tests.

## Electron GUI proof

Proof app copy `/tmp/p57_gui_app` (current desktop source, safeStorage stub for the headless proof VM), fresh `/tmp/p57home`, Xvfb `:99`, real renderer `handleEvent` and the same shared `Steps.planNotes` output. Driver: `docs/proof-p57/probe.js`. Results in `docs/proof-p57/gui-results.json`.

- 8 checks, 0 failed.
- Checks passed: shared note plan narrated the multi-helper run; five notes under bot avatar with one `working` marker; final answer starts with plain line and keeps the markdown table (4 rows); default DOM has no JSON, tool name, path, command, `Show command` or `delegat`; raw view starts closed with empty text and a `...` control; raw opens the real copyable call (`user-select: text`) while another step stays closed; raw closes again; failure step reads as a plain sentence with partial table and no stack/error text.
- Screenshots captured and viewed at 1280x800 and 640x800: `run-*` (narrated multi-helper run with working marker), `final-*` (plain first line + table), `raw-*` (expanded raw call), `failure-*` (failed step plain sentence + partial result).
- Fix found by viewing screenshots: when raw opened, the raw box was a flex sibling of the note text and squeezed the note into one-character lines. Moved `.note-raw` inside `.note-body` with `flex: 0 0 100%; width: 100%`; re-ran probe (8/8) and re-viewed 1280 and 640 screenshots. The raw call now sits under its note and text stays readable.

## Unverified

- No real Android device/emulator run; phone UI proof is unit tests plus Kotlin compile, not a screenshot of the Android screen.
- No live model run through a real provider in this proof VM; notes were generated through the shared real note planner and real Electron renderer event handler, not a real model API response.
- Main chat desktop spy can still show a separate handoff card from the memory/hand-off path for old saved hand-offs; new live step notes and handoff line wording were checked in code and renderer events, not a live multi-bot delegation end to end.

## Release

- Desktop release `desktop-v0.34.0` (CI run `52200993897`, source `a51b7b8`):
  - `Rook-Setup-0.34.0.exe`: 88,066,138 bytes; sha256 `664f2db8a3fb29a3a8ade467fc85bc4e12a9bf28076f543db67c99d04ecc6a65`
  - `Rook-0.34.0-win.zip`: 121,955,359 bytes; sha256 `27551cc73f33dd13863fe34ca9a4119c88c7a0a60c144e82c75364bb0974d3eb`
- Phone release `v1.50.0` (CI run `52202375315`, commit `b890cc4`, includes the test-only race fix):
  - `pocket-agent.apk`: 5,512,389 bytes; sha256 `51c5c0a85e503dc34b79b8cf9b1fb0c11b956c6cf10499ae5f5ffa51d918200f`
