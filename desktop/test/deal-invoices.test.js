'use strict';
// Piece 52: deal and Stripe invoice tracking. Real Stripe fields only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Lrw = require('../src/lib/lrw');
const Deals = require('../src/lib/lrw-deals');
const Tools = require('../src/lib/lrw-tools');
const Metrics = require('../src/lib/lrw-metrics');

const T0 = Date.UTC(2026, 11, 27, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const DRAFT_TEXT = 'Hi Alpha, I saw your site. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';

function tmpDir(prefix = 'p52-') { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }

function jsonRes(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
}

function makeEnv({ stripeRestricted = 'sk_test_restricted', approve = async () => true, incognito = false, fetchImpl = null } = {}) {
  const dir = tmpDir();
  const store = new Lrw.LrwWorkspace({ dir });
  const sent = [];
  const approvals = [];
  const calls = [];
  const ownEmail = {
    ensureInbox: async () => ({ ok: true, address: 'rook@example.com' }),
    sendLimitError: () => '',
    sendEmail: async (to, subject, text) => {
      sent.push({ to, subject, text });
      return { ok: true, address: 'rook@example.com', messageId: 'm-' + sent.length };
    },
  };
  const runner = {
    lrw: store,
    memory: { isIncognito: () => incognito },
    keys: { stripeRestricted, tavily: '', agentmail: '' },
    fetchImpl: async (url, options = {}) => {
      calls.push({ url: String(url), method: options.method || 'GET', body: options.body || '', headers: options.headers || {} });
      if (fetchImpl) return fetchImpl(String(url), options);
      throw new Error('unexpected fetch ' + url);
    },
    ownEmail,
    approve: async (d) => { approvals.push(d); return approve(d); },
    autoFollowUp: () => false,
  };
  return { dir, store, sent, approvals, calls, ownEmail, runner };
}

async function seedLead(runner, name = 'Alpha', extra = {}) {
  const r = await Tools.run(runner, 'lrw_save_lead', { name, url: `https://${name.toLowerCase()}.example`, gap: 'no site', service: 'Website', ...extra });
  assert.equal(r.ok, true, r.text);
  return name;
}

async function seedSentDraft(runner, name = 'Alpha', to = 'ada@example.com') {
  await seedLead(runner, name);
  let r = await Tools.run(runner, 'lrw_save_draft', { lead: name, to, subject: `Your site for ${name}`, text: DRAFT_TEXT });
  assert.equal(r.ok, true, r.text);
  const ws = runner.lrw.load();
  const draft = ws.drafts[ws.drafts.length - 1];
  r = await Tools.run(runner, 'lrw_send_draft', { id: draft.id });
  assert.equal(r.ok, true, r.text);
  return draft.id;
}

async function markWon(runner, name = 'Alpha', at = T0) {
  let res = null;
  await runner.lrw.update((w) => { res = Deals.markWon(w, name, at); });
  assert.equal(res.ok, true);
  return res.deal;
}

const LINK = { id: 'plink_test1', object: 'payment_link', url: 'https://buy.stripe.com/test_abc123', active: true };

function stripeOk(url, options) {
  const u = new URL(url);
  if (options.method === 'POST' && u.pathname === '/v1/payment_links') return jsonRes(200, LINK);
  if (options.method === 'GET' && u.pathname === '/v1/payment_links/plink_test1') return jsonRes(200, { ...LINK, active: true });
  if (options.method === 'GET' && u.pathname === '/v1/checkout/sessions') return jsonRes(200, { object: 'list', data: [{ id: 'cs_open', payment_link: 'plink_test1', payment_status: 'unpaid', amount_total: 34900, created: Math.floor(T0 / 1000), payment_intent: 'pi_open' }] });
  return jsonRes(404, { error: { message: 'unexpected ' + u.pathname } });
}

async function createLinkFor(runner, dealId) {
  const r = await Tools.run(runner, 'lrw_create_payment_link', { deal: dealId });
  assert.equal(r.ok, true, r.text);
  return r;
}

test('one tap marks a demo won once and stores the real Stripe payment link object', async () => {
  const e = makeEnv({ fetchImpl: stripeOk });
  await seedLead(e.runner);
  const deal = await markWon(e.runner);
  assert.equal(deal.status, 'won');
  assert.equal(deal.lead, 'Alpha');
  assert.equal(deal.sold, 'Website');
  assert.equal(deal.priceCents, 34900);
  assert.equal(deal.wonAt, T0);
  let ws = e.store.load();
  assert.equal(ws.deals.length, 1);
  assert.equal(ws.events.filter((x) => x.kind === 'deal_won').length, 1);
  assert.equal(ws.events.find((x) => x.kind === 'deal_won').amountCents, 34900);

  // Second tap does not add a deal or a second deal_won row.
  let again = null;
  await e.store.update((w) => { again = Deals.markWon(w, 'Alpha', T0 + 1000); });
  assert.equal(again.created, false);
  ws = e.store.load();
  assert.equal(ws.deals.length, 1);
  assert.equal(ws.events.filter((x) => x.kind === 'deal_won').length, 1);

  const r = await createLinkFor(e.runner, deal.id);
  assert.match(r.text, /Stripe payment link saved for Alpha: https:\/\/buy\.stripe\.com\/test_abc123 \(\$349\.00\)\./);
  assert.equal(e.calls.length, 1);
  assert.equal(e.calls[0].method, 'POST');
  assert.match(e.calls[0].url, /^https:\/\/api\.stripe\.com\/v1\/payment_links$/);
  assert.match(e.calls[0].body, /line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=34900/);
  assert.match(e.calls[0].body, /currency%5D=usd/);
  assert.match(e.calls[0].body, /Alpha/);
  assert.match(e.calls[0].headers.Authorization, /^Basic /);
  assert.equal(e.approvals.length, 1);
  assert.equal(e.approvals[0].action, 'lrw_create_payment_link');
  assert.match(e.approvals[0].detail, /Amount: \$349\.00 USD/);

  ws = e.store.load();
  const saved = ws.deals.find((d) => d.id === deal.id);
  assert.equal(saved.paymentLinkId, 'plink_test1');
  assert.equal(saved.paymentLink, 'https://buy.stripe.com/test_abc123');
  assert.equal(saved.status, 'invoice_sent');
  assert.equal(saved.invoiceStatus, 'unpaid');
  assert.ok(saved.invoiceSentAt > 0);
  assert.equal(ws.events.filter((x) => x.kind === 'invoice_sent').length, 1);
  assert.equal(ws.events.find((x) => x.kind === 'invoice_sent').amountCents, 34900);
  assert.equal(ws.events.find((x) => x.kind === 'invoice_sent').name, 'Alpha');

  // Repeated create returns the stored link and does not call Stripe or log again.
  const r2 = await Tools.run(e.runner, 'lrw_create_payment_link', { deal: deal.id });
  assert.equal(r2.ok, true);
  assert.match(r2.text, /already has a Stripe payment link/);
  assert.equal(e.calls.length, 1);
  assert.equal(e.store.load().events.filter((x) => x.kind === 'invoice_sent').length, 1);
});

test('paid state comes only from real Stripe Checkout Session data and repeated refresh does not double log', async () => {
  let sessions = [];
  const e = makeEnv({
    fetchImpl: (url, options) => {
      const u = new URL(url);
      if (options.method === 'POST' && u.pathname === '/v1/payment_links') return jsonRes(200, LINK);
      if (options.method === 'GET' && u.pathname === '/v1/payment_links/plink_test1') return jsonRes(200, { ...LINK, active: true });
      if (options.method === 'GET' && u.pathname === '/v1/checkout/sessions') return jsonRes(200, { object: 'list', data: sessions });
      return jsonRes(404, { error: { message: 'unexpected' } });
    },
  });
  await seedLead(e.runner);
  const deal = await markWon(e.runner);
  await createLinkFor(e.runner, deal.id);

  // Stripe says the link is active and the only session is unpaid. It must not be marked paid.
  sessions = [
    { id: 'cs_open', payment_link: 'plink_test1', payment_status: 'unpaid', amount_total: 34900, created: Math.floor(T0 / 1000) },
    { id: 'cs_other', payment_link: 'plink_someone_else', payment_status: 'paid', amount_total: 99900, created: Math.floor(T0 / 1000) },
  ];
  let r = await Tools.run(e.runner, 'lrw_refresh_deals', { deal: deal.id });
  assert.equal(r.ok, true, r.text);
  let ws = e.store.load();
  let saved = ws.deals.find((d) => d.id === deal.id);
  assert.equal(saved.status, 'invoice_sent');
  assert.equal(saved.invoiceStatus, 'unpaid');
  assert.equal(saved.paidAt, 0);
  assert.equal(ws.events.filter((x) => x.kind === 'invoice_paid').length, 0);
  const sessionCall = e.calls.find((c) => c.url.includes('/v1/checkout/sessions'));
  assert.match(sessionCall.url, /payment_link=plink_test1/);
  assert.equal(sessionCall.method, 'GET');

  // Stripe now says a matching Checkout Session is paid. Amount and time come from Stripe.
  const createdSec = Math.floor((T0 + 2 * DAY) / 1000);
  sessions = [
    { id: 'cs_open', payment_link: 'plink_test1', payment_status: 'unpaid', amount_total: 34900, created: Math.floor(T0 / 1000) },
    { id: 'cs_paid', payment_link: 'plink_test1', payment_status: 'paid', amount_total: 34900, created: createdSec, payment_intent: 'pi_paid_1' },
    { id: 'cs_paid_dup', payment_link: 'plink_test1', payment_status: 'paid', amount_total: 34900, created: createdSec + 60, payment_intent: 'pi_paid_1' },
  ];
  r = await Tools.run(e.runner, 'lrw_refresh_deals', { deal: deal.id });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /Alpha: paid \$349\.00\./);
  ws = e.store.load();
  saved = ws.deals.find((d) => d.id === deal.id);
  assert.equal(saved.status, 'paid');
  assert.equal(saved.invoiceStatus, 'paid');
  assert.equal(saved.paidCents, 34900);
  assert.equal(saved.paidAt, createdSec * 1000);
  assert.equal(ws.events.filter((x) => x.kind === 'invoice_paid').length, 1);
  assert.equal(ws.events.find((x) => x.kind === 'invoice_paid').amountCents, 34900);
  assert.equal(Deals.unpaidList(ws, T0 + 3 * DAY).length, 0);

  // Repeated refresh and a duplicate webhook-style replay log nothing new.
  r = await Tools.run(e.runner, 'lrw_refresh_deals', { deal: deal.id });
  assert.equal(r.ok, true);
  assert.match(r.text, /invoice already paid/);
  await e.store.update((w) => {
    const d = Deals.findDeal(w, deal.id);
    Deals.applyStripeRead(w, d.id, { ...LINK, active: true }, sessions, T0 + 3 * DAY);
    Deals.applyStripeRead(w, d.id, { ...LINK, active: true }, sessions, T0 + 4 * DAY);
  });
  ws = e.store.load();
  assert.equal(ws.events.filter((x) => x.kind === 'invoice_paid').length, 1);
});

