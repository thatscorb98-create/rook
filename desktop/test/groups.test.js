'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs, tinyPng } = require('./helpers');
const M = require('../src/lib/memory');
const G = require('../src/lib/groups');
const Tools = require('../src/lib/tools');
const Files = require('../src/lib/files');
const Readers = require('../src/lib/readers');
const Library = require('../src/lib/library');
const Sync = require('../src/lib/sync');
const { SyncRules, SyncJson, SyncCrypto, SyncStore, SyncEngine, SyncIds, DesktopMirror, SyncMerge } = Sync;
const { SyncService } = require('../src/lib/sync-service');
const { GroupRules, GroupLoopGuard, GroupTeamOps, LeadCheckinRules, postCheckin, askWithTimeout, runRound, runTeamCheck, isTeamCheckTurn } = G;

const rook = { id: 1, name: 'Rook', job: 'Lead bot', color: 'blue', lead: 1 };
const scout = { id: 2, name: 'Scout', job: 'Research', color: 'green' };
const ledger = { id: 3, name: 'Ledger', job: 'Money', color: 'amber' };
const fourth = { id: 4, name: 'Fourth', job: 'QA', color: 'teal' };
const bots = [rook, scout, ledger];
const KEY = SyncRules.FALLBACK_KEY;

class FakeRemote {
  constructor() { this.files = new Map(); }
  seedFromPhoneFixture() {
    const dir = path.join(__dirname, 'fixtures', 'phone-store', 'store');
    for (const kind of SyncRules.KINDS) {
      this.files.set(SyncRules.remotePath(kind), { plain: fs.readFileSync(path.join(dir, kind + '.json.enc'), 'utf8'), sha: 'sha-' + kind + '-1' });
    }
  }
  async ensureRepo() { return Sync.ok('corbin'); }
  async getFile(relPath) { const f = this.files.get(relPath); return Sync.ok(f ? { plain: f.plain, sha: f.sha } : null); }
  async putFile(relPath, encrypted, sha) {
    const old = this.files.get(relPath);
    const n = old ? (Number(String(old.sha).split('-').pop()) || 1) + 1 : 1;
    this.files.set(relPath, { plain: encrypted, sha: 's' + n });
    return Sync.ok(true);
  }
  records(kind) {
    const f = this.files.get(SyncRules.remotePath(kind));
    return f ? SyncJson.parseRecords(kind, SyncCrypto.decrypt(f.plain, KEY)) : [];
  }
}

function makeClient(remote, t, { deviceId = 'dA', now = 1000 } = {}) {
  const state = { now };
  const clock = () => state.now;
  const memoryFile = new M.MemoryFile(t.userData);
  const memory = new M.MemoryService(memoryFile, { clock });
  const store = new SyncStore(path.join(t.userData, 'sync'));
  const mirror = new DesktopMirror(memoryFile);
  const engine = new SyncEngine(store, remote, KEY, { deviceId, clock, mirror });
  return { state, memoryFile, memory, store, mirror, engine };
}

test('group rules: 2 to 6 bots, name, Abliterated off, same wording as phone', () => {
  assert.equal(GroupRules.MIN_BOTS, 2);
  assert.equal(GroupRules.MAX_BOTS, 6);
  assert.equal(GroupRules.OFF_LINE, 'Groups: off');
  assert.equal(GroupRules.validateThread('Team', [1, 2], true), 'Abliterated mode has no groups.');
  assert.equal(GroupRules.validateThread('', [1, 2], false), 'A group chat needs a name.');
  assert.equal(GroupRules.validateThread('Team', [1], false), 'Pick at least 2 bots for a group chat.');
  assert.equal(GroupRules.validateThread('Team', [1, 2, 3, 4, 5, 6, 7], false), 'A group chat allows at most 6 bots.');
  assert.equal(GroupRules.validateThread('Team', [1, 2], false), null);
  assert.equal(GroupRules.handoffLine(scout, ledger, 'page check'), 'Scout passed the page check to Ledger');
  assert.equal(GroupRules.timeoutLine('Rook'), 'Rook timed out after 60 s and was skipped.');
  assert.equal(GroupRules.answerLimitLine('Scout'), 'Skipped Scout: answer limit reached (3 bots). Waiting for Corbin.');
  assert.equal(GroupRules.loopBlockedLine(ledger, rook), 'Stopped Ledger handing back to Rook: already answered in this round.');
  assert.equal(GroupRules.limitReachedLine(3), 'Hand-off limit reached (3 per message). The thread waits for Corbin.');
});

