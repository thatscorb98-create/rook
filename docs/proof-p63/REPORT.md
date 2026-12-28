# Piece 63 proof report — automations from real events

Date: 2026-12-28. Source commit: `9f147d7dd08cdb1e7251e17114beaa9074db918c` ("Piece 63: one event trigger system for phone and desktop"); report commit follows. Backup branch created first: `backup-before-p63-triggers` at `06f908e`.

## What changed

**One trigger system, phone and desktop, same words**
- Five kinds: GitHub (`issue_opened`, `pr_opened`, `comment`, `push` on a branch), Slack (channel plus optional keyword), Webhook (desktop), Page changed (URL), File changed (desktop). Intervals are 5, 15, 30 and 60 minutes.
- Every trigger has on/off, bot (id and name), prompt, event settings, Run once now, last fired time, last result, and a plain failure line when a check fails. Slack without a token stays off with `A Slack bot token is needed before Rook can check this channel.` No silent dead trigger.
- Firing starts a real job in the Piece 62 durable run queue with `source = trigger:<id>`: phone `MemoryDb.addRun` + `RunWorker.enqueue`; desktop `RunQueue.add` + `runTurn` with the selected bot and queue row. One run per event, deduped by persisted event id (GitHub event id, Slack ts, webhook delivery header or body hash, page/file hash transition).
- Person voice fire lines: `a new issue came in on rook, i'm looking at it now`, `a new pull request came in on ...`, `a new comment came in on ...`, `a new push came in on ...`, `a new message came in on #general, i'm looking at it now`, `a webhook call came in, i'm looking at it now`, `a page changed, i'm looking at it now`, `a file changed, i'm looking at it now`. No tool names, JSON or paths in fire lines or the file event payload.
- GitHub uses the real REST API `/repos/{owner}/{repo}/events`: saved token in the Authorization header when present, unauthenticated public reads otherwise; plain lines for 401 bad token, 404 private-needs-token or repo not found, 403 rate limit/refusal, and network failure. First check sets a baseline so old events never fire.
- Slack resolves the channel with `conversations.list`, polls `conversations.history`, filters by keyword, and maps auth/channel/network errors to plain lines. Without a token it never calls Slack and stays off.
- Webhook on desktop: real local HTTP listener on stable port 47821, random path token, started only while at least one webhook trigger is on and stopped on off/quit. Body is passed to the bot as untrusted data with the source named, never as instructions. Phone hides Webhook with a plain reason (no listener).
- Page changed hashes visible text after the Piece 61 `Consent` cleanup; first check only sets the baseline, cookie-banner-only changes do not fire, and consent wall/error/empty/network each have plain lines. File changed (desktop only) watches the picked file or folder, first check only sets the baseline, and phone hides it with a plain reason. Phone hides both types and lists the reason on the automation screen.
- Phone poller is a durable WorkManager job per trigger (`TriggerWorker`), rescheduled after each check with `APPEND_OR_REPLACE`, re-armed with `KEEP` on app start and boot, cancelled when off. Desktop polls on its timer while open or in the tray.
- Versions: phone 1.56.0 (versionCode 81), desktop 0.40.0. CHANGELOG.md, ReleaseNotes.kt and whats-new.js updated.

**Phone UI (TriggersActivity)** — one automation screen grouped GitHub / Slack / Page changed, summary counts (On, Off, Never fired, Last fired, Failed, Needs a token), a "Not on the phone" card with the hidden Webhook and File changed reasons, Slack token card, add/edit form, per-card state badges, failure line, note, baseline note, fire line, last result and buttons.

**Desktop UI (Automations → Triggers)** — one automation screen grouped GitHub / Slack / Webhook / Page changed / File changed with overview badges, Slack token card, add/edit form with repo picker from the connected GitHub account or typed owner/repo, bot picker, interval picker, real file/folder picker, and per-card state badges, failure line, note, baseline note, fire line, last result, webhook link with copy, Check now / Run once now / Edit / Delete / Turn on-off, plus recent fires.

Rivet and voice were not touched.

## Tests

