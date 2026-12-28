'use strict';
// Piece 60 Electron proof: real Electron window, local fake release feed, background download, hash verify, untouched data.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const OUT = __dirname;
const HOME = process.env.P60_HOME || '/tmp/p60home';
const APP_DATA = path.join(HOME, '.config', 'Rook');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function rec(name, pass, detail) { results.push({ name, pass: !!pass, detail: detail || '' }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); }
function sha(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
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
  await sleep(350);
}
async function state(cdp) {
  return cdp.evalJs(`(() => {
    const wrap = document.getElementById('updateWrap');
    const whats = document.getElementById('whatsNewWrap');
    return {
      mode: document.body.className,
      updateHidden: wrap ? wrap.classList.contains('hidden') : true,
      updateTitle: document.getElementById('updateTitle')?.textContent || '',
      updateLine: document.getElementById('updateLine')?.textContent || '',
      updateBtn: document.getElementById('updateBtn')?.textContent || '',
      updateError: document.getElementById('updateError')?.textContent || '',
      whatsHidden: whats ? whats.classList.contains('hidden') : true,
      whatsTitle: document.getElementById('whatsNewTitle')?.textContent || '',
      whatsNotes: [...document.querySelectorAll('#whatsNewList li')].map((x) => x.textContent),
      releaseBtn: document.getElementById('whatsNewRelease')?.textContent || '',
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
    };
  })()`);
}
async function main() {
  const memory = path.join(APP_DATA, 'memory.json');
  const sqlite = path.join(APP_DATA, 'sync', 'rook.db');
  const memBefore = sha(memory);
  const sqlBefore = sha(sqlite);
  const cdp = await mainTarget();
  // Wait for the automatic check and background download to finish.
  let st = null;
  for (let i = 0; i < 40; i++) {
    st = await state(cdp);
    if (st.updateLine.includes('downloaded and verified')) break;
    await sleep(400);
  }
  rec('auto check found 0.99.0 and background download verified', st.updateTitle === 'Rook 0.99.0 is ready' && st.updateLine.includes('downloaded and verified') && st.updateBtn === 'Update', JSON.stringify(st));
  const setup = path.join(APP_DATA, 'updates', 'Rook-Setup-0.99.0.exe');
  rec('setup downloaded into app folder and hash matches fake feed digest', fs.existsSync(setup) && sha(setup) === fs.readFileSync(path.join('/tmp/p60_feed_sha.txt'), 'utf8').trim(), setup);
  rec('memory.json untouched by check/download', sha(memory) === memBefore, memBefore);
  rec('SQLite file untouched by check/download', sha(sqlite) === sqlBefore, sqlBefore);

  // What's new card in Normal: hide only the update card for the screenshot.
  await cdp.evalJs(`(() => { document.getElementById('updateLaterBtn').click(); return true; })()`);
  await sleep(250);
  for (const [w, h] of [[1280, 800], [640, 800]]) {
    await setSize(cdp, w, h);
    st = await state(cdp);
    await cdp.shot(`whatsnew-normal-${w}x${h}.png`);
    rec(`whatsnew normal ${w}x${h} visible, notes + Close + Full release, fits`, !st.whatsHidden && st.whatsTitle.includes("What's new") && st.whatsNotes.length >= 3 && st.releaseBtn === 'Full release' && !st.docOverflow, JSON.stringify(st));
  }
  rec('whats-new title uses installed 0.37.0', st.whatsTitle.includes('0.37.0'), st.whatsTitle);

  // Update card in Normal: hide What's new, bring Update back.
  await cdp.evalJs(`(() => { document.getElementById('whatsNewClose').click(); updateDismissed = false; renderUpdate(); return true; })()`);
  await sleep(250);
  for (const [w, h] of [[1280, 800], [640, 800]]) {
    await setSize(cdp, w, h);
    st = await state(cdp);
    await cdp.shot(`update-normal-${w}x${h}.png`);
    rec(`update normal ${w}x${h} ready card visible and fits`, !st.updateHidden && st.updateTitle === 'Rook 0.99.0 is ready' && st.updateLine.includes('verified') && st.updateBtn === 'Update' && !st.docOverflow, JSON.stringify(st));
  }

  // Abliterated: cards must be hidden.
  await cdp.evalJs(`(() => { const b = document.getElementById('abliBtn'); if (b) b.click(); return true; })()`);
  await sleep(800);
  for (const [w, h] of [[1280, 800], [640, 800]]) {
    await setSize(cdp, w, h);
    st = await state(cdp);
    await cdp.shot(`cards-abliterated-${w}x${h}.png`);
    rec(`abliterated ${w}x${h} has no update or What's new card and fits`, st.updateHidden && st.whatsHidden && !st.docOverflow, JSON.stringify(st));
  }
  await cdp.evalJs(`(() => { const b = document.getElementById('normalBtn'); if (b) b.click(); return true; })()`);
  await sleep(600);

  // Recheck after abliterated does not change memory/db.
  rec('memory.json and SQLite still untouched after full flow', sha(memory) === memBefore && sha(sqlite) === sqlBefore, `${sha(memory)} ${sha(sqlite)}`);
  fs.writeFileSync(path.join(OUT, 'electron-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`TOTAL ${results.length} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
