'use strict';
// Piece 52: deal and Stripe invoice tracking rules shared with the phone.
// Same words and same order as LrwDeals.kt. Paid state comes only from real Stripe data.

const Lrw = require('./lrw');

const DAY_MS = 24 * 60 * 60 * 1000;
const STATUS_WON = 'won';
const STATUS_INVOICE_SENT = 'invoice_sent';
const STATUS_PAID = 'paid';
const STATUS_LOST = 'lost';
const STATUSES = [STATUS_WON, STATUS_INVOICE_SENT, STATUS_PAID, STATUS_LOST];
const INVOICE_NONE = 'none';
const INVOICE_UNPAID = 'unpaid';
const INVOICE_PAID = 'paid';
const INVOICE_EXPIRED = 'expired';
const INVOICE_STATES = [INVOICE_NONE, INVOICE_UNPAID, INVOICE_PAID, INVOICE_EXPIRED];
const UNPAID_TITLE = 'Unpaid invoices';
const DEALS_TITLE = 'Deals and invoices';

function clean(v, max = 400) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
function money(cents) {
  return '$' + (Math.max(0, Math.round(Number(cents) || 0)) / 100).toFixed(2);
}
function slug(s) {
  const t = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return t || 'lead';
}
function statusLabel(s) {
  const v = String(s || '').toLowerCase();
  if (v === STATUS_WON) return 'Won';
  if (v === STATUS_INVOICE_SENT) return 'Invoice sent';
  if (v === STATUS_PAID) return 'Paid';
  if (v === STATUS_LOST) return 'Lost';
  return 'Won';
}
function invoiceLabel(s) {
  const v = String(s || '').toLowerCase();
  if (v === INVOICE_UNPAID) return 'Unpaid';
  if (v === INVOICE_PAID) return 'Paid';
  if (v === INVOICE_EXPIRED) return 'Expired';
  return 'No payment link yet';
}
function normalizeStatus(v) {
  const s = String(v == null ? '' : v).toLowerCase();
  return STATUSES.includes(s) ? s : STATUS_WON;
}
function normalizeInvoice(v) {
  const s = String(v == null ? '' : v).toLowerCase();
  return INVOICE_STATES.includes(s) ? s : INVOICE_NONE;
}
function findLead(ws, ref) {
  const key = clean(ref, 160).toLowerCase();
  if (!key || !ws || !Array.isArray(ws.leads)) return null;
  return ws.leads.find((l) => l && (String(l.id || '').toLowerCase() === key || String(l.name || '').toLowerCase() === key)) || null;
}
function leadKey(lead) {
  return clean(lead && lead.id, 80) || slug(lead && lead.name);
}
function normalizeDeals(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const lead = clean(x.lead, 140);
    if (!lead) continue;
    const id = clean(x.id || ('deal-' + slug(lead)), 80);
    if (seen.has(id)) continue;
    seen.add(id);
    let status = normalizeStatus(x.status);
    let invoiceStatus = normalizeInvoice(x.invoiceStatus);
    if (x.paidAt && status !== STATUS_PAID) status = STATUS_PAID;
    if (status === STATUS_PAID) invoiceStatus = INVOICE_PAID;
    out.push({
      id,
      leadId: clean(x.leadId, 80),
      lead,
      sold: clean(x.sold || 'Website', 100) || 'Website',
      priceCents: Math.max(0, Math.round(Number(x.priceCents) || 0)),
      wonAt: Math.max(0, Number(x.wonAt) || 0),
      status,
      invoiceStatus,
      paymentLink: clean(x.paymentLink, 500),
      paymentLinkId: clean(x.paymentLinkId, 120),
      invoiceSentAt: Math.max(0, Number(x.invoiceSentAt) || 0),
      paidAt: Math.max(0, Number(x.paidAt) || 0),
      paidCents: x.paidCents != null && Number.isFinite(Number(x.paidCents)) ? Math.max(0, Math.round(Number(x.paidCents))) : null,
      lostAt: Math.max(0, Number(x.lostAt) || 0),
      lastError: clean(x.lastError, 300),
      lastCheckedAt: Math.max(0, Number(x.lastCheckedAt) || 0),
    });
  }
  return out;
}
function ensureDeals(ws) {
  ws.deals = normalizeDeals(ws.deals);
  return ws.deals;
}
function findDeal(ws, ref) {
  const key = clean(ref, 160).toLowerCase();
  if (!key || !ws) return null;
  const list = Array.isArray(ws.deals) ? ws.deals : [];
  return list.find((d) => d && (String(d.id || '').toLowerCase() === key || String(d.lead || '').toLowerCase() === key || String(d.paymentLinkId || '').toLowerCase() === key)) || null;
}
function priceCentsForService(ws, service) {
  const want = clean(service || 'Website', 100).toLowerCase() || 'website';
  const prices = (ws && ws.brief && Array.isArray(ws.brief.prices)) ? ws.brief.prices : [];
  const row = prices.find((p) => p && clean(p.service, 100).toLowerCase() === want) || prices.find((p) => p && clean(p.service, 100).toLowerCase() === 'website');
  const m = row ? /(?:\$|USD\s*)([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(String(row.price || '')) : null;
  if (m) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n > 0) return Math.round(n * 100);
  }
  return 34900;
}
/** Marks a lead's demo won once. A second tap returns the same deal with no new event. */
function markWon(ws, leadRef, now) {
  const lead = findLead(ws, leadRef);
  if (!lead) return { ok: false, error: 'That lead was not found.', deal: null, created: false };
  const list = ensureDeals(ws);
  const existing = list.find((d) => d.leadId === leadKey(lead) || String(d.lead || '').toLowerCase() === String(lead.name || '').toLowerCase());
  if (existing) return { ok: true, deal: existing, created: false };
  const id = 'deal-' + leadKey(lead);
  const sold = clean(lead.service || 'Website', 100) || 'Website';
  const priceCents = priceCentsForService(ws, sold);
  const deal = {
    id, leadId: leadKey(lead), lead: clean(lead.name, 140), sold, priceCents, wonAt: now,
    status: STATUS_WON, invoiceStatus: INVOICE_NONE, paymentLink: '', paymentLinkId: '',
    invoiceSentAt: 0, paidAt: 0, paidCents: null, lostAt: 0, lastError: '', lastCheckedAt: 0,
  };
  list.push(deal);
  Lrw.addEvent(ws, { name: deal.lead, kind: 'deal_won', outcome: 'ok', amountCents: priceCents, bot: 'Rook', ref: `deal:${id}:won` }, now);
  return { ok: true, deal, created: true };
}
function markLost(ws, dealRef, now) {
  const deal = findDeal(ws, dealRef);
  if (!deal) return { ok: false, error: 'That deal was not found.', deal: null };
  if (deal.status === STATUS_PAID) return { ok: false, error: 'This deal is already paid, so it cannot be marked lost.', deal };
  if (deal.status === STATUS_LOST) return { ok: true, deal, changed: false };
  deal.status = STATUS_LOST;
  deal.lostAt = now;
  deal.lastError = '';
  Lrw.addEvent(ws, { name: deal.lead, kind: 'deal_lost', outcome: 'ok', amountCents: deal.priceCents, bot: 'Rook', ref: `deal:${deal.id}:lost` }, now);
  return { ok: true, deal, changed: true };
}
/** Stores a real Stripe Payment Link object on the deal. No link is invented. */
function applyPaymentLink(ws, dealRef, link, now) {
  const deal = findDeal(ws, dealRef);
  if (!deal) return { ok: false, error: 'That deal was not found.' };
  if (deal.status === STATUS_PAID) return { ok: false, error: 'This deal is already paid.', deal };
  if (deal.status === STATUS_LOST) return { ok: false, error: 'This deal is marked lost, so no payment link was made.', deal };
  const linkId = clean(link && link.id, 120);
  const url = clean(link && link.url, 500);
  if (!linkId || !url) return { ok: false, error: 'Stripe did not return a payment link URL.', deal };
  const active = link && typeof link.active === 'boolean' ? link.active : true;
  if (deal.paymentLinkId === linkId && deal.paymentLink === url) return { ok: true, deal, created: false };
  deal.paymentLinkId = linkId;
  deal.paymentLink = url;
  deal.status = STATUS_INVOICE_SENT;
  deal.invoiceStatus = active ? INVOICE_UNPAID : INVOICE_EXPIRED;
  if (!deal.invoiceSentAt) deal.invoiceSentAt = now;
  deal.lastError = '';
  deal.lastCheckedAt = now;
  Lrw.addEvent(ws, { name: deal.lead, kind: 'invoice_sent', outcome: 'ok', amountCents: deal.priceCents, bot: 'Rook', ref: `deal:${deal.id}:invoice_sent` }, now);
  return { ok: true, deal, created: true };
}
/**
 * Applies real Stripe reads for one deal: GET payment_link (active) and
 * GET checkout/sessions?payment_link=... (payment_status, amount_total, created).
 * Paid is set only when a matching Checkout Session says payment_status === 'paid'.
 */
