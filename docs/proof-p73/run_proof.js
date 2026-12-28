'use strict';
// Piece 73 real Electron look proof (before/after).
// Runs the real desktop UI in Xvfb with proof-only patches (plaintext safeStorage, exact size IPC,
// deterministic save/open dialogs, local scripted model endpoint). Captures 1280x800, 640x800,
// 390x844 PNGs of Teams screens: screen, create, add/remove bot, lead change, rules, finished run
// with table, failed bot case, history and import/export. No live model or network service is called.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const PHASE = process.env.P73_PHASE || 'before';
const OUT = path.join(ROOT, 'docs/proof-p73');
const SHOTS = path.join(OUT, PHASE);
const RESULT = path.join(OUT, `desktop-result-${PHASE}.json`);
const TMP = '/tmp/p73_proof_' + PHASE;
const PACKS = path.join(TMP, 'packs');
const MODEL_PORT = 9628;
const CDP_PORT = 9629;
const DISPLAY = ':99';
const SIZES = [[390, 844], [1280, 800]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { checks: {}, shots: [], info: {}, layoutProblems: [] };
function mark(m) { try { fs.appendFileSync('/tmp/p73_progress.log', new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }

// ---------- scripted local model (OpenAI-compatible shape) ----------
const modelRequests = [];
function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (p && (p.text || p.content)) || '').join('\n');
  return String(content || '');
}
function promptOf(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let prompt = '';
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].role === 'user') { prompt = textOf(list[i].content).trim(); break; }
  }
  return prompt;
}
function finalAnswer(text) {
  return JSON.stringify({ tool: 'final_answer', args: { text } });
}
function modelOut(messages) {
  const prompt = promptOf(messages);
  if (/^You are the lead bot/i.test(prompt) && /Break the goal into at most/i.test(prompt)) {
    return finalAnswer('1. Scout: Find three local bike shops with open bays\n2. Writer: Draft a short launch note for the shop\n3. Rook: Check the note and list the next steps');
  }
  if (/^You are the lead bot/i.test(prompt) && /Team step results:/i.test(prompt)) {
    return finalAnswer('The team found three local shops, drafted the launch note and listed the next steps. Nothing was left undone.');
  }
  const m = prompt.match(/^You are ([^.]+)\. Team goal:/i);
  if (m) {
    const name = m[1].trim();
    if (name === 'Scout') return finalAnswer('I found three local bike shops with open bays this week.');
    if (name === 'Writer') return finalAnswer('I drafted a short launch note for the shop.');
    return finalAnswer('I checked the note and listed three next steps.');
  }
  return finalAnswer('I checked the bike shops and drafted a short launch note.\n\n- Three shops have open bays this week.\n- The note is ready to send.\n- Next step: pick a date.');
}
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let obj = {};
    try { obj = JSON.parse(body || '{}'); } catch (e) {}
    const out = modelOut(obj.messages || []);
    modelRequests.push({ url: req.url, hasOutput: !!out, prompt: promptOf(obj.messages || []), at: Date.now() });
    if (obj.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      if (out) res.write('data: ' + JSON.stringify({ id: 'proof', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: out }, finish_reason: null }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ id: 'proof', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    const payload = JSON.stringify({ id: 'proof', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: out }, finish_reason: 'stop' }] });
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
    res.end(payload);
  });
});

