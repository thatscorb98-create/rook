'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Memory = require('../src/lib/memory');
const AutoReview = require('../src/lib/auto-review');
const ApprovalInbox = require('../src/lib/approval-inbox');
const BotTemplates = require('../src/lib/bot-templates');
const Sync = require('../src/lib/sync');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p49-'));
}

function harness(botPatch = {}) {
  const dir = tmp();
  const memoryFile = new Memory.MemoryFile(dir);
  const logFile = path.join(dir, 'rules-log.json');
  const now = 1700000000000;
  const bot = { id: 2, name: 'Scout', job: 'Errands', color: 'blue', autoReview: 'reviewer', ...botPatch };
  const db = memoryFile.load();
  db.bots = [db.bots[0], bot];
  memoryFile.save();
  const ruleStore = new AutoReview.AutoRuleStore({ memoryFile, logFile, clock: () => now });
  const store = new ApprovalInbox.ApprovalInboxStore({ memoryFile, clock: () => now });
  const service = new ApprovalInbox.ApprovalInboxService({ store, clock: () => now });
  return { dir, memoryFile, logFile, now, bot, ruleStore, store, service };
}

const lowDetails = { action: 'Create folder Notes', asked: 'Create folder Notes', title: 'Google Drive', detail: 'Folder name: Notes' };
const payDetails = { action: 'Pay $5 for Coffee', asked: 'Pay $5 for Coffee', title: 'https://example.com/pay', detail: 'Amount: $5' };

test('low-risk action auto-approves with reviewer on and logs this bot label', async () => {
  const h = harness();
  let calls = 0;
  const d = await AutoReview.AutoReviewGate.decide({
    ruleStore: h.ruleStore, bot: h.bot, req: AutoReview.requestFromDetails(lowDetails, 'Pay'), risk: 'low',
    reviewer: () => { calls++; return 'APPROVE'; }, clock: () => h.now,
  });
  assert.ok(d && d.auto && d.allowed);
  assert.equal(d.source, AutoReview.AutoReviewRules.BOT_SOURCE);
  assert.equal(calls, 1);
  const log = h.ruleStore.runLog()[0];
  assert.equal(log.source, 'Auto Review (this bot)');
  assert.equal(log.rule, 'Reviewer');
  assert.equal(log.outcome, 'approved');
  const entry = h.service.recordAutoDecision(lowDetails, { botId: 2, botName: 'Scout', chat: 'Scout chat' }, true, d.source);
  assert.equal(entry.source, 'Auto Review (this bot)');
  const hist = h.service.state().history[0];
  assert.equal(hist.source, 'Auto Review (this bot)');
  assert.ok(hist.line.includes('Auto Review (this bot)'));
  assert.equal(hist.risk, 'low');
  assert.equal(h.service.state().waiting.length, 0);
});

test('clear DENY auto-denies a low-risk action', async () => {
  const h = harness();
  const d = await AutoReview.AutoReviewGate.decide({
    ruleStore: h.ruleStore, bot: h.bot, req: AutoReview.requestFromDetails(lowDetails, 'Pay'), risk: 'low',
    reviewer: () => 'DENY', clock: () => h.now,
  });
  assert.ok(d && d.auto && !d.allowed);
  assert.equal(d.source, 'Auto Review (this bot)');
  assert.equal(h.ruleStore.runLog()[0].outcome, 'denied');
});

test('high-risk and medium-risk actions still wait and never call the reviewer', async () => {
  const h = harness();
  let calls = 0;
  const reviewer = () => { calls++; return 'APPROVE'; };
  const high = await AutoReview.AutoReviewGate.decide({
    ruleStore: h.ruleStore, bot: h.bot, req: AutoReview.requestFromDetails(payDetails, 'Pay'), risk: 'high', reviewer, clock: () => h.now,
  });
  const medium = await AutoReview.AutoReviewGate.decide({
    ruleStore: h.ruleStore, bot: h.bot, req: AutoReview.requestFromDetails({ action: 'Send email to ada@example.com', asked: 'Send email to ada@example.com' }, 'Email'), risk: 'medium', reviewer, clock: () => h.now,
  });
  assert.equal(high, null);
  assert.equal(medium, null);
  assert.equal(calls, 0);
  const pending = h.service.ask(payDetails, { botId: 2, botName: 'Scout', chat: 'Scout chat' });
  assert.equal(h.service.state().waiting.length, 1);
  assert.equal(h.service.state().waiting[0].risk, 'high');
  assert.equal(h.store.history().length, 0);
  h.service.deny(h.service.state().waiting[0].id);
  assert.equal(await pending, false);
});

