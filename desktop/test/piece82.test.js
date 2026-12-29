'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const RunQueue = require('../src/lib/run-queue');
const Machines = require('../src/lib/machines');
const Sync = require('../src/lib/sync');
const Tools = require('../src/lib/tools');
const Files = require('../src/lib/files');

function makeEnv(t, { incognito = false, now = 1000000 } = {}) {
  const store = new M.MemoryFile(t.userData);
  let clockNow = now;
  const memory = new M.MemoryService(store, {
    incognito: () => incognito,
    clock: () => clockNow,
    activeSessionId: () => 1,
  });
  const runQueue = new RunQueue.RunQueue(store, { desktop: true, clock: () => clockNow });
  const files = new Files.FileStore({ docsDir: t.docs, tempDir: t.temp, incognito: () => incognito });
  return { store, memory, runQueue, files, setNow: (n) => { clockNow = n; }, now: () => clockNow };
}

function peerBeat(id, name, platform, now, canLong = true, extra = {}) {
  return Machines.heartbeat({ id, name, platform, appVersion: extra.appVersion || (platform === 'desktop' ? '0.62.0' : '1.78.0'), canLong }, now, {
    id, name, platform, appVersion: extra.appVersion, canLong, localId: extra.localId,
  });
}

test('piece 82 a machine appears only after a real heartbeat and never invents a name', () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t, { now: 500000 });
    const ownId = e.store.load().localMachineId;
    assert.ok(ownId);
    // Own machine is in the store from migration, but it is not listed until a real heartbeat.
    assert.equal(Machines.listRows(e.memory.allMachines(), ownId, 500000).length, 0);
    e.memory.heartbeatLocal({ now: 500000 });
    const listed = Machines.listRows(e.memory.allMachines(), ownId, 500000);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, ownId);
    assert.equal(listed[0].name, 'This laptop');
    assert.equal(listed[0].reachable, true);
    // A record with no heartbeat (lastSeen 0) never appears, even with a name.
    e.memory.mergeMachine({ id: 'never-seen', name: 'Never seen', platform: 'desktop', lastSeen: 0, canLong: true, updatedAt: 400 });
    assert.equal(e.memory.machines().some((m) => m.id === 'never-seen'), true);
    assert.equal(Machines.listRows(e.memory.allMachines(), ownId, 500000).some((m) => m.id === 'never-seen'), false);
    // A peer name with no heartbeat cannot be invented from an id alone.
    assert.equal(Machines.normalizeMachine({ id: 'mystery', platform: 'desktop', lastSeen: 500000 }, { localId: ownId, now: 500000 }), null);
    // A real peer heartbeat makes the peer appear with its heartbeat name.
    e.memory.mergeMachine(peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', 500000), 500000);
    const rows = Machines.listRows(e.memory.allMachines(), ownId, 500000);
    const peer = rows.find((m) => m.id === 'laptop-corbin');
    assert.ok(peer);
    assert.equal(peer.name, 'Corbin laptop');
    assert.equal(peer.reachable, true);
    assert.match(peer.rowLine, /Reachable now/);
  } finally { t.cleanup(); }
});

