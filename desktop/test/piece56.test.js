'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Lrw = require('../src/lib/lrw');
const W = require('../src/lib/lrw-weekly');
const Nav = require('../src/lib/nav');

const DAY = W.DAY_MS;
const now = new Date(2026, 11, 23, 12, 0, 0, 0).getTime(); // Wed Dec 23 2026 local
const cur = W.startOfWeekLocal(now); // Mon Dec 21 00:00 local
const prev = W.addDaysLocal(cur, -7);

function event(id, at, name, kind, extra = {}) {
  return { id, at, name, kind, ...extra };
}

function sampleWorkspace() {
  const ws = Lrw.defaultWorkspace(now);
  ws.leads = [
    { id: 'lead-ann', name: "Ann's Diner", foundAt: cur },
    { id: 'lead-bob', name: "Bob's Auto", foundAt: cur, sorter: 'interested' },
    { id: 'lead-cara', name: "Cara's Cafe", foundAt: cur, sorter: 'not_now' },
  ];
  ws.deals = [
    { id: 'deal-bob', leadId: 'lead-bob', lead: "Bob's Auto", sold: 'Website', priceCents: 30000, wonAt: cur, status: 'invoice_sent', invoiceStatus: 'paid', paidAt: cur, paidCents: 30000, paymentLinkId: 'pl_bob' },
    { id: 'deal-cara', leadId: 'lead-cara', lead: "Cara's Cafe", sold: 'Website', priceCents: 15000, wonAt: cur, status: 'won', invoiceStatus: 'none' },
  ];
  ws.events = [
    // Current week, Dec 21 to Dec 27 local. Starts exactly Monday 00:00 local.
    event('cur-1', cur, "Ann's Diner", 'lead_found'),
    event('cur-2', W.addDaysLocal(cur, 2), "Bob's Auto", 'lead_found'),
    event('cur-3', W.addDaysLocal(cur, 3), "Cara's Cafe", 'lead_found'),
    event('cur-4', W.addDaysLocal(cur, 1), "Ann's Diner", 'email_sent'),
    event('cur-5', W.addDaysLocal(cur, 1), "Bob's Auto", 'email_sent'),
    event('cur-6', W.addDaysLocal(cur, 2), "Bob's Auto", 'follow_up_sent'),
    event('cur-7', W.addDaysLocal(cur, 2), "Bob's Auto", 'reply_received', { sorter: 'interested' }),
    event('cur-8', W.addDaysLocal(cur, 3), "Cara's Cafe", 'reply_received', { sorter: 'not_now' }),
    event('cur-9', W.addDaysLocal(cur, 3), "Bob's Auto", 'deal_won', { ref: 'deal:deal-bob:won' }),
    event('cur-10', W.addDaysLocal(cur, 3), "Cara's Cafe", 'deal_won', { amountCents: 15000 }),
    event('cur-11', W.addDaysLocal(cur, 3), "Bob's Auto", 'invoice_sent', { amountCents: 30000 }),
    event('cur-12', W.addDaysLocal(cur, 4), "Cara's Cafe", 'invoice_sent', { amountCents: 15000 }),
    event('cur-13', W.addDaysLocal(cur, 4), "Bob's Auto", 'invoice_paid', { amountCents: 30000 }),
    event('cur-14', W.addDaysLocal(cur, 4), "Ann's Diner", 'call_made'),
    event('cur-15', W.addDaysLocal(cur, 5), "Ann's Diner", 'visit_made'),
    // Last week, Dec 14 to Dec 20 local.
    event('prev-1', W.addDaysLocal(prev, 1), 'Old Lead', 'lead_found'),
    event('prev-2', W.addDaysLocal(prev, 1), 'Old Lead', 'email_sent'),
    event('prev-3', W.addDaysLocal(prev, 2), 'Old Lead', 'email_sent'),
    event('prev-4', W.addDaysLocal(prev, 3), 'Old Lead', 'email_sent'),
    event('prev-5', W.addDaysLocal(prev, 4), 'Old Lead', 'email_sent'),
    event('prev-6', W.addDaysLocal(prev, 4), 'Old Lead', 'reply_received', { sorter: 'not_now' }),
    event('prev-7', W.addDaysLocal(prev, 5), 'Old Lead', 'call_made'),
    event('prev-8', W.addDaysLocal(prev, 5), 'Old Lead', 'call_made'),
    event('prev-9', W.addDaysLocal(prev, 6), 'Old Lead', 'deal_won', { amountCents: 12000 }),
    // Older than 8 weeks: must not appear in the table sums.
    event('old-1', W.addDaysLocal(prev, -9 * 7), 'Very Old', 'lead_found'),
    event('old-2', W.addDaysLocal(prev, -9 * 7), 'Very Old', 'invoice_sent', { amountCents: 99900 }),
  ];
  return ws;
}

