'use strict';
const fs = require('fs');
const { spawnSync } = require('child_process');
const OUT = '/tmp/p62_shots';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect() {
  const list = await (await fetch('http://127.0.0.1:9362/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 800)); return r.result ? r.result.value : undefined; };
  const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + name, Buffer.from(s.data, 'base64')); console.log('SHOT', name); };
  const viewport = async (w, h) => { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(300); };
  return { ws, send, evalJs, shot, viewport };
}
async function closeWhatsNew(cdp) {
  await cdp.evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Close'&&x.offsetParent!==null); if(b){b.click(); return true;} return false;})()`);
}
async function sendPrompt(cdp, prompt) {
  await cdp.evalJs(`(()=>{const i=document.getElementById('input'); i.value=${JSON.stringify(prompt)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true;})()`);
}
async function chatText(cdp) { return await cdp.evalJs(`document.getElementById('chatScroll').innerText`); }
async function waitChat(cdp, needle, tries = 60) {
  for (let i = 0; i < tries; i++) { await sleep(400); const t = await chatText(cdp); if (t.includes(needle)) return t; }
  return await chatText(cdp);
}
async function showChat(cdp) { await cdp.evalJs(`document.querySelector('.tab-btn[data-view="chat"]').click(); true`); await sleep(350); }
async function showBots(cdp) { await cdp.evalJs(`document.querySelector('.tab-btn[data-view="hub-bots"]').click(); true`); await sleep(900); }
async function shotWidths(cdp, name, scrollSel) {
  for (const [w, h, tag] of [[1280, 800, '1280x800'], [640, 800, '640x800'], [390, 844, '390x844']]) {
    await cdp.viewport(w, h);
    if (scrollSel) await cdp.evalJs(`(()=>{const e=${scrollSel}; if(e){ e.scrollIntoView({block:'center'}); } return true;})()`);
    await sleep(250);
    await cdp.shot(name + '-' + tag + '.png');
  }
  await cdp.viewport(1280, 800);
}
(async () => {
  const cdp = await connect();
  await cdp.viewport(1280, 800);
  await sleep(800); await closeWhatsNew(cdp); await sleep(300);

  // 4. Fresh launch after quit: the interrupted card is visible with the exact plain line and button.
  let txt = await chatText(cdp);
  console.log('RELAUNCH CHAT:', txt.split('\n').slice(-10).join(' | '));
  fs.writeFileSync(OUT + '/chat-interrupted.txt', txt);
  await shotWidths(cdp, 'chat-interrupted', `document.querySelector('.run-card')`);
  await showBots(cdp);
  const botsStates = await cdp.evalJs(`document.querySelector('.page-column').innerText`);
  console.log('BOTS STATES:', botsStates.slice(0, 900).replace(/\n/g, ' | '));
  fs.writeFileSync(OUT + '/bots-states.txt', botsStates);
  await shotWidths(cdp, 'bots-states', `document.querySelector('.run-list')`);
  await showChat(cdp);

  // 5. Tap Run it again: retry starts a fresh row and finishes with a real answer.
  fs.writeFileSync('/tmp/p62_model_mode', 'finish');
  await cdp.evalJs(`(()=>{const b=document.querySelector('.run-retry-btn'); if(!b) return 'missing'; b.click(); return 'clicked';})()`);
  await waitChat(cdp, 'The retried run is done and the answer is 7.', 40);
  await sleep(600);
  txt = await chatText(cdp);
  console.log('RETRY CHAT:', txt.split('\n').slice(-8).join(' | '));
  fs.writeFileSync(OUT + '/chat-retried.txt', txt);
  await shotWidths(cdp, 'chat-retried', `document.querySelector('.run-status')`);

  // 6. Corrected tray proof: start run, hide window while it is still delaying, let it finish hidden, reopen.
  fs.writeFileSync('/tmp/p62_model_mode', 'normal');
  await sendPrompt(cdp, 'Tray proof: hide now and finish the run in the tray.');
  await sleep(600);
  await shotWidths(cdp, 'chat-running-tray', `document.getElementById('runStatusLine')`);
  await showBots(cdp);
  const botsRunText = await cdp.evalJs(`document.querySelector('.page-column').innerText`);
  console.log('BOTS RUNNING FINAL:', botsRunText.slice(0, 900).replace(/\n/g, ' | '));
  fs.writeFileSync(OUT + '/bots-running-final.txt', botsRunText);
  await shotWidths(cdp, 'bots-running-final', `document.querySelector('.run-list')`);
  await showChat(cdp);
  await cdp.evalJs(`window.close(); true`);
  console.log('HIDDEN TO TRAY');
  await sleep(11000);
  const electron = '/workspace/chats/c9c3a065e5805c71f09a5b12/repo46/desktop/node_modules/electron/dist/electron';
  spawnSync(electron, ['/tmp/p62_proof_app', '--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', HOME: '/tmp/p62home', FONTCONFIG_FILE: '/tmp/p59fonts.conf', LD_LIBRARY_PATH: '/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:/tmp/xvfbroot/lib/x86_64-linux-gnu', ROOK_SCRIPT_MODEL_BASE: 'http://127.0.0.1:9360/v1' }, timeout: 5000 });
  await sleep(1400);
  await closeWhatsNew(cdp);
  txt = await chatText(cdp);
  console.log('TRAY KEPT GOING:', txt.split('\n').slice(-12).join(' | '));
  fs.writeFileSync(OUT + '/chat-tray-kept-going.txt', txt);
  await shotWidths(cdp, 'chat-tray-kept-going', `document.querySelector('.run-status')`);
  await showBots(cdp);
  const botsFinal = await cdp.evalJs(`document.querySelector('.page-column').innerText`);
  fs.writeFileSync(OUT + '/bots-final.txt', botsFinal);
  await shotWidths(cdp, 'bots-final', `document.querySelector('.run-list')`);
  console.log('DONE SESSION 2');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
