'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Memory = require('../src/lib/memory');
const Sync = require('../src/lib/sync');
const Nav = require('../src/lib/nav');
const { ApprovalInboxRules, ApprovalInboxStore, ApprovalInboxService } = require('../src/lib/approval-inbox');

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p47-'));
  const memoryFile = new Memory.MemoryFile(dir);
  return { dir, memoryFile };
}

function makeService(opts = {}) {
  const { dir, memoryFile } = tempStore();
  let now = opts.now || 1_700_000_000_000;
  const store = new ApprovalInboxStore({ memoryFile, clock: () => now });
  const service = new ApprovalInboxService({
    store,
    clock: () => now,
    incognito: opts.incognito || (() => false),
  });
  return { dir, memoryFile, store, service, advance: (ms) => { now += ms; }, setNow: (n) => { now = n; }, getNow: () => now };
}

const details = {
  action: 'mail_send',
  title: 'Send email to ada@example.com',
  asked: 'Send email to ada@example.com',
  detail: 'To: ada@example.com\nSubject: Dues\nPlease pay 50',
  extra: '',
};
const ctx = { botId: 2, botName: 'Scout', chat: 'Scout chat' };

test('piece 47 approve from inbox runs the real ask effect', async () => {
  const h = makeService();
  let ran = 0;
  const pending = h.service.ask(details, ctx).then((yes) => { if (yes) { ran++; return 'sent'; } return 'stopped'; });
  const st0 = h.service.state();
  assert.equal(st0.waitingCount, 1);
  assert.equal(st0.waiting[0].botName, 'Scout');
  assert.equal(st0.waiting[0].chat, 'Scout chat');
  assert.equal(st0.waiting[0].riskLabel, 'Medium risk');
  assert.equal(ran, 0);
  const r = h.service.approve(st0.waiting[0].id);
  assert.equal(r.ok, true);
  assert.equal(r.live, true);
  assert.equal(await pending, 'sent');
  assert.equal(ran, 1);
  const st1 = h.service.state();
  assert.equal(st1.waitingCount, 0);
  assert.equal(st1.history.length, 1);
  assert.equal(st1.history[0].action, 'approved');
  assert.equal(st1.history[0].botName, 'Scout');
  assert.equal(st1.history[0].title, 'Approved');
  assert.ok(st1.history[0].line.includes('Bot: Scout'));
});

test('piece 47 deny from inbox stops the real ask effect', async () => {
  const h = makeService();
  let ran = 0;
  const pending = h.service.ask(details, ctx).then((yes) => { if (yes) { ran++; return 'sent'; } return 'stopped'; });
  const rec = h.service.state().waiting[0];
  const r = h.service.deny(rec.id);
  assert.equal(r.ok, true);
  assert.equal(await pending, 'stopped');
  assert.equal(ran, 0);
  const st = h.service.state();
  assert.equal(st.waitingCount, 0);
  assert.equal(st.history.length, 1);
  assert.equal(st.history[0].action, 'denied');
  assert.equal(st.history[0].title, 'Denied');
});

test('piece 47 snoozed item leaves waiting and returns when expired', async () => {
  const h = makeService();
  let ran = 0;
  const pending = h.service.ask(details, ctx).then((yes) => { if (yes) ran++; return yes; });
  const rec = h.service.state().waiting[0];
  const s = h.service.snooze(rec.id, '15m');
  assert.equal(s.ok, true);
  assert.equal(s.until, h.getNow() + 15 * 60 * 1000);
  assert.equal(h.service.state().waitingCount, 0);
  assert.equal(h.service.state().history[0].action, 'snoozed');
  assert.ok(h.service.state().history[0].line.includes('Snoozed until'));
  h.setNow(s.until - 1);
  assert.equal(h.service.state().waitingCount, 0);
  h.setNow(s.until + 1);
  const back = h.service.state();
  assert.equal(back.waitingCount, 1);
  assert.equal(back.waiting[0].id, rec.id);
  assert.equal(back.waiting[0].status, 'waiting');
  assert.equal(h.service.approve(back.waiting[0].id).ok, true);
  assert.equal(await pending, true);
  assert.equal(ran, 1);
});

test('piece 47 dismissed item stops the live ask and stays in history after the card is gone', async () => {
  const h = makeService();
  let ran = 0;
  const pending = h.service.ask(details, ctx).then((yes) => { if (yes) ran++; return yes; });
  const rec = h.service.state().waiting[0];
  assert.equal(h.service.dismiss(rec.id).ok, true);
  assert.equal(await pending, false);
  assert.equal(ran, 0);
  const st = h.service.state();
  assert.equal(st.waitingCount, 0);
  assert.equal(st.history.length, 1);
  assert.equal(st.history[0].action, 'dismissed');
  assert.equal(st.history[0].title, 'Dismissed');
  assert.equal(st.history[0].botName, 'Scout');
  assert.ok(st.history[0].line.includes('Dismissed'));
  // Kept on disk after the waiting card is gone.
  const reloaded = new ApprovalInboxStore({ memoryFile: new Memory.MemoryFile(h.dir) });
  assert.equal(reloaded.waiting().length, 0);
  assert.equal(reloaded.history().length, 1);
  assert.equal(reloaded.history()[0].action, 'dismissed');
});