// ---------- proof-only app copy patches ----------
function patchProof(appDir) {
  const mainFile = path.join(appDir, 'src/main/main.js');
  let main = fs.readFileSync(mainFile, 'utf8');
  const reqLine = "const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, net, Tray, Menu, nativeImage, safeStorage } = require('electron');";
  if (!main.includes('setUsePlainTextEncryption')) {
    main = main.replace(reqLine, reqLine + "\ntry { if (safeStorage && typeof safeStorage.setUsePlainTextEncryption === 'function') safeStorage.setUsePlainTextEncryption(true); } catch (e) { /* proof-only Linux Xvfb */ }");
  }
  if (!main.includes('ROOK_PROOF_MODEL_BASE')) {
    const marker = "function endpointsFor(hasImages, botChoice = '') {\n";
    const inject = marker + "  if (process.env.ROOK_PROOF_MODEL_BASE && mode !== ABLITERATED) {\n    return [{ provider: 'local', displayName: 'Proof model', baseUrl: process.env.ROOK_PROOF_MODEL_BASE, key: 'proof', model: 'proof', supportsImages: false }];\n  }\n";
    if (!main.includes(marker)) throw new Error('endpointsFor marker not found');
    main = main.replace(marker, inject);
  }
  if (!main.includes('ROOK_PROOF_DOCS_DIR')) {
    const dmark = "function docsDir() {\n  return path.join(app.getPath('documents'), 'Rook');\n}";
    if (main.includes(dmark)) main = main.replace(dmark, "function docsDir() {\n  if (process.env.ROOK_PROOF_DOCS_DIR) return process.env.ROOK_PROOF_DOCS_DIR;\n  return path.join(app.getPath('documents'), 'Rook');\n}");
  }
  if (!main.includes('proof:resizeWindow')) {
    const marker = 'function createWindow() {';
    const proof = [
      'let proofNextOpenFile = "";',
      "const proofOrigShowOpen = dialog.showOpenDialog.bind(dialog);",
      "const proofOrigShowSave = dialog.showSaveDialog.bind(dialog);",
      "dialog.showSaveDialog = async (w, opts) => {",
      "  if (process.env.ROOK_PROOF_SAVE_DIR) return { canceled: false, filePath: path.join(process.env.ROOK_PROOF_SAVE_DIR, (opts && opts.defaultPath) || 'pack.rookpack') };",
      '  return proofOrigShowSave(w, opts);',
      '};',
      'dialog.showOpenDialog = async (w, opts) => {',
      "  if (proofNextOpenFile) { const file = proofNextOpenFile; proofNextOpenFile = ''; return { canceled: false, filePaths: [file] }; }",
      '  return proofOrigShowOpen(w, opts);',
      '};',
      "ipcMain.handle('proof:resizeWindow', (e, { w, h } = {}) => {",
      '  try {',
      '    const bw = BrowserWindow.fromWebContents(e.sender);',
      '    if (bw) { bw.setResizable(true); bw.setMinimumSize(300, 400); bw.setContentSize(Math.round(Number(w) || 1000), Math.round(Number(h) || 700)); }',
      '    return true;',
      '  } catch (err) { return false; }',
      '});',
      "ipcMain.handle('proof:setNextOpenFile', (e, { file } = {}) => { proofNextOpenFile = String(file || ''); return true; });",
      '',
      marker,
    ].join('\n');
    if (!main.includes(marker)) throw new Error('createWindow marker not found');
    main = main.replace(marker, proof);
  }
  fs.writeFileSync(mainFile, main);
  const preloadFile = path.join(appDir, 'src/main/preload.js');
  let preload = fs.readFileSync(preloadFile, 'utf8');
  if (!preload.includes('proofResize')) {
    preload = preload.replace("contextBridge.exposeInMainWorld('rook', {", "contextBridge.exposeInMainWorld('rook', {\n  proofResize: (w, h) => ipcRenderer.invoke('proof:resizeWindow', { w, h }),\n  proofSetNextOpenFile: (file) => ipcRenderer.invoke('proof:setNextOpenFile', { file }),");
  }
  fs.writeFileSync(preloadFile, preload);
}
function copyCurrentDesktop(dest) {
  fs.cpSync(path.join(ROOT, 'desktop'), dest, { recursive: true, filter: (src) => path.basename(src) !== 'node_modules' });
  fs.symlinkSync(path.join(ROOT, 'desktop/node_modules'), path.join(dest, 'node_modules'), 'dir');
  patchProof(dest);
}

