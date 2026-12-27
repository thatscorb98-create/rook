'use strict';
const fs = require('fs');
const OUT = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect(port) {
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 700));
    return r.result ? r.result.value : undefined;
  };
  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  };
  const setBounds = async (width, height) => {
    await evalJs(`window.resizeTo(${width}, ${height}); true`);
    await sleep(900);
  };
  return { send, evalJs, shot, setBounds };
}
const results = [];
function rec(name, pass, detail) { results.push({ name, pass: !!pass, detail: detail || '' }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); }
(async () => {
  const c = await connect(9333);
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.evalJs('document.querySelector("#whatsNewClose") && !document.querySelector("#whatsNewWrap").classList.contains("hidden") && document.querySelector("#whatsNewClose").click(); true');
  await sleep(500);
  async function clickTab(name) {
    await c.evalJs(`document.querySelector('.tab-btn[data-view="${name}"]').click(); true`);
    await sleep(700);
  }
  async function overflow(sel) {
    return await c.evalJs(`(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      const bad = [];
      for (const el of document.querySelectorAll(${JSON.stringify(sel)})) {
        if (!vis(el) || el.closest('.hidden')) continue;
        const r = el.getBoundingClientRect();
        if (r.right > innerWidth + 1 || r.left < -1) bad.push((el.className || el.tagName) + ':' + Math.round(r.left) + '-' + Math.round(r.right));
      }
      const cs = [...document.querySelectorAll('.view:not(.hidden) .chat-scroll')][0];
      return { w: innerWidth, h: innerHeight, docSW: document.documentElement.scrollWidth, bodySW: document.body.scrollWidth, bad: bad.slice(0, 10), scrollOverflow: cs ? cs.scrollWidth - cs.clientWidth : 0 };
    })()`);
  }
  function overlapsExpr(sel) {
    return `(() => {
      const els = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => {
        if (e.closest('.hidden')) return false;
        const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
      });
      const pairs = [];
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
          pairs.push(els[i].className + ' vs ' + els[j].className);
        }
      }
      return pairs.slice(0, 8);
    })()`;
  }

  await c.setBounds(1280, 800);
  let sz = JSON.parse(await c.evalJs('JSON.stringify({w:innerWidth,h:innerHeight})'));
  rec('1280x800 window', sz.w === 1280 && sz.h === 800, JSON.stringify(sz));
  rec('Normal mode', await c.evalJs('document.body.classList.contains("mode-normal")'));
  rec('Groups tab exists', await c.evalJs('!!document.querySelector(".tab-btn[data-view=groups]")'));
  await clickTab('groups');
  let txt = await c.evalJs('document.querySelector("#groupsBody").innerText');
  rec('Groups empty screen renders', /New group chat/.test(txt) && /No group chats yet/.test(txt), txt.replace(/\n/g, ' | ').slice(0, 180));
  rec('Groups 1280 no overflow', (await overflow('#groupsView .p42-card, #groupsView .p42-actions button, .view-tabs, .topbar-inner, .subbar-inner')).bad.length === 0, JSON.stringify(await overflow('#groupsView .p42-card, #groupsView .p42-actions button, .view-tabs, .topbar-inner, .subbar-inner')));
  await c.shot(OUT + '/groups-empty-1280x800.png');

  // Create group through the UI
  await c.evalJs('document.querySelector("#newGroupBtn").click(); true');
  await sleep(400);
  await c.evalJs(`(() => { const n=document.querySelector('#groupName'); n.value='Release desk'; n.dispatchEvent(new Event('input')); const r=document.querySelector('#groupBot-1'); r.click(); const s=document.querySelector('#groupBot-2'); s.click(); const l=document.querySelector('#groupBot-3'); l.click(); const e=document.querySelector('#groupEveryone'); e.click(); return true; })()`);
  await sleep(200);
  const formTxt = await c.evalJs('document.querySelector("#groupsBody").innerText');
  rec('Group form shows bots and everyone option', /Pick bots/.test(formTxt) && /Everyone answers to plain messages/.test(formTxt), formTxt.replace(/\n/g, ' | ').slice(0, 220));
  await c.shot(OUT + '/groups-form-1280x800.png');
  await c.evalJs('document.querySelector("#groupSaveBtn").click(); true');
  await sleep(1200);
  const createdState = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.groupsGet()))()'));
  rec('Group created with 3 bots', createdState.groups.length === 1 && createdState.groups[0].name === 'Release desk' && createdState.groups[0].botIds.length === 3 && createdState.groups[0].everyoneReplies === true, JSON.stringify(createdState.groups));
  const chatTxt = await c.evalJs('document.querySelector("#groupChatHead").innerText');
  rec('Create opens group chat with names and lead', /Release desk/.test(chatTxt) && /Rook, Scout, Ledger/.test(chatTxt) && /lead: Rook/.test(chatTxt), chatTxt.replace(/\n/g, ' | '));
  rec('Group chat 1280 no overflow', (await overflow('#groupChatView .group-chat-bar, #groupChatView .composer-inner, .view-tabs, .topbar-inner, .subbar-inner')).bad.length === 0, JSON.stringify(await overflow('#groupChatView .group-chat-bar, #groupChatView .composer-inner, .view-tabs, .topbar-inner, .subbar-inner')));
  await c.shot(OUT + '/group-chat-empty-1280x800.png');

  // Send a real plain message in the everyone-answers thread -> 3 bots in order, one bubble each
  await c.evalJs(`(() => { const i=document.querySelector('#groupInput'); i.value='hello team, give a status'; i.dispatchEvent(new Event('input')); document.querySelector('#groupSendBtn').click(); return true; })()`);
  await sleep(120);
  rec('Composer is disabled while the group turn runs', await c.evalJs('document.querySelector("#groupInput").disabled === true && document.querySelector("#groupSendBtn").disabled === true'));
  for (let i = 0; i < 40; i++) {
    const busy = await c.evalJs('document.querySelector("#groupInput").disabled');
    if (!busy) break;
    await sleep(300);
  }
  const bubbleInfo = JSON.parse(await c.evalJs(`JSON.stringify([...document.querySelectorAll('#groupChatMessages .group-msg')].map(r => ({ who: r.classList.contains('user') ? 'YOU' : (r.querySelector('.group-bot-name')||{}).textContent||'', text: (r.querySelector('.bubble-text')||r.querySelector('.user-bubble')||{}).textContent||'' })))`));
  rec('User bubble shown', bubbleInfo.some((b) => b.who === 'YOU' && /hello team/.test(b.text)), JSON.stringify(bubbleInfo));
  const botBubbles = bubbleInfo.filter((b) => b.who !== 'YOU');
  rec('Three bots answer in order with own names and bubbles', botBubbles.length === 3 && botBubbles.map((b) => b.who).join(',') === 'Rook,Scout,Ledger' && botBubbles.every((b) => b.text.startsWith(b.who + ':')), JSON.stringify(botBubbles));
  rec('No loop or extra bot bubble', botBubbles.length <= 3);
  const ov1280 = (await c.evalJs(overlapsExpr('#groupChatHead, #groupChatView .chat-scroll, #groupChatView .composer-wrap'))).concat(await c.evalJs(overlapsExpr('#groupChatMessages .group-msg')));
  rec('Group chat 1280 no overlap after answers', ov1280.length === 0, JSON.stringify(ov1280));
  await c.shot(OUT + '/group-chat-answers-1280x800.png');

  // @Scout mention routes to Scout only
  await c.evalJs(`(() => { const i=document.querySelector('#groupInput'); i.value='@Scout only please check'; i.dispatchEvent(new Event('input')); document.querySelector('#groupSendBtn').click(); return true; })()`);
  for (let i = 0; i < 40; i++) { if (!(await c.evalJs('document.querySelector("#groupInput").disabled'))) break; await sleep(300); }
  const bubbleInfo2 = JSON.parse(await c.evalJs(`JSON.stringify([...document.querySelectorAll('#groupChatMessages .group-msg')].map(r => ({ who: r.classList.contains('user') ? 'YOU' : (r.querySelector('.group-bot-name')||{}).textContent||'', text: (r.querySelector('.bubble-text')||r.querySelector('.user-bubble')||{}).textContent||'' })))`));
  const afterFirst = bubbleInfo2.slice(bubbleInfo.length);
  rec('@Name routes only to Scout', afterFirst.filter((b) => b.who !== 'YOU').length === 1 && afterFirst.find((b) => b.who !== 'YOU').who === 'Scout', JSON.stringify(afterFirst));

  // Rules tab check-in card
  await clickTab('rules');
  await sleep(500);
  const rulesTxt = await c.evalJs('document.querySelector("#rulesBody").innerText');
  rec('Rules shows Lead check-in card with phone wording', /Lead check-in/.test(rulesTxt) && /Off by default\. When on, Rook \(the lead bot\) posts a check-in/.test(rulesTxt) && /Run check-in now/.test(rulesTxt), rulesTxt.replace(/\n/g, ' | ').slice(-500));
  const threadId = createdState.groups[0].id;
  await c.evalJs(`(() => { const cb=document.querySelector('#checkinEnabled'); if (!cb.checked) cb.click(); return true; })()`);
  await sleep(500);
  await c.evalJs(`(() => { const b=document.querySelector('#checkinThread-${threadId}'); if (b) b.click(); return true; })()`);
  await sleep(500);
  await c.evalJs(`(() => { const h=document.querySelector('#checkinHour'); h.value='09'; h.dispatchEvent(new Event('input')); const m=document.querySelector('#checkinMinute'); m.value='15'; m.dispatchEvent(new Event('input')); return true; })()`);
  await c.evalJs('document.querySelector("#checkinSaveBtn").click(); true');
  await sleep(900);
  const checkState = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.groupsGet()))()'));
  rec('Check-in saved enabled at 09:15 for group', checkState.checkin.enabled === true && checkState.checkin.hour === 9 && checkState.checkin.minute === 15 && checkState.checkin.threadId === threadId, JSON.stringify(checkState.checkin));
  const rulesTxt2 = await c.evalJs('document.querySelector("#rulesBody").innerText');
  rec('Check-in card shows scheduled next and selected group', /Scheduled next:/.test(rulesTxt2) && /group Release desk/.test(rulesTxt2), rulesTxt2.replace(/\n/g, ' | ').slice(-260));
  await c.shot(OUT + '/rules-checkin-1280x800.png');
  await c.evalJs('document.querySelector("#checkinRunBtn").click(); true');
  await sleep(1500);
  const runnerTxt = await c.evalJs('document.querySelector("#groupChatMessages").innerText');
  const runnerState = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.groupChat(' + threadId + ')))()'));
  const openerMsg = (runnerState.messages || []).find((m) => /^Rook check-in:/.test(m.text || ''));
  rec('Run check-in opens chat with exact phone opener and state line', !!openerMsg && /^Rook check-in: please share your status and one next step\.\n- Scout: job = Research and page checks\.; routines: no routines yet\n- Ledger: job = Money and numbers\.; routines: no routines yet$/.test(openerMsg.text), openerMsg ? openerMsg.text : runnerTxt.slice(0, 300));
  rec('Check-in chat shows lead bubble', /Rook/.test(runnerTxt) && /check-in: please share your status/.test(runnerTxt));
  await c.shot(OUT + '/group-chat-checkin-1280x800.png');

  // Back to groups list and delete/edit buttons present
  await c.evalJs('document.querySelector("#groupBackBtn").click(); true');
  await sleep(700);
  const listTxt = await c.evalJs('document.querySelector("#groupsBody").innerText');
  rec('Groups list shows group card with bots and routing', /Release desk/.test(listTxt) && /Rook, Scout, Ledger/.test(listTxt) && /Plain text: everyone answers/.test(listTxt) && /Open chat/.test(listTxt) && /Edit/.test(listTxt) && /Delete/.test(listTxt), listTxt.replace(/\n/g, ' | '));
  await c.shot(OUT + '/groups-list-1280x800.png');

  // 640 width checks
  await c.setBounds(640, 800);
  await sleep(500);
  let o640 = await overflow('#groupsView .p42-card, #groupsView .p42-actions button, #groupsView .p43-bot-row, .view-tabs, .topbar-inner, .subbar-inner');
  rec('Groups list 640x800 no overflow', o640.bad.length === 0 && o640.docSW <= 641, JSON.stringify(o640));
  await c.shot(OUT + '/groups-list-640x800.png');
  await c.evalJs(`document.querySelector('#openGroup-${threadId}').click(); true`);
  await sleep(1000);
  o640 = await overflow('#groupChatView .group-chat-bar, #groupChatView .composer-inner, .view-tabs, .topbar-inner, .subbar-inner');
  rec('Group chat 640x800 no overflow', o640.bad.length === 0 && o640.docSW <= 641, JSON.stringify(o640));
  const ov640 = (await c.evalJs(overlapsExpr('#groupChatHead, #groupChatView .chat-scroll, #groupChatView .composer-wrap'))).concat(await c.evalJs(overlapsExpr('#groupChatMessages .group-msg')));
  rec('Group chat 640x800 no overlap', ov640.length === 0, JSON.stringify(ov640));
  await c.shot(OUT + '/group-chat-640x800.png');

  // Abliterated: Groups off, dark red, no pink; check-in card hidden
  await c.evalJs('document.querySelector("#abliBtn").click(); true');
  await sleep(900);
  rec('Abliterated mode class', await c.evalJs('document.body.classList.contains("mode-abliterated")'));
  await clickTab('groups');
  const ablTxt = await c.evalJs('document.querySelector("#groupsBody").innerText');
  rec('Abliterated Groups shows off line', /Groups: off/.test(ablTxt) && /Abliterated mode has no groups/.test(ablTxt), ablTxt.replace(/\n/g, ' | '));
  const accent = await c.evalJs('getComputedStyle(document.body).getPropertyValue("--accent-top").trim()');
  rec('Abliterated accent is dark red', accent.toUpperCase() === '#C23038', accent);
  const groupsStateAbl = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.groupsGet()))()'));
  rec('Abliterated groupsGet is off', groupsStateAbl.off === true && groupsStateAbl.line === 'Groups: off', JSON.stringify(groupsStateAbl).slice(0, 200));
  await c.shot(OUT + '/groups-abliterated-640x800.png');
  await clickTab('rules');
  const rulesAbl = await c.evalJs('document.querySelector("#rulesBody").innerText');
  rec('Abliterated Rules shows off and no check-in card', /Rules: off/.test(rulesAbl) && !/Lead check-in/.test(rulesAbl), rulesAbl.replace(/\n/g, ' | ').slice(0, 200));
  await c.shot(OUT + '/rules-abliterated-640x800.png');

  // Back to Normal for any follow-up
  await c.evalJs('document.querySelector("#normalBtn").click(); true');
  await sleep(600);
  fs.writeFileSync(OUT + '/gui-results.json', JSON.stringify(results, null, 2));
  const fails = results.filter((r) => !r.pass);
  console.log('TOTAL ' + results.length + ' PASS ' + (results.length - fails.length) + ' FAIL ' + fails.length);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR', e); fs.writeFileSync(OUT + '/gui-results.json', JSON.stringify(results.concat([{ name: 'probe error', pass: false, detail: String(e) }]), null, 2)); process.exit(2); });