test('week boundaries land on Monday 00:00 local time', () => {
  const monday = new Date(2026, 11, 21, 0, 0, 0, 0).getTime();
  assert.equal(W.startOfWeekLocal(monday), monday);
  assert.equal(W.startOfWeekLocal(monday + 1), monday);
  const sundayEnd = new Date(2026, 11, 27, 23, 59, 59, 999).getTime();
  assert.equal(W.startOfWeekLocal(sundayEnd), monday);
  assert.equal(W.weekStartForOffset(now, 0), monday);
  assert.equal(W.weekStartForOffset(now, -1), new Date(2026, 11, 14, 0, 0, 0, 0).getTime());
  assert.equal(W.weekStartForOffset(now, 1), new Date(2026, 11, 28, 0, 0, 0, 0).getTime());
  // An event at Sunday 23:59:59.999 belongs to the old week; Monday 00:00 belongs to the new week.
  const ws = sampleWorkspace();
  const sundayBefore = new Date(2026, 11, 20, 23, 59, 59, 999).getTime();
  ws.events = [
    event('sun', sundayBefore, 'Edge', 'lead_found'),
    event('mon', monday, 'Edge', 'lead_found'),
  ];
  assert.equal(W.weeklyReview(ws, now, 0).table[0].leads, 1);
  assert.equal(W.weeklyReview(ws, now, -1).table[0].leads, 1);
  assert.equal(W.weeklyReview(ws, now, 0).week.start, monday);
  assert.equal(W.weeklyReview(ws, now, 0).week.end, new Date(2026, 11, 28, 0, 0, 0, 0).getTime());
});

test('a week with events gives exact totals, summary and cards', () => {
  const r = W.weeklyReview(sampleWorkspace(), now, 0);
  assert.equal(r.empty, false);
  assert.equal(r.isCurrentWeek, true);
  assert.equal(r.week.label, 'Dec 21 – 27, 2026');
  assert.equal(r.summary, '3 new leads, 2 replies, 2 deals closed, $450.00 invoiced, $300.00 paid.');
  assert.deepEqual(
    r.money.map((c) => [c.title, c.value, c.sub]),
    [
      ['Invoiced this week', '$450.00', '2 invoices sent'],
      ['Paid this week', '$300.00', '1 payment received'],
      ['Still unpaid', '$0.00', 'All open invoices · 0 open'],
      ['Deals closed this week', '$450.00', '2 deals closed'],
      ['Average deal value', '$225.00', 'From 2 closed deals'],
    ]
  );
  assert.deepEqual(
    r.work.map((c) => [c.title, c.value, c.change]),
    [
      ['Leads found', '3', '+2'],
      ['Emails or drafts sent', '3', '-1'],
      ['Replies', '2', '+1'],
      ['Interested replies', '1', '+1'],
      ['Calls and visits logged', '2', 'same'],
    ]
  );
  assert.deepEqual(
    r.rates.map((c) => [c.title, c.value, c.sub]),
    [
      ['Reply rate', '67%', '2 of 3 sent'],
      ['Interested rate of replies', '50%', '1 of 2 replies'],
      ['Close rate', '100%', '2 of 2 replies'],
      ['Lead to closed deal', '67%', '2 of 3 leads'],
    ]
  );
  assert.equal(r.totals.leadsFound, 3);
  assert.equal(r.totals.sent, 3);
  assert.equal(r.totals.replies, 2);
  assert.equal(r.totals.interestedReplies, 1);
  assert.equal(r.totals.callsVisits, 2);
  assert.equal(r.totals.dealsClosed, 2);
  assert.equal(r.totals.dealsValueCents, 45000);
  assert.equal(r.totals.invoicedCents, 45000);
  assert.equal(r.totals.paidCents, 30000);
  assert.equal(r.previousTotals.leadsFound, 1);
  assert.equal(r.previousTotals.sent, 4);
  assert.equal(r.previousTotals.replies, 1);
  assert.equal(r.previousTotals.callsVisits, 2);
});

