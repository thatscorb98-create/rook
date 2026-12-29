'use strict';
// Piece 64: alarms, reminders, timers and bot wake-ups for Rook.
// Pure rules plus a file-backed service. Electron, the queue and the sound live in main.js/renderer.

const fs = require('node:fs');
const path = require('node:path');

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_NUM = { sunday: 7, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const DAYS_PLURAL = ['', 'sundays', 'mondays', 'tuesdays', 'wednesdays', 'thursdays', 'fridays', 'saturdays'];

const ABL_REFUSAL = 'Not saved: Abliterated mode never sets alarms.';
const ABL_OFF = 'Abliterated mode: alarms are off. Nothing was changed.';
const CLOSED_LINE = 'Alarms ring while Rook is open or in the tray. If Rook is fully closed, they cannot ring until it starts again.';
const SNOOZE_CHOICES = [5, 10];

function pad(n) { return String(n).padStart(2, '0'); }

function cleanText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function zoneName() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your time zone'; } catch (e) { return 'your time zone'; }
}

function lower(text) {
  return cleanText(text).toLowerCase().replace(/[.!?]+$/, '');
}

function keepCase(original, lowPart) {
  const src = cleanText(original);
  const i = src.toLowerCase().indexOf(String(lowPart || '').toLowerCase());
  if (i < 0) return String(lowPart || '');
  return src.slice(i, i + String(lowPart).length);
}

function capFirst(text) {
  const s = cleanText(text);
  if (!s) return s;
  return s[0].toUpperCase() + s.slice(1);
}

function formatClock(hour, minute) {
  const h24 = ((Number(hour) % 24) + 24) % 24;
  const m = Math.max(0, Math.min(59, Number(minute) || 0));
  const mer = h24 >= 12 ? 'pm' : 'am';
  let h = h24 % 12;
  if (h === 0) h = 12;
  return `${h}:${pad(m)} ${mer}`;
}

function formatTime(ms) {
  const d = new Date(Number(ms));
  if (!Number(ms) || Number.isNaN(d.getTime())) return '';
  return formatClock(d.getHours(), d.getMinutes());
}

function formatDayTime(ms, now = Date.now()) {
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return '';
  const n = new Date(Number(now));
  const dayStart = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((dayStart(d) - dayStart(n)) / 86400000);
  const clock = formatClock(d.getHours(), d.getMinutes());
  if (diff === 0) return `today at ${clock}`;
  if (diff === 1) return `tomorrow at ${clock}`;
  if (diff > 1 && diff < 7) return `${DAY_NAMES[d.getDay()][0].toUpperCase() + DAY_NAMES[d.getDay()].slice(1)} at ${clock}`;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  return `${mon} ${d.getDate()} at ${clock}`;
}

function formatStamp(ms) {
  const d = new Date(Number(ms));
  if (!Number(ms) || Number.isNaN(d.getTime())) return '';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  return `${mon} ${d.getDate()}, ${formatClock(d.getHours(), d.getMinutes())}`;
}

