"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Video = require('../src/lib/video');
const { RunQueue } = require('../src/lib/run-queue');
const { MemoryFile } = require('../src/lib/memory');
const { FileStore } = require('../src/lib/files');
const { ToolRunner } = require('../src/lib/tools');

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42', 'ascii'), Buffer.alloc(32, 7)]);

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'rook-video-')); }

function fakeCipher() {
  return {
    available: () => true,
    encrypt: (s) => Buffer.from(String(s)).toString('base64'),
    decrypt: (s) => Buffer.from(String(s), 'base64').toString('utf8'),
  };
}

function setup({ settings = { provider: 'gemini', key: 'test-key', perBotLimit: 1 } } = {}) {
  const dir = tmp();
  const store = new MemoryFile(dir);
  const runQueue = new RunQueue(store, { desktop: true, clock: () => 1700000000000 });
  const files = new FileStore({ docsDir: path.join(dir, 'docs'), tempDir: path.join(dir, 'temp') });
  const settingsStore = new Video.VideoSettingsStore({ file: path.join(dir, 'video-settings.json'), cipher: fakeCipher() });
  if (settings) settingsStore.save(settings);
  const library = [];
  const events = [];
  let mode = 'NORMAL';
  const service = new Video.VideoService({
    settingsStore, runQueue, files,
    libraryAdd: async (item) => { const row = { id: String(library.length + 1), ...item }; library.push(row); return row; },
    clock: () => 1700000000000,
    mode: () => mode,
    onEvent: (ev) => events.push(ev),
    fetchImpl: null,
  });
  return { dir, store, runQueue, files, settingsStore, library, events, service, setMode: (m) => { mode = m; } };
}

function mockFetch(responses) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    const next = responses.shift();
    if (!next) throw new Error('unexpected fetch ' + url);
    if (typeof next === 'function') return next(url, opts);
    return { ok: next.status ? next.status >= 200 && next.status < 300 : true, status: next.status || 200, headers: { get: () => next.type || 'application/json' }, text: async () => JSON.stringify(next.json), arrayBuffer: async () => next.bytes || MP4 };
  };
  fn.calls = calls;
  return fn;
}

