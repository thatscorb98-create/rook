'use strict';
// Piece 80: per-bot model and provider allowlist. Same encoding and plain lines as ModelAllowlist.kt on the phone.
// - allowedModels blank -> no restriction, the bot uses the global default list.
// - allowedModels "none" -> the bot explicitly allows no models and must stop.
// - allowedModels comma list of endpoint keys (gemini, nvidia, kitani, custom:<id>) -> only those.
// - allowedProviders blank -> every provider in the allowed model list is allowed.
// - allowedProviders "none" -> no provider allowed; otherwise comma list of provider keys.

const NONE = 'none';
const TITLE = 'Allowed models';
const HELP = 'Pick the models this bot may use. With nothing picked, it uses the global model list.';
const GLOBAL_LINE = 'No models picked for this bot, so it uses the global model list.';
const PROVIDER_TITLE = 'Allowed providers';
const PROVIDER_HELP = 'Pick the providers this bot may use. With nothing picked, every provider in its model list is allowed.';
const PROVIDER_GLOBAL_LINE = 'No providers picked for this bot, so every provider in its model list is allowed.';
const NO_MODELS_WARNING = 'This bot has no allowed models, so it will stop instead of calling a model.';
const NO_PROVIDERS_WARNING = 'This bot has no allowed providers, so it will stop instead of calling a model.';
const ABLITERATED_LINE = 'Model allowlist: off';
const DROPPED_MODEL_NOTE = "A saved model is no longer on this device, so it was dropped from this bot's allowed list.";
const DROPPED_PROVIDER_NOTE = "A saved provider is no longer on this device, so it was dropped from this bot's allowed list.";
const NOT_ALLOWED_MODEL = 'is not allowed to use that model';
const NOT_ALLOWED_PROVIDER = 'is not allowed to use that provider';

function key(ep) {
  return String((ep && ep.provider) || '').trim().toLowerCase();
}
function providerKey(ep) {
  return key(ep);
}
function modelKey(ep) {
  return key(ep);
}
function parse(raw) {
  return String(raw == null ? '' : raw).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i);
}
function encode(values) {
  const list = Array.isArray(values) ? values : (values && typeof values[Symbol.iterator] === 'function' ? [...values] : []);
  return [...new Set(list.map((x) => String(x == null ? '' : x).trim().toLowerCase()).filter(Boolean))].join(',');
}
function providerOptions(endpoints) {
  const out = [];
  for (const ep of Array.isArray(endpoints) ? endpoints : []) {
    const k = providerKey(ep);
    if (!out.some((x) => x.key === k)) out.push({ key: k, label: String((ep && ep.displayName) || k) });
  }
  return out;
}
function cleanModels(raw, endpoints) {
  const txt = String(raw == null ? '' : raw).trim();
  if (!txt) return { keys: new Set(), dropped: [], none: false, global: true, note: '' };
  const parsed = parse(txt);
  if (parsed.length === 1 && parsed[0] === NONE) return { keys: new Set(), dropped: [], none: true, global: false, note: '' };
  const available = new Set((Array.isArray(endpoints) ? endpoints : []).map(modelKey));
  const kept = new Set(parsed.filter((x) => available.has(x)));
  const dropped = parsed.filter((x) => !available.has(x));
  const note = dropped.length ? DROPPED_MODEL_NOTE : '';
  return { keys: kept, dropped, none: kept.size === 0 && dropped.length > 0, global: false, note };
}
function cleanProviders(raw, endpoints) {
  const txt = String(raw == null ? '' : raw).trim();
  if (!txt) return { keys: new Set(), dropped: [], none: false, global: true, note: '' };
  const parsed = parse(txt);
  if (parsed.length === 1 && parsed[0] === NONE) return { keys: new Set(), dropped: [], none: true, global: false, note: '' };
  const available = new Set((Array.isArray(endpoints) ? endpoints : []).map(providerKey));
  const kept = new Set(parsed.filter((x) => available.has(x)));
  const dropped = parsed.filter((x) => !available.has(x));
  const note = dropped.length ? DROPPED_PROVIDER_NOTE : '';
  return { keys: kept, dropped, none: kept.size === 0 && dropped.length > 0, global: false, note };
}
function plainName(ep) {
  const p = providerKey(ep);
  if (p === 'gemini') return 'the fast one';
  if (p === 'nvidia') return 'the NVIDIA one';
  if (p === 'kitani') return 'the free one';
  return String((ep && ep.displayName) || '').trim() || 'another model';
}
function modelLabel(ep) {
  if (!ep) return '';
  const name = String(ep.displayName || '').trim() || key(ep) || 'Model';
  const model = String(ep.model || '').trim();
  return model ? `${name} (${model})` : name;
}
function blockedLine(botName, blocked, allowed, providerBlocked) {
  const who = String(botName == null ? '' : botName).trim() || 'This bot';
  const why = providerBlocked ? NOT_ALLOWED_PROVIDER : NOT_ALLOWED_MODEL;
  return `${who} ${why}, so I used ${plainName(allowed)}.`;
}
function stoppedLine(botName, whyModels) {
  const who = String(botName == null ? '' : botName).trim() || 'This bot';
  return whyModels
    ? `${who} has no allowed models, so no model was called. Pick at least one in Options > Bots.`
    : `${who} has no allowed providers, so no model was called. Pick at least one in Options > Bots.`;
}

