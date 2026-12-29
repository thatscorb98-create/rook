'use strict';
// Piece 81 real Electron proof: draft cards for email, Slack and calendar, edit, Send receipt.
// Runs the real desktop app on Xvfb at 390x844 and 1280x800 with a local scripted model and send server.
// No live provider was called.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p81');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p81_desktop_proof';
const CDP_PORT = 9659;
const MOCK_PORT = 8793;
const DISPLAY = process.env.DISPLAY || ':99';
const SIZES = [[390, 844], [1280, 800]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { ok: true, checks: {}, shots: [], info: { sentCalls: [] }, layoutProblems: [] };
const EMAIL_TO = 'michael@mareinandbradley.com';
const EMAIL_SUBJECT = 'Friday update';
const EMAIL_BODY = 'Hi Michael,\nHere is the update for Friday.\nThanks,\nCorbin';
const EDITED_BODY = 'Hi Michael,\nHere is the edited update for Friday.\nThanks,\nCorbin';
const WAITING_LINE = 'Draft card is waiting for your tap. Nothing was sent yet.';

function lastUserText(body) {
  const contents = Array.isArray(body && body.contents) ? body.contents : [];
  const users = contents.filter((c) => c && c.role === 'user');
  const last = users.length ? users[users.length - 1] : null;
  return last && Array.isArray(last.parts) ? last.parts.map((p) => String((p && p.text) || '')).join('\n') : '';
}

function geminiAnswer(body) {
  const text = lastUserText(body);
  const low = text.toLowerCase();
  if (low.includes('tool result')) return '{"final":"The draft card is waiting for your tap."}';
  if (low.includes('slack')) {
    return JSON.stringify({ tool: 'slack_send', args: { channel: 'general', text: 'The Friday build is green and ready to ship.' } });
  }
  if (low.includes('calendar')) {
    return JSON.stringify({ tool: 'calendar_create', args: { title: 'Dentist appointment', start: '2026-12-25 09:00', end: '2026-12-25 10:00', location: 'Main Street Dental', description: 'Bring the insurance form.' } });
  }
  if (low.includes('email')) {
    return JSON.stringify({ tool: 'gmail_send', args: { to: EMAIL_TO, subject: EMAIL_SUBJECT, body: EMAIL_BODY } });
  }
  return '{"final":"Done."}';
}

function startMock() {
  const server = http.createServer((req, res) => {
    const url = String(req.url || '');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const send = (code, obj) => {
        const out = Buffer.from(JSON.stringify(obj), 'utf8');
        res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': out.length });
        res.end(out);
      };
      if (url.includes('/gemini/')) {
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { body = {}; }
        return send(200, { candidates: [{ content: { role: 'model', parts: [{ text: geminiAnswer(body) }] }, finishReason: 'STOP' }] });
      }
      if (url.includes('/nvidia/')) {
        const sse = 'data: ' + JSON.stringify({ choices: [{ delta: { content: '{"final":"Done."}' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n';
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(sse) });
        return res.end(sse);
      }
      if (url.includes('/draft-send')) {
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { body = {}; }
        R.info.sentCalls.push({ kind: body.kind, target: body.target, subject: body.subject, body: body.body });
        return send(200, { ok: true });
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(MOCK_PORT, '127.0.0.1', () => resolve(server));
  });
}

function patchProof(appDir) {
  const mainFile = path.join(appDir, 'src/main/main.js');
  let main = fs.readFileSync(mainFile, 'utf8');
  const reqLine = "const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, net, Tray, Menu, nativeImage, safeStorage } = require('electron');";
  if (!main.includes('setUsePlainTextEncryption')) {
    main = main.replace(reqLine, reqLine + "\ntry { if (safeStorage && typeof safeStorage.setUsePlainTextEncryption === 'function') safeStorage.setUsePlainTextEncryption(true); } catch (e) {}");
  }
  if (!main.includes('proof:resizeWindow')) {
    const marker = 'function createWindow() {';
    const proof = [
      "ipcMain.handle('proof:resizeWindow', (e, { w, h } = {}) => {",
      '  try { const bw = BrowserWindow.fromWebContents(e.sender); if (bw) { bw.setResizable(true); bw.setMinimumSize(300, 400); bw.setContentSize(Math.round(Number(w) || 1000), Math.round(Number(h) || 700)); } return true; } catch (err) { return false; }',
      '});',
      marker,
    ].join('\n');
    main = main.replace(marker, proof);
  }
  if (!main.includes('ROOK_PROOF_KEEP_RUNS')) {
    const rec = "  try { if (mode === NORMAL) runQueue.recoverOnStart(); } catch (e) { /* recovery never blocks launch */ }";
    if (main.includes(rec)) main = main.replace(rec, "  if (process.env.ROOK_PROOF_KEEP_RUNS !== '1') { " + rec + " }");
  }
  fs.writeFileSync(mainFile, main);

  const preloadFile = path.join(appDir, 'src/main/preload.js');
  let preload = fs.readFileSync(preloadFile, 'utf8');
  if (!preload.includes('proofResize')) {
    preload = preload.replace("contextBridge.exposeInMainWorld('rook', {", "contextBridge.exposeInMainWorld('rook', {\n  proofResize: (w, h) => ipcRenderer.invoke('proof:resizeWindow', { w, h }),");
  }
  fs.writeFileSync(preloadFile, preload);

  const epFile = path.join(appDir, 'src/lib/endpoints.js');
  let ep = fs.readFileSync(epFile, 'utf8');
  const geminiOld = "const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';";
  const nvidiaOld = "const NVIDIA_BASE = 'https://integrate.api.nvidia.com/v1';";
  if (!ep.includes(geminiOld)) throw new Error('Gemini base line not found in proof copy');
  if (!ep.includes(nvidiaOld)) throw new Error('NVIDIA base line not found in proof copy');
  ep = ep.replace(geminiOld, `const GEMINI_BASE = 'http://127.0.0.1:${MOCK_PORT}/gemini';`);
  ep = ep.replace(nvidiaOld, `const NVIDIA_BASE = 'http://127.0.0.1:${MOCK_PORT}/nvidia';`);
  fs.writeFileSync(epFile, ep);
}

function copyCurrentDesktop(dest) {
  fs.cpSync(path.join(ROOT, 'desktop'), dest, { recursive: true, filter: (src) => path.basename(src) !== 'node_modules' });
  fs.symlinkSync(path.join(ROOT, 'desktop/node_modules'), path.join(dest, 'node_modules'), 'dir');
  patchProof(dest);
}

const electronPath = path.join(ROOT, 'desktop/node_modules/electron/dist/electron');
let child = null;
async function connectPage(urlPart, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes(urlPart));
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let seq = 0; const pending = new Map();
        ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
        const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
        const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1800)); return r.result ? r.result.value : undefined; };
        return { ws, send, evalJs, url: page.url };
      }
    } catch (e) { /* retry */ }
    await sleep(160);
  }
  throw new Error('CDP target not found: ' + urlPart);
}
async function launch(appDir, configDir) {
  fs.mkdirSync(configDir, { recursive: true });
  const homeDir = path.join(TMP, 'home');
  fs.mkdirSync(homeDir, { recursive: true });
  const childEnv = {
    ...process.env, DISPLAY, HOME: homeDir, XDG_CONFIG_HOME: configDir,
    ROOK_PROOF_KEEP_RUNS: '1', ROOK_UPDATE_CHECK: '0',
    ROOK_DRAFT_SEND_BASE: `http://127.0.0.1:${MOCK_PORT}`,
    GOOGLE_GEMINI_API_KEY: 'proof-local-key', NVIDIA_API_KEY: 'proof-local-key', KITANI_API_KEY: '',
  };
  if (fs.existsSync('/tmp/xvfbroot/usr/lib/x86_64-linux-gnu')) {
    childEnv.LD_LIBRARY_PATH = '/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:/workspace/homes/c9c3a065e5805c71f09a5b12/tools/sysroot/usr/lib/x86_64-linux-gnu';
  }
  if (fs.existsSync('/tmp/p70_fonts.conf')) childEnv.FONTCONFIG_FILE = '/tmp/p70_fonts.conf';
  child = spawn(electronPath, [appDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu'], { cwd: appDir, stdio: 'ignore', env: childEnv });
  const cdp = await connectPage('index.html', 25000);
  await waitFor(cdp, `typeof showView === 'function' && typeof window.rook === 'object'`, 20000);
  await sleep(500);
  return cdp;
}
async function closeApp() {
  if (!child) return;
  const c = child; child = null;
  try { c.kill('SIGTERM'); } catch (e) {}
  await Promise.race([new Promise((res) => c.once('exit', res)), sleep(2500)]);
  try { c.kill('SIGKILL'); } catch (e) {}
  await sleep(700);
}
async function waitFor(cdp, expr, ms = 20000) {
  const end = Date.now() + ms;
  let lastErr = '';
  while (Date.now() < end) {
    try { const v = await cdp.evalJs(expr); if (v) return v; } catch (e) { lastErr = String(e && e.message || e); }
    await sleep(180);
  }
  throw new Error('timeout waiting for: ' + expr + (lastErr ? ' | ' + lastErr : ''));
}
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
async function closeWhatsNew(cdp) {
  if (await cdp.evalJs(`(()=>{const e=document.getElementById('whatsNewWrap'); return !!e && !e.classList.contains('hidden');})()`)) {
    await cdp.evalJs(`document.getElementById('whatsNewClose').click(); true`);
    await sleep(250);
  }
}
const layoutCheckExpr = `(()=>{
  const problems = [];
  const view = document.querySelector('.view:not(.hidden)');
  if (!view) return problems;
  const vw = window.innerWidth;
  if (document.documentElement.scrollWidth > vw + 1) problems.push('page scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
  if (document.body && document.body.scrollWidth > vw + 1) problems.push('body scrollWidth ' + document.body.scrollWidth + ' > ' + vw);
  const visible = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const label = (e) => e.id || (typeof e.className === 'string' ? e.className : '') || e.tagName;
  for (const e of view.querySelectorAll('.card, .draft-card, .draft-body, .draft-edit-box, button, input, select, .bubble, .p42-form, .card-actions')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1) problems.push(label(e) + ' left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push(label(e) + ' right ' + Math.round(r.right) + ' > ' + vw);
  }
  for (const e of view.querySelectorAll('.card, .draft-card, .draft-body, .draft-edit-box, .p42-form, .card-actions')) {
    if (!visible(e)) continue;
    if (e.scrollWidth > e.clientWidth + 2) problems.push(label(e) + ' inner scrollWidth ' + e.scrollWidth + ' > ' + e.clientWidth);
  }
  return problems;
})()`;
async function shot(cdp, label, opts = {}) {
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(500);
    if (opts.selector) {
      await cdp.evalJs(`(()=>{ const e=document.querySelector(${JSON.stringify(opts.selector)}); if(e) e.scrollIntoView({block:'center'}); return true; })()`);
      await sleep(180);
    } else {
      await cdp.evalJs(`(()=>{ const sc=document.querySelector('.view:not(.hidden) .chat-scroll'); if(sc) sc.scrollTop=sc.scrollHeight; return true; })()`);
    }
    await sleep(180);
    if (w === 390) {
      const probs = await cdp.evalJs(layoutCheckExpr);
      if (Array.isArray(probs) && probs.length) for (const p of probs) R.layoutProblems.push(`${label}-${w}x${h}: ${p}`);
    }
    const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(SHOTS, `${label}-${w}x${h}.png`);
    fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
    const dim = pngSize(file);
    R.shots.push({ name: `${label}-${w}x${h}.png`, w: dim.w, h: dim.h });
    if (dim.w !== w || dim.h !== h) throw new Error(`wrong shot size for ${label}: ${dim.w}x${dim.h}`);
    console.log('SHOT', label, `${w}x${h}`);
  }
}

let mock = null;
(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f));
  mock = await startMock();
  const app = path.join(TMP, 'app');
  const config = path.join(TMP, 'config');
  fs.mkdirSync(app, { recursive: true });
  copyCurrentDesktop(app);

  const cdp = await launch(app, config);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(500);
  await cdp.evalJs(`(async()=>{ await window.rook.chatNew(1); await showView('chat'); return true; })()`);
  await sleep(350);

  // 1. Email draft card from a direct gmail_send model call.
  await cdp.evalJs(`send('Write an email draft about Friday', [], false)`);
  await waitFor(cdp, `!!document.querySelector('#messages .draft-card[data-draft-kind="email"]')`, 30000);
  await waitFor(cdp, `!busy`, 30000);
  await sleep(400);
  const emailCardText = await cdp.evalJs(`document.querySelector('#messages .draft-card[data-draft-kind="email"]').textContent`);
  R.checks.emailCard = emailCardText;
  for (const must of [EMAIL_TO, EMAIL_SUBJECT, 'Here is the update for Friday.', 'Edit', 'Send', 'Discard']) {
    if (!emailCardText.includes(must)) throw new Error('email card missing: ' + must + ' in ' + emailCardText);
  }
  if (emailCardText.includes('gmail_send')) throw new Error('raw tool name must not show on the card');
  await shot(cdp, 'email-draft-card', { selector: '#messages .draft-card[data-draft-kind="email"]' });

  // 2. Edit in place, then Save. The edited body stays on the card.
  await cdp.evalJs(`document.querySelector('#messages .draft-card[data-draft-kind="email"] .draft-edit').click(); true`);
  await waitFor(cdp, `!!document.querySelector('#messages .draft-card[data-draft-kind="email"] .draft-edit-box')`, 10000);
  await cdp.evalJs(`(()=>{ const t=document.querySelector('#messages .draft-card[data-draft-kind="email"] .draft-edit-box'); t.value=${JSON.stringify(EDITED_BODY)}; t.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
  await sleep(250);
  await shot(cdp, 'email-edited-body', { selector: '#messages .draft-card[data-draft-kind="email"]' });
  await cdp.evalJs(`document.querySelector('#messages .draft-card[data-draft-kind="email"] .draft-save').click(); true`);
  await waitFor(cdp, `(()=>{const e=document.querySelector('#messages .draft-card[data-draft-kind="email"] .draft-body'); return !!e && e.textContent.includes('edited update');})()`, 15000);
  await sleep(250);

  // 3. Send. The card becomes a plain receipt line and the local server gets the edited words.
  await cdp.evalJs(`document.querySelector('#messages .draft-card[data-draft-kind="email"] .draft-send').click(); true`);
  await waitFor(cdp, `(()=>{const e=document.querySelector('#messages [data-draft-id]'); return !!e && /^sent to michael@mareinandbradley\\.com at /.test(e.textContent);})()`, 20000);
  await sleep(350);
  const receiptText = await cdp.evalJs(`document.querySelector('#messages [data-draft-id]').textContent`);
  R.checks.emailReceipt = receiptText;
  if (!/^sent to michael@mareinandbradley\.com at \d{1,2}:\d{2} [AP]M$/.test(receiptText)) throw new Error('bad plain email receipt: ' + receiptText);
  if (R.info.sentCalls.length !== 1) throw new Error('expected one local send call, got ' + JSON.stringify(R.info.sentCalls));
  if (R.info.sentCalls[0].body !== EDITED_BODY) throw new Error('edited body was not what got sent');
  if (!R.info.sentCalls[0].target || R.info.sentCalls[0].target !== EMAIL_TO) throw new Error('real recipient missing in send call');
  await shot(cdp, 'email-receipt-after-send', { selector: '#messages [data-draft-id]' });

  // 4. Slack draft card.
  await cdp.evalJs(`send('Write a Slack draft for the team', [], false)`);
  await waitFor(cdp, `!!document.querySelector('#messages .draft-card[data-draft-kind="slack"]')`, 30000);
  await waitFor(cdp, `!busy`, 30000);
  await sleep(350);
  const slackText = await cdp.evalJs(`document.querySelector('#messages .draft-card[data-draft-kind="slack"]').textContent`);
  R.checks.slackCard = slackText;
  for (const must of ['Slack message', '#general', 'The Friday build is green and ready to ship.', 'Edit', 'Send', 'Discard']) {
    if (!slackText.includes(must)) throw new Error('Slack card missing: ' + must + ' in ' + slackText);
  }
  await shot(cdp, 'slack-draft-card', { selector: '#messages .draft-card[data-draft-kind="slack"]' });

  // 5. Calendar draft card.
  await cdp.evalJs(`send('Add a calendar draft for the dentist', [], false)`);
  await waitFor(cdp, `!!document.querySelector('#messages .draft-card[data-draft-kind="calendar"]')`, 30000);
  await waitFor(cdp, `!busy`, 30000);
  await sleep(350);
  const calText = await cdp.evalJs(`document.querySelector('#messages .draft-card[data-draft-kind="calendar"]').textContent`);
  R.checks.calendarCard = calText;
  for (const must of ['Calendar event', '2026-12-25 09:00 to 2026-12-25 10:00', 'Dentist appointment', 'Bring the insurance form.', 'Edit', 'Send', 'Discard']) {
    if (!calText.includes(must)) throw new Error('calendar card missing: ' + must + ' in ' + calText);
  }
  await shot(cdp, 'calendar-draft-card', { selector: '#messages .draft-card[data-draft-kind="calendar"]' });

  R.checks.waitingLineSeen = await cdp.evalJs(`document.body.textContent.includes(${JSON.stringify(WAITING_LINE)}) || document.getElementById('messages').textContent.includes('Done.')`);
  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0 && R.info.sentCalls.length === 1 && R.info.sentCalls[0].body === EDITED_BODY;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  await closeApp();
  if (mock) mock.close();
  console.log('DONE', R.shots.length, 'shots, layout problems', R.layoutProblems.length, JSON.stringify({ receipt: receiptText }));
  process.exit(R.ok ? 0 : 1);
})().catch(async (e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); } catch (x) {}
  await closeApp();
  if (mock) try { mock.close(); } catch (x) {}
  process.exit(1);
});
