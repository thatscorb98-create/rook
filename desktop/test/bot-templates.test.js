'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Memory = require('../src/lib/memory');
const Agent = require('../src/lib/agent');
const Prompt = require('../src/lib/prompt');
const Templates = require('../src/lib/bot-templates');

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p48-'));
  return { dir, memoryFile: new Memory.MemoryFile(dir) };
}

test('six ready-made templates with the same words as the phone, and pause words', () => {
  assert.deepEqual(Templates.ALL.map((t) => t.label), ['Blank', 'Researcher', 'Writer', 'Coder', 'Planner', 'Errand runner']);
  const ready = Templates.ALL.filter((t) => t.key !== 'blank');
  for (const t of ready) {
    assert.ok(t.job.trim() && t.instructions.trim() && t.color && t.model, t.key);
    assert.ok(t.denyTools.length > 0, t.key);
  }
  assert.equal(Templates.byKey('missing').key, 'blank');
  assert.equal(Templates.NO_SECRETS_LINE, 'No keys, no chats, no memory and no Vault values are in the file.');
  assert.equal(Templates.PauseRules.CHAT_LINE, 'This bot is paused.');
  assert.equal(Templates.PauseRules.PAUSE, 'Pause bot');
  assert.equal(Templates.PauseRules.RESUME, 'Resume');
  assert.equal(Templates.PauseRules.TAG, 'Paused');
  assert.equal(Templates.PauseRules.pauseLine('Scout'), 'Paused Scout. Its automations will not start until you resume it.');
  assert.equal(Templates.PauseRules.resumeLine('Scout'), 'Resumed Scout. Its automations can start again.');
});

test('Researcher template bot makes a real reply through Agent and Prompt', async () => {
  const t = Templates.byKey('researcher');
  const bot = { id: 2, name: 'Researcher', job: t.job, color: t.color, model: t.model, denyApps: '', denyVault: '', denyTools: t.denyTools.join(','), instructions: t.instructions, paused: false };
  const system = Prompt.delegatedSystem(bot, '', 'Rook', 1);
  assert.ok(system.includes(t.instructions));
  let asked = 0;
  let seenSystem = '';
  const out = await Agent.run({
    endpoints: [{ provider: 'custom', displayName: 'Test', baseUrl: 'http://localhost', key: 'k', model: 'm' }],
    system, history: [{ role: 'user', content: 'What is the capital of France?' }],
    tools: { run: async () => ({ ok: true, text: 'unused' }) }, maxSteps: 2, retryDelayMs: 0,
    chatImpl: async (_e, sys) => { asked++; seenSystem = sys; return 'Paris is the capital of France. Source: https://example.com/paris'; },
  });
  assert.equal(asked, 1);
  assert.ok(seenSystem.includes(t.instructions));
  assert.match(out, /Paris is the capital of France/);
  assert.match(out, /example\.com\/paris/);
  // The group prompt carries the same instructions.
  assert.ok(Prompt.groupSystem(bot, '', [], [], 1, '').includes(t.instructions));
});

test('duplicate copies settings, permissions and instructions but no chat or memory', () => {
  const { memoryFile } = tempStore();
  const db = memoryFile.load();
  const source = { id: 2, name: 'Scout', job: 'Looks ahead', color: 'violet', archived: false, createdAt: 100, notify: false, lead: false, model: 'gemini', denyApps: 'calendar,contacts', denyVault: 'vault-1', denyTools: 'send_sms,gmail_send', instructions: 'Watch the road and report plainly.', paused: true };
  db.bots.push(source);
  db.facts.push({ id: 1, botId: 2, text: 'Scout knows the road is clear.', learnedAt: 100, source: 'chat' });
  db.messages.push({ id: 1, botId: 2, role: 'user', content: 'Scout private chat', createdAt: 100 });
  db.skills.push({ id: 1, botId: 2, name: 'Scout skill', whenToUse: 'always', steps: 'look', createdAt: 100, updatedAt: 100 });
  db.library.push({ id: 'lib-1', botId: 2, title: 'Scout library item', kind: 'result', createdAt: 100 });
  memoryFile.save();

  const copy = Templates.duplicate(source, db.bots, 500);
  const newId = db.bots.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;
  db.bots.push({ id: newId, ...copy });
  memoryFile.save();

  assert.equal(copy.name, 'Scout copy');
  assert.equal(copy.job, source.job);
  assert.equal(copy.instructions, source.instructions);
  assert.equal(copy.color, source.color);
  assert.equal(copy.model, source.model);
  assert.equal(copy.notify, source.notify);
  assert.equal(copy.denyApps, source.denyApps);
  assert.equal(copy.denyVault, source.denyVault);
  assert.equal(copy.denyTools, source.denyTools);
  assert.equal(copy.paused, false);
  assert.equal(copy.lead, false);
  assert.equal(newId, 3);
  assert.equal(Templates.uniqueCopyName('Scout', db.bots), 'Scout copy 2');

  const loaded = new Memory.MemoryFile(memoryFile.dir).load();
  assert.equal(loaded.bots.find((b) => b.id === 2).instructions, source.instructions);
  assert.equal(loaded.bots.find((b) => b.id === 2).paused, true);
  assert.equal(loaded.bots.find((b) => b.id === newId).name, 'Scout copy');
  // No rows moved or copied to the new bot: facts, chats, skills and library stay only with Scout.
  assert.deepEqual(loaded.facts.filter((f) => Number(f.botId) === newId), []);
  assert.deepEqual(loaded.messages.filter((m) => Number(m.botId) === newId), []);
  assert.deepEqual(loaded.skills.filter((s) => Number(s.botId) === newId), []);
  assert.deepEqual(loaded.library.filter((l) => Number(l.botId) === newId), []);
  // The original's chat and memory are unchanged.
  assert.equal(loaded.facts.filter((f) => Number(f.botId) === 2).length, 1);
  assert.equal(loaded.messages.filter((m) => Number(m.botId) === 2).length, 1);
  assert.equal(loaded.skills.filter((s) => Number(s.botId) === 2).length, 1);
});

