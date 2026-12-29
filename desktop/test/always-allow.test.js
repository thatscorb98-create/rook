'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AlwaysAllowRules } = require('../src/lib/always-allow');
const Memory = require('../src/lib/memory');
const Nav = require('../src/lib/nav');
const Sync = require('../src/lib/sync');
const { ApprovalInboxStore, ApprovalInboxService } = require('../src/lib/approval-inbox');

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p78-'));
  const memoryFile = new Memory.MemoryFile(dir);
  return { dir, memoryFile };
}

function detailsForRead(p = '/home/corbin/Documents/notes.txt') {
  return { action: 'read_file', tool: 'read_file', title: 'Read a file', asked: `Read file: ${p}`, detail: p, extra: '', path: p };
}

function makeService(opts = {}) {
  const { dir, memoryFile } = tempStore();
  const store = new ApprovalInboxStore({ memoryFile, clock: () => opts.now || 1700000000000 });
  const service = new ApprovalInboxService({
    store,
    clock: () => opts.now || 1700000000000,
    incognito: opts.incognito || (() => false),
    onAlwaysAllow: opts.onAlwaysAllow || null,
  });
  return { dir, memoryFile, store, service };
}

test('piece 78 narrow rule matches same bot plus tool plus scope and nothing wider', () => {
  const d = detailsForRead();
  const offer = AlwaysAllowRules.offerForDetails(d, { botId: 2, botName: 'Two' });
  assert.ok(offer);
  assert.equal(offer.tool, 'read_file');
  assert.equal(offer.scope, 'Documents');
  assert.equal(AlwaysAllowRules.cardLine('Two', offer), 'always allow Two to read files in Documents');
  assert.equal(AlwaysAllowRules.chatLine('Two', offer), 'Two can read Documents without asking now. Change that in Options.');
  assert.equal(AlwaysAllowRules.optionsLine('Two', offer), 'Two can read files in Documents');
  assert.equal(AlwaysAllowRules.cardLine('Two', offer).includes('read_file'), false);
  assert.equal(AlwaysAllowRules.chatLine('Two', offer).includes('read_file'), false);

  const bot2 = { id: 2, name: 'Two', alwaysAllow: AlwaysAllowRules.addRule('', offer) };
  const bot3 = { id: 3, name: 'Three', alwaysAllow: '' };
  const otherBotSameRule = { id: 3, name: 'Three', alwaysAllow: bot2.alwaysAllow };
  assert.equal(AlwaysAllowRules.allowsForBot(bot2, d), true);
  assert.equal(AlwaysAllowRules.allowsForBot(bot3, d), false);
  // Same stored rule on the wrong bot is still scoped by choosing that bot's own field.
  assert.equal(AlwaysAllowRules.allowsForBot(otherBotSameRule, d), true);
  assert.equal(AlwaysAllowRules.allowsForBot(bot2, detailsForRead('/home/corbin/Documents/a.txt')), true);
  // Different tool or scope does not match.
  assert.equal(AlwaysAllowRules.allowsForBot(bot2, { action: 'list_folder', tool: 'list_folder', title: 'List a folder', path: '/home/corbin/Documents' }), false);
  assert.equal(AlwaysAllowRules.allowsForBot(bot2, detailsForRead('/home/corbin/Downloads/a.txt')), false);
  assert.equal(AlwaysAllowRules.allowsForBot(bot2, { action: 'gmail_send', tool: 'gmail_send', title: 'Gmail' }), false);
  // Calendar scope is per calendar.
  const gcal = AlwaysAllowRules.offerFor('gcal_create', 'Create calendar event', 'Google Calendar', {});
  const calRaw = AlwaysAllowRules.addRule('', gcal);
  assert.equal(AlwaysAllowRules.matches(calRaw, 'gcal_create', 'Create calendar event', 'Google Calendar', {}), true);
  assert.equal(AlwaysAllowRules.matches(calRaw, 'calendar_create', 'Create calendar event', 'Phone calendar', {}), false);
});

test('piece 78 every never kind still asks with a rule present', async () => {
  const raw = JSON.stringify(['read_file|documents']);
  for (const tool of AlwaysAllowRules.NEVER_TOOLS) {
    assert.equal(AlwaysAllowRules.isNever(tool), true, `${tool} must be never`);
    assert.equal(AlwaysAllowRules.matches(raw, tool, tool, 'Everything', {}), false, `${tool} must not match`);
    assert.equal(AlwaysAllowRules.offerFor(tool, tool, 'Everything', {}), null, `${tool} must not be offered`);
    const h = makeService({ onAlwaysAllow: () => { throw new Error('never save'); } });
    const rec = h.store.add({ action: tool, tool, title: 'Thing', asked: `Do ${tool}`, detail: 'x', extra: '' }, { botId: 2, botName: 'Two' }, 1000);
    assert.equal(rec.alwaysAllowKey, '', `${tool} must not offer Always allow`);
    const r = h.service.approveAlways(rec.id);
    assert.equal(r.ok, false, `${tool} must not be remembered`);
    assert.equal(h.service.state().waitingCount, 1);
  }
});

test('piece 78 send, delete and pay still ask with a valid rule', async () => {
  const h = makeService();
  const seed = h.store.add(detailsForRead(), { botId: 2, botName: 'Two' }, 1000);
  assert.ok(seed.alwaysAllowKey);
  for (const action of ['gmail_send', 'delete_task', 'request_payment', 'web_action']) {
    const pending = h.service.ask({ action, tool: action, title: action, asked: `Do ${action}`, detail: 'x', extra: '' }, { botId: 2, botName: 'Two' });
    const waiting = h.service.state().waiting.find((r) => r.tool === action);
    assert.ok(waiting, `${action} must ask`);
    assert.equal(waiting.alwaysAllowKey, '', `${action} must not offer Always allow`);
    assert.equal(h.service.approveAlways(waiting.id).ok, false);
    assert.equal(h.service.deny(waiting.id).ok, true);
    assert.equal(await pending, false);
  }
});

