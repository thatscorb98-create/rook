'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const Fallback = require('../src/lib/fallback');
const Models = require('../src/lib/models');
const MC = require('../src/lib/models-center');
const { ProviderRules, ProviderStore, ModelHealthStore, ProviderHealthRules, callWithBudget, testOne, HealthStatus } = MC;

function fakeCipher({ available = true } = {}) {
  const map = new Map();
  let n = 0;
  return {
    available: () => available,
    encrypt: (plain) => { const key = 'enc:' + (++n); map.set(key, 'magic:' + Buffer.from(String(plain)).toString('base64')); return key; },
    decrypt: (enc) => { const v = map.get(enc); if (!v) throw new Error('bad ciphertext'); return Buffer.from(v.slice(6), 'base64').toString('utf8'); },
  };
}

function builtins() {
  return [
    { provider: 'gemini', displayName: 'Gemini', baseUrl: 'https://g', key: 'bg', model: 'gm' },
    { provider: 'nvidia', displayName: 'NVIDIA', baseUrl: 'https://n', key: 'bn', model: 'nm' },
    { provider: 'kitani', displayName: 'Kitani', baseUrl: 'https://k', key: 'bk', model: 'km' },
  ];
}

test('provider validation messages and https only', () => {
  assert.equal(ProviderRules.validateBaseUrl('http://x.com'), 'Base URL must start with https://.');
  assert.equal(ProviderRules.validateBaseUrl(''), 'Base URL is required.');
  assert.equal(ProviderRules.validateBaseUrl('https://'), 'Base URL is not a valid web address.');
  assert.equal(ProviderRules.validateName(''), 'Name is required.');
  assert.equal(ProviderRules.validateModel(''), 'Model name is required.');
  assert.equal(ProviderRules.validate('P', 'https://api.example.com/v1', 'm', '', true), 'API key is required.');
  assert.equal(ProviderRules.validate('P', 'https://api.example.com/v1', 'm', 'key', true), null);
  assert.equal(ProviderRules.validate('P', 'https://api.example.com/v1', 'm', '', false), null);
  assert.equal(ProviderRules.chatUrl('https://api.example.com/v1/'), 'https://api.example.com/v1/chat/completions');
  assert.equal(ProviderRules.maskedKey('sk-secret-1234'), '••••1234');
  assert.equal(ProviderRules.maskedKey(''), '••••');
});

test('provider store encrypts key, masks it, keeps keyEnc out of public list and sync metadata', () => {
  const t = tmpDirs();
  try {
    let now = 100;
    const memoryFile = new M.MemoryFile(t.userData);
    const cipher = fakeCipher();
    const store = new ProviderStore({ memoryFile, cipher, clock: () => now++ });
    const r = store.add({ name: 'My API', baseUrl: 'https://api.example.com/v1', model: 'gpt-test', key: 'sk-super-secret-9' });
    assert.equal(r.ok, true);
    assert.equal(r.provider.keyMasked, '••••et-9');
    assert.equal('key' in r.provider, false);
    assert.equal('keyEnc' in r.provider, false);
    const disk = fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8');
    assert.equal(disk.includes('sk-super-secret-9'), false);
    assert.ok(disk.includes('enc:1'));
    const id = r.provider.id;
    // blank key edit keeps the old encrypted key
    const up = store.update(id, { name: 'My API 2', baseUrl: 'https://api.example.com/v1', model: 'gpt-test-2', key: '' });
    assert.equal(up.ok, true);
    assert.equal(up.provider.keyMasked, '••••et-9');
    assert.equal(store.endpoint(memoryFile.load().providers[0]).key, 'sk-super-secret-9');
    // replaceable key
    const up2 = store.update(id, { name: 'My API 2', baseUrl: 'https://api.example.com/v1', model: 'gpt-test-2', key: 'sk-new-key-7777' });
    assert.equal(up2.ok, true);
    assert.equal(up2.provider.keyMasked, '••••7777');
    assert.equal(store.endpoint(memoryFile.load().providers[0]).key, 'sk-new-key-7777');
    // disabled provider is not in the chain
    store.setEnabled(id, false);
    assert.equal(store.endpoint(memoryFile.load().providers[0]), null);
    store.setEnabled(id, true);
    // delete removes row and key
    assert.equal(store.delete(id).ok, true);
    assert.equal(store.providers().length, 0);
    assert.equal(store.delete(id).error, 'That provider was not found.');
  } finally { t.cleanup(); }
});

