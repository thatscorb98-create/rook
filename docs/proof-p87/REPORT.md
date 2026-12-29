# Piece 87 — Teach by recording proof report

Date: 2026-12-29
Production commit on `main`: `0a6d6fce5b78b153765fcfd7504717eb4741fb7f`
Backup branch before edits: `backup-before-p87-teaching` at `a1d58b6d69d4af37005455708bd89df84d851656` (verified on origin).

## What was built

- **Record button** in Rook's chat on desktop and phone, in the existing cream-card / navy-outline look. While recording, every real tool action is captured as a draft step with the tool, its exact inputs, the tool result, and one plain short line in Rook's words. Stop and save asks for a routine name and one-line description and saves the routine in the bot and channel where recording started.
- **Routines screen** on desktop and phone, scoped to the current bot and channel. Every step shows its plain line, tool, recorded result and inputs. Inputs can be edited, the plain line can be changed, steps can be moved up/down or deleted, and any input can be marked **Ask at run time** with its own prompt. The screen states plainly that a recorded routine is a fixed list of steps with fixed inputs and does not understand the job.
- **Replay** when the bot is asked in plain words such as “do the thing I showed you” or by routine name. It runs the fixed steps in order through the app's own tool runner, checks each result, and writes plain chat lines such as `step 2 of 5: opening the file`, never raw tool text or JSON. It stops with a clear plain message on a failed step, a missing asked-for value, or any step that needs a fresh approval.
- **Fresh approval fence**: replay only runs clearly read-only tools (`list_*`, `read_*`, `get_*`, `search*`, `web_search`, `recall`, `open_url`, `open_file`, `describe_screen`, `check_*`, `find_*`, `lookup_*`, `peer_bot`, `plan_*`, `which_machine`, `read_inbox`, `use_skill`). **Payments, sends, deletes, posts, uploads, writes, commands and any other action that changes the world always stop before running and need a fresh approval on replay.** It never repeats them on its own.
- **Storage, sync and channel fence**: routines live in the existing memory store (desktop `memory.json` schema 20 `taughtRoutines`; phone SQLite DB 38 table `taught_routines`) and sync through the existing encrypted memory sync with a new `routines` kind. A routine records its `botId` and `channelId`; it is listed and matched only in that same bot and channel.
- **Abliterated mode**: routines are off. Nothing is listed, recorded, saved or synced.

## Live proof on this machine (desktop, real model key)

Run on this machine with the baked keys from the published desktop 0.65.0 build extracted to `/tmp/p86_keys` (outside the repo; never printed) and fresh isolated data folders `/tmp/p87_live_data` and `/tmp/p87_live_docs`. Model reported by the app: `Gemini (gemini-3.5-flash-lite)`. No state was hand-written: channels `Main` (id 1), `Court case` (id 2) and `Finances` (id 3) and files `notes.txt` / `notes2.txt` were seeded through the app's own memory library and docs folder.

### 1. Real recorded job

Command:

```bash
ROOK_KEYS_DIR=/tmp/p86_keys ROOK_DATA_DIR=/tmp/p87_live_data ROOK_DOCS_DIR=/tmp/p87_live_docs \
node src/headless/cli.js send --bot Rook --channel "Main" --record --json \
  --message "List the files in Rook's folder, then read the file notes.txt and tell me the exact words in it. Use only list_files and read_file and do not call any other tools."
```

Exit code 0. Real reply:

> The files in Rook's folder are `notes.txt` and `notes2.txt`. The exact words in `notes.txt` are:
>
> First note from the live proof.

The draft routine recorded by the live turn (saved in `docs/proof-p87/record.json`):

```json
[
  {
    "id": "s1",
    "tool": "list_files",
    "args": {},
    "result": "notes.txt (31 bytes)\nnotes2.txt (32 bytes)",
    "line": "listing files",
    "ask": {}
  },
  {
    "id": "s2",
    "tool": "read_file",
    "args": {"name": "notes.txt"},
    "result": "File: notes.txt\nFirst note from the live proof.",
    "line": "reading the file notes.txt",
    "ask": {}
  }
]
```

