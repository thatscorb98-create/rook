'use strict';
// Piece 76: proactive follow-ups. A follow-up is made only from a real event:
// a failed run or step limit, an approval waiting over an hour, an accepted draft
// that was never sent, a missed reminder, or a bot message saying it could not finish.
// Rules are mirrored in app FollowUps.kt.

const FollowUpRules = {
  TITLE: 'Follow-ups',
  LEAD: 'Rook notices things left half done. Do it, Not now or Drop.',
  OFF_LINE: 'Follow-ups: off',
  OFF_BODY: 'Abliterated mode: follow-ups are off. Nothing is written or shown.',
  EMPTY: 'Nothing is waiting. Rook only makes a follow-up from a real event.',
  MAX_OPEN_PER_BOT: 2,
  DAILY_MAX: 3,
  DEFAULT_QUIET_ENABLED: false,
  DEFAULT_QUIET_START: 22,
  DEFAULT_QUIET_END: 7,
  APPROVAL_WAITING_MS: 60 * 60 * 1000,
  REMINDER_MISSED_MS: 60 * 60 * 1000,

  TYPE_RUN_FAILED: 'run_failed',
  TYPE_STEP_LIMIT: 'step_limit',
  TYPE_APPROVAL_WAITING: 'approval_waiting',
  TYPE_DRAFT_UNSENT: 'draft_unsent',
  TYPE_REMINDER_MISSED: 'reminder_missed',
  TYPE_TASK_UNFINISHED: 'task_unfinished',

  STATUS_OPEN: 'open',
  STATUS_SNOOZED: 'snoozed',
  STATUS_DROPPED: 'dropped',
  STATUS_DONE: 'done',

  BUTTON_DO: 'Do it',
  BUTTON_NOT_NOW: 'Not now',
  BUTTON_DROP: 'Drop',
  SNOOZE_15: 'Snooze 15 min',
  SNOOZE_1H: 'Snooze 1 hour',
  SNOOZE_TOMORROW: 'Snooze Tomorrow',
  SNOOZE_15_KEY: '15m',
  SNOOZE_1H_KEY: '1h',
  SNOOZE_TOMORROW_KEY: 'tomorrow',

  oneLine(text, max = 120) {
    const clean = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (clean.length <= max) return clean;
    return clean.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
  },

  dedupeKey(type, botId, sourceId) {
    return `${type}:${Number(botId) || 1}:${Number(sourceId) || 0}`;
  },

  typeLabel(type) {
    if (type === this.TYPE_RUN_FAILED) return 'A run failed';
    if (type === this.TYPE_STEP_LIMIT) return 'A run hit its step limit';
    if (type === this.TYPE_APPROVAL_WAITING) return 'An approval is still waiting after an hour';
    if (type === this.TYPE_DRAFT_UNSENT) return 'You said yes to a draft that was never sent';
    if (type === this.TYPE_REMINDER_MISSED) return 'A reminder came and went with no answer';
    if (type === this.TYPE_TASK_UNFINISHED) return 'The bot said it could not finish a task';
    return 'A real event';
  },

  defaultNextStep(type) {
    if (type === this.TYPE_RUN_FAILED) return 'Run it again.';
    if (type === this.TYPE_STEP_LIMIT) return 'Continue from where I stopped.';
    if (type === this.TYPE_APPROVAL_WAITING) return 'Approve or deny it.';
    if (type === this.TYPE_DRAFT_UNSENT) return 'Send the draft now.';
    if (type === this.TYPE_REMINDER_MISSED) return 'Deal with the reminder now.';
    if (type === this.TYPE_TASK_UNFINISHED) return 'Pick up where I stopped.';
    return 'Take the next step.';
  },

  messageFor(type, title) {
    const t = this.oneLine(title, 90) || 'this item';
    if (type === this.TYPE_RUN_FAILED) return `I couldn't finish "${t}". Next step: run it again.`;
    if (type === this.TYPE_STEP_LIMIT) return `I hit my step limit while working on "${t}". Next step: continue from where I stopped.`;
    if (type === this.TYPE_APPROVAL_WAITING) return `"${t}" has waited on your answer for over an hour. Next step: approve or deny it.`;
    if (type === this.TYPE_DRAFT_UNSENT) return `You said yes to this draft, but it was never sent: "${t}". Next step: send it now.`;
    if (type === this.TYPE_REMINDER_MISSED) return `Your reminder came and went with no answer: "${t}". Next step: deal with it now.`;
    if (type === this.TYPE_TASK_UNFINISHED) return `I said I couldn't finish this: "${t}". Next step: pick up where I stopped.`;
    return `There is one thing left half done: "${t}". Next step: take it now.`;
  },

  snoozeUntil(now, choice) {
    if (choice === this.SNOOZE_15_KEY) return now + 15 * 60 * 1000;
    if (choice === this.SNOOZE_1H_KEY) return now + 60 * 60 * 1000;
    if (choice === this.SNOOZE_TOMORROW_KEY) {
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d.getTime();
    }
    return now + 60 * 60 * 1000;
  },

  snoozeLabel(choice) {
    if (choice === this.SNOOZE_15_KEY) return this.SNOOZE_15;
    if (choice === this.SNOOZE_1H_KEY) return this.SNOOZE_1H;
    if (choice === this.SNOOZE_TOMORROW_KEY) return this.SNOOZE_TOMORROW;
    return this.SNOOZE_1H;
  },

  dayKey(now) {
    const d = new Date(Number(now));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  quietNow(settings, now) {
    const s = settings || {};
    if (!s.quietEnabled) return false;
    const h = new Date(Number(now)).getHours();
    const start = ((Number(s.quietStart) % 24) + 24) % 24;
    const end = ((Number(s.quietEnd) % 24) + 24) % 24;
    if (start === end) return false;
    if (start < end) return h >= start && h < end;
    return h >= start || h < end;
  },

  formatTime(ms) {
    const d = new Date(Number(ms));
    if (!Number(ms) || Number.isNaN(d.getTime())) return '';
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${mon} ${d.getDate()}, ${hh}:${mm}`;
  },
};

function cleanSettings(s) {
  const x = s && typeof s === 'object' ? s : {};
  return {
    quietEnabled: !!x.quietEnabled,
    quietStart: Number.isFinite(Number(x.quietStart)) ? ((Math.trunc(Number(x.quietStart)) % 24) + 24) % 24 : FollowUpRules.DEFAULT_QUIET_START,
    quietEnd: Number.isFinite(Number(x.quietEnd)) ? ((Math.trunc(Number(x.quietEnd)) % 24) + 24) % 24 : FollowUpRules.DEFAULT_QUIET_END,
    dailyMax: FollowUpRules.DAILY_MAX,
  };
}

class FollowUpStore {
  constructor({ memoryFile, clock = () => Date.now() } = {}) {
    this.memoryFile = memoryFile;
    this.clock = clock;
  }
  _db() {
    const db = this.memoryFile.load();
    if (!Array.isArray(db.followUps)) db.followUps = [];
    db.followUpSettings = cleanSettings(db.followUpSettings);
    return db;
  }
  all() {
    return [...this._db().followUps].sort((a, b) => Number(a.id) - Number(b.id));
  }
  settings() { return cleanSettings(this._db().followUpSettings); }
  setSettings(next) {
    const db = this._db();
    db.followUpSettings = cleanSettings({ ...db.followUpSettings, ...next });
    this.memoryFile.save();
    return db.followUpSettings;
  }
  insert(rec) {
    const db = this._db();
    const id = this.memoryFile.nextId(db.followUps, 'followUps');
    const row = { ...rec, id };
    db.followUps.push(row);
    this.memoryFile.save();
    return { ...row };
  }
  update(id, patch) {
    const db = this._db();
    const row = db.followUps.find((r) => Number(r.id) === Number(id));
    if (!row) return null;
    Object.assign(row, patch);
    this.memoryFile.save();
    return { ...row };
  }
  due(now) {
    const db = this._db();
    let changed = false;
    for (const r of db.followUps) {
      if (r && r.status === FollowUpRules.STATUS_SNOOZED && Number(r.snoozedUntil) > 0 && Number(r.snoozedUntil) <= now) {
        r.status = FollowUpRules.STATUS_OPEN;
        r.snoozedUntil = 0;
        changed = true;
      }
    }
    if (changed) this.memoryFile.save();
  }
}

function eventsFromMemory(db, alarms, now) {
  const events = [];
  const runs = Array.isArray(db.runQueue) ? db.runQueue : [];
  for (const run of runs) {
    const id = Number(run && run.id) || 0;
    const botId = Number(run && run.botId) || 1;
    if (!id) continue;
    const low = String(run.result || '').toLowerCase();
    const title = FollowUpRules.oneLine(run.prompt || 'a background run', 90);
    const base = { botId, botName: String(run.botName || 'Rook'), sourceId: id, title, startedAt: Number(run.finishedAt) || Number(run.startedAt) || now, chat: 'Chat', action: `run:${id}` };
    if (String(run.status || '') === 'failed') {
      events.push({ ...base, type: FollowUpRules.TYPE_RUN_FAILED, dedupeKey: FollowUpRules.dedupeKey(FollowUpRules.TYPE_RUN_FAILED, botId, id), nextStep: FollowUpRules.defaultNextStep(FollowUpRules.TYPE_RUN_FAILED) });
    } else if (low.includes('step limit')) {
      events.push({ ...base, type: FollowUpRules.TYPE_STEP_LIMIT, dedupeKey: FollowUpRules.dedupeKey(FollowUpRules.TYPE_STEP_LIMIT, botId, id), nextStep: FollowUpRules.defaultNextStep(FollowUpRules.TYPE_STEP_LIMIT) });
    }
  }
  const approvals = Array.isArray(db.approvals) ? db.approvals : [];
  for (const a of approvals) {
    const id = Number(a && a.id) || 0;
    if (!id || String(a.status || '') !== 'waiting') continue;
    const made = Number(a.made) || 0;
    if (!made || now - made < FollowUpRules.APPROVAL_WAITING_MS) continue;
    const botId = Number(a.botId) || 1;
    events.push({
      type: FollowUpRules.TYPE_APPROVAL_WAITING,
      dedupeKey: FollowUpRules.dedupeKey(FollowUpRules.TYPE_APPROVAL_WAITING, botId, id),
      botId, botName: String(a.botName || 'Rook'), sourceId: id,
      title: FollowUpRules.oneLine(a.what || a.target || 'an approval', 90),
      nextStep: FollowUpRules.defaultNextStep(FollowUpRules.TYPE_APPROVAL_WAITING),
      startedAt: made, chat: String(a.chat || 'Chat'), action: `approval:${id}`,
    });
  }
  const list = Array.isArray(alarms) ? alarms : [];
  for (const a of list) {
    const id = Number(a && a.id) || 0;
    const rang = Number(a && a.lastRangAt) || 0;
    if (!id || String(a.type || '') !== 'reminder' || !rang || now - rang < FollowUpRules.REMINDER_MISSED_MS) continue;
    const botId = Number(a.botId) || 1;
    events.push({
      type: FollowUpRules.TYPE_REMINDER_MISSED,
      dedupeKey: FollowUpRules.dedupeKey(FollowUpRules.TYPE_REMINDER_MISSED, botId, id),
      botId, botName: String(a.botName || 'Rook'), sourceId: id,
      title: FollowUpRules.oneLine(a.label || 'a reminder', 90),
      nextStep: FollowUpRules.defaultNextStep(FollowUpRules.TYPE_REMINDER_MISSED),
      startedAt: rang, chat: 'Chat', action: `reminder:${id}`,
    });
  }
  const messages = (Array.isArray(db.messages) ? db.messages : []).slice().sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0));
  const byBot = new Map();
  for (const m of messages) {
    const botId = Number(m && m.botId) || 1;
    if (!byBot.has(botId)) byBot.set(botId, []);
    byBot.get(botId).push(m);
  }
  for (const [botId, rows] of byBot.entries()) {
    for (let i = 0; i < rows.length; i++) {
      const m = rows[i];
      const role = String(m.role || '');
      const content = String(m.content || '');
      if (role === 'assistant' || role === 'bot') {
        if (/\b(could not|couldn't|cannot|can't)\s+finish\b/i.test(content)) {
          const id = Number(m.id) || 0;
          if (id) events.push({
            type: FollowUpRules.TYPE_TASK_UNFINISHED,
            dedupeKey: FollowUpRules.dedupeKey(FollowUpRules.TYPE_TASK_UNFINISHED, botId, id),
            botId, botName: 'Rook', sourceId: id,
            title: FollowUpRules.oneLine(content, 90),
            nextStep: FollowUpRules.defaultNextStep(FollowUpRules.TYPE_TASK_UNFINISHED),
            startedAt: Number(m.createdAt) || now, chat: 'Chat', action: `chat:${botId}`,
          });
        }
        if (/\bdraft\b/i.test(content)) {
          const next = rows.slice(i + 1).find((r) => String(r.role || '') === 'user' && (Number(r.createdAt) || 0) - (Number(m.createdAt) || 0) <= 24 * 60 * 60 * 1000);
          if (next && /^(yes|yeah|yep|sure|ok(?:ay)?|send it|go ahead|do it)\b/i.test(String(next.content || '').trim())) {
            const id = Number(m.id) || 0;
            if (id) events.push({
              type: FollowUpRules.TYPE_DRAFT_UNSENT,
              dedupeKey: FollowUpRules.dedupeKey(FollowUpRules.TYPE_DRAFT_UNSENT, botId, id),
              botId, botName: 'Rook', sourceId: id,
              title: FollowUpRules.oneLine(content, 90),
              nextStep: FollowUpRules.defaultNextStep(FollowUpRules.TYPE_DRAFT_UNSENT),
              startedAt: Number(next.createdAt) || Number(m.createdAt) || now, chat: 'Chat', action: `chat:${botId}`,
            });
          }
        }
      }
    }
  }
  return events.sort((a, b) => a.startedAt - b.startedAt || a.dedupeKey.localeCompare(b.dedupeKey));
}

class FollowUpService {
  constructor({ store, clock = () => Date.now(), incognito = () => false, alarms = () => [], onDo = null, onChange = null, channelId = () => 1 } = {}) {
    this.store = store;
    this._channelId = channelId;
    this.clock = clock;
    this.incognito = incognito;
    this.alarms = alarms;
    this.onDo = onDo;
    this.onChange = onChange;
  }
  isOff() { return !!this.incognito(); }
  channelId() { try { return Number(this._channelId()) || 1; } catch (e) { return 1; } }
  _inChannel(r) { return (Number(r && r.channelId) > 0 ? Number(r.channelId) : 1) === this.channelId(); }
  _changed() { try { if (this.onChange) this.onChange(); } catch (e) { /* UI refresh is best effort */ } }
  sync(now = this.clock()) {
    if (this.isOff()) return { created: 0, off: true };
    const db = this.store._db();
    const settings = this.store.settings();
    this.store.due(now);
    if (FollowUpRules.quietNow(settings, now)) return { created: 0, quiet: true };
    const existing = new Set(db.followUps.map((r) => String(r.dedupeKey || '')));
    const today = FollowUpRules.dayKey(now);
    let dailyUsed = db.followUps.filter((r) => FollowUpRules.dayKey(Number(r.createdAt) || 0) === today).length;
    const openByBot = new Map();
    for (const r of db.followUps) {
      if (r && (r.status === FollowUpRules.STATUS_OPEN || r.status === FollowUpRules.STATUS_SNOOZED)) {
        const b = Number(r.botId) || 1;
        openByBot.set(b, (openByBot.get(b) || 0) + 1);
      }
    }
    let created = 0;
    for (const ev of eventsFromMemory(db, typeof this.alarms === 'function' ? this.alarms() : [], now)) {
      if (existing.has(ev.dedupeKey)) continue;
      if (dailyUsed >= FollowUpRules.DAILY_MAX) break;
      const botId = Number(ev.botId) || 1;
      if ((openByBot.get(botId) || 0) >= FollowUpRules.MAX_OPEN_PER_BOT) continue;
      this.store.insert({
        dedupeKey: ev.dedupeKey,
        type: ev.type,
        botId,
        botName: ev.botName || 'Rook',
        sourceId: Number(ev.sourceId) || 0,
        title: ev.title,
        nextStep: ev.nextStep,
        message: FollowUpRules.messageFor(ev.type, ev.title),
        status: FollowUpRules.STATUS_OPEN,
        createdAt: now,
        startedAt: Number(ev.startedAt) || now,
        snoozedUntil: 0,
        decidedAt: 0,
        doneAt: 0,
        droppedAt: 0,
        resultLine: '',
        chat: ev.chat || 'Chat',
        action: ev.action || '',
        channelId: this.channelId(),
      });
      existing.add(ev.dedupeKey);
      openByBot.set(botId, (openByBot.get(botId) || 0) + 1);
      dailyUsed++;
      created++;
    }
    if (created) this._changed();
    return { created, off: false };
  }
  _decorate(r) {
    return {
      ...r,
      message: r.message || FollowUpRules.messageFor(r.type, r.title),
      whyLabel: FollowUpRules.typeLabel(r.type),
      startedText: FollowUpRules.formatTime(r.startedAt),
      timeText: FollowUpRules.formatTime(r.createdAt),
    };
  }
  state(botId = 0) {
    if (this.isOff()) {
      return {
        off: true, title: FollowUpRules.TITLE, line: FollowUpRules.OFF_LINE, body: FollowUpRules.OFF_BODY,
        items: [], openCount: 0, snoozedCount: 0, droppedCount: 0, dailyUsed: 0, dailyMax: FollowUpRules.DAILY_MAX,
        quietEnabled: false, quietStart: FollowUpRules.DEFAULT_QUIET_START, quietEnd: FollowUpRules.DEFAULT_QUIET_END,
        capLine: '', labels: { doIt: FollowUpRules.BUTTON_DO, notNow: FollowUpRules.BUTTON_NOT_NOW, drop: FollowUpRules.BUTTON_DROP, snooze15: FollowUpRules.SNOOZE_15, snooze1h: FollowUpRules.SNOOZE_1H, snoozeTomorrow: FollowUpRules.SNOOZE_TOMORROW },
      };
    }
    const now = this.clock();
    this.store.due(now);
    const db = this.store._db();
    const settings = this.store.settings();
    const all = db.followUps.filter((r) => this._inChannel(r));
    const filter = Number(botId) > 0 ? all.filter((r) => Number(r.botId) === Number(botId)) : all;
    const open = filter.filter((r) => r.status === FollowUpRules.STATUS_OPEN).sort((a, b) => Number(b.startedAt) - Number(a.startedAt) || Number(b.id) - Number(a.id));
    const today = FollowUpRules.dayKey(now);
    const dailyUsed = all.filter((r) => FollowUpRules.dayKey(Number(r.createdAt) || 0) === today).length;
    const capLine = dailyUsed >= FollowUpRules.DAILY_MAX
      ? `Daily limit: ${dailyUsed} of ${FollowUpRules.DAILY_MAX} used today across all bots. More follow-ups wait until tomorrow.`
      : `Daily limit: ${dailyUsed} of ${FollowUpRules.DAILY_MAX} used today across all bots.`;
    return {
      off: false, title: FollowUpRules.TITLE, lead: FollowUpRules.LEAD,
      items: open.map((r) => this._decorate(r)),
      openCount: open.length,
      snoozedCount: filter.filter((r) => r.status === FollowUpRules.STATUS_SNOOZED).length,
      droppedCount: filter.filter((r) => r.status === FollowUpRules.STATUS_DROPPED).length,
      dailyUsed, dailyMax: FollowUpRules.DAILY_MAX, capLine,
      quietEnabled: settings.quietEnabled, quietStart: settings.quietStart, quietEnd: settings.quietEnd,
      labels: { doIt: FollowUpRules.BUTTON_DO, notNow: FollowUpRules.BUTTON_NOT_NOW, drop: FollowUpRules.BUTTON_DROP, snooze15: FollowUpRules.SNOOZE_15, snooze1h: FollowUpRules.SNOOZE_1H, snoozeTomorrow: FollowUpRules.SNOOZE_TOMORROW },
    };
  }
  setQuiet(enabled) {
    if (this.isOff()) return { ok: false, error: FollowUpRules.OFF_LINE };
    const s = this.store.setSettings({ quietEnabled: !!enabled });
    this._changed();
    return { ok: true, quietEnabled: s.quietEnabled };
  }
  snooze(id, choice, now = this.clock()) {
    if (this.isOff()) return { ok: false, error: FollowUpRules.OFF_LINE };
    const row = this.store.all().find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: 'Follow-up not found.' };
    if (!this._inChannel(row)) return { ok: false, error: 'That follow-up is in another channel.' };
    if (row.status !== FollowUpRules.STATUS_OPEN && row.status !== FollowUpRules.STATUS_SNOOZED) return { ok: false, error: 'This follow-up is closed.' };
    const until = FollowUpRules.snoozeUntil(now, choice);
    const updated = this.store.update(id, { status: FollowUpRules.STATUS_SNOOZED, snoozedUntil: until, decidedAt: now });
    this._changed();
    return { ok: true, until, label: FollowUpRules.snoozeLabel(choice), item: updated };
  }
  drop(id, now = this.clock()) {
    if (this.isOff()) return { ok: false, error: FollowUpRules.OFF_LINE };
    const row = this.store.all().find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: 'Follow-up not found.' };
    if (!this._inChannel(row)) return { ok: false, error: 'That follow-up is in another channel.' };
    this.store.update(id, { status: FollowUpRules.STATUS_DROPPED, droppedAt: now, decidedAt: now });
    this._changed();
    return { ok: true };
  }
  doIt(id, now = this.clock()) {
    if (this.isOff()) return { ok: false, error: FollowUpRules.OFF_LINE };
    const row = this.store.all().find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: 'Follow-up not found.' };
    if (!this._inChannel(row)) return { ok: false, error: 'That follow-up is in another channel.' };
    if (row.status !== FollowUpRules.STATUS_OPEN && row.status !== FollowUpRules.STATUS_SNOOZED) return { ok: false, error: 'This follow-up is closed.' };
    let resultLine = row.nextStep || 'Done.';
    if (typeof this.onDo === 'function') {
      try { const out = this.onDo(row); if (typeof out === 'string' && out.trim()) resultLine = out.trim(); } catch (e) { /* keep next step line */ }
    }
    const updated = this.store.update(id, { status: FollowUpRules.STATUS_DONE, doneAt: now, decidedAt: now, resultLine });
    this._changed();
    return { ok: true, resultLine, item: updated };
  }
}

module.exports = { FollowUpRules, FollowUpStore, FollowUpService, eventsFromMemory, cleanSettings };