function clockAt(now, dayOffset, hour, minute) {
  const d = new Date(Number(now));
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

function parseTimeToken(raw) {
  const text = cleanText(raw);
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const hasColon = m[2] !== undefined;
  const minute = hasColon ? Number(m[2]) : 0;
  const mer = m[3] ? m[3].toLowerCase() : '';
  if (minute < 0 || minute > 59) return null;
  let explicit = false;
  if (mer) {
    if (hour < 1 || hour > 12) return null;
    explicit = true;
    if (mer === 'am') hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
  } else if (hasColon) {
    if (hour > 23) return null;
    // 15:30, 0:30 and 07:00 are clear 24-hour times. 7:00 stays ambiguous.
    explicit = hour > 12 || hour === 0 || /^0\d/.test(String(m[1]));
  } else {
    if (hour > 23) return null;
    explicit = hour > 12 || hour === 0;
  }
  return { hour, minute, explicit, bareHour: hour, mer };
}

function nextDaily(now, hour, minute) {
  let t = clockAt(now, 0, hour, minute);
  if (t <= now) t = clockAt(now, 1, hour, minute);
  return t;
}

function nextWeekday(now, hour, minute) {
  for (let i = 0; i <= 8; i++) {
    const d = new Date(Number(now));
    d.setDate(d.getDate() + i);
    const dow = d.getDay();
    if (dow === 0 || dow === 6) continue;
    const t = clockAt(now, i, hour, minute);
    if (t > now) return t;
  }
  return clockAt(now, 8, hour, minute);
}

function nextWeekly(now, dayOfWeek, hour, minute) {
  const jsDay = Number(dayOfWeek) === 7 ? 0 : Number(dayOfWeek) % 7;
  for (let i = 0; i <= 7; i++) {
    const d = new Date(Number(now));
    d.setDate(d.getDate() + i);
    if (d.getDay() !== jsDay) continue;
    const t = clockAt(now, i, hour, minute);
    if (t > now) return t;
  }
  return clockAt(now, 7, hour, minute);
}

function nextFire(alarm, now) {
  const a = alarm || {};
  const nowMs = Number(now);
  switch (a.kind) {
    case 'daily': return nextDaily(nowMs, Number(a.hour) || 0, Number(a.minute) || 0);
    case 'weekdays': return nextWeekday(nowMs, Number(a.hour) || 0, Number(a.minute) || 0);
    case 'weekly': return nextWeekly(nowMs, Number(a.dayOfWeek) || 1, Number(a.hour) || 0, Number(a.minute) || 0);
    default: return Number(a.fireAt) || Number(a.nextFireAt) || 0;
  }
}

function repeatText(alarm) {
  const a = alarm || {};
  if (a.type === 'timer') return 'one time';
  switch (a.kind) {
    case 'daily': return 'every day';
    case 'weekdays': return 'every weekday';
    case 'weekly': return `every ${capFirst(DAY_NAMES[(Number(a.dayOfWeek) === 7 ? 0 : Number(a.dayOfWeek) || 1) % 7])}`;
    default: return 'one time';
  }
}

function repeatSuffix(alarm) {
  const a = alarm || {};
  if (a.kind === 'daily') return ' every day';
  if (a.kind === 'weekdays') return ' every weekday';
  if (a.kind === 'weekly') return ` every ${capFirst(DAY_NAMES[(Number(a.dayOfWeek) === 7 ? 0 : Number(a.dayOfWeek) || 1) % 7])}`;
  return '';
}

function timeText(alarm) {
  const a = alarm || {};
  if (a.type === 'timer') {
    const mins = Number(a.durationMinutes) || 0;
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return `${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} minute${m === 1 ? '' : 's'}` : ''}`;
    }
    if (mins > 0) return `${mins} minute${mins === 1 ? '' : 's'}`;
    return `${Math.max(1, Math.round((Number(a.durationSeconds) || 60) / 60))} minutes`;
  }
  return formatClock(a.hour, a.minute);
}

function confirmLine(alarm) {
  const a = alarm || {};
  if (a.type === 'timer') {
    const defaultish = /^\d+\s+(?:second|minute|hour)s?\s+timer$/i.test(a.label || '');
    const forWhat = a.label && !defaultish ? ` for ${a.label}` : '';
    return `timer set for ${timeText(a)}${forWhat}, i'll ring when it's done`;
  }
  const when = `${formatClock(a.hour, a.minute)}${repeatSuffix(a)}`;
  if (a.type === 'reminder') return `reminder set for ${when}, i'll remind you: ${a.label}`;
  if (a.wakePrompt && a.wakeBotName) return `alarm set for ${when}, i'll wake ${a.wakeBotName} and have the answer ready`;
  return `alarm set for ${when}, i'll wake you`;
}

function dueLine(alarm, dueAt) {
  const at = formatTime(dueAt || (alarm && (alarm.dueAt || alarm.nextFireAt)));
  return `this was due at ${at} while rook was closed`;
}

function remainingText(ms) {
  const total = Math.max(0, Math.ceil(Number(ms) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

function describe(alarm) {
  const a = alarm || {};
  if (a.type === 'timer') return `timer for ${timeText(a)}`;
  return `${formatClock(a.hour, a.minute)} ${repeatText(a)}`;
}

function normalizeAlarm(raw) {
  const x = raw && typeof raw === 'object' ? raw : {};
  const kind = ['once', 'daily', 'weekdays', 'weekly'].includes(String(x.kind)) ? String(x.kind) : 'once';
  const type = ['alarm', 'reminder', 'timer'].includes(String(x.type)) ? String(x.type) : 'alarm';
  return {
    id: Number(x.id) || 0,
    type,
    label: cleanText(x.label) || (type === 'timer' ? 'timer' : type === 'reminder' ? 'reminder' : 'alarm'),
    kind,
    hour: Number(x.hour) || 0,
    minute: Number(x.minute) || 0,
    dayOfWeek: Number(x.dayOfWeek) || 0,
    fireAt: Number(x.fireAt) || 0,
    nextFireAt: Number(x.nextFireAt) || 0,
    whenText: String(x.whenText || ''),
    durationMinutes: Number(x.durationMinutes) || 0,
    durationSeconds: Number(x.durationSeconds) || 0,
    enabled: x.enabled !== false,
    createdAt: Number(x.createdAt) || 0,
    lastRangAt: Number(x.lastRangAt) || 0,
    lastFiredAt: Number(x.lastFiredAt) || 0,
    snoozeUntil: Number(x.snoozeUntil) || 0,
    botId: Number(x.botId) || 1,
    botName: String(x.botName || 'Rook'),
    wakePrompt: cleanText(x.wakePrompt || ''),
    lastWakeAt: Number(x.lastWakeAt) || 0,
    lastWakeResult: String(x.lastWakeResult || ''),
    lastWakeError: String(x.lastWakeError || ''),
    exactBlocked: !!x.exactBlocked,
    channelId: Number(x.channelId) > 0 ? Number(x.channelId) : 1,
  };
}

// ---- Plain words -----------------------------------------------------------

const UNIT_MS = { sec: 1000, min: 60000, hour: 3600000 };
function unitFrom(word) {
  const u = String(word || '').toLowerCase();
  if (u.startsWith('sec')) return 'sec';
  if (u.startsWith('min')) return 'min';
  if (u.startsWith('hr') || u.startsWith('hour')) return 'hour';
  return '';
}
function durationUnit(n, unit) {
  if (unit === 'sec') return `${n} second${n === 1 ? '' : 's'}`;
  if (unit === 'min') return `${n} minute${n === 1 ? '' : 's'}`;
  return `${n} hour${n === 1 ? '' : 's'}`;
}
function timerNoun(n, unit) {
  if (unit === 'sec') return `${n} second timer`;
  if (unit === 'min') return `${n} minute timer`;
  return `${n} hour timer`;
}
function durationWords(n, unit) {
  if (unit === 'sec') return `${n} second${n === 1 ? '' : 's'}`;
  if (unit === 'min') return `${n} minute${n === 1 ? '' : 's'}`;
  return `${n} hour${n === 1 ? '' : 's'}`;
}

function askForBareHour(type, hour, minute, now, extra) {
  const amHour = hour % 12;
  const pmHour = amHour + 12;
  // For an alarm before 7 am, "at 7" naturally means 7:00 am today.
  if (type === 'alarm' && hour >= 7 && hour <= 11) {
    const amToday = clockAt(now, 0, amHour, minute);
    if (amToday > now) return null;
  }
  let amAt = clockAt(now, 0, amHour, minute);
  if (amAt <= now) amAt = clockAt(now, 1, amHour, minute);
  let pmAt = clockAt(now, 0, pmHour, minute);
  if (pmAt <= now) pmAt = clockAt(now, 1, pmHour, minute);
  const question = `did you mean ${formatClock(amHour, minute)} or ${formatClock(pmHour, minute)}?`;
  return {
    action: 'ask',
    question,
    pending: {
      type,
      label: extra.label || '',
      kind: extra.kind || 'once',
      dayOfWeek: extra.dayOfWeek || 0,
      wakePrompt: extra.wakePrompt || '',
      botId: extra.botId || 1,
      botName: extra.botName || 'Rook',
      amAt,
      pmAt,
      hour,
      minute,
    },
  };
}

function resolveClockTime(token, dayQualifier, now, type, opts = {}) {
  const t = parseTimeToken(token);
  if (!t) return { ok: false, error: 'That time is not clear. Try 7:00 am, 7:00 pm or 19:00.' };
  const repeat = !!opts.repeat;
  if (!t.explicit) {
    // Repeating bare hours and wake alarms use the morning reading unless it is already past.
    const morningType = type === 'alarm' || repeat;
    if (morningType) {
      if (dayQualifier === 'today') {
        const at = clockAt(now, 0, t.hour % 12, t.minute);
        if (at <= now) return { ok: false, error: 'That time has already passed today. Pick a later time.' };
        return { ok: true, hour: t.hour % 12, minute: t.minute, fireAt: at };
      }
      if (dayQualifier === 'tomorrow') {
        const h = t.hour === 12 ? 12 : t.hour % 12;
        return { ok: true, hour: h, minute: t.minute, fireAt: clockAt(now, 1, h, t.minute) };
      }
      if (repeat) {
        const h = t.hour === 12 ? 12 : t.hour % 12;
        return { ok: true, hour: h, minute: t.minute, fireAt: 0 };
      }
      if (t.hour === 12) {
        let at = clockAt(now, 0, 12, t.minute);
        if (at <= now) at = clockAt(now, 1, 12, t.minute);
        return { ok: true, hour: 12, minute: t.minute, fireAt: at };
      }
      const ask = askForBareHour('alarm', t.hour, t.minute, now, opts);
      if (ask) return { ok: false, ask };
      return { ok: true, hour: t.hour, minute: t.minute, fireAt: clockAt(now, 0, t.hour, t.minute) };
    }
    // Reminders use the afternoon reading when it is still ahead (3 -> 3:00 pm).
    if (dayQualifier === 'tomorrow') {
      const h = t.hour === 12 ? 12 : (t.hour % 12) + 12;
      return { ok: true, hour: h, minute: t.minute, fireAt: clockAt(now, 1, h, t.minute) };
    }
    if (t.hour === 12) {
      let at = clockAt(now, 0, 12, t.minute);
      if (at <= now) at = clockAt(now, 1, 12, t.minute);
      return { ok: true, hour: 12, minute: t.minute, fireAt: at };
    }
    const pmHour = (t.hour % 12) + 12;
    let at = clockAt(now, 0, pmHour, t.minute);
    if (at <= now) at = clockAt(now, 1, pmHour, t.minute);
    if (dayQualifier === 'today' && at > clockAt(now, 1, 0, 0)) {
      return { ok: false, error: 'That time has already passed today. Pick a later time.' };
    }
    return { ok: true, hour: pmHour, minute: t.minute, fireAt: at };
  }
  // Explicit time.
  const offset = dayQualifier === 'tomorrow' ? 1 : 0;
  let at = clockAt(now, offset, t.hour, t.minute);
  if (dayQualifier === 'today' && at <= now) return { ok: false, error: 'That time has already passed today. Pick a later time.' };
  if (!repeat && !dayQualifier && at <= now) at = clockAt(now, 1, t.hour, t.minute);
  return { ok: true, hour: t.hour, minute: t.minute, fireAt: repeat ? 0 : at };
}

function parseTimePhrase(phrase, now, type, opts = {}) {
  let raw = lower(phrase);
  if (!raw) return { ok: false, error: 'Say when, for example "at 7:00 am" or "in 20 minutes".' };
  raw = raw.replace(/^at\s+/, '').replace(/\s+/g, ' ');
  // relative: in 20 minutes
  let m = /^in\s+(\d+)\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)$/.exec(raw);
  if (m) {
    const n = Number(m[1]);
    const unit = unitFrom(m[2]);
    if (!n || n <= 0) return { ok: false, error: 'Pick a time in the future.' };
    const delay = n * UNIT_MS[unit];
    return {
      ok: true, kind: 'once', hour: 0, minute: 0, dayOfWeek: 0,
      fireAt: Number(now) + delay, whenText: `in ${durationWords(n, unit)}`,
      durationMinutes: unit === 'min' ? n : Math.max(1, Math.round(delay / 60000)),
    };
  }
  let dayQualifier = '';
  m = /^(.+?)\s+(today|tomorrow)$/.exec(raw);
  if (m) { raw = m[1]; dayQualifier = m[2]; }
  else {
    m = /^(today|tomorrow)(?:\s+at)?\s+(.+)$/.exec(raw);
    if (m) { dayQualifier = m[1]; raw = m[2].replace(/^at\s+/, ''); }
  }
  const t = resolveClockTime(raw, dayQualifier, Number(now), type, opts);
  if (!t.ok) {
    if (t.ask) return t;
    return { ok: false, error: t.error };
  }
  return {
    ok: true, kind: 'once', hour: t.hour, minute: t.minute, dayOfWeek: 0,
    fireAt: t.fireAt, whenText: `at ${formatClock(t.hour, t.minute)}`,
  };
}

function findBot(text, bots) {
  const lowT = String(text || '').toLowerCase();
  const list = Array.isArray(bots) ? bots : [];
  for (const bot of list) {
    const name = cleanText(bot && bot.name).toLowerCase();
    if (!name) continue;
    if (lowT.startsWith('wake ' + name + ' ')) {
      return { bot, rest: cleanText(text).slice(('wake ' + cleanText(bot.name)).length).trim() };
    }
    if (lowT.startsWith('wake up ' + name + ' ')) {
      return { bot, rest: cleanText(text).slice(('wake up ' + cleanText(bot.name)).length).trim() };
    }
  }
  return null;
}

function cleanAction(raw) {
  return cleanText(String(raw || '').replace(/^(?:to|that|and ask(?:ing)?(?: for)?|ask(?:ing)?(?: for)?|and tell me|tell me|to ask(?: for)?|have(?: [a-z]+)?)\s+/i, ''))
    .replace(/[.!?]+$/, '')
    .trim();
}

function looksLikeWakePrompt(action) {
  const a = String(action || '').toLowerCase();
  return /\b(?:ask|tell me|give me|check|find|prepare|summari[sz]e|look up|see what|report|pull)\b/.test(a);
}

function localHourMinute(ms) {
  const d = new Date(Number(ms));
  return { hour: d.getHours(), minute: d.getMinutes() };
}

function buildAlarmSpec(spec, now) {
  const type = spec.type || 'reminder';
  const label = cleanText(spec.label) || (type === 'alarm' ? 'wake up' : type === 'timer' ? 'timer' : 'reminder');
  const kind = spec.kind || 'once';
  let hour = Number(spec.hour) || 0;
  let minute = Number(spec.minute) || 0;
  let fireAt = Number(spec.fireAt) || 0;
  if ((spec.kind || 'once') === 'once' && fireAt && !spec.keepHours && spec.whenText && /^in\s/i.test(String(spec.whenText))) {
    const hm = localHourMinute(fireAt);
    hour = hm.hour; minute = hm.minute;
  }
  let nextFireAt = 0;
  if (kind === 'once') nextFireAt = fireAt;
  else nextFireAt = nextFire({ kind, hour, minute, dayOfWeek: Number(spec.dayOfWeek) || 0 }, now);
  return {
    type, label, kind,
    hour, minute,
    dayOfWeek: Number(spec.dayOfWeek) || 0,
    fireAt: kind === 'once' ? fireAt : 0,
    nextFireAt,
    whenText: spec.whenText || '',
    durationMinutes: Number(spec.durationMinutes) || 0,
    durationSeconds: Number(spec.durationSeconds) || 0,
    enabled: true,
    createdAt: Number(now),
    lastRangAt: 0, lastFiredAt: 0, snoozeUntil: 0,
    botId: Number(spec.botId) || 1,
    botName: cleanText(spec.botName) || 'Rook',
    wakePrompt: cleanText(spec.wakePrompt || ''),
    lastWakeAt: 0, lastWakeResult: '', lastWakeError: '',
  };
}

const AlarmRules = {
  ABL_REFUSAL, ABL_OFF, CLOSED_LINE, SNOOZE_CHOICES,
  DAY_NAMES, DAY_NUM,
  cleanText, capFirst, zoneName,
  formatClock, formatTime, formatDayTime, formatStamp, remainingText,
  parseTimeToken, nextFire, repeatText, repeatSuffix, timeText, describe, confirmLine, dueLine,
  normalizeAlarm,

  /**
   * Reads one plain chat line. Returns null when it is not an alarm request.
   * Returns { action: 'ask', question, pending } or { action: 'create', spec, ... } or { action: 'error', error }.
   */
  parseChat(rawText, now, opts = {}) {
    const original = cleanText(rawText);
    const low = lower(original);
    if (!low) return null;
    const nowMs = Number(now);
    const bots = opts.bots || [];

    // Timers: "set a 20 minute timer", "set a timer for 20 minutes called tea", "20 minute timer"
    let m = /^(?:set\s+|start\s+)?(?:a\s+|an\s+)?(\d+)\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)\s+timer(?:\s+(?:for|called|named|labelled|labeled)\s+(.+))?$/.exec(low);
    if (!m) m = /^(?:set\s+|start\s+)?(?:a\s+|an\s+)?timer\s+(?:for\s+)?(\d+)\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)(?:\s+(?:called|named|labelled|labeled|for)\s+(.+))?$/.exec(low);
    if (m) {
      const n = Number(m[1]);
      const unit = unitFrom(m[2]);
      if (!n || n <= 0) return { action: 'error', error: 'Pick a time in the future.' };
      const ms = n * UNIT_MS[unit];
      const extra = m[3] ? cleanText(m[3]) : '';
      const label = extra || timerNoun(n, unit);
      const spec = buildAlarmSpec({
        type: 'timer', label, kind: 'once', fireAt: nowMs + ms,
        durationMinutes: unit === 'min' ? n : Math.max(1, Math.round(ms / 60000)),
        durationSeconds: unit === 'sec' ? n : Math.round(ms / 1000),
        whenText: `in ${durationWords(n, unit)}`,
      }, nowMs);
      return { action: 'create', spec, reply: confirmLine(spec), owner: 'set a timer' };
    }

    // Bot wake: "wake Scout at 7 and ask for the overnight leads"
    let wakeBot = null;
    let restForBot = original;
    const found = findBot(original, bots);
    if (found) {
      wakeBot = found.bot;
      restForBot = found.rest.replace(/^at\s+/i, 'at ');
    }

    // "in 20 minutes remind me the oven is on"
    m = /^in\s+(\d+)\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)\s+(remind me|tell me|wake me)(?:\s+(?:to|that))?\s*(.*)$/.exec(low);
    if (m) {
      const n = Number(m[1]); const unit = unitFrom(m[2]);
      if (!n || n <= 0) return { action: 'error', error: 'Pick a time in the future.' };
      const verb = m[3];
      const action = keepCase(original, cleanText(m[4]));
      if (verb === 'wake me' && !action) {
        // "in 20 minutes wake me" is a timer-like wake alarm.
      }
      if (verb === 'remind me' && !action) return { action: 'error', error: 'Say what you want me to remind you about.' };
      const type = verb === 'wake me' ? 'alarm' : 'reminder';
      const delay = n * UNIT_MS[unit];
      const label = verb === 'wake me' ? (action || 'wake up') : action;
      const spec = buildAlarmSpec({
        type, label, kind: 'once', fireAt: nowMs + delay,
        whenText: `in ${durationWords(n, unit)}`,
        wakePrompt: type === 'reminder' && looksLikeWakePrompt(action) ? action : '',
        botId: 1, botName: 'Rook',
      }, nowMs);
      return { action: 'create', spec, reply: confirmLine(spec), owner: 'set a reminder in the future' };
    }

    // "remind me in 20 minutes the oven is on" / "remind me in 20 minutes to check the oven"
    m = /^remind me\s+in\s+(\d+)\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)\s+(?:to\s+|that\s+)?(.+)$/.exec(low);
    if (m) {
      const n = Number(m[1]); const unit = unitFrom(m[2]);
      if (!n || n <= 0) return { action: 'error', error: 'Pick a time in the future.' };
      const action = keepCase(original, cleanText(m[3]));
      if (!action) return { action: 'error', error: 'Say what I should remind you about.' };
      const spec = buildAlarmSpec({
        type: 'reminder', label: action, kind: 'once', fireAt: nowMs + n * UNIT_MS[unit],
        whenText: `in ${durationWords(n, unit)}`,
        wakePrompt: looksLikeWakePrompt(action) ? action : '', botId: 1, botName: 'Rook',
      }, nowMs);
      return { action: 'create', spec, reply: confirmLine(spec), owner: 'set a reminder' };
    }

    // "remind me to call Mike at 3", "remind me at 3 to call Mike", "wake me at 7"
    let type = '';
    let rest = '';
    let wakePrompt = '';
    let botId = 1; let botName = 'Rook';
    let actionText = '';
    if (wakeBot) {
      type = 'alarm';
      rest = restForBot;
      wakePrompt = '';
      botId = Number(wakeBot.id) || 1; botName = wakeBot.name || 'Rook';
    } else if (/^wake me\b/.test(low) || /^wake me up\b/.test(low) || /^set (?:an )?alarm\b/.test(low) || /^alarm\b/.test(low)) {
      type = 'alarm';
      rest = original.replace(/^(?:wake me(?: up)?|set (?:an )?alarm(?:\s+for)?|alarm(?:\s+for)?)\s*/i, '').trim();
    } else if (/^remind me\b/.test(low)) {
      type = 'reminder';
      rest = original.replace(/^remind me\s*/i, '').trim();
      // "remind me at 3 to call Mike" -> put time in front
      let mm = /^(at\s+.+?|in\s+\d+\s+\w+|tomorrow(?:\s+at)?\s+.+?|today(?:\s+at)?\s+.+?)\s+(?:to|that)\s+(.+)$/i.exec(rest);
      if (mm) rest = `${mm[2]} ${mm[1]}`;
    } else if (/^at\s+.+?\s+remind me\b/.test(low)) {
      const mm = /^at\s+(.+?)\s+remind me(?:\s+(?:to|that))?\s+(.+)$/i.exec(original);
      if (mm) { type = 'reminder'; rest = `${mm[2]} at ${mm[1]}`; }
    } else if (/^every\b|^daily\b|^weekdays\b/.test(low)) {
      type = '';
    } else {
      return null;
    }

    let kind = 'once'; let dayOfWeek = 0; let repeatMain = '';
    // Repeating prefix on rest / original
    const repeatSource = wakeBot ? rest : (type ? rest : original);
    let rm = /^(?:every weekday|every weekdays|weekdays)\s+(?:at\s+)?(.+)$/i.exec(repeatSource);
    if (rm) { kind = 'weekdays'; repeatSource_after = rm[1]; }
    else if ((rm = /^(?:every day|daily)\s+(?:at\s+)?(.+)$/i.exec(repeatSource))) { kind = 'daily'; repeatSource_after = rm[1]; }
    else if ((rm = /^every\s+([a-z]+)\s+(?:at\s+)?(.+)$/i.exec(repeatSource)) && DAY_NUM[rm[1].toLowerCase()]) {
      kind = 'weekly'; dayOfWeek = DAY_NUM[rm[1].toLowerCase()]; repeatSource_after = rm[2];
    } else repeatSource_after = repeatSource;
    var repeatSource_after;

    if (kind !== 'once') {
      // rest after repeat marker is "8", "at 9 tell me the week's leads", etc.
      let after = repeatSource_after.trim();
      let timePart = ''; let tail = '';
      let tm = /^at\s+(.+?)\s+(?=(?:tell|ask|remind|give|check|find|prepare|summari[sz]e|look|report|pull|to)\b)(.+)$/i.exec(after);
      if (!tm) tm = /^(at\s+\S+(?:\s+(?:am|pm))?)\s+(.+)$/i.exec(after);
      if (tm) { timePart = tm[1]; tail = tm[2]; }
      else if (/^at\s+/.test(after)) timePart = after;
      else if (/^(?:today|tomorrow)\b/i.test(after) || /^\d/.test(after)) {
        const tokens = after.split(' ');
        // time token may be "8", "8:00", "8:00 am"
        let take = 1;
        if (tokens[0] === 'at' || tokens[0] === 'today' || tokens[0] === 'tomorrow') take = 1;
        if (/^(am|pm)$/i.test(tokens[1] || '')) take = 2;
        if (tokens[0] === 'tomorrow' && tokens[1] === 'at') take = 3;
        if (tokens[0] === 'tomorrow' && tokens[1] !== 'at') take = 2;
        timePart = tokens.slice(0, take).join(' ');
        tail = tokens.slice(take).join(' ');
      }
      if (!timePart) return { action: 'error', error: 'Say the time, for example "every weekday at 8:00 am".' };
      // A repeat phrase with no wake/remind owner is a reminder when it asks for something, else an alarm.
      if (!type) type = tail ? (looksLikeWakePrompt(tail) || /tell me|ask|remind|check|find|give|prepare/i.test(tail) ? 'reminder' : 'alarm') : 'alarm';
      actionText = cleanText(tail);
      // "wake me at 7 every weekday" not needed; repeatSource_after ensures at TIME first
      const tp = parseTimePhrase(timePart, nowMs, type, { repeat: true });
      if (!tp.ok) {
        if (tp.ask) return { action: 'ask', question: tp.ask.question, pending: tp.ask.pending };
        return { action: 'error', error: tp.error };
      }
      let label = '';
      if (botName && wakePrompt !== '') label = '';
      if (type === 'reminder') {
        const rawAct = cleanText(actionText).replace(/[.!?]+$/, '');
        const act = cleanAction(actionText);
        if (!act && !wakePrompt && !rawAct) return { action: 'error', error: 'Say what I should remind you about.' };
        if (!wakePrompt && looksLikeWakePrompt(rawAct)) wakePrompt = rawAct;
        label = wakePrompt || act || rawAct;
      } else {
        label = type === 'alarm' && wakePrompt ? `wake ${botName}` : 'alarm';
        if (!wakePrompt && actionText && !/^at\b/i.test(actionText)) label = cleanAction(actionText);
      }
      const spec = buildAlarmSpec({
        type: type === 'alarm' ? 'alarm' : 'reminder', label, kind, hour: tp.hour, minute: tp.minute,
        dayOfWeek, fireAt: 0, whenText: `at ${formatClock(tp.hour, tp.minute)}${repeatSuffix({ kind, dayOfWeek })}`.replace(/\s+/g, ' ').trim(),
        wakePrompt, botId, botName,
      }, nowMs);
      // Repeat times always use the next clock occurrence (weekday/weekly handled by build).
      spec.nextFireAt = nextFire({ kind, hour: tp.hour, minute: tp.minute, dayOfWeek }, nowMs);
      return { action: 'create', spec, reply: confirmLine(spec), owner: 'set a repeating alarm' };
    }

    // One-shot remainder parse.
    let phrase = rest;
    let wakeTargetText = '';
    if (wakeBot) {
      // rest = "at 7 and ask for the overnight leads" or "at 7 to check the leads"
      const mm = /^(at\s+[^,]+?|tomorrow(?:\s+at)?\s+\S+(?:\s+(?:am|pm))?|in\s+\d+\s+\w+)\s+(?:and\s+)?(.*)$/i.exec(phrase);
      if (mm) { phrase = mm[1]; wakeTargetText = cleanText(mm[2]).replace(/[.!?]+$/, ''); }
      botId = Number(wakeBot.id) || 1; botName = wakeBot.name || 'Rook';
    }
    // trailing "at 3" on a reminder: "to call Mike at 3"
    let leadAction = '';
    let timePhrase = phrase;
    let mm = /^(at\s+.+|tomorrow(?:\s+at)?\s+.+|today(?:\s+at)?\s+.+|in\s+\d+\s+\w+)$/i.test(phrase);
    if (!mm) {
      mm = /^(.*?)\s+(at\s+.+|tomorrow(?:\s+at)?\s+.+|in\s+\d+\s+\w+)$/i.exec(phrase);
      if (mm) { leadAction = cleanText(mm[1]); timePhrase = mm[2]; }
    }
    // "wake me at 7 tomorrow" already has timePhrase "at 7 tomorrow"
    // "set an alarm 7:00 am to wake up" fallback: time at start plus label
    let tp = parseTimePhrase(timePhrase, nowMs, type === 'alarm' ? 'alarm' : 'reminder', {
      wakePrompt: cleanText(wakeTargetText || leadAction || wakePrompt || ''),
      botId, botName, label: cleanText(wakeTargetText || leadAction || ''),
    });
    if (!tp.ok && type === 'alarm' && !/^(at|in|today|tomorrow)\b/i.test(timePhrase)) {
      const stars = /^(\S+(?:\s+(?:am|pm))?)\s+(.*)$/i.exec(timePhrase);
      if (stars) {
        tp = parseTimePhrase(stars[1], nowMs, 'alarm');
        if (tp.ok) leadAction = leadAction || cleanText(stars[2]);
      }
    }
    if (!tp.ok) {
      if (tp.ask) {
        const pend = tp.ask.pending;
        return { action: 'ask', question: tp.ask.question, pending: { ...pend, label: wakeBot ? `wake ${botName}` : cleanText(leadAction || wakeTargetText || ''), wakePrompt: cleanText(pend.wakePrompt || wakeTargetText || wakePrompt || ''), botId: pend.botId || botId, botName: pend.botName || botName } };
      }
      return { action: 'error', error: tp.error };
    }
    if (tp.kind === 'once' && tp.durationMinutes && type === 'reminder') {
      // e.g. "remind me in 20 minutes the oven is on" handled earlier; this is a trailing "in 20 minutes".
      const delayLabel = cleanAction(leadAction);
      if (!delayLabel) return { action: 'error', error: 'Say what I should remind you about.' };
      const spec = buildAlarmSpec({
        type: 'reminder', label: delayLabel, kind: 'once', fireAt: tp.fireAt,
        whenText: tp.whenText,
        wakePrompt: looksLikeWakePrompt(delayLabel) ? delayLabel : '', botId, botName,
      }, nowMs);
      spec.hour = new Date(tp.fireAt).getHours(); spec.minute = new Date(tp.fireAt).getMinutes();
      spec.durationMinutes = 0; spec.durationSeconds = 0;
      return { action: 'create', spec, reply: confirmLine(spec), owner: 'set a reminder' };
    }
    if (type === 'alarm') {
      const labelText = cleanText(wakeTargetText || leadAction || '') || 'wake up';
      let wakeTxt = kind === 'once' && wakeTargetText ? wakeTargetText : '';
      if (type === 'alarm' && !wakeBot && wakeTxt) wakeTxt = '';
      const spec = buildAlarmSpec({
        type: 'alarm',
        label: wakeBot ? `wake ${botName}` : (labelText === 'wake up' ? 'wake up' : labelText),
        kind: 'once', hour: tp.hour, minute: tp.minute, fireAt: tp.fireAt, whenText: tp.whenText,
        wakePrompt: wakeTxt, botId, botName,
      }, nowMs);
      return { action: 'create', spec, reply: confirmLine(spec), owner: 'set an alarm' };
    }
    // Reminder one-shot.
    let action = cleanAction(leadAction || wakeTargetText || '');
    if (!action && wakeBot) action = cleanAction(wakeTargetText);
    if (!action && tp.durationMinutes && type === 'reminder') action = '';
    if (!action) return { action: 'error', error: 'Say what I should remind you about.' };
    if (wakeBot) wakePrompt = action;
    const shouldWake = !!wakePrompt || looksLikeWakePrompt(action);
    const label = cleanAction(action.replace(/^remind me\s+/i, ''));
    const spec = buildAlarmSpec({
      type: 'reminder', label, kind: 'once', hour: tp.hour, minute: tp.minute, fireAt: tp.fireAt,
      whenText: tp.whenText, wakePrompt: shouldWake ? action : '', botId, botName,
    }, nowMs);
    return { action: 'create', spec, reply: confirmLine(spec), owner: 'set a reminder' };
  },

  /** Reads one short answer to the "am or pm" question. */
  resolvePending(pending, rawText) {
    const low = lower(rawText);
    if (!pending) return null;
    const am = /^(?:am|a\.?m\.?|morning|in the morning|the morning|(?:at )?\d{1,2}(?::\d{2})?\s*a\.?m\.?)$/.test(low);
    const pm = /^(?:pm|p\.?m\.?|afternoon|evening|tonight|in the evening|in the afternoon|(?:at )?\d{1,2}(?::\d{2})?\s*p\.?m\.?)$/.test(low);
    if (!am && !pm) return null;
    const at = am ? Number(pending.amAt) : Number(pending.pmAt);
    const d = new Date(at);
    return {
      action: 'create',
      spec: buildAlarmSpec({
        type: pending.type || 'alarm',
        label: pending.label || (pending.type === 'alarm' ? 'wake up' : 'reminder'),
        kind: 'once', hour: d.getHours(), minute: d.getMinutes(), fireAt: at, whenText: `at ${formatClock(d.getHours(), d.getMinutes())}`,
        wakePrompt: pending.wakePrompt || '', botId: pending.botId || 1, botName: pending.botName || 'Rook',
      }, Date.now()),
      reply: '',
      owner: 'resolve a time',
    };
  },

  /** True when a chat line is clearly about Rook alarms (used for Abliterated refusal). */
  looksLikeAlarmRequest(rawText) {
    const low = lower(rawText);
    return /\b(?:wake me|remind me|alarm|timer)\b/.test(low) || /^every (?:weekday|day|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(low);
  },
};

