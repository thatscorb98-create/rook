'use strict';
// Piece 58 Electron proof driver. Connects to the real desktop window on port 9342.
// Uses Computer -> Local Reach Workshop -> Client report, real IPC and a real workspace file.
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function rec(name, pass, detail) {
  results.push({ name, pass: !!pass, detail: detail || '' });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
}
async function connectTo(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 1200));
    return r.result ? r.result.value : undefined;
  };
  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
    return file;
  };
  return { send, evalJs, shot };
}
async function mainTarget() {
  const list = await (await fetch('http://127.0.0.1:9342/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}
async function setSize(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(350);
}
async function closeWhatsNew(cdp) {
  await cdp.evalJs(`(() => { const b = document.getElementById('whatsNewClose'); if (b) b.click(); const w = document.getElementById('whatsNewWrap'); if (w) w.classList.add('hidden'); return true; })()`);
  await sleep(150);
}
async function openReportViaHub(cdp) {
  await cdp.evalJs(`(() => { const t = document.querySelector('.tab-btn[data-view="hub-computer"]'); t.click(); return true; })()`);
  await sleep(350);
  const hub = await cdp.evalJs(`(() => {
    const rows = [...document.querySelectorAll('#hubBody .hub-row')].map((r) => ({ key: r.dataset.row, title: r.querySelector('.hub-row-title')?.textContent || '', sub: r.querySelector('.hub-row-sub')?.textContent || '' }));
    const row = rows.find((r) => r.key === 'report');
    const btn = [...document.querySelectorAll('#hubBody .hub-row')].find((r) => r.dataset.row === 'report');
    if (btn) btn.click();
    return { row, titles: rows.map((r) => r.title) };
  })()`);
  await sleep(500);
  return hub;
}
function findSavedFile(dir, name) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { const hit = findSavedFile(p, name); if (hit) return hit; }
    else if (ent.name === name) return p;
  }
  return '';
}
async function scrollReport(cdp, selector) {
  const top = await cdp.evalJs(`(() => {
    const sc = document.querySelector('#lrwReportView .chat-scroll');
    if (!sc) return -1;
    if ('${selector}' === 'top') { sc.scrollTop = 0; return 0; }
    const el = document.querySelector('${selector}');
    if (!el) return -2;
    sc.scrollTop = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 16;
    return sc.scrollTop;
  })()`);
  await sleep(300);
  return top;
}
async function readScreen(cdp) {
  return cdp.evalJs(`(() => {
    const w = document.getElementById('lrwReportView');
    const cards = (sel) => [...w.querySelectorAll(sel + ' .lrw-week-card')].map((b) => ({ key: b.dataset.key, title: b.querySelector('.lrw-metric-title')?.textContent || '', value: b.querySelector('.lrw-metric-value')?.textContent || '', sub: b.querySelector('.lrw-metric-sub')?.textContent || '' }));
    const results = [...w.querySelectorAll('.lrw-report-result')].map((r) => ({ key: r.dataset.result, title: r.querySelector('b')?.textContent || '', value: r.querySelector('.lrw-report-result-value')?.textContent || '', sentence: r.querySelector('.lrw-report-result-line')?.textContent || '' }));
    const lineRows = [...w.querySelectorAll('.lrw-report-line')].map((r) => ({ name: r.querySelector('b')?.textContent || '', detail: r.querySelector('.muted')?.textContent || '', kind: r.dataset.kind || '' }));
    const strip = [...w.querySelectorAll('.lrw-report-table tbody tr')].map((tr) => ({ key: tr.dataset.month || '', current: tr.classList.contains('current'), cells: [...tr.children].map((td) => td.textContent) }));
    const did = [...w.querySelectorAll('.lrw-report-did li')].map((li) => li.textContent);
    return {
      visible: !w.classList.contains('hidden'),
      month: document.getElementById('lrwReportMonth')?.textContent || '',
      selectedClient: document.getElementById('lrwReportClient')?.value || '',
      clientOptions: [...(document.querySelectorAll('#lrwReportClient option') || [])].map((o) => o.value),
      summary: document.getElementById('lrwReportSummary')?.textContent || '',
      summaryEmpty: document.getElementById('lrwReportSummary')?.classList.contains('lrw-week-empty') || false,
      money: cards('.lrw-report-money'),
      work: cards('.lrw-report-work'),
      did,
      didEmpty: w.querySelector('.lrw-report-did .lrw-report-empty')?.textContent || '',
      results,
      endingText: w.querySelector('.lrw-report-ending')?.innerText || '',
      endingRows: lineRows,
      endingEmpty: [...w.querySelectorAll('.lrw-report-ending .lrw-report-empty')].map((e) => e.textContent),
      pipeline: [...w.querySelectorAll('.lrw-report-pipeline .lrw-week-card')].map((b) => ({ stage: b.dataset.stage, title: b.querySelector('.lrw-metric-title')?.textContent || '', value: b.querySelector('.lrw-metric-value')?.textContent || '', sub: b.querySelector('.lrw-metric-sub')?.textContent || '' })),
      notDone: [...w.querySelectorAll('.lrw-report-notdone-row')].map((r) => ({ kind: r.dataset.kind || '', name: r.querySelector('b')?.textContent || '', detail: r.querySelector('.muted')?.textContent || '' })),
      notDoneSection: [...w.querySelectorAll('.page-section-title')].some((x) => x.textContent === 'What we did not get to'),
      strip,
      footer: document.getElementById('lrwReportFooter')?.textContent || '',
      footerMissing: document.getElementById('lrwReportFooter')?.classList.contains('lrw-report-footer-missing') || false,
      copyBtn: document.getElementById('lrwReportCopy')?.textContent || '',
      saveBtn: document.getElementById('lrwReportSave')?.textContent || '',
      sendButton: [...w.querySelectorAll('button')].some((b) => /send/i.test(b.textContent || '')),
      thisMonthDisabled: document.getElementById('lrwReportThisMonth')?.disabled || false,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      pageText: w.innerText
    };
  })()`);
}
async function main() {
  const cdp = await mainTarget();
  await cdp.send('Page.reload', {});
  await sleep(1500);
  await setSize(cdp, 1280, 800);
  await closeWhatsNew(cdp);

  // Real navigation: Computer tab -> Local Reach Workshop -> Client report.
  const hub = await openReportViaHub(cdp);
  rec('Computer hub has Client report next to Dashboard and This week',
    !!hub.row && hub.row.title === 'Client report' && hub.titles.includes('Dashboard') && hub.titles.includes('This week') && hub.titles.includes('Local Reach Workshop'),
    JSON.stringify(hub.row));
  const opened = await cdp.evalJs(`(() => ({ report: !document.getElementById('lrwReportView').classList.contains('hidden'), workshop: !document.getElementById('workshopView').classList.contains('hidden'), week: !document.getElementById('lrwWeekView').classList.contains('hidden') }))()`);
  rec('Client report opens from the hub and other LRW views stay hidden', opened.report && !opened.workshop && !opened.week, JSON.stringify(opened));

  // Move from current month (December 2026) back to November 2026, the proof month with data.
  await cdp.evalJs(`(() => { document.getElementById('lrwReportPrev').click(); return true; })()`);
  await sleep(450);
  await cdp.evalJs(`(() => { const s = document.getElementById('lrwReportClient'); s.value = "Bob's Auto"; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(450);
  const data = await readScreen(cdp);
  const api = await cdp.evalJs(`(async () => { const r = await window.rook.lrwMonthly(-1, "Bob's Auto"); return { report: r.report, ok: r.ok, off: r.off }; })()`);
  const rep = api.report;
  rec('month header shows the chosen month and year', data.month === 'November 2026', data.month);
  rec('client picker lists only real clients with rows',
    data.selectedClient === "Bob's Auto" && data.clientOptions.length === 2 && data.clientOptions.includes("Bob's Auto") && data.clientOptions.includes("Ann's Diner") && !data.clientOptions.includes('Ghost / Co & Sons'),
    JSON.stringify(data.clientOptions));
  rec('cover line has client, month and real totals sentence', data.summary === "in november you got 6 new leads, 2 replies and 1 closed deal for $450.00 paid." && !data.summaryEmpty, data.summary);
  rec('money cards match the monthly real cents exactly',
    JSON.stringify(data.money.map((c) => [c.title, c.value, c.sub])) === JSON.stringify([
      ['Invoiced this month', '$450.00', '1 invoice sent'],
      ['Paid this month', '$450.00', '1 payment received'],
      ['Still unpaid', '$199.00', 'All open invoices · 1 open'],
      ['Deals closed this month', '$450.00', '1 deal closed'],
      ['Average deal value', '$450.00', 'From 1 closed deal']
    ]), JSON.stringify(data.money.map((c) => [c.title, c.value, c.sub])));
  rec('work cards match weekly words with month changes',
    JSON.stringify(data.work.map((c) => [c.title, c.value, c.sub])) === JSON.stringify([
      ['Leads found', '6', 'Change from last month: +5'],
      ['Emails or drafts sent', '4', 'Change from last month: +4'],
      ['Replies', '2', 'Change from last month: +2'],
      ['Interested replies', '1', 'Change from last month: +1'],
      ['Calls and visits logged', '4', 'Change from last month: +4']
    ]), JSON.stringify(data.work.map((c) => [c.title, c.value, c.sub])));
  rec('What we did for you lists event-only client lines',
    JSON.stringify(data.did) === JSON.stringify(rep.did) && data.did.length === 4 && data.did[0] === 'found 6 shops with weak websites in your area' && data.did[3] === 'built 2 demo sites',
    JSON.stringify(data.did));
  rec('Results has five plain sentences with counts behind rates',
    data.results.length === 5 && data.results[0].sentence === '2 replies. Reply rate 50% (2 of 4 sent).' && data.results[2].sentence === '1 closed deal for $450.00. Close rate 50% (1 of 2 replies).' && data.results.every((x, i) => x.sentence === rep.results[i].sentence && x.value === rep.results[i].value),
    JSON.stringify(data.results.map((x) => [x.title, x.value, x.sentence])));
  rec('Where the month ended shows pipeline by stage, open deals and unpaid ages',
    data.pipeline.some((p) => p.stage === 'paid' && p.value === '1' && p.sub === '1 lead · $450.00') &&
    data.endingRows.some((r) => r.name === "Bob's Auto" && r.detail === '$349.00 · Won') &&
    data.endingRows.some((r) => r.name === "Bob's Auto" && r.detail === '$199.00 · Unpaid for 22 days') &&
    data.endingEmpty.includes('No unpaid invoices at month end.') === false,
    JSON.stringify({ pipeline: data.pipeline, rows: data.endingRows, empty: data.endingEmpty }));
  rec('What we did not get to lists only real follow-up and draft rows',
    data.notDoneSection && JSON.stringify(data.notDone.map((n) => [n.kind, n.detail])) === JSON.stringify([
      ['followup', 'Follow-up due for 5 days'],
      ['draft', "Draft not sent · Waiting 10 days · A simple site for Bob's"]
    ]), JSON.stringify(data.notDone));
  rec('6-month strip is newest first with exact rows',
    data.strip.length === 6 && data.strip[0].key === '2026-11' && data.strip[0].current && data.strip[0].cells.join('|') === 'Nov 2026|6|2|1|$450.00|$450.00' &&
    data.strip[5].key === '2026-06' && data.strip[2].cells.join('|') === 'Sep 2026|1|0|0|$0.00|$120.00',
    JSON.stringify(data.strip.map((r) => r.cells)));
  rec('footer is the exact complete source line', data.footer === 'Everything above comes from our own workspace records for November 2026. No numbers are estimated.' && !data.footerMissing, data.footer);
  rec('no Send to client button is present', data.sendButton === false, 'sendButton=' + data.sendButton);
  rec('export buttons are present and This month is enabled on a past month',
    data.copyBtn === 'Copy as text' && data.saveBtn === 'Save as a file' && data.thisMonthDisabled === false,
    data.copyBtn + ' / ' + data.saveBtn + ' / disabled=' + data.thisMonthDisabled);
  rec('no NaN or placeholder text appears on screen', !/NaN|Infinity|undefined|null|TBD|N\/A/.test(data.pageText), 'chars=' + data.pageText.length);
  rec('no page horizontal overflow at 1280', !data.overflow, data.scrollWidth + ' <= ' + data.innerWidth);

  await cdp.shot('report-data-1280x800.png');

  // Copy and save through the real buttons / IPC.
  await cdp.evalJs(`(() => { document.getElementById('lrwReportCopy').click(); return true; })()`);
  await sleep(300);
  const copyToast = await cdp.evalJs(`(() => ({ toast: document.querySelector('.toast')?.textContent || '' }))()`);
  const copyLines = rep.copyText.split('\n');
  const copyMatches = data.money.every((c) => copyLines.includes(`${c.title}: ${c.value} — ${c.sub}`))
    && data.work.every((c) => copyLines.includes(`${c.title}: ${c.value} (${c.sub.replace('Change from last month: ', '')} from last month)`))
    && data.results.every((x) => copyLines.includes(`- ${x.title}: ${x.sentence}`))
    && copyLines.includes(data.summary)
    && copyLines.includes('Nov 2026: 6 leads, 2 replies, 1 deal closed, $450.00 invoiced, $450.00 paid')
    && copyLines.includes("- Bob's Auto: $199.00 · Unpaid for 22 days")
    && copyLines.includes(data.footer);
  rec('Copy as text copies the same numbers as the screen', copyMatches && /Client report copied as text/.test(copyToast.toast), copyToast.toast + '; lines=' + copyLines.length);
  await cdp.evalJs(`(() => { document.getElementById('lrwReportSave').click(); return true; })()`);
  await sleep(600);
  let savedPath = '';
  try { savedPath = findSavedFile('/tmp/p58home', rep.fileName); } catch (e) {}
  const savedText = savedPath ? fs.readFileSync(savedPath, 'utf8') : '';
  const markdownMatches = savedText === rep.markdown
    && savedText.includes('| Nov 2026 | 6 | 2 | 1 | $450.00 | $450.00 |')
    && savedText.includes("- **Bob's Auto:** $199.00 · Unpaid for 22 days")
    && savedText.includes(data.footer);
  rec('Save as a file writes markdown with the exact screen numbers', !!savedPath && markdownMatches, savedPath || 'not found');

  // Ending section at 1280 after the toast has gone.
  await sleep(4300);
  const endTop1280 = await scrollReport(cdp, '#lrwReportView .lrw-report-ending');
  rec('ending section scrolls into view at 1280', endTop1280 > 0, 'scrollTop=' + endTop1280);
  await cdp.shot('report-ending-1280x800.png');

  // Narrow width top, ending and strip screenshots.
  await setSize(cdp, 640, 800);
  await sleep(350);
  await scrollReport(cdp, 'top');
  const narrow = await readScreen(cdp);
  rec('no page horizontal overflow at 640', !narrow.overflow, narrow.scrollWidth + ' <= ' + narrow.innerWidth);
  await cdp.shot('report-data-640x800.png');
  const endTop640 = await scrollReport(cdp, '#lrwReportView .lrw-report-ending');
  rec('ending section scrolls into view at 640', endTop640 > 0, 'scrollTop=' + endTop640);
  await cdp.shot('report-ending-640x800.png');
  await cdp.evalJs(`(() => { const s = document.getElementById('lrwReportClient'); s.value = "Ann's Diner"; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(400);
  const ann = await readScreen(cdp);
  rec('a client with only some rows gets a correct report and right empty lines',
    ann.summary === 'in november you got 1 new lead, 1 reply and 1 closed deal for $0.00 paid.' &&
    ann.did.length === 2 && ann.did[1] === 'sent 1 approved email' &&
    ann.endingEmpty.includes('No unpaid invoices at month end.') &&
    ann.notDone.some((n) => n.kind === 'draft' && n.name === "Ann's Diner") && !ann.notDone.some((n) => n.name === "Bob's Auto"),
    JSON.stringify({ summary: ann.summary, did: ann.did, endingEmpty: ann.endingEmpty, notDone: ann.notDone }));
  await cdp.evalJs(`(() => { const s = document.getElementById('lrwReportClient'); s.value = "Bob's Auto"; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(400);
  const stripTop640 = await scrollReport(cdp, '#lrwReportView .lrw-report-table-card');
  rec('6-month strip scrolls into view at 640', stripTop640 > 0, 'scrollTop=' + stripTop640);
  await cdp.shot('report-strip-640x800.png');

  // Month picker rollover both ways and empty month. Currently November 2026.
  await setSize(cdp, 1280, 800);
  await cdp.evalJs(`(() => { document.getElementById('lrwReportNext').click(); return true; })()`);
  await sleep(400);
  const dec = await readScreen(cdp);
  rec('picker steps forward into December 2026 and marks This month disabled', dec.month === 'December 2026' && dec.thisMonthDisabled === true, dec.month + ' / disabled=' + dec.thisMonthDisabled);
  await cdp.evalJs(`(() => { document.getElementById('lrwReportNext').click(); return true; })()`);
  await sleep(400);
  const jan = await readScreen(cdp);
  rec('picker steps forward across December into January 2027', jan.month === 'January 2027', jan.month);
  rec('empty month says exactly No activity recorded this month.',
    jan.summary === 'No activity recorded this month.' && jan.summaryEmpty && jan.didEmpty === 'Nothing recorded this month.' &&
    jan.footerMissing && jan.footer.startsWith('Figures missing from this report: ') &&
    (!jan.notDoneSection || jan.notDone.every((n) => (n.kind === 'followup' || n.kind === 'draft') && n.name === "Bob's Auto")),
    JSON.stringify({ summary: jan.summary, didEmpty: jan.didEmpty, footer: jan.footer, notDoneSection: jan.notDoneSection }));
  rec('empty month cards show real zeros, Not enough data yet and no NaN',
    jan.money[0].value === '$0.00' && jan.money[4].value === 'Not enough data yet' &&
    jan.results.every((x) => /Not enough data yet|No invoices|No payments|0 /.test(x.sentence)) &&
    !/NaN|Infinity|undefined|null|TBD|N\/A/.test(jan.pageText),
    JSON.stringify({ money: jan.money, results: jan.results.map((x) => x.sentence) }));
  await cdp.shot('report-empty-1280x800.png');
  await setSize(cdp, 640, 800);
  await sleep(350);
  await cdp.shot('report-empty-640x800.png');
  await cdp.evalJs(`(() => { document.getElementById('lrwReportPrev').click(); return true; })()`);
  await sleep(400);
  const backDec = await readScreen(cdp);
  rec('picker steps back across January into December 2026', backDec.month === 'December 2026', backDec.month);
  await cdp.evalJs(`(() => { document.getElementById('lrwReportThisMonth').click(); return true; })()`);
  await sleep(400);
  const current = await readScreen(cdp);
  rec('This month returns to the current month and disables itself',
    current.month === 'December 2026' && current.thisMonthDisabled === true,
    current.month + ' / disabled=' + current.thisMonthDisabled);

  // Back to November 2026 for the 1280 strip screenshot.
  await setSize(cdp, 1280, 800);
  await cdp.evalJs(`(() => { document.getElementById('lrwReportPrev').click(); return true; })()`);
  await sleep(400);
  const stripTop1280 = await scrollReport(cdp, '#lrwReportView .lrw-report-table-card');
  rec('6-month strip scrolls into view at 1280', stripTop1280 > 0, 'scrollTop=' + stripTop1280);
  const stripView = await readScreen(cdp);
  rec('6-month strip is fully visible at 1280 with 6 rows', stripView.strip.length === 6 && stripView.strip[0].current, JSON.stringify(stripView.strip.map((r) => r.cells)));
  await cdp.shot('report-strip-1280x800.png');

  const out = { checks: results.length, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length, results };
  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify(out, null, 2));
  console.log(`\n${out.passed}/${out.checks} checks passed, ${out.failed} failed`);
  process.exit(out.failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
