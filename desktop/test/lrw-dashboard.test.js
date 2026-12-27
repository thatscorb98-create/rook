'use strict';
// Piece 50: LRW event log and event-log dashboard.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Lrw = require('../src/lib/lrw');
const Tools = require('../src/lib/lrw-tools');
const Metrics = require('../src/lib/lrw-metrics');

const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);
function at(day, hour = 9, minute = 0) {
  return Date.UTC(2026, 11, day, hour, minute, 0);
}
let seq = 0;
function ev(kind, ts, extra = {}) {
  seq += 1;
  return { id: `e${seq}`, at: ts, bot: 'Rook', name: 'Alpha', kind, outcome: 'ok', amountCents: null, sorter: '', ref: '', ...extra };
}

test('old workspace records without events load safely and report the exact empty state', () => {
  const old = Lrw.normalize({ version: 1, name: 'Local Reach Workshop', leads: [{ name: 'Old Lead' }] });
  assert.deepEqual(old.events, []);
  const m = Metrics.computeLrwMetrics(old, '7d', NOW);
  assert.equal(m.empty, true);
  assert.equal(m.emptyLine, 'No LRW activity yet. Run something and it will show here.');
  assert.equal(m.eventsTotal, 0);
  assert.equal(m.top.leadsFound, 0);
  assert.equal(m.top.dollarsPaidCents, 0);
  assert.equal(m.rates.replyRate.pct, null);
  assert.equal(m.rates.replyRate.reason, 'No messages sent yet.');
  assert.equal(m.rates.interestedRate.pct, null);
  assert.equal(m.rates.closeRate.pct, null);
  assert.equal(m.rates.dollarsPerLeadCents, null);
  assert.equal(m.change, 'No LRW actions this period or the period before.');
  assert.equal(m.graphs.length, 5);
  for (const g of m.graphs) {
    assert.equal(g.days, 7);
    assert.equal(g.labels.length, 7);
    for (const s of g.series) {
      assert.equal(s.values.length, 7);
      assert.ok(s.values.every((v) => v === 0), `${g.key}/${s.key} must be all zero`);
      assert.equal(s.total, 0);
    }
  }
});

