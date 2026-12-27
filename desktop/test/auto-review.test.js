'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const { AutoReviewRules, AutoRuleStore, requestFromDetails } = require('../src/lib/auto-review');

function setup() {
  const t = tmpDirs();
  const memoryFile = new M.MemoryFile(t.userData);
  let now = 1000;
  const logFile = path.join(t.userData, 'rules-log.json');
  const store = new AutoRuleStore({ memoryFile, logFile, clock: () => now++ });
  return { t, memoryFile, store, logFile };
}

test('auto review validation and exact matching', () => {
  const { t, store } = setup();
  try {
    assert.equal(store.add({ name: '', actionType: 'send_email', match: 'a@b.com', outcome: 'deny' }).error, 'A rule needs a name.');
    assert.equal(store.add({ name: 'x', actionType: 'send_email', match: '', outcome: 'deny' }).error, 'A rule needs an exact match.');
    assert.equal(store.add({ name: 'x', actionType: 'send_email', match: '*@b.com', outcome: 'deny' }).error, 'Exact match only: no * or ? wildcards.');
    assert.equal(store.add({ name: 'x', actionType: 'send_email', match: 'a@b.com', outcome: 'approve', }).ok, true);
    assert.match(store.add({ name: 'x', actionType: 'send_email', match: 'c@b.com', outcome: 'deny' }).error, /already exists/);
    assert.match(store.add({ name: 'pay', actionType: 'payment', match: 'request_payment', outcome: 'approve' }).error, /can only auto-deny/);
    assert.equal(AutoReviewRules.ruleMatches({ match: 'example.com' }, 'send_email', ['person@example.com']), true);
    assert.equal(AutoReviewRules.ruleMatches({ match: 'example.com' }, 'send_email', ['person@notexample.com']), false);
    assert.equal(AutoReviewRules.ruleMatches({ match: '+1 555 000 1111' }, 'send_sms', ['+15550001111']), true);
  } finally { t.cleanup(); }
});

test('auto review deny wins over approve and restricted actions never auto-approve', () => {
  const { t, store } = setup();
  try {
    assert.equal(store.add({ name: 'Allow domain', actionType: 'send_email', match: 'example.com', outcome: 'approve' }).ok, true);
    assert.equal(store.add({ name: 'Block one', actionType: 'send_email', match: 'boss@example.com', outcome: 'deny' }).ok, true);
    const badPay = store.add({ name: 'Block pay', actionType: 'payment', match: 'request_payment', outcome: 'approve' });
    assert.equal(badPay.ok, false);
    assert.match(badPay.error, /can only auto-deny/);
    assert.equal(store.add({ name: 'Block pay', actionType: 'payment', match: 'request_payment', outcome: 'deny' }).ok, true);
    // Even a crafted approve rule for a restricted action can never approve.
    const crafted = [{ id: 99, name: 'Crafted pay', enabled: true, actionType: 'payment', match: 'request_payment', outcome: 'approve' }];
    assert.equal(AutoReviewRules.evaluate(crafted, { tool: 'request_payment', action: 'Request payment of $5', args: {} }), null);
    const allowed = store.decide({ tool: 'mail_send', action: 'Send email to friend@example.com', args: { to: 'friend@example.com' } });
    assert.equal(allowed.allowed, true);
    assert.equal(allowed.rule, 'Allow domain');
    const denied = store.decide({ tool: 'mail_send', action: 'Send email to boss@example.com', args: { to: 'boss@example.com' } });
    assert.equal(denied.allowed, false);
    assert.equal(denied.rule, 'Block one');
    assert.equal(denied.line, 'Auto-denied by rule Block one');
    const pay = store.decide({ tool: 'request_payment', action: 'Request payment of $5', args: {} });
    assert.equal(pay.allowed, false);
    assert.equal(pay.rule, 'Block pay');
    // A disabled rule does nothing.
    const rules = store.rules();
    const allow = rules.find((r) => r.name === 'Allow domain');
    store.setEnabled(allow.id, false);
    assert.equal(store.decide({ tool: 'mail_send', action: 'Send email to friend@example.com', args: { to: 'friend@example.com' } }), null);
  } finally { t.cleanup(); }
});

