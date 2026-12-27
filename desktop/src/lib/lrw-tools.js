'use strict';
// Piece 27 tools: Tavily web search, Stripe payment links/payments/refunds, AgentMail inbox,
// drafts and approved sends, plus Local Reach Workshop workspace tools.
// Every key stays in memory only. Error text is masked before it reaches the chat.

const Keys = require('./keys');
const Lrw = require('./lrw');
const OwnEmail = require('./own-email');
const Outreach = require('./lrw-outreach');
const Deals = require('./lrw-deals');
const Performance = require('./lrw-performance');

const LRW_TOOL_NAMES = [
  'web_search', 'stripe_payment_link', 'stripe_list_payments', 'stripe_get_payment', 'stripe_refund',
  'mail_inbox', 'mail_read', 'mail_draft', 'mail_send',
  'lrw_workspace_read', 'lrw_save_lead', 'lrw_make_demo', 'lrw_open_demo', 'lrw_save_draft', 'lrw_send_draft', 'lrw_send_follow_up', 'lrw_note', 'lrw_log_event', 'lrw_create_payment_link', 'lrw_refresh_deals',
];

const ABL_STRIPE = 'Abliterated mode: Stripe is off. Nothing is sent or saved.';
const ABL_MAIL = 'Abliterated mode: Mail is off. Nothing is sent or saved.';
const ABL_LRW = 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.';

function isOff(runner) {
  return !!(runner.memory && runner.memory.isIncognito && runner.memory.isIncognito());
}

function money(cents) {
  return '$' + (Math.max(0, Number(cents) || 0) / 100).toFixed(2);
}

function clean(v, max = 500) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function result(text, ok = true, extra = {}) {
  return { text, ok, ...extra };
}

async function fetchJson(runner, url, options, keyName, label) {
  const fetchFn = runner.fetchImpl || fetch;
  const timeoutMs = Math.max(1, Number(runner.networkTimeoutMs) || 30000);
  const ctl = new AbortController();
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { ctl.abort(); } catch (e) { /* already aborted */ }
      const err = new Error(`${label} timed out after ${Math.max(1, Math.round(timeoutMs / 1000))} s.`);
      err.name = 'TimeoutError';
      err.timedOut = true;
      reject(err);
    }, timeoutMs);
  });
  const work = (async () => {
    let res;
    try {
      res = await fetchFn(url, { ...options, signal: ctl.signal });
    } catch (e) {
      throw new Error(`${label} could not be reached: ${e && e.message ? e.message : 'network error'}`);
    }
    let raw = '';
    try {
      raw = await res.text();
    } catch (e) {
      throw new Error(`${label} reply could not be read: ${e && e.message ? e.message : 'network error'}`);
    }
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const msg = data && (data.error && (data.error.message || data.error)) || raw || '';
      throw new Error(`${label} returned HTTP ${res.status}: ${clean(msg, 180)}`);
    }
    return data || {};
  })();
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function tavilySearch(runner, a, keys) {
  const rawQ = clean(a.query || a.q || a.text, 300);
  if (!rawQ) return result('Error: web_search needs a query.', false);
  const q = clean(runner.locationQuery ? runner.locationQuery(rawQ) : rawQ, 300);
  if (!keys.tavily) return result('Error: Tavily is not set in this build.', false);
  const n = Math.min(10, Math.max(1, Number(a.max_results) || 5));
  const data = await fetchJson(runner, 'https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keys.tavily}` },
    body: JSON.stringify({ query: q, max_results: n, search_depth: 'basic' }),
  }, 'tavily', 'Web search');
  const rows = Array.isArray(data.results) ? data.results : [];
  if (!rows.length) return result(`Found 0 results for: ${q}\nNo results came back. Try a different query.`);
  const lines = rows.map((r, i) => {
    const title = clean(r.title || 'Result', 140);
    const url = String(r.url || '').trim();
    const snip = clean(r.content || r.snippet || '', 320);
    return `${i + 1}. ${title}\nURL: ${url}\nSnippet: ${snip}`;
  });
  return result(`Found ${rows.length} results for: ${q}\n${lines.join('\n')}`);
}

async function stripeCall(runner, keys, method, path, form) {
  if (!keys.stripeRestricted) throw new Error('Stripe is not set in this build.');
  const headers = { Authorization: 'Basic ' + Buffer.from(keys.stripeRestricted + ':').toString('base64') };
  let url = 'https://api.stripe.com/v1' + path;
  const opts = { method, headers };
  if (form) {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(form)) {
      if (v !== undefined && v !== null) body.append(k, String(v));
    }
    opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    opts.body = body.toString();
  } else if (method === 'GET') {
    // query already in path
  }
  return fetchJson(runner, url, opts, 'stripe', 'Stripe');
}

function paymentLine(p) {
  const amount = money(p.amount_received != null && Number(p.amount_received) > 0 ? p.amount_received : p.amount);
  const at = p.created ? new Date(Number(p.created) * 1000).toISOString().slice(0, 10) : '';
  const desc = clean(p.description || (p.metadata && p.metadata.purpose) || '', 120);
  return `${p.id || 'unknown'} · ${amount} ${String(p.currency || 'usd').toUpperCase()} · ${p.status || 'unknown'}${at ? ' · ' + at : ''}${desc ? ' · ' + desc : ''}`;
}