test('an empty week shows the plain empty message', () => {
  const r = W.weeklyReview(sampleWorkspace(), now, 1);
  assert.equal(r.empty, true);
  assert.equal(r.summary, 'No activity recorded this week.');
  assert.equal(r.emptyLine, 'No activity recorded this week.');
  assert.equal(r.money[0].value, '$0.00');
  assert.equal(r.money[1].value, '$0.00');
  assert.equal(r.money[3].value, '$0.00');
  assert.equal(r.money[4].value, 'Not enough data yet');
  assert.equal(r.money[4].sub, 'No closed deals this week.');
});

test('zero-base rates show a dash and the missing reason, never NaN', () => {
  const ws = Lrw.defaultWorkspace(now);
  ws.events = [event('e1', cur, 'Nobody', 'lead_found')];
  const r = W.weeklyReview(ws, now, 0);
  for (const c of r.rates.slice(0, 3)) {
    assert.equal(c.value, '—');
    assert.equal(c.pct, null);
    assert.match(c.sub, /^Not enough data yet — /);
  }
  assert.equal(r.rates[0].sub, 'Not enough data yet — no emails or drafts sent yet.');
  assert.equal(r.rates[1].sub, 'Not enough data yet — no replies yet.');
  assert.equal(r.rates[2].sub, 'Not enough data yet — no replies yet.');
  assert.equal(r.rates[3].value, '0%');
  assert.equal(r.rates[3].sub, '0 of 1 lead');

  const empty = W.weeklyReview(Lrw.defaultWorkspace(now), now, 0);
  assert.equal(empty.rates[3].value, '—');
  assert.equal(empty.rates[3].sub, 'Not enough data yet — no leads yet.');
  const dump = JSON.stringify(r) + JSON.stringify(empty);
  assert.equal(/NaN|Infinity/.test(dump), false);
  assert.equal(/"pct":null/.test(dump), true);
});

test('8-week table lists the current week first, newest first, with correct sums', () => {
  const r = W.weeklyReview(sampleWorkspace(), now, 0);
  assert.equal(r.table.length, 8);
  assert.equal(r.table[0].key, '2026-12-21');
  assert.equal(r.table[0].isCurrent, true);
  assert.equal(r.table[1].key, '2026-12-14');
  assert.equal(r.table[2].key, '2026-12-07');
  assert.equal(r.table[7].key, '2026-11-02');
  for (let i = 1; i < r.table.length; i += 1) {
    assert.ok(r.table[i - 1].weekStart > r.table[i].weekStart, 'newest week comes first');
  }
  assert.deepEqual(
    [r.table[0].leads, r.table[0].sent, r.table[0].replies, r.table[0].dealsClosed, r.table[0].invoicedCents, r.table[0].paidCents],
    [3, 3, 2, 2, 45000, 30000]
  );
  assert.deepEqual(
    [r.table[1].leads, r.table[1].sent, r.table[1].replies, r.table[1].dealsClosed, r.table[1].invoicedCents, r.table[1].paidCents],
    [1, 4, 1, 1, 0, 0]
  );
  for (let i = 2; i < 8; i += 1) {
    assert.deepEqual(
      [r.table[i].leads, r.table[i].sent, r.table[i].replies, r.table[i].dealsClosed, r.table[i].invoicedCents, r.table[i].paidCents],
      [0, 0, 0, 0, 0, 0]
    );
  }
  // The 9-week-old invoice is not in the table.
  assert.equal(r.table.reduce((s, row) => s + row.invoicedCents, 0), 45000);
});

