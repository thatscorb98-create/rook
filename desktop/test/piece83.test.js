'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const RunQueue = require('../src/lib/run-queue');
const Machines = require('../src/lib/machines');
const Sync = require('../src/lib/sync');
const Handoffs = require('../src/lib/handoffs');
const { HandoffService } = require('../src/lib/handoff-service');
const { SyncService } = require('../src/lib/sync-service');

const KEY = Sync.SyncRules.FALLBACK_KEY;

/** Shared real CAS remote: same encrypted file + sha conflict rules as GitHub contents API. */
class SharedRemote {
  constructor() {
    this.files = new Map();
    this.seq = 0;
    this.puts = 0;
    this.conflicts = 0;
  }
  async ensureRepo() { return Sync.ok('proof'); }
  async getFile(relPath) {
    const f = this.files.get(relPath);
    return Sync.ok(f ? { plain: f.plain, sha: f.sha } : null);
  }
  async putFile(relPath, encrypted, sha, message) {
    // Small async gap makes two devices racing truly overlap before the sha check.
    await new Promise((r) => setImmediate(r));
    const cur = this.files.get(relPath);
    if (cur && sha !== cur.sha) { this.conflicts++; return Sync.conflict('sha mismatch'); }
    if (!cur && sha) { this.conflicts++; return Sync.conflict('file changed'); }
    const next = { plain: String(encrypted), sha: 'sha-' + (++this.seq), message: String(message || '') };
    this.files.set(relPath, next);
    this.puts++;
    return Sync.ok(next.sha);
  }
}

function auth() {
  return { token: () => 'proof-token', login: () => 'proof' };
}

function makeDevice(t, sub, remote, { machineName = 'Corbin laptop', machineId = '' } = {}) {
  const root = path.join(t.root, sub);
  const userData = path.join(root, 'appdata');
  const docs = path.join(root, 'Documents', 'Rook');
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(docs, { recursive: true });
  let now = 1000000;
  const clock = () => now;
  const store = new M.MemoryFile(userData);
  if (machineId) {
    const db = store.load();
    db.localMachineId = machineId;
    if (Array.isArray(db.machines) && db.machines[0]) db.machines[0].id = machineId;
    store.save();
  }
  const memory = new M.MemoryService(store, { clock, activeSessionId: () => 1 });
  const runQueue = new RunQueue.RunQueue(store, { desktop: true, clock });
  const db0 = store.load();
  const ownId = String(db0.localMachineId);
  memory.renameMachine(ownId, machineName);
  memory.heartbeatLocal({ now });
  const syncService = new SyncService({
    memoryFile: store, syncDir: path.join(userData, 'sync'), auth: auth(), key: KEY,
    clock, remoteFactory: () => remote, debounceMs: 5, retryMs: 5,
  });
  const env = {
    root, userData, docs, store, memory, runQueue, syncService, remote, ownId, machineName,
    setNow: (v) => { now = v; }, now: () => now,
  };
  env.localMachine = () => {
    const db = store.load();
    const id = String(db.localMachineId || '');
    const m = (db.machines || []).find((x) => x && x.id === id);
    return { id, name: (m && m.name) || machineName };
  };
  env.handoffService = new HandoffService({
    memory, store, runQueue, syncService, localMachine: env.localMachine, syncKey: KEY,
    clock, runner: null, canRun: () => true, log: () => {}, onUpdate: null,
  });
  return env;
}

async function seedTwo(t, opts = {}) {
  const remote = new SharedRemote();
  const phone = makeDevice(t, 'phone', remote, { machineName: opts.askerName || 'This phone', machineId: opts.askerId || 'phone-asker' });
  const laptop = makeDevice(t, 'laptop', remote, { machineName: opts.targetName || 'Corbin laptop', machineId: opts.targetId || 'desk-target' });
  phone.setNow(2000000); laptop.setNow(2000000);
  phone.memory.heartbeatLocal({ now: 2000000 }); laptop.memory.heartbeatLocal({ now: 2000000 });
  await phone.syncService.syncNow();
  await laptop.syncService.syncNow();
  await phone.syncService.syncNow();
  return { remote, phone, laptop };
}

