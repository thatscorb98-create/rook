'use strict';
// Piece 54b: a run never hangs or dead-ends on a stuck tool, stuck helper or empty model reply.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Agent = require('../src/lib/agent');
const Tools = require('../src/lib/tools');
const Delegation = require('../src/lib/delegation');
const Endpoints = require('../src/lib/endpoints');
const M = require('../src/lib/memory');
const Files = require('../src/lib/files');
const Readers = require('../src/lib/readers');

const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'p54b-'));
function runnerFor(dir, extra = {}) {
  const memory = new M.MemoryService(new M.MemoryFile(dir));
  const files = new Files.FileStore({ docsDir: dir, tempDir: dir });
  return new Tools.ToolRunner({ memory, files, readers: Readers, ...extra });
}
const never = () => new Promise(() => {});

test('a tool call that never resolves ends the step with a plain timeout and the run finishes', async () => {
  const dir = T();
  const steps = [];
  const seen = [];
  let calls = 0;
  const replies = [
    '{"tool":"web_search","args":{"query":"small auto repair shops Cleveland"}}',
    'The web search did not finish, so I could not check the shops.',
  ];
  const chatImpl = async (ep, system, messages) => {
    seen.push(messages[messages.length - 1].content);
    return replies[calls++];
  };
  const started = Date.now();
  const out = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'Find 5 shops' }],
    tools: { run: async (call) => { steps.push(call.name); return never(); } },
    chatImpl, toolTimeoutMs: 40, retryDelayMs: 0,
    onStepEnd: (label, ok, snippet) => { steps.push({ label, ok, snippet }); },
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 600, `run took ${elapsed} ms`);
  assert.equal(out, 'The web search did not finish, so I could not check the shops.');
  assert.equal(steps[0], 'web_search');
  assert.equal(steps[1].label, 'Searching the web for small auto repair shops Cleveland');
  assert.equal(steps[1].ok, false);
  assert.match(steps[1].snippet, /timed out after 1 s and did not finish/);
  assert.match(seen[1], /TOOL RESULT \(web_search .*\):\s*The step "Searching the web for small auto repair shops Cleveland" \(web_search\) timed out/);
});

test('a helper call that never resolves times out twice and returns a plain message with findings', async () => {
  const dir = T();
  const runner = runnerFor(dir, { delegation: { delegate: () => never(), join: () => never() } });
  const replies = [
    '{"tool":"web_search","args":{"query":"Cleveland tire shops"}}',
    '{"tool":"web_search","args":{"query":"Cleveland tire shops"}}',
  ];
  let n = 0;
  const chatImpl = async () => {
    // First call searches and finds real data; every later call tries a helper that never resolves.
    if (n === 0) { n++; return replies[0]; }
    n++;
    return '{"tool":"delegate_to_bot","args":{"bot":"Researcher","task":"find 5 shops"}}';
  };
  let searches = 0;
  const realRun = runner.run.bind(runner);
  runner.run = async (call) => {
    if (call.name === 'web_search') {
      searches++;
      return { text: 'Found 2 results for: Cleveland tire shops\n1. A Tire Shop\nURL: https://a.example', ok: true };
    }
    return realRun(call);
  };
  const started = Date.now();
  const out = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'Find 5 shops' }],
    tools: runner, chatImpl, toolTimeoutMs: 40, maxSteps: 8, retryDelayMs: 0,
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 800, `run took ${elapsed} ms`);
  assert.equal(searches, 1);
  assert.match(out, /^I stopped because the step "Asking Researcher to find 5 shops" \(delegate_to_bot\) timed out after 1 s and did not finish\./);
  assert.match(out, /What I found so far:/);
  assert.match(out, /- Searching the web for Cleveland tire shops: Found 2 results for: Cleveland tire shops/);
  assert.match(out, /A Tire Shop/);
});

test('the real web_search tool has its own network timeout even if fetch ignores abort', async () => {
  const dir = T();
  const runner = runnerFor(dir, { keys: { tavily: 'tvly-test' }, fetchImpl: () => never(), networkTimeoutMs: 30 });
  const started = Date.now();
  const r = await runner.run({ name: 'web_search', args: { query: 'small auto repair Cleveland' } });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 500, `tool took ${elapsed} ms`);
  assert.equal(r.ok, false);
  assert.match(r.text, /^Error: Web search timed out after 1 s\.$/);
});

test('a network body that never finishes also times out in web_search and open_url', async () => {
  const dir = T();
  const hangingBody = async () => ({ ok: true, status: 200, headers: { get: () => 'text/plain' }, text: () => never(), arrayBuffer: () => never() });
  const runner = runnerFor(dir, { keys: { tavily: 'tvly-test' }, fetchImpl: hangingBody, networkTimeoutMs: 30 });
  const r = await runner.run({ name: 'web_search', args: { query: 'shops' } });
  assert.equal(r.ok, false);
  assert.match(r.text, /Web search timed out after 1 s/);
  // open_url has its own network timeout too, default 30 s, adjustable for this test.
  const started = Date.now();
  const page = await runner.run({ name: 'open_url', args: { url: 'https://example.com/shops' } });
  assert.ok(Date.now() - started < 500, `open_url took ${Date.now() - started} ms`);
  assert.equal(page.ok, false);
  assert.match(page.text, /Error: could not fetch https:\/\/example\.com\/shops: The page fetch timed out after 1 s\./);
});