Saved as routine id 1, `Read my notes file`, description `Lists the files and reads the notes file`, bot `Rook`, channel `Main` (`docs/proof-p87/save.json`).

### 2. Channel fence (real list and real replay)

- `routines list --bot Rook --channel "Main" --json` -> exit 0, returns routine 1 in `Main` (`docs/proof-p87/list-main.json`).
- `routines list --bot Rook --channel "Court case" --json` -> exit 0, `{"routines":[]}` (`docs/proof-p87/list-court.json`).
- `routines replay --id 1 --bot Rook --channel "Court case" --json` -> exit 1, message `No routine with id 1 in this channel.` (`docs/proof-p87/replay-court.json`). Nothing ran in Court case.

### 3. Real replay before the edit

`routines replay --id 1 --bot Rook --channel "Main" --json` -> exit 0:

```
step 1 of 2: listing files
step 2 of 2: reading the file notes.txt
Routine "Read my notes file" finished.
```

(`docs/proof-p87/replay-before-edit.json`.)

### 4. Real step edited, then real replay after the edit

Edited step 2's file-name input to `notes2.txt` and marked that input asked-for at run time with prompt `Which file should I read?`:

```bash
node src/headless/cli.js routines edit-step --id 1 --bot Rook --channel "Main" --step 2 \
  --args-file args.json --ask-file ask.json --json
# args.json: {"name":"notes2.txt"}
# ask.json:  {"name":"Which file should I read?"}
```

Exit 0 (`docs/proof-p87/edit-step.json`). Step 2 after the edit:

```json
{
  "id": "s2",
  "tool": "read_file",
  "args": {"name": "notes2.txt"},
  "result": "File: notes.txt\nFirst note from the live proof.",
  "line": "reading the file notes2.txt",
  "ask": {"name": "Which file should I read?"}
}
```

Replay with input `{"name":"notes2.txt"}` -> exit 0:

```
step 1 of 2: listing files
step 2 of 2: reading the file notes2.txt
Routine "Read my notes file" finished.
```

(`docs/proof-p87/replay-after-edit.json`.) The real tool runner read `notes2.txt`; the old file `notes.txt` was not used for step 2.

Replay without the asked-for input -> exit 1:

```
step 1 of 2: listing files
step 2 of 2: reading the file notes2.txt
Replay stopped at step 2 of 2: it needs a value for Which file should I read?. Nothing was done.
```

(`docs/proof-p87/replay-missing-input.json`.)

### 5. Real replay stopping at an approval

A second saved routine id 2, `Pay invoice proof` (channel `Main`), holds two steps: `list_files` then `stripe_payment_link` with amount 3 and description `Rook routine approval proof` (`docs/proof-p87/pay-save.json`). Replay -> exit 3:

```
step 1 of 2: listing files
step 2 of 2: creating a payment link for $3.00
Replay stopped at step 2 of 2: creating a payment link for $3.00 always needs a fresh approval. Nothing was done.
```

(`docs/proof-p87/replay-approval.json`.) The Stripe tool was never called; no payment link was created.

## Desktop UI proof

Script: `docs/proof-p87/desktop_proof.js`. Result: `docs/proof-p87/desktop-result.json`, log `docs/proof-p87/desktop-state.log`.

Real Electron app with real renderer and IPC in an isolated config folder. The routine was seeded through the app's own `MemoryService` from the live recorded steps, with step 2 edited through `Routines.editStepArgs` and the asked-for prompt set. Checks passed: Record button text `● Record`; clicking it through the real button/IPC made recording active and showed `■ Stop and save`; clicking again with no actions stopped with 0 steps and saved nothing; Routines screen showed routine `Read my notes file`, both steps, the edited `notes2.txt` input, the asked-for checkbox and prompt, the honest-limit note and the approval note; switching to `Court case` showed the empty state, no Main routine and API count 0.

Screenshots in `docs/proof-p87/shots/` (all real 1280x800 or 390x800 pixel files, layout problems **0**):

