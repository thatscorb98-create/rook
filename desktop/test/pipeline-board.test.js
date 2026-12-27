'use strict';
// Piece 53: lead pipeline and next-step board. Shared rules with the phone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Lrw = require('../src/lib/lrw');
const Deals = require('../src/lib/lrw-deals');
const Pipeline = require('../src/lib/lrw-pipeline');
const Metrics = require('../src/lib/lrw-metrics');
const { SyncService } = require('../src/lib/sync-service');

const T0 = Date.UTC(2026, 11, 27, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const LINK = { id: 'plink_test1', object: 'payment_link', url: 'https://buy.stripe.com/test_abc123', active: true };

function tmpDir(prefix = 'p53-') { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }
function wsNew() { const ws = Lrw.defaultWorkspace(T0); ws.updatedAt = T0; return ws; }
function addLead(ws, name, extra = {}) {
  const lead = {
    id: 'lead-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, address: '12 Main St, Cleveland, OH', phone: '216-555-0100',
    url: 'https://' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.example', gap: 'no clear call button', niche: '', service: 'Website', source: 'Tavily',
    contactForm: '', foundAt: T0 - 5 * DAY, lastSendAt: 0, nextFollowUpAt: 0, followUpCount: 0, followUpState: '', followUpStopReason: '',
    sorter: '', needsPerson: false, lastReplyAt: 0, ...extra,
  };
  ws.leads.push(lead);
  return lead;
}
function addDemo(ws, name) {
  ws.demos.push({ id: 'demo-' + name.toLowerCase(), lead: name, title: name + ' demo', file: 'demo.html', createdAt: T0 });
}
function ev(ws, name, kind, at, extra = {}) {
  return Lrw.addEvent(ws, { name, kind, outcome: 'ok', bot: 'Rook', ...extra }, at);
}
function rowOf(ws, name, now = T0 + 1000) {
  return Pipeline.board(ws, 'all', now).rows.find((r) => r.name === name);
}

test('stages move by themselves from real events', () => {
  // Found -> Demo built -> Outreach sent -> Replied -> Call booked -> Visit booked -> Deal won -> Paid.
  const ws = wsNew();
  addLead(ws, 'Alpha', { foundAt: T0 - 10 * DAY });
  assert.equal(rowOf(ws, 'Alpha').stage.label, 'Found');
  addDemo(ws, 'Alpha');
  assert.equal(rowOf(ws, 'Alpha').stage.label, 'Demo built');
  ev(ws, 'Alpha', 'email_sent', T0 - 8 * DAY);
  assert.equal(rowOf(ws, 'Alpha').stage.label, 'Outreach sent');
  ev(ws, 'Alpha', 'reply_received', T0 - 7 * DAY, { sorter: 'interested' });
  assert.equal(rowOf(ws, 'Alpha').stage.label, 'Replied');
  ev(ws, 'Alpha', 'call_made', T0 - 6 * DAY);
  assert.equal(rowOf(ws, 'Alpha').stage.label, 'Call booked');
  ev(ws, 'Alpha', 'visit_made', T0 - 5 * DAY);
  assert.equal(rowOf(ws, 'Alpha').stage.label, 'Visit booked');
  const made = Deals.markWon(ws, 'Alpha', T0 - 4 * DAY);
  assert.equal(made.ok, true);
  assert.equal(rowOf(ws, 'Alpha').stage.label, 'Deal won');
  Deals.applyPaymentLink(ws, made.deal.id, LINK, T0 - 3 * DAY);
  assert.equal(rowOf(ws, 'Alpha').stage.label, 'Deal won');
  Deals.applyStripeRead(ws, made.deal.id, { ...LINK, active: true }, [{ id: 'cs_paid', payment_link: 'plink_test1', payment_status: 'paid', amount_total: 34900, created: Math.floor(T0 / 1000), payment_intent: 'pi_1' }], T0 - 2 * DAY);
  const paid = rowOf(ws, 'Alpha');
  assert.equal(paid.stage.label, 'Paid');
  assert.equal(paid.stage.isOverride, false);
  assert.equal(paid.dollarsCents, 34900);

  // A lost deal and a cold lead move by themselves too.
  addLead(ws, 'Lost Lead');
  ev(ws, 'Lost Lead', 'deal_lost', T0 - 2 * DAY);
  assert.equal(rowOf(ws, 'Lost Lead').stage.label, 'Lost');
  addLead(ws, 'Cold Lead', { followUpState: 'stopped', followUpStopReason: 'two follow-ups sent', lastSendAt: T0 - 9 * DAY });
  ev(ws, 'Cold Lead', 'email_sent', T0 - 12 * DAY);
  ev(ws, 'Cold Lead', 'follow_up_sent', T0 - 9 * DAY);
  assert.equal(rowOf(ws, 'Cold Lead').stage.label, 'Cold');

  // A later send does not drag a replied lead backward.
  addLead(ws, 'Beta');
  ev(ws, 'Beta', 'reply_received', T0 - 8 * DAY, { sorter: 'unclear' });
  ev(ws, 'Beta', 'follow_up_sent', T0 - 2 * DAY);
  assert.equal(rowOf(ws, 'Beta').stage.label, 'Replied');
});

test('a hand override wins and survives a reload and a sync round trip', async () => {
  const dir = tmpDir();
  const store = new Lrw.LrwWorkspace({ dir });
  let ws = store.load();
  addLead(ws, 'Alpha');
  addLead(ws, 'Beta');
  Deals.markWon(ws, 'Beta', T0 - DAY);
  let res = Pipeline.setStageOverride(ws, 'Alpha', 'call_booked', T0);
  assert.equal(res.ok, true);
  assert.equal(res.stage.line, 'Call booked · set by you');
  // The hand override wins over the automatic Found stage.
  const autoRow = Pipeline.board(ws, 'all', T0 + 1000).rows.find((r) => r.name === 'Alpha');
  assert.equal(autoRow.stage.key, 'call_booked');
  assert.equal(autoRow.stage.line, 'Call booked · set by you');
  assert.equal(autoRow.stage.isOverride, true);
  assert.equal(autoRow.nextStep.kind, 'call');
  // Paid can never be set by hand; it comes only from Stripe.
  const paidDenied = Pipeline.setStageOverride(ws, 'Beta', 'paid', T0);
  assert.equal(paidDenied.ok, false);
  assert.match(paidDenied.error, /Paid comes only from Stripe/);
  assert.equal(Pipeline.board(ws, 'all', T0 + 1000).rows.find((r) => r.name === 'Beta').stage.line, 'Deal won');
  ws = await store.save(ws);

  // Reload from disk: normalize keeps the stored override.
  const reloaded = new Lrw.LrwWorkspace({ dir }).load();
  const reloadRow = Pipeline.board(reloaded, 'all', T0 + 2000).rows.find((r) => r.name === 'Alpha');
  assert.equal(reloadRow.stage.key, 'call_booked');
  assert.match(reloadRow.stage.line, /set by you$/);
  assert.equal(reloaded.leads.find((l) => l.name === 'Alpha').stageOverride, 'call_booked');

  // Real SyncService round trip through the existing lrw-workspace task record.
  const memoryFile = path.join(tmpDir('p53-mem-'), 'memory.json');
  const syncDir = tmpDir('p53-sync-');
  const svc = new SyncService({ memoryFile, syncDir, auth: { token: () => '', login: () => '' }, incognito: () => false, clock: () => T0 });
  const wrote = await svc.upsertLrwWorkspace(reloaded);
  assert.equal(wrote, true);
  svc.stop();
  const svc2 = new SyncService({ memoryFile, syncDir, auth: { token: () => '', login: () => '' }, incognito: () => false, clock: () => T0 + 5000 });
  const pulled = Lrw.normalize(svc2.lrwWorkspace());
  svc2.stop();
  const pulledRow = Pipeline.board(pulled, 'all', T0 + 3000).rows.find((r) => r.name === 'Alpha');
  assert.equal(pulledRow.stage.key, 'call_booked');
  assert.equal(pulledRow.stage.line, 'Call booked · set by you');
  // Clearing returns to the automatic stage from real events.
  assert.equal(Pipeline.setStageOverride(pulled, 'Alpha', 'auto', T0 + 6000).ok, true);
  assert.equal(Pipeline.board(pulled, 'all', T0 + 7000).rows.find((r) => r.name === 'Alpha').stage.label, 'Found');
});

test('next step is right for every stage', () => {
  const now = T0 + 1000;
  const ws = wsNew();
  // Found, no demo -> build a demo.
  addLead(ws, 'Found Lead', { foundAt: now - DAY });
  let r = rowOf(ws, 'Found Lead', now);
  assert.equal(r.nextStep.kind, 'build_demo');
  assert.equal(r.nextStep.label, 'Build a demo');
  assert.equal(r.nextStep.dueNow, true);
  assert.equal(r.nextStep.target, 'lead');

  // Demo ready, nothing sent -> send the demo.
  addDemo(ws, 'Found Lead');
  r = rowOf(ws, 'Found Lead', now);
  assert.equal(r.nextStep.kind, 'send_demo');
  assert.equal(r.nextStep.label, 'Send the demo');
  assert.equal(r.nextStep.dueNow, true);
  assert.equal(r.nextStep.target, 'demo');

  // Sent and no reply -> follow-up date, or Due now when that date has passed.
  addLead(ws, 'Sent Future', { lastSendAt: now - DAY, nextFollowUpAt: now + 3 * DAY, followUpState: 'active' });
  ev(ws, 'Sent Future', 'email_sent', now - DAY);
  r = rowOf(ws, 'Sent Future', now);
  assert.equal(r.nextStep.kind, 'follow_up');
  assert.equal(r.nextStep.label, 'Send follow-up');
  assert.equal(r.nextStep.at, now + 3 * DAY);
  assert.equal(r.nextStep.dueNow, false);
  addLead(ws, 'Sent Past', { lastSendAt: now - 9 * DAY, nextFollowUpAt: now - DAY, followUpState: 'active' });
  ev(ws, 'Sent Past', 'email_sent', now - 9 * DAY);
  r = rowOf(ws, 'Sent Past', now);
  assert.equal(r.nextStep.kind, 'follow_up');
  assert.equal(r.nextStep.dueNow, true);

  // Interested reply -> book a call. Other reply -> follow up on reply.
  addLead(ws, 'Interested', { sorter: 'interested' });
  ev(ws, 'Interested', 'reply_received', now - 2 * DAY, { sorter: 'interested' });
  r = rowOf(ws, 'Interested', now);
  assert.equal(r.nextStep.kind, 'book_call');
  assert.equal(r.nextStep.label, 'Book a call');
  assert.equal(r.nextStep.dueNow, true);
  addLead(ws, 'Unclear Reply', { sorter: 'unclear' });
  ev(ws, 'Unclear Reply', 'reply_received', now - 2 * DAY, { sorter: 'unclear' });
  r = rowOf(ws, 'Unclear Reply', now);
  assert.equal(r.nextStep.kind, 'follow_up_reply');
  assert.equal(r.nextStep.dueNow, true);

  // Booked means the call date or the visit date.
  addLead(ws, 'Call Later', { stageOverride: 'call_booked', stageOverrideAt: now, callAt: now + 2 * DAY });
  r = rowOf(ws, 'Call Later', now);
  assert.equal(r.stage.line, 'Call booked · set by you');
  assert.equal(r.nextStep.kind, 'call');
  assert.equal(r.nextStep.at, now + 2 * DAY);
  assert.equal(r.nextStep.dueNow, false);
  addLead(ws, 'Visit Later', { stageOverride: 'visit_booked', stageOverrideAt: now, visitAt: now + 4 * DAY });
  r = rowOf(ws, 'Visit Later', now);
  assert.equal(r.nextStep.kind, 'visit');
  assert.equal(r.nextStep.at, now + 4 * DAY);
  assert.equal(r.nextStep.dueNow, false);

  // Won deal: no link -> create link; unpaid link -> chase it; expired -> fix link.
  addLead(ws, 'Won No Link');
  const won = Deals.markWon(ws, 'Won No Link', now - 3 * DAY);
  r = rowOf(ws, 'Won No Link', now);
  assert.equal(r.nextStep.kind, 'send_link');
  assert.equal(r.nextStep.label, 'Create payment link');
  assert.equal(r.nextStep.dueNow, true);
  assert.equal(r.nextStep.target, 'deal');
  Deals.applyPaymentLink(ws, won.deal.id, LINK, now - 2 * DAY);
  r = rowOf(ws, 'Won No Link', now);
  assert.equal(r.nextStep.kind, 'chase_invoice');
  assert.equal(r.nextStep.label, 'Chase unpaid invoice');
  assert.equal(r.nextStep.dueNow, true);
  assert.equal(r.nextStep.target, 'unpaid');
  Deals.applyStripeRead(ws, won.deal.id, { ...LINK, active: false }, [], now - DAY);
  r = rowOf(ws, 'Won No Link', now);
  assert.equal(r.nextStep.kind, 'fix_link');
  assert.equal(r.nextStep.label, 'Fix expired payment link');

  // Paid, lost and cold have nothing due.
  addLead(ws, 'Paid Lead');
  const paidDeal = Deals.markWon(ws, 'Paid Lead', now - DAY);
  Deals.applyPaymentLink(ws, paidDeal.deal.id, LINK, now - DAY);
  Deals.applyStripeRead(ws, paidDeal.deal.id, { ...LINK, active: true }, [{ id: 'cs_paid', payment_link: 'plink_test1', payment_status: 'paid', amount_total: 34900, created: Math.floor(now / 1000), payment_intent: 'pi_1' }], now - 1000);
  assert.equal(rowOf(ws, 'Paid Lead', now).nextStep.kind, 'none');
  assert.equal(rowOf(ws, 'Paid Lead', now).nextStep.label, 'Nothing due');
  addLead(ws, 'Lost Lead');
  ev(ws, 'Lost Lead', 'deal_lost', now - DAY);
  assert.equal(rowOf(ws, 'Lost Lead', now).nextStep.kind, 'none');
  assert.equal(rowOf(ws, 'Lost Lead', now).nextStep.label, 'No next step');
  addLead(ws, 'Cold Lead', { followUpState: 'stopped', followUpStopReason: 'two follow-ups sent' });
  ev(ws, 'Cold Lead', 'email_sent', now - 5 * DAY);
  assert.equal(rowOf(ws, 'Cold Lead', now).stage.label, 'Cold');
  assert.equal(rowOf(ws, 'Cold Lead', now).nextStep.kind, 'none');
});

test('every one-tap log writes exactly one real event and a retry does not double it', () => {
  const now = T0;
  const expected = [
    ['call', 'call_made'],
    ['visit', 'visit_made'],
    ['reply', 'reply_received'],
    ['meeting', 'meeting_booked'],
    ['deal_won', 'deal_won'],
    ['deal_lost', 'deal_lost'],
  ];
  for (const [action, kind] of expected) {
    const ws = wsNew();
    addLead(ws, 'Alpha');
    const first = Pipeline.logAction(ws, 'Alpha', action, { note: 'short note for ' + action, ref: 'req-' + action }, now);
    assert.equal(first.ok, true, action + ': ' + first.error);
    assert.equal(first.event.kind, kind);
    assert.equal(first.event.note, 'short note for ' + action);
    assert.equal(first.duplicate, false);
    assert.equal(ws.events.filter((e) => e.kind === kind).length, 1, action + ' first write');
    assert.equal(ws.events.filter((e) => e.note === 'short note for ' + action).length, 1);

    // Retry the same request ref: no second event.
    const retry = Pipeline.logAction(ws, 'Alpha', action, { note: 'short note for ' + action, ref: 'req-' + action }, now + 1000);
    assert.equal(retry.ok, true);
    assert.equal(retry.duplicate, true);
    assert.equal(ws.events.filter((e) => e.kind === kind).length, 1, action + ' same ref retry');

    // A retry with a fresh request ref also does not double a deal or an already logged action.
    const retry2 = Pipeline.logAction(ws, 'Alpha', action, { note: '', ref: 'req2-' + action }, now + 2000);
    assert.equal(retry2.ok, true);
    if (action === 'deal_won' || action === 'deal_lost') {
      assert.equal(retry2.duplicate, true);
      assert.equal(ws.events.filter((e) => e.kind === kind).length, 1, action + ' fresh ref retry');
    }
    if (action === 'deal_won') {
      assert.equal(ws.deals.length, 1);
      assert.equal(ws.events.find((e) => e.kind === 'deal_won').amountCents, 34900);
      assert.equal(rowOf(ws, 'Alpha', now + 3000).stage.label, 'Deal won');
      assert.equal(rowOf(ws, 'Alpha', now + 3000).dollarsCents, 34900);
    }
    if (action === 'reply') assert.equal(rowOf(ws, 'Alpha', now + 3000).stage.label, 'Replied');
    if (action === 'call') assert.equal(rowOf(ws, 'Alpha', now + 3000).stage.label, 'Call booked');
    if (action === 'visit') assert.equal(rowOf(ws, 'Alpha', now + 3000).stage.label, 'Visit booked');
    if (action === 'deal_lost') assert.equal(rowOf(ws, 'Alpha', now + 3000).stage.label, 'Lost');
  }
  // A paid deal cannot be logged lost.
  const wsPaid = wsNew();
  addLead(wsPaid, 'Paid');
  const made = Deals.markWon(wsPaid, 'Paid', now);
  Deals.applyPaymentLink(wsPaid, made.deal.id, LINK, now);
  Deals.applyStripeRead(wsPaid, made.deal.id, { ...LINK, active: true }, [{ id: 'cs_paid', payment_link: 'plink_test1', payment_status: 'paid', amount_total: 34900, created: Math.floor(now / 1000), payment_intent: 'pi_1' }], now);
  const before = wsPaid.events.length;
  const refused = Pipeline.logAction(wsPaid, 'Paid', 'deal_lost', { note: '', ref: 'req-paid-lost' }, now + 1000);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /already paid/);
  assert.equal(wsPaid.events.length, before);
});

