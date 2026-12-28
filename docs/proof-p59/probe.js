'use strict';
// Piece 59 look proof driver. Connects to the real Electron window on port 9342.
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function rec(name, pass, detail) { results.push({ name, pass: !!pass, detail: detail || '' }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); }
async function connectTo(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  ws.onmessage = (ev) => { const msg = JSON.parse(ev.data); if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 1200)); return r.result ? r.result.value : undefined; };
  const shot = async (file) => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64')); return file; };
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
  await sleep(400);
}
async function closeWhatsNew(cdp) {
  await cdp.evalJs(`(() => { const b = document.getElementById('whatsNewClose'); if (b) b.click(); const w = document.getElementById('whatsNewWrap'); if (w) w.classList.add('hidden'); return true; })()`);
  await sleep(150);
}
async function clickTab(cdp, view) {
  await cdp.evalJs(`(() => { const t = document.querySelector('.tab-btn[data-view="${view}"]'); if (!t) throw new Error('no tab ${view}'); t.click(); return true; })()`);
  await sleep(600);
}
async function openHubRow(cdp, area, key) {
  await clickTab(cdp, 'hub-' + area);
  const ok = await cdp.evalJs(`(() => { const r = [...document.querySelectorAll('#hubBody .hub-row')].find((x) => x.dataset.row === ${JSON.stringify(key)}); if (!r) return false; r.click(); return true; })()`);
  await sleep(800);
  return ok;
}
async function measure(cdp) {
  return cdp.evalJs(`(() => {
    const vis = [...document.querySelectorAll('.view')].find((v) => !v.classList.contains('hidden'));
    const rect = vis ? vis.getBoundingClientRect() : null;
    const overflowEls = [];
    const vw = window.innerWidth;
    if (vis) for (const x of vis.querySelectorAll('*')) {
      const r = x.getBoundingClientRect();
      if (r.width > 4 && r.height > 4 && r.right > vw + 2 && getComputedStyle(x).position !== 'fixed' && !x.closest('.lrw-table-scroll') && !x.closest('.lrw-report-table-wrap')) overflowEls.push((x.className || x.tagName) + ':' + Math.round(r.right));
    }
    return {
      view: vis ? vis.id : '',
      docOverflow: document.documentElement.scrollWidth > vw + 1,
      scrollWidth: document.documentElement.scrollWidth, innerWidth: vw,
      visWidth: rect ? Math.round(rect.width) : 0,
      overflowCount: overflowEls.length,
      overflowSample: overflowEls.slice(0, 5),
      cards: vis ? vis.querySelectorAll('.card,.p42-card,.hub-row,.lrw-week-card').length : 0,
      emptyStates: vis ? vis.querySelectorAll('.empty-state').length : 0,
      daySeps: vis ? vis.querySelectorAll('.day-sep').length : 0,
      botContacts: vis ? vis.querySelectorAll('.bot-contact').length : 0,
      chatHeader: document.getElementById('chatHeaderName')?.textContent || '',
      noteRows: vis ? vis.querySelectorAll('.step-row.note-row').length : 0,
      rawButtons: vis ? [...vis.querySelectorAll('.note-raw-btn')].map((b) => b.textContent) : [],
    };
  })()`);
}
async function main() {
  const cdp = await mainTarget();
  await closeWhatsNew(cdp);
  const sizes = [[1280, 800], [640, 800]];
  const screens = [
    ['chat', async () => { await clickTab(cdp, 'chat'); await cdp.evalJs(`(() => { addStep('', 'running', { note: 'Reading the pipeline and drafting a follow-up in your voice...', raw: 'tool search' }); return true; })()`); await sleep(200); }],
    ['bots', async () => { await clickTab(cdp, 'hub-bots'); }],
    ['options', async () => { await clickTab(cdp, 'hub-computer'); }],
    ['approvals', async () => { await clickTab(cdp, 'hub-approvals'); }],
    ['settings', async () => { await clickTab(cdp, 'hub-settings'); }],
    ['dashboard', async () => { await openHubRow(cdp, 'computer', 'dashboard'); }],
    ['this-week', async () => { await openHubRow(cdp, 'computer', 'week'); }],
    ['client-report', async () => { await openHubRow(cdp, 'computer', 'report'); }],
    ['vault', async () => { await openHubRow(cdp, 'computer', 'vault'); }],
    ['library', async () => { await openHubRow(cdp, 'computer', 'library'); }],
  ];
  for (const [w, h] of sizes) {
    await setSize(cdp, w, h);
    for (const [name, go] of screens) {
      await go();
      await sleep(350);
      const m = await measure(cdp);
      const file = `${name}-${w}x${h}.png`;
      await cdp.shot(file);
      const ok = !m.docOverflow && m.overflowCount === 0 && m.visWidth > 0;
      rec(`${name} ${w}x${h} fits`, ok, JSON.stringify(m));
      if (name === 'chat') rec(`chat ${w}x${h} header + day separators + note + raw icon`, m.chatHeader === 'Rook' && m.daySeps >= 1 && m.noteRows >= 1 && m.rawButtons.includes('...'), JSON.stringify(m));
      if (name === 'bots') rec(`bots ${w}x${h} contact list`, m.botContacts >= 4, JSON.stringify(m));
    }
  }
  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`TOTAL ${results.length} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