test('group routing: @everyone, @Name and plain text match the phone with a 3-answer cap', () => {
  assert.deepEqual(GroupRules.targets('hello team', bots, true, rook).map((b) => b.id), [1, 2, 3]);
  assert.deepEqual(GroupRules.targets('hello team', bots, false, rook).map((b) => b.id), [1]);
  assert.deepEqual(GroupRules.targets('@Scout and @Ledger check this', bots, false, rook).map((b) => b.id), [2, 3]);
  assert.deepEqual(GroupRules.targets('@everyone go', bots, false, rook).map((b) => b.id), [1, 2, 3]);
  const plan = GroupRules.plan('@everyone go', [rook, scout, ledger, fourth], true, rook);
  assert.equal(plan.mode, 'everyone');
  assert.deepEqual(plan.targets.map((b) => b.id), [1, 2, 3]);
  assert.deepEqual(plan.skipped.map((b) => b.id), [4]);
  assert.equal(GroupRules.skippedLine(fourth), 'Skipped Fourth: a full round has at most 3 bots.');
  assert.equal(GroupRules.mentions('email @Scoutish and @Scout', bots).length, 1);
});

test('group guard and team ops stop loops and cap hand-offs at 3', async () => {
  const guard = new GroupLoopGuard();
  guard.queueInitial([1, 2]);
  guard.markAnswered(1);
  const team = new GroupTeamOps({ bots, me: 'Rook', guard, myId: 1 });
  const waiting = await team.send('Rook', 'Scout', 'check this');
  assert.match(waiting, /already waiting/);
  assert.equal(team.loopHit, true);
  guard.markAnswered(2);
  const back = await team.send('Rook', 'Scout', 'check this');
  assert.match(back, /already answered/);
  assert.equal(team.loopHit, true);
  const self = await team.send('Rook', 'Rook', 'x');
  assert.match(self, /cannot send a message to yourself/);
  const ok = await team.send('Rook', 'Ledger', 'numbers');
  assert.match(ok, /Handed to Ledger/);
  assert.equal(guard.handoffs, 1);
  assert.equal(team.handoffs[0][0], 'Ledger');
  assert.match(await team.spawn(), /helper agents are not available in a group chat/);
});

test('runRound: bots answer in order with their own name, 60 s timeout, no loop, per-bot memory, 3-answer cap', async () => {
  const bubbles = [];
  const systems = [];
  const remembered = [];
  const asked = [];
  const plan = GroupRules.plan('@everyone report', [rook, scout, ledger, fourth], false, rook);
  const guard = await runRound({
    text: '@everyone report', plan, bots: [rook, scout, ledger, fourth],
    askBot: async (bot, incoming, team) => {
      asked.push(bot.name);
      if (bot.id === 1) return 'Rook: done';
      if (bot.id === 2) return 'Scout: checked';
      if (bot.id === 3) return 'Ledger: clean';
      return 'should not answer';
    },
    addSystem: (s) => systems.push(s), addBubble: (b, text) => bubbles.push([b.name, text]), remember: (b, text) => remembered.push([b.id, text]),
  });
  assert.deepEqual(asked, ['Rook', 'Scout', 'Ledger']);
  assert.deepEqual(bubbles.map((b) => b[0]), ['Rook', 'Scout', 'Ledger']);
  assert.ok(remembered.some((r) => r[0] === 1 && /Rook: done/.test(r[1])));
  assert.ok(remembered.some((r) => r[0] === 2 && /Scout: checked/.test(r[1])));
  assert.ok(systems.includes('Skipped Fourth: a full round has at most 3 bots.'));
  assert.equal(guard.handoffs, 0);
  assert.equal(guard.answered.size, 3);
  assert.equal(guard.canAnswer(4), false, 'third answer reached the cap; a 4th bot cannot answer');
  assert.equal(asked.includes('Fourth'), false);
});

