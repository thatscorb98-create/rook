'use strict';
// Piece 62: jobs and team runs keep going when the app is closed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('../src/lib/memory');
const RQ = require('../src/lib/run-queue');
const { writeFileAtomic } = require('../src/lib/atomic');
const { SyncStore } = require('../src/lib/sync');

const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'p62-'));

test('piece 62 wording matches on phone and desktop and uses person voice', () => {
  assert.equal(RQ.RULES.RUNNING_LINE, 'running in the background');
  assert.equal(RQ.RULES.PHONE_STOPPED, 'that run stopped when the app closed, tap to run it again');
  assert.equal(RQ.RULES.DESKTOP_STOPPED, 'that run stopped when Rook closed, tap to run it again');
  assert.equal(RQ.RULES.PHONE_KEPT_GOING, "I kept going while your phone slept. Here's where I got to:");
  assert.equal(RQ.RULES.DESKTOP_KEPT_GOING, "I kept going while Rook stayed in the tray. Here's where I got to:");
  assert.equal(RQ.RULES.RETRY_LABEL, 'Run it again');
  for (const line of Object.values(RQ.RULES)) {
    assert.equal(/\b[A-Z][A-Za-z]+\(|\{|"|\.json|\.kt|\.js|\btool\b/i.test(line.replace("Here's", "Heres")), false, `tool/JSON/path leaked: ${line}`);
  }
});

test('piece 62 result states are done, needs you and failed with plain status lines', () => {
  assert.equal(RQ.statusForResult('I found the answer. It is 42.'), 'done');
  assert.equal(RQ.statusForResult('The page is read. I need your approval before sending.'), 'needs_you');
  assert.equal(RQ.statusForResult('I need you to pick a date before I continue.'), 'needs_you');
  assert.equal(RQ.statusForResult('Error: no model endpoint answered.'), 'failed');
  assert.equal(RQ.statusLabel('running'), 'running in the background');
  assert.equal(RQ.statusLabel('done'), 'done');
  assert.equal(RQ.statusLabel('needs_you'), 'needs you');
  assert.equal(RQ.statusLabel('failed'), 'failed');
  assert.equal(RQ.statusLabel('interrupted'), 'interrupted');
  const done = { status: 'done', result: 'The price is 12 dollars.' };
  assert.equal(RQ.rowLine(done), 'done: The price is 12 dollars.');
  const stop = { status: 'interrupted', result: RQ.RULES.DESKTOP_STOPPED };
  assert.equal(RQ.rowLine(stop), 'that run stopped when Rook closed, tap to run it again');
  assert.equal(RQ.chatCardText({ status: 'done', result: 'All done.', away: true }), "I kept going while Rook stayed in the tray. Here's where I got to:\n\nAll done.");
  assert.equal(RQ.chatCardText({ status: 'done', result: 'All done.', away: false }), 'All done.');
});

test('piece 62 memory.json migrates schema 4 to 5 with a durable run queue and keeps old data', () => {
  const dir = T();
  try {
    const old = {
      schema: 4,
      bots: [{ id: 1, name: 'Rook', job: 'Primary', color: 'blue', createdAt: 5 }],
      messages: [{ id: 1, botId: 1, role: 'user', content: 'keep my chats', createdAt: 6 }],
      facts: [{ id: 1, botId: 1, text: 'keeps tea', learnedAt: 7, source: 'chat' }],
    };
    fs.writeFileSync(path.join(dir, 'memory.json'), JSON.stringify(old));
    const store = new M.MemoryFile(dir);
    const db = store.load();
    assert.equal(M.SCHEMA_VERSION, 11);
    assert.equal(db.schema, 11);
    assert.deepEqual(db.runQueue, []);
    assert.equal(db.messages[0].content, 'keep my chats');
    assert.equal(db.facts[0].text, 'keeps tea');
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'memory.json'), 'utf8'));
    assert.equal(onDisk.schema, 11);
    assert.deepEqual(onDisk.runQueue, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('piece 62 queue persists id, bot, prompt, startedAt, step, last note, status and recovers stale runs', () => {
  const dir = T();
  try {
    const store = new M.MemoryFile(dir);
    let now = 1000;
    const queue = new RQ.RunQueue(store, { clock: () => ++now });
    const r = queue.add({ botId: 1, botName: 'Rook', prompt: 'research the shops in cleveland', source: 'chat' });
    assert.ok(r.id > 0);
    queue.start(r.id, 'looking this up');
    queue.progress(r.id, 3, 'checking opening hours');
    const active = queue.findActive(1, 'research the shops in cleveland');
    assert.equal(active.id, r.id);
    assert.equal(queue.findActive(1, 'a different prompt'), null);

    // Reload from disk as a fresh process would.
    const store2 = new M.MemoryFile(dir);
    const queue2 = new RQ.RunQueue(store2, { clock: () => 2000 });
    const saved = queue2.row(r.id);
    assert.equal(saved.botId, 1);
    assert.equal(saved.botName, 'Rook');
    assert.equal(saved.prompt, 'research the shops in cleveland');
    assert.equal(saved.startedAt, r.startedAt);
    assert.equal(saved.step, 3);
    assert.equal(saved.lastNote, 'checking opening hours');
    assert.equal(saved.status, 'running');

    // Next start: still-running row is interrupted with the exact plain line, never spinning.
    const changed = queue2.recoverOnStart();
    assert.equal(changed.length, 1);
    const after = queue2.row(r.id);
    assert.equal(after.status, 'interrupted');
    assert.equal(after.result, RQ.RULES.DESKTOP_STOPPED);
    assert.equal(after.retried, false);
    assert.equal(queue2.active().length, 0);

    // Tap to run it again marks the old card retried and starts a fresh row.
    queue2.retry(r.id);
    assert.equal(queue2.row(r.id).retried, true);
    const again = queue2.add({ prompt: after.prompt });
    assert.notEqual(again.id, r.id);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('piece 62 queued rows from a dead process also become the plain interrupted card', () => {
  const dir = T();
  try {
    const store = new M.MemoryFile(dir);
    const queue = new RQ.RunQueue(store, { clock: () => 100 });
    const q = queue.add({ prompt: 'queued job' });
    assert.equal(queue.row(q.id).status, 'queued');
    const changed = queue.recoverOnStart();
    assert.equal(changed.length, 1);
    assert.equal(queue.row(q.id).status, 'interrupted');
    assert.equal(queue.row(q.id).result, RQ.RULES.DESKTOP_STOPPED);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('piece 62 finished runs keep done, needs you and failed states in the queue', () => {
  const dir = T();
  try {
    const store = new M.MemoryFile(dir);
    let now = 10;
    const queue = new RQ.RunQueue(store, { clock: () => ++now });
    for (const [prompt, text, status] of [
      ['done job', 'I found it. The answer is 7.', 'done'],
      ['question job', 'I need you to pick a day before I book.', 'needs_you'],
      ['failed job', 'Error: nobody answered.', 'failed'],
    ]) {
      const r = queue.add({ prompt });
      queue.finish(r.id, RQ.statusForResult(text), text, { away: true });
      assert.equal(queue.row(r.id).status, status);
      assert.equal(queue.row(r.id).away, true);
    }
    assert.equal(queue.active().length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('piece 62 memory and sync state write atomically and leave no half file or temp file', () => {
  const dir = T();
  try {
    const file = path.join(dir, 'memory.json');
    writeFileAtomic(file, JSON.stringify({ schema: 5, ok: true }));
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).ok, true);
    assert.equal(fs.readdirSync(dir).some((n) => n.includes('.tmp')), false);

    const sync = new SyncStore(path.join(dir, 'sync'));
    sync.write('messages', [{ id: 'm1', updatedAt: 1, deleted: false, payload: { text: 'hi' } }]);
    sync.writeIds({ forward: { 'messages|1': 'm1' }, reverse: { 'messages|m1': '1' } });
    assert.ok(fs.existsSync(path.join(dir, 'sync', 'messages.json')));
    assert.ok(fs.existsSync(path.join(dir, 'sync', 'ids.json')));
    assert.equal(fs.readdirSync(path.join(dir, 'sync')).some((n) => n.includes('.tmp')), false);
    assert.equal(sync.readIds().forward['messages|1'], 'm1');

    const mem = new M.MemoryFile(dir);
    mem.load().facts.push({ id: 1, botId: 1, text: 'x', source: 'chat', learnedAt: 1 });
    mem.save();
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).facts[0].text, 'x');
    assert.equal(fs.readdirSync(dir).some((n) => n.includes('.tmp')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('piece 62 desktop wiring: tray keeps running jobs, quit interrupts cleanly, cards retry, status shows', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'preload.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
  // Tray process keeps working; closing the window hides to tray; explicit quit aborts and waits to persist.
  assert.match(main, /win\.hide\(\)/);
  assert.match(main, /app\.on\('before-quit'/);
  assert.match(main, /abort\.abort\(\)/);
  assert.match(main, /RunQueue\.STATUS\.INTERRUPTED/);
  assert.match(main, /DESKTOP_KEPT_GOING/);
  assert.match(main, /runQueue\.recoverOnStart\(\)/);
  assert.match(main, /rook:runRetry/);
  assert.match(main, /no second|\!lrwMode && runQueue\.findActive|runQueue\.findActive/);
  assert.match(preload, /runRetry/);
  assert.match(preload, /runText:/);
  assert.match(app, /addInterruptedRunCard/);
  assert.match(app, /running in the background|RUNNING_LINE/);
  assert.match(app, /Background runs/);
  assert.match(app, /running in the background/);
  assert.match(css, /\.run-status/);
  assert.match(css, /\.run-card/);
  assert.match(css, /@media \(max-width: 520px\)/);
});
