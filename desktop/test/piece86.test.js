'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const readline = require('node:readline');
const { tmpDirs } = require('./helpers');
const Memory = require('../src/lib/memory');
const H = require('../src/headless/service');

const CLI = path.join(__dirname, '..', 'src', 'headless', 'cli.js');
const MCP = path.join(__dirname, '..', 'src', 'headless', 'mcp.js');

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of ['GOOGLE_GEMINI_API_KEY', 'NVIDIA_API_KEY', 'KITANI_API_KEY', 'ROOK_SYNC_KEY', 'ROOK_ABLITERATED', 'ROOK_KEYS_DIR', 'ROOK_DATA_DIR', 'ROOK_DOCS_DIR']) delete env[k];
  return { ...env, ...extra };
}

function emptyKeysDir(root) {
  const dir = path.join(root, 'empty-keys');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function abortError() {
  const e = new Error('The model call was cancelled.');
  e.name = 'AbortError';
  return e;
}

test('piece 86 tool schemas: every MCP tool has a plain description and a real JSON schema', () => {
  const expected = ['list_bots', 'list_channels', 'ask_bot', 'read_memory', 'add_memory', 'list_files', 'list_documents', 'run_job', 'job_status', 'vault_list_names'];
  assert.deepEqual(H.TOOL_DEFINITIONS.map((t) => t.name).sort(), expected.slice().sort());
  for (const tool of H.TOOL_DEFINITIONS) {
    assert.equal(typeof tool.description, 'string');
    assert.ok(tool.description.length >= 20, tool.name + ' description is too short');
    assert.equal(tool.inputSchema.type, 'object');
    assert.ok(tool.inputSchema.properties && typeof tool.inputSchema.properties === 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
    if (tool.inputSchema.required) {
      assert.ok(Array.isArray(tool.inputSchema.required));
      for (const key of tool.inputSchema.required) assert.ok(Object.prototype.hasOwnProperty.call(tool.inputSchema.properties, key), `${tool.name} required key ${key} missing from properties`);
    }
    for (const [key, prop] of Object.entries(tool.inputSchema.properties)) {
      assert.ok(['string', 'integer', 'number', 'boolean', 'object', 'array'].includes(prop.type), `${tool.name}.${key} needs a JSON type`);
      assert.ok(String(prop.description || '').length > 0, `${tool.name}.${key} needs a description`);
    }
  }
  assert.deepEqual(H.TOOL_DEFINITIONS.find((t) => t.name === 'ask_bot').inputSchema.required, ['message']);
  assert.deepEqual(H.TOOL_DEFINITIONS.find((t) => t.name === 'add_memory').inputSchema.required, ['channel', 'text']);
  assert.deepEqual(H.TOOL_DEFINITIONS.find((t) => t.name === 'job_status').inputSchema.required, ['id']);
});

test('piece 86 CLI JSON output and memory commands work without a model key', () => {
  const t = tmpDirs();
  try {
    const env = cleanEnv({ ROOK_DATA_DIR: t.userData, ROOK_DOCS_DIR: t.docs, ROOK_KEYS_DIR: emptyKeysDir(t.root) });
    const bots = spawnSync(process.execPath, [CLI, 'list-bots', '--json'], { env, encoding: 'utf8' });
    assert.equal(bots.status, 0, bots.stderr);
    const parsedBots = JSON.parse(bots.stdout);
    assert.equal(parsedBots.ok, true);
    assert.equal(parsedBots.bots[0].name, 'Rook');

    const added = spawnSync(process.execPath, [CLI, 'memory', 'add', '--channel', 'Main', '--text', 'CLI JSON fact', '--json'], { env, encoding: 'utf8' });
    assert.equal(added.status, 0, added.stderr);
    assert.equal(JSON.parse(added.stdout).ok, true);

    const listed = spawnSync(process.execPath, [CLI, 'memory', 'list', '--channel', 'Main', '--json'], { env, encoding: 'utf8' });
    assert.equal(listed.status, 0, listed.stderr);
    const parsed = JSON.parse(listed.stdout);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.facts, ['CLI JSON fact']);
    assert.equal(parsed.channel.name, 'Main');
  } finally { t.cleanup(); }
});

test('piece 86 missing model key: CLI says so and exits non-zero, with no fake answer', () => {
  const t = tmpDirs();
  try {
    const env = cleanEnv({ ROOK_DATA_DIR: t.userData, ROOK_DOCS_DIR: t.docs, ROOK_KEYS_DIR: emptyKeysDir(t.root) });
    const r = spawnSync(process.execPath, [CLI, 'send', '--bot', 'Rook', '--message', 'Hello', '--json'], { env, encoding: 'utf8' });
    assert.equal(r.status, 1);
    const out = JSON.parse(r.stdout);
    assert.equal(out.ok, false);
    assert.equal(out.error, 'missing_model_key');
    assert.match(out.message, /no built-in model key/i);
    assert.equal(out.reply, undefined);
    const plain = spawnSync(process.execPath, [CLI, 'send', '--message', 'Hello'], { env, encoding: 'utf8' });
    assert.equal(plain.status, 1);
    assert.match(plain.stderr, /no built-in model key/i);
    assert.equal(plain.stdout.trim(), '');
  } finally { t.cleanup(); }
});

test('piece 86 channel fence in headless mode: same bot sees and writes only its channel', async () => {
  const t = tmpDirs();
  try {
    const mf = new Memory.MemoryFile(t.userData);
    let now = 1000;
    const main = new Memory.MemoryService(mf, { clock: () => ++now, channelId: () => 1 });
    const courtId = main.createChannel('Court case', 'Only the contract and hearing dates.').channel.id;
    const financesId = main.createChannel('Finances', 'Invoices and savings.').channel.id;
    const court = new Memory.MemoryService(mf, { clock: () => ++now, channelId: () => courtId });
    const finances = new Memory.MemoryService(mf, { clock: () => ++now, channelId: () => financesId });
    court.remember('Court fact: hearing is Tuesday at 9:30.');
    finances.remember('Finances fact: savings ends in 4411.');

    const seen = [];
    const fakeChat = async (ep, system, messages, opts = {}) => {
      if (opts.signal && opts.signal.aborted) throw abortError();
      seen.push({ system, messages: messages.map((m) => ({ ...m })) });
      return JSON.stringify({ final: `answer ${seen.length}` });
    };
    const svc = H.createHeadless({ dataDir: t.userData, docsDir: t.docs, generatedDir: emptyKeysDir(t.root), keys: { gemini: 'test-key' }, chatImpl: fakeChat, clock: () => ++now });

    const courtMem = svc.readMemory({ channel: 'Court case', bot: 'Rook' });
    assert.deepEqual(courtMem.facts, ['Court fact: hearing is Tuesday at 9:30.']);
    const financesMem = svc.readMemory({ channel: 'Finances', bot: 'Rook' });
    assert.deepEqual(financesMem.facts, ['Finances fact: savings ends in 4411.']);
    assert.equal(svc.addMemory({ channel: 'Finances', text: 'Finances fact 2: tax date is April 15.' }).ok, true);
    assert.deepEqual(svc.readMemory({ channel: 'Court case', bot: 'Rook' }).facts, ['Court fact: hearing is Tuesday at 9:30.']);
    assert.equal(svc.readMemory({ channel: 'Finances', bot: 'Rook' }).facts.length, 2);

    const a1 = await svc.askBot({ bot: 'Rook', channel: 'Court case', message: 'When is the hearing?' });
    assert.equal(a1.ok, true);
    assert.equal(a1.channel.name, 'Court case');
    assert.match(seen[0].system, /Court fact: hearing is Tuesday at 9:30/);
    assert.doesNotMatch(seen[0].system, /Finances fact/);
    assert.match(seen[0].system, /About this channel \(Court case\): Only the contract and hearing dates\./);
    assert.equal(seen[0].messages.filter((m) => m.role === 'user').length, 1);

    const a2 = await svc.askBot({ bot: 'Rook', channel: 'Finances', message: 'What is the tax date?' });
    assert.equal(a2.ok, true);
    assert.equal(a2.channel.name, 'Finances');
    assert.match(seen[1].system, /Finances fact 2: tax date is April 15/);
    assert.doesNotMatch(seen[1].system, /Court fact/);
    assert.doesNotMatch(seen[1].system, /When is the hearing\?/);
    assert.equal(seen[1].messages.filter((m) => m.role === 'user').length, 1);

    const reloaded = new Memory.MemoryFile(t.userData);
    const savedCourt = new Memory.MemoryService(reloaded, { clock: () => ++now, channelId: () => courtId });
    const savedFinances = new Memory.MemoryService(reloaded, { clock: () => ++now, channelId: () => financesId });
    assert.ok(savedCourt.recentMessages(10).some((m) => m.content === 'When is the hearing?'));
    assert.ok(!savedCourt.recentMessages(10).some((m) => m.content === 'What is the tax date?'));
    assert.ok(savedFinances.recentMessages(10).some((m) => m.content === 'What is the tax date?'));
    assert.ok(!savedFinances.recentMessages(10).some((m) => m.content === 'When is the hearing?'));
  } finally { t.cleanup(); }
});

test('piece 86 headless keeps the model allowlist, approval stop and Abliterated rules', async () => {
  const t = tmpDirs();
  try {
    const mf = new Memory.MemoryFile(t.userData);
    let now = 2000;
    const main = new Memory.MemoryService(mf, { clock: () => ++now, channelId: () => 1 });
    main.remember('Normal secret fact that Abliterated must not read.');
    main.createChannel('Court case', 'Court only');

    // Allowlist: bot with no allowed models stops before any model call.
    const db = mf.load();
    db.bots.push({ ...Memory.ROOK_BOT, id: 2, name: 'Locked', allowedModels: 'none', createdAt: now });
    mf.save();
    let calls = 0;
    const fakeNever = async () => { calls++; return JSON.stringify({ final: 'should not run' }); };
    const allowSvc = H.createHeadless({ dataDir: t.userData, docsDir: t.docs, generatedDir: emptyKeysDir(t.root), keys: { gemini: 'test-key' }, chatImpl: fakeNever });
    await assert.rejects(() => allowSvc.askBot({ bot: 'Locked', channel: 'Main', message: 'Say hi' }), (e) => e.code === 'allowlist_stopped' && /no allowed models/i.test(e.message));
    assert.equal(calls, 0);

    // Approval: world-changing Stripe tool stops the run with a real approval-needed message and no link.
    const approvalSvc = H.createHeadless({
      dataDir: t.userData, docsDir: t.docs, generatedDir: emptyKeysDir(t.root), keys: { gemini: 'test-key', stripeRestricted: 'rk_test_fixture' },
      chatImpl: async (ep, system, messages, opts = {}) => {
        if (opts.signal && opts.signal.aborted) throw abortError();
        calls++;
        return JSON.stringify({ tool: 'stripe_payment_link', args: { amount: 1, description: 'Rook headless approval proof' } });
      },
    });
    const beforeCalls = calls;
    const approval = await approvalSvc.askBot({ bot: 'Rook', channel: 'Main', message: 'Make a $1 payment link for the proof.' });
    assert.equal(calls, beforeCalls + 1);
    assert.equal(approval.ok, false);
    assert.equal(approval.status, 'approval_needed');
    assert.match(approval.message, /Approval needed: Create a payment link for \$1\.00/);
    assert.equal(approval.approval.action, 'stripe_payment_link');
    assert.equal(JSON.stringify(mf.load()).includes('payment_links'), false);

    // Abliterated: no channel memory, no docs, no Vault names, no writes, temp files wiped.
    const before = fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8');
    const abl = H.createHeadless({ abliterated: true, dataDir: t.userData, docsDir: t.docs, generatedDir: emptyKeysDir(t.root), keys: { kitani: 'test-key' }, chatImpl: async (ep, system, messages) => {
      assert.doesNotMatch(system, /Normal secret fact/);
      assert.match(system, /Abliterated mode rules/);
      assert.equal(messages.some((m) => m.content.includes('Normal secret')), false);
      return JSON.stringify({ final: 'Abliterated answer.' });
    } });
    assert.deepEqual(abl.listChannels(), { ok: true, off: true, line: require('../src/lib/channels').ABL_OFF, channels: [] });
    assert.equal(abl.readMemory({ channel: 'Main', bot: 'Rook' }).facts.length, 0);
    assert.equal(abl.addMemory({ channel: 'Main', text: 'Leak' }).ok, false);
    assert.equal(abl.listDocuments().items.length, 0);
    assert.deepEqual(abl.vaultListNames().names, []);
    const ans = await abl.askBot({ bot: 'Rook', message: 'Hidden question' });
    assert.equal(ans.ok, true);
    assert.equal(ans.reply, 'Abliterated answer.');
    assert.equal(fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8'), before);
    abl.files.write('temp-proof.txt', 'temporary');
    assert.equal(abl.files.listFiles().includes('temp-proof.txt'), true);
    abl.cleanup();
    assert.equal(fs.existsSync(path.join(t.userData, 'incognito_files', 'temp-proof.txt')), false);
  } finally { t.cleanup(); }
});

function startMcpClient(env) {
  const child = spawn(process.execPath, [MCP], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  const rl = readline.createInterface({ input: child.stdout });
  const waiting = new Map();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch (e) { return; }
    const w = waiting.get(msg.id);
    if (w) { waiting.delete(msg.id); w.resolve(msg); }
  });
  let nextId = 1;
  return {
    child,
    send(method, params) {
      const id = nextId++;
      const p = new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waiting.delete(id); reject(new Error('MCP timeout; stderr: ' + stderr)); }, 10000);
        waiting.set(id, { resolve: (msg) => { clearTimeout(timer); resolve(msg); } });
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      return p;
    },
    notify(method, params) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    },
    close() {
      rl.close();
      child.kill('SIGTERM');
    },
  };
}

