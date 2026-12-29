'use strict';
// Piece 82: pick the machine that runs the job.
// Pure machine rules shared by the desktop app, sync and tests.
// A machine appears only after a real heartbeat. No machine or name is invented.
// Passwords and keys never enter machine records; they stay on the machine they were entered on.

const STALE_MS = 120000;
const APP_VERSION = '0.63.0';
const LOCAL_DEFAULT_NAME = 'This laptop';
const PLATFORM = 'desktop';
const LOCAL_MACHINE_ID = 'desktop-local';

const LINES = {
  REACHABLE: 'Reachable now',
  NOT_REACHABLE: 'Not reachable',
  CAN_LONG: 'Can run a long job now',
  CANNOT_LONG: 'Cannot run a long job right now',
  NO_MACHINE: 'No machine is reachable now.',
  ABLITERATED: 'Machines are off in Abliterated mode. Nothing is heartbeat or saved.',
  REMOVE_NOTE: 'Removing a machine removes only its entry here. Files and data on that machine stay where they are.',
  RETRY_HERE: 'Retry here',
  RETRY_THERE: 'Retry there',
};

function oneLine(v, max = 200) {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + '…';
}

function trimName(v) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 60);
}

function keyOf(v) { return String(v == null ? '' : v).trim().toLowerCase(); }

function platformLabel(platform) {
  const p = keyOf(platform);
  if (p === 'desktop') return 'Windows laptop';
  if (p === 'phone') return 'Phone';
  if (p === 'tablet') return 'Tablet';
  return p ? p.charAt(0).toUpperCase() + p.slice(1) : 'Unknown';
}

function normalizeMachine(raw, fallback = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const now = Number(fallback.now) || Date.now();
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const deleted = !!raw.deleted;
  const platform = keyOf(raw.platform) || keyOf(fallback.platform) || PLATFORM;
  const name = trimName(raw.name) || trimName(fallback.name) || (id === fallback.localId ? LOCAL_DEFAULT_NAME : '');
  // Never invent a peer name: a machine with no real name and not this device is invalid.
  if (!name && id !== fallback.localId) return null;
  const lastSeen = Math.max(0, Math.trunc(Number(raw.lastSeen) || 0));
  const updatedAt = Math.max(Number(raw.updatedAt) || 0, Number(raw.nameUpdatedAt) || 0, lastSeen, 0);
  const nameUpdatedAt = Math.max(0, Math.trunc(Number(raw.nameUpdatedAt) || 0));
  return {
    id,
    name: name || LOCAL_DEFAULT_NAME,
    platform,
    appVersion: String(raw.appVersion == null ? '' : raw.appVersion).trim().slice(0, 40),
    lastSeen,
    canLong: !!raw.canLong,
    updatedAt: updatedAt || (fallback.now || now),
    deleted,
    nameUpdatedAt,
  };
}

function clockText(at) {
  const d = new Date(Number(at) || 0);
  let h = d.getHours();
  if (h === 0) h = 12; else if (h > 12) h -= 12;
  return h + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (d.getHours() >= 12 ? 'PM' : 'AM');
}

function lastSeenText(at, now = Date.now()) {
  if (!at || at <= 0) return 'never';
  const diff = Math.max(0, Number(now) - Number(at));
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return Math.max(1, Math.round(diff / 60000)) + ' min ago';
  if (diff < 86400000) return Math.max(1, Math.round(diff / 3600000)) + ' hr ago';
  return clockText(at);
}

function isOffered(machine, now = Date.now()) {
  if (!machine || machine.deleted) return false;
  const last = Number(machine.lastSeen) || 0;
  if (last <= 0) return false;
  const diff = Number(now) - last;
  return diff >= 0 && diff <= STALE_MS;
}

function reachable(machine, now = Date.now()) {
  return isOffered(machine, now);
}

function statusText(machine, now = Date.now()) {
  if (!machine || machine.deleted) return LINES.NOT_REACHABLE;
  if (isOffered(machine, now)) return LINES.REACHABLE + ' · last seen ' + clockText(machine.lastSeen);
  return LINES.NOT_REACHABLE + ' · last seen ' + lastSeenText(machine.lastSeen, now);
}

function longText(machine, now = Date.now()) {
  if (isOffered(machine, now) && machine && machine.canLong) return LINES.CAN_LONG;
  return LINES.CANNOT_LONG;
}

function rowLine(machine, now = Date.now()) {
  const m = normalizeMachine(machine, { now });
  if (!m) return '';
  const version = m.appVersion ? ' · app ' + m.appVersion : '';
  return m.name + ' · ' + platformLabel(m.platform) + version + ' · ' + statusText(m, now) + ' · ' + longText(m, now);
}

