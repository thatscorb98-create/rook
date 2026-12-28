# Piece 61 proof report: long research runs end with a real answer

Date: 2026-12-28. Phone 1.54.0 (versionCode 79), desktop 0.38.0.
Backup branch: `backup-before-p61-research-run` at `76662a7` (local branch at the pre-Piece-61 commit).
Source commit with all Piece 61 changes: `d3f57132ef53406fdf6e5c8e3b1e3377d634d718`.
Workflow-removal commit: `3d5157d7be23e1e11dbcbb4d877da3ef02073404` (both CI builds ran on this commit).

## 1. Reproduction before fixing, and the real causes

There was no usable live model provider key in the proof VM. The reproduction used the real Electron
desktop app built from the pre-fix tree (`76662a7`) with a scripted OpenAI-compatible provider
(`docs/proof-p61/scripted-model.js`, mode `repro`) and a local fixture web server
(`docs/proof-p61/fake-web.js`) that serves the saved real consent-wall HTML snapshots. The Electron
app, `Agent`, `ToolRunner`, page-reading code, fallback code and renderer were real; only the model
replies and the local HTTP server were scripted. Evidence is in `docs/proof-p61/repro-before/`.

The exact prompt was sent in the desktop app:

> Find 5 auto repair shops in Cleveland. Use 3 helpers plus a combiner: each helper checks different shops and a combiner merges what they found. If a helper fails or a page cannot be read, retry once. If a shop still cannot be checked, say plainly which shop you could not check and why. End with a table of the 5 shops with what you could verify.

Observed failure and real strings:

- **Main bot quit at the step limit with no answer.** `docs/proof-p61/repro-before/chat.txt` ended with
  `i hit my step limit, so i'm stopping here with what i found.` followed only by raw page dumps. Origin:
  old `desktop/src/lib/agent.js:267` returned
  `` `i hit my step limit, so i'm stopping here with what i found.\n\n${findingsText(found)}` ``.
  The phone had the same shape at old `app/src/main/java/com/corbin/pocketagent/Agent.kt:329`:
  `"i hit my step limit, so i'm stopping here with what i found. Nothing was confirmed yet."` and a time
  limit string at line 340: `"I stopped after the time limit of ... s. What I found so far: ..."`.
- **A failed model turn produced no answer at all.** The first prompt in the repro chat returned
  `I could not get an answer from any model. Last reason: Scripted proof model gave an empty reply.`
  Origin: old `desktop/src/lib/fallback.js:88` builds
  `` `I could not get an answer from any model. Last reason: ${who} gave ${why}.` `` from the
  `empty reply` classification in old `desktop/src/lib/agent.js:208` (`${who} gave an empty reply.`).
- **Cookie/consent walls were handed to the model as page text.** Old `desktop/src/lib/tools.js:55`
  `stripHtml` removed tags only and old `open_url` at line 360 returned
  `Visible text:\n${text.slice(0, 3000)}` with no consent removal or fallback. In the repro model calls
  (`docs/proof-p61/repro-before/model-calls.json`): Midas returned
  `Title: Midas Is the Best | Auto Repair &amp; Service Done Right` and
  `JavaScript has been disabled in your browser...` nav text; Quantcast returned
  `Quantcast - Do Not Process My Personal Information...`; Firestone returned
  `Cookie bsro.cp-fcac is absent! Doing rdirect...`; OneTrust returned
  `Skip to main content The speed of AI adoption...`. Phone old `Tools.kt:1328` returned
  `URL: ...\nTitle: ...\nVisible text:\n${info.text.take(1200)}` with no consent cleanup either.
- **No retry path for a consent wall.** `docs/proof-p61/repro-before/web-requests.txt` shows only
  `/page/midas`, `/page/quantcast`, `/page/trustarc`, `/page/onetrust`, `/page/firestone` repeated;
  no `?print=1`, reader or fallback request was ever made.
- **Helpers could die with an error and no usable partial result.** Old phone `Team.kt` (same base
  commit) called `fail(clean, taskId, lastError.message ?: "unknown error")` on a provider error and
  returned nothing to the main bot. The step-cap path delivered plain prose
  `"Helper '$clean' reached its step cap of $stepCap steps. Partial result: $text"` and the timeout
  path `"Helper '$clean' ran out of time after ${timeCapMs / 1000} s. Partial result: ..."` without a
  partial marker the main bot could rely on. On desktop there was no same-chat helper runtime at all:
  old `desktop/src/lib/tools.js` had no `spawn_agent`/`read_inbox`, old `prompt.js` said same-chat
  helper agents were unavailable, and old `desktop/src/lib/agent.js` had no planning or final-answer
  tool.
