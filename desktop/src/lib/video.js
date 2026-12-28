'use strict';
// Piece 69: real short video clips through documented provider APIs.
// Same wording as the phone (Video.kt). No fake clips and no placeholder video.

const fs = require('node:fs');
const path = require('node:path');

const PROVIDERS = {
  GEMINI: 'gemini',
  OPENAI: 'openai',
};

const PROVIDER_LIST = [
  { key: PROVIDERS.GEMINI, label: 'Google Gemini / Veo', note: 'Veo predictLongRunning, 5 to 8 seconds, 16:9 720p' },
  { key: PROVIDERS.OPENAI, label: 'OpenAI-compatible video (Sora shape)', note: 'POST /videos then poll GET /videos/{id}, 4, 8 or 12 seconds' },
];

const RULES = {
  NO_PROVIDER: 'no video provider set up',
  PROGRESS: 'making the clip now, this takes a minute',
  DONE: 'the clip is ready',
  FAILED: 'the clip failed',
  REFUSED: 'this video provider key has no video access',
  ABL_OFF: 'Abliterated mode: video is off and no video provider is called',
  ABL_BODY: 'No video provider is used in Abliterated mode. Clips are only made in Normal mode.',
  ONE_AT_A_TIME: 'one clip at a time per bot',
  LIMIT_LINE: 'This bot is already making a clip. One clip at a time per bot unless you raise the limit in Settings.',
  MAX_LINE: 'Max 8 seconds for Google Gemini / Veo, 12 seconds for OpenAI-compatible video.',
  COST_UNKNOWN: 'Cost: not reported by provider',
  NO_PROMPT: 'Error: make_video needs a prompt that describes the clip.',
  NO_SOURCE: 'Error: that source picture is not in Rook\'s folder.',
  CAP_LINE: 'One clip at a time per bot unless you change it in Settings.',
  UNAVAILABLE: 'Video encryption is unavailable on this machine. Nothing was stored.',
  LIBRARY_OFF: 'Library is off in Abliterated mode.',
};

const GEMINI_MODEL = 'veo-2.0-generate-001';
const OPENAI_MODEL = 'sora-2';
const GEMINI_MAX_SECONDS = 8;
const GEMINI_MIN_SECONDS = 5;
const OPENAI_MAX_SECONDS = 12;
const OPENAI_SECONDS = [4, 8, 12];
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

function oneLine(text, max = 160) {
  const clean = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const end = cut.lastIndexOf(' ');
  return cut.slice(0, end > max / 2 ? end : max).trimEnd().replace(/[.,;:]+$/, '') + '…';
}

function cleanPrompt(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, 2000);
}

function providerLabel(key) {
  const p = PROVIDER_LIST.find((x) => x.key === key);
  return p ? p.label : '';
}

function normalizeProvider(key) {
  const k = String(key || '').trim().toLowerCase();
  return k === PROVIDERS.GEMINI || k === PROVIDERS.OPENAI ? k : '';
}

function defaultModel(provider) {
  return normalizeProvider(provider) === PROVIDERS.GEMINI ? GEMINI_MODEL : OPENAI_MODEL;
}

function defaultBaseUrl(provider) {
  return normalizeProvider(provider) === PROVIDERS.OPENAI ? 'https://api.openai.com/v1' : 'https://generativelanguage.googleapis.com/v1beta';
}

function normalizeLimit(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(5, n);
}

function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const provider = normalizeProvider(s.provider);
  return {
    provider,
    key: String(s.key || '').trim(),
    baseUrl: String(s.baseUrl || '').trim().replace(/\/+$/, '') || (provider ? defaultBaseUrl(provider) : ''),
    model: String(s.model || '').trim() || (provider ? defaultModel(provider) : ''),
    perBotLimit: normalizeLimit(s.perBotLimit),
  };
}

function maxSecondsFor(provider) {
  return normalizeProvider(provider) === PROVIDERS.GEMINI ? GEMINI_MAX_SECONDS : OPENAI_MAX_SECONDS;
}

function minSecondsFor(provider) {
  return normalizeProvider(provider) === PROVIDERS.GEMINI ? GEMINI_MIN_SECONDS : 4;
}

function sizeFor(provider) {
  return normalizeProvider(provider) === PROVIDERS.GEMINI ? '16:9 · 720p' : '1280x720';
}

/** Seconds sent to the API. Gemini accepts 5 to 8; Sora accepts 4, 8 or 12. */
function planSeconds(provider, requested) {
  const p = normalizeProvider(provider);
  const raw = Math.round(Number(requested));
  const n = Number.isFinite(raw) && raw > 0 ? raw : 5;
  if (p === PROVIDERS.GEMINI) return Math.max(GEMINI_MIN_SECONDS, Math.min(GEMINI_MAX_SECONDS, n));
  return OPENAI_SECONDS.reduce((best, x) => (Math.abs(x - n) < Math.abs(best - n) ? x : best), OPENAI_SECONDS[0]);
}

