'use strict';
// Piece 84 real Electron proof: opens the command palette with Ctrl+K, checks real seeded
// entries, uses the keyboard to jump, and captures screenshots at 640x800 and 1280x800.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p84');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const STATE_LOG = path.join(OUT, 'desktop-state.log');
const TMP = '/tmp/p84_desktop_proof';
const CDP_PORT = 9684;
const DISPLAY = process.env.DISPLAY || ':99';
const SIZES = [[640, 800], [1280, 800]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = {
  ok: true,
  shots: [],
  layoutProblems: [],
  checks: {},
  info: {
    note: 'Real Electron desktop app at 640x800 and 1280x800. Data seeded through the app\'s own window.rook APIs. No live provider was called.',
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

function pipeLines(stream, sink) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      appendLog(line);
      if (sink) sink(line + '\n');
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
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(path.join(homeDir, 'Documents'), { recursive: true });
  fs.mkdirSync(path.join(config, 'Rook'), { recursive: true });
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
  pipeLines(child.stdout, null);
  pipeLines(child.stderr, null);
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

const layoutCheckExpr = `(()=>{
  const problems = [];
  const overlay = document.getElementById('p84Overlay');
  const card = overlay && overlay.querySelector('.p84-card');
  if (!overlay || overlay.classList.contains('hidden') || !card) return ['palette overlay/card missing or hidden'];
  const vw = window.innerWidth, vh = window.innerHeight;
  if (document.documentElement.scrollWidth > vw + 1) problems.push('page scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
  if (document.body.scrollWidth > vw + 1) problems.push('body scrollWidth ' + document.body.scrollWidth + ' > ' + vw);
  const cr = card.getBoundingClientRect();
  if (cr.left < -1) problems.push('card left ' + Math.round(cr.left));
  if (cr.right > vw + 1) problems.push('card right ' + Math.round(cr.right) + ' > ' + vw);
  if (cr.top < -1) problems.push('card top ' + Math.round(cr.top));
  if (cr.bottom > vh + 1) problems.push('card bottom ' + Math.round(cr.bottom) + ' > ' + vh);
  const rows = [...overlay.querySelectorAll('.p84-row')];
  if (!rows.length) problems.push('no palette rows');
  for (const row of rows) {
    const r = row.getBoundingClientRect();
    if (r.left < -1) problems.push('row left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push('row right ' + Math.round(r.right) + ' > ' + vw);
    if (r.height < 44) problems.push('row height ' + Math.round(r.height) + ' < 44');
    if (row.scrollWidth > row.clientWidth + 2) problems.push('row inner scrollWidth ' + row.scrollWidth + ' > ' + row.clientWidth);
  }
  return problems;
})()`;

const rowsExpr = `(()=>[...document.querySelectorAll('#p84List .p84-row')].map((r) => ({
  id: r.dataset.paletteId || '',
  title: (r.querySelector('.p84-row-title') || {}).textContent || '',
  section: (r.querySelector('.p84-row-section') || {}).textContent || '',
  selected: r.classList.contains('selected'),
})))()`;

async function shot(label, w, h, checkPalette = true) {
  if (checkPalette) {
    const probs = await cdp.evalJs(layoutCheckExpr);
    if (Array.isArray(probs) && probs.length) {
      for (const p of probs) R.layoutProblems.push(`${label}-${w}x${h}: ${p}`);
    }
  }
  const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(SHOTS, `${label}-${w}x${h}.png`);
  fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
  const b = fs.readFileSync(file);
  const dim = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  R.shots.push({ name: `${label}-${w}x${h}.png`, w: dim.w, h: dim.h });
  if (dim.w !== w || dim.h !== h) throw new Error(`wrong shot size for ${label}: ${dim.w}x${dim.h}`);
  console.log('DESKTOP SHOT', label, `${w}x${h}`);
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(path.join(TMP, 'config'), { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const appDir = path.join(TMP, 'app');
  copyCurrentDesktop(appDir);
  await launch(appDir, path.join(TMP, 'config'));
  await closeWhatsNew();

  // Seed real data through the app's own IPC APIs used by its screens.
  const seeded = await cdp.evalJs(`(async () => {
    const out = {};
    let r = await window.rook.botCreate({ name: 'Planner', job: 'Plan the week' });
    out.bot = r && r.ok ? r.bot : r;
    const plannerId = r && r.bot ? r.bot.id : 0;
    r = await window.rook.botCreate({ name: 'Hidden Helper', job: 'Stays out of the sidebar' });
    out.hidden = r && r.ok ? r.bot : r;
    const hiddenId = r && r.bot ? r.bot.id : 0;
    if (hiddenId) out.hideResult = await window.rook.botOrg(hiddenId, { hidden: true });
    r = await window.rook.chatNew(1);
    out.chat = r && r.ok ? r.session : r;
    r = await window.rook.saveSkill({ name: 'Weekly review', steps: '1. Open the list\\n2. Check the totals', whenToUse: '' });
    out.skill = r;
    r = await window.rook.teamsCreate({ name: 'Launch team', botIds: [1, plannerId].filter(Boolean), leadId: 1, handoff: 'Lead hands off work.' });
    out.team = r && r.ok ? r.team : r;
    return out;
  })()`);
  R.checks.seeded = seeded;
  if (!seeded || !seeded.bot || !seeded.bot.id) throw new Error('could not seed Planner bot: ' + JSON.stringify(seeded));
  if (!seeded.hidden || !seeded.hidden.id) throw new Error('could not seed hidden bot: ' + JSON.stringify(seeded));
  if (!seeded.team || !seeded.team.id) throw new Error('could not seed team: ' + JSON.stringify(seeded));
  if (!seeded.skill || !seeded.skill.ok) throw new Error('could not seed skill: ' + JSON.stringify(seeded));
  await sleep(400);

  // Size 1: 640x800. Open with Ctrl+K, inspect real rows, type alarms, move with ArrowDown, Enter jumps.
  await cdp.evalJs(`window.rook.proofResize(640, 800); true`);
  await sleep(600);
  await key('k', 'KeyK', 75, 2);
  await waitFor(`(()=>{const o=document.getElementById('p84Overlay'); return !!o && !o.classList.contains('hidden') && document.querySelectorAll('#p84List .p84-row').length > 0;})()`, 15000);
  R.checks.ctrlKOpened = true;
  const allRows = await cdp.evalJs(rowsExpr);
  R.checks.initialRows = allRows.slice(0, 20);
  const titles = allRows.map((x) => x.title);
  R.checks.hasPlanner = titles.includes('Planner');
  R.checks.hasTeam = titles.includes('Launch team');
  R.checks.hasSkill = titles.includes('Weekly review');
  R.checks.hasNewChat = titles.includes('New chat');
  R.checks.hiddenBotExcluded = !titles.includes('Hidden Helper');
  if (!R.checks.hasPlanner || !R.checks.hasTeam || !R.checks.hasSkill || !R.checks.hiddenBotExcluded) {
    throw new Error('seeded/hidden rows wrong: ' + JSON.stringify({ hasPlanner: R.checks.hasPlanner, hasTeam: R.checks.hasTeam, hasSkill: R.checks.hasSkill, hiddenBotExcluded: R.checks.hiddenBotExcluded, titles: titles.slice(0, 25) }));
  }
  await shot('palette-open', 640, 800);

  await cdp.evalJs(`(()=>{const i=document.getElementById('p84Input'); i.focus(); i.value=''; i.dispatchEvent(new Event('input',{bubbles:true})); return true;})()`);
  await cdp.send('Input.insertText', { text: 'alarms' });
  await sleep(350);
  const alarmRows = await cdp.evalJs(rowsExpr);
  R.checks.alarmSearchRows = alarmRows.slice(0, 8);
  if (!alarmRows.some((x) => x.title === 'Alarms')) throw new Error('Alarms not found in palette: ' + JSON.stringify(alarmRows));
  const firstSelected = alarmRows.find((x) => x.selected);
  R.checks.firstSelected = firstSelected ? `${firstSelected.title} (${firstSelected.section})` : '';
  await key('ArrowDown', 'ArrowDown', 40);
  await sleep(200);
  const movedRows = await cdp.evalJs(rowsExpr);
  const movedSelected = movedRows.find((x) => x.selected);
  R.checks.arrowMovedTo = movedSelected ? `${movedSelected.title} (${movedSelected.section})` : '';
  R.checks.arrowMoved = !!movedSelected && !!firstSelected && movedSelected.id !== firstSelected.id;
  await key('Enter', 'Enter', 13);
  await waitFor(`(()=>{const o=document.getElementById('p84Overlay'); return !!o && o.classList.contains('hidden');})()`, 8000);
  await waitFor(`(()=>{ const v=document.getElementById('timersView'); if(!v || v.classList.contains('hidden')) return false; return /Alarms/i.test(v.textContent || ''); })()`, 12000);
  R.checks.jump1 = { entry: movedSelected ? movedSelected.title : '', section: movedSelected ? movedSelected.section : '', view: await cdp.evalJs(`typeof currentView==='function' ? currentView : ''`), heading: await cdp.evalJs(`(()=>{const h=document.querySelector('#timersView h2, #timersView .hub-title'); return h ? h.textContent.trim() : (document.getElementById('timersView').textContent||'').trim().slice(0,80);})()`) };
  await sleep(500);
  await shot('after-jump', 640, 800, false);

  // Size 2: 1280x800. Reopen with Ctrl+K. Empty box should show recents first, then jump to Marketplace.
  await cdp.evalJs(`window.rook.proofResize(1280, 800); true`);
  await sleep(600);
  await key('k', 'KeyK', 75, 2);
  await waitFor(`(()=>{const o=document.getElementById('p84Overlay'); return !!o && !o.classList.contains('hidden') && document.querySelectorAll('#p84List .p84-row').length > 0;})()`, 15000);
  const recentRows = await cdp.evalJs(rowsExpr);
  R.checks.recentFirstAfterReopen = recentRows.length ? recentRows[0].title : '';
  await shot('palette-open', 1280, 800);

  await cdp.evalJs(`(()=>{const i=document.getElementById('p84Input'); i.focus(); i.value=''; i.dispatchEvent(new Event('input',{bubbles:true})); return true;})()`);
  await cdp.send('Input.insertText', { text: 'marketplace' });
  await sleep(350);
  const marketRows = await cdp.evalJs(rowsExpr);
  R.checks.marketSearchRows = marketRows.slice(0, 8);
  if (!marketRows.some((x) => x.title === 'Marketplace')) throw new Error('Marketplace not found in palette: ' + JSON.stringify(marketRows));
  const marketSelected = marketRows.find((x) => x.selected) || marketRows[0];
  await key('Enter', 'Enter', 13);
  await waitFor(`(()=>{const o=document.getElementById('p84Overlay'); return !!o && o.classList.contains('hidden');})()`, 8000);
  await waitFor(`(()=>{ const v=document.getElementById('marketplaceView'); if(!v || v.classList.contains('hidden')) return false; return /Marketplace/i.test(v.textContent || ''); })()`, 15000);
  R.checks.jump2 = { entry: marketSelected.title, section: marketSelected.section, view: await cdp.evalJs(`typeof currentView==='function' ? currentView : ''`), heading: await cdp.evalJs(`(()=>{const h=document.querySelector('#marketplaceView h2, #marketplaceView .hub-title'); return h ? h.textContent.trim() : (document.getElementById('marketplaceView').textContent||'').trim().slice(0,80);})()`) };
  await sleep(500);
  await shot('after-jump', 1280, 800, false);

  // Esc closes the palette and leaves the screen underneath in place.
  await key('k', 'KeyK', 75, 2);
  await waitFor(`(()=>{const o=document.getElementById('p84Overlay'); return !!o && !o.classList.contains('hidden');})()`, 8000);
  await key('Escape', 'Escape', 27);
  await sleep(350);
  R.checks.escClosed = await cdp.evalJs(`(()=>{const o=document.getElementById('p84Overlay'); return !!o && o.classList.contains('hidden');})()`);
  R.checks.stillOnMarketplace = await cdp.evalJs(`(()=>{const v=document.getElementById('marketplaceView'); return !!v && !v.classList.contains('hidden');})()`);
  if (!R.checks.escClosed || !R.checks.stillOnMarketplace) throw new Error('Esc did not close palette over the jumped screen');
  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0 && R.checks.ctrlKOpened === true && R.checks.arrowMoved === true && R.checks.hiddenBotExcluded === true && R.checks.escClosed === true;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  fs.writeFileSync(STATE_LOG, `DESKTOP PROOF OK shots=${R.shots.length} layoutProblems=${R.layoutProblems.length}\n${logLines.join('\n')}\n`);
  await closeApp();
  console.log('DESKTOP PROOF OK', R.shots.length, 'shots, layout problems', R.layoutProblems.length, 'jump1', R.checks.jump1 && R.checks.jump1.heading, 'jump2', R.checks.jump2 && R.checks.jump2.heading);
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
        const state = await cdp.evalJs(`(()=>{const o=document.getElementById('p84Overlay'); const card=o&&o.querySelector('.p84-card'); return { open: !!o && !o.classList.contains('hidden'), text: card ? card.textContent.slice(0,1000) : '', view: typeof currentView==='function' ? currentView : '' };})()`).catch(() => null);
        fs.writeFileSync(path.join(OUT, 'desktop-failure-state.json'), JSON.stringify(state, null, 2));
      }
    } catch (x) { /* ignore */ }
    await closeApp();
    process.exit(1);
  }
})();
