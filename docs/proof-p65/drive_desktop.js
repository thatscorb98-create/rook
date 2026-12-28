'use strict';
const fs = require('fs');
const path = require('path');
const { connect, sleep, closeWhatsNew, showView } = require('./cdp-helper');
const FIX = path.join(process.cwd(), 'docs/proof-p65/fixtures');
const R = {};
async function drop(cdp, names) {
  return cdp.evalJs(`(async()=>{
    const names=${JSON.stringify(names)};
    const files=names.map(n=>({path:${JSON.stringify(FIX)}+'/'+n, name:n}));
    const ev=new Event('drop',{bubbles:true,cancelable:true});
    Object.defineProperty(ev,'dataTransfer',{value:{files, types:['Files']}});
    document.getElementById('chatView').dispatchEvent(ev);
    await new Promise(r=>setTimeout(r,2200));
    return {pending: pendingAttachments.map(a=>({name:a.name,kind:a.kind,bytes:a.bytes})), status: document.getElementById('attachStatus').innerText, toast: (document.getElementById('toast')||{}).innerText||'', msgs: document.getElementById('messages').innerText.slice(-500)};
  })()`);
}
async function clearPending(cdp) {
  await cdp.evalJs(`(()=>{ pendingAttachments=[]; renderAttachStatus(); return true; })()`);
}
async function sendText(cdp, text) {
  await cdp.evalJs(`(()=>{ const i=document.getElementById('input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true; })()`);
  for (let k = 0; k < 40; k++) { await sleep(250); const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`); if (!busy && k > 2) break; }
  await sleep(800);
  return cdp.evalJs(`document.getElementById('messages').innerText`);
}
async function shot3(cdp, base) {
  await cdp.viewport(1280, 800); await cdp.shot(base + '-1280x800.png');
  await cdp.viewport(640, 800); await cdp.shot(base + '-640x800.png');
  await cdp.viewport(390, 844); await cdp.shot(base + '-390x844.png');
  await cdp.viewport(1280, 800);
}
(async () => {
  const cdp = await connect();
  await cdp.viewport(1280, 800);
  await sleep(1700); await closeWhatsNew(cdp); await sleep(400);
  await showView(cdp, 'chat');
  R.attachLimits = await cdp.evalJs(`(document.getElementById('attachLimits')||{}).innerText||''`);
  // Library empty state before anything is sent
  await showView(cdp, 'library');
  R.libraryEmpty = await cdp.evalJs(`document.getElementById('libraryBody').innerText`);
  await shot3(cdp, 'normal-library-empty');
  await showView(cdp, 'chat');

  // 1. Real picture through real drop path
  R.dropPicture = await drop(cdp, ['picture.png']);
  await cdp.shot('normal-pending-picture-1280x800.png');
  R.pictureChat = await sendText(cdp, 'let me look at that picture');
  await cdp.viewport(1280, 800);
  await cdp.shot('normal-picture-answer-1280x800.png');

  // 2. Real multi-page PDF with a text layer
  R.dropPdf = await drop(cdp, ['report.pdf']);
  R.pdfChat = await sendText(cdp, 'read the quarterly report pdf');
  await cdp.shot('normal-pdf-answer-1280x800.png');

  // 3. Scanned PDF with no text layer (real embedded JPEG page image)
  R.dropScanned = await drop(cdp, ['scanned.pdf']);
  R.scannedChat = await sendText(cdp, 'read the scanned pdf');
  await cdp.shot('normal-scanned-pdf-answer-1280x800.png');

  // 4. Voice note: honest line and Library save
  R.dropVoice = await drop(cdp, ['voice.m4a']);
  R.voiceChat = await sendText(cdp, 'listen to this voice note');
  await cdp.shot('normal-voice-answer-1280x800.png');

  // 5. Plain text file
  R.dropText = await drop(cdp, ['notes.txt']);
  R.textChat = await sendText(cdp, 'read my notes file');
  await cdp.shot('normal-text-answer-1280x800.png');

  // 6. Oversize file refused with a plain line, no model call
  R.dropOversize = await drop(cdp, ['oversize.pdf']);
  await cdp.shot('normal-oversize-refused-1280x800.png');
  await clearPending(cdp);

  // Chat with the media cards and answer lines at all three sizes
  await showView(cdp, 'chat');
  await cdp.evalJs(`(()=>{const m=document.getElementById('messages'); m.scrollTop=0; return true;})()`);
  await shot3(cdp, 'normal-chat-top');
  await cdp.evalJs(`(()=>{const m=document.getElementById('messages'); m.scrollTop=m.scrollHeight; return true;})()`);
  await shot3(cdp, 'normal-chat-bottom');

  // 7. Vision-unsupported path: bot points at scripted text-only model
  R.setModel = await cdp.evalJs(`window.rook.botUpdate(1,{model:'kitani'})`);
  R.dropPicture2 = await drop(cdp, ['picture.png']);
  R.unsupportedChat = await sendText(cdp, 'what is in this picture');
  await cdp.viewport(1280, 800);
  await cdp.shot('normal-vision-unsupported-1280x800.png');
  await cdp.viewport(640, 800); await cdp.evalJs(`(()=>{const m=document.getElementById('messages'); m.scrollTop=m.scrollHeight; return true;})()`); await sleep(300); await cdp.shot('normal-vision-unsupported-640x800.png');
  await cdp.viewport(390, 844); await cdp.evalJs(`(()=>{const m=document.getElementById('messages'); m.scrollTop=m.scrollHeight; return true;})()`); await sleep(300); await cdp.shot('normal-vision-unsupported-390x844.png');
  await cdp.viewport(1280, 800);
  R.offer = await cdp.evalJs(`(()=>{const o=document.querySelector('.vision-offer'); return o?{text:o.innerText}:null;})()`);
  await cdp.evalJs(`(()=>{const b=document.querySelector('.vision-switch-btn'); if(b){b.click(); return true;} return false;})()`);
  await sleep(3500);
  R.afterSwitchChat = await cdp.evalJs(`document.getElementById('messages').innerText`);
  R.afterSwitchOffer = await cdp.evalJs(`!!document.querySelector('.vision-offer')`);
  R.botAfterSwitch = await cdp.evalJs(`window.rook.botGet?null:null`);
  await cdp.shot('normal-vision-switched-1280x800.png');

  // 8. Library: items with metadata, preview, delete
  await showView(cdp, 'library');
  R.libraryText = await cdp.evalJs(`document.getElementById('libraryBody').innerText`);
  R.libraryItems = await cdp.evalJs(`window.rook.libraryGet().then(r=>(r.items||[]).map(i=>({id:i.id,kind:i.kind,title:i.title,bytes:i.bytes,source:i.source,chatTitle:i.chatTitle,turnText:i.turnText,mime:i.mime,ref:i.ref})))`);
  await shot3(cdp, 'normal-library-list');
  // Preview the picture item
  await cdp.evalJs(`(()=>{const c=[...document.querySelectorAll('.lib-card')].find(x=>x.innerText.includes('picture.png')); if(c){const b=[...c.querySelectorAll('button')].find(x=>x.textContent.trim()==='Preview'); if(b){b.click(); return true;}} return false;})()`);
  await sleep(1600);
  await cdp.shot('normal-library-preview-picture-1280x800.png');
  await cdp.viewport(390, 844); await cdp.shot('normal-library-preview-picture-390x844.png');
  await cdp.viewport(1280, 800);
  await cdp.evalJs(`(()=>{const b=document.querySelector('.viewer-close, #viewerClose, [data-close-viewer]'); if(b){b.click(); return true;} const v=document.querySelector('.viewer'); if(v){v.classList.add('hidden'); return true;} return false;})()`);
  await sleep(500);
  // Preview the PDF text item (if viewer can show PDFs)
  await cdp.evalJs(`(()=>{const c=[...document.querySelectorAll('.lib-card')].find(x=>x.innerText.includes('report.pdf')); if(c){const b=[...c.querySelectorAll('button')].find(x=>x.textContent.trim()==='Preview'); if(b){b.click(); return true;}} return false;})()`);
  await sleep(1800);
  await cdp.shot('normal-library-preview-pdf-1280x800.png');
  await cdp.evalJs(`(()=>{const b=document.querySelector('.viewer-close, #viewerClose, [data-close-viewer]'); if(b){b.click(); return true;} const v=document.querySelector('.viewer'); if(v){v.classList.add('hidden'); return true;} return false;})()`);
  await sleep(500);
  // Delete notes.txt with confirm intercepted to accept, record confirm text
  R.deleteResult = await cdp.evalJs(`(async()=>{
    const orig=window.confirm; let note=''; window.confirm=(m)=>{note=m; return true;};
    const c=[...document.querySelectorAll('.lib-card')].find(x=>x.innerText.includes('notes.txt'));
    let clicked=false; if(c){const b=[...c.querySelectorAll('button')].find(x=>x.textContent.trim()==='Delete'); if(b){b.click(); clicked=true;}}
    await new Promise(r=>setTimeout(r,1400)); window.confirm=orig;
    return {clicked, note, after: document.getElementById('libraryBody').innerText.includes('notes.txt')};
  })()`);
  await cdp.shot('normal-library-after-delete-1280x800.png');

  // 9. Per-bot Library list in bot settings
  await cdp.evalJs(`(async()=>{ try { await openBotSettings(1); return true; } catch(e) { return String(e); } })()`);
  await sleep(1800);
  R.botSettingsText = await cdp.evalJs(`document.body.innerText.slice(0, 3000)`);
  await cdp.shot('normal-bot-settings-library-1280x800.png');

  // 10. Abliterated mode: chat and Library off states at all three sizes
  const modeRes = await cdp.evalJs(`(async()=>{ try { await switchMode('ABLITERATED'); return {mode: (typeof mode!=='undefined'?mode:'?')}; } catch(e) { return {err:String(e)}; } })()`);
  R.abliterated = modeRes;
  await sleep(1200);
  await cdp.evalJs(`(()=>{const b=[...document.querySelectorAll('.viewer-close, #viewerClose')].find(x=>x.offsetParent!==null); if(b) b.click(); const m=document.getElementById('messages'); if(m) m.scrollTop=m.scrollHeight; return true;})()`);
  await shot3(cdp, 'abliterated-chat');
  await showView(cdp, 'library');
  R.abliteratedLibrary = await cdp.evalJs(`document.getElementById('libraryBody').innerText`);
  await shot3(cdp, 'abliterated-library');
  R.botChoiceAfterSwitch = await cdp.evalJs(`(async()=>{ try { const m=await window.rook.memory(); const b=((m&&m.bots)||[]).find(x=>Number(x.id)===1); return b?b.model:null; } catch(e) { return null; } })()`);

  fs.writeFileSync('/tmp/p65_desktop_result.json', JSON.stringify(R, null, 2));
  console.log(JSON.stringify({attachLimits:R.attachLimits, dropPicture:R.dropPicture, pictureChat:R.pictureChat.slice(-500), dropPdf:R.dropPdf, pdfChat:R.pdfChat.slice(-700), dropScanned:R.dropScanned, scannedChat:R.scannedChat.slice(-700), dropVoice:R.dropVoice, voiceChat:R.voiceChat.slice(-500), dropOversize:R.dropOversize, offer:R.offer, afterSwitchOffer:R.afterSwitchOffer, afterSwitchChat:R.afterSwitchChat.slice(-600), libraryItems:R.libraryItems, deleteResult:R.deleteResult, abliteratedLibrary:R.abliteratedLibrary, botChoiceAfterSwitch:R.botChoiceAfterSwitch}, null, 2));
  fs.writeFileSync('/tmp/p65_quit_desktop', String(Date.now()));
  await sleep(1000);
  console.log('DESKTOP DRIVE DONE');
  process.exit(0);
})().catch((e) => { console.error('DRIVE FAIL', e); try { fs.writeFileSync('/tmp/p65_desktop_error.txt', String(e && e.stack || e)); } catch (_) {} process.exit(1); });
