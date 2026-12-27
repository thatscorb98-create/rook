'use strict';
// Piece 42: desktop Models screen logic: provider health/status, recent calls, custom OpenAI-compatible
// providers encrypted with Electron safeStorage, and the shared 45 second model call budget.
// No Electron imports here; main.js injects safeStorage.

const fs = require('node:fs');
const path = require('node:path');
const Fallback = require('./fallback');

const ProviderRules = {
  MAX_NAME: 40,
  MAX_MODEL: 120,
  UNAVAILABLE_LINE: 'Provider encryption is unavailable on this machine. Nothing was stored.',
  EMPTY_KEY_LINE: 'This provider has no key on this laptop. Edit it and enter the key.',
  validateBaseUrl(raw) {
    const u = String(raw || '').trim();
    if (!u) return 'Base URL is required.';
    if (!/^https:\/\//i.test(u)) return 'Base URL must start with https://.';
    if (/\s/.test(u)) return 'Base URL cannot contain spaces.';
    try {
      const parsed = new URL(u);
      if (parsed.protocol !== 'https:') return 'Base URL must start with https://.';
      if (!parsed.hostname) return 'Base URL needs a host name.';
      if (parsed.username || parsed.password) return 'Do not put a name or password in the base URL.';
      return null;
    } catch (e) { return 'Base URL is not a valid web address.'; }
  },
  validateName(raw) {
    const n = String(raw || '').trim();
    if (!n) return 'Name is required.';
    if (n.length > ProviderRules.MAX_NAME) return `Name must be ${ProviderRules.MAX_NAME} characters or less.`;
    return null;
  },
  validateModel(raw) {
    const m = String(raw || '').trim();
    if (!m) return 'Model name is required.';
    if (m.length > ProviderRules.MAX_MODEL) return `Model name must be ${ProviderRules.MAX_MODEL} characters or less.`;
    return null;
  },
  chatUrl(baseUrl) { return String(baseUrl || '').trim().replace(/\/+$/, '') + '/chat/completions'; },
  validate(name, baseUrl, model, key, isNew) {
    const a = ProviderRules.validateName(name); if (a) return a;
    const b = ProviderRules.validateBaseUrl(baseUrl); if (b) return b;
    const c = ProviderRules.validateModel(model); if (c) return c;
    const k = String(key == null ? '' : key);
    if (isNew && !k.trim()) return 'API key is required.';
    if (k && !k.trim()) return 'API key cannot be only spaces.';
    return null;
  },
  maskedKey(key) {
    const k = String(key || '').trim();
    if (!k) return '••••';
    return k.length <= 4 ? '••••' : '••••' + k.slice(-4);
  },
};

const HealthStatus = {
  WORKING: 'Working',
  BUSY: 'Busy',
  OUT_OF_QUOTA: 'Out of quota',
  NOT_CHECKED: 'Not checked',
};

const ProviderHealthRules = {
  COOLDOWN_MS: 5 * 60_000,
  COOLDOWN_AFTER: 2,
  kind(message) {
    const m = String(message || '').toLowerCase();
    return ['429', 'rate limit', 'rate-limit', 'quota', 'too many requests', 'resource exhausted'].some((x) => m.includes(x)) ? 'quota' : 'busy';
  },
  day(now) {
    const d = new Date(now);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  },
  afterSuccess(h, now, latencyMs) {
    return { ...h, lastOkAt: now, failStreak: 0, cooldownUntil: 0, lastKind: 'ok', successCount: (h.successCount || 0) + 1, latencySumMs: (h.latencySumMs || 0) + Math.max(0, Number(latencyMs) || 0) };
  },
  afterFailure(h, now, message) {
    const streak = (h.failStreak || 0) + 1;
    const cooldown = streak >= ProviderHealthRules.COOLDOWN_AFTER ? now + ProviderHealthRules.COOLDOWN_MS : 0;
    const today = ProviderHealthRules.day(now);
    const fails = h.failDay === today ? (h.failsToday || 0) + 1 : 1;
    return { ...h, lastFailAt: now, failStreak: streak, cooldownUntil: cooldown, lastKind: ProviderHealthRules.kind(message), failDay: today, failsToday: fails };
  },
  status(h, now) {
    if (!h.lastOkAt && !h.lastFailAt) return HealthStatus.NOT_CHECKED;
    if (h.cooldownUntil > now) return h.lastKind === 'quota' ? HealthStatus.OUT_OF_QUOTA : HealthStatus.BUSY;
    if (h.lastOkAt >= h.lastFailAt) return HealthStatus.WORKING;
    return h.lastKind === 'quota' ? HealthStatus.OUT_OF_QUOTA : HealthStatus.BUSY;
  },
  failsToday(h, now) { return h.failDay === ProviderHealthRules.day(now) ? (h.failsToday || 0) : 0; },
  avgLatencyMs(h) { return h.successCount > 0 ? Math.round(h.latencySumMs / h.successCount) : 0; },
  outcome(ok, message) { return ok ? 'answered' : Fallback.reasonPhrase(message); },
  testErrorLine(message) {
    const reason = Fallback.reasonPhrase(message);
    const hint = ProviderHealthRules.kind(message) === 'quota' ? ' It is out of quota or rate limited. Try again later.' : ' Try again later.';
    return `Failed: ${reason}.${hint}`;
  },
};

function emptyHealth() {
  return { lastOkAt: 0, lastFailAt: 0, failStreak: 0, cooldownUntil: 0, lastKind: '', successCount: 0, latencySumMs: 0, failDay: '', failsToday: 0 };
}

function cleanPurpose(p) {
  const t = String(p || '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 24) : 'Chat';
}

/** Local health and recent calls file. Holds no prompt text and no keys. */
class ModelHealthStore {
  constructor({ file, clock = () => Date.now(), maxRecent = 20 } = {}) {
    this.file = file;
    this.clock = clock;
    this.maxRecent = maxRecent;
  }
  _load() {
    try {
      const o = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return {
        health: o && o.health && typeof o.health === 'object' ? o.health : {},
        recent: Array.isArray(o && o.recent) ? o.recent : [],
      };
    } catch (e) { return { health: {}, recent: [] }; }
  }
  _save(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }
  health(ep) {
    const h = this._load().health[Fallback.endpointKey(ep)];
    return { ...emptyHealth(), ...(h || {}) };
  }
  _appendRecent(data, call) {
    data.recent = [call, ...(Array.isArray(data.recent) ? data.recent : [])].slice(0, this.maxRecent);
  }
  recordSuccess(ep, purpose, latencyMs) {
    const data = this._load();
    const key = Fallback.endpointKey(ep);
    const now = this.clock();
    data.health[key] = ProviderHealthRules.afterSuccess({ ...emptyHealth(), ...(data.health[key] || {}) }, now, latencyMs);
    this._appendRecent(data, { at: now, provider: ep.displayName, purpose: cleanPurpose(purpose), ms: Math.max(0, Number(latencyMs) || 0), outcome: 'answered' });
    this._save(data);
  }
  recordFailure(ep, purpose, latencyMs, message) {
    const data = this._load();
    const key = Fallback.endpointKey(ep);
    const now = this.clock();
    data.health[key] = ProviderHealthRules.afterFailure({ ...emptyHealth(), ...(data.health[key] || {}) }, now, message);
    this._appendRecent(data, { at: now, provider: ep.displayName, purpose: cleanPurpose(purpose), ms: Math.max(0, Number(latencyMs) || 0), outcome: ProviderHealthRules.outcome(false, message) });
    this._save(data);
  }
  recordActionRetry(ep, purpose) {
    const data = this._load();
    this._appendRecent(data, { at: this.clock(), provider: ep.displayName, purpose: cleanPurpose(purpose), ms: 0, outcome: 'action retry: no tool call' });
    this._save(data);
  }
  recent(limit = this.maxRecent) {
    return this._load().recent.slice(0, limit);
  }
  summary(ep, now = this.clock()) {
    const h = this.health(ep);
    return {
      key: Fallback.endpointKey(ep),
      label: ProviderHealthRules.status(h, now),
      lastOkAt: h.lastOkAt,
      failStreak: h.failStreak,
      cooldownUntil: h.cooldownUntil,
      cooldownMs: Math.max(0, h.cooldownUntil - now),
      avgMs: ProviderHealthRules.avgLatencyMs(h),
      failsToday: ProviderHealthRules.failsToday(h, now),
    };
  }
}

/** Custom OpenAI-compatible providers, stored in memory.json with keyEnc encrypted by safeStorage. */
class ProviderStore {
  constructor({ memoryFile, cipher, clock = () => Date.now() } = {}) {
    this.memoryFile = memoryFile;
    this.cipher = cipher;
    this.clock = clock;
  }
  available() {
    try { return !!(this.cipher && this.cipher.available()); } catch (e) { return false; }
  }
  _db() { return this.memoryFile.load(); }
  _rows() {
    const rows = this._db().providers;
    return Array.isArray(rows) ? [...rows].sort((a, b) => Number(a.id) - Number(b.id)) : [];
  }
  _row(id) { return this._rows().find((r) => Number(r.id) === Number(id)) || null; }
  _masked(row) {
    if (!row || !row.keyEnc || !this.available()) return '••••';
    try { return ProviderRules.maskedKey(this.cipher.decrypt(row.keyEnc)); } catch (e) { return '••••'; }
  }
  _public(row) {
    return {
      id: row.id, name: row.name, baseUrl: row.baseUrl, model: row.model, enabled: !!row.enabled,
      createdAt: row.createdAt, updatedAt: row.updatedAt, keyMasked: this._masked(row), keyMissing: !!(this.available() && !row.keyEnc),
    };
  }
  providers() {
    if (!this.available()) return [];
    return this._rows().map((r) => this._public(r));
  }
  add({ name, baseUrl, model, key } = {}) {
    if (!this.available()) return { ok: false, error: ProviderRules.UNAVAILABLE_LINE };
    const err = ProviderRules.validate(name, baseUrl, model, key, true);
    if (err) return { ok: false, error: err };
    const db = this._db();
    if (!Array.isArray(db.providers)) db.providers = [];
    const now = this.clock();
    const id = this.memoryFile.nextId(db.providers, 'providers');
    const row = {
      id, name: String(name).trim(), baseUrl: String(baseUrl).trim(), model: String(model).trim(),
      keyEnc: this.cipher.encrypt(String(key).trim()), enabled: true, createdAt: now, updatedAt: now,
    };
    db.providers.push(row);
    this.memoryFile.save();
    return { ok: true, provider: this._public(row), message: `Added provider ${row.name}.` };
  }
  update(id, { name, baseUrl, model, key } = {}) {
    if (!this.available()) return { ok: false, error: ProviderRules.UNAVAILABLE_LINE };
    const db = this._db();
    const row = (Array.isArray(db.providers) ? db.providers : []).find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: 'That provider was not found.' };
    const err = ProviderRules.validate(name, baseUrl, model, key, false);
    if (err) return { ok: false, error: err };
    row.name = String(name).trim(); row.baseUrl = String(baseUrl).trim(); row.model = String(model).trim();
    // A blank key keeps the old ciphertext, like the phone.
    if (String(key == null ? '' : key).trim()) row.keyEnc = this.cipher.encrypt(String(key).trim());
    row.updatedAt = this.clock();
    this.memoryFile.save();
    return { ok: true, provider: this._public(row), message: `Saved provider ${row.name}.` };
  }
  delete(id) {
    const db = this._db();
    const rows = Array.isArray(db.providers) ? db.providers : [];
    const row = rows.find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: 'That provider was not found.' };
    db.providers = rows.filter((r) => Number(r.id) !== Number(id));
    this.memoryFile.save();
    return { ok: true, message: `Deleted provider ${row.name}.` };
  }
  setEnabled(id, enabled) {
    const db = this._db();
    const row = (Array.isArray(db.providers) ? db.providers : []).find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: 'That provider was not found.' };
    row.enabled = !!enabled;
    row.updatedAt = this.clock();
    this.memoryFile.save();
    return { ok: true, provider: this._public(row), message: `Provider ${row.name} is ${row.enabled ? 'on' : 'off'}.` };
  }
  /** Endpoint for one row. Null when disabled, unavailable, or key missing. */
  endpoint(row) {
    if (!row || !row.enabled || !row.keyEnc || !this.available()) return null;
    let key = '';
    try { key = String(this.cipher.decrypt(row.keyEnc) || '').trim(); } catch (e) { return null; }
    if (!key) return null;
    return {
      provider: 'custom:' + row.id, displayName: row.name, baseUrl: row.baseUrl, key,
      model: row.model, supportsImages: false, customId: row.id,
    };
  }
  /** Same GEMINI -> NVIDIA -> KITANI chain, then enabled custom providers in id order. */
  withBuiltins(builtins) {
    const out = [...(builtins || [])];
    for (const row of this._rows()) {
      const ep = this.endpoint(row);
      if (ep) out.push(ep);
    }
    return out;
  }
}

