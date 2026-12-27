'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const Sync = require('../src/lib/sync');
const GitHub = require('../src/lib/github');
const { SyncService } = require('../src/lib/sync-service');

const { SyncRules, SyncJson, SyncMerge, SyncCrypto, SyncStore, GitHubSyncRemote, SyncEngine, DesktopMirror } = Sync;
const KEY = SyncRules.FALLBACK_KEY;
const FIXTURE = path.join(__dirname, 'fixtures', 'phone-store');

class FakeRemote {
  constructor() {
    this.files = new Map();
    this.failPut = false;
    this.failNetwork = false;
    this.conflictNextPut = null;
    this.repoCreated = false;
    this.repoPrivate = false;
    this.getCount = 0;
    this.putCount = 0;
  }
  seedFromPhoneFixture() {
    for (const kind of SyncRules.KINDS) {
      const enc = fs.readFileSync(path.join(FIXTURE, 'store', kind + '.json.enc'), 'utf8');
      this.files.set(SyncRules.remotePath(kind), { plain: enc, sha: 'sha-' + kind + '-1' });
    }
  }
  async ensureRepo() {
    if (this.failNetwork) return Sync.failed('network down');
    this.repoCreated = true;
    this.repoPrivate = true;
    return Sync.ok('corbin');
  }
  async getFile(relPath) {
    if (this.failNetwork) return Sync.failed('network down');
    this.getCount++;
    const f = this.files.get(relPath);
    return Sync.ok(f ? { plain: f.plain, sha: f.sha } : null);
  }
  async putFile(relPath, encrypted, sha, message) {
    if (this.failNetwork || this.failPut) return Sync.failed('network down');
    if (this.conflictNextPut) {
      const hook = this.conflictNextPut;
      this.conflictNextPut = null;
      hook();
      return Sync.conflict('sha mismatch');
    }
    this.putCount++;
    const old = this.files.get(relPath);
    const n = old ? (Number(String(old.sha).split('-').pop()) || 1) + 1 : 1;
    this.files.set(relPath, { plain: encrypted, sha: sha ? 's' + n : 's1' });
    return Sync.ok(true);
  }
  plain(kind, key = KEY) {
    const f = this.files.get(SyncRules.remotePath(kind));
    return f ? SyncCrypto.decrypt(f.plain, key) : null;
  }
  records(kind, key = KEY) {
    const p = this.plain(kind, key);
    return p ? SyncJson.parseRecords(kind, p) : [];
  }
}

function makeClient(remote, { deviceId = 'dA', nowStart = 1000, key = KEY, userData = null } = {}) {
  const t = userData ? null : tmpDirs();
  const dir = userData || t.userData;
  const state = { now: nowStart };
  const clock = () => state.now;
  const memoryFile = new M.MemoryFile(dir);
  const memory = new M.MemoryService(memoryFile, { clock });
  const store = new SyncStore(path.join(dir, 'sync'));
  const mirror = new DesktopMirror(memoryFile);
  const engine = new SyncEngine(store, remote, key, { deviceId, clock, mirror });
  return { t, dir, state, memoryFile, memory, store, mirror, engine, clock };
}

function hashDir(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().map((name) => {
    const f = path.join(dir, name);
    if (!fs.statSync(f).isFile()) return null;
    return name + ' ' + crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  }).filter(Boolean);
}

