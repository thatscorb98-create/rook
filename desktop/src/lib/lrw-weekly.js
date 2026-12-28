'use strict';
// Piece 56: Local Reach Workshop weekly money review.
// Every number comes from the real LRW event log and deal/invoice rows. Same rules and words as LrwWeekly.kt.

const Lrw = require('./lrw');
const Deals = require('./lrw-deals');
const Outreach = require('./lrw-outreach');
const Pipeline = require('./lrw-pipeline');

const DAY_MS = 24 * 60 * 60 * 1000;
const TABLE_WEEKS = 8;
const UNPAID_DAYS = 14;
const NO_CONTACT_DAYS = 7;
const NO_ACTIVITY = 'No activity recorded this week.';
const NOTHING_NEEDED = 'Nothing needs you this week.';
const NOT_ENOUGH = 'Not enough data yet';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SEND_KINDS = ['message_sent', 'email_sent', 'follow_up_sent'];
const CONTACT_KINDS = ['email_sent', 'message_sent', 'follow_up_sent', 'call_made', 'visit_made', 'meeting_booked', 'reply_received'];

function clean(v, max = 300) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
function num(v) { return Math.max(0, Math.round(Number(v) || 0)); }
function money(cents) { return '$' + (num(cents) / 100).toFixed(2); }
function pad2(n) { return String(n).padStart(2, '0'); }
function plural(n, one, many) { return n === 1 ? one : many; }

