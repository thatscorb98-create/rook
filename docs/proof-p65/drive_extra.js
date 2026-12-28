'use strict';
const fs = require('fs');
const path = require('path');
const { connect, sleep, closeWhatsNew, showView } = require('./cdp-helper');
const FIX = path.join(process.cwd(), 'docs/proof-p65/fixtures');
async function drop(cdp, names) {
  return cdp.evalJs(`(async()=>{
    const files=${JSON.stringify(names)}.map(n=>({path:${JSON.stringify(FIX)}+'/'+n, name:n}));
    const ev=new Event('drop',{bubbles:true,cancelable:true});
    Object.defineProperty(ev,'dataTransfer',{value:{files, types:['Files']}});
    document.getElementById('chatView').dispatchEvent(ev);
    await new Promise(r=>setTimeout(r,2000)); return true; })()`);
}
async function sendText(cdp, text) {
  await cdp.evalJs(`(()=>{ const i=document.getElementById('input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true; })()`);
  for (let k=0;k<40;k++){ await sleep(250); const b=await cdp.evalJs(`typeof busy!=='undefined'?busy:false`); if(!b&&k>2) break; }
  await sleep(700);
}
async function bottom(cdp){ await cdp.evalJs(`(()=>{const s=document.getElementById('chatScroll'); s.scrollTop=s.scrollHeight; return s.scrollTop;})()`); await sleep(350); }
(async()=>{
  const cdp=await connect(); await cdp.viewport(1280,800); await sleep(1700); await closeWhatsNew(cdp); await sleep(400); await showView(cdp,'chat');
  // Vision unsupported at 390 and 640, scrolled to show the offer
  await cdp.evalJs(`window.rook.botUpdate(1,{model:'kitani'})`);
  await drop(cdp,['picture.png']); await sendText(cdp,'what is in this picture');
  await cdp.viewport(390,844); await bottom(cdp); await cdp.shot('normal-vision-unsupported-390x844.png');
  await cdp.viewport(640,800); await bottom(cdp); await cdp.shot('normal-vision-unsupported-640x800.png');
  await cdp.viewport(1280,800);
  // Switch model by tapping the real offered button, which also retries the turn
  await cdp.evalJs(`(()=>{const b=document.querySelector('.vision-switch-btn'); if(b){b.click(); return true;} return false;})()`);
  await sleep(3200);
  await cdp.evalJs(`(()=>{ pendingAttachments=[]; renderAttachStatus(); return true; })()`);
  await cdp.viewport(390,844); await bottom(cdp); await cdp.shot('normal-picture-card-390x844.png');
  await cdp.viewport(640,800); await bottom(cdp); await cdp.shot('normal-picture-card-640x800.png');
  await cdp.viewport(1280,800);
  // PDF answer at 390/640 scrolled to bottom
  await drop(cdp,['report.pdf']); await sendText(cdp,'read the quarterly report pdf');
  await cdp.viewport(390,844); await bottom(cdp); await cdp.shot('normal-pdf-answer-390x844.png');
  await cdp.viewport(640,800); await bottom(cdp); await cdp.shot('normal-pdf-answer-640x800.png');
  await cdp.viewport(1280,800);
  // PDF preview at 390
  await showView(cdp,'library');
  await cdp.evalJs(`(()=>{const c=[...document.querySelectorAll('.lib-card')].find(x=>x.innerText.includes('report.pdf')); if(c){const b=[...c.querySelectorAll('button')].find(x=>x.textContent.trim()==='Preview'); if(b){b.click(); return true;}} return false;})()`);
  await sleep(1700); await cdp.viewport(390,844); await cdp.shot('normal-library-preview-pdf-390x844.png'); await cdp.viewport(1280,800);
  await cdp.evalJs(`(()=>{const b=document.querySelector('.viewer-close, #viewerClose'); if(b){b.click(); return true;} const v=document.querySelector('.viewer'); if(v){v.classList.add('hidden'); return true;} return false;})()`); await sleep(500);
  // Bot settings: scroll to the bot's Library list so it is seen in the screenshot
  await cdp.evalJs(`(async()=>{ await openBotSettings(1); return true; })()`); await sleep(2000);
  const info=await cdp.evalJs(`(()=>{const l=document.getElementById('botSetLibrary'); if(l) l.scrollIntoView({block:'start'}); return {exists:!!l,text:(l?l.innerText:'').slice(0,800)};})()`);
  await sleep(500); await cdp.shot('normal-bot-settings-library-1280x800.png');
  await cdp.viewport(390,844); await cdp.evalJs(`(()=>{const l=document.getElementById('botSetLibrary'); if(l) l.scrollIntoView({block:'start'}); return true;})()`); await sleep(400); await cdp.shot('normal-bot-settings-library-390x844.png');
  fs.writeFileSync('/tmp/p65_extra_result.json', JSON.stringify(info,null,2));
  console.log(JSON.stringify(info));
  fs.writeFileSync('/tmp/p65_quit_desktop', String(Date.now())); await sleep(900); console.log('EXTRA DONE'); process.exit(0);
})().catch(e=>{console.error('EXTRA FAIL',e); try{fs.writeFileSync('/tmp/p65_extra_error.txt',String(e&&e.stack||e));}catch(_){} process.exit(1);});
