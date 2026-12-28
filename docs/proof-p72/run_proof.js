'use strict';
// Piece 72 real Electron proof.
// Runs the real desktop UI in Xvfb with proof-only patches (plaintext safeStorage, exact size IPC,
// deterministic save/open dialogs, local scripted model endpoint). Captures 1280x800, 640x800,
// 390x844 PNGs of Teams screens: screen, create, add/remove bot, lead change, rules, finished run
// with table, failed bot case, history and import/export. No live model or network service is called.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p72');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p72_proof';
const PACKS = path.join(TMP, 'packs');
const MODEL_PORT = 9618;
const CDP_PORT = 9619;
const DISPLAY = ':99';
const SIZES = [[1280, 800], [640, 800], [390, 844]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { checks: {}, shots: [], info: {}, layoutProblems: [] };
function mark(m) { try { fs.appendFileSync('/tmp/p72_progress.log', new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }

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
    if (/prices/i.test(prompt)) {
      return finalAnswer('1. Scout: Check prices at three local shops\n2. Writer: Draft a short price note\n3. Rook: List the next steps for Corbin');
    }
    return finalAnswer('1. Scout: Find three local bike shops with open bays\n2. Writer: Draft a short launch note for the shop\n3. Rook: Check the note and list the next steps');
  }
  if (/^You are the lead bot/i.test(prompt) && /Team step results:/i.test(prompt)) {
    if (/What the team could not do|skipped|could not do it/i.test(prompt)) {
      return finalAnswer('Scout checked shop prices and I listed the next steps, but Writer could not draft the note.\n\nWhat the team could not do:\n- Writer: draft the price note');
    }
    return finalAnswer('The team found three local shops, drafted the launch note and listed the next steps. Nothing was left undone.');
  }
  const m = prompt.match(/^You are ([^.]+)\. Team goal:/i);
  if (m) {
    const name = m[1].trim();
    const failedRun = /prices/i.test(prompt);
    if (name === 'Writer' && failedRun) return '';
    if (name === 'Scout') return finalAnswer(failedRun ? 'I checked three local shops and their prices this week.' : 'I found three local bike shops with open bays this week.');
    if (name === 'Writer') return finalAnswer('I drafted a short launch note for the shop.');
    if (name === 'Rook') return finalAnswer(failedRun ? 'I listed three next steps for you.' : 'I checked the note and listed three next steps.');
    return finalAnswer('I finished my step for the team.');
  }
  return finalAnswer('I finished my step for the team.');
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

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(PACKS, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f));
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

  // Seed three real bots plus Rook's role through the real IPC API.
  const seeded = await cdp.evalJs(`(async()=>{
    const out = [];
    out.push(await window.rook.botUpdate(1, { job: 'Keeps the team on track and checks the work' }));
    out.push(await window.rook.botCreate({ name: 'Scout', job: 'Finds local leads and facts', color: 'teal', instructions: 'Look things up and report short facts.' }));
    out.push(await window.rook.botCreate({ name: 'Writer', job: 'Drafts short notes', color: 'blue', instructions: 'Write short plain notes.' }));
    out.push(await window.rook.botCreate({ name: 'Errand runner', job: 'Books follow-ups and runs errands', color: 'amber', instructions: 'Handle small errands.' }));
    return out.map((x)=>({ ok: x && x.ok, id: x && x.bot && x.bot.id, name: x && x.bot && x.bot.name }));
  })()`);
  R.info.seeded = seeded;
  R.checks.botsSeeded = seeded.length === 4 && seeded.every((x) => x.ok) && seeded.some((x) => x.name === 'Scout') && seeded.some((x) => x.name === 'Writer') && seeded.some((x) => x.name === 'Errand runner');
  const botIds = {};
  for (const b of seeded) if (b.name) botIds[b.name] = b.id;
  const rookId = 1, scoutId = botIds.Scout, writerId = botIds.Writer, errandId = botIds['Errand runner'];
  mark('seeded ' + JSON.stringify(botIds));

  // 1. Teams screen (empty state before create).
  await cdp.evalJs(`(async()=>{ await showView('teams'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('teamsEmpty')`);
  await shot(cdp, 'teams', null);
  mark('teams screen');

  // 2. Create form with all three bots picked.
  await cdp.evalJs(`document.getElementById('newTeamBtn').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamForm')`);
  await setValue(cdp, 'teamNameInput', 'Local Reach crew');
  for (const id of [rookId, scoutId, writerId]) await cdp.evalJs(`(()=>{const e=document.getElementById('teamFormBot-${id}'); if(e && !e.checked) e.click(); return true;})()`);
  await sleep(350);
  R.info.createFormText = await cdp.evalJs(`document.getElementById('teamForm').innerText`);
  await shot(cdp, 'create', '#teamForm');
  await cdp.evalJs(`document.getElementById('teamSaveBtn').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamCard-1')`);
  await sleep(350);
  R.info.initialTeamText = await cdp.evalJs(`document.getElementById('teamCard-1').innerText`);
  R.checks.createTeamShowsLeadRolesAndRules = /Local Reach crew/.test(R.info.initialTeamText) && /Lead: Rook/.test(R.info.initialTeamText) && /Scout/.test(R.info.initialTeamText) && /Writer/.test(R.info.initialTeamText) && /Finds local leads and facts/.test(R.info.initialTeamText);
  await shot(cdp, 'team-screen', '#teamCard-1');
  mark('created');

  // 3. Rules card: model per bot, apps per bot, step limit, approval switches.
  await cdp.evalJs(`document.getElementById('rulesTeam-1').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamRulesCard-1')`);
  await setValue(cdp, `ruleModel-1-${scoutId}`, 'gemini');
  await setValue(cdp, `ruleModel-1-${writerId}`, 'nvidia');
  await setValue(cdp, 'ruleStepLimit-1', '3');
  const apps = await cdp.evalJs(`window.rook.teamsGet().then(s=>s.apps.map(a=>a.key))`);
  R.info.apps = apps;
  if (apps && apps.length) {
    await cdp.evalJs(`(()=>{const e=document.getElementById('ruleApp-1-${writerId}-${apps[0]}'); if(e && e.checked) e.click(); return true;})()`);
    await cdp.evalJs(`(()=>{const e=document.getElementById('ruleApp-1-${scoutId}-${apps[0]}'); if(e && e.checked) e.click(); return true;})()`);
  }
  await sleep(300);
  await shot(cdp, 'rules', '#teamRulesCard-1');
  await cdp.evalJs(`document.getElementById('ruleSave-1').click(); true`);
  await waitFor(cdp, `!document.getElementById('teamRulesCard-1') && !!document.getElementById('teamRulesSummary-1')`);
  await sleep(300);
  const rulesSummary = await cdp.evalJs(`document.getElementById('teamRulesSummary-1').textContent`);
  R.info.rulesSummary = rulesSummary;
  R.checks.rulesSavedStepLimitAndApprovals = /up to 3 steps per run/.test(rulesSummary) && /Approval cards: send, pay, delete/i.test(rulesSummary);
  mark('rules');

  // 4. Lead change to Writer.
  await setValue(cdp, 'teamLeadSelect-1', String(writerId));
  await waitFor(cdp, `document.getElementById('teamCard-1').innerText.includes('Lead: Writer')`);
  await sleep(300);
  R.info.leadChangedText = await cdp.evalJs(`document.getElementById('teamCard-1').innerText`);
  R.checks.leadChangeShown = /Lead: Writer/.test(R.info.leadChangedText) && /Writer \(lead\) — Drafts short notes/.test(R.info.leadChangedText);
  await shot(cdp, 'lead-change', '#teamCard-1');
  mark('lead');

  // 5. Add bot (Errand runner) then remove it.
  await cdp.evalJs(`document.getElementById('addBotTeam-1').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamAddRow-1')`);
  await setValue(cdp, 'teamAddSelect-1', String(errandId));
  await sleep(300);
  await shot(cdp, 'add-bot', '#teamAddRow-1', 'center');
  await cdp.evalJs(`document.getElementById('teamAddSave-1').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamBot-1-${errandId}')`);
  await sleep(300);
  R.checks.botAddedShown = await cdp.evalJs(`document.getElementById('teamCard-1').innerText.includes('Errand runner')`);
  await cdp.evalJs(`document.getElementById('removeBot-1-${errandId}').click(); true`);
  await waitFor(cdp, `!document.getElementById('teamBot-1-${errandId}')`);
  await sleep(300);
  R.info.removeMessage = await cdp.evalJs(`(document.getElementById('teamsMessage')||{}).textContent||''`);
  R.checks.botRemovedKept = /Removed Errand runner from Local Reach crew\. The bot was kept\./.test(R.info.removeMessage) && await cdp.evalJs(`window.rook.memory().then(m=>m.bots.some(b=>b.name==='Errand runner'))`);
  await shot(cdp, 'remove-bot', '#teamsMessage', 'start');
  mark('add-remove');

  // 6. Export team pack (deterministic save dir) and read it back.
  await cdp.evalJs(`document.getElementById('exportTeam-1').click(); true`);
  await waitFor(cdp, `((document.getElementById('teamsMessage')||{}).textContent||'').includes('Exported team pack')`);
  const exportMessage = await cdp.evalJs(`document.getElementById('teamsMessage').textContent`);
  R.info.exportMessage = exportMessage;
  const packFile = path.join(PACKS, 'Local Reach crew.rookpack');
  const packFileAlt = path.join(PACKS, 'Local-Reach-crew.rookpack');
  const usedPack = fs.existsSync(packFile) ? packFile : packFileAlt;
  R.info.packFile = usedPack;
  R.checks.exportWrotePackWithSettings = fs.existsSync(usedPack) && (() => {
    const p = JSON.parse(fs.readFileSync(usedPack, 'utf8'));
    const settings = p.team && p.team.settings;
    return p.kind === 'team' && !!settings && settings.lead === 'Writer' && !!settings.rules && Number(settings.rules.stepLimit) === 3 && String(settings.rules.apps && settings.rules.apps.Writer || '').length >= 0;
  })();
  await shot(cdp, 'export', '#teamsMessage', 'start');
  mark('export');

  // 7. Import preview from the same pack file.
  await cdp.evalJs(`window.rook.proofSetNextOpenFile(${JSON.stringify(usedPack)}).then(()=>true)`);
  await cdp.evalJs(`document.getElementById('teamImportBtn').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamImportPreview')`);
  await sleep(350);
  R.info.importPreviewText = await cdp.evalJs(`document.getElementById('teamImportPreview').innerText`);
  R.checks.importPreviewShowsLeadAndRules = /Local Reach crew/.test(R.info.importPreviewText) && /Lead: Writer/.test(R.info.importPreviewText) && /Step limit: 3/.test(R.info.importPreviewText);
  await shot(cdp, 'import', '#teamImportPreview');
  await cdp.evalJs(`document.getElementById('teamImportConfirm').click(); true`);
  await waitFor(cdp, `!document.getElementById('teamImportPreview')`);
  await sleep(300);
  R.info.importMessage = await cdp.evalJs(`(document.getElementById('teamsMessage')||{}).textContent||''`);
  mark('import');

  // 8. Team run in chat: one goal, one thread, final answer and who-did-what table.
  await cdp.evalJs(`document.getElementById('openTeam-1').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamChatHead') && document.getElementById('teamChatHead').innerText.includes('Local Reach crew')`);
  await sleep(300);
  await setValue(cdp, 'teamInput', 'Plan a small launch for our bike repair shop');
  await cdp.evalJs(`document.getElementById('teamSendBtn').click(); true`);
  await waitFor(cdp, `document.querySelectorAll('#teamChatMessages .team-table').length >= 1 && !teamChatUi.busy`, 40000);
  await sleep(400);
  R.info.successChatText = await cdp.evalJs(`document.getElementById('teamChatMessages').innerText`);
  R.checks.successRunThreadAndTable = /Plan a small launch for our bike repair shop/.test(R.info.successChatText) && /Plan:/.test(R.info.successChatText) && /I found three local bike shops/.test(R.info.successChatText) && /I drafted a short launch note/.test(R.info.successChatText) && /Who did what/.test(R.info.successChatText) && /Nothing was left undone/.test(R.info.successChatText);
  await shot(cdp, 'run-success', '#teamChatMessages .team-table-wrap', 'end');
  mark('run success');

  // 9. Failed bot case: Writer fails twice (retried once, skipped, named in what could not be done).
  await setValue(cdp, 'teamInput', 'Check shop prices and draft a price note');
  await cdp.evalJs(`document.getElementById('teamSendBtn').click(); true`);
  await waitFor(cdp, `document.querySelectorAll('#teamChatMessages .team-table').length >= 2 && !teamChatUi.busy`, 60000);
  await sleep(400);
  R.info.failChatText = await cdp.evalJs(`document.getElementById('teamChatMessages').innerText`);
  R.checks.failedBotRetriedThenSkippedPlainly = /Writer failed on "Draft a short price note"\. Retrying once\./.test(R.info.failChatText) && /Skipped Writer after one retry/.test(R.info.failChatText) && /What the team could not do/.test(R.info.failChatText) && /Could not do it/.test(R.info.failChatText);
  await shot(cdp, 'failed-bot', '#teamChatMessages .team-table-wrap:last-of-type', 'end', `(()=>{const ns=[...document.querySelectorAll('#teamChatMessages .group-system')]; const n=ns.reverse().find(x=>x.textContent.includes('Skipped Writer')); if(n) n.scrollIntoView({block:'center'}); return true;})()`);
  mark('run failed');

  // 10. Back to Teams; history shows both runs with goal, result, who did what and usage line.
  await cdp.evalJs(`document.getElementById('teamBackBtn').click(); true`);
  await waitFor(cdp, `!!document.getElementById('teamHistory-1')`);
  await sleep(350);
  R.info.historyText = await cdp.evalJs(`document.getElementById('teamHistory-1').innerText`);
  R.checks.historyShowsLastRuns = /Plan a small launch for our bike repair shop/.test(R.info.historyText) && /Check shop prices and draft a price note/.test(R.info.historyText) && /Finished with skipped work/.test(R.info.historyText) && /Writer: skipped/.test(R.info.historyText) && /Tokens: not known/.test(R.info.historyText);
  await shot(cdp, 'history', '#teamHistory-1', 'start');
  mark('history');

  // 11. Delete confirm card plainly says bots are never deleted (cancel after shot).
  await cdp.evalJs(`document.getElementById('deleteTeam-1').click(); true`);
  await waitFor(cdp, `!!document.getElementById('deleteTeamCard')`);
  await sleep(300);
  R.info.deleteCardText = await cdp.evalJs(`document.getElementById('deleteTeamCard').innerText`);
  R.checks.deleteCardSaysBotsKept = /The bots themselves are not deleted/.test(R.info.deleteCardText);
  await shot(cdp, 'delete-confirm', '#deleteTeamCard');
  await cdp.evalJs(`document.getElementById('cancelDeleteTeam').click(); true`);
  mark('delete card');

  // Verify the real UI shell shows no layout problems at 390x844 across all states.
  R.checks.layout390NoOverflowOrOverlap = R.layoutProblems.length === 0;
  R.info.modelRequests = modelRequests.length;
  R.checks.scriptedModelWasCalled = modelRequests.length > 0;
  await closeApp();
  R.allChecksPass = Object.values(R.checks).every(Boolean);
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2) + '\n');
  console.log('CHECKS', JSON.stringify(R.checks, null, 2));
  console.log('LAYOUT PROBLEMS', JSON.stringify(R.layoutProblems, null, 2));
  console.log('RESULT', R.allChecksPass ? 'ALL CHECKS PASS' : 'SOME CHECKS FAILED');
  server.close();
  process.exit(R.allChecksPass ? 0 : 1);
})().catch((e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(RESULT, JSON.stringify({ ...R, error: String(e && e.stack || e) }, null, 2) + '\n'); } catch (err) {}
  try { server.close(); } catch (err) {}
  if (child) { try { child.kill('SIGKILL'); } catch (err) {} }
  process.exit(1);
});