async function runStripe(runner, name, a, keys) {
  if (isOff(runner)) return result(ABL_STRIPE, false);
  if (name === 'stripe_payment_link') {
    const dollars = Number(a.amount != null ? a.amount : a.amount_dollars);
    const description = clean(a.description || a.for || a.purpose || '', 200);
    if (!Number.isFinite(dollars) || dollars <= 0) return result('Error: stripe_payment_link needs an amount in US dollars, for example 349.', false);
    if (!description) return result('Error: stripe_payment_link needs a description of what the payment is for.', false);
    const cents = Math.round(dollars * 100);
    const details = {
      title: 'Stripe payment link',
      asked: `Create a payment link for ${money(cents)} for: ${description}`,
      action: 'stripe_payment_link',
      detail: `Amount: ${money(cents)} USD\nWhat it is for: ${description}\nNo link is created until you choose Approve.`,
    };
    if (!runner.approve) return result('Error: approval card is not available here. The payment link was not created.', false);
    const yes = await runner.approve(details);
    if (!yes) return result('Denied: the payment link was not created.', false);
    const data = await stripeCall(runner, keys, 'POST', '/payment_links', {
      'line_items[0][price_data][product_data][name]': description,
      'line_items[0][price_data][product_data][description]': description,
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': cents,
      'line_items[0][quantity]': 1,
    });
    const url = String(data.url || '');
    if (!url) return result('Error: Stripe did not return a payment link URL.', false);
    if (runner.lrw) {
      await runner.lrw.update((w) => Lrw.addEvent(w, {
        name: description, kind: 'invoice_sent', outcome: 'ok', amountCents: cents, bot: 'Rook',
        ref: data.id ? 'stripe-link:' + String(data.id) : 'stripe-link-url:' + url,
      }));
    }
    return result(`Payment link created for ${money(cents)}: ${description}\n${url}`);
  }
  if (name === 'stripe_list_payments') {
    const limit = Math.min(25, Math.max(1, Number(a.limit) || 10));
    const data = await stripeCall(runner, keys, 'GET', `/payment_intents?limit=${limit}`);
    const rows = Array.isArray(data.data) ? data.data : [];
    for (const p of rows) await logStripePaid(runner, p);
    if (!rows.length) return result('Found 0 payments.');
    return result(`Found ${rows.length} recent payments:\n` + rows.map((p, i) => `${i + 1}. ${paymentLine(p)}`).join('\n'));
  }
  if (name === 'stripe_get_payment') {
    const id = clean(a.id || a.payment_intent || a.payment || '', 120);
    if (!id) return result('Error: stripe_get_payment needs a payment id, for example pi_...', false);
    const p = await stripeCall(runner, keys, 'GET', `/payment_intents/${encodeURIComponent(id)}`);
    await logStripePaid(runner, p);
    return result(`Payment ${p.id}:\n` + paymentLine(p) + `\nAmount received: ${money(p.amount_received != null ? p.amount_received : p.amount)}\n` + `Description: ${clean(p.description || '', 200) || '(none)'}`);
  }
  if (name === 'stripe_refund') {
    const id = clean(a.payment_intent || a.payment || a.charge || a.id || '', 120);
    if (!id) return result('Error: stripe_refund needs a payment id, for example pi_...', false);
    const pi = await stripeCall(runner, keys, 'GET', `/payment_intents/${encodeURIComponent(id)}`);
    const paid = Number(pi.amount_received || pi.amount || 0);
    let cents = paid;
    if (a.amount != null && a.amount !== '') cents = Math.round(Number(a.amount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) return result('Error: the payment has no refundable amount.', false);
    if (cents > paid) return result(`Error: refund ${money(cents)} is more than the payment amount ${money(paid)}.`, false);
    const reasonText = clean(a.reason || 'Customer refund', 200);
    const details = {
      title: 'Stripe refund',
      asked: `Refund ${money(cents)} for payment ${id}`,
      action: 'stripe_refund',
      detail: `Amount: ${money(cents)} USD\nPayment: ${id}\nReason: ${reasonText}\nNothing is refunded until you choose Approve.`,
    };
    if (!runner.approve) return result('Error: approval card is not available here. Nothing was refunded.', false);
    const yes = await runner.approve(details);
    if (!yes) return result('Denied: nothing was refunded.', false);
    const form = { payment_intent: id, amount: cents };
    if (['duplicate', 'fraudulent', 'requested_by_customer'].includes(String(a.reason_code || ''))) form.reason = String(a.reason_code);
    const data = await stripeCall(runner, keys, 'POST', '/refunds', form);
    return result(`Refund ${data.status || 'created'} for ${money(cents)}: ${data.id || 'unknown'} (payment ${id}).`);
  }
  return null;
}

function ownService(runner, keys) {
  if (runner.ownEmail) return runner.ownEmail;
  if (!runner._ownEmailFallback) {
    runner._ownEmailFallback = new OwnEmail.OwnEmailService({ key: keys.agentmail, fetchImpl: runner.fetchImpl });
  }
  return runner._ownEmailFallback;
}

function validEmail(s) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s || '').trim());
}

