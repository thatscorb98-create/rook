'use strict';
// Piece 47 Approval Inbox Electron proof driver. Connects to the real desktop window on port 9337.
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
async function targets() { return (await (await fetch('http://127.0.0.1:9337/json/list')).json()); }
async function mainTarget() {
  const list = await targets();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}
async function approvalTarget() {
  for (let i = 0; i < 40; i++) {
    const list = await targets();
    const page = list.find((t) => t.type === 'page' && t.url.includes('approval.html'));
    if (page) return connectTo(page.webSocketDebuggerUrl);
    await sleep(150);
  }
  return null;
}
(async () => {
  const c = await mainTarget();
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.evalJs('(() => { const b=document.querySelector("#whatsNewClose"); if (b && !document.querySelector("#whatsNewWrap").classList.contains("hidden")) b.click(); return true; })()');
  await sleep(400);
  await c.evalJs('window.resizeTo(1280, 800); true');
  await sleep(900);

  const wait = async (expr, timeout = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await c.evalJs(expr)) return true;
      await sleep(150);
    }
    return false;
  };
  async function clickTab(name) {
    await c.evalJs(`document.querySelector('.tab-btn[data-view="${name}"]').click(); true`);
    await sleep(700);
  }
  async function startAsk(details, ctx, noModal = true) {
    await c.evalJs(`window.rook.proofAsk(${JSON.stringify({ details, ctx, noModal })}).then(() => true)`);
    await sleep(500);
  }
  async function openInbox() {
    await clickTab('hub-approvals');
    const ok = await wait('!!document.querySelector("#hubBody .hub-row[data-row=approval-inbox]")');
    if (!ok) throw new Error('approval inbox hub row missing');
    await c.evalJs('document.querySelector("#hubBody .hub-row[data-row=approval-inbox]").click(); true');
    await wait('!document.querySelector("#approvalsView").classList.contains("hidden") && !!document.querySelector("#approvalsBody h2")');
    await sleep(500);
  }
  async function proofState() {
    return JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.proofResult()))()'));
  }
  async function inboxState() {
    return JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.inboxGet()))()'));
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

  // Hub row badge on the Approvals hub.
  const details1 = { action: 'mail_send', title: 'Send email to ada@example.com', asked: 'Send email to ada@example.com', detail: 'To: ada@example.com\nSubject: Dues\nPlease pay 50' };
  const details2 = { action: 'stripe_payment_link', title: 'Pay $20 for supplies', asked: 'Pay $20 for supplies', detail: 'Amount: $20\nStripe payment link' };
  await startAsk(details1, { botId: 2, botName: 'Scout', chat: 'Scout chat' }, true);
  await startAsk(details2, { botId: 1, botName: 'Rook', chat: 'Chat' }, true);
  await clickTab('hub-approvals');
  await wait('!!document.querySelector("#hubBody .hub-row[data-row=approval-inbox]")');
  const hubRow = await c.evalJs('document.querySelector("#hubBody .hub-row[data-row=approval-inbox]").innerText');
  rec('Approvals hub row shows the waiting count badge', hubRow.includes('Approval Inbox') && hubRow.includes('2 waiting'), hubRow.replace(/\s+/g, ' ').slice(0, 120));
  await c.shot('hub-approvals-badge-1280x800.png');
  const topBtn = await c.evalJs('(() => { const b=document.querySelector("#approvalsBtn"); return { text:b.textContent, hidden:b.classList.contains("hidden") }; })()');
  rec('Chat top bar shows Approvals when something is waiting', !topBtn.hidden && topBtn.text === 'Approvals · 2 waiting', JSON.stringify(topBtn));
  const tabBtn = await c.evalJs('document.querySelector(\'.tab-btn[data-view="hub-approvals"]\').textContent');
  rec('Approvals tab shows the same count', tabBtn === 'Approvals · 2 waiting', tabBtn);

  await openInbox();
  const view = await c.evalJs(`(() => {
    const items = [...document.querySelectorAll('#approvalsBody .approval-item')];
    return {
      heading: document.querySelector('#approvalsBody h2')?.textContent,
      waitingTitle: document.querySelector('#approvalsBody .section-title')?.textContent,
      count: items.length,
      first: items[0] ? items[0].innerText.replace(/\\s+/g, ' ').slice(0, 300) : '',
      firstButtons: items[0] ? [...items[0].querySelectorAll('.approval-actions button')].map(b => b.textContent) : [],
      metas: items.map(i => i.querySelector('.approval-meta')?.textContent || ''),
      historyEmpty: [...document.querySelectorAll('#approvalsBody .card')].some(c => c.textContent === 'No decisions yet.'),
    };
  })()`);
  rec('Inbox lists every bot waiting item with bot, chat, asked time and plain risk', view.count === 2 && view.metas.some(m => m.includes('Bot: Scout') && m.includes('Chat: Scout chat') && m.includes('Asked:') && m.includes('Medium risk')) && view.metas.some(m => m.includes('Bot: Rook') && m.includes('Chat: Chat') && m.includes('High risk')), JSON.stringify(view.metas));
  rec('Inbox buttons are in the same order as phone', JSON.stringify(view.firstButtons) === JSON.stringify(['Approve', 'Deny', 'Snooze 15 min', 'Snooze 1 hour', 'Snooze Tomorrow', 'Dismiss']), JSON.stringify(view.firstButtons));
  rec('Inbox heading shows waiting count', view.waitingTitle === 'Waiting on you · 2 waiting', view.waitingTitle);
  await c.shot('inbox-waiting-1280x800.png');
  const ov1 = await overflow('#approvalsBody, #approvalsBody *');
  rec('1280x800 inbox has no horizontal overflow', ov1.bad.length === 0 && ov1.docSW <= ov1.w + 1, JSON.stringify(ov1));

  // Approve from the inbox runs the real ask effect.
  await c.evalJs('(() => { const item=document.querySelector("#approvalsBody .approval-item"); [...item.querySelectorAll("button")].find(b => b.textContent === "Approve").click(); return true; })()');
  await wait('(async()=>{ const s=await window.rook.inboxGet(); return s.waitingCount === 1; })()');
  await sleep(600);
  let ps = await proofState();
  rec('Approve from the inbox runs the real action', ps.ran === 1 && ps.last === true, JSON.stringify(ps));
  let st = await inboxState();
  rec('Approved item leaves waiting and appears in history', st.waitingCount === 1 && st.history.some(h => h.action === 'approved' && h.botName === 'Scout'), JSON.stringify(st.history.map(h => h.line)));
  await c.shot('inbox-after-approve-1280x800.png');

  // Deny from the inbox stops the real ask effect.
  await c.evalJs('(() => { const item=document.querySelector("#approvalsBody .approval-item"); [...item.querySelectorAll("button")].find(b => b.textContent === "Deny").click(); return true; })()');
  await wait('(async()=>{ const s=await window.rook.inboxGet(); return s.waitingCount === 0; })()');
  await sleep(600);
  ps = await proofState();
  rec('Deny from the inbox stops the action', ps.ran === 2 && ps.last === false, JSON.stringify(ps));
  st = await inboxState();
  rec('Denied item leaves waiting and appears in history', st.waitingCount === 0 && st.history.some(h => h.action === 'denied' && h.botName === 'Rook'), JSON.stringify(st.history.map(h => h.line)));
  const emptyText = await c.evalJs('[...document.querySelectorAll("#approvalsBody .card")].map(x => x.textContent.trim()).find(t => t === "Nothing is waiting on you.") || ""');
  rec('Empty state uses the exact plain line', emptyText === 'Nothing is waiting on you.', emptyText);
  await c.shot('inbox-empty-history-1280x800.png');

  // Snooze leaves waiting, shows history, and returns after expiry.
  const details3 = { action: 'gmail_send', title: 'Send email to lee@example.com', asked: 'Send email to lee@example.com', detail: 'Subject: Follow up' };
  await startAsk(details3, { botId: 2, botName: 'Scout', chat: 'Scout chat' }, true);
  await sleep(300);
  await openInbox();
  await c.evalJs('(() => { const item=document.querySelector("#approvalsBody .approval-item"); [...item.querySelectorAll("button")].find(b => b.textContent === "Snooze 15 min").click(); return true; })()');
  await wait('(async()=>{ const s=await window.rook.inboxGet(); return s.waitingCount === 0; })()');
  st = await inboxState();
  rec('Snooze removes the item from waiting and keeps Snoozed in history', st.waitingCount === 0 && st.history.some(h => h.action === 'snoozed' && h.line.includes('Snoozed until')), JSON.stringify(st.history[0]));
  await c.shot('inbox-snoozed-1280x800.png');
  await c.evalJs('(async()=>{ await window.rook.proofExpireSnooze(); return true; })()');
  await sleep(400);
  await clickTab('chat');
  await openInbox();
  st = await inboxState();
  rec('Snoozed item comes back to waiting when it expires', st.waitingCount === 1 && st.waiting[0].what === 'Send email to lee@example.com', JSON.stringify(st.waiting.map(w => w.what)));
  await c.shot('inbox-snooze-returned-1280x800.png');

  // Dismiss cancels the live ask and stays in history.
  await c.evalJs('(() => { const item=document.querySelector("#approvalsBody .approval-item"); [...item.querySelectorAll("button")].find(b => b.textContent === "Dismiss").click(); return true; })()');
  await wait('(async()=>{ const s=await window.rook.inboxGet(); return s.waitingCount === 0; })()');
  await sleep(500);
  ps = await proofState();
  st = await inboxState();
  rec('Dismiss cancels the action and stays in history', ps.ran === 3 && ps.last === false && st.waitingCount === 0 && st.history.some(h => h.action === 'dismissed'), JSON.stringify(ps) + ' ' + JSON.stringify(st.history[0]));
  await c.shot('inbox-dismissed-history-1280x800.png');

  // 640x800 narrow check with one waiting item.
  const details4 = { action: 'mail_send', title: 'Send email to ada@example.com', asked: 'Send email to ada@example.com', detail: 'To: ada@example.com\nSubject: Dues\nPlease pay 50' };
  await startAsk(details4, { botId: 2, botName: 'Scout', chat: 'Scout chat' }, true);
  await sleep(300);
  await c.evalJs('window.resizeTo(640, 800); true');
  await sleep(800);
  await openInbox();
  await c.shot('inbox-narrow-640x800.png');
  const ov2 = await overflow('#approvalsBody, #approvalsBody *');
  rec('640x800 inbox has no horizontal overflow', ov2.bad.length === 0 && ov2.docSW <= ov2.w + 1, JSON.stringify(ov2));
  await c.evalJs('(() => { const item=document.querySelector("#approvalsBody .approval-item"); [...item.querySelectorAll("button")].find(b => b.textContent === "Deny").click(); return true; })()');
  await wait('(async()=>{ const s=await window.rook.inboxGet(); return s.waitingCount === 0; })()');
  await sleep(300);
  await c.evalJs('window.resizeTo(1280, 800); true');
  await sleep(700);

  // Chat approval modal shows the waiting count badge.
  const details5 = { action: 'run_command', title: 'Open app', asked: 'Open Calculator', detail: 'calc.exe' };
  await startAsk(details5, { botId: 1, botName: 'Rook', chat: 'Chat' }, false);
  const modal = await approvalTarget();
  rec('Approval card window opens for a live ask', !!modal);
  if (modal) {
    await modal.send('Page.enable'); await modal.send('Runtime.enable');
    await sleep(400);
    const card = await modal.evalJs(`(() => ({ heading: document.querySelector('h1')?.textContent.replace(/\\s+/g, ' ').trim(), badge: document.querySelector('#waitingBadge')?.textContent, hidden: document.querySelector('#waitingBadge')?.classList.contains('hidden'), approve: document.querySelector('#approveBtn')?.textContent, deny: document.querySelector('#denyBtn')?.textContent }))()`);
    rec('Chat approval card carries the waiting count badge', card.badge === '1 waiting' && !card.hidden && card.approve === 'Approve' && card.deny === 'Deny', JSON.stringify(card));
    await modal.shot('approval-card-badge-640x540.png');
    await modal.evalJs('setTimeout(() => document.querySelector("#denyBtn").click(), 80); true');
    await sleep(900);
  }
  st = await inboxState();
  rec('Deny on the card records history too', st.waitingCount === 0 && st.history.some(h => h.action === 'denied' && h.what === 'Open Calculator'), JSON.stringify(st.history[0]));

  // Abliterated: approvals list is off and the top bar badge is hidden.
  await c.evalJs('document.querySelector("#abliBtn").click(); true');
  await sleep(900);
  await clickTab('hub-approvals');
  await openInbox();
  await wait('document.querySelector("#approvalsBody .card h3") && document.querySelector("#approvalsBody .card h3").textContent === "Approvals: off"');
  const abl = await c.evalJs(`(() => ({ title: document.querySelector('#approvalsBody h2')?.textContent, card: [...document.querySelectorAll('#approvalsBody .card')].map(x => x.innerText.replace(/\\s+/g, ' ').trim()).join(' | '), topHidden: document.querySelector('#approvalsBtn').classList.contains('hidden'), tab: document.querySelector('.tab-btn[data-view="hub-approvals"]').textContent }))()`);
  rec('Abliterated inbox shows Approvals: off', abl.title === 'Approvals' && abl.card.includes('Approvals: off') && abl.topHidden && abl.tab === 'Approvals', JSON.stringify(abl));
  await c.shot('inbox-abliterated-1280x800.png');
  await c.evalJs('document.querySelector("#normalBtn").click(); true');
  await sleep(900);

  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ results, checkedAt: new Date().toISOString() }, null, 2));
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} GUI checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