test('runRound: handoff loops are blocked and a slow bot times out at the limit', async () => {
  const systems = [];
  const plan = GroupRules.plan('hello', bots, false, rook);
  const guard = await runRound({
    text: 'hello', plan, bots, timeoutMs: 20,
    askBot: async (bot, incoming, team) => {
      if (bot.id === 1) {
        await team.send('Rook', 'Scout', 'page check');
        return 'Rook: over to Scout';
      }
      await team.send('Scout', 'Rook', 'back to you');
      return 'Scout: back to Rook';
    },
    addSystem: (s) => systems.push(s),
  });
  assert.ok(systems.includes('Rook passed the page check to Scout'));
  assert.ok(systems.includes('Stopped Scout handing back to Rook: already answered in this round.'));
  assert.equal(guard.answered.size, 2);
  const timed = await askWithTimeout(async () => new Promise(() => {}), scout, 'x', new GroupTeamOps({ bots, me: 'Scout' }), { timeoutMs: 15 });
  assert.deepEqual(timed, { timedOut: true });
});

test('team check: lead asks others first then gives one summary', async () => {
  const bubbles = [];
  const order = [];
  const prompts = [];
  const plan = GroupRules.plan('check with the team', bots, false, rook);
  assert.equal(isTeamCheckTurn('check with the team', plan, rook), true);
  assert.equal(isTeamCheckTurn('hello', plan, rook), false);
  await runTeamCheck({
    lead: rook, text: 'check with the team', bots, otherTargets: [scout, ledger],
    askBot: async (bot, incoming) => { order.push(bot.name); prompts.push([bot.name, incoming]); return `${bot.name} ok`; },
    addBubble: (b, text) => bubbles.push([b.name, text]),
    addSystem: () => {},
  });
  assert.deepEqual(order, ['Scout', 'Ledger', 'Rook']);
  assert.deepEqual(bubbles.map((b) => b[0]), ['Scout', 'Ledger', 'Rook']);
  const leadPrompt = prompts.find((x) => x[0] === 'Rook')[1];
  assert.match(leadPrompt, /Scout: Scout ok/);
  assert.match(leadPrompt, /Ledger: Ledger ok/);
  assert.match(bubbles[2][1], /Rook ok/);
});

