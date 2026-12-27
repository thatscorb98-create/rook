'use strict';
// Piece 45: per-bot model override rules. Same wording and keys as BotModels.kt on the phone.
// A blank choice is the shared chain. A choice is the endpoint provider key:
// gemini, nvidia, kitani or custom:<id>. A missing/disabled provider cleanly falls back.

const Fallback = require('./fallback');

const SHARED_LABEL = 'Use the shared chain';
const HELP = 'This bot uses its own model for every reply and tool call. If it fails every retry, it falls back to the shared chain and says so.';
const MISSING_LINE = 'Saved model is not available on this device. Using the shared chain.';
const ABLITERATED_LINE = 'Models: off';

function key(ep) {
  return String((ep && ep.provider) || '').trim().toLowerCase();
}

function keyOfChoice(choice) {
  return String(choice == null ? '' : choice).trim().toLowerCase();
}

function optionLabel(ep) {
  return `${(ep && ep.displayName) || 'Model'} — ${(ep && ep.model) || ''}`;
}

function available(shared, choice) {
  const want = keyOfChoice(choice);
  return !!want && (Array.isArray(shared) ? shared : []).some((ep) => key(ep) === want);
}

/** Bot's own endpoint first (marked botOverride), then the shared chain without a duplicate. */
function resolve(shared, choice, abliterated = false) {
  const list = Array.isArray(shared) ? shared : [];
  if (abliterated) return list;
  const want = keyOfChoice(choice);
  if (!want) return list;
  const hit = list.find((ep) => key(ep) === want);
  if (!hit) return list;
  return [{ ...hit, botOverride: true }, ...list.filter((ep) => key(ep) !== want)];
}

function hasOverride(endpoints) {
  return Array.isArray(endpoints) && endpoints.some((ep) => ep && ep.botOverride === true);
}

function label(choice, endpoints, abliterated = false) {
  if (abliterated) return ABLITERATED_LINE;
  const want = keyOfChoice(choice);
  if (!want) return 'Shared chain';
  const ep = (Array.isArray(endpoints) ? endpoints : []).find((e) => key(e) === want);
  return ep ? `${ep.displayName} (${ep.model})` : 'Shared chain';
}

function botsUsing(bots, ep) {
  const want = key(ep);
  return (Array.isArray(bots) ? bots : [])
    .filter((b) => !b.archived && keyOfChoice(b.model) === want)
    .map((b) => String(b.name || 'Bot'));
}

function usage(bots, endpoints, abliterated = false) {
  if (abliterated) return { shared: [], missing: [], byKey: {} };
  const list = Array.isArray(endpoints) ? endpoints : [];
  const active = (Array.isArray(bots) ? bots : []).filter((b) => !b.archived);
  const known = new Set(list.map(key));
  const shared = [];
  const missing = [];
  for (const b of active) {
    const want = keyOfChoice(b.model);
    if (!want) shared.push(String(b.name || 'Bot'));
    else if (!known.has(want)) { shared.push(String(b.name || 'Bot')); missing.push(String(b.name || 'Bot')); }
  }
  const byKey = {};
  for (const ep of list) {
    const k = key(ep);
    byKey[k] = active.filter((b) => keyOfChoice(b.model) === k).map((b) => String(b.name || 'Bot'));
  }
  return { shared, missing, byKey };
}

function usageLines(bots, endpoints, abliterated = false) {
  if (abliterated) return [ABLITERATED_LINE];
  const list = Array.isArray(endpoints) ? endpoints : [];
  const u = usage(bots, list, false);
  const out = [`Shared chain: ${u.shared.length ? u.shared.join(', ') : 'No bots'}`];
  for (const ep of list) {
    const names = u.byKey[key(ep)] || [];
    out.push(`${optionLabel(ep)}: ${names.length ? names.join(', ') : 'No bots'}`);
  }
  if (u.missing.length) out.push(`Saved model not available (using shared chain): ${u.missing.join(', ')}`);
  return out;
}

/** Purpose shown in Last calls. Only an active override names the bot. */
function purpose(base, botName, choice) {
  if (!String(choice == null ? '' : choice).trim()) return base;
  return `${base} · ${String(botName || '').trim() || 'Bot'}`;
}

/** Same fallback wording as BotModels.kt on the phone. */
function fallbackLine(from, e, to) {
  const why = Fallback.reasonPhrase(e);
  return `This bot's model ${from} did not answer (${why}). Falling back to the shared chain: ${to}.`;
}

/** Clears any bot pointing at a changed or removed custom provider. Returns rows changed. */
function clearChoice(bots, providerKey) {
  const want = keyOfChoice(providerKey);
  if (!want) return 0;
  let n = 0;
  for (const b of Array.isArray(bots) ? bots : []) {
    if (keyOfChoice(b.model) === want) { b.model = ''; n++; }
  }
  return n;
}

module.exports = {
  SHARED_LABEL, HELP, MISSING_LINE, ABLITERATED_LINE,
  key, keyOfChoice, optionLabel, available, resolve, hasOverride,
  label, botsUsing, usage, usageLines, purpose, fallbackLine, clearChoice,
};
