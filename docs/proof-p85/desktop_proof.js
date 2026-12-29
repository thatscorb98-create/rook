'use strict';
// Piece 85 real Electron proof at 1280x800: channel list, switch, the same bot's
// memory in two channels, command palette jump to a channel, and Abliterated off.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p85');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const STATE_LOG = path.join(OUT, 'desktop-state.log');
const TMP = '/tmp/p85_desktop_proof';
const CDP_PORT = 9685;
const DISPLAY = process.env.DISPLAY || ':98';
const W = 1280;
const H = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = {
  ok: true,
  shots: [],
  layoutProblems: [],
  checks: {},
  info: {
    note: 'Real Electron desktop app at 1280x800. Real memory.json seeded through the app library APIs; UI opened, switched and read back through the real renderer and IPC. No live provider was called.',
  },
};
const electronPath = path.join(ROOT, 'desktop/node_modules/electron/dist/electron');
let child = null;
let cdp = null;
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
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      appendLog(line);
    }
  });
  stream.on('end', () => { if (buf.trim()) appendLog(buf); });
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
    await sleep(200);
  }
  throw new Error('timeout waiting for: ' + expr + (lastErr ? ' | ' + lastErr : ''));
}
async function launch(appDir, config) {
  const homeDir = path.join(TMP, 'home');
  fs.mkdirSync(path.join(homeDir, 'Documents'), { recursive: true });
  const childEnv = {
    ...process.env,
    DISPLAY,
    HOME: homeDir,
    XDG_CONFIG_HOME: config,
    ROOK_UPDATE_CHECK: '0',
    ROOK_PROOF_KEEP_RUNS: '1',
    GOOGLE_GEMINI_API_KEY: 'proof-local-key',
    NVIDIA_API_KEY: 'proof-local-key',
    KITANI_API_KEY: '',
  };
  if (fs.existsSync('/tmp/xvfbroot/usr/lib/x86_64-linux-gnu')) {
    childEnv.LD_LIBRARY_PATH = `/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:${process.env.LD_LIBRARY_PATH || ''}`;
  }
  child = spawn(electronPath, [appDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu'], {
    cwd: appDir, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv,
  });
  pipeLines(child.stdout);
  pipeLines(child.stderr);
  child.on('exit', (code, sig) => appendLog(`electron exit code=${code} signal=${sig || ''}`));
  cdp = await connectPage('index.html', 35000);
  await waitFor(`typeof window.rook === 'object' && typeof window.RookPalette === 'object' && typeof openPalette === 'function' && document.getElementById('brandIcon') && document.getElementById('brandIcon').innerHTML.length > 0`, 30000);
  await sleep(800);
}
async function closeApp() {
  if (!child) return;
  const c = child;
  child = null;
  try { c.kill('SIGTERM'); } catch (e) { /* ignore */ }
  await Promise.race([new Promise((res) => c.once('exit', res)), sleep(2500)]);
  try { c.kill('SIGKILL'); } catch (e) { /* ignore */ }
  await sleep(400);
}
async function closeWhatsNew() {
  for (let i = 0; i < 3; i++) {
    const open = await cdp.evalJs(`(()=>{const e=document.getElementById('whatsNewWrap'); return !!e && !e.classList.contains('hidden');})()`);
    if (!open) return;
    await cdp.evalJs(`(()=>{const b=document.getElementById('whatsNewClose'); if(b) b.click(); return true;})()`);
    await sleep(350);
  }
}
async function key(key, code, vk, modifiers = 0) {
  const base = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
const overlayLayoutExpr = `(()=>{
  const problems = [];
  const overlay = document.getElementById('p85Overlay');
  const card = overlay && overlay.querySelector('.p85-card');
  if (!overlay || !card) return ['channel overlay/card missing'];
  const vw = window.innerWidth, vh = window.innerHeight;
  if (document.documentElement.scrollWidth > vw + 1) problems.push('page scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
  if (document.body.scrollWidth > vw + 1) problems.push('body scrollWidth ' + document.body.scrollWidth + ' > ' + vw);
  const cr = card.getBoundingClientRect();
  if (cr.left < -1) problems.push('card left ' + Math.round(cr.left));
  if (cr.right > vw + 1) problems.push('card right ' + Math.round(cr.right) + ' > ' + vw);
  if (cr.top < -1) problems.push('card top ' + Math.round(cr.top));
  if (cr.bottom > vh + 1) problems.push('card bottom ' + Math.round(cr.bottom) + ' > ' + vh);
  const rows = [...overlay.querySelectorAll('.p85-row')];
  if (!rows.length && !/Channels are off/.test(overlay.textContent || '')) problems.push('no channel rows');
  let prevBottom = -1;
  for (const row of rows) {
    const r = row.getBoundingClientRect();
    if (r.left < -1) problems.push('row left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push('row right ' + Math.round(r.right) + ' > ' + vw);
    if (r.height < 44) problems.push('row height ' + Math.round(r.height) + ' < 44');
    if (r.top < prevBottom - 1) problems.push('row overlaps previous (' + Math.round(r.top) + ' < ' + Math.round(prevBottom) + ')');
    prevBottom = r.bottom;
    if (row.scrollWidth > row.clientWidth + 2) problems.push('row scrollWidth ' + row.scrollWidth + ' > ' + row.clientWidth);
  }
  const btn = document.getElementById('channelBtn');
  const top = document.querySelector('.topbar');
  if (btn && top) {
    const b = btn.getBoundingClientRect();
    const t = top.getBoundingClientRect();
    if (b.left < t.left - 1 || b.right > t.right + 1) problems.push('channel button outside topbar');
    if (btn.scrollWidth > btn.clientWidth + 2) problems.push('channel button text overflows');
  }
  return problems;
})()`;
const pageLayoutExpr = `(()=>{
  const problems = [];
  const vw = window.innerWidth, vh = window.innerHeight;
  if (document.documentElement.scrollWidth > vw + 1) problems.push('page scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
  if (document.body.scrollWidth > vw + 1) problems.push('body scrollWidth ' + document.body.scrollWidth + ' > ' + vw);
  const btn = document.getElementById('channelBtn');
  const top = document.querySelector('.topbar');
  if (btn && top) {
    const b = btn.getBoundingClientRect(); const t = top.getBoundingClientRect();
    if (b.left < t.left - 1 || b.right > t.right + 1) problems.push('channel button outside topbar');
    if (btn.scrollWidth > btn.clientWidth + 2) problems.push('channel button text overflows');
    const pill = document.getElementById('modePill');
    if (pill) {
      const p = pill.getBoundingClientRect();
      if (!(b.right <= p.left + 1 || b.left >= p.right - 1)) problems.push('channel button overlaps mode pill');
    }
  }
  return problems;
})()`;
async function shot(label, checkOverlay) {
  const probs = await cdp.evalJs(checkOverlay ? overlayLayoutExpr : pageLayoutExpr);
  if (Array.isArray(probs) && probs.length) {
    for (const p of probs) R.layoutProblems.push(`${label}: ${p}`);
  }
  const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(SHOTS, `${label}-${W}x${H}.png`);
  fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
  const b = fs.readFileSync(file);
  const dim = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  R.shots.push({ name: `${label}-${W}x${H}.png`, w: dim.w, h: dim.h });
  if (dim.w !== W || dim.h !== H) throw new Error(`wrong shot size for ${label}: ${dim.w}x${dim.h}`);
  console.log('DESKTOP SHOT', label, `${W}x${H}`);
}
const rowsExpr = `(()=>[...document.querySelectorAll('#p85Overlay .p85-row')].map((r) => ({
  id: Number(r.dataset.channelId || 0),
  name: (r.querySelector('.p85-row-name') || {}).textContent || '',
  about: (r.querySelector('.p85-row-about') || {}).textContent || '',
  badge: (r.querySelector('.p85-badge') || {}).textContent || '',
  active: r.classList.contains('active'),
})))()`;

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(path.join(TMP, 'config', 'Rook'), { recursive: true });
  fs.mkdirSync(path.join(TMP, 'home', 'Documents'), { recursive: true });
  const appDir = path.join(TMP, 'app');
  copyCurrentDesktop(appDir);

  // Seed real channels and facts with the app's own memory library.
  const M = require(path.join(ROOT, 'desktop/src/lib/memory'));
  const store = new M.MemoryFile(path.join(TMP, 'config', 'Rook'));
  store.load();
  let mem = new M.MemoryService(store, { channelId: () => 1 });
  const courtRes = mem.createChannel('Court case', 'Only the contract and the hearing dates.');
  if (!courtRes.ok) throw new Error('could not create Court case: ' + JSON.stringify(courtRes));
  const finRes = mem.createChannel('Finances', 'Invoices, savings and tax dates.');
  if (!finRes.ok) throw new Error('could not create Finances: ' + JSON.stringify(finRes));
  const courtId = courtRes.channel.id;
  const finId = finRes.channel.id;
  const mainRes = mem.updateChannel(1, 'Main', 'Rook build: releases, version codes and signing.');
  if (!mainRes.ok) throw new Error('could not update Main: ' + JSON.stringify(mainRes));
  const mainMem = new M.MemoryService(store, { channelId: () => 1 });
  const courtMem = new M.MemoryService(store, { channelId: () => courtId });
  const finMem = new M.MemoryService(store, { channelId: () => finId });
  mainMem.remember('Main fact: release notes live in CHANGELOG.md.');
  courtMem.remember('Court fact: the hearing is on Tuesday at 9:30.');
  finMem.remember('Finances fact: the savings account ends in 4411.');
  R.checks.seeded = {
    botId: 1,
    channels: mainMem.channels().map((c) => ({ id: c.id, name: c.name })),
    mainFacts: mainMem.facts().map((f) => f.text),
    courtFacts: courtMem.facts().map((f) => f.text),
    financesFacts: finMem.facts().map((f) => f.text),
  };

  await launch(appDir, path.join(TMP, 'config'));
  await closeWhatsNew();
  await cdp.evalJs(`window.rook.proofResize(${W}, ${H}); true`);
  await sleep(700);
  await waitFor(`(()=>{const b=document.getElementById('channelBtn'); return !!b && /Main/.test(b.textContent||'');})()`, 15000);
  R.checks.initialChannelButton = await cdp.evalJs(`document.getElementById('channelBtn').textContent.trim()`);
  await shot('main-chat', false);

  // 1. Open the channel list from the top bar.
  await cdp.evalJs(`document.getElementById('channelBtn').click(); true`);
  await waitFor(`!!document.getElementById('p85Overlay') && document.querySelectorAll('#p85Overlay .p85-row').length >= 3`, 12000);
  await sleep(300);
  const rows1 = await cdp.evalJs(rowsExpr);
  R.checks.channelList = rows1;
  R.checks.visibilityLine = await cdp.evalJs(`document.getElementById('p85Visibility').textContent.trim()`);
  await shot('channel-list', true);

  // 2. Switch to Court case and show Rook's memory there.
  await cdp.evalJs(`document.getElementById('p85Row-${courtId}').click(); true`);
  await waitFor(`!document.getElementById('p85Overlay') && /Court case/.test(document.getElementById('channelBtn').textContent||'')`, 12000);
  await sleep(500);
  R.checks.afterSwitchCourtButton = await cdp.evalJs(`document.getElementById('channelBtn').textContent.trim()`);
  await shot('switched-court', false);
  await cdp.evalJs(`document.getElementById('memoryBtn').click(); true`);
  await waitFor(`(()=>{const b=document.getElementById('memoryBody'); return !!b && /Facts in Court case \\(1\\)/.test(b.textContent||'');})()`, 12000);
  await sleep(300);
  const memCourt = await cdp.evalJs(`(()=>{const b=document.getElementById('memoryBody').textContent||''; return { hasCourt: b.includes('Court fact: the hearing is on Tuesday at 9:30.'), hasFinances: b.includes('Finances fact: the savings account ends in 4411.'), hasMain: b.includes('Main fact: release notes'), lead: (b.match(/Channel [^:]+:[^.]+\\./) || [''])[0] };})()`);
  R.checks.memoryCourtUi = memCourt;
  R.checks.memoryCourtApi = await cdp.evalJs(`(async()=>{const m=await window.rook.memory(); return { facts: m.facts.map(f=>f.text), bots: m.bots.map(b=>b.name) };})()`);
  await shot('memory-court', false);

  // 3. Switch to Finances and show Rook's memory there.
  await cdp.evalJs(`document.getElementById('channelBtn').click(); true`);
  await waitFor(`!!document.getElementById('p85Overlay') && document.querySelectorAll('#p85Overlay .p85-row').length >= 3`, 12000);
  await sleep(250);
  await cdp.evalJs(`document.getElementById('p85Row-${finId}').click(); true`);
  await waitFor(`!document.getElementById('p85Overlay') && /Finances/.test(document.getElementById('channelBtn').textContent||'')`, 12000);
  await sleep(400);
  await cdp.evalJs(`document.getElementById('memoryBtn').click(); true`);
  await waitFor(`(()=>{const b=document.getElementById('memoryBody'); return !!b && /Facts in Finances \\(1\\)/.test(b.textContent||'');})()`, 12000);
  await sleep(300);
  const memFin = await cdp.evalJs(`(()=>{const b=document.getElementById('memoryBody').textContent||''; return { hasCourt: b.includes('Court fact: the hearing is on Tuesday at 9:30.'), hasFinances: b.includes('Finances fact: the savings account ends in 4411.'), hasMain: b.includes('Main fact: release notes') };})()`);
  R.checks.memoryFinancesUi = memFin;
  R.checks.memoryFinancesApi = await cdp.evalJs(`(async()=>{const m=await window.rook.memory(); return { facts: m.facts.map(f=>f.text), bots: m.bots.map(b=>b.name) };})()`);
  await shot('memory-finances', false);

  // 4. Command palette row jumps to a channel.
  await key('k', 'KeyK', 75, 2);
  await waitFor(`(()=>{const o=document.getElementById('p84Overlay'); return !!o && !o.classList.contains('hidden') && document.querySelectorAll('#p84List .p84-row').length>0;})()`, 12000);
  await sleep(300);
  R.checks.paletteChannelRows = await cdp.evalJs(`(()=>[...document.querySelectorAll('#p84List .p84-row')].filter(r=>/Channels/.test((r.querySelector('.p84-row-section')||{}).textContent||'')).map(r=>({ id:r.dataset.paletteId||'', title:(r.querySelector('.p84-row-title')||{}).textContent||'' })))()`);
  await shot('palette-channels', false);
  await cdp.evalJs(`(()=>{const r=document.querySelector('.p84-row[data-palette-id="channel:${courtId}"]'); if(!r) return false; r.click(); return true;})()`);
  await waitFor(`(()=>{const o=document.getElementById('p84Overlay'); return (!o || o.classList.contains('hidden')) && /Court case/.test(document.getElementById('channelBtn').textContent||'');})()`, 12000);
  await sleep(500);
  R.checks.paletteJumpButton = await cdp.evalJs(`document.getElementById('channelBtn').textContent.trim()`);
  await shot('palette-switched-court', false);

  // 5. Abliterated mode: channels off, reads nothing, file stays untouched.
  const fileBefore = fs.readFileSync(path.join(TMP, 'config', 'Rook', 'memory.json'), 'utf8');
  await cdp.evalJs(`document.getElementById('abliBtn').click(); true`);
  await waitFor(`(()=>{const b=document.getElementById('channelBtn'); return !!b && /Channels off/.test(b.textContent||'');})()`, 15000);
  await sleep(500);
  R.checks.abliteratedButton = await cdp.evalJs(`document.getElementById('channelBtn').textContent.trim()`);
  R.checks.abliteratedChannelsApi = await cdp.evalJs(`(async()=>{const c=await window.rook.channelsGet(); return { ok:c.ok, off:c.off, channels:(c.channels||[]).length };})()`);
  R.checks.abliteratedMemoryApi = await cdp.evalJs(`(async()=>{const m=await window.rook.memory(); return { incognito:m.incognito, facts:(m.facts||[]).length, tasks:(m.tasks||[]).length };})()`);
  await cdp.evalJs(`document.getElementById('channelBtn').click(); true`);
  await waitFor(`!!document.getElementById('p85Overlay') && /Channels are off/.test(document.getElementById('p85Overlay').textContent||'')`, 12000);
  await sleep(300);
  await shot('abliterated-off', true);
  const fileAfter = fs.readFileSync(path.join(TMP, 'config', 'Rook', 'memory.json'), 'utf8');
  R.checks.abliteratedStoreUntouched = fileAfter === fileBefore;

  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0
    && R.checks.channelList && R.checks.channelList.length >= 3
    && /In this channel, bots see only this channel/.test(R.checks.visibilityLine || '')
    && R.checks.memoryCourtUi && R.checks.memoryCourtUi.hasCourt && !R.checks.memoryCourtUi.hasFinances && !R.checks.memoryCourtUi.hasMain
    && R.checks.memoryFinancesUi && R.checks.memoryFinancesUi.hasFinances && !R.checks.memoryFinancesUi.hasCourt && !R.checks.memoryFinancesUi.hasMain
    && R.checks.paletteChannelRows && R.checks.paletteChannelRows.length >= 3
    && /Court case/.test(R.checks.paletteJumpButton || '')
    && /Channels off/.test(R.checks.abliteratedButton || '')
    && R.checks.abliteratedChannelsApi && R.checks.abliteratedChannelsApi.off === true && R.checks.abliteratedChannelsApi.channels === 0
    && R.checks.abliteratedMemoryApi && R.checks.abliteratedMemoryApi.incognito === true && R.checks.abliteratedMemoryApi.facts === 0
    && R.checks.abliteratedStoreUntouched === true;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  fs.writeFileSync(STATE_LOG, `DESKTOP PROOF ${R.ok ? 'OK' : 'CHECK FAILED'} shots=${R.shots.length} layoutProblems=${R.layoutProblems.length}\n${logLines.join('\n')}\n`);
  await closeApp();
  console.log('DESKTOP PROOF', R.ok ? 'OK' : 'CHECK FAILED', R.shots.length, 'shots, layout problems', R.layoutProblems.length);
  if (!R.ok) console.log(JSON.stringify({ checks: R.checks, layoutProblems: R.layoutProblems }, null, 2));
  process.exit(R.ok ? 0 : 1);
}

(async () => {
  try {
    await main();
  } catch (e) {
    console.error('DESKTOP PROOF FAILED', e && e.stack || e);
    try {
      fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e), checks: R.checks, layoutProblems: R.layoutProblems, logTail: logLines.slice(-120) }, null, 2));
      if (cdp) {
        const state = await cdp.evalJs(`(()=>{const o=document.getElementById('p85Overlay'); return { overlay: !!o, body: document.body.innerText.slice(0,1000), view: typeof currentView==='function'?currentView:'' };})()`).catch(() => null);
        fs.writeFileSync(path.join(OUT, 'desktop-failure-state.json'), JSON.stringify(state, null, 2));
      }
    } catch (x) { /* ignore */ }
    await closeApp();
    process.exit(1);
  }
})();