test('lead check-in uses the exact phone opener and real job and routine state; Abliterated cannot run', () => {
  assert.equal(LeadCheckinRules.canRun(true, true), false);
  assert.equal(LeadCheckinRules.canRun(false, true), true);
  assert.equal(LeadCheckinRules.openerText('Rook', ['Scout: job = Research; routines: none']), 'Rook check-in: please share your status and one next step.\n- Scout: job = Research; routines: none');
  assert.equal(LeadCheckinRules.validate(24, 0), 'Hour must be 0 to 23.');
  assert.equal(LeadCheckinRules.validate(8, 60), 'Minute must be 0 to 59.');
  const routines = [{ id: 9, botId: 2, name: 'Morning scan', enabled: true, trigger: 'DAILY', atHour: 8, atMinute: 0, nextRunAt: Date.now() + 3600000 }];
  const lines = LeadCheckinRules.stateLines(bots, [1, 2, 3], 1, routines, new Map());
  assert.ok(lines.some((l) => /^Scout: job = Research; routines: Morning scan \(on, daily at 08:00/.test(l)));
  const posted = [];
  const out = postCheckin({
    groups: [{ id: 5, name: 'Release desk', botIds: [1, 2], createdAt: 10, updatedAt: 10 }],
    bots, routines, threadId: 5, addMessage: (m) => posted.push(m), remember: (b, text) => { posted.push({ memory: b.id, text }); },
  });
  assert.equal(out.ok, true);
  assert.equal(out.threadId, 5);
  assert.match(posted[0].text, /^Rook check-in: please share your status and one next step\./);
  assert.match(posted[0].text, /- Scout: job = Research; routines: Morning scan/);
  assert.equal(posted[1].memory, 1);
  const noLead = postCheckin({ groups: [{ id: 6, name: 'No lead', botIds: [2, 3] }], bots, addMessage: () => {} });
  assert.equal(noLead.ok, false);
});

test('phone fixture groups sync pulls into desktop: group appears, check-in resolves to local id, tombstone stays deleted', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    remote.seedFromPhoneFixture();
    const c = makeClient(remote, t, { deviceId: 'dlaptop0001', now: 1900000000000 });
    const out = await c.engine.syncOnce();
    assert.equal(out.ok, true, out.error);
    const db = c.memoryFile.load();
    assert.equal(db.groups.length, 1);
    const group = db.groups[0];
    assert.equal(group.name, 'Release desk');
    assert.deepEqual(group.botIds, [1, 2]);
    assert.equal(group.everyoneReplies, true);
    assert.equal(group.updatedAt, 1800000002000);
    assert.equal(db.checkin.enabled, true);
    assert.equal(db.checkin.hour, 8);
    assert.equal(db.checkin.minute, 30);
    assert.equal(db.checkin.threadId, group.id, 'check-in threadRecordId maps to the new local group id');
    const records = c.store.read('groups');
    assert.equal(records.find((r) => r.id === 'd14c2b5237a-groups-9').deleted, true);
    assert.equal(records.some((r) => r.id === 'd14c2b5237a-groups-9' && !r.deleted), false);
  } finally { t.cleanup(); }
});