// ---------- Electron + CDP ----------
const electronPath = path.join(ROOT, 'desktop/node_modules/electron/dist/electron');
let child = null;
async function launch(appDir, configDir) {
  mark('launch');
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
      ROOK_PROOF_SAVE_DIR: PACKS,
      ROOK_PROOF_DOCS_DIR: path.join(TMP, 'docs'),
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
// Simpler overlap check written separately to avoid syntax risk above.
const layoutCheckExpr = `(()=>{
  const problems = [];
  const view = document.querySelector('.view:not(.hidden)');
  if (!view) return problems;
  const vw = window.innerWidth;
  if (document.documentElement.scrollWidth > vw + 1) problems.push('page scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
  const visible = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const label = (e) => e.id || (typeof e.className === 'string' ? e.className : '') || e.tagName;
  for (const e of view.querySelectorAll('.card, button, input, select, table, .team-bot-row, .team-card-head, .composer')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1) problems.push(label(e) + ' left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push(label(e) + ' right ' + Math.round(r.right) + ' > ' + vw);
  }
  for (const g of ['.p42-actions', '.team-card-head', '.team-bot-row', '.team-add-row', '.composer']) {
    for (const box of view.querySelectorAll(g)) {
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
async function shot(cdp, label, selector, block = 'start', preScrollExpr = '') {
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(380);
    if (preScrollExpr) {
      await cdp.evalJs(preScrollExpr);
      await sleep(180);
    }
    if (selector) {
      const found = await cdp.evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false; e.scrollIntoView({block:${JSON.stringify(block)}}); return true;})()`);
      if (!found) throw new Error('shot selector not found: ' + selector);
    } else {
      await cdp.evalJs(`(()=>{const s=document.querySelector('.view:not(.hidden) .chat-scroll'); if(s) s.scrollTop=0; return true;})()`);
    }
    await sleep(180);
    if (w === 390) {
      const probs = await cdp.evalJs(layoutCheckExpr);
      if (Array.isArray(probs) && probs.length) {
        for (const p of probs) R.layoutProblems.push(`${label}-${w}x${h}: ${p}`);
      }
    }
    const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(SHOTS, `${label}-${w}x${h}.png`);
    fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
    const dim = pngSize(file);
    R.shots.push({ name: `${label}-${w}x${h}.png`, w: dim.w, h: dim.h });
    console.log('SHOT', label, `${w}x${h}`);
    if (dim.w !== w || dim.h !== h) throw new Error(`wrong shot size for ${label}: ${dim.w}x${dim.h}`);
  }
}