async function runMail(runner, name, a, keys) {
  if (isOff(runner)) return result(ABL_MAIL, false);
  const svc = ownService(runner, keys);
  if (name === 'mail_inbox') {
    const limit = Math.min(25, Math.max(1, Number(a.limit) || 10));
    const out = await svc.listMessages(limit);
    if (!out.ok) return result(out.error || OwnEmail.UNAVAILABLE, false);
    const rows = out.messages || [];
    if (!rows.length) return result(`Found 0 messages in Rook's own inbox (${out.address}).`);
    const lines = rows.map((m, i) => {
      const when = m.timestamp ? ` · ${m.timestamp}` : '';
      return `${i + 1}. ${clean(m.subject || '(no subject)', 120)}\nFrom: ${clean(m.from, 120)}${when}\nID: ${clean(m.id, 100)}`;
    });
    return result(`Found ${rows.length} messages in Rook's own inbox (${out.address}):\n` + lines.join('\n'));
  }
  if (name === 'mail_read') {
    const id = clean(a.id || a.message_id || '', 140);
    if (!id) return result('Error: mail_read needs a message id from mail_inbox.', false);
    const out = await svc.readMessage(id);
    if (!out.ok) return result(out.error || OwnEmail.UNAVAILABLE, false);
    const m = out.message;
    return result(`Message ${m.id} in Rook's own inbox:\nFrom: ${clean(m.from, 160)}\nSubject: ${clean(m.subject, 200)}\n\n${clean(m.plain, 6000)}`);
  }
  if (name === 'mail_draft') {
    const to = clean(a.to || a.recipient || '', 200);
    const subject = clean(a.subject || '', 200);
    const text = String(a.text != null ? a.text : (a.body != null ? a.body : a.message) || '').trim();
    if (to && !validEmail(to)) return result(`Error: the recipient address is not valid: ${to}`, false);
    if (!subject) return result('Error: mail_draft needs a subject.', false);
    if (!text) return result('Error: mail_draft needs the full message text.', false);
    const out = await svc.createDraft(to, subject, text);
    if (!out.ok) return result(out.error || OwnEmail.UNAVAILABLE, false);
    return result(`Draft saved in Rook's own inbox (${out.inbox.address})${to ? ' for ' + to : ''}. Subject: ${subject}${out.draftId ? ' (draft ' + out.draftId + ')' : ''}. Nothing was sent.`);
  }
  if (name === 'mail_send') {
    const to = clean(a.to || a.recipient || '', 200);
    const subject = clean(a.subject || '', 200);
    const text = String(a.text != null ? a.text : (a.body != null ? a.body : a.message) || '').trim();
    if (!validEmail(to)) return result('Error: mail_send needs a real recipient email address.', false);
    if (!subject) return result('Error: mail_send needs a subject.', false);
    if (!text) return result('Error: mail_send needs the full message text.', false);
    const inbox = await svc.ensureInbox();
    if (!inbox.ok) {
      svc.keepDraft(to, subject, text);
      return result(inbox.error || OwnEmail.UNAVAILABLE, false);
    }
    const limit = svc.sendLimitError();
    if (limit) {
      svc.keepDraft(to, subject, text);
      return result(limit, false);
    }
    const details = {
      title: 'Send email',
      asked: `Send email to ${to} from ${inbox.address}`,
      action: 'mail_send',
      from: inbox.address,
      detail: OwnEmail.approvalDetail(inbox.address, to, subject, text),
    };
    if (!runner.approve) return result('Error: approval card is not available here. The email was not sent.', false);
    const yes = await runner.approve(details);
    if (!yes) return result('Denied: the email was not sent.', false);
    const sent = await svc.sendEmail(to, subject, text);
    if (!sent.ok) return result(sent.error || OwnEmail.UNAVAILABLE, false);
    if (runner.lrw) {
      await runner.lrw.update((w) => {
        const draft = (w.drafts || []).slice().reverse().find((d) => String(d.to || '').trim().toLowerCase() === to.toLowerCase());
        Lrw.addEvent(w, { name: (draft && draft.lead) || to, kind: 'email_sent', outcome: 'ok', bot: 'Rook' });
      });
    }
    return result(`Email sent to ${to} from ${sent.address || inbox.address}. Subject: ${subject}.${sent.messageId ? ' (id ' + sent.messageId + ')' : ''}`);
  }
  return null;
}

function needLrw(runner) {
  if (!runner.lrw) return result('Error: Local Reach Workshop storage is not available here.', false);
  return null;
}

/** Logs a real paid Stripe payment once, keyed by payment id. */
async function logStripePaid(runner, p) {
  if (!runner || !runner.lrw || !p || String(p.status || '') !== 'succeeded') return;
  const id = clean(p.id || '', 120);
  if (!id) return;
  const cents = Number(p.amount_received != null && Number(p.amount_received) > 0 ? p.amount_received : p.amount) || 0;
  await runner.lrw.update((w) => Lrw.addEvent(w, {
    name: clean(p.description || p.id || 'Stripe payment', 160), kind: 'invoice_paid', outcome: 'paid',
    amountCents: Math.round(Math.max(0, cents)), bot: 'Rook', ref: 'stripe:' + id,
  }));
}

