'use strict';
// Piece 78 real Electron proof: approval card with Always allow this, Options Always allowed list,
// Remove brings the card back. Real standalone approval window shots at 390x844 and 1280x800.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p78');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p78_proof';
const CDP_PORT = 9656;
const DISPLAY = process.env.DISPLAY || ':99';
const SIZES = [[390, 844], [1280, 800]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { ok: true, checks: {}, shots: [], info: {}, layoutProblems: [] };
const LINE_CARD = 'always allow Two to read files in Documents';
const LINE_CHAT = 'Two can read Documents without asking now. Change that in Options.';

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
      "ipcMain.handle('proof:resizeApproval', (e, { w, h } = {}) => {",
      '  try { const item = [...approvalWindows.values()].find((x) => x.win && !x.win.isDestroyed()); if (!item) return false; item.win.setResizable(true); item.win.setMinimumSize(200, 200); item.win.setContentSize(Math.round(Number(w) || 640), Math.round(Number(h) || 540)); return true; } catch (err) { return false; }',
      '});',
      "ipcMain.handle('proof:askApproval', (e, details, ctx) => askApproval({}, details || {}, ctx || { botId: 1, botName: 'Rook', chat: 'Chat' }));",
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
    preload = preload.replace("contextBridge.exposeInMainWorld('rook', {", "contextBridge.exposeInMainWorld('rook', {\n  proofResize: (w, h) => ipcRenderer.invoke('proof:resizeWindow', { w, h }),\n  proofResizeApproval: (w, h) => ipcRenderer.invoke('proof:resizeApproval', { w, h }),\n  proofAskApproval: (details, ctx) => ipcRenderer.invoke('proof:askApproval', details, ctx),");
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
        const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1600)); return r.result ? r.result.value : undefined; };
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
async function shot(cdp, label, scrollSelector) {
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(450);
    if (scrollSelector) {
      await cdp.evalJs(`(()=>{ const e=document.querySelector(${JSON.stringify(scrollSelector)}); if(e) e.scrollIntoView({block:'center'}); return true; })()`);
    } else {
      await cdp.evalJs(`(()=>{ const sc=document.querySelector('.view:not(.hidden) .chat-scroll'); if(sc) sc.scrollTop=sc.scrollHeight; return true; })()`);
    }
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
async function approvalShot(mainCdp, approvalCdp, label) {
  for (const [w, h] of SIZES) {
    const ok = await mainCdp.evalJs(`window.rook.proofResizeApproval(${w},${h})`);
    if (!ok) throw new Error('could not resize approval window');
    await sleep(500);
    if (w === 390) {
      const probs = await approvalCdp.evalJs(`(()=>{ const p=[]; if (document.documentElement.scrollWidth > window.innerWidth + 1) p.push('approval scrollWidth ' + document.documentElement.scrollWidth + ' > ' + window.innerWidth); const r=document.getElementById('alwaysBtn').getBoundingClientRect(); if (r.right > window.innerWidth + 1) p.push('alwaysBtn right ' + Math.round(r.right)); return p; })()`);
      if (Array.isArray(probs) && probs.length) for (const p of probs) R.layoutProblems.push(`${label}-${w}x${h}: ${p}`);
    }
    const s = await approvalCdp.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(SHOTS, `${label}-${w}x${h}.png`);
    fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
    const dim = pngSize(file);
    R.shots.push({ name: `${label}-${w}x${h}.png`, w: dim.w, h: dim.h });
    if (dim.w !== w || dim.h !== h) throw new Error(`wrong approval shot size for ${label}: ${dim.w}x${dim.h}`);
    console.log('SHOT', label, `${w}x${h}`);
  }
}
async function waitApprovalCard(cdp) {
  await waitFor(cdp, `(()=>{ const l=document.getElementById('alwaysLine'); const b=document.getElementById('alwaysBtn'); return !!l && !l.classList.contains('hidden') && l.textContent.trim() === ${JSON.stringify(LINE_CARD)} && !!b && !b.classList.contains('hidden') && b.textContent.trim() === 'Always allow this'; })()`, 20000);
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

const DETAILS = { action: 'read_file', tool: 'read_file', title: 'Read a file', asked: 'Read file: /home/corbin/Documents/notes.txt', detail: '/home/corbin/Documents/notes.txt', extra: '', path: '/home/corbin/Documents/notes.txt' };

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f));
  const app = path.join(TMP, 'app');
  const config = path.join(TMP, 'config');
  fs.mkdirSync(app, { recursive: true });
  copyCurrentDesktop(app);

  let cdp = await launch(app, config);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(500);
  const created = await cdp.evalJs(`(async()=>{
    const r = await window.rook.botCreate({ name: 'Two', job: 'Checks shop hours and local facts', color: 'teal' });
    return { ok: r && r.ok, id: r && r.bot && r.bot.id, name: r && r.bot && r.bot.name };
  })()`);
  if (!created.ok) throw new Error('bot create failed');
  const twoId = created.id;
  const memPath = await cdp.evalJs(`window.rook.init().then(s=>s.paths.memory)`);
  const memFile = fs.existsSync(memPath) ? memPath : findMemory(config);
  R.info.created = created;
  R.info.memoryPath = memFile;
  R.info.memFileExists = fs.existsSync(memFile);

  // 1. Real approval window with the third choice.
  await cdp.evalJs(`(()=>{ window.__p78 = null; window.rook.proofAskApproval(${JSON.stringify(DETAILS)}, { botId: ${twoId}, botName: 'Two', chat: 'Chat' }).then((v)=>{ window.__p78 = v; }); return true; })()`);
  let approval = await connectPage('approval.html', 20000);
  await waitApprovalCard(approval);
  R.checks.card = await approval.evalJs(`(()=>({ line: document.getElementById('alwaysLine').textContent.trim(), button: document.getElementById('alwaysBtn').textContent.trim(), asked: document.getElementById('asked').textContent.trim() }))()`);
  await approvalShot(cdp, approval, 'approval-card-always');

  // Tap Always allow this.
  await approval.evalJs(`(()=>{ setTimeout(()=>document.getElementById('alwaysBtn').click(), 60); return true; })()`);
  await waitFor(cdp, `document.body.textContent.includes(${JSON.stringify(LINE_CHAT)})`, 15000);
  await waitFor(cdp, `window.rook.memory().then(m=>{ const b=(m.bots||[]).find(x=>Number(x.id)===${twoId}); return !!(b && String(b.alwaysAllow||'').includes('read_file|Documents')); })`, 15000);
  const ruleAfter = await cdp.evalJs(`window.rook.memory().then(m=>{ const b=(m.bots||[]).find(x=>Number(x.id)===${twoId}); return b ? b.alwaysAllow : ''; })`);
  R.checks.ruleSaved = ruleAfter;
  await sleep(400);
  await shot(cdp, 'chat-always-line');

  // 2. Options Always allowed list with Remove and Clear all.
  await cdp.evalJs(`(async()=>{ await openBotSettings(${twoId}); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('botSetAlwaysAllowed')`, 15000);
  await cdp.evalJs(`(()=>{ const c=document.getElementById('botSetAlwaysAllowed'); if(c) c.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(400);
  R.checks.optionsCard = await cdp.evalJs(`(()=>{ const c=document.getElementById('botSetAlwaysAllowed'); return c ? c.textContent : ''; })()`);
  if (!R.checks.optionsCard.includes('Two can read files in Documents')) throw new Error('options missing plain rule line');
  if (!R.checks.optionsCard.includes('Remove') || !R.checks.optionsCard.includes('Clear all')) throw new Error('options missing Remove or Clear all');
  await shot(cdp, 'options-always-rule', '#botSetAlwaysAllowed');

  // Remove the rule; the Options card goes empty and the memory field clears.
  await cdp.evalJs(`(()=>{ const b=document.querySelector('#botSetAlwaysAllowed [data-always-remove]'); if(!b) return false; b.click(); return true; })()`);
  await waitFor(cdp, `window.rook.memory().then(m=>{ const b=(m.bots||[]).find(x=>Number(x.id)===${twoId}); return !!(b && b.alwaysAllow === '[]'); })`, 15000);
  await waitFor(cdp, `!!document.getElementById('botSetAlwaysEmpty')`, 15000);
  await cdp.evalJs(`(()=>{ const c=document.getElementById('botSetAlwaysAllowed'); if(c) c.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(400);
  R.checks.afterRemove = await cdp.evalJs(`(()=>{ const c=document.getElementById('botSetAlwaysAllowed'); return c ? c.textContent : ''; })()`);
  await shot(cdp, 'options-after-remove', '#botSetAlwaysAllowed');

  // 3. Rule removed: the same request shows the card again.
  await sleep(500);
  await cdp.evalJs(`(()=>{ window.__p78b = null; window.rook.proofAskApproval(${JSON.stringify(DETAILS)}, { botId: ${twoId}, botName: 'Two', chat: 'Chat' }).then((v)=>{ window.__p78b = v; }); return true; })()`);
  approval = await connectPage('approval.html', 20000);
  await waitApprovalCard(approval);
  R.checks.cardBack = await approval.evalJs(`(()=>({ line: document.getElementById('alwaysLine').textContent.trim(), button: document.getElementById('alwaysBtn').textContent.trim() }))()`);
  await approvalShot(cdp, approval, 'approval-card-back');
  await approval.evalJs(`(()=>{ setTimeout(()=>document.getElementById('approveBtn').click(), 60); return true; })()`);
  await waitFor(cdp, `window.__p78b === true`, 15000);
  const afterBack = await cdp.evalJs(`window.rook.memory().then(m=>{ const b=(m.bots||[]).find(x=>Number(x.id)===${twoId}); return b ? b.alwaysAllow : ''; })`);
  R.checks.ruleStillCleared = afterBack === '[]';

  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0
    && R.checks.card.line === LINE_CARD
    && R.checks.card.button === 'Always allow this'
    && String(R.checks.ruleSaved).includes('read_file|Documents')
    && R.checks.optionsCard.includes('Two can read files in Documents')
    && R.checks.afterRemove.includes('No always-allowed rules yet.')
    && R.checks.cardBack.line === LINE_CARD
    && R.checks.ruleStillCleared === true;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  await closeApp();
  console.log('DONE', R.shots.length, 'shots, layout problems', R.layoutProblems.length, JSON.stringify({ card: R.checks.card, ruleSaved: R.checks.ruleSaved, cardBack: R.checks.cardBack }));
  process.exit(R.ok ? 0 : 1);
})().catch(async (e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); } catch (x) {}
  await closeApp();
  process.exit(1);
});
