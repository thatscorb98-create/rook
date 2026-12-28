'use strict';
// Piece 71b real Electron proof.
// Runs the real desktop UI in Xvfb with proof-only patches (plaintext safeStorage, resize IPC)
// against a local mock GitHub releases API. Captures exact 1280x800, 640x800 and 390x844 PNGs.
// Also swaps the previous 0.50.0 build for this 0.51.0 build on the same app folder and app data.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn, execSync } = require('node:child_process');

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/proof-p71b');
const SHOTS = path.join(OUT, 'shots');
const RESULT = path.join(OUT, 'desktop-result.json');
const TMP = '/tmp/p71b_proof';
const MOCK_PORT = 9612;
const CDP_PORT = 9613;
const DISPLAY = ':99';
const SIZES = [[1280, 800], [640, 800], [390, 844]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { checks: {}, shots: [], info: {} };
function mark(m) { try { fs.appendFileSync('/tmp/p71b_progress.log', new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }

// ---------- mock releases API ----------
const setupBytes = Buffer.from('P71B fake Rook setup bytes for the real download + sha256 path');
const setupSha = crypto.createHash('sha256').update(setupBytes).digest('hex');
let feedVersion = '0.52.0';
function releaseJson(version) {
  return [{
    id: 7100,
    tag_name: `desktop-v${version}`,
    name: `Rook ${version}`,
    draft: false,
    prerelease: false,
    assets: [
      { id: 7101, name: `Rook-Setup-${version}.exe`, size: setupBytes.length, browser_download_url: `http://127.0.0.1:${MOCK_PORT}/download/Rook-Setup-${version}.exe`, digest: `sha256:${setupSha}` },
      { id: 7102, name: `Rook-${version}-win.zip`, size: 10, browser_download_url: `http://127.0.0.1:${MOCK_PORT}/download/Rook-${version}-win.zip` },
    ],
  }];
}
const server = http.createServer((req, res) => {
  if (req.url && req.url.startsWith('/repos/thatscorb98-create/rook/releases')) {
    const body = JSON.stringify(releaseJson(feedVersion));
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return;
  }
  if (req.url && req.url.startsWith('/download/')) {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': setupBytes.length });
    res.end(setupBytes);
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end('{}');
});

// ---------- proof-only app copies ----------
function patchProof(appDir) {
  const mainFile = path.join(appDir, 'src/main/main.js');
  let main = fs.readFileSync(mainFile, 'utf8');
  const reqLine = "const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, net, Tray, Menu, nativeImage, safeStorage } = require('electron');";
  if (!main.includes('setUsePlainTextEncryption')) {
    main = main.replace(reqLine, reqLine + "\ntry { if (safeStorage && typeof safeStorage.setUsePlainTextEncryption === 'function') safeStorage.setUsePlainTextEncryption(true); } catch (e) { /* proof-only Linux Xvfb */ }");
  }
  if (!main.includes("proof:resizeWindow")) {
    const marker = 'function createWindow() {';
    const proof = [
      "ipcMain.handle('proof:resizeWindow', (e, { w, h } = {}) => {",
      '  try {',
      '    const bw = BrowserWindow.fromWebContents(e.sender);',
      '    if (bw) { bw.setResizable(true); bw.setMinimumSize(300, 400); bw.setContentSize(Math.round(Number(w) || 1000), Math.round(Number(h) || 700)); }',
      '    return true;',
      '  } catch (err) { return false; }',
      '});',
      '',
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
  fs.cpSync(path.join(ROOT, 'desktop'), dest, {
    recursive: true,
    filter: (src) => path.basename(src) !== 'node_modules',
  });
  fs.symlinkSync(path.join(ROOT, 'desktop/node_modules'), path.join(dest, 'node_modules'), 'dir');
  patchProof(dest);
}

function copyPreviousDesktop(dest) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p71b-prev-'));
  execSync(`git archive backup-before-p71b-update-loop desktop | tar -x -C ${JSON.stringify(tmp)}`, { cwd: ROOT, stdio: 'pipe' });
  fs.cpSync(path.join(tmp, 'desktop'), dest, { recursive: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.symlinkSync(path.join(ROOT, 'desktop/node_modules'), path.join(dest, 'node_modules'), 'dir');
  patchProof(dest);
}

function overwriteWithCurrent(dest) {
  for (const name of fs.readdirSync(dest)) {
    if (name === 'node_modules') continue;
    fs.rmSync(path.join(dest, name), { recursive: true, force: true });
  }
  for (const name of fs.readdirSync(path.join(ROOT, 'desktop'))) {
    if (name === 'node_modules') continue;
    fs.cpSync(path.join(ROOT, 'desktop', name), path.join(dest, name), { recursive: true });
  }
  patchProof(dest);
}

// ---------- Electron + CDP ----------
const electronPath = path.join(ROOT, 'desktop/node_modules/electron/dist/electron');
let child = null;
async function launch(appDir, configDir, port, label) {
  mark('launch ' + label);
  fs.mkdirSync(configDir, { recursive: true });
  const homeDir = path.join(TMP, 'home');
  fs.mkdirSync(homeDir, { recursive: true });
  child = spawn(electronPath, [appDir, '--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu'], {
    cwd: appDir,
    detached: false,
    stdio: 'ignore',
    env: {
      ...process.env,
      DISPLAY,
      LD_LIBRARY_PATH: '/tmp/xvfbroot/usr/lib/x86_64-linux-gnu:/workspace/homes/c9c3a065e5805c71f09a5b12/tools/sysroot/usr/lib/x86_64-linux-gnu',
      HOME: homeDir,
      XDG_CONFIG_HOME: configDir,
      FONTCONFIG_FILE: '/tmp/p70_fonts.conf',
      ROOK_UPDATE_API_BASE: `http://127.0.0.1:${MOCK_PORT}`,
      ROOK_UPDATE_CHECK: '1',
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
  throw new Error('Electron did not open a CDP target for ' + label);
}
async function closeApp() {
  if (!child) return;
  const c = child;
  child = null;
  try { c.kill('SIGTERM'); } catch (e) {}
  await Promise.race([new Promise((res) => c.once('exit', res)), sleep(2500)]);
  try { c.kill('SIGKILL'); } catch (e) {}
  await sleep(900);
}
async function waitFor(cdp, expr, ms = 15000) {
  const end = Date.now() + ms;
  let lastErr = '';
  while (Date.now() < end) {
    try {
      const v = await cdp.evalJs(expr);
      if (v) return v;
    } catch (e) { lastErr = String(e && e.message || e); }
    await sleep(160);
  }
  throw new Error('timeout waiting for: ' + expr + (lastErr ? ' | ' + lastErr : ''));
}
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
async function shot(cdp, label, selector, block = 'center') {
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(360);
    if (selector) {
      const found = await cdp.evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false; e.scrollIntoView({block:${JSON.stringify(block)}}); return true;})()`);
      if (!found) throw new Error('shot selector not found: ' + selector);
    }
    await sleep(180);
    const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(SHOTS, `${label}-${w}x${h}.png`);
    fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
    const dim = pngSize(file);
    R.shots.push({ name: `${label}-${w}x${h}.png`, w: dim.w, h: dim.h });
    console.log('SHOT', label, `${w}x${h}`);
    if (dim.w !== w || dim.h !== h) throw new Error(`wrong shot size for ${label}: ${dim.w}x${dim.h}`);
  }
}
async function isVisible(cdp, id) {
  return cdp.evalJs(`(()=>{const e=document.getElementById(${JSON.stringify(id)}); if(!e) return false; const s=getComputedStyle(e); const r=e.getBoundingClientRect(); return !e.classList.contains('hidden') && s.display!=='none' && s.visibility!=='hidden' && r.width>0 && r.height>0;})()`);
}
async function closeWhatsNew(cdp) {
  if (await isVisible(cdp, 'whatsNewWrap')) {
    await cdp.evalJs(`document.getElementById('whatsNewClose').click(); true`);
    await waitFor(cdp, `!document.getElementById('whatsNewWrap') || document.getElementById('whatsNewWrap').classList.contains('hidden')`);
  }
}
async function readAboutLine(cdp) {
  await cdp.evalJs(`(async()=>{ await showView('settings'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('updateAboutLine')`);
  await sleep(350);
  return cdp.evalJs(`document.getElementById('updateAboutLine').textContent`);
}

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f));
  await new Promise((res) => server.listen(MOCK_PORT, '127.0.0.1', res));
  mark('server');

  // ================= Scenario A: current 0.51.0 build =================
  const curApp = path.join(TMP, 'cur_app');
  const curConfig = path.join(TMP, 'config_current');
  fs.mkdirSync(curApp, { recursive: true });
  copyCurrentDesktop(curApp);
  feedVersion = '0.52.0';

  let cdp = await launch(curApp, curConfig, CDP_PORT, 'current-first');
  await waitFor(cdp, `!!document.getElementById('whatsNewWrap') && !document.getElementById('whatsNewWrap').classList.contains('hidden')`);
  R.info.whatsNewTitle = await cdp.evalJs(`document.getElementById('whatsNewTitle').textContent`);
  R.info.whatsNewNotes = await cdp.evalJs(`document.getElementById('whatsNewList').innerText`);
  R.checks.whatsNewFirstLaunch = /What's new in Rook 0\.51\.0/.test(R.info.whatsNewTitle) && /update prompt no longer keeps coming back/i.test(R.info.whatsNewNotes);
  await shot(cdp, 'whats-new', '#whatsNewWrap', 'start');
  await closeWhatsNew(cdp);

  await waitFor(cdp, `((document.getElementById('updateTitle')||{}).textContent||'').includes('Rook 0.52.0 is ready')`);
  R.info.updateTitle = await cdp.evalJs(`document.getElementById('updateTitle').textContent`);
  R.info.updateLine = await cdp.evalJs(`document.getElementById('updateLine').textContent`);
  R.checks.updateCardVisible = await isVisible(cdp, 'updateWrap');
  await shot(cdp, 'update-card', '#updateWrap', 'start');

  R.info.stateLine = await readAboutLine(cdp);
  R.checks.stateLineShowsVersionsAndCheck = /Your version: 0\.51\.0/.test(R.info.stateLine) && /Latest version: 0\.52\.0/.test(R.info.stateLine) && /Last checked: \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/.test(R.info.stateLine) && await cdp.evalJs(`document.getElementById('checkUpdatesBtn').textContent.trim()==='Check for updates'`);
  // Dismiss the update card so the state line screenshot is clean, then use the manual
  // Check for updates button in About to bring the update card back.
  await cdp.evalJs(`document.getElementById('updateLaterBtn').click(); true`);
  await waitFor(cdp, `document.getElementById('updateWrap').classList.contains('hidden')`);
  await cdp.evalJs(`(async()=>{ await showView('settings'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('updateAboutLine')`);
  await sleep(300);
  await shot(cdp, 'state-line', '#aboutCard', 'start');
  await cdp.evalJs(`document.getElementById('checkUpdatesBtn').click(); true`);
  await waitFor(cdp, `!document.getElementById('updateWrap').classList.contains('hidden') && ((document.getElementById('updateTitle')||{}).textContent||'').includes('Rook 0.52.0 is ready')`, 15000);
  R.checks.manualCheckShowsUpdateCard = await isVisible(cdp, 'updateWrap');
  await cdp.evalJs(`document.getElementById('updateBtn').click(); true`);
  await waitFor(cdp, `((document.getElementById('updateTitle')||{}).textContent||'')==='Update did not finish'`, 20000);
  R.info.failureTitle = await cdp.evalJs(`document.getElementById('updateTitle').textContent`);
  R.info.failureReason = await cdp.evalJs(`document.getElementById('updateError').textContent`);
  R.info.failureLine = await cdp.evalJs(`document.getElementById('updateLine').textContent`);
  R.info.failureButton = await cdp.evalJs(`document.getElementById('updateBtn').textContent.trim()`);
  R.checks.failureCardShowsReasonAndTryAgain = R.info.failureTitle === 'Update did not finish' && /Windows only/.test(R.info.failureReason) && R.info.failureButton === 'Try again' && /Rook is still version 0\.51\.0/.test(R.info.failureLine);
  R.checks.failureCardHasNoSkip = await cdp.evalJs(`document.getElementById('updateSkipBtn').classList.contains('hidden')`);
  await shot(cdp, 'failure-card', '#updateWrap', 'start');
  await closeApp();

  // Relaunch after the failed install: no automatic re-prompt, What's new stays hidden, state line keeps failure.
  cdp = await launch(curApp, curConfig, CDP_PORT, 'current-relaunch');
  await sleep(1800);
  R.checks.whatsNewSecondLaunchHidden = !(await isVisible(cdp, 'whatsNewWrap'));
  R.checks.failureDoesNotRepromptOnRelaunch = !(await isVisible(cdp, 'updateWrap'));
  R.info.stateLineAfterFailure = await readAboutLine(cdp);
  R.checks.stateLineAfterFailurePlain = /Your version: 0\.51\.0/.test(R.info.stateLineAfterFailure) && /Latest version: 0\.52\.0/.test(R.info.stateLineAfterFailure) && /Last update failed: Update install is available on Windows only\./.test(R.info.stateLineAfterFailure);
  // Manual Check for updates button works and re-shows the failure card on explicit request.
  await cdp.evalJs(`document.getElementById('checkUpdatesBtn').click(); true`);
  await waitFor(cdp, `((document.getElementById('checkUpdatesOut')||{}).textContent||'').includes('Windows only')`, 15000);
  R.checks.manualCheckButtonWorks = (await cdp.evalJs(`document.getElementById('checkUpdatesOut').textContent`)).includes('Windows only') && await isVisible(cdp, 'updateWrap') && (await cdp.evalJs(`document.getElementById('updateTitle').textContent`)) === 'Update did not finish';
  await closeApp();

  // ================= Scenario B: real install-over 0.50.0 -> 0.51.0 =================
  const installApp = path.join(TMP, 'install_app');
  const installConfig = path.join(TMP, 'config_install');
  fs.mkdirSync(installApp, { recursive: true });
  copyPreviousDesktop(installApp);
  feedVersion = '0.51.0';

  cdp = await launch(installApp, installConfig, CDP_PORT, 'previous-050');
  await closeWhatsNew(cdp);
  await waitFor(cdp, `((document.getElementById('updateTitle')||{}).textContent||'').includes('Rook 0.51.0 is ready')`, 20000);
  R.checks.previousBuildShowsUpdate = await isVisible(cdp, 'updateWrap') && (await cdp.evalJs(`document.getElementById('updateTitle').textContent`)).includes('Rook 0.51.0 is ready');
  // Dismiss the card only for this session so the old About card can be screenshotted.
  await cdp.evalJs(`document.getElementById('updateLaterBtn').click(); true`);
  await sleep(250);
  await cdp.evalJs(`(async()=>{ await showView('settings'); return true; })()`);
  await waitFor(cdp, `document.getElementById('settingsBody').innerText.includes('Rook desktop 0.50.0')`);
  R.info.beforeAbout = await cdp.evalJs(`document.getElementById('settingsBody').innerText`);
  R.info.beforeVersion = await cdp.evalJs(`window.rook.init().then(s=>s.version)`);
  R.checks.beforeBuildIs050 = R.info.beforeVersion === '0.50.0' && /Rook desktop 0\.50\.0/.test(R.info.beforeAbout);
  await shot(cdp, 'install-over-before-about', '#settingsBody .card:last-child', 'start');

  // Seed preserved data through the old build's real APIs: memory, a file marker, and a vault entry.
  const oldState = await cdp.evalJs(`window.rook.init()`);
  const rookFolder = (oldState.paths && oldState.paths.rookFolder) || '';
  const markerFile = path.join(rookFolder, 'install-over-keep.txt');
  fs.mkdirSync(rookFolder, { recursive: true });
  fs.writeFileSync(markerFile, 'keep this file across install-over\n', 'utf8');
  R.info.markerFile = markerFile;
  R.info.memoryBefore = await cdp.evalJs(`window.rook.memory().then(m=>({ bots: (m.bots||[]).length, facts: (m.facts||[]).length, factTexts: (m.facts||[]).map(f=>f.text||f.content||'').slice(0,5) }))`);
  const vaultSeed = await cdp.evalJs(`(async()=>{ try { const pin=await window.rook.vaultSetPin('246810'); const unlock=await window.rook.vaultUnlock('246810'); const add=await window.rook.vaultAdd({ name:'Install audit', site:'example.test', username:'corbin', password:'keep-this-secret', kind:'login' }); const list=await window.rook.vaultGet(); return { pin, unlock, add, list }; } catch(e) { return { error: String(e && e.message || e) }; } })()`);
  R.info.vaultSeed = vaultSeed;
  R.checks.vaultSeeded = !vaultSeed.error && !!vaultSeed.add && !!(vaultSeed.add.ok !== false) && fs.existsSync(path.join(installConfig, 'Rook', 'vault.json'));
  await closeApp();
  R.info.memoryFileBefore = crypto.createHash('sha256').update(fs.readFileSync(path.join(installConfig, 'Rook', 'memory.json'))).digest('hex');

  // Replace the app folder contents with this build, keeping node_modules and all app data.
  overwriteWithCurrent(installApp);
  cdp = await launch(installApp, installConfig, CDP_PORT, 'current-051-over');
  R.info.afterVersion = await cdp.evalJs(`window.rook.init().then(s=>s.version)`);
  await waitFor(cdp, `!!document.getElementById('whatsNewWrap') && !document.getElementById('whatsNewWrap').classList.contains('hidden')`);
  R.info.afterWhatsNewTitle = await cdp.evalJs(`document.getElementById('whatsNewTitle').textContent`);
  R.checks.upgradeShowsWhatsNewOnce = R.info.afterVersion === '0.51.0' && /What's new in Rook 0\.51\.0/.test(R.info.afterWhatsNewTitle);
  await closeWhatsNew(cdp);
  await sleep(1400);
  R.checks.updatePromptStopsAfterUpgrade = !(await isVisible(cdp, 'updateWrap'));
  R.info.stateLineAfterUpgrade = await readAboutLine(cdp);
  R.checks.versionLineChangesAndPromptStops = R.info.beforeVersion === '0.50.0' && R.info.afterVersion === '0.51.0' && /Your version: 0\.51\.0/.test(R.info.stateLineAfterUpgrade) && /Latest version: 0\.51\.0/.test(R.info.stateLineAfterUpgrade) && !/Last update failed/.test(R.info.stateLineAfterUpgrade);
  await shot(cdp, 'install-over-after-state', '#aboutCard', 'start');

  // Data kept: memory, file marker, vault entry, and no plaintext secret in vault.json.
  R.info.memoryAfter = await cdp.evalJs(`window.rook.memory().then(m=>({ bots: (m.bots||[]).length, facts: (m.facts||[]).length, factTexts: (m.facts||[]).map(f=>f.text||f.content||'').slice(0,5) }))`);
  R.checks.memoryKept = JSON.stringify(R.info.memoryBefore) === JSON.stringify(R.info.memoryAfter);
  R.checks.fileKept = fs.existsSync(markerFile) && fs.readFileSync(markerFile, 'utf8') === 'keep this file across install-over\n';
  const vaultAfter = await cdp.evalJs(`(async()=>{ try { await window.rook.vaultUnlock('246810'); const list=await window.rook.vaultGet(); return { list, text: JSON.stringify(list) }; } catch(e) { return { error: String(e && e.message || e) }; } })()`);
  R.info.vaultAfter = { text: vaultAfter.text, error: vaultAfter.error || '' };
  const vaultRaw = fs.existsSync(path.join(installConfig, 'Rook', 'vault.json')) ? fs.readFileSync(path.join(installConfig, 'Rook', 'vault.json'), 'utf8') : '';
  R.checks.vaultKept = !vaultAfter.error && /Install audit/.test(vaultAfter.text || '') && vaultRaw.length > 0 && !vaultRaw.includes('keep-this-secret');
  await closeApp();

  // One more launch: What's new stays hidden; prompt still stopped.
  cdp = await launch(installApp, installConfig, CDP_PORT, 'current-051-relaunch');
  await sleep(1700);
  R.checks.whatsNewOnceAfterUpgrade = !(await isVisible(cdp, 'whatsNewWrap'));
  R.checks.promptStillStopped = !(await isVisible(cdp, 'updateWrap'));
  await closeApp();

  R.checks.shotsExactSizes = R.shots.length >= 12 && R.shots.every((s) => s.w > 0 && s.h > 0) && R.shots.some((s) => s.name.endsWith('390x844.png')) && R.shots.some((s) => s.name.endsWith('640x800.png')) && R.shots.some((s) => s.name.endsWith('1280x800.png'));
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  console.log(JSON.stringify(R.checks, null, 2));
  const failed = Object.entries(R.checks).filter(([, v]) => !v).map(([k]) => k);
  console.log('SHOTS', R.shots.length, 'FAILED', failed.join(',') || 'none');
  server.close();
  process.exit(failed.length ? 2 : 0);
})().catch(async (e) => {
  console.error(e);
  try { fs.writeFileSync(RESULT, JSON.stringify(R, null, 2)); } catch (x) {}
  try { await closeApp(); } catch (x) {}
  try { server.close(); } catch (x) {}
  process.exit(1);
});
