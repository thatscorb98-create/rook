'use strict';
// Piece 83 real two-instance proof orchestrator.
// Starts one real Electron desktop app, syncs it through the local /github sync channel,
// renames its real machine record to Corbin laptop, then runs the real phone APK proof.
// While the phone sends the handoff, this script watches the real desktop handoff card,
// captures desktop screenshots at 390x844 and 1280x800, and verifies the real file on disk.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p83');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const STATE_LOG = path.join(OUT, 'desktop-state.log');
const TMP = '/tmp/p83_desktop_proof';
const CDP_PORT = 9662;
const MOCK_PORT = 8765;
const DISPLAY = process.env.DISPLAY || ':99';
const SIZES = [[390, 844], [1280, 800]];
const FINAL_ANSWER = 'Saved handoff-proof.txt on Corbin laptop.';
const EXPECTED_TEXT = 'Made on the laptop by the handoff job.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = {
  ok: true,
  shots: [],
  layoutProblems: [],
  checks: {},
  info: {
    note: 'Real Electron desktop app and real Android release APK running at the same time, sharing only the local encrypted GitHub-contents sync channel. Local scripted model; no live provider.',
    cardStates: [],
  },
};

const electronPath = path.join(ROOT, 'desktop/node_modules/electron/dist/electron');
let child = null;
let phoneChild = null;
let cdp = null;
const logLines = [];

function appendLog(line) {
  const clean = String(line || '').replace(/\r$/, '');
  if (!clean.trim()) return;
  const stamped = `[${Date.now()}] ${clean}`;
  logLines.push(stamped);
  try { fs.appendFileSync(STATE_LOG, stamped + '\n'); } catch (e) { /* ignore */ }
  if (/HANDOFF|RookHandoff/i.test(clean)) console.log('DESKTOP LOG', clean.slice(0, 240));
}

function pipeLines(stream, sink, record = true) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (record) appendLog(line);
      if (sink) sink(line + '\n');
    }
  });
  stream.on('end', () => {
    if (buf.trim()) {
      if (record) appendLog(buf);
      if (sink) sink(buf + '\n');
    }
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

  // Proof-only: wait after seeing a handoff for this machine, so the phone's queued card is observable.
  const hsFile = path.join(appDir, 'src/lib/handoff-service.js');
  let hs = fs.readFileSync(hsFile, 'utf8');
  const dueLine = "        const due = this.handoffs().filter((h) => Handoffs.canTake(h, local.id, now));";
  if (!hs.includes(dueLine)) throw new Error('handoff due line not found in proof copy');
  hs = hs.replace(dueLine, dueLine + "\n        if (due.length && process.env.ROOK_PROOF_CLAIM_DELAY_MS) await new Promise((r) => setTimeout(r, Number(process.env.ROOK_PROOF_CLAIM_DELAY_MS) || 0));");
  fs.writeFileSync(hsFile, hs);
}

function copyCurrentDesktop(dest) {
  fs.cpSync(path.join(ROOT, 'desktop'), dest, { recursive: true, filter: (src) => path.basename(src) !== 'node_modules' });
  fs.symlinkSync(path.join(ROOT, 'desktop/node_modules'), path.join(dest, 'node_modules'), 'dir');
  patchProof(dest);
}

async function connectPage(urlPart, timeoutMs = 25000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes(urlPart));
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let seq = 0;
        const pending = new Map();
        ws.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.id && pending.has(m.id)) {
            const p = pending.get(m.id);
            pending.delete(m.id);
            m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
          }
        };
        const send = (method, params = {}) => new Promise((resolve, reject) => {
          const id = ++seq;
          pending.set(id, { resolve, reject });
          ws.send(JSON.stringify({ id, method, params }));
        });
        const evalJs = async (expression) => {
          const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
          if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 2000));
          return r.result ? r.result.value : undefined;
        };
        return { ws, send, evalJs, url: page.url };
      }
    } catch (e) { /* retry */ }
    await sleep(180);
  }
  throw new Error('CDP target not found: ' + urlPart);
}

