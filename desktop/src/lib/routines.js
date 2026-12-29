'use strict';
// Piece 87: recorded routines (teach by recording). A routine is a fixed list of
// tool steps with fixed inputs, scoped to one bot and one channel. It does not
// understand the job. Replay runs only clearly read-only steps again; every
// other step stops and needs a fresh approval from Corbin.

const Steps = require('./steps');

const HONEST_LIMIT = 'A recorded routine is a fixed list of steps with fixed inputs. It does not understand the job. Change a value here before a run, or mark an input as asked-for at run time.';
const APPROVAL_NOTE = 'Payments, sends, deletes, posts, uploads, writes, commands and any action that changes something always need a fresh approval on replay.';
const ABL_OFF = 'Routines are off in Abliterated mode. Nothing is read or written.';
const MAX_NAME = 80;
const MAX_DESC = 160;
const MAX_STEPS = 40;
const MAX_RESULT = 1200;

const SAFE_TOOLS = new Set([
  'open_url', 'open_file', 'read_page', 'read_file', 'read_inbox',
  'web_search', 'recall', 'describe_screen', 'peer_bot', 'plan_run', 'final_answer',
  'list_files', 'list_documents', 'list_bots', 'list_channels', 'list_timers',
  'list_tasks', 'list_notes', 'list_emails', 'list_events',
]);

function clean(text, max = 200) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, max);
}

function oneLine(text, max = 240) {
  return clean(text, max);
}

function lowerFirst(text) {
  const s = clean(text, 140);
  if (!s) return 'working';
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function plainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  try { return JSON.parse(JSON.stringify(value)); } catch (e) { return {}; }
}

function normalizeArgs(value) {
  return plainObject(value);
}

function normalizeAsk(value) {
  const raw = plainObject(value);
  const out = {};
  for (const key of Object.keys(raw)) {
    const k = String(key || '').trim();
    if (!k) continue;
    const prompt = clean(raw[key], 80);
    if (prompt) out[k] = prompt;
  }
  return out;
}

/** True only for tools that clearly read and never change the world. Unknown tools need a fresh approval. */
function isReadOnlyTool(tool) {
  const name = String(tool || '').trim().toLowerCase();
  if (!name) return false;
  if (SAFE_TOOLS.has(name)) return true;
  return /^(list_|read_|get_|check_|find_|lookup_|search_)/.test(name);
}

/** Every step that is not clearly read-only always needs a fresh approval on replay. */
function needsFreshApproval(tool) {
  return !isReadOnlyTool(tool);
}

function defaultLine(tool, args) {
  try {
    return lowerFirst(Steps.stepLabel({ name: String(tool || ''), args: normalizeArgs(args) }));
  } catch (e) {
    return 'working';
  }
}

function normalizeStep(raw, index = 0, used = null) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const tool = String(r.tool || '').trim();
  if (!tool) return null;
  let id = clean(r.id, 40);
  if (!id) id = 's' + (index + 1);
  if (used) {
    let base = id;
    let n = 2;
    while (used.has(id)) { id = base + '-' + n; n++; }
    used.add(id);
  }
  const args = normalizeArgs(r.args);
  const result = String(r.result == null ? '' : r.result).slice(0, MAX_RESULT);
  const line = lowerFirst(r.line || defaultLine(tool, args));
  const ask = normalizeAsk(r.ask);
  return { id, tool, args, result, line, ask };
}

function normalizeSteps(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const used = new Set();
  const out = [];
  for (let i = 0; i < list.length && out.length < MAX_STEPS; i++) {
    const step = normalizeStep(list[i], out.length, used);
    if (step) out.push(step);
  }
  return out;
}

function makeStep(raw = {}, index = 0) {
  return normalizeStep(raw, index) || null;
}

function normalizeRoutine(raw, { index = 0, now = Date.now(), channelId = null } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const name = clean(r.name, MAX_NAME);
  if (!name) return null;
  const description = clean(r.description, MAX_DESC);
  const botId = Number(r.botId) || 1;
  const ch = Number(channelId || r.channelId) || 1;
  const steps = normalizeSteps(r.steps);
  const created = Number(r.createdAt) || now;
  const updated = Number(r.updatedAt) || created;
  const id = Number(r.id) || 0;
  return { id, name, description, botId, channelId: ch, steps, createdAt: created, updatedAt: updated };
}

function validateRoutine({ name, description = '', steps = [], existing = [], editId = 0 } = {}) {
  const cleanName = clean(name, MAX_NAME);
  if (!cleanName) return 'Give the routine a name.';
  if (cleanName.length > MAX_NAME) return `Use a shorter name (up to ${MAX_NAME} characters).`;
  if (clean(description, MAX_DESC).length > MAX_DESC) return `Use a shorter description (up to ${MAX_DESC} characters).`;
  const list = Array.isArray(steps) ? steps : [];
  if (!list.length) return 'Record at least one step first.';
  if (list.length > MAX_STEPS) return `Keep it to ${MAX_STEPS} steps or fewer.`;
  for (let i = 0; i < list.length; i++) {
    if (!list[i] || !String(list[i].tool || '').trim()) return `Step ${i + 1} has no tool.`;
  }
  const low = cleanName.toLowerCase();
  if ((existing || []).some((r) => Number(r.id) !== Number(editId || 0) && clean(r.name, MAX_NAME).toLowerCase() === low)) {
    return 'A routine with that name already exists in this channel.';
  }
  return null;
}