function sendJob(phone, laptop, extra = {}) {
  return phone.handoffService.send({
    targetMachineId: laptop.ownId, targetMachineName: laptop.machineName,
    askerMachineId: phone.ownId, askerMachineName: phone.machineName,
    botId: 1, botName: 'Rook', prompt: extra.prompt || 'Save the handoff note in the laptop files.',
    settings: extra.settings || { source: 'chat', model: 'proof-model', machineChoice: laptop.ownId, fromApp: 'Rook desktop' },
    queuedAt: phone.now(), machineChoice: laptop.ownId, machineReason: 'You picked Corbin laptop.',
  });
}

test('piece 83 a queued handoff has the exact fields, state and sanitized settings', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    const r = sendJob(phone, laptop, {
      prompt: 'Save the handoff note in the laptop files.',
      settings: {
        source: 'chat', model: 'proof-model', machineChoice: laptop.ownId,
        apiKey: 'secret-abc', token: 'tok-value', password: 'pw-value',
        nested: { note: 'keep me', auth: 'Bearer xyz', deeper: { secretValue: 'nope', ok: 2 } },
      },
    });
    assert.equal(r.ok, true);
    const h = phone.handoffService.get(r.handoff.id);
    assert.match(h.id, /^h-phone-asker-\d+-/);
    assert.equal(h.targetMachineId, laptop.ownId);
    assert.equal(h.targetMachineName, 'Corbin laptop');
    assert.equal(h.askerMachineId, phone.ownId);
    assert.equal(h.askerMachineName, 'This phone');
    assert.equal(h.botId, 1);
    assert.equal(h.botName, 'Rook');
    assert.equal(h.prompt, 'Save the handoff note in the laptop files.');
    assert.deepEqual(h.settings, { source: 'chat', model: 'proof-model', machineChoice: laptop.ownId, nested: { note: 'keep me', deeper: { ok: 2 } } });
    assert.equal(h.queuedAt, 2000000);
    assert.equal(h.state, Handoffs.STATES.QUEUED);
    assert.equal(h.takenBy, '');
    assert.equal(h.result, '');
    assert.deepEqual(h.files, []);
    assert.equal(h.expiresAt, h.queuedAt + Handoffs.LIMIT_MS);
    assert.equal(h.updatedAt, h.queuedAt);
    const row = phone.runQueue.rows().find((x) => x.handoffId === h.id);
    assert.ok(row, 'linked chat card row exists');
    assert.equal(row.status, RunQueue.STATUS.QUEUED);
    assert.equal(row.machineId, laptop.ownId);
    assert.equal(row.machineName, 'Corbin laptop');
    assert.match(row.lastNote, /Waiting for Corbin laptop/);
    assert.match(row.lastNote, /queued at/);
    assert.match(Handoffs.stampLine(h), /Waiting for Corbin laptop · queued at /);
    // Nothing secret travels in the record or its settings.
    const text = JSON.stringify(h);
    for (const bad of ['secret-abc', 'tok-value', 'pw-value', 'Bearer xyz', 'nope', 'apiKey', 'password', 'token', 'secretValue']) {
      assert.equal(text.includes(bad), false, 'handoff must not contain ' + bad);
    }
  } finally { t.cleanup(); }
});

