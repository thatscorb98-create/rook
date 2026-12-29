'use strict';
const test = require('node:test');
const assert = require('node:assert');
const BotPeer = require('../src/lib/bot-peer');
const Memory = require('../src/lib/memory');
const Nav = require('../src/lib/nav');
const Tools = require('../src/lib/tools');
const Prompt = require('../src/lib/prompt');
const Steps = require('../src/lib/steps');

const now = 1_798_000_000_000;
const hour = 3600000;
const bot = (id, name, extra = {}) => ({ id, name, job: 'Helps with tasks', color: 'blue', archived: false, createdAt: now - 5 * hour, hidden: false, peerOpen: true, ...extra });
const run = (id, botId, botName, prompt, status, extra = {}) => ({ id, botId, botName, prompt, startedAt: now - hour, step: 1, lastNote: '', status, result: '', finishedAt: 0, ...extra });
const approval = (botId, botName, what) => ({ id: 1, botId, botName, what, target: 'x', status: 'waiting', made: now - 2 * hour });

test('list shows own visible bots with state and short line, hidden and switched-off stay out', () => {
  const ctrl = BotPeer.controller({
    bots: [bot(1, 'Rook'), bot(2, 'Scout'), bot(5, 'Two'), bot(6, 'Three'), bot(7, 'Quiet', { hidden: true }), bot(8, 'Gone', { archived: true }), bot(9, 'Shut', { peerOpen: false })],
    runs: [
      run(1, 5, 'Two', 'Check the shop hours', 'running', { step: 4, lastNote: 'checking the shop hours' }),
      run(2, 6, 'Three', 'Find bike shops in Denver', 'done', { result: 'Found 12 shops in Denver with weekend hours.', finishedAt: now - 600000 }),
    ],
    approvals: [approval(2, 'Scout', 'Send the venue invoice')],
  });
  const out = ctrl.list(1);
  assert.equal(out.ok, true);
  assert.match(out.text, /Two — Working/);
  assert.match(out.text, /step 4, checking the shop hours/);
  assert.match(out.text, /Three — Idle/);
  assert.match(out.text, /Found 12 shops/);
  assert.match(out.text, /Scout — Waiting for you/);
  assert.doesNotMatch(out.text, /Quiet|Gone|Shut/);
});