function withStep(routine, index, next) {
  const steps = normalizeSteps(routine.steps);
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= steps.length) return routine;
  steps[i] = next;
  return { ...routine, steps };
}

function stepIndex(routine, indexOrId) {
  const steps = Array.isArray(routine && routine.steps) ? routine.steps : [];
  if (typeof indexOrId === 'string' && !/^\d+$/.test(indexOrId)) return steps.findIndex((s) => s.id === indexOrId);
  const i = Number(indexOrId);
  return Number.isInteger(i) && i >= 0 && i < steps.length ? i : -1;
}

/** Edits one step's fixed inputs and/or asked-for input prompts. Accepts 0-based index or step id. */
function editStepArgs(routine, indexOrId, nextArgs, nextAsk = undefined) {
  const steps = normalizeSteps(routine.steps);
  const i = stepIndex({ ...routine, steps }, indexOrId);
  if (i < 0) return { ...routine, steps };
  const cur = steps[i];
  const args = nextArgs === undefined ? cur.args : normalizeArgs(nextArgs);
  const ask = nextAsk === undefined ? cur.ask : normalizeAsk(nextAsk);
  for (const key of Object.keys(ask)) if (!(key in args)) delete ask[key];
  const oldDefault = defaultLine(cur.tool, cur.args);
  const line = cur.line === oldDefault ? defaultLine(cur.tool, args) : cur.line;
  steps[i] = { ...cur, args, ask, line };
  return { ...routine, steps };
}

function setAsk(routine, indexOrId, argKey, prompt) {
  const steps = normalizeSteps(routine.steps);
  const i = stepIndex({ ...routine, steps }, indexOrId);
  if (i < 0) return { ...routine, steps };
  const key = String(argKey || '').trim();
  if (!key) return { ...routine, steps };
  const ask = { ...steps[i].ask };
  const text = clean(prompt, 80);
  if (text) ask[key] = text; else delete ask[key];
  steps[i] = { ...steps[i], ask };
  return { ...routine, steps };
}

function deleteStep(routine, indexOrId) {
  const steps = normalizeSteps(routine.steps);
  const i = stepIndex({ ...routine, steps }, indexOrId);
  if (i < 0) return { ...routine, steps };
  steps.splice(i, 1);
  const used = new Set();
  const renumbered = steps.map((s, n) => normalizeStep({ ...s, id: 's' + (n + 1) }, n, used)).filter(Boolean);
  return { ...routine, steps: renumbered };
}

function moveStep(routine, indexOrId, direction) {
  const steps = normalizeSteps(routine.steps);
  const i = stepIndex({ ...routine, steps }, indexOrId);
  const dir = Number(direction) < 0 ? -1 : 1;
  const j = i + dir;
  if (i < 0 || j < 0 || j >= steps.length) return { ...routine, steps };
  const copy = steps.slice();
  const tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp;
  const used = new Set();
  const renumbered = copy.map((s, n) => normalizeStep({ ...s, id: 's' + (n + 1) }, n, used)).filter(Boolean);
  return { ...routine, steps: renumbered };
}

/** Merges asked-for inputs into a step's fixed args. Missing non-empty values are reported. */
function resolveArgs(step, inputs = {}) {
  const s = step && typeof step === 'object' ? step : {};
  const ask = normalizeAsk(s.ask);
  const given = plainObject(inputs);
  const args = normalizeArgs(s.args);
  const missing = [];
  for (const key of Object.keys(ask)) {
    const value = given[key];
    if (value == null || String(value).trim() === '') { missing.push(key); continue; }
    args[key] = value;
  }
  if (missing.length) {
    const first = missing[0];
    return { ok: false, args, missing, message: `It needs a value for ${ask[first] || first}.` };
  }
  return { ok: true, args, missing: [], message: '' };
}

/** Routines visible in one bot and one channel only. Never offers another channel's routine. */
function listChannelRoutines(routines, { botId = 1, channelId = 1 } = {}) {
  const b = Number(botId) || 1;
  const c = Number(channelId) || 1;
  return (Array.isArray(routines) ? routines : [])
    .filter((r) => r && (Number(r.botId) || 1) === b && (Number(r.channelId) || 1) === c)
    .map((r, i) => normalizeRoutine(r, { index: i }))
    .filter(Boolean)
    .sort((a, b2) => (b2.updatedAt || 0) - (a.updatedAt || 0) || (b2.id || 0) - (a.id || 0));
}

const THING_PHRASES = [
  'do the thing i showed you',
  'do the thing i showed',
  'do the thing you showed me',
  'run the routine',
  'run my routine',
  'do my routine',
  'do the routine',
  'run the thing i showed you',
];