test('Stripe failure or missing key leaves the deal won with no link and a plain reason', async () => {
  const e = makeEnv({ fetchImpl: () => jsonRes(401, { error: { message: 'Invalid API Key provided: sk_test_bad' } }) });
  await seedLead(e.runner);
  const deal = await markWon(e.runner);
  let r = await Tools.run(e.runner, 'lrw_create_payment_link', { deal: deal.id });
  assert.equal(r.ok, false);
  assert.match(r.text, /Stripe could not make the payment link/);
  assert.match(r.text, /Invalid API Key provided/);
  assert.match(r.text, /The deal stays won with no link\./);
  let ws = e.store.load();
  let saved = ws.deals.find((d) => d.id === deal.id);
  assert.equal(saved.status, 'won');
  assert.equal(saved.invoiceStatus, 'none');
  assert.equal(saved.paymentLink, '');
  assert.equal(saved.paymentLinkId, '');
  assert.match(saved.lastError, /Invalid API Key provided/);
  assert.equal(ws.events.filter((x) => x.kind === 'invoice_sent').length, 0);

  const e2 = makeEnv({ stripeRestricted: '' });
  await seedLead(e2.runner);
  const deal2 = await markWon(e2.runner);
  r = await Tools.run(e2.runner, 'lrw_create_payment_link', { deal: deal2.id });
  assert.equal(r.ok, false);
  assert.match(r.text, /Stripe is not set in this build, so no payment link was made\. The deal stays won with no link\./);
  assert.equal(e2.calls.length, 0);
  ws = e2.store.load();
  saved = ws.deals.find((d) => d.id === deal2.id);
  assert.equal(saved.status, 'won');
  assert.equal(saved.paymentLink, '');
});

