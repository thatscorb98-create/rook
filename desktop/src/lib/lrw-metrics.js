'use strict';
// Piece 50: Local Reach Workshop event-log dashboard.
// Every number comes from workspace.events only. No saved event means no number.
const Lrw = require('./lrw');

const DAY = 24 * 60 * 60 * 1000;
const PERIODS = [
  { key: 'today', label: 'Today', days: 1 },
  { key: '7d', label: '7 days', days: 7 },
  { key: '30d', label: '30 days', days: 30 },
  { key: '90d', label: '90 days', days: 90 },
];
const EMPTY_LINE = 'No LRW activity yet. Run something and it will show here.';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function periodInfo(key) {
  return PERIODS.find((p) => p.key === key) || PERIODS[1];
}

function utcDayStart(ts) {
  const d = new Date(Number(ts) || 0);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function dollars(cents) {
  return '$' + (Math.max(0, Number(cents) || 0) / 100).toFixed(2);
}

function sumAmount(events, kind) {
  let total = 0;
  for (const e of events) {
    if (e.kind === kind) total += Math.max(0, Number(e.amountCents) || 0);
  }
  return total;
}

function count(events, kinds) {
  const list = Array.isArray(kinds) ? kinds : [kinds];
  let n = 0;
  for (const e of events) if (list.includes(e.kind)) n += 1;
  return n;
}

function pct(num, den, reason) {
  if (den <= 0) return { pct: null, reason };
  return { pct: Math.round((num * 100) / den), reason: '' };
}

function dayLabel(ts) {
  const d = new Date(Number(ts) || 0);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function totals(events) {
  const leads = count(events, 'lead_found');
  const demosSent = count(events, 'demo_sent');
  const sent = count(events, ['message_sent', 'email_sent', 'follow_up_sent']);
  const replies = count(events, 'reply_received');
  const interested = events.filter((e) => e.kind === 'reply_received' && e.sorter === 'interested').length;
  const calls = count(events, 'call_made');
  const visits = count(events, 'visit_made');
  const dealsWon = count(events, 'deal_won');
  const dealsLost = count(events, 'deal_lost');
  const dollarsInvoicedCents = sumAmount(events, 'invoice_sent');
  const dollarsPaidCents = sumAmount(events, 'invoice_paid');
  return {
    top: {
      leadsFound: leads,
      demosSent,
      messagesAndEmailsSent: sent,
      replies,
      interestedReplies: interested,
      calls,
      visits,
      dealsWon,
      dealsLost,
      dollarsInvoicedCents,
      dollarsPaidCents,
    },
    rates: {
      replyRate: pct(replies, sent, 'No messages sent yet.'),
      interestedRate: pct(interested, replies, 'No replies yet.'),
      closeRate: pct(dealsWon, demosSent, 'No demos sent yet.'),
      dollarsPerLeadCents: leads > 0 ? Math.round(dollarsPaidCents / leads) : null,
      dollarsPerLeadReason: leads > 0 ? '' : 'No leads found yet.',
    },
    actionCount: events.length,
  };
}

function changeLine(curr, prev) {
  if (curr === 0 && prev === 0) return 'No LRW actions this period or the period before.';
  if (prev === 0) return `Up from no LRW actions in the period before: ${curr} now.`;
  if (curr === prev) return `Same number of LRW actions as the period before: ${curr}.`;
  if (curr > prev) return `More LRW actions than the period before: ${curr} now, ${prev} before.`;
  return `Fewer LRW actions than the period before: ${curr} now, ${prev} before.`;
}

function buildGraphs(periodEvents, start, days, now) {
  const n = days;
  const labels = [];
  for (let i = 0; i < n; i += 1) labels.push(dayLabel(start + i * DAY));
  const buckets = Array.from({ length: n }, () => Array.from({ length: 10 }, () => 0));
  // Bucket map: 0 leads, 1 demos sent, 2 messages+emails sent, 3 replies, 4 interested replies,
  // 5 deals won, 6 dollars paid cents, 7 runs ok, 8 runs failed, 9 dollars invoiced cents.
  for (const e of periodEvents) {
    let idx = Math.floor((e.at - start) / DAY);
    if (idx < 0) idx = 0;
    if (idx >= n) idx = n - 1;
    if (e.kind === 'lead_found') buckets[idx][0] += 1;
    else if (e.kind === 'demo_sent') buckets[idx][1] += 1;
    else if (e.kind === 'message_sent' || e.kind === 'email_sent' || e.kind === 'follow_up_sent') buckets[idx][2] += 1;
    else if (e.kind === 'reply_received') {
      buckets[idx][3] += 1;
      if (e.sorter === 'interested') buckets[idx][4] += 1;
    }
    else if (e.kind === 'deal_won') buckets[idx][5] += 1;
    else if (e.kind === 'invoice_paid') buckets[idx][6] += Math.max(0, Number(e.amountCents) || 0);
    else if (e.kind === 'run_ok') buckets[idx][7] += 1;
    else if (e.kind === 'run_failed') buckets[idx][8] += 1;
    else if (e.kind === 'invoice_sent') buckets[idx][9] += Math.max(0, Number(e.amountCents) || 0);
  }
  const col = (i) => buckets.map((b) => b[i]);
  const sum = (arr) => arr.reduce((a, b) => a + b, 0);
  return [
    { key: 'leads', title: 'Leads found over time', series: [{ key: 'leads_found', label: 'Leads found', values: col(0), total: sum(col(0)) }] },
    {
      key: 'demos_messages', title: 'Demos and messages sent over time',
      series: [
        { key: 'demo_sent', label: 'Demos sent', values: col(1), total: sum(col(1)) },
        { key: 'messages_sent', label: 'Messages and emails sent', values: col(2), total: sum(col(2)) },
      ],
    },
    {
      key: 'replies', title: 'Replies and interested replies over time',
      series: [
        { key: 'replies', label: 'Replies', values: col(3), total: sum(col(3)) },
        { key: 'interested', label: 'Interested replies', values: col(4), total: sum(col(4)) },
      ],
    },
    {
      key: 'deals_dollars', title: 'Deals and dollars over time',
      series: [
        { key: 'deals_won', label: 'Deals won', values: col(5), total: sum(col(5)), money: false },
        { key: 'dollars_paid', label: 'Dollars paid', values: col(6), total: sum(col(6)), money: true },
      ],
    },
    {
      key: 'runs', title: 'Runs ok against runs failed',
      series: [
        { key: 'run_ok', label: 'Runs ok', values: col(7), total: sum(col(7)) },
        { key: 'run_failed', label: 'Runs failed', values: col(8), total: sum(col(8)) },
      ],
    },
  ].map((g) => ({ ...g, labels, days: n }));
}

/** Computes one dashboard period from the event log only. */
function computeLrwMetrics(ws, periodKey = '7d', now = Date.now()) {
  const w = Lrw.normalize(ws);
  const events = w.events || [];
  const p = periodInfo(periodKey);
  const todayStart = utcDayStart(now);
  const start = todayStart - (p.days - 1) * DAY;
  const prevStart = start - p.days * DAY;
  const current = events.filter((e) => e.at >= start && e.at <= now);
  const previous = events.filter((e) => e.at >= prevStart && e.at < start);
  const cur = totals(current);
  const prev = totals(previous);
  return {
    generatedAt: now,
    period: p.key,
    periodLabel: p.label,
    periods: PERIODS.map((x) => ({ key: x.key, label: x.label })),
    eventsTotal: events.length,
    empty: events.length === 0,
    emptyLine: EMPTY_LINE,
    periodEmpty: current.length === 0,
    top: cur.top,
    rates: cur.rates,
    change: changeLine(cur.actionCount, prev.actionCount),
    previousActions: prev.actionCount,
    currentActions: cur.actionCount,
    graphs: buildGraphs(current, start, p.days, now),
  };
}

module.exports = { PERIODS, EMPTY_LINE, computeLrwMetrics, periodInfo, utcDayStart, dollars };