test('piece 86 MCP stdio server: client lists tools, calls list_channels, add_memory and read_memory with fence', async () => {
  const t = tmpDirs();
  let client = null;
  try {
    const mf = new Memory.MemoryFile(t.userData);
    const main = new Memory.MemoryService(mf, { clock: () => 3000, channelId: () => 1 });
    main.createChannel('Court case', 'Only the contract and hearing dates.');
    const env = cleanEnv({ ROOK_DATA_DIR: t.userData, ROOK_DOCS_DIR: t.docs, ROOK_KEYS_DIR: emptyKeysDir(t.root) });
    client = startMcpClient(env);
    const init = await client.send('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'piece86-test', version: '1.0.0' } });
    assert.equal(init.result.serverInfo.name, 'rook-headless');
    client.notify('notifications/initialized', {});
    const listed = await client.send('tools/list', {});
    assert.equal(listed.result.tools.length, H.TOOL_DEFINITIONS.length);
    assert.deepEqual(listed.result.tools.map((t) => t.name).sort(), H.TOOL_DEFINITIONS.map((t) => t.name).sort());

    const channels = await client.send('tools/call', { name: 'list_channels', arguments: {} });
    assert.notEqual(channels.result.isError, true);
    const chPayload = JSON.parse(channels.result.content[0].text);
    assert.equal(chPayload.ok, true);
    assert.equal(chPayload.off, false);
    assert.deepEqual(chPayload.channels.map((c) => c.name).sort(), ['Court case', 'Main']);

    const added = await client.send('tools/call', { name: 'add_memory', arguments: { channel: 'Court case', text: 'MCP fact: hearing is Tuesday.' } });
    const addPayload = JSON.parse(added.result.content[0].text);
    assert.equal(addPayload.ok, true);
    assert.equal(addPayload.channel.name, 'Court case');

    const court = JSON.parse((await client.send('tools/call', { name: 'read_memory', arguments: { channel: 'Court case', bot: 'Rook' } })).result.content[0].text);
    assert.deepEqual(court.facts, ['MCP fact: hearing is Tuesday.']);
    const mainMem = JSON.parse((await client.send('tools/call', { name: 'read_memory', arguments: { channel: 'Main', bot: 'Rook' } })).result.content[0].text);
    assert.deepEqual(mainMem.facts, []);
  } finally {
    if (client) client.close();
    t.cleanup();
  }
});

test('piece 86 run_job and job_status use the real run queue', async () => {
  const t = tmpDirs();
  try {
    const fakeChat = async (ep, system, messages, opts = {}) => {
      if (opts.signal && opts.signal.aborted) throw abortError();
      return JSON.stringify({ final: 'Background job answer.' });
    };
    const svc = H.createHeadless({ dataDir: t.userData, docsDir: t.docs, generatedDir: emptyKeysDir(t.root), keys: { gemini: 'test-key' }, chatImpl: fakeChat });
    const started = svc.runJob({ bot: 'Rook', channel: 'Main', prompt: 'Do the background job.' });
    assert.equal(started.ok, true);
    assert.ok(started.job.id > 0);
    assert.equal(started.job.status, 'running');
    const done = await svc.waitJob(started.job.id);
    assert.equal(done.ok, true);
    assert.equal(done.job.status, 'done');
    assert.equal(done.job.result, 'Background job answer.');
    const viaTool = await svc.callTool('job_status', { id: started.job.id });
    assert.equal(viaTool.ok, true);
    assert.equal(viaTool.job.result, 'Background job answer.');
  } finally { t.cleanup(); }
});

test('piece 86 vault_list_names returns names only and list_files/list_documents are honest', () => {
  const t = tmpDirs();
  try {
    fs.writeFileSync(path.join(t.userData, 'vault.json'), JSON.stringify({ version: 1, rows: [
      { id: 1, botId: 1, kind: 'login', name: 'Example Bank', site: 'example.com', url: 'https://example.com', username: 'secret-user@example.com', passwordEnc: 'ENC', note: 'private note' },
    ] }), 'utf8');
    fs.writeFileSync(path.join(t.docs, 'notes.txt'), 'hello', 'utf8');
    const mf = new Memory.MemoryFile(t.userData);
    const db = mf.load();
    db.library.push({ id: 1, botId: 1, kind: 'file', title: 'notes.txt', preview: 'File · 5 B', createdAt: 100 });
    mf.save();
    const svc = H.createHeadless({ dataDir: t.userData, docsDir: t.docs, generatedDir: emptyKeysDir(t.root), keys: {} });
    const v = svc.vaultListNames();
    assert.deepEqual(v.names, ['Example Bank']);
    assert.equal(JSON.stringify(v).includes('secret-user'), false);
    assert.equal(JSON.stringify(v).includes('ENC'), false);
    assert.equal(JSON.stringify(v).includes('private note'), false);
    const files = svc.listFiles();
    assert.deepEqual(files.files, [{ name: 'notes.txt', bytes: 5 }]);
    const docs = svc.listDocuments();
    assert.deepEqual(docs.items.map((x) => x.title), ['notes.txt']);
  } finally { t.cleanup(); }
});