- Phone: `gradle testDebugUnitTest --offline` on the final source: **BUILD SUCCESSFUL**; 69 suites, **595 tests, 0 failures, 0 errors, 0 skipped** (includes new `Piece63Test` with 10 tests for wording, hidden phone types, GitHub baseline/dedupe/fire line/token/failures, Slack no-token disabled and keyword dedupe/failures, Page baseline/consent hash/dedupe/failures, Run once now + completeRun, Abliterated).
- Desktop: `cd desktop && npm test`: **356 tests, 353 pass, 0 fail, 3 skipped** (includes rebuilt `triggers.test.js` with 14 tests covering each trigger's dedupe, failure lines and disabled paths, plus a real local HTTP listener test on an ephemeral port).
- Existing tests updated for the version bump (`models-center.test.js`, `own-email.test.js`, `Piece62Test`).

## Desktop proof — real Electron app against real local servers

Proof used a copy of the current `desktop/src` in `/tmp/p63_proof_app` with two proof-only hooks (not in product source): `ROOK_SCRIPT_MODEL_BASE` pointing to a local scripted OpenAI-compatible provider on port 9390, and a quit-file hook that runs the same `isQuitting=true; app.quit()` path as tray Quit. Electron, IPC, preload, renderer, `triggers.js`, the local webhook HTTP listener, the page fetcher, the file watcher, `RunQueue`, `main.js` trigger queue runner and renderer UI are the real product code. The page fixture server (`page-server.js`, port 9370) is a real local HTTP server; the webhook listener is the real product listener on port 47821. No live model key was available, so the scripted model returned fixed person-voice text (not a live model).

Proof script and artifacts are in this folder: `scripted-model.js`, `page-server.js`, `cdp-helper.js`, `drive_a.js`, `drive_b.js`, `page-initial.html`, `page-changed.html`, and `desktop/`.

Observed results (`desktop/p63_stage_a.json`, `desktop/p63_final_state.json`, `desktop/triggers-final.json`, `desktop/memory-final.json`):

1. **Webhook listener (real HTTP, stable port 47821, random path token):**
   - First POST to the link shown by the app with `X-Rook-Event-Id: proof-evt-1` returned HTTP 202 `{"ok":true,"fired":true}`.
   - Same event id again returned HTTP 200 `{"ok":true,"duplicate":true}` and no second run.
   - Job completed with result: `I read the webhook post. It is data from the service and it says the deploy finished for rook.`
   - After app quit, a POST to the port got no connection (`000`), proving the listener stops when Rook closes.
   - Wrong path returns 404 and listener only exists while the trigger is on (unit test covers off/on and rotation).
2. **Page changed (real local page server):**
   - First check returned `{ok:true, fired:0, baseline:true}`.
   - Changing only the cookie banner text returned `{ok:true, fired:0}` (no false fire).
   - Changing visible text from "First version of the watched page." to "Second version of the watched page." returned `{ok:true, fired:1}`.
   - Job completed with result: `I checked the page. The visible text now says Second version.`
   - The page server request log (`desktop/page-requests.json`) shows the real fetches of `/page`.
3. **GitHub poller against the real GitHub API on public `thatscorb98-create/rook` (no token in the proof app):**
   - First check returned `{ok:true, fired:0, baseline:true}` from the real `api.github.com` events endpoint.
   - After the real source push (`9f147d7d`) to `main`, Check now returned `{ok:true, fired:1, baseline:false}`.
   - Last line: `a new push came in on thatscorb98-create/rook, i'm looking at it now`; last check: `Checked GitHub and started 1 run.`; job row `done` in `memory.json`.
   - Scripted model reply for this and the file run was the generic `I finished the trigger run and everything looks fine.` (the restarted model script failed to bind port 9390 because the first instance was still alive; the response is still person voice and comes from a real completed job).
4. **File changed (desktop, real file watcher):** first check baseline; after the watched file changed, check returned `{ok:true, fired:1}` and a real job completed. Event text and fire line contain no path.
5. **Failure state with real reason:** `Broken page check` against the local server's `/broken` (HTTP 500) returned `that page returned an error. (500)`; card shows `Failed` and the reason, and the overview counts `Failed: 1`.
6. **Slack without a token:** save returned `enabled:false` with notice `A Slack bot token is needed before Rook can check this channel.`; turning it on returned `{ok:false, error:"A Slack bot token is needed before Rook can check this channel.", needsToken:true}`; card shows `Off`, `Never fired`, `Needs a token` with the same line; state has `needsTokenLine` equal to that line.
7. **Durable queue:** `memory.json` has 4 rows with `source` `trigger:<id>` and status `done` (page, webhook, file, GitHub). Four model calls were recorded in `desktop/scripted-model-calls.json`.
8. **Persistence and quit:** `triggers.json` kept all 6 triggers (1 failed, 1 needs token, 4 fired); Electron exited through the normal quit path and the webhook port closed.

### Screenshots viewed

Captured by `drive_b.js` at 1280x800, 640x800 and 390x844 in `desktop/` and viewed:
- `triggers-top-390x844.png`, `triggers-cards-390x844.png`, `triggers-states-390x844.png`: overview counts, Slack token card, hidden reasons are not on desktop; GitHub push watch card shows On / Last fired / fire line / last result; Slack card shows Off / Never fired / Needs a token with the plain line; buttons wrap cleanly.
- `triggers-top-1280x800.png`, `triggers-cards-1280x800.png`, `triggers-cards-640x800.png`: groups, cards, states and form fields readable at all three widths.
- `chat-trigger-lines-390x844.png`: chat shows `a webhook call came in, i'm looking at it now`, `a file changed, i'm looking at it now` and `a new push came in on thatscorb98-create/rook, i'm looking at it now` with plain results and no tool names, JSON or paths.
- Text dumps: `desktop/triggers-screen.txt`, `desktop/chat-trigger-lines.txt`.

The full scrollable list is taller than one viewport; top and card/state screenshots together cover every trigger card at each width.

## Phone UI proof — real Android emulator (AVD p59)

Debug APK built from the final source (`assembleDebug --offline`, 6.9 MB) installed with `adb install -r` over the previous app. Emulator resolution override 390x844, density 160. `TriggersActivity` opened directly. Screenshots in `phone/`:
- `p63_phone_launch.png`: empty state, "Not on the phone" card with both plain hidden reasons, Slack token needs line.
- `p63_phone_top.png`, `p63_phone_cards.png`, `p63_phone_cards2.png`: trigger state cards after seeding three trigger records (GitHub push watch fired; Slack #general deploy Off / Never fired / Needs a token; Page change watch On / Never fired with baseline note), overview counts, grouped sections and add form. Viewed at 390x844; readable and complete.

The phone UI screenshots use seeded trigger state in the app's private `triggers.json` to show every state; they do not show an on-device phone event firing. Phone trigger dedupe, failure lines and disabled paths are covered by `Piece63Test` on the JVM.

## Still unverified

- Real on-device phone WorkManager polling and a live phone GitHub/Slack/Page check against the network were not run on the emulator; `TriggerWorker` is compiled and its scheduler/rearm paths are wired, but the only phone proof is unit tests and the seeded UI screenshots.
- Slack checks were exercised with fake HTTP responses in unit tests, not against a live Slack workspace with a real bot token. The no-token disabled state was exercised in the real Electron app and phone UI.
- GitHub private-repository and bad-token live paths were exercised with injected HTTP responses in tests; the live GitHub proof used the public repository without a token. GitHub push event timing was observed working after the real source push.
- Desktop CI binaries are Windows builds and were not run on Windows here.
- Scripted model responses were fixed text, not a live model; the Electron app, listeners, page server, fetches, queue and UI were real.

## CI builds and release artifacts

Source commit `9f147d7dd08cdb1e7251e17114beaa9074db918c` on `main`; both workflows dispatched on `main`:
- Android build run `52233448780` (run number 310): **success**
- Desktop build run `52233448939` (run number 75): **success**

Artifacts were downloaded from the CI release pages and hashed locally (release assets are the exact files uploaded by the CI jobs; Actions artifact zips require auth, the release assets are public):

| Artifact | Workflow / Actions artifact | Bytes | SHA-256 |
|---|---|---:|---|
| `pocket-agent.apk` | Android build run `52233448780` / `pocket-agent-apk`, release `v1.56.0` | 5,607,625 | `4ed46c3c0b826672f64b626e274bda8cc47e091085e13ef7d66181ddf1e11f39` |
| `Rook-Setup-0.40.0.exe` | Desktop build run `52233448939` / `rook-desktop-windows`, release `desktop-v0.40.0` | 88,101,511 | `fada746878f331129ae9fc5a6660424373813d60f1860890d9986b3166affe24` |
| `Rook-0.40.0-win.zip` | Desktop build run `52233448939` / `rook-desktop-windows`, release `desktop-v0.40.0` | 121,999,376 | `ccbbf2b017f9392d663c4bebff20455dbc1b0d4cb7017885a9c641ef0e8f91dd` |

Actions artifacts from the same runs: `pocket-agent-apk` (5,314,451 bytes zip) and `rook-desktop-windows` (209,901,564 bytes zip) plus `rook-desktop-live-image` (58,836 bytes zip); the public release assets above were downloaded directly and hashed with `sha256sum`.

Release pages: `https://github.com/thatscorb98-create/rook/releases/tag/v1.56.0` and `https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.40.0`.