- **No budget or finish signal.** Old tool lists had no `plan_run` and no `final_answer`; the run
  could only stop at the machine step cap or after a free-text answer.

## 2. What changed, file by file

### Page reading / consent cleanup

- **`desktop/src/lib/consent.js` (new):** shared consent rules for desktop. `cleanHtml` removes
  scripts, styles, comments, consent elements and iframes, and accept/close buttons by common CMP
  markers (`onetrust`, `cookiebot`, `qc-cmp`, `truste`, `didomi`, `cookieyes`, `gdpr`, `consent`,
  `aria-label` patterns such as "cookie"/"privacy"/"consent", accept/reject/close labels);
  `cleanText` drops consent-only lines; `looksLikeConsentWall` detects leftover wall text;
  `withPrintParam`, `withReaderParam`, `consentWallNote`.
- **`desktop/src/lib/tools.js`:** `stripHtml` now runs `Consent.cleanHtml`/`cleanText` and decodes
  title entities; `open_url` detects a raw or cleaned wall, retries the same URL's print view, then
  reader view, then a plain reader URL (`https://r.jina.ai/<url>`); a readable fallback returns a
  page with the plain note `Note: the live page wanted a cookie accept, so I read the print view instead.`;
  if nothing readable remains it returns `Error: could not read <url>, consent wall...`. Added
  `plan_run` and `final_answer` tools; spawn attempts are capped by the plan.
- **`app/src/main/java/com/corbin/pocketagent/Consent.kt` (new):** Kotlin mirror of the overlay
  removal, text cleanup, wall detection, print/reader URL helpers and plain note.
- **`app/src/main/java/com/corbin/pocketagent/Jobs.kt`:** `BackgroundWeb` refactored (`RawFetch`,
  `fetchRaw`); page fetches retry the same URL's print view, reader view and reader URL on wall,
  blocked or short pages; raw wall detection; returns `could not read $url, consent wall` when no
  readable text remains; `htmlToText` uses `Consent`.
- **`app/src/main/java/com/corbin/pocketagent/Tools.kt`:** mirrors desktop `open_url` consent
  cleanup, print retry, plain note and wall error; `read_page` wall guard; adds `plan_run` and
  `final_answer`, and caps helper spawns by the plan.

### Helpers, main bot, planning and finish

- **`desktop/src/lib/agent.js`:** tracks `found`, failed pages and `stepBudget`; adds
  `PARTIAL_PREFIX`, `partialAnswer` and `visibleAnswer`; intercepts `final_answer` as a direct
  finish; `plan_run` sets the step budget; at the step limit calls `finalAnswerNow()` and otherwise
  falls back to a partial answer with `What I could not check`; provider errors, empty answers and
  blank final replies return a non-empty partial/answer instead of an error with nothing.
- **`desktop/src/lib/team.js` (new):** JS `AgentTeam` with background helper jobs. A helper that hits
  its step cap, provider error or timeout returns what it found, marked partial; the main bot gets
  the partial text with its origin and keeps going; retries are allowed once, and partial results are
  not retried. `reportBlock` shows `partial result —` and `N of M helpers came back with a real source.`
  `findingLine` strips duplicate raw URLs and picks readable visible text.
- **`desktop/src/lib/prompt.js`:** removed the "no same-chat helper agents" rule; added desktop
  helper, `plan_run`/`final_answer`, consent-wall, partial-finding and answer-now rules; added
  `helperSystem(name, brief, depth, memoryBlock, base)`; helper prompt starts `You are helper '<name>'`.
- **`desktop/src/main/main.js`:** wires the real `AgentTeam` into `runTurn`, creates helper agents
  with `Prompt.helperSystem`, maxSteps 10 and `notePartial`, passes team/depth/agent name into the
  main runner, uses `Agent.visibleAnswer` for the final text and appends the team report block.
- **`desktop/src/lib/steps.js`:** labels/notes for `plan_run` and `final_answer`; plain cookie note
  `That shop's site wanted a cookie accept, i skipped it.`; plain print-view note; helper partial
  progress note `helper 1 and helper 2 stopped early, so i used what they already found`; helper
  finished notes strip the raw `Helper 'x' finished:` prefix.
- **`app/src/main/java/com/corbin/pocketagent/Agent.kt`:** adds `plan_run`/`final_answer` rules,
  `PARTIAL_PREFIX`/`visibleAnswer`, `found`/`failedPages`/`stepLimit`, `partialAnswer` and
  `finalNow` (real answer first, then `What I found so far:` / `What I could not check:`), provider
  error/empty reply partial fallback, `final_answer` finish interception and plan step budget.