test('What needs you lists only real overdue rows and names the amount or age', () => {
  const ws = sampleWorkspace();
  ws.leads.push(
    { id: 'lead-dana', name: 'Dana Plumbing', foundAt: now - 1 * DAY, sorter: 'interested' },
    { id: 'lead-early', name: 'Early Pay', foundAt: now - 1 * DAY, sorter: 'interested' },
    { id: 'lead-evan', name: 'Evan Roofing', foundAt: now - 10 * DAY },
    { id: 'lead-fresh', name: 'Fresh Co', foundAt: now - 10 * DAY },
    { id: 'lead-fran', name: 'Fran Bakery', foundAt: now - 20 * DAY, followUpState: 'active', nextFollowUpAt: now - 2 * DAY, followUpCount: 0 },
    { id: 'lead-gus', name: 'Gus Sent', foundAt: now - 20 * DAY, followUpState: 'active', nextFollowUpAt: now - 2 * DAY, followUpCount: 0 },
    { id: 'lead-hal', name: 'Hal Salon', foundAt: now - 10 * DAY, sorter: 'interested' },
    { id: 'lead-ivy', name: 'Ivy Shop', foundAt: now - 10 * DAY, sorter: 'interested' },
  );
  ws.deals.push(
    { id: 'deal-dana', leadId: 'lead-dana', lead: 'Dana Plumbing', priceCents: 34900, wonAt: now - 25 * DAY, invoiceSentAt: now - 20 * DAY, status: 'invoice_sent', invoiceStatus: 'unpaid', paymentLinkId: 'pl_dana' },
    { id: 'deal-early', leadId: 'lead-early', lead: 'Early Pay', priceCents: 9900, wonAt: now - 10 * DAY, invoiceSentAt: now - 5 * DAY, status: 'invoice_sent', invoiceStatus: 'unpaid', paymentLinkId: 'pl_early' },
    { id: 'deal-evan', leadId: 'lead-evan', lead: 'Evan Roofing', priceCents: 25000, wonAt: now - 10 * DAY, status: 'won', invoiceStatus: 'none' },
    { id: 'deal-fresh', leadId: 'lead-fresh', lead: 'Fresh Co', priceCents: 20000, wonAt: now - 10 * DAY, status: 'won', invoiceStatus: 'none' }
  );
  ws.events.push(
    event('fresh-contact', now - 1 * DAY, 'Fresh Co', 'email_sent'),
    event('gus-sent', now - 1 * DAY, 'Gus Sent', 'follow_up_sent')
  );
  ws.drafts.push(
    { id: 'draft-hal', lead: 'Hal Salon', to: 'hal@example.com', subject: 'A simple site for Hal', text: 'Hi', status: 'approved', createdAt: now - 3 * DAY },
    { id: 'draft-ivy', lead: 'Ivy Shop', to: 'ivy@example.com', subject: 'A simple site for Ivy', text: 'Hi', status: 'pending', createdAt: now - 1 * DAY },
    { id: 'draft-sent', lead: 'Sent Co', to: 'sent@example.com', subject: 'Already sent', text: 'Hi', status: 'sent', createdAt: now - 2 * DAY }
  );

  const r = W.weeklyReview(ws, now, 0);
  assert.equal(r.money[2].title, 'Still unpaid');
  assert.equal(r.money[2].value, '$448.00');
  assert.equal(r.money[2].sub, 'All open invoices · 2 open');

  const kinds = r.needs.map((n) => `${n.kind}:${n.name}`);
  assert.deepEqual(kinds, [
    'unpaid:Dana Plumbing',
    'no_contact:Evan Roofing',
    'followup:Fran Bakery',
    'draft:Hal Salon',
    'draft:Ivy Shop',
  ]);
  const by = (name) => r.needs.find((n) => n.name === name);
  assert.equal(by('Dana Plumbing').detail, '$349.00 · Unpaid for 20 days');
  assert.equal(by('Dana Plumbing').button, 'Open invoice');
  assert.equal(by('Dana Plumbing').target, 'unpaid:dana-plumbing');
  assert.equal(by('Evan Roofing').detail, '$250.00 · No contact for 10 days');
  assert.equal(by('Evan Roofing').button, 'Open deal');
  assert.equal(by('Evan Roofing').target, 'deal:evan-roofing');
  assert.equal(by('Fran Bakery').detail, 'Follow-up due for 2 days');
  assert.equal(by('Fran Bakery').button, 'Open lead');
  assert.equal(by('Fran Bakery').target, 'lead:lead-fran');
  assert.equal(by('Hal Salon').detail, 'Draft not sent · Waiting 3 days · A simple site for Hal');
  assert.equal(by('Hal Salon').button, 'Open draft');
  assert.equal(by('Hal Salon').target, 'draft:draft-hal');
  // Recent contact, recent unpaid invoice, sent draft and sent follow-up are left out.
  for (const name of ['Early Pay', 'Fresh Co', 'Gus Sent', 'Sent Co']) assert.equal(by(name), undefined);

  const clean = W.weeklyReview(Lrw.defaultWorkspace(now), now, 0);
  assert.equal(clean.needs.length, 0);
  assert.equal(clean.needsEmptyLine, 'Nothing needs you this week.');
  assert.match(clean.copyText, /What needs you this week\nNothing needs you this week\./);
  assert.match(clean.markdown, /## What needs you this week\n\nNothing needs you this week\./);
});

test('copy as text matches the cards, table and needs lines, and markdown has the same numbers', () => {
  const r = W.weeklyReview(sampleWorkspace(), now, 0);
  const lines = r.copyText.split('\n');
  assert.equal(lines[0], 'Local Reach Workshop weekly review');
  assert.equal(lines[1], r.week.label);
  assert.equal(lines[2], r.summary);
  for (const c of r.money) {
    const expected = `${c.title}: ${c.value}${c.sub ? ' — ' + c.sub : ''}`;
    assert.ok(lines.includes(expected), 'missing money line: ' + expected);
  }
  for (const c of r.work) {
    assert.ok(lines.includes(`${c.title}: ${c.value} (${c.change} from last week)`), 'missing work line: ' + c.title);
  }
  for (const c of r.rates) {
    assert.ok(lines.includes(`${c.title}: ${c.value} — ${c.sub}`), 'missing rate line: ' + c.title);
  }
  assert.ok(lines.includes('Dec 21 – 27, 2026: 3 leads, 3 sent, 2 replies, 2 deals closed, $450.00 invoiced, $300.00 paid'));
  assert.ok(lines.includes('Dec 14 – 20, 2026: 1 lead, 4 sent, 1 reply, 1 deal closed, $0.00 invoiced, $0.00 paid'));
  assert.ok(lines.includes('Nov 2 – 8, 2026: 0 leads, 0 sent, 0 replies, 0 deals closed, $0.00 invoiced, $0.00 paid'));
  assert.ok(lines.includes('Nothing needs you this week.'));
  assert.equal(r.fileName, 'lrw-week-2026-12-21.md');
  assert.match(r.markdown, /^# Local Reach Workshop weekly review/m);
  assert.match(r.markdown, /\| Dec 21 – 27, 2026 \| 3 \| 3 \| 2 \| 2 \| \$450\.00 \| \$300\.00 \|/);
  assert.match(r.markdown, /\| Dec 14 – 20, 2026 \| 1 \| 4 \| 1 \| 1 \| \$0\.00 \| \$0\.00 \|/);
  assert.match(r.markdown, /\*\*3 new leads, 2 replies, 2 deals closed, \$450\.00 invoiced, \$300\.00 paid\.\*\*|\n3 new leads, 2 replies, 2 deals closed, \$450\.00 invoiced, \$300\.00 paid\./);

  const empty = W.weeklyReview(sampleWorkspace(), now, 1);
  assert.match(empty.copyText, /No activity recorded this week\./);
  assert.match(empty.copyText, /Invoiced this week: \$0\.00/);
  assert.match(empty.copyText, /Average deal value: Not enough data yet — No closed deals this week\./);
});

test('desktop wiring exposes This week in Computer, the IPC pair and the view', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const row = Nav.AREA_ROWS.computer.find((r) => r.target === 'lrwWeek');
  assert.equal(row && row.title, 'This week');
  assert.ok(Nav.AREA_ROWS.computer.some((r) => r.target === 'dashboard'));
  assert.match(main, /require\('\.\.\/lib\/lrw-weekly'\)/);
  assert.match(main, /ipcMain\.handle\('rook:lrwWeekly'/);
  assert.match(main, /ipcMain\.handle\('rook:lrwWeeklySave'/);
  assert.match(main, /docsDir\(\)/);
  assert.match(preload, /lrwWeekly: \(offsetWeeks\) => ipcRenderer\.invoke\('rook:lrwWeekly'/);
  assert.match(preload, /lrwWeeklySave: \(offsetWeeks\) => ipcRenderer\.invoke\('rook:lrwWeeklySave'/);
  assert.match(html, /id="lrwWeekView"/);
  assert.match(html, /id="lrwWeekBody"/);
  for (const id of ['lrwWeekPrev', 'lrwWeekNext', 'lrwWeekToday', 'lrwWeekSummary', 'lrwWeekCopy', 'lrwWeekSave']) {
    assert.ok(app.includes(id), 'renderer missing ' + id);
  }
  assert.match(app, /function renderLrwWeek\(\)/);
  assert.match(app, /if \(view === 'lrwWeek'\) renderLrwWeek\(\)/);
});

test('still unpaid counts all open invoices, not only this week', () => {
  const ws = sampleWorkspace();
  ws.deals.push({ id: 'deal-old-open', leadId: 'lead-old', lead: 'Old Open', priceCents: 12345, wonAt: prev, invoiceSentAt: prev, status: 'invoice_sent', invoiceStatus: 'unpaid', paymentLinkId: 'pl_old' });
  const r = W.weeklyReview(ws, now, 0);
  assert.equal(r.money[2].value, '$123.45');
  assert.equal(r.money[2].sub, 'All open invoices · 1 open');
  assert.equal(r.needs.some((n) => n.name === 'Old Open' && n.kind === 'unpaid'), false, 'under 14 days is not overdue');
});