function limitLine(settings) {
  const s = normalizeSettings(settings);
  const n = s.perBotLimit;
  return `Max ${maxSecondsFor(s.provider || PROVIDERS.GEMINI)} seconds · ${n} clip${n === 1 ? '' : 's'} at a time per bot`;
}

function lengthLine(seconds) {
  const n = Math.max(1, Math.round(Number(seconds) || 0));
  return `${n} second${n === 1 ? '' : 's'}`;
}

function costFrom(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const direct = obj.cost != null ? obj.cost : obj.cost_usd != null ? obj.cost_usd : obj.estimatedCost != null ? obj.estimatedCost : obj.estimated_cost != null ? obj.estimated_cost : null;
  let v = direct;
  if (v == null && obj.usage && typeof obj.usage === 'object') v = obj.usage.cost != null ? obj.usage.cost : obj.usage.cost_usd;
  if (v == null && obj.billing && typeof obj.billing === 'object') v = obj.billing.cost != null ? obj.billing.cost : obj.billing.estimated_cost;
  if (v == null || v === '') return '';
  if (typeof v === 'object') {
    const amount = v.amount != null ? v.amount : v.value;
    const currency = v.currency || 'USD';
    if (amount == null || amount === '') return '';
    return `Cost: ${amount} ${currency}`.trim();
  }
  return `Cost: ${String(v).trim()}`.slice(0, 120);
}

function costLineFor(cost) {
  return String(cost || '').trim() || RULES.COST_UNKNOWN;
}

function cardLine(status, error) {
  if (status === 'queued' || status === 'running') return RULES.PROGRESS;
  if (status === 'done') return RULES.DONE;
  if (status === 'failed') return error ? oneLine(error) : RULES.FAILED;
  return String(status || '');
}

function statusWord(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (['queued', 'pending', 'submitted', 'starting'].includes(s)) return 'queued';
  if (['running', 'in_progress', 'processing', 'started'].includes(s)) return 'running';
  if (['done', 'completed', 'complete', 'succeeded', 'success'].includes(s)) return 'done';
  if (['failed', 'failure', 'error', 'cancelled', 'canceled', 'rejected'].includes(s)) return 'failed';
  return '';
}

function isRefusalStatus(status) {
  return status === 401 || status === 403;
}

function isRefusalText(text) {
  const t = String(text || '').toLowerCase();
  return /no video access|not allowed to use|not authorized|permission denied|does not have permission|video.*not.*(enabled|available)|does not have access|unauthorized|invalid api key|api key.*(invalid|not valid)/.test(t);
}

function providerError(json, fallback, status) {
  if (json && typeof json === 'object') {
    const e = json.error;
    if (e && typeof e === 'object') return oneLine(e.message || e.status || e.code || fallback || 'provider error');
    if (typeof e === 'string' && e.trim()) return oneLine(e);
    if (json.message) return oneLine(json.message);
    if (json.detail) return oneLine(typeof json.detail === 'string' ? json.detail : JSON.stringify(json.detail));
  }
  return oneLine(fallback || `provider returned HTTP ${status || 'error'}`);
}

function looksLikeVideo(bytes, mime) {
  if (!bytes || bytes.length < 16) return false;
  const mp4 = bytes.length > 12 && bytes.slice(4, 8).toString('ascii') === 'ftyp';
  const webm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const quick = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes.slice(8, 12).toString('ascii') === 'AVI ';
  const m = String(mime || '').toLowerCase();
  return mp4 || webm || quick || m === 'video/mp4' || m === 'video/webm';
}

function videoMetaLine({ seconds, size, provider, bytes }) {
  const n = Math.round(Number(seconds) || 0);
  const bits = [lengthLine(n), String(size || ''), providerLabel(provider) || String(provider || '')];
  if (Number(bytes) > 0) {
    const b = Number(bytes);
    bits.push(b >= 1024 * 1024 ? (b / (1024 * 1024)).toFixed(1) + ' MB' : (b / 1024).toFixed(1) + ' KB');
  }
  return bits.filter(Boolean).join(' · ');
}