class AlarmService {
  constructor({
    filePath,
    clock = () => Date.now(),
    setTimer = null,
    clearTimer = null,
    onChange = () => {},
    onRing = () => {},
    onWake = () => {},
    isAbliterated = () => false,
    bots = () => [],
    channelId = () => 1,
  } = {}) {
    this._channelId = channelId;
    this.filePath = filePath;
    this.clock = clock;
    this._set = setTimer || ((fn, ms) => setTimeout(fn, ms));
    this._clear = clearTimer || ((h) => clearTimeout(h));
    this.onChange = onChange;
    this.onRing = onRing;
    this.onWake = onWake;
    this.isAbliterated = isAbliterated;
    this.bots = bots;
    this.handles = new Map();
    this.ringList = [];
    this.pendingByChat = new Map();
    this.zone = '';
    this._loaded = null;
  }

  isOff() { return !!this.isAbliterated(); }
  _channel() { try { return Number(this._channelId()) || 1; } catch (e) { return 1; } }

  load() {
    if (this._loaded) return this._loaded;
    let data = { version: 1, alarms: [] };
    try {
      if (this.filePath && fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (raw && Array.isArray(raw.alarms)) data = { version: 1, alarms: raw.alarms.map(normalizeAlarm) };
      }
    } catch (e) { data = { version: 1, alarms: [] }; }
    this._loaded = data;
    return data;
  }