test('piece 82 a stale machine shows not reachable and is not offered for work', () => {
  const t = tmpDirs();
  try {
    const now = 1000000;
    const e = makeEnv(t, { now });
    e.memory.heartbeatLocal({ now });
    const ownId = e.store.load().localMachineId;
    const stale = peerBeat('spare-tablet', 'Spare tablet', 'phone', now - Machines.STALE_MS - 1000, false);
    e.memory.mergeMachine(stale, now);
    const rows = Machines.listRows(e.memory.allMachines(), ownId, now);
    const row = rows.find((m) => m.id === 'spare-tablet');
    assert.ok(row);
    assert.equal(row.reachable, false);
    assert.equal(row.offered, false);
    assert.match(row.statusLine, /^Not reachable/);
    assert.match(row.statusLine, /last seen/);
    assert.match(row.longLine, /Cannot run a long job right now/);
    assert.equal(Machines.isOffered(stale, now), false);
    const explicit = Machines.pick('Check the weather', e.memory.allMachines(), ownId, now, 'spare-tablet');
    assert.equal(explicit.ok, false);
    assert.match(explicit.error, /Spare tablet is not reachable now/);
    // With only a stale peer reachable there is no machine to run on.
    const onlyStale = [e.memory.machine('spare-tablet')];
    assert.equal(Machines.pick('Check the weather', onlyStale, ownId, now, 'auto').ok, false);
    assert.match(Machines.pick('Check the weather', onlyStale, ownId, now, 'auto').error, /No machine is reachable now/);
  } finally { t.cleanup(); }
});

test('piece 82 an explicit choice overrides auto and an unreachable choice is refused', () => {
  const t = tmpDirs();
  try {
    const now = 2000000;
    const e = makeEnv(t, { now });
    e.memory.heartbeatLocal({ now });
    const ownId = e.store.load().localMachineId;
    const laptop = peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now);
    e.memory.mergeMachine(laptop, now);
    // Quick work would normally stay here, but the explicit laptop choice wins.
    const pickLaptop = Machines.pick('Check the weather', e.memory.allMachines(), ownId, now, 'laptop-corbin');
    assert.equal(pickLaptop.ok, true);
    assert.equal(pickLaptop.machineId, 'laptop-corbin');
    assert.equal(pickLaptop.name, 'Corbin laptop');
    assert.equal(pickLaptop.reason, 'You picked Corbin laptop.');
    // File work would pick a laptop, but explicit "this" wins.
    const pickHere = Machines.pick('Read the local files in my Documents folder', e.memory.allMachines(), ownId, now, 'this');
    assert.equal(pickHere.ok, true);
    assert.equal(pickHere.machineId, ownId);
    assert.equal(pickHere.name, 'This laptop');
    // Spoken machine name parses to an explicit choice too.
    assert.equal(Machines.parseChoice('Read my files on Corbin laptop', e.memory.allMachines()), 'laptop-corbin');
    assert.equal(Machines.parseChoice('Open the local files on the laptop', e.memory.allMachines()), 'this');
  } finally { t.cleanup(); }
});

test('piece 82 auto picks the laptop for a file job and the phone for a quick one with the real reason', () => {
  const now = 3000000;
  const phone = peerBeat('phone-corbin', 'Corbin phone', 'phone', now, false);
  const laptop = peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now, true);
  const all = [phone, laptop];
  const filePick = Machines.pick('Read the local files in my Documents folder', all, 'phone-corbin', now, 'auto');
  assert.equal(filePick.ok, true);
  assert.equal(filePick.machineId, 'laptop-corbin');
  assert.equal(filePick.reason, 'Corbin laptop was picked because this job needs local files.');
  const longPick = Machines.pick('Run a long batch download', all, 'phone-corbin', now, 'auto');
  assert.equal(longPick.ok, true);
  assert.equal(longPick.machineId, 'laptop-corbin');
  assert.equal(longPick.reason, 'Corbin laptop was picked because this job may take a long time.');
  const quickPick = Machines.pick('Check the weather', all, 'phone-corbin', now, 'auto');
  assert.equal(quickPick.ok, true);
  assert.equal(quickPick.machineId, 'phone-corbin');
  assert.equal(quickPick.reason, 'Corbin phone was picked because this job is quick.');
  // On this desktop, quick work stays on this laptop with the same plain reason shape.
  const desktopPick = Machines.pick('Check the weather', [peerBeat('desk-local', 'This laptop', 'desktop', now), laptop], 'desk-local', now, 'auto');
  assert.equal(desktopPick.machineId, 'desk-local');
  assert.equal(desktopPick.reason, 'This laptop was picked because this job is quick.');
});

