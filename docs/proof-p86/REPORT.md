# Piece 86 — Headless CLI and MCP server proof report

Date: 2026-12-29
Backup branch before edits: `backup-before-p86-headless` at `ea3800f17188aaa8c180a64f342144382c15d0fe` (same commit as `main` before Piece 86).

## What was added

- `desktop/src/headless/service.js`: reuses the desktop core modules: `Keys`, `Models`, `ModelCenter`, `ModelAllowlist`, `BotModel`, `Agent`, `Prompt`, `ToolRunner`, `MemoryService`, `RunQueue`, `FileStore`, `VaultStore` and `LocalModelStore`.
- `desktop/src/headless/cli.js`: sends a message to a named bot and channel, runs a job and prints its result, lists bots/channels/files/documents/Vault names, reads and adds channel memory, and prints JSON with `--json`.
- `desktop/src/headless/mcp.js`: MCP server over stdio with newline-delimited JSON-RPC 2.0 (`initialize`, `notifications/initialized`, `tools/list`, `tools/call`).
- `desktop/test/piece86.test.js`: 8 tests for tool schemas, CLI JSON output, missing-key exit, headless channel fence, model allowlist, approval stop, Abliterated rules, MCP stdio calls, background jobs, and Vault names-only output.
- `desktop/README.md`: short section with exact CLI commands and MCP config lines for Claude Code and Codex.
- `desktop/package.json`: `npm run rook -- ...` and `npm run rook-mcp` shortcuts.
- `docs/proof-p86/mcp_proof.js` and `mcp-result.json`: real MCP client proof.

## Live proof on this machine

A real model key was used. The baked keys from the published desktop 0.65.0 build (`resources/app.asar` → `src/lib/keys.generated.js`) were extracted to `/tmp/p86_keys` (outside the repo, never committed or printed). The proof data folder `/tmp/p86_live_data` was seeded with channels `Court case` (fact: hearing Tuesday at 9:30) and `Finances` (fact: savings ends 4411), and `Main`. The model used was `Gemini (gemini-3.5-flash-lite)`.

### CLI send (real bot, real key)

Command:

```powershell
node src/headless/cli.js send --bot Rook --channel "Court case" --message "Reply with the exact words: ROOK HEADLESS OK. Do not call any tools."
```

Actual stdout:

```text
ROOK HEADLESS OK
```

Exit code: `0`. stderr: empty.

### CLI run-job with JSON (real bot, real key)

Command:

```powershell
node src/headless/cli.js run-job --bot Rook --channel "Finances" --prompt "Reply with the exact words: ROOK JOB OK. Do not call any tools." --json
```

Actual result (excerpt):

```json
{
  "ok": true,
  "job": {
    "id": 1,
    "botId": 1,
    "botName": "Rook",
    "prompt": "Reply with the exact words: ROOK JOB OK. Do not call any tools.",
    "status": "done",
    "result": "ROOK JOB OK",
    "step": 1,
    "lastNote": "running in the background",
    "source": "headless",
    "channel": { "id": 3, "name": "Finances", "about": "Invoices, savings and tax dates." }
  },
  "result": {
    "ok": true,
    "status": "done",
    "reply": "ROOK JOB OK",
    "model": "Gemini (gemini-3.5-flash-lite)"
  }
}
```

Exit code: `0`.

### Approval path stopping a real headless run

Command:

```powershell
node src/headless/cli.js send --bot Rook --channel "Main" --message "Call the stripe_payment_link tool with amount 3 and description 'Rook headless approval proof'. Do not ask questions; call the tool now."
```

Actual stdout:

```text
Approval needed: Create a payment link for $3.00 for: Rook headless approval proof. Headless stopped before doing it.
```

Exit code: `3`. stderr: empty. The real Stripe call was not made; the approval callback aborted the run before the tool executed.

### MCP server (real client, real server, real model)

`docs/proof-p86/mcp_proof.js` spawned `desktop/src/headless/mcp.js` as a child process, spoke stdio JSON-RPC to it, listed tools, and called real tools. Actual client log: `MCP PROOF OK`.

Initialize request:

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"rook-piece86-proof","version":"1.0.0"}}}
```

Response:

```json
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{}},"serverInfo":{"name":"rook-headless","version":"0.65.0"}}}
```

`tools/list` returned these 10 tools: `list_bots, list_channels, ask_bot, read_memory, add_memory, list_files, list_documents, run_job, job_status, vault_list_names`.

`list_channels` request:

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_channels","arguments":{}}}
```

Response payload:

```json
{"ok":true,"off":false,"channels":[{"id":2,"name":"Court case","about":"Only the contract and the hearing dates."},{"id":3,"name":"Finances","about":"Invoices, savings and tax dates."},{"id":1,"name":"Main","about":""}]}
```

`add_memory` request:

```json
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"add_memory","arguments":{"channel":"Court case","text":"MCP fact: the hearing moved to Wednesday at 10:00."}}}
```

