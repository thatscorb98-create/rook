'use strict';
// Piece 56 Electron proof driver. Connects to the real desktop window on port 9339.
// Uses the real Computer -> Local Reach Workshop -> This week flow, real IPC, real workspace file.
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
  const list = await (await fetch('http://127.0.0.1:9339/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}
async function setSize(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
}
async function closeWhatsNew(cdp) {
  await cdp.evalJs(`(() => { const b = document.getElementById('whatsNewClose'); if (b) b.click(); const w = document.getElementById('whatsNewWrap'); if (w) w.classList.add('hidden'); return true; })()`);
  await sleep(150);
}
async function openWeekViaHub(cdp) {
  await cdp.evalJs(`(() => { const t = document.querySelector('.tab-btn[data-view="hub-computer"]'); t.click(); return true; })()`);
  await sleep(350);
  const hub = await cdp.evalJs(`(() => {
    const rows = [...document.querySelectorAll('#hubBody .hub-row')].map((r) => ({ key: r.dataset.row, title: r.querySelector('.hub-row-title')?.textContent || '', sub: r.querySelector('.hub-row-sub')?.textContent || '' }));
    const row = rows.find((r) => r.key === 'week');
    const btn = rows.find((r) => r.key === 'week') ? [...document.querySelectorAll('#hubBody .hub-row')].find((r) => r.dataset.row === 'week') : null;
    if (btn) btn.click();
    return { row, titles: rows.map((r) => r.title) };
  })()`);
  await sleep(450);
  return hub;
}
function readCards(cdp, selector) {
  return cdp.evalJs(`(() => [...document.querySelectorAll('${selector} .lrw-week-card')].map((b) => ({ key: b.dataset.key, title: b.querySelector('.lrw-metric-title')?.textContent || '', value: b.querySelector('.lrw-metric-value')?.textContent || '', sub: b.querySelector('.lrw-metric-sub')?.textContent || '' })))()`);
}
function findSavedFile(dir, name) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { const hit = findSavedFile(p, name); if (hit) return hit; }
    else if (ent.name === name) return p;
  }
  return '';
}
async function main() {
  const cdp = await mainTarget();
  await sleep(900);
  await setSize(cdp, 1280, 800);
  await closeWhatsNew(cdp);

  // Real navigation: Computer tab -> Local Reach Workshop -> This week.
  const hub = await openWeekViaHub(cdp);
  rec('Computer hub has This week next to Dashboard', !!hub.row && hub.row.title === 'This week' && hub.titles.includes('Dashboard') && hub.titles.includes('Local Reach Workshop'), JSON.stringify(hub.row));
  const visible = await cdp.evalJs(`(() => ({ week: !document.getElementById('lrwWeekView').classList.contains('hidden'), workshop: !document.getElementById('workshopView').classList.contains('hidden'), activeTab: document.querySelector('.tab-btn.active')?.dataset.view || '' }))()`);
  rec('This week opens from the hub and Workshop stays hidden', visible.week && !visible.workshop, JSON.stringify(visible));

  // Header and cards for the proof week.
  const data = await cdp.evalJs(`(() => {
    const w = document.getElementById('lrwWeekView');
    const cards = (sel) => [...w.querySelectorAll(sel + ' .lrw-week-card')].map((b) => ({ key: b.dataset.key, title: b.querySelector('.lrw-metric-title')?.textContent || '', value: b.querySelector('.lrw-metric-value')?.textContent || '', sub: b.querySelector('.lrw-metric-sub')?.textContent || '' }));
    const rows = [...w.querySelectorAll('.lrw-week-table tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent));
    return {
      range: document.getElementById('lrwWeekRange')?.textContent || '',
      summary: document.getElementById('lrwWeekSummary')?.textContent || '',
      emptyClass: document.getElementById('lrwWeekSummary')?.classList.contains('lrw-week-empty') || false,
      money: cards('.lrw-week-money'),
      work: cards('.lrw-week-work'),
      rates: cards('.lrw-week-rates'),
      tableRows: rows,
      tableCurrent: w.querySelector('.lrw-week-table tbody tr')?.classList.contains('current') || false,
      needs: [...w.querySelectorAll('.lrw-needs-row')].map((r) => ({ kind: r.dataset.kind, name: r.querySelector('b')?.textContent || '', detail: r.querySelector('.muted')?.textContent || '', button: r.querySelector('button')?.textContent || '', target: r.querySelector('button')?.dataset.target || '' })),
      needsEmpty: w.querySelector('.lrw-needs-empty')?.textContent || '',
      copyBtn: document.getElementById('lrwWeekCopy')?.textContent || '',
      saveBtn: document.getElementById('lrwWeekSave')?.textContent || '',
      todayDisabled: document.getElementById('lrwWeekToday')?.disabled || false,
    };
  })()`);
  const rangeOk = /^Dec 28, 2026 – Jan 3, 2027$/.test(data.range);
  rec('header shows local Monday-to-Sunday date range', rangeOk, data.range);
  rec('header summary has the exact real numbers', data.summary === '3 new leads, 2 replies, 1 deal closed, $450.00 invoiced, $450.00 paid.' && !data.emptyClass, data.summary);
  rec('money row has 5 exact cards', JSON.stringify(data.money.map((c) => [c.title, c.value, c.sub])) === JSON.stringify([
    ['Invoiced this week', '$450.00', '1 invoice sent'],
    ['Paid this week', '$450.00', '1 payment received'],
    ['Still unpaid', '$349.00', 'All open invoices · 1 open'],
    ['Deals closed this week', '$450.00', '1 deal closed'],
    ['Average deal value', '$450.00', 'From 1 closed deal'],
  ]), JSON.stringify(data.money.map((c) => [c.title, c.value])));
  rec('work row has 5 cards with +, -, same changes', JSON.stringify(data.work.map((c) => [c.title, c.value, c.sub])) === JSON.stringify([
    ['Leads found', '3', 'Change from last week: +2'],
    ['Emails or drafts sent', '3', 'Change from last week: -1'],
    ['Replies', '2', 'Change from last week: +1'],
    ['Interested replies', '1', 'Change from last week: +1'],
    ['Calls and visits logged', '2', 'Change from last week: same'],
  ]), JSON.stringify(data.work.map((c) => [c.value, c.sub])));
  rec('rates row shows percentages with the counts behind them', JSON.stringify(data.rates.map((c) => [c.title, c.value, c.sub])) === JSON.stringify([
    ['Reply rate', '67%', '2 of 3 sent'],
    ['Interested rate of replies', '50%', '1 of 2 replies'],
    ['Close rate', '50%', '1 of 2 replies'],
    ['Lead to closed deal', '33%', '1 of 3 leads'],
  ]), JSON.stringify(data.rates.map((c) => [c.title, c.value, c.sub])));
  rec('8-week table has 8 rows, newest first, current first and marked', data.tableRows.length === 8 && data.tableCurrent && data.tableRows[0][0] === 'Dec 28, 2026 – Jan 3, 2027' && data.tableRows[1][0] === 'Dec 21 – 27, 2026' && data.tableRows[7][0] === 'Nov 9 – 15, 2026', data.tableRows.map((r) => r[0]).join(' | '));
  rec('table current row sums are exact', JSON.stringify(data.tableRows[0]) === JSON.stringify(['Dec 28, 2026 – Jan 3, 2027', '3', '3', '2', '1', '$450.00', '$450.00']), JSON.stringify(data.tableRows[0]));
  rec('table last week row sums are exact', JSON.stringify(data.tableRows[1]) === JSON.stringify(['Dec 21 – 27, 2026', '1', '4', '1', '0', '$0.00', '$0.00']), JSON.stringify(data.tableRows[1]));
  rec('needs lists real overdue rows with buttons', JSON.stringify(data.needs.map((n) => [n.kind, n.name, n.detail, n.button, n.target])) === JSON.stringify([
    ['unpaid', 'Dana Plumbing', '$349.00 · Unpaid for 20 days', 'Open invoice', 'unpaid:dana-plumbing'],
    ['no_contact', 'Evan Roofing', '$250.00 · No contact for 10 days', 'Open deal', 'deal:evan-roofing'],
    ['followup', 'Fran Bakery', 'Follow-up due for 2 days', 'Open lead', 'lead:lead-fran'],
    ['draft', 'Hal Salon', 'Draft not sent · Waiting 3 days · A simple site for Hal', 'Open draft', 'draft:draft-hal'],
  ]), JSON.stringify(data.needs.map((n) => [n.kind, n.name])));
  rec('export buttons are present', data.copyBtn === 'Copy the week as text' && data.saveBtn === 'Save as a file', data.copyBtn + ' / ' + data.saveBtn);
  rec('This week button is disabled on the current week', data.todayDisabled === true, 'disabled=' + data.todayDisabled);

  // Screenshot: week with data, wide top.
  await cdp.shot('week-data-1280x800.png');

  // Copy and save through the real buttons / IPC.
  await cdp.evalJs(`(() => { document.getElementById('lrwWeekCopy').click(); return true; })()`);
  await sleep(300);
  const copy = await cdp.evalJs(`(() => ({ toast: document.querySelector('.toast')?.textContent || '' }))()`);
  const api = await cdp.evalJs(`(async () => { const r = await window.rook.lrwWeekly(0); return { copyText: r.review.copyText, summary: r.review.summary, fileName: r.review.fileName, markdown: r.review.markdown }; })()`);
  const copyLines = api.copyText.split('\n');
  const cardLinesOk = data.money.every((c) => copyLines.includes(`${c.title}: ${c.value} — ${c.sub}`))
    && data.work.every((c) => copyLines.includes(`${c.title}: ${c.value} (${c.sub.replace('Change from last week: ', '')} from last week)`))
    && data.rates.every((c) => copyLines.includes(`${c.title}: ${c.value} — ${c.sub}`));
  const copyMatches = cardLinesOk && copyLines.includes(api.summary)
    && copyLines.includes('Dec 28, 2026 – Jan 3, 2027: 3 leads, 3 sent, 2 replies, 1 deal closed, $450.00 invoiced, $450.00 paid')
    && copyLines.includes('- Dana Plumbing: $349.00 · Unpaid for 20 days');
  rec('Copy the week as text copies the same numbers as the cards', copyMatches && /Week copied as text/.test(copy.toast), copy.toast + '; lines=' + copyLines.length);
  const before = await cdp.evalJs(`(async () => { const r = await window.rook.lrwWeekly(0); return r.review.fileName; })()`);
  await cdp.evalJs(`(() => { document.getElementById('lrwWeekSave').click(); return true; })()`);
  await sleep(500);
  let savedPath = '';
  try { savedPath = findSavedFile('/tmp/p56home', before); } catch (e) {}
  const savedText = savedPath ? fs.readFileSync(savedPath, 'utf8') : '';
  rec('Save as a file writes markdown into Rook documents', !!savedPath && savedText === api.markdown && savedText.includes('| Dec 28, 2026 – Jan 3, 2027 | 3 | 3 | 2 | 1 | $450.00 | $450.00 |'), savedPath || 'not found');

  // Needs jump: Open invoice on Dana Plumbing goes to the real Workshop invoice row.
  const jumped = await cdp.evalJs(`(async () => {
    const btn = [...document.querySelectorAll('.lrw-needs-go')].find((b) => b.dataset.target === 'unpaid:dana-plumbing');
    btn.click();
    await new Promise((r) => setTimeout(r, 500));
    const hit = document.querySelector('#workshopBody [data-jump="unpaid:dana-plumbing"]');
    return {
      workshopVisible: !document.getElementById('workshopView').classList.contains('hidden'),
      weekHidden: document.getElementById('lrwWeekView').classList.contains('hidden'),
      hit: !!hit,
      text: hit ? hit.innerText.slice(0, 160) : '',
      highlighted: hit ? hit.classList.contains('lrw-jump-hit') : false,
    };
  })()`);
  rec('needs button opens Workshop at the matching invoice row', jumped.workshopVisible && jumped.weekHidden && jumped.hit && jumped.highlighted && /Dana Plumbing/.test(jumped.text), JSON.stringify({ hit: jumped.hit, highlighted: jumped.highlighted }));

  // Back to This week for next-week / empty week.
  const hub2 = await openWeekViaHub(cdp);
  rec('This week opens again from Computer hub', !!hub2.row && await cdp.evalJs(`(() => !document.getElementById('lrwWeekView').classList.contains('hidden'))()`), '');
  // Last week through the real < button.
  await cdp.evalJs(`(() => { document.getElementById('lrwWeekPrev').click(); return true; })()`);
  await sleep(400);
  const prevView = await cdp.evalJs(`(() => ({ range: document.getElementById('lrwWeekRange')?.textContent || '', summary: document.getElementById('lrwWeekSummary')?.textContent || '', todayDisabled: document.getElementById('lrwWeekToday')?.disabled || false }))()`);
  rec('back one week with < shows last week real totals', prevView.range === 'Dec 21 – 27, 2026' && prevView.summary === '1 new lead, 1 reply, 0 deals closed, $0.00 invoiced, $0.00 paid.' && prevView.todayDisabled === false, prevView.range + ' / ' + prevView.summary);
  // > twice: back to current, then next (empty) week.
  await cdp.evalJs(`(() => { document.getElementById('lrwWeekNext').click(); return true; })()`);
  await sleep(350);
  await cdp.evalJs(`(() => { document.getElementById('lrwWeekNext').click(); return true; })()`);
  await sleep(500);
  const empty = await cdp.evalJs(`(() => {
    const w = document.getElementById('lrwWeekView');
    const cards = (sel) => [...w.querySelectorAll(sel + ' .lrw-week-card')].map((b) => ({ title: b.querySelector('.lrw-metric-title')?.textContent || '', value: b.querySelector('.lrw-metric-value')?.textContent || '', sub: b.querySelector('.lrw-metric-sub')?.textContent || '' }));
    return {
      range: document.getElementById('lrwWeekRange')?.textContent || '',
      summary: document.getElementById('lrwWeekSummary')?.textContent || '',
      emptyClass: document.getElementById('lrwWeekSummary')?.classList.contains('lrw-week-empty') || false,
      money: cards('.lrw-week-money'),
      rates: cards('.lrw-week-rates'),
      footer: w.querySelector('.lrw-week-table tbody tr')?.innerText || '',
    };
  })()`);
  rec('empty week says exactly No activity recorded this week.', empty.summary === 'No activity recorded this week.' && empty.emptyClass && empty.range === 'Jan 4 – 10, 2027', empty.range + ' / ' + empty.summary);
  rec('empty week cards show zeros, dash and Not enough data yet', empty.money[0].value === '$0.00' && empty.money[1].value === '$0.00' && empty.money[4].value === 'Not enough data yet' && empty.money[4].sub === 'No closed deals this week.' && empty.rates[0].value === '—' && empty.rates[0].sub === 'Not enough data yet — no emails or drafts sent yet.' && !empty.rates.some((c) => /NaN/.test(c.value + c.sub)), JSON.stringify(empty.rates.map((c) => [c.value, c.sub])));
  // Screenshot: empty week wide top.
  await cdp.evalJs(`(() => { const s = document.querySelector('#lrwWeekView .chat-scroll'); if (s) s.scrollTop = 0; return true; })()`);
  await sleep(200);
  await cdp.shot('week-empty-1280x800.png');

  // Jump to current week through the real button.
  await cdp.evalJs(`(() => { document.getElementById('lrwWeekToday').click(); return true; })()`);
  await sleep(450);
  const backCurrent = await cdp.evalJs(`(() => ({ summary: document.getElementById('lrwWeekSummary')?.textContent || '', disabled: document.getElementById('lrwWeekToday')?.disabled || false }))()`);
  rec('This week jumps back to the current week', backCurrent.summary === '3 new leads, 2 replies, 1 deal closed, $450.00 invoiced, $450.00 paid.' && backCurrent.disabled === true, backCurrent.summary);

  // Wide table / needs / export screenshot.
  await cdp.evalJs(`(() => { const card = document.querySelector('.lrw-week-table-card'); if (card) card.scrollIntoView({ block: 'start' }); return true; })()`);
  await sleep(350);
  await cdp.shot('week-table-1280x800.png');
  const wideWrap = await cdp.evalJs(`(() => {
    const wrap = document.querySelector('.lrw-week-table-wrap');
    const sc = document.querySelector('#lrwWeekView .chat-scroll');
    return { overflowX: wrap ? getComputedStyle(wrap).overflowX : '', clientWidth: wrap ? wrap.clientWidth : 0, scrollWidth: wrap ? wrap.scrollWidth : 0, docOverflow: document.documentElement.scrollWidth > window.innerWidth, pageScrollWidth: sc ? sc.scrollWidth : 0, pageClientWidth: sc ? sc.clientWidth : 0 };
  })()`);
  rec('wide table sits inside its card with no page overflow', wideWrap.overflowX === 'auto' && !wideWrap.docOverflow && wideWrap.pageScrollWidth <= wideWrap.pageClientWidth + 1, JSON.stringify(wideWrap));

  // Narrow 640 x 800: top of data week, empty week, table.
  await setSize(cdp, 640, 800);
  await cdp.evalJs(`(() => { const s = document.querySelector('#lrwWeekView .chat-scroll'); if (s) s.scrollTop = 0; return true; })()`);
  await sleep(350);
  const narrowTop = await cdp.evalJs(`(() => {
    const w = document.getElementById('lrwWeekView');
    const gridCols = getComputedStyle(w.querySelector('.lrw-week-grid')).gridTemplateColumns.split(' ').length;
    const range = document.getElementById('lrwWeekRange').getBoundingClientRect();
    return { gridCols, rangeLeft: range.left, rangeRight: range.right, innerWidth: window.innerWidth, docOverflow: document.documentElement.scrollWidth > window.innerWidth };
  })()`);
  rec('narrow week view fits the 640 width with 2-column cards', narrowTop.gridCols === 2 && narrowTop.rangeLeft >= 0 && narrowTop.rangeRight <= narrowTop.innerWidth && !narrowTop.docOverflow, JSON.stringify(narrowTop));
  await cdp.shot('week-data-640x800.png');

  await cdp.evalJs(`(() => { document.getElementById('lrwWeekNext').click(); return true; })()`);
  await sleep(450);
  const narrowEmpty = await cdp.evalJs(`(() => ({ summary: document.getElementById('lrwWeekSummary')?.textContent || '', docOverflow: document.documentElement.scrollWidth > window.innerWidth }))()`);
  rec('narrow empty week fits the screen and keeps the exact message', narrowEmpty.summary === 'No activity recorded this week.' && !narrowEmpty.docOverflow, narrowEmpty.summary);
  await cdp.evalJs(`(() => { const s = document.querySelector('#lrwWeekView .chat-scroll'); if (s) s.scrollTop = 0; return true; })()`);
  await sleep(200);
  await cdp.shot('week-empty-640x800.png');

  await cdp.evalJs(`(() => { document.getElementById('lrwWeekToday').click(); return true; })()`);
  await sleep(450);
  await cdp.evalJs(`(() => { const card = document.querySelector('.lrw-week-table-card'); if (card) card.scrollIntoView({ block: 'start' }); return true; })()`);
  await sleep(350);
  const narrowTable = await cdp.evalJs(`(() => {
    const wrap = document.querySelector('.lrw-week-table-wrap');
    const card = document.querySelector('.lrw-week-table-card');
    const table = document.querySelector('.lrw-week-table');
    const wr = wrap.getBoundingClientRect(); const cr = card.getBoundingClientRect(); const tr = table.getBoundingClientRect();
    return {
      overflowX: wrap ? getComputedStyle(wrap).overflowX : '', clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth,
      wrapLeft: wr.left, wrapRight: wr.right, cardRight: cr.right, tableRight: tr.right, innerWidth: window.innerWidth,
      docOverflow: document.documentElement.scrollWidth > window.innerWidth,
      rows: document.querySelectorAll('.lrw-week-table tbody tr').length,
    };
  })()`);
  rec('narrow 8-week table scrolls sideways inside its card, never off screen', narrowTable.overflowX === 'auto' && narrowTable.scrollWidth > narrowTable.clientWidth && narrowTable.wrapLeft >= 0 && narrowTable.wrapRight <= narrowTable.innerWidth && narrowTable.wrapRight <= narrowTable.cardRight + 1 && !narrowTable.docOverflow && narrowTable.rows === 8, JSON.stringify(narrowTable));
  await cdp.shot('week-table-640x800.png');

  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ when: new Date().toISOString(), checks: results.length, failed: results.filter((r) => !r.pass).length, results }, null, 2));
  console.log(`SUMMARY checks=${results.length} failed=${results.filter((r) => !r.pass).length}`);
  process.exit(results.some((r) => !r.pass) ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