test('refresh failure leaves the unpaid deal intact; missing amount or unpaid sessions never mark paid', async () => {
  let fail = false;
  let sessions = [];
  const e = makeEnv({
    fetchImpl: (url, options) => {
      const u = new URL(url);
      if (options.method === 'POST' && u.pathname === '/v1/payment_links') return jsonRes(200, LINK);
      if (options.method === 'GET' && u.pathname === '/v1/payment_links/plink_test1') return jsonRes(200, { ...LINK, active: true });
      if (options.method === 'GET' && u.pathname === '/v1/checkout/sessions') {
        if (fail) return jsonRes(500, { error: { message: 'Stripe is temporarily down' } });
        return jsonRes(200, { object: 'list', data: sessions });
      }
      return jsonRes(404, { error: { message: 'unexpected' } });
    },
  });
  await seedLead(e.runner);
  const deal = await markWon(e.runner);
  await createLinkFor(e.runner, deal.id);
  fail = true;
  let r = await Tools.run(e.runner, 'lrw_refresh_deals', { deal: deal.id });
  assert.equal(r.ok, false);
  assert.match(r.text, /Stripe is temporarily down/);
  let ws = e.store.load();
  let saved = ws.deals.find((d) => d.id === deal.id);
  assert.equal(saved.status, 'invoice_sent');
  assert.equal(saved.invoiceStatus, 'unpaid');
  assert.equal(saved.paymentLinkId, 'plink_test1');
  assert.equal(saved.paidAt, 0);
  assert.equal(saved.paidCents, null);
  assert.equal(ws.events.filter((x) => x.kind === 'invoice_paid').length, 0);

  // Pure rule checks: no amount_total means no paid state; a paid row for another link is ignored.
  fail = false;
  let read = null;
  await e.store.update((w) => { read = Deals.applyStripeRead(w, deal.id, { ...LINK, active: true }, [{ id: 'cs_x', payment_link: 'plink_other', payment_status: 'paid', amount_total: 34900 }], T0); });
  assert.equal(read.ok, true);
  assert.equal(read.paid, false);
  await e.store.update((w) => { read = Deals.applyStripeRead(w, deal.id, { ...LINK, active: true }, [{ id: 'cs_x', payment_link: 'plink_test1', payment_status: 'paid' }], T0); });
  assert.equal(read.ok, false);
  assert.match(read.error, /no amount/);
  ws = e.store.load();
  assert.equal(ws.deals.find((d) => d.id === deal.id).status, 'invoice_sent');
  assert.equal(ws.events.filter((x) => x.kind === 'invoice_paid').length, 0);
});