test('provider store unavailable stores nothing and returns UNAVAILABLE_LINE', () => {
  const t = tmpDirs();
  try {
    const memoryFile = new M.MemoryFile(t.userData);
    const store = new ProviderStore({ memoryFile, cipher: fakeCipher({ available: false }) });
    const r = store.add({ name: 'P', baseUrl: 'https://api.example.com/v1', model: 'm', key: 'k' });
    assert.equal(r.ok, false);
    assert.equal(r.error, ProviderRules.UNAVAILABLE_LINE);
    assert.equal(memoryFile.load().providers.length, 0);
    assert.deepEqual(store.providers(), []);
    assert.deepEqual(store.withBuiltins(builtins()).map((e) => e.provider), ['gemini', 'nvidia', 'kitani']);
  } finally { t.cleanup(); }
});

test('fallback chain keeps builtins first then enabled custom providers', () => {
  const t = tmpDirs();
  try {
    const memoryFile = new M.MemoryFile(t.userData);
    const store = new ProviderStore({ memoryFile, cipher: fakeCipher(), clock: () => 500 });
    const a = store.add({ name: 'Custom A', baseUrl: 'https://a.example.com/v1', model: 'ma', key: 'ka' }).provider;
    store.add({ name: 'Custom B', baseUrl: 'https://b.example.com/v1', model: 'mb', key: 'kb' });
    const builtinsWithOther = [...builtins().slice(0, 2), { provider: 'other', displayName: 'Other', baseUrl: 'https://o', key: 'o', model: 'om' }, builtins()[2]];
    const chain = store.withBuiltins(builtinsWithOther);
    const order = Fallback.fallbackOrder(chain).map((e) => e.provider);
    assert.deepEqual(order.slice(0, 3), ['gemini', 'nvidia', 'kitani']);
    assert.deepEqual(order.slice(3), ['other', 'custom:' + a.id, 'custom:' + (a.id + 1)]);
    const ep = chain.find((e) => e.provider === 'custom:' + a.id);
    assert.equal(ep.displayName, 'Custom A');
    assert.equal(ep.supportsImages, false);
    assert.equal(ep.model, 'ma');
    // Provider health key is provider|url|model, with the custom:<id> provider.
    assert.equal(Fallback.endpointKey(ep), 'custom:' + a.id + '|https://a.example.com/v1|ma');
  } finally { t.cleanup(); }
});

test('model health: Working, Busy, Out of quota, cooldown after 2 fails, daily fails, avg latency, recent 20', () => {
  const t = tmpDirs();
  try {
    let now = new Date(2026, 11, 27, 10, 0, 0).getTime();
    const health = new ModelHealthStore({ file: path.join(t.userData, 'models-health.json'), clock: () => now });
    const ep = { provider: 'gemini', displayName: 'Gemini', baseUrl: 'https://g', model: 'gm', key: 'k' };
    assert.equal(health.summary(ep, now).label, HealthStatus.NOT_CHECKED);
    health.recordSuccess(ep, 'Chat', 1000);
    now += 1000;
    assert.equal(health.summary(ep, now).label, HealthStatus.WORKING);
    assert.equal(health.summary(ep, now).avgMs, 1000);
    health.recordSuccess(ep, 'Chat', 2000);
    now += 1000;
    assert.equal(health.summary(ep, now).avgMs, 1500);
    health.recordFailure(ep, 'Chat', 500, 'HTTP 500 overloaded');
    now += 1000;
    assert.equal(health.summary(ep, now).label, HealthStatus.BUSY);
    assert.equal(health.summary(ep, now).failsToday, 1);
    health.recordFailure(ep, 'Chat', 500, 'HTTP 500 overloaded');
    now += 1000;
    const s = health.summary(ep, now);
    assert.equal(s.label, HealthStatus.BUSY);
    assert.ok(s.cooldownMs > 0 && s.cooldownMs <= 5 * 60_000);
    assert.equal(s.failsToday, 2);
    // after cooldown it is still Busy because the last call failed, until a success
    now += 5 * 60_000;
    assert.equal(health.summary(ep, now).label, HealthStatus.BUSY);
    health.recordFailure(ep, 'Chat', 500, '429 rate limit');
    assert.equal(health.summary(ep, now).label, HealthStatus.OUT_OF_QUOTA);
    health.recordSuccess(ep, 'Chat', 800);
    assert.equal(health.summary(ep, now).label, HealthStatus.WORKING);
    // next day failsToday resets
    now += 24 * 3600 * 1000;
    assert.equal(health.summary(ep, now).failsToday, 0);
    health.recordActionRetry(ep, 'Chat');
    assert.equal(health.recent()[0].outcome, 'action retry: no tool call');
    for (let i = 0; i < 30; i++) health.recordSuccess(ep, 'Chat', 10);
    assert.equal(health.recent().length, 20);
    assert.equal(health.recent()[0].outcome, 'answered');
    assert.equal('key' in health.recent()[0], false);
  } finally { t.cleanup(); }
});

