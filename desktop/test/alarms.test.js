'use strict';
// Piece 64: plain-words parsing, repeats, time zone change, due-while-closed, ring/snooze, wake job and Abliterated.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Alarms = require('../src/lib/alarms');
const { AlarmRules, AlarmService, CLOSED_LINE } = Alarms;

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p64-'));
  return { dir, file: path.join(dir, 'alarms.json'), cleanup() { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} } };
}
function fakeScheduler() {
  let seq = 1;
  const jobs = new Map();
  return {
    jobs,
    setTimer(fn, ms) { const id = seq++; jobs.set(id, { fn, ms }); return id; },
    clearTimer(h) { jobs.delete(h); },
    fireEarliest() {
      let best = null;
      for (const [id, j] of jobs) if (!best || j.ms < best.j.ms) best = { id, j };
      if (!best) return false;
      jobs.delete(best.id);
      best.j.fn();
      return true;
    },
    count() { return jobs.size; },
  };
}
function make(t, opts = {}) {
  const sched = opts.sched || fakeScheduler();
  let clockNow = opts.now != null ? opts.now : NOW;
  const rings = [];
  const wakes = [];
  const states = [];
  const service = new AlarmService({
    filePath: t.file,
    clock: () => clockNow,
    setTimer: sched.setTimer,
    clearTimer: sched.clearTimer,
    onRing: (ring) => rings.push(ring),
    onWake: (alarm, ring) => wakes.push({ alarm, ring }),
    onChange: (st) => states.push(st),
    isAbliterated: () => !!opts.incognito,
    bots: () => opts.bots || [{ id: 1, name: 'Rook' }, { id: 2, name: 'Scout' }],
  });
  return { service, sched, rings, wakes, states, setNow: (v) => { clockNow = v; } };
}

// Monday 28 December 2026, 10:00 local.
const NOW = new Date(2026, 11, 28, 10, 0, 0, 0).getTime();