  save() {
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = this.filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, alarms: this.load().alarms }, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (e) { /* a write failure never crashes the app */ }
  }

  _nextId() {
    const all = this.load().alarms;
    return all.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0) + 1;
  }

  alarms() { return this.load().alarms; }
  alarm(id) { return this.alarms().find((a) => Number(a.id) === Number(id)) || null; }

  _emit() {
    try { this.onChange(this.state()); } catch (e) { /* UI refresh never breaks the alarm */ }
  }

  _clearOne(id) {
    const h = this.handles.get(Number(id));
    if (h != null) {
      try { this._clear(h); } catch (e) { /* ignore */ }
      this.handles.delete(Number(id));
    }
  }

  _clearAll() {
    for (const id of [...this.handles.keys()]) this._clearOne(id);
  }

  _dueAt(a) {
    if (!a || !a.enabled) return 0;
    if (Number(a.snoozeUntil) > 0) return Number(a.snoozeUntil);
    return Number(a.nextFireAt) || (a.kind === 'once' ? Number(a.fireAt) || 0 : 0);
  }

  _arm(a) {
    if (!a) return;
    this._clearOne(a.id);
    if (!a.enabled || this.isOff()) return;
    const due = this._dueAt(a);
    if (!due) return;
    const delay = Math.max(0, due - this.clock());
    const MAX = 2147480000;
    if (delay > MAX) {
      const h = this._set(() => { this.handles.delete(Number(a.id)); const cur = this.alarm(a.id); if (cur) this._arm(cur); }, MAX);
      this.handles.set(Number(a.id), h);
      return;
    }
    const h = this._set(() => this._due(a.id), delay);
    this.handles.set(Number(a.id), h);
  }

  _due(id, opts = {}) {
    this.handles.delete(Number(id));
    if (this.isOff()) return;
    const a = this.alarm(id);
    if (!a || !a.enabled) return;
    const now = this.clock();
    const dueAt = Number(opts.dueAt) || this._dueAt(a);
    if (!opts.catchUp && dueAt > now + 1500) { this._arm(a); return; }
    const wasSnooze = Number(a.snoozeUntil) > 0 && dueAt === Number(a.snoozeUntil);
    const catchUp = !!opts.catchUp;
    a.lastRangAt = now;
    a.lastFiredAt = now;
    if (a.kind === 'once') {
      a.enabled = false;
      a.nextFireAt = 0;
    } else if (!wasSnooze) {
      a.nextFireAt = nextFire(a, now);
    }
    a.snoozeUntil = 0;
    if (a.wakePrompt) {
      a.lastWakeAt = now;
      a.lastWakeResult = '';
      a.lastWakeError = '';
    }
    this.save();
    const ring = {
      id: `${a.id}:${now}`,
      alarmId: a.id,
      label: a.label,
      type: a.type,
      dueAt,
      dueLine: catchUp ? dueLine(a, dueAt) : '',
      catchUp,
      ringingAt: now,
      snoozeUntil: 0,
      wakePrompt: a.wakePrompt,
      wakeBotId: a.botId,
      wakeBotName: a.botName,
      wakeStatus: a.wakePrompt ? 'running' : '',
      wakeResult: '',
      wakeError: '',
    };
    this.ringList.push(ring);
    if (a.enabled) this._arm(a);
    if (a.wakePrompt) {
      try { this.onWake(a, ring); } catch (e) {
        ring.wakeStatus = 'failed';
        ring.wakeError = 'i could not wake ' + (a.botName || 'the bot') + '.';
        a.lastWakeError = ring.wakeError;
        this.save();
      }
    }
    try { this.onRing(ring, this.ringList.slice()); } catch (e) { /* ring UI must not break alarms */ }
    this._emit();
  }

  /** Arms every enabled alarm. Alarms whose time passed while Rook was closed ring now with a plain due line. */
  start() {
    this._clearAll();
    this._loaded = null;
    this.load();
    this.zone = zoneName();
    if (this.isOff()) return { due: 0 };
    let due = 0;
    const now = this.clock();
    for (const a of this.alarms()) {
      if (!a.enabled) continue;
      const wasDue = this._dueAt(a);
      // A repeating alarm follows the clock in the current time zone.
      if (a.kind !== 'once') a.nextFireAt = nextFire(a, now - 1);
      if (wasDue && wasDue <= now) { this._due(a.id, { catchUp: true, dueAt: wasDue }); due++; }
      else this._arm(a);
    }
    if (due) this.save();
    this._emit();
    return { due };
  }

  stop() { this._clearAll(); }

  onModeChange(isNormal) {
    if (isNormal) this.start();
    else { this.stop(); this.ringList = []; this._emit(); }
  }

  /** Recomputes repeating alarms when the computer time zone changes. */
  checkTimeZone(now = this.clock()) {
    const z = zoneName();
    if (!this.zone) { this.zone = z; return 0; }
    if (z === this.zone) return 0;
    this.zone = z;
    let changed = 0;
    for (const a of this.alarms()) {
      if (!a.enabled) continue;
      if (a.kind === 'once') {
        // A one-time alarm is a moment in time, so only its display changes.
        changed++;
        continue;
      }
      a.nextFireAt = nextFire({ kind: a.kind, hour: a.hour, minute: a.minute, dayOfWeek: a.dayOfWeek }, Number(now));
      this._arm(a);
      changed++;
    }
    if (changed) { this.save(); this._emit(); }
    return changed;
  }

  /** Plain chat handler. Returns null when the line is not for alarms. */
  handleChat(chatKey, text, opts = {}) {
    const now = Number(opts.now) || this.clock();
    const bots = opts.bots || this.bots() || [];
    const key = String(chatKey || 'main');
    const pending = this.pendingByChat.get(key) || null;
    if (pending) {
      const answer = AlarmRules.resolvePending(pending, text);
      if (answer) {
        this.pendingByChat.delete(key);
        return this._createFromParsed(answer, now);
      }
      // Not an answer: drop the pending question and read the new line freshly.
      this.pendingByChat.delete(key);
    }
    const parsed = AlarmRules.parseChat(text, now, { bots });
    if (!parsed) return null;
    if (parsed.action === 'ask') {
      this.pendingByChat.set(key, parsed.pending);
      return { handled: true, ask: true, reply: parsed.question };
    }
    if (parsed.action === 'error') return { handled: true, error: true, reply: parsed.error };
    return this._createFromParsed(parsed, now);
  }

  _createFromParsed(parsed, now) {
    if (this.isOff()) return { handled: true, error: true, reply: ABL_REFUSAL };
    const res = this.create(parsed.spec, { now });
    if (!res.ok) return { handled: true, error: true, reply: res.error };
    return { handled: true, alarm: res.alarm, reply: res.message };
  }

  create(spec, opts = {}) {
    if (this.isOff()) return { ok: false, error: ABL_REFUSAL };
    const now = Number(opts.now) || this.clock();
    const a = normalizeAlarm({ ...spec, id: this._nextId(), createdAt: now, enabled: true, channelId: Number(spec.channelId) > 0 ? Number(spec.channelId) : this._channel() });
    if (!a.label) return { ok: false, error: 'Say what the alarm is for.' };
    if (a.label.length > 200) return { ok: false, error: 'Keep the label short (200 letters or less).' };
    if (a.kind === 'once') {
      if (!a.fireAt) return { ok: false, error: 'Say when the alarm should ring.' };
      if (a.fireAt <= now - 500) return { ok: false, error: 'That time has already passed. Pick a time in the future.' };
      a.nextFireAt = a.fireAt;
    } else {
      if (!a.hour && !a.minute && a.kind === 'weekly' && !a.dayOfWeek) return { ok: false, error: 'Say when the alarm should ring.' };
      a.fireAt = 0;
      a.nextFireAt = nextFire(a, now);
    }
    this.load().alarms.push(a);
    this.save();
    this._arm(a);
    this._emit();
    return { ok: true, alarm: a, message: confirmLine(a) };
  }

  update(id, patch) {
    if (this.isOff()) return { ok: false, error: ABL_OFF };
    const a = this.alarm(id);
    if (!a) return { ok: false, error: 'That alarm no longer exists.' };
    const merged = normalizeAlarm({ ...a, ...patch, id: a.id, createdAt: a.createdAt });
    if (merged.kind === 'once') {
      if (patch.fireAt || patch.hour != null || patch.minute != null) {
        const now = this.clock();
        if (patch.fireAt) merged.fireAt = Number(patch.fireAt);
        else {
          // Same day next occurrence for a changed clock time.
          let at = clockAt(now, 0, merged.hour, merged.minute);
          if (at <= now) at = clockAt(now, 1, merged.hour, merged.minute);
          merged.fireAt = at;
        }
        merged.nextFireAt = merged.fireAt;
      }
    } else {
      merged.nextFireAt = nextFire(merged, this.clock());
    }
    Object.assign(a, merged);
    this.save();
    this._arm(a);
    this._emit();
    return { ok: true, alarm: a, message: 'alarm updated.' };
  }

  toggle(id, enabled) {
    if (this.isOff()) return { ok: false, error: ABL_OFF };
    const a = this.alarm(id);
    if (!a) return { ok: false, error: 'That alarm no longer exists.' };
    if (!enabled) {
      a.enabled = false; a.snoozeUntil = 0; this._clearOne(id);
    } else {
      const now = this.clock();
      if (a.kind === 'once') {
        const at = a.fireAt || a.snoozeUntil || a.nextFireAt;
        if (!at || at <= now) return { ok: false, error: "that one-time alarm's time has passed. Set a new one." };
        a.fireAt = at; a.nextFireAt = at; a.enabled = true;
      } else {
        a.enabled = true; a.snoozeUntil = 0; a.nextFireAt = nextFire(a, now);
      }
      this._arm(a);
    }
    this.save();
    this._emit();
    return { ok: true, alarm: a, message: enabled ? 'alarm on.' : 'alarm off.' };
  }

  remove(id) {
    if (this.isOff()) return { ok: false, error: ABL_OFF };
    const a = this.alarm(id);
    if (!a) return { ok: false, error: 'That alarm no longer exists.' };
    this._clearOne(id);
    this.load().alarms = this.alarms().filter((x) => Number(x.id) !== Number(id));
    this.ringList = this.ringList.filter((r) => Number(r.alarmId) !== Number(id));
    this.save();
    this._emit();
    return { ok: true, message: 'alarm deleted.' };
  }

  snooze(id, minutes = 5) {
    if (this.isOff()) return { ok: false, error: ABL_OFF };
    const a = this.alarm(id);
    const mins = SNOOZE_CHOICES.includes(Number(minutes)) ? Number(minutes) : 5;
    if (!a) return { ok: false, error: 'That alarm no longer exists.' };
    const now = this.clock();
    const at = now + mins * 60000;
    this.ringList = this.ringList.filter((r) => Number(r.alarmId) !== Number(id));
    a.enabled = true;
    a.snoozeUntil = at;
    if (a.kind === 'once') a.nextFireAt = at;
    this.save();
    this._arm(a);
    this._emit();
    return { ok: true, alarm: a, message: `snoozed for ${mins} minutes.` };
  }

  dismiss(id) {
    if (this.isOff()) return { ok: false, error: ABL_OFF };
    const a = this.alarm(id);
    this.ringList = this.ringList.filter((r) => Number(r.alarmId) !== Number(id));
    if (a) {
      a.snoozeUntil = 0;
      if (a.kind === 'once') { a.enabled = false; a.nextFireAt = 0; }
      else if (!a.nextFireAt || a.nextFireAt <= this.clock()) a.nextFireAt = nextFire(a, this.clock());
      this.save();
      this._arm(a);
    }
    this._emit();
    return { ok: true, message: 'dismissed.' };
  }

  completeWake(id, result) {
    const a = this.alarm(id);
    const ok = !!(result && result.ok);
    const text = cleanText(result && (result.text || result.error)) || (ok ? 'the bot finished.' : 'the bot could not finish.');
    const line = ok ? text : 'i could not finish that wake-up: ' + text;
    if (a) {
      a.lastWakeResult = ok ? text : '';
      a.lastWakeError = ok ? '' : line;
      this.save();
      for (const r of this.ringList) {
        if (Number(r.alarmId) !== Number(id)) continue;
        r.wakeStatus = ok ? 'done' : 'failed';
        r.wakeResult = ok ? text : '';
        r.wakeError = ok ? '' : line;
      }
    }
    this._emit();
    return { ok: true, line };
  }

  state() {
    const off = this.isOff();
    const now = this.clock();
    const ch = this._channel();
    const list = off ? [] : this.alarms()
      .filter((a) => (Number(a.channelId) > 0 ? Number(a.channelId) : 1) === ch)
      .slice()
      .sort((a, b) => {
        const an = a.enabled ? (this._dueAt(a) || Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
        const bn = b.enabled ? (this._dueAt(b) || Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
        return an - bn || Number(a.id) - Number(b.id);
      })
      .map((a) => this._uiAlarm(a, now));
    return {
      incognito: off,
      alarms: list,
      ringing: off ? [] : this.ringList.slice(),
      closedLine: CLOSED_LINE,
      zoneName: zoneName(),
      now,
      counts: {
        on: list.filter((a) => a.enabled).length,
        off: list.filter((a) => !a.enabled).length,
      },
    };
  }

  _uiAlarm(a, now) {
    const due = this._dueAt(a);
    const timerActive = a.type === 'timer' && a.enabled && due > now;
    const remainingMs = timerActive ? due - now : 0;
    let nextText = '';
    if (a.enabled && due) {
      if (timerActive) nextText = `${remainingText(remainingMs)} left`;
      else nextText = formatDayTime(due, now);
    }
    return {
      ...a,
      dueAt: due,
      repeatText: repeatText(a),
      timeText: timeText(a),
      whenText: a.type === 'timer' ? `timer for ${timeText(a)}` : `${formatClock(a.hour, a.minute)}${repeatSuffix(a)}`,
      nextText,
      lastRangText: a.lastRangAt ? formatStamp(a.lastRangAt) : '',
      timerActive,
      remainingMs,
      remainingText: timerActive ? remainingText(remainingMs) : '',
      hasWake: !!a.wakePrompt,
      zoneName: zoneName(),
    };
  }

  ringing() { return this.ringList.slice(); }
  uiList() { return this.state().alarms; }
}

module.exports = { AlarmRules, AlarmService, ABL_REFUSAL, ABL_OFF, CLOSED_LINE, SNOOZE_CHOICES };
