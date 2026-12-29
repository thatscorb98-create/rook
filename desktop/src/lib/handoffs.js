'use strict';
// Piece 83: real handoff queue shared rules. A job sent to another machine becomes a
// handoff record with its own id and state. The record travels through the existing sync
// channel (kind "handoffs"). No keys, tokens or passwords ever enter a handoff.

const crypto = require('node:crypto');

const STATES = {
  QUEUED: 'queued',
  TAKEN: 'taken',
  RUNNING: 'running',
  DONE: 'done',
  FAILED: 'failed',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
};
const ALL_STATES = Object.values(STATES);
const LIMIT_MS = 30 * 60 * 1000;
const RETRY_HERE = 'Retry here';
const RETRY_THERE = 'Retry there';
const TERMINAL = new Set([STATES.DONE, STATES.FAILED, STATES.EXPIRED, STATES.CANCELLED]);
const RANK = { queued: 0, taken: 1, running: 2, done: 3, failed: 3, expired: 3, cancelled: 4 };
const SECRET_WORD = /(key|token|secret|password|credential|auth)/i;

function oneLine(v, max = 200) {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + '…';
}

function stamp(at) {
  const d = new Date(Number(at) || 0);
  let h = d.getHours();
  if (h === 0) h = 12; else if (h > 12) h -= 12;
  return h + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (d.getHours() >= 12 ? 'PM' : 'AM');
}