test('unpaid list is oldest first and shows the real number of unpaid days', () => {
  const now = T0 + 20 * DAY;
  const ws = Lrw.defaultWorkspace(T0);
  for (const name of ['Old Paid', 'Oldest Unpaid', 'Middle Unpaid', 'Newest Unpaid', 'Expired Deal', 'Lost Deal']) {
    ws.leads.push({ id: 'lead-' + name.toLowerCase().replace(/\s+/g, '-'), name, service: 'Website' });
  }
  const mk = (name, at, extra) => {
    const deal = Deals.markWon(ws, name, at).deal;
    Object.assign(deal, { status: 'invoice_sent', invoiceStatus: 'unpaid', paymentLinkId: 'plink_' + name.replace(/\s+/g, '_'), paymentLink: 'https://buy.stripe.com/' + name.replace(/\s+/g, '_'), invoiceSentAt: at }, extra);
    return deal;
  };
  mk('Oldest Unpaid', now - 12 * DAY);
  mk('Middle Unpaid', now - 4 * DAY);
  mk('Newest Unpaid', now - 1 * DAY - 1000);
  mk('Old Paid', now - 30 * DAY, { status: 'paid', invoiceStatus: 'paid', paidAt: now - 20 * DAY, paidCents: 34900 });
  mk('Expired Deal', now - 30 * DAY, { invoiceStatus: 'expired' });
  mk('Lost Deal', now - 30 * DAY, { status: 'lost' });

  const rows = Deals.unpaidList(ws, now);
  assert.deepEqual(rows.map((r) => r.deal.lead), ['Oldest Unpaid', 'Middle Unpaid', 'Newest Unpaid']);
  assert.deepEqual(rows.map((r) => r.ageDays), [12, 4, 1]);
  assert.equal(Deals.unpaidAgeLine(rows[0].deal, now), 'Unpaid for 12 days');
  assert.equal(Deals.unpaidAgeLine(rows[1].deal, now), 'Unpaid for 4 days');
  assert.equal(Deals.unpaidAgeLine(rows[2].deal, now), 'Unpaid for 1 day');
  assert.equal(Deals.unpaidAgeLine({ invoiceSentAt: now - 3600 * 1000 }, now), 'Unpaid for less than a day');
});