test('periods, top numbers, rates and what changed compute from known rows only', () => {
  const events = [
    ev('lead_found', at(27, 9)),
    ev('demo_sent', at(27, 9, 30)),
    ev('email_sent', at(27, 9, 35)),
    ev('message_sent', at(27, 9, 40)),
    ev('reply_received', at(27, 9, 45), { sorter: 'interested' }),
    ev('reply_received', at(27, 9, 46), { sorter: 'not_now' }),
    ev('reply_received', at(27, 9, 47), { sorter: 'no' }),
    ev('call_made', at(27, 10)),
    ev('visit_made', at(27, 10, 10)),
    ev('deal_won', at(27, 10, 20)),
    ev('invoice_sent', at(27, 10, 30), { amountCents: 34900 }),
    ev('invoice_paid', at(27, 10, 40), { amountCents: 34900 }),
    ev('run_ok', at(27, 11)),
    ev('run_failed', at(27, 11, 10), { outcome: 'failed' }),
    ev('lead_found', at(26, 9)),
    ev('demo_built', at(26, 9, 5)),
    ev('run_failed', at(24, 9), { outcome: 'failed' }),
    ev('lead_found', at(22, 9)),
    ev('lead_found', at(20, 9)),
    ev('lead_found', at(17, 9)),
    ev('demo_built', at(17, 9, 5)),
    ev('run_failed', at(17, 9, 10), { outcome: 'failed' }),
    ev('lead_found', Date.UTC(2026, 10, 17, 9)),
  ];
  const ws = { ...Lrw.defaultWorkspace(NOW), events };

  const today = Metrics.computeLrwMetrics(ws, 'today', NOW);
  assert.equal(today.empty, false);
  assert.deepEqual(today.top, {
    leadsFound: 1, demosSent: 1, messagesAndEmailsSent: 2, replies: 3, interestedReplies: 1,
    calls: 1, visits: 1, dealsWon: 1, dealsLost: 0, dollarsInvoicedCents: 34900, dollarsPaidCents: 34900,
  });
  assert.equal(today.rates.replyRate.pct, 150);
  assert.equal(today.rates.interestedRate.pct, 33);
  assert.equal(today.rates.closeRate.pct, 100);
  assert.equal(today.rates.dollarsPerLeadCents, 34900);
  assert.equal(today.change, 'More LRW actions than the period before: 14 now, 2 before.');
  assert.deepEqual(today.graphs[0].series[0].values, [1]);
  assert.deepEqual(today.graphs[1].series[0].values, [1]);
  assert.deepEqual(today.graphs[1].series[1].values, [2]);
  assert.deepEqual(today.graphs[2].series[0].values, [3]);
  assert.deepEqual(today.graphs[2].series[1].values, [1]);
  assert.deepEqual(today.graphs[3].series[0].values, [1]);
  assert.deepEqual(today.graphs[3].series[1].values, [34900]);
  assert.deepEqual(today.graphs[4].series[0].values, [1]);
  assert.deepEqual(today.graphs[4].series[1].values, [1]);

  const week = Metrics.computeLrwMetrics(ws, '7d', NOW);
  assert.equal(week.top.leadsFound, 3);
  assert.equal(week.top.demosSent, 1);
  assert.equal(week.top.messagesAndEmailsSent, 2);
  assert.equal(week.top.replies, 3);
  assert.equal(week.top.interestedReplies, 1);
  assert.equal(week.top.dollarsPaidCents, 34900);
  assert.equal(week.rates.replyRate.pct, 150);
  assert.equal(week.rates.interestedRate.pct, 33);
  assert.equal(week.rates.closeRate.pct, 100);
  assert.equal(week.rates.dollarsPerLeadCents, 11633);
  assert.equal(week.change, 'More LRW actions than the period before: 18 now, 4 before.');
  assert.deepEqual(week.graphs[0].series[0].values, [0, 1, 0, 0, 0, 1, 1]);
  assert.equal(week.graphs[0].labels.length, 7);

  const month = Metrics.computeLrwMetrics(ws, '30d', NOW);
  assert.equal(month.top.leadsFound, 5);
  assert.equal(month.rates.dollarsPerLeadCents, 6980);
  assert.equal(month.change, 'More LRW actions than the period before: 22 now, 1 before.');
  assert.equal(month.graphs[0].labels.length, 30);

  const quarter = Metrics.computeLrwMetrics(ws, '90d', NOW);
  assert.equal(quarter.top.leadsFound, 6);
  assert.equal(quarter.rates.dollarsPerLeadCents, 5817);
  assert.equal(quarter.change, 'Up from no LRW actions in the period before: 23 now.');
  assert.equal(quarter.graphs[0].labels.length, 90);
  assert.equal(quarter.graphs[0].series[0].total, 6);
  assert.equal(quarter.graphs[3].series[1].total, 34900);
});

