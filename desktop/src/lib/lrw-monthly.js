'use strict';
// Piece 58: Local Reach Workshop monthly client report.
// Reuses the weekly review primitives for money, rates, needs and export wording.
// Every number comes from real workspace rows for one client and one local month.

const Lrw = require('./lrw');
const Weekly = require('./lrw-weekly');
const Deals = require('./lrw-deals');
const Pipeline = require('./lrw-pipeline');
const Outreach = require('./lrw-outreach');

const DAY_MS = Weekly.DAY_MS;
const STRIP_MONTHS = 6;
const NO_ACTIVITY = 'No activity recorded this month.';
const NOTHING_DID = 'Nothing recorded this month.';
const NO_PIPELINE = 'No pipeline leads at month end.';
const NO_OPEN_DEALS = 'No open deals at month end.';
const NO_UNPAID = 'No unpaid invoices at month end.';

function clean(v, max = 300) { return Weekly.clean(v, max); }
function plural(n, one, many) { return Weekly.plural(n, one, many); }
function localTime(arr) {
  const a = Array.isArray(arr) ? arr : [];
  return new Date(Number(a[0]) || 1970, Number(a[1]) || 0, Number(a[2]) || 1, Number(a[3]) || 0, Number(a[4]) || 0, Number(a[5]) || 0, Number(a[6]) || 0).getTime();
}

/** Real client names come from names already on events, leads, deals and drafts. */
function clientNames(w) {
  const byKey = new Map();
  const add = (v) => {
    const name = clean(v, 140);
    if (!name) return;
    const key = name.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, name);
  };
  for (const e of (w && w.events) || []) add(e && e.name);
  for (const l of (w && w.leads) || []) add(l && l.name);
  for (const d of (w && w.deals) || []) add(d && d.lead);
  for (const d of (w && w.drafts) || []) add(d && d.lead);
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

function safeClientSlug(name) {
  const raw = clean(name, 140).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const s = raw.replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return s || 'client';
}

function reportFileName(client, key) {
  return `lrw-report-${safeClientSlug(client)}-${key}.md`;
}

function scopedWorkspace(w, client) {
  const key = clean(client, 140).toLowerCase();
  const match = (v) => !!key && clean(v, 160).toLowerCase() === key;
  return {
    ...w,
    events: (w.events || []).filter((e) => e && match(e.name)),
    leads: (w.leads || []).filter((l) => l && match(l.name)),
    deals: (w.deals || []).filter((d) => d && match(d.lead)),
    drafts: (w.drafts || []).filter((d) => d && match(d.lead)),
    demos: (w.demos || []).filter((d) => d && match(d.lead)),
  };
}

