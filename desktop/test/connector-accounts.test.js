'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const CA = require('../src/lib/connector-accounts');
const Memory = require('../src/lib/memory');
const Connections = require('../src/lib/connections');
const { ToolRunner } = require('../src/lib/tools');
const Sync = require('../src/lib/sync');

function twoAccounts(connector = 'github') {
  let st = CA.emptyState();
  let r = CA.addAccount(st, connector, { label: 'work', address: 'work@example.com', signedIn: true }, 1000);
  assert.equal(r.ok, true); st = r.state;
  r = CA.addAccount(st, connector, { label: 'personal', address: 'me@example.com', signedIn: false }, 2000);
  assert.equal(r.ok, true); st = r.state;
  return st;
}

test('adding a second account keeps the first and marks the first default', () => {
  const st = twoAccounts();
  const list = CA.accountsFor(st, 'github');
  assert.equal(list.length, 2);
  assert.equal(list[0].label, 'work');
  assert.equal(list[0].isDefault, true);
  assert.equal(list[1].label, 'personal');
  assert.equal(list[1].isDefault, false);
  assert.equal(list[0].signedIn, true);
  assert.equal(list[1].signedIn, false);
});

test('one account never asks, two accounts ask when no choice was named', () => {
  let st = CA.emptyState();
  st = CA.addAccount(st, 'slack', { label: 'work', address: 'acme', signedIn: true }, 1).state;
  const one = CA.pickAccount(st, 'slack', { userText: 'list channels', chatKey: 'c1' });
  assert.equal(one.status, 'picked');
  assert.equal(one.reason, 'only');
  st = CA.addAccount(st, 'slack', { label: 'home', address: 'home', signedIn: true }, 2).state;
  const ask = CA.pickAccount(st, 'slack', { userText: 'list channels', chatKey: 'c1' });
  assert.equal(ask.status, 'ask');
  assert.match(ask.question, /Which Slack workspace: work \(acme\) or home \(home\)\?/);
});

test('remembered choice is per chat only', () => {
  const st = twoAccounts();
  const mem = CA.createMemory();
  let r = CA.pickAccount(st, 'github', { userText: 'use personal', chatKey: 'chat-1', memory: mem });
  assert.equal(r.status, 'picked'); assert.equal(r.account.label, 'personal');
  r = CA.pickAccount(st, 'github', { userText: 'show issues', chatKey: 'chat-1', memory: mem });
  assert.equal(r.status, 'picked'); assert.equal(r.reason, 'remembered'); assert.equal(r.account.label, 'personal');
  r = CA.pickAccount(st, 'github', { userText: 'show issues', chatKey: 'chat-2', memory: mem });
  assert.equal(r.status, 'ask');
  CA.clearChat('chat-1', mem);
  r = CA.pickAccount(st, 'github', { userText: 'show issues', chatKey: 'chat-1', memory: mem });
  assert.equal(r.status, 'ask');
});

test('up-front phrase picks the account and unknown phrase asks with the real list', () => {
  const st = twoAccounts();
  let r = CA.pickAccount(st, 'github', { userText: 'use personal for this issue', chatKey: 'c1' });
  assert.equal(r.status, 'picked'); assert.equal(r.account.label, 'personal');
  r = CA.pickAccount(st, 'github', { userText: 'the work one please', chatKey: 'c2' });
  assert.equal(r.status, 'picked'); assert.equal(r.account.label, 'work');
  r = CA.pickAccount(st, 'github', { userText: 'my work github', chatKey: 'c3' });
  assert.equal(r.status, 'picked'); assert.equal(r.account.label, 'work');
  r = CA.pickAccount(st, 'github', { userText: 'use nobody', chatKey: 'c4' });
  assert.equal(r.status, 'ask');
  assert.equal(r.reason, 'unknown');
  assert.equal(r.accounts.length, 2);
  assert.match(r.question, /work \(work@example\.com\) or personal \(me@example\.com\)/);
});

test('never guesses when two accounts fit the phrase', () => {
  let st = CA.emptyState();
  st = CA.addAccount(st, 'github', { label: 'work one', address: 'a@example.com' }, 1).state;
  st = CA.addAccount(st, 'github', { label: 'work two', address: 'b@example.com' }, 2).state;
  const r = CA.pickAccount(st, 'github', { userText: 'use work', chatKey: 'c1' });
  assert.equal(r.status, 'ask');
  assert.equal(r.reason, 'ambiguous');
});

test('per-connector default is independent and can be changed', () => {
  let st = twoAccounts('github');
  st = CA.addAccount(st, 'slack', { label: 'acme', address: 'acme' }, 3).state;
  let r = CA.makeDefault(st, 'github', CA.accountsFor(st, 'github')[1].id, 4000);
  assert.equal(r.ok, true); st = r.state;
  assert.equal(CA.defaultAccount(st, 'github').label, 'personal');
  assert.equal(CA.defaultAccount(st, 'slack').label, 'acme');
  const bad = CA.makeDefault(st, 'github', 'missing', 5000);
  assert.equal(bad.ok, false);
});