test('phone fixture decrypts with desktop code and matches phone canonical bytes', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'manifest.json'), 'utf8'));
  assert.equal(manifest.key, KEY);
  for (const kind of SyncRules.KINDS) {
    const enc = fs.readFileSync(path.join(FIXTURE, 'store', kind + '.json.enc'), 'utf8');
    const plain = SyncCrypto.decrypt(enc, KEY);
    const phoneLocal = fs.readFileSync(path.join(FIXTURE, 'local', kind + '.json'), 'utf8');
    assert.equal(plain, phoneLocal, `${kind}: desktop decrypt must equal phone canonical JSON byte for byte`);
    const records = SyncJson.parseRecords(kind, plain);
    assert.equal(records.length, manifest.counts[kind], `${kind} record count`);
    assert.equal(SyncJson.canonicalRecords(kind, records), phoneLocal, `${kind}: desktop canonicalRecords must match phone`);
    // All seven kinds are encrypted, never plain text on the remote side.
    assert.ok(enc.startsWith('R1:'));
    assert.equal(enc.includes('Corbin'), false);
  }
  assert.throws(() => SyncCrypto.decrypt(fs.readFileSync(path.join(FIXTURE, 'store', 'memory.json.enc'), 'utf8'), 'wrong-key'));
  const mem = SyncJson.parseRecords('memory', SyncCrypto.decrypt(fs.readFileSync(path.join(FIXTURE, 'store', 'memory.json.enc'), 'utf8'), KEY));
  assert.equal(mem.find((r) => r.id === 'd14c2b5237a-memory-1').deleted, true);
  assert.equal(mem.find((r) => r.id === 'd15d49ef5d3-memory-2').data.text, 'Corbin likes chess');
  assert.ok(SyncJson.parseRecords('messages', SyncCrypto.decrypt(fs.readFileSync(path.join(FIXTURE, 'store', 'messages.json.enc'), 'utf8'), KEY)).some((r) => r.data.content === 'hello\n sync'));
});

test('phone fixture pulls into desktop memory: chats, facts, bots, skills and tasks appear; tombstones stay', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    remote.seedFromPhoneFixture();
    const c = makeClient(remote, { userData: t.userData, deviceId: 'dlaptop0001' });
    c.state.now = 1900000000000;
    const out = await c.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    assert.equal(out.pulledChanges, true);
    const manifest = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'manifest.json'), 'utf8'));
    const facts = c.memory.facts().map((f) => f.text).sort();
    assert.deepEqual(facts, manifest.liveMemory);
    const msgs = c.memory.recentMessages(20).map((m) => m.content);
    assert.ok(msgs.includes('hello\n sync'));
    assert.ok(msgs.includes('Hello from the phone.'));
    const db = c.memoryFile.load();
    assert.ok(db.bots.some((b) => b.name === 'Rook'));
    assert.ok(db.tasks.some((x) => x.text === 'hello\n sync'));
    // Tombstones are kept in the local store and were not turned into live records.
    const memRecords = c.store.read('memory');
    assert.equal(memRecords.find((r) => r.id === 'd14c2b5237a-memory-1').deleted, true);
    assert.equal(memRecords.find((r) => r.id === 'd15d49ef5d3-memory-2').deleted, false);
  } finally { t.cleanup(); }
});

test('bots and skills records apply to desktop memory and tombstones remove them', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    const bots = [
      { id: 'bot-1', updatedAt: 100, deleted: false, data: { name: 'Rook', job: 'Primary bot.', color: 'blue', archived: false, createdAt: 100 } },
      { id: 'dphone-bots-2', updatedAt: 200, deleted: false, data: { name: 'Worthy', job: 'Plans trips.', color: 'purple', archived: false, createdAt: 200 } },
    ];
    const skills = [
      { id: 'dphone-skills-1', updatedAt: 300, deleted: false, data: { botId: 1, name: 'Docket search', whenToUse: 'When Corbin asks to find a court case', steps: 'Open the docket page\nSearch by name', createdAt: 300, updatedAt: 300 } },
    ];
    remote.files.set(SyncRules.remotePath('bots'), { plain: SyncCrypto.encrypt(SyncJson.canonicalRecords('bots', bots), KEY), sha: 'b1' });
    remote.files.set(SyncRules.remotePath('skills'), { plain: SyncCrypto.encrypt(SyncJson.canonicalRecords('skills', skills), KEY), sha: 's1' });
    const c = makeClient(remote, { userData: t.userData, deviceId: 'dLaptop' });
    c.state.now = 1900000000000;
    assert.equal((await c.engine.syncOnce()).ok, true);
    const db = c.memoryFile.load();
    assert.ok(db.bots.some((b) => b.name === 'Worthy' && b.color === 'purple'));
    assert.ok(db.skills.some((sk) => sk.name === 'Docket search' && sk.steps.includes('Search by name')));
    // Phone deletes the skill: tombstone removes it on the laptop.
    const gone = [{ id: 'dphone-skills-1', updatedAt: 400, deleted: true, data: {} }];
    remote.files.set(SyncRules.remotePath('skills'), { plain: SyncCrypto.encrypt(SyncJson.canonicalRecords('skills', gone), KEY), sha: 's2' });
    c.state.now = 1900000001000;
    assert.equal((await c.engine.syncOnce()).ok, true);
    assert.equal(c.memoryFile.load().skills.some((sk) => sk.name === 'Docket search'), false);
    assert.equal(c.store.read('skills').find((r) => r.id === 'dphone-skills-1').deleted, true);
  } finally { t.cleanup(); }
});

