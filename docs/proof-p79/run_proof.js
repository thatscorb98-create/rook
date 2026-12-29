'use strict';
// Piece 79 real Electron proof: per-connector account list, account picker, remove one and remove last.
// Runs the real desktop app on Xvfb at 390x844 and 1280x800 with a local Slack + Gemini mock server.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p79');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p79_desktop_proof';
const CDP_PORT = 9657;
const MOCK_PORT = 8791;
const DISPLAY = process.env.DISPLAY || ':99';
const SIZES = [[390, 844], [1280, 800]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { ok: true, checks: {}, shots: [], info: {}, layoutProblems: [] };
const LINE_QUESTION = 'Which Slack workspace: Work (Acme Workspace) or Personal (Personal Workspace)?';
const LINE_WORK_RESULT = 'Work (Acme Workspace) says: #general and #work-only.';

function slackTeam(token) {
  return String(token || '').includes('personal') ? 'Personal Workspace' : 'Acme Workspace';
}

function geminiAnswer(body) {
  const contents = Array.isArray(body && body.contents) ? body.contents : [];
  const users = contents.filter((c) => c && c.role === 'user');
  const last = users.length ? users[users.length - 1] : null;
  const text = last && Array.isArray(last.parts) ? last.parts.map((p) => String((p && p.text) || '')).join('\n') : '';
  const low = text.toLowerCase();
  if (low.includes('tool result')) {
    const m = /Which Slack workspace:[^\n]*/i.exec(text);
    if (m) return m[0].trim();
    if (low.includes('source: slack account work')) return LINE_WORK_RESULT;
    if (low.includes('source: slack account personal')) return 'Personal (Personal Workspace) says: #general and #family.';
    if (low.includes('is off now') || low.includes('not connected') || low.includes('is off')) {
      const first = text.split('\n').map((x) => x.trim()).filter(Boolean)[1] || 'That connector is off.';
      return first;
    }
    return 'Done.';
  }
  if (low.includes('check my slack channels') || low.trim() === 'use work' || low.includes('use personal')) {
    return JSON.stringify({ tool: 'slack_list_channels', args: { limit: 10 }, note: 'checking your Slack channels' });
  }
  return 'Local scripted reply. Nothing left this machine.';
}

function startMock() {
  const channels = (token) => {
    const personal = String(token || '').includes('personal');
    return personal
      ? [{ id: 'C001', name: 'general', is_private: false, num_members: 4 }, { id: 'C003', name: 'family', is_private: false, num_members: 3 }]
      : [{ id: 'C001', name: 'general', is_private: false, num_members: 12 }, { id: 'C002', name: 'work-only', is_private: true, num_members: 5 }];
  };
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
      if (url.startsWith('/slack/')) {
        const method = url.slice('/slack/'.length).split('?')[0];
        const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (method === 'auth.test') return send(200, { ok: true, team: slackTeam(token), team_id: token.includes('personal') ? 'T2' : 'T1', user: 'rook', user_id: 'U1' });
        if (method === 'conversations.list') return send(200, { ok: true, channels: channels(token) });
        if (method === 'users.list') return send(200, { ok: true, members: [] });
        return send(200, { ok: false, error: 'unknown_method' });
      }
      if (url.includes('/gemini/')) {
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { body = {}; }
        return send(200, { candidates: [{ content: { role: 'model', parts: [{ text: geminiAnswer(body) }] }, finishReason: 'STOP' }] });
      }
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
  if (!ep.includes(geminiOld)) throw new Error('Gemini base line not found in proof copy');
  ep = ep.replace(geminiOld, `const GEMINI_BASE = 'http://127.0.0.1:${MOCK_PORT}/gemini';`);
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
    GOOGLE_GEMINI_API_KEY: 'proof-local-key', NVIDIA_API_KEY: '', KITANI_API_KEY: '',
    ROOK_SLACK_API_BASE: `http://127.0.0.1:${MOCK_PORT}/slack`,
    ROOK_GITHUB_API_BASE: `http://127.0.0.1:${MOCK_PORT}/github`,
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
  for (const e of view.querySelectorAll('.card, button, input, select, .bubble, .connector-accounts, .connector-account-row')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1) problems.push(label(e) + ' left ' + Math.round(r.left));
    if (r.right > vw + 1) problems.push(label(e) + ' right ' + Math.round(r.right) + ' > ' + vw);
  }
  for (const e of view.querySelectorAll('.connector-account-row, .connector-accounts, .card')) {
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
      // Some cards sit below the top of a scroll container; scrollIntoView centers them.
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
  await sleep(500);

  // Seed two real Slack accounts through the real Connections save path against the local Slack server.
  const saveWork = await cdp.evalJs(`window.rook.connectionsSaveSlack({ token: 'xoxb-work', workspace: 'Acme Workspace', label: 'Work', address: 'Acme Workspace', accountId: '' })`);
  const savePersonal = await cdp.evalJs(`window.rook.connectionsSaveSlack({ token: 'xoxb-personal', workspace: 'Personal Workspace', label: 'Personal', address: 'Personal Workspace', accountId: 'slack:personal' })`);
  R.info.saveWork = { ok: !!(saveWork && saveWork.ok), line: saveWork && saveWork.line };
  R.info.savePersonal = { ok: !!(savePersonal && savePersonal.ok), line: savePersonal && savePersonal.line };
  if (!R.info.saveWork.ok || !R.info.savePersonal.ok) throw new Error('seeding Slack accounts failed: ' + JSON.stringify(R.info));
  const seeded = await cdp.evalJs(`window.rook.connectorAccounts()`);
  R.checks.seeded = seeded;
  const slackSeeded = (seeded.connectors || []).find((c) => c.key === 'slack');
  if (!slackSeeded || slackSeeded.accounts.length !== 2) throw new Error('expected 2 Slack accounts, got ' + JSON.stringify(slackSeeded));
  if (!slackSeeded.accounts[0].isDefault || slackSeeded.accounts[0].label !== 'Work') throw new Error('first account must be default Work');
  if (!slackSeeded.accounts.every((a) => a.signedIn)) throw new Error('both Slack accounts should be signed in on this device');

  // 1. Settings > Connections account list with two accounts, default marker and buttons.
  await cdp.evalJs(`(async()=>{ await showView('settings'); await renderSettings(); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('connAccounts-slack')`, 15000);
  await cdp.evalJs(`(()=>{ const c=document.getElementById('connAccounts-slack'); if(c) c.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(300);
  R.checks.accountsCard = await cdp.evalJs(`(()=>{ const c=document.getElementById('connAccounts-slack'); return c ? c.textContent : ''; })()`);
  for (const must of ['Work (Acme Workspace) · Default · Signed in', 'Personal (Personal Workspace) · Signed in', 'Make default', 'Remove', 'Add account']) {
    if (!R.checks.accountsCard.includes(must)) throw new Error('accounts card missing: ' + must + ' in ' + R.checks.accountsCard);
  }
  await shot(cdp, 'accounts-list-two', { selector: '#connAccounts-slack' });

  // 2. Real chat task with two accounts asks which account in plain words.
  await cdp.evalJs(`(async()=>{ await window.rook.chatNew(1); await showView('chat'); return true; })()`);
  await sleep(350);
  await cdp.evalJs(`send('check my slack channels', [], false)`);
  await waitFor(cdp, `document.body.textContent.includes('Which Slack workspace: Work (Acme Workspace) or Personal (Personal Workspace)?')`, 25000);
  await waitFor(cdp, `!busy`, 25000);
  await sleep(300);
  R.checks.questionShown = await cdp.evalJs(`document.body.textContent.includes(${JSON.stringify(LINE_QUESTION)})`);
  await shot(cdp, 'account-picker-question');

  // 3. Answer up front "use work": no second question, real Slack call uses Work account.
  await cdp.evalJs(`send('use work', [], false)`);
  await waitFor(cdp, `document.body.textContent.includes(${JSON.stringify(LINE_WORK_RESULT)})`, 25000);
  await waitFor(cdp, `!busy`, 25000);
  await sleep(350);
  const chatText = await cdp.evalJs(`document.getElementById('messages').textContent`);
  R.checks.pickerResult = chatText;
  if (!chatText.includes('Work (Acme Workspace)')) throw new Error('chat result missing Work account');
  if (!chatText.includes('#work-only')) throw new Error('chat result missing Work channels');
  if (chatText.includes('#family')) throw new Error('chat result mixed Personal channels with Work');
  if ((chatText.match(/Which Slack workspace:/g) || []).length !== 1) throw new Error('Rook asked again after up-front phrase');
  await shot(cdp, 'account-picker-result');

  // 4. Options: remove one account; the other stays.
  await cdp.evalJs(`(async()=>{ await showView('settings'); await renderSettings(); return true; })()`);
  await waitFor(cdp, `!!document.querySelector('#connAccounts-slack .connector-account-row')`, 15000);
  await cdp.evalJs(`(()=>{ const rows=[...document.querySelectorAll('#connAccounts-slack .connector-account-row')]; const row=rows.find(r=>r.textContent.includes('Personal')); if(!row) return false; const b=[...row.querySelectorAll('button')].find(x=>x.textContent.trim()==='Remove'); if(!b) return false; b.click(); return true; })()`);
  await waitFor(cdp, `window.rook.connectorAccounts().then(a=>{ const s=(a.connectors||[]).find(c=>c.key==='slack'); return !!(s && s.accounts.length===1 && s.accounts[0].label==='Work' && s.accounts[0].isDefault && s.accounts[0].signedIn); })`, 15000);
  await waitFor(cdp, `(()=>{ const c=document.getElementById('connAccounts-slack'); return !!(c && c.textContent.includes('Work') && !c.textContent.includes('Personal')); })()`, 15000);
  await cdp.evalJs(`(()=>{ const c=document.getElementById('connAccounts-slack'); if(c) c.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(350);
  R.checks.afterRemove = await cdp.evalJs(`document.getElementById('connAccounts-slack').textContent`);
  if (!R.checks.afterRemove.includes('Work (Acme Workspace) · Default · Signed in')) throw new Error('remaining account not intact');
  if (R.checks.afterRemove.includes('Personal')) throw new Error('removed account still shown');
  await shot(cdp, 'accounts-after-remove', { selector: '#connAccounts-slack' });

  // 5. Remove the last account: connector turns off cleanly.
  await cdp.evalJs(`(()=>{ const rows=[...document.querySelectorAll('#connAccounts-slack .connector-account-row')]; const row=rows.find(r=>r.textContent.includes('Work')); if(!row) return false; const b=[...row.querySelectorAll('button')].find(x=>x.textContent.trim()==='Remove'); if(!b) return false; b.click(); return true; })()`);
  await waitFor(cdp, `window.rook.connectorAccounts().then(a=>{ const s=(a.connectors||[]).find(c=>c.key==='slack'); return !!(s && s.accounts.length===0); })`, 15000);
  await waitFor(cdp, `(()=>{ const c=document.getElementById('connAccounts-slack'); return !!(c && c.textContent.includes('No accounts yet')); })()`, 15000);
  const offState = await cdp.evalJs(`window.rook.connectionsState()`);
  R.checks.afterLastRemove = { card: await cdp.evalJs(`document.getElementById('connAccounts-slack').textContent`), slackConnected: !!(offState && offState.slack && offState.slack.connected) };
  if (R.checks.afterLastRemove.slackConnected) throw new Error('Slack should be disconnected after removing last account');
  await cdp.evalJs(`(()=>{ const c=document.getElementById('connAccounts-slack'); if(c) c.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(350);
  await shot(cdp, 'accounts-connector-off', { selector: '#connAccounts-slack' });

  R.checks.layoutProblems = R.layoutProblems;
  R.ok = R.layoutProblems.length === 0
    && R.checks.accountsCard.includes('Work (Acme Workspace) · Default · Signed in')
    && R.checks.questionShown === true
    && String(R.checks.pickerResult).includes('Work (Acme Workspace)')
    && String(R.checks.pickerResult).includes('#work-only')
    && !String(R.checks.pickerResult).includes('#family')
    && R.checks.afterRemove.includes('Work (Acme Workspace) · Default · Signed in')
    && R.checks.afterLastRemove.card.includes('No accounts yet')
    && R.checks.afterLastRemove.slackConnected === false;
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  await closeApp();
  if (mock) mock.close();
  console.log('DONE', R.shots.length, 'shots, layout problems', R.layoutProblems.length, JSON.stringify({ accountsCard: R.checks.accountsCard, afterRemove: R.checks.afterRemove, afterLastRemove: R.checks.afterLastRemove }));
  process.exit(R.ok ? 0 : 1);
})().catch(async (e) => {
  console.error('PROOF FAILED', e && e.stack || e);
  try { fs.writeFileSync(path.join(OUT, 'desktop-error.json'), JSON.stringify({ error: String(e && e.stack || e) }, null, 2)); } catch (x) {}
  await closeApp();
  if (mock) try { mock.close(); } catch (x) {}
  process.exit(1);
});