test('piece 83 a device takes only handoffs addressed to itself', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    let ran = 0;
    laptop.handoffService.runner = (h) => { ran++; laptop.handoffService.runnerDone(h.id, 'Done.', []); };
    const r = phone.handoffService.send({
      targetMachineId: 'some-other-machine', targetMachineName: 'Other laptop',
      askerMachineId: phone.ownId, askerMachineName: phone.machineName,
      prompt: 'This is for another machine.', queuedAt: phone.now(),
    });
    await phone.syncService.syncNow();
    await laptop.syncService.syncNow();
    laptop.handoffService.onSyncPulled();
    assert.equal(laptop.handoffService.get(r.handoff.id).state, Handoffs.STATES.QUEUED);
    await laptop.handoffService.pollOnce(laptop.now());
    assert.equal(ran, 0, 'wrong machine must leave it alone');
    assert.equal(Handoffs.canTake(laptop.handoffService.get(r.handoff.id), laptop.ownId, laptop.now()), false);
    // The item for this machine is claimed once.
    const mine = sendJob(phone, laptop);
    await phone.syncService.syncNow();
    await laptop.handoffService.pollOnce(laptop.now());
    assert.equal(ran, 1);
    assert.equal(laptop.handoffService.get(mine.handoff.id).state, Handoffs.STATES.DONE);
  } finally { t.cleanup(); }
});

test('piece 83 two devices racing produce exactly one taker with a real CAS conflict', async () => {
  const t = tmpDirs();
  try {
    const remote = new SharedRemote();
    const phone = makeDevice(t, 'race-phone', remote, { machineName: 'This phone', machineId: 'phone-race' });
    const a = makeDevice(t, 'race-target-a', remote, { machineName: 'Corbin laptop', machineId: 'desk-target' });
    const b = makeDevice(t, 'race-target-b', remote, { machineName: 'Corbin laptop', machineId: 'desk-target' });
    for (const d of [phone, a, b]) { d.setNow(3000000); d.memory.heartbeatLocal({ now: 3000000 }); }
    await phone.syncService.syncNow();
    await a.syncService.syncNow();
    const sent = sendJob(phone, a);
    await phone.syncService.syncNow();
    await a.syncService.syncNow();
    await b.syncService.syncNow();
    const takenBy = [];
    a.handoffService.runner = (h) => { takenBy.push('a'); a.handoffService.runnerDone(h.id, 'Done by A.', []); };
    b.handoffService.runner = (h) => { takenBy.push('b'); b.handoffService.runnerDone(h.id, 'Done by B.', []); };
    await Promise.all([a.handoffService.pollOnce(a.now()), b.handoffService.pollOnce(b.now())]);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(takenBy.length, 1, 'exactly one device runs the handoff');
    assert.ok(remote.conflicts >= 1, 'the losing device hit a real sha conflict');
    assert.equal(a.handoffService.get(sent.handoff.id).state, Handoffs.STATES.DONE);
    await a.syncService.syncNow();
    // The loser leaves it alone on later polls too, and then sees the winner's final state.
    await b.handoffService.pollOnce(b.now());
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(takenBy.length, 1);
    assert.equal(b.handoffService.get(sent.handoff.id).state, Handoffs.STATES.DONE);
    assert.equal(b.handoffService.get(sent.handoff.id).takenBy, 'desk-target');
  } finally { t.cleanup(); }
});