test('pause stops automation gate and resume allows it again', () => {
  const source = { id: 1, name: 'Rook', job: 'Primary', color: 'blue', paused: false, instructions: '' };
  assert.equal(Templates.PauseRules.isPaused([source], 1), false);
  source.paused = true;
  assert.equal(Templates.PauseRules.isPaused([source], 1), true);
  assert.equal(Templates.PauseRules.blockedLine('Rook'), 'Rook is paused. Nothing started.');
  // Nothing is deleted by pause: the bot record stays.
  const { memoryFile } = tempStore();
  const db = memoryFile.load();
  db.bots[0].paused = true;
  memoryFile.save();
  const loaded = new Memory.MemoryFile(memoryFile.dir).load();
  assert.equal(loaded.bots.length, 1);
  assert.equal(loaded.bots[0].paused, true);
  const reopened = new Memory.MemoryFile(memoryFile.dir);
  reopened.load().bots[0].paused = false;
  reopened.save();
  assert.equal(new Memory.MemoryFile(memoryFile.dir).load().bots[0].paused, false);
});

test('exported then imported bot matches original, with no keys, chats, memory or Vault values', () => {
  const original = { id: 12, name: 'Planner', job: 'Turns goals into short plans', color: 'teal', archived: false, createdAt: 1234, notify: false, lead: false, model: 'nvidia', denyApps: 'calendar,contacts', denyVault: 'vault-1,vault-2', denyTools: 'send_sms,gmail_send,stripe_refund', instructions: 'Plan plainly and check each step.', paused: true };
  const fileName = Templates.exportFileName(original.name);
  assert.ok(fileName.endsWith('.rookbot'));
  const json = Templates.exportJson(original);
  for (const banned of ['apiKey', 'sk-', 'messages', 'facts', 'chats', 'vaultValues', 'library', 'runs']) assert.ok(!json.includes(banned), banned);
  assert.ok(json.includes('"format": "rook-bot"'));
  assert.ok(json.includes('"version": 1'));
  const line = Templates.exportLine(original.name, fileName);
  assert.ok(line.startsWith('Exported Planner to Planner.rookbot.'));
  assert.ok(line.includes(Templates.NO_SECRETS_LINE));

  const res = Templates.importBot(json, [{ id: 1, name: 'Rook', job: '', color: 'blue' }], 9999);
  assert.equal(res.ok, true);
  const imported = res.bot;
  assert.equal(imported.name, original.name);
  assert.equal(imported.job, original.job);
  assert.equal(imported.instructions, original.instructions);
  assert.equal(imported.color, original.color);
  assert.equal(imported.model, original.model);
  assert.equal(imported.notify, original.notify);
  assert.equal(imported.paused, original.paused);
  assert.equal(imported.denyApps, original.denyApps.split(',').sort().join(','));
  assert.equal(imported.denyVault, original.denyVault.split(',').sort().join(','));
  assert.equal(imported.denyTools, original.denyTools.split(',').sort().join(','));
  assert.equal(imported.lead, false);
  assert.equal(imported.archived, false);
  assert.equal(imported.createdAt, 9999);

  const clash = Templates.importBot(json, [{ id: 1, name: 'Rook', job: '', color: 'blue' }, original], 9999);
  assert.equal(clash.ok, true);
  assert.equal(clash.bot.name, 'Planner copy');
  assert.equal(clash.bot.instructions, original.instructions);
  assert.equal(clash.bot.denyTools, 'gmail_send,send_sms,stripe_refund');

  assert.equal(Templates.importBot('not json', []).ok, false);
  assert.equal(Templates.importBot('{"format":"other"}', []).ok, false);
  assert.equal(Templates.importBot('{"format":"rook-bot","version":9}', []).ok, false);
  assert.equal(Templates.importBot('{"format":"rook-bot","version":1,"name":"","job":""}', []).ok, false);
});
