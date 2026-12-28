'use strict';
// Piece 69b extra proof: long update-failure card at 640x800 stays inside the window with its actions pinned.
const fs = require('fs');
const path = require('path');
const SHOTS = path.join(process.cwd(), 'docs/proof-p69b/shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const list = await (await fetch('http://127.0.0.1:9585/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1500)); return r.result ? r.result.value : undefined; };
  const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); console.log('SHOT', name); };
  await evalJs(`window.rook.proofResize(640,800)`); await sleep(500);
  await evalJs(`(async()=>{ if (typeof mode!=='undefined' && mode!=='NORMAL') { await switchMode('NORMAL'); await new Promise(r=>setTimeout(r,600)); } if (typeof whatsNewState!=='undefined') { whatsNewState = { ...whatsNewState, show:false }; renderWhatsNew(); } const long = 'Could not check for updates: https://github.com/thatscorb98-create/rook/releases/download/v1.63.0/Rook-Setup-0.47.0.exe sha256 742f7dc549589d6696c93ec624d3f9ef282f6e32f1e9dff63c561fb1d03786754e926935a75836b3bc7f703959cb324ea7246c68f1e9dff63c561fb1d03786754. ' + 'Network timeout while reading the release feed. '.repeat(90); updateState = { available:false, phase:'check-error', error: long }; if (typeof updateDismissed!=='undefined') updateDismissed = false; renderUpdate(); return true; })()`);
  await sleep(500);
  await shot('update-failure-640x800.png');
  const m = await evalJs(`(()=>{ const w=document.getElementById('updateWrap'); const c=w.querySelector('.update-card'); const b=document.getElementById('updateBody'); const a=document.getElementById('updateActions'); const r=e=>{const x=e.getBoundingClientRect();return {top:Math.round(x.top),bottom:Math.round(x.bottom),left:Math.round(x.left),right:Math.round(x.right)}}; return { viewport:{w:innerWidth,h:innerHeight}, card:r(c), body:r(b), actions:r(a), cardFits:c.getBoundingClientRect().top>=0&&c.getBoundingClientRect().bottom<=innerHeight, actionsVisible:a.getBoundingClientRect().bottom<=innerHeight, bodyScrollable:b.scrollHeight>b.clientHeight+2, bodyScroll:{clientHeight:b.clientHeight,scrollHeight:b.scrollHeight}, longLineWrapped:b.scrollWidth<=b.clientWidth+1, pageNoHScroll:document.documentElement.scrollWidth<=innerWidth+1, buttonText:document.getElementById('updateBtn').textContent, actionText:a.textContent }; })()`);
  console.log(JSON.stringify(m, null, 2));
  await evalJs(`(()=>{ updateState = { available:false, phase:'' }; renderUpdate(); if (typeof whatsNewState!=='undefined') { whatsNewState = { ...whatsNewState, show:false }; renderWhatsNew(); } return true; })()`);
  fs.writeFileSync('/tmp/p69b_other_result.json', JSON.stringify(m, null, 2));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