test('removing one account keeps the others; removing the last disables the connector', () => {
  let st = twoAccounts();
  const firstId = CA.accountsFor(st, 'github')[0].id;
  let r = CA.removeAccount(st, 'github', firstId, 10);
  assert.equal(r.ok, true); st = r.state;
  assert.equal(CA.accountsFor(st, 'github').length, 1);
  assert.equal(CA.accountsFor(st, 'github')[0].label, 'personal');
  assert.equal(CA.accountsFor(st, 'github')[0].isDefault, true);
  assert.equal(r.disabled, false);
  const lastId = CA.accountsFor(st, 'github')[0].id;
  r = CA.removeAccount(st, 'github', lastId, 11);
  assert.equal(r.disabled, true);
  assert.equal(CA.isEnabled(r.state, 'github'), false);
  assert.equal(CA.accountsFor(r.state, 'github').length, 0);
});

test('source line names the connector account in plain words', () => {
  const st = twoAccounts();
  const a = CA.accountsFor(st, 'github')[0];
  assert.equal(CA.sourceLine('github', a), 'Source: GitHub account work (work@example.com).');
});

test('sync strips signedIn, newest wins, and a removed account stays removed', () => {
  let local = twoAccounts();
  const rec = CA.syncRecord(local, 'github');
  assert.equal(rec.accounts[0].signedIn, false);
  assert.equal(rec.accounts[1].signedIn, false);
  // Another device with older state that still has both accounts loses to a newer removal.
  const firstId = CA.accountsFor(local, 'github')[0].id;
  local = CA.removeAccount(local, 'github', firstId, 5000).state;
  const newer = CA.syncRecord(local, 'github');
  const olderRemote = { recordKind: 'connector_accounts', connector: 'github', updatedAt: 3000, accounts: twoAccounts().github.accounts };
  let m = CA.mergeRemote(local, 'github', olderRemote, { localSignedIn: new Set() });
  assert.equal(m.changed, false);
  assert.equal(CA.accountsFor(m.state, 'github').length, 1);
  // Remote newer list wins and arrives not signed in on this device.
  let remoteDevice = CA.addAccount(twoAccounts(), 'github', { label: 'third', address: 'third@example.com' }, 9000).state;
  m = CA.mergeRemote(local, 'github', CA.syncRecord(remoteDevice, 'github'), { localSignedIn: new Set() });
  assert.equal(m.changed, true);
  assert.equal(CA.accountsFor(m.state, 'github').length, 3);
  assert.equal(CA.accountsFor(m.state, 'github').every((a) => a.signedIn === false), true);
  // Local signed-in session stays on this device only.
  const remainingId = CA.accountsFor(local, 'github')[0].id;
  local = CA.setSignedIn(local, 'github', remainingId, true, 6000).state;
  const localIds = new Set(CA.accountsFor(local, 'github').filter((a) => a.signedIn).map((a) => a.id));
  m = CA.mergeRemote(local, 'github', CA.syncRecord(remoteDevice, 'github'), { localSignedIn: localIds });
  assert.equal(CA.accountsFor(m.state, 'github').find((a) => a.label === 'personal').signedIn, true);
  assert.equal(CA.defaultAccount(m.state, 'github').signedIn, false);
});

test('Abliterated blocks picker and remembers nothing', () => {
  const st = twoAccounts();
  CA.clearAllChoices();
  const r = CA.pickAccount(st, 'github', { userText: 'use work', chatKey: 'c1', incognito: true });
  assert.equal(r.status, 'off');
  assert.match(r.line, /Abliterated/);
  assert.equal(CA.choiceFor('c1', 'github'), '');
  const a = CA.answerAccount(st, 'github', 'work', { chatKey: 'c1', incognito: true });
  assert.equal(a.status, 'off');
});

test('cap is 8 accounts per connector', () => {
  let st = CA.emptyState();
  for (let i = 0; i < 8; i++) {
    const r = CA.addAccount(st, 'x', { label: 'acc' + i, address: 'acc' + i + '@example.com' }, i + 1);
    assert.equal(r.ok, true); st = r.state;
  }
  const ninth = CA.addAccount(st, 'x', { label: 'acc8', address: 'acc8@example.com' }, 9);
  assert.equal(ninth.ok, false);
  assert.match(ninth.error, /at most 8/);
  assert.equal(CA.accountsFor(st, 'x').length, 8);
});