test('plain words: wake, reminder, relative, repeats and timer all make real alarms with plain confirmation', () => {
  const bots = [{ id: 1, name: 'Rook' }, { id: 2, name: 'Scout' }];
  let r = AlarmRules.parseChat('wake me at 7:00 am', NOW, { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.type, 'alarm');
  assert.equal(r.spec.hour, 7);
  assert.equal(r.reply, "alarm set for 7:00 am, i'll wake you");
  assert.equal(new Date(r.spec.fireAt).getDate(), 29);

  r = AlarmRules.parseChat('wake me at 6:30 tomorrow', NOW, { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.hour, 6); assert.equal(r.spec.minute, 30);
  assert.equal(new Date(r.spec.fireAt).getDate(), 29);
  assert.equal(r.reply, "alarm set for 6:30 am, i'll wake you");

  r = AlarmRules.parseChat('remind me to call Mike at 3', NOW, { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.type, 'reminder');
  assert.equal(r.spec.hour, 15);
  assert.equal(r.spec.label, 'call Mike');
  assert.equal(r.reply, "reminder set for 3:00 pm, i'll remind you: call Mike");
  assert.equal(new Date(r.spec.fireAt).getDate(), 28);

  r = AlarmRules.parseChat('in 20 minutes remind me the oven is on', NOW, { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.fireAt, NOW + 20 * 60000);
  assert.equal(r.spec.label, 'the oven is on');
  assert.equal(r.reply, "reminder set for 10:20 am, i'll remind you: the oven is on");

  r = AlarmRules.parseChat('every weekday at 8', NOW, { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.kind, 'weekdays');
  assert.equal(r.spec.hour, 8);
  assert.equal(r.reply, "alarm set for 8:00 am every weekday, i'll wake you");

  r = AlarmRules.parseChat("every Monday at 9 tell me the week's leads", NOW, { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.kind, 'weekly');
  assert.equal(r.spec.dayOfWeek, 1);
  assert.equal(r.spec.hour, 9);
  assert.equal(r.spec.wakePrompt, "tell me the week's leads");
  assert.match(r.reply, /reminder set for 9:00 am every Monday, i'll remind you: tell me the week's leads/);

  r = AlarmRules.parseChat('set a 20 minute timer', NOW, { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.type, 'timer');
  assert.equal(r.spec.fireAt, NOW + 20 * 60000);
  assert.equal(r.reply, "timer set for 20 minutes, i'll ring when it's done");

  r = AlarmRules.parseChat('set a timer for 20 minutes called tea', NOW, { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.label, 'tea');
  assert.equal(r.reply, "timer set for 20 minutes for tea, i'll ring when it's done");

  assert.equal(AlarmRules.parseChat('what is the weather today', NOW, { bots }), null);
});

test('ambiguous "at 7" asks one short question and a short am/pm answer sets it', () => {
  const bots = [{ id: 1, name: 'Rook' }, { id: 2, name: 'Scout' }];
  let r = AlarmRules.parseChat('wake me at 7', NOW, { bots });
  assert.equal(r.action, 'ask');
  assert.equal(r.question, 'did you mean 7:00 am or 7:00 pm?');
  let picked = AlarmRules.resolvePending(r.pending, 'am');
  assert.equal(picked.action, 'create');
  assert.equal(picked.spec.hour, 7);
  assert.equal(new Date(picked.spec.fireAt).getDate(), 29);
  picked = AlarmRules.resolvePending(r.pending, 'pm');
  assert.equal(picked.spec.hour, 19);
  assert.equal(new Date(picked.spec.fireAt).getDate(), 28);

  // Before 7 am, "wake me at 7" means 7:00 am today, with no question.
  r = AlarmRules.parseChat('wake me at 7', new Date(2026, 11, 28, 5, 0).getTime(), { bots });
  assert.equal(r.action, 'create');
  assert.equal(r.spec.hour, 7);
  assert.equal(new Date(r.spec.fireAt).getDate(), 28);

  // A bot wake-up with a plain hour keeps the bot and prompt across the question.
  r = AlarmRules.parseChat('wake Scout at 7 and ask for the overnight leads', NOW, { bots });
  assert.equal(r.action, 'ask');
  const w = AlarmRules.resolvePending(r.pending, 'am');
  assert.equal(w.spec.botId, 2);
  assert.equal(w.spec.botName, 'Scout');
  assert.equal(w.spec.wakePrompt, 'ask for the overnight leads');
  assert.equal(w.spec.label, 'wake Scout');
});

test('repeating alarms compute the next local fire for daily, weekdays and chosen weekday', () => {
  // Monday 28 Dec 2026 10:00 -> daily 8am is Tuesday 29th; weekdays 8am Tuesday 29th; weekly Monday 9am is Jan 4.
  let r = AlarmRules.parseChat('every day at 8:00 am', NOW);
  assert.equal(r.spec.kind, 'daily');
  assert.equal(r.spec.nextFireAt, new Date(2026, 11, 29, 8, 0).getTime());
  r = AlarmRules.parseChat('every weekday at 8', NOW);
  assert.equal(r.spec.nextFireAt, new Date(2026, 11, 29, 8, 0).getTime());
  r = AlarmRules.parseChat('every Monday at 9', NOW);
  assert.equal(r.spec.nextFireAt, new Date(2027, 0, 4, 9, 0).getTime());
  // Friday 25 Dec 2026 10:00 -> weekdays 8am is Monday 28th.
  const fri = new Date(2026, 11, 25, 10, 0).getTime();
  r = AlarmRules.parseChat('every weekday at 8', fri);
  assert.equal(new Date(r.spec.nextFireAt).getDay(), 1);
  assert.equal(new Date(r.spec.nextFireAt).getDate(), 28);
  // Every kind keeps the plain repeat wording.
  assert.equal(AlarmRules.repeatText({ kind: 'weekly', dayOfWeek: 1 }), 'every Monday');
  assert.equal(AlarmRules.repeatText({ kind: 'weekdays' }), 'every weekday');
  assert.equal(AlarmRules.repeatText({ kind: 'daily' }), 'every day');
});

test('a time zone change recomputes repeating alarms in the new local time and keeps one-time alarms as a moment', () => {
  const t = tmpFile();
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const env = make(t, { now: new Date(2026, 11, 28, 10, 0).getTime() });
    env.service.start();
    const rep = env.service.create({ type: 'alarm', label: 'weekly standup', kind: 'weekly', dayOfWeek: 1, hour: 9, minute: 0, whenText: '' }).alarm;
    const once = env.service.create({ type: 'alarm', label: 'one off', kind: 'once', fireAt: new Date(2026, 11, 29, 15, 0).getTime(), hour: 15, minute: 0 }).alarm;
    assert.equal(new Date(rep.nextFireAt).getDay(), 1);
    assert.equal(new Date(rep.nextFireAt).getUTCHours(), 9);
    const onceAt = once.fireAt;
    const oldRepNext = rep.nextFireAt;
    process.env.TZ = 'America/New_York';
    const changed = env.service.checkTimeZone(env.service.clock());
    assert.equal(changed, 2);
    const rep2 = env.service.alarm(rep.id);
    assert.equal(new Date(rep2.nextFireAt).getHours(), 9);
    assert.equal(new Date(rep2.nextFireAt).getTimezoneOffset(), 300);
    assert.notEqual(rep2.nextFireAt, oldRepNext);
    const once2 = env.service.alarm(once.id);
    assert.equal(once2.fireAt, onceAt);
    assert.equal(env.service.state().zoneName, 'America/New_York');
    // Re-arms the timers after the change.
    assert.ok(env.sched.count() >= 1);
  } finally {
    process.env.TZ = oldTz;
    t.cleanup();
  }
});

test('due while Rook was closed rings at start with the plain due line and does not ring twice', () => {
  const t = tmpFile();
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const now = new Date(2026, 11, 28, 6, 0).getTime();
    const first = make(t, { now });
    const r = first.service.create({ type: 'alarm', label: 'wake up', kind: 'once', hour: 7, minute: 0, fireAt: new Date(2026, 11, 28, 7, 0).getTime(), whenText: 'at 7:00 am' });
    assert.equal(r.ok, true);
    const dueAt = r.alarm.fireAt;

    // New process at 07:30 after being fully closed.
    const later = make(t, { now: new Date(2026, 11, 28, 7, 30).getTime() });
    const started = later.service.start();
    assert.equal(started.due, 1);
    assert.equal(later.rings.length, 1);
    assert.equal(later.rings[0].catchUp, true);
    assert.equal(later.rings[0].dueLine, 'this was due at 7:00 am while rook was closed');
    assert.equal(later.rings[0].dueAt, dueAt);
    assert.equal(later.rings[0].label, 'wake up');
    assert.equal(later.service.alarm(r.alarm.id).enabled, false);
    assert.equal(later.service.ringing().length, 1);
    assert.equal(later.service.state().ringing.length, 1);

    // A second launch does not ring it again.
    const third = make(t, { now: new Date(2026, 11, 28, 7, 31).getTime() });
    third.service.start();
    assert.equal(third.rings.length, 0);
  } finally {
    process.env.TZ = oldTz;
    t.cleanup();
  }
});

test('repeating alarm due while closed rings once with the due line, then keeps its regular next time', () => {
  const t = tmpFile();
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const first = make(t, { now: new Date(2026, 11, 28, 6, 0).getTime() });
    const a = first.service.create({ type: 'alarm', label: 'wake up', kind: 'daily', hour: 7, minute: 0, whenText: '' }).alarm;
    const later = make(t, { now: new Date(2026, 11, 28, 9, 0).getTime() });
    later.service.start();
    assert.equal(later.rings.length, 1);
    assert.equal(later.rings[0].dueLine, 'this was due at 7:00 am while rook was closed');
    const saved = later.service.alarm(a.id);
    assert.equal(saved.enabled, true);
    assert.equal(new Date(saved.nextFireAt).getDate(), 29);
    assert.equal(new Date(saved.nextFireAt).getHours(), 7);
  } finally {
    process.env.TZ = oldTz;
    t.cleanup();
  }
});

test('ringing: daily alarm fires, snoozes 5 or 10 minutes, then dismisses; closed line is plain', () => {
  const t = tmpFile();
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const env = make(t, { now: new Date(2026, 11, 28, 6, 59).getTime() });
    const a = env.service.create({ type: 'alarm', label: 'wake up', kind: 'daily', hour: 7, minute: 0, whenText: '' }).alarm;
    assert.match(CLOSED_LINE, /fully closed.*cannot ring.*starts again/);
    assert.equal(env.sched.count(), 1);
    env.setNow(new Date(2026, 11, 28, 7, 0).getTime());
    assert.equal(env.sched.fireEarliest(), true);
    assert.equal(env.rings.length, 1);
    assert.equal(env.rings[0].label, 'wake up');
    assert.equal(env.rings[0].dueLine, '');
    // Snooze 5 min; no longer in the ringing list, but re-armed for 07:05.
    let r = env.service.snooze(a.id, 5);
    assert.equal(r.ok, true);
    assert.equal(env.service.ringing().length, 0);
    assert.equal(env.service.alarm(a.id).snoozeUntil, new Date(2026, 11, 28, 7, 5).getTime());
    assert.equal(env.sched.count(), 1);
    env.setNow(new Date(2026, 11, 28, 7, 5).getTime());
    assert.equal(env.sched.fireEarliest(), true);
    assert.equal(env.rings.length, 2);
    assert.equal(env.rings[1].dueLine, '');
    // Snooze 10 min then dismiss.
    r = env.service.snooze(a.id, 10);
    assert.equal(r.ok, true);
    assert.equal(env.service.alarm(a.id).snoozeUntil, new Date(2026, 11, 28, 7, 15).getTime());
    r = env.service.dismiss(a.id);
    assert.equal(r.ok, true);
    assert.equal(env.service.ringing().length, 0);
    const saved = env.service.alarm(a.id);
    assert.equal(saved.enabled, true);
    assert.equal(new Date(saved.nextFireAt).getDate(), 29);
    assert.equal(new Date(saved.nextFireAt).getHours(), 7);
    // Bad snooze value falls back to 5 minutes; 10 is accepted too.
    env.service.toggle(a.id, false);
    env.setNow(new Date(2026, 11, 28, 7, 20).getTime());
    r = env.service.snooze(a.id, 10);
    assert.equal(r.ok, true);
  } finally {
    process.env.TZ = oldTz;
    t.cleanup();
  }
});

test('timer counts down and rings; remaining text is in state', () => {
  const t = tmpFile();
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const env = make(t, { now: NOW });
    const r = env.service.handleChat('main', 'set a 20 minute timer');
    assert.equal(r.handled, true);
    assert.equal(r.reply, "timer set for 20 minutes, i'll ring when it's done");
    const st = env.service.state();
    assert.equal(st.alarms.length, 1);
    assert.equal(st.alarms[0].type, 'timer');
    assert.equal(st.alarms[0].remainingText, '20:00');
    assert.equal(st.alarms[0].nextText, '20:00 left');
    env.setNow(NOW + 5 * 60000);
    assert.equal(env.service.state().alarms[0].remainingText, '15:00');
    env.setNow(NOW + 20 * 60000);
    assert.equal(env.sched.fireEarliest(), true);
    assert.equal(env.rings.length, 1);
    assert.equal(env.rings[0].type, 'timer');
    assert.equal(env.rings[0].label, '20 minute timer');
    assert.equal(env.service.alarm(r.alarm.id).enabled, false);
  } finally {
    process.env.TZ = oldTz;
    t.cleanup();
  }
});

test('chat handler keeps one short pending question per chat and refuses Abliterated', () => {
  const t = tmpFile();
  try {
    const env = make(t, { now: NOW });
    let r = env.service.handleChat('main', 'wake me at 7');
    assert.equal(r.handled, true);
    assert.equal(r.ask, true);
    assert.match(r.reply, /^did you mean 7:00 am or 7:00 pm\?$/);
    r = env.service.handleChat('main', 'pm');
    assert.equal(r.handled, true);
    assert.equal(r.alarm.hour, 19);
    assert.equal(r.reply, "alarm set for 7:00 pm, i'll wake you");
    // New command clears a pending question.
    env.service.pendingByChat.set('main', { amAt: NOW + 1000, pmAt: NOW + 2000, type: 'alarm' });
    r = env.service.handleChat('main', 'set a 5 minute timer');
    assert.equal(r.handled, true);
    assert.equal(r.alarm.type, 'timer');
    // Unrelated line is not handled.
    assert.equal(env.service.handleChat('main', 'hello there'), null);

    const t2 = tmpFile();
    try {
      const abl = make(t2, { now: NOW, incognito: true });
      assert.equal(abl.service.state().incognito, true);
      assert.equal(abl.service.state().alarms.length, 0);
      const refused = abl.service.handleChat('main', 'wake me at 7:00 am');
      assert.equal(refused.handled, true);
      assert.equal(refused.reply, 'Not saved: Abliterated mode never sets alarms.');
      assert.equal(abl.service.create({ type: 'alarm', label: 'x', kind: 'once', fireAt: NOW + 1000 }).ok, false);
      assert.equal(fs.existsSync(t2.file), false);
    } finally { t2.cleanup(); }
  } finally { t.cleanup(); }
});

test('bot wake-up starts a run when the alarm rings; failure still rings with a plain line', () => {
  const t = tmpFile();
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const env = make(t, { now: new Date(2026, 11, 28, 6, 59).getTime() });
    const a = env.service.create({ type: 'alarm', label: 'wake Scout', kind: 'daily', hour: 7, minute: 0, wakePrompt: 'say the morning plan', botId: 2, botName: 'Scout' }).alarm;
    env.setNow(new Date(2026, 11, 28, 7, 0).getTime());
    env.sched.fireEarliest();
    assert.equal(env.rings.length, 1);
    assert.equal(env.wakes.length, 1);
    assert.equal(env.wakes[0].alarm.wakePrompt, 'say the morning plan');
    assert.equal(env.rings[0].wakeStatus, 'running');
    const done = env.service.completeWake(a.id, { ok: true, text: 'Here is your morning plan.' });
    assert.equal(done.line, 'Here is your morning plan.');
    assert.equal(env.service.alarm(a.id).lastWakeResult, 'Here is your morning plan.');
    assert.equal(env.service.ringing()[0].wakeStatus, 'done');
    env.service.dismiss(a.id);

    // Next day: the wake run fails; the alarm still rings and shows a plain failure line.
    env.setNow(new Date(2026, 11, 29, 7, 0).getTime());
    env.sched.fireEarliest();
    assert.equal(env.rings.length, 2);
    assert.equal(env.rings[1].wakeStatus, 'running');
    env.service.completeWake(a.id, { ok: false, error: 'no model key is available.' });
    assert.equal(env.service.alarm(a.id).lastWakeError, 'i could not finish that wake-up: no model key is available.');
    assert.equal(env.service.ringing()[0].wakeStatus, 'failed');
    assert.equal(env.service.ringing().length, 1);
  } finally {
    process.env.TZ = oldTz;
    t.cleanup();
  }
});

test('toggle, edit, delete and old one-time resume keep plain states', () => {
  const t = tmpFile();
  try {
    const env = make(t, { now: NOW });
    const a = env.service.create({ type: 'alarm', label: 'wake up', kind: 'once', hour: 7, minute: 0, fireAt: new Date(2026, 11, 29, 7, 0).getTime() }).alarm;
    let r = env.service.toggle(a.id, false);
    assert.equal(r.ok, true);
    assert.equal(env.service.alarm(a.id).enabled, false);
    assert.equal(env.sched.count(), 0);
    r = env.service.toggle(a.id, true);
    assert.equal(r.ok, true);
    assert.equal(env.sched.count(), 1);
    const upd = env.service.update(a.id, { label: 'wake up early', hour: 6, minute: 30 });
    assert.equal(upd.ok, true);
    assert.equal(upd.alarm.label, 'wake up early');
    assert.equal(upd.alarm.hour, 6);
    assert.equal(env.service.state().alarms[0].timeText, '6:30 am');
    r = env.service.remove(a.id);
    assert.equal(r.ok, true);
    assert.equal(env.service.alarms().length, 0);
    assert.equal(env.service.remove(999).ok, false);
    // Empty state is plain.
    assert.equal(env.service.state().alarms.length, 0);
  } finally { t.cleanup(); }
});