test('filters and counts are right against a known set of leads', () => {
  const now = T0 + 1000;
  const ws = wsNew();
  addLead(ws, 'Old Due', { foundAt: now - 5 * DAY });
  addLead(ws, 'New Due', { foundAt: now - 1 * DAY });
  addLead(ws, 'Demo Ready', { foundAt: now - 3 * DAY });
  addDemo(ws, 'Demo Ready');
  addLead(ws, 'Waiting Soon', { foundAt: now - 8 * DAY, lastSendAt: now - 6 * DAY, nextFollowUpAt: now + 2 * DAY, followUpState: 'active' });
  ev(ws, 'Waiting Soon', 'email_sent', now - 6 * DAY);
  addLead(ws, 'Waiting Later', { foundAt: now - 7 * DAY, lastSendAt: now - 4 * DAY, nextFollowUpAt: now + 5 * DAY, followUpState: 'active' });
  ev(ws, 'Waiting Later', 'email_sent', now - 4 * DAY);
  addLead(ws, 'Unpaid Deal', { foundAt: now - 9 * DAY, lastSendAt: now - 2 * DAY });
  const deal = Deals.markWon(ws, 'Unpaid Deal', now - 6 * DAY);
  Deals.applyPaymentLink(ws, deal.deal.id, LINK, now - 5 * DAY);
  addLead(ws, 'Lost Lead', { foundAt: now - 6 * DAY });
  ev(ws, 'Lost Lead', 'deal_lost', now - 3 * DAY);

  const all = Pipeline.board(ws, 'all', now);
  assert.deepEqual(all.counts, { all: 7, due_now: 4, needs_demo: 2, waiting_on_reply: 2, unpaid: 1, lost: 1 });
  assert.deepEqual(all.filters.map((f) => `${f.label} (${f.count})`), ['All (7)', 'Due now (4)', 'Needs a demo (2)', 'Waiting on reply (2)', 'Unpaid (1)', 'Lost (1)']);
  const names = (f) => Pipeline.board(ws, f, now).rows.map((r) => r.name);
  assert.deepEqual(names('all'), ['Old Due', 'Demo Ready', 'Unpaid Deal', 'New Due', 'Waiting Soon', 'Waiting Later', 'Lost Lead']);
  assert.deepEqual(names('due_now'), ['Old Due', 'Demo Ready', 'Unpaid Deal', 'New Due']);
  assert.deepEqual(names('needs_demo'), ['Old Due', 'New Due']);
  assert.deepEqual(names('waiting_on_reply'), ['Waiting Soon', 'Waiting Later']);
  assert.deepEqual(names('unpaid'), ['Unpaid Deal']);
  assert.deepEqual(names('lost'), ['Lost Lead']);
  // Every row carries the fields the board shows.
  const first = all.rows[0];
  assert.equal(first.name, 'Old Due');
  assert.equal(first.phone, '216-555-0100');
  assert.match(first.address, /Cleveland/);
  assert.equal(first.stage.label, 'Found');
  assert.equal(first.lastEvent.kind, 'lead_found');
  assert.ok(first.lastEvent.at > 0);
  assert.equal(first.nextStep.label, 'Build a demo');
  assert.equal(first.nextStep.dueNow, true);
  assert.equal(first.dollarsCents, null);
  const unpaidRow = all.rows.find((r) => r.name === 'Unpaid Deal');
  assert.equal(unpaidRow.dollarsCents, 34900);
  assert.equal(unpaidRow.stage.label, 'Deal won');
  assert.equal(unpaidRow.nextStep.label, 'Chase unpaid invoice');
  const waitRow = all.rows.find((r) => r.name === 'Waiting Soon');
  assert.equal(waitRow.nextStep.at, now + 2 * DAY);
  assert.equal(waitRow.nextStep.dueNow, false);
});