async function runLrw(runner, name, a, keys) {
  if (isOff(runner)) return result(ABL_LRW, false);
  const miss = needLrw(runner);
  if (miss) return miss;
  if (name === 'lrw_create_payment_link') {
    const dealRef = clean(a.deal || a.lead || a.id || '', 160);
    const ws0 = runner.lrw.load();
    const deal0 = Deals.findDeal(ws0, dealRef);
    if (!deal0) return result('Error: that deal was not found. No payment link was made.', false);
    if (deal0.paymentLink && deal0.paymentLinkId) return result(`This deal already has a Stripe payment link: ${deal0.paymentLink}`);
    if (deal0.status === Deals.STATUS_PAID) return result('This deal is already paid. No new payment link was made.', false);
    if (deal0.status === Deals.STATUS_LOST) return result('This deal is marked lost, so no payment link was made.', false);
    const sold = clean(deal0.sold, 100) || 'Website';
    const desc = `${sold} for ${clean(deal0.lead, 140)}`.slice(0, 200);
    const price = Deals.money(deal0.priceCents);
    if (!keys.stripeRestricted) {
      const line = 'Stripe is not set in this build, so no payment link was made. The deal stays won with no link.';
      await runner.lrw.update((w) => { const d = Deals.findDeal(w, deal0.id); if (d) { d.lastError = line; d.lastCheckedAt = Date.now(); } });
      return result(line, false);
    }
    if (!runner.approve) return result('Error: approval card is not available here. No payment link was made. The deal stays won with no link.', false);
    const yes = await runner.approve({
      title: 'Stripe payment link for deal',
      action: 'lrw_create_payment_link',
      asked: `Create a payment link for ${price} for: ${desc}`,
      detail: `Amount: ${price} USD\nWhat it is for: ${desc}\nNo link is created until you choose Approve.`,
    });
    if (!yes) return result('Denied: no payment link was made. The deal stays won with no link.', false);
    let data;
    try {
      data = await stripeCall(runner, keys, 'POST', '/payment_links', {
        'line_items[0][price_data][product_data][name]': desc,
        'line_items[0][price_data][product_data][description]': desc,
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': deal0.priceCents,
        'line_items[0][quantity]': 1,
      });
    } catch (e) {
      const msg = clean(e && e.message ? e.message : 'Stripe call failed', 260);
      const line = `Stripe could not make the payment link: ${msg} The deal stays won with no link.`;
      await runner.lrw.update((w) => { const d = Deals.findDeal(w, deal0.id); if (d) { d.lastError = clean(line, 300); d.lastCheckedAt = Date.now(); } });
      return result(line, false);
    }
    const url = String(data && data.url ? data.url : '').trim();
    const linkId = clean(data && data.id, 120);
    const active = data && typeof data.active === 'boolean' ? data.active : true;
    if (!url || !linkId) {
      const line = 'Stripe did not return a payment link URL. The deal stays won with no link.';
      await runner.lrw.update((w) => { const d = Deals.findDeal(w, deal0.id); if (d) d.lastError = line; });
      return result(line, false);
    }
    const at = Date.now();
    let applied = null;
    const ws = await runner.lrw.update((w) => { applied = Deals.applyPaymentLink(w, deal0.id, { id: linkId, url, active }, at); });
    if (!ws) return result(ABL_LRW, false);
    if (!applied || !applied.ok) {
      const line = (applied && applied.error) || 'Stripe payment link could not be saved. The deal stays won with no link.';
      return result(line, false);
    }
    return result(`Stripe payment link saved for ${deal0.lead}: ${url} (${price}).`, true, { url, id: linkId });
  }
  if (name === 'lrw_refresh_deals') {
    if (!keys.stripeRestricted) return result('Stripe is not set in this build, so no invoice state was read.', false);
    const dealRef = clean(a.deal || '', 160);
    const ws0 = runner.lrw.load();
    const all = Array.isArray(ws0.deals) ? Deals.normalizeDeals(ws0.deals) : [];
    const targets = all.filter((d) => d.paymentLinkId && d.status !== Deals.STATUS_PAID && d.status !== Deals.STATUS_LOST && (!dealRef || String(d.id).toLowerCase() === dealRef.toLowerCase() || String(d.lead).toLowerCase() === dealRef.toLowerCase()));
    const one = dealRef ? Deals.findDeal(ws0, dealRef) : null;
    if (dealRef && !targets.length) {
      if (one && one.status === Deals.STATUS_PAID) return result(`${one.lead}: invoice already paid.`);
      if (one && !one.paymentLinkId) return result(`This deal has no Stripe payment link yet.`, false);
      return result('That deal was not found. Nothing was checked.', false);
    }
    if (!targets.length) return result('No deals have a Stripe payment link yet.');
    const lines = [];
    let failed = 0;
    let paidCount = 0;
    for (const t of targets) {
      try {
        const link = await stripeCall(runner, keys, 'GET', `/payment_links/${encodeURIComponent(t.paymentLinkId)}`);
        const sess = await stripeCall(runner, keys, 'GET', `/checkout/sessions?payment_link=${encodeURIComponent(t.paymentLinkId)}&limit=100`);
        const rows = sess && Array.isArray(sess.data) ? sess.data : null;
        if (!rows) throw new Error('Stripe returned an unreadable checkout session list.');
        const at = Date.now();
        let read = null;
        await runner.lrw.update((w) => { read = Deals.applyStripeRead(w, t.id, link, rows, at); });
        if (!read || !read.ok) {
          failed += 1;
          const line = (read && read.error) || 'Stripe answer could not be used.';
          lines.push(`${t.lead}: ${line}`);
          await runner.lrw.update((w) => { const d = Deals.findDeal(w, t.id); if (d) { d.lastError = clean(line, 300); } });
        } else if (read.alreadyPaid) {
          lines.push(`${t.lead}: invoice already paid.`);
        } else if (read.paid) {
          paidCount += 1;
          lines.push(`${t.lead}: paid ${Deals.money(read.deal.paidCents)}.`);
        } else {
          lines.push(`${t.lead}: ${Deals.invoiceLabel(read.invoiceStatus)}.`);
        }
      } catch (e) {
        failed += 1;
        const line = clean(e && e.message ? e.message : 'Stripe call failed', 260);
        lines.push(`${t.lead}: ${line}`);
        await runner.lrw.update((w) => { const d = Deals.findDeal(w, t.id); if (d) { d.lastError = clean(line, 300); } });
      }
    }
    return result(`Stripe invoice check: ${lines.join(' ')}`, failed === 0, { failed, paidCount });
  }
  if (name === 'lrw_workspace_read') {
    const ws = runner.lrw.load();
    return result(Lrw.summaryText(ws));
  }
  if (name === 'lrw_save_lead') {
    const leadName = clean(a.name || a.business || '', 140);
    if (!leadName) return result('Error: lrw_save_lead needs the real business name.', false);
    const url = clean(a.url || a.link || '', 500);
    const address = clean(a.address || a.location || '', 220);
    if (!url && !address) return result('Error: lrw_save_lead needs a real link or address from the search results. Never invent one.', false);
    const now = Date.now();
    const ws = await runner.lrw.update((w) => {
      if (w.leads.some((l) => l.name.toLowerCase() === leadName.toLowerCase())) return;
      w.leads.push({
        id: `lead-${now}-${w.leads.length + 1}`,
        name: leadName,
        address,
        url,
        phone: clean(a.phone || '', 60),
        gap: clean(a.gap || a.why || '', 300),
        niche: clean(a.niche || '', 100),
        service: clean(a.service || 'Website', 100),
        source: clean(a.source || 'Tavily', 100),
        contactForm: /^https?:\/\//i.test(clean(a.contact_form || a.contactForm || '', 500)) ? clean(a.contact_form || a.contactForm, 500) : '',
        foundAt: now,
      });
      Lrw.addEvent(w, { name: leadName, kind: 'lead_found', outcome: 'ok', bot: 'Rook' });
      Lrw.markNode(w, 'search', 'done', 'Real search results found');
      Lrw.markNode(w, 'save_leads', 'done', `${w.leads.length} real lead(s) saved`);
      if (w.leads.length >= 1) Lrw.markNode(w, 'pick', 'done', clean(a.service || 'Website', 100));
    });
    if (!ws) return result(ABL_LRW, false);
    return result(`Lead saved: ${leadName}${address ? ' — ' + address : ''}${url ? ' — ' + url : ''}. Leads now: ${ws.leads.length}.`);
  }
  if (name === 'lrw_make_demo') {
    const lead = clean(a.lead || a.business || a.name || '', 140);
    if (!lead) return result('Error: lrw_make_demo needs the lead business name.', false);
    const service = clean(a.service || 'Website', 100) || 'Website';
    const title = clean(a.title || '', 160);
    const phone = clean(a.phone || '', 40);
    const address = clean(a.address || '', 200);
    const hook = clean(a.hook || a.line || '', 300);
    const html = Lrw.buildDemoHtml({ lead, service, title, phone, address, hook });
    if (!runner.files) return result('Error: file storage is not available here.', false);
    const fileName = `lrw-demo-${Lrw.slugify(lead)}.html`;
    const written = runner.files.write(fileName, html);
    if (!written || !written.ok) return result(`Error: could not save the demo page: ${(written && written.message) || 'unknown error'}`, false);
    const base = String(written.file).split(/[\\/]/).pop();
    const now = Date.now();
    const ws = await runner.lrw.update((w) => {
      w.demos.push({ id: `demo-${now}-${w.demos.length + 1}`, lead, file: base, title: title || `${lead} — ${service}`, madeAt: now });
      Lrw.addEvent(w, { name: lead, kind: 'demo_built', outcome: 'ok', bot: 'Rook' });
      Lrw.markNode(w, 'demo', 'done', base);
    });
    if (runner.notifyFile) runner.notifyFile(written.file);
    return result(`Demo page built for ${lead}: ${base} (${Buffer.byteLength(html)} bytes) in Rook's folder.\nTitle: ${title || `${lead} — ${service}`}`, true, { file: written.file });
  }
  if (name === 'lrw_open_demo') {
    const fileRaw = clean(a.file || a.name || '', 160);
    const ws = runner.lrw.load();
    const demo = ws.demos.find((d) => (fileRaw && d.file === fileRaw) || (a.lead && d.lead.toLowerCase() === clean(a.lead, 140).toLowerCase())) || ws.demos[ws.demos.length - 1];
    if (!demo) return result('Error: no demo page has been built yet. Call lrw_make_demo first.', false);
    const target = runner.files ? runner.files.find(demo.file) : null;
    if (!target) return result(`Error: demo file ${demo.file} was not found in Rook's folder.`, false);
    let opened = '';
    if (runner.openDemo) opened = await runner.openDemo(target, demo);
    else if (runner.openFile) opened = await runner.openFile(target);
    await runner.lrw.update((w) => Lrw.markNode(w, 'show_demo', 'done', demo.file));
    return result(`Opened demo page for ${demo.lead}: ${demo.file}. ${opened || ''}`.trim());
  }
  if (name === 'lrw_save_draft') {
    const lead = clean(a.lead || a.business || '', 140);
    const to = clean(a.to || a.recipient || a.email || '', 200);
    const contactRoute = clean(a.contact_route || a.contactRoute || '', 500);
    const contactType = clean(a.contact_type || a.contactType || '', 40);
    let subject = clean(a.subject || '', 160);
    let text = String(a.text != null ? a.text : (a.body != null ? a.body : a.message) || '').trim();
    if (!subject) return result('Error: lrw_save_draft needs a subject.', false);
    if (!text) return result('Error: lrw_save_draft needs the full outreach message.', false);
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words > 150) return result(`Error: the outreach message is ${words} words. Keep it to 150 words or less.`, false);
    if (!/reply stop and I will not write again\.?/i.test(text)) {
      return result('Error: add the exact opt-out line: If you would rather not hear from me, reply stop and I will not write again.', false);
    }
    if (/\$\d/.test(text) === false) return result('Error: name one real price in USD once in the message, for example $349.', false);
    // Piece 54: a kept wording is used first for a brand new lead. Dropped wording is never picked.
    let fromWording = '';
    try {
      const ws0 = runner.lrw.load();
      const leadName = lead || to;
      const existing = (ws0 && Array.isArray(ws0.drafts) ? ws0.drafts : []).some((d) => d && !d.followUp && !d.invoiceFollowUp && String(d.lead || '').toLowerCase() === leadName.toLowerCase());
      if (leadName && !existing) {
        const pick = Performance.wordingForLead(ws0, leadName);
        if (pick) {
          subject = clean(pick.subject, 160) || subject;
          text = String(pick.text || '').trim() || text;
          fromWording = pick.draftId;
        }
      }
    } catch (e) { /* fall back to the new wording */ }
    let providerDraft = '';
    let from = '';
    let note = '';
    if (keys.agentmail) {
      const svc = ownService(runner, keys);
      const inbox = typeof svc.ensureInbox === 'function' ? await svc.ensureInbox() : { ok: false };
      if (inbox.ok) {
        from = inbox.address;
        if (validEmail(to) && typeof svc.createDraft === 'function') {
          const d = await svc.createDraft(to, subject, text);
          if (d.ok) providerDraft = String(d.draftId || '').trim();
          else note = ` ${OwnEmail.UNAVAILABLE}. The draft is saved in the workspace. No email was sent.`;
        }
      } else {
        note = ` ${OwnEmail.UNAVAILABLE}. The draft is saved in the workspace. No email was sent.`;
      }
    }
    const now = Date.now();
    const ws = await runner.lrw.update((w) => {
      w.drafts.push({ id: `draft-${now}-${w.drafts.length + 1}`, lead, to, from, subject, text, status: 'pending', createdAt: now, providerDraft, contactRoute, contactType, kept: false, keptAt: 0, dropped: false, droppedAt: 0, fromWording });
      Lrw.addEvent(w, { name: lead || to, kind: 'draft_written', outcome: 'ok', bot: 'Rook' });
      Lrw.markNode(w, 'draft', 'done', subject);
      Lrw.markNode(w, 'approval', 'blocked', contactRoute ? `Waiting for your yes · contact route: ${contactRoute}` : `Waiting for your yes${from ? ' · from ' + from : ''}`);
    });
    if (!ws) return result(ABL_LRW, false);
    return result(`Draft saved in Local Reach Workshop for ${to || lead || 'the lead'}.${from ? ' From: ' + from + '.' : ''} Subject: ${subject}. Nothing was sent. It waits for Corbin's approval.${contactRoute ? ' Contact route: ' + contactRoute + '.' : ''}${providerDraft ? ' AgentMail draft: ' + providerDraft + '.' : ''}${note}`);
  }
  if (name === 'lrw_send_draft') {
    const id = clean(a.id || a.draft_id || '', 80);
    const ws0 = runner.lrw.load();
    const draft = Outreach.findDraft(ws0, id);
    if (!draft) return result('Error: that draft was not found. Nothing was sent.', false);
    const sendRef = `draft:${draft.id}:send`;
    if (draft.status === 'sent' || (ws0.events || []).some((e) => e && e.ref === sendRef)) return result(Outreach.ALREADY_SENT);
    if (!validEmail(draft.to)) return result(Outreach.noRouteLine(draft.contactType), false);
    const svc = ownService(runner, keys);
    const inbox = await svc.ensureInbox();
    if (!inbox.ok) return result(inbox.error || OwnEmail.UNAVAILABLE, false);
    const limit = svc.sendLimitError();
    if (limit) return result(limit, false);
    if (!runner.approve) return result('Error: approval card is not available here. The draft was not sent.', false);
    const details = {
      title: 'Send approved outreach draft',
      action: 'lrw_send_draft',
      asked: `Send approved outreach draft to ${draft.to}`,
      detail: OwnEmail.approvalDetail(inbox.address, draft.to, draft.subject || '', draft.text || ''),
    };
    const yes = await runner.approve(details);
    if (!yes) return result('Denied: the draft was not sent. It stays waiting.', false);
    const sent = await svc.sendEmail(draft.to, draft.subject, draft.text);
    if (!sent.ok) {
      const line = sent.error || OwnEmail.UNAVAILABLE;
      await runner.lrw.update((w) => { const d = Outreach.findDraft(w, id); if (d) { d.status = 'pending'; d.lastError = clean(line, 300); } });
      return result(line, false);
    }
    const at = Date.now();
    await runner.lrw.update((w) => { const d = Outreach.findDraft(w, id); if (d) Outreach.recordInitialSend(w, d, sent.address || inbox.address, at); });
    return result(`Email sent to ${draft.to} from ${sent.address || inbox.address}. Subject: ${draft.subject}.`);
  }
  if (name === 'lrw_send_follow_up') {
    const dealRef = clean(a.deal || a.deal_id || '', 160);
    if (dealRef) {
      const wsD = runner.lrw.load();
      const deal0 = Deals.findDeal(wsD, dealRef);
      if (!deal0) return result('Error: that deal was not found. Nothing was sent.', false);
      if (deal0.status === Deals.STATUS_PAID || deal0.invoiceStatus === Deals.INVOICE_PAID) return result('This invoice is already paid. Nothing was sent.', false);
      if (deal0.invoiceStatus === Deals.INVOICE_EXPIRED) return result('This payment link is expired. Nothing was sent.', false);
      if (deal0.invoiceStatus !== Deals.INVOICE_UNPAID || !deal0.paymentLink) return result('This deal has no unpaid Stripe payment link. Nothing was sent.', false);
      const lead0 = Deals.findLead(wsD, deal0.leadId || deal0.lead);
      if (!lead0) return result('That lead was not found. Nothing was sent.', false);
      const original = Outreach.latestSentDraft(wsD, lead0.name);
      if (!original) return result('No sent email draft was found for this lead, so no invoice follow-up was sent.', false);
      const now = Date.now();
      let draft0 = null;
      await runner.lrw.update((w) => {
        const d = Deals.findDeal(w, deal0.id);
        const orig = Outreach.latestSentDraft(w, deal0.lead) || original;
        if (d) draft0 = Deals.ensureInvoiceFollowUpDraft(w, d, orig, now);
      });
      if (!draft0) return result('Could not save the invoice follow-up draft. Nothing was sent.', false);
      const sendRef = `draft:${draft0.id}:send`;
      const wsNow = runner.lrw.load();
      const savedDraft = Outreach.findDraft(wsNow, draft0.id) || draft0;
      if (savedDraft.status === 'sent' || (wsNow.events || []).some((e) => e && e.ref === sendRef)) return result(Outreach.ALREADY_SENT);
      const to = clean(savedDraft.to, 200);
      if (!validEmail(to)) return result('No message route is wired for this channel yet. Nothing was sent. The draft stays waiting.', false);
      const svc = ownService(runner, keys);
      const inbox = await svc.ensureInbox();
      if (!inbox.ok) return result(inbox.error || OwnEmail.UNAVAILABLE, false);
      const limit = svc.sendLimitError();
      if (limit) return result(limit, false);
      const auto = !!(runner.autoFollowUp && runner.autoFollowUp(lead0));
      if (!auto) {
        if (!runner.approve) return result('Error: approval card is not available here. The invoice follow-up was not sent.', false);
        const details = {
          title: 'Send invoice follow-up',
          action: 'lrw_send_follow_up',
          asked: `Send invoice follow-up to ${to} for ${deal0.lead}`,
          detail: OwnEmail.approvalDetail(inbox.address, to, savedDraft.subject || '', savedDraft.text || ''),
        };
        const yes = await runner.approve(details);
        if (!yes) return result('Denied: the invoice follow-up was not sent. The draft stays waiting.', false);
      }
      const sent = await svc.sendEmail(to, savedDraft.subject, savedDraft.text);
      if (!sent.ok) {
        const line = sent.error || OwnEmail.UNAVAILABLE;
        await runner.lrw.update((w) => { const d = Outreach.findDraft(w, savedDraft.id); if (d) { d.status = 'pending'; d.lastError = clean(line, 300); } });
        return result(line, false);
      }
      const at = Date.now();
      await runner.lrw.update((w) => {
        const d = Deals.findDeal(w, deal0.id);
        const dr = Outreach.findDraft(w, savedDraft.id);
        if (d && dr) Deals.recordInvoiceFollowUpSent(w, d, dr, sent.address || inbox.address, at);
      });
      return result(`Invoice follow-up sent to ${to} from ${sent.address || inbox.address}. Subject: ${savedDraft.subject}.`);
    }
    const leadRef = clean(a.lead || a.name || a.id || '', 160);
    const ws0 = runner.lrw.load();
    const lead0 = Outreach.findLead(ws0, leadRef);
    if (!lead0) return result('Error: that lead was not found. Nothing was sent.', false);
    const now = Date.now();
    if (!Outreach.isDue(lead0, now)) return result(`No follow-up is due for ${lead0.name} yet.`, false);
    const original = Outreach.latestSentDraft(ws0, lead0.name);
    if (!original) return result(Outreach.NO_ROUTE, false);
    const stage = Math.min(2, (Number(lead0.followUpCount) || 0) + 1);
    const draft0 = Outreach.ensureFollowUpDraft(ws0, lead0, original, stage, now);
    const sendRef = `draft:${draft0.id}:send`;
    if (draft0.status === 'sent' || (ws0.events || []).some((e) => e && e.ref === sendRef)) return result(Outreach.ALREADY_SENT);
    const svc = ownService(runner, keys);
    const inbox = await svc.ensureInbox();
    if (!inbox.ok) return result(inbox.error || OwnEmail.UNAVAILABLE, false);
    const limit = svc.sendLimitError();
    if (limit) return result(limit, false);
    await runner.lrw.update((w) => {
      const l = Outreach.findLead(w, lead0.name);
      const orig = Outreach.latestSentDraft(w, lead0.name) || original;
      if (l) Outreach.ensureFollowUpDraft(w, l, orig, stage, now);
    });
    const auto = !!(runner.autoFollowUp && runner.autoFollowUp(lead0));
    if (!auto) {
      if (!runner.approve) return result('Error: approval card is not available here. The follow-up was not sent.', false);
      const details = {
        title: 'Send follow-up',
        action: 'lrw_send_follow_up',
        asked: `Send follow-up to ${draft0.to} for ${lead0.name}`,
        detail: OwnEmail.approvalDetail(inbox.address, draft0.to, draft0.subject || '', draft0.text || ''),
      };
      const yes = await runner.approve(details);
      if (!yes) return result('Denied: the follow-up was not sent. It stays scheduled.', false);
    }
    const sent = await svc.sendEmail(draft0.to, draft0.subject, draft0.text);
    if (!sent.ok) {
      const line = sent.error || OwnEmail.UNAVAILABLE;
      await runner.lrw.update((w) => { const d = Outreach.findDraft(w, draft0.id); if (d) { d.status = 'pending'; d.lastError = clean(line, 300); } });
      return result(line, false);
    }
    const at = Date.now();
    await runner.lrw.update((w) => {
      const l = Outreach.findLead(w, lead0.name);
      const d = Outreach.findDraft(w, draft0.id);
      if (l && d) Outreach.recordFollowUpSent(w, l, d, sent.address || inbox.address, at);
    });
    return result(`Follow-up sent to ${draft0.to} from ${sent.address || inbox.address}. Subject: ${draft0.subject}.`);
  }
  if (name === 'lrw_log_event') {
    const kind = clean(a.kind || '', 40);
    if (!Lrw.LRW_EVENT_KINDS.includes(kind)) return result('Error: lrw_log_event needs a real LRW kind like lead_found, reply_received, deal_won, invoice_sent or invoice_paid.', false);
    const leadName = clean(a.name || a.lead || a.client || '', 160);
    if (!leadName) return result('Error: lrw_log_event needs the lead or client name.', false);
    let sorter = '';
    if (kind === 'reply_received') {
      sorter = clean(a.sorter || a.result || '', 20).toLowerCase();
      if (!Lrw.LRW_SORTERS.includes(sorter)) return result('Error: reply_received needs sorter: interested, not_now, no or unclear.', false);
    }
    let amountCents = null;
    if (a.amount_cents != null && a.amount_cents !== '') {
      const c = Number(a.amount_cents);
      if (Number.isFinite(c) && c >= 0) amountCents = Math.round(c);
    } else if (a.amount != null && a.amount !== '') {
      const d = Number(a.amount);
      if (Number.isFinite(d) && d >= 0) amountCents = Math.round(d * 100);
    }
    let saved = null;
    const at = Date.now();
    const ws = await runner.lrw.update((w) => {
      if (kind === 'reply_received') {
        saved = Outreach.recordReply(w, leadName, sorter, at, clean(a.ref || '', 200));
        return;
      }
      saved = Lrw.addEvent(w, {
        name: leadName, kind, outcome: clean(a.outcome || 'ok', 60),
        amountCents, sorter, bot: clean(a.bot || 'Rook', 60) || 'Rook', ref: clean(a.ref || '', 200),
      }, at);
    });
    if (!ws || !saved) return result(ABL_LRW, false);
    const amountLine = saved.amountCents != null ? ` · ${money(saved.amountCents)}` : '';
    return result(`Logged ${saved.kind} for ${saved.name}${saved.sorter ? ' · ' + saved.sorter : ''}${amountLine}.`);
  }
  if (name === 'lrw_note') {
    const worked = clean(a.worked || '', 400);
    const failed = clean(a.failed || '', 400);
    const note = clean(a.note || a.notes || '', 400);
    if (!worked && !failed && !note) return result('Error: lrw_note needs worked, failed or note text.', false);
    await runner.lrw.update((w) => {
      if (worked) w.memory.worked.push(worked);
      if (failed) w.memory.failed.push(failed);
      if (note) w.memory.notes.push(note);
      w.memory.worked = w.memory.worked.slice(-30);
      w.memory.failed = w.memory.failed.slice(-30);
      w.memory.notes = w.memory.notes.slice(-30);
    });
    return result('Workshop memory updated.');
  }
  return null;
}

/** Returns null when the tool name is not handled here. */
async function run(runner, name, a) {
  if (!LRW_TOOL_NAMES.includes(name)) return null;
  const keys = runner.keys || Keys.loadKeys();
  try {
    let out = null;
    if (name === 'web_search') out = await tavilySearch(runner, a, keys);
    else if (name.startsWith('stripe_')) out = await runStripe(runner, name, a, keys);
    else if (name.startsWith('mail_')) out = await runMail(runner, name, a, keys);
    else if (name.startsWith('lrw_')) out = await runLrw(runner, name, a, keys);
    if (out) out.text = Keys.maskSecrets(out.text, keys);
    return out;
  } catch (e) {
    const msg = Keys.maskSecrets(e && e.message ? e.message : 'tool failed', keys);
    return result(`Error: ${msg}`, false);
  }
}

module.exports = { run, LRW_TOOL_NAMES, ABL_STRIPE, ABL_MAIL, ABL_LRW };