- **`app/src/main/java/com/corbin/pocketagent/Team.kt`:** provider error with a partial yields
  `Helper 'x' returned a PARTIAL result (provider error: ...). Partial result: ...`; step cap and
  timeout results are marked partial; retry refuses partial results; `reportBlock` shows
  `partial result —`; `findingLine` cleaned.
- **`app/src/main/java/com/corbin/pocketagent/StepRules.kt`:** `plan_run`/`final_answer` labels and
  result lines; plain cookie and print-view notes; plain helper partial voice.
- **`app/src/main/java/com/corbin/pocketagent/MainActivity.kt`:** strips the internal partial prefix
  via `Agent.visibleAnswer(finalText)` before showing the reply and appending the team report.

### Versions, notes and test data

- **`desktop/src/lib/whats-new.js`**, **`desktop/package.json`**, **`desktop/package-lock.json`**:
  desktop 0.38.0 and bundled What's new notes.
- **`app/build.gradle.kts`**, **`app/src/main/java/com/corbin/pocketagent/ReleaseNotes.kt`**: phone
  1.54.0 (versionCode 79) and bundled release notes.
- **`CHANGELOG.md`**: 1.54.0 entry with root causes, changes, tests, proof and versions.
- **`desktop/test/fixtures/consent/{midas,onetrust,trustarc,quantcast,firestone}.html.gz` + `README.md`**:
  real rendered consent-wall HTML snapshots captured from the live sites on 2026-12-28 with the CMP
  overlays present (OneTrust, Quantcast Choice, TrustArc, Firestone cookie notice).
- **`desktop/test/piece61.test.js` (new, 7 tests)** and **`app/src/test/java/com/corbin/pocketagent/Piece61Test.kt`
  (new, 8 tests)**: real snapshot stripping, consent cleanup/URL helpers, `open_url` print fallback
  and plain consent skip, partial helper results on step cap/provider error, step-limit answer,
  provider error/empty reply/blank final never empty, `plan_run` budget + `final_answer` finish, and
  plain person voice. Updated `desktop/test/agent.test.js`, `desktop/test/piece57.test.js` step-limit
  expectations and version assertions in `models-center.test.js`/`own-email.test.js`.
- **`docs/proof-p61/`**: `fake-web.js`, `scripted-model.js`, `repro-before/` evidence,
  `proof-after/` chat log and screenshots, and this report.

Same behaviour on phone and desktop: the same consent rules, tools (`plan_run`, `final_answer`,
helper spawn/read), partial-helper rules, step-limit answer rules and plain notes are implemented in
both codebases and covered by mirrored tests. The two apps do not share runtime code for this area
(JS vs Kotlin), so parity is by matching rules and mirrored tests, not one shared module.

## 3. Tests and results

- **Desktop unit tests:** `cd desktop && npm test` -> 344 tests, 341 pass, 0 fail, 3 skipped.
  Includes `piece61.test.js` (7 tests), all passing.
- **Phone unit tests:** `gradle -p . testDebugUnitTest --no-daemon` -> BUILD SUCCESSFUL, 578 tests,
  0 failures, 0 errors, 0 skipped. Includes `Piece61Test` (8 tests), all passing.

## 4. End-to-end desktop proof

The exact prompt was run in the fixed Electron proof app (real app/tools/agent/team renderer, copy of
the desktop source with only the endpoint base overridden to the scripted provider). Real vs scripted:

- **Real:** Electron app, renderer and chat UI, `Agent`, `ToolRunner`, `AgentTeam`, consent stripping,
  page fetch/fallback logic, progress notes, final-answer interception, retry and team report.
  Fixture pages are the real saved consent-wall HTML snapshots; `?print=1` is served by the local
  fixture server with synthetic Cleveland shop text for the five fixture pages.
- **Scripted:** the OpenAI-compatible model responses (`docs/proof-p61/scripted-model.js`). The
  scripted flow intentionally makes helper1 hit its step limit on the Midas fixture, helper2 get an
  HTTP 500 provider error after the TrustArc fixture, helper3 read Quantcast, helper4 handle the one
  retry on Firestone, and the main bot plan `helpers:4, steps:12`, read the inbox, open OneTrust and
  call `final_answer` with the table. No live provider key was available, so real model reasoning
  over real sites was not run.