function applyStripeRead(ws, dealRef, link, sessions, now) {
  const deal = findDeal(ws, dealRef);
  if (!deal) return { ok: false, error: 'That deal was not found.', deal: null, changed: false, paid: false, invoiceStatus: '' };
  if (deal.status === STATUS_PAID) return { ok: true, deal, changed: false, paid: false, alreadyPaid: true, invoiceStatus: INVOICE_PAID };
  if (!deal.paymentLinkId) return { ok: false, error: 'This deal has no Stripe payment link yet.', deal, changed: false, paid: false, invoiceStatus: deal.invoiceStatus };
  if (!link || typeof link !== 'object' || clean(link.id, 120) !== deal.paymentLinkId) {
    return { ok: false, error: 'Stripe returned a different payment link than the one stored on this deal.', deal, changed: false, paid: false, invoiceStatus: deal.invoiceStatus };
  }
  if (typeof link.active !== 'boolean') {
    return { ok: false, error: 'Stripe did not say whether this payment link is active.', deal, changed: false, paid: false, invoiceStatus: deal.invoiceStatus };
  }
  if (!Array.isArray(sessions)) {
    return { ok: false, error: 'Stripe returned an unreadable checkout session list.', deal, changed: false, paid: false, invoiceStatus: deal.invoiceStatus };
  }
  const matching = sessions.filter((s) => s && clean(s.payment_link, 120) === deal.paymentLinkId);
  const paidRows = matching.filter((s) => String(s.payment_status || '').toLowerCase() === 'paid');
  if (paidRows.length) {
    const row = paidRows.slice().sort((a, b) => (Number(a.created) || 0) - (Number(b.created) || 0))[0];
    const cents = Number(row.amount_total);
    if (!Number.isFinite(cents) || cents < 0) {
      return { ok: false, error: 'Stripe marked a payment paid but returned no amount.', deal, changed: false, paid: false, invoiceStatus: deal.invoiceStatus };
    }
    const amountCents = Math.round(cents);
    const paidAt = Number(row.created) > 0 ? Number(row.created) * 1000 : now;
    const paymentId = clean(row.payment_intent, 120) || clean(row.id, 120) || deal.paymentLinkId;
    deal.status = STATUS_PAID;
    deal.invoiceStatus = INVOICE_PAID;
    deal.paidAt = paidAt;
    deal.paidCents = amountCents;
    deal.lastError = '';
    deal.lastCheckedAt = now;
    const event = Lrw.addEvent(ws, { name: deal.lead, kind: 'invoice_paid', outcome: 'paid', amountCents, bot: 'Rook', ref: `stripe:${paymentId}` }, now);
    return { ok: true, deal, changed: true, paid: true, event, invoiceStatus: INVOICE_PAID };
  }
  const before = deal.invoiceStatus;
  deal.invoiceStatus = link.active === false ? INVOICE_EXPIRED : INVOICE_UNPAID;
  deal.lastError = '';
  deal.lastCheckedAt = now;
  if (deal.invoiceSentAt && (deal.status === STATUS_WON || deal.status === STATUS_INVOICE_SENT)) deal.status = STATUS_INVOICE_SENT;
  return { ok: true, deal, changed: before !== deal.invoiceStatus, paid: false, invoiceStatus: deal.invoiceStatus };
}
function unpaidSince(deal) {
  const d = deal || {};
  return Math.max(0, Number(d.invoiceSentAt) || 0) || Math.max(0, Number(d.wonAt) || 0);
}
function unpaidAgeLine(deal, now) {
  const since = unpaidSince(deal);
  const ageMs = since > 0 ? Math.max(0, now - since) : 0;
  const days = Math.floor(ageMs / DAY_MS);
  if (days < 1) return 'Unpaid for less than a day';
  return `Unpaid for ${days} ${days === 1 ? 'day' : 'days'}`;
}
function unpaidList(ws, now) {
  ensureDeals(ws);
  return ws.deals
    .filter((d) => d && d.invoiceStatus === INVOICE_UNPAID && d.paymentLinkId && d.status !== STATUS_PAID && d.status !== STATUS_LOST)
    .map((d) => {
      const since = unpaidSince(d);
      return { deal: d, unpaidSince: since, ageDays: Math.floor(Math.max(0, now - since) / DAY_MS) };
    })
    .sort((a, b) => a.unpaidSince - b.unpaidSince || String(a.deal.id).localeCompare(String(b.deal.id)));
}
function invoiceFollowUpSubject(deal) {
  return `Invoice reminder: ${clean(deal && deal.sold, 100) || 'your invoice'} for ${clean(deal && deal.lead, 140) || 'you'}`.slice(0, 160);
}
function invoiceFollowUpText(deal) {
  const lead = clean(deal && deal.lead, 140) || 'your business';
  const sold = clean(deal && deal.sold, 100) || 'a simple website';
  const price = money(deal && deal.priceCents);
  const link = clean(deal && deal.paymentLink, 500);
  return `Hi ${lead},\n\nJust following up on the ${price} payment link for ${sold}: ${link}\n\nIf you have already paid, thank you and please ignore this note. If a short call would help, reply to this email and I will make time.\n\nIf you would rather not hear from me, reply stop and I will not write again.`;
}
/** One deterministic invoice reminder draft per deal, sent through the piece 51 follow-up route. */
function ensureInvoiceFollowUpDraft(ws, deal, original, now) {
  const id = `invoice-followup-${deal.id}`;
  if (!Array.isArray(ws.drafts)) ws.drafts = [];
  const existing = ws.drafts.find((d) => d && d.id === id);
  if (existing) return existing;
  const draft = {
    id, lead: clean(deal.lead, 140), from: clean(original && original.from, 200), to: clean(original && original.to, 200),
    subject: invoiceFollowUpSubject(deal), text: invoiceFollowUpText(deal), status: 'pending', createdAt: now,
    contactRoute: clean(original && original.contactRoute, 500), contactType: clean(original && original.contactType, 40),
    followUp: true, followUpIndex: 0, invoiceFollowUp: true, dealId: deal.id,
  };
  ws.drafts.push(draft);
  return draft;
}
function recordInvoiceFollowUpSent(ws, deal, draft, sentFrom, at) {
  draft.status = 'sent';
  draft.sentAt = at;
  draft.lastError = '';
  if (!clean(draft.from, 200) && clean(sentFrom, 200)) draft.from = clean(sentFrom, 200);
  return Lrw.addEvent(ws, { name: clean(deal.lead, 160), kind: 'follow_up_sent', outcome: 'ok', bot: 'Rook', ref: `draft:${draft.id}:send` }, at);
}
module.exports = {
  DAY_MS, STATUS_WON, STATUS_INVOICE_SENT, STATUS_PAID, STATUS_LOST, STATUSES,
  INVOICE_NONE, INVOICE_UNPAID, INVOICE_PAID, INVOICE_EXPIRED, INVOICE_STATES,
  UNPAID_TITLE, DEALS_TITLE, clean, money, statusLabel, invoiceLabel,
  normalizeDeals, ensureDeals, findLead, leadKey, findDeal, priceCentsForService,
  markWon, markLost, applyPaymentLink, applyStripeRead, unpaidSince, unpaidAgeLine, unpaidList,
  invoiceFollowUpSubject, invoiceFollowUpText, ensureInvoiceFollowUpDraft, recordInvoiceFollowUpSent,
};