function buildSubmit(settings, { prompt, seconds, size, source } = {}) {
  const s = normalizeSettings(settings);
  const p = s.provider;
  if (!p || !s.key) return { ok: false, kind: 'no_provider', line: RULES.NO_PROVIDER, error: RULES.NO_PROVIDER };
  if (p === PROVIDERS.GEMINI) {
    const model = s.model || GEMINI_MODEL;
    const base = (s.baseUrl || defaultBaseUrl(p)).replace(/\/+$/, '');
    const url = `${base}/models/${encodeURIComponent(model)}:predictLongRunning`;
    const instance = { prompt };
    if (source && source.bytes) instance.image = { imageBytes: Buffer.from(source.bytes).toString('base64'), mimeType: source.mime || 'image/jpeg' };
    const body = {
      instances: [instance],
      parameters: { aspectRatio: String(size || '').startsWith('9:16') ? '9:16' : '16:9', durationSeconds: Number(seconds) || 5 },
    };
    return { ok: true, provider: p, url, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.key }, body: JSON.stringify(body), model, size: String(size || '').startsWith('9:16') ? '9:16 · 720p' : '16:9 · 720p' };
  }
  const base = (s.baseUrl || defaultBaseUrl(p)).replace(/\/+$/, '');
  const url = `${base}/videos`;
  const model = s.model || OPENAI_MODEL;
  const headers = { Authorization: `Bearer ${s.key}` };
  if (source && source.bytes) {
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', prompt);
    form.append('seconds', String(Number(seconds) || 4));
    form.append('size', '1280x720');
    form.append('input_reference', new Blob([source.bytes], { type: source.mime || 'image/jpeg' }), source.name || 'source.jpg');
    return { ok: true, provider: p, url, headers, body: form, model, size: '1280x720' };
  }
  headers['Content-Type'] = 'application/json';
  const body = { model, prompt, seconds: String(Number(seconds) || 4), size: '1280x720' };
  return { ok: true, provider: p, url, headers, body: JSON.stringify(body), model, size: '1280x720' };
}

function parseSubmit(provider, json) {
  if (!json || typeof json !== 'object') return { ok: false, error: 'The provider returned an empty response.' };
  const p = normalizeProvider(provider);
  if (p === PROVIDERS.GEMINI) {
    if (json.error) return { ok: false, error: providerError(json, 'provider error') };
    if (!json.name) return { ok: false, error: 'The provider did not return an operation name.' };
    return { ok: true, operationId: String(json.name), status: json.done ? 'done' : 'queued', response: json };
  }
  if (json.error) return { ok: false, error: providerError(json, 'provider error') };
  if (!json.id) return { ok: false, error: 'The provider did not return a video id.' };
  const raw = statusWord(json.status);
  if (!raw) return { ok: false, error: `The provider reported an unknown status: ${oneLine(json.status || 'blank')}` };
  return { ok: true, operationId: String(json.id), status: raw, response: json, errorText: raw === 'failed' ? providerError(json, 'the provider failed the clip') : '' };
}

function buildPoll(settings, video) {
  const s = normalizeSettings(settings);
  const p = s.provider;
  if (!p || !s.key) return { ok: false, kind: 'no_provider', line: RULES.NO_PROVIDER, error: RULES.NO_PROVIDER };
  if (p === PROVIDERS.GEMINI) {
    const base = (s.baseUrl || defaultBaseUrl(p)).replace(/\/+$/, '');
    const name = String(video.operationId || '').replace(/^\/+/, '');
    return { ok: true, provider: p, url: `${base}/${name}`, headers: { 'x-goog-api-key': s.key } };
  }
  const base = (s.baseUrl || defaultBaseUrl(p)).replace(/\/+$/, '');
  return { ok: true, provider: p, url: `${base}/videos/${encodeURIComponent(String(video.operationId || ''))}`, headers: { Authorization: `Bearer ${s.key}` } };
}

function parsePoll(provider, json) {
  if (!json || typeof json !== 'object') return { ok: false, error: 'The provider returned an empty response.' };
  const p = normalizeProvider(provider);
  if (p === PROVIDERS.GEMINI) {
    if (json.error) return { ok: false, done: false, failed: true, error: providerError(json, 'provider error') };
    const resp = json.response || {};
    const samples = (resp.generateVideoResponse && resp.generateVideoResponse.generatedSamples) || resp.generatedVideos || resp.videos || [];
    const sample = Array.isArray(samples) ? samples[0] : null;
    const vid = sample && (sample.video || sample);
    const uri = vid && (vid.uri || vid.videoUri || vid.gcsUri);
    const b64 = vid && (vid.bytesBase64Encoded || vid.videoBytes);
    const done = json.done === true || !!uri || !!b64;
    if (!done) {
      const progress = json.metadata && (json.metadata.progressPercent != null ? json.metadata.progressPercent : json.metadata.progress_percent);
      return { ok: true, done: false, status: 'running', progress: progress == null ? null : Number(progress), cost: costFrom(json), error: '' };
    }
    if (!uri && !b64) return { ok: false, done: false, failed: true, error: 'The provider said the clip was done but returned no video.' };
    return { ok: true, done: true, status: 'done', uri: uri || '', base64: b64 || '', cost: costFrom(json), error: '' };
  }
  const status = statusWord(json.status);
  if (json.error || status === 'failed') {
    return { ok: true, done: false, failed: true, status: 'failed', error: providerError(json, 'the provider failed the clip'), cost: costFrom(json) };
  }
  if (!status) return { ok: false, error: `The provider reported an unknown status: ${oneLine(json.status || 'blank')}` };
  return { ok: true, done: status === 'done', failed: false, status, progress: json.progress == null ? null : Number(json.progress), cost: costFrom(json), error: '' };
}