function listRows(machines, currentId, now = Date.now()) {
  return (Array.isArray(machines) ? machines : [])
    .map((m) => normalizeMachine(m, { now, localId: currentId }))
    .filter((m) => m && !m.deleted && m.lastSeen > 0)
    .map((m) => ({
      ...m,
      current: currentId ? m.id === currentId : false,
      reachable: isOffered(m, now),
      offered: isOffered(m, now),
      statusLine: statusText(m, now),
      longLine: longText(m, now),
      rowLine: rowLine(m, now),
    }))
    .sort((a, b) => (a.current ? -1 : 0) - (b.current ? -1 : 0) || b.lastSeen - a.lastSeen || a.name.localeCompare(b.name));
}

/** Real heartbeat: updates lastSeen, version, platform and long capability. Never overwrites a user-set name. */
function heartbeat(machine, now = Date.now(), opts = {}) {
  const base = normalizeMachine(machine, { now, localId: opts.localId, name: opts.name, platform: opts.platform });
  const at = Number(now) || Date.now();
  const out = {
    id: opts.id || (base && base.id) || '',
    name: base && base.name ? base.name : (trimName(opts.name) || (opts.localId ? LOCAL_DEFAULT_NAME : '')),
    platform: keyOf(opts.platform) || (base && base.platform) || PLATFORM,
    appVersion: String(opts.appVersion != null ? opts.appVersion : (base && base.appVersion) || APP_VERSION).trim().slice(0, 40),
    lastSeen: at,
    canLong: opts.canLong != null ? !!opts.canLong : (base ? !!base.canLong : PLATFORM === 'desktop'),
    updatedAt: at,
    deleted: false,
    nameUpdatedAt: base ? base.nameUpdatedAt : 0,
  };
  if (!out.id) return null;
  if (out.nameUpdatedAt > 0 && base && base.name) out.name = base.name;
  if (!out.name && opts.localId && out.id === opts.localId) out.name = LOCAL_DEFAULT_NAME;
  if (!out.name) return null;
  return normalizeMachine(out, { now: at, localId: opts.localId });
}

function renameMachine(machine, name, now = Date.now()) {
  const m = normalizeMachine(machine, { now });
  const clean = trimName(name);
  if (!m || !clean) return m;
  return normalizeMachine({ ...m, name: clean, nameUpdatedAt: now, updatedAt: Math.max(m.updatedAt, now) }, { now });
}

/** Keeps a tombstone so a removed machine never comes back from a later heartbeat or sync. */
function removeMachine(machine, now = Date.now()) {
  const m = normalizeMachine(machine, { now });
  if (!m) return null;
  return normalizeMachine({ ...m, deleted: true, updatedAt: Math.max(m.updatedAt, now) }, { now });
}

/** Newest-wins merge. Tombstones win permanently; a custom name is preserved. */
function mergeNewest(local, remote, now = Date.now()) {
  const l = normalizeMachine(local, { now });
  const r = normalizeMachine(remote, { now });
  if (!l) return r;
  if (!r) return l;
  if (l.deleted || r.deleted) {
    if (l.deleted && r.deleted) return l.updatedAt >= r.updatedAt ? l : r;
    return l.deleted ? l : r;
  }
  let win = r.updatedAt >= l.updatedAt ? r : l;
  const ln = Number(l.nameUpdatedAt) || 0;
  const rn = Number(r.nameUpdatedAt) || 0;
  if (ln > 0 || rn > 0) {
    const named = rn >= ln ? r : l;
    if ((Number(named.nameUpdatedAt) || 0) > 0) {
      win = { ...win, name: named.name, nameUpdatedAt: named.nameUpdatedAt };
    }
  }
  return win;
}

function mergeList(list, incoming, now = Date.now(), currentId = '') {
  const map = new Map();
  for (const raw of (Array.isArray(list) ? list : [])) {
    const m = normalizeMachine(raw, { now, localId: currentId });
    if (m) map.set(m.id, m);
  }
  for (const raw of (Array.isArray(incoming) ? incoming : [])) {
    const m = normalizeMachine(raw, { now, localId: currentId });
    if (!m) continue;
    const cur = map.get(m.id);
    map.set(m.id, cur ? mergeNewest(cur, m, now) : m);
  }
  return [...map.values()];
}

