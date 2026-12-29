'use strict';
// Piece 76 real Electron proof: follow-up card, three buttons, combined list, snooze, drop and daily cap
// at 390x844 and 1280x800. Real memory.json rows are seeded from real event shapes only.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p76');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p76_proof';
const CDP_PORT = 9646;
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
    ...process.env,
    DISPLAY,
    HOME: homeDir,
    XDG_CONFIG_HOME: configDir,
    ROOK_UPDATE_CHECK: '0',
  };
  if (fs.existsSync('/tmp/xvfbroot/usr/lib/x86_64-linux-gnu')) {
    childEnv.LD_LIBRARY_PATH = '/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:/workspace/homes/c9c3a065e5805c71f09a5b12/tools/sysroot/usr/lib/x86_64-linux-gnu';
  }
  if (fs.existsSync('/tmp/p70_fonts.conf')) childEnv.FONTCONFIG_FILE = '/tmp/p70_fonts.conf';
  child = spawn(electronPath, [appDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu'], {
    cwd: appDir,
    stdio: 'ignore',
    env: childEnv,
  });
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
  for (const e of view.querySelectorAll('.card, button, input, select, .follow-up-card')) {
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
    await cdp.evalJs(`(()=>{ const sc=document.querySelector('.view:not(.hidden) .chat-scroll'); if(sc) sc.scrollTop=0; return true; })()`);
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
  await sleep(400);
  const created = await cdp.evalJs(`(async()=>{
    const out = [];
    out.push(await window.rook.botCreate({ name: 'Scout', job: 'Finds local leads and facts', color: 'teal' }));
    out.push(await window.rook.botCreate({ name: 'Writer', job: 'Drafts short notes', color: 'blue' }));
    out.push(await window.rook.botCreate({ name: 'Errand runner', job: 'Books follow-ups and runs errands', color: 'amber' }));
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
  mem.runQueue = Array.isArray(mem.runQueue) ? mem.runQueue : [];
  mem.runQueue.push({ id: 1, botId: 1, botName: 'Rook', prompt: 'Book a table at the Italian place', startedAt: now - 2 * hour, step: 2, lastNote: '', status: 'failed', result: 'the booking page timed out', finishedAt: now - 2 * hour, away: false, source: 'chat' });
  mem.runQueue.push({ id: 2, botId: byName['Errand runner'], botName: 'Errand runner', prompt: 'Check the tennis shoe price again', startedAt: now - 90 * 60000, step: 1, lastNote: '', status: 'failed', result: 'the shop page timed out', finishedAt: now - 90 * 60000, away: false, source: 'chat' });
  mem.approvals = Array.isArray(mem.approvals) ? mem.approvals : [];
  mem.approvals.push({ id: 1, botId: byName.Scout, botName: 'Scout', what: 'Send the venue invoice', target: 'billing@example.com', chat: 'Weekend errands', risk: 'medium', status: 'waiting', made: now - 2 * hour });
  mem.messages = Array.isArray(mem.messages) ? mem.messages : [];
  const mid = mem.messages.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
  mem.messages.push({ id: mid, botId: byName.Writer, role: 'assistant', content: 'Draft: Hi Sam, here is the short update you asked for. I can send it today.', createdAt: now - 6 * hour, sessionId: 1 });
  mem.messages.push({ id: mid + 1, botId: byName.Writer, role: 'user', content: 'yes send it', createdAt: now - 5 * hour, sessionId: 1 });
  if (!Array.isArray(mem.sessions)) mem.sessions = [];
  mem.sessions.push({ id: 1, botId: byName.Writer, title: 'Update for Sam', titleManual: true, createdAt: now - 6 * hour, updatedAt: now - 5 * hour, pinned: false, hidden: false, unread: 0 });
  fs.writeFileSync(memFile, JSON.stringify(mem, null, 2));
  R.info.created = created;
  R.info.memoryPath = memFile;

  cdp = await launch(app, config);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(500);

  // 1. Per-bot Rook view: one real follow-up card with why, started, next step and buttons.
  await cdp.evalJs(`(async()=>{ followUpsBotId = 1; await showView('botFollowups'); return true; })()`);
  await waitFor(cdp, `document.querySelectorAll('#followupsBody .follow-up-card').length === 1`);
  await sleep(350);
  R.checks.rookCard = await cdp.evalJs(`(()=>{ const c=document.querySelector('#followupsBody .follow-up-card'); return { type:c.dataset.type, text:c.textContent, buttons:[...c.querySelectorAll('button')].map(b=>b.textContent.trim()) }; })()`);
  await shot(cdp, 'followups-card');

  // 2. Per-bot Scout view: approval waiting over an hour, shows the three buttons.
  await cdp.evalJs(`(async()=>{ followUpsBotId = ${byName.Scout}; await showView('botFollowups'); return true; })()`);
  await waitFor(cdp, `document.querySelectorAll('#followupsBody .follow-up-card').length === 1`);
  await sleep(350);
  R.checks.scoutButtons = await cdp.evalJs(`[...document.querySelectorAll('#followupsBody .follow-up-card button')].map(b=>b.textContent.trim())`);
  await shot(cdp, 'followups-buttons');

  // 3. Combined list: three open follow-ups across all bots and the daily cap line.
  await cdp.evalJs(`(async()=>{ followUpsBotId = 0; await showView('followups'); return true; })()`);
  await waitFor(cdp, `document.querySelectorAll('#followupsBody .follow-up-card').length === 3`);
  await sleep(350);
  R.checks.combined = await cdp.evalJs(`(()=>({ count: document.querySelectorAll('#followupsBody .follow-up-card').length, cap: (document.getElementById('followUpsCap')||{}).textContent||'', stats: (document.getElementById('followUpsStats')||{}).textContent||'', bots: [...document.querySelectorAll('#followupsBody .follow-up-card .follow-up-bot')].map(e=>e.textContent.trim()) }))()`);
  await shot(cdp, 'followups-list');

  // 4. Snooze: Not now shows the time picker, Snooze 1 hour hides the item until due.
  await cdp.evalJs(`(()=>{ const b=document.querySelector('#followupsBody button[data-follow-up-action="notnow"]'); b.click(); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('followUpSnoozeDialog')`);
  await sleep(250);
  R.checks.snoozeChoices = await cdp.evalJs(`[...document.querySelectorAll('#followUpSnoozeDialog button')].map(b=>b.textContent.trim())`);
  await cdp.evalJs(`(()=>{ document.querySelector('#followUpSnoozeDialog button[data-snooze-choice="1h"]').click(); return true; })()`);
  await waitFor(cdp, `document.querySelectorAll('#followupsBody .follow-up-card').length === 2 && /Snoozed until/.test((document.getElementById('followUpsStatus')||{}).textContent||'')`);
  await sleep(300);
  R.checks.afterSnooze = await cdp.evalJs(`(()=>({ cards: document.querySelectorAll('#followupsBody .follow-up-card').length, status: (document.getElementById('followUpsStatus')||{}).textContent||'', stats: (document.getElementById('followUpsStats')||{}).textContent||'' }))()`);
  await shot(cdp, 'followups-snooze');

  // 5. Drop: removes the item for good and keeps it out of view.
  await cdp.evalJs(`(()=>{ const b=document.querySelector('#followupsBody button[data-follow-up-action="drop"]'); b.click(); return true; })()`);
  await waitFor(cdp, `document.querySelectorAll('#followupsBody .follow-up-card').length === 1 && /Dropped/.test((document.getElementById('followUpsStatus')||{}).textContent||'')`);
  await sleep(300);
  R.checks.afterDrop = await cdp.evalJs(`(()=>({ cards: document.querySelectorAll('#followupsBody .follow-up-card').length, status: (document.getElementById('followUpsStatus')||{}).textContent||'', stats: (document.getElementById('followUpsStats')||{}).textContent||'' }))()`);
  await shot(cdp, 'followups-drop');

  // 6. Daily cap: three created today across bots, the fourth real event waits until tomorrow.
  await cdp.evalJs(`(async()=>{ followUpsBotId = 0; await showView('followups'); return true; })()`);
  await waitFor(cdp, `/3 of 3/.test((document.getElementById('followUpsCap')||{}).textContent||'')`);
  await sleep(350);
  R.checks.cap = await cdp.evalJs(`(document.getElementById('followUpsCap')||{}).textContent||''`);
  R.checks.remaining = await cdp.evalJs(`document.querySelectorAll('#followupsBody .follow-up-card').length`);
  await shot(cdp, 'followups-cap');

  // 7. Abliterated shows off and writes nothing new.
  const before = fs.readFileSync(memFile, 'utf8');
  await cdp.evalJs(`(async()=>{ await switchMode('ABLITERATED'); return true; })()`);
  await waitFor(cdp, `document.body.classList.contains('mode-abliterated')`);
  await cdp.evalJs(`(async()=>{ await showView('followups'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('followUpsOff')`);
  await sleep(300);
  R.checks.abliteratedLine = await cdp.evalJs(`document.getElementById('followUpsOff').textContent.trim()`);
  const after = fs.readFileSync(memFile, 'utf8');
  R.checks.abliteratedWritesNothing = before === after;
  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0 && R.checks.abliteratedWritesNothing;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  await closeApp();
  console.log('DONE', R.shots.length, 'shots, layout problems', R.layoutProblems.length, JSON.stringify(R.checks));
  process.exit(R.ok ? 0 : 1);
})().catch(async (e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); } catch (x) {}
  await closeApp();
  process.exit(1);
});