test('piece 82 a lost machine stops the job with Retry here/there and never runs twice', () => {
  const t = tmpDirs();
  try {
    const now = 4000000;
    const e = makeEnv(t, { now });
    e.memory.heartbeatLocal({ now });
    const ownId = e.store.load().localMachineId;
    e.memory.mergeMachine(peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now), now);
    const row = e.runQueue.add({
      botId: 1, botName: 'Rook', prompt: 'Read the local files on the laptop', startedAt: now,
      machineId: 'laptop-corbin', machineName: 'Corbin laptop', machineChoice: 'laptop-corbin',
      machineReason: 'Corbin laptop was picked because this job needs local files.',
    });
    e.runQueue.start(row.id);
    assert.equal(e.runQueue.active().length, 1);
    // The laptop heartbeat goes stale.
    const later = now + Machines.STALE_MS + 5000;
    e.setNow(later);
    e.memory.heartbeatLocal({ now: later });
    const lost = e.runQueue.markMachineLost(row.id, 'Corbin laptop', later);
    assert.equal(lost.status, RunQueue.STATUS.INTERRUPTED);
    assert.equal(lost.machineLost, true);
    assert.equal(lost.result, Machines.lostLine('Corbin laptop'));
    assert.match(lost.result, /Corbin laptop went away during this job\. Nothing is running on either machine now\./);
    assert.equal(e.runQueue.active().length, 0, 'the stopped job is not active any more');
    const opts = Machines.retryOptions(lost, e.memory.allMachines(), ownId, later);
    assert.equal(opts.here.ok, true);
    assert.equal(opts.here.label, 'Retry here');
    assert.equal(opts.there.ok, false, 'stale machine is not offered for Retry there');
    assert.match(opts.there.reason, /not reachable now/);
    // Retry there is refused while the machine is stale.
    assert.equal(e.runQueue.retryOn(row.id, e.memory.machine('laptop-corbin'), 'there', later).ok, false);
    // Retry here moves the same job to this laptop, once.
    const retried = e.runQueue.retryOn(row.id, e.memory.machine(ownId), 'here', later);
    assert.equal(retried.ok, true);
    assert.equal(retried.run.machineId, ownId);
    assert.equal(retried.run.machineName, 'This laptop');
    assert.equal(retried.run.status, RunQueue.STATUS.QUEUED);
    assert.equal(retried.run.machineLost, false);
    assert.equal(retried.run.machineChoice, 'this');
    assert.equal(e.runQueue.active().length, 1);
    // The same job cannot be claimed by the old machine or a second machine at the same time.
    assert.equal(Machines.canStartOn(retried.run, ownId, e.runQueue.active()), true);
    assert.equal(Machines.canStartOn(retried.run, 'laptop-corbin', e.runQueue.active()), false);
    // A second active row for the same prompt and bot cannot run on another machine.
    const duplicate = { ...retried.run, id: 999, machineId: 'other-machine', status: 'running' };
    assert.equal(Machines.canStartOn(duplicate, 'other-machine', e.runQueue.active()), false);
    // A lost row is not active and cannot be silently restarted by a second claim.
    assert.equal(Machines.canStartOn({ ...lost, machineLost: true, status: 'queued' }, 'laptop-corbin', []), false);
  } finally { t.cleanup(); }
});

