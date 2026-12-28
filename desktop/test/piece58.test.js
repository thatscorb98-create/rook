'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Lrw = require('../src/lib/lrw');
const W = require('../src/lib/lrw-weekly');
const M = require('../src/lib/lrw-monthly');
const Nav = require('../src/lib/nav');

function localTs(a) {
  const x = Array.isArray(a) ? a : [];
  return new Date(Number(x[0]) || 1970, Number(x[1]) || 0, Number(x[2]) || 1, Number(x[3]) || 0, Number(x[4]) || 0, Number(x[5]) || 0, Number(x[6]) || 0).getTime();
}
function loadFixture() {
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'lrw-monthly-fixture.json'), 'utf8'));
  const conv = (v) => {
    if (Array.isArray(v) && v.length >= 3 && typeof v[0] === 'number' && /Local$/.test('')) return v;
    return v;
  };
  const patch = (obj) => {
    if (Array.isArray(obj)) return obj.map(patch);
    if (!obj || typeof obj !== 'object') return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (/Local$/.test(k)) out[k.replace(/Local$/, '')] = localTs(v);
      else out[k] = patch(v);
    }
    return out;
  };
  const data = patch(fx);
  const now = localTs(fx.nowLocal);
  const ws = Lrw.defaultWorkspace(now);
  ws.events = data.events;
  ws.leads = data.leads;
  ws.deals = data.deals;
  ws.drafts = data.drafts;
  return { fx, ws, now };
}

test('monthly totals for the shared fixture match expected cents and counts', () => {
  const { fx, ws, now } = loadFixture();
  const r = M.monthlyReview(ws, now, 0, fx.primaryClient);
  assert.equal(r.client, "Bob's Auto");
  assert.equal(r.month.key, '2026-11');
  assert.equal(r.month.label, 'November 2026');
  assert.equal(r.empty, false);
  for (const [k, v] of Object.entries(fx.expected.totals)) assert.equal(r.totals[k], v, 'totals.' + k);
  assert.equal(r.previousTotals.leadsFound, fx.expected.previousTotals.leadsFound);
  assert.equal(r.cover.sentence, fx.expected.coverSentence);
  assert.equal(r.coverLine, `Bob's Auto · November 2026 — ${fx.expected.coverSentence}`);
  assert.deepEqual(r.did, fx.expected.did);
  assert.deepEqual(r.strip.map((x) => ({ key: x.key, leads: x.leads, replies: x.replies, dealsClosed: x.dealsClosed, invoicedCents: x.invoicedCents, paidCents: x.paidCents })), fx.expected.strip);
  assert.equal(r.money[0].value, '$450.00');
  assert.equal(r.money[1].value, '$450.00');
  assert.equal(r.money[2].value, '$199.00');
  assert.equal(r.money[3].value, '$450.00');
  assert.equal(r.money[4].value, '$450.00');
  assert.equal(r.money[2].sub, 'All open invoices · 1 open');
  assert.equal(r.money[2].value, W.money(fx.expected.stillUnpaidCents));
  assert.equal(r.rates.map((x) => [x.value, x.sub]).join('|'), '50%,2 of 4 sent|50%,1 of 2 replies|50%,1 of 2 replies|17%,1 of 6 leads');
  assert.equal(r.results[0].sentence, '2 replies. Reply rate 50% (2 of 4 sent).');
  assert.equal(r.results[1].sentence, '1 interested reply. Interested rate of replies 50% (1 of 2 replies).');
  assert.equal(r.results[2].sentence, '1 closed deal for $450.00. Close rate 50% (1 of 2 replies).');
  assert.equal(r.results[3].sentence, '$450.00 invoiced across 1 invoice.');
  assert.equal(r.results[4].sentence, '$450.00 paid across 1 payment.');
  assert.equal(r.footerComplete, true);
  assert.equal(r.footer, 'Everything above comes from our own workspace records for November 2026. No numbers are estimated.');
  assert.equal(r.fileName, fx.expected.fileName);
  assert.equal(r.showNotDone, true);
  assert.deepEqual(r.notDone.map((n) => n.kind), ['followup', 'draft']);
  assert.equal(r.notDone[0].detail, 'Follow-up due for 5 days');
  assert.equal(r.notDone[1].detail, "Draft not sent · Waiting 10 days · A simple site for Bob's");
  assert.ok(r.ending.unpaidInvoices.some((u) => u.name === "Bob's Auto" && u.amountCents === 19900 && u.detail === '$199.00 · Unpaid for 22 days'));
  assert.ok(r.ending.openDeals.some((d) => d.name === "Bob's Auto" && d.valueCents === 34900));
  assert.ok(r.ending.openDeals.some((d) => d.name === "Bob's Auto" && d.valueCents === 19900));
  assert.ok(r.ending.pipelineRows.some((p) => p.key === 'paid' && p.count === 1 && p.valueCents === 45000));
});