function buildDownload(settings, video) {
  const s = normalizeSettings(settings);
  const p = s.provider;
  if (p === PROVIDERS.GEMINI) {
    if (!video.downloadUrl) return { ok: false, error: 'The provider did not return a video download link.' };
    return { ok: true, provider: p, url: video.downloadUrl, headers: { 'x-goog-api-key': s.key } };
  }
  const base = (s.baseUrl || defaultBaseUrl(p)).replace(/\/+$/, '');
  return { ok: true, provider: p, url: `${base}/videos/${encodeURIComponent(String(video.operationId || ''))}/content`, headers: { Authorization: `Bearer ${s.key}` } };
}

async function readJson(res) {
  const text = await res.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch (e) { return { error: { message: text.slice(0, 300) } }; }
}

async function httpJson(fetchImpl, url, { method = 'GET', headers = {}, body = null, timeoutMs = 60000 } = {}) {
  const opts = { method, headers };
  if (body != null) opts.body = body;
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) opts.signal = AbortSignal.timeout(timeoutMs);
  let res;
  try { res = await fetchImpl(url, opts); } catch (e) { return { ok: false, status: 0, error: oneLine((e && e.name === 'TimeoutError') ? 'The video provider took too long to answer.' : 'Could not reach the video provider: ' + (e && e.message ? e.message : 'network error')) }; }
  const json = await readJson(res);
  if (!res.ok) return { ok: false, status: res.status, error: providerError(json, `provider returned HTTP ${res.status}`, res.status), json };
  return { ok: true, status: res.status, json };
}

function normalizeVideo(raw) {
  const v = raw && typeof raw === 'object' ? raw : {};
  return {
    provider: normalizeProvider(v.provider),
    model: String(v.model || ''),
    operationId: String(v.operationId || ''),
    status: ['queued', 'running', 'done', 'failed'].includes(String(v.status)) ? String(v.status) : 'queued',
    progress: v.progress == null || !Number.isFinite(Number(v.progress)) ? null : Number(v.progress),
    seconds: Math.max(1, Math.round(Number(v.seconds) || 5)),
    size: String(v.size || ''),
    baseUrl: String(v.baseUrl || ''),
    downloadUrl: String(v.downloadUrl || ''),
    cost: String(v.cost || ''),
    file: String(v.file || ''),
    filePath: String(v.filePath || ''),
    libraryId: String(v.libraryId || ''),
    saved: !!v.saved,
    error: String(v.error || ''),
    sourceName: String(v.sourceName || ''),
    startedAt: Number(v.startedAt) || 0,
    updatedAt: Number(v.updatedAt) || 0,
  };
}