async function waitFor(expr, ms = 25000) {
  const end = Date.now() + ms;
  let lastErr = '';
  while (Date.now() < end) {
    try {
      const v = await cdp.evalJs(expr);
      if (v) return v;
    } catch (e) { lastErr = String(e && e.message || e); }
    await sleep(220);
  }
  throw new Error('timeout waiting for: ' + expr + (lastErr ? ' | ' + lastErr : ''));
}

async function launch(appDir, config) {
  const homeDir = path.join(TMP, 'home');
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(path.join(homeDir, 'Documents'), { recursive: true });
  const configDir = path.join(config, 'Rook');
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(configDir, 'github.json'), JSON.stringify({ token: 'proof-local-token', login: 'proof-local' }, null, 2));
  const childEnv = {
    ...process.env,
    DISPLAY,
    HOME: homeDir,
    XDG_CONFIG_HOME: config,
    ROOK_UPDATE_CHECK: '0',
    ROOK_PROOF_KEEP_RUNS: '1',
    ROOK_HANDOFF_POLL_MS: '600',
    ROOK_PROOF_CLAIM_DELAY_MS: '12000',
    ROOK_GITHUB_API_BASE: `http://127.0.0.1:${MOCK_PORT}/github`,
    GOOGLE_GEMINI_API_KEY: 'proof-local-key',
    NVIDIA_API_KEY: 'proof-local-key',
    KITANI_API_KEY: '',
  };
  if (fs.existsSync('/tmp/xvfbroot/usr/lib/x86_64-linux-gnu')) {
    childEnv.LD_LIBRARY_PATH = '/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:/workspace/homes/c9c3a065e5805c71f09a5b12/tools/sysroot/usr/lib/x86_64-linux-gnu';
  }
  if (fs.existsSync('/tmp/p70_fonts.conf')) childEnv.FONTCONFIG_FILE = '/tmp/p70_fonts.conf';
  child = spawn(electronPath, [appDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu'], {
    cwd: appDir, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv,
  });
  pipeLines(child.stdout, null);
  pipeLines(child.stderr, null);
  child.on('exit', (code, sig) => appendLog(`electron exit code=${code} signal=${sig || ''}`));
  cdp = await connectPage('index.html', 30000);
  await waitFor(`typeof showView === 'function' && typeof window.rook === 'object' && typeof window.rook.init === 'function'`, 25000);
  await sleep(600);
}

async function closeApp() {
  if (!child) return;
  const c = child;
  child = null;
  try { c.kill('SIGTERM'); } catch (e) { /* ignore */ }
  await Promise.race([new Promise((res) => c.once('exit', res)), sleep(2500)]);
  try { c.kill('SIGKILL'); } catch (e) { /* ignore */ }
  await sleep(500);
}