test('real LRW tool paths and run records write event rows without doubles', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p50-'));
  const store = new Lrw.LrwWorkspace({ dir });
  const memory = { isIncognito: () => false };
  const files = { write: (name) => ({ ok: true, file: path.join(dir, name) }), find: (name) => ({ file: path.join(dir, name) }) };
  const ownEmail = {
    ensureInbox: async () => ({ ok: true, address: 'rook@example.com' }),
    sendLimitError: () => '',
    createDraft: async () => ({ ok: true, draftId: 'draft-1' }),
    sendEmail: async (to) => ({ ok: true, address: 'rook@example.com', messageId: 'm-' + to }),
  };
  const fetchImpl = async (url) => {
    let body = {};
    if (String(url).includes('/payment_links')) body = { id: 'plink_1', url: 'https://buy.stripe.com/test' };
    else if (String(url).includes('/payment_intents/pi_paid')) {
      body = { id: 'pi_paid', status: 'succeeded', amount_received: 34900, amount: 34900, description: 'Website for Alpha', currency: 'usd', created: 1790000000 };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  const runner = {
    lrw: store, files, memory, ownEmail, fetchImpl,
    keys: { agentmail: 'am_test', stripeRestricted: 'sk_test' },
    approve: async () => true,
  };
  const draftText = 'Hi Alpha, I saw your site. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';

  let r = await Tools.run(runner, 'lrw_save_lead', { name: 'Alpha', url: 'https://alpha.example', gap: 'no site', niche: 'barber' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_save_lead', { name: 'Alpha', url: 'https://alpha.example', gap: 'no site' });
  assert.equal(r.ok, true);
  assert.equal(store.load().events.filter((e) => e.kind === 'lead_found').length, 1, 'duplicate lead must not add a second event');
  r = await Tools.run(runner, 'lrw_make_demo', { lead: 'Alpha', service: 'Website', city: 'Cleveland' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_save_draft', { lead: 'Alpha', to: 'ada@example.com', subject: 'Your site', text: draftText });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'mail_send', { to: 'ada@example.com', subject: 'Your site', text: draftText });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'stripe_payment_link', { amount: 349, description: 'Website for Alpha' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'stripe_get_payment', { id: 'pi_paid' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'stripe_get_payment', { id: 'pi_paid' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'reply_received', name: 'Alpha', sorter: 'interested' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'deal_won', name: 'Alpha', amount: 349 });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'deal_won', name: 'Alpha', amount: 349, ref: 'invoice-1' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'deal_won', name: 'Alpha', amount: 349, ref: 'invoice-1' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'site_checked', name: 'Alpha' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'follow_up_sent', name: 'Alpha' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'call_made', name: 'Alpha' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'visit_made', name: 'Alpha' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'meeting_booked', name: 'Alpha' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'deal_lost', name: 'Alpha' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'reply_received', name: 'Alpha', sorter: 'maybe' });
  assert.equal(r.ok, false);
  r = await Tools.run(runner, 'lrw_log_event', { kind: 'made_up_kind', name: 'Alpha' });
  assert.equal(r.ok, false);

  await store.recordRun({ trigger: 'manual', summary: 'Run finished. Nothing was sent.', durationMs: 1000, status: 'done' });
  await store.recordRun({ trigger: 'auto', summary: 'Run failed: model call failed', durationMs: 1000, status: 'failed' });

  const events = store.load().events;
  const kinds = events.map((e) => e.kind);
  for (const k of ['lead_found', 'demo_built', 'draft_written', 'email_sent', 'invoice_sent', 'invoice_paid', 'reply_received', 'deal_won', 'site_checked', 'follow_up_sent', 'call_made', 'visit_made', 'meeting_booked', 'deal_lost', 'run_ok', 'run_failed']) {
    assert.ok(kinds.includes(k), `missing real path event ${k}`);
  }
  assert.equal(events.filter((e) => e.kind === 'invoice_paid').length, 1, 'same Stripe payment is logged once');
  assert.equal(events.find((e) => e.kind === 'invoice_paid').amountCents, 34900);
  assert.equal(events.find((e) => e.kind === 'invoice_sent').amountCents, 34900);
  assert.equal(events.find((e) => e.kind === 'email_sent').name, 'Alpha');
  assert.equal(events.filter((e) => e.kind === 'deal_won').length, 2, 'same ref is not doubled (one no-ref row plus one ref row)');
  assert.equal(events.find((e) => e.kind === 'reply_received').sorter, 'interested');
  assert.equal(events.find((e) => e.kind === 'reply_received').outcome, 'interested');

  const offStore = new Lrw.LrwWorkspace({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'p50-off-')), incognito: () => true });
  const off = await Tools.run({ lrw: offStore, memory: { isIncognito: () => true } }, 'lrw_log_event', { kind: 'call_made', name: 'Alpha' });
  assert.equal(off.ok, false);
  assert.match(off.text, /Abliterated/);
  assert.equal(offStore.load(), null);
});