| File | Size |
| --- | --- |
| `chat-record-button-1280x800.png` | 1280x800 |
| `chat-recording-active-1280x800.png` | 1280x800 |
| `routine-screen-1280x800.png` | 1280x800 |
| `routine-screen-second-channel-1280x800.png` | 1280x800 |
| `chat-record-button-390x800.png` | 390x800 |
| `routine-screen-390x800.png` | 390x800 |

## Phone UI proof

Script: `docs/proof-p87/run_phone_proof.py`, emulator script `docs/proof-p87/emulator_script.sh`, result `docs/proof-p87/phone/phone-result.json`. Workflow run `52610262653` success on the real proof APK built from Piece 87 commit `143a67d` (before the release version bump); proof files were committed in `fc576a0`.

Real Android API 35 emulator at 1072x2321 density 440 (about **389.8 x 844 dp**, i.e. 390 dp wide). The proof APK was built from the Piece 87 branch (no live provider calls). One taught routine with the same live-recorded steps (edited step 2 and asked-for prompt) was seeded into the real SQLite DB schema 38 created by the app; the UI was driven by real taps. Checks passed:

- Chat: `● Record` and `Routines` both visible at 183.2 x 41.9 dp, bounds inside 1072 px width; Record and Routines do not overlap each other or the input bar (`overlapButtons=false`, `overlapInputBar=false`, overflow 0).
- Tapping Record showed `■ Stop` with the same non-overlapping layout; tapping again with no actions returned to `● Record` with no routine saved.
- Routines screen for `Rook in Main`: title, routine name, `Step 1 of 2`, `Step 2 of 2`, `reading the file notes2.txt`, edited input `notes2.txt`, `Ask at run time`, prompt `Which file should I read?`, honest-limit note and fresh-approval note all present; visible buttons 48.0 dp high, no button overlaps, overflow 0.
- Court case Routines screen: `No recorded routines in this channel yet`, no Main routine, overflow 0.

Screenshots in `docs/proof-p87/phone/shots/` (all 1072x2321):

- `chat-record-button.png`
- `chat-recording-active.png`
- `routine-screen.png`
- `routine-screen-second-channel.png`

## Automated tests

- **Desktop**: `cd desktop && npm test` -> **584 tests, 581 pass, 0 fail, 3 skipped** (exit 0). Running with no live keys in the test environment; the 3 known skips are:
  1. `live generate through desktop make_image saves a real picture` — skipped unless `ROOK_LIVE_IMAGE_SMOKE=1`.
  2. `smoke: real Normal model reply through the app code path` — skipped because no Normal keys were set for the test run.
  3. `smoke: real Abliterated model reply through the app code path` — skipped because no `KITANI_API_KEY` was set.
  Piece 87 focused tests in `desktop/test/piece87.test.js`: 8 tests, all pass — step list round trip through memory and real sync engine (including channel, args, result, line, ask), edit/ask/resolve/delete/reorder, approval stop with Stripe and Slack never called, plain-word lines and failure stop without raw tool text, channel fence list/match, headless recording capture, CLI save/edit/list/replay fence, CLI approval exit code 3 and Abliterated off.
- **Android**: `gradle testDebugUnitTest --no-daemon --console=plain` on the final version (1.82.0, versionCode 107) -> **BUILD SUCCESSFUL**, `TEST_SUMMARY files=94 tests=796 failures=0 errors=0 skipped=0`, exit 0 (CI run `52611555205`, commit `48a0ed9`). `Piece87Test.kt` has 6 tests: step list round trip/edit/delete/reorder/ask, JSON round trip and sync kind carrying channel and steps, channel fence, plain-word lines, replay read-only steps in order and stop at approval before calling risky tools, missing asked-for input stops before the tool and names the prompt.
- Fixed while verifying on CI: `Piece87Test.kt` called `assertTrue` on the Unit-returning `deleteTaughtRoutine`; corrected to call it and assert the routine is gone, with no assertion weakened.

## Honest limits and unverified items