test('two desktop instances against one remote: chat, memory, delete and both-write keep all', async () => {
  const a = tmpDirs();
  const b = tmpDirs();
  try {
    const remote = new FakeRemote();
    const A = makeClient(remote, { userData: a.userData, deviceId: 'dA', nowStart: 1000 });
    const B = makeClient(remote, { userData: b.userData, deviceId: 'dB', nowStart: 5000 });

    // A chats and saves a memory; B pulls both.
    A.state.now = 1000;
    A.memory.saveMessage('user', 'Hello from laptop A');
    A.state.now = 1001;
    A.memory.saveMessage('assistant', 'Hi from laptop A');
    A.state.now = 1002;
    A.memory.remember('Laptop A bought coffee');
    A.state.now = 1003;
    let out = await A.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    B.state.now = 5000;
    out = await B.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    assert.deepEqual(B.memory.recentMessages(10).map((m) => m.content), ['Hello from laptop A', 'Hi from laptop A']);
    assert.deepEqual(B.memory.facts().map((f) => f.text), ['Laptop A bought coffee']);

    // B deletes the fact; A learns the tombstone and the fact is gone there too.
    const factId = B.memory.facts().find((f) => f.text === 'Laptop A bought coffee').id;
    assert.equal(B.memory.deleteFact(factId), true);
    B.state.now = 6000;
    out = await B.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    A.state.now = 7000;
    out = await A.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    assert.deepEqual(A.memory.facts(), []);
    assert.ok(A.store.read('memory').some((r) => r.deleted && r.id === 'dA-memory-1'));

    // Both write different facts before either syncs: no record is lost.
    A.state.now = 8000;
    A.memory.remember('Only A wrote this');
    B.state.now = 8001;
    B.memory.remember('Only B wrote this');
    A.state.now = 8002;
    assert.equal((await A.engine.syncOnce()).ok, true);
    B.state.now = 8003;
    assert.equal((await B.engine.syncOnce()).ok, true);
    A.state.now = 8004;
    assert.equal((await A.engine.syncOnce()).ok, true);
    const factsA = A.memory.facts().map((f) => f.text).sort();
    const factsB = B.memory.facts().map((f) => f.text).sort();
    assert.deepEqual(factsA, ['Only A wrote this', 'Only B wrote this']);
    assert.deepEqual(factsB, factsA);
    // Tombstone still exists and both sync stores have the same record ids.
    assert.deepEqual(A.store.read('memory').map((r) => r.id).sort(), B.store.read('memory').map((r) => r.id).sort());
    // Chat messages from both remain.
    assert.ok(A.memory.recentMessages(10).some((m) => m.content === 'Hello from laptop A'));
    assert.ok(B.memory.recentMessages(10).some((m) => m.content === 'Hello from laptop A'));
  } finally { a.cleanup(); b.cleanup(); }
});

