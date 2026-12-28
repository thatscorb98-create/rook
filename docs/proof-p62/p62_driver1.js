'use strict';
const fs = require('fs');
const { spawnSync } = require('child_process');
const OUT = '/tmp/p62_shots';
fs.mkdirSync(OUT, { recursive: true });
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
  const viewport = async (w, h) => { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(350); };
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

  // 1. Tray continuation: start a slow run, hide window (tray), let it finish, reopen.
  await sendPrompt(cdp, 'Tray proof: check the tray run and give the answer.');
  await sleep(700);
  console.log('RUNNING CHAT 1:', (await chatText(cdp)).split('\n').slice(-6).join(' | '));
  await shotWidths(cdp, 'chat-running', `document.getElementById('runStatusLine')`);
  await showBots(cdp);
  console.log('BOTS RUNNING 1:', (await cdp.evalJs(`document.querySelector('.page-column').innerText`)).slice(0, 500).replace(/\n/g, ' | '));
  await shotWidths(cdp, 'bots-running', `document.querySelector('.run-list')`);
  await showChat(cdp);
  // hide to tray while the scripted provider is still delaying
  const hidden = await cdp.evalJs(`(()=>{ window.close(); return true; })()`);
  console.log('HIDDEN', hidden);
  await sleep(3200);
  // second instance focuses and shows the hidden window, like launching Rook again
  const electron = '/workspace/chats/c9c3a065e5805c71f09a5b12/repo46/desktop/node_modules/electron/dist/electron';
  spawnSync(electron, ['/tmp/p62_proof_app', '--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', HOME: '/tmp/p62home', FONTCONFIG_FILE: '/tmp/p59fonts.conf', LD_LIBRARY_PATH: '/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:/tmp/xvfbroot/lib/x86_64-linux-gnu', ROOK_SCRIPT_MODEL_BASE: 'http://127.0.0.1:9360/v1' }, timeout: 5000 });
  await sleep(1200);
  await closeWhatsNew(cdp);
  const trayText = await chatText(cdp);
  console.log('TRAY CHAT:', trayText.split('\n').slice(-8).join(' | '));
  fs.writeFileSync(OUT + '/chat-tray.txt', trayText);
  await shotWidths(cdp, 'chat-done-tray', `document.querySelector('.run-status')`);

  // 2. Needs you state.
  await sendPrompt(cdp, 'Needs you proof: check whether this needs my choice.');
  await waitChat(cdp, 'I need you to pick a day', 30);
  await sleep(500);
  const needText = await chatText(cdp);
  console.log('NEEDS CHAT:', needText.split('\n').slice(-6).join(' | '));
  fs.writeFileSync(OUT + '/chat-needs.txt', needText);
  await shotWidths(cdp, 'chat-needs', `document.querySelector('.run-status')`);

  // 3. Slow run for interrupted state; show running in chat and Bots at all widths.
  await sendPrompt(cdp, 'Interrupted proof: this run will be stopped when Rook closes.');
  await sleep(900);
  const runText = await chatText(cdp);
  console.log('RUNNING CHAT 2:', runText.split('\n').slice(-5).join(' | '));
  await shotWidths(cdp, 'chat-running-interrupted-proof', `document.getElementById('runStatusLine')`);
  await showBots(cdp);
  const botsRunText = await cdp.evalJs(`document.querySelector('.page-column').innerText`);
  console.log('BOTS TEXT:', botsRunText.slice(0, 700).replace(/\n/g, ' | '));
  fs.writeFileSync(OUT + '/bots-running.txt', botsRunText);
  await shotWidths(cdp, 'bots-running-all', `document.querySelector('.run-list')`);
  await showChat(cdp);

  // Trigger the same action as the real tray Quit item: isQuitting = true; app.quit().
  fs.writeFileSync('/tmp/p62_quit.flag', 'quit');
  await sleep(3500);
  console.log('DONE SESSION 1');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
