'use strict';
// Piece 74 real Electron proof: chats list groups, renamed chat, find highlights/count,
// pinned/hidden bots, sections and each live state at 390x844, 640x800 and 1280x800.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p74');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p74_proof';
const CDP_PORT = 9639;
const MODEL_PORT = 9640;
const DISPLAY = ':99';
const SIZES = [[390, 844], [640, 800], [1280, 800]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { checks: {}, shots: [], info: {}, layoutProblems: [] };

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
  child = spawn(electronPath, [appDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu'], {
    cwd: appDir,
    stdio: 'ignore',
    env: {
      ...process.env,
      DISPLAY,
      LD_LIBRARY_PATH: '/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:/workspace/homes/c9c3a065e5805c71f09a5b12/tools/sysroot/usr/lib/x86_64-linux-gnu',
      HOME: homeDir,
      XDG_CONFIG_HOME: configDir,
      FONTCONFIG_FILE: '/tmp/p70_fonts.conf',
      ROOK_PROOF_MODEL_BASE: `http://127.0.0.1:${MODEL_PORT}/v1`,
      ROOK_UPDATE_CHECK: '0',
    },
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
async function setValue(cdp, id, value) {
  const ok = await cdp.evalJs(`(()=>{const e=document.getElementById(${JSON.stringify(id)}); if(!e) return false; e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true;})()`);
  if (!ok) throw new Error('input not found: ' + id);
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
  for (const e of view.querySelectorAll('.card, button, input, select, .chat-row, .bot-contact, .p74-head-btn, .p74-find-bar, .p74-chats-panel')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1) problems.push(label(e) + ' left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push(label(e) + ' right ' + Math.round(r.right) + ' > ' + vw);
  }
  for (const g of ['.chat-header', '.p74-find-bar', '.chat-row', '.bot-contact', '.p74-head-actions']) {
    for (const box of document.querySelectorAll(g)) {
      if (!visible(box)) continue;
      const kids = [...box.children].filter(visible);
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].getBoundingClientRect(), b = kids[j].getBoundingClientRect();
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 4 && oy > 4) problems.push(label(kids[i]) + ' overlaps ' + label(kids[j]));
      }
    }
  }
  return problems;
})()`;
async function shot(cdp, label) {
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(420);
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
  // Local model holds the reply open so the real app shows Working while the proof takes its screenshots.
  const held = [];
  const finishHeld = (res) => {
    try {
      if (res.writableEnded) return;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      res.write('data: ' + JSON.stringify({ id: 'proof', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: 'I checked the Denver bike shops.' }, finish_reason: null }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ id: 'proof', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (e) {}
  };
  const server = http.createServer((req, res) => {
    req.on('data', () => {});
    req.on('end', () => { held.push(res); setTimeout(() => finishHeld(res), 90000); });
  });
  await new Promise((res) => server.listen(MODEL_PORT, '127.0.0.1', res));
  let cdp = await launch(app, config);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(500);
  const created = await cdp.evalJs(`(async()=>{
    const out = [];
    out.push(await window.rook.botUpdate(1, { job: 'Runs chat, memory, files and tools' }));
    out.push(await window.rook.botCreate({ name: 'Scout', job: 'Finds local leads and facts', color: 'teal' }));
    out.push(await window.rook.botCreate({ name: 'Writer', job: 'Drafts short launch notes', color: 'blue' }));
    out.push(await window.rook.botCreate({ name: 'Errand runner', job: 'Books follow-ups and runs errands', color: 'amber' }));
    return out.map((x)=>({ ok: x && x.ok, id: x && x.bot && x.bot.id, name: x && x.bot && x.bot.name }));
  })()`);
  R.info.created = created;
  const memPath = await cdp.evalJs(`window.rook.init().then(s=>s.paths.memory)`);
  R.info.memoryPath = memPath;
  await closeApp();
  const memFile = fs.existsSync(memPath) ? memPath : findMemory(config);
  if (!memFile) throw new Error('memory.json not found');
  const mem = JSON.parse(fs.readFileSync(memFile, 'utf8'));
  const byName = {}; for (const b of created) if (b.name) byName[b.name] = b.id;
  const now = Date.now();
  const bots = mem.bots || [];
  const setBot = (id, patch) => { const b = bots.find((x) => x.id === id); if (b) Object.assign(b, patch); };
  setBot(1, { section: 'Daily', pinned: true, order: 0 });
  setBot(byName.Scout, { section: 'Daily', order: 1 });
  setBot(byName.Writer, { section: 'Work', pinned: true, order: 0 });
  setBot(byName['Errand runner'], { section: 'Work', hidden: true, order: 1 });
  const mk = (id, botId, title, updatedAt, opts = {}) => ({
    id, botId, title, pinned: !!opts.pinned, hidden: false, unread: opts.unread || 0,
    createdAt: updatedAt - 60000, updatedAt, lastLine: opts.lastLine || ''
  });
  const sessions = [
    mk(1, 1, 'Plan a trip to Denver', now - 5 * 60000, { pinned: true, unread: 1, lastLine: 'I found three nonstop flights under $240.' }),
    mk(2, byName.Scout, 'Find bike shops near Denver', now - 2 * 3600000, { unread: 2, lastLine: 'Denver has two more shops open on Saturday.' }),
    mk(3, byName.Writer, 'Lease dates for the new office', now - 25 * 3600000, { lastLine: 'The lease starts on March 1.' }),
    mk(4, 1, 'Draft launch note', now - 3 * 86400000, { lastLine: 'Here is a short launch note for the shop.' }),
    mk(5, byName.Scout, 'Weekly leads report', now - 14 * 86400000, { lastLine: 'Twelve new leads came in this week.' })
  ];
  const msgs = [];
  let mid = 1;
  const add = (botId, sessionId, role, content, at) => msgs.push({ id: mid++, botId, sessionId, role, content, createdAt: at });
  add(1, 1, 'user', 'Can you plan a trip to Denver for next month?', now - 5 * 60000 - 40000);
  add(1, 1, 'assistant', 'I found three nonstop flights under $240 and a hotel near the rail line. Denver is mild in May.', now - 5 * 60000 - 20000);
  add(byName.Scout, 2, 'user', 'Find bike shops near Denver with open bays this week', now - 2 * 3600000 - 50000);
  add(byName.Scout, 2, 'assistant', 'I found three bike shops near Denver with open bays. Two more Denver shops open on Saturday. Denver has a good choice of repair counters.', now - 2 * 3600000 - 10000);
  add(byName.Writer, 3, 'user', 'The lease dates for the new office?', now - 25 * 3600000 - 30000);
  add(byName.Writer, 3, 'assistant', 'The lease starts on March 1 and ends on February 28, two years later.', now - 25 * 3600000 - 10000);
  add(1, 4, 'user', 'Draft a short launch note for the bike shop', now - 3 * 86400000 - 30000);
  add(1, 4, 'assistant', 'Here is a short launch note for the shop. Pick a date and post it.', now - 3 * 86400000 - 10000);
  add(byName.Scout, 5, 'user', 'Weekly leads report', now - 14 * 86400000 - 30000);
  add(byName.Scout, 5, 'assistant', 'Twelve new leads came in this week.', now - 14 * 86400000 - 10000);
  for (const s of sessions) s.lastLine = (msgs.filter((m) => m.sessionId === s.id).slice(-1)[0] || {}).content || '';
  mem.sessions = sessions;
  mem.messages = msgs;
  mem.runQueue = [];
  mem.approvals = [{ id: 1, tool: 'send', what: 'Send the launch note', target: 'launch note', detail: 'Wait for Corbin before sending.', extra: '', status: 'waiting', made: now - 30000, decided: 0, botId: byName.Writer, botName: 'Writer', chat: 'Chat', risk: 'medium', snoozeUntil: 0 }];
  mem.approvalHistory = [];
  mem.nextIds = { ...(mem.nextIds || {}), session: 10, message: mid + 5 };
  fs.writeFileSync(memFile, JSON.stringify(mem, null, 2));
  R.info.seeded = { bots: bots.length, sessions: sessions.length, messages: msgs.length, memFile };

  cdp = await launch(app, config);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(600);

  // 1. Chats list with Today, Yesterday, This week, Older groups, pinned chat, unread dots.
  await cdp.evalJs(`(async()=>{ await openBotChat(1, 1); await refreshChatList(); return true; })()`);
  await sleep(450);
  await cdp.evalJs(`(async()=>{ await openChatsPanel(); return true; })()`);
  await waitFor(cdp, `document.querySelectorAll('#chatsPanelList .chat-row').length >= 4`);
  await sleep(350);
  R.checks.chatsGroups = await cdp.evalJs(`[...document.querySelectorAll('#chatsPanelList .chats-group-label')].map(e=>e.textContent.trim())`);
  R.checks.chatRows = await cdp.evalJs(`document.querySelectorAll('#chatsPanelList .chat-row').length`);
  await shot(cdp, 'chats-list');

  // 2. Renamed chat (rename session 2 then open it; header shows new title).
  await cdp.evalJs(`(async()=>{ closeChatsPanel(); await window.rook.chatRename(2, 'Denver bike shops'); await refreshChatList(); await openBotChat(${byName.Scout}, 2); return true; })()`);
  await waitFor(cdp, `document.querySelector('.botchat-title') && document.querySelector('.botchat-title').textContent.includes('Denver bike shops')`);
  await sleep(300);
  R.checks.renamedTitle = await cdp.evalJs(`document.querySelector('.botchat-title') ? document.querySelector('.botchat-title').textContent.trim() : ''`);
  await shot(cdp, 'renamed-chat');

  // 3. Find in chat with real highlighted matches and count.
  await cdp.evalJs(`(()=>{ openChatFind(); return true; })()`);
  await sleep(250);
  await setValue(cdp, 'botChatFindInput', 'Denver');
  await waitFor(cdp, `document.querySelectorAll('#botChatMessages mark.find-mark').length >= 4`);
  await sleep(300);
  R.checks.findCount = await cdp.evalJs(`document.getElementById('botChatFindCount') ? document.getElementById('botChatFindCount').textContent.trim() : ''`);
  R.checks.findMarks = await cdp.evalJs(`document.querySelectorAll('#botChatMessages mark.find-mark').length`);
  await shot(cdp, 'find-chat');
  await cdp.evalJs(`(()=>{ closeChatFind(); return true; })()`);

  // 4. Bots sidebar: sections, pinned bot and hidden bots toggle.
  await cdp.evalJs(`(async()=>{ await showView('hub-bots'); return true; })()`);
  await waitFor(cdp, `document.querySelectorAll('.bot-contact').length >= 3`);
  await sleep(450);
  R.checks.sections = await cdp.evalJs(`[...document.querySelectorAll('.bot-sidebar .bot-group-label')].map(e=>e.textContent.trim())`);
  R.checks.pinnedVisible = await cdp.evalJs(`document.querySelectorAll('.bot-contact .chat-row-pin').length`);
  await shot(cdp, 'bots-sections');
  await cdp.evalJs(`(()=>{ const b=document.getElementById('botsShowHidden'); if(b) b.click(); return true; })()`);
  await sleep(400);
  R.checks.hiddenShown = await cdp.evalJs(`document.querySelectorAll('.bot-contact.hidden-bot').length`);
  await shot(cdp, 'bots-hidden');

  // 5. Live states: Working (Rook busy on real local model call), Waiting for you (seeded approval), Idle (Errand runner).
  await cdp.evalJs(`(()=>{ showView('chat'); send('Check Denver bike shops', [], false); return true; })()`);
  await waitFor(cdp, `typeof busy !== 'undefined' && busy === true`, 10000);
  await cdp.evalJs(`(async()=>{ await showView('hub-bots'); return true; })()`);
  await waitFor(cdp, `document.querySelectorAll('.bot-contact').length >= 3`);
  await sleep(600);
  R.checks.liveStates = await cdp.evalJs(`[...document.querySelectorAll('.bot-contact')].map(e=>({bot:e.dataset.botId, status:e.dataset.status, line:(e.querySelector('.bot-live-line')||{}).textContent||'', label:(e.querySelector('.bot-contact-meta')||{}).textContent||''}))`);
  await shot(cdp, 'live-states');
  // Each state also shown in the selected bot detail line.
  for (const [key, botId] of [['working', 1], ['waiting', byName.Writer], ['idle', byName['Errand runner']]]) {
    await cdp.evalJs(`(async()=>{ botsUi.selectedId = ${botId}; await showView('hub-bots'); return true; })()`);
    await waitFor(cdp, `document.getElementById('botSelectedStatus')`);
    await sleep(700);
    const got = await cdp.evalJs(`(()=>{ const e=document.getElementById('botSelectedStatus'); return e ? {state:e.dataset.liveState, text:e.textContent, sel: botsUi.selectedId} : {state:'missing', sel: botsUi.selectedId}; })()`);
    console.log('LIVE', key, JSON.stringify(got));
    if (got.state !== key) throw new Error(`live state ${key} got ${JSON.stringify(got)}`);
    await sleep(150);
    await shot(cdp, `live-${key}`);
  }

  // 6. Abliterated stays dark red and writes no sessions.
  while (held.length) finishHeld(held.shift());
  await waitFor(cdp, `typeof busy === 'undefined' || busy === false`, 15000);
  await cdp.evalJs(`(async()=>{ await switchMode('ABLITERATED'); return true; })()`);
  await waitFor(cdp, `document.body.classList.contains('mode-abliterated')`);
  const before = fs.readFileSync(memFile, 'utf8');
  await cdp.evalJs(`(async()=>{ await showView('hub-bots'); return true; })()`);
  await waitFor(cdp, `document.body.textContent.includes('Bots are off in Abliterated mode')`);
  await sleep(350);
  await cdp.evalJs(`(async()=>{ await openBotChat(1, 1); return true; })()`);
  await sleep(300);
  await shot(cdp, 'abliterated');
  const after = fs.readFileSync(memFile, 'utf8');
  R.checks.abliteratedWritesNothing = before === after;
  R.checks.modeClass = await cdp.evalJs(`document.body.className`);

  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  await closeApp();
  server.close();
  console.log('DONE', R.shots.length, 'shots, layout problems', R.layoutProblems.length, JSON.stringify(R.checks));
  process.exit(0);
})().catch(async (e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); } catch (x) {}
  await closeApp();
  process.exit(1);
});