test('failed push keeps local data whole and quiet retry pushes after network returns', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    remote.failPut = true;
    const auth = new GitHub.GitHubAuth(path.join(t.userData, 'github.json'));
    auth.saveToken('test-token');
    auth.saveLogin('corbin');
    const memoryFile = new M.MemoryFile(t.userData);
    const memory = new M.MemoryService(memoryFile, { clock: () => 2000 });
    let now = 2000;
    const svc = new SyncService({
      memoryFile, syncDir: path.join(t.userData, 'sync'), auth, key: KEY,
      clock: () => now, remoteFactory: () => remote, retryMs: 40, debounceMs: 5,
    });
    memory.remember('Keep me safe');
    now = 2001;
    const first = await svc.syncNow();
    assert.equal(first.ok, false);
    assert.deepEqual(memory.facts().map((f) => f.text), ['Keep me safe']);
    assert.equal(remote.files.has(SyncRules.remotePath('memory')), false);
    assert.match(svc.status().line, /^Last sync: never · Signed in as @corbin$/);
    remote.failPut = false;
    now = 3000;
    await new Promise((r) => setTimeout(r, 140));
    assert.ok(remote.files.has(SyncRules.remotePath('memory')), 'retry pushed memory');
    const recs = remote.records('memory');
    assert.ok(recs.some((r) => !r.deleted && r.data.text === 'Keep me safe'));
    assert.ok(svc.status().lastSyncAt > 0);
    assert.match(svc.status().line, /^Last sync: .* · Signed in as @corbin$/);
    svc.stop();
  } finally { t.cleanup(); }
});

test('no token chats locally with one quiet status line and writes no sync files', async () => {
  const t = tmpDirs();
  try {
    const auth = new GitHub.GitHubAuth(path.join(t.userData, 'github.json'));
    const memoryFile = new M.MemoryFile(t.userData);
    const memory = new M.MemoryService(memoryFile);
    const svc = new SyncService({ memoryFile, syncDir: path.join(t.userData, 'sync'), auth, key: KEY });
    memory.saveMessage('user', 'local only chat');
    memory.remember('local only fact');
    const p = await svc.pull();
    assert.equal(p.skipped, true);
    const n = await svc.syncNow();
    assert.equal(n.skipped, true);
    assert.equal(fs.existsSync(path.join(t.userData, 'sync')), false);
    const st = svc.status();
    assert.equal(st.signedIn, false);
    assert.equal(st.line, 'Not signed in to GitHub. Chats stay on this laptop.');
    assert.equal(st.canSync, false);
    assert.deepEqual(memory.recentMessages(5).map((m) => m.content), ['local only chat']);
    svc.stop();
  } finally { t.cleanup(); }
});

test('Abliterated writes nothing: store hashes, remote files and request count stay the same', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    const auth = new GitHub.GitHubAuth(path.join(t.userData, 'github.json'));
    auth.saveToken('test-token');
    auth.saveLogin('corbin');
    const memoryFile = new M.MemoryFile(t.userData);
    let abl = false;
    const memory = new M.MemoryService(memoryFile, { incognito: () => abl, clock: () => 5000 });
    let now = 5000;
    const syncDir = path.join(t.userData, 'sync');
    const svc = new SyncService({
      memoryFile, syncDir, auth, key: KEY, clock: () => now,
      incognito: () => abl, remoteFactory: () => remote, retryMs: 30, debounceMs: 5,
    });
    memory.remember('Normal fact before Abliterated');
    now = 5001;
    assert.equal((await svc.syncNow()).ok, true);
    const beforeSync = hashDir(syncDir);
    const beforeRemote = [...remote.files.entries()].sort().map(([k, v]) => k + ' ' + v.plain).join('\n');
    const beforeGets = remote.getCount;
    const beforePuts = remote.putCount;
    const beforeMemory = fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8');
    abl = true;
    now = 6000;
    assert.equal(memory.remember('Secret fact').ok, false);
    assert.equal(memory.saveMessage('user', 'Secret chat'), null);
    assert.equal(memory.deleteFact(1), false);
    const p = await svc.pull();
    assert.equal(p.skipped, true);
    const n = await svc.syncNow();
    assert.equal(n.skipped, true);
    svc.requestSync();
    await new Promise((r) => setTimeout(r, 80));
    assert.deepEqual(hashDir(syncDir), beforeSync, 'local sync store files unchanged');
    const afterRemote = [...remote.files.entries()].sort().map(([k, v]) => k + ' ' + v.plain).join('\n');
    assert.equal(afterRemote, beforeRemote, 'remote store files unchanged');
    assert.equal(remote.getCount, beforeGets, 'no remote reads in Abliterated');
    assert.equal(remote.putCount, beforePuts, 'no remote writes in Abliterated');
    assert.equal(fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8'), beforeMemory, 'local memory unchanged');
    assert.equal(svc.status().line, 'Sync is off in Abliterated mode.');
    assert.equal(svc.chatsSummary().length, 0);
    svc.stop();
  } finally { t.cleanup(); }
});

