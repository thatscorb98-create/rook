'use strict';
// Piece 62: durable run queue for desktop. Same wording and states as the phone.
// Stored in memory.json (schema 5) and written atomically by MemoryFile.save().
// Piece 82 (schema 17): each run carries its machine.
// Piece 83 (schema 18): a run can link to a real handoff (handoffId).

const Machines = require('./machines');

const STATUS = {
  QUEUED: 'queued',
  RUNNING: 'running',
  DONE: 'done',
  NEEDS_YOU: 'needs_you',
  FAILED: 'failed',
  INTERRUPTED: 'interrupted',
};

const RULES = {
  RUNNING_LINE: 'running in the background',
  PHONE_STOPPED: 'that run stopped when the app closed, tap to run it again',
  DESKTOP_STOPPED: 'that run stopped when Rook closed, tap to run it again',
  PHONE_KEPT_GOING: "I kept going while your phone slept. Here's where I got to:",
  DESKTOP_KEPT_GOING: "I kept going while Rook stayed in the tray. Here's where I got to:",
  RETRY_LABEL: 'Run it again',
};

function stoppedLine(desktop = true) {
  return desktop ? RULES.DESKTOP_STOPPED : RULES.PHONE_STOPPED;
}

function keptGoingLine(desktop = true) {
  return desktop ? RULES.DESKTOP_KEPT_GOING : RULES.PHONE_KEPT_GOING;
}

function statusForResult(text) {
  const t = String(text || '').trim();
  const low = t.toLowerCase();
  if (low.startsWith('error:') || low.startsWith('run failed') || low.startsWith('failed:')) return STATUS.FAILED;
  if (/\bneeds? you\b/.test(low) || /\bneeds? your approval\b/.test(low) || low.includes('waiting on you') || low.includes('waiting for your approval')) return STATUS.NEEDS_YOU;
  return STATUS.DONE;
}

function statusLabel(status) {
  if (status === STATUS.QUEUED || status === STATUS.RUNNING) return RULES.RUNNING_LINE;
  if (status === STATUS.DONE) return 'done';
  if (status === STATUS.NEEDS_YOU) return 'needs you';
  if (status === STATUS.FAILED) return 'failed';
  if (status === STATUS.INTERRUPTED) return 'interrupted';
  return String(status || '');
}

function oneLine(text, max = 160) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  let end = max;
  for (let i = cut.length - 1; i >= Math.floor(max / 2); i--) {
    if ('.!? '.includes(cut[i])) { end = i; break; }
  }
  return cut.slice(0, end).trimEnd().replace(/[.,;:]+$/, '') + '…';
}

function rowLine(run, desktop = true) {
  const r = run || {};
  const st = String(r.status || '');
  if (st === STATUS.QUEUED || st === STATUS.RUNNING) return RULES.RUNNING_LINE;
  if (st === STATUS.INTERRUPTED) return String(r.result || '').trim() || stoppedLine(desktop);
  if (st === STATUS.DONE) return 'done: ' + oneLine(r.result, 120);
  if (st === STATUS.NEEDS_YOU) return 'needs you: ' + oneLine(r.result, 120);
  if (st === STATUS.FAILED) return 'failed: ' + oneLine(r.result, 120);
  return st;
}

function chatCardText(run, desktop = true) {
  const r = run || {};
  if (r.status === STATUS.INTERRUPTED) return String(r.result || '').trim() || stoppedLine(desktop);
  const raw = String(r.result || '').trim() || 'that run finished without an answer.';
  return r.away ? keptGoingLine(desktop) + '\n\n' + raw : raw;
}

function normalizeRun(r, defaults = {}) {
  const x = r && typeof r === 'object' ? r : {};
  const machineId = String(x.machineId || defaults.machineId || Machines.LOCAL_MACHINE_ID).trim();
  const machineName = String(x.machineName || defaults.machineName || (machineId === (defaults.machineId || Machines.LOCAL_MACHINE_ID) ? Machines.LOCAL_DEFAULT_NAME : '')).trim();
  return {
    id: Number(x.id) || 0,
    botId: Number(x.botId) || 1,
    botName: String(x.botName || 'Rook'),
    prompt: String(x.prompt || ''),
    startedAt: Number(x.startedAt) || 0,
    step: Number(x.step) || 0,
    lastNote: String(x.lastNote || ''),
    status: String(x.status || STATUS.QUEUED),
    result: String(x.result || ''),
    finishedAt: Number(x.finishedAt) || 0,
    away: !!x.away,
    retried: !!x.retried,
    source: String(x.source || 'chat'),
    kind: x.kind === 'video' ? 'video' : 'run',
    video: (x.video && typeof x.video === 'object') ? { ...x.video } : null,
    actionLog: Array.isArray(x.actionLog) ? x.actionLog.slice(-200).map((a) => ({ at: Number(a && a.at) || 0, action: String((a && a.action) || ''), ok: !!(a && a.ok), line: String((a && a.line) || '').slice(0, 300), label: String((a && a.label) || '').slice(0, 80) })) : [],
    machineId,
    machineName,
    machineChoice: String(x.machineChoice || 'this'),
    machineReason: String(x.machineReason || ''),
    machineLost: !!x.machineLost,
    handoffId: String(x.handoffId || '').trim(),
    updatedAt: Number(x.updatedAt) || Number(x.startedAt) || 0,
  };
}

class RunQueue {
  constructor(store, { clock = () => Date.now(), desktop = true } = {}) {
    this.store = store;
    this.clock = clock;
    this.desktop = desktop;
  }

