'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MemoryFile } = require('../src/lib/memory');
const { FollowUpRules, FollowUpStore, FollowUpService } = require('../src/lib/follow-ups');

const NOW = new Date(2026, 11, 29, 14, 0, 0).getTime();
const HOUR = 60 * 60 * 1000;

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-followups-'));
  const memoryFile = new MemoryFile(dir);
  memoryFile.load();
  return { dir, memoryFile };
}

function serviceFor(memoryFile, opts = {}) {
  let now = opts.now || NOW;
  const store = new FollowUpStore({ memoryFile, clock: () => now });
  const service = new FollowUpService({
    store,
    clock: () => now,
    incognito: opts.incognito || (() => false),
    alarms: opts.alarms || (() => []),
    onDo: opts.onDo || null,
  });
  return { store, service, setNow: (n) => { now = n; }, getNow: () => now };
}

function addRun(memoryFile, run) {
  const db = memoryFile.load();
  const id = (db.runQueue.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) || 0) + 1;
  db.runQueue.push({ id, botId: 1, botName: 'Rook', prompt: 'a run', startedAt: NOW - HOUR, finishedAt: NOW - HOUR, step: 3, status: 'failed', result: 'network error', source: 'chat', ...run });
  memoryFile.save();
  return id;
}

function addApproval(memoryFile, a) {
  const db = memoryFile.load();
  const id = (db.approvals.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) || 0) + 1;
  db.approvals.push({ id, botId: 1, botName: 'Rook', what: 'Send the invoice', target: 'mail', chat: 'Chat', risk: 'medium', status: 'waiting', made: NOW - 2 * HOUR, ...a });
  memoryFile.save();
  return id;
}

function addMessage(memoryFile, m) {
  const db = memoryFile.load();
  const id = (db.messages.reduce((mx, r) => Math.max(mx, Number(r.id) || 0), 0) || 0) + 1;
  db.messages.push({ id, botId: 1, role: 'user', content: '', createdAt: NOW - HOUR, sessionId: 1, ...m });
  memoryFile.save();
  return id;
}

function addAlarm(alarms, a) {
  const id = alarms.length + 1;
  alarms.push({ id, type: 'reminder', label: 'Call the dentist', fireAt: NOW - 2 * HOUR, lastRangAt: NOW - 2 * HOUR, botId: 1, botName: 'Rook', ...a });
  return id;
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok', name);
}

test('nothing real means no follow-up is invented', () => {
  const { memoryFile } = fresh();
  const { service } = serviceFor(memoryFile);
  const res = service.sync(NOW);
  assert.equal(res.created, 0);
  const s = service.state();
  assert.equal(s.items.length, 0);
  assert.equal(s.openCount, 0);
  assert.match(s.lead, /half done/);
  assert.match(FollowUpRules.EMPTY, /real event/);
});

test('real failed run creates a follow-up in bot voice with next step', () => {
  const { memoryFile } = fresh();
  addRun(memoryFile, { status: 'failed', result: 'network error', prompt: 'Book a table' });
  const { service } = serviceFor(memoryFile);
  service.sync(NOW);
  const s = service.state();
  assert.equal(s.items.length, 1);
  const it = s.items[0];
  assert.equal(it.type, FollowUpRules.TYPE_RUN_FAILED);
  assert.match(it.message, /Book a table/);
  assert.match(it.message, /run it again/i);
  assert.equal(it.nextStep, 'Run it again.');
  assert.ok(it.whyLabel.length > 0);
  assert.ok(it.startedText.length > 0);
  assert.equal(s.labels.doIt, 'Do it');
  assert.equal(s.labels.notNow, 'Not now');
  assert.equal(s.labels.drop, 'Drop');
});