test('piece 83 asking device shows live progress and the final result from the real runner', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    let release;
    let progressSeen;
    const progressReady = new Promise((r) => { progressSeen = r; });
    const gate = new Promise((r) => { release = r; });
    let done;
    const doneReady = new Promise((r) => { done = r; });
    const filePath = path.join(laptop.docs, 'handoff-note.txt');
    laptop.handoffService.runner = async (h) => {
      laptop.handoffService.runnerProgress(h.id, 'Reading the request on the laptop.');
      progressSeen();
      await gate;
      fs.writeFileSync(filePath, 'Made on Corbin laptop by the handoff job.\n', 'utf8');
      laptop.handoffService.runnerDone(h.id, 'Saved the handoff note on Corbin laptop.', [
        { name: 'handoff-note.txt', path: filePath, machineId: laptop.ownId, machineName: laptop.machineName },
      ]);
      done();
    };
    const sent = sendJob(phone, laptop);
    await phone.syncService.syncNow();
    const poll = laptop.handoffService.pollOnce(laptop.now());
    await progressReady;
    await laptop.syncService.syncNow();
    await phone.syncService.syncNow();
    phone.handoffService.onSyncPulled();
    let seen = phone.handoffService.get(sent.handoff.id);
    assert.equal(seen.state, Handoffs.STATES.RUNNING);
    assert.equal(seen.progress, 'Reading the request on the laptop.');
    assert.match(Handoffs.stampLine(seen), /Reading the request on the laptop\./);
    assert.equal(seen.takenBy, laptop.ownId);
    let row = phone.runQueue.rows().find((x) => x.handoffId === seen.id);
    assert.equal(row.status, RunQueue.STATUS.RUNNING);
    assert.match(row.lastNote, /Reading the request on the laptop/);
    release();
    await doneReady;
    await poll;
    await laptop.syncService.syncNow();
    await phone.syncService.syncNow();
    phone.handoffService.onSyncPulled();
    seen = phone.handoffService.get(sent.handoff.id);
    assert.equal(seen.state, Handoffs.STATES.DONE);
    assert.equal(seen.result, 'Saved the handoff note on Corbin laptop.');
    assert.equal(seen.takenBy, laptop.ownId);
    assert.equal(seen.files.length, 1);
    assert.equal(seen.files[0].path, filePath);
    assert.equal(seen.files[0].machineId, laptop.ownId);
    assert.equal(seen.files[0].machineName, 'Corbin laptop');
    assert.equal(fs.existsSync(seen.files[0].path), true, 'the listed file really exists on the runner');
    row = phone.runQueue.rows().find((x) => x.handoffId === seen.id);
    assert.equal(row.status, RunQueue.STATUS.DONE);
    assert.equal(row.result, 'Saved the handoff note on Corbin laptop.');
    assert.match(Handoffs.stampLine(seen), /Saved the handoff note on Corbin laptop\./);
    assert.equal(Handoffs.runnerLabel(seen), 'On Corbin laptop');
    // Desktop runner card has its own local row saying who asked and where the file landed.
    const lrow = laptop.runQueue.rows().find((x) => x.handoffId === seen.id);
    assert.ok(lrow);
    assert.equal(lrow.machineId, laptop.ownId);
    assert.match(lrow.machineReason, /Taken from This phone\./);
    assert.equal(lrow.status, RunQueue.STATUS.DONE);
  } finally { t.cleanup(); }
});

test('piece 83 a missing machine keeps the handoff queued with its queued time and is not marked lost', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    const sent = sendJob(phone, laptop);
    phone.setNow(phone.now() + 10 * 60 * 1000);
    laptop.setNow(phone.now());
    assert.equal(phone.handoffService.expireDue(phone.now()), false);
    const h = phone.handoffService.get(sent.handoff.id);
    assert.equal(h.state, Handoffs.STATES.QUEUED);
    assert.equal(h.queuedAt, 2000000);
    assert.match(Handoffs.stampLine(h), /Waiting for Corbin laptop · queued at /);
    const row = phone.runQueue.rows().find((x) => x.handoffId === h.id);
    assert.equal(row.status, RunQueue.STATUS.QUEUED);
    assert.match(row.lastNote, /Waiting for Corbin laptop · queued at /);
    // Piece 82 lost-machine handling and restart recovery do not touch a handoff row.
    assert.equal(phone.runQueue.markMachineLost(row.id, 'Corbin laptop', phone.now()), null);
    assert.equal(phone.runQueue.interruptStale(phone.now()).length, 0);
    assert.equal(phone.runQueue.row(row.id).status, RunQueue.STATUS.QUEUED);
  } finally { t.cleanup(); }
});