test('desktop group sync: last write wins per group, deleted stays deleted, no message body or password is exported', async () => {
  const t = tmpDirs();
  try {
    const remote = new FakeRemote();
    const a = makeClient(remote, t, { deviceId: 'dlaptop0001', now: 1000 });
    const db0 = a.memoryFile.load();
    db0.bots.push({ id: 2, name: 'Scout', job: 'Research', color: 'green', archived: false, createdAt: 10, notify: true });
    db0.bots.push({ id: 3, name: 'Ledger', job: 'Money', color: 'amber', archived: false, createdAt: 10, notify: true });
    db0.accounts = [{ site: 'example.com', username: 'corbin', passwordEnc: 'SECRET-PASSWORD' }];
    a.memoryFile.save();
    const svc = new SyncService({ memoryFile: a.memoryFile, syncDir: path.join(t.userData, 'syncsvc'), auth: { token: () => '', login: () => '' }, incognito: () => false, clock: () => 2000 });
    const created = await svc.groupCreate({ name: 'Release desk', botIds: [1, 2], everyoneReplies: true });
    assert.equal(created.ok, true, created.error);
    await svc.addGroupMessage({ threadId: created.group.id, botId: 1, senderName: 'Rook', color: 'blue', text: 'TOP SECRET MESSAGE BODY', isUser: false, createdAt: 2001 });
    const saved = await svc.checkinSave({ enabled: true, hour: 9, minute: 15, threadId: created.group.id });
    assert.equal(saved.ok, true, saved.error);
    const store = a.store;
    a.mirror.export(store, 'dlaptop0001', 2100);
    const groupRecs = store.read('groups');
    const live = groupRecs.find((r) => !r.deleted && r.data.name === 'Release desk');
    assert.ok(live, 'group definition is exported');
    assert.deepEqual(Object.keys(live.data).sort(), ['botIds', 'createdAt', 'everyoneReplies', 'name', 'updatedAt']);
    const check = groupRecs.find((r) => r.id === SyncRules.CHECKIN_RECORD_ID);
    assert.ok(check);
    assert.equal(check.data.threadRecordId, live.id);
    assert.equal(check.data.threadId, created.group.id);
    const plainGroups = SyncJson.canonicalRecords('groups', groupRecs);
    assert.equal(plainGroups.includes('TOP SECRET MESSAGE BODY'), false, 'message bodies are never synced');
    assert.equal(plainGroups.includes('SECRET-PASSWORD'), false, 'passwords are never synced');
    assert.equal(plainGroups.includes('groupMessages'), false);
    assert.deepEqual(Object.keys(check.data).sort(), ['enabled', 'hour', 'minute', 'threadId', 'threadRecordId', 'updatedAt']);

    // Remote newer update for the same group replaces local (last write wins).
    const remoteNewer = groupRecs.map((r) => r.id === live.id
      ? { ...r, updatedAt: 5000, data: { ...r.data, name: 'Release desk 2', everyoneReplies: false, updatedAt: 5000 } }
      : r);
    remote.files.set(SyncRules.remotePath('groups'), { plain: SyncCrypto.encrypt(SyncJson.canonicalRecords('groups', remoteNewer), KEY), sha: 'g2' });
    const eng2 = new SyncEngine(store, remote, KEY, { deviceId: 'dlaptop0001', clock: () => 6000, mirror: new DesktopMirror(a.memoryFile) });
    const out2 = await eng2.syncOnce();
    assert.equal(out2.ok, true, out2.error);
    let db = a.memoryFile.load();
    const g = db.groups.find((x) => x.id === created.group.id);
    assert.equal(g.name, 'Release desk 2');
    assert.equal(g.everyoneReplies, false);
    assert.equal(g.updatedAt, 5000);

    // A stale local edit does not beat a newer remote record (last write wins per group).
    const staleLocal = { ...live, updatedAt: 5100, data: { ...live.data, name: 'Stale local', updatedAt: 5100 } };
    const newerRemote = { ...live, updatedAt: 7000, data: { ...live.data, name: 'Release desk 3', updatedAt: 7000 } };
    const merged = SyncMerge.merge([staleLocal], [newerRemote]);
    assert.equal(merged[0].data.name, 'Release desk 3');
    assert.equal(merged[0].updatedAt, 7000);

    // Local delete makes a tombstone that wins over the old remote live record.
    const g2 = await svc.groupCreate({ name: 'Local delete', botIds: [1, 2] });
    assert.equal(g2.ok, true, g2.error);
    a.mirror.export(store, 'dlaptop0001', 3000);
    const g2Rec = store.read('groups').find((r) => r.data.name === 'Local delete');
    assert.ok(g2Rec);
    await svc.groupDelete(g2.group.id);
    a.mirror.export(store, 'dlaptop0001', 4000);
    const g2Tomb = store.read('groups').find((r) => r.id === g2Rec.id);
    assert.equal(g2Tomb.deleted, true);
    const mixed = SyncMerge.merge([g2Tomb], [{ ...g2Rec, updatedAt: 3500, data: { ...g2Rec.data, updatedAt: 3500 } }]);
    assert.equal(mixed[0].deleted, true, 'deleted group stays deleted over an older remote record');

    // Remote tombstone deletes the local group, its local messages and clears the check-in link; it never comes back.
    const tombRemote = remoteNewer.map((r) => r.id === live.id ? { id: r.id, updatedAt: 9000, deleted: true, data: {} } : r);
    remote.files.set(SyncRules.remotePath('groups'), { plain: SyncCrypto.encrypt(SyncJson.canonicalRecords('groups', tombRemote), KEY), sha: 'g4' });
    const eng4 = new SyncEngine(store, remote, KEY, { deviceId: 'dlaptop0001', clock: () => 9500, mirror: new DesktopMirror(a.memoryFile) });
    const out4 = await eng4.syncOnce();
    assert.equal(out4.ok, true, out4.error);
    db = a.memoryFile.load();
    assert.equal(db.groups.some((x) => x.id === created.group.id), false);
    assert.equal(db.groupMessages.some((m) => m.threadId === created.group.id), false);
    assert.equal(db.checkin.threadId, -1);
    const pulled = store.read('groups');
    assert.equal(pulled.find((r) => r.id === live.id).deleted, true);
    const mirrorCheck = new DesktopMirror(a.memoryFile);
    mirrorCheck.apply('groups', pulled.find((r) => r.id === live.id), new SyncIds(store.readIds()));
    assert.equal(a.memoryFile.load().groups.some((x) => x.name === 'Release desk 2'), false, 'deleted group stays deleted');
  } finally { t.cleanup(); }
});

