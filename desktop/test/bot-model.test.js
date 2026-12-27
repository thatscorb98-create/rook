'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const BotModel = require('../src/lib/bot-model');
const Agent = require('../src/lib/agent');
const Models = require('../src/lib/models');
const Fallback = require('../src/lib/fallback');
const Mem = require('../src/lib/memory');
const Sync = require('../src/lib/sync');
const { ModelHealthStore } = require('../src/lib/models-center');

function chain() {
  return [
    { provider: 'gemini', displayName: 'Gemini', baseUrl: 'https://g', key: 'g', model: 'gemini-model', supportsImages: true },
    { provider: 'nvidia', displayName: 'NVIDIA', baseUrl: 'https://n', key: 'n', model: 'nvidia-model', supportsImages: false },
    { provider: 'kitani', displayName: 'Kitani', baseUrl: 'https://k', key: 'k', model: 'kitani-model', supportsImages: false },
    { provider: 'custom:7', displayName: 'My Server', baseUrl: 'https://c', key: 'c', model: 'my-model', supportsImages: false },
  ];
}

test('per-bot model rules: own model first, shared chain fallback, missing and Abliterated fall back cleanly', () => {
  const shared = chain();
  assert.deepEqual(BotModel.resolve(shared, '').map((e) => e.provider), ['gemini', 'nvidia', 'kitani', 'custom:7']);
  assert.equal(BotModel.hasOverride(BotModel.resolve(shared, '')), false);
  const own = BotModel.resolve(shared, 'custom:7');
  assert.deepEqual(own.map((e) => e.provider), ['custom:7', 'gemini', 'nvidia', 'kitani']);
  assert.equal(own[0].botOverride, true);
  assert.equal(own[0].displayName, 'My Server');
  assert.equal(own[0].model, 'my-model');
  const builtin = BotModel.resolve(shared, 'NVIDIA');
  assert.deepEqual(builtin.map((e) => e.provider), ['nvidia', 'gemini', 'kitani', 'custom:7']);
  assert.equal(BotModel.hasOverride(builtin), true);
  // Missing or disabled provider, blank choice and Abliterated all stay on the shared chain.
  assert.deepEqual(BotModel.resolve(shared, 'custom:99'), shared);
  assert.deepEqual(BotModel.resolve(shared, 'custom:7', true), shared);
  assert.equal(BotModel.available(shared, 'custom:99'), false);
  assert.equal(BotModel.label('custom:7', shared), 'My Server (my-model)');
  assert.equal(BotModel.label('custom:99', shared), 'Shared chain');
  assert.equal(BotModel.label('custom:7', shared, true), 'Models: off');
  assert.equal(BotModel.optionLabel(own[0]), 'My Server — my-model');
  assert.equal(BotModel.SHARED_LABEL, 'Use the shared chain');
  assert.equal(BotModel.MISSING_LINE, 'Saved model is not available on this device. Using the shared chain.');
  assert.equal(BotModel.ABLITERATED_LINE, 'Models: off');
});

test('Models usage lists which bots use which model and clears a changed custom provider', () => {
  const shared = chain();
  const bots = [
    { id: 1, name: 'Rook', archived: false, model: '' },
    { id: 2, name: 'Scout', archived: false, model: 'custom:7' },
    { id: 3, name: 'Writer', archived: false, model: 'nvidia' },
    { id: 4, name: 'Ghost', archived: false, model: 'custom:99' },
    { id: 5, name: 'Old', archived: true, model: 'custom:7' },
  ];
  const lines = BotModel.usageLines(bots, shared);
  assert.ok(lines.includes('Shared chain: Rook, Ghost'));
  assert.ok(lines.includes('NVIDIA — nvidia-model: Writer'));
  assert.ok(lines.includes('My Server — my-model: Scout'));
  assert.ok(lines.includes('Saved model not available (using shared chain): Ghost'));
  assert.deepEqual(BotModel.botsUsing(bots, shared[3]), ['Scout']);
  assert.equal(BotModel.usage(bots, shared, true).shared.length, 0);
  assert.equal(BotModel.clearChoice(bots, 'CUSTOM:7'), 2);
  assert.equal(bots[1].model, '');
  assert.equal(bots[4].model, '');
  assert.equal(BotModel.clearChoice(bots, 'custom:7'), 0);
});