test('month edge rows land in the right month and agree with the weekly view', () => {
  // Dec 1 00:00 local belongs to December, not November; Oct 31 23:59:59.999 belongs to October.
  const { fx, ws, now } = loadFixture();
  const nov = M.monthlyReview(ws, now, 0, fx.primaryClient);
  const oct = M.monthlyReview(ws, now, -1, fx.primaryClient);
  const dec = M.monthlyReview(ws, now, 1, fx.primaryClient);
  assert.equal(nov.totals.leadsFound, 6);
  assert.equal(oct.totals.leadsFound, 1);
  assert.equal(dec.totals.leadsFound, 1);
  assert.equal(dec.month.key, '2026-12');
  assert.equal(oct.month.key, '2026-10');

  // Weekly view: the week that starts Oct 26 (offset -4 from Nov 23) includes both edge rows.
  const weeklyEdgeWeek = W.weeklyReview(ws, now, -4);
  assert.equal(weeklyEdgeWeek.week.key, '2026-10-26');
  assert.equal(weeklyEdgeWeek.totals.leadsFound, 2);

  // Same single edge row in both views: monthly November and weekly that week agree.
  const single = { ...ws, events: ws.events.filter((e) => e.id === 'edge-nov'), leads: ws.leads.filter((l) => l.name === "Bob's Auto"), deals: [], drafts: [] };
  const m1 = M.monthlyReview(single, now, 0, fx.primaryClient);
  const w1 = W.weeklyReview(single, now, -4);
  assert.equal(w1.week.key, '2026-10-26');
  assert.equal(m1.totals.leadsFound, 1);
  assert.equal(w1.totals.leadsFound, 1);
  assert.equal(m1.totals.eventCount, w1.totals.eventCount);

  const singleDec = { ...ws, events: ws.events.filter((e) => e.id === 'edge-dec'), leads: ws.leads.filter((l) => l.name === "Bob's Auto"), deals: [], drafts: [] };
  const mDec = M.monthlyReview(singleDec, now, 1, fx.primaryClient);
  const wDec = W.weeklyReview(singleDec, now, 1);
  assert.equal(wDec.week.key, '2026-11-30');
  assert.equal(mDec.totals.leadsFound, 1);
  assert.equal(wDec.totals.leadsFound, 1);
});

