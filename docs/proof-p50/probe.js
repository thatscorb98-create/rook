'use strict';
// Piece 50 Electron proof driver. Connects to the real desktop window on port 9337.
// Uses a temporary proof-only workspace in /tmp; no sample data ships in the app.
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const WORKSPACE = '/tmp/p50_config/Rook/lrw/workspace.json';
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
    if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 700));
    return r.result ? r.result.value : undefined;
  };
  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
    return file;
  };
  return { send, evalJs, shot, ws };
}
async function mainTarget() {
  const list = await (await fetch('http://127.0.0.1:9337/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}

function seedWorkspace() {
  const Lrw = require('/workspace/chats/c9c3a065e5805c71f09a5b12/repo46/desktop/src/lib/lrw');
  const now = Date.now();
  const H = 60 * 60 * 1000;
  const D = 24 * H;
  const rows = [
    ['lead_found', now - 1 * H, 'Alpha Barbershop'],
    ['demo_built', now - 50 * 60 * 1000, 'Alpha Barbershop'],
    ['demo_sent', now - 55 * 60 * 1000, 'Alpha Barbershop'],
    ['email_sent', now - 50 * 60 * 1000, 'Alpha Barbershop'],
    ['message_sent', now - 45 * 60 * 1000, 'Alpha Barbershop'],
    ['reply_received', now - 40 * 60 * 1000, 'Alpha Barbershop', { sorter: 'interested', outcome: 'interested' }],
    ['call_made', now - 35 * 60 * 1000, 'Alpha Barbershop'],
    ['visit_made', now - 30 * 60 * 1000, 'Alpha Barbershop'],
    ['deal_won', now - 25 * 60 * 1000, 'Alpha Barbershop'],
    ['invoice_sent', now - 20 * 60 * 1000, 'Alpha Barbershop', { amountCents: 34900 }],
    ['invoice_paid', now - 15 * 60 * 1000, 'Alpha Barbershop', { amountCents: 34900, outcome: 'paid' }],
    ['run_ok', now - 10 * 60 * 1000, 'Rook'],
    ['run_failed', now - 5 * 60 * 1000, 'Rook', { outcome: 'failed' }],
    ['lead_found', now - 2 * D, 'Beta Lawn Care'],
    ['demo_sent', now - 2 * D + 60000, 'Beta Lawn Care'],
    ['lead_found', now - 10 * D, 'Gamma Auto Repair'],
    ['email_sent', now - 10 * D + 60000, 'Gamma Auto Repair'],
    ['reply_received', now - 10 * D + 120000, 'Gamma Auto Repair', { sorter: 'not_now', outcome: 'not_now' }],
    ['lead_found', now - 45 * D, 'Delta Bakery'],
    ['invoice_paid', now - 45 * D + 60000, 'Delta Bakery', { amountCents: 5000, outcome: 'paid' }],
    ['lead_found', now - 100 * D, 'Old Client'],
    ['run_ok', now - 100 * D + 60000, 'Rook'],
  ];
  const ws = Lrw.defaultWorkspace(now);
  ws.updatedAt = now + 1000;
  ws.events = rows.map((r, i) => ({
    id: `proof-${i + 1}`, at: r[1], bot: 'Rook', name: r[2], kind: r[0],
    outcome: (r[3] && r[3].outcome) || 'ok', amountCents: (r[3] && r[3].amountCents) || null,
    sorter: (r[3] && r[3].sorter) || '', ref: '',
  }));
  fs.mkdirSync(path.dirname(WORKSPACE), { recursive: true });
  fs.writeFileSync(WORKSPACE, JSON.stringify(ws, null, 2) + '\n', 'utf8');
}

(async () => {
  const c = await mainTarget();
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.evalJs('(() => { const b=document.querySelector("#whatsNewClose"); if (b && document.querySelector("#whatsNewWrap") && !document.querySelector("#whatsNewWrap").classList.contains("hidden")) b.click(); return true; })()');
  await sleep(400);
  const wait = async (expr, timeout = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await c.evalJs(expr)) return true;
      await sleep(150);
    }
    return false;
  };
  async function viewport(w, h) {
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
  }
  async function openDashboard() {
    await c.evalJs('(() => { const b=document.querySelector(\'.tab-btn[data-view="hub-computer"]\'); if (b) b.click(); return !!b; })()');
    await wait('!!document.querySelector("#hubBody .hub-row[data-row=dashboard]")');
    await c.evalJs('document.querySelector("#hubBody .hub-row[data-row=dashboard]").click(); true');
    await wait('!document.querySelector("#dashboardView").classList.contains("hidden") && !!document.querySelector("#dashboardBody .lrw-tabs")');
    await sleep(500);
  }
  async function overflow(sel) {
    return await c.evalJs(`(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      const bad = [];
      for (const el of document.querySelectorAll(${JSON.stringify(sel)})) {
        if (!vis(el) || el.closest('.hidden')) continue;
        const r = el.getBoundingClientRect();
        if (r.right > innerWidth + 1 || r.left < -1) bad.push((el.className || el.tagName) + ':' + Math.round(r.left) + '-' + Math.round(r.right));
      }
      return { w: innerWidth, h: innerHeight, docSW: document.documentElement.scrollWidth, bodySW: document.body.scrollWidth, bad: bad.slice(0, 10) };
    })()`);
  }
  async function shotPair(base, sel, scrollSel) {
    for (const [w, h] of [[1280, 800], [640, 800]]) {
      await viewport(w, h);
      if (scrollSel) { await c.evalJs(`(() => { const n=document.querySelector(${JSON.stringify(scrollSel)}); if (n) n.scrollIntoView({ block: 'start' }); window.scrollTo(0, 0); return true; })()`); await sleep(300); }
      else { await c.evalJs('window.scrollTo(0, 0); true'); await sleep(200); }
      const ov = await overflow(sel);
      rec(`${base} ${w}x${h} has no horizontal overflow`, ov.bad.length === 0 && ov.docSW <= ov.w + 1, JSON.stringify(ov));
      const inner = await c.evalJs('JSON.stringify({w:innerWidth,h:innerHeight})');
      rec(`${base} viewport is ${w}x${h}`, inner === JSON.stringify({ w, h }), inner);
      await c.shot(`${base}-${w}x${h}.png`);
    }
    await viewport(1280, 800);
  }
  await viewport(1280, 800);
  await openDashboard();

  // 1. Empty event log.
  const emptyText = await c.evalJs('document.querySelector("#dashboardBody .lrw-empty") ? document.querySelector("#dashboardBody .lrw-empty").textContent.trim() : ""');
  rec('empty dashboard shows the exact line', emptyText === 'No LRW activity yet. Run something and it will show here.', emptyText);
  const emptyCounts = await c.evalJs('JSON.stringify({ metrics: document.querySelectorAll("#dashboardBody .lrw-metric").length, canvases: document.querySelectorAll("#dashboardBody canvas").length, tabs: document.querySelectorAll("#dashboardBody .lrw-tab").length })');
  rec('empty dashboard has no fake numbers, graphs or cards', JSON.parse(emptyCounts).metrics === 0 && JSON.parse(emptyCounts).canvases === 0 && JSON.parse(emptyCounts).tabs === 4, emptyCounts);
  await shotPair('dashboard-empty', '#dashboardBody, #dashboardBody *');

  // 2. Real event log data in the proof workspace.
  seedWorkspace();
  await c.evalJs('document.querySelector(\'#dashboardBody .lrw-tab[data-period="30d"]\').click(); true');
  await wait('!!document.querySelector("#dashboardBody .lrw-summary")');
  await sleep(500);
  await c.evalJs('document.querySelector(\'#dashboardBody .lrw-tab[data-period="7d"]\').click(); true');
  await wait('document.querySelectorAll("#dashboardBody .lrw-graph").length === 5');
  await sleep(600);

  const topText = await c.evalJs('Array.from(document.querySelectorAll("#dashboardBody .lrw-summary .lrw-metric")).map(n => n.textContent.trim()).join(" | ")');
  rec('7 day top numbers match the event log', topText.includes('Leads found2') && topText.includes('Demos sent2') && topText.includes('Messages and emails sent2') && topText.includes('Replies1') && topText.includes('Interested replies1') && topText.includes('Calls1') && topText.includes('Visits1') && topText.includes('Deals won1') && topText.includes('Dollars invoiced$349.00') && topText.includes('Dollars paid$349.00'), topText);
  const ratesText = await c.evalJs('Array.from(document.querySelectorAll("#dashboardBody .lrw-rates .lrw-metric")).map(n => n.textContent.trim()).join(" | ")');
  rec('7 day rates match the event log', ratesText.includes('Reply rate50%') && ratesText.includes('Interested rate100%') && ratesText.includes('Close rate50%') && ratesText.includes('Dollars per lead$174.50'), ratesText);
  const changeText = await c.evalJs('document.querySelector("#dashboardBody .lrw-change-line").textContent.trim()');
  rec('what changed compares to the period before', changeText.includes('More LRW actions than the period before: 15 now, 3 before.'), changeText);
  const graphState = await c.evalJs(`(() => {
    const cs = Array.from(document.querySelectorAll('#dashboardBody .lrw-graph'));
    const painted = cs.map(cv => { const ctx = cv.getContext('2d'); const d = ctx.getImageData(0,0,cv.width,cv.height).data; let n=0; for (let i=3;i<d.length;i+=4) if (d[i]>0) n++; return n; });
    const titles = Array.from(document.querySelectorAll('#dashboardBody .lrw-graph-card h3')).map(h => h.textContent.trim());
    return JSON.stringify({ count: cs.length, painted, titles });
  })()`);
  const gs = JSON.parse(graphState);
  rec('five trend graphs render in the app', gs.count === 5 && gs.painted.every((n) => n > 100), graphState);
  rec('graph titles match phone order', JSON.stringify(gs.titles) === JSON.stringify(['Leads found over time', 'Demos and messages sent over time', 'Replies and interested replies over time', 'Deals and dollars over time', 'Runs ok against runs failed']), JSON.stringify(gs.titles));
  const topTabs = await c.evalJs('Array.from(document.querySelectorAll("#dashboardBody .lrw-tab")).map(x => x.textContent.trim()).join(",")');
  rec('period tabs match phone order', topTabs === 'Today,7 days,30 days,90 days', topTabs);
  await shotPair('dashboard-metrics', '#dashboardBody, #dashboardBody *');
  for (const [w, h] of [[1280, 800], [640, 800]]) {
    await viewport(w, h);
    await c.evalJs('(() => { const n=document.querySelector("#dashboardBody .lrw-graph-grid"); if (n) n.scrollIntoView({ block: "start" }); window.scrollTo(0, 0); return true; })()');
    await sleep(350);
    const ov = await overflow('#dashboardBody, #dashboardBody *');
    rec(`dashboard-graphs ${w}x${h} has no horizontal overflow`, ov.bad.length === 0 && ov.docSW <= ov.w + 1, JSON.stringify(ov));
    await c.shot(`dashboard-graphs-${w}x${h}.png`);
  }
  await viewport(1280, 800);
  await c.evalJs('window.scrollTo(0, 0); true');

  // 3. 30 days and 90 days load real period numbers.
  await c.evalJs('document.querySelector(\'#dashboardBody .lrw-tab[data-period="30d"]\').click(); true');
  await wait('!!document.querySelector("#dashboardBody .lrw-summary")');
  await sleep(400);
  const monthTop = await c.evalJs('Array.from(document.querySelectorAll("#dashboardBody .lrw-summary .lrw-metric")).map(n => n.textContent.trim()).join(" | ")');
  rec('30 day top numbers match the event log', monthTop.includes('Leads found3') && monthTop.includes('Replies2') && monthTop.includes('Dollars paid$349.00'), monthTop);
  await shotPair('dashboard-30d', '#dashboardBody, #dashboardBody *');
  await c.evalJs('document.querySelector(\'#dashboardBody .lrw-tab[data-period="90d"]\').click(); true');
  await sleep(500);
  const quarterTop = await c.evalJs('Array.from(document.querySelectorAll("#dashboardBody .lrw-summary .lrw-metric")).map(n => n.textContent.trim()).join(" | ")');
  rec('90 day top numbers match the event log', quarterTop.includes('Leads found4') && quarterTop.includes('Dollars paid$399.00'), quarterTop);

  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ results, generatedAt: new Date().toISOString() }, null, 2));
  console.log('WROTE results', results.length, 'failed', results.filter((r) => !r.pass).length);
  process.exit(results.some((r) => !r.pass) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