function sanitizeSettings(value, depth = 0) {
  if (value == null) return {};
  if (depth > 5) return {};
  if (Array.isArray(value)) return value.map((v) => sanitizeSettings(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) {
      if (SECRET_WORD.test(String(k))) continue;
      const v = value[k];
      if (v == null) continue;
      if (typeof v === 'function') continue;
      out[k] = sanitizeSettings(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string') {
    const s = value.trim();
    return SECRET_WORD.test(s) && /\b(sk-|ghp_|gho_|AIza|Bearer\s)/i.test(s) ? '' : value.slice(0, 2000);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return String(value).slice(0, 2000);
}

function sanitizeFiles(files) {
  const out = [];
  const seen = new Set();
  for (const f of Array.isArray(files) ? files : []) {
    if (!f || typeof f !== 'object') continue;
    const path = String(f.path || '').trim();
    if (!path) continue;
    // Only a real absolute path from the machine that made the file can be listed.
    if (!/^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(path)) continue;
    const name = String(f.name || path.split(/[\\/]/).pop() || '').trim();
    const key = path + '|' + String(f.machineId || '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: oneLine(name, 160),
      path: path.slice(0, 1000),
      machineId: String(f.machineId || '').trim().slice(0, 80),
      machineName: oneLine(f.machineName || '', 60),
    });
  }
  return out;
}

function normalizeHandoff(raw, opts = {}) {
  const x = raw && typeof raw === 'object' ? raw : {};
  const now = Number(opts.now) || Date.now();
  const queuedAt = Math.max(0, Math.trunc(Number(x.queuedAt) || 0));
  const expiresAt = Math.max(0, Math.trunc(Number(x.expiresAt) || 0)) || (queuedAt ? queuedAt + LIMIT_MS : 0);
  const state = ALL_STATES.includes(String(x.state || '')) ? String(x.state) : STATES.QUEUED;
  const updatedAt = Math.max(0, Math.trunc(Number(x.updatedAt) || 0), queuedAt);
  const files = sanitizeFiles(x.files);
  const settings = sanitizeSettings(x.settings && typeof x.settings === 'object' ? x.settings : {});
  const cancelRequested = !!x.cancelRequested || state === STATES.CANCELLED;
  const result = String(x.result == null ? '' : x.result).slice(0, 8000);
  const h = {
    id: String(x.id || '').trim().slice(0, 120),
    targetMachineId: String(x.targetMachineId || '').trim().slice(0, 80),
    targetMachineName: oneLine(x.targetMachineName || '', 60),
    askerMachineId: String(x.askerMachineId || '').trim().slice(0, 80),
    askerMachineName: oneLine(x.askerMachineName || '', 60),
    botId: Number(x.botId) || 1,
    botName: oneLine(x.botName || 'Rook', 80),
    prompt: String(x.prompt == null ? '' : x.prompt).slice(0, 12000),
    settings,
    queuedAt,
    state,
    takenBy: String(x.takenBy || '').trim().slice(0, 80),
    takenAt: Math.max(0, Math.trunc(Number(x.takenAt) || 0)),
    startedAt: Math.max(0, Math.trunc(Number(x.startedAt) || 0)),
    progress: oneLine(x.progress || '', 240),
    progressAt: Math.max(0, Math.trunc(Number(x.progressAt) || 0)),
    result,
    files,
    cancelRequested,
    cancelledBy: String(x.cancelledBy || '').trim().slice(0, 80),
    cancelledAt: Math.max(0, Math.trunc(Number(x.cancelledAt) || 0)),
    missingKey: !!x.missingKey,
    updatedAt,
    expiresAt,
    finishedAt: Math.max(0, Math.trunc(Number(x.finishedAt) || 0)),
    sourceRunId: Number(x.sourceRunId) || 0,
  };
  if (h.state === STATES.CANCELLED) {
    h.cancelRequested = true;
    if (!h.result) h.result = 'Cancelled.';
    if (!h.finishedAt) h.finishedAt = h.cancelledAt || h.updatedAt || now;
  }
  return h;
}

function newHandoff({
  targetMachineId, targetMachineName, askerMachineId, askerMachineName,
  botId = 1, botName = 'Rook', prompt = '', settings = {}, queuedAt = Date.now(),
  sourceRunId = 0, id = '',
} = {}) {
  const at = Number(queuedAt) || Date.now();
  const ownId = String(askerMachineId || 'desktop').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30) || 'desktop';
  const hid = String(id || '').trim() || ('h-' + ownId + '-' + at + '-' + crypto.randomBytes(3).toString('hex'));
  return normalizeHandoff({
    id: hid,
    targetMachineId, targetMachineName, askerMachineId, askerMachineName,
    botId, botName, prompt, settings, queuedAt: at, state: STATES.QUEUED,
    expiresAt: at + LIMIT_MS, updatedAt: at, sourceRunId,
  }, { now: at });
}

function isTerminal(h) { return !!h && TERMINAL.has(h.state); }
function isActive(h) { return !!h && (h.state === STATES.QUEUED || h.state === STATES.TAKEN || h.state === STATES.RUNNING); }

/** One device only: only queued items addressed to this exact machine, before expiry, not cancelled. */
function canTake(h, machineId, now = Date.now()) {
  const x = normalizeHandoff(h, { now });
  if (!x.id || !machineId) return false;
  if (x.state !== STATES.QUEUED) return false;
  if (x.targetMachineId !== String(machineId)) return false;
  if (x.cancelRequested) return false;
  if (x.expiresAt > 0 && now >= x.expiresAt) return false;
  return true;
}

function claim(h, machineId, now = Date.now()) {
  const x = normalizeHandoff(h, { now });
  if (!canTake(x, machineId, now)) {
    const reason = x.cancelRequested || x.state === STATES.CANCELLED ? 'This handoff was cancelled.'
      : (x.state !== STATES.QUEUED ? 'Another device already took this handoff.' : 'This handoff is not for this machine.');
    return { ok: false, error: reason };
  }
  return {
    ok: true,
    handoff: normalizeHandoff({
      ...x, state: STATES.TAKEN, takenBy: String(machineId), takenAt: now, updatedAt: Math.max(now, x.updatedAt),
    }, { now }),
  };
}

function expireIfNeeded(h, now = Date.now()) {
  const x = normalizeHandoff(h, { now });
  if (x.state !== STATES.QUEUED || x.cancelRequested) return x;
  if (x.expiresAt > 0 && now >= x.expiresAt) {
    return normalizeHandoff({
      ...x, state: STATES.EXPIRED, updatedAt: Math.max(now, x.updatedAt),
      result: (x.targetMachineName || 'The other machine') + ' did not take this job in 30 minutes. Retry here or Retry there.',
    }, { now });
  }
  return x;
}

function cancel(h, byMachineId, now = Date.now()) {
  const x = normalizeHandoff(h, { now });
  if (x.state === STATES.CANCELLED || x.cancelRequested) return x;
  return normalizeHandoff({
    ...x, state: STATES.CANCELLED, cancelRequested: true, cancelledBy: String(byMachineId || ''),
    cancelledAt: now, finishedAt: now, result: 'Cancelled.', updatedAt: Math.max(now, x.updatedAt),
  }, { now });
}

function runnerStart(h, now = Date.now()) {
  const x = normalizeHandoff(h, { now });
  if (x.state === STATES.CANCELLED || x.cancelRequested) return x;
  if (x.state !== STATES.TAKEN && x.state !== STATES.RUNNING) return x;
  return normalizeHandoff({ ...x, state: STATES.RUNNING, startedAt: x.startedAt || now, updatedAt: Math.max(now, x.updatedAt) }, { now });
}

function runnerProgress(h, note, now = Date.now()) {
  const x = normalizeHandoff(h, { now });
  if (x.state === STATES.CANCELLED || x.cancelRequested) return x;
  if (x.state !== STATES.TAKEN && x.state !== STATES.RUNNING) return x;
  return normalizeHandoff({
    ...x, state: STATES.RUNNING, startedAt: x.startedAt || now,
    progress: oneLine(note || 'running on ' + (x.targetMachineName || 'the machine'), 240),
    progressAt: now, updatedAt: Math.max(now, x.updatedAt + 1),
  }, { now });
}

function runnerDone(h, result, files = [], now = Date.now()) {
  const x = normalizeHandoff(h, { now });
  if (x.state === STATES.CANCELLED || x.cancelRequested) return x;
  if (isTerminal(x)) return x;
  return normalizeHandoff({
    ...x, state: STATES.DONE, result: String(result || '').slice(0, 8000),
    files: sanitizeFiles(files && files.length ? files : x.files), missingKey: false,
    finishedAt: now, updatedAt: Math.max(now, x.updatedAt),
  }, { now });
}

function runnerFailed(h, error, { missingKey = false, now = Date.now() } = {}) {
  const x = normalizeHandoff(h, { now });
  if (x.state === STATES.CANCELLED || x.cancelRequested) return x;
  if (isTerminal(x)) return x;
  const line = missingKey
    ? (x.targetMachineName || 'The other machine') + ' does not have the key this job needs. You can run it here instead.'
    : String(error || 'The job failed on ' + (x.targetMachineName || 'the other machine') + '.');
  return normalizeHandoff({
    ...x, state: STATES.FAILED, result: line, missingKey: !!missingKey,
    finishedAt: now, updatedAt: Math.max(now, x.updatedAt),
  }, { now });
}

function stateRank(h) { return RANK[h.state] == null ? 0 : RANK[h.state]; }

/** Sticky cancel; otherwise terminal wins over active; otherwise newest updatedAt wins. */
function mergeNewest(localRaw, remoteRaw, now = Date.now()) {
  const a = normalizeHandoff(localRaw, { now });
  const b = normalizeHandoff(remoteRaw, { now });
  if (!a.id) return b;
  if (!b.id) return a;
  const cancelled = a.state === STATES.CANCELLED || a.cancelRequested || b.state === STATES.CANCELLED || b.cancelRequested;
  if (cancelled) {
    const newer = b.updatedAt >= a.updatedAt ? b : a;
    const cBy = a.cancelledBy || b.cancelledBy;
    const times = [a.cancelledAt, b.cancelledAt].filter((n) => n > 0);
    const cAt = times.length ? Math.min(...times) : Math.max(a.updatedAt, b.updatedAt);
    return normalizeHandoff({
      ...newer, state: STATES.CANCELLED, cancelRequested: true, cancelledBy: cBy, cancelledAt: cAt,
      finishedAt: (newer.finishedAt || cAt), result: 'Cancelled.', updatedAt: Math.max(a.updatedAt, b.updatedAt, cAt),
    }, { now });
  }
  const aTerm = isTerminal(a);
  const bTerm = isTerminal(b);
  let chosen;
  if (aTerm && !bTerm) chosen = a;
  else if (bTerm && !aTerm) chosen = b;
  else if (a.updatedAt !== b.updatedAt) chosen = a.updatedAt > b.updatedAt ? a : b;
  else chosen = stateRank(a) >= stateRank(b) ? a : b;
  const files = chosen.files.length ? chosen.files : (a.files.length ? a.files : b.files);
  return normalizeHandoff({
    ...chosen,
    // Keep runner-owned files when the newest progress record did not repeat them.
    files,
    updatedAt: Math.max(a.updatedAt, b.updatedAt, chosen.updatedAt),
  }, { now });
}

/** Sync record-level merge for the handoffs kind. Id is stable across devices. */
function mergeRecords(localRecords, remoteRecords) {
  const byId = new Map();
  for (const r of Array.isArray(localRecords) ? localRecords : []) {
    if (r && r.id) byId.set(r.id, r);
  }
  for (const r of Array.isArray(remoteRecords) ? remoteRecords : []) {
    if (!r || !r.id) continue;
    const cur = byId.get(r.id);
    if (!cur) { byId.set(r.id, r); continue; }
    if (r.deleted || cur.deleted) {
      byId.set(r.id, (r.updatedAt || 0) >= (cur.updatedAt || 0) ? r : cur);
      continue;
    }
    const data = mergeNewest(cur.data, r.data);
    const updatedAt = Math.max(Number(cur.updatedAt) || 0, Number(r.updatedAt) || 0, Number(data.updatedAt) || 0);
    byId.set(r.id, { id: r.id, updatedAt, deleted: false, data });
  }
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function stampLine(h) {
  const x = normalizeHandoff(h);
  if (x.state === STATES.QUEUED) return 'Waiting for ' + (x.targetMachineName || 'the other machine') + ' · queued at ' + stamp(x.queuedAt);
  if (x.state === STATES.TAKEN) return 'Taken by ' + (x.targetMachineName || 'the other machine') + '.';
  if (x.state === STATES.RUNNING) return x.progress || ('Running on ' + (x.targetMachineName || 'the other machine') + '.');
  if (x.state === STATES.DONE) return x.result || 'Done.';
  if (x.state === STATES.FAILED) return x.result || 'Failed.';
  if (x.state === STATES.EXPIRED) return x.result || ((x.targetMachineName || 'The other machine') + ' did not take this job in 30 minutes. Retry here or Retry there.');
  return x.result || 'Cancelled.';
}

function runnerLabel(h) {
  const x = normalizeHandoff(h);
  if (x.state === STATES.QUEUED) return 'Waiting for ' + (x.targetMachineName || 'the other machine');
  if (x.state === STATES.TAKEN) return 'Taken by ' + (x.targetMachineName || 'the other machine');
  if (x.state === STATES.RUNNING) return 'Running on ' + (x.targetMachineName || 'the other machine');
  return 'On ' + (x.targetMachineName || 'the other machine');
}

function runStatusFor(h) {
  const state = String(h && h.state || '').trim();
  if (state === STATES.QUEUED) return 'queued';
  if (state === STATES.TAKEN || state === STATES.RUNNING) return 'running';
  if (state === STATES.DONE) return 'done';
  if (state === STATES.FAILED) return 'failed';
  if (state === STATES.CANCELLED) return 'failed';
  return 'interrupted';
}

function selectFileList(files) { return sanitizeFiles(files); }

function retryOptions(h, targetReachable) {
  const x = normalizeHandoff(h);
  const expired = x.state === STATES.EXPIRED;
  const missing = x.state === STATES.FAILED && x.missingKey;
  const can = expired || missing;
  return {
    offered: can,
    here: can ? RETRY_HERE : '',
    there: expired ? RETRY_THERE : '',
    thereEnabled: !!(expired && targetReachable),
    note: can ? (missing ? 'Run it here instead.' : (targetReachable ? (x.targetMachineName || 'The other machine') + ' is reachable now.' : (x.targetMachineName || 'That machine') + ' is not reachable now.')) : '',
  };
}

function settingsLine(h) {
  const s = normalizeHandoff(h).settings || {};
  return Object.keys(s).map((k) => k + '=' + oneLine(typeof s[k] === 'object' ? JSON.stringify(s[k]) : s[k], 80)).join(' · ');
}

module.exports = {
  STATES, ALL_STATES, LIMIT_MS, RETRY_HERE, RETRY_THERE,
  oneLine, stamp, sanitizeSettings, sanitizeFiles, normalizeHandoff, newHandoff,
  isTerminal, isActive, canTake, claim, expireIfNeeded, cancel,
  runnerStart, runnerProgress, runnerDone, runnerFailed,
  mergeNewest, mergeRecords, stampLine, runnerLabel, runStatusFor, retryOptions, settingsLine,
};