test('a client with only some rows gets a correct report and the right empty lines', () => {
  const { ws, now } = loadFixture();
  // Ann's Diner has leads, sends, replies and a deal, but no calls, visits, demos or payments.
  const ann = M.monthlyReview(ws, now, 0, "Ann's Diner");
  assert.equal(ann.client, "Ann's Diner");
  assert.equal(ann.totals.leadsFound, 1);
  assert.equal(ann.totals.sent, 1);
  assert.equal(ann.totals.replies, 1);
  assert.equal(ann.totals.interestedReplies, 0);
  assert.equal(ann.totals.callsVisits, 0);
  assert.equal(ann.totals.dealsClosed, 1);
  assert.equal(ann.totals.dealsValueCents, 12000);
  assert.equal(ann.totals.invoicedCents, 12000);
  assert.equal(ann.totals.paidCents, 0);
  assert.deepEqual(ann.did, ['found 1 shop with a weak website in your area', 'sent 1 approved email']);
  assert.equal(ann.results[4].sentence, 'No payments were received this month.');
  assert.equal(ann.ending.openDeals.length, 1);
  assert.equal(ann.ending.unpaidInvoices.length, 0);
  assert.equal(ann.ending.unpaidEmptyLine, 'No unpaid invoices at month end.');
  assert.equal(ann.notDone.some((n) => n.name === "Bob's Auto"), false);
  assert.equal(ann.notDone.some((n) => n.name === "Ann's Diner" && n.kind === 'draft'), true);
  assert.match(ann.copyText, /Unpaid invoices\nNo unpaid invoices at month end\./);

  // September for Bob's Auto: only one lead and one payment; rates with zero bases say Not enough data yet.
  const sep = M.monthlyReview(ws, now, -2, "Bob's Auto");
  assert.equal(sep.month.key, '2026-09');
  assert.equal(sep.totals.leadsFound, 1);
  assert.equal(sep.totals.paidCents, 12000);
  assert.equal(sep.totals.sent, 0);
  assert.equal(sep.totals.replies, 0);
  assert.equal(sep.totals.dealsClosed, 0);
  assert.deepEqual(sep.did, ['found 1 shop with a weak website in your area']);
  assert.equal(sep.results[0].sentence, '0 replies. Not enough data yet — no emails or drafts sent yet.');
  assert.equal(sep.results[1].sentence, '0 interested replies. Not enough data yet — no replies yet.');
  assert.equal(sep.results[2].sentence, '0 closed deals. Not enough data yet — no replies yet.');
  assert.equal(sep.results[3].sentence, 'No invoices were sent this month.');
  assert.equal(sep.money[4].value, 'Not enough data yet');
  assert.equal(sep.footerComplete, false);
  assert.match(sep.footer, /^Figures missing from this report: average deal value \(no closed deals this month\);/);
  assert.equal(sep.ending.openDeals.length, 0);
  assert.equal(sep.ending.pipelineRows.length, 0);
  assert.equal(sep.ending.unpaidInvoices.length, 0);
  assert.match(sep.copyText, /No pipeline leads at month end\./);
  assert.equal(sep.showNotDone, false);
  assert.equal(/NaN|Infinity/.test(JSON.stringify(sep)), false);
});

test('month picker steps across January and December rollover both ways', () => {
  const dec2026 = new Date(2026, 11, 23, 12, 0, 0, 0).getTime();
  const jan2027 = new Date(2027, 0, 15, 12, 0, 0, 0).getTime();
  assert.equal(W.monthKey(W.monthStartForOffset(dec2026, 1)), '2027-01');
  assert.equal(W.monthLabel(W.monthStartForOffset(dec2026, 1)), 'January 2027');
  assert.equal(W.monthKey(W.monthStartForOffset(jan2027, -1)), '2026-12');
  assert.equal(W.monthLabel(W.monthStartForOffset(jan2027, -1)), 'December 2026');
  assert.equal(W.monthLabel(W.monthStartForOffset(jan2027, 0)), 'January 2027');
  assert.equal(W.monthStartForOffset(jan2027, 0), new Date(2027, 0, 1, 0, 0, 0, 0).getTime());
  assert.equal(W.monthStartForOffset(jan2027, -1), new Date(2026, 11, 1, 0, 0, 0, 0).getTime());
  assert.equal(W.monthStartForOffset(dec2026, 1), new Date(2027, 0, 1, 0, 0, 0, 0).getTime());
  assert.equal(W.monthStartForOffset(dec2026, 2), new Date(2027, 1, 1, 0, 0, 0, 0).getTime());
  // Stepping from Jan 2027 back twice gives Nov 2026.
  assert.equal(W.monthKey(W.monthStartForOffset(jan2027, -2)), '2026-11');
  assert.equal(W.monthLabel(W.monthStartForOffset(dec2026, -1)), 'November 2026');
});