test('piece 83 an untaken handoff expires after 30 minutes with both retry options', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    const sent = sendJob(phone, laptop);
    const later = sent.handoff.queuedAt + Handoffs.LIMIT_MS;
    phone.setNow(later);
    laptop.setNow(later);
    assert.equal(phone.handoffService.expireDue(later), true);
    const h = phone.handoffService.get(sent.handoff.id);
    assert.equal(h.state, Handoffs.STATES.EXPIRED);
    assert.match(h.result, /did not take this job in 30 minutes\. Retry here or Retry there\./);
    const row = phone.runQueue.rows().find((x) => x.handoffId === h.id);
    assert.equal(row.status, RunQueue.STATUS.INTERRUPTED);
    // Target heartbeat is stale now: both labels exist, Retry there is disabled.
    const stale = phone.handoffService.retryOptions(h.id, later);
    assert.equal(stale.offered, true);
    assert.equal(stale.here, 'Retry here');
    assert.equal(stale.there, 'Retry there');
    assert.equal(stale.thereEnabled, false);
    assert.match(stale.note, /not reachable now/);
    assert.equal(phone.handoffService.retry(h.id, 'there', later).ok, false);
    // With a fresh real heartbeat Retry there queues a new handoff with a new id.
    phone.memory.mergeMachine(Machines.heartbeat(laptop.memory.machine(laptop.ownId), later), later);
    const fresh = phone.handoffService.retryOptions(h.id, later);
    assert.equal(fresh.thereEnabled, true);
    const there = phone.handoffService.retry(h.id, 'there', later);
    assert.equal(there.ok, true);
    assert.equal(there.where, 'there');
    assert.notEqual(there.handoff.id, h.id);
    assert.equal(there.handoff.state, Handoffs.STATES.QUEUED);
    assert.equal(there.handoff.targetMachineId, laptop.ownId);
    const here = phone.handoffService.retry(h.id, 'here', later);
    assert.equal(here.ok, true);
    assert.equal(here.where, 'here');
    assert.equal(here.run.machineId, phone.ownId);
    assert.equal(here.run.machineName, 'This phone');
  } finally { t.cleanup(); }
});

test('piece 83 cancel from the asking side is sticky and the target never takes it', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    let ran = 0;
    laptop.handoffService.runner = () => { ran++; };
    const sent = sendJob(phone, laptop);
    phone.setNow(phone.now() + 5000);
    const c = phone.handoffService.cancel(sent.handoff.id, phone.ownId, phone.now());
    assert.equal(c.ok, true);
    assert.equal(c.handoff.state, Handoffs.STATES.CANCELLED);
    assert.equal(c.handoff.result, 'Cancelled.');
    assert.equal(c.handoff.cancelledBy, phone.ownId);
    await phone.syncService.syncNow();
    await laptop.handoffService.pollOnce(phone.now());
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(ran, 0);
    const targetView = laptop.handoffService.get(sent.handoff.id);
    assert.equal(targetView.state, Handoffs.STATES.CANCELLED);
    assert.equal(targetView.cancelledBy, phone.ownId);
    const row = phone.runQueue.rows().find((x) => x.handoffId === sent.handoff.id);
    assert.equal(row.result, 'Cancelled.');
    // A newer runner progress record can never undo a real cancel.
    const merged = Handoffs.mergeNewest(c.handoff, { ...sent.handoff, state: 'running', progress: 'late step', updatedAt: phone.now() + 10000 });
    assert.equal(merged.state, Handoffs.STATES.CANCELLED);
    assert.equal(merged.cancelRequested, true);
    assert.equal(merged.result, 'Cancelled.');
  } finally { t.cleanup(); }
});