async function closeWhatsNew() {
  for (let i = 0; i < 3; i++) {
    const open = await cdp.evalJs(`(()=>{const e=document.getElementById('whatsNewWrap'); return !!e && !e.classList.contains('hidden');})()`);
    if (!open) return;
    await cdp.evalJs(`(()=>{const b=document.getElementById('whatsNewClose'); if(b) b.click(); return true;})()`);
    await sleep(350);
  }
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const layoutCheckExpr = `(()=>{
  const problems = [];
  const view = document.querySelector('.view:not(.hidden)');
  if (!view) return ['no visible view'];
  const vw = window.innerWidth;
  if (document.documentElement.scrollWidth > vw + 1) problems.push('page scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
  if (document.body && document.body.scrollWidth > vw + 1) problems.push('body scrollWidth ' + document.body.scrollWidth + ' > ' + vw);
  const visible = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const label = (e) => e.id || (typeof e.className === 'string' ? e.className : '') || e.tagName;
  for (const e of view.querySelectorAll('.handoff-card, .handoff-state, .handoff-progress, .handoff-result, .handoff-machine, .handoff-files, .handoff-cancel, .handoff-retry-here, .handoff-retry-there, .job-card, .job-machine, .run-card, .lost-machine, .card, .bubble, button, input, select, .card-actions, .run-actions')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1) problems.push(label(e) + ' left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push(label(e) + ' right ' + Math.round(r.right) + ' > ' + vw);
  }
  for (const e of view.querySelectorAll('.handoff-card, .handoff-files, .handoff-result, .job-card, .run-card, .card, .card-actions')) {
    if (!visible(e)) continue;
    if (e.scrollWidth > e.clientWidth + 2) problems.push(label(e) + ' inner scrollWidth ' + e.scrollWidth + ' > ' + e.clientWidth);
  }
  return problems;
})()`;

async function shot(label) {
  await cdp.evalJs(`(()=>{ try { if (typeof showView === 'function') showView('chat'); } catch(e){} return true; })()`);
  await sleep(250);
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(550);
    await cdp.evalJs(`(()=>{ const e=document.querySelector('.handoff-card'); if(e) e.scrollIntoView({block:'center'}); return true; })()`);
    await sleep(220);
    const probs = await cdp.evalJs(layoutCheckExpr);
    if (Array.isArray(probs) && probs.length) {
      for (const p of probs) R.layoutProblems.push(`${label}-${w}x${h}: ${p}`);
    }
    const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(SHOTS, `${label}-${w}x${h}.png`);
    fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
    const dim = pngSize(file);
    R.shots.push({ name: `${label}-${w}x${h}.png`, w: dim.w, h: dim.h });
    if (dim.w !== w || dim.h !== h) throw new Error(`wrong shot size for ${label}: ${dim.w}x${dim.h}`);
    console.log('DESKTOP SHOT', label, `${w}x${h}`);
  }
}

const cardStateExpr = `(()=>{
  const c = document.querySelector('.handoff-card');
  if (!c) return null;
  const textOf = (sel) => { const e = c.querySelector(sel); return e ? String(e.textContent || '').trim() : ''; };
  return {
    text: String(c.textContent || '').replace(/\\s+/g, ' ').trim(),
    handoffId: c.getAttribute('data-handoff-id') || '',
    state: textOf('.handoff-state'),
    progress: textOf('.handoff-progress'),
    result: textOf('.handoff-result'),
    machine: textOf('.handoff-machine'),
    files: textOf('.handoff-files'),
    buttons: [...c.querySelectorAll('button')].map(b => String(b.textContent || '').trim()),
  };
})()`;

function findRealFile(dir) {
  if (!fs.existsSync(dir)) return '';
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const found = findRealFile(p);
      if (found) return found;
    } else if (ent.isFile() && ent.name === 'handoff-proof.txt') return p;
  }
  return '';
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  return res.json();
}