test('money stays integer cents with two decimals and no placeholder or estimate numbers appear', () => {
  const { ws, now } = loadFixture();
  const odd = M.monthlyReview(ws, now, 0, "Bob's Auto");
  assert.ok(Number.isInteger(odd.totals.invoicedCents));
  assert.ok(Number.isInteger(odd.totals.paidCents));
  assert.equal(W.money(12345), '$123.45');
  assert.equal(W.money(5), '$0.05');
  assert.equal(W.money(0), '$0.00');
  const edited = JSON.parse(JSON.stringify(ws));
  edited.events.push({ id: 'cents', at: new Date(2026, 10, 17, 12, 0, 0, 0).getTime(), name: "Bob's Auto", kind: 'invoice_sent', amountCents: 12345 });
  const r = M.monthlyReview(edited, now, 0, "Bob's Auto");
  assert.equal(r.totals.invoicedCents, 57345);
  assert.equal(r.money[0].value, '$573.45');
  assert.match(r.money[0].value, /^\$\d+\.\d\d$/);
  for (const text of [r.copyText, r.markdown]) {
    assert.equal(/NaN|Infinity|undefined|null|TBD|N\/A|\[object|placeholder/i.test(text), false);
    const estimates = text.match(/estimat/gi) || [];
    assert.ok(estimates.length === 0 || text.includes('No numbers are estimated.'), 'the only estimate word is the honest footer');
  }
  const empty = M.monthlyReview(ws, now, 2, "Bob's Auto");
  assert.equal(empty.empty, true);
  assert.equal(empty.cover.sentence, 'No activity recorded this month.');
  assert.match(empty.copyText, /No activity recorded this month\./);
  assert.equal(empty.footerComplete, false);
  assert.match(empty.footer, /^Figures missing from this report: /);
  assert.equal(/NaN|Infinity|undefined|null|TBD|N\/A/.test(empty.copyText + empty.markdown), false);
  // A client name with no rows gets only honest empty wording, no praise.
  const ghost = M.monthlyReview(ws, now, 0, 'Ghost / Co & Sons');
  assert.equal(ghost.hasClientRows, false);
  assert.equal(ghost.empty, true);
  assert.equal(ghost.cover.sentence, 'No activity recorded this month.');
  assert.equal(/great|praise|success|amazing|perfect/i.test(ghost.copyText), false);
  assert.equal(ghost.ending.openDeals.length, 0);
  assert.equal(ghost.ending.unpaidInvoices.length, 0);
});

test('copy as text and saved markdown match the screen numbers exactly', () => {
  const { fx, ws, now } = loadFixture();
  const r = M.monthlyReview(ws, now, 0, fx.primaryClient);
  const copy = r.copyText;
  const md = r.markdown;
  assert.match(copy, /^Local Reach Workshop client report\nBob's Auto · November 2026\nin november you got 6 new leads, 2 replies and 1 closed deal for \$450\.00 paid\./);
  for (const c of r.money) {
    assert.ok(copy.includes(`${c.title}: ${c.value} — ${c.sub}`), 'copy missing ' + c.title);
    assert.ok(md.includes(`**${c.title}:** ${c.value} — ${c.sub}`), 'markdown missing ' + c.title);
  }
  for (const c of r.work) {
    const line = `${c.title}: ${c.value} (${c.change} from last month)`;
    assert.ok(copy.includes(line), 'copy missing ' + line);
    assert.ok(md.includes(`**${c.title}:** ${c.value} (${c.change} from last month)`), 'markdown missing ' + c.title);
  }
  for (const line of r.did) assert.ok(copy.includes(`- ${line}`) && md.includes(`- ${line}`));
  for (const x of r.results) {
    assert.ok(copy.includes(`- ${x.title}: ${x.sentence}`), 'copy missing result ' + x.title);
    assert.ok(md.includes(`**${x.title}:** ${x.sentence}`), 'markdown missing result ' + x.title);
  }
  for (const row of r.strip) {
    const copyLine = `${row.label}: ${row.leads} ${row.leads === 1 ? 'lead' : 'leads'}, ${row.replies} ${row.replies === 1 ? 'reply' : 'replies'}, ${row.dealsClosed} ${row.dealsClosed === 1 ? 'deal closed' : 'deals closed'}, ${W.money(row.invoicedCents)} invoiced, ${W.money(row.paidCents)} paid`;
    assert.ok(copy.includes(copyLine), 'copy missing strip ' + row.label);
    assert.ok(md.includes(`| ${row.label} | ${row.leads} | ${row.replies} | ${row.dealsClosed} | ${W.money(row.invoicedCents)} | ${W.money(row.paidCents)} |`), 'markdown missing strip ' + row.label);
  }
  assert.ok(copy.includes(r.footer) && md.includes(r.footer));
  assert.ok(copy.includes("$199.00 · Unpaid for 22 days"));
  assert.ok(md.includes("- **Bob's Auto:** $199.00 · Unpaid for 22 days"));
  assert.ok(copy.includes("- Bob's Auto: $349.00 · Won") && md.includes("- **Bob's Auto:** $349.00 · Won"));
  assert.ok(copy.includes("- Bob's Auto: Follow-up due for 5 days"));
  assert.ok(md.includes("## What we did not get to"));
  // Same data through the save name and file path builder.
  assert.equal(r.fileName, 'lrw-report-bobs-auto-2026-11.md');
  assert.equal(M.reportFileName("Bob's Auto", '2026-11'), 'lrw-report-bobs-auto-2026-11.md');
});

test('report file names are safe and readable for odd client names', () => {
  const cases = [
    ["Bob's Auto & Tire / LLC", 'bobs-auto-and-tire-llc'],
    ["../* O'Brien Café", 'obrien-cafe'],
    ['  ', 'client'],
    ['..', 'client'],
    ['A/B\\C:D*E?F"G<H>I|J', 'a-b-c-d-e-f-g-h-i-j'],
    ['Müller & Söhne', 'muller-and-sohne'],
    ['a'.repeat(80), 'a'.repeat(40)],
  ];
  for (const [name, slugValue] of cases) {
    const slug = M.safeClientSlug(name);
    assert.equal(slug, slugValue, 'slug for ' + name);
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(slug.includes('/') || slug.includes('\\') || slug.includes('..'), false);
    const file = M.reportFileName(name, '2026-01');
    assert.equal(file, `lrw-report-${slugValue}-2026-01.md`);
    assert.equal(path.basename(file), file);
    assert.equal(file.startsWith('lrw-report-'), true);
    assert.equal(file.endsWith('-2026-01.md'), true);
  }
});

test('monthly report reuses the weekly review primitives and is wired into the LRW flow', () => {
  const root = path.join(__dirname, '..');
  const monthly = fs.readFileSync(path.join(root, 'src/lib/lrw-monthly.js'), 'utf8');
  assert.match(monthly, /require\('\.\/lrw-weekly'\)/);
  assert.match(monthly, /Weekly\.moneyRowsFor/);
  assert.match(monthly, /Weekly\.workRowsFor/);
  assert.match(monthly, /Weekly\.rateRowsFor/);
  assert.match(monthly, /Weekly\.needsWork/);
  assert.match(monthly, /Weekly\.monthStartForOffset/);
  assert.match(monthly, /Weekly\.monthLabel/);
  assert.match(monthly, /Weekly\.money\(/);
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  assert.match(main, /require\('\.\.\/lib\/lrw-monthly'\)/);
  assert.match(main, /ipcMain\.handle\('rook:lrwMonthly'/);
  assert.match(main, /ipcMain\.handle\('rook:lrwReportSave'/);
  assert.match(preload, /lrwMonthly: \(offsetMonths, client\) => ipcRenderer\.invoke\('rook:lrwMonthly'/);
  assert.match(preload, /lrwReportSave: \(offsetMonths, client\) => ipcRenderer\.invoke\('rook:lrwReportSave'/);
  assert.match(html, /id="lrwReportView"/);
  assert.match(html, /id="lrwReportBody"/);
  for (const id of ['lrwReportClient', 'lrwReportPrev', 'lrwReportNext', 'lrwReportThisMonth', 'lrwReportMonth', 'lrwReportSummary', 'lrwReportCopy', 'lrwReportSave', 'lrwReportFooter']) {
    assert.ok(app.includes(id), 'renderer missing ' + id);
  }
  assert.match(app, /function renderLrwReport\(\)/);
  assert.match(app, /if \(view === 'lrwReport'\) renderLrwReport\(\)/);
  const row = Nav.AREA_ROWS.computer.find((r) => r.target === 'lrwReport');
  assert.equal(row && row.title, 'Client report');
  assert.ok(Nav.AREA_ROWS.computer.some((r) => r.target === 'dashboard'));
  assert.ok(Nav.AREA_ROWS.computer.some((r) => r.target === 'lrwWeek'));
});