test('desktop Abliterated blocks group create, save, delete, check-in and records nothing in Library', async () => {
  const t = tmpDirs();
  try {
    const memoryFile = new M.MemoryFile(t.userData);
    const svc = new SyncService({ memoryFile, syncDir: path.join(t.userData, 'syncsvc'), auth: { token: () => '', login: () => '' }, incognito: () => true, clock: () => 3000 });
    assert.equal((await svc.groupCreate({ name: 'Team', botIds: [1, 2] })).ok, false);
    assert.equal((await svc.groupUpdate({ id: 1, name: 'Team', botIds: [1, 2] })).ok, false);
    assert.equal((await svc.groupDelete(1)).ok, false);
    assert.equal((await svc.checkinSave({ enabled: true, hour: 8, minute: 0, threadId: 1 })).ok, false);
    assert.equal((await svc.postCheckinNow({ hour: 8, minute: 0, threadId: 1 })).ok, false);
    assert.equal(await svc.recordLibraryItem({ botId: 1, kind: 'result', title: 'x', ref: 'x' }), null);
    assert.deepEqual(svc.groupsList(), []);
    const db = memoryFile.load();
    assert.deepEqual(db.groups, []);
    assert.deepEqual(db.groupMessages, []);
    assert.equal(db.checkin.enabled, false);
  } finally { t.cleanup(); }
});