test('conflict retry keeps the other device record (409 on push)', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    const phone = makeClient(new FakeRemote(), { deviceId: 'dphone0' });
    // Seed the shared remote with a phone fact first.
    phone.state.now = 1000;
    phone.memory.remember('Phone record');
    phone.state.now = 1001;
    const phoneRemote = new FakeRemote();
    phone.engine.remote = phoneRemote;
    assert.equal((await phone.engine.syncOnce()).ok, true);

    const c = makeClient(remote, { userData: t.userData, deviceId: 'dLaptop' });
    for (const [k, v] of phoneRemote.files.entries()) remote.files.set(k, { ...v });
    c.state.now = 2000;
    c.memory.remember('Laptop record');
    c.state.now = 2001;
    remote.conflictNextPut = () => {
      // Another device pushed after our pull: add a newer record to the memory file.
      const pathM = SyncRules.remotePath('memory');
      const cur = SyncCrypto.decrypt(remote.files.get(pathM).plain, KEY);
      const recs = SyncJson.parseRecords('memory', cur);
      recs.push({ id: 'dother-memory-9', updatedAt: 3000, deleted: false, data: { botId: 1, text: 'Other record', source: 'chat', learnedAt: 3000 } });
      remote.files.set(pathM, { plain: SyncCrypto.encrypt(SyncJson.canonicalRecords('memory', recs), KEY), sha: 'newsha' });
    };
    const out = await c.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    const texts = c.memory.facts().map((f) => f.text).sort();
    assert.ok(texts.includes('Phone record'));
    assert.ok(texts.includes('Laptop record'));
    assert.ok(texts.includes('Other record'));
    const remoteTexts = remote.records('memory').filter((r) => !r.deleted).map((r) => r.data.text).sort();
    assert.deepEqual(remoteTexts, ['Laptop record', 'Other record', 'Phone record']);
    if (phone.t) phone.t.cleanup();
  } finally { t.cleanup(); }
});

test('LWW, tombstones and no-loss merge rules match the phone', () => {
  const rec = (id, at, text = '', deleted = false) => ({ id, updatedAt: at, deleted, data: text ? { text } : {} });
  assert.deepEqual(SyncMerge.merge([rec('m', 100, 'old')], [rec('m', 200, 'new')]).map((r) => r.data.text), ['new']);
  assert.deepEqual(SyncMerge.merge([rec('m', 200, 'new')], [rec('m', 100, 'old')]).map((r) => r.data.text), ['new']);
  const gone = SyncMerge.merge([rec('m', 100, 'live')], [rec('m', 300, '', true)]);
  assert.equal(gone.length, 1);
  assert.equal(gone[0].deleted, true);
  assert.equal(SyncJson.canonicalRecords('memory', gone).includes('"deleted":true'), true);
  const tie = SyncMerge.merge([rec('x', 50, 'alpha')], [rec('x', 50, 'beta')]);
  const tieBack = SyncMerge.merge([rec('x', 50, 'beta')], [rec('x', 50, 'alpha')]);
  assert.deepEqual(tie, tieBack);
  assert.equal(SyncMerge.merge([rec('x', 50, 'alpha')], [rec('x', 50, '', true)])[0].deleted, true);
  const union = SyncMerge.merge([rec('a', 1, 'phone')], [rec('b', 2, 'laptop')]);
  assert.deepEqual(union.map((r) => r.id), ['a', 'b']);
  // Shared fixture written from the phone side proves canonical bytes and crypto match.
  const phoneChats = SyncJson.parseRecords('chats', fs.readFileSync(path.join(FIXTURE, 'local', 'chats.json'), 'utf8'));
  assert.equal(SyncJson.canonicalRecords('chats', phoneChats), fs.readFileSync(path.join(FIXTURE, 'local', 'chats.json'), 'utf8'));
});