test('memory schema 14 migrates a single legacy account to a one-item default list and keeps old fields', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p79-'));
  const file = path.join(dir, 'memory.json');
  fs.writeFileSync(file, JSON.stringify({
    schema: 13,
    bots: [{ id: 1, name: 'Rook', job: 'Primary', color: 'blue', archived: false, createdAt: 1, alwaysAllow: '["read_file|Documents"]' }],
    facts: [{ id: 1, botId: 1, text: 'old fact', source: 'chat', learnedAt: 1 }],
    connectors: { github: { label: 'old work', address: '@old', signedIn: true } },
    customOldField: 'keep me',
  }));
  const mf = new Memory.MemoryFile(dir);
  const db = mf.load();
  assert.equal(Memory.SCHEMA_VERSION, 18);
  assert.equal(db.schema, 18);
  assert.equal(CA.accountsFor(db.connectorAccounts, 'github').length, 1);
  assert.equal(CA.defaultAccount(db.connectorAccounts, 'github').label, 'old work');
  assert.equal(CA.defaultAccount(db.connectorAccounts, 'github').isDefault, true);
  assert.equal(db.bots[0].alwaysAllow, '["read_file|Documents"]');
  assert.equal(db.facts[0].text, 'old fact');
  const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(disk.schema, 18);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('memory service methods save accounts and keep every old field in bots', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p79b-'));
  const mf = new Memory.MemoryFile(dir);
  let clock = 100;
  const svc = new Memory.MemoryService(mf, { clock: () => ++clock });
  let r = svc.connectorAccountAdd('slack', { label: 'Work', address: 'acme', signedIn: true });
  assert.equal(r.ok, true);
  r = svc.connectorAccountAdd('slack', { label: 'Home', address: 'home', signedIn: true });
  assert.equal(r.ok, true);
  assert.equal(svc.connectorAccounts().slack.accounts.length, 2);
  assert.equal(svc.connectorAccounts().slack.accounts[0].label, 'Work');
  r = svc.connectorAccountDefault('slack', svc.connectorAccounts().slack.accounts[1].id);
  assert.equal(CA.defaultAccount(svc.connectorAccounts(), 'slack').label, 'Home');
  r = svc.connectorAccountRemove('slack', svc.connectorAccounts().slack.accounts[0].id);
  assert.equal(r.ok, true);
  assert.equal(svc.connectorAccounts().slack.accounts.length, 1);
  assert.equal(svc.connectorAccounts().slack.accounts[0].label, 'Home');
  const incog = new Memory.MemoryService(mf, { incognito: () => true });
  assert.equal(incog.connectorAccountAdd('slack', { label: 'Nope', address: 'no' }).ok, false);
  assert.equal(incog.connectorAccounts().slack.accounts.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('connections store keeps old fields and stores per-account credentials separately', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p79c-'));
  const file = path.join(dir, 'connections.json');
  let abliterated = false;
  const cipher = { available: () => true, encrypt: (v) => 'enc:' + Buffer.from(String(v)).toString('base64'), decrypt: (v) => Buffer.from(String(v).slice(4), 'base64').toString() };
  const store = new Connections.ConnectionsStore({ file, cipher, isAbliterated: () => abliterated });
  assert.equal(store.save({ slackToken: 'xoxb-first', slackWorkspace: 'First work' }).ok, true);
  assert.equal(store.saveAccount('slack', 'slack:work', { slackToken: 'xoxb-second', slackWorkspace: 'Second work' }).ok, true);
  const d = store.load();
  assert.equal(d.slackToken, 'xoxb-first');
  assert.equal(d.slackWorkspace, 'First work');
  assert.equal(store.accountBox('slack', 'slack:work').slackToken, 'xoxb-second');
  assert.equal(store.accountBox('slack', 'slack:work').slackWorkspace, 'Second work');
  store.clearAccount('slack', 'slack:work');
  assert.equal(store.load().slackToken, 'xoxb-first');
  assert.equal(store.accountBox('slack', 'slack:work'), null);
  abliterated = true;
  assert.equal(store.saveAccount('slack', 'slack:work', { slackToken: 'x' }).ok, false);
  assert.equal(store.load().slackToken, '');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ToolRunner asks before acting, remembers per chat, and prefixes the source account', async () => {
  const st = twoAccounts('slack');
  const seen = [];
  const fakeConnections = {
    handles: () => true,
    runTool: async (name, args, opts) => { seen.push(opts.accountId); return { ok: true, text: 'channel list' }; },
  };
  const fakeMemory = {
    isIncognito: () => false,
    permissionBot: () => null,
    connectorAccounts: () => st,
  };
  const mem = new Map();
  const run = (text, chatKey) => new ToolRunner({ memory: fakeMemory, files: null, readers: null, connections: fakeConnections, userRequest: text, chatKey, accountMemory: mem })
    .run({ name: 'slack_list_channels', args: {} });
  let r = await run('list channels', 'chat-a');
  assert.equal(r.ok, false);
  assert.match(r.text, /Which Slack workspace: work \(work@example\.com\) or personal \(me@example\.com\)\?/);
  assert.equal(seen.length, 0);
  r = await run('use personal', 'chat-a');
  assert.equal(r.ok, true);
  assert.match(r.text, /^Source: Slack account personal \(me@example\.com\)\.\nchannel list$/);
  assert.equal(seen.length, 1);
  // Same chat remembers without asking again.
  r = await run('now list channels', 'chat-a');
  assert.equal(r.ok, true);
  assert.equal(seen.length, 2);
  // Another chat does not inherit the choice.
  r = await run('list channels', 'chat-b');
  assert.equal(r.ok, false);
  assert.equal(seen.length, 2);
});

test('Abliterated blocks account picker in ToolRunner', async () => {
  const st = twoAccounts('slack');
  const fakeConnections = { handles: () => true, runTool: async () => { throw new Error('must not run'); } };
  const fakeMemory = { isIncognito: () => true, permissionBot: () => null, connectorAccounts: () => CA.emptyState() };
  const r = await new ToolRunner({ memory: fakeMemory, files: null, readers: null, connections: fakeConnections, userRequest: 'use work', chatKey: 'c1' }).run({ name: 'slack_list_channels', args: {} });
  // Legacy path when no accounts are readable: the service itself returns the Abliterated line.
  assert.equal(r.ok, false);
  const r2 = await new ToolRunner({ memory: { isIncognito: () => true, permissionBot: () => null, connectorAccounts: () => st }, files: null, readers: null, connections: fakeConnections, userRequest: 'use work', chatKey: 'c1' }).run({ name: 'slack_list_channels', args: {} });
  assert.equal(r2.ok, false);
  assert.match(r2.text, /Abliterated/);
});

test('sync export/apply carries account lists newest-wins and never brings a removed account back', () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p79sync-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p79sync-b-'));
  const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p79sync-s-'));
  const mfA = new Memory.MemoryFile(dirA);
  let clk = 1000;
  const svcA = new Memory.MemoryService(mfA, { clock: () => ++clk });
  svcA.connectorAccountAdd('slack', { label: 'Work', address: 'acme', signedIn: true });
  svcA.connectorAccountAdd('slack', { label: 'Home', address: 'home', signedIn: true });
  const syncStore = new Sync.SyncStore(storeDir);
  const mirrorA = new Sync.DesktopMirror(mfA);
  mirrorA.export(syncStore, 'devA', 2000);
  const rec = syncStore.read('groups').find((r) => r.id === 'settings-accounts-slack');
  assert.ok(rec);
  assert.equal(rec.data.accounts.length, 2);
  assert.equal(rec.data.accounts.every((a) => a.signedIn === false), true);
  // Device B receives the list; sessions belong to device A, so B shows not signed in.
  const mfB = new Memory.MemoryFile(dirB);
  const mirrorB = new Sync.DesktopMirror(mfB);
  mirrorB.apply('groups', rec, new Sync.SyncIds({}));
  const dbB1 = mfB.load();
  assert.equal(CA.accountsFor(dbB1.connectorAccounts, 'slack').length, 2);
  assert.equal(CA.accountsFor(dbB1.connectorAccounts, 'slack').every((a) => a.signedIn === false), true);
  // Device B removes an account with a newer change, then an older remote record cannot revive it.
  const svcB = new Memory.MemoryService(mfB, { clock: () => 9000 });
  const oldId = CA.accountsFor(svcB.connectorAccounts(), 'slack')[0].id;
  svcB.connectorAccountRemove('slack', oldId);
  mirrorB.apply('groups', rec, new Sync.SyncIds({}));
  const dbB2 = mfB.load();
  assert.equal(CA.accountsFor(dbB2.connectorAccounts, 'slack').length, 1);
  assert.equal(CA.accountsFor(dbB2.connectorAccounts, 'slack')[0].label, 'Home');
  // Device A syncs B's newer removal back: removed stays removed.
  const storeB = new Sync.SyncStore(fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p79sync-sb-')));
  mirrorB.export(storeB, 'devB', 9500);
  const recB = storeB.read('groups').find((r) => r.id === 'settings-accounts-slack');
  assert.equal(recB.data.accounts.length, 1);
  mirrorA.apply('groups', recB, new Sync.SyncIds({}));
  assert.equal(CA.accountsFor(mfA.load().connectorAccounts, 'slack').length, 1);
  assert.equal(CA.accountsFor(mfA.load().connectorAccounts, 'slack')[0].label, 'Home');
  fs.rmSync(dirA, { recursive: true, force: true });
  fs.rmSync(dirB, { recursive: true, force: true });
  fs.rmSync(storeDir, { recursive: true, force: true });
});