/** Small encrypted JSON store for the video provider settings. The key is never kept in memory.json. */
class VideoSettingsStore {
  constructor({ file, cipher = null, clock = () => Date.now() } = {}) {
    this.file = file;
    this.cipher = cipher;
    this.clock = clock;
  }
  available() {
    if (!this.cipher) return true;
    try { return this.cipher.available() === true; } catch (e) { return false; }
  }
  readRaw() {
    try {
      if (!this.file || !fs.existsSync(this.file)) return {};
      const o = JSON.parse(fs.readFileSync(this.file, 'utf8') || '{}');
      return o && typeof o === 'object' ? o : {};
    } catch (e) { return {}; }
  }
  load() {
    const o = this.readRaw();
    let key = '';
    if (o.keyEnc && this.cipher) {
      try { key = this.cipher.decrypt(o.keyEnc); } catch (e) { key = ''; }
    } else if (o.key && !this.cipher) key = String(o.key);
    return normalizeSettings({ ...o, key });
  }
  state() {
    if (!this.available()) return { ok: false, available: false, line: RULES.UNAVAILABLE, provider: '', providerLabel: '', hasKey: false, keyHint: '', baseUrl: '', model: '', perBotLimit: 1, providers: PROVIDER_LIST, rules: RULES, maxLine: limitLine({}), maxSeconds: GEMINI_MAX_SECONDS };
    const s = this.load();
    const state = {
      ok: true, available: true,
      provider: s.provider, providerLabel: providerLabel(s.provider), hasKey: !!s.key, keyHint: s.key ? `ends in ${s.key.slice(-4)}` : '',
      baseUrl: s.baseUrl, model: s.model || (s.provider ? defaultModel(s.provider) : ''), perBotLimit: s.perBotLimit,
      providers: PROVIDER_LIST, rules: RULES, maxSeconds: maxSecondsFor(s.provider || PROVIDERS.GEMINI),
      maxLine: limitLine({ provider: s.provider || PROVIDERS.GEMINI, perBotLimit: s.perBotLimit }),
      costLine: RULES.COST_UNKNOWN,
    };
    state.line = s.provider && s.key ? `${providerLabel(s.provider)} · key set (${state.keyHint})` : s.provider && !s.key ? `${providerLabel(s.provider)} · paste a key to make clips` : RULES.NO_PROVIDER;
    return state;
  }
  save(payload = {}) {
    if (!this.available()) return { ok: false, error: RULES.UNAVAILABLE };
    const cur = this.load();
    const providerRaw = Object.prototype.hasOwnProperty.call(payload, 'provider') ? payload.provider : cur.provider;
    const provider = normalizeProvider(providerRaw);
    const clearKey = payload.clearKey === true;
    const newKey = typeof payload.key === 'string' ? payload.key.trim() : '';
    const key = clearKey ? '' : (newKey || cur.key);
    const baseUrl = Object.prototype.hasOwnProperty.call(payload, 'baseUrl') ? String(payload.baseUrl || '').trim().replace(/\/+$/, '') : cur.baseUrl;
    const model = Object.prototype.hasOwnProperty.call(payload, 'model') ? String(payload.model || '').trim() : cur.model;
    const perBotLimit = normalizeLimit(Object.prototype.hasOwnProperty.call(payload, 'perBotLimit') ? payload.perBotLimit : cur.perBotLimit);
    const next = normalizeSettings({ provider, key, baseUrl: baseUrl || (provider ? defaultBaseUrl(provider) : ''), model: model || (provider ? defaultModel(provider) : ''), perBotLimit });
    const out = { provider: next.provider, baseUrl: next.baseUrl, model: next.model, perBotLimit: next.perBotLimit, updatedAt: this.clock() };
    if (next.key && this.cipher) out.keyEnc = this.cipher.encrypt(next.key);
    else if (next.key) out.key = next.key;
    try {
      if (this.file) {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = this.file + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(out, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, this.file);
      }
    } catch (e) { return { ok: false, error: 'Could not save the video settings.' }; }
    return { ok: true, state: this.state() };
  }
}

class VideoService {
  constructor({ settingsStore, runQueue, files, memory = null, libraryAdd = null, fetchImpl = fetch, clock = () => Date.now(), mode = () => 'NORMAL', onEvent = null } = {}) {
    this.settingsStore = settingsStore;
    this.runQueue = runQueue;
    this.files = files;
    this.memory = memory;
    this.libraryAdd = libraryAdd;
    this.fetchImpl = fetchImpl;
    this.clock = clock;
    this.mode = mode;
    this.onEvent = onEvent;
    this.polling = false;
  }

  emit(ev) { try { if (this.onEvent) this.onEvent(ev); } catch (e) { /* UI event must not break polling */ } }

  cardFromRow(row, extra = {}) {
    const v = normalizeVideo(row && row.video);
    const status = v.status;
    return {
      type: 'videoCard', jobId: Number(row && row.id) || 0, botId: Number(row && row.botId) || 1,
      prompt: String((row && row.prompt) || ''), provider: v.provider, providerLabel: providerLabel(v.provider),
      size: v.size, seconds: v.seconds, lengthLine: lengthLine(v.seconds),
      status, statusLabel: status,
      line: cardLine(status, v.error), voiceLine: cardLine(status, v.error),
      error: v.error, costLine: costLineFor(v.cost), maxLine: limitLine({ provider: v.provider || PROVIDERS.GEMINI, perBotLimit: this.settingsStore.load().perBotLimit }),
      file: v.file || '', filePath: v.filePath || '', libraryId: v.libraryId || '', saved: v.saved,
      progress: v.progress == null ? null : v.progress, ...extra,
    };
  }