function parseChoice(prompt, machines = []) {
  const text = ' ' + String(prompt == null ? '' : prompt).toLowerCase().replace(/\s+/g, ' ') + ' ';
  const list = (Array.isArray(machines) ? machines : [])
    .map((m) => normalizeMachine(m))
    .filter((m) => m && !m.deleted);
  // A concrete machine name wins when it is said in the request.
  const byName = list
    .filter((m) => m.name && text.includes(' ' + m.name.toLowerCase() + ' '))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (byName) return byName.id;
  if (/\bon (this phone|this device|my phone|my laptop|this laptop|the laptop|the phone|this computer|my computer|the computer)\b/.test(text) ||
      /\b(this phone|this device|this laptop|this computer)\b/.test(text)) return 'this';
  if (/\bauto\b/.test(text)) return 'auto';
  return 'auto';
}

function classify(prompt, { needsLocalFiles = false, longRun = false } = {}) {
  const text = String(prompt == null ? '' : prompt).toLowerCase();
  const local = !!needsLocalFiles ||
    /\b(local files?|files? on (my|the) laptop|files? in (my|the) (documents|downloads|folder)|desktop files?|folder on (my|the) laptop|documents folder|downloads folder)\b/.test(text) ||
    /\b(read|open|edit|sort|organize|find|search|back up|backup|zip|copy|move)\b.{0,30}\b(files?|folder|documents|downloads|photos?|spreadsheet|pdf)\b/.test(text);
  const long = !!longRun ||
    /\b(long job|long run|long task|download|crawl|batch|process|research|analy[sz]e dataset|backup|compile|render|transcribe|large file)\b/.test(text);
  return { needsLocalFiles: local, longRun: long, quick: !local && !long };
}

function pick(prompt, machines, currentId, now = Date.now(), choice = 'auto', opts = {}) {
  const list = (Array.isArray(machines) ? machines : [])
    .map((m) => normalizeMachine(m, { now, localId: currentId }))
    .filter((m) => m && !m.deleted);
  const current = list.find((m) => m.id === currentId) || null;
  const offers = list.filter((m) => isOffered(m, now));
  const flags = classify(prompt, opts);
  const explicitRaw = String(choice == null ? 'auto' : choice).trim();
  const explicit = explicitRaw && explicitRaw !== 'auto' ? explicitRaw : 'auto';

  if (!offers.length) return { ok: false, error: LINES.NO_MACHINE };

  if (explicit !== 'auto') {
    let target = null;
    if (explicit === 'this') target = current;
    else target = list.find((m) => m.id === explicit) || list.find((m) => keyOf(m.name) === keyOf(explicit));
    if (!target) return { ok: false, error: 'That machine is not in the machine list.' };
    if (!isOffered(target, now)) return { ok: false, error: target.name + ' is not reachable now.', machineId: target.id, name: target.name };
    return { ok: true, machineId: target.id, name: target.name, reason: 'You picked ' + target.name + '.', machine: target, choice: explicit === 'this' ? 'this' : target.id, flags };
  }

  if (flags.needsLocalFiles || flags.longRun) {
    const laptops = offers.filter((m) => m.platform === 'desktop' && m.canLong);
    const anyDesktop = offers.filter((m) => m.platform === 'desktop');
    const target = laptops[0] || anyDesktop[0];
    if (target) {
      const reason = flags.needsLocalFiles
        ? target.name + ' was picked because this job needs local files.'
        : target.name + ' was picked because this job may take a long time.';
      return { ok: true, machineId: target.id, name: target.name, reason, machine: target, choice: 'auto', flags };
    }
    const fallback = current && isOffered(current, now) ? current : offers[0];
    const why = flags.needsLocalFiles
      ? 'no laptop with local files is reachable now'
      : 'no laptop that can run a long job is reachable now';
    return { ok: true, machineId: fallback.id, name: fallback.name, reason: fallback.name + ' was picked because ' + why + '.', machine: fallback, choice: 'auto', flags };
  }

  const quick = current && isOffered(current, now) ? current : offers[0];
  const reason = quick.id === currentId
    ? quick.name + ' was picked because this job is quick.'
    : quick.name + ' was picked because ' + (current ? current.name : 'this device') + ' is not reachable now.';
  return { ok: true, machineId: quick.id, name: quick.name, reason, machine: quick, choice: 'auto', flags };
}

function lostLine(name) {
  const n = trimName(name) || 'The machine';
  return n + ' went away during this job. Nothing is running on either machine now.';
}

/** Stops the job in place. The run keeps its machine record and never continues in the background. */
function markLost(run, machineName, now = Date.now()) {
  const r = run && typeof run === 'object' ? run : {};
  const name = trimName(machineName) || r.machineName || 'The machine';
  return {
    ...r,
    status: 'interrupted',
    result: lostLine(name),
    machineLost: true,
    machineId: r.machineId || '',
    machineName: name,
    finishedAt: Number(now) || Date.now(),
    away: true,
  };
}

