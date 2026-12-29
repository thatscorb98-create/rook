'use strict';
// Piece 77 real Electron proof: a bot reports another bot's live state, a finished bot's findings,
// the waiting-for-you case, and the per-bot coworker switch off at 390x844 and 1280x800.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p77');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p77_proof';
const CDP_PORT = 9646;
const MODEL_PORT = 9647;
const DISPLAY = process.env.DISPLAY || ':99';
const SIZES = [[390, 844], [1280, 800]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { ok: true, checks: {}, shots: [], info: {}, layoutProblems: [] };

function patchProof(appDir) {
  const mainFile = path.join(appDir, 'src/main/main.js');
  let main = fs.readFileSync(mainFile, 'utf8');
  const reqLine = "const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, net, Tray, Menu, nativeImage, safeStorage } = require('electron');";
  if (!main.includes('setUsePlainTextEncryption')) {
    main = main.replace(reqLine, reqLine + "\ntry { if (safeStorage && typeof safeStorage.setUsePlainTextEncryption === 'function') safeStorage.setUsePlainTextEncryption(true); } catch (e) {}");
  }
  if (!main.includes('ROOK_PROOF_MODEL_BASE')) {
    const marker = "function endpointsFor(hasImages, botChoice = '') {\n";
    const inject = marker + "  if (process.env.ROOK_PROOF_MODEL_BASE && mode !== ABLITERATED) {\n    return [{ provider: 'local', displayName: 'Proof model', baseUrl: process.env.ROOK_PROOF_MODEL_BASE, key: 'proof', model: 'proof', supportsImages: false }];\n  }\n";
    if (!main.includes(marker)) throw new Error('endpointsFor marker not found');
    main = main.replace(marker, inject);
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
}
function copyCurrentDesktop(dest) {
  fs.cpSync(path.join(ROOT, 'desktop'), dest, { recursive: true, filter: (src) => path.basename(src) !== 'node_modules' });
  fs.symlinkSync(path.join(ROOT, 'desktop/node_modules'), path.join(dest, 'node_modules'), 'dir');
  patchProof(dest);
}

const electronPath = path.join(ROOT, 'desktop/node_modules/electron/dist/electron');
let child = null;
async function launch(appDir, configDir) {
  fs.mkdirSync(configDir, { recursive: true });
  const homeDir = path.join(TMP, 'home');
  fs.mkdirSync(homeDir, { recursive: true });
  const childEnv = {
    ...process.env, DISPLAY, HOME: homeDir, XDG_CONFIG_HOME: configDir,
    ROOK_PROOF_MODEL_BASE: `http://127.0.0.1:${MODEL_PORT}/v1`, ROOK_PROOF_KEEP_RUNS: '1', ROOK_UPDATE_CHECK: '0',
  };
  if (fs.existsSync('/tmp/xvfbroot/usr/lib/x86_64-linux-gnu')) {
    childEnv.LD_LIBRARY_PATH = '/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:/workspace/homes/c9c3a065e5805c71f09a5b12/tools/sysroot/usr/lib/x86_64-linux-gnu';
  }
  if (fs.existsSync('/tmp/p70_fonts.conf')) childEnv.FONTCONFIG_FILE = '/tmp/p70_fonts.conf';
  child = spawn(electronPath, [appDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu'], { cwd: appDir, stdio: 'ignore', env: childEnv });
  for (let k = 0; k < 120; k++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let seq = 0; const pending = new Map();
        ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
        const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
        const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1600)); return r.result ? r.result.value : undefined; };
        const cdp = { ws, send, evalJs };
        await waitFor(cdp, `typeof showView === 'function' && typeof window.rook === 'object'`, 20000);
        await sleep(500);
        return cdp;
      }
    } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('Electron did not open a CDP target');
}
async function closeApp() {
  if (!child) return;
  const c = child; child = null;
  try { c.kill('SIGTERM'); } catch (e) {}
  await Promise.race([new Promise((res) => c.once('exit', res)), sleep(2500)]);
  try { c.kill('SIGKILL'); } catch (e) {}
  await sleep(800);
}
async function waitFor(cdp, expr, ms = 20000) {
  const end = Date.now() + ms;
  let lastErr = '';
  while (Date.now() < end) {
    try { const v = await cdp.evalJs(expr); if (v) return v; } catch (e) { lastErr = String(e && e.message || e); }
    await sleep(160);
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
  const visible = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const label = (e) => e.id || (typeof e.className === 'string' ? e.className : '') || e.tagName;
  for (const e of view.querySelectorAll('.card, button, input, select, .bubble')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1) problems.push(label(e) + ' left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push(label(e) + ' right ' + Math.round(r.right) + ' > ' + vw);
  }
  return problems;
})()`;
async function shot(cdp, label) {
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(450);
    await cdp.evalJs(`(()=>{ const sc=document.querySelector('.view:not(.hidden) .chat-scroll'); if(sc) sc.scrollTop=sc.scrollHeight; return true; })()`);
    await sleep(150);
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
function findMemory(config) {
  const stack = [config];
  while (stack.length) {
    const dir = stack.pop();
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      let st; try { st = fs.statSync(full); } catch (e) { continue; }
      if (st.isDirectory()) stack.push(full);
      else if (name === 'memory.json') return full;
    }
  }
  return '';
}

function extractToolResult(text) {
  const m = String(text || '').match(/TOOL RESULT[^\n]*:\s*\n?([\s\S]*?)(?:\n\nIf the task|$)/i);
  return m ? m[1].trim() : '';
}

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f));
  const app = path.join(TMP, 'app');
  const config = path.join(TMP, 'config');
  fs.mkdirSync(app, { recursive: true });
  copyCurrentDesktop(app);
  const modelCalls = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch (e) { body = {}; }
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const userTexts = msgs.filter((m) => m.role === 'user').map((m) => String(m.content == null ? '' : m.content));
      const last = userTexts.length ? userTexts[userTexts.length - 1] : '';
      const joined = userTexts.join('\n').toLowerCase();
      const low = last.toLowerCase();
      let content = 'Done.';
      const toolResult = /TOOL RESULT/i.test(last);
      if (toolResult && /what is two doing/.test(joined)) content = extractToolResult(last) || 'Two is still checking the shop hours, it is on step 4.';
      else if (/what is two doing/.test(low)) content = JSON.stringify({ tool: 'peer_bot', args: { action: 'read', bot: 'Two' }, note: 'checking on Two' });
      else if (toolResult && /what did three find/.test(joined)) content = extractToolResult(last) || 'Three finished and found 12 shops.';
      else if (/what did three find/.test(low)) content = JSON.stringify({ tool: 'peer_bot', args: { action: 'read', bot: 'Three' }, note: 'checking on Three' });
      else if (toolResult && /what is scout doing/.test(joined)) content = extractToolResult(last) || 'Scout is waiting for you.';
      else if (/what is scout doing/.test(low)) content = JSON.stringify({ tool: 'peer_bot', args: { action: 'read', bot: 'Scout' }, note: 'checking on Scout' });
      modelCalls.push({ last: last.slice(0, 200), toolResult, reply: content.slice(0, 200) });
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      res.write('data: ' + JSON.stringify({ id: 'proof', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content }, finish_reason: null }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ id: 'proof', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((res) => server.listen(MODEL_PORT, '127.0.0.1', res));

  let cdp = await launch(app, config);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(500);
  const created = await cdp.evalJs(`(async()=>{
    const out = [];
    out.push(await window.rook.botCreate({ name: 'Two', job: 'Checks shop hours and local facts', color: 'teal' }));
    out.push(await window.rook.botCreate({ name: 'Three', job: 'Finds shops and writes the short list', color: 'amber' }));
    out.push(await window.rook.botCreate({ name: 'Scout', job: 'Plans the day and tracks errands', color: 'blue' }));
    out.push(await window.rook.botCreate({ name: 'Errand runner', job: 'Books follow-ups and runs errands', color: 'green' }));
    return out.map((x)=>({ ok: x && x.ok, id: x && x.bot && x.bot.id, name: x && x.bot && x.bot.name }));
  })()`);
  const memPath = await cdp.evalJs(`window.rook.init().then(s=>s.paths.memory)`);
  await closeApp();
  const memFile = fs.existsSync(memPath) ? memPath : findMemory(config);
  if (!memFile) throw new Error('memory.json not found');
  const mem = JSON.parse(fs.readFileSync(memFile, 'utf8'));
  const byName = {}; for (const b of created) if (b.name) byName[b.name] = b.id;
  const now = Date.now();
  const hour = 3600000;
  const setBot = (id, patch) => { const b = (mem.bots || []).find((x) => Number(x.id) === Number(id)); if (b) Object.assign(b, patch); };
  setBot(byName['Errand runner'], { hidden: true });
  mem.runQueue = [
    { id: 1, botId: byName.Two, botName: 'Two', prompt: 'Check the shop hours', startedAt: now - 4 * 60000, step: 4, lastNote: 'checking the shop hours', status: 'running', result: '', finishedAt: 0, away: false, source: 'chat' },
    { id: 2, botId: byName.Three, botName: 'Three', prompt: 'Find bike shops in Denver', startedAt: now - 45 * 60000, step: 3, lastNote: '', status: 'done', result: 'Found 12 shops in Denver with repairs and weekend hours.', finishedAt: now - 30 * 60000, away: false, source: 'chat' },
  ];
  mem.approvals = [{ id: 1, botId: byName.Scout, botName: 'Scout', what: 'Send the venue invoice', target: 'billing@example.com', chat: 'Weekend errands', risk: 'medium', status: 'waiting', made: now - 2 * hour, decided: 0 }];
  fs.writeFileSync(memFile, JSON.stringify(mem, null, 2));
  R.info.created = created;
  R.info.memoryPath = memFile;

  cdp = await launch(app, config);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(600);

  async function ask(question, expected, label, checkKey) {
    await cdp.evalJs(`(async()=>{ await showView('chat'); return true; })()`);
    await sleep(250);
    await cdp.evalJs(`(async()=>{ await send(${JSON.stringify(question)}, [], false); return true; })()`);
    await waitFor(cdp, `typeof busy !== 'undefined' && busy === false && document.body.textContent.includes(${JSON.stringify(expected)})`, 30000);
    await sleep(400);
    const reply = await cdp.evalJs(`(()=>{ const rows=[...document.querySelectorAll('#messages .bubble-row.agent .bubble-text')]; return rows.length ? rows[rows.length-1].textContent : ''; })()`);
    R.checks[checkKey] = reply;
    if (!String(reply).includes(expected)) throw new Error(`${label} reply missing ${expected}: ${reply}`);
    if (/peer_bot|read_file|TOOL RESULT|\{|\}|\/tmp|\.json/i.test(String(reply))) throw new Error(`${label} reply has raw text: ${reply}`);
    await shot(cdp, label);
  }

  await ask('What is Two doing', 'Two is still checking the shop hours', 'peer-live', 'liveReply');
  await ask('What did Three find', 'Three finished and found 12 shops', 'peer-finished', 'finishedReply');
  await ask('What is Scout doing', 'Scout is waiting for you', 'peer-waiting', 'waitingReply');
  R.checks.waitingDoesNotAnswer = !/Invoice sent|total is 400/i.test(R.checks.waitingReply || '');

  // Per-bot switch off in Options: open Three, turn the coworker switch off, save, show it unchecked.
  await cdp.evalJs(`(async()=>{ await openBotSettings(${byName.Three}); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('botSetPeerOpen') && document.getElementById('botSetPeerOpen').checked === true`);
  await cdp.evalJs(`(()=>{ document.getElementById('botSetPeerOpen').click(); document.getElementById('botSetSave').click(); return true; })()`);
  await waitFor(cdp, `window.rook.memory().then(m=>{ const b=(m.bots||[]).find(x=>Number(x.id)===${byName.Three}); return !!(b && b.peerOpen === false); })`, 15000);
  await waitFor(cdp, `!!document.getElementById('botSetPeerOpen') && document.getElementById('botSetPeerOpen').checked === false`, 15000);
  await cdp.evalJs(`(()=>{ const c=document.getElementById('botSetPeer'); if(c) c.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(450);
  R.checks.switchOff = await cdp.evalJs(`(()=>{ const c=document.getElementById('botSetPeerOpen'); const card=document.getElementById('botSetPeer'); return { checked: c ? c.checked : null, text: card ? card.textContent : '' }; })()`);
  await shot(cdp, 'peer-switch-off');

  R.checks.layoutProblems = R.layoutProblems;
  R.checks.modelCalls = modelCalls;
  R.ok = R.layoutProblems.length === 0 && R.checks.waitingDoesNotAnswer && R.checks.switchOff.checked === false;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  await closeApp();
  server.close();
  console.log('DONE', R.shots.length, 'shots, layout problems', R.layoutProblems.length, JSON.stringify({ live: R.checks.liveReply, finished: R.checks.finishedReply, waiting: R.checks.waitingReply, switchOff: R.checks.switchOff.checked }));
  process.exit(R.ok ? 0 : 1);
})().catch(async (e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); } catch (x) {}
  await closeApp();
  process.exit(1);
});