test('desktop Library auto-record: file, image, result and page record same fields and per-bot privacy; Abliterated records nothing', async () => {
  const t = tmpDirs();
  try {
    const items = [];
    const memoryFile = new M.MemoryFile(t.userData);
    const memory = new M.MemoryService(memoryFile, { botId: 2, clock: () => 5000 });
    const files = new Files.FileStore({ docsDir: t.docs, tempDir: t.temp, incognito: () => false });
    const runner = new Tools.ToolRunner({
      memory, files, readers: Readers,
      libraryAdd: async (item) => items.push(item),
      imageBytes: async () => tinyPng(),
      openFile: async () => 'opened',
    });
    const w = await runner.run({ name: 'write_file', args: { name: 'notes.txt', text: 'hi' } });
    assert.equal(w.ok, true);
    const img = await runner.run({ name: 'make_image', args: { prompt: 'a red square' } });
    assert.equal(img.ok, true);
    const res = await runner.run({ name: 'save_result', args: { title: 'Weekly summary', text: 'Revenue is up.\nCosts are flat.' } });
    assert.equal(res.ok, true);
    assert.equal(items.length, 3);
    assert.deepEqual(Object.keys(items[0]).sort(), ['botId', 'createdAt', 'kind', 'preview', 'ref', 'title']);
    assert.equal(items[0].botId, 2, 'per-bot privacy uses this bot id');
    assert.equal(items[0].kind, Library.FILE);
    assert.equal(items[0].title, 'notes.txt');
    assert.equal(items[0].ref, 'notes.txt');
    assert.equal(items[1].kind, Library.IMAGE);
    assert.ok(items[1].title.endsWith('.png'));
    assert.equal(items[2].kind, Library.RESULT);
    assert.equal(items[2].botId, 2);
    assert.equal(items[2].title, 'Weekly summary');
    assert.match(items[2].preview, /Revenue is up/);

    // Saved page uses the same recordLibraryItem shape with kind page.
    const svc = new SyncService({ memoryFile, syncDir: path.join(t.userData, 'syncsvc'), auth: { token: () => '', login: () => '' }, incognito: () => false, clock: () => 6000 });
    const page = await svc.recordLibraryItem({ botId: 1, kind: 'page', title: 'Release notes', ref: 'https://example.test/p', preview: 'https://example.test/p', createdAt: 6000 });
    assert.ok(page);
    assert.equal(page.kind, Library.PAGE);
    assert.equal(page.botId, 1);
    assert.equal(page.ref, 'https://example.test/p');
    const db = memoryFile.load();
    assert.ok(db.library.some((x) => x.kind === 'page' && x.title === 'Release notes'));

    // Abliterated: tools record nothing.
    const abItems = [];
    const abMemory = new M.MemoryService(memoryFile, { incognito: () => true, botId: 2 });
    const abFiles = new Files.FileStore({ docsDir: t.docs, tempDir: t.temp, incognito: () => false });
    const abRunner = new Tools.ToolRunner({
      memory: abMemory, files: abFiles, readers: Readers,
      libraryAdd: async (item) => abItems.push(item), imageBytes: async () => tinyPng(), openFile: async () => 'opened',
    });
    const aw = await abRunner.run({ name: 'write_file', args: { name: 'off.txt', text: 'off' } });
    assert.equal(aw.ok, true);
    const ai = await abRunner.run({ name: 'make_image', args: { prompt: 'a square' } });
    assert.equal(ai.ok, true);
    const ar = await abRunner.run({ name: 'save_result', args: { text: 'secret' } });
    assert.equal(ar.ok, false);
    assert.match(ar.text, /records nothing/);
    assert.equal(abItems.length, 0);
  } finally { t.cleanup(); }
});

test('desktop wiring: Groups tab, group chat, check-in card, Save result and IPC exist', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  for (const name of ['groupsGet', 'groupsCreate', 'groupsUpdate', 'groupsDelete', 'groupChat', 'groupSend', 'groupsCheckinSave', 'groupsCheckinRunNow', 'saveResult']) {
    assert.ok(main.includes("ipcMain.handle('rook:" + name), 'main missing ' + name);
  }
  assert.ok(main.includes('libraryAdd: (item) => syncService.recordLibraryItem(item)'));
  for (const name of ['saveResult', 'groupsGet', 'groupsCreate', 'groupsUpdate', 'groupsDelete', 'groupChat', 'groupSend', 'groupsCheckinSave', 'groupsCheckinRunNow']) {
    assert.ok(preload.includes(name + ':'), 'preload missing ' + name);
  }
  assert.ok(app.includes("showView('groups')"));
  assert.ok(require('../src/lib/nav').areaRows('bots').some((r) => r.target === 'groups'));
  assert.ok(html.includes('id="groupChatView"'));
  assert.ok(html.includes('id="groupInput"'));
  assert.ok(app.includes('async function renderGroups()'));
  assert.ok(app.includes('async function sendGroupMessage()'));
  assert.ok(app.includes('function renderRulesCheckin('));
  assert.ok(app.includes('function saveAnswerResult('));
  assert.ok(app.includes('Lead check-in'));
  assert.ok(app.includes('Groups: off'));
  assert.ok(css.includes('.group-msg.bot'));
  assert.equal(/(color|background)\s*:[^;]*\bpink\b|#ff69b4|#ffc0cb/i.test(css), false, 'no pink colors in styles');
});