test('piece 47 abliterated inbox is off and writes nothing', async () => {
  const h = makeService({ incognito: () => true });
  const st = h.service.state();
  assert.equal(st.off, true);
  assert.equal(st.line, 'Approvals: off');
  assert.equal(st.waitingCount, 0);
  assert.equal(await h.service.ask(details, ctx), false);
  assert.equal(h.service.approve(1).ok, false);
  assert.equal(h.store.all().length, 0);
  assert.equal(h.store.history().length, 0);
  assert.equal(h.service.state().line, 'Approvals: off');
});

test('piece 47 words, risk labels, order, empty state and tomorrow snooze', () => {
  const R = ApprovalInboxRules;
  assert.equal(R.EMPTY, 'Nothing is waiting on you.');
  assert.equal(R.OFF_LINE, 'Approvals: off');
  assert.equal(R.riskLabel(R.riskFor('request_payment', 'Pay $5')), 'High risk');
  assert.equal(R.riskLabel(R.riskFor('delete_task', 'Delete task')), 'High risk');
  assert.equal(R.riskLabel(R.riskFor('gmail_send', 'Send email')), 'Medium risk');
  assert.equal(R.riskLabel('low'), 'Low risk');
  assert.deepEqual([R.APPROVE, R.DENY, R.SNOOZE_15, R.SNOOZE_1H, R.SNOOZE_TOMORROW, R.DISMISS],
    ['Approve', 'Deny', 'Snooze 15 min', 'Snooze 1 hour', 'Snooze Tomorrow', 'Dismiss']);
  assert.equal(R.badgeSuffix(2), ' · 2 waiting');
  assert.equal(R.badgeSuffix(0), '');
  const now = new Date(2026, 11, 27, 22, 30, 0, 0).getTime();
  const until = new Date(R.snoozeUntil(now, 'tomorrow'));
  assert.equal(until.getFullYear(), 2026);
  assert.equal(until.getMonth(), 11);
  assert.equal(until.getDate(), 28);
  assert.equal(until.getHours(), 9);
  assert.equal(until.getMinutes(), 0);
  assert.equal(R.formatTime(new Date(2026, 11, 27, 19, 4).getTime()), 'Dec 27, 19:04');
  // Same words on the hub row and the top-bar badge.
  const rows = Nav.areaRows('approvals');
  assert.ok(rows.some((r) => r.key === 'approval-inbox' && r.target === 'approvals' && r.title === 'Approval Inbox'));
  assert.equal(Nav.tabForView('approvals'), 'hub-approvals');
});

test('piece 47 empty state is plain and live state updates on ask', async () => {
  const h = makeService();
  const st = h.service.state();
  assert.equal(st.waitingCount, 0);
  assert.equal(st.empty, 'Nothing is waiting on you.');
  assert.equal(st.historyEmpty, 'No decisions yet.');
  let onChangeCount = 0;
  const { memoryFile } = tempStore();
  const store = new ApprovalInboxStore({ memoryFile });
  const service = new ApprovalInboxService({ store, onChange: () => { onChangeCount++; } });
  const p = service.ask(details, ctx);
  assert.equal(onChangeCount, 1);
  assert.equal(service.state().waitingCount, 1);
  service.deny(service.state().waiting[0].id);
  await p;
  assert.equal(onChangeCount, 2);
});

test('piece 47 sync stays compatible: approvals ride in rules kind without new sync kinds', () => {
  const a = tempStore();
  const b = tempStore();
  const storeA = new ApprovalInboxStore({ memoryFile: a.memoryFile });
  const serviceA = new ApprovalInboxService({ store: storeA });
  const rec = storeA.add(details, ctx, 5000);
  storeA.setStatus(rec.id, 'approved', 6000);
  storeA.addHistory(rec, 'approved', 6000);
  const store = new Sync.SyncStore(a.dir);
  assert.equal(Sync.SyncRules.KINDS.includes('rules'), true);
  assert.equal(Sync.SyncRules.KINDS.includes('approvals'), false);
  const mirrorA = new Sync.DesktopMirror(a.memoryFile);
  mirrorA.export(store, 'desktopA', 7000);
  const rulesStore = new Sync.SyncStore(b.dir);
  const rules = store.read('rules');
  assert.ok(rules.some((r) => r.data && r.data.recordKind === 'approval' && r.data.what === details.asked));
  assert.ok(rules.some((r) => r.data && r.data.recordKind === 'approval_history' && r.data.action === 'approved'));
  const dbB = b.memoryFile.load();
  // Existing rules parsing ignores approval records safely on an old client; a new client applies them.
  const mirrorB = new Sync.DesktopMirror(b.memoryFile);
  const ids = new Sync.SyncIds(rulesStore.readIds());
  for (const r of rules) mirrorB.apply('rules', r, ids);
  b.memoryFile.save();
  const rowsB = dbB.approvals || [];
  assert.equal(rowsB.length, 1);
  assert.equal(rowsB[0].botName, 'Scout');
  assert.equal(rowsB[0].status, 'approved');
  assert.equal((dbB.approvalHistory || []).length, 1);
  assert.equal((dbB.approvalHistory || [])[0].action, 'approved');
  assert.equal(serviceA.state().waitingCount, 0);
});