function abortError() {
  const err = new Error('The model call was cancelled.');
  err.name = 'AbortError';
  return err;
}

/** Bounds one model call to the phone's 45 second budget (or a shorter test budget). */
function callWithBudget(fn, { timeoutMs = 45000, signal = null, label = 'The model' } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) { reject(abortError()); return; }
    const ctrl = new AbortController();
    let settled = false;
    const timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.max(1, Math.round(timeoutMs / 1000))} s.`);
      err.name = 'TimeoutError';
      err.noRetry = true;
      try { ctrl.abort(); } catch (e) { /* ignore */ }
      finish(reject, err);
    }, Math.max(1, Number(timeoutMs) || 45000));
    if (timer && typeof timer.unref === 'function') timer.unref();
    const onAbort = () => { try { ctrl.abort(); } catch (e) { /* ignore */ } finish(reject, abortError()); };
    if (signal && typeof signal.addEventListener === 'function') signal.addEventListener('abort', onAbort, { once: true });
    function finish(next, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', onAbort);
      next(value);
    }
    Promise.resolve().then(() => fn(ctrl.signal)).then((v) => finish(resolve, v), (e) => finish(reject, e));
  });
}

/** One Test models call. Records success/failure and returns one plain result line. */
async function testOne(ep, { chatImpl, healthStore, timeoutMs = 45000, clock = () => Date.now(), purpose = 'Test models' } = {}) {
  const started = clock();
  try {
    const reply = await callWithBudget(
      (signal) => chatImpl(ep, 'You are a connection check. Reply with the single word OK.', [{ role: 'user', content: 'Reply with the single word OK.' }], { signal, nonStream: true }),
      { timeoutMs, label: ep.displayName }
    );
    const ms = Math.max(0, clock() - started);
    if (healthStore) healthStore.recordSuccess(ep, purpose, ms);
    return { ok: true, name: ep.displayName, model: ep.model, ms, reply: String(reply || '').trim(), line: `Answered in ${(ms / 1000).toFixed(1)} s` };
  } catch (e) {
    const ms = Math.max(0, clock() - started);
    if (healthStore) healthStore.recordFailure(ep, purpose, ms, e && e.message);
    return { ok: false, name: ep.displayName, model: ep.model, ms, line: ProviderHealthRules.testErrorLine(e && e.message) };
  }
}

module.exports = {
  ProviderRules, HealthStatus, ProviderHealthRules, ModelHealthStore, ProviderStore,
  callWithBudget, testOne, emptyHealth, cleanPurpose,
};