test('piece 83 cancel from the running side stops the runner once and both cards agree', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    let release;
    const gate = new Promise((r) => { release = r; });
    let started;
    const startedReady = new Promise((r) => { started = r; });
    let cancelCalls = 0;
    laptop.handoffService.cancelRunner = () => { cancelCalls++; };
    laptop.handoffService.runner = async (h) => {
      laptop.handoffService.runnerProgress(h.id, 'Working on the laptop.');
      started();
      await gate;
      // A late completion must not overwrite the real cancel.
      laptop.handoffService.runnerDone(h.id, 'Late answer that must not win.', []);
    };
    const sent = sendJob(phone, laptop);
    await phone.syncService.syncNow();
    const poll = laptop.handoffService.pollOnce(laptop.now());
    await startedReady;
    laptop.setNow(laptop.now() + 2000);
    const c = laptop.handoffService.cancel(sent.handoff.id, laptop.ownId, laptop.now());
    assert.equal(c.ok, true);
    assert.equal(c.handoff.state, Handoffs.STATES.CANCELLED);
    assert.equal(c.handoff.cancelledBy, laptop.ownId);
    assert.equal(cancelCalls, 1);
    release();
    await poll;
    await new Promise((r) => setTimeout(r, 10));
    const local = laptop.handoffService.get(sent.handoff.id);
    assert.equal(local.state, Handoffs.STATES.CANCELLED);
    assert.equal(local.result, 'Cancelled.');
    await laptop.syncService.syncNow();
    await phone.syncService.syncNow();
    phone.handoffService.onSyncPulled();
    const askerView = phone.handoffService.get(sent.handoff.id);
    assert.equal(askerView.state, Handoffs.STATES.CANCELLED);
    assert.equal(askerView.cancelledBy, laptop.ownId);
    assert.equal(askerView.result, 'Cancelled.');
    const arow = phone.runQueue.rows().find((x) => x.handoffId === sent.handoff.id);
    const lrow = laptop.runQueue.rows().find((x) => x.handoffId === sent.handoff.id);
    assert.equal(arow.result, 'Cancelled.');
    assert.equal(lrow.result, 'Cancelled.');
  } finally { t.cleanup(); }
});

test('piece 83 files are listed only with real paths from the real machine', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    const laptopFile = path.join(laptop.docs, 'laptop-report.txt');
    fs.mkdirSync(path.dirname(laptopFile), { recursive: true });
    fs.writeFileSync(laptopFile, 'real laptop bytes', 'utf8');
    const sent = sendJob(phone, laptop);
    await phone.syncService.syncNow();
    laptop.handoffService.runner = (h) => {
      laptop.handoffService.runnerDone(h.id, 'Wrote laptop-report.txt.', [
        { name: 'laptop-report.txt', path: laptopFile, machineId: laptop.ownId, machineName: laptop.machineName },
        { name: 'relative.txt', path: 'relative/not-real.txt', machineId: phone.ownId, machineName: 'This phone' },
      ]);
    };
    await laptop.handoffService.pollOnce(laptop.now());
    await new Promise((r) => setTimeout(r, 10));
    await laptop.syncService.syncNow();
    await phone.syncService.syncNow();
    phone.handoffService.onSyncPulled();
    const h = phone.handoffService.get(sent.handoff.id);
    assert.equal(h.files.length, 1, 'only real absolute runner paths are listed');
    assert.equal(h.files[0].path, laptopFile);
    assert.equal(h.files[0].machineId, laptop.ownId);
    assert.equal(h.files[0].machineName, 'Corbin laptop');
    assert.equal(fs.existsSync(h.files[0].path), true);
    assert.equal(h.files[0].path.startsWith(laptop.docs), true, 'path belongs to the machine that made it');
    // No claim that the file was made on the asking phone: runner paths stay runner paths.
    assert.equal(phone.docs.includes('laptop-report.txt') && fs.existsSync(path.join(phone.docs, 'laptop-report.txt')), false);
    assert.equal(h.files[0].machineId === phone.ownId, false);
  } finally { t.cleanup(); }
});