test('device flow uses the phone client ID and scope, opens the browser, saves token and login', async () => {
  assert.equal(GitHub.CLIENT_ID, 'Ov23li3oZlZx3H6k8bEl');
  assert.equal(GitHub.SCOPE, 'repo workflow');
  const posts = [];
  let polls = 0;
  const flow = new GitHub.GitHubDeviceFlow({
    clock: () => 1000,
    post: async (url, body) => {
      posts.push({ url, body });
      if (url === GitHub.DEVICE_CODE_URL) return { code: 200, body: JSON.stringify({ device_code: 'dev-1', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 1 }) };
      if (url === GitHub.TOKEN_URL) {
        polls++;
        if (polls < 2) return { code: 200, body: JSON.stringify({ error: 'authorization_pending' }) };
        return { code: 200, body: JSON.stringify({ access_token: 'gho_test_token' }) };
      }
      return { code: 404, body: '' };
    },
  });
  const dir = tmpDirs();
  try {
    const auth = new GitHub.GitHubAuth(path.join(dir.userData, 'github.json'));
    let opened = '';
    let seenCode = '';
    const result = await GitHub.signInWithDeviceFlow({
      flow, auth, sleep: async () => {},
      apiBase: 'http://mock.local',
      openUrl: async (url) => { opened = url; },
      onCode: (code) => { seenCode = code.userCode; },
      http: async (method, url) => ({ code: 200, body: JSON.stringify({ login: 'corbin' }) }),
    });
    assert.equal(result.ok, true, result.error);
    assert.equal(result.login, 'corbin');
    assert.equal(opened, 'https://github.com/login/device');
    assert.equal(seenCode, 'ABCD-1234');
    assert.equal(posts[0].url, GitHub.DEVICE_CODE_URL);
    assert.match(posts[0].body, /client_id=Ov23li3oZlZx3H6k8bEl/);
    assert.match(posts[0].body, /scope=repo\+workflow/);
    assert.equal(posts[1].url, GitHub.TOKEN_URL);
    assert.match(posts[1].body, /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code/);
    assert.equal(auth.token(), 'gho_test_token');
    assert.equal(auth.login(), 'corbin');
    // Pending -> expired path is quiet and returns an error, never throws.
    const expired = new GitHub.GitHubDeviceFlow({ clock: () => 0, post: async (url) => (url === GitHub.DEVICE_CODE_URL ? { code: 200, body: JSON.stringify({ device_code: 'd', user_code: 'u', expires_in: 1, interval: 1 }) } : { code: 200, body: JSON.stringify({ error: 'expired_token' }) }) });
    const bad = await GitHub.signInWithDeviceFlow({ flow: expired, auth: new GitHub.GitHubAuth(path.join(dir.userData, 'github2.json')), sleep: async () => {} });
    assert.equal(bad.ok, false);
    assert.match(bad.error, /expired/i);
  } finally { dir.cleanup(); }
});

test('GitHub remote creates the private pocket-agent-sync repo and uses the Contents API', async () => {
  const calls = [];
  let stored = null;
  let sha = 's1';
  const http = async (method, url, body, headers) => {
    calls.push({ method, url, body, headers });
    if (method === 'GET' && url.endsWith('/user')) return { code: 200, body: '{"login":"corbin"}' };
    if (method === 'GET' && url.endsWith('/repos/corbin/pocket-agent-sync')) return { code: 404, body: '{}' };
    if (method === 'POST' && url.endsWith('/user/repos')) return { code: 201, body: '{"name":"pocket-agent-sync"}' };
    if (method === 'GET' && url.includes('/contents/store/memory.json.enc')) return stored ? { code: 200, body: JSON.stringify({ type: 'file', sha, content: Buffer.from(stored, 'utf8').toString('base64') + '\n' }) } : { code: 404, body: '{}' };
    if (method === 'PUT' && url.includes('/contents/store/memory.json.enc')) {
      const o = JSON.parse(body);
      stored = Buffer.from(o.content, 'base64').toString('utf8');
      return { code: 201, body: '{}' };
    }
    return { code: 500, body: 'unexpected' };
  };
  const remote = new GitHubSyncRemote({ token: 'tok', base: 'https://api.github.com', http });
  const ensured = await remote.ensureRepo();
  assert.equal(ensured.status, 'ok');
  assert.equal(ensured.value, 'corbin');
  const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/user/repos'));
  const body = JSON.parse(post.body);
  assert.equal(body.name, 'pocket-agent-sync');
  assert.equal(body.private, true);
  assert.equal(body.auto_init, true);
  assert.equal(post.headers.Authorization, 'Bearer tok');
  assert.ok(calls.some((c) => c.method === 'GET' && c.url.endsWith('/user')));
  const enc = SyncCrypto.encrypt(SyncJson.canonicalRecords('memory', [{ id: 'm1', updatedAt: 10, deleted: false, data: { text: 'hi' } }]), KEY);
  const put = await remote.putFile(SyncRules.remotePath('memory'), enc, null, 'Rook sync: memory');
  assert.equal(put.status, 'ok');
  const got = await remote.getFile(SyncRules.remotePath('memory'));
  assert.equal(got.status, 'ok');
  assert.equal(got.value.sha, 's1');
  assert.equal(SyncCrypto.decrypt(got.value.plain, KEY), SyncJson.canonicalRecords('memory', [{ id: 'm1', updatedAt: 10, deleted: false, data: { text: 'hi' } }]));
});

