'use strict';
// Piece 67 real Electron proof driver. Drives the actual app UI, vault screens, approval window and real local login page.
const fs = require('fs');
const path = require('path');
const { connect, targets, sleep, closeWhatsNew, showView } = require('./cdp-helper');
const PORT = Number(process.env.P67_CDP_PORT || 9365);
const PIN = '246810';
const SECRET = process.env.P67_PROOF_SECRET || '';
const KEY = process.env.P67_PROOF_KEY || '';
const USER_DATA = process.env.P67_USER_DATA || '/tmp/p67_config/Rook';
const R = {};
function mark(m){ try { fs.appendFileSync('/tmp/p67_progress.log', new Date().toISOString()+' '+m+'\n'); } catch(e){} }

async function guestConnect(match) {
  for (let i = 0; i < 40; i++) {
    const list = await targets(PORT);
    const page = list.find((t) => (t.type === 'webview' || t.type === 'page') && t.url.includes(match));
    if (page) {
      const ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      let seq = 0; const pending = new Map();
      ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
      const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
      const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1800)); return r.result ? r.result.value : undefined; };
      return { evalJs, url: page.url };
    }
    await sleep(250);
  }
  throw new Error('guest target not found: ' + match);
}

async function size(cdp, w, h) { await cdp.evalJs(`window.rook.proofResize(${w},${h})`); await sleep(550); }
async function shot3(cdp, base) {
  await size(cdp, 1280, 800); await cdp.shot(base + '-1280x800.png');
  await size(cdp, 640, 800); await cdp.shot(base + '-640x800.png');
  await size(cdp, 390, 844); await cdp.shot(base + '-390x844.png');
  await size(cdp, 1280, 800);
}

async function appText(cdp) {
  return await cdp.evalJs(`(()=>{ const v=document.getElementById('vaultView'); const c=document.getElementById('messages'); const b=document.getElementById('browserCard'); return { vault: v?v.textContent:'', msgs: c?c.textContent:'', card: b?b.textContent:'', cardHidden: b?b.classList.contains('hidden'):true }; })()`);
}

