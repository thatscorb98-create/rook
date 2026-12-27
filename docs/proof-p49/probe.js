'use strict';
// Piece 49 Electron proof driver. Connects to the real desktop window on port 9337.
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function rec(name, pass, detail) {
  results.push({ name, pass: !!pass, detail: detail || '' });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
}
async function connectTo(url) {
  const ws = new WebSocket(url);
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
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 700));
    return r.result ? r.result.value : undefined;
  };
  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
    return file;
  };
  return { send, evalJs, shot, ws };
}
async function mainTarget() {
  const list = await (await fetch('http://127.0.0.1:9337/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}
(async () => {
  const c = await mainTarget();
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.evalJs('(() => { const b=document.querySelector("#whatsNewClose"); if (b && document.querySelector("#whatsNewWrap") && !document.querySelector("#whatsNewWrap").classList.contains("hidden")) b.click(); return true; })()');
  await sleep(400);
  const wait = async (expr, timeout = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await c.evalJs(expr)) return true;
      await sleep(150);
    }
    return false;
  };
  async function viewport(w, h) {
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
  }
  async function clickTab(name) {
    await c.evalJs(`(() => { const b=document.querySelector('.tab-btn[data-view="${name}"]'); if (b) b.click(); return !!b; })()`);
    await sleep(700);
  }
  async function openInbox() {
    await clickTab('hub-approvals');
    await wait('!!document.querySelector("#hubBody .hub-row[data-row=approval-inbox]")');
    await c.evalJs('document.querySelector("#hubBody .hub-row[data-row=approval-inbox]").click(); true');
    await wait('!document.querySelector("#approvalsView").classList.contains("hidden") && !!document.querySelector("#approvalsBody h2")');
    await sleep(500);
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
      return { w: innerWidth, h: innerHeight, docSW: document.documentElement.scrollWidth, bodySW: document.body.scrollWidth, bad: bad.slice(0, 10) };
    })()`);
  }
  async function shotPair(base, sel, scrollSel) {
    for (const [w, h] of [[1280, 800], [640, 800]]) {
      await viewport(w, h);
      if (scrollSel) { await c.evalJs(`(() => { const n=document.querySelector(${JSON.stringify(scrollSel)}); if (n) n.scrollIntoView({ block: 'start' }); return true; })()`); await sleep(300); }
      const ov = await overflow(sel);
      rec(`${base} ${w}x${h} has no horizontal overflow`, ov.bad.length === 0 && ov.docSW <= ov.w + 1, JSON.stringify(ov));
      const inner = await c.evalJs('JSON.stringify({w:innerWidth,h:innerHeight})');
      rec(`${base} viewport is ${w}x${h}`, inner === JSON.stringify({ w, h }), inner);
      await c.shot(`${base}-${w}x${h}.png`);
    }
    await viewport(1280, 800);
  }
  await viewport(1280, 800);

  // 1. Approval Inbox clean.
  await openInbox();
  const cleanState = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.inboxGet()))()'));
  rec('clean inbox has no waiting items and no history', cleanState.waitingCount === 0 && cleanState.history.length === 0, JSON.stringify({ waiting: cleanState.waitingCount, history: cleanState.history.length }));
  await shotPair('inbox-clean', '#approvalsBody, #approvalsBody *');

  // 2. Approval Inbox with items and both source labels in history.
  const details1 = { action: 'mail_send', title: 'Send email to ada@example.com', asked: 'Send email to ada@example.com', detail: 'To: ada@example.com\nSubject: Dues\nPlease pay 50' };
  const details2 = { action: 'stripe_payment_link', title: 'Pay $20 for supplies', asked: 'Pay $20 for supplies', detail: 'Amount: $20\nStripe payment link' };
  const low = { action: 'Create folder Notes', title: 'Google Drive', asked: 'Create folder Notes', detail: 'Folder name: Notes' };
  const email = { action: 'gmail_send', title: 'Gmail', asked: 'Send email to ada@example.com', detail: 'Subject: Dues\nHello Ada' };
  await c.evalJs(`window.rook.proofAsk(${JSON.stringify({ details: details1, ctx: { botId: 2, botName: 'Scout', chat: 'Scout chat' }, noModal: true })}).then(() => true)`);
  await c.evalJs(`window.rook.proofAsk(${JSON.stringify({ details: details2, ctx: { botId: 1, botName: 'Rook', chat: 'Chat' }, noModal: true })}).then(() => true)`);
  await c.evalJs(`window.rook.proofSeedAuto(${JSON.stringify({ details: low, ctx: { botId: 2, botName: 'Scout', chat: 'Scout chat' }, approved: true, source: 'Auto Review (this bot)' })}).then(() => true)`);
  await c.evalJs(`window.rook.proofSeedAuto(${JSON.stringify({ details: email, ctx: { botId: 2, botName: 'Scout', chat: 'Scout chat' }, approved: true, source: 'Auto Review (global)' })}).then(() => true)`);
  await sleep(500);
  await openInbox();
  const withState = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.inboxGet()))()'));
  const lines = withState.history.map((h) => h.line);
  rec('inbox has 2 waiting items and 2 auto history rows', withState.waitingCount === 2 && withState.history.length === 2, JSON.stringify({ waiting: withState.waitingCount, history: withState.history.length }));
  rec('inbox history shows both source labels', lines.some((l) => l.includes('Auto Review (this bot)')) && lines.some((l) => l.includes('Auto Review (global)')), JSON.stringify(lines));
  await shotPair('inbox-with-items', '#approvalsBody, #approvalsBody *');

  // 3. New bot template chips.
  await clickTab('hub-bots');
  await wait('!!document.querySelector("#hubBody .hub-new-bot") || !!document.querySelector(".hub-bot-card")');
  const newBtnText = await c.evalJs('(() => { const b=document.querySelector("#hubBody .hub-new-bot"); if (b && b.textContent === "New bot") b.click(); return b ? b.textContent : ""; })()');
  await wait('!!document.querySelector("#template_researcher")');
  const chips = await c.evalJs('[...document.querySelectorAll("#hubBody .bot-color-chip")].slice(0, 7).map(x => x.textContent)');
  rec('new bot form shows six template chips', chips.length >= 6 && chips.includes('Researcher') && chips.includes('Writer'), JSON.stringify(chips));
  await shotPair('bot-template-chips', '#hubBody, #hubBody *', '#hubBody');

  // Create a Scout bot with this bot Auto Review on and paused.
  const created = JSON.parse(await c.evalJs(`(async()=>JSON.stringify(await window.rook.botCreate({ name:'Scout', job:'Runs errands and plans the week', color:'green', autoReview:'reviewer', instructions:'Handle everyday errands. Check exact details first. Nothing is sent or paid without approval.' })))()`));
  rec('created Scout with autoReview reviewer', created.ok && created.bot && created.bot.autoReview === 'reviewer', JSON.stringify(created.bot || created));
  const pausedRes = JSON.parse(await c.evalJs(`(async()=>JSON.stringify(await window.rook.botSetPaused(${Number(created.bot && created.bot.id)}, true)))()`));
  rec('paused Scout', pausedRes.ok && pausedRes.bot && pausedRes.bot.paused === true, JSON.stringify(pausedRes));
  await clickTab('hub-bots');
  await wait('!!document.querySelector(".hub-bot-card")');
  await c.evalJs(`(() => { const b=document.querySelector('[data-bot-settings="${created.bot.id}"]'); if (b) b.click(); return !!b; })()`);
  await wait('!!document.querySelector("#botSetAutoReview")');
  await sleep(500);
  const reviewChecked = await c.evalJs('(() => ({ title: document.querySelector("#botSetAutoReview h3")?.textContent || "", off: document.querySelector("#botSetAutoReview_off")?.checked, on: document.querySelector("#botSetAutoReview_reviewer")?.checked, text: document.querySelector("#botSetAutoReview")?.innerText || "" }))()');
  rec('Auto Review card has exact title, both options, reviewer selected and source help', reviewChecked.title === 'Auto Review' && reviewChecked.off === false && reviewChecked.on === true && reviewChecked.text.includes('Off') && reviewChecked.text.includes('Reviewer for this bot') && reviewChecked.text.includes('Auto Review (global)') && reviewChecked.text.includes('Auto Review (this bot)'), JSON.stringify({ title: reviewChecked.title, off: reviewChecked.off, on: reviewChecked.on }));
  await shotPair('auto-review-section', '#botSetAutoReview, #botSetAutoReview *', '#botSetAutoReview');

  // 4. Bot actions card.
  await c.evalJs('(() => { const n=document.querySelector("#botSetActions"); if (n) n.scrollIntoView({ block: "start" }); return !!n; })()');
  await sleep(300);
  const actionsText = await c.evalJs('document.querySelector("#botSetActions")?.innerText || ""');
  rec('Bot actions card shows pause, duplicate, export, import and paused state', actionsText.includes('Bot actions') && actionsText.includes('This bot is paused.') && actionsText.includes('Resume') && actionsText.includes('Duplicate bot') && actionsText.includes('Export bot') && actionsText.includes('Import bot'), actionsText.replace(/\s+/g, ' ').slice(0, 180));
  await shotPair('bot-actions-card', '#botSetActions, #botSetActions *', '#botSetActions');

  // 5. Paused bot chat.
  await clickTab('hub-bots');
  await wait('!!document.querySelector(".hub-bot-card")');
  await c.evalJs(`(() => { const card=document.querySelector('.hub-bot-card[data-bot-id="${created.bot.id}"]'); const b=card ? [...card.querySelectorAll('button')].find(x => x.textContent === 'Open chat') : null; if (b) b.click(); return !!b; })()`);
  await wait('!!document.querySelector("#botChatPaused")');
  await sleep(500);
  const pausedText = await c.evalJs('(() => ({ card: document.querySelector("#botChatPaused")?.innerText || "", head: document.querySelector("#botChatHead")?.innerText || "" }))()');
  rec('paused bot chat shows Scout and the paused card', pausedText.card.includes('This bot is paused.') && pausedText.head.includes('Scout'), JSON.stringify(pausedText));
  await shotPair('paused-bot-chat', '#botChatView, #botChatView *');

  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ results, generatedAt: new Date().toISOString() }, null, 2));
  console.log('WROTE results', results.length, 'failed', results.filter((r) => !r.pass).length);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