function findAskedRoutine(text, routines, { botId = 1, channelId = 1 } = {}) {
  const visible = listChannelRoutines(routines, { botId, channelId });
  if (!visible.length) return null;
  const raw = clean(text, 500).toLowerCase();
  if (!raw) return null;
  const byName = visible.filter((r) => clean(r.name, MAX_NAME).toLowerCase().split(/\s+/).every((part) => raw.includes(part)) && raw.includes(clean(r.name, MAX_NAME).toLowerCase()));
  if (byName.length) return byName.sort((a, b) => clean(b.name).length - clean(a.name).length)[0];
  const phrase = THING_PHRASES.some((p) => raw.includes(p));
  return phrase && visible.length === 1 ? visible[0] : null;
}

function stepLine(index, total, step) {
  return `step ${Number(index) || 1} of ${Number(total) || 1}: ${lowerFirst(step && step.line)}`;
}

function approvalMessage(index, total, step) {
  return `Replay stopped at step ${Number(index) || 1} of ${Number(total) || 1}: ${lowerFirst(step && step.line)} always needs a fresh approval. Nothing was done.`;
}

function failureMessage(index, total, step, error = '') {
  const detail = oneLine(error, 180);
  return `Replay stopped at step ${Number(index) || 1} of ${Number(total) || 1}: ${lowerFirst(step && step.line)} failed.${detail ? ' ' + detail : ''}`;
}

function missingInputMessage(index, total, step, key, prompt = '') {
  const label = clean(prompt || key, 80) || 'an input';
  return `Replay stopped at step ${Number(index) || 1} of ${Number(total) || 1}: it needs a value for ${label}. Nothing was done.`;
}

/**
 * Runs a routine step by step with the caller's tool runner. Never calls a tool that
 * is not clearly read-only. Stops at the first missing input, approval step or failure.
 * Returns plain lines and a clear stop/finish message. Does not save messages itself.
 */
async function replaySteps({ routine, inputs = {}, runTool, onStep = null } = {}) {
  const r = routine && typeof routine === 'object' ? routine : {};
  const steps = normalizeSteps(r.steps);
  const total = steps.length;
  const lines = [];
  const say = (payload) => { if (typeof onStep === 'function') { try { onStep(payload); } catch (e) { /* UI callbacks never stop a replay */ } } };
  if (!total) return { ok: false, status: 'failed', lines, message: 'This routine has no steps.', text: 'This routine has no steps.', stoppedAt: 0 };
  if (typeof runTool !== 'function') return { ok: false, status: 'failed', lines, message: 'Replay is not available here.', text: 'Replay is not available here.', stoppedAt: 0 };
  for (let i = 0; i < total; i++) {
    const step = steps[i];
    const n = i + 1;
    const line = stepLine(n, total, step);
    lines.push(line);
    const resolved = resolveArgs(step, inputs);
    if (!resolved.ok) {
      const missingKey = resolved.missing[0];
      const message = missingInputMessage(n, total, step, missingKey, step.ask && step.ask[missingKey]);
      say({ index: n, total, step, line, state: 'stopped', message });
      return { ok: false, status: 'needs_input', lines, message, text: [...lines, message].join('\n'), stoppedAt: n };
    }
    if (needsFreshApproval(step.tool)) {
      const message = approvalMessage(n, total, step);
      say({ index: n, total, step, line, state: 'stopped', message });
      return { ok: false, status: 'needs_approval', lines, message, text: [...lines, message].join('\n'), stoppedAt: n };
    }
    say({ index: n, total, step, line, state: 'running' });
    let result = null;
    try {
      result = await runTool({ name: step.tool, args: resolved.args });
    } catch (e) {
      result = { ok: false, text: e && e.message ? e.message : 'unknown error' };
    }
    const out = result && typeof result === 'object' ? result : { ok: false, text: 'empty reply' };
    const text = String(out.text == null ? '' : out.text);
    if (!out.ok) {
      const isApproval = /approval|denied|cancel/i.test(text);
      const message = isApproval ? approvalMessage(n, total, step) : failureMessage(n, total, step, text);
      say({ index: n, total, step, line, state: isApproval ? 'stopped' : 'failed', message });
      return { ok: false, status: isApproval ? 'needs_approval' : 'failed', lines, message, text: [...lines, message].join('\n'), stoppedAt: n };
    }
    say({ index: n, total, step, line, state: 'done' });
  }
  const message = `Routine "${clean(r.name, MAX_NAME) || 'Recorded routine'}" finished.`;
  return { ok: true, status: 'done', lines, message, text: [...lines, message].join('\n'), stoppedAt: 0 };
}

module.exports = {
  HONEST_LIMIT, APPROVAL_NOTE, ABL_OFF, MAX_NAME, MAX_DESC, MAX_STEPS, MAX_RESULT,
  lowerFirst, clean, oneLine, plainObject, normalizeArgs, normalizeAsk,
  isReadOnlyTool, needsFreshApproval, defaultLine,
  normalizeStep, normalizeSteps, makeStep, normalizeRoutine, validateRoutine,
  editStepArgs, setAsk, deleteStep, moveStep, resolveArgs,
  listChannelRoutines, findAskedRoutine, replaySteps,
  stepLine, approvalMessage, failureMessage, missingInputMessage,
};