Result in `docs/proof-p61/proof-after/chat.txt`: progress notes stayed plain (`i will split the shops
across three helpers and combine what they find`, `i'm asking helper 1 to check the midas shop`,
`helper 1 and helper 2 stopped early, so i used what they already found`, `helper 1 hit its step
limit and helper 2 stopped on a provider error, so i kept their partial findings...`,
`helper 4 says firestone complete auto care lists an oil change at $64.99 and is open seven days`,
`that shop's site wanted a cookie accept, so i read its print view instead`). The final reply opened
with the answer, contained a real five-row table (Midas, OneTrust, TrustArc, Quantcast, Firestone)
with what was verified and how, a plain `What I could not check and why:` paragraph, and a
`Team findings` block where helper1 and helper2 are `partial result —` and all 4 helpers report a
real source. No consent-wall text or raw `we value your privacy` text leaked into the reply.

Screenshots looked at and fixes made after viewing:

- `proof-after/progress-1280x800.png` (top of chat with prompt and first notes).
- `proof-after/progress-notes-1280x800.png` (all progress notes, including helper trouble and the
  cookie print view, above the final answer). Fix: first captures were blocked by the fresh-profile
  "What's new" modal; the proof driver now closes it. A helper normal note first read
  `helper 4 says helper 'helper4' finished:...`; `Steps.helperReport` was fixed to strip that raw
  prefix and to summarise all partial helpers in one plain note. The print-view retry first did not
  appear as a plain progress note; added the note line and `StepRules.resultNote` wording.
- `proof-after/final-answer-1280x800.png` (notes + final answer intro + table top). Fix: first
  capture used a too-broad scroll selector and duplicated the top view; switched to the smallest
  element containing the answer.
- `proof-after/table-1280x800.png` (full four-column, five-row table, what-could-not-check paragraph
  and sources). Table rendered correctly after Team finding-line cleanup.
- `proof-after/team-findings-1280x800.png` (Team findings with `partial result —` for helper1 and
  helper2, clean findings for helper3/4, `4 of 4 helpers came back with a real source.`). Fix: first
  version repeated raw URLs and picked navigation text from the snapshot; `Team.findingLine` was
  fixed to strip links and prefer the cleaned visible text.
- `proof-after/progress-cookie-retry-1280x800.png`, `proof-after/chat.txt`, and the before-fix
  `repro-before/step-limit-1280x800.png`, `chat.txt`, `model-calls.json`, `web-requests.txt`.

## 5. CI releases and artifacts

Both release builds ran through real GitHub Actions on commit `3d5157d7be23e1e11dbcbb4d877da3ef02073404`:

- **Android build:** run **52224155586**, success. Tag `v1.54.0`, target `3d5157d7`.
  - `pocket-agent.apk` - 5,553,229 bytes - sha256
    `b61b4b1c818463b7d1666e2d47ce3248ed920e41df0a83ee1dffd5d78ee39768` (recomputed locally,
    matches GitHub release digest).
- **Desktop build:** run **52224159284**, success. Tag `desktop-v0.38.0`, target `3d5157d7`.
  - `Rook-Setup-0.38.0.exe` - 88,086,788 bytes - sha256
    `7caabfa9d32459e0cd2cb76cdc04eba9a43933d5ed60720d2cced8d5cb35b41b` (recomputed, matches digest).
  - `Rook-0.38.0-win.zip` - 121,982,110 bytes - sha256
    `da55117e8ec0e5ac9d24bd47f4d1a1c361470b3175fd10f03e12b8d649e9efe2` (recomputed, matches digest).
- Temporary source-push workflow run **52224094139** succeeded; the extra Android run on its
  workflow commit (**52224091626**) was cancelled. Source commit `d3f57132` was produced by that
  workflow; workflow removed in `3d5157d7`.

## 6. Still unverified

- **No live model provider key:** the proof used scripted model responses. Real model quality and
  real provider failures on a long research run were not exercised end to end. The fake print views
  use synthetic shop names/prices for the three CMP-vendor fixture pages (OneTrust, TrustArc,
  Quantcast); the real snapshots themselves are real consent pages and were used to test/carry
  consent stripping. The scripted model's table is therefore not a real research result about
  Cleveland shops.
- **No live remote pages during the fixed run:** fixture pages were served locally from the saved
  snapshots; no live requests to the real Cleveland shop sites were made in the proof.
- **Real Windows machine:** the built NSIS installer was not installed over an existing Rook install
  and the real Windows UI/updater was not exercised; only CI build, artifact download and sha256
  recomputation were verified.
- **Real Android phone:** the release APK was not installed on a device; phone behavior is covered
  by unit tests only. No phone screenshots for Piece 61 were captured. Phone and desktop parity is
  verified by mirrored unit tests and matching code rules, not by running both UIs side by side.
- **Visual proof scope:** screenshots are desktop Linux Electron at 1280x800 only; 640-wide layout
  and phone UI layout were not visually reviewed for this piece.