test('piece 82 the job card shows its machine and the lost card shows Retry here and Retry there', () => {
  const t = tmpDirs();
  try {
    const now = 5000000;
    const e = makeEnv(t, { now });
    e.memory.heartbeatLocal({ now });
    const ownId = e.store.load().localMachineId;
    const row = e.runQueue.add({ botId: 1, botName: 'Rook', prompt: 'Check the weather', startedAt: now, machineChoice: 'auto', machineReason: 'This laptop was picked because this job is quick.' });
    assert.equal(row.machineId, ownId);
    assert.equal(row.machineName, 'This laptop');
    assert.equal(Machines.jobMachineLine(row, e.memory.allMachines(), ownId, now), 'On This laptop');
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
    const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
    const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'preload.js'), 'utf8');
    for (const needle of ['job-card', 'job-machine', "'On ' +", 'lost-machine', 'Retry here', 'Retry there', 'run-retry-here', 'run-retry-there', 'machine-row', 'machine-not-offered']) {
      assert.ok(app.includes(needle), 'renderer must include ' + needle);
    }
    assert.match(css, /\.job-card/);
    assert.match(css, /\.machine-row/);
    assert.match(css, /\.lost-machine/);
    for (const ipc of ['rook:machines', 'rook:machineRename', 'rook:machineRemove', 'rook:machineRefresh']) {
      assert.ok(main.includes(ipc), 'main must handle ' + ipc);
      assert.ok(preload.includes(ipc.replace('rook:', 'rook:')), 'preload must expose ' + ipc);
    }
    const nav = require('../src/lib/nav');
    assert.ok(nav.settingsRows().some((r) => r.target === 'machines'));
    assert.equal(nav.tabForView('machines'), 'hub-settings');
  } finally { t.cleanup(); }
});

test('piece 82 rename and remove survive sync newest-wins and a removed machine never comes back', () => {
  const t = tmpDirs();
  try {
    const now = 6000000;
    const e = makeEnv(t, { now });
    e.memory.heartbeatLocal({ now });
    e.memory.mergeMachine(peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now), now);
    e.setNow(now + 1000);
    const ren = e.memory.renameMachine('laptop-corbin', 'Den laptop');
    assert.equal(ren.ok, true);
    assert.equal(e.memory.machine('laptop-corbin').name, 'Den laptop');
    // An older heartbeat with the old name must not overwrite the rename.
    e.memory.mergeMachine(peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now + 200), now + 1000);
    assert.equal(e.memory.machine('laptop-corbin').name, 'Den laptop');
    // Newest-wins merge directly.
    const older = { ...peerBeat('laptop-corbin', 'Old name', 'desktop', now, true), updatedAt: now };
    const newer = Machines.renameMachine(older, 'New name', now + 5000);
    assert.equal(Machines.mergeNewest(older, newer, now + 6000).name, 'New name');
    assert.equal(Machines.mergeNewest(newer, older, now + 6000).name, 'New name');
    // Remove creates a tombstone. A later heartbeat or newer sync record must not bring it back.
    e.setNow(now + 2000);
    const rm = e.memory.removeMachine('laptop-corbin');
    assert.equal(rm.ok, true);
    assert.equal(e.memory.machines().some((m) => m.id === 'laptop-corbin'), false, 'removed machine is not listed');
    const tomb = e.memory.machine('laptop-corbin');
    assert.equal(tomb.deleted, true);
    const laterBeat = { ...peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now + 9000), updatedAt: now + 9000 };
    assert.equal(Machines.mergeNewest(tomb, laterBeat, now + 10000).deleted, true);
    e.memory.mergeMachine(laterBeat, now + 10000);
    assert.equal(e.memory.machine('laptop-corbin').deleted, true);
    assert.equal(e.memory.machines().some((m) => m.id === 'laptop-corbin'), false);
    // Export carries the tombstone with a stamp that wins over old heartbeat records.
    const store = new Sync.SyncStore(path.join(t.userData, 'sync'));
    const mirror = new Sync.DesktopMirror(e.store);
    mirror.export(store, 'deskA', now + 12000);
    const recs = store.read('machines');
    const tomRec = recs.find((r) => r.data && r.data.id === 'laptop-corbin');
    assert.ok(tomRec);
    assert.equal(tomRec.data.deleted, true);
    assert.ok(tomRec.updatedAt >= now + 12000);
    // Applying an older non-deleted remote record on another copy keeps the tombstone.
    const eB = makeEnv(t, { now: now + 20000 });
    eB.memory.mergeMachine(peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now), now + 20000);
    const ids = new Sync.SyncIds(store.readIds());
    const mirrorB = new Sync.DesktopMirror(eB.store);
    const stale = { id: tomRec.id, updatedAt: now + 100, deleted: false, data: { ...tomRec.data, deleted: false, name: 'Corbin laptop', lastSeen: now + 100 } };
    mirrorB.apply('machines', stale, ids);
    assert.equal(eB.memory.machine('laptop-corbin').deleted, true);
    mirrorB.apply('machines', tomRec, ids);
    assert.equal(eB.memory.machine('laptop-corbin').deleted, true);
    assert.equal(eB.memory.machines().some((m) => m.id === 'laptop-corbin'), false);
    // Rename newest-wins through sync too.
    const eC = makeEnv(t, { now: now + 30000 });
    eC.memory.mergeMachine(peerBeat('tablet-1', 'Tablet', 'phone', now), now + 30000);
    const recNew = { id: 'rec-rename', updatedAt: now + 5000, deleted: false, data: { type: 'machine', id: 'tablet-1', name: 'Kitchen tablet', platform: 'phone', appVersion: '1.78.0', lastSeen: now, canLong: false, updatedAt: now + 5000, nameUpdatedAt: now + 4000, deleted: false } };
    const recOld = { id: 'rec-rename', updatedAt: now + 1000, deleted: false, data: { type: 'machine', id: 'tablet-1', name: 'Old tablet', platform: 'phone', appVersion: '1.78.0', lastSeen: now, canLong: false, updatedAt: now + 1000, deleted: false } };
    const mirrorC = new Sync.DesktopMirror(eC.store);
    const idsC = new Sync.SyncIds(store.readIds());
    mirrorC.apply('machines', recNew, idsC);
    assert.equal(eC.memory.machine('tablet-1').name, 'Kitchen tablet');
    mirrorC.apply('machines', recOld, idsC);
    assert.equal(eC.memory.machine('tablet-1').name, 'Kitchen tablet');
  } finally { t.cleanup(); }
});