test('piece 83 no key travels and a runner without its own key says so plainly with Retry here', async () => {
  const t = tmpDirs();
  try {
    const { phone, laptop } = await seedTwo(t);
    const sent = sendJob(phone, laptop, {
      settings: { source: 'chat', apiKey: 'super-secret-api-key', password: 'hunter2', token: 'ghp_secret' },
    });
    await phone.syncService.syncNow();
    // Inspect the real encrypted remote handoffs file plaintext after claim starts.
    const remoteFile = laptop.remote.files.get(Sync.SyncRules.remotePath('handoffs'));
    const plain = Sync.SyncCrypto.decrypt(remoteFile.plain, KEY);
    for (const bad of ['super-secret-api-key', 'hunter2', 'ghp_secret', 'apiKey', 'password', 'token']) {
      assert.equal(plain.includes(bad), false, 'remote handoff file must not contain ' + bad);
    }
    laptop.handoffService.runner = (h) => { laptop.handoffService.runnerMissingKey(h.id); };
    await laptop.handoffService.pollOnce(laptop.now());
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(laptop.handoffService.get(sent.handoff.id).missingKey, true);
    assert.equal(laptop.handoffService.get(sent.handoff.id).state, Handoffs.STATES.FAILED);
    assert.match(laptop.handoffService.get(sent.handoff.id).result, /Corbin laptop does not have the key this job needs\. You can run it here instead\./);
    await laptop.syncService.syncNow();
    await phone.syncService.syncNow();
    phone.handoffService.onSyncPulled();
    const h = phone.handoffService.get(sent.handoff.id);
    assert.equal(h.missingKey, true);
    assert.match(h.result, /does not have the key this job needs/);
    const options = phone.handoffService.retryOptions(h.id, phone.now());
    assert.equal(options.offered, true);
    assert.equal(options.here, 'Retry here');
    assert.equal(options.there, '');
    const retry = phone.handoffService.retry(h.id, 'here', phone.now());
    assert.equal(retry.ok, true);
    assert.equal(retry.run.machineId, phone.ownId);
  } finally { t.cleanup(); }
});

test('piece 83 schema 17 to 18 migration moves old waiting remote jobs to this laptop and keeps old data', () => {
  const t = tmpDirs();
  try {
    const old = M.emptyStore(1234);
    const ownId = old.localMachineId;
    old.schema = 17;
    old.facts.push({ id: 7, botId: 1, text: 'Old fact stays.', source: 'chat', learnedAt: 1200 });
    old.runQueue.push(RunQueue.normalizeRun({
      id: 1, botId: 1, botName: 'Rook', prompt: 'Read the local files on the laptop',
      status: 'queued', startedAt: 1000, machineId: 'laptop-corbin', machineName: 'Corbin laptop',
      machineChoice: 'laptop-corbin', machineReason: 'Corbin laptop was picked because this job needs local files.',
    }, { machineId: ownId, machineName: 'This laptop' }));
    old.runQueue.push(RunQueue.normalizeRun({
      id: 2, botId: 1, botName: 'Rook', prompt: 'Already finished here', status: 'done', result: 'Done.',
      startedAt: 900, finishedAt: 950, machineId: ownId, machineName: 'This laptop',
    }, { machineId: ownId, machineName: 'This laptop' }));
    fs.mkdirSync(t.userData, { recursive: true });
    fs.writeFileSync(path.join(t.userData, 'memory.json'), JSON.stringify(old, null, 2), 'utf8');
    const store = new M.MemoryFile(t.userData);
    const db = store.load();
    assert.equal(M.SCHEMA_VERSION, 18);
    assert.equal(db.schema, 18);
    assert.deepEqual(db.handoffs, []);
    assert.equal(db.facts.find((f) => f.id === 7).text, 'Old fact stays.');
    const waiting = db.runQueue.find((r) => r.id === 1);
    assert.equal(waiting.machineId, ownId);
    assert.equal(waiting.machineName, 'This laptop');
    assert.equal(waiting.machineChoice, 'this');
    assert.equal(waiting.status, 'queued');
    assert.equal(waiting.machineLost, false);
    assert.equal(waiting.machineReason, 'This job was waiting on another machine. It will run here now.');
    assert.equal(waiting.handoffId, '');
    assert.equal(db.runQueue.find((r) => r.id === 2).result, 'Done.');
    const disk = JSON.parse(fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8'));
    assert.equal(disk.schema, 18);
    assert.equal(disk.runQueue.find((r) => r.id === 1).machineId, ownId);
  } finally { t.cleanup(); }
});