test('helper unavailable or missing does not dead-end: main bot is told to do that part itself', async () => {
  const dir = T();
  const runner = runnerFor(dir, {
    delegation: { delegate: async () => 'Error: no active bot named "Helper One". Ask Corbin to check Bots, or pick another bot.', join: async () => 'No hand-offs to join.' },
  });
  const spawn = await runner.run({ name: 'spawn_agent', args: { name: 'helper1', brief: 'find shops' } });
  assert.equal(spawn.ok, false);
  assert.equal(spawn.helperFallback, true);
  assert.match(spawn.text, /Helpers are not available here\. The main bot does this part itself instead\./);
  assert.doesNotMatch(spawn.text, /^Error: helpers are not available here\.$/);
  const send = await runner.run({ name: 'send_message', args: { agent: 'helper1', text: 'hi' } });
  assert.equal(send.helperFallback, true);
  const inbox = await runner.run({ name: 'read_inbox', args: {} });
  assert.equal(inbox.helperFallback, true);
  const missing = await runner.run({ name: 'delegate_to_bot', args: { bot: 'Helper One', task: 'find shops' } });
  assert.equal(missing.ok, false);
  assert.equal(missing.helperFallback, true);
  assert.match(missing.text, /No active helper bot named "Helper One" is available\. The main bot does this part itself instead\./);
  assert.doesNotMatch(missing.text, /^Error: no active bot named/);
  assert.doesNotMatch(missing.text, /Ask Corbin|pick another bot/);
  const noDelegation = runnerFor(dir);
  const off = await noDelegation.run({ name: 'delegate_to_bot', args: { bot: 'Researcher', task: 'find shops' } });
  assert.equal(off.helperFallback, true);
  assert.match(off.text, /Bot delegation is not available here\. The main bot does this part itself instead\./);
  const joined = await noDelegation.run({ name: 'join_delegations', args: {} });
  assert.equal(joined.helperFallback, true);

  // The loop feeds that guidance back and the main bot finishes the part with its own tool.
  const used = [];
  const loopRunner = runnerFor(dir);
  loopRunner.run = async (call) => {
    used.push(call.name);
    if (call.name === 'spawn_agent') return spawn;
    return { text: 'Found 2 real shops with names, addresses and phones.', ok: true };
  };
  const msgs = [];
  const replies = ['{"tool":"spawn_agent","args":{"name":"finder","brief":"find 5 shops"}}', '{"tool":"web_search","args":{"query":"Cleveland tire shops"}}', 'I did the search in the main run and found 2 real shops.'];
  const out = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'Find 5 shops and split across helpers' }],
    tools: loopRunner, chatImpl: async (ep, s, messages) => { msgs.push(messages[messages.length - 1].content); return replies.shift(); }, retryDelayMs: 0,
  });
  assert.equal(out, 'I did the search in the main run and found 2 real shops.');
  assert.deepEqual(used, ['spawn_agent', 'web_search']);
  assert.match(msgs[1], /That helper is not available\. Do that part yourself now with your own tools\./);
});

test('a hanging model falls back to the next provider and an empty reply falls back without a dead end', async () => {
  const epG = Endpoints.gemini('k');
  const epN = Endpoints.nvidia('n');
  const dir = T();
  const base = { system: 's', history: [{ role: 'user', content: 'hi' }], tools: { run: async () => ({ text: 'x', ok: true }) }, retryDelayMs: 0, modelTimeoutMs: 30 };
  const switched = [];
  const calls = [];
  const started = Date.now();
  const out = await Agent.run({
    ...base, endpoints: [epG, epN],
    chatImpl: async (ep) => { calls.push(ep.provider); if (ep.provider === 'gemini') return never(); return 'Fallback answer.'; },
    onModelSwitch: (line) => switched.push(line),
  });
  assert.ok(Date.now() - started < 500);
  assert.equal(out, 'Fallback answer.');
  assert.deepEqual(calls, ['gemini', 'nvidia']);
  assert.match(switched[0], /Gemini did not answer \(too slow to answer\)\. Switching to NVIDIA/);

  const emptyCalls = [];
  const out2 = await Agent.run({
    ...base, endpoints: [epG, epN],
    chatImpl: async (ep) => { emptyCalls.push(ep.provider); return ep.provider === 'gemini' ? '' : 'Answer after empty.'; },
  });
  assert.equal(out2, 'Answer after empty.');
  assert.deepEqual(emptyCalls, ['gemini', 'nvidia']);
});

test('a helper piece whose publish never resolves still times out and finishes', async () => {
  const session = new Delegation.DelegationSession({
    bots: [{ id: 1, name: 'Rook' }, { id: 2, name: 'Researcher' }],
    runPiece: async () => 'Found two shops.',
    publish: () => never(),
    timeoutMs: 40, joinTimeoutMs: 200, publishTimeoutMs: 20,
  });
  const started = Date.now();
  const out = await session.delegate({ callerBotId: 1, callerName: 'Rook', target: 'Researcher', task: 'find shops' });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 500, `delegate took ${elapsed} ms`);
  assert.match(out, /Joined 1 hand-off result/);
  assert.match(out, /Found two shops/);
});