test('bot fallback wording and Last calls purpose match phone', () => {
  const line = BotModel.fallbackLine('My Server', new Models.ModelException('My Server error 503: busy'), 'Gemini');
  assert.equal(line, "This bot's model My Server did not answer (busy right now). Falling back to the shared chain: Gemini.");
  assert.equal(BotModel.purpose('Group', 'Scout', 'custom:7'), 'Group · Scout');
  assert.equal(BotModel.purpose('Group', 'Scout', ''), 'Group');
  const err = Fallback.finalError(new Models.ModelException('Gemini error 429: quota'), chain());
  assert.equal(Fallback.isPlainFinal(err), true);
});

test('sync bots kind carries model, missing model defaults blank, and export writes model', () => {
  const t = tmpDirs();
  try {
    const memoryFile = new Mem.MemoryFile(t.userData);
    const mirror = new Sync.DesktopMirror(memoryFile);
    const ids = new Sync.SyncIds({});
    mirror.apply('bots', {
      id: 'phone-old-bot', updatedAt: 10, deleted: false,
      data: { name: 'Old Bot', job: 'Old', color: 'green', archived: false, createdAt: 10 },
    }, ids);
    mirror.apply('bots', {
      id: 'phone-new-bot', updatedAt: 20, deleted: false,
      data: { name: 'New Bot', job: 'New', color: 'amber', archived: false, createdAt: 20, model: 'custom:7' },
    }, ids);
    const db = memoryFile.load();
    assert.equal(db.bots.find((b) => b.name === 'Old Bot').model, '');
    assert.equal(db.bots.find((b) => b.name === 'New Bot').model, 'custom:7');
    // Desktop export includes the field for the phone to read.
    const store = new Sync.SyncStore(path.join(t.userData, 'sync'));
    memoryFile.save();
    mirror.export(store, 'dlaptop', 100);
    const recs = store.read('bots');
    assert.ok(recs.some((r) => !r.deleted && r.data.model === 'custom:7'));
    assert.ok(recs.some((r) => !r.deleted && r.data.name === 'Old Bot'));
  } finally { t.cleanup(); }
});