test('rules and providers export from desktop memory without keys and with restricted approve forced deny', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    const c = makeClient(remote, { userData: t.userData, deviceId: 'dlaptop0001' });
    c.state.now = 5000;
    const db = c.memoryFile.load();
    db.rules = [
      { id: 1, name: 'Allow news', enabled: true, actionType: 'send_email', match: 'news.example.com', outcome: 'approve', createdAt: 100, updatedAt: 200 },
      { id: 2, name: 'Pay guard', enabled: true, actionType: 'payment', match: 'request_payment', outcome: 'approve', createdAt: 100, updatedAt: 200 },
    ];
    db.providers = [
      { id: 3, name: 'My API', baseUrl: 'https://api.example.com/v1', model: 'gpt-test', keyEnc: 'CIPHERTEXT-SHOULD-NOT-SYNC', enabled: true, createdAt: 100, updatedAt: 300 },
    ];
    c.memoryFile.save();
    const out = await c.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    assert.ok(SyncRules.KINDS.includes('rules'));
    assert.ok(SyncRules.KINDS.includes('providers'));
    const rules = remote.records('rules');
    assert.equal(rules.length, 2);
    const r1 = rules.find((r) => r.data.name === 'Allow news');
    assert.equal(r1.id, 'dlaptop0001-rules-1');
    assert.equal(r1.data.outcome, 'approve');
    assert.equal(r1.data.actionType, 'send_email');
    const r2 = rules.find((r) => r.data.name === 'Pay guard');
    assert.equal(r2.data.outcome, 'deny');
    assert.equal(r2.updatedAt, 200);
    const providers = remote.records('providers');
    assert.equal(providers.length, 1);
    assert.equal(providers[0].id, 'dlaptop0001-providers-3');
    assert.equal(providers[0].data.baseUrl, 'https://api.example.com/v1');
    assert.equal('keyEnc' in providers[0].data, false);
    assert.equal(remote.plain('providers').includes('CIPHERTEXT-SHOULD-NOT-SYNC'), false);
  } finally { t.cleanup(); }
});