  blockedCard(job = {}, out = {}) {
    const kind = String((out && out.kind) || 'no_provider');
    const line = kind === 'no_provider' ? RULES.NO_PROVIDER : kind === 'refused' ? RULES.REFUSED : kind === 'abliterated' ? RULES.ABL_OFF : oneLine((out && (out.line || out.text)) || RULES.FAILED);
    const st = this.settingsStore.load();
    const provider = st.provider || '';
    const secs = planSeconds(provider || PROVIDERS.GEMINI, job.seconds || 5);
    return {
      type: 'videoCard', jobId: 0, botId: Number(job.botId) || 1,
      prompt: cleanPrompt(job.prompt) || 'Video clip', provider, providerLabel: providerLabel(provider),
      size: provider ? sizeFor(provider) : '', seconds: secs, lengthLine: lengthLine(secs),
      status: kind === 'abliterated' ? 'abliterated' : 'blocked', statusLabel: kind,
      line, voiceLine: line, error: '', costLine: RULES.COST_UNKNOWN,
      maxLine: limitLine({ provider: provider || PROVIDERS.GEMINI, perBotLimit: st.perBotLimit }),
      missingProvider: kind === 'no_provider', abliterated: kind === 'abliterated', refused: kind === 'refused',
      file: '', filePath: '', libraryId: '', saved: false, progress: null,
    };
  }

  activeForBot(botId) {
    return this.runQueue.rows().filter((r) => r.kind === 'video' && Number(r.botId) === Number(botId || 1) && (r.status === 'queued' || r.status === 'running'));
  }