/** Real rows as they stood at the end of the chosen month. Future rows are left out. */
function asOfEnd(scope, end) {
  const endMs = end - 1;
  const events = (scope.events || []).filter((e) => e && Number(e.at) > 0 && Number(e.at) < end);
  const eventNames = new Set(events.map((e) => clean(e.name, 160).toLowerCase()));
  const leads = (scope.leads || []).filter((l) => {
    if (!l) return false;
    const found = Number(l.foundAt) || 0;
    if (found > 0) return found < end;
    return eventNames.has(clean(l.name, 160).toLowerCase());
  });
  const deals = [];
  for (const d0 of (scope.deals || [])) {
    if (!d0) continue;
    const won = Number(d0.wonAt) || 0;
    const inv = Number(d0.invoiceSentAt) || 0;
    const paid = Number(d0.paidAt) || 0;
    const lost = Number(d0.lostAt) || 0;
    const timed = won || inv || paid || lost;
    if (timed && Math.min(...[won, inv, paid, lost].filter((x) => x > 0)) >= end) continue;
    if (won >= end && inv >= end && paid >= end && lost >= end) continue;
    const d = { ...d0 };
    if (paid >= end) { d.paidAt = 0; d.paidCents = null; }
    if (lost >= end) d.lostAt = 0;
    if (inv >= end) { d.invoiceSentAt = 0; d.paymentLink = ''; d.paymentLinkId = ''; }
    if (won > 0 && won < end) {
      if (paid > 0 && paid < end) { d.status = 'paid'; d.invoiceStatus = 'paid'; }
      else if (lost > 0 && lost < end) { d.status = 'lost'; d.invoiceStatus = d.invoiceStatus === 'paid' ? 'paid' : 'none'; }
      else if (inv > 0 && inv < end) {
        d.status = 'invoice_sent';
        d.invoiceStatus = d0.invoiceStatus === 'expired' ? 'expired' : 'unpaid';
      } else { d.status = 'won'; d.invoiceStatus = 'none'; }
    } else if (!timed) {
      // Old rows without timestamps keep their real status.
    }
    d.wonAt = won < end ? won : 0;
    d.invoiceSentAt = inv < end ? inv : 0;
    d.paidAt = paid < end ? paid : 0;
    d.lostAt = lost < end ? lost : 0;
    deals.push(d);
  }
  const drafts = [];
  for (const d0 of (scope.drafts || [])) {
    if (!d0) continue;
    const created = Number(d0.createdAt) || 0;
    if (created >= end) continue;
    const status = clean(d0.status || 'pending', 30).toLowerCase();
    const sentAt = Number(d0.sentAt) || 0;
    const d = { ...d0, status };
    if (status === 'sent') {
      if (sentAt > 0 && sentAt >= end) d.status = 'pending';
      else continue;
    }
    drafts.push(d);
  }
  return { ...scope, events, leads, deals, drafts, asOfMs: endMs };
}

function didLines(evs) {
  const lines = [];
  const count = (k) => Weekly.countKind(evs, k);
  const leads = count('lead_found');
  if (leads > 0) lines.push(`found ${leads} ${plural(leads, 'shop', 'shops')} with ${plural(leads, 'a weak website', 'weak websites')} in your area`);
  const sent = Weekly.countKind(evs, Weekly.SEND_KINDS);
  if (sent > 0) lines.push(`sent ${sent} approved ${plural(sent, 'email', 'emails')}`);
  const calls = count('call_made');
  const visits = count('visit_made');
  if (calls > 0 && visits > 0) lines.push(`logged ${calls} ${plural(calls, 'call', 'calls')} and ${visits} ${plural(visits, 'visit', 'visits')}`);
  else if (calls > 0) lines.push(`logged ${calls} ${plural(calls, 'call', 'calls')}`);
  else if (visits > 0) lines.push(`logged ${visits} ${plural(visits, 'visit', 'visits')}`);
  const demos = count('demo_built');
  if (demos > 0) lines.push(`built ${demos} demo ${plural(demos, 'site', 'sites')}`);
  const checked = count('site_checked');
  if (checked > 0) lines.push(`checked ${checked} ${plural(checked, 'website', 'websites')}`);
  const demosSent = count('demo_sent');
  if (demosSent > 0) lines.push(`shared ${demosSent} demo ${plural(demosSent, 'site', 'sites')}`);
  const drafts = count('draft_written');
  if (drafts > 0) lines.push(`wrote ${drafts} outreach ${plural(drafts, 'draft', 'drafts')}`);
  const meetings = count('meeting_booked');
  if (meetings > 0) lines.push(`booked ${meetings} ${plural(meetings, 'meeting', 'meetings')}`);
  return lines;
}

function rateSentence(rate, label) {
  if (rate.pct == null) return rate.sub;
  return `${label} ${rate.value} (${rate.counts}).`;
}