test('step limit run, waiting approval over an hour, accepted draft, missed reminder and unfinished task all come from real events', () => {
  {
    const { memoryFile } = fresh();
    addRun(memoryFile, { status: 'done', result: 'I hit the step limit while looking this up.' });
    const { service } = serviceFor(memoryFile);
    service.sync(NOW);
    assert.equal(service.state().items[0].type, FollowUpRules.TYPE_STEP_LIMIT);
  }
  {
    const { memoryFile } = fresh();
    addApproval(memoryFile, { made: NOW - 30 * 60 * 1000 });
    const { service } = serviceFor(memoryFile);
    service.sync(NOW);
    assert.equal(service.state().items.length, 0, 'waiting under an hour is not a follow-up');
    addApproval(memoryFile, { made: NOW - 61 * 60 * 1000, what: 'Send the report' });
    service.sync(NOW);
    assert.equal(service.state().items.length, 1);
    assert.equal(service.state().items[0].type, FollowUpRules.TYPE_APPROVAL_WAITING);
  }
  {
    const { memoryFile } = fresh();
    addMessage(memoryFile, { botId: 2, role: 'assistant', content: 'Draft: Hi Sam, here is the update.', createdAt: NOW - 3 * HOUR });
    addMessage(memoryFile, { botId: 2, role: 'user', content: 'yes send it', createdAt: NOW - 2 * HOUR });
    const { service } = serviceFor(memoryFile);
    service.sync(NOW);
    const items = service.state().items;
    assert.equal(items.length, 1);
    assert.equal(items[0].type, FollowUpRules.TYPE_DRAFT_UNSENT);
  }
  {
    const { memoryFile } = fresh();
    addMessage(memoryFile, { botId: 2, role: 'assistant', content: 'I could not finish the task because the file was locked.', createdAt: NOW - 2 * HOUR });
    const { service } = serviceFor(memoryFile);
    service.sync(NOW);
    const items = service.state().items;
    assert.equal(items.length, 1);
    assert.equal(items[0].type, FollowUpRules.TYPE_TASK_UNFINISHED);
  }
  {
    const { memoryFile } = fresh();
    const alarms = [];
    addAlarm(alarms, { lastRangAt: NOW - 30 * 60 * 1000 });
    const { service } = serviceFor(memoryFile, { alarms: () => alarms });
    service.sync(NOW);
    assert.equal(service.state().items.length, 0, 'a reminder under an hour old is not missed yet');
    alarms[0].lastRangAt = NOW - 61 * 60 * 1000;
    service.sync(NOW);
    assert.equal(service.state().items.length, 1);
    assert.equal(service.state().items[0].type, FollowUpRules.TYPE_REMINDER_MISSED);
  }
});

test('never sends the same follow-up twice', () => {
  const { memoryFile } = fresh();
  addRun(memoryFile, { status: 'failed', prompt: 'Same run' });
  const { service } = serviceFor(memoryFile);
  assert.equal(service.sync(NOW).created, 1);
  assert.equal(service.sync(NOW).created, 0);
  assert.equal(service.sync(NOW + HOUR).created, 0);
  assert.equal(service.state().items.length, 1);
});

test('cap of two open follow-ups per bot', () => {
  const { memoryFile } = fresh();
  const runs = [];
  for (let i = 0; i < 4; i++) runs.push(addRun(memoryFile, { status: 'failed', prompt: `Run ${i}` }));
  const { service } = serviceFor(memoryFile);
  const res = service.sync(NOW);
  assert.equal(res.created, 2);
  assert.equal(service.state().items.length, 2);
  // Dropping one frees a slot, but there are still never more than two open for this bot.
  service.drop(service.state().items[0].id);
  service.sync(NOW);
  const active = service.store.all().filter((r) => r.status === 'open' || r.status === 'snoozed');
  assert.ok(active.length <= 2);
  assert.equal(active.length, 2);
  assert.equal(runs.length, 4);
});

test('daily max of three across all bots', () => {
  const { memoryFile } = fresh();
  for (let i = 0; i < 4; i++) {
    addRun(memoryFile, { status: 'failed', botId: i + 1, botName: `Bot ${i + 1}`, prompt: `Run ${i}` });
  }
  const { service } = serviceFor(memoryFile);
  const res = service.sync(NOW);
  assert.equal(res.created, 3);
  const s = service.state();
  assert.equal(s.items.length, 3);
  assert.equal(s.dailyUsed, 3);
  assert.match(s.capLine, /3 of 3/);
  assert.match(s.capLine, /tomorrow/);
  // Next day the limit resets and the blocked fourth real event can be created.
  const nextDay = NOW + 24 * HOUR;
  const res2 = service.sync(nextDay);
  assert.equal(res2.created, 1);
});