test('piece 82 removing a machine removes only the entry, not its data, and never stores secrets', () => {
  const t = tmpDirs();
  try {
    const now = 7000000;
    const e = makeEnv(t, { now });
    e.memory.heartbeatLocal({ now });
    e.memory.remember('Corbin keeps files on the laptop', 'chat');
    e.memory.startTask('Check the laptop backup');
    e.memory.saveMessage('user', 'Read the local files');
    e.files.write('laptop-notes.txt', 'Important local data');
    e.memory.mergeMachine(peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now), now);
    const before = {
      files: e.store.load().files.length,
      facts: e.store.load().facts.length,
      tasks: e.store.load().tasks.length,
      messages: e.store.load().messages.length,
      runQueue: e.store.load().runQueue.length,
    };
    const rm = e.memory.removeMachine('laptop-corbin');
    assert.equal(rm.ok, true);
    assert.match(rm.line, /Files and data on that machine stay where they are/);
    const after = {
      files: e.store.load().files.length,
      facts: e.store.load().facts.length,
      tasks: e.store.load().tasks.length,
      messages: e.store.load().messages.length,
      runQueue: e.store.load().runQueue.length,
    };
    assert.deepEqual(after, before);
    assert.ok(e.files.find('laptop-notes.txt'));
    assert.equal(e.memory.facts()[0].text, 'Corbin keeps files on the laptop');
    assert.ok(e.memory.openTasks().some((x) => x.text === 'Check the laptop backup'));
    // Machine records never hold passwords, tokens or keys.
    const m = peerBeat('phone-1', 'Phone', 'phone', now, false);
    const json = JSON.stringify(m).toLowerCase();
    for (const word of ['password', 'token', 'secret', 'apikey', 'api_key']) assert.equal(json.includes(word), false);
  } finally { t.cleanup(); }
});

