'use strict';
const fs = require('fs');
const { connect, sleep, closeWhatsNew, showTriggers } = require('./cdp-helper');
(async () => {
  const cdp = await connect();
  await cdp.viewport(1280, 800);
  await sleep(600); await closeWhatsNew(cdp); await sleep(300);
  const before = await cdp.evalJs(`window.rook.triggersList()`);
  const gh = before.triggers.find((t) => t.kind === 'github');
  console.log('GITHUB BEFORE', JSON.stringify({ id: gh.id, name: gh.name, event: gh.event, repo: gh.repo, lastCheck: gh.lastCheckLine, failed: gh.lastError }));
  let check = await cdp.evalJs(`window.rook.triggersCheckNow(${JSON.stringify(gh.id)})`);
  console.log('GITHUB CHECK', JSON.stringify(check));
  let st, t;
  for (let i = 0; i < 40; i++) {
    st = await cdp.evalJs(`window.rook.triggersList()`);
    t = st.triggers.find((x) => x.id === gh.id);
    if (t && t.lastResult && t.lastResult.includes('Piece 63')) break;
    if (i === 4 && t && t.lastFiredAt === 0) {
      // GitHub events API can lag a few seconds after a push; check again.
      check = await cdp.evalJs(`window.rook.triggersCheckNow(${JSON.stringify(gh.id)})`);
      console.log('GITHUB RECHECK', JSON.stringify(check));
    }
    await sleep(500);
  }
  console.log('GITHUB AFTER', JSON.stringify({ fired: t.lastFiredAt > 0, lastLine: t.lastLine, lastResult: t.lastResult, error: t.lastError, lastCheck: t.lastCheckLine }));
  const final = await cdp.evalJs(`window.rook.triggersList()`);
  fs.writeFileSync('/tmp/p63_final_state.json', JSON.stringify(final, null, 2));

  await showTriggers(cdp);
  await sleep(500);
  const txt = await cdp.evalJs(`document.getElementById('triggersBody').innerText`);
  fs.writeFileSync('/tmp/p63_shots/triggers-screen.txt', txt);
  console.log('SCREEN COUNTS LINE:', txt.split('\n').slice(0, 12).join(' | '));

  async function scrollTriggers(sel, block) {
    return await cdp.evalJs(`(()=>{ const sc=document.querySelector('#triggersView .chat-scroll'); const e=${sel}; if(!sc||!e) return false; const r=e.getBoundingClientRect(); const sr=sc.getBoundingClientRect(); sc.scrollTop += (r.top - sr.top) + (${block === 'center'} ? (r.height/2 - sr.height/2) : -10); return true; })()`);
  }
  for (const [w, h, tag] of [[1280, 800, '1280x800'], [640, 800, '640x800'], [390, 844, '390x844']]) {
    await cdp.viewport(w, h);
    await cdp.evalJs(`(()=>{ const sc=document.querySelector('#triggersView .chat-scroll'); if(sc) sc.scrollTop=0; return true; })()`);
    await sleep(250);
    await cdp.shot('triggers-top-' + tag + '.png');
    await scrollTriggers(`document.querySelector('.trg-card')`, 'start');
    await sleep(250);
    await cdp.shot('triggers-cards-' + tag + '.png');
    await scrollTriggers(`document.querySelector('.trig-badge.trig-fail') ? document.querySelector('.trig-badge.trig-fail').closest('.trg-card') : document.querySelector('.trg-card')`, 'center');
    await sleep(250);
    await cdp.shot('triggers-states-' + tag + '.png');
  }
  await cdp.viewport(1280, 800);
  // Chat note: what triggers said when they fired (person voice, no tool names/JSON/paths).
  await cdp.evalJs(`showView('chat'); true`);
  await sleep(500);
  const chat = await cdp.evalJs(`document.getElementById('messages').innerText`);
  fs.writeFileSync('/tmp/p63_shots/chat-trigger-lines.txt', chat);
  console.log('CHAT HAS FIRE LINES:', chat.includes('a webhook call came in'), chat.includes('a page changed'), chat.includes('a new push came in'));
  for (const [w, h, tag] of [[1280, 800, '1280x800'], [640, 800, '640x800'], [390, 844, '390x844']]) {
    await cdp.viewport(w, h);
    await cdp.evalJs(`(()=>{ const m=document.getElementById('chatScroll'); if(m) m.scrollTop=m.scrollHeight; return true; })()`);
    await sleep(250);
    await cdp.shot('chat-trigger-lines-' + tag + '.png');
  }
  console.log('STAGE B DONE');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