test('45 second budget cancels a hanging call and testOne records results', async () => {
  const t = tmpDirs();
  try {
    let aborted = false;
    const started = Date.now();
    await assert.rejects(
      () => callWithBudget((signal) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
      }), { timeoutMs: 40, label: 'Gemini' }),
      (e) => e.name === 'TimeoutError' && /Gemini timed out/.test(e.message)
    );
    assert.equal(aborted, true);
    assert.ok(Date.now() - started < 2000);
    const pre = new AbortController();
    pre.abort();
    await assert.rejects(() => callWithBudget(() => new Promise(() => {}), { timeoutMs: 50, signal: pre.signal }), (e) => e.name === 'AbortError');
    const okVal = await callWithBudget(async () => 'OK', { timeoutMs: 1000 });
    assert.equal(okVal, 'OK');
    assert.equal(Fallback.shouldRetrySame(Object.assign(new Error('timed out'), { name: 'TimeoutError' })), false);
    assert.equal(Fallback.shouldRetrySame(new Error('Gemini timed out after 45 s.')), false);

    let now = 5000;
    const health = new ModelHealthStore({ file: path.join(t.userData, 'models-health.json'), clock: () => now });
    const ep = { provider: 'custom:1', displayName: 'My API', baseUrl: 'https://api.example.com/v1', model: 'm', key: 'k' };
    const good = await testOne(ep, {
      chatImpl: async () => { now += 250; return 'OK'; }, healthStore: health, clock: () => now, timeoutMs: 200,
    });
    assert.equal(good.ok, true);
    assert.equal(good.line, 'Answered in 0.3 s');
    assert.equal(health.summary(ep, now).label, HealthStatus.WORKING);
    const bad = await testOne(ep, {
      chatImpl: async () => { throw new Error('HTTP 429 rate limit'); }, healthStore: health, clock: () => now, timeoutMs: 200,
    });
    assert.equal(bad.ok, false);
    assert.match(bad.line, /^Failed: /);
    const recent = health.recent();
    assert.equal(recent[0].purpose, 'Test models');
    assert.equal(recent[0].outcome, 'busy or rate limited');
    assert.equal(recent[0].provider, 'My API');
  } finally { t.cleanup(); }
});

test('desktop Models wiring: version 0.43.0, preload, IPC, renderer and tests present', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.56.0');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  for (const name of ['modelsGet', 'modelsAddProvider', 'modelsUpdateProvider', 'modelsDeleteProvider', 'modelsToggleProvider', 'modelsTest']) {
    assert.ok(preload.includes(name + ':'), 'preload missing ' + name);
    assert.ok(main.includes("ipcMain.handle('rook:" + name), 'main missing ' + name);
  }
  assert.ok(html.includes('data-view="hub-ai"'));
  const nav = require('../src/lib/nav');
  assert.equal(nav.areaRows('ai').some((r) => r.target === 'models'), true);
  assert.ok(app.includes('async function renderModels()'));
  assert.ok(main.includes('const all = providerStore.withBuiltins(keysLib.normalEndpoints(keys));'));
  assert.ok(main.includes('timeoutMs: 45000'));
  assert.ok(main.includes('modelHealth.recordActionRetry'));
  assert.equal(typeof Models.chat, 'function');
});
