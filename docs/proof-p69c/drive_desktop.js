'use strict';
// Piece 69c real Electron proof driver. Drives the actual desktop UI with a scripted chat model.
// No live model or image service is called; the image tool returns local picture bytes.
const fs = require('fs');
const path = require('path');
const SHOTS = path.join(process.cwd(), 'docs/proof-p69c/shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9585;
let R = {};
function mark(m) { try { fs.appendFileSync('/tmp/p69c_progress.log', new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }
async function connect(port = PORT) {
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('target not found');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1800)); return r.result ? r.result.value : undefined; };
  const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); console.log('SHOT', name); };
  return { ws, send, evalJs, shot };
}
async function size(cdp, w, h) {
  await cdp.evalJs(`window.rook.proofResize(${w},${h})`);
  await sleep(450);
}
async function sendTask(cdp, text) {
  console.log('TASK', text);
  await cdp.evalJs(`(()=>{ const i=document.getElementById('input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true; })()`);
  for (let k = 0; k < 200; k++) {
    await sleep(250);
    const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`);
    if (busy === false && k > 4) { await sleep(500); return; }
  }
  throw new Error('turn timed out: ' + text);
}
async function closeWhatsNew(cdp) {
  await cdp.evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Close'&&x.offsetParent!==null); if(b){b.click(); return true;} return false;})()`);
}
async function lastAgent(cdp) {
  return await cdp.evalJs(`(()=>{ const rows=[...document.querySelectorAll('#messages .bubble-row.agent')]; const row=rows[rows.length-1]; if(!row) return null; const b=row.querySelector('.bubble'); const t=row.querySelector('.bubble-text'); const r=b.getBoundingClientRect(); return { text:(t||b).textContent||'', x:Math.round(r.left+r.width/2), y:Math.round(r.top+Math.min(40,r.height/2)) }; })()`);
}
async function openMenuOnLast(cdp) {
  const a = await lastAgent(cdp);
  if (!a) throw new Error('no last agent bubble');
  await cdp.evalJs(`(()=>{ const rows=[...document.querySelectorAll('#messages .bubble-row.agent')]; const row=rows[rows.length-1]; const b=row.querySelector('.bubble'); b.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:${a.x},clientY:${a.y}})); return true; })()`);
  await sleep(400);
  return await cdp.evalJs(`(()=>{ const m=document.getElementById('bubbleMenu'); if(!m) return null; const r=m.getBoundingClientRect(); return { visible: !m.classList.contains('hidden') && getComputedStyle(m).display!=='none' && r.width>0 && r.height>0, text:m.textContent, actions:[...m.querySelectorAll('button')].map(b=>b.textContent.trim()) }; })()`);
}
async function closeMenu(cdp) {
  await cdp.evalJs(`(()=>{ if (typeof hideBubbleMenu==='function') hideBubbleMenu(); return true; })()`);
  await sleep(200);
}
async function turnSummary(cdp) {
  return await cdp.evalJs(`(()=>{
    const msgs=document.getElementById('messages');
    const rows=[...msgs.querySelectorAll('.bubble-row.agent')];
    const row=rows[rows.length-1];
    const cards=[...msgs.querySelectorAll('.file-card')];
    const offers=[...msgs.querySelectorAll('.skill-offer')];
    return {
      mode: typeof mode!=='undefined'?mode:'',
      lastText: row ? ((row.querySelector('.bubble-text')||row).textContent||'') : '',
      allChatText: msgs.textContent,
      imageCards: cards.map(c=>({text:c.textContent, hasThumb:!!c.querySelector('.file-thumb'), thumbSrc:((c.querySelector('.file-thumb')||{}).src||'').slice(0,30), hasImage:c.classList.contains('has-image')})),
      offerCount: offers.length,
      offerText: offers.length ? offers[offers.length-1].textContent : '',
      offerVisible: offers.length ? offers[offers.length-1].offsetParent!==null : false,
      stepNotes: [...msgs.querySelectorAll('.step-row')].slice(-6).map(n=>n.textContent)
    };
  })()`);
}
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync('/tmp/p69c_progress.log', '');
  const cdp = await connect();
  await size(cdp, 1280, 800);
  await sleep(1400);
  await closeWhatsNew(cdp);
  await sleep(500);
  // Proof starts from an empty chat view; the scripted first-run workflow message is removed from the DOM.
  await cdp.evalJs(`(()=>{ const m=document.getElementById('messages'); if(m) m.innerHTML=''; return true; })()`);
  await sleep(300);
  R.startMode = await cdp.evalJs(`typeof mode!=='undefined'?mode:''`);
  if (R.startMode !== 'NORMAL') { await cdp.evalJs(`(async()=>{ await switchMode('NORMAL'); return true; })()`); await sleep(900); }

  // (a) Raw make_image prose -> real tool, real image card, clean plain final line.
  mark('image');
  await sendTask(cdp, 'can you generate a picture of a fedex postage label');
  R.image = await turnSummary(cdp);
  await cdp.evalJs(`(()=>{ const rows=[...document.querySelectorAll('#messages .bubble-row.agent')]; const r=rows[rows.length-1]; if(r) r.scrollIntoView({block:'end'}); return true; })()`);
  await sleep(500);
  await cdp.shot('image-card-1280x800.png');
  await size(cdp, 390, 844);
  await sleep(400);
  await cdp.shot('image-card-390x844.png');
  await size(cdp, 1280, 800);

  // Extra: image failure is one plain line.
  mark('image-fail');
  await sendTask(cdp, 'please fail the picture');
  R.imageFail = await turnSummary(cdp);
  await cdp.shot('image-failure-1280x800.png');

  // (b) Step-by-step method: OFFER_SKILL stripped, chip and long-press menu, prefilled dialog.
  mark('skill');
  await sendTask(cdp, 'how do I clear my browser cache step by step');
  R.skill = await turnSummary(cdp);
  await cdp.evalJs(`(()=>{ const o=[...document.querySelectorAll('#messages .skill-offer')].pop(); if(o) o.scrollIntoView({block:'center'}); return true; })()`);
  await sleep(400);
  await cdp.shot('skill-chip-1280x800.png');
  await cdp.evalJs(`(()=>{ const o=[...document.querySelectorAll('#messages .skill-offer')].pop(); if(o) o.click(); return true; })()`);
  await sleep(500);
  R.skillDialogFromChip = await cdp.evalJs(`(()=>{ const s=document.getElementById('skillSheet'); const name=document.getElementById('skillName'); const steps=document.getElementById('skillSteps'); return { open:!!s && !s.classList.contains('hidden'), name:name?name.value:'', steps:steps?steps.value:'' }; })()`);
  await cdp.shot('skill-dialog-1280x800.png');
  await cdp.evalJs(`(()=>{ if (typeof hideSkillSheet==='function') hideSkillSheet(); return true; })()`);
  await sleep(300);
  R.skillMenu = await openMenuOnLast(cdp);
  await cdp.shot('skill-menu-1280x800.png');
  await closeMenu(cdp);

  // (c) Normal chit-chat: no skill offer.
  mark('chat');
  const beforeChatOffers = await cdp.evalJs(`document.querySelectorAll('#messages .skill-offer').length`);
  await sendTask(cdp, 'What is the capital of France?');
  R.chat = await turnSummary(cdp);
  R.chatNewOffer = await cdp.evalJs(`document.querySelectorAll('#messages .skill-offer').length > ${beforeChatOffers}`);
  await cdp.shot('normal-chat-1280x800.png');

  // (d) Abliterated: clean text, no offer chip, no Save as skill in the long-press menu.
  mark('abliterated');
  await cdp.evalJs(`(async()=>{ try { await switchMode('ABLITERATED'); return true; } catch(e) { return String(e); } })()`);
  await sleep(1100);
  await sendTask(cdp, 'Give me the steps to clear my browser cache');
  R.abliterated = await turnSummary(cdp);
  await cdp.shot('abliterated-no-offer-1280x800.png');
  R.abliteratedMenu = await openMenuOnLast(cdp);
  await cdp.shot('abliterated-menu-1280x800.png');
  await closeMenu(cdp);
  await cdp.evalJs(`(async()=>{ try { await switchMode('NORMAL'); return true; } catch(e) { return String(e); } })()`);
  await sleep(900);

  // Assertions from real DOM state.
  const imgChat = R.image ? R.image.lastText : '';
  R.checks = {
    imageCardCount: R.image ? R.image.imageCards.length : 0,
    imageThumb: R.image ? (R.image.imageCards.slice(-1)[0] || {}).hasThumb === true : false,
    imageFinalClean: !!imgChat && !/make_image|\{"prompt"|OFFER_SKILL|\{/.test(imgChat),
    imageFailLine: !!(R.imageFail && /The picture did not work\./.test(R.imageFail.lastText) && !/make_image|\{"prompt"/.test(R.imageFail.lastText)),
    skillTextClean: !!(R.skill && /Clear browsing data/.test(R.skill.lastText) && !/OFFER_SKILL/.test(R.skill.lastText)),
    skillChipVisible: !!(R.skill && R.skill.offerCount >= 1 && R.skill.offerVisible),
    skillChipDialogOpen: !!(R.skillDialogFromChip && R.skillDialogFromChip.open && /Clear browsing data/.test(R.skillDialogFromChip.steps)),
    skillMenuHasSave: !!(R.skillMenu && R.skillMenu.visible && R.skillMenu.actions.includes('Save as skill')),
    chatNoOffer: !!(R.chat && R.chat.lastText.trim() === 'The capital of France is Paris.' && R.chatNewOffer === false),
    ablTextClean: !!(R.abliterated && /Clear browsing data/.test(R.abliterated.lastText) && !/OFFER_SKILL/.test(R.abliterated.lastText)),
    ablNoOfferChip: !!(R.abliterated && R.abliterated.offerCount === 0),
    ablMenuNoSave: !!(R.abliteratedMenu && R.abliteratedMenu.visible && !R.abliteratedMenu.actions.includes('Save as skill')),
  };
  fs.writeFileSync('/tmp/p69c_desktop_result.json', JSON.stringify(R, null, 2));
  console.log(JSON.stringify(R.checks, null, 2));
  process.exit(Object.values(R.checks).every(Boolean) ? 0 : 2);
})().catch((e) => { console.error(e); process.exit(1); });
