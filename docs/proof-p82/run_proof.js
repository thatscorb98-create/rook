'use strict';
// Piece 82 real Electron proof: machine list, job card with its machine, and a lost-machine card.
// Runs the real desktop app on Xvfb at 390x844 and 1280x800.
// Two local scripted peers supply heartbeat records; no real second machine and no live provider were used.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p82');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p82_desktop_proof';
const CDP_PORT = 9660;
const MOCK_PORT = 8794;
const DISPLAY = process.env.DISPLAY || ':99';
const SIZES = [[390, 844], [1280, 800]];
const STALE_MS = 120000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { ok: true, checks: {}, shots: [], info: { peerMode: 'two local scripted peers only', runs: [] }, layoutProblems: [] };
let peerLost = false;

function lastUserText(body) {
  const contents = Array.isArray(body && body.contents) ? body.contents : [];
  const users = contents.filter((c) => c && c.role === 'user');
  const last = users.length ? users[users.length - 1] : null;
  return last && Array.isArray(last.parts) ? last.parts.map((p) => String((p && p.text) || '')).join('\n') : '';
}
function modelAnswer(body) {
  const text = lastUserText(body);
  const low = text.toLowerCase();
  if (low.includes('which machine')) return JSON.stringify({ final: 'This job is on This laptop.' });
  if (low.includes('weather')) return JSON.stringify({ final: 'It is sunny and 72 degrees.' });
  return JSON.stringify({ final: 'Done.' });
}
function peerRecords() {
  const now = Date.now();
  return [
    {
      id: 'laptop-corbin', name: 'Corbin laptop', platform: 'desktop', appVersion: '0.62.0',
      lastSeen: peerLost ? now - STALE_MS - 60000 : now, canLong: true, updatedAt: now,
    },
    {
      id: 'spare-tablet', name: 'Spare tablet', platform: 'phone', appVersion: '1.78.0',
      lastSeen: now - 10 * 60 * 1000, canLong: false, updatedAt: now - 10 * 60 * 1000,
    },
  ];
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
      if (url === '/peers' || url.startsWith('/peers?')) return send(200, { ok: true, now: Date.now(), peers: peerRecords() });
      if (url === '/peers/lost') {
        peerLost = true;
        return send(200, { ok: true, peers: peerRecords() });
      }
      if (url.includes('/gemini/')) {
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { body = {}; }
        return send(200, { candidates: [{ content: { role: 'model', parts: [{ text: modelAnswer(body) }] }, finishReason: 'STOP' }] });
      }
      if (url.includes('/nvidia/')) {
        const sse = 'data: ' + JSON.stringify({ choices: [{ delta: { content: '{"final":"Done."}' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n';
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(sse) });
        return res.end(sse);
      }
      if (url.includes('/draft-send')) return send(200, { ok: true });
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
    ROOK_MACHINE_PEERS_URL: `http://127.0.0.1:${MOCK_PORT}/peers`,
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
  for (const e of view.querySelectorAll('.card, .machine-row, .machine-list, .job-card, .job-machine, .run-card, .lost-machine, button, input, select, .bubble, .p42-form, .card-actions')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1) problems.push(label(e) + ' left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push(label(e) + ' right ' + Math.round(r.right) + ' > ' + vw);
  }
  for (const e of view.querySelectorAll('.card, .machine-row, .machine-list, .job-card, .run-card, .p42-form, .card-actions')) {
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
  await sleep(800);
  // Wait for the own heartbeat plus the two local scripted peers.
  await waitFor(cdp, `(async()=>{ const s=await window.rook.machines(); const ids=(s.rows||[]).map(r=>r.id); return ids.includes('laptop-corbin') && ids.includes('spare-tablet'); })()`, 20000);
  await sleep(1200);

  // 1. Machine list: This laptop, Corbin laptop reachable, Spare tablet stale and not offered.
  await cdp.evalJs(`showView('machines'); true`);
  await waitFor(cdp, `!!document.querySelector('.machine-row[data-machine-id="laptop-corbin"]') && !!document.querySelector('.machine-row[data-machine-id="spare-tablet"]')`, 15000);
  await sleep(500);
  const listText = await cdp.evalJs(`document.querySelector('.machine-list').textContent`);
  R.checks.machineList = listText;
  for (const must of ['This laptop', 'Corbin laptop', 'Spare tablet', 'Reachable now', 'Not reachable', 'Not offered for work while it is away.', 'Can run a long job now', 'Cannot run a long job right now']) {
    if (!listText.includes(must)) throw new Error('machine list missing: ' + must + ' in ' + listText);
  }
  const staleState = await cdp.evalJs(`(()=>{ const r=document.querySelector('.machine-row[data-machine-id="spare-tablet"]'); return { offered:r.dataset.offered, text:r.textContent, picks:document.querySelectorAll('[data-machine-pick]').length }; })()`);
  R.checks.staleTabletOffered = staleState.offered;
  if (staleState.offered !== 'false' || staleState.picks !== 0) throw new Error('stale machine must not be offered: ' + JSON.stringify(staleState));
  await shot(cdp, 'machine-list', { selector: '.machine-list' });

  // 2. Quick job card in chat with its machine line.
  // Start a clean chat and clear any earlier unrelated bubble before the Piece 82 job card shot.
  await cdp.evalJs(`(async()=>{ await window.rook.chatNew(1); renderChat([]); await showView('chat'); return true; })()`);
  await sleep(350);
  await cdp.evalJs(`send('Check the weather', [], false)`);
  await waitFor(cdp, `!!document.querySelector('#messages .job-card[data-prompt="Check the weather"] .job-machine')`, 30000);
  await waitFor(cdp, `!busy`, 30000);
  await sleep(500);
  const jobText = await cdp.evalJs(`document.querySelector('#messages .job-card[data-prompt="Check the weather"]').textContent`);
  const machineLine = await cdp.evalJs(`document.querySelector('#messages .job-card[data-prompt="Check the weather"] .job-machine').textContent`);
  R.checks.jobCard = jobText;
  R.checks.jobMachineLine = machineLine;
  for (const must of ['Check the weather', 'On This laptop', 'This laptop was picked because this job is quick.']) {
    if (!jobText.includes(must)) throw new Error('job card missing: ' + must + ' in ' + jobText);
  }
  await shot(cdp, 'job-card-machine', { selector: '#messages .job-card[data-prompt="Check the weather"]' });

  // 3. The scripted laptop peer goes away. The job on it stops and shows Retry here / Retry there.
  await fetch(`http://127.0.0.1:${MOCK_PORT}/peers/lost`, { method: 'POST' }).catch(() => null);
  await waitFor(cdp, `(()=>{ const c=document.querySelector('#messages .run-card.lost-machine'); return !!c && c.textContent.includes('Corbin laptop went away during this job. Nothing is running on either machine now.'); })()`, 20000);
  await waitFor(cdp, `(()=>{ const c=document.querySelector('#messages .run-card.lost-machine'); if(!c) return false; const t=c.querySelector('.run-retry-there'); const n=c.querySelector('.run-retry-note'); return !!t && t.disabled && !!n && n.textContent.includes('not reachable now'); })()`, 15000);
  await sleep(350);
  const lostState = await cdp.evalJs(`(()=>{ const cards=[...document.querySelectorAll('#messages .run-card.lost-machine')]; const c=cards[0]; return { count:cards.length, text:c.textContent, thereDisabled:c.querySelector('.run-retry-there').disabled, hereText:c.querySelector('.run-retry-here').textContent, thereText:c.querySelector('.run-retry-there').textContent, note:c.querySelector('.run-retry-note').textContent }; })()`);
  R.checks.lostCard = lostState.text;
  R.checks.lostCardCount = lostState.count;
  R.checks.retryThereDisabled = lostState.thereDisabled;
  R.checks.retryNote = lostState.note;
  if (lostState.count !== 1) throw new Error('expected one lost-machine card, got ' + lostState.count);
  if (!lostState.text.includes('On Corbin laptop') || lostState.hereText !== 'Retry here' || lostState.thereText !== 'Retry there' || !lostState.thereDisabled) {
    throw new Error('bad lost-machine card: ' + JSON.stringify(lostState));
  }
  R.info.runs = await cdp.evalJs(`window.rook.runs()`);
  const lostRuns = R.info.runs.filter((r) => r.machineLost && r.status === 'interrupted');
  if (lostRuns.length !== 1) throw new Error('expected one stopped lost run, got ' + lostRuns.length);
  if (R.info.runs.some((r) => r.prompt === 'Read the local files on the laptop' && (r.status === 'running' || r.status === 'queued'))) {
    throw new Error('lost job is still active');
  }
  await shot(cdp, 'lost-machine-retry', { selector: '#messages .run-card.lost-machine' });

  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0 && R.checks.staleTabletOffered === 'false' && R.checks.lostCardCount === 1 && R.checks.retryThereDisabled === true;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  await closeApp();
  if (mock) mock.close();
  console.log('DONE', R.shots.length, 'shots, layout problems', R.layoutProblems.length, JSON.stringify({ jobMachineLine: machineLine, lostCount: lostState.count }));
  process.exit(R.ok ? 0 : 1);
})().catch(async (e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); } catch (x) {}
  await closeApp();
  if (mock) try { mock.close(); } catch (x) {}
  process.exit(1);
});