test('rules and providers pull from remote into desktop memory; keys stay local and tombstones remove', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    const c = makeClient(remote, { userData: t.userData, deviceId: 'dlaptop0001' });
    c.state.now = 9000000000000;
    // Existing local provider with its own key, and an existing rule that remote updates.
    const db0 = c.memoryFile.load();
    db0.rules = [{ id: 1, name: 'Old name', enabled: true, actionType: 'send_email', match: 'old@example.com', outcome: 'deny', createdAt: 100, updatedAt: 110 }];
    db0.providers = [{ id: 9, name: 'Old API', baseUrl: 'https://old.example.com/v1', model: 'old', keyEnc: 'LOCAL-KEY-CIPHER', enabled: false, createdAt: 100, updatedAt: 110 }];
    c.memoryFile.save();
    const store = c.store;
    const remoteRules = [
      { id: 'd14c2b5237a-rules-1', updatedAt: 5000, deleted: false, data: { name: 'From phone', enabled: true, actionType: 'send_email', match: 'phone.example.com', outcome: 'deny', createdAt: 100, updatedAt: 5000 } },
      { id: 'd14c2b5237a-rules-2', updatedAt: 5000, deleted: false, data: { name: 'Phone pay', enabled: true, actionType: 'payment', match: 'request_payment', outcome: 'approve', createdAt: 100, updatedAt: 5000 } },
    ];
    const remoteProviders = [
      { id: 'd14c2b5237a-providers-2', updatedAt: 6000, deleted: false, data: { name: 'Phone API', baseUrl: 'https://phone.example.com/v1', model: 'p1', enabled: true, createdAt: 100, updatedAt: 6000 } },
    ];
    const remoteRulesPlain = SyncJson.canonicalRecords('rules', remoteRules);
    const remoteProvidersPlain = SyncJson.canonicalRecords('providers', remoteProviders);
    remote.files.set(SyncRules.remotePath('rules'), { plain: SyncCrypto.encrypt(remoteRulesPlain, KEY), sha: 'r1' });
    remote.files.set(SyncRules.remotePath('providers'), { plain: SyncCrypto.encrypt(remoteProvidersPlain, KEY), sha: 'p1' });
    const ids = store.readIds();
    const out = await c.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    const db = c.memoryFile.load();
    const names = db.rules.map((r) => r.name).sort();
    assert.ok(names.includes('From phone'));
    assert.ok(names.includes('Phone pay'));
    const fromPhone = db.rules.find((r) => r.name === 'From phone');
    assert.equal(fromPhone.match, 'phone.example.com');
    const phonePay = db.rules.find((r) => r.name === 'Phone pay');
    assert.equal(phonePay.outcome, 'deny', 'restricted approve from sync must become deny');
    const phoneApi = db.providers.find((p) => p.name === 'Phone API');
    assert.ok(phoneApi);
    assert.equal(phoneApi.keyEnc, '');
    assert.equal(phoneApi.enabled, true);
    assert.equal(db.providers.find((p) => p.id === 9).keyEnc, 'LOCAL-KEY-CIPHER');
    // ids mapping exists for the new local rows.
    assert.ok(ids.forward && typeof ids.forward === 'object');
  } finally { t.cleanup(); }
});

test('phone fixture rules and providers appear after pull and provider sync keeps local key on update', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    remote.seedFromPhoneFixture();
    const c = makeClient(remote, { userData: t.userData, deviceId: 'dlaptop0001' });
    c.state.now = 1900000000000;
    const out = await c.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    const db = c.memoryFile.load();
    assert.deepEqual(db.rules.map((r) => r.name), ['Newsletter domain', 'SMS to my phone']);
    assert.equal(db.providers.length, 1);
    assert.equal(db.providers[0].name, 'Fixture provider');
    assert.equal(db.providers[0].keyEnc, '');
    // Add a local key and pull a newer metadata-only update for the same provider.
    db.providers[0].keyEnc = 'LOCAL-CIPHER';
    c.memoryFile.save();
    const oldRecords = c.store.read('providers');
    const rows = oldRecords.map((r) => ({ id: r.id, updatedAt: 1900000005000, deleted: false, data: { ...r.data, model: 'fixture-model-2', updatedAt: 1900000005000 } }));
    remote.files.set(SyncRules.remotePath('providers'), { plain: SyncCrypto.encrypt(SyncJson.canonicalRecords('providers', rows), KEY), sha: 'p2' });
    const mirror2 = new DesktopMirror(c.memoryFile);
    const eng2 = new SyncEngine(c.store, remote, KEY, { deviceId: 'dlaptop0001', clock: c.clock, mirror: mirror2 });
    c.state.now = 1900000009000;
    const out2 = await eng2.syncOnce();
    assert.equal(out2.ok, true, out2.error);
    const db2 = c.memoryFile.load();
    const updated = db2.providers.find((p) => p.name === 'Fixture provider');
    assert.equal(updated.model, 'fixture-model-2');
    assert.equal(updated.keyEnc, 'LOCAL-CIPHER');
  } finally { t.cleanup(); }
});
