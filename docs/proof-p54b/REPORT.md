# Piece 54b proof: stuck runs timeout and fall back

Date: 2026-12-27
Backup branch: `backup-before-p54b-stuck-run` at `005846e5939974b9481e58c19caa6d2156ef11d7`.
Versions: phone **1.47.0** (versionCode **72**); desktop **0.31.0**, tag `desktop-v0.31.0`.

## Root cause

`Agent.run` in `desktop/src/lib/agent.js` awaited `tools.run(call)` and `chatImpl(...)` with no timer. When `web_search` (Tavily `fetch`) or a helper/delegation call never resolved, the run stayed pending after the status line `Searching the web for ...`. There was no reply, no error and no end. Reproduction against the real desktop code path printed `tool STILL PENDING after 800ms` and `helper STILL PENDING after 800ms`.

Three related dead ends were fixed at the same time:

- Desktop main `runTurn` builds `ToolRunner` without same-chat helpers, so `spawn_agent`, `send_message` and `read_inbox` returned `Error: helpers are not available here.` and the model had no instruction to continue alone.
- `delegate_to_bot` for a missing bot returned only `Error: no active bot named ...`.
- `DelegationSession.delegate()` awaited `_publish()` before its timeout, so a hanging publish could block forever.

## What changed

- `desktop/src/lib/agent.js`: model calls time out at 50 s and tools at 70 s (`DEFAULT_MODEL_TIMEOUT_MS`, `DEFAULT_TOOL_TIMEOUT_MS`, options `modelTimeoutMs`, `toolTimeoutMs`). A timeout or thrown tool error becomes a plain failed result fed back to the model. Two timeouts of the same step end the run with a plain message naming the step, reason and `What I found so far`. Step-limit messages now list the last findings too. Empty model replies are rejected as plain errors and fall back to the next provider. `helperFallback` results add guidance that the main bot does that part itself.
- `desktop/src/lib/tools.js`: `fetchWithTimeout` covers `open_url` (30 s) and image fetch (90 s) for both fetch and body read. `ToolRunner.networkTimeoutMs` overrides the outer network timeout. Missing team/delegation and `no active bot named` return helper fallback results instead of dead-end errors.
- `desktop/src/lib/lrw-tools.js`: `fetchJson` uses AbortController plus Promise.race timer for fetch and body read (`networkTimeoutMs` or 30 s), returning `Web search timed out after N s.` or a Stripe timeout line on failure.
- `desktop/src/lib/delegation.js`: `_publish()` races `publish()` against a 5 s timer so a hanging save cannot block the run.
- `desktop/src/lib/prompt.js`: prompt rules say an unavailable or missing helper means the main bot does that part itself and says what changed.
- `app/src/main/java/com/corbin/pocketagent/Tools.kt`: same helper fallback text for phone `spawn_agent`, `send_message`, `read_inbox`, missing delegation and `no active bot named`.
- Versions and notes: phone 1.47.0 (versionCode 72), desktop 0.31.0, `CHANGELOG.md`, `ReleaseNotes.kt`, `desktop/src/lib/whats-new.js`, desktop version tests.

## Tests

- New `desktop/test/stuck-run.test.js`: **7 tests, 7 pass**.
  1. A tool that never resolves ends inside the timeout with a plain message.
  2. A helper call that never resolves times out twice and ends with the step name, reason and findings.
  3. Real `web_search` with a fetch that never resolves ends with `Web search timed out...`.
  4. A response whose body never finishes times out.
  5. Missing/unavailable helper returns fallback guidance and the main loop continues with its own web search.
  6. A model that never answers falls back to the next endpoint; an empty reply also falls back.
  7. A delegation publish that never resolves still completes after the publish timeout.
- Desktop full suite: **296 tests, 293 pass, 3 skipped, 0 fail**.
- Phone full suite: **530 tests in 60 classes, 0 failures, 0 errors, 0 skipped**.
- Electron GUI proof (`docs/proof-p54b/gui-results.json`): **7 checks, 0 failed**. Real desktop window on Xvfb with the real renderer, IPC, `Agent.run` and `ToolRunner`, against a local proof model server:
  - Unavailable helper: the run ended in 288 ms with a final answer, the step line showed `That helper is not available. The main bot does this part itself.`, and the chat had no `helpers are not available here` dead end.
  - Hanging model: the screen showed `Slow did not answer (too slow to answer). Switching to Fast and trying again.` after about 45 s, the next provider returned a final answer, and the send button was enabled again.
  - Screenshots: `helper-fallback-1280x800.png`, `model-timeout-fallback-1280x800.png`. The VM has no working font config, so text shows as boxes in the images; the checks above read the real DOM text.

## Still unverified

- No live Windows installer run on Windows; the installer and zip are built by CI on `windows-latest`.
- No real Tavily/Gemini network failure against a live provider was run here; hang and empty replies were simulated at the fetch/chat boundary of the real run loop.
- Phone UI was compiled and unit-tested, not run on a device or emulator.
