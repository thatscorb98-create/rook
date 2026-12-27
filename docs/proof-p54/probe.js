'use strict';
// Piece 54 Electron proof driver. Connects to the real desktop window on port 9337.
// Uses a temporary proof-only workspace in /tmp; no sample data ships in the app.
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const ROOT = '/workspace/chats/c9c3a065e5805c71f09a5b12/repo46';
const WORKSPACE = '/tmp/p54_config/Rook/lrw/workspace.json';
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
  return { send, evalJs, shot };
}
async function mainTarget() {
  const list = await (await fetch('http://127.0.0.1:9337/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}

const DRAFT_A = 'Hi Alpha, I saw your site. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';
const DRAFT_B = 'Hello Beta, your site could look sharper. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';
const DRAFT_C = 'Hi Steady Sam, here is one simple way to improve your site. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';

function seedWorkspace() {
  const Lrw = require(ROOT + '/desktop/src/lib/lrw');
  const now = Date.now();
  const base = now - 60 * 1000;
  const ws = Lrw.defaultWorkspace(now);
  ws.updatedAt = now + 5000;
  const seen = new Set();
  function lead(name) {
    if (seen.has(name)) return;
    seen.add(name);
    ws.leads.push({
      id: 'lead-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name,
      address: '100 Main St, Cleveland, OH', phone: '216-555-0100',
      url: 'https://' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.example',
      gap: 'No clear call button on the site.', niche: '', service: 'Website', source: 'Tavily', contactForm: '',
      foundAt: now - 3 * 24 * 60 * 60 * 1000, lastSendAt: 0, nextFollowUpAt: 0, followUpCount: 0,
      followUpState: '', followUpStopReason: '', sorter: '', needsPerson: false, lastReplyAt: 0,
    });
  }
  function draft(id, leadName, subject, text, extra = {}) {
    lead(leadName);
    const rootLead = { 'draft-a': 'Alpha', 'draft-b': 'Beta', 'draft-c': 'Steady Sam' }[extra.fromWording || ''];
    const finalText = rootLead ? text.replace(new RegExp(rootLead, 'gi'), leadName) : text;
    ws.drafts.push({
      id, lead: leadName, to: leadName.toLowerCase().replace(/[^a-z0-9]+/g, '') + '@example.com',
      from: 'rook@example.com', subject, text: finalText, status: 'sent', createdAt: base,
      providerDraft: '', contactRoute: '', contactType: '', lastError: '',
      kept: false, keptAt: 0, dropped: false, droppedAt: 0, fromWording: '', ...extra,
    });
  }
  function ev(sec, kind, name, extra = {}) {
    Lrw.addEvent(ws, { name, kind, outcome: 'ok', amountCents: null, bot: 'Rook', ...extra }, base + sec * 1000);
  }
  // Wording A: 5 sends, 2 interested replies, 1 deal, $349.00 paid -> Best so far.
  draft('draft-a', 'Alpha', 'Your site for Alpha', DRAFT_A);
  for (let i = 2; i <= 5; i += 1) draft('draft-a' + i, 'Gamma' + i, 'Your site for Gamma' + i, DRAFT_A, { fromWording: 'draft-a' });
  // Wording B: 5 sends, 0 replies, no money -> Weak — replace it.
  draft('draft-b', 'Beta', 'Your site for Beta', DRAFT_B);
  for (let i = 2; i <= 5; i += 1) draft('draft-b' + i, 'Beta' + i, 'Your site for Beta' + i, DRAFT_B, { fromWording: 'draft-b' });
  // Wording C: 5 sends, 1 interested reply, no money -> Steady.
  draft('draft-c', 'Steady Sam', 'Your site for Steady Sam', DRAFT_C);
  for (let i = 2; i <= 5; i += 1) draft('draft-c' + i, 'Steady Sam ' + i, 'Your site for Steady Sam ' + i, DRAFT_C, { fromWording: 'draft-c' });
  // Gamma's own first wording and its step 1 follow-up (deal + $100.00).
  draft('draft-gamma', 'Gamma', 'Your site for Gamma', DRAFT_A);
  ws.drafts.push({
    id: 'followup-alpha-1', lead: 'Alpha', to: 'alpha@example.com', from: 'rook@example.com', subject: 'Quick follow-up for Alpha',
    text: 'Hi Alpha, just checking back on the one-page site.', status: 'sent', createdAt: base, followUp: true, followUpIndex: 1,
    kept: false, keptAt: 0, dropped: false, droppedAt: 0, fromWording: '',
  });
  ws.drafts.push({
    id: 'followup-alpha-2', lead: 'Alpha', to: 'alpha@example.com', from: 'rook@example.com', subject: 'Last note for Alpha',
    text: 'Hi Alpha, last note from me.', status: 'sent', createdAt: base, followUp: true, followUpIndex: 2,
    kept: false, keptAt: 0, dropped: false, droppedAt: 0, fromWording: '',
  });
  ws.drafts.push({
    id: 'followup-gamma-1', lead: 'Gamma', to: 'gamma@example.com', from: 'rook@example.com', subject: 'Quick follow-up for Gamma',
    text: 'Hi Gamma, just checking back on the one-page site.', status: 'sent', createdAt: base, followUp: true, followUpIndex: 1,
    kept: false, keptAt: 0, dropped: false, droppedAt: 0, fromWording: '',
  });
  ws.drafts.push({
    id: 'invoice-followup-alpha', lead: 'Alpha', to: 'alpha@example.com', from: 'rook@example.com', subject: 'Invoice reminder for Alpha',
    text: 'Hi Alpha, a friendly reminder about the invoice.', status: 'sent', createdAt: base, invoiceFollowUp: true, dealId: 'deal-alpha',
    kept: false, keptAt: 0, dropped: false, droppedAt: 0, fromWording: '',
  });
  lead('Alpha');
  // A events.
  ev(1, 'email_sent', 'Alpha', { ref: 'draft:draft-a:send' });
  ev(2, 'reply_received', 'Alpha', { sorter: 'interested' });
  ev(3, 'follow_up_sent', 'Alpha', { ref: 'draft:followup-alpha-1:send' });
  ev(4, 'deal_won', 'Alpha', { amountCents: 34900 });
  ev(5, 'invoice_paid', 'Alpha', { amountCents: 34900 });
  ev(6, 'follow_up_sent', 'Alpha', { ref: 'draft:followup-alpha-2:send' });
  ev(7, 'reply_received', 'Alpha', { sorter: 'no' });
  ev(8, 'follow_up_sent', 'Alpha', { ref: 'draft:invoice-followup-alpha:send' });
  ev(10, 'email_sent', 'Gamma2', { ref: 'draft:draft-a2:send' });
  ev(11, 'email_sent', 'Gamma3', { ref: 'draft:draft-a3:send' });
  ev(12, 'email_sent', 'Gamma4', { ref: 'draft:draft-a4:send' });
  ev(13, 'message_sent', 'Gamma5', { ref: 'draft:draft-a5:send' });
  ev(20, 'reply_received', 'Gamma2', { sorter: 'interested' });
  ev(21, 'deal_won', 'Gamma2', { amountCents: 34900 });
  ev(22, 'invoice_paid', 'Gamma2', { amountCents: 34900 });
  // B events.
  for (let i = 0; i < 5; i += 1) {
    const id = i === 0 ? 'draft-b' : 'draft-b' + (i + 1);
    const name = i === 0 ? 'Beta' : 'Beta' + (i + 1);
    ev(30 + i, i === 4 ? 'message_sent' : 'email_sent', name, { ref: 'draft:' + id + ':send' });
  }
  // Gamma own first send and step 1 follow-up.
  ev(40, 'email_sent', 'Gamma', { ref: 'draft:draft-gamma:send' });
  ev(41, 'follow_up_sent', 'Gamma', { ref: 'draft:followup-gamma-1:send' });
  ev(42, 'deal_won', 'Gamma', { amountCents: 10000 });
  ev(43, 'invoice_paid', 'Gamma', { amountCents: 10000 });
  // C events: 5 first sends, one interested reply, no deal.
  ev(50, 'email_sent', 'Steady Sam', { ref: 'draft:draft-c:send' });
  for (let i = 2; i <= 5; i += 1) ev(50 + i, 'email_sent', 'Steady Sam ' + i, { ref: 'draft:draft-c' + i + ':send' });
  ev(56, 'reply_received', 'Steady Sam', { sorter: 'interested' });
  fs.mkdirSync(path.dirname(WORKSPACE), { recursive: true });
  fs.writeFileSync(WORKSPACE, JSON.stringify(ws, null, 2) + '\n', 'utf8');
  return ws;
}
function readWorkspace() { return JSON.parse(fs.readFileSync(WORKSPACE, 'utf8')); }

(async () => {
  seedWorkspace();
  fs.writeFileSync('/tmp/p54_config/Rook/whats-new.json', JSON.stringify({ seen: '0.30.0' }), 'utf8');
  const c = await mainTarget();
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Page.reload');
  await sleep(2200);
  await c.evalJs('(() => { const b=document.querySelector("#whatsNewClose"); if (b && document.querySelector("#whatsNewWrap") && !document.querySelector("#whatsNewWrap").classList.contains("hidden")) b.click(); return true; })()');
  await sleep(400);
  const wait = async (expr, timeout = 12000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await c.evalJs(expr)) return true;
      await sleep(150);
    }
    return false;
  };
  async function viewport(w, h) {
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
  }
  async function openWorkshop() {
    await c.evalJs('(() => { const b=document.querySelector(\'.tab-btn[data-view="hub-computer"]\'); if (b) b.click(); return !!b; })()');
    await wait('!!document.querySelector("#hubBody .hub-row[data-row=workshop]")');
    await c.evalJs('document.querySelector("#hubBody .hub-row[data-row=workshop]").click(); true');
    await wait('!document.querySelector("#workshopView").classList.contains("hidden") && document.querySelectorAll("#workshopBody .lrw-perf").length === 20 && !!document.querySelector("#workshopBody .lrw-step-comparison")');
    await sleep(500);
  }
  async function scrollToTitle(title) {
    await c.evalJs(`(() => { const t=[...document.querySelectorAll("#workshopBody .page-section-title")].find(x=>x.textContent===${JSON.stringify(title)}); if(t){t.scrollIntoView({block:"start"}); window.scrollBy(0,-20);} return !!t; })()`);
    await sleep(500);
  }
  async function scrollToDraft(subject) {
    await c.evalJs(`(() => { const card=[...document.querySelectorAll("#workshopBody .card")].find(x=>x.querySelector("h3") && x.querySelector("h3").textContent===${JSON.stringify(subject)}); if(card){card.scrollIntoView({block:"start"}); window.scrollBy(0,-20);} return !!card; })()`);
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
      return bad;
    })()`);
  }

  await openWorkshop();
  const cmpText = await c.evalJs('document.querySelector("#workshopBody .lrw-step-comparison").textContent');
  rec('comparison names the reply step and money step', /Which step brings replies: First send \(3 replies\)/.test(cmpText) && /Which step brings money: Step 1 \(\$449\.00\)/.test(cmpText), cmpText.slice(0, 230));
  rec('comparison shows First send, Step 1, Step 2 and Invoice reminder', /First sendSent: 16 · Replies: 3 · Interested replies: 3 · Deals won: 1 · Dollars paid: \$349\.00/.test(cmpText) && /Step 1Sent: 2 · Replies: 0 · Interested replies: 0 · Deals won: 2 · Dollars paid: \$449\.00/.test(cmpText) && /Step 2Sent: 1 · Replies: 1 · Interested replies: 0 · Deals won: 0 · Dollars paid: \$0\.00/.test(cmpText) && /Invoice reminderSent: 1 · Replies: 0/.test(cmpText), '');
  rec('comparison states thresholds, rates and totals', /fewer than 5 sends is Not enough sends yet/.test(cmpText) && /Best so far = reply rate 20% or more and dollars per send \$10\.00 or more/.test(cmpText) && /Weak — replace it = reply rate under 10% and no dollars paid/.test(cmpText) && /Reply rate = replies ÷ sends\. Close rate = deals won ÷ replies\. Dollars per send = dollars paid ÷ sends\./.test(cmpText) && /All wording total: Sent: 20 · Replies: 4 · Interested replies: 3 · Deals won: 3 · Dollars paid: \$798\.00/.test(cmpText), '');

  const cards = await c.evalJs(`(() => {
    const out = {};
    for (const card of document.querySelectorAll('#workshopBody .card')) {
      const h = card.querySelector('h3'); const p = card.querySelector('.lrw-perf');
      if (h && p) out[h.textContent] = p.textContent;
    }
    return out;
  })()`);
  rec('draft card labels: Best, Weak, Steady, Not enough', /Label: Best so far/.test(cards['Your site for Alpha'] || '') && /Label: Weak — replace it/.test(cards['Your site for Beta'] || '') && /Label: Steady/.test(cards['Your site for Steady Sam'] || '') && /Label: Not enough sends yet/.test(cards['Quick follow-up for Alpha'] || ''), JSON.stringify({ a: (cards['Your site for Alpha'] || '').slice(0, 90), b: (cards['Your site for Beta'] || '').slice(0, 90), c: (cards['Your site for Steady Sam'] || '').slice(0, 90) }));
  rec('Best card shows exact numbers, draft count and buttons', /Sent: 5 · Replies: 2 · Interested replies: 2 · Deals won: 1 · Dollars paid: \$349\.00/.test(cards['Your site for Alpha'] || '') && /Reply rate: 40% · Close rate: 50% · Dollars per send: \$69\.80/.test(cards['Your site for Alpha'] || '') && /Drafts using this wording: 5/.test(cards['Your site for Alpha'] || ''), cards['Your site for Alpha'] || '');
  const btnLabels = await c.evalJs('(() => { const card=[...document.querySelectorAll("#workshopBody .card")].find(x=>x.querySelector("h3") && x.querySelector("h3").textContent==="Your site for Alpha"); return [...card.querySelectorAll(".lrw-perf-actions button")].map(b=>b.textContent); })()');
  rec('each card has Keep this wording then Drop this wording', JSON.stringify(btnLabels) === JSON.stringify(['Keep this wording', 'Drop this wording']), JSON.stringify(btnLabels));
  const cardCount = await c.evalJs('document.querySelectorAll("#workshopBody .lrw-perf").length');
  rec('every draft has a performance card', cardCount === 20, String(cardCount));

  // Live keep and drop: changes flags for the wording, keeps history and numbers.
  const beforeWs = readWorkspace();
  const beforeCounts = { drafts: beforeWs.drafts.length, events: beforeWs.events.length };
  const keep = await c.evalJs('window.rook.lrwWordingKeep("draft-a")');
  await sleep(500);
  const afterKeep = await c.evalJs('window.rook.lrwWordingPerformance()');
  const keptA = afterKeep.performance.drafts.find((d) => d.draftId === 'draft-a');
  const keptA2 = afterKeep.performance.drafts.find((d) => d.draftId === 'draft-a2');
  const wsAfterKeep = readWorkspace();
  rec('Keep this wording pins the wording and its copies without deleting history', keep.ok === true && /Pinned/.test(keep.message || '') && keptA.kept === true && keptA2.kept === true && wsAfterKeep.drafts.length === beforeCounts.drafts && wsAfterKeep.events.length === beforeCounts.events && keptA.label === 'Best so far' && keptA.sent === 5, JSON.stringify({ message: keep.message, drafts: wsAfterKeep.drafts.length, events: wsAfterKeep.events.length, label: keptA.label }));
  const drop = await c.evalJs('window.rook.lrwWordingDrop("draft-a")');
  await sleep(500);
  const afterDrop = await c.evalJs('window.rook.lrwWordingPerformance()');
  const droppedA = afterDrop.performance.drafts.find((d) => d.draftId === 'draft-a');
  const wsAfterDrop = readWorkspace();
  rec('Drop this wording stops it being used and keeps history and numbers', drop.ok === true && /Dropped/.test(drop.message || '') && droppedA.dropped === true && droppedA.kept === false && wsAfterDrop.drafts.length === beforeCounts.drafts && wsAfterDrop.events.length === beforeCounts.events && droppedA.label === 'Best so far' && droppedA.sent === 5 && droppedA.dollarsPaidCents === 34900, JSON.stringify({ message: drop.message, drafts: wsAfterDrop.drafts.length, events: wsAfterDrop.events.length, label: droppedA.label }));
  const dash = await c.evalJs('window.rook.lrwDashboard("7d")');
  rec('dashboard agrees with performance totals', dash.ok && dash.metrics.top.messagesAndEmailsSent === 20 && dash.metrics.top.replies === 4 && dash.metrics.top.interestedReplies === 3 && dash.metrics.top.dealsWon === 3 && dash.metrics.top.dollarsPaidCents === 79800, JSON.stringify(dash.metrics && dash.metrics.top));

  // Reset the proof workspace for clean screenshots.
  seedWorkspace();
  await sleep(600);
  await openWorkshop();
  for (const [w, h] of [[1280, 800], [640, 800]]) {
    await viewport(w, h);
    await wait('!document.querySelector("#workshopView").classList.contains("hidden")', 5000);
    await scrollToTitle('Follow-up step comparison');
    await c.shot(`steps-${w}x${h}.png`);
    const badSteps = await overflow('#workshopBody .lrw-step-comparison, #workshopBody .lrw-step-top, #workshopBody .lrw-step-row, #workshopBody .lrw-step-name, #workshopBody .lrw-perf-rule');
    rec(`no horizontal overflow on step comparison at ${w}x${h}`, badSteps.length === 0, badSteps.slice(0, 5).join('; '));

    await scrollToDraft('Your site for Alpha');
    await c.shot(`best-${w}x${h}.png`);
    const badBest = await overflow('#workshopBody .lrw-perf, #workshopBody .lrw-perf-label, #workshopBody .lrw-perf-actions, #workshopBody .lrw-keep-wording, #workshopBody .lrw-drop-wording');
    rec(`no horizontal overflow on Best draft card at ${w}x${h}`, badBest.length === 0, badBest.slice(0, 5).join('; '));

    await scrollToDraft('Your site for Beta');
    await c.shot(`weak-${w}x${h}.png`);
    const badWeak = await overflow('#workshopBody .lrw-perf, #workshopBody .lrw-perf-label, #workshopBody .lrw-perf-actions, #workshopBody .lrw-keep-wording, #workshopBody .lrw-drop-wording');
    rec(`no horizontal overflow on Weak draft card at ${w}x${h}`, badWeak.length === 0, badWeak.slice(0, 5).join('; '));
  }
  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2) + '\n', 'utf8');
  const failed = results.filter((r) => !r.pass);
  console.log(`RESULT ${results.length} checks, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