test('own bots only: self and unknown are refused', () => {
  const ctrl = BotPeer.controller({ bots: [bot(1, 'Rook'), bot(5, 'Two')] });
  assert.equal(ctrl.read(1, 'Rook').ok, false);
  assert.match(ctrl.read(1, 'Rook').text, /That's me/);
  assert.equal(ctrl.read(1, 'Nobody').ok, false);
});

test('switch off blocks list and read', () => {
  const ctrl = BotPeer.controller({
    bots: [bot(1, 'Rook'), bot(6, 'Three', { peerOpen: false })],
    runs: [run(1, 6, 'Three', 'Find bike shops', 'done', { result: 'Found 12 shops', finishedAt: now - hour })],
  });
  assert.doesNotMatch(ctrl.list(1).text, /Three/);
  const out = ctrl.read(1, 'Three');
  assert.equal(out.ok, false);
  assert.match(out.text, /kept out of reach/);
  assert.doesNotMatch(out.text, /12 shops/);
});

test('hidden bot stays hidden on read', () => {
  const ctrl = BotPeer.controller({ bots: [bot(1, 'Rook'), bot(7, 'Quiet', { hidden: true })], runs: [run(1, 7, 'Quiet', 'Secret', 'done', { result: 'Secret result', finishedAt: now - hour })] });
  const out = ctrl.read(1, 'Quiet');
  assert.equal(out.ok, false);
  assert.match(out.text, /can't see/);
  assert.doesNotMatch(out.text, /Secret/);
});

test('Abliterated blocks list and read', () => {
  const ctrl = BotPeer.controller({
    bots: [bot(1, 'Rook'), bot(5, 'Two')],
    runs: [run(1, 5, 'Two', 'Check the shop hours', 'running', { step: 4, lastNote: 'checking the shop hours' })],
    incognito: true,
  });
  const list = ctrl.list(1);
  assert.equal(list.ok, false);
  assert.match(list.text, /Abliterated/);
  assert.doesNotMatch(list.text, /Two/);
  const read = ctrl.read(1, 'Two');
  assert.equal(read.ok, false);
  assert.match(read.text, /Abliterated/);
  assert.doesNotMatch(read.text, /shop hours/);
});

test('busy bot returns current state at once without hanging', () => {
  const ctrl = BotPeer.controller({
    bots: [bot(1, 'Rook'), bot(5, 'Two')],
    runs: [run(1, 5, 'Two', 'Check the shop hours', 'running', { step: 4, lastNote: 'checking the shop hours' })],
  });
  const start = Date.now();
  const out = ctrl.read(1, 'Two');
  assert.ok(Date.now() - start < 500);
  assert.equal(out.ok, true);
  assert.match(out.text, /Two is still checking the shop hours/);
  assert.match(out.text, /step 4/);
  assert.match(out.text, /Goal: Check the shop hours/);
  assert.match(out.text, /What it found so far: checking the shop hours/);
  assert.doesNotMatch(out.text, /waiting/i);
});

test('waiting bot is reported and not answered for him', () => {
  const ctrl = BotPeer.controller({
    bots: [bot(1, 'Rook'), bot(2, 'Scout')],
    runs: [run(1, 2, 'Scout', 'Send the venue invoice', 'done', { result: 'Invoice sent and total is 400.', finishedAt: now - hour })],
    approvals: [approval(2, 'Scout', 'Send the venue invoice')],
  });
  const out = ctrl.read(1, 'Scout');
  assert.equal(out.ok, true);
  assert.match(out.text, /Scout is waiting for you/);
  assert.match(out.text, /I won't answer for it/);
  assert.doesNotMatch(out.text, /Invoice sent/);
  assert.doesNotMatch(out.text, /total is 400/);
});

test('finished bot reports findings in person voice', () => {
  const ctrl = BotPeer.controller({
    bots: [bot(1, 'Rook'), bot(6, 'Three')],
    runs: [run(1, 6, 'Three', 'Find bike shops in Denver', 'done', { result: 'Found 12 shops in Denver with repairs and weekend hours.', finishedAt: now - hour })],
  });
  const out = ctrl.read(1, 'Three');
  assert.equal(out.ok, true);
  assert.match(out.text, /Three finished and found 12 shops/);
  assert.match(out.text, /here is the short version/);
  assert.match(out.text, /Goal: Find bike shops in Denver/);
});

test('no raw tool name, path or JSON in reply', () => {
  const ctrl = BotPeer.controller({
    bots: [bot(1, 'Rook'), bot(6, 'Three')],
    runs: [run(1, 6, 'Three', 'Read the plan at /tmp/secret/plan.json', 'done', {
      result: 'read_file({"path":"/tmp/secret/plan.json"}) found 12 shops in {"count":12, "parks":true}',
      finishedAt: now - hour,
    })],
  });
  const out = ctrl.read(1, 'Three');
  assert.equal(out.ok, true);
  const low = out.text.toLowerCase();
  assert.ok(!low.includes('peer_bot'));
  assert.ok(!low.includes('read_file'));
  assert.ok(!low.includes('/tmp'));
  assert.ok(!low.includes('.json'));
  assert.ok(!out.text.includes('{') && !out.text.includes('}') && !out.text.includes('_'));
  const cleaned = BotPeer.cleanText('open_url then read_file /tmp/a/b.txt {"x":1} payload_value');
  assert.ok(!cleaned.includes('open_url') && !cleaned.includes('read_file') && !cleaned.includes('/tmp'));
  assert.ok(!cleaned.includes('{') && !cleaned.includes('_'));
});

test('tool runner peer_bot works, blocks in Abliterated, and steps stay plain', async () => {
  const store = {
    bots: [bot(1, 'Rook'), bot(5, 'Two')],
    runs: [run(1, 5, 'Two', 'Check the shop hours', 'running', { step: 4, lastNote: 'checking the shop hours' })],
  };
  const make = (incognito) => new Tools.ToolRunner({
    memory: { isIncognito: () => incognito, permissionBot: () => null, botId: 1 },
    peer: { callerId: 1, bots: () => store.bots, runs: () => store.runs, approvals: () => [], incognito: () => incognito },
  });
  const okOut = await make(false).run({ name: 'peer_bot', args: { action: 'read', bot: 'Two' } });
  assert.equal(okOut.ok, true);
  assert.match(okOut.text, /Two is still checking the shop hours/);
  const blocked = await make(true).run({ name: 'peer_bot', args: { action: 'read', bot: 'Two' } });
  assert.equal(blocked.ok, false);
  assert.match(blocked.text, /Abliterated/);
  assert.equal(Steps.stepLabel({ name: 'peer_bot', args: { action: 'read', bot: 'Two' } }), 'Checking on Two');
  assert.equal(Steps.stepLabel({ name: 'peer_bot', args: { action: 'list' } }), 'Checking on the other bots');
  assert.equal(Steps.resultLine('peer_bot', true, 'x'), 'Checked on the other bot');
});

test('bot model, schema, options wiring and prompt rules carry peerOpen and peer_bot', () => {
  assert.equal(Memory.SCHEMA_VERSION, 13);
  assert.equal(Memory.ROOK_BOT.peerOpen, true);
  const old = Memory.normalize({ schema: 11, bots: [{ id: 1, name: 'Rook' }, { id: 2, name: 'Two', peerOpen: false }] });
  assert.equal(old.bots[0].peerOpen, true);
  assert.equal(old.bots[1].peerOpen, false);
  const created = Nav.newBotRecord([], 'Three', 'Finds shops', 'blue');
  assert.equal(created.peerOpen, true);
  const updated = Nav.applyBotUpdate(created, { peerOpen: false }, []);
  assert.equal(updated.peerOpen, false);
  assert.match(Prompt.normalSystem(''), /peer_bot/);
  assert.match(Prompt.abliteratedSystem(), /peer_bot/);
  assert.match(Prompt.abliteratedSystem(), /coworker/i);
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/renderer/app.js'), 'utf8');
  assert.match(app, /botSetPeerOpen/);
  assert.match(app, /peerOpen: !!st.draftPeerOpen/);
  const pkg = require('../package.json');
  assert.equal(pkg.version, '0.58.0');
});