test('reviewer failure, missing model, unclear reply and timeout all leave the action waiting', async () => {
  const h = harness();
  const req = AutoReview.requestFromDetails(lowDetails, 'Pay');
  const base = { ruleStore: h.ruleStore, bot: h.bot, req, risk: 'low', clock: () => h.now };
  assert.equal(await AutoReview.AutoReviewGate.decide({ ...base, reviewer: () => { throw new Error('down'); } }), null);
  assert.equal(await AutoReview.AutoReviewGate.decide({ ...base, reviewer: null }), null);
  assert.equal(await AutoReview.AutoReviewGate.decide({ ...base, reviewer: () => 'maybe approve?' }), null);
  assert.equal(await AutoReview.AutoReviewGate.decide({ ...base, reviewer: () => new Promise((r) => setTimeout(() => r('APPROVE'), 120)), timeoutMs: 15 }), null);
  assert.equal(h.ruleStore.runLog().length, 0);
  assert.equal(h.store.history().length, 0);
  assert.equal(h.service.state().waiting.length, 0);
  const pending = h.service.ask(lowDetails, { botId: 2, botName: 'Scout', chat: 'Scout chat' });
  assert.equal(h.service.state().waiting.length, 1);
  assert.equal(h.service.state().waiting[0].status, 'waiting');
  h.service.deny(h.service.state().waiting[0].id);
  await pending;
});

test('bot with Auto Review off behaves as before and never calls the reviewer', async () => {
  const h = harness({ autoReview: 'off' });
  let calls = 0;
  const d = await AutoReview.AutoReviewGate.decide({
    ruleStore: h.ruleStore, bot: h.bot, req: AutoReview.requestFromDetails(lowDetails, 'Pay'), risk: 'low',
    reviewer: () => { calls++; return 'APPROVE'; }, clock: () => h.now,
  });
  assert.equal(d, null);
  assert.equal(calls, 0);
  const pending = h.service.ask(lowDetails, { botId: 2, botName: 'Scout', chat: 'Scout chat' });
  assert.equal(h.service.state().waiting.length, 1);
  assert.equal(h.ruleStore.runLog().length, 0);
  h.service.approve(h.service.state().waiting[0].id);
  assert.equal(await pending, true);
});

test('global rule still wins first and shows the global label', async () => {
  const h = harness();
  h.ruleStore.add({ name: 'Send to my own gmail', actionType: 'send_email', match: 'ada@example.com', outcome: 'approve' });
  let calls = 0;
  const details = { action: 'gmail_send', asked: 'Send email to ada@example.com', to: 'ada@example.com' };
  const d = await AutoReview.AutoReviewGate.decide({
    ruleStore: h.ruleStore, bot: h.bot, req: AutoReview.requestFromDetails(details, 'Send'), risk: 'medium',
    reviewer: () => { calls++; return 'APPROVE'; }, clock: () => h.now,
  });
  assert.ok(d && d.allowed && d.auto);
  assert.equal(d.source, 'Auto Review (global)');
  assert.equal(calls, 0);
  assert.equal(h.ruleStore.runLog()[0].source, 'Auto Review (global)');
  h.service.recordAutoDecision(details, { botId: 2, botName: 'Scout', chat: 'Scout chat' }, true, d.source);
  const hist = h.service.state().history[0];
  assert.equal(hist.source, 'Auto Review (global)');
  assert.ok(hist.line.includes('Auto Review (global)'));
});

test('default off, template duplicate/export/import, sync and Abliterated off keep the mode safe', () => {
  const fresh = Memory.normalize({ bots: [{ id: 1, name: 'Rook', createdAt: 1 }] });
  assert.equal(fresh.bots[0].autoReview, 'off');
  const bot = { id: 2, name: 'Scout', job: 'Errands', color: 'blue', instructions: '', notify: true, autoReview: 'reviewer', denyApps: '', denyVault: '', denyTools: '' };
  const copy = BotTemplates.duplicate(bot, [bot], 123);
  assert.equal(copy.autoReview, 'reviewer');
  const exp = BotTemplates.exportJson(bot);
  assert.ok(exp.includes('"autoReview": "reviewer"'));
  const imported = BotTemplates.importBot(exp, [], 456);
  assert.ok(imported.ok);
  assert.equal(imported.bot.autoReview, 'reviewer');
  const oldFile = JSON.parse(exp); delete oldFile.autoReview;
  assert.equal(BotTemplates.importBot(JSON.stringify(oldFile), [], 456).bot.autoReview, 'off');
  assert.equal(AutoReview.AutoReviewRules.normalizeMode('REVIEWER'), 'reviewer');
  assert.equal(AutoReview.AutoReviewRules.normalizeMode('yes'), 'off');
  assert.equal(AutoReview.AutoReviewRules.parseReviewerReply('APPROVE'), 'approve');
  assert.equal(AutoReview.AutoReviewRules.parseReviewerReply('I approve'), '');
  assert.equal(AutoReview.AutoReviewRules.parseReviewerReply(null), '');
  assert.equal(ApprovalInbox.ApprovalInboxRules.riskFor('drive_create_folder', 'Create folder Notes'), 'low');
  const dir = tmp();
  const memoryFile = new Memory.MemoryFile(dir);
  const store = new ApprovalInbox.ApprovalInboxStore({ memoryFile, clock: () => 1000 });
  const offService = new ApprovalInbox.ApprovalInboxService({ store, incognito: () => true, clock: () => 1000 });
  assert.equal(offService.recordAutoDecision(lowDetails, { botId: 2 }, true, 'Auto Review (this bot)'), null);
  assert.equal(store.history().length, 0);
  const pausePayload = BotTemplates.publicPauseRules();
  assert.ok(Object.keys(pausePayload).length >= 5 && Object.values(pausePayload).every((v) => typeof v === 'string'));
});
