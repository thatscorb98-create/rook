'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDirs } = require('./helpers');
const Memory = require('../src/lib/memory');
const Sync = require('../src/lib/sync');
const Routines = require('../src/lib/routines');
const H = require('../src/headless/service');

const CLI = path.join(__dirname, '..', 'src', 'headless', 'cli.js');
const { SyncRules, SyncStore, SyncEngine, DesktopMirror } = Sync;

class FakeRemote {
  constructor() { this.files = new Map(); }
  async ensureRepo() { return { status: 'ok', value: 'corbin' }; }
  async getFile(relPath) {
    const f = this.files.get(relPath);
    return { status: 'ok', value: f ? { plain: f.plain, sha: f.sha } : null };
  }
  async putFile(relPath, plain) {
    this.files.set(relPath, { plain, sha: 's' + (this.files.size + 1) });
    return { status: 'ok', value: true };
  }
}

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of ['GOOGLE_GEMINI_API_KEY', 'NVIDIA_API_KEY', 'KITANI_API_KEY', 'ROOK_SYNC_KEY', 'ROOK_ABLITERATED', 'ROOK_KEYS_DIR', 'ROOK_DATA_DIR', 'ROOK_DOCS_DIR']) delete env[k];
  return { ...env, ...extra };
}

function emptyKeysDir(root) {
  const dir = path.join(root, 'empty-keys');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function abortError() {
  const e = new Error('The model call was cancelled.');
  e.name = 'AbortError';
  return e;
}

function makeSyncClient(remote, dir, deviceId, now = 1000) {
  const memoryFile = new Memory.MemoryFile(path.join(dir, 'userdata'));
  let clockNow = now;
  const memory = new Memory.MemoryService(memoryFile, { clock: () => clockNow });
  const store = new SyncStore(path.join(dir, 'sync'));
  const mirror = new DesktopMirror(memoryFile);
  const engine = new SyncEngine(store, remote, SyncRules.FALLBACK_KEY, { deviceId, clock: () => clockNow, mirror });
  return { memoryFile, memory, engine, setNow: (n) => { clockNow = n; } };
}

test('piece 87 routine step list round trip through memory and sync keeps channel, args, result, line and ask', async () => {
  const tA = tmpDirs();
  const tB = tmpDirs();
  try {
    const remote = new FakeRemote();
    const a = makeSyncClient(remote, tA.root, 'deskA', 2000);
    const main = new Memory.MemoryService(a.memoryFile, { clock: () => 2100, channelId: () => 1 });
    const court = main.createChannel('Court case', 'Court only.').channel;
    const courtMem = new Memory.MemoryService(a.memoryFile, { clock: () => 2200, channelId: () => court.id });
    const saved = courtMem.saveRoutine({
      name: 'Read court notes',
      description: 'Lists files and reads the court notes file',
      steps: [
        { tool: 'list_files', args: {}, result: 'notes.txt', line: 'Listing files' },
        { tool: 'read_file', args: { name: 'notes.txt' }, result: 'Hearing Tuesday', line: 'Reading the file notes.txt', ask: { name: 'Which file?' } },
      ],
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.routine.channelId, court.id);
    const outA = await a.engine.syncOnce();
    assert.equal(outA.ok, true, outA.error);

    const b = makeSyncClient(remote, tB.root, 'deskB', 3000);
    const outB = await b.engine.syncOnce();
    assert.equal(outB.ok, true, outB.error);
    const dbB = b.memoryFile.load();
    assert.equal(dbB.taughtRoutines.length, 1);
    const got = Routines.listChannelRoutines(dbB.taughtRoutines, { botId: 1, channelId: court.id })[0];
    assert.equal(got.name, 'Read court notes');
    assert.equal(got.description, 'Lists files and reads the court notes file');
    assert.equal(got.steps.length, 2);
    assert.equal(got.steps[1].tool, 'read_file');
    assert.deepEqual(got.steps[1].args, { name: 'notes.txt' });
    assert.equal(got.steps[1].result, 'Hearing Tuesday');
    assert.equal(got.steps[1].line, 'reading the file notes.txt');
    assert.deepEqual(got.steps[1].ask, { name: 'Which file?' });
    assert.equal(Routines.listChannelRoutines(dbB.taughtRoutines, { botId: 1, channelId: 1 }).length, 0);
  } finally { tA.cleanup(); tB.cleanup(); }
});

test('piece 87 edit step inputs, mark ask at run time, resolve values, delete and reorder steps', () => {
  let r = Routines.normalizeRoutine({
    id: 1, name: 'Job', description: 'one line', botId: 1, channelId: 1,
    steps: [
      Routines.makeStep({ tool: 'list_files', args: {}, result: 'ok' }, 0),
      Routines.makeStep({ tool: 'read_file', args: { name: 'old.txt' }, result: 'old', line: 'Reading the file old.txt' }, 1),
      Routines.makeStep({ tool: 'open_url', args: { url: 'https://example.com' }, result: 'Page loaded', line: 'Opening example.com' }, 2),
    ],
  });
  r = Routines.editStepArgs(r, 1, { name: 'new.txt' });
  r = Routines.setAsk(r, 1, 'name', 'Which file should I read?');
  assert.equal(r.steps[1].args.name, 'new.txt');
  assert.deepEqual(r.steps[1].ask, { name: 'Which file should I read?' });
  const res = Routines.resolveArgs(r.steps[1], { name: 'asked.txt' });
  assert.equal(res.ok, true);
  assert.equal(res.args.name, 'asked.txt');
  const missing = Routines.resolveArgs(r.steps[1], {});
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.missing, ['name']);
  assert.match(missing.message, /Which file should I read\?/);

  r = Routines.moveStep(r, 0, 1);
  assert.equal(r.steps[0].tool, 'read_file');
  assert.equal(r.steps[1].tool, 'list_files');
  r = Routines.deleteStep(r, 1);
  assert.deepEqual(r.steps.map((s) => s.id), ['s1', 's2']);
  assert.equal(r.steps[1].tool, 'open_url');
});

test('piece 87 replay approval stop: stripe and send tools are never called and the message is plain', async () => {
  const calls = [];
  const routine = Routines.normalizeRoutine({
    id: 5, name: 'Pay and send', description: 'two risky steps', botId: 1, channelId: 1,
    steps: [
      { tool: 'list_files', args: {}, line: 'Listing files' },
      { tool: 'stripe_payment_link', args: { amount: 3, description: 'Rook routine proof' }, line: 'Creating a payment link' },
      { tool: 'slack_send', args: { channel: 'general', text: 'hi' }, line: 'Sending the message' },
    ],
  });
  const out = await Routines.replaySteps({ routine, inputs: {}, runTool: async (call) => { calls.push(call); return { ok: true, text: 'ok' }; } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'list_files');
  assert.equal(out.ok, false);
  assert.equal(out.status, 'needs_approval');
  assert.equal(out.stoppedAt, 2);
  assert.deepEqual(out.lines, ['step 1 of 3: listing files', 'step 2 of 3: creating a payment link']);
  assert.equal(out.message, 'Replay stopped at step 2 of 3: creating a payment link always needs a fresh approval. Nothing was done.');
  assert.ok(out.text.includes('step 1 of 3: listing files'));
  assert.ok(out.text.includes('always needs a fresh approval. Nothing was done.'));
});

test('piece 87 plain-word lines and failure stop use short human words, never raw tool text', async () => {
  const routine = Routines.normalizeRoutine({
    id: 6, name: 'Read notes', description: 'reads a file', botId: 1, channelId: 1,
    steps: [
      { tool: 'read_file', args: { name: 'missing.txt' }, line: 'Reading the file missing.txt' },
      { tool: 'open_url', args: { url: 'https://example.com' }, line: 'Opening example.com' },
    ],
  });
  assert.equal(Routines.stepLine(2, 5, { line: 'Opening the file' }), 'step 2 of 5: opening the file');
  const out = await Routines.replaySteps({ routine, inputs: {}, runTool: async () => ({ ok: false, text: 'Error: no file named missing.txt' }) });
  assert.equal(out.ok, false);
  assert.equal(out.status, 'failed');
  assert.equal(out.stoppedAt, 1);
  assert.equal(out.lines[0], 'step 1 of 2: reading the file missing.txt');
  assert.match(out.message, /^Replay stopped at step 1 of 2: reading the file missing\.txt failed\./);
  assert.doesNotMatch(out.message, /read_file|TOOL RESULT|\{/);
});

test('piece 87 channel fence: routines are listed and matched only in the channel that made them', () => {
  const routines = [
    { id: 1, name: 'Court notes', description: 'court only', botId: 1, channelId: 2, steps: [{ tool: 'list_files', args: {}, line: 'Listing files' }] },
    { id: 2, name: 'Finances list', description: 'money only', botId: 1, channelId: 3, steps: [{ tool: 'list_files', args: {}, line: 'Listing files' }] },
  ];
  const court = Routines.listChannelRoutines(routines, { botId: 1, channelId: 2 });
  const main = Routines.listChannelRoutines(routines, { botId: 1, channelId: 1 });
  assert.deepEqual(court.map((r) => r.name), ['Court notes']);
  assert.equal(main.length, 0);
  assert.equal(Routines.findAskedRoutine('do the thing I showed you', routines, { botId: 1, channelId: 2 }).name, 'Court notes');
  assert.equal(Routines.findAskedRoutine('do the thing I showed you', routines, { botId: 1, channelId: 1 }), null);
  assert.equal(Routines.findAskedRoutine('run Court notes', routines, { botId: 1, channelId: 3 }), null);
  assert.equal(Routines.findAskedRoutine('run Finances list', routines, { botId: 1, channelId: 3 }).name, 'Finances list');
  assert.equal(Routines.findAskedRoutine('do the thing I showed you', routines, { botId: 1, channelId: 2 }) !== null, true);
  const twoInMain = [{ ...routines[0], channelId: 1 }, { ...routines[1], channelId: 1 }];
  assert.equal(Routines.findAskedRoutine('do the thing I showed you', twoInMain, { botId: 1, channelId: 1 }), null);
});

test('piece 87 headless recording captures tool, exact args, result and one plain line from a real turn callback', async () => {
  const t = tmpDirs();
  try {
    let turn = 0;
    const fakeChat = async (ep, system, messages, opts = {}) => {
      if (opts.signal && opts.signal.aborted) throw abortError();
      turn++;
      if (turn === 1) return JSON.stringify({ tool: 'list_files', args: {} });
      return JSON.stringify({ final: 'Here are the files.' });
    };
    const svc = H.createHeadless({ dataDir: t.userData, docsDir: t.docs, generatedDir: emptyKeysDir(t.root), keys: { gemini: 'test-key' }, chatImpl: fakeChat });
    const ans = await svc.askBot({ bot: 'Rook', channel: 'Main', message: 'List files', record: true });
    assert.equal(ans.ok, true);
    assert.equal(ans.reply, 'Here are the files.');
    assert.equal(ans.recorded.length, 1);
    assert.equal(ans.recorded[0].tool, 'list_files');
    assert.deepEqual(ans.recorded[0].args, {});
    assert.equal(ans.recorded[0].line, 'listing files');
    assert.equal(typeof ans.recorded[0].result, 'string');
  } finally { t.cleanup(); }
});

test('piece 87 CLI routines save/edit-step/list/replay works and keeps the channel fence', async () => {
  const t = tmpDirs();
  try {
    const mf = new Memory.MemoryFile(t.userData);
    const main = new Memory.MemoryService(mf, { clock: () => 1000, channelId: () => 1 });
    main.createChannel('Court case', 'Court only.');
    fs.writeFileSync(path.join(t.docs, 'notes.txt'), 'Court notes from the real folder.');
    const stepsFile = path.join(t.root, 'steps.json');
    const editFile = path.join(t.root, 'edit.json');
    fs.writeFileSync(stepsFile, JSON.stringify([
      { tool: 'list_files', args: {}, result: 'notes.txt', line: 'Listing files' },
      { tool: 'read_file', args: { name: 'wrong.txt' }, result: 'nope', line: 'Reading the file wrong.txt' },
    ]));
    fs.writeFileSync(editFile, JSON.stringify({ name: 'notes.txt' }));
    const env = cleanEnv({ ROOK_DATA_DIR: t.userData, ROOK_DOCS_DIR: t.docs, ROOK_KEYS_DIR: emptyKeysDir(t.root) });
    const save = spawnSync(process.execPath, [CLI, 'routines', 'save', '--bot', 'Rook', '--channel', 'Main', '--name', 'Read notes', '--description', 'Lists files and reads notes.txt', '--steps-file', stepsFile, '--json'], { env, encoding: 'utf8' });
    assert.equal(save.status, 0, save.stderr || save.stdout);
    const saved = JSON.parse(save.stdout);
    assert.equal(saved.ok, true);
    assert.equal(saved.routine.channelId, 1);
    const edit = spawnSync(process.execPath, [CLI, 'routines', 'edit-step', '--id', String(saved.routine.id), '--bot', 'Rook', '--channel', 'Main', '--step', '2', '--args-file', editFile, '--json'], { env, encoding: 'utf8' });
    assert.equal(edit.status, 0, edit.stderr || edit.stdout);
    const edited = JSON.parse(edit.stdout);
    assert.equal(edited.routine.steps[1].args.name, 'notes.txt');
    const replay = spawnSync(process.execPath, [CLI, 'routines', 'replay', '--id', String(saved.routine.id), '--bot', 'Rook', '--channel', 'Main', '--json'], { env, encoding: 'utf8' });
    assert.equal(replay.status, 0, replay.stderr || replay.stdout);
    const done = JSON.parse(replay.stdout);
    assert.equal(done.ok, true);
    assert.deepEqual(done.lines, ['step 1 of 2: listing files', 'step 2 of 2: reading the file notes.txt']);
    assert.match(done.text, /Routine "Read notes" finished\./);
    const court = spawnSync(process.execPath, [CLI, 'routines', 'list', '--bot', 'Rook', '--channel', 'Court case', '--json'], { env, encoding: 'utf8' });
    assert.equal(court.status, 0, court.stderr || court.stdout);
    assert.deepEqual(JSON.parse(court.stdout).routines, []);
  } finally { t.cleanup(); }
});

test('piece 87 CLI replay stops at a fresh approval with exit code 3, and Abliterated refuses routines', () => {
  const t = tmpDirs();
  try {
    const mf = new Memory.MemoryFile(t.userData);
    const main = new Memory.MemoryService(mf, { clock: () => 1000, channelId: () => 1 });
    const saved = main.saveRoutine({
      name: 'Send payment link', description: 'risky', steps: [
        { tool: 'list_files', args: {}, line: 'Listing files' },
        { tool: 'stripe_payment_link', args: { amount: 3, description: 'Routine proof' }, line: 'Creating a payment link' },
      ],
    });
    const env = cleanEnv({ ROOK_DATA_DIR: t.userData, ROOK_DOCS_DIR: t.docs, ROOK_KEYS_DIR: emptyKeysDir(t.root) });
    const r = spawnSync(process.execPath, [CLI, 'routines', 'replay', '--id', String(saved.routine.id), '--channel', 'Main', '--json'], { env, encoding: 'utf8' });
    assert.equal(r.status, 3, r.stderr || r.stdout);
    const out = JSON.parse(r.stdout);
    assert.equal(out.status, 'needs_approval');
    assert.equal(out.message, 'Replay stopped at step 2 of 2: creating a payment link always needs a fresh approval. Nothing was done.');
    const abl = spawnSync(process.execPath, [CLI, 'routines', 'list', '--abliterated', '--json'], { env: { ...env, ROOK_ABLITERATED: '1' }, encoding: 'utf8' });
    assert.equal(abl.status, 0, abl.stderr || abl.stdout);
    const off = JSON.parse(abl.stdout);
    assert.equal(off.off, true);
    assert.deepEqual(off.routines, []);
  } finally { t.cleanup(); }
});