test('piece 82 schema 16 migration goes to 18, keeps old fields and puts old jobs on this device', () => {
  const t = tmpDirs();
  try {
    const old = {
      schema: 16,
      bots: [{ id: 1, name: 'Rook', job: 'Primary bot.', color: 'blue', archived: false, createdAt: 10, allowedModels: '', allowedProviders: '' }],
      facts: [{ id: 1, botId: 1, text: 'Corbin likes chess', learnedAt: 20, source: 'chat' }],
      tasks: [{ id: 1, botId: 1, text: 'Open task', status: 'open', done: '', updatedAt: 30 }],
      messages: [{ id: 1, botId: 1, role: 'user', content: 'Hello old chat', createdAt: 40, sessionId: 1 }],
      sessions: [{ id: 1, botId: 1, title: 'Old chat', createdAt: 40, updatedAt: 40 }],
      draftCards: [{ id: 'd1', botId: 1, sessionId: 1, kind: 'email', status: 'draft', target: 'a@b.test', subject: 'S', body: 'B', actionJson: '{}', createdAt: 50, updatedAt: 50 }],
      runQueue: [{ id: 1, botId: 1, botName: 'Rook', prompt: 'Old job from before machines', startedAt: 60, step: 2, status: 'done', result: 'old result text', finishedAt: 70, away: false, retried: false, source: 'chat', kind: 'run' }],
      skills: [], files: [], library: [], rules: [], approvals: [], approvalHistory: [],
      myDetails: { name: 'Corbin' }, bookings: [], payments: [], vault: [], timers: [], routines: [],
      groups: [], groupMessages: [], teams: [], teamRuns: [], teamMessages: [], followUps: [],
      connectorAccounts: { slack: { accounts: [], updatedAt: 0 }, teams: { accounts: [], updatedAt: 0 }, x: { accounts: [], updatedAt: 0 }, github: { accounts: [], updatedAt: 0 } },
      providers: [], notes: [], botSections: ['Bots'], nextIds: {},
    };
    fs.writeFileSync(path.join(t.userData, 'memory.json'), JSON.stringify(old));
    const store = new M.MemoryFile(t.userData);
    const db = store.load();
    assert.equal(M.SCHEMA_VERSION, 20);
    assert.equal(db.schema, 20);
    assert.ok(db.localMachineId);
    assert.ok(Array.isArray(db.machines));
    const own = db.machines.find((m) => m.id === db.localMachineId);
    assert.ok(own);
    assert.equal(own.name, 'This laptop');
    assert.equal(db.runQueue[0].prompt, 'Old job from before machines');
    assert.equal(db.runQueue[0].result, 'old result text');
    assert.equal(db.runQueue[0].machineId, db.localMachineId);
    assert.equal(db.runQueue[0].machineName, 'This laptop');
    assert.equal(db.runQueue[0].machineChoice, 'this');
    assert.equal(db.messages[0].content, 'Hello old chat');
    assert.equal(db.facts[0].text, 'Corbin likes chess');
    assert.equal(db.myDetails.name, 'Corbin');
    assert.equal(db.draftCards.length, 1);
    const disk = JSON.parse(fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8'));
    assert.equal(disk.schema, 20);
    assert.equal(disk.runQueue[0].machineId, db.localMachineId);
  } finally { t.cleanup(); }
});

test('piece 82 which_machine answers from the real job record and job machine travels through sync', async () => {
  const t = tmpDirs();
  const tB = tmpDirs();
  try {
    const now = 8000000;
    const eA = makeEnv(t, { now });
    eA.memory.heartbeatLocal({ now });
    const ownA = eA.store.load().localMachineId;
    eA.memory.mergeMachine(peerBeat('laptop-corbin', 'Corbin laptop', 'desktop', now), now);
    assert.equal(Machines.answerLine(null, eA.memory.allMachines(), ownA, now), 'No job has run yet. This device is This laptop.');
    const row = eA.runQueue.add({ botId: 1, botName: 'Rook', prompt: 'Read the local files on the laptop', startedAt: now, machineId: 'laptop-corbin', machineName: 'Corbin laptop', machineChoice: 'laptop-corbin', machineReason: 'Corbin laptop was picked because this job needs local files.' });
    const runner = new Tools.ToolRunner({
      memory: eA.memory,
      files: eA.files,
      readers: {},
      keys: { gemini: '', nvidia: '', kitani: '', agentmail: '', stripeRestricted: '', stripeWebhook: '', tavily: '' },
      machineAnswer: () => Machines.answerLine(eA.runQueue.row(row.id), eA.memory.allMachines(), ownA, now),
    });
    const answer = await runner.run({ name: 'which_machine', args: {} });
    assert.equal(answer.ok, true);
    assert.equal(answer.text, 'This job is on Corbin laptop.');
    const lost = eA.runQueue.markMachineLost(row.id, 'Corbin laptop', now + 500);
    assert.equal(Machines.answerLine(lost, eA.memory.allMachines(), ownA, now + 500), 'That job was on Corbin laptop, which went away.');
    // The running job's machine syncs newest-wins to another copy with the same job.
    const store = new Sync.SyncStore(path.join(t.userData, 'sync'));
    const mirrorA = new Sync.DesktopMirror(eA.store);
    mirrorA.export(store, 'deskA', now + 1000);
    const recs = store.read('machines');
    const jobRec = recs.find((r) => r.data && r.data.type === 'job' && r.data.prompt === 'Read the local files on the laptop');
    assert.ok(jobRec, 'job machine record is exported');
    assert.equal(jobRec.data.machineId, 'laptop-corbin');
    assert.equal(jobRec.data.machineName, 'Corbin laptop');
    assert.equal(jobRec.data.machineReason, 'Corbin laptop was picked because this job needs local files.');
    const eB = makeEnv(tB, { now: now + 2000 });
    const oldRow = eB.runQueue.add({ botId: 1, botName: 'Rook', prompt: 'Read the local files on the laptop', startedAt: now, machineChoice: 'auto' });
    eB.runQueue.update(oldRow.id, { machineId: eB.store.load().localMachineId, machineName: 'This laptop', updatedAt: now - 100 });
    const mirrorB = new Sync.DesktopMirror(eB.store);
    const ids = new Sync.SyncIds(store.readIds());
    mirrorB.apply('machines', jobRec, ids);
    const synced = eB.runQueue.row(oldRow.id);
    assert.equal(synced.machineId, 'laptop-corbin');
    assert.equal(synced.machineName, 'Corbin laptop');
    assert.equal(synced.machineReason, 'Corbin laptop was picked because this job needs local files.');
    // An older job record must not overwrite the newer machine choice.
    const olderRec = { id: jobRec.id, updatedAt: jobRec.updatedAt - 100, deleted: false, data: { ...jobRec.data, machineId: 'old-machine', machineName: 'Old machine' } };
    mirrorB.apply('machines', olderRec, ids);
    assert.equal(eB.runQueue.row(oldRow.id).machineId, 'laptop-corbin');
  } finally { t.cleanup(); tB.cleanup(); }
});

test('piece 82 Abliterated mode shows no machines and writes nothing', () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t, { incognito: true, now: 9000000 });
    assert.equal(e.memory.heartbeatLocal(), null);
    assert.deepEqual(e.memory.machines(), []);
    assert.equal(e.memory.renameMachine('x', 'Name').ok, false);
    assert.equal(e.memory.removeMachine('x').ok, false);
    assert.match(e.memory.renameMachine('x', 'Name').error, /Abliterated/);
    assert.deepEqual(e.memory.allMachines(), []);
  } finally { t.cleanup(); }
});