// ---- minimal PNG writer for a proof-only sample image card ----
function makeSamplePng(file) {
  const zlib = require('node:zlib');
  const w = 640, h = 400;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const i = y * (w * 3 + 1) + 1 + x * 3;
      let r = 8 + Math.round(20 * y / h), g = 20 + Math.round(55 * y / h), b = 48 + Math.round(95 * y / h);
      const dx = x - 320, dy = y - 210;
      if (dx * dx + dy * dy < 86 * 86) { r = 210; g = 228; b = 250; }
      if (x > 130 && x < 230 && y > 245 && y < 325) { r = 250; g = 170; b = 60; }
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(require('node:zlib').crc32 ? require('node:zlib').crc32(td) : crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  function crc32(buf) { let c = 0xffffffff; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (c ^ 0xffffffff) >>> 0; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(PACKS, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f));
  const samplePng = path.join(TMP, 'docs', 'rook-board.png');
  fs.mkdirSync(path.dirname(samplePng), { recursive: true });
  makeSamplePng(samplePng);
  await new Promise((res) => server.listen(MODEL_PORT, '127.0.0.1', res));
  mark('server');

  const app = path.join(TMP, 'app');
  const config = path.join(TMP, 'config');
  fs.mkdirSync(app, { recursive: true });
  copyCurrentDesktop(app);
  mark('copied');

  const cdp = await launch(app, config);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`window.rook.init().then(()=>true)`);
  await sleep(600);

  const seeded = await cdp.evalJs(`(async()=>{
    const out = [];
    out.push(await window.rook.botUpdate(1, { job: 'Keeps the team on track and checks the work', instructions: 'Be short, plain and useful.' }));
    out.push(await window.rook.botCreate({ name: 'Scout', job: 'Finds local leads and facts', color: 'teal', instructions: 'Look things up and report short facts.' }));
    out.push(await window.rook.botCreate({ name: 'Writer', job: 'Drafts short notes', color: 'blue', instructions: 'Write short plain notes.' }));
    out.push(await window.rook.botCreate({ name: 'Errand runner', job: 'Books follow-ups and runs errands', color: 'amber', instructions: 'Handle small errands.' }));
    return out.map((x)=>({ ok: x && x.ok, id: x && x.bot && x.bot.id, name: x && x.bot && x.bot.name }));
  })()`);
  R.info.seeded = seeded;
  mark('seeded ' + JSON.stringify(seeded));
  const botIds = {}; for (const b of seeded) if (b.name) botIds[b.name] = b.id;

  // 1. Start screen (fresh chat).
  await cdp.evalJs(`(async()=>{ showView('chat'); renderChat([]); return true; })()`);
  await sleep(350);
  await shot(cdp, 'start', null);

  // 2. Chat with real rendered bubbles, progress line and file/skill cards.
  await cdp.evalJs(`(async()=>{
    renderChat([]);
    const wel = document.querySelector('#messages .welcome'); if (wel) wel.remove();
    addUserBubble('Plan a small launch for our bike repair shop', null, false);
    addStep('web_search', 'running', { note: 'Looking up three local bike shops and their open bays.' });
    addStep('web_search', 'done', { note: 'Found three shops with open bays this week.' });
    const info = addAgentBubble('I checked the bike shops and drafted a short launch note.\\n\\n- Three shops have open bays this week.\\n- The note is ready to send.\\n- Next step: pick a date.', false, true, { job: 'Plan a small launch' });
    info.finished = true; info.offerShown = false; info.offerEl = null;
    window.__p73info = info;
    addSkillOffer(info);
    return true;
  })()`);
  await sleep(500);
  await shot(cdp, 'chat', '#messages .bubble-row.agent', 'start');

  // 3. Image card + file card.
  await cdp.evalJs(`(async()=>{
    const info = window.__p73info;
    addFileCard('rook-board.png', ${JSON.stringify(samplePng)}, 18432);
    addFileCard('launch-notes.pdf', '/tmp/p73_proof_' + ${JSON.stringify(PHASE)} + '/launch-notes.pdf', 248000);
    return true;
  })()`);
  await sleep(700);
  R.info.imageCheck = await cdp.evalJs(`window.rook.fileDataUrl(${JSON.stringify(samplePng)}).then(r=>({ok:r.ok, err:r.error||'', len:(r.dataUrl||'').length}))`);
  await shot(cdp, 'image-card', '#messages .file-card.has-image', 'start');

  // 4. Skill chip.
  await cdp.evalJs(`(()=>{ const e=document.querySelector('#messages .skill-offer'); if(e) e.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(350);
  await shot(cdp, 'skill-chip', '#messages .skill-offer', 'center');

  // 5. Bots contact list / detail.
  await cdp.evalJs(`(async()=>{ await showView('hub-bots'); return true; })()`);
  await waitFor(cdp, `!!document.querySelector('.bot-contact')`);
  await sleep(350);
  await shot(cdp, 'bots', null);

  // 6. Per-bot options.
  await cdp.evalJs(`(async()=>{ await openBotSettings(1); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('botSetSave')`);
  await sleep(400);
  await shot(cdp, 'options', null);

  // 7. Marketplace.
  await cdp.evalJs(`(async()=>{ await showView('marketplace'); return true; })()`);
  await sleep(450);
  await shot(cdp, 'marketplace', null);

  // 8. Teams and one real team run.
  await cdp.evalJs(`(async()=>{ await showView('teams'); return true; })()`);
  await sleep(450);
  await cdp.evalJs(`(()=>{ const b=document.getElementById('newTeamBtn'); if(b) b.click(); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('teamForm')`);
  await setValue(cdp, 'teamNameInput', 'Local Reach crew');
  for (const id of [1, botIds.Scout, botIds.Writer]) await cdp.evalJs(`(()=>{const e=document.getElementById('teamFormBot-${id}'); if(e && !e.checked) e.click(); return true;})()`);
  await sleep(250);
  await cdp.evalJs(`document.getElementById('teamSaveBtn').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamCard-1')`);
  await sleep(350);
  await shot(cdp, 'teams', null);
  await cdp.evalJs(`document.getElementById('openTeam-1').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamChatHead')`);
  await sleep(300);
  await setValue(cdp, 'teamInput', 'Plan a small launch for our bike repair shop');
  await cdp.evalJs(`document.getElementById('teamSendBtn').click(); true`);
  await waitFor(cdp, `document.querySelectorAll('#teamChatMessages .team-table').length >= 1 && !teamChatUi.busy`, 40000);
  await sleep(500);
  await shot(cdp, 'team-run', '#teamChatMessages', 'end');

  // 9. Approvals inbox.
  await cdp.evalJs(`(async()=>{ await showView('approvals'); return true; })()`);
  await waitFor(cdp, `!!document.querySelector('#approvalsView h2')`);
  await sleep(550);
  await shot(cdp, 'approvals', null);

  // 10. Vault.
  await cdp.evalJs(`(async()=>{ await showView('vault'); return true; })()`);
  await sleep(600);
  await shot(cdp, 'vault', null);

  // 11. Library with one saved result.
  await cdp.evalJs(`(async()=>{ await window.rook.saveResult('Launch plan: pick a date, post the note, open Saturday bays.', 'launch-plan'); await showView('library'); return true; })()`);
  await sleep(700);
  await shot(cdp, 'library', null);

  // 12. Settings, About, What's new.
  await cdp.evalJs(`(async()=>{ await showView('settings'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('aboutCard')`);
  await sleep(600);
  await shot(cdp, 'settings', null);
  await cdp.evalJs(`(()=>{ const e=document.getElementById('aboutCard'); if(e) e.scrollIntoView({block:'start'}); return true; })()`);
  await sleep(350);
  await shot(cdp, 'about', '#aboutCard', 'start');
  await cdp.evalJs(`(()=>{ whatsNewState = { show: true, version: '0.53.0', title: "What's new in Rook 0.53.0", notes: ['A calmer messenger look in Normal and Abliterated modes.', 'Bots open as a contact list, with one clear options screen per bot.', 'Chat shows avatars, quiet timestamps, image cards and a jump-to-bottom button.'] }; renderWhatsNew(); return true; })()`);
  await sleep(350);
  await shot(cdp, 'whats-new', null);

  // 13. Abliterated start (dark red, no card).
  await cdp.evalJs(`(()=>{ document.getElementById('whatsNewClose').click(); applyMode('ABLITERATED'); renderChat([]); return true; })()`);
  await sleep(500);
  await shot(cdp, 'abliterated-settings', null);

  R.info.mode = PHASE;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  mark('done shots=' + R.shots.length);
  await closeApp();
  server.close();
  console.log('DONE', PHASE, R.shots.length, 'shots, layout problems', R.layoutProblems.length);
  process.exit(0);
})().catch(async (e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(path.join(OUT, `desktop-error-${PHASE}.json`), JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); } catch (x) {}
  await closeApp();
  process.exit(1);
});