test('an unknown filter falls back to all and an empty board says No leads here yet', () => {
  const ws = wsNew();
  const empty = Pipeline.board(ws, 'bogus', T0);
  assert.equal(empty.filter, 'all');
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.filters.map((f) => f.count), [0, 0, 0, 0, 0, 0]);
});

test('the dashboard picks up every one-tap logged event', () => {
  const now = T0 + 1000;
  const ws = wsNew();
  const leads = ['Call Lead', 'Visit Lead', 'Reply Lead', 'Meeting Lead', 'Won Lead', 'Lost Lead'];
  for (const n of leads) addLead(ws, n);
  for (const [name, action] of [['Call Lead', 'call'], ['Visit Lead', 'visit'], ['Reply Lead', 'reply'], ['Meeting Lead', 'meeting'], ['Won Lead', 'deal_won'], ['Lost Lead', 'deal_lost']]) {
    const r = Pipeline.logAction(ws, name, action, { note: '', ref: 'dash-' + action }, now);
    assert.equal(r.ok, true);
  }
  const kinds = ws.events.map((e) => e.kind).sort();
  assert.deepEqual(kinds, ['call_made', 'deal_lost', 'deal_won', 'meeting_booked', 'reply_received', 'visit_made']);
  const m = Metrics.computeLrwMetrics(ws, '7d', now + 500);
  assert.equal(m.eventsTotal, 6);
  assert.equal(m.top.calls, 1);
  assert.equal(m.top.visits, 1);
  assert.equal(m.top.replies, 1);
  assert.equal(m.top.interestedReplies, 0);
  assert.equal(m.top.dealsWon, 1);
  assert.equal(m.top.dealsLost, 1);
  assert.equal(m.top.dollarsInvoicedCents, 0);
  assert.equal(ws.events.find((e) => e.kind === 'deal_won').amountCents, 34900);
});
