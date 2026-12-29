'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const Files = require('../src/lib/files');
const Readers = require('../src/lib/readers');
const Tools = require('../src/lib/tools');
const Permissions = require('../src/lib/bot-permissions');
const Nav = require('../src/lib/nav');
const Sync = require('../src/lib/sync');

function makeBot(store, bot) {
  const db = store.load();
  db.bots.push({
    id: bot.id, name: bot.name, job: '', color: 'green', archived: false, createdAt: 1,
    notify: true, lead: false, model: '', denyApps: bot.denyApps || '', denyVault: bot.denyVault || '', denyTools: bot.denyTools || '',
  });
  store.save();
}

function makeRunner(t, memory, extra = {}) {
  const files = new Files.FileStore({ docsDir: t.docs, tempDir: t.temp });
  return new Tools.ToolRunner({ memory, files, readers: Readers, ...extra });
}

test('permission rules: default all allowed, same words as phone, Abliterated lines', () => {
  const legacy = { id: 2, name: 'Scout' };
  assert.equal(Permissions.summaryLine(legacy), 'Everything is allowed for this bot. Turn off anything it should not use.');
  assert.equal(Permissions.blockedLine(legacy, 'remember'), null);
  assert.equal(Permissions.appAllowed(legacy, 'gmail'), true);
  assert.equal(Permissions.vaultAllowed(legacy, 7), true);
  assert.equal(Permissions.ABLITERATED_APPS, 'Apps: off');
  assert.equal(Permissions.ABLITERATED_VAULT, 'Vault: off');
  assert.equal(Permissions.ABLITERATED_TOOLS, 'Tools: off');
  assert.equal(Permissions.appForTool('gmail_search'), 'gmail');
  assert.equal(Permissions.appForTool('mcp_call'), 'mcp');
  assert.equal(Permissions.appForTool('mail_send'), 'workshop');
  assert.equal(Permissions.appForTool('vault_get'), null);
  assert.ok(Tools.ALL_TOOL_NAMES.includes('vault_get'));
  assert.ok(Tools.ALL_TOOL_NAMES.includes('vault_use'));
  assert.equal(Permissions.TOOL_NAMES.length, 110);
  assert.equal(Permissions.TOOL_NAMES[0], 'open_url');
});

test('old bot storage and old sync records default to everything allowed', () => {
  const old = M.normalize({ bots: [{ id: 1, name: 'Rook', job: '', color: 'blue' }, { id: 2, name: 'Scout', job: 'Research', color: 'green' }] });
  assert.equal(old.bots[1].denyApps, '');
  assert.equal(old.bots[1].denyVault, '');
  assert.equal(old.bots[1].denyTools, '');
  assert.equal(Permissions.blockedLine(old.bots[1], 'gmail_search'), null);

  const t = tmpDirs();
  try {
    const file = new M.MemoryFile(t.userData);
    const mirror = new Sync.DesktopMirror(file);
    const freshDir = path.join(t.root, 'fresh');
    const freshFile = new M.MemoryFile(freshDir);
    freshFile.load();
    const ids = new Sync.SyncIds(new Map());
    // An older record with no deny fields joins as all allowed.
    mirror.apply('bots', { id: 'legacy-bot', updatedAt: 10, deleted: false, data: { name: 'Old Scout', job: 'Research', color: 'green', createdAt: 5, model: '' } }, ids);
    const added = file.load().bots.find((b) => b.name === 'Old Scout');
    assert.ok(added);
    assert.equal(added.denyApps, '');
    assert.equal(added.denyVault, '');
    assert.equal(added.denyTools, '');
    // A new record carries the switches through export and apply.
    const next = Nav.applyBotUpdate(added, { denyApps: 'gmail, workshop', denyVault: '2', denyTools: 'remember' }, file.load().bots);
    Object.assign(added, next);
    file.save();
    const store = new Sync.SyncStore(path.join(t.userData, 'sync'));
    mirror.export(store, 'dA', 5000);
    const rec = store.read('bots').find((r) => r.data && r.data.name === 'Old Scout');
    assert.ok(rec);
    assert.equal(rec.data.denyApps, 'gmail,workshop');
    assert.equal(rec.data.denyVault, '2');
    assert.equal(rec.data.denyTools, 'remember');
    const targetMirror = new Sync.DesktopMirror(freshFile);
    targetMirror.apply('bots', rec, new Sync.SyncIds(new Map()));
    const copied = freshFile.load().bots.find((b) => b.name === 'Old Scout');
    assert.equal(copied.denyApps, 'gmail,workshop');
    assert.equal(copied.denyVault, '2');
    assert.equal(copied.denyTools, 'remember');
  } finally { t.cleanup(); }
});

