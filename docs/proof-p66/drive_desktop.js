'use strict';
// Piece 66 real Electron proof driver. Drives the actual app UI and real local pages.
const fs = require('fs');
const path = require('path');
const { connect, targets, sleep, closeWhatsNew, showView } = require('./cdp-helper');
const R = {};
const OUT = '/tmp/p66_desktop_result.json';

async function guestConnect(match) {
  for (let i = 0; i < 30; i++) {
    const list = await targets();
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

async function shot3(cdp, base) {
  const scrollChat = async () => { await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`); await sleep(150); };
  await cdp.viewport(1280, 800); await scrollChat(); await cdp.shot(base + '-1280x800.png');
  await cdp.viewport(640, 800); await scrollChat(); await cdp.shot(base + '-640x800.png');
  await cdp.viewport(390, 844); await scrollChat(); await cdp.shot(base + '-390x844.png');
  await cdp.viewport(1280, 800); await scrollChat();
}

async function appState(cdp) {
  return await cdp.evalJs(`(()=>{ const m=document.getElementById('messages'); const c=document.getElementById('browserCard'); return { msgs: m?m.innerText:'', cardText: c?c.innerText:'', cardClass: c?c.className:'', state: typeof browserCardState!=='undefined'?browserCardState:null, mode: typeof mode!=='undefined'?mode:'' }; })()`);
}

async function startSend(cdp, text) {
  await cdp.evalJs(`(()=>{ const i=document.getElementById('input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true; })()`);
}

async function waitIdle(cdp, maxLoops = 120) {
  for (let k = 0; k < maxLoops; k++) {
    await sleep(400);
    const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`);
    if (!busy && k > 3) return;
  }
  throw new Error('turn did not finish');
}

async function sendAndWait(cdp, text, mid) {
  console.log('TASK', text);
  await startSend(cdp, text);
  let midDone = !mid;
  for (let k = 0; k < 140; k++) {
    await sleep(300);
    if (!midDone) {
      const done = await mid();
      if (done) midDone = true;
    }
    const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`);
    if (busy === false && k > 4 && midDone) { console.log('DONE', text); return; }
  }
  throw new Error('turn timed out: ' + text);
}

(async () => {
  fs.mkdirSync(path.join(process.cwd(), 'docs/proof-p66/shots'), { recursive: true });
  const cdp = await connect();
  await cdp.viewport(1280, 800);
  await sleep(1700);
  await closeWhatsNew(cdp);
  await sleep(500);
  await showView(cdp, 'chat');

  // 1. Labeled form: type, select, tick, click a safe button that changes the page.
  await sendAndWait(cdp, "fill the dmv appointment form and show today's slots");
  await sleep(700);
  const formGuest = await guestConnect('form.html');
  R.formDom = await formGuest.evalJs(`(()=>{ const g=id=>document.getElementById(id); return { name:g('fullname').value, email:g('email').value, state:g('state').value, agree:g('agree').checked, slotText:g('slotout').textContent, slotShown:getComputedStyle(g('slotout')).display!=='none', title:document.title, url:location.href }; })()`);
  R.formApp = await appState(cdp);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=0; return true; })()`);
  await sleep(300);
  await shot3(cdp, 'normal-form-card');
  // Scroll the chat to the narration lines for a readable chat shot.
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); const rows=[...document.querySelectorAll('.step-row')]; if(rows.length && s) s.scrollTop=Math.max(0, rows[rows.length-4].offsetTop - s.offsetTop - 80); return true; })()`);
  await sleep(300);
  await shot3(cdp, 'normal-form-narration');

  console.log('STAGE', '// 2. Separate page');
  // 2. Separate page that changes after a click.
  await sendAndWait(cdp, 'check the library pickup hours');
  await sleep(500);
  const changeGuest = await guestConnect('changing.html');
  R.changingDom = await changeGuest.evalJs(`({ text: document.getElementById('hours').textContent, title: document.title })`);
  R.changingApp = await appState(cdp);
  await cdp.viewport(1280, 800);
  await cdp.shot('normal-changing-after-click-1280x800.png');

  console.log('STAGE', '// 3. Missing locator');
  // 3. Missing locator: honest failure, nothing guessed.
  await sendAndWait(cdp, 'try the missing email box');
  await sleep(600);
  const missingGuest = await guestConnect('missing.html');
  R.missingDom = await missingGuest.evalJs(`({ name: document.getElementById('onlyname').value, text: document.body.innerText })`);
  R.missingApp = await appState(cdp);
  await shot3(cdp, 'normal-missing-locator');

  console.log('STAGE', '// 4. Pay button');
  // 4. Pay button: real approval card with every typed value, then approve and continue.
  let approvalSeen = null;
  const onApproval = async () => {
    if (approvalSeen) return true;
    const list = await targets();
    const t = list.find((x) => x.url.includes('approval.html'));
    if (!t) return false;
    const acdp = await connect(9364, 'approval.html');
    await sleep(700);
    approvalSeen = await acdp.evalJs(`({ action: document.getElementById('actionLabel').innerText, asked: document.getElementById('asked').innerText, detailLabel: document.getElementById('detailLabel').innerText, detail: document.getElementById('detail').innerText, extra: (document.getElementById('extra')||{}).innerText||'', buttons: [...document.querySelectorAll('button')].map(b=>b.innerText) })`);
    await acdp.viewport(1280, 800); await sleep(250); await acdp.shot('normal-approval-pay-1280x800.png');
    await acdp.viewport(640, 800); await sleep(250); await acdp.shot('normal-approval-pay-640x800.png');
    await acdp.viewport(390, 844); await sleep(250); await acdp.shot('normal-approval-pay-390x844.png');
    await Promise.race([acdp.evalJs(`document.getElementById('approveBtn').click(); 'clicked'`).catch(() => 'closed'), sleep(500)]);
    await sleep(300);
    return true;
  };
  await sendAndWait(cdp, 'pay the permit fee with my details', onApproval);
  await sleep(700);
  R.approval = approvalSeen;
  console.log('AFTER PAY');
  const permitGuest = await guestConnect('permit.html');
  R.permitDomApproved = await permitGuest.evalJs(`({ name: document.getElementById('pname').value, email: document.getElementById('pemail').value, out: document.getElementById('payout').textContent, shown: getComputedStyle(document.getElementById('payout')).display!=='none' })`);
  R.payApp = await appState(cdp);
  console.log('SHOT after pay');
  await shot3(cdp, 'normal-after-approved-pay');
  console.log('SHOT after pay done');

  console.log('STAGE', '// 5. Delete button');
  // 5. Delete button denied: action is cancelled and the bot says so.
  let denySeen = null;
  const onDeny = async () => {
    if (denySeen) return true;
    const list = await targets();
    const t = list.find((x) => x.url.includes('approval.html'));
    if (!t) return false;
    const dcdp = await connect(9364, 'approval.html');
    await sleep(600);
    denySeen = await dcdp.evalJs(`({ detail: document.getElementById('detail').innerText })`);
    await Promise.race([dcdp.evalJs(`document.getElementById('denyBtn').click(); 'clicked'`).catch(() => 'closed'), sleep(500)]);
    await sleep(300);
    return true;
  };
  await sendAndWait(cdp, 'delete the draft', onDeny);
  await sleep(600);
  R.deny = denySeen;
  R.denyApp = await appState(cdp);
  const permitAfterDeny = await guestConnect('permit.html');
  R.permitDomAfterDeny = await permitAfterDeny.evalJs(`({ out: document.getElementById('payout').textContent, shown: getComputedStyle(document.getElementById('payout')).display!=='none' })`);
  await cdp.viewport(1280, 800);
  await cdp.shot('normal-denied-1280x800.png');

  console.log('STAGE', '// 6. Sign-in handoff');
  // 6. Sign-in handoff: prompt, stays open, user takes over, then bot continues.
  let signInSeen = null;
  const onSignIn = async () => {
    if (signInSeen) return true;
    const st = await cdp.evalJs(`({ signIn: (typeof browserCardState!=='undefined'?browserCardState.signIn:''), visible: !document.getElementById('browserCard').classList.contains('hidden'), text: document.getElementById('browserSignIn').innerText, doneHidden: document.getElementById('browserDone').classList.contains('hidden') })`);
    if (!st.signIn || !st.visible) return false;
    signInSeen = st;
    await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
    await sleep(350);
    await shot3(cdp, 'normal-signin-prompt');
    // Corbin takes over in the live card: type his password in the real field and press Sign in.
    const sg = await guestConnect('signin.html');
    await sg.evalJs(`(()=>{ document.getElementById('user').value='corbin@example.com'; document.getElementById('user').dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('password').value='his-own-password'; document.getElementById('password').dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('signin').click(); return true; })()`);
    await sleep(1200);
    const ag = await guestConnect('account.html');
    R.accountAfterTakeover = await ag.evalJs(`({ title: document.title, text: document.body.innerText })`);
    await cdp.evalJs(`document.getElementById('browserDone').click()`);
    await sleep(300);
    return true;
  };
  await sendAndWait(cdp, 'log in to the portal and read my account', onSignIn);
  await sleep(700);
  R.signIn = signInSeen;
  R.signInApp = await appState(cdp);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
  await shot3(cdp, 'normal-signed-in');

  console.log('STAGE', '// 7. Fresh screenshot');
  // 7. Fresh screenshot tool with a vision model.
  await sendAndWait(cdp, 'take a screenshot of the form and tell me what you see');
  await sleep(600);
  R.screenshotApp = await appState(cdp);
  await cdp.viewport(1280, 800);
  await cdp.shot('normal-screenshot-vision-1280x800.png');

  console.log('STAGE', '// 8. Run record');
  // 8. Run record action log for the last turn.
  R.runs = await cdp.evalJs(`window.rook.runs ? window.rook.runs() : []`);
  R.formRunLog = (Array.isArray(R.runs) ? R.runs : []).map((r) => ({ id: r.id, prompt: r.prompt, status: r.status, actionLog: (r.actionLog || []).map((a) => a.line) }));

  console.log('STAGE', '// 9. Abliterated');
  // 9. Abliterated mode: browser card and narration still readable, dangerous actions still stop.
  await cdp.evalJs(`(async()=>{ try { await switchMode('ABLITERATED'); return true; } catch(e) { return String(e); } })()`);
  await sleep(1200);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
  await sleep(300);
  await shot3(cdp, 'abliterated-card');
  R.abliteratedBefore = await appState(cdp);
  // In Abliterated mode a safe page action still works and narrates.
  await sendAndWait(cdp, 'check the library pickup hours');
  await sleep(600);
  R.abliteratedHours = await appState(cdp);
  const abGuest = await guestConnect('changing.html');
  R.abliteratedDom = await abGuest.evalJs(`({ text: document.getElementById('hours').textContent, title: document.title })`);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
  await sleep(300);
  await shot3(cdp, 'abliterated-narration');
  // A dangerous click in Abliterated never opens an approval card and never runs.
  await sendAndWait(cdp, 'delete the draft');
  await sleep(600);
  R.abliteratedDanger = await appState(cdp);
  const abPermit = await guestConnect('permit.html');
  R.abliteratedPermitOut = await abPermit.evalJs(`({ out: document.getElementById('payout').textContent, shown: getComputedStyle(document.getElementById('payout')).display!=='none' })`);
  await cdp.viewport(1280, 800);
  await cdp.shot('abliterated-danger-denied-1280x800.png');

  fs.writeFileSync(OUT, JSON.stringify(R, null, 2));
  console.log(JSON.stringify({
    formDom: R.formDom, formNarration: R.formApp.msgs.slice(-700), changingDom: R.changingDom,
    missingFinal: R.missingApp.msgs.slice(-420), approval: R.approval, permitApproved: R.permitDomApproved,
    denyFinal: R.denyApp.msgs.slice(-320), permitAfterDeny: R.permitDomAfterDeny, signIn: R.signIn,
    accountAfterTakeover: R.accountAfterTakeover, signInFinal: R.signInApp.msgs.slice(-420),
    screenshotFinal: R.screenshotApp.msgs.slice(-360), runs: R.formRunLog.map((r) => ({ prompt: r.prompt, steps: r.actionLog.length, last: r.actionLog.slice(-3) })),
    abliteratedHoursFinal: R.abliteratedHours.msgs.slice(-360), abliteratedDangerFinal: R.abliteratedDanger.msgs.slice(-260), abliteratedPermitOut: R.abliteratedPermitOut,
  }, null, 2));
  console.log('DESKTOP PROOF DONE');
  process.exit(0);
})().catch((e) => { console.error('DRIVE FAIL', e); try { fs.writeFileSync('/tmp/p66_desktop_error.txt', String((e && e.stack) || e)); fs.writeFileSync(OUT, JSON.stringify(R, null, 2)); } catch (_) {} process.exit(1); });