test('auto review run log is plain, newest first, capped at 50 and stored separately', () => {
  const { t, store, logFile, memoryFile } = setup();
  try {
    store.add({ name: 'Block spam', actionType: 'send_email', match: 'spam.com', outcome: 'deny' });
    for (let i = 0; i < 55; i++) {
      store.decide({ tool: 'mail_send', action: 'Send email to user' + i + '@spam.com', args: { to: 'user' + i + '@spam.com' } });
    }
    const log = store.runLog();
    assert.equal(log.length, 50);
    assert.match(log[0].action, /user54@spam.com/);
    assert.equal(log[0].rule, 'Block spam');
    assert.equal(log[0].outcome, 'denied');
    assert.equal(typeof log[0].at, 'number');
    const disk = JSON.parse(fs.readFileSync(logFile, 'utf8'));
    assert.equal(disk.entries.length, 50);
    // Rules live in memory.json; the log does not leak into memory.json.
    assert.equal(memoryFile.load().rules.length, 1);
    assert.equal(JSON.stringify(memoryFile.load()).includes('user54@spam.com'), false);
  } finally { t.cleanup(); }
});

test('auto review update, toggle, delete and duplicate names', () => {
  const { t, store } = setup();
  try {
    const a = store.add({ name: 'A', actionType: 'send_email', match: 'a@x.com', outcome: 'deny' });
    const b = store.add({ name: 'B', actionType: 'send_email', match: 'b@x.com', outcome: 'approve' });
    assert.equal(store.update(a.rule.id, { name: 'B', actionType: 'send_email', match: 'a@x.com', outcome: 'deny' }).ok, false);
    const up = store.update(b.rule.id, { name: 'B2', actionType: 'send_email', match: 'b2@x.com', outcome: 'approve' });
    assert.equal(up.ok, true);
    assert.equal(up.rule.name, 'B2');
    assert.equal(store.setEnabled(b.rule.id, false).ok, true);
    assert.equal(store.rules().find((r) => r.id === b.rule.id).enabled, false);
    assert.equal(store.delete(a.rule.id).ok, true);
    assert.equal(store.rules().length, 1);
    assert.equal(store.update(999, { name: 'Z', actionType: 'send_email', match: 'z@x.com', outcome: 'deny' }).error, 'That rule was not found.');
  } finally { t.cleanup(); }
});

test('auto review public page rule denies publish only when explicitly matched', () => {
  const { t, store } = setup();
  try {
    assert.equal(AutoReviewRules.evaluatePublicPage(store.rules()), null);
    store.add({ name: 'No publishing', actionType: 'public_page_publish', match: 'share_page', outcome: 'deny' });
    const hit = AutoReviewRules.evaluatePublicPage(store.rules());
    assert.equal(hit.name, 'No publishing');
    assert.equal(AutoReviewRules.denyLine(hit.name, 'the page was not published.'), 'Denied by rule "No publishing": the page was not published.');
  } finally { t.cleanup(); }
});

test('approval request mapping and desktop wiring for Rules', () => {
  const req = requestFromDetails({ action: 'mail_send', asked: 'Send email to friend@example.com', to: 'friend@example.com' });
  assert.equal(req.tool, 'mail_send');
  assert.equal(req.args.to, 'friend@example.com');
  const sms = requestFromDetails({ action: 'send_sms', asked: 'Send SMS to +15550001111' });
  assert.equal(sms.args.number, '+15550001111');
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  assert.ok(main.includes('const auto = await autoReviewDecision(details, order, c);'));
  assert.ok(main.includes('evaluatePublicPage(ruleStore.rules())'));
  assert.ok(preload.includes('rulesGet:'));
  assert.ok(app.includes('showView(row.target)'));
  assert.ok(require('../src/lib/nav').areaRows('approvals').some((r) => r.target === 'rules'));
  assert.ok(app.includes('async function renderRules()'));
});