test('unpaid invoice follow-up uses the piece 51 follow-up route once and leaves the sales loop alone', async () => {
  const e = makeEnv({ fetchImpl: stripeOk });
  await seedSentDraft(e.runner);
  const deal = await markWon(e.runner);
  await createLinkFor(e.runner, deal.id);
  const before = e.store.load();
  const beforeLead = before.leads.find((l) => l.name === 'Alpha');

  let r = await Tools.run(e.runner, 'lrw_send_follow_up', { deal: deal.id });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /Invoice follow-up sent to ada@example\.com from rook@example\.com\. Subject: Invoice reminder: Website for Alpha\./);
  assert.equal(e.sent.length, 2, 'one initial outreach plus one invoice follow-up');
  const lastSent = e.sent[e.sent.length - 1];
  assert.match(lastSent.subject, /^Invoice reminder: Website for Alpha$/);
  assert.match(lastSent.text, /\$349\.00 payment link for Website: https:\/\/buy\.stripe\.com\/test_abc123/);
  assert.match(lastSent.text, /reply stop and I will not write again\./);
  assert.equal(e.approvals.length, 3, 'draft send, link approval, invoice follow-up approval');
  assert.equal(e.approvals[2].action, 'lrw_send_follow_up');
  assert.equal(e.approvals[2].title, 'Send invoice follow-up');

  let ws = e.store.load();
  const d = ws.drafts.find((x) => x.id === 'invoice-followup-' + deal.id);
  assert.equal(d.status, 'sent');
  assert.equal(d.invoiceFollowUp, true);
  assert.equal(d.dealId, deal.id);
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_sent').length, 1);
  const afterLead = ws.leads.find((l) => l.name === 'Alpha');
  assert.equal(afterLead.followUpCount, beforeLead.followUpCount);
  assert.equal(afterLead.nextFollowUpAt, beforeLead.nextFollowUpAt);
  assert.equal(afterLead.lastSendAt, beforeLead.lastSendAt);

  const sentBefore = e.sent.length;
  r = await Tools.run(e.runner, 'lrw_send_follow_up', { deal: deal.id });
  assert.equal(r.ok, true);
  assert.match(r.text, /already sent/);
  assert.equal(e.sent.length, sentBefore);
  ws = e.store.load();
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_sent').length, 1);

  // Paid invoice refuses an invoice follow-up.
  await e.store.update((w) => Deals.applyStripeRead(w, deal.id, { ...LINK, active: true }, [{ id: 'cs_paid', payment_link: 'plink_test1', payment_status: 'paid', amount_total: 34900, created: 1 }], T0));
  r = await Tools.run(e.runner, 'lrw_send_follow_up', { deal: deal.id });
  assert.equal(r.ok, false);
  assert.match(r.text, /already paid\. Nothing was sent/);
  assert.equal(e.sent.length, sentBefore);
});