async function setVal(cdp, selector, value) {
  await cdp.evalJs(`(()=>{ const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false; e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
}

async function startSend(cdp, text) {
  await cdp.evalJs(`(()=>{ const i=document.getElementById('input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true; })()`);
}

async function waitIdle(cdp, maxLoops = 150) {
  for (let k = 0; k < maxLoops; k++) {
    await sleep(400);
    const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`);
    if (!busy && k > 4) return;
  }
  throw new Error('turn did not finish');
}

async function sendAndWait(cdp, text, mid) {
  console.log('TASK', text);
  await startSend(cdp, text);
  let midDone = !mid;
  for (let k = 0; k < 200; k++) {
    await sleep(300);
    if (!midDone) { const done = await mid(); if (done) midDone = true; }
    const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`);
    if (busy === false && k > 6 && midDone) { console.log('DONE', text); return; }
  }
  throw new Error('turn timed out: ' + text);
}

(async () => {
  if (!SECRET || !KEY) throw new Error('P67_PROOF_SECRET and P67_PROOF_KEY are required');
  fs.mkdirSync(path.join(process.cwd(), 'docs/proof-p67/shots'), { recursive: true });
  const cdp = await connect(PORT);
  await size(cdp, 1280, 800);
  await sleep(1700);
  await closeWhatsNew(cdp);
  await sleep(500);

  // 1. Vault locked by default: setup -> PIN entry -> wrong PIN -> correct PIN.
  await showView(cdp, 'vault');
  await sleep(700);
  let st = await cdp.evalJs(`window.rook.vaultGet()`);
  R.initialState = { locked: st.locked, pinSet: st.pinSet, off: !!st.off, available: st.available, logins: (st.logins || []).length };
  mark('before-pin-setup-shot');
  R.pinSetupText = (await appText(cdp)).vault;
  await cdp.evalJs(`(()=>{ const s=document.querySelector('#vaultView .chat-scroll'); if(s) s.scrollTop=0; return true; })()`);
  await shot3(cdp, 'normal-vault-pin-setup');
  mark('before-short-pin');
  await setVal(cdp, '#vaultPinNew', '12345');
  await cdp.evalJs(`document.getElementById('vaultSetPinBtn').click()`);
  await sleep(400);
  R.shortPinText = (await appText(cdp)).vault;
  mark('before-set-pin');
  await setVal(cdp, '#vaultPinNew', PIN);
  await cdp.evalJs(`document.getElementById('vaultSetPinBtn').click()`);
  await sleep(700);
  R.lockedText = (await appText(cdp)).vault;
  const pinInputExists = await cdp.evalJs(`!!document.getElementById('vaultPinInput')`);
  R.pinInputExists = pinInputExists;
  await shot3(cdp, 'normal-vault-locked');
  mark('before-wrong-pin');
  await setVal(cdp, '#vaultPinInput', '000000');
  await cdp.evalJs(`document.getElementById('vaultUnlockBtn').click()`);
  await sleep(500);
  R.wrongPinText = (await appText(cdp)).vault;
  mark('before-correct-pin');
  await setVal(cdp, '#vaultPinInput', PIN);
  await cdp.evalJs(`document.getElementById('vaultUnlockBtn').click()`);
  await sleep(800);
  mark('after-correct-pin');
  R.unlocked = await cdp.evalJs(`!!document.getElementById('vaultAddLoginBtn')`);
  if (!R.unlocked) throw new Error('vault did not unlock with correct PIN: ' + (await appText(cdp)).vault.slice(0, 400));

  // 2. Add login and key by hand through the real UI.
  mark('before-add-login');
  await cdp.evalJs(`document.getElementById('vaultAddLoginBtn').click()`);
  await sleep(350);
  await setVal(cdp, '#vaultName', 'Namecheap login');
  await setVal(cdp, '#vaultSite', 'Namecheap');
  await setVal(cdp, '#vaultUrl', 'http://127.0.0.1:9397/namecheap-login.html');
  await setVal(cdp, '#vaultUsername', 'corbin@example.com');
  await setVal(cdp, '#vaultPassword', SECRET);
  await setVal(cdp, '#vaultNote', 'domains');
  await cdp.evalJs(`document.getElementById('vaultSaveBtn').click()`);
  await sleep(600);
  await cdp.evalJs(`document.getElementById('vaultAddKeyBtn').click()`);
  await sleep(350);
  await setVal(cdp, '#vaultName', 'Example API key');
  await setVal(cdp, '#vaultSite', 'Example API');
  await setVal(cdp, '#vaultUsername', 'acct');
  await setVal(cdp, '#vaultPassword', KEY);
  await cdp.evalJs(`document.getElementById('vaultSaveBtn').click()`);
  await sleep(700);
  mark('before-masked-read');
  R.maskedText = (await appText(cdp)).vault;
  R.maskedContainsSecret = R.maskedText.includes(SECRET) || R.maskedText.includes(KEY);
  R.maskedHasHiddenLine = R.maskedText.includes('Secret: •••••••• (hidden)');
  R.maskedHasLastUsed = R.maskedText.includes('Last used: never');
  R.entryCount = await cdp.evalJs(`document.querySelectorAll('.vault-entry').length`);
  await cdp.evalJs(`(()=>{ const s=document.querySelector('#vaultView .chat-scroll'); if(s) s.scrollTop=0; return true; })()`);
  await sleep(250);
  await shot3(cdp, 'normal-vault-masked');

  // 3. Copy secret needs a confirmation step; cancel does not copy.
  await cdp.evalJs(`document.querySelector('.vault-copy-secret').click()`);
  await sleep(400);
  mark('before-copy-confirm');
  R.copyConfirmText = await cdp.evalJs(`(()=>{ const c=document.querySelector('.vault-confirm-copy'); return c?c.textContent:''; })()`);
  await cdp.evalJs(`(()=>{ const c=document.querySelector('.vault-confirm-copy'); if(c) c.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(250);
  await shot3(cdp, 'normal-vault-copy-confirm');
  await cdp.evalJs(`document.getElementById('vaultCancelCopyBtn').click()`);
  await sleep(350);
  R.copyConfirmClosed = await cdp.evalJs(`!document.querySelector('.vault-confirm-copy')`);

  // 4. Encrypted export/import and plain JSON refusal.
  await cdp.evalJs(`(()=>{ const e=document.querySelector('.vault-export'); if(e) e.scrollIntoView({block:'start'}); return true; })()`);
  await setVal(cdp, '#vaultExportPin', PIN);
  await cdp.evalJs(`document.getElementById('vaultExportBtn').click()`);
  await sleep(900);
  mark('before-export-read');
  R.exportText = await cdp.evalJs(`(()=>{ const e=document.querySelector('.vault-export'); return e?e.textContent:''; })()`);
  const expFile = path.join(USER_DATA, 'vault-export.rookvault');
  R.exportFileExists = fs.existsSync(expFile);
  if (R.exportFileExists) {
    const raw = fs.readFileSync(expFile, 'utf8');
    R.exportFileHasSecret = raw.includes(SECRET) || raw.includes(KEY);
    try { R.exportFileFormat = JSON.parse(raw).rookVaultExport; } catch (e) { R.exportFileFormat = null; }
  }
  await shot3(cdp, 'normal-vault-export');
  await cdp.evalJs(`document.getElementById('vaultPlainExportBtn').click()`);
  await sleep(500);
  R.plainExportText = await cdp.evalJs(`(()=>{ const e=document.querySelector('.vault-export'); return e?e.textContent:''; })()`);
  R.plainExportFileExists = fs.existsSync(path.join(USER_DATA, 'vault-plain.json'));
  await setVal(cdp, '#vaultExportPin', PIN);
  await cdp.evalJs(`document.getElementById('vaultImportBtn').click()`);
  await sleep(900);
  R.importText = await cdp.evalJs(`(()=>{ const e=document.querySelector('.vault-export'); return e?e.textContent:''; })()`);
  R.entryCountAfterImport = await cdp.evalJs(`document.querySelectorAll('.vault-entry').length`);

  // 5. 1Password card honest with no credential.
  await cdp.evalJs(`(()=>{ const e=document.querySelector('.vault-onepassword'); if(e) e.scrollIntoView({block:'start'}); return true; })()`);
  await sleep(300);
  mark('before-onepassword');
  R.onePasswordText = await cdp.evalJs(`(()=>{ const e=document.querySelector('.vault-onepassword'); return e?e.textContent:''; })()`);
  await shot3(cdp, 'normal-vault-onepassword');

  // 6. Use in a run on the real local login page, with approval first.
  mark('before-chat');
  await showView(cdp, 'chat');
  await sleep(500);
  let approvalSeen = null;
  const onApproval = async () => {
    if (approvalSeen) return true;
    const list = await targets(PORT);
    const t = list.find((x) => x.url.includes('approval.html'));
    if (!t) return false;
    const acdp = await connect(PORT, 'approval.html');
    await sleep(700);
    approvalSeen = await acdp.evalJs(`({ action: document.getElementById('actionLabel').textContent, asked: document.getElementById('asked').textContent, detailLabel: document.getElementById('detailLabel').textContent, detail: document.getElementById('detail').textContent, buttons: [...document.querySelectorAll('button')].map(b=>b.textContent) })`);
    await acdp.viewport(1280, 800); await sleep(200); await acdp.shot('normal-vault-approval-1280x800.png');
    await acdp.viewport(640, 800); await sleep(200); await acdp.shot('normal-vault-approval-640x800.png');
    await acdp.viewport(390, 844); await sleep(200); await acdp.shot('normal-vault-approval-390x844.png');
    await Promise.race([acdp.evalJs(`document.getElementById('approveBtn').click(); 'clicked'`).catch(() => 'closed'), sleep(600)]);
    await sleep(300);
    return true;
  };
  mark('before-run');
  await sendAndWait(cdp, 'sign in to namecheap with the saved login', onApproval);
  await sleep(900);
  R.approval = approvalSeen;
  const loginGuest = await guestConnect('namecheap-login.html');
  R.pageAfterRun = await loginGuest.evalJs(`(()=>{ const l=window.__login||null; return { user: l?l.user:'', pressedSignIn: !!(l&&l.pressedSignIn), passwordMatches: !!(l&&l.password ${SECRET ? '===' + JSON.stringify(SECRET) : '===null'}), accountShown: document.getElementById('account').style.display!=='none', who: document.getElementById('who').textContent, pageText: document.body.textContent }; })()`);
  R.chatAfterRun = await appText(cdp);
  R.chatHasSecret = R.chatAfterRun.msgs.includes(SECRET) || R.chatAfterRun.card.includes(SECRET) || R.chatAfterRun.vault.includes(SECRET);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
  await sleep(350);
  await shot3(cdp, 'normal-vault-signed-in');

  // 7. Run record / action log in Hub -> Bots (Background runs), expanded Web steps.
  mark('after-run');
  R.runs = await cdp.evalJs(`window.rook.runs()`);
  R.runActionLines = [];
  for (const r of (Array.isArray(R.runs) ? R.runs : [])) {
    for (const a of (r.actionLog || [])) R.runActionLines.push(String(a.line || a.action || ''));
  }
  R.runLogHasStep = R.runActionLines.some((l) => l === 'signing in to Namecheap as corbin@example.com');
  R.runLogHasApproval = R.runActionLines.some((l) => l.includes('Vault use: saved login on a page'));
  R.runLogHasSecret = R.runActionLines.some((l) => l.includes(SECRET) || l.includes(KEY));
  mark('before-hub');
  await showView(cdp, 'hub-bots');
  await sleep(1200);
  R.botsHubText = await cdp.evalJs(`document.getElementById('hubBody') ? document.getElementById('hubBody').textContent : document.body.textContent`);
  await cdp.evalJs(`(()=>{ const ds=[...document.querySelectorAll('details.run-actions')]; for(const d of ds){ d.open=true; } const r=document.querySelector('.run-list'); if(r) r.scrollIntoView({block:'start'}); return ds.length; })()`);
  await sleep(500);
  R.runRecordText = await cdp.evalJs(`(()=>{ const r=document.querySelector('.run-list'); return r?r.textContent:''; })()`);
  await size(cdp, 1280, 800); await cdp.shot('normal-vault-actionlog-1280x800.png');
  await size(cdp, 640, 800); await cdp.shot('normal-vault-actionlog-640x800.png');
  await size(cdp, 390, 844); await cdp.shot('normal-vault-actionlog-390x844.png');
  await size(cdp, 1280, 800);

  // Vault state after run: last used set, no secret in payload.
  const after = await cdp.evalJs(`window.rook.vaultGet()`);
  R.afterRunState = { locked: after.locked, logins: (after.logins || []).map((x) => ({ name: x.name, site: x.site, username: x.username, kind: x.kind, lastUsedAt: x.lastUsedAt > 0, hasSecret: x.hasSecret, keys: Object.keys(x).sort() })) };
  R.vaultPayloadHasSecret = JSON.stringify(after).includes(SECRET) || JSON.stringify(after).includes(KEY);

  // 8. Abliterated mode: Vault stays locked/off and shows nothing.
  mark('before-abliterated');
  await cdp.evalJs(`(async()=>{ try { await switchMode('ABLITERATED'); return true; } catch(e) { return String(e); } })()`);
  await sleep(1300);
  await showView(cdp, 'vault');
  await sleep(700);
  const ab = await cdp.evalJs(`window.rook.vaultGet()`);
  R.abliteratedState = { off: !!ab.off, locked: ab.locked, available: ab.available, logins: (ab.logins || []).length, pinSet: ab.pinSet };
  R.abliteratedText = (await appText(cdp)).vault;
  R.abliteratedHasPinInput = await cdp.evalJs(`!!document.getElementById('vaultPinInput') || !!document.getElementById('vaultPinNew')`);
  R.abliteratedHasEntry = await cdp.evalJs(`document.querySelectorAll('.vault-entry').length > 0`);
  await shot3(cdp, 'abliterated-vault');

  const serialized = JSON.stringify(R, null, 2);
  if (serialized.includes(SECRET) || serialized.includes(KEY)) throw new Error('proof result would leak a secret; refusing to write');
  fs.writeFileSync('/tmp/p67_desktop_result.json', serialized);
  console.log(JSON.stringify({
    initialState: R.initialState, unlocked: R.unlocked, maskedContainsSecret: R.maskedContainsSecret, maskedHasHiddenLine: R.maskedHasHiddenLine,
    entryCount: R.entryCount, entryCountAfterImport: R.entryCountAfterImport, copyConfirmText: R.copyConfirmText, copyConfirmClosed: R.copyConfirmClosed,
    exportFileExists: R.exportFileExists, exportFileFormat: R.exportFileFormat, exportFileHasSecret: R.exportFileHasSecret,
    plainExportRefused: R.plainExportText.includes('Plain JSON export is refused'), plainExportFileExists: R.plainExportFileExists,
    onePasswordNoCred: R.onePasswordText.includes('No 1Password credential is set'), approval: R.approval,
    pageAfterRun: R.pageAfterRun, chatHasSecret: R.chatHasSecret, runLogHasStep: R.runLogHasStep, runLogHasApproval: R.runLogHasApproval,
    runLogHasSecret: R.runLogHasSecret, afterRunLastUsed: R.afterRunState.logins.map((x) => x.lastUsedAt), vaultPayloadHasSecret: R.vaultPayloadHasSecret,
    abliteratedState: R.abliteratedState, abliteratedHasPinInput: R.abliteratedHasPinInput, abliteratedHasEntry: R.abliteratedHasEntry,
  }, null, 2));
  console.log('P67 DESKTOP PROOF DONE');
  process.exit(0);
})().catch((e) => { console.error('DRIVE FAIL', e); try { fs.writeFileSync('/tmp/p67_desktop_error.txt', String((e && e.stack) || e)); fs.writeFileSync('/tmp/p67_desktop_result.json', JSON.stringify(R, null, 2)); } catch (_) {} process.exit(1); });