  async start({ botId = 1, botName = 'Rook', prompt, seconds, sourceName = '', sourceBytes = null, sourceMime = '' } = {}) {
    if (this.mode() === 'ABLITERATED') return { ok: false, kind: 'abliterated', line: RULES.ABL_OFF, text: RULES.ABL_OFF, card: this.blockedCard({ prompt, seconds, botId }, { kind: 'abliterated' }) };
    const clean = cleanPrompt(prompt);
    if (!clean) return { ok: false, kind: 'error', line: RULES.NO_PROMPT, text: RULES.NO_PROMPT };
    const st = this.settingsStore.load();
    if (!st.provider || !st.key) return { ok: false, kind: 'no_provider', line: RULES.NO_PROVIDER, text: RULES.NO_PROVIDER, card: this.blockedCard({ prompt: clean, seconds, botId }, { kind: 'no_provider' }) };
    const limit = normalizeLimit(st.perBotLimit);
    if (this.activeForBot(botId).length >= limit) return { ok: false, kind: 'limit', line: RULES.LIMIT_LINE, text: RULES.LIMIT_LINE, card: this.blockedCard({ prompt: clean, seconds, botId }, { kind: 'limit', line: RULES.LIMIT_LINE }) };
    const provider = st.provider;
    const secs = planSeconds(provider, seconds);
    const size = sizeFor(provider);
    let source = null;
    if (sourceName) {
      const found = this.files && this.files.find ? this.files.find(sourceName) : null;
      if (!found) return { ok: false, kind: 'error', line: RULES.NO_SOURCE, text: RULES.NO_SOURCE, card: this.blockedCard({ prompt: clean, seconds, botId }, { kind: 'error', line: RULES.NO_SOURCE }) };
      let bytes = sourceBytes;
      if (!bytes) { try { bytes = fs.readFileSync(found); } catch (e) { return { ok: false, kind: 'error', line: RULES.NO_SOURCE, text: RULES.NO_SOURCE, card: this.blockedCard({ prompt: clean, seconds, botId }, { kind: 'error', line: RULES.NO_SOURCE }) }; } }
      if (!bytes || !bytes.length) return { ok: false, kind: 'error', line: RULES.NO_SOURCE, text: RULES.NO_SOURCE, card: this.blockedCard({ prompt: clean, seconds, botId }, { kind: 'error', line: RULES.NO_SOURCE }) };
      const ext = path.extname(found).slice(1).toLowerCase();
      source = { name: path.basename(found), bytes, mime: sourceMime || (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg') };
    }
    const req = buildSubmit({ ...st, baseUrl: provider === PROVIDERS.OPENAI ? (st.baseUrl || defaultBaseUrl(provider)) : defaultBaseUrl(provider) }, { prompt: clean, seconds: secs, size, source });
    if (!req.ok) return { ok: false, kind: req.kind || 'no_provider', line: req.line || RULES.NO_PROVIDER, text: req.line || RULES.NO_PROVIDER };
    const out = await httpJson(this.fetchImpl, req.url, { method: 'POST', headers: req.headers, body: req.body, timeoutMs: 90000 });
    if (!out.ok) {
      const refused = isRefusalStatus(out.status) || isRefusalText(out.error);
      const line = refused ? RULES.REFUSED : oneLine(out.error);
      return { ok: false, kind: refused ? 'refused' : 'error', line, text: refused ? `${RULES.REFUSED}: ${line}` : `Error: ${line}`, card: this.blockedCard({ prompt: clean, seconds, botId }, { kind: refused ? 'refused' : 'error', line }) };
    }
    const parsed = parseSubmit(provider, out.json);
    if (!parsed.ok) {
      const refused = isRefusalText(parsed.error);
      const line = refused ? RULES.REFUSED : oneLine(parsed.error);
      return { ok: false, kind: refused ? 'refused' : 'error', line, text: refused ? RULES.REFUSED : `Error: ${line}`, card: this.blockedCard({ prompt: clean, seconds, botId }, { kind: refused ? 'refused' : 'error', line }) };
    }
    if (parsed.status === 'failed') {
      const refused = isRefusalText(parsed.errorText);
      const line = refused ? RULES.REFUSED : oneLine(parsed.errorText);
      return { ok: false, kind: refused ? 'refused' : 'error', line, text: `Error: ${line}`, card: this.blockedCard({ prompt: clean, seconds, botId }, { kind: refused ? 'refused' : 'error', line }) };
    }
    const cost = costFrom(parsed.response) || costFrom(parsed.response && parsed.response.response);
    const now = this.clock();
    const row = this.runQueue.add({ botId, botName, prompt: clean, source: 'video', startedAt: now, kind: 'video', status: parsed.status === 'done' ? 'running' : parsed.status, video: normalizeVideo({ provider, model: req.model, operationId: parsed.operationId, status: parsed.status, seconds: secs, size: req.size, baseUrl: provider === PROVIDERS.GEMINI ? '' : (st.baseUrl || defaultBaseUrl(provider)), cost, sourceName: source ? source.name : '', startedAt: now, updatedAt: now }) });
    const card = this.cardFromRow(row, { requestedSeconds: Math.round(Number(seconds) || secs), maxSeconds: maxSecondsFor(provider), maxLengthLine: `Max ${maxSecondsFor(provider)} seconds`, preStartLine: `${lengthLine(secs)} · ${req.size} · ${providerLabel(provider)} · ${costLineFor(cost)}` });
    return { ok: true, kind: 'video', rowId: row.id, card, line: RULES.PROGRESS, text: `${RULES.PROGRESS}. ${lengthLine(secs)} · ${req.size} · ${providerLabel(provider)} · ${costLineFor(cost)}. The clip will land in the Library.` };
  }

  async pollRow(row) {
    const v = normalizeVideo(row && row.video);
    const st = this.settingsStore.load();
    const settingsForPoll = { ...st, provider: v.provider || st.provider, baseUrl: v.baseUrl || st.baseUrl, model: v.model || st.model };
    if (!settingsForPoll.provider || !settingsForPoll.key) {
      const line = RULES.NO_PROVIDER;
      const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
      this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
      return next;
    }
    const req = buildPoll(settingsForPoll, v);
    const out = await httpJson(this.fetchImpl, req.url, { method: 'GET', headers: req.headers, timeoutMs: 60000 });
    if (!out.ok) {
      const refused = isRefusalStatus(out.status) || isRefusalText(out.error);
      if (refused) {
        const line = RULES.REFUSED;
        const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
        this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
        return next;
      }
      // A temporary network error does not kill the job; it retries on the next poll.
      const next = this.runQueue.update(row.id, { lastNote: oneLine(out.error), video: { ...v, updatedAt: this.clock() } });
      return next;
    }
    const parsed = parsePoll(v.provider, out.json);
    if (!parsed.ok) {
      const line = oneLine(parsed.error);
      const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
      this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
      return next;
    }
    const cost = parsed.cost || v.cost;
    if (parsed.failed) {
      const refused = isRefusalText(parsed.error);
      const line = refused ? RULES.REFUSED : oneLine(parsed.error || RULES.FAILED);
      const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, cost, updatedAt: this.clock() } });
      this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
      return next;
    }
    if (!parsed.done) {
      const next = this.runQueue.update(row.id, { status: 'running', lastNote: RULES.PROGRESS, video: { ...v, status: parsed.status || 'running', progress: parsed.progress == null ? v.progress : parsed.progress, cost, updatedAt: this.clock() } });
      this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
      return next;
    }
    // Done: fetch the real bytes, check the video signature, save and record in this bot's Library.
    let bytes = null;
    let mime = 'video/mp4';
    if (parsed.base64) {
      try { bytes = Buffer.from(parsed.base64, 'base64'); } catch (e) { bytes = null; }
    } else {
      const dl = buildDownload(settingsForPoll, { ...v, downloadUrl: parsed.uri || '' });
      if (!dl.ok) {
        const next = this.runQueue.update(row.id, { status: 'failed', result: oneLine(dl.error), finishedAt: this.clock(), video: { ...v, status: 'failed', error: oneLine(dl.error), updatedAt: this.clock() } });
        this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
        return next;
      }
      const dlUrl = dl.url + (dl.provider === PROVIDERS.GEMINI && !/[?&]key=/.test(dl.url) && dl.headers['x-goog-api-key'] ? '' : '');
      let res;
      try { res = await this.fetchImpl(dlUrl, { headers: dl.headers }); } catch (e) {
        const line = 'Could not download the clip: ' + (e && e.message ? e.message : 'network error');
        const next = this.runQueue.update(row.id, { status: 'failed', result: oneLine(line), finishedAt: this.clock(), video: { ...v, status: 'failed', error: oneLine(line), updatedAt: this.clock() } });
        this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
        return next;
      }
      if (!res.ok) {
        const line = res.status === 401 || res.status === 403 ? RULES.REFUSED : `Could not download the clip (HTTP ${res.status}).`;
        const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
        this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
        return next;
      }
      const ct = String(res.headers && res.headers.get ? res.headers.get('content-type') : '') || '';
      if (/json|text\/html/i.test(ct)) {
        const line = 'The provider did not return a video file.';
        const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
        this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
        return next;
      }
      try { bytes = Buffer.from(await res.arrayBuffer()); } catch (e) { bytes = null; }
      mime = /webm/i.test(ct) ? 'video/webm' : 'video/mp4';
    }
    if (!bytes || !bytes.length) {
      const line = 'The provider returned an empty video file.';
      const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
      this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
      return next;
    }
    if (bytes.length > MAX_VIDEO_BYTES) {
      const line = 'That clip is too large to save (over 100 MB).';
      const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
      this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
      return next;
    }
    if (!looksLikeVideo(bytes, mime)) {
      const line = 'The provider did not return a real video file. No clip was saved.';
      const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
      this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
      return next;
    }
    const ext = mime === 'video/webm' ? 'webm' : 'mp4';
    const baseName = `clip-${row.id}-${v.provider}.${ext}`;
    const saved = this.files && this.files.saveVideoBytes ? this.files.saveVideoBytes(baseName, bytes) : { ok: false, message: 'Could not save the clip.' };
    if (!saved.ok) {
      const line = oneLine(saved.message || 'Could not save the clip.');
      const next = this.runQueue.update(row.id, { status: 'failed', result: line, finishedAt: this.clock(), video: { ...v, status: 'failed', error: line, updatedAt: this.clock() } });
      this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
      return next;
    }
    const savedName = path.basename(saved.file);
    const now = this.clock();
    const preview = videoMetaLine({ seconds: v.seconds, size: v.size, provider: v.provider, bytes: bytes.length });
    let libraryId = '';
    try {
      const item = this.libraryAdd ? await this.libraryAdd({ botId: row.botId, kind: 'video', title: cleanPrompt(row.prompt) || 'Video clip', ref: savedName, preview, createdAt: now, source: 'video', bytes: bytes.length, mime, chatTitle: row.botName || 'Rook', turnText: row.prompt || '' }) : null;
      if (item && item.id != null) libraryId = String(item.id);
    } catch (e) { libraryId = ''; }
    const doneText = `Made a ${lengthLine(v.seconds)} video of ${cleanPrompt(row.prompt)} with ${providerLabel(v.provider)}. Saved to the Library.`;
    const next = this.runQueue.update(row.id, { status: 'done', result: doneText, finishedAt: now, lastNote: RULES.DONE, video: { ...v, status: 'done', cost, file: savedName, filePath: saved.file, libraryId, saved: true, error: '', updatedAt: now } });
    this.emit({ type: 'videoUpdate', card: this.cardFromRow(next) });
    return next;
  }

  async pollAll() {
    if (this.polling || this.mode() === 'ABLITERATED') return [];
    this.polling = true;
    const changed = [];
    try {
      const rows = this.runQueue.rows().filter((r) => r.kind === 'video' && (r.status === 'queued' || r.status === 'running'));
      for (const row of rows) {
        try { changed.push(await this.pollRow(row)); } catch (e) { /* keep polling next time */ }
      }
    } finally { this.polling = false; }
    return changed;
  }

  rows() {
    return this.runQueue.rows().filter((r) => r.kind === 'video').map((r) => this.cardFromRow(r));
  }
}

module.exports = {
  PROVIDERS, PROVIDER_LIST, RULES, GEMINI_MODEL, OPENAI_MODEL, GEMINI_MAX_SECONDS, OPENAI_MAX_SECONDS, OPENAI_SECONDS, MAX_VIDEO_BYTES,
  oneLine, cleanPrompt, providerLabel, normalizeProvider, defaultModel, defaultBaseUrl, normalizeLimit, normalizeSettings, maxSecondsFor, minSecondsFor, sizeFor, planSeconds, limitLine, lengthLine, costFrom, costLineFor, cardLine, statusWord, isRefusalStatus, isRefusalText, providerError, looksLikeVideo, videoMetaLine,
  buildSubmit, parseSubmit, buildPoll, parsePoll, buildDownload, readJson, httpJson, normalizeVideo, VideoSettingsStore, VideoService,
};