  db() { return this.store.load(); }

  rows() {
    const db = this.db();
    if (!Array.isArray(db.runQueue)) db.runQueue = [];
    return db.runQueue.map(normalizeRun);
  }

  recent(limit = 50) {
    return this.rows().sort((a, b) => a.startedAt - b.startedAt || a.id - b.id).slice(-limit);
  }

  row(id) {
    const found = this.db().runQueue.find((r) => Number(r.id) === Number(id));
    return found ? normalizeRun(found) : null;
  }

  active() {
    return this.rows().filter((r) => r.status === STATUS.QUEUED || r.status === STATUS.RUNNING);
  }

  findActive(botId, prompt) {
    const clean = String(prompt || '').trim();
    return this.rows().find((r) => (r.status === STATUS.QUEUED || r.status === STATUS.RUNNING) && Number(r.botId) === Number(botId || 1) && r.prompt.trim() === clean) || null;
  }

  add({ botId = 1, botName = 'Rook', prompt, source = 'chat', startedAt = this.clock(), kind = 'run', status = STATUS.QUEUED, video = null, result = '', lastNote = '', machineId = '', machineName = '', machineChoice = 'auto', machineReason = '', machineLost = false, handoffId = '' } = {}) {
    const db = this.db();
    if (!Array.isArray(db.runQueue)) db.runQueue = [];
    const id = this.store.nextId(db.runQueue, 'runs');
    const localId = String(db.localMachineId || Machines.LOCAL_MACHINE_ID);
    const local = (Array.isArray(db.machines) ? db.machines : []).find((m) => m && m.id === localId);
    const row = normalizeRun({
      id, botId, botName, prompt, source, startedAt, status, kind, video, result, lastNote,
      machineId: machineId || localId,
      machineName: machineName || (local && local.name) || Machines.LOCAL_DEFAULT_NAME,
      machineChoice, machineReason, machineLost, handoffId: String(handoffId || '').trim(), updatedAt: startedAt,
    }, { machineId: localId, machineName: (local && local.name) || Machines.LOCAL_DEFAULT_NAME });
    db.runQueue.push(row);
    this.store.save();
    return row;
  }

  update(id, patch) {
    const db = this.db();
    const i = db.runQueue.findIndex((r) => Number(r.id) === Number(id));
    if (i < 0) return null;
    db.runQueue[i] = normalizeRun({ ...db.runQueue[i], ...patch, updatedAt: Number(patch && patch.updatedAt) || this.clock() });
    this.store.save();
    return normalizeRun(db.runQueue[i]);
  }

  start(id, note = '') {
    return this.update(id, { status: STATUS.RUNNING, step: Math.max(1, Number((this.row(id) || {}).step) || 0), lastNote: String(note || RULES.RUNNING_LINE) });
  }

  progress(id, step, lastNote) {
    const row = this.row(id);
    if (!row || (row.status !== STATUS.QUEUED && row.status !== STATUS.RUNNING)) return row;
    return this.update(id, { status: STATUS.RUNNING, step: Math.max(1, Number(step) || 1), lastNote: oneLine(lastNote || RULES.RUNNING_LINE, 160) });
  }

  finish(id, status, result, { away = false, finishedAt = this.clock(), actionLog = null } = {}) {
    const patch = { status, result: String(result || ''), finishedAt, away: !!away };
    if (Array.isArray(actionLog)) patch.actionLog = actionLog;
    return this.update(id, patch);
  }

  interruptStale(now = this.clock()) {
    const changed = [];
    for (const r of this.rows()) {
      if (r.kind === 'video') continue; // video jobs resume polling after a restart
      if (r.handoffId) continue; // piece 83: handoff rows are driven by the real handoff state
      if (r.status !== STATUS.QUEUED && r.status !== STATUS.RUNNING) continue;
      const row = this.finish(r.id, STATUS.INTERRUPTED, stoppedLine(this.desktop), { away: true, finishedAt: now });
      changed.push(row);
    }
    return changed;
  }

  recoverOnStart(now = this.clock()) {
    if (this.desktop) {
      for (const r of this.rows()) {
        if (r.status === STATUS.INTERRUPTED) this.update(r.id, { retried: false });
      }
    }
    return this.interruptStale(now);
  }

  retry(id) {
    const row = this.row(id);
    if (!row) return null;
    this.update(id, { retried: true });
    return row;
  }

  /** Piece 82: stop a run whose chosen machine went away. Never starts another copy. */
  markMachineLost(id, machineName, now = this.clock()) {
    const row = this.row(id);
    if (!row || row.handoffId) return null;
    if (row.status !== STATUS.QUEUED && row.status !== STATUS.RUNNING) return null;
    const lost = Machines.markLost(row, machineName || row.machineName, now);
    return this.update(id, {
      status: STATUS.INTERRUPTED, result: lost.result, machineLost: true,
      machineName: lost.machineName, finishedAt: now, away: true, updatedAt: now,
    });
  }

  /** Piece 82: retry a lost job here or there, on one reachable machine only. */
  retryOn(id, machine, where = 'here', now = this.clock()) {
    const row = this.row(id);
    if (!row) return { ok: false, error: 'That job is gone.' };
    const next = Machines.retryOn(row, machine, now, where);
    if (!next.ok) return next;
    const saved = this.update(id, next.run);
    return { ok: true, run: saved };
  }
}

module.exports = { STATUS, RULES, stoppedLine, keptGoingLine, statusForResult, statusLabel, oneLine, rowLine, chatCardText, normalizeRun, RunQueue };