function resultRows(cur, rates) {
  const r = (key) => rates.find((x) => x.key === key) || { value: '—', pct: null, counts: '', sub: Weekly.NOT_ENOUGH };
  const reply = r('reply_rate');
  const interested = r('interested_rate');
  const close = r('close_rate');
  return [
    {
      key: 'replies', title: 'Replies', value: String(cur.replies), counts: reply.counts || reply.sub,
      sentence: `${cur.replies} ${plural(cur.replies, 'reply', 'replies')}. ${rateSentence(reply, 'Reply rate')}`,
    },
    {
      key: 'interested', title: 'Interested replies', value: String(cur.interestedReplies), counts: interested.counts || interested.sub,
      sentence: `${cur.interestedReplies} interested ${plural(cur.interestedReplies, 'reply', 'replies')}. ${rateSentence(interested, 'Interested rate of replies')}`,
    },
    {
      key: 'deals', title: 'Deals closed', value: String(cur.dealsClosed), counts: close.counts || close.sub,
      sentence: `${cur.dealsClosed} closed ${plural(cur.dealsClosed, 'deal', 'deals')}${cur.dealsClosed > 0 ? ' for ' + Weekly.money(cur.dealsValueCents) : ''}. ${rateSentence(close, 'Close rate')}`,
    },
    {
      key: 'invoiced', title: 'Dollars invoiced', value: Weekly.money(cur.invoicedCents), counts: String(cur.invoicesSent),
      sentence: cur.invoicesSent > 0 ? `${Weekly.money(cur.invoicedCents)} invoiced across ${cur.invoicesSent} ${plural(cur.invoicesSent, 'invoice', 'invoices')}.` : 'No invoices were sent this month.',
    },
    {
      key: 'paid', title: 'Dollars paid', value: Weekly.money(cur.paidCents), counts: String(cur.paymentsReceived),
      sentence: cur.paymentsReceived > 0 ? `${Weekly.money(cur.paidCents)} paid across ${cur.paymentsReceived} ${plural(cur.paymentsReceived, 'payment', 'payments')}.` : 'No payments were received this month.',
    },
  ];
}

function missingFor(cur, rates, evs, w, scope) {
  const missing = [];
  const add = (label, reason) => { if (!missing.some((m) => m.label === label)) missing.push({ label, reason }); };
  if (cur.dealsClosed === 0) add('average deal value', 'no closed deals this month');
  for (const r of rates) if (r.pct == null && r.reason) add(r.title.toLowerCase(), r.reason);
  const dealNames = [];
  for (const e of evs) {
    if (!e) continue;
    if (e.kind === 'deal_won') {
      const hasAmount = e.amountCents != null && Number.isFinite(Number(e.amountCents));
      const ref = String(e.ref || '');
      const m = /^deal:(.+):won$/.exec(ref);
      const deal = (m && Deals.findDeal(scope, m[1])) || Deals.findDeal(scope, e.name);
      if (!hasAmount && !(deal && Number.isFinite(Number(deal.priceCents)))) dealNames.push(clean(e.name, 140) || 'a deal');
    }
  }
  if (dealNames.length) add('deals closed value', 'no amount recorded for ' + [...new Set(dealNames)].join(', '));
  for (const kind of ['invoice_sent', 'invoice_paid']) {
    const bad = evs.some((e) => e && e.kind === kind && (e.amountCents == null || !Number.isFinite(Number(e.amountCents))));
    if (bad) add(kind === 'invoice_sent' ? 'dollars invoiced' : 'dollars paid', 'an amount is missing on a real row');
  }
  return missing;
}

function monthStrip(scope, selectedStart) {
  const rows = [];
  for (let i = 0; i < STRIP_MONTHS; i += 1) {
    const start = Weekly.addMonthsLocal(Weekly.startOfMonthLocal(selectedStart), -i);
    const end = Weekly.addMonthsLocal(start, 1);
    const evs = (scope.events || []).filter((e) => e && Number(e.at) >= start && Number(e.at) < end);
    const t = Weekly.totals(scope, evs);
    rows.push({
      key: Weekly.monthKey(start),
      label: Weekly.monthShortLabel(start),
      isCurrent: i === 0,
      leads: t.leadsFound,
      replies: t.replies,
      dealsClosed: t.dealsClosed,
      invoicedCents: t.invoicedCents,
      paidCents: t.paidCents,
    });
  }
  return rows;
}

