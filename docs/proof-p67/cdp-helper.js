'use strict';
const fs = require('fs');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = path.join(process.cwd(), 'docs/proof-p67/shots');
async function connect(port = 9364, match = 'index.html') {
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes(match));
  if (!page) throw new Error('target not found: ' + match + ' in ' + list.map((t) => t.url).join(', '));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1800)); return r.result ? r.result.value : undefined; };
  const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); console.log('SHOT', name); };
  const viewport = async (w, h) => { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(350); };
  return { ws, send, evalJs, shot, viewport, target: page };
}
async function targets(port = 9364) {
  return await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
}
async function closeWhatsNew(cdp) {
  await cdp.evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Close'&&x.offsetParent!==null); if(b){b.click(); return true;} return false;})()`);
}
async function showView(cdp, name) {
  await cdp.evalJs(`(()=>{ if (typeof showView === 'function') { showView(${JSON.stringify(name)}); return true; } return false; })()`);
  await sleep(800);
}
module.exports = { connect, targets, sleep, closeWhatsNew, showView, SHOTS };