test('piece 69: Gemini documented predictLongRunning shape submits, polls, downloads and saves in Library', async () => {
  const env = setup({ settings: { provider: 'gemini', key: 'gem-key', perBotLimit: 1 } });
  const fetchImpl = mockFetch([
    { json: { name: 'models/veo-2.0-generate-001/operations/op-1', metadata: { progressPercent: 0 }, cost: '0.50 USD' } },
    { json: { name: 'models/veo-2.0-generate-001/operations/op-1', done: false, metadata: { progressPercent: 40 } } },
    { json: { name: 'models/veo-2.0-generate-001/operations/op-1', done: true, response: { generateVideoResponse: { generatedSamples: [{ video: { uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc:download?alt=media' } }] } } } },
    { bytes: MP4, type: 'video/mp4' },
  ]);
  env.service.fetchImpl = fetchImpl;
  const start = await env.service.start({ botId: 1, prompt: 'a neon highway at night', seconds: 5 });
  assert.equal(start.ok, true);
  assert.equal(start.line, 'making the clip now, this takes a minute');
  assert.equal(start.card.prompt, 'a neon highway at night');
  assert.equal(start.card.seconds, 5);
  assert.equal(start.card.lengthLine, '5 seconds');
  assert.equal(start.card.size, '16:9 · 720p');
  assert.equal(start.card.providerLabel, 'Google Gemini / Veo');
  assert.match(start.card.costLine, /Cost: 0\.50 USD/);
  assert.match(start.card.maxLine, /Max 8 seconds/);
  const submitCall = fetchImpl.calls[0];
  assert.match(submitCall.url, /veo-2\.0-generate-001:predictLongRunning$/);
  assert.equal(submitCall.opts.headers['x-goog-api-key'], 'gem-key');
  const body = JSON.parse(submitCall.opts.body);
  assert.deepEqual(body.instances[0], { prompt: 'a neon highway at night' });
  assert.equal(body.parameters.durationSeconds, 5);
  assert.equal(body.parameters.aspectRatio, '16:9');
  const p1 = await env.service.pollAll();
  assert.equal(p1[0].status, 'running');
  assert.equal(env.events[0].card.status, 'running');
  assert.equal(env.events[0].card.voiceLine, 'making the clip now, this takes a minute');
  await env.service.pollAll();
  const done = env.runQueue.rows().find((r) => r.kind === 'video');
  assert.equal(done.status, 'done');
  assert.match(done.result, /Made a 5 seconds video of a neon highway at night/);
  assert.equal(env.library.length, 1);
  const item = env.library[0];
  assert.equal(item.kind, 'video');
  assert.equal(item.title, 'a neon highway at night');
  assert.match(item.preview, /5 seconds/);
  assert.match(item.preview, /Google Gemini \/ Veo/);
  assert.match(item.preview, /KB/);
  assert.equal(item.bytes, MP4.length);
  assert.equal(item.mime, 'video/mp4');
  const saved = env.files.find(item.ref);
  assert.ok(saved && fs.existsSync(saved));
  assert.deepEqual(fs.readFileSync(saved), MP4);
  const last = env.events[env.events.length - 1].card;
  assert.equal(last.status, 'done');
  assert.equal(last.saved, true);
  assert.equal(last.voiceLine, 'the clip is ready');
  assert.equal(last.file, item.ref);
});

test('piece 69: OpenAI-compatible documented videos submit+poll shape and picture-to-video source', async () => {
  const env = setup({ settings: { provider: 'openai', key: 'sk-test', baseUrl: 'https://api.example.test/v1', model: 'sora-2', perBotLimit: 1 } });
  fs.mkdirSync(env.files.docsDir, { recursive: true }); fs.writeFileSync(path.join(env.files.docsDir, 'source.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]));
  const fetchImpl = mockFetch([
    { json: { id: 'video_abc', object: 'video', model: 'sora-2', status: 'queued', progress: 0, size: '1280x720', seconds: '4' } },
    { json: { id: 'video_abc', object: 'video', status: 'in_progress', progress: 55 } },
    { json: { id: 'video_abc', object: 'video', status: 'completed', progress: 100 } },
    { bytes: MP4, type: 'video/mp4' },
  ]);
  env.service.fetchImpl = fetchImpl;
  const start = await env.service.start({ botId: 2, prompt: 'turn that picture into a video', seconds: 5, sourceName: 'source.png' });
  assert.equal(start.ok, true);
  assert.equal(start.card.seconds, 4, 'Sora shape rounds 5 down to a documented 4 second clip');
  assert.equal(start.card.size, '1280x720');
  assert.equal(start.card.providerLabel, 'OpenAI-compatible video (Sora shape)');
  const call = fetchImpl.calls[0];
  assert.equal(call.url, 'https://api.example.test/v1/videos');
  assert.equal(call.opts.headers.Authorization, 'Bearer sk-test');
  assert.equal(typeof call.opts.body.get, 'function');
  assert.equal(call.opts.body.get('model'), 'sora-2');
  assert.equal(call.opts.body.get('seconds'), '4');
  assert.equal(call.opts.body.get('size'), '1280x720');
  assert.ok(call.opts.body.get('input_reference'));
  await env.service.pollAll();
  assert.equal(env.events[0].card.status, 'running');
  await env.service.pollAll();
  const row = env.runQueue.rows().find((r) => r.kind === 'video');
  assert.equal(row.status, 'done');
  assert.match(fetchImpl.calls[3].url, /\/v1\/videos\/video_abc\/content$/);
  assert.equal(env.library[0].botId, 2);
  assert.equal(env.library[0].bytes, MP4.length);
});

test('piece 69: missing key says no video provider set up and calls nothing; Abliterated never calls a provider', async () => {
  const env = setup({ settings: null });
  const fetchImpl = mockFetch([]);
  env.service.fetchImpl = fetchImpl;
  const blocked = await env.service.start({ prompt: 'a neon highway' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.kind, 'no_provider');
  assert.equal(blocked.line, 'no video provider set up');
  assert.equal(blocked.card.line, 'no video provider set up');
  assert.equal(blocked.card.missingProvider, true);
  assert.equal(fetchImpl.calls.length, 0);
  const env2 = setup({ settings: { provider: 'gemini', key: 'k' } });
  env2.setMode('ABLITERATED');
  const f2 = mockFetch([]);
  env2.service.fetchImpl = f2;
  const ab = await env2.service.start({ prompt: 'x' });
  assert.equal(ab.ok, false);
  assert.equal(ab.line, Video.RULES.ABL_OFF);
  assert.equal(ab.card.abliterated, true);
  assert.equal(f2.calls.length, 0);
  assert.equal((await env2.service.pollAll()).length, 0);
});

test('piece 69: failure path keeps the real provider error trimmed to one plain line', async () => {
  const env = setup({ settings: { provider: 'openai', key: 'sk-test', baseUrl: 'https://api.example.test/v1' } });
  const fetchImpl = mockFetch([
    { json: { id: 'video_bad', status: 'queued' } },
    { json: { id: 'video_bad', status: 'failed', error: { message: 'Your prompt was rejected by the safety system.\nPlease change it   and try again.' } } },
  ]);
  env.service.fetchImpl = fetchImpl;
  const start = await env.service.start({ prompt: 'a bad clip' });
  assert.equal(start.ok, true);
  await env.service.pollAll();
  const row = env.runQueue.rows().find((r) => r.kind === 'video');
  assert.equal(row.status, 'failed');
  assert.equal(row.result, 'Your prompt was rejected by the safety system. Please change it and try again.');
  assert.equal(env.library.length, 0);
  assert.equal(env.events[0].card.status, 'failed');
  assert.equal(env.events[0].card.voiceLine, row.result);
});

test('piece 69: provider refusal on a key with no video access gives the plain refusal line', async () => {
  const env = setup({ settings: { provider: 'gemini', key: 'no-video' } });
  env.service.fetchImpl = mockFetch([{ status: 403, json: { error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } } }]);
  const out = await env.service.start({ prompt: 'a clip' });
  assert.equal(out.ok, false);
  assert.equal(out.kind, 'refused');
  assert.equal(out.line, 'this video provider key has no video access');
  assert.equal(out.card.refused, true);
  assert.equal(env.runQueue.rows().length, 0);
});

test('piece 69: one clip at a time per bot cap unless settings raise it', async () => {
  const env = setup({ settings: { provider: 'gemini', key: 'k', perBotLimit: 1 } });
  const fetchImpl = mockFetch([{ json: { name: 'models/veo-2.0-generate-001/operations/op-1' } }, { json: { name: 'models/veo-2.0-generate-001/operations/op-2' } }, { json: { name: 'models/veo-2.0-generate-001/operations/op-3' } }]);
  env.service.fetchImpl = fetchImpl;
  assert.equal((await env.service.start({ botId: 1, prompt: 'clip one' })).ok, true);
  const second = await env.service.start({ botId: 1, prompt: 'clip two' });
  assert.equal(second.ok, false);
  assert.equal(second.kind, 'limit');
  assert.match(second.line, /already making a clip/);
  assert.equal((await env.service.start({ botId: 2, prompt: 'other bot clip' })).ok, true);
  env.settingsStore.save({ provider: 'gemini', key: 'k', perBotLimit: 2 });
  assert.equal((await env.service.start({ botId: 1, prompt: 'clip three' })).ok, true);
  assert.equal(fetchImpl.calls.length, 3);
});

test('piece 69: provider returns HTML or empty instead of a real video is refused, never saved', async () => {
  const env = setup({ settings: { provider: 'openai', key: 'sk', baseUrl: 'https://api.example.test/v1' } });
  env.service.fetchImpl = mockFetch([
    { json: { id: 'video_html', status: 'queued' } },
    { json: { id: 'video_html', status: 'completed' } },
    { bytes: Buffer.from('<html>not a video</html>'), type: 'text/html' },
  ]);
  await env.service.start({ prompt: 'clip' });
  await env.service.pollAll();
  const row = env.runQueue.rows().find((r) => r.kind === 'video');
  assert.equal(row.status, 'failed');
  assert.match(row.result, /did not return a video file/);
  assert.equal(env.library.length, 0);
  assert.equal(fs.existsSync(env.files.docsDir) ? fs.readdirSync(env.files.docsDir).length : 0, 0);
});

test('piece 69: video settings store encrypts the key and keeps one-clip default', () => {
  const dir = tmp();
  const st = new Video.VideoSettingsStore({ file: path.join(dir, 'video-settings.json'), cipher: fakeCipher() });
  assert.equal(st.state().provider, '');
  assert.equal(st.state().perBotLimit, 1);
  const r = st.save({ provider: 'gemini', key: 'secret-key-1234' });
  assert.equal(r.ok, true);
  assert.equal(r.state.hasKey, true);
  assert.match(r.state.keyHint, /1234$/);
  const raw = fs.readFileSync(path.join(dir, 'video-settings.json'), 'utf8');
  assert.equal(raw.includes('secret-key-1234'), false);
  assert.equal(st.load().key, 'secret-key-1234');
  assert.equal(st.load().perBotLimit, 1);
  st.save({ provider: 'openai', key: '', clearKey: true });
  assert.equal(st.load().key, '');
  assert.equal(st.state().line, 'OpenAI-compatible video (Sora shape) · paste a key to make clips');
});

test('piece 69: run queue keeps active video rows across restart and tools call make_video', async () => {
  const env = setup({ settings: { provider: 'gemini', key: 'k' } });
  env.service.fetchImpl = mockFetch([{ json: { name: 'models/veo-2.0-generate-001/operations/op-1' } }]);
  const start = await env.service.start({ prompt: 'a neon highway' });
  const changed = env.runQueue.recoverOnStart(1700000001000);
  assert.equal(changed.length, 0, 'video jobs are not marked interrupted');
  assert.equal(env.runQueue.row(start.rowId).status, 'queued');
  let called = null;
  const runner = new ToolRunner({
    memory: null, files: env.files, readers: null,
    videoStart: async (job) => { called = job; return { ok: true, card: { status: 'queued' }, text: 'making the clip now, this takes a minute' }; },
  });
  const out = await runner.run({ name: 'make_video', args: { prompt: 'turn that picture into a video', seconds: 5, source: 'source.png' } });
  assert.equal(out.ok, true);
  assert.match(out.text, /making the clip now/);
  assert.equal(called.prompt, 'turn that picture into a video');
  assert.equal(called.seconds, 5);
  assert.equal(called.sourceName, 'source.png');
  const missing = await new ToolRunner({ memory: null, files: env.files, readers: null }).run({ name: 'make_video', args: { prompt: 'x' } });
  assert.equal(missing.ok, false);
  assert.equal(missing.text, 'no video provider set up');
});

test('piece 69: steps and result lines use make_video wording without errors', () => {
  const Steps = require('../src/lib/steps');
  const call = { name: 'make_video', args: { prompt: 'a neon highway at night', seconds: 5 } };
  assert.equal(Steps.stepLabel(call), 'Making the video: a neon highway at night');
  assert.equal(Steps.resultLine('make_video', true, 'making the clip now, this takes a minute'), 'Video job started');
  assert.equal(Steps.resultLine('make_video', false, 'no video provider set up'), 'That did not work: no video provider set up');
  assert.equal(Steps.resultNote(call, true, 'making the clip now, this takes a minute'), '');
});
