'use strict';
// Piece 87 desktop proof: real Electron app, real renderer + IPC, real routine storage.
// Captures Record button and the routine screen at 1280x800 and 390x800, checks no overlap,
// checks recording start/stop, edits through the app API, and checks the channel fence.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p87');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const STATE_LOG = path.join(OUT, 'desktop-state.log');
const TMP = '/tmp/p87_desktop_proof';
const CDP_PORT = 9687;
const DISPLAY = process.env.DISPLAY || ':98';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { ok: true, shots: [], layoutProblems: [], checks: {} };
const electronPath = path.join(ROOT, 'desktop/node_modules/electron/dist/electron');
let child = null;
let cdp = null;
let xvfb = null;
let W = 1280;
let H = 800;
const logLines = [];

function appendLog(line) {
  const clean = String(line || '').replace(/\r$/, '');
  if (!clean.trim()) return;
  const stamped = `[${Date.now()}] ${clean}`;
  logLines.push(stamped);
  try { fs.appendFileSync(STATE_LOG, stamped + '\n'); } catch (e) { /* ignore */ }
}
function pipeLines(stream) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) { appendLog(buf.slice(0, idx)); buf = buf.slice(idx + 1); }
  });
  stream.on('end', () => { if (buf.trim()) appendLog(buf); });
}
function patchProof(appDir) {
  const mainFile = path.join(appDir, 'src/main/main.js');
  let main = fs.readFileSync(mainFile, 'utf8');
  const reqLine = "const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, net, Tray, Menu, nativeImage, safeStorage } = require('electron');";
  if (!main.includes('setUsePlainTextEncryption')) main = main.replace(reqLine, reqLine + "\ntry { if (safeStorage && typeof safeStorage.setUsePlainTextEncryption === 'function') safeStorage.setUsePlainTextEncryption(true); } catch (e) {}");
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
  if (!preload.includes('proofResize')) preload = preload.replace("contextBridge.exposeInMainWorld('rook', {", "contextBridge.exposeInMainWorld('rook', {\n  proofResize: (w, h) => ipcRenderer.invoke('proof:resizeWindow', { w, h }),");
  fs.writeFileSync(preloadFile, preload);
}
function copyCurrentDesktop(dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'desktop'), dest, { recursive: true, filter: (src) => path.basename(src) !== 'node_modules' });
  fs.symlinkSync(path.join(ROOT, 'desktop/node_modules'), path.join(dest, 'node_modules'), 'dir');
  patchProof(dest);
}
async function connectPage(urlPart, timeoutMs = 30000) {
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
          if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
        };
        const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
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
    try { const v = await cdp.evalJs(expr); if (v) return v; } catch (e) { lastErr = String(e && e.message || e); }
    await sleep(200);
  }
  throw new Error('timeout waiting for: ' + expr + (lastErr ? ' | ' + lastErr : ''));
}
async function startXvfbIfNeeded() {
  if (process.env.DISPLAY) return;
  const bin = '/tmp/xvfbroot/usr/bin/Xvfb';
  if (!fs.existsSync(bin)) throw new Error('Xvfb not found at ' + bin);
  const env = { ...process.env, LD_LIBRARY_PATH: `/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:${process.env.LD_LIBRARY_PATH || ''}` };
  if (fs.existsSync('/tmp/p70_fonts.conf')) env.FONTCONFIG_FILE = '/tmp/p70_fonts.conf';
  xvfb = spawn(bin, [DISPLAY, '-screen', '0', '1400x900x24', '-nolisten', 'tcp', '-xkbdir', '/tmp/xvfbroot/usr/share/X11/xkb'], { env, stdio: 'ignore' });
  await sleep(1500);
}
async function launch(appDir, config) {
  const homeDir = path.join(TMP, 'home');
  fs.mkdirSync(path.join(homeDir, 'Documents'), { recursive: true });
  const childEnv = {
    ...process.env, DISPLAY, HOME: homeDir, XDG_CONFIG_HOME: config,
    ROOK_UPDATE_CHECK: '0', ROOK_PROOF_KEEP_RUNS: '1',
    GOOGLE_GEMINI_API_KEY: 'proof-local-key', NVIDIA_API_KEY: 'proof-local-key', KITANI_API_KEY: '',
  };
  if (fs.existsSync('/tmp/xvfbroot/usr/lib/x86_64-linux-gnu')) childEnv.LD_LIBRARY_PATH = `/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:${process.env.LD_LIBRARY_PATH || ''}`;
  if (fs.existsSync('/tmp/p70_fonts.conf')) childEnv.FONTCONFIG_FILE = '/tmp/p70_fonts.conf';
  child = spawn(electronPath, [appDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu'], { cwd: appDir, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv });
  pipeLines(child.stdout); pipeLines(child.stderr);
  child.on('exit', (code, sig) => appendLog(`electron exit code=${code} signal=${sig || ''}`));
  cdp = await connectPage('index.html', 35000);
  await waitFor(`typeof window.rook === 'object' && document.getElementById('recordBtn') && document.getElementById('brandIcon') && document.getElementById('brandIcon').innerHTML.length > 0`, 30000);
  await sleep(700);
}
async function closeApp() {
  if (child) {
    const c = child; child = null;
    try { c.kill('SIGTERM'); } catch (e) { /* ignore */ }
    await Promise.race([new Promise((res) => c.once('exit', res)), sleep(2500)]);
    try { c.kill('SIGKILL'); } catch (e) { /* ignore */ }
    await sleep(300);
  }
  if (xvfb) { try { xvfb.kill('SIGTERM'); } catch (e) { /* ignore */ } xvfb = null; }
}
async function closeWhatsNew() {
  for (let i = 0; i < 3; i++) {
    const open = await cdp.evalJs(`(()=>{const e=document.getElementById('whatsNewWrap'); return !!e && !e.classList.contains('hidden');})()`);
    if (!open) return;
    await cdp.evalJs(`(()=>{const b=document.getElementById('whatsNewClose'); if(b) b.click(); return true;})()`);
    await sleep(350);
  }
}
const layoutExpr = `(()=>{
  const problems = [];
  const vw = window.innerWidth, vh = window.innerHeight;
  if (document.documentElement.scrollWidth > vw + 1) problems.push('page scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
  if (document.body.scrollWidth > vw + 1) problems.push('body scrollWidth ' + document.body.scrollWidth + ' > ' + vw);
  function rect(sel) { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l:r.left, r:r.right, t:r.top, b:r.bottom, w:r.width, h:r.height, sw:e.scrollWidth, cw:e.clientWidth }; }
  function overlap(a, b) { return !(a.r <= b.l + 1 || a.l >= b.r - 1 || a.b <= b.t + 1 || a.t >= b.b - 1); }
  const rb = rect('#recordBtn'), rtb = rect('#routinesBtn'), comp = rect('#composer');
  if (!rb || !rtb) problems.push('record or routines button missing');
  else {
    for (const [n, r] of [['record', rb], ['routines', rtb]]) {
      if (r.l < -1 || r.r > vw + 1) problems.push(n + ' button outside viewport ' + Math.round(r.l) + '..' + Math.round(r.r));
      if (r.sw > r.cw + 2) problems.push(n + ' button text overflows');
      if (r.t < -1 || r.b > vh + 1) problems.push(n + ' button outside vertical viewport');
    }
    if (overlap(rb, rtb)) problems.push('record and routines buttons overlap');
    if (comp && overlap(rb, comp)) problems.push('record button overlaps composer');
    if (comp && overlap(rtb, comp)) problems.push('routines button overlaps composer');
  }
  const view = document.querySelector('.view:not(.hidden)');
  if (view && view.id === 'routinesView') {
    const cards = [...document.querySelectorAll('#routinesBody .p87-card')];
    if (!cards.length && !document.getElementById('p87Empty')) problems.push('no routine cards');
    let prev = -1;
    for (const card of cards) {
      const cr = card.getBoundingClientRect();
      if (cr.left < -1 || cr.right > vw + 1) problems.push('routine card outside viewport ' + Math.round(cr.left) + '..' + Math.round(cr.right));
      if (cr.top < prev - 1) problems.push('routine cards overlap');
      if (card.scrollWidth > card.clientWidth + 2) problems.push('routine card scrollWidth exceeds width');
      prev = cr.bottom;
      const acts = [...card.querySelectorAll('.p87-actions')];
      for (const row of acts) {
        const btns = [...row.querySelectorAll('button')].map(b => ({ b, r: b.getBoundingClientRect() }));
        for (let i = 0; i < btns.length; i++) {
          if (btns[i].r.left < -1 || btns[i].r.right > vw + 1) problems.push('routine button outside viewport');
          if (btns[i].b.scrollWidth > btns[i].b.clientWidth + 2) problems.push('routine button text overflows');
          for (let j = i + 1; j < btns.length; j++) if (overlap({ l:btns[i].r.left, r:btns[i].r.right, t:btns[i].r.top, b:btns[i].r.bottom }, { l:btns[j].r.left, r:btns[j].r.right, t:btns[j].r.top, b:btns[j].r.bottom })) problems.push('routine buttons overlap');
        }
      }
    }
    const notes = [...document.querySelectorAll('#routinesBody .p87-note')];
    if (notes.length < 2) problems.push('honest limit or approval note missing');
  }
  return problems;
})()`;
async function shot(label) {
  await cdp.evalJs(`(()=>{const t=document.getElementById('toast'); if(t) t.classList.add('hidden'); const v=document.querySelector('.view:not(.hidden)'); if(v) v.scrollTop=0; return true;})()`);
  await sleep(150);
  const probs = await cdp.evalJs(layoutExpr);
  if (Array.isArray(probs) && probs.length) for (const p of probs) R.layoutProblems.push(`${label}: ${p}`);
  const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(SHOTS, `${label}-${W}x${H}.png`);
  fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
  const b = fs.readFileSync(file);
  const dim = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  R.shots.push({ name: `${label}-${W}x${H}.png`, w: dim.w, h: dim.h });
  if (dim.w !== W || dim.h !== H) throw new Error(`wrong shot size for ${label}: ${dim.w}x${dim.h}`);
  console.log('DESKTOP SHOT', label, `${W}x${H}`);
}
async function resize(w, h) {
  W = w; H = h;
  await cdp.evalJs(`window.rook.proofResize(${w}, ${h}); true`);
  await sleep(650);
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(path.join(TMP, 'config', 'Rook'), { recursive: true });
  fs.mkdirSync(path.join(TMP, 'home', 'Documents'), { recursive: true });
  const appDir = path.join(TMP, 'app');
  copyCurrentDesktop(appDir);

  const M = require(path.join(ROOT, 'desktop/src/lib/memory'));
  const Routines = require(path.join(ROOT, 'desktop/src/lib/routines'));
  const store = new M.MemoryFile(path.join(TMP, 'config', 'Rook'));
  store.load();
  const mainMem = new M.MemoryService(store, { channelId: () => 1 });
  const courtRes = mainMem.createChannel('Court case', 'Only the contract and the hearing dates.');
  if (!courtRes.ok) throw new Error('could not create Court case');
  const courtId = courtRes.channel.id;
  const recordedFile = path.join(OUT, 'record.json');
  let steps;
  if (fs.existsSync(recordedFile)) {
    steps = JSON.parse(fs.readFileSync(recordedFile, 'utf8')).recorded || [];
  }
  if (!steps || !steps.length) {
    steps = [
      { tool: 'list_files', args: {}, result: 'notes.txt (31 bytes)', line: 'listing files' },
      { tool: 'read_file', args: { name: 'notes.txt' }, result: 'First note from the live proof.', line: 'reading the file notes.txt' },
    ];
  }
  const saved = mainMem.saveRoutine({ name: 'Read my notes file', description: 'Lists the files and reads the notes file', steps });
  if (!saved.ok) throw new Error('could not save routine: ' + JSON.stringify(saved));
  const routineId = saved.routine.id;
  // Edit step 2 through the app library so the screen shows edited input + asked-for prompt.
  mainMem.updateRoutine(routineId, { steps: Routines.editStepArgs(saved.routine, 1, { name: 'notes2.txt' }, { name: 'Which file should I read?' }).steps });
  R.checks.seeded = {
    botId: 1, courtId, routineId,
    mainRoutines: mainMem.listRoutines().map((r) => ({ id: r.id, name: r.name, channelId: r.channelId, steps: r.steps.length })),
    courtRoutines: new M.MemoryService(store, { channelId: () => courtId }).listRoutines().length,
  };

  await startXvfbIfNeeded();
  await launch(appDir, path.join(TMP, 'config'));
  await closeWhatsNew();
  await resize(1280, 800);
  await waitFor(`!!document.getElementById('recordBtn') && /Record/.test(document.getElementById('recordBtn').textContent||'')`, 15000);
  R.checks.recordButtonChat = await cdp.evalJs(`(()=>{const b=document.getElementById('recordBtn'), r=document.getElementById('routinesBtn'); return { record:b.textContent.trim(), routines:r.textContent.trim(), recording:b.getAttribute('aria-pressed') };})()`);
  await shot('chat-record-button');

  // Start and stop recording through the real button/IPC. No model run -> empty draft is not saved.
  await cdp.evalJs(`document.getElementById('recordBtn').click(); true`);
  await waitFor(`document.getElementById('recordBtn').getAttribute('aria-pressed') === 'true'`, 8000);
  R.checks.recordingActiveUi = await cdp.evalJs(`document.getElementById('recordBtn').textContent.trim()`);
  R.checks.recordingActiveApi = await cdp.evalJs(`(async()=>{const s=await window.rook.recordingStatus(); return { active:s.active, steps:(s.steps||[]).length, channelId:s.channelId };})()`);
  await shot('chat-recording-active');
  await cdp.evalJs(`document.getElementById('recordBtn').click(); true`);
  await waitFor(`document.getElementById('recordBtn').getAttribute('aria-pressed') === 'false'`, 8000);
  await sleep(300);
  R.checks.recordingAfterStop = await cdp.evalJs(`(async()=>{const s=await window.rook.recordingStatus(); return { active:s.active, steps:(s.steps||[]).length };})()`);

  // Open Routines screen in Main.
  await cdp.evalJs(`document.getElementById('routinesBtn').click(); true`);
  await waitFor(`!!document.getElementById('p87Routine-${routineId}')`, 12000);
  await sleep(300);
  R.checks.routineScreen = await cdp.evalJs(`(()=>{const b=document.getElementById('routinesBody').textContent||''; return { hasTitle:b.includes('Read my notes file'), hasStep1:b.includes('listing files'), hasStep2:b.includes('reading the file notes2.txt'), hasLimit:b.includes('A recorded routine is a fixed list of steps with fixed inputs'), hasApproval:b.includes('always need a fresh approval on replay'), stepCount:document.querySelectorAll('#p87Routine-${routineId} .p87-step').length, cards:document.querySelectorAll('#routinesBody .p87-card').length };})()`);
  await shot('routine-screen');

  // Channel fence: switch to Court case; Routines screen is empty there.
  await cdp.evalJs(`document.getElementById('channelBtn').click(); true`);
  await waitFor(`!!document.getElementById('p85Overlay') && !!document.getElementById('p85Row-${courtId}')`, 12000);
  await sleep(250);
  await cdp.evalJs(`document.getElementById('p85Row-${courtId}').click(); true`);
  await waitFor(`/Court case/.test(document.getElementById('channelBtn').textContent||'')`, 12000);
  await sleep(500);
  await cdp.evalJs(`document.getElementById('routinesBtn').click(); true`);
  await waitFor(`!!document.getElementById('p87Empty')`, 10000);
  await sleep(250);
  R.checks.courtScreen = await cdp.evalJs(`(()=>{const b=document.getElementById('routinesBody').textContent||''; return { empty:b.includes('No recorded routines in this channel yet'), hasMainRoutine:b.includes('Read my notes file'), cards:document.querySelectorAll('#routinesBody .p87-card').length };})()`);
  R.checks.courtApi = await cdp.evalJs(`(async()=>{const r=await window.rook.routinesList({botId:1}); return { channel:r.channel&&r.channel.name, count:(r.routines||[]).length };})()`);
  await shot('routine-screen-second-channel');

  // Back to Main, chat, resize to 390 and capture both screens without overlap.
  await cdp.evalJs(`document.getElementById('channelBtn').click(); true`);
  await waitFor(`!!document.getElementById('p85Overlay') && document.querySelectorAll('#p85Overlay .p85-row').length >= 2`, 12000);
  await sleep(250);
  await cdp.evalJs(`document.querySelector('#p85Overlay .p85-row[data-channel-id="1"]').click(); true`);
  await waitFor(`/Main/.test(document.getElementById('channelBtn').textContent||'')`, 12000);
  await sleep(400);
  await cdp.evalJs(`document.getElementById('p87Back').click(); true`);
  await waitFor(`!document.getElementById('chatView').classList.contains('hidden')`, 10000);
  await resize(390, 800);
  await sleep(400);
  R.checks.chat390 = await cdp.evalJs(`(()=>{const b=document.getElementById('recordBtn'); return { record:b.textContent.trim(), width:window.innerWidth };})()`);
  await shot('chat-record-button');
  await cdp.evalJs(`document.getElementById('routinesBtn').click(); true`);
  await waitFor(`!!document.getElementById('p87Routine-${routineId}')`, 12000);
  await sleep(300);
  await shot('routine-screen');

  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0
    && /Record/.test(R.checks.recordButtonChat && R.checks.recordButtonChat.record || '')
    && R.checks.recordingActiveApi && R.checks.recordingActiveApi.active === true
    && R.checks.recordingAfterStop && R.checks.recordingAfterStop.active === false && R.checks.recordingAfterStop.steps === 0
    && R.checks.routineScreen && R.checks.routineScreen.hasTitle && R.checks.routineScreen.hasStep1 && R.checks.routineScreen.hasStep2
    && R.checks.routineScreen.hasLimit && R.checks.routineScreen.hasApproval && R.checks.routineScreen.stepCount === 2
    && R.checks.courtScreen && R.checks.courtScreen.empty && !R.checks.courtScreen.hasMainRoutine && R.checks.courtScreen.cards === 0
    && R.checks.courtApi && R.checks.courtApi.count === 0
    && R.checks.seeded && R.checks.seeded.mainRoutines.length === 1 && R.checks.seeded.courtRoutines === 0
    && R.shots.length >= 6;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  fs.writeFileSync(STATE_LOG, `DESKTOP PROOF ${R.ok ? 'OK' : 'CHECK FAILED'} shots=${R.shots.length} layoutProblems=${R.layoutProblems.length}\n${logLines.join('\n')}\n`);
  await closeApp();
  console.log('DESKTOP PROOF', R.ok ? 'OK' : 'CHECK FAILED', R.shots.length, 'shots, layout problems', R.layoutProblems.length);
  if (!R.ok) console.log(JSON.stringify({ checks: R.checks, layoutProblems: R.layoutProblems }, null, 2));
  process.exit(R.ok ? 0 : 1);
}

(async () => {
  try { await main(); } catch (e) {
    console.error('DESKTOP PROOF FAILED', e && e.stack || e);
    try {
      fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e), checks: R.checks, layoutProblems: R.layoutProblems, logTail: logLines.slice(-120) }, null, 2));
      if (cdp) {
        const state = await cdp.evalJs(`({ body: document.body.innerText.slice(0,1500), view: typeof currentView==='string'?currentView:'', width: window.innerWidth, height: window.innerHeight })`).catch(() => null);
        fs.writeFileSync(path.join(OUT, 'desktop-failure-state.json'), JSON.stringify(state, null, 2));
      }
    } catch (x) { /* ignore */ }
    await closeApp();
    process.exit(1);
  }
})();