test('snooze hides until due and then comes back open', () => {
  const { memoryFile } = fresh();
  addRun(memoryFile, { status: 'failed', prompt: 'Snooze me' });
  const { service, setNow } = serviceFor(memoryFile);
  service.sync(NOW);
  const id = service.state().items[0].id;
  const out = service.snooze(id, FollowUpRules.SNOOZE_1H_KEY, NOW);
  assert.equal(out.ok, true);
  assert.equal(out.until, NOW + HOUR);
  assert.equal(service.state().items.length, 0);
  assert.equal(service.state().snoozedCount, 1);
  setNow(NOW + 30 * 60 * 1000);
  assert.equal(service.state().items.length, 0);
  setNow(NOW + HOUR + 1);
  assert.equal(service.state().items.length, 1);
  assert.equal(service.state().items[0].id, id);
  assert.equal(service.state().snoozedCount, 0);
});

test('drop is permanent and sync never recreates it', () => {
  const { memoryFile } = fresh();
  addRun(memoryFile, { status: 'failed', prompt: 'Drop me' });
  const { service } = serviceFor(memoryFile);
  service.sync(NOW);
  const id = service.state().items[0].id;
  assert.equal(service.drop(id, NOW).ok, true);
  assert.equal(service.state().items.length, 0);
  assert.equal(service.state().droppedCount, 1);
  assert.equal(service.sync(NOW + 2 * HOUR).created, 0);
  assert.equal(service.store.all().length, 1);
  assert.equal(service.store.all()[0].status, 'dropped');
  assert.equal(service.snooze(id, '1h', NOW).ok, false);
});

test('quiet hours default off and block new follow-ups when on', () => {
  const { memoryFile } = fresh();
  const { service } = serviceFor(memoryFile);
  assert.equal(service.state().quietEnabled, false);
  assert.equal(service.state().quietStart, 22);
  assert.equal(service.state().quietEnd, 7);
  const late = new Date(2026, 11, 29, 23, 0, 0).getTime();
  addRun(memoryFile, { status: 'failed', prompt: 'Late run' });
  service.sync(late);
  assert.equal(service.state().items.length, 1, 'quiet hours off by default so this is created');
  const { memoryFile: mf2 } = fresh();
  addRun(mf2, { status: 'failed', prompt: 'Late run 2' });
  const s2 = serviceFor(mf2);
  s2.service.setQuiet(true);
  const res = s2.service.sync(late);
  assert.equal(res.created, 0);
  assert.equal(s2.service.state().items.length, 0);
});

test('Abliterated mode writes and shows nothing', () => {
  const { memoryFile } = fresh();
  addRun(memoryFile, { status: 'failed', prompt: 'Hidden' });
  const before = fs.readFileSync(memoryFile.file, 'utf8');
  const { service } = serviceFor(memoryFile, { incognito: () => true });
  assert.equal(service.sync(NOW).off, true);
  const s = service.state();
  assert.equal(s.off, true);
  assert.equal(s.items.length, 0);
  assert.match(s.line, /off/);
  assert.equal(service.snooze(1, '1h').ok, false);
  assert.equal(service.drop(1).ok, false);
  assert.equal(service.doIt(1).ok, false);
  assert.equal(fs.readFileSync(memoryFile.file, 'utf8'), before);
  assert.equal(service.store.all().length, 0);
});

test('Do it closes the follow-up and records the real result line', () => {
  const { memoryFile } = fresh();
  addRun(memoryFile, { status: 'failed', prompt: 'Retry me' });
  const { service } = serviceFor(memoryFile, { onDo: () => 'Started again. The result will land in chat.' });
  service.sync(NOW);
  const id = service.state().items[0].id;
  const out = service.doIt(id, NOW);
  assert.equal(out.ok, true);
  assert.equal(out.item.status, 'done');
  assert.equal(out.item.resultLine, 'Started again. The result will land in chat.');
  assert.equal(service.state().items.length, 0);
  assert.equal(service.sync(NOW + HOUR).created, 0);
  assert.equal(service.doIt(id, NOW).ok, false);
});

console.log(`follow-ups tests passed: ${passed}`);
process.exit(0);