async function main() {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(TMP + '/home', { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f));
  fs.writeFileSync(STATE_LOG, '');

  const appDir = path.join(TMP, 'app');
  const config = path.join(TMP, 'config');
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(config, { recursive: true });
  copyCurrentDesktop(appDir);

  await launch(appDir, config);
  await closeWhatsNew();
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(900);
  await waitFor(`(async()=>{ const s=await window.rook.machines(); return !!(s && s.rows && s.rows.length && (s.currentId || s.rows.find(r=>r.current))); })()`, 25000);
  const before = await cdp.evalJs(`(async()=>{ const s=await window.rook.machines(); const own=(s.rows||[]).find(r=>r.current)||(s.rows||[]).find(r=>r.id===s.currentId); return { id: own && own.id, name: own && own.name, rows: (s.rows||[]).map(r=>({id:r.id,name:r.name,current:r.current})) }; })()`);
  R.info.desktopMachineBefore = before;
  if (!before || !before.id) throw new Error('desktop local machine id missing: ' + JSON.stringify(before));
  const rename = await cdp.evalJs(`window.rook.machineRename(${JSON.stringify(before.id)}, 'Corbin laptop')`);
  R.info.renameResult = rename;
  await waitFor(`(async()=>{ const s=await window.rook.machines(); const own=(s.rows||[]).find(r=>r.current)||(s.rows||[]).find(r=>r.id===s.currentId); return !!own && own.name === 'Corbin laptop'; })()`, 15000);
  await cdp.evalJs(`window.rook.syncNow().then(()=>true)`);
  // Wait until the encrypted machines sync file exists on the local GitHub-contents channel.
  const syncEnd = Date.now() + 25000;
  let machineSynced = false;
  while (Date.now() < syncEnd) {
    const st = await getJson(`http://127.0.0.1:${MOCK_PORT}/state`);
    if ((st.files || []).some((f) => f.includes('machines'))) { machineSynced = true; break; }
    await sleep(400);
  }
  if (!machineSynced) throw new Error('desktop machine record did not reach local sync channel');
  await sleep(500);
  R.info.desktopMachine = await cdp.evalJs(`(async()=>{ const s=await window.rook.machines(); const own=(s.rows||[]).find(r=>r.current)||(s.rows||[]).find(r=>r.id===s.currentId); return { id: own.id, name: own.name, platform: own.platform, appVersion: own.appVersion }; })()`);
  console.log('DESKTOP READY machine', JSON.stringify(R.info.desktopMachine));

  // Run the real phone APK side while this real desktop app is up and syncing.
  phoneChild = spawn('python3', ['docs/proof-p83/run_phone_proof.py'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let phoneOut = '';
  pipeLines(phoneChild.stdout, (s) => { phoneOut += s; process.stdout.write('PHONE ' + s); }, false);
  pipeLines(phoneChild.stderr, (s) => { phoneOut += s; process.stderr.write('PHONE ' + s); }, false);
  let phoneExit = null;
  phoneChild.on('exit', (code, sig) => { phoneExit = { code, sig }; });

  let takenShot = false;
  let lastCardKey = '';
  while (!phoneExit) {
    try {
      const cs = await cdp.evalJs(cardStateExpr);
      if (cs && cs.text) {
        const key = cs.state + '|' + cs.progress + '|' + cs.result + '|' + cs.machine + '|' + cs.files;
        if (key !== lastCardKey) {
          lastCardKey = key;
          R.info.cardStates.push({ at: Date.now(), ...cs });
        }
        if (!takenShot && cs.text.includes('Taken from This phone')) {
          takenShot = true;
          await shot('handoff-taken');
        }
      }
    } catch (e) { /* card may re-render while polling */ }
    await sleep(320);
  }
  if (!phoneExit || phoneExit.code !== 0) {
    throw new Error('phone proof failed with ' + JSON.stringify(phoneExit) + '\n' + phoneOut.slice(-2000));
  }
  const phoneResult = JSON.parse(fs.readFileSync(path.join(OUT, 'phone', 'phone-result.json'), 'utf8'));
  if (!phoneResult.ok) throw new Error('phone-result.json is not ok');
  R.info.phoneResultOk = true;
  R.checks.phoneResultOk = true;

  // Wait for the desktop card to show the complete returned handoff.
  await waitFor(`(()=>{ const c=document.querySelector('.handoff-card'); return !!c && c.textContent.includes('Taken from This phone') && c.textContent.includes(${JSON.stringify(FINAL_ANSWER)}) && c.querySelector('.handoff-files') && c.querySelector('.handoff-files').textContent.includes('handoff-proof.txt'); })()`, 30000);
  await sleep(700);
  const card = await cdp.evalJs(cardStateExpr);
  R.checks.card = card;
  R.checks.cardText = card ? card.text : '';
  if (!card || !card.text.includes('Taken from This phone')) throw new Error('desktop card does not show it was taken from the phone: ' + JSON.stringify(card));
  if (!card.text.includes(FINAL_ANSWER)) throw new Error('desktop card final answer missing: ' + JSON.stringify(card));
  if (!card.files.includes('handoff-proof.txt')) throw new Error('desktop card file list missing real file: ' + JSON.stringify(card));

  const realFile = findRealFile(path.join(TMP, 'home'));
  if (!realFile) throw new Error('real handoff-proof.txt file was not created on the desktop disk under ' + path.join(TMP, 'home'));
  const content = fs.readFileSync(realFile, 'utf8');
  R.checks.realFilePath = realFile;
  R.checks.fileContent = content;
  R.checks.fileLineOnDesktop = card.files;
  if (content !== EXPECTED_TEXT) throw new Error('desktop file content mismatch: ' + JSON.stringify(content));
  if (!(card.files.includes(realFile) || card.text.includes(realFile))) throw new Error('desktop card does not list the real desktop path ' + realFile + ': ' + JSON.stringify(card));
  if (phoneResult.checks.realFilePath !== realFile) {
    throw new Error('phone card path does not match real desktop file path: phone=' + phoneResult.checks.realFilePath + ' disk=' + realFile);
  }
  R.checks.phoneRealFilePath = phoneResult.checks.realFilePath;
  if (!phoneResult.checks.finalAnswer.includes(FINAL_ANSWER) || !phoneResult.checks.finalAnswer.includes(realFile)) throw new Error('phone final answer mismatch: ' + phoneResult.checks.finalAnswer);

  if (!takenShot) { takenShot = true; await shot('handoff-taken'); }
  await shot('handoff-done');

  const stateLines = logLines.filter((l) => /\bHANDOFF\b|RookHandoff/.test(l));
  fs.writeFileSync(STATE_LOG, logLines.join('\n') + '\n');
  R.checks.stateLogLines = stateLines;
  if (stateLines.length < 2) throw new Error('desktop HANDOFF state log lines missing (got ' + stateLines.length + ')');

  const state = await getJson(`http://127.0.0.1:${MOCK_PORT}/state`);
  const events = state.events || [];
  const handoffEvents = events.filter((e) => e.kind === 'sync_put' || e.kind === 'sync_get' || e.kind === 'model_call');
  R.checks.syncAndModelEvents = handoffEvents.slice(-120);
  R.checks.desktopModelCalls = (state.modelCalls || []).filter((c) => String(c.channel || '').startsWith('desktop'));
  if (R.checks.desktopModelCalls.length < 2) throw new Error('desktop model calls missing');

  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0 && R.checks.phoneResultOk === true && R.checks.stateLogLines.length >= 2 && R.checks.realFilePath === phoneResult.checks.realFilePath;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  await closeApp();
  console.log('DESKTOP PROOF OK', R.shots.length, 'shots, layout problems', R.layoutProblems.length, 'file', realFile, 'stateLines', stateLines.length);
  process.exit(R.ok ? 0 : 1);
}

(async () => {
  try {
    await main();
  } catch (e) {
    console.error('DESKTOP PROOF FAILED', e && e.stack || e);
    try {
      fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e), cardStates: R.info.cardStates, layoutProblems: R.layoutProblems, logTail: logLines.slice(-120) }, null, 2));
      fs.writeFileSync(path.join(OUT, 'desktop-state.log'), logLines.join('\n') + '\n');
      if (cdp) {
        const card = await cdp.evalJs(cardStateExpr).catch(() => null);
        fs.writeFileSync(path.join(OUT, 'desktop-failure-card.json'), JSON.stringify(card, null, 2));
      }
    } catch (x) { /* ignore */ }
    try { if (phoneChild && phoneChild.exitCode == null) phoneChild.kill('SIGKILL'); } catch (x) { /* ignore */ }
    await closeApp();
    process.exit(1);
  }
})();