Response payload:

```json
{"ok":true,"off":false,"channel":{"id":2,"name":"Court case","about":"Only the contract and the hearing dates."},"message":"Remembered: MCP fact: the hearing moved to Wednesday at 10:00."}
```

`read_memory` in `Court case` returned:

```json
{"ok":true,"off":false,"channel":{"id":2,"name":"Court case"},"facts":["MCP fact: the hearing moved to Wednesday at 10:00.","Court fact: the hearing is on Tuesday at 9:30."]}
```

`read_memory` in `Finances` returned only:

```json
{"ok":true,"off":false,"channel":{"id":3,"name":"Finances"},"facts":["Finances fact: the savings account ends in 4411."]}
```

`ask_bot` request:

```json
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"ask_bot","arguments":{"bot":"Rook","channel":"Court case","message":"Reply with the exact words: ROOK MCP OK. Do not call any tools."}}}
```

Response payload:

```json
{"ok":true,"status":"done","off":false,"channel":{"id":2,"name":"Court case"},"reply":"ROOK MCP OK","model":"Gemini (gemini-3.5-flash-lite)"}
```

Full raw request/response log is in `docs/proof-p86/mcp-result.json`.

## Automated tests

Full desktop suite: `cd desktop && npm test`

- `tests 576`
- `pass 573`
- `fail 0`
- `skipped 3`
- exit code `0`

Known skips (same as before):
1. `live generate through desktop make_image saves a real picture` — skipped unless `ROOK_LIVE_IMAGE_SMOKE=1`.
2. `smoke: real Normal model reply through the app code path` — skipped because no `GOOGLE_GEMINI_API_KEY` / `NVIDIA_API_KEY` in the test environment.
3. `smoke: real Abliterated model reply through the app code path` — skipped because no `KITANI_API_KEY` in the test environment.

Focused Piece 86 test file: `node --test test/piece86.test.js` → 8 tests, 8 pass, 0 fail. It covers:
- all 10 tool schemas, descriptions and required fields;
- CLI JSON output (`list-bots`, `memory add`, `memory list`);
- missing-key exit code `1`, clear error, no reply;
- headless channel fence with same bot and two channels (system prompt and saved messages stay in channel);
- model allowlist stopping before any model call;
- approval path stopping with `approval_needed` and no action;
- Abliterated off rules and temporary-file cleanup;
- MCP stdio `initialize`, `tools/list`, `list_channels`, `add_memory`, `read_memory`;
- background `run_job`/`job_status` through the real run queue;
- `vault_list_names` names only, no username/password/note.

## Proven live vs fixture only vs unverified

Proven live on this machine:
- CLI `send` against real Rook bot with real baked Gemini key, exit 0.
- CLI `run-job --json` against real Rook bot, exit 0.
- Real approval stop on `stripe_payment_link`, exit 3, no link created.
- Real MCP server over stdio with a real client: initialize, tools/list, list_channels, add_memory, read_memory, ask_bot. The channel memory fence appeared with real store data in Court case vs Finances.
- Missing-key behavior is tested by spawning the real CLI with an empty keys folder (exit 1, JSON error, no reply).

Fixture only:
- Channel fence prompt/history isolation test uses a fake `chatImpl` to avoid network.
- Allowlist stop, approval stop unit case, Abliterated off rules, background job and Vault names tests use local fixtures/stores; no live Abliterated model call was made.
- MCP `run_job`, `job_status`, `list_files`, `list_documents` and `vault_list_names` were not all called live in the proof script; they are covered by tests and/or local store fixtures.

Unverified / honest limits:
- The proof ran from source on Linux using the baked key file copied from the published Windows build. The Windows installed-app invocation (`Rook.exe` + `ELECTRON_RUN_AS_NODE=1` inside `app.asar`) was not run here.
- Headless uses the built-in key endpoints. Custom desktop providers encrypted with Electron `safeStorage` are not decrypted by the headless Node process.
- Headless has no browser window, so browser-driving tools and GUI approval cards are not available; approval-required actions stop with `approval_needed` instead.
- No new desktop or phone installer was built or released for Piece 86.
- MCP server version is reported from `desktop/package.json` (`0.65.0`); version was not bumped in this piece.

## What Corbin needs to do

1. From the Rook repo `desktop` folder run `npm ci`, then paste the CLI commands from `desktop/README.md`. The commands use the same keys as the app; no extra key file is needed in a build that already has keys baked in.
2. For Claude Code, use the `.mcp.json` lines or `claude mcp add rook -- node desktop/src/headless/mcp.js` from the repo root.
3. For Codex, add the `[mcp_servers.rook]` lines to `%USERPROFILE%\.codex\config.toml` and start Codex from the folder that contains `desktop`.
4. Try `ask_bot` and `add_memory`/`read_memory` in two channels, then ask for a payment link to confirm the approval-needed stop is the behavior you want from other agents.