function endingFor(asOf, endMs) {
  const leadRows = (asOf.leads || []).map((l) => Pipeline.rowFor(asOf, l, endMs));
  const pipeline = Pipeline.STAGES.map((s) => {
    const hits = leadRows.filter((r) => r.stage && r.stage.key === s.key);
    return { key: s.key, label: s.label, count: hits.length, valueCents: hits.reduce((sum, r) => sum + Math.max(0, Number(r.dollarsCents) || 0), 0) };
  });
  const openDeals = (asOf.deals || []).filter((d) => d && d.status !== Deals.STATUS_PAID && d.status !== Deals.STATUS_LOST)
    .map((d) => ({ id: clean(d.id, 80), name: clean(d.lead, 140), sold: clean(d.sold, 100), status: d.status, statusLabel: Deals.statusLabel(d.status), valueCents: Math.max(0, Math.round(Number(d.priceCents) || 0)) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  for (const d of openDeals) d.value = Weekly.money(d.valueCents);
  const unpaid = Deals.unpaidList(asOf, endMs).map((u) => {
    const amountCents = Math.max(0, Math.round(Number(u.deal.priceCents) || 0));
    const since = Deals.unpaidSince(u.deal);
    const ageDays = Math.floor(Math.max(0, endMs - since) / DAY_MS);
    return { name: clean(u.deal.lead, 140), amountCents, amount: Weekly.money(amountCents), ageDays, detail: `${Weekly.money(amountCents)} · ${Deals.unpaidAgeLine(u.deal, endMs)}` };
  });
  return {
    pipeline,
    pipelineRows: pipeline.filter((p) => p.count > 0),
    pipelineEmptyLine: NO_PIPELINE,
    openDeals,
    openDealsEmptyLine: NO_OPEN_DEALS,
    unpaidInvoices: unpaid,
    unpaidEmptyLine: NO_UNPAID,
  };
}

function copyLines(r) {
  const lines = [];
  lines.push('Local Reach Workshop client report');
  lines.push(`${r.clientLabel} · ${r.month.label}`);
  lines.push(r.cover.sentence);
  lines.push('');
  lines.push('The month at a glance');
  lines.push('Money');
  for (const c of r.money) lines.push(`${c.title}: ${c.value}${c.sub ? ' — ' + c.sub : ''}`);
  lines.push('Work');
  for (const c of r.work) lines.push(`${c.title}: ${c.value} (${c.change} from last month)`);
  lines.push('');
  lines.push('What we did for you');
  if (!r.did.length) lines.push(NOTHING_DID);
  else for (const x of r.did) lines.push(`- ${x}`);
  lines.push('');
  lines.push('Results');
  for (const x of r.results) lines.push(`- ${x.title}: ${x.sentence}`);
  lines.push('');
  lines.push('Where the month ended');
  lines.push('Pipeline at month end');
  if (!r.ending.pipelineRows.length) lines.push(NO_PIPELINE);
  else for (const p of r.ending.pipelineRows) lines.push(`- ${p.label}: ${p.count} ${plural(p.count, 'lead', 'leads')} · ${Weekly.money(p.valueCents)}`);
  lines.push('Open deals');
  if (!r.ending.openDeals.length) lines.push(NO_OPEN_DEALS);
  else for (const d of r.ending.openDeals) lines.push(`- ${d.name}: ${d.value} · ${d.statusLabel}`);
  lines.push('Unpaid invoices');
  if (!r.ending.unpaidInvoices.length) lines.push(NO_UNPAID);
  else for (const u of r.ending.unpaidInvoices) lines.push(`- ${u.name}: ${u.detail}`);
  if (r.notDone.length) {
    lines.push('');
    lines.push('What we did not get to');
    for (const n of r.notDone) lines.push(`- ${n.name}: ${n.detail}`);
  }
  lines.push('');
  lines.push('Month by month');
  for (const row of r.strip) {
    lines.push(`${row.label}: ${row.leads} ${plural(row.leads, 'lead', 'leads')}, ${row.replies} ${plural(row.replies, 'reply', 'replies')}, ${row.dealsClosed} ${plural(row.dealsClosed, 'deal closed', 'deals closed')}, ${Weekly.money(row.invoicedCents)} invoiced, ${Weekly.money(row.paidCents)} paid`);
  }
  lines.push('');
  lines.push(r.footer);
  return lines;
}

function mdCell(v) { return clean(v, 300).replace(/\|/g, '\\|'); }

function markdownFor(r) {
  const lines = [];
  lines.push(`# Local Reach Workshop client report — ${mdCell(r.clientLabel)}`, '');
  lines.push(`**${mdCell(r.clientLabel)} · ${mdCell(r.month.label)}**`, '');
  lines.push(r.cover.sentence, '');
  lines.push('## The month at a glance', '', '### Money', '');
  for (const c of r.money) lines.push(`- **${mdCell(c.title)}:** ${c.value}${c.sub ? ' — ' + mdCell(c.sub) : ''}`);
  lines.push('', '### Work', '');
  for (const c of r.work) lines.push(`- **${mdCell(c.title)}:** ${c.value} (${c.change} from last month)`);
  lines.push('', '## What we did for you', '');
  if (!r.did.length) lines.push(NOTHING_DID);
  else for (const x of r.did) lines.push(`- ${x}`);
  lines.push('', '## Results', '');
  for (const x of r.results) lines.push(`- **${mdCell(x.title)}:** ${x.sentence}`);
  lines.push('', '## Where the month ended', '', '### Pipeline at month end', '');
  if (!r.ending.pipelineRows.length) lines.push(NO_PIPELINE);
  else for (const p of r.ending.pipelineRows) lines.push(`- **${mdCell(p.label)}:** ${p.count} ${plural(p.count, 'lead', 'leads')} · ${Weekly.money(p.valueCents)}`);
  lines.push('', '### Open deals', '');
  if (!r.ending.openDeals.length) lines.push(NO_OPEN_DEALS);
  else for (const d of r.ending.openDeals) lines.push(`- **${mdCell(d.name)}:** ${d.value} · ${mdCell(d.statusLabel)}`);
  lines.push('', '### Unpaid invoices', '');
  if (!r.ending.unpaidInvoices.length) lines.push(NO_UNPAID);
  else for (const u of r.ending.unpaidInvoices) lines.push(`- **${mdCell(u.name)}:** ${mdCell(u.detail)}`);
  if (r.notDone.length) {
    lines.push('', '## What we did not get to', '');
    for (const n of r.notDone) lines.push(`- **${mdCell(n.name)}:** ${mdCell(n.detail)}`);
  }
  lines.push('', '## Month by month', '');
  lines.push('| Month | Leads | Replies | Deals closed | Invoiced | Paid |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const row of r.strip) lines.push(`| ${mdCell(row.label)} | ${row.leads} | ${row.replies} | ${row.dealsClosed} | ${Weekly.money(row.invoicedCents)} | ${Weekly.money(row.paidCents)} |`);
  lines.push('', r.footer, '');
  return lines.join('\n');
}

/** Builds one monthly client report for a real client and a local calendar month. */
function monthlyReview(ws, now = Date.now(), offsetMonths = 0, clientRaw = '') {
  const w = Lrw.normalize(ws);
  Deals.ensureDeals(w);
  const nowMs = Number(now) || Date.now();
  const offset = Math.trunc(Number(offsetMonths) || 0);
  const start = Weekly.monthStartForOffset(nowMs, offset);
  const end = Weekly.addMonthsLocal(start, 1);
  const endMs = end - 1;
  const allClients = clientNames(w);
  const wanted = clean(clientRaw, 140);
  const matched = wanted ? allClients.find((n) => n.toLowerCase() === wanted.toLowerCase()) : '';
  const client = wanted ? (matched || wanted) : (allClients[0] || '');
  const clientLabel = client || 'No client';
  const hasClientRows = !!client && allClients.some((n) => n.toLowerCase() === client.toLowerCase());
  const scope = scopedWorkspace(w, client);
  const allEvents = scope.events || [];
  const events = allEvents.filter((e) => e && Number(e.at) >= start && Number(e.at) < end);
  const prevStart = Weekly.addMonthsLocal(start, -1);
  const prevEvents = allEvents.filter((e) => e && Number(e.at) >= prevStart && Number(e.at) < start);
  const cur = Weekly.totals(scope, events);
  const prev = Weekly.totals(scope, prevEvents);
  const asOf = asOfEnd(scope, end);
  const unpaidRows = Deals.unpaidList(asOf, endMs);
  const unpaidCents = unpaidRows.reduce((sum, u) => sum + Weekly.num(u.deal.priceCents), 0);
  const money = Weekly.moneyRowsFor(cur, unpaidCents, unpaidRows, 'month');
  const work = Weekly.workRowsFor(cur, prev).map((c) => ({ ...c, changeFrom: 'last month' }));
  const rates = Weekly.rateRowsFor(cur);
  const results = resultRows(cur, rates);
  const empty = !cur.hasActivity;
  const monthName = Weekly.FULL_MONTHS[new Date(start).getMonth()].toLowerCase();
  const coverSentence = empty ? NO_ACTIVITY
    : `in ${monthName} you got ${cur.leadsFound} ${plural(cur.leadsFound, 'new lead', 'new leads')}, ${cur.replies} ${plural(cur.replies, 'reply', 'replies')} and ${cur.dealsClosed} ${plural(cur.dealsClosed, 'closed deal', 'closed deals')} for ${Weekly.money(cur.paidCents)} paid.`;
  const ending = endingFor(asOf, endMs);
  const allNeeds = Weekly.needsWork(asOf, endMs);
  const notDone = allNeeds.filter((n) => n.kind === 'followup' || n.kind === 'draft')
    .map((n) => ({ kind: n.kind, name: n.name, detail: n.detail, button: n.button, target: n.target }));
  const strip = monthStrip(scope, start);
  const missing = missingFor(cur, rates, events, w, scope);
  const footerComplete = missing.length === 0;
  const footer = footerComplete
    ? `Everything above comes from our own workspace records for ${Weekly.monthLabel(start)}. No numbers are estimated.`
    : `Figures missing from this report: ${missing.map((m) => `${m.label} (${m.reason})`).join('; ')}.`;
  const result = {
    generatedAt: nowMs,
    offsetMonths: offset,
    isCurrentMonth: offset === 0,
    client,
    clientLabel,
    hasClientRows,
    clients: allClients,
    month: {
      start, end, offsetMonths: offset, isCurrentMonth: offset === 0,
      key: Weekly.monthKey(start), label: Weekly.monthLabel(start), shortLabel: Weekly.monthShortLabel(start),
    },
    cover: { client: clientLabel, month: Weekly.monthLabel(start), sentence: coverSentence },
    coverLine: `${clientLabel} · ${Weekly.monthLabel(start)} — ${coverSentence}`,
    empty,
    emptyLine: empty ? NO_ACTIVITY : '',
    totals: cur,
    previousTotals: prev,
    money,
    work,
    rates,
    did: didLines(events),
    didEmptyLine: didLines(events).length ? '' : NOTHING_DID,
    results,
    ending,
    notDone,
    showNotDone: notDone.length > 0,
    strip,
    missing,
    footerComplete,
    footer,
    fileName: reportFileName(clientLabel, Weekly.monthKey(start)),
  };
  result.copyText = copyLines(result).join('\n');
  result.markdown = markdownFor(result);
  return result;
}

module.exports = {
  DAY_MS, STRIP_MONTHS, NO_ACTIVITY, NOTHING_DID, NO_PIPELINE, NO_OPEN_DEALS, NO_UNPAID,
  clientNames, safeClientSlug, reportFileName, scopedWorkspace, asOfEnd, didLines, endingFor, monthStrip,
  copyLines, markdownFor, monthlyReview, localTime,
};
