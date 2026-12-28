'use strict';
// Piece 69 real Electron proof driver. Drives the actual app UI with a scripted chat model and a local fake
// OpenAI-compatible video provider. No live provider is called.
const fs = require('fs');
const { connect, sleep, closeWhatsNew, showView } = require('./cdp-helper');
const PORT = Number(process.env.P69_CDP_PORT || 9585);
const USER_DATA = process.env.P69_USER_DATA || '/tmp/p69_config/Rook';
const R = {};
function mark(m) { try { fs.appendFileSync('/tmp/p69_progress.log', new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }
async function size(cdp, w, h) { await cdp.evalJs(`window.rook.proofResize(${w},${h})`); await sleep(500); }
async function shot3(cdp, base) {
  await size(cdp, 1280, 800);
  await cdp.evalJs(`(()=>{ const c=[...document.querySelectorAll('#messages .video-card')].pop(); if(c) c.scrollIntoView({block:'start'}); return true; })()`);
  await sleep(500);
  await cdp.shot(base + '-1280x800.png');
  await size(cdp, 640, 800); await cdp.shot(base + '-640x800.png');
  await size(cdp, 390, 844);
  await cdp.evalJs(`(()=>{ const c=[...document.querySelectorAll('#messages .video-card')].pop(); if(c) c.scrollIntoView({block:'end'}); return true; })()`);
  await sleep(500);
  await cdp.shot(base + '-390x844.png');
  await size(cdp, 1280, 800);
}
async function setVal(cdp, selector, value) {
  return await cdp.evalJs(`(()=>{ const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false; e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
}
async function sendTask(cdp, text) {
  console.log('TASK', text);
  await cdp.evalJs(`(()=>{ const i=document.getElementById('input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true; })()`);
  for (let k = 0; k < 300; k++) {
    await sleep(300);
    const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`);
    if (busy === false && k > 4) { await sleep(400); return; }
  }
  throw new Error('turn timed out: ' + text);
}
async function cards(cdp) {
  return await cdp.evalJs(`[...document.querySelectorAll('#messages .video-card')].map(n=>({ jobId:n.dataset.jobId, text:n.textContent, status:(n.querySelector('.video-status')||{}).textContent||'', hasVideo:!!n.querySelector('video'), videoSrc:(n.querySelector('video')||{}).src||'' }))`);
}
async function waitFor(fn, label, tries = 100, ms = 400) {
  for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await sleep(ms); }
  throw new Error('timeout waiting for ' + label);
}
async function configVideo(cdp, key) {
  await showView(cdp, 'settings');
  await sleep(600);
  await cdp.evalJs(`(()=>{ const b=document.querySelector('.video-provider-btn[data-provider="openai"]'); if(b) b.click(); return !!b; })()`);
  await setVal(cdp, '#videoKeyInput', key);
  await setVal(cdp, '#videoBaseUrlInput', 'http://127.0.0.1:9588/v1');
  await setVal(cdp, '#videoModelInput', 'sora-2');
  await cdp.evalJs(`document.getElementById('videoSettingsSaveBtn').click()`);
  await waitFor(async () => await cdp.evalJs(`(()=>{const e=document.getElementById('videoSettingsStatus'); return e && /Current:/.test(e.textContent) && /OpenAI/.test(e.textContent);})()`), 'video settings saved');
  await sleep(700);
}
(async () => {
  fs.mkdirSync('docs/proof-p69/shots', { recursive: true });
  const cdp = await connect(PORT);
  await size(cdp, 1280, 800);
  await sleep(1600);
  await closeWhatsNew(cdp);
  await sleep(500);
  R.modeAtStart = await cdp.evalJs(`(typeof mode!=='undefined'?mode:'')`);

  // 1. Missing key Normal: card + Open Video Settings.
  mark('missing-key');
  await sendTask(cdp, 'make me a 5 second video of a neon highway at night');
  R.missingCards = await cards(cdp);
  R.chatMissing = await cdp.evalJs(`document.getElementById('messages').textContent`);
  await shot3(cdp, 'missing-key-card');
  R.openSettingsBtn = await cdp.evalJs(`(()=>{ const b=[...document.querySelectorAll('.video-open-settings')].pop(); return b?{text:b.textContent,visible:b.offsetParent!==null}:null; })()`);
  await cdp.evalJs(`(()=>{ const b=[...document.querySelectorAll('.video-open-settings')].pop(); if(b) b.click(); return true; })()`);
  await sleep(1000);
  R.settingsViewText = await cdp.evalJs(`(document.getElementById('videoSettingsCard')||{}).textContent||''`);
  R.currentViewAfterOpen = await cdp.evalJs(`typeof currentView!=='undefined'?currentView:''`);

  // 2. Configure OpenAI-compatible local fake provider in Settings > Video.
  mark('settings-video');
  await configVideo(cdp, 'test-key');
  R.settingsSavedText = await cdp.evalJs(`(document.getElementById('videoSettingsCard')||{}).textContent||''`);
  const cfgPath = USER_DATA + '/video-settings.json';
  const memPath = USER_DATA + '/memory.json';
  R.videoSettingsFileExists = fs.existsSync(cfgPath);
  R.videoSettingsFileHasPlainKey = fs.existsSync(cfgPath) && fs.readFileSync(cfgPath, 'utf8').includes('test-key');
  R.videoSettingsHasKeyHint = fs.readFileSync(cfgPath, 'utf8').includes('keyHint') || fs.readFileSync(cfgPath, 'utf8').includes('hint');

  // 3. Normal progress card.
  mark('progress');
  await showView(cdp, 'chat');
  await sendTask(cdp, 'make me a 5 second video of a neon highway at night');
  R.progressCards = await cards(cdp);
  await shot3(cdp, 'progress-card');

  // 4. Wait for the finished clip.
  mark('finished');
  await waitFor(async () => { const c = await cards(cdp); const last = c[c.length - 1]; return last && last.hasVideo && /Save to Library/.test(last.text) ? c : null; }, 'finished clip', 150, 500);
  R.finishedCards = await cards(cdp);
  R.chatFinished = await cdp.evalJs(`document.getElementById('messages').textContent`);
  R.memorySchema = JSON.parse(fs.readFileSync(memPath, 'utf8')).schema;
  R.memoryHasProviderKey = fs.readFileSync(memPath, 'utf8').includes('test-key');
  R.memoryLibrary = JSON.parse(fs.readFileSync(memPath, 'utf8')).library || [];
  await shot3(cdp, 'finished-clip');
  const docsDir = '/tmp/p69_home/Rook'; R.libraryFiles = fs.existsSync(docsDir) ? fs.readdirSync(docsDir).filter((f) => /\.(mp4|webm)$/i.test(f)) : [];

  // 5. Library entry.
  mark('library');
  await showView(cdp, 'library');
  await waitFor(async () => /Neon|neon|video/i.test(await cdp.evalJs(`document.getElementById('libraryBody').textContent`)), 'library video entry', 40, 400);
  R.libraryText = await cdp.evalJs(`document.getElementById('libraryBody').textContent`);
  R.libraryVideoEls = await cdp.evalJs(`document.querySelectorAll('#libraryBody video').length`);
  await shot3(cdp, 'library-entry');

  // 6. Failure path: provider reports failed with a one-line error.
  mark('failed');
  await showView(cdp, 'chat');
  await sendTask(cdp, 'make a video that will fail');
  await waitFor(async () => { const c = await cards(cdp); const last = c[c.length - 1]; return last && /failed/i.test(last.status) ? c : null; }, 'failed card', 60, 500);
  R.failedCards = await cards(cdp);
  await shot3(cdp, 'failed-card');

  // 7. Refusal path: key has no video access.
  mark('refused');
  await configVideo(cdp, 'bad-key');
  await showView(cdp, 'chat');
  await sendTask(cdp, 'make me a 5 second video of a neon highway at night');
  await waitFor(async () => { const c = await cards(cdp); const last = c[c.length - 1]; return last && /no video access/i.test(last.text) ? c : null; }, 'refused card', 40, 400);
  R.refusedCards = await cards(cdp);
  await shot3(cdp, 'refused-card');

  // 8. Abliterated mode: plain off line, no video provider call; Library off line.
  mark('abliterated');
  await cdp.evalJs(`(async()=>{ try { await switchMode('ABLITERATED'); return true; } catch(e) { return String(e); } })()`);
  await sleep(1400);
  R.abliteratedMode = await cdp.evalJs(`typeof mode!=='undefined'?mode:''`);
  await showView(cdp, 'chat');
  const beforeAb = (await cards(cdp)).length;
  await sendTask(cdp, 'make me a 5 second video of a neon highway at night');
  await waitFor(async () => { const c = await cards(cdp); return c.length > beforeAb ? c : null; }, 'abliterated card', 60, 400);
  R.abliteratedCards = await cards(cdp);
  await shot3(cdp, 'abliterated-card');
  await showView(cdp, 'library');
  await sleep(700);
  R.abliteratedLibraryText = await cdp.evalJs(`document.getElementById('libraryBody').textContent`);
  await shot3(cdp, 'abliterated-library');
  await cdp.evalJs(`(async()=>{ try { await switchMode('NORMAL'); return true; } catch(e) { return String(e); } })()`);
  await sleep(1000);

  R.videoServerLogTail = fs.existsSync('/tmp/p69_video_server.log') ? JSON.parse(fs.readFileSync('/tmp/p69_video_server.log', 'utf8')).slice(-12) : [];
  fs.writeFileSync('/tmp/p69_desktop_result.json', JSON.stringify(R, null, 2));
  console.log(JSON.stringify({
    modeAtStart: R.modeAtStart, openSettingsBtn: R.openSettingsBtn, currentViewAfterOpen: R.currentViewAfterOpen,
    videoSettingsFileExists: R.videoSettingsFileExists, videoSettingsFileHasPlainKey: R.videoSettingsFileHasPlainKey,
    progress: (R.progressCards || []).map((c) => c.text.slice(0, 200)),
    finished: (R.finishedCards || []).map((c) => ({ status: c.status, hasVideo: c.hasVideo, text: c.text.slice(0, 260) })),
    memorySchema: R.memorySchema, memoryHasProviderKey: R.memoryHasProviderKey, memoryLibrary: R.memoryLibrary.map((x) => ({ kind: x.kind, title: x.title, ref: x.ref, preview: x.preview, bytes: x.bytes, mime: x.mime })),
    libraryFiles: R.libraryFiles, libraryText: (R.libraryText || '').slice(0, 260), libraryVideoEls: R.libraryVideoEls,
    failed: (R.failedCards || []).map((c) => c.text.slice(0, 260)),
    refused: (R.refusedCards || []).map((c) => c.text.slice(0, 260)),
    abliteratedCards: (R.abliteratedCards || []).slice(-1).map((c) => c.text.slice(0, 260)),
    abliteratedLibraryText: (R.abliteratedLibraryText || '').slice(0, 160),
  }, null, 2));
  console.log('P69 DESKTOP PROOF DONE');
  process.exit(0);
})().catch((e) => { console.error('DRIVE FAIL', e); try { fs.writeFileSync('/tmp/p69_desktop_error.txt', String((e && e.stack) || e)); } catch (_) {} process.exit(1); });