test('piece 78 third choice approves the live ask and saves the rule', async () => {
  const bot = { id: 2, name: 'Two', alwaysAllow: '' };
  const h = makeService({
    onAlwaysAllow: (rec) => {
      const rule = { tool: rec.alwaysTool, scope: rec.alwaysScope, key: rec.alwaysAllowKey };
      bot.alwaysAllow = AlwaysAllowRules.addRule(bot.alwaysAllow, rule);
      const parsed = AlwaysAllowRules.parse(bot.alwaysAllow)[0];
      return { ok: true, text: AlwaysAllowRules.chatLine('Two', parsed) };
    },
  });
  const pending = h.service.ask(detailsForRead(), { botId: 2, botName: 'Two', chat: 'Chat' });
  const rec = h.service.state().waiting[0];
  assert.equal(rec.alwaysAllowLine, 'always allow Two to read files in Documents');
  const r = h.service.approveAlways(rec.id);
  assert.equal(r.ok, true);
  assert.equal(r.live, true);
  assert.equal(r.text, 'Two can read Documents without asking now. Change that in Options.');
  assert.equal(await pending, true);
  assert.equal(AlwaysAllowRules.allowsForBot(bot, detailsForRead()), true);
  assert.equal(h.service.state().history[0].source, 'Always allowed');

  // Remove brings the ask back.
  bot.alwaysAllow = AlwaysAllowRules.removeRule(bot.alwaysAllow, rec.alwaysAllowKey);
  assert.equal(bot.alwaysAllow, '[]');
  assert.equal(AlwaysAllowRules.allowsForBot(bot, detailsForRead()), false);
});

test('piece 78 Abliterated keeps no rules and shows none', async () => {
  let saved = 0;
  const h = makeService({ incognito: () => true, onAlwaysAllow: () => { saved++; return { ok: true }; } });
  const pending = h.service.ask(detailsForRead(), { botId: 2, botName: 'Two' });
  assert.equal(await pending, false);
  assert.equal(h.service.state().off, true);
  assert.equal(h.service.approveAlways(1).ok, false);
  assert.equal(saved, 0);
  assert.equal(h.service.state().waiting.length, 0);
  const main = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8');
  assert.match(main, /Always allowed is off in Abliterated mode/);
  assert.match(main, /if \(mode === ABLITERATED\) return false/);
});

test('piece 78 rules survive restart and schema bump', () => {
  const t = tempStore();
  try {
    const offer = AlwaysAllowRules.offerForDetails(detailsForRead(), { botId: 2, botName: 'Two' });
    const ruleRaw = AlwaysAllowRules.addRule('', offer);
    const old = {
      schema: 12,
      bots: [
        { id: 1, name: 'Rook', created: 1 },
        { id: 2, name: 'Two', created: 2, peerOpen: true, alwaysAllow: ruleRaw },
      ],
    };
    fs.writeFileSync(path.join(t.dir, 'memory.json'), JSON.stringify(old));
    const file = new Memory.MemoryFile(t.dir);
    const db = file.load();
    assert.equal(Memory.SCHEMA_VERSION, 13);
    assert.equal(db.schema, 13);
    const two = db.bots.find((b) => b.id === 2);
    assert.equal(two.alwaysAllow, ruleRaw);
    assert.equal(AlwaysAllowRules.allowsForBot(two, detailsForRead()), true);
    // A normal bot save without the field preserves rules.
    const next = Nav.applyBotUpdate(two, { job: 'Helper' }, db.bots);
    assert.equal(next.alwaysAllow, ruleRaw);
    // Reload from disk keeps it.
    file.save();
    const reloaded = new Memory.MemoryFile(t.dir).load().bots.find((b) => b.id === 2);
    assert.equal(reloaded.alwaysAllow, ruleRaw);
    assert.equal(AlwaysAllowRules.allowsForBot(reloaded, detailsForRead()), true);
    // Sync carries the field both ways.
    const sync = fs.readFileSync(path.join(__dirname, '../src/lib/sync.js'), 'utf8');
    assert.match(sync, /alwaysAllow: AlwaysAllowRules\.encode/);
    assert.match(sync, /cur\.alwaysAllow = alwaysAllow/);
    assert.equal(Sync.SyncRules.KINDS.includes('bots'), true);
  } finally {
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test('piece 78 third choice, Options list, Remove and Clear all are wired on desktop and phone', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'src/renderer/approval.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'src/renderer/approval.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/approval-preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const rendererPreload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  assert.match(html, /id="alwaysLine"/);
  assert.match(html, /id="alwaysBtn">Always allow this/);
  assert.match(js, /data\.alwaysAllowLine/);
  assert.match(js, /answer\('always'\)/);
  assert.match(preload, /answer === 'always'/);
  assert.match(main, /approveAlways\(record\.id\)/);
  assert.match(main, /type: 'chatNotice'/);
  assert.match(main, /rook:alwaysAllowRemove/);
  assert.match(main, /rook:alwaysAllowClear/);
  assert.match(rendererPreload, /alwaysAllowRemove:/);
  assert.match(rendererPreload, /alwaysAllowClear:/);
  assert.match(app, /botSetAlwaysAllowed/);
  assert.match(app, /alwaysAllowRemove/);
  assert.match(app, /botSetAlwaysClear/);
  assert.match(app, /ev\.type === 'chatNotice'/);
  const pkg = require('../package.json');
  assert.equal(pkg.version, '0.58.0');
});