function startFakeOpenAi() {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      let json = {};
      try { json = JSON.parse(body || '{}'); } catch (e) { /* ignore */ }
      const model = String(json.model || '');
      calls.push(model);
      if (model === 'fail-model') {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'busy' } }));
        return;
      }
      const hasToolResult = (json.messages || []).some((m) => typeof m.content === 'string' && m.content.startsWith('TOOL RESULT'));
      let content = `Reply from ${model}`;
      if (model === 'tool-model' && !hasToolResult) content = JSON.stringify({ tool: 'remember', args: { text: 'bot fact' } });
      if (model === 'tool-model' && hasToolResult) content = 'Tool reply from tool-model';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}/v1`,
        calls,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

function healthChat(health) {
  return async (ep, system, messages, opts = {}) => {
    const started = Date.now();
    const purpose = opts.purpose || 'Chat';
    try {
      const reply = await Models.chat(ep, system, messages, { ...opts, nonStream: true });
      if (health) health.recordSuccess(ep, purpose, Date.now() - started);
      return reply;
    } catch (e) {
      if (health) health.recordFailure(ep, purpose, Date.now() - started, e.message);
      throw e;
    }
  };
}

test('local fake OpenAI-compatible server: bot override replies, shared-chain bot replies, tool call stays on bot model', async () => {
  const t = tmpDirs();
  const fake = await startFakeOpenAi();
  try {
    const shared = [{ provider: 'nvidia', displayName: 'Shared Model', baseUrl: fake.url, key: 'k', model: 'shared-model', supportsImages: false }];
    const own = { provider: 'custom:1', displayName: 'Fake Bot Model', baseUrl: fake.url, key: 'k', model: 'fake-model', supportsImages: false };
    const toolOwn = { provider: 'custom:3', displayName: 'Tool Bot Model', baseUrl: fake.url, key: 'k', model: 'tool-model', supportsImages: false };
    const tools = { run: async () => ({ ok: true, text: 'Remembered: bot fact' }) };

    // Bot 1: its own model on the fake server.
    const outOwn = await Agent.run({
      endpoints: BotModel.resolve([...shared, own], 'custom:1'),
      system: 's', history: [{ role: 'user', content: 'hello' }], tools,
      maxSteps: 4, purpose: BotModel.purpose('Chat', 'Scout', 'custom:1'),
      chatImpl: healthChat(null), retryDelayMs: 0,
    });
    assert.equal(outOwn, 'Reply from fake-model');

    // Bot 2: blank choice keeps the shared chain.
    fake.calls.length = 0;
    const outShared = await Agent.run({
      endpoints: BotModel.resolve(shared, ''),
      system: 's', history: [{ role: 'user', content: 'hello' }], tools,
      maxSteps: 4, purpose: 'Chat',
      chatImpl: healthChat(null), retryDelayMs: 0,
    });
    assert.equal(outShared, 'Reply from shared-model');
    assert.deepEqual(fake.calls, ['shared-model']);

    // Bot 3: a tool call and its final reply both use the bot's own model.
    fake.calls.length = 0;
    const outTool = await Agent.run({
      endpoints: BotModel.resolve([...shared, toolOwn], 'custom:3'),
      system: 's', history: [{ role: 'user', content: 'remember' }], tools,
      maxSteps: 4, purpose: BotModel.purpose('Chat', 'Writer', 'custom:3'),
      chatImpl: healthChat(null), retryDelayMs: 0,
    });
    assert.equal(outTool, 'Tool reply from tool-model');
    assert.deepEqual(fake.calls, ['tool-model', 'tool-model']);
  } finally {
    await fake.close();
    t.cleanup();
  }
});

test('failing bot override retries, falls back to the shared chain, and says so in chat and Last calls', async () => {
  const t = tmpDirs();
  const fake = await startFakeOpenAi();
  try {
    const shared = [{ provider: 'nvidia', displayName: 'Shared Model', baseUrl: fake.url, key: 'k', model: 'shared-model', supportsImages: false }];
    const broken = { provider: 'custom:2', displayName: 'Broken Model', baseUrl: fake.url, key: 'k', model: 'fail-model', supportsImages: false };
    const health = new ModelHealthStore({ file: path.join(t.userData, 'models-health.json') });
    const switches = [];
    const purpose = BotModel.purpose('Group', 'Scout', 'custom:2');
    const out = await Agent.run({
      endpoints: BotModel.resolve([...shared, broken], 'custom:2'),
      system: 's', history: [{ role: 'user', content: 'hello' }],
      tools: { run: async () => ({ ok: true, text: 'ok' }) },
      maxSteps: 4, purpose,
      chatImpl: healthChat(health), retryDelayMs: 0,
      onModelSwitch: (line) => switches.push(line),
    });
    assert.equal(out, 'Reply from shared-model');
    assert.deepEqual(switches, ["This bot's model Broken Model did not answer (busy right now). Falling back to the shared chain: Shared Model."]);
    // Every retry on the failing override, then the shared chain answered.
    assert.deepEqual(fake.calls, ['fail-model', 'fail-model', 'shared-model']);
    const recent = health.recent(20);
    assert.ok(recent.some((c) => c.provider === 'Broken Model' && c.purpose === 'Group · Scout' && !String(c.outcome).includes('answered')));
    const fallbackCall = recent.find((c) => c.provider === 'Shared Model');
    assert.ok(fallbackCall);
    assert.equal(fallbackCall.purpose, 'Group · Scout · fallback');
    assert.equal(fallbackCall.outcome, 'answered');
  } finally {
    await fake.close();
    t.cleanup();
  }
});