/** Filters an already ordered endpoint list by the bot's allowlists. */
function resolveOrdered(ordered, bot, abliterated = false, abliteratedEndpoint = null) {
  const list = Array.isArray(ordered) ? ordered.filter(Boolean) : [];
  if (abliterated) {
    const only = abliteratedEndpoint ? [abliteratedEndpoint] : list;
    return { endpoints: only, blocked: [], firstAllowed: only[0] || null, usedFallback: false, stopped: '', line: '', droppedNote: '', globalFallback: true };
  }
  if (!list.length) return { endpoints: [], blocked: [], firstAllowed: null, usedFallback: false, stopped: 'No model is configured.', line: '', droppedNote: '', globalFallback: false };
  const b = bot || {};
  const models = cleanModels(b.allowedModels, list);
  const providers = cleanProviders(b.allowedProviders, list);
  const modelKeys = models.global ? null : models.keys;
  const providerKeys = providers.global ? null : providers.keys;
  const droppedNote = [models.note, providers.note].filter(Boolean).join(' ');
  const allowed = list.filter((ep) => (modelKeys == null || modelKeys.has(modelKey(ep))) && (providerKeys == null || providerKeys.has(providerKey(ep))));
  if (!allowed.length) {
    const modelsBlockAll = modelKeys != null && modelKeys.size === 0;
    const providersBlockAll = providerKeys != null && providerKeys.size === 0;
    let stopped;
    if (modelsBlockAll) stopped = stoppedLine(b.name, true);
    else if (providersBlockAll) stopped = stoppedLine(b.name, false);
    else stopped = `${String(b.name || '').trim() || 'This bot'} has no allowed model for this run, so no model was called. Change its allowlist in Options > Bots.`;
    return { endpoints: [], blocked: list, firstAllowed: null, usedFallback: false, stopped, line: '', droppedNote, globalFallback: models.global };
  }
  const wanted = list[0];
  const allowedKeys = new Set(allowed.map((ep) => modelKey(ep) + '|' + providerKey(ep)));
  const wantedAllowed = allowedKeys.has(modelKey(wanted) + '|' + providerKey(wanted));
  const blocked = list.filter((ep) => !allowedKeys.has(modelKey(ep) + '|' + providerKey(ep)));
  const firstAllowed = allowed[0];
  const usedFallback = !wantedAllowed;
  const providerBlocked = usedFallback
    ? (modelKeys == null || modelKeys.has(modelKey(wanted))) && providerKeys != null && !providerKeys.has(providerKey(wanted))
    : false;
  const line = usedFallback ? blockedLine(b.name, wanted, firstAllowed, providerBlocked) : '';
  return { endpoints: allowed, blocked, firstAllowed, usedFallback, stopped: '', line, droppedNote, globalFallback: models.global };
}

/** Resolves bot model choice plus the shared chain, then filters by its allowlists. */
function resolve(shared, bot, abliterated = false, abliteratedEndpoint = null) {
  if (abliterated) {
    const only = abliteratedEndpoint ? [abliteratedEndpoint] : (Array.isArray(shared) ? shared : []);
    return { endpoints: only, blocked: [], firstAllowed: only[0] || null, usedFallback: false, stopped: '', line: '', droppedNote: '', globalFallback: true };
  }
  return resolveOrdered(shared, bot, false, null);
}

/** One result for an unattended run: a stop or blocked line is kept in the job/trigger result, not lost. */
function unattendedResult(resolution, answer) {
  const r = resolution || {};
  if (r.stopped) return r.stopped;
  const clean = String(answer == null ? '' : answer).trim();
  if (r.usedFallback && r.line) return clean ? `${r.line}\n\n${clean}` : r.line;
  return clean;
}

/** Clean a bot's saved lists against the models on this device. Returns fields and a plain note. */
function sanitizeBotFields(bot, endpoints) {
  const b = bot || {};
  const models = cleanModels(b.allowedModels, endpoints);
  const providers = cleanProviders(b.allowedProviders, endpoints);
  const encodeClean = (raw, clean) => {
    if (clean.global) return '';
    if (clean.none) return NONE;
    return encode(clean.keys);
  };
  return {
    allowedModels: encodeClean(b.allowedModels, models),
    allowedProviders: encodeClean(b.allowedProviders, providers),
    note: [models.note, providers.note].filter(Boolean).join(' '),
    changed: encodeClean(b.allowedModels, models) !== String(b.allowedModels || '').trim() || encodeClean(b.allowedProviders, providers) !== String(b.allowedProviders || '').trim(),
  };
}

function policyFor(bot, endpoints, abliterated = false, abliteratedEndpoint = null) {
  const resolved = resolveOrdered(endpoints, bot, abliterated, abliteratedEndpoint);
  return { ...resolved, botName: String((bot && bot.name) || '').trim() || 'This bot', raw: { bot } };
}

function headerLine(label, abliterated = false) {
  if (abliterated) return 'Models: off';
  const l = String(label || '').trim();
  return l ? `Last step: ${l}` : 'Last step: no model used yet';
}

module.exports = {
  NONE, TITLE, HELP, GLOBAL_LINE, PROVIDER_TITLE, PROVIDER_HELP, PROVIDER_GLOBAL_LINE,
  NO_MODELS_WARNING, NO_PROVIDERS_WARNING, ABLITERATED_LINE, DROPPED_MODEL_NOTE, DROPPED_PROVIDER_NOTE,
  NOT_ALLOWED_MODEL, NOT_ALLOWED_PROVIDER,
  key, providerKey, modelKey, parse, encode, providerOptions, cleanModels, cleanProviders,
  plainName, modelLabel, blockedLine, stoppedLine, resolveOrdered, resolve, unattendedResult,
  sanitizeBotFields, policyFor, headerLine,
};
