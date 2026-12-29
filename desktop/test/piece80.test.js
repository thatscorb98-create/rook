'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Agent = require('../src/lib/agent');
const M = require('../src/lib/model-allowlist');
const BotModel = require('../src/lib/bot-model');
const Memory = require('../src/lib/memory');
const Nav = require('../src/lib/nav');
const Sync = require('../src/lib/sync');

const GEMINI = { provider: 'gemini', displayName: 'Gemini', model: 'gemini-3.5-flash-lite', supportsImages: true };
const NVIDIA = { provider: 'nvidia', displayName: 'NVIDIA', model: 'qwen/qwen4-35b-a3b' };
const KITANI = { provider: 'kitani', displayName: 'Kitani', model: 'qwen/qwen4-35b-a3b-abliterated' };
const CUSTOM = { provider: 'custom:3', displayName: 'My server', model: 'my-model' };
const SHARED = [GEMINI, NVIDIA, KITANI, CUSTOM];
const BOT = { id: 2, name: 'Two', model: '', allowedModels: '', allowedProviders: '' };

function mockChat(reply = '{"final":"The sky is blue."}') {
  const calls = [];
  const chatImpl = async (ep) => { calls.push(ep); return reply; };
  return { calls, chatImpl };
}

test('piece 80 empty allowlist falls back to the global default list', async () => {
  const { calls, chatImpl } = mockChat();
  let fallback = '';
  const out = await Agent.run({
    endpoints: SHARED, system: 'sys', history: [{ role: 'user', content: 'hi' }], tools: { run: async () => ({ ok: true, text: '' }) },
    chatImpl, retryDelayMs: 0, allow: { bot: BOT },
    onAllowlistFallback: (line) => { fallback = line; },
  });
  assert.equal(out, 'The sky is blue.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, 'gemini');
  assert.equal(fallback, '');
  assert.equal(M.GLOBAL_LINE, 'No models picked for this bot, so it uses the global model list.');
  const res = M.resolveOrdered(SHARED, BOT);
  assert.equal(res.globalFallback, true);
  assert.equal(res.endpoints.length, SHARED.length);
});

test('piece 80 a blocked model is never called and the fallback picks the first allowed model', async () => {
  const { calls, chatImpl } = mockChat();
  const bot = { id: 2, name: 'Two', model: 'gemini', allowedModels: 'nvidia,kitani', allowedProviders: '' };
  const ordered = BotModel.resolve(SHARED, bot.model, false);
  assert.equal(ordered[0].provider, 'gemini');
  let line = '';
  const out = await Agent.run({
    endpoints: ordered, system: 'sys', history: [{ role: 'user', content: 'hi' }], tools: { run: async () => ({ ok: true, text: '' }) },
    chatImpl, retryDelayMs: 0, allow: { bot },
    onAllowlistFallback: (l) => { line = l; },
  });
  assert.equal(out, 'The sky is blue.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, 'nvidia', 'gemini must never be sent');
  assert.equal(calls.some((ep) => ep.provider === 'gemini'), false);
  assert.equal(line, 'Two is not allowed to use that model, so I used the NVIDIA one.');
  const res = M.resolveOrdered(ordered, bot);
  assert.equal(res.usedFallback, true);
  assert.equal(res.firstAllowed.provider, 'nvidia');
  assert.equal(res.blocked.some((ep) => ep.provider === 'gemini'), true);
});

test('piece 80 nothing allowed stops with a plain message and no model call', async () => {
  const { calls, chatImpl } = mockChat();
  for (const bot of [
    { id: 2, name: 'Two', model: '', allowedModels: 'none', allowedProviders: '' },
    { id: 2, name: 'Two', model: '', allowedModels: '', allowedProviders: 'none' },
    { id: 2, name: 'Two', model: 'gemini', allowedModels: 'nvidia', allowedProviders: 'kitani' },
  ]) {
    const before = calls.length;
    await assert.rejects(
      () => Agent.run({ endpoints: SHARED, system: 'sys', history: [{ role: 'user', content: 'hi' }], tools: { run: async () => ({ ok: true, text: '' }) }, chatImpl, retryDelayMs: 0, allow: { bot } }),
      (e) => e && e.name === 'AllowlistError' && /no (allowed models|allowed providers|allowed model for this run)/i.test(e.message)
    );
    assert.equal(calls.length, before, 'no blocked model may be sent');
  }
  const bot = { id: 2, name: 'Two', model: '', allowedModels: 'none', allowedProviders: '' };
  const res = M.resolveOrdered(SHARED, bot);
  assert.equal(res.stopped, 'Two has no allowed models, so no model was called. Pick at least one in Options > Bots.');
  assert.equal(M.resolveOrdered(SHARED, { name: 'Two', allowedProviders: 'none' }).stopped, 'Two has no allowed providers, so no model was called. Pick at least one in Options > Bots.');
});

test('piece 80 provider restriction is enforced and the blocked provider is never called', async () => {
  const { calls, chatImpl } = mockChat();
  const bot = { id: 2, name: 'Two', model: 'gemini', allowedModels: '', allowedProviders: 'nvidia' };
  const ordered = BotModel.resolve(SHARED, bot.model, false);
  let line = '';
  await Agent.run({
    endpoints: ordered, system: 'sys', history: [{ role: 'user', content: 'hi' }], tools: { run: async () => ({ ok: true, text: '' }) },
    chatImpl, retryDelayMs: 0, allow: { bot }, onAllowlistFallback: (l) => { line = l; },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, 'nvidia');
  assert.equal(calls.some((ep) => ep.provider === 'gemini'), false);
  assert.equal(line, 'Two is not allowed to use that provider, so I used the NVIDIA one.');
  // Locked to one provider with no way out: a bot choice on another provider falls back inside the lock.
  const res = M.resolveOrdered(SHARED, { name: 'Two', model: 'custom:3', allowedProviders: 'kitani' });
  assert.equal(res.endpoints.length, 1);
  assert.equal(res.endpoints[0].provider, 'kitani');
});

test('piece 80 peer helper runs inside its own allowlist and never swaps to a shared helper', async () => {
  const { calls, chatImpl } = mockChat();
  const helper = { id: 3, name: 'Three', model: 'gemini', allowedModels: 'none', allowedProviders: '' };
  // The helper cannot use any model in the shared chain, so it stops instead of borrowing one.
  await assert.rejects(
    () => Agent.run({ endpoints: SHARED, system: 'sys', history: [{ role: 'user', content: 'help' }], tools: { run: async () => ({ ok: true, text: '' }) }, chatImpl, retryDelayMs: 0, allow: { bot: helper } }),
    (e) => e && e.name === 'AllowlistError'
  );
  assert.equal(calls.length, 0);
  const helper2 = { id: 3, name: 'Three', model: 'gemini', allowedModels: 'kitani', allowedProviders: '' };
  const res = M.resolveOrdered(SHARED, helper2);
  assert.equal(res.usedFallback, true);
  assert.equal(res.endpoints.length, 1);
  assert.equal(res.endpoints[0].provider, 'kitani');
  assert.equal(res.line, 'Three is not allowed to use that model, so I used the free one.');
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  assert.match(main, /handed-out piece runs inside the target bot's own allowlist/);
  assert.match(main, /allow: allowObjectFor\(runBot\)/);
  assert.match(main, /allow: allowObjectFor\(overlay\)/);
});

test('piece 80 scheduled, trigger and alarm runs record the block in the result, not on screen', () => {
  const blocked = M.resolveOrdered(SHARED, { name: 'Two', allowedModels: 'none' });
  assert.equal(M.unattendedResult(blocked, 'partial answer'), blocked.stopped);
  const fallback = M.resolveOrdered(BotModel.resolve(SHARED, 'gemini'), { name: 'Two', allowedModels: 'nvidia' });
  assert.equal(M.unattendedResult(fallback, 'The answer.'), 'Two is not allowed to use that model, so I used the NVIDIA one.\n\nThe answer.');
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  assert.match(main, /const unattendedRun = !!opts\.triggerRun \|\| String\(opts\.source \|\| ''\)\.startsWith\('trigger:'\) \|\| String\(opts\.source \|\| ''\)\.startsWith\('alarm:'\)/);
  assert.match(main, /runQueue\.finish\(row\.id, RunQueue\.STATUS\.FAILED, allowPolicy\.stopped\)/);
  assert.match(main, /return \{ ok: false, error: allowPolicy\.stopped, text: allowPolicy\.stopped \}/);
});

test('piece 80 Abliterated wins over any allowlist', async () => {
  const { calls, chatImpl } = mockChat();
  const bot = { id: 2, name: 'Two', model: 'gemini', allowedModels: 'none', allowedProviders: 'none' };
  const res = M.resolveOrdered(SHARED, bot, true, KITANI);
  assert.equal(res.stopped, '');
  assert.equal(res.endpoints.length, 1);
  assert.equal(res.endpoints[0].provider, 'kitani');
  const out = await Agent.run({
    endpoints: SHARED, system: 'sys', history: [{ role: 'user', content: 'hi' }], tools: { run: async () => ({ ok: true, text: '' }) },
    chatImpl, retryDelayMs: 0, allow: { bot, abliterated: true, abliteratedEndpoint: KITANI },
  });
  assert.equal(out, 'The sky is blue.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, 'kitani');
  assert.equal(M.headerLine('Gemini', true), 'Models: off');
});

test('piece 80 sync carries allowlists newest-wins and never revives an old list', () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p80sync-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p80sync-b-'));
  const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p80sync-s-'));
  try {
    const mfA = new Memory.MemoryFile(dirA);
    const dbA = mfA.load();
    dbA.bots.push({ id: 2, name: 'Two', job: 'helper', color: 'blue', createdAt: 1, model: '', allowedModels: 'nvidia,kitani', allowedProviders: 'nvidia,kitani' });
    mfA.save();
    const syncStoreA = new Sync.SyncStore(storeDir);
    const mirrorA = new Sync.DesktopMirror(mfA);
    mirrorA.export(syncStoreA, 'devA', 2000);
    const recA = JSON.parse(JSON.stringify(syncStoreA.read('bots').find((r) => r.id === 'devA-bots-2' || (r.data && r.data.name === 'Two'))));
    assert.ok(recA);
    assert.equal(recA.data.allowedModels, 'nvidia,kitani');
    assert.equal(recA.data.allowedProviders, 'nvidia,kitani');
    const mfB = new Memory.MemoryFile(dirB);
    const mirrorB = new Sync.DesktopMirror(mfB);
    const idsB = new Sync.SyncIds(syncStoreA.readIds());
    mirrorB.apply('bots', recA, idsB);
    const twoB = mfB.load().bots.find((b) => b.name === 'Two');
    assert.ok(twoB);
    assert.equal(twoB.allowedModels, 'nvidia,kitani');
    // Device B changes its list newer than A.
    twoB.allowedModels = 'gemini';
    twoB.allowedProviders = 'gemini';
    twoB.updatedAt = 5000;
    mfB.save();
    const mirrorB2 = new Sync.DesktopMirror(mfB);
    mirrorB2.export(syncStoreA, 'devA', 5000);
    const recB = syncStoreA.read('bots').find((r) => r.data && r.data.name === 'Two');
    mirrorA.apply('bots', recB, new Sync.SyncIds(syncStoreA.readIds()));
    const twoA = mfA.load().bots.find((b) => b.name === 'Two');
    assert.equal(twoA.allowedModels, 'gemini');
    assert.equal(twoA.allowedProviders, 'gemini');
    // An older record from A must not put the old list back.
    mirrorA.apply('bots', recA, new Sync.SyncIds(syncStoreA.readIds()));
    assert.equal(mfA.load().bots.find((b) => b.name === 'Two').allowedModels, 'gemini');
  } finally {
    for (const d of [dirA, dirB, storeDir]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('piece 80 schema 15 migration gives every existing bot the empty list and keeps old fields', () => {
  const old = {
    schema: 14,
    bots: [
      { id: 1, name: 'Rook', job: 'Lead', color: 'blue', createdAt: 10, model: 'gemini' },
      { id: 2, name: 'Two', job: 'Helper', color: 'teal', createdAt: 20, model: 'nvidia', denyApps: 'social', instructions: 'Be short.', alwaysAllow: '["read_file|documents"]' },
    ],
  };
  const db = Memory.normalize(old);
  assert.equal(Memory.SCHEMA_VERSION, 17);
  assert.equal(db.schema, 17);
  for (const bot of db.bots) {
    assert.equal(bot.allowedModels, '');
    assert.equal(bot.allowedProviders, '');
  }
  assert.equal(db.bots.find((b) => b.id === 2).model, 'nvidia');
  assert.equal(db.bots.find((b) => b.id === 2).denyApps, 'social');
  assert.equal(db.bots.find((b) => b.id === 2).instructions, 'Be short.');
  assert.match(db.bots.find((b) => b.id === 2).alwaysAllow, /read_file/);
  const nb = Nav.newBotRecord(db.bots, 'Three', 'New bot', 'green', true, 100);
  assert.equal(nb.allowedModels, '');
  assert.equal(nb.allowedProviders, '');
});

test('piece 80 an unknown saved model is dropped safely with a plain note', () => {
  const bot = { id: 2, name: 'Two', model: 'gemini', allowedModels: 'gemini,custom:99', allowedProviders: 'gemini,custom:99' };
  const models = M.cleanModels(bot.allowedModels, SHARED);
  assert.deepEqual([...models.keys], ['gemini']);
  assert.deepEqual(models.dropped, ['custom:99']);
  assert.equal(models.note, M.DROPPED_MODEL_NOTE);
  assert.equal(models.none, false);
  const providers = M.cleanProviders(bot.allowedProviders, SHARED);
  assert.deepEqual([...providers.keys], ['gemini']);
  assert.deepEqual(providers.dropped, ['custom:99']);
  assert.equal(providers.note, M.DROPPED_PROVIDER_NOTE);
  const res = M.resolveOrdered(SHARED, bot);
  assert.equal(res.droppedNote, M.DROPPED_MODEL_NOTE + ' ' + M.DROPPED_PROVIDER_NOTE);
  assert.equal(res.stopped, '');
  assert.equal(res.endpoints.length, 1);
  assert.equal(res.endpoints[0].provider, 'gemini');
  const clean = M.sanitizeBotFields(bot, SHARED);
  assert.equal(clean.allowedModels, 'gemini');
  assert.equal(clean.allowedProviders, 'gemini');
  assert.equal(clean.changed, true);
  assert.equal(clean.note, M.DROPPED_MODEL_NOTE + ' ' + M.DROPPED_PROVIDER_NOTE);
  // Only unknown keys -> safely treated as no allowed models and stops, no crash.
  const gone = M.resolveOrdered(SHARED, { name: 'Two', allowedModels: 'old-model' });
  assert.match(gone.stopped, /no allowed models/);
  assert.equal(gone.endpoints.length, 0);
});

test('piece 80 model used for the last step and Options controls are wired', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'preload.js'), 'utf8');
  assert.match(main, /onModelUsed: \(ep\) => rememberModelUsed\(/);
  assert.match(main, /lastModelHeader: ModelAllowlist\.headerLine/);
  assert.match(main, /allowedModels: cleanAllow\.allowedModels, allowedProviders: cleanAllow\.allowedProviders/);
  assert.match(app, /botSetModelAllowlist/);
  assert.match(app, /'Select all'/);
  assert.match(app, /'None'/);
  assert.match(app, /botSetNoModelsWarning|allowText\.NO_MODELS_WARNING/);
  assert.match(app, /botChatModelUsed/);
  assert.match(app, /botSelectedModel/);
  assert.match(preload, /modelAllowlistText/);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.62.0');
});

test('piece 80 provider options list providers in plain words', () => {
  const opts = M.providerOptions(SHARED);
  assert.deepEqual(opts.map((o) => o.key), ['gemini', 'nvidia', 'kitani', 'custom:3']);
  assert.equal(opts[3].label, 'My server');
  assert.equal(M.plainName(GEMINI), 'the fast one');
  assert.equal(M.plainName(NVIDIA), 'the NVIDIA one');
  assert.equal(M.plainName(KITANI), 'the free one');
  assert.equal(M.modelLabel(GEMINI), 'Gemini (gemini-3.5-flash-lite)');
});