test('deal lost writes deal_lost once with the price; a paid deal cannot be lost', async () => {
  const e = makeEnv({ fetchImpl: stripeOk });
  await seedLead(e.runner, 'Alpha');
  const deal = await markWon(e.runner, 'Alpha');
  let res = null;
  await e.store.update((w) => { res = Deals.markLost(w, deal.id, T0 + 1000); });
  assert.equal(res.ok, true);
  assert.equal(res.deal.status, 'lost');
  let ws = e.store.load();
  assert.equal(ws.events.filter((x) => x.kind === 'deal_lost').length, 1);
  assert.equal(ws.events.find((x) => x.kind === 'deal_lost').amountCents, 34900);
  await e.store.update((w) => { res = Deals.markLost(w, deal.id, T0 + 2000); });
  assert.equal(ws.events.filter((x) => x.kind === 'deal_lost').length, 1);

  await seedLead(e.runner, 'Beta');
  const paid = await markWon(e.runner, 'Beta');
  await e.store.update((w) => {
    Object.assign(Deals.findDeal(w, paid.id), { status: 'paid', invoiceStatus: 'paid', paymentLinkId: 'plink_b', paymentLink: 'https://buy.stripe.com/b', paidAt: T0, paidCents: 34900 });
  });
  await e.store.update((w) => { res = Deals.markLost(w, paid.id, T0 + 3000); });
  assert.equal(res.ok, false);
  assert.match(res.error, /already paid/);
  ws = e.store.load();
  assert.equal(Deals.findDeal(ws, paid.id).status, 'paid');
  assert.equal(ws.events.filter((x) => x.kind === 'deal_lost').length, 1);
});

test('Abliterated refuses with no Stripe read; dashboard picks up deal and invoice events', async () => {
  const off = makeEnv({ incognito: true, fetchImpl: stripeOk });
  let wsOff = off.store.load();
  wsOff.leads.push({ id: 'lead-alpha', name: 'Alpha', service: 'Website', url: 'https://alpha.example' });
  off.store.save(wsOff);
  let r = await Tools.run(off.runner, 'lrw_create_payment_link', { deal: 'deal-lead-alpha' });
  assert.equal(r.ok, false);
  assert.match(r.text, /Abliterated mode/);
  r = await Tools.run(off.runner, 'lrw_refresh_deals', {});
  assert.equal(r.ok, false);
  assert.match(r.text, /Abliterated mode/);
  assert.equal(off.calls.length, 0, 'Abliterated must not call Stripe');
  assert.equal(off.store.load().deals.length, 0);

  const e = makeEnv({ fetchImpl: stripeOk });
  await seedLead(e.runner, 'Alpha');
  const alpha = await markWon(e.runner, 'Alpha');
  await createLinkFor(e.runner, alpha.id);
  await e.store.update((w) => Deals.applyStripeRead(w, alpha.id, { ...LINK, active: true }, [{ id: 'cs_paid', payment_link: 'plink_test1', payment_status: 'paid', amount_total: 34900, created: Math.floor(T0 / 1000), payment_intent: 'pi_1' }], T0));
  await seedLead(e.runner, 'Beta');
  const beta = await markWon(e.runner, 'Beta', T0);
  await e.store.update((w) => { Deals.markLost(w, beta.id, T0); });
  const ws = e.store.load();
  const m = Metrics.computeLrwMetrics(ws, '7d', Date.now());
  assert.equal(m.empty, false);
  assert.equal(m.eventsTotal, 7);
  assert.equal(m.top.dealsWon, 2);
  assert.equal(m.top.dealsLost, 1);
  assert.equal(m.top.dollarsInvoicedCents, 34900);
  assert.equal(m.top.dollarsPaidCents, 34900);
  const kinds = ws.events.map((x) => x.kind);
  for (const k of ['deal_won', 'invoice_sent', 'invoice_paid', 'deal_lost']) assert.ok(kinds.includes(k), 'missing ' + k);
  assert.equal(ws.events.find((x) => x.kind === 'deal_won').amountCents, 34900);
  assert.equal(ws.events.find((x) => x.kind === 'invoice_sent').amountCents, 34900);
  assert.equal(ws.events.find((x) => x.kind === 'deal_lost').amountCents, 34900);
});