function startOfWeekLocal(ts) {
  const d = new Date(Number(ts) || Date.now());
  d.setHours(0, 0, 0, 0);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function addDaysLocal(ts, days) {
  const d = new Date(Number(ts) || 0);
  d.setDate(d.getDate() + Number(days || 0));
  return d.getTime();
}
function weekStartForOffset(now, offsetWeeks = 0) {
  const start = startOfWeekLocal(now);
  return addDaysLocal(start, (Number(offsetWeeks) || 0) * 7);
}
function localDateKey(ts) {
  const d = new Date(Number(ts) || 0);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function weekLabel(start) {
  const s = new Date(start);
  const e = new Date(addDaysLocal(start, 6));
  if (s.getFullYear() !== e.getFullYear()) {
    return `${MONTHS[s.getMonth()]} ${s.getDate()}, ${s.getFullYear()} – ${MONTHS[e.getMonth()]} ${e.getDate()}, ${e.getFullYear()}`;
  }
  if (s.getMonth() !== e.getMonth()) {
    return `${MONTHS[s.getMonth()]} ${s.getDate()} – ${MONTHS[e.getMonth()]} ${e.getDate()}, ${s.getFullYear()}`;
  }
  return `${MONTHS[s.getMonth()]} ${s.getDate()} – ${e.getDate()}, ${s.getFullYear()}`;
}
function startOfMonthLocal(ts) {
  const d = new Date(Number(ts) || Date.now());
  d.setHours(0, 0, 0, 0);
  d.setDate(1);
  return d.getTime();
}
function addMonthsLocal(ts, months) {
  const d = new Date(Number(ts) || 0);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + Number(months || 0));
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d.getTime();
}
function monthStartForOffset(now, offsetMonths = 0) {
  return addMonthsLocal(startOfMonthLocal(now), Number(offsetMonths) || 0);
}
function monthKey(ts) {
  const d = new Date(Number(ts) || 0);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
function monthLabel(ts) {
  const d = new Date(Number(ts) || 0);
  return `${FULL_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
function monthShortLabel(ts) {
  const d = new Date(Number(ts) || 0);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
function slug(s) {
  const t = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return t || 'lead';
}
function countKind(evs, kinds) {
  const list = Array.isArray(kinds) ? kinds : [kinds];
  return evs.filter((e) => e && list.includes(e.kind)).length;
}
function sumAmount(evs, kind) {
  return evs.reduce((sum, e) => (e && e.kind === kind ? sum + num(e.amountCents) : sum), 0);
}
function dealValueForEvent(ws, e) {
  if (e && e.amountCents != null && Number.isFinite(Number(e.amountCents))) return num(e.amountCents);
  const ref = e && e.ref ? String(e.ref) : '';
  const m = /^deal:(.+):won$/.exec(ref);
  let deal = m ? Deals.findDeal(ws, m[1]) : null;
  if (!deal && e && e.name) deal = Deals.findDeal(ws, e.name);
  return deal ? num(deal.priceCents) : 0;
}
function totals(ws, evs) {
  const leadsFound = countKind(evs, 'lead_found');
  const sent = countKind(evs, SEND_KINDS);
  const replies = countKind(evs, 'reply_received');
  const interestedReplies = evs.filter((e) => e && e.kind === 'reply_received' && e.sorter === 'interested').length;
  const callsVisits = countKind(evs, ['call_made', 'visit_made']);
  const dealEvents = evs.filter((e) => e && e.kind === 'deal_won');
  const dealsClosed = dealEvents.length;
  const dealsValueCents = dealEvents.reduce((sum, e) => sum + dealValueForEvent(ws, e), 0);
  const invoiceEvents = evs.filter((e) => e && e.kind === 'invoice_sent');
  const paidEvents = evs.filter((e) => e && e.kind === 'invoice_paid');
  const invoicesSent = invoiceEvents.length;
  const paymentsReceived = paidEvents.length;
  const invoicedCents = sumAmount(evs, 'invoice_sent');
  const paidCents = sumAmount(evs, 'invoice_paid');
  return {
    hasActivity: evs.length > 0,
    eventCount: evs.length,
    leadsFound, sent, replies, interestedReplies, callsVisits, dealsClosed, dealsValueCents,
    invoicesSent, paymentsReceived, invoicedCents, paidCents,
  };
}
function changeText(cur, prev) {
  const diff = num(cur) - num(prev);
  if (diff > 0) return '+' + diff;
  if (diff < 0) return String(diff);
  return 'same';
}
function rateCard(key, title, numerator, denominator, unit, missing) {
  if (denominator <= 0) {
    return { key, title, value: '—', pct: null, counts: '', sub: `${NOT_ENOUGH} — ${missing}.`, reason: missing };
  }
  const pct = Math.round((numerator * 100) / denominator);
  const unitText = denominator === 1 ? unit.one : unit.many;
  const counts = `${numerator} of ${denominator} ${unitText}`;
  return { key, title, value: pct + '%', pct, counts, sub: counts, reason: '' };
}
function moneyRowsFor(cur, unpaidCents, unpaidRows, period = 'week') {
  const word = period === 'month' ? 'month' : 'week';
  return [
    { key: 'invoiced', title: `Invoiced this ${word}`, value: money(cur.invoicedCents), sub: cur.invoicesSent ? `${cur.invoicesSent} ${plural(cur.invoicesSent, 'invoice', 'invoices')} sent` : 'No invoices sent' },
    { key: 'paid', title: `Paid this ${word}`, value: money(cur.paidCents), sub: cur.paymentsReceived ? `${cur.paymentsReceived} ${plural(cur.paymentsReceived, 'payment', 'payments')} received` : 'No payments received' },
    { key: 'unpaid', title: 'Still unpaid', value: money(unpaidCents), sub: `All open invoices · ${unpaidRows.length} open` },
    { key: 'deals', title: `Deals closed this ${word}`, value: money(cur.dealsValueCents), sub: cur.dealsClosed ? `${cur.dealsClosed} ${plural(cur.dealsClosed, 'deal', 'deals')} closed` : 'No deals closed' },
    { key: 'average', title: 'Average deal value', value: cur.dealsClosed > 0 ? money(Math.round(cur.dealsValueCents / cur.dealsClosed)) : NOT_ENOUGH, sub: cur.dealsClosed > 0 ? `From ${cur.dealsClosed} closed ${plural(cur.dealsClosed, 'deal', 'deals')}` : `No closed deals this ${word}.` },
  ];
}
function workRowsFor(cur, prev) {
  return [
    { key: 'leads', title: 'Leads found', value: String(cur.leadsFound), change: changeText(cur.leadsFound, prev.leadsFound) },
    { key: 'sent', title: 'Emails or drafts sent', value: String(cur.sent), change: changeText(cur.sent, prev.sent) },
    { key: 'replies', title: 'Replies', value: String(cur.replies), change: changeText(cur.replies, prev.replies) },
    { key: 'interested', title: 'Interested replies', value: String(cur.interestedReplies), change: changeText(cur.interestedReplies, prev.interestedReplies) },
    { key: 'calls_visits', title: 'Calls and visits logged', value: String(cur.callsVisits), change: changeText(cur.callsVisits, prev.callsVisits) },
  ];
}
function rateRowsFor(cur) {
  return [
    rateCard('reply_rate', 'Reply rate', cur.replies, cur.sent, { one: 'sent', many: 'sent' }, 'no emails or drafts sent yet'),
    rateCard('interested_rate', 'Interested rate of replies', cur.interestedReplies, cur.replies, { one: 'reply', many: 'replies' }, 'no replies yet'),
    rateCard('close_rate', 'Close rate', cur.dealsClosed, cur.replies, { one: 'reply', many: 'replies' }, 'no replies yet'),
    rateCard('lead_conversion', 'Lead to closed deal', cur.dealsClosed, cur.leadsFound, { one: 'lead', many: 'leads' }, 'no leads yet'),
  ];
}
function summarySentence(cur) {
  if (!cur.hasActivity) return NO_ACTIVITY;
  return `${cur.leadsFound} ${plural(cur.leadsFound, 'new lead', 'new leads')}, ${cur.replies} ${plural(cur.replies, 'reply', 'replies')}, ${cur.dealsClosed} ${plural(cur.dealsClosed, 'deal closed', 'deals closed')}, ${money(cur.invoicedCents)} invoiced, ${money(cur.paidCents)} paid.`;
}
function ageWords(ms) {
  const days = Math.floor(Math.max(0, Number(ms) || 0) / DAY_MS);
  if (days < 1) return 'less than a day';
  return `${days} ${plural(days, 'day', 'days')}`;
}

function needsWork(ws, now) {
  const items = [];
  const leads = Array.isArray(ws.leads) ? ws.leads : [];
  const deals = Array.isArray(ws.deals) ? ws.deals : [];
  const events = Array.isArray(ws.events) ? ws.events : [];
  const drafts = Array.isArray(ws.drafts) ? ws.drafts : [];

  // 1. Unpaid invoices past 14 days.
  for (const u of Deals.unpaidList(ws, now)) {
    if (u.ageDays > UNPAID_DAYS) {
      items.push({
        kind: 'unpaid',
        name: clean(u.deal.lead, 140),
        detail: `${money(u.deal.priceCents)} · ${Deals.unpaidAgeLine(u.deal, now)}`,
        button: 'Open invoice',
        target: 'unpaid:' + slug(u.deal.lead),
      });
    }
  }

  // 2. Open deals with no contact in 7 days.
  for (const d of deals) {
    if (!d || d.status === Deals.STATUS_PAID || d.status === Deals.STATUS_LOST) continue;
    const lead = Deals.findLead(ws, d.leadId || d.lead);
    let last = 0;
    if (lead) {
      last = Number(Pipeline.rowFor(ws, lead, now).lastContactAt) || 0;
    } else {
      const name = clean(d.lead, 160).toLowerCase();
      for (const e of events) {
        if (e && clean(e.name, 160).toLowerCase() === name && CONTACT_KINDS.includes(e.kind)) last = Math.max(last, Number(e.at) || 0);
      }
      last = Math.max(last, Number(d.wonAt) || 0, Number(d.invoiceSentAt) || 0);
    }
    if (last > 0 && now - last >= NO_CONTACT_DAYS * DAY_MS) {
      const days = Math.floor((now - last) / DAY_MS);
      items.push({
        kind: 'no_contact',
        name: clean(d.lead, 140),
        detail: `${money(d.priceCents)} · No contact for ${days} ${plural(days, 'day', 'days')}`,
        button: 'Open deal',
        target: 'deal:' + slug(d.lead),
      });
    }
  }

  // 3. Leads with a follow-up step due and not sent.
  for (const lead of leads) {
    if (!lead || !Outreach.isDue(lead, now)) continue;
    const due = Number(lead.nextFollowUpAt) || 0;
    const evs = Pipeline.leadEvents(ws, lead);
    if (evs.some((e) => e && e.kind === 'follow_up_sent' && Number(e.at) >= due)) continue;
    const days = Math.floor(Math.max(0, now - due) / DAY_MS);
    const detail = days < 1 ? 'Follow-up due today' : `Follow-up due for ${days} ${plural(days, 'day', 'days')}`;
    items.push({
      kind: 'followup',
      name: clean(lead.name, 140),
      detail,
      button: 'Open lead',
      target: 'lead:' + Deals.leadKey(lead),
    });
  }

  // 4. Approved drafts not sent.
  for (const d of drafts) {
    if (!d) continue;
    const status = clean(d.status || 'pending', 30).toLowerCase();
    if (status === 'sent' || !['pending', 'approved', 'ready_to_contact', 'blocked'].includes(status)) continue;
    const created = Number(d.createdAt) || 0;
    const age = created > 0 ? `Waiting ${ageWords(now - created)}` : '';
    const detail = ['Draft not sent', age, d.subject ? clean(d.subject, 80) : ''].filter(Boolean).join(' · ');
    items.push({
      kind: 'draft',
      name: clean(d.lead || d.to || 'Draft', 140),
      detail,
      button: 'Open draft',
      target: 'draft:' + clean(d.id, 80),
    });
  }

  return items;
}

function copyLines(r) {
  const lines = [];
  lines.push('Local Reach Workshop weekly review');
  lines.push(r.week.label);
  lines.push(r.summary);
  lines.push('');
  lines.push('Money');
  for (const c of r.money) lines.push(`${c.title}: ${c.value}${c.sub ? ' — ' + c.sub : ''}`);
  lines.push('');
  lines.push('Work');
  for (const c of r.work) lines.push(`${c.title}: ${c.value} (${c.change} from last week)`);
  lines.push('');
  lines.push('Rates');
  for (const c of r.rates) lines.push(`${c.title}: ${c.value} — ${c.sub}`);
  lines.push('');
  lines.push('Week by week');
  for (const row of r.table) {
    lines.push(`${row.label}: ${row.leads} ${plural(row.leads, 'lead', 'leads')}, ${row.sent} sent, ${row.replies} ${plural(row.replies, 'reply', 'replies')}, ${row.dealsClosed} ${plural(row.dealsClosed, 'deal closed', 'deals closed')}, ${money(row.invoicedCents)} invoiced, ${money(row.paidCents)} paid`);
  }
  lines.push('');
  lines.push('What needs you this week');
  if (!r.needs.length) lines.push(NOTHING_NEEDED);
  else for (const n of r.needs) lines.push(`- ${n.name}: ${n.detail}`);
  return lines;
}
function mdCell(v) { return clean(v, 300).replace(/\|/g, '\\|'); }
function markdownFor(r) {
  const lines = [];
  lines.push('# Local Reach Workshop weekly review', '');
  lines.push(`**${r.week.label}**`, '');
  lines.push(r.summary, '');
  lines.push('## Money', '');
  for (const c of r.money) lines.push(`- **${c.title}:** ${c.value}${c.sub ? ' — ' + c.sub : ''}`);
  lines.push('', '## Work', '');
  for (const c of r.work) lines.push(`- **${c.title}:** ${c.value} (${c.change} from last week)`);
  lines.push('', '## Rates', '');
  for (const c of r.rates) lines.push(`- **${c.title}:** ${c.value} — ${c.sub}`);
  lines.push('', '## Week by week', '');
  lines.push('| Week | Leads | Sent | Replies | Deals closed | Invoiced | Paid |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const row of r.table) {
    lines.push(`| ${mdCell(row.label)} | ${row.leads} | ${row.sent} | ${row.replies} | ${row.dealsClosed} | ${money(row.invoicedCents)} | ${money(row.paidCents)} |`);
  }
  lines.push('', '## What needs you this week', '');
  if (!r.needs.length) lines.push(NOTHING_NEEDED);
  else for (const n of r.needs) lines.push(`- **${mdCell(n.name)}:** ${mdCell(n.detail)}`);
  lines.push('');
  return lines.join('\n');
}

/** Computes the weekly review for one local Monday-to-Sunday week. */
function weeklyReview(ws, now = Date.now(), offsetWeeks = 0) {
  const w = Lrw.normalize(ws);
  const nowMs = Number(now) || Date.now();
  const offset = Math.trunc(Number(offsetWeeks) || 0);
  const start = weekStartForOffset(nowMs, offset);
  const end = addDaysLocal(start, 7);
  const allEvents = w.events || [];
  const events = allEvents.filter((e) => e && e.at >= start && e.at < end);
  const prevStart = addDaysLocal(start, -7);
  const prevEvents = allEvents.filter((e) => e && e.at >= prevStart && e.at < start);
  const cur = totals(w, events);
  const prev = totals(w, prevEvents);
  const unpaidRows = Deals.unpaidList(w, nowMs);
  const unpaidCents = unpaidRows.reduce((sum, u) => sum + num(u.deal.priceCents), 0);

  const summary = summarySentence(cur);
  const moneyRows = moneyRowsFor(cur, unpaidCents, unpaidRows, 'week');
  const workRows = workRowsFor(cur, prev);
  const rates = rateRowsFor(cur);
  const currentWeekStart = startOfWeekLocal(nowMs);
  const table = [];
  for (let i = 0; i < TABLE_WEEKS; i += 1) {
    const rowStart = addDaysLocal(currentWeekStart, -i * 7);
    const rowEnd = addDaysLocal(rowStart, 7);
    const rowEvents = allEvents.filter((e) => e && e.at >= rowStart && e.at < rowEnd);
    const t = totals(w, rowEvents);
    table.push({
      weekStart: rowStart,
      key: localDateKey(rowStart),
      label: weekLabel(rowStart),
      isCurrent: i === 0,
      leads: t.leadsFound,
      sent: t.sent,
      replies: t.replies,
      dealsClosed: t.dealsClosed,
      invoicedCents: t.invoicedCents,
      paidCents: t.paidCents,
    });
  }
  const needs = needsWork(w, nowMs);
  const result = {
    generatedAt: nowMs,
    offsetWeeks: offset,
    isCurrentWeek: offset === 0,
    week: {
      start,
      end,
      offsetWeeks: offset,
      isCurrentWeek: offset === 0,
      label: weekLabel(start),
      key: localDateKey(start),
    },
    empty: !cur.hasActivity,
    emptyLine: cur.hasActivity ? '' : NO_ACTIVITY,
    summary,
    totals: cur,
    previousTotals: prev,
    money: moneyRows,
    work: workRows,
    rates,
    table,
    needs,
    needsEmptyLine: needs.length ? '' : NOTHING_NEEDED,
  };
  result.copyText = copyLines(result).join('\n');
  result.markdown = markdownFor(result);
  result.fileName = `lrw-week-${result.week.key}.md`;
  return result;
}

module.exports = {
  DAY_MS, TABLE_WEEKS, UNPAID_DAYS, NO_CONTACT_DAYS, NO_ACTIVITY, NOTHING_NEEDED, NOT_ENOUGH,
  MONTHS, FULL_MONTHS, SEND_KINDS, CONTACT_KINDS,
  clean, num, money, plural, slug, countKind, sumAmount, dealValueForEvent, ageWords,
  startOfWeekLocal, addDaysLocal, weekStartForOffset, weekLabel, localDateKey,
  startOfMonthLocal, addMonthsLocal, monthStartForOffset, monthKey, monthLabel, monthShortLabel,
  totals, changeText, rateCard, moneyRowsFor, workRowsFor, rateRowsFor, summarySentence, needsWork,
  weeklyReview, copyLines, markdownFor,
};