function retryOptions(run, machines, currentId, now = Date.now()) {
  const r = run && typeof run === 'object' ? run : {};
  const list = (Array.isArray(machines) ? machines : [])
    .map((m) => normalizeMachine(m, { now, localId: currentId }))
    .filter((m) => m && !m.deleted);
  const here = list.find((m) => m.id === currentId) || null;
  const there = list.find((m) => m.id === r.machineId) || null;
  const hereOk = !!here && isOffered(here, now);
  const thereOk = !!there && isOffered(there, now);
  return {
    here: { ok: hereOk, label: LINES.RETRY_HERE, machineId: here ? here.id : '', name: here ? here.name : '', reason: hereOk ? '' : (here ? here.name + ' is not reachable now.' : LINES.NO_MACHINE) },
    there: { ok: thereOk, label: LINES.RETRY_THERE, machineId: there ? there.id : '', name: there ? there.name : '', reason: thereOk ? '' : (there ? there.name + ' is not reachable now.' : 'The machine that had this job is gone.') },
  };
}

/** Reassigns a lost/stopped job to exactly one reachable machine. */
function retryOn(run, machine, now = Date.now(), where = 'here') {
  const r = run && typeof run === 'object' ? run : {};
  const m = normalizeMachine(machine, { now });
  if (!m || m.deleted || !isOffered(m, now)) return { ok: false, error: (m && m.name ? m.name : 'That machine') + ' is not reachable now.' };
  return {
    ok: true,
    run: {
      ...r,
      status: 'queued',
      result: '',
      finishedAt: 0,
      step: 0,
      lastNote: 'running in the background',
      retried: false,
      away: false,
      machineLost: false,
      machineId: m.id,
      machineName: m.name,
      machineChoice: where === 'here' ? 'this' : m.id,
      machineReason: where === 'here' ? 'You retried here on ' + m.name + '.' : 'You retried there on ' + m.name + '.',
      updatedAt: now,
    },
  };
}

/** One job can run on one machine only. A second claim while the job is active or claimed elsewhere is refused. */
function canStartOn(run, machineId, activeRows = []) {
  const r = run && typeof run === 'object' ? run : {};
  if (!r.id || !machineId || r.machineLost) return false;
  if (r.status !== 'queued' && r.status !== 'running') return false;
  if (r.machineId && r.machineId !== machineId) return false;
  const clash = (Array.isArray(activeRows) ? activeRows : []).some((x) => {
    if (!x || Number(x.id) === Number(r.id)) return false;
    if (x.status !== 'queued' && x.status !== 'running') return false;
    if (r.machineLost) return false;
    // Same job (same bot and prompt) cannot be active twice, even on another machine.
    return Number(x.botId || 1) === Number(r.botId || 1) && String(x.prompt || '').trim() === String(r.prompt || '').trim();
  });
  return !clash;
}

function jobMachineLine(run, machines, currentId, now = Date.now()) {
  const r = run && typeof run === 'object' ? run : {};
  const list = (Array.isArray(machines) ? machines : []).map((m) => normalizeMachine(m, { now, localId: currentId })).filter(Boolean);
  const m = list.find((x) => x.id === r.machineId) || null;
  const name = r.machineName || (m && m.name) || (r.machineId === 'this' || !r.machineId ? (list.find((x) => x.id === currentId) || {}).name || LOCAL_DEFAULT_NAME : '');
  if (!name) return '';
  return 'On ' + name;
}

function answerLine(run, machines, currentId, now = Date.now()) {
  const list = (Array.isArray(machines) ? machines : []).map((m) => normalizeMachine(m, { now, localId: currentId })).filter(Boolean);
  const current = list.find((m) => m.id === currentId) || null;
  if (!run || typeof run !== 'object') {
    return 'No job has run yet. This device is ' + ((current && current.name) || LOCAL_DEFAULT_NAME) + '.';
  }
  const m = list.find((x) => x.id === run.machineId) || null;
  const name = run.machineName || (m && m.name) || ((current && current.name) || LOCAL_DEFAULT_NAME);
  if (run.machineLost) return 'That job was on ' + name + ', which went away.';
  return 'This job is on ' + name + '.';
}

module.exports = {
  STALE_MS, APP_VERSION, LOCAL_DEFAULT_NAME, PLATFORM, LOCAL_MACHINE_ID, LINES,
  oneLine, trimName, platformLabel, normalizeMachine, clockText, lastSeenText, isOffered, reachable,
  statusText, longText, rowLine, listRows, heartbeat, renameMachine, removeMachine, mergeNewest, mergeList,
  parseChoice, classify, pick, lostLine, markLost, retryOptions, retryOn, canStartOn, jobMachineLine, answerLine,
};
