'use strict';
// Piece 51 Electron proof driver. Connects to the real desktop window on port 9337.
// Uses a temporary proof-only workspace in /tmp; no sample data ships in the app.
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const WORKSPACE = '/tmp/p51_config/Rook/lrw/workspace.json';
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

function seedWorkspace() {
  const Lrw = require('/workspace/chats/c9c3a065e5805c71f09a5b12/repo46/desktop/src/lib/lrw');
  const now = Date.now();
  const H = 60 * 60 * 1000;
  const D = 24 * H;
  const ws = Lrw.defaultWorkspace(now);
  ws.updatedAt = now + 5000;
  ws.leads = [
    { id: 'lead-alpha', name: 'Alpha Barbershop', address: '1200 W 25th St, Cleveland, OH', url: 'https://alpha-barbershop.example', phone: '216-555-0100', gap: 'No online booking and the site is slow on a phone.', niche: 'barber', service: 'Website', source: 'Tavily', contactForm: '', foundAt: now - 4 * D, lastSendAt: now - 3 * D, nextFollowUpAt: now - H, followUpCount: 0, followUpState: 'active', followUpStopReason: '', sorter: '', needsPerson: false, lastReplyAt: 0 },
    { id: 'lead-beta', name: 'Beta Lawn Care', address: '45 E Bridge St, Berea, OH', url: 'https://beta-lawn.example', phone: '440-555-0142', gap: 'No website yet; only a Facebook page.', niche: 'lawn care', service: 'Website', source: 'Tavily', contactForm: '', foundAt: now - 12 * D, lastSendAt: now - 3 * D, nextFollowUpAt: now + 2 * D, followUpCount: 1, followUpState: 'active', followUpStopReason: '', sorter: 'not_now', needsPerson: false, lastReplyAt: now - 2 * D },
    { id: 'lead-gamma', name: 'Gamma Auto Repair', address: '7800 Detroit Ave, Cleveland, OH', url: 'https://gamma-auto.example', phone: '216-555-0177', gap: 'No online booking and a slow mobile page.', niche: 'auto repair', service: 'Website', source: 'Tavily', contactForm: '', foundAt: now - 8 * D, lastSendAt: now - 4 * D, nextFollowUpAt: now + 2 * D, followUpCount: 0, followUpState: 'paused', followUpStopReason: 'paused', sorter: '', needsPerson: false, lastReplyAt: 0 },
    { id: 'lead-delta', name: 'Delta Bakery', address: '3100 Lorain Ave, Cleveland, OH', url: 'https://delta-bakery.example', phone: '216-555-0188', gap: 'No menu or hours page on a phone.', niche: 'bakery', service: 'Website', source: 'Tavily', contactForm: '', foundAt: now - 15 * D, lastSendAt: now - 9 * D, nextFollowUpAt: 0, followUpCount: 1, followUpState: 'stopped', followUpStopReason: 'reply_interested', sorter: 'interested', needsPerson: false, lastReplyAt: now - 6 * D },
    { id: 'lead-echo', name: 'Echo Studio', address: '2100 Superior Ave, Cleveland, OH', url: 'https://echo-studio.example', phone: '', gap: 'No prices listed and no clear contact form.', niche: 'studio', service: 'Website', source: 'Tavily', contactForm: '', foundAt: now - 16 * D, lastSendAt: now - 7 * D, nextFollowUpAt: now + 3 * D, followUpCount: 1, followUpState: 'active', followUpStopReason: '', sorter: 'unclear', needsPerson: true, lastReplyAt: now - 2 * D },
  ];
  ws.drafts = [
    { id: 'draft-alpha', lead: 'Alpha Barbershop', from: 'rook@agentmail.to', to: 'owner@alpha-barbershop.example', subject: 'A faster one-page site for Alpha Barbershop', text: 'Hi Alpha Barbershop,\n\nI saw your barber shop on 25th Street and noticed the site is slow on a phone. I build one-page sites for Cleveland businesses. A one-page site is $349 one time, with hours, services and a call button.\n\nWould a short call this week help?\n\nIf you would rather not hear from me, reply stop and I will not write again.', status: 'sent', createdAt: now - 4 * D, sentAt: now - 3 * D, contactRoute: '', contactType: '', followUp: false, followUpIndex: 0 },
    { id: 'draft-echo', lead: 'Echo Studio', from: 'rook@agentmail.to', to: 'hello@echo-studio.example', subject: 'A simple site with clear prices for Echo Studio', text: 'Hi Echo Studio,\n\nI saw your studio listing and noticed there are no prices or a clear contact form. I build one-page sites for Cleveland businesses. A one-page site is $349 one time, with services, prices and one clear ask.\n\nWould a short call help?\n\nIf you would rather not hear from me, reply stop and I will not write again.', status: 'pending', createdAt: now - 2 * H, contactRoute: '', contactType: '', followUp: false, followUpIndex: 0 },
    { id: 'draft-phone', lead: 'Phone Only Lead', from: '', to: '', subject: 'A simple site with clear prices', text: 'Hi Phone Only Lead,\n\nI saw your listing and noticed there is no website. A one-page site is $349 one time.\n\nWould a short call help?\n\nIf you would rather not hear from me, reply stop and I will not write again.', status: 'pending', createdAt: now - 1 * H, contactRoute: '216-555-0199', contactType: 'phone', followUp: false, followUpIndex: 0 },
  ];
  ws.leads.push({ id: 'lead-phone', name: 'Phone Only Lead', address: 'Cleveland, OH', url: 'https://phone-only.example', phone: '216-555-0199', gap: 'No website.', niche: '', service: 'Website', source: 'Tavily', contactForm: '', foundAt: now - 1 * H, lastSendAt: 0, nextFollowUpAt: 0, followUpCount: 0, followUpState: '', followUpStopReason: '', sorter: '', needsPerson: false, lastReplyAt: 0 });
  ws.events = [
    { id: 'ev-1', at: now - 4 * D, bot: 'Rook', name: 'Alpha Barbershop', kind: 'lead_found', outcome: 'ok', amountCents: null, sorter: '', ref: '' },
    { id: 'ev-2', at: now - 4 * D + 60000, bot: 'Rook', name: 'Alpha Barbershop', kind: 'draft_written', outcome: 'ok', amountCents: null, sorter: '', ref: '' },
    { id: 'ev-3', at: now - 3 * D, bot: 'Rook', name: 'Alpha Barbershop', kind: 'email_sent', outcome: 'ok', amountCents: null, sorter: '', ref: 'draft:draft-alpha:send' },
    { id: 'ev-4', at: now - 3 * D, bot: 'Rook', name: 'Alpha Barbershop', kind: 'follow_up_scheduled', outcome: 'ok', amountCents: null, sorter: '', ref: 'followup-scheduled:lead-alpha:0' },
    { id: 'ev-5', at: now - 6 * D, bot: 'Rook', name: 'Delta Bakery', kind: 'reply_received', outcome: 'interested', amountCents: null, sorter: 'interested', ref: '' },
    { id: 'ev-6', at: now - 6 * D, bot: 'Rook', name: 'Delta Bakery', kind: 'follow_up_stopped', outcome: 'reply_interested', amountCents: null, sorter: '', ref: 'followup-stopped:lead-delta:reply_interested' },
    { id: 'ev-7', at: now - 2 * D, bot: 'Rook', name: 'Echo Studio', kind: 'reply_received', outcome: 'unclear', amountCents: null, sorter: 'unclear', ref: '' },
  ];
  fs.mkdirSync(path.dirname(WORKSPACE), { recursive: true });
  fs.writeFileSync(WORKSPACE, JSON.stringify(ws, null, 2) + '\n', 'utf8');
}

