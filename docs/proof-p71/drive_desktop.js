'use strict';
// Piece 71 real Electron proof driver. Drives the actual desktop UI in Xvfb.
// Proof-only patches in /tmp/p71_proof_app: plaintext safeStorage, deterministic save/open dialogs, proof resize IPC.
const fs = require('fs');
const path = require('path');
const SHOTS = path.join(process.cwd(), 'docs/proof-p71/shots');
const RESULT = path.join(process.cwd(), 'docs/proof-p71/desktop-result.json');
const PACKS = '/tmp/p71_proof_packs';
const PORT = 9597;
const SIZES = [[1280, 800], [640, 800], [390, 844]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let R = { checks: {}, shots: [], files: {} };
function mark(m) { try { fs.appendFileSync('/tmp/p71_progress.log', new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
async function listTargets() {
  try { return await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); } catch (e) { return []; }
}
async function connect(filterUrl) {
  for (let k = 0; k < 100; k++) {
    const list = await listTargets();
    const page = list.find((t) => t.type === 'page' && t.url.includes(filterUrl));
    if (page) {
      const ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      let seq = 0; const pending = new Map();
      ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
      const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
      const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1600)); return r.result ? r.result.value : undefined; };
      return { ws, send, evalJs, title: page.title, url: page.url };
    }
    await sleep(200);
  }
  throw new Error('target not found: ' + filterUrl);
}
async function waitFor(cdp, expr, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await cdp.evalJs(expr);
    if (v) return v;
    await sleep(180);
  }
  throw new Error('timeout waiting for: ' + expr);
}
async function setValue(cdp, id, value) {
  const ok = await cdp.evalJs(`(()=>{const e=document.getElementById(${JSON.stringify(id)}); if(!e) return false; e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true;})()`);
  if (!ok) throw new Error('input not found: ' + id);
}
async function closeWhatsNew(cdp) {
  await cdp.evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Close'&&x.offsetParent!==null); if(b){b.click(); return true;} const w=document.getElementById('whatsNewWrap'); if(w) w.classList.add('hidden'); return false;})()`);
  await sleep(250);
}
async function shot(cdp, label, selector, block = 'center') {
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(380);
    if (selector) {
      const found = await cdp.evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false; e.scrollIntoView({block:${JSON.stringify(block)}}); return true;})()`);
      if (!found) throw new Error('shot selector not found: ' + selector);
    } else {
      await cdp.evalJs(`(()=>{const s=document.querySelector('.view:not(.hidden) .chat-scroll'); if(s) s.scrollTop=0; return true;})()`);
    }
    await sleep(180);
    const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(SHOTS, `${label}-${w}x${h}.png`);
    fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
    const dim = pngSize(file);
    R.shots.push({ name: `${label}-${w}x${h}.png`, w: dim.w, h: dim.h });
    console.log('SHOT', label, w + 'x' + h);
    if (dim.w !== w || dim.h !== h) throw new Error('wrong shot size for ' + label + ': ' + dim.w + 'x' + dim.h);
  }
}
(async () => {
  mark('start');
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.mkdirSync(PACKS, { recursive: true });
  const cdp = await connect('index.html');
  await sleep(700);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`(async()=>{ await showView('hub-bots'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('hubMarketplace')`);
  R.checks.botsHubMarketplaceEntry = await cdp.evalJs(`!!document.getElementById('hubMarketplace') && document.getElementById('hubMarketplace').textContent.trim()==='Marketplace'`);

  // 1. Share Scout from its bot page. Save goes to deterministic /tmp/p71_proof_packs.
  mark('share-scout');
  await cdp.evalJs(`(async()=>{ await openBotSettings(2); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('botSetShare')`);
  await cdp.evalJs(`document.getElementById('botSetShare').click(); true`);
  await waitFor(cdp, `((document.querySelector('#botSettingsBody .status-ok')||{}).textContent||'').includes('Saved Scout.rookpack')`);
  R.shareMessage = await cdp.evalJs(`document.querySelector('#botSettingsBody .status-ok').textContent`);
  R.shareButtonText = await cdp.evalJs(`document.getElementById('botSetShare').textContent.trim()`);
  await shot(cdp, 'share', null);
  const scoutFile = path.join(PACKS, 'Scout.rookpack');
  R.files.scout = scoutFile;
  R.shareFileExists = fs.existsSync(scoutFile);
  const scoutPack = JSON.parse(fs.readFileSync(scoutFile, 'utf8'));
  R.scoutPack = scoutPack;
  R.checks.shareFileWritten = R.shareFileExists && R.scoutPack.format === 'rook-pack' && R.scoutPack.kind === 'bot';
  R.checks.sharePackFields = R.scoutPack.bot.name === 'Scout' && R.scoutPack.bot.purpose.includes('local leads') && R.scoutPack.bot.color === 'teal' && R.scoutPack.bot.model === 'gemini' && R.scoutPack.bot.prompt.includes('Open real pages') && R.scoutPack.bot.skills.length === 2 && R.scoutPack.bot.routines.length === 1 && Array.isArray(R.scoutPack.bot.allowedTools) && !R.scoutPack.bot.allowedTools.includes('gmail_send');
  R.checks.shareNeverSecrets = !/sk-live|xoxb-|password|vault-1|"denyVault"|memory|chat history/i.test(JSON.stringify(R.scoutPack));
  R.checks.shareMessageHonest = /Saved Scout\.rookpack/.test(R.shareMessage) && /pack file is the handoff/.test(R.shareMessage) && /No keys/.test(R.shareMessage);

  // 2. Refused pack: Keybot has a key-shaped string in its prompt. No file is written and the field is named.
  mark('refused-key');
  await cdp.evalJs(`(async()=>{ await openBotSettings(4); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('botSetShare')`);
  await cdp.evalJs(`document.getElementById('botSetShare').click(); true`);
  await waitFor(cdp, `((document.querySelector('#botSettingsBody .status-bad')||{}).textContent||'').includes('Not saved:')`);
  R.refusedMessage = await cdp.evalJs(`document.querySelector('#botSettingsBody .status-bad').textContent`);
  await shot(cdp, 'refused-key', null);
  R.checks.refusedNoFile = !fs.existsSync(path.join(PACKS, 'Keybot.rookpack'));
  R.checks.refusedNamesField = /Not saved: the skill "Leaky notes" steps contains a key, token or password-shaped string \(API key\)/.test(R.refusedMessage) && !/sk-live/.test(R.refusedMessage);
  R.checks.refusedNoKeyLeaked = !fs.readdirSync(PACKS).some((f) => f.includes('Keybot'));

  // 3. Marketplace preview card: import Scout.rookpack. Name clash shows Scout 2. Cancel adds nothing.
  mark('preview');
  await cdp.evalJs(`(async()=>{ await showView('marketplace'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('marketplaceImport')`);
  const botsBefore = await cdp.evalJs(`window.rook.memory().then(m=>m.bots.length)`);
  await cdp.evalJs(`window.rook.proofSetNextOpenFile(${JSON.stringify(scoutFile)}).then(()=>true)`);
  await cdp.evalJs(`document.getElementById('marketplaceImport').click(); true`);
  await waitFor(cdp, `!!document.getElementById('marketplacePreview')`);
  R.previewText = await cdp.evalJs(`document.getElementById('marketplacePreview').innerText`);
  R.previewButtons = await cdp.evalJs(`({ add: (document.getElementById('marketplaceAdd')||{}).textContent||'', cancel: (document.getElementById('marketplaceCancel')||{}).textContent||'' })`);
  await shot(cdp, 'preview', '#marketplacePreview', 'start');
  await cdp.evalJs(`document.getElementById('marketplaceCancel').click(); true`);
  await waitFor(cdp, `!document.getElementById('marketplacePreview')`);
  const botsAfterCancel = await cdp.evalJs(`window.rook.memory().then(m=>m.bots.length)`);
  R.checks.previewHasClashAndDetails = /Preview bot: Scout 2/.test(R.previewText) && /Finds real local leads/.test(R.previewText) && /Tools: All except:/.test(R.previewText) && /send_sms/.test(R.previewText) && /Skills: Qualify a lead, Lead list/.test(R.previewText) && /Routines: Morning lead scan/.test(R.previewText);
  R.checks.previewAddCancel = R.previewButtons.add === 'Add' && R.previewButtons.cancel === 'Cancel';
  R.checks.cancelAddsNothing = botsBefore === botsAfterCancel && botsBefore === 4;

  // 4. Gallery: eight real ready bots with purpose, tools, skills and one-tap Add.
  mark('gallery');
  await cdp.evalJs(`(()=>{const g=document.getElementById('marketplaceGallery'); if(g) g.scrollIntoView({block:'start'}); return true;})()`);
  await sleep(300);
  R.galleryCards = await cdp.evalJs(`[...document.querySelectorAll('[id^="gallery_"]')].map(e=>e.id)`);
  R.galleryText = await cdp.evalJs(`document.getElementById('marketplaceGallery').innerText`);
  await shot(cdp, 'gallery', '#marketplaceGallery', 'start');
  R.checks.galleryEight = R.galleryCards.length === 8 && ['Researcher', 'Writer', 'Money tracker', 'Lead finder', 'Meeting notes', 'Code helper', 'Errand runner', 'Trip planner'].every((n) => R.galleryText.includes(n)) && /No reviews|No fake/i.test('') === false;
  R.checks.galleryHonest = !/4\.9|5 stars|downloads|installs/i.test(R.galleryText);
  // One tap Add on Researcher.
  await cdp.evalJs(`document.getElementById('galleryAdd_researcher').click(); true`);
  await waitFor(cdp, `((document.querySelector('#marketplaceBody .status-ok')||{}).textContent||'').includes('Added Researcher')`);
  R.galleryAddMessage = await cdp.evalJs(`document.querySelector('#marketplaceBody .status-ok').textContent`);
  const addedBots = await cdp.evalJs(`window.rook.memory().then(m=>m.bots.map(b=>b.name))`);
  R.checks.galleryOneTapAdd = addedBots.includes('Researcher') && /Added Researcher from the gallery/.test(R.galleryAddMessage);

  // 5. Share a team of 2 to 6 bots: fill form, pick Scout + Writer, save team pack.
  mark('team-share');
  await waitFor(cdp, `!!document.getElementById('teamPackName')`);
  await setValue(cdp, 'teamPackName', 'Local Reach crew');
  await setValue(cdp, 'teamPackHandoff', 'Lead finder finds leads, Writer drafts the first note, Errand runner books the follow-up.');
  await cdp.evalJs(`(()=>{ for (const id of ['teamPackPick_2','teamPackPick_3']) { const e=document.getElementById(id); if(e && !e.checked) e.click(); } return true; })()`);
  await sleep(300);
  await shot(cdp, 'team-share', '#marketplaceTeamShare', 'start');
  await cdp.evalJs(`document.getElementById('shareTeamPack').click(); true`);
  await waitFor(cdp, `((document.querySelector('#marketplaceBody .status-ok')||{}).textContent||'').includes('Saved team pack Local-Reach-crew.rookpack')`);
  R.teamMessage = await cdp.evalJs(`document.querySelector('#marketplaceBody .status-ok').textContent`);
  const teamFile = path.join(PACKS, 'Local-Reach-crew.rookpack');
  R.files.team = teamFile;
  const teamPack = JSON.parse(fs.readFileSync(teamFile, 'utf8'));
  R.teamPack = teamPack;
  R.checks.teamPackWritten = fs.existsSync(teamFile) && teamPack.kind === 'team' && teamPack.team.name === 'Local Reach crew' && teamPack.team.handoff.includes('Writer drafts') && teamPack.team.bots.length === 2 && teamPack.team.bots[0].skills.length === 2 && teamPack.team.bots[0].routines.length === 1;

  // 6. Team pack import preview: one preview card with both bots and Add/Cancel.
  mark('team-preview');
  await cdp.evalJs(`(async()=>{ await showView('marketplace'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('marketplaceImport')`);
  await cdp.evalJs(`window.rook.proofSetNextOpenFile(${JSON.stringify(teamFile)}).then(()=>true)`);
  await cdp.evalJs(`document.getElementById('marketplaceImport').click(); true`);
  await waitFor(cdp, `!!document.getElementById('marketplacePreview')`);
  R.teamPreviewText = await cdp.evalJs(`document.getElementById('marketplacePreview').innerText`);
  R.teamPreviewButtons = await cdp.evalJs(`({ add: (document.getElementById('marketplaceAdd')||{}).textContent||'', cancel: (document.getElementById('marketplaceCancel')||{}).textContent||'' })`);
  await shot(cdp, 'team-pack', '#marketplacePreview', 'start');
  R.checks.teamPreviewOneCard = /Preview team pack: Local Reach crew/.test(R.teamPreviewText) && /Scout 2/.test(R.teamPreviewText) && /Writer 2/.test(R.teamPreviewText) && /Handoff:/.test(R.teamPreviewText) && /Qualify a lead/.test(R.teamPreviewText) && /Short draft/.test(R.teamPreviewText) && R.teamPreviewButtons.add === 'Add' && R.teamPreviewButtons.cancel === 'Cancel';
  // Add the team pack and verify both bots land at once.
  const beforeTeamAdd = await cdp.evalJs(`window.rook.memory().then(m=>m.bots.length)`);
  await cdp.evalJs(`document.getElementById('marketplaceAdd').click(); true`);
  await waitFor(cdp, `((document.querySelector('#marketplaceBody .status-ok')||{}).textContent||'').includes('Added team Local Reach crew')`);
  const afterTeamNames = await cdp.evalJs(`window.rook.memory().then(m=>m.bots.map(b=>b.name))`);
  R.teamAddMessage = await cdp.evalJs(`document.querySelector('#marketplaceBody .status-ok').textContent`);
  R.checks.teamImportAddsAll = afterTeamNames.length === beforeTeamAdd + 2 && afterTeamNames.includes('Scout 2') && afterTeamNames.includes('Writer 2');

  // 7. Shared by me and Added by me lists show real records.
  mark('lists');
  await cdp.evalJs(`(()=>{const s=document.getElementById('marketplaceShared'); if(s) s.scrollIntoView({block:'start'}); return true;})()`);
  await sleep(250);
  R.sharedText = await cdp.evalJs(`document.getElementById('marketplaceShared').innerText`);
  R.addedText = await cdp.evalJs(`document.getElementById('marketplaceAdded').innerText`);
  R.checks.listsReal = /Scout\.rookpack/.test(R.sharedText) && /Local-Reach-crew\.rookpack/.test(R.sharedText) && /Researcher/.test(R.addedText) && /Local Reach crew/.test(R.addedText);

  // 8. Abliterated: Marketplace off, no packs read or written.
  mark('abliterated');
  const packsBeforeAbli = fs.readdirSync(PACKS).sort().join(',');
  const botsBeforeAbli = JSON.parse(fs.readFileSync('/tmp/p71_config/Rook/memory.json', 'utf8')).bots.length;
  await cdp.evalJs(`(async()=>{ await switchMode('ABLITERATED'); return true; })()`);
  await sleep(900);
  await closeWhatsNew(cdp);
  await cdp.evalJs(`(async()=>{ await showView('marketplace'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('marketplaceOff')`);
  R.abliteratedText = await cdp.evalJs(`document.getElementById('marketplaceOff').innerText`);
  await shot(cdp, 'abliterated', '#marketplaceOff', 'start');
  const botsAfterAbli = JSON.parse(fs.readFileSync('/tmp/p71_config/Rook/memory.json', 'utf8')).bots.length;
  const packsAfterAbli = fs.readdirSync(PACKS).sort().join(',');
  R.checks.abliteratedOff = /Marketplace: off/.test(R.abliteratedText) && /never saves or imports packs/.test(R.abliteratedText);
  R.checks.abliteratedNoWrites = botsBeforeAbli === botsAfterAbli && packsBeforeAbli === packsAfterAbli;

  R.checks.shotSizesExact = R.shots.length >= 18 && R.shots.every((s) => s.w > 0 && s.h > 0) && R.shots.some((s) => s.name.endsWith('390x844.png')) && R.shots.some((s) => s.name.endsWith('640x800.png')) && R.shots.some((s) => s.name.endsWith('1280x800.png'));
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  console.log(JSON.stringify(R.checks, null, 2));
  const failed = Object.entries(R.checks).filter(([, v]) => !v).map(([k]) => k);
  console.log('SHOTS', R.shots.length, 'FAILED', failed.join(',') || 'none');
  process.exit(failed.length ? 2 : 0);
})().catch((e) => { console.error(e); try { fs.writeFileSync(RESULT, JSON.stringify(R, null, 2)); } catch (x) {} process.exit(1); });