test('blocked tool call: Scout is blocked, Writer is still allowed, run log gets a row, no retry', async () => {
  const t = tmpDirs();
  try {
    const store = new M.MemoryFile(t.userData);
    makeBot(store, { id: 2, name: 'Scout', denyTools: 'remember' });
    makeBot(store, { id: 3, name: 'Writer' });
    const memoryScout = new M.MemoryService(store, { botId: 2 });
    const memoryWriter = new M.MemoryService(store, { botId: 3 });
    const blocked = [];
    const scout = makeRunner(t, memoryScout, { onBlocked: (line) => blocked.push(line) });
    const r = await scout.run({ name: 'remember', args: { text: 'Scout secret' } });
    assert.equal(r.ok, false);
    assert.equal(r.text, 'Blocked for Scout: tool remember is off for this bot.');
    assert.deepEqual(blocked, [r.text]);
    assert.equal(memoryScout.facts().length, 0);
    const writer = makeRunner(t, memoryWriter);
    const ok = await writer.run({ name: 'remember', args: { text: 'Writer fact' } });
    assert.equal(ok.ok, true);
    assert.match(ok.text, /^Remembered: Writer fact/);
    assert.equal(memoryWriter.facts().length, 1);
  } finally { t.cleanup(); }
});

test('blocked app: Scout cannot use Local Reach Workshop tools, Writer can', async () => {
  const t = tmpDirs();
  try {
    const store = new M.MemoryFile(t.userData);
    makeBot(store, { id: 2, name: 'Scout', denyApps: 'workshop' });
    makeBot(store, { id: 3, name: 'Writer' });
    let fetchCalls = 0;
    const fetchImpl = async () => {
      fetchCalls++;
      return { ok: true, text: async () => JSON.stringify({ results: [{ title: 'One', url: 'https://example.test', content: 'Real result' }] }) };
    };
    const blocked = [];
    const keys = { tavily: 'test-key', stripeRestricted: '', agentmail: '' };
    const scout = makeRunner(t, new M.MemoryService(store, { botId: 2 }), { fetchImpl, keys, onBlocked: (line) => blocked.push(line) });
    const r = await scout.run({ name: 'web_search', args: { query: 'plumbers' } });
    assert.equal(r.ok, false);
    assert.equal(r.text, 'Blocked for Scout: app Local Reach Workshop is off for this bot (web_search).');
    assert.equal(fetchCalls, 0);
    assert.deepEqual(blocked, [r.text]);
    const writer = makeRunner(t, new M.MemoryService(store, { botId: 3 }), { fetchImpl, keys });
    const ok = await writer.run({ name: 'web_search', args: { query: 'plumbers' } });
    assert.equal(ok.ok, true);
    assert.equal(fetchCalls, 1);
    assert.match(ok.text, /Real result/);
  } finally { t.cleanup(); }
});

test('blocked Vault item: Scout can read SauceDemo but not Bank, Writer can read Bank', async () => {
  const t = tmpDirs();
  try {
    const store = new M.MemoryFile(t.userData);
    makeBot(store, { id: 2, name: 'Scout', denyVault: '2' });
    makeBot(store, { id: 3, name: 'Writer' });
    const entries = [
      { id: 1, site: 'SauceDemo', url: 'https://saucedemo.com', username: 'corbin', note: 'Shop test' },
      { id: 2, site: 'Bank', url: 'https://bank.example', username: 'corbin-bank', note: 'Savings' },
    ];
    const vault = { search: async (q) => ({ entries: entries.filter((e) => !q || [e.site, e.username, e.note].some((v) => v.toLowerCase().includes(q.toLowerCase()))), ok: true }) };
    const blocked = [];
    const scout = makeRunner(t, new M.MemoryService(store, { botId: 2 }), { vault, onBlocked: (line) => blocked.push(line) });
    const allowed = await scout.run({ name: 'vault_get', args: { query: 'SauceDemo' } });
    assert.equal(allowed.ok, true);
    assert.match(allowed.text, /Saved login: SauceDemo/);
    assert.match(allowed.text, /Username: corbin/);
    assert.match(allowed.text, /Password stays hidden/);
    assert.equal(blocked.length, 0);

    const denied = await scout.run({ name: 'vault_get', args: { query: 'Bank' } });
    assert.equal(denied.ok, false);
    assert.equal(denied.text, 'Blocked for Scout: Vault item "Bank" is off for this bot.');
    assert.doesNotMatch(denied.text, /corbin-bank/);
    assert.deepEqual(blocked, [denied.text]);

    const writer = makeRunner(t, new M.MemoryService(store, { botId: 3 }), { vault });
    const other = await writer.run({ name: 'vault_get', args: { query: 'Bank' } });
    assert.equal(other.ok, true);
    assert.match(other.text, /Saved login: Bank/);
    assert.match(other.text, /Username: corbin-bank/);
  } finally { t.cleanup(); }
});