(async () => {
  seedWorkspace();
  // Mark What's new seen for this proof version; no sample data ships in the app.
  fs.writeFileSync('/tmp/p51_config/Rook/whats-new.json', JSON.stringify({ seen: '0.27.0' }), 'utf8');
  const c = await mainTarget();
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Page.reload');
  await sleep(2200);
  await c.evalJs('(() => { const b=document.querySelector("#whatsNewClose"); if (b && document.querySelector("#whatsNewWrap") && !document.querySelector("#whatsNewWrap").classList.contains("hidden")) b.click(); return true; })()');
  await sleep(400);
  const wait = async (expr, timeout = 10000) => {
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
    await wait('!document.querySelector("#workshopView").classList.contains("hidden") && document.querySelectorAll("#workshopBody .lrw-followup").length >= 5');
    await sleep(500);
  }
  async function scrollToSel(sel) {
    await c.evalJs(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -20); return true; })()`);
    await sleep(400);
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
  const autoLine = await c.evalJs('document.querySelector("#workshopBody .lrw-followup .muted:last-of-type") ? [...document.querySelectorAll("#workshopBody .lrw-followup")][0].textContent : ""');
  rec('lead cards show loop state, last send, next time, count and auto-send off', /Follow-up loop/.test(autoLine) && /Active/.test(autoLine) && /Last send:/.test(autoLine) && /Next follow-up:/.test(autoLine) && /\(due now\)/.test(autoLine) && /Follow-ups sent: 0 of 2/.test(autoLine) && /Auto-send follow-ups: Off\. Each follow-up waits for your approval\./.test(autoLine), autoLine.slice(0, 260));
  const allText = await c.evalJs('document.querySelector("#workshopBody").textContent');
  rec('unclear reply flagged for a person and stopped reply shown', /Reply sort: unclear — needs a person/.test(allText) && /Stopped — reply was interested/.test(allText), '');
  rec('paused lead shows Paused next time and Resume button', /Next follow-up: Paused/.test(allText) && /Resume follow-ups/.test(allText), '');
  rec('no-route draft shows phone channel route', /Real contact route \(phone\): 216-555-0199/.test(allText), '');

  // Real UI-to-main checks on the proof workspace.
  const noRoute = await c.evalJs('window.rook.lrwApproveSend("draft-phone")');
  rec('no-route draft send explains channel and writes no sent event', noRoute && noRoute.ok === false && /No message route is wired for the phone channel yet\. Nothing was sent\. The draft stays waiting\./.test(noRoute.error || ''), JSON.stringify(noRoute).slice(0, 240));
  const afterNoRoute = await c.evalJs('window.rook.lrwGet()');
  const phoneDraft = afterNoRoute.workspace.drafts.find((d) => d.id === 'draft-phone');
  const sentEvents = afterNoRoute.workspace.events.filter((e) => e.kind === 'email_sent' || e.kind === 'message_sent');
  rec('no-route draft stays pending and no sent event was added', phoneDraft.status === 'pending' && sentEvents.length === 1, `status=${phoneDraft.status} sentEvents=${sentEvents.length}`);

  const paused = await c.evalJs('window.rook.lrwFollowUpAction("Beta Lawn Care", "pause")');
  rec('one-tap pause writes follow_up_stopped and pauses lead', paused && paused.ok && paused.workspace.leads.find((l) => l.name === "Beta Lawn Care").followUpState === 'paused' && paused.workspace.events.some((e) => e.kind === 'follow_up_stopped' && e.name === 'Beta Lawn Care' && e.outcome === 'paused'), JSON.stringify(paused && paused.message));
  // Reset seed so screenshots show all cards as intended.
  seedWorkspace();
  await wait('window.rook.lrwGet().then(r => r.workspace.leads.length === 6).catch(() => false)', 3000).catch(() => {});
  await c.evalJs('window.rook.lrwDashboard("7d").then(r => r && r.metrics ? r.metrics.eventsTotal : -1)');
  await sleep(500);
  await openWorkshop();

  for (const [w, h] of [[1280, 800], [640, 800]]) {
    await viewport(w, h);
    await wait('!!document.querySelector("#workshopView") && !document.querySelector("#workshopView").classList.contains("hidden")', 5000);
    await c.evalJs('(() => { const c=[...document.querySelectorAll("#workshopBody .card")].find(x=>x.querySelector("h3") && /Alpha Barbershop/.test(x.querySelector("h3").textContent)); if(c){c.scrollIntoView({block:"start"}); window.scrollBy(0,-16); return true;} return false; })()');
    await sleep(500);
    await sleep(500);
    await c.shot(`followup-leads-${w}x${h}.png`);
    const bad1 = await overflow('#workshopBody .card, #workshopBody .lrw-follow-actions, #workshopBody .mini-btn');
    rec(`no horizontal overflow on leads/follow-up at ${w}x${h}`, bad1.length === 0, bad1.slice(0, 5).join('; '));
    const cards = await c.evalJs('document.querySelectorAll("#workshopBody .lrw-followup").length');
    const btns = await c.evalJs('[...document.querySelectorAll("#workshopBody .lrw-follow-actions button")].map(b => b.textContent)');
    rec(`follow-up actions visible at ${w}x${h}`, cards === 6 && btns.includes('Send follow-up now') && btns.includes('Pause follow-ups') && btns.includes('Stop follow-ups') && btns.includes('Resume follow-ups'), `cards=${cards} buttons=${btns.length}`);

    await c.evalJs('(() => { const c=[...document.querySelectorAll("#workshopBody .card")].find(x=>x.querySelector("h3") && /Gamma Auto Repair/.test(x.querySelector("h3").textContent)); if(c){c.scrollIntoView({block:"start"}); window.scrollBy(0,-16); return true;} return false; })()');
    await sleep(500);
    await c.shot(`followup-paused-stopped-${w}x${h}.png`);
    await c.evalJs('(() => { const all=[...document.querySelectorAll("#workshopBody .page-section-title")]; const t=all.find(x=>/Outreach drafts/.test(x.textContent)); if(t){t.scrollIntoView({block:"start"}); window.scrollBy(0,-20); return t.textContent;} return ""; })()');
    await sleep(500);
    await c.shot(`outreach-drafts-${w}x${h}.png`);
    const bad2 = await overflow('#workshopBody .card, #workshopBody .lrw-draft-text, #workshopBody .mini-btn');
    rec(`no horizontal overflow on drafts/send at ${w}x${h}`, bad2.length === 0, bad2.slice(0, 5).join('; '));
    const draftText = await c.evalJs('document.querySelector("#workshopBody").textContent');
    rec(`send draft cards show pending, sent and waiting status at ${w}x${h}`, /Status: pending/.test(draftText) && /Status: sent/.test(draftText) && /Sent after approval\./.test(draftText) && /Approve & send/.test(draftText) && /Shows the approval card first\. Nothing is sent without your yes\./.test(draftText), '');
  }
  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2) + '\n', 'utf8');
  const failed = results.filter((r) => !r.pass);
  console.log(`RESULT ${results.length} checks, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