- A recorded routine is a fixed list of steps with fixed inputs. It does not understand the job and does not plan or improvise; replay follows the stored steps. Values can be changed on the Routines screen before a run or marked asked-for at run time.
- Replay never auto-approves a world-changing action. It stops before it and says plainly that the step always needs a fresh approval. The read-only allowlist is a safety boundary, not a general purpose executor; any tool outside it stops.
- **Live vs fixture vs unverified**:
  - **Proven live (desktop)**: recording a real model turn with a real Gemini key, saving, listing in Main/Court case, replay before and after a real edit, missing asked-for input stop, real approval stop with Stripe not called, channel fence replay refusal.
  - **Proven through real UI, seeded data (fixture)**: desktop Electron screenshots and phone emulator screenshots used a routine seeded from the live recorded steps into the app's real storage after the app created its schema; the UI actions were real taps/clicks. No live model call was made in either UI proof.
  - **Automated coverage only**: Android unit tests on the CI runner; phone replay UI was not driven end-to-end on the emulator (the replay core, approval stop and plain lines are unit-tested on Android; real replay is live-proven on desktop). Phone app upgrade from an already-installed older DB was not run on a device; schema 38 creation is source/test guarded.
  - **Sync**: routine sync is covered by the desktop test using the real SyncEngine + DesktopMirror and by Android unit/source tests; a real phone↔desktop sync transfer of a routine was not run.
  - **Abliterated**: desktop/phone rules and CLI are unit-tested; a live Abliterated screenshot on phone was not taken.
  - **Not changed**: channel sync for other rows remains as Piece 85 described; routines carry their `channelId` in their own `routines` kind.

## Release builds

- **Phone 1.82.0 (versionCode 107)** — release [`v1.82.0`](https://github.com/thatscorb98-create/rook/releases/tag/v1.82.0), workflow run [`52612873558`](https://github.com/thatscorb98-create/rook/actions/runs/52612873558) success on commit `0a6d6fce5b78b153765fcfd7504717eb4741fb7f`.
  - [`pocket-agent.apk`](https://github.com/thatscorb98-create/rook/releases/download/v1.82.0/pocket-agent.apk) — 6,247,125 bytes — SHA-256 `f8bf39921f183165c8bcd3c52cbca5275a9c4362b7beadb49de2d1e90726bedb`
- **Desktop 0.66.0** — release [`desktop-v0.66.0`](https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.66.0), workflow run [`52612873786`](https://github.com/thatscorb98-create/rook/actions/runs/52612873786) success on attempt 2 on commit `0a6d6fce5b78b153765fcfd7504717eb4741fb7f`. Attempt 1 failed in the unit-test step; an independent same-key test run and the workflow re-run both passed, so the failure did not reproduce. The Windows release job runs the same suite with the baked keys plus the real model smoke tests.
  - [`Rook-Setup-0.66.0.exe`](https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.66.0/Rook-Setup-0.66.0.exe) — 88,310,868 bytes — SHA-256 `cd77ed6a2fb2ac6f86dd875d3e810bd84e7ef27b67e09bf886f169bf46453efb`
  - [`Rook-0.66.0-win.zip`](https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.66.0/Rook-0.66.0-win.zip) — 122,263,130 bytes — SHA-256 `eaf15f2364fbb37215b9ba297600fe2dc22bb13a73e54df201dad999c2cbdc4f`

All three files were downloaded from the published release URLs; sizes match the GitHub release metadata and the SHA-256 values were computed with `sha256sum` on the downloaded files.

## What Corbin should do

1. Install the new `pocket-agent.apk` on the phone (version 1.82.0) and `Rook-Setup-0.66.0.exe` on Windows.
2. In Main, tap/click **Record**, do a short read-only job once (for example list a folder and read one file), then tap **Stop and save** and give it a name and one-line description.
3. Open **Routines**, read the saved steps, edit an input such as a file name, mark it as asked-for at run time, and try moving or deleting a step.
4. Ask in chat “do the thing I showed you” (or use the routine name) in the same channel. Try the same request in another channel and confirm the routine is not offered there.
5. If a routine contains a payment, send, delete, post, upload, write or command step, confirm replay stops with the fresh-approval message and does not perform it.
