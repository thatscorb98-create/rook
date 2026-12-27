'use strict';
// Piece 53 Electron proof driver. Connects to the real desktop window on port 9337.
// Uses a temporary proof-only workspace in /tmp; no sample data ships in the app.
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const ROOT = '/workspace/chats/c9c3a065e5805c71f09a5b12/repo46';
const WORKSPACE = '/tmp/p53_config/Rook/lrw/workspace.json';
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

function seedWorkspace() {
  const Lrw = require(ROOT + '/desktop/src/lib/lrw');
  const Deals = require(ROOT + '/desktop/src/lib/lrw-deals');
  const Pipeline = require(ROOT + '/desktop/src/lib/lrw-pipeline');
  const now = Date.now();
  const H = 60 * 60 * 1000;
  const D = 24 * H;
  const ws = Lrw.defaultWorkspace(now);
  ws.updatedAt = now + 5000;
  const defs = [
    ['Found Fresh', '900 Euclid Ave, Cleveland, OH', '216-555-0166', 0],
    ['Demo Ready', '45 E Bridge St, Berea, OH', '440-555-0142', 2],
    ['Waiting Reply', '3100 Lorain Ave, Cleveland, OH', '216-555-0188', 1],
    ['Interested Lead', '2100 Superior Ave, Cleveland, OH', '216-555-0171', 1],
    ['Unpaid Deal', '1200 W 25th St, Cleveland, OH', '216-555-0100', 0],
    ['Call Tomorrow', '7800 Detroit Ave, Cleveland, OH', '216-555-0177', 1],
    ['Paid Client', '100 Public Sq, Cleveland, OH', '216-555-0199', 1],
    ['Lost Lead', '500 W 10th St, Cleveland, OH', '216-555-0120', 1],
    ['Cold Lead', '88 Ontario St, Cleveland, OH', '216-555-0133', 0],
  ];
  ws.leads = defs.map(([name, address, phone]) => ({
    id: 'lead-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, address, phone,
    url: 'https://' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.example',
    gap: 'No clear call button on the site.', niche: '', service: 'Website', source: 'Tavily', contactForm: '', foundAt: now - 1 * D,
    lastSendAt: 0, nextFollowUpAt: 0, followUpCount: 0, followUpState: '', followUpStopReason: '', sorter: '', needsPerson: false, lastReplyAt: 0,
  }));
  const lead = (name) => ws.leads.find((l) => l.name === name);
  const ev = (name, kind, at, extra = {}) => Lrw.addEvent(ws, { name, kind, outcome: 'ok', amountCents: null, bot: 'Rook', ...extra }, at);

  lead('Found Fresh').foundAt = now - 1 * D;
  ev('Found Fresh', 'lead_found', now - 1 * D, { ref: 'p53-found' });

  lead('Demo Ready').foundAt = now - 3 * D;
  ev('Demo Ready', 'lead_found', now - 3 * D, { ref: 'p53-demo-found' });
  ws.demos.push({ id: 'demo-demo-ready', lead: 'Demo Ready', title: 'Demo Ready website', file: 'demo-ready.html', createdAt: now - 2 * D });
  ev('Demo Ready', 'demo_built', now - 2 * D, { ref: 'p53-demo-built' });

  lead('Waiting Reply').foundAt = now - 5 * D;
  lead('Waiting Reply').lastSendAt = now - 4 * D;
  lead('Waiting Reply').nextFollowUpAt = now + 2 * D;
  lead('Waiting Reply').followUpState = 'active';
  ws.demos.push({ id: 'demo-waiting-reply', lead: 'Waiting Reply', title: 'Waiting Reply website', file: 'waiting-reply.html', createdAt: now - 5 * D });
  ev('Waiting Reply', 'email_sent', now - 4 * D, { ref: 'p53-wait-sent' });

  lead('Interested Lead').foundAt = now - 6 * D;
  lead('Interested Lead').lastSendAt = now - 5 * D;
  lead('Interested Lead').sorter = 'interested';
  lead('Interested Lead').lastReplyAt = now - 2 * D;
  lead('Interested Lead').followUpState = 'stopped';
  lead('Interested Lead').followUpStopReason = 'reply_interested';
  ws.demos.push({ id: 'demo-interested', lead: 'Interested Lead', title: 'Interested Lead website', file: 'interested.html', createdAt: now - 6 * D });
  ev('Interested Lead', 'email_sent', now - 5 * D, { ref: 'p53-int-sent' });
  ev('Interested Lead', 'reply_received', now - 2 * D, { sorter: 'interested', ref: 'p53-int-reply' });

  lead('Unpaid Deal').foundAt = now - 9 * D;
  const unpaid = Deals.markWon(ws, 'Unpaid Deal', now - 6 * D).deal;
  Deals.applyPaymentLink(ws, unpaid.id, { id: 'plink_unpaid', url: 'https://buy.stripe.com/unpaid_proof_456', active: true }, now - 5 * D);

  lead('Call Tomorrow').foundAt = now - 4 * D;
  Pipeline.setStageOverride(ws, 'Call Tomorrow', 'call_booked', now);
  lead('Call Tomorrow').callAt = now + 1 * D;
  ev('Call Tomorrow', 'lead_found', now - 4 * D, { ref: 'p53-call-found' });

  lead('Paid Client').foundAt = now - 12 * D;
  const paid = Deals.markWon(ws, 'Paid Client', now - 8 * D).deal;
  Deals.applyPaymentLink(ws, paid.id, { id: 'plink_paid', url: 'https://buy.stripe.com/paid_proof_123', active: true }, now - 7 * D);
  Deals.applyStripeRead(ws, paid.id, { id: 'plink_paid', active: true }, [{ id: 'cs_paid_proof', payment_link: 'plink_paid', payment_status: 'paid', amount_total: 34900, created: Math.floor((now - 2 * D) / 1000), payment_intent: 'pi_paid_proof' }], now - 2 * D);

  lead('Lost Lead').foundAt = now - 7 * D;
  ev('Lost Lead', 'email_sent', now - 6 * D, { ref: 'p53-lost-sent' });
  ev('Lost Lead', 'deal_lost', now - 3 * D, { ref: 'p53-lost' });

  lead('Cold Lead').foundAt = now - 10 * D;
  lead('Cold Lead').lastSendAt = now - 8 * D;
  lead('Cold Lead').followUpState = 'stopped';
  lead('Cold Lead').followUpStopReason = 'two follow-ups sent';
  lead('Cold Lead').followUpCount = 2;
  ev('Cold Lead', 'email_sent', now - 10 * D, { ref: 'p53-cold-sent' });
  ev('Cold Lead', 'follow_up_sent', now - 8 * D, { ref: 'p53-cold-fu' });

  ws.drafts = [];
  fs.mkdirSync(path.dirname(WORKSPACE), { recursive: true });
  fs.writeFileSync(WORKSPACE, JSON.stringify(ws, null, 2) + '\n', 'utf8');
}

(async () => {
  seedWorkspace();
  fs.writeFileSync('/tmp/p53_config/Rook/whats-new.json', JSON.stringify({ seen: '0.29.0' }), 'utf8');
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
    await wait('!document.querySelector("#workshopView").classList.contains("hidden") && document.querySelectorAll("#workshopBody .lrw-board-row").length >= 9');
    await sleep(500);
  }
  async function scrollToBoard() {
    await c.evalJs('(() => { const all=[...document.querySelectorAll("#workshopBody .page-section-title")]; const t=all.find(x=>/^Pipeline board/.test(x.textContent)); if(t){t.scrollIntoView({block:"start"}); window.scrollBy(0,-20);} return !!t; })()');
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
  const boardText = await c.evalJs('document.querySelector("#workshopBody .lrw-board").textContent');
  const filterLabels = await c.evalJs('[...document.querySelectorAll("#workshopBody .lrw-board-filter")].map(x=>x.textContent)');
  rec('filters show exact labels with counts', JSON.stringify(filterLabels) === JSON.stringify(['All (9)', 'Due now (4)', 'Needs a demo (1)', 'Waiting on reply (1)', 'Unpaid (1)', 'Lost (1)']), JSON.stringify(filterLabels));
  const rowNames = await c.evalJs('[...document.querySelectorAll("#workshopBody .lrw-board-row")].map(x=>x.dataset.lead)');
  rec('rows sort most due first then oldest contact', JSON.stringify(rowNames) === JSON.stringify(['Unpaid Deal', 'Demo Ready', 'Interested Lead', 'Found Fresh', 'Call Tomorrow', 'Waiting Reply', 'Paid Client', 'Cold Lead', 'Lost Lead']), JSON.stringify(rowNames));
  rec('row shows name, phone, address, stage, last event, next step and deal dollars', /Phone: 216-555-0100/.test(boardText) && /Address: 1200 W 25th St, Cleveland, OH/.test(boardText) && /Stage: Deal won/.test(boardText) && /Last event: Invoice sent · /.test(boardText) && /Next step: Chase unpaid invoice · Due now/.test(boardText) && /Deal: \$349\.00/.test(boardText) && /Stage: Call booked · set by you/.test(boardText) && /Next step: Call booked · /.test(boardText) && /Next step: Send the demo · Due now/.test(boardText) && /Next step: Send follow-up · /.test(boardText) && /Next step: Nothing due/.test(boardText) && /Next step: No next step/.test(boardText), '');
  const stageSelCount = await c.evalJs('document.querySelectorAll("#workshopBody .lrw-stage-select").length');
  const logLabels = await c.evalJs('Array.from(document.querySelector("#workshopBody .lrw-board-row")?.querySelectorAll(".lrw-log-btn") || []).map(x=>x.textContent)');
  rec('each row has stage select, optional note and all six log buttons', stageSelCount === 9 && JSON.stringify(logLabels) === JSON.stringify(['Log call', 'Log visit', 'Log reply', 'Log meeting', 'Log deal won', 'Log deal lost']) && (await c.evalJs('document.querySelectorAll("#workshopBody .lrw-board-note").length')) === 9, JSON.stringify(logLabels));

  // Live filters.
  await c.evalJs('document.querySelector("#workshopBody .lrw-board-filter[data-filter=needs_demo]").click(); true');
  await wait('document.querySelectorAll("#workshopBody .lrw-board-row").length === 1');
  const f1 = await c.evalJs('[...document.querySelectorAll("#workshopBody .lrw-board-row")].map(x=>x.dataset.lead)');
  await c.evalJs('document.querySelector("#workshopBody .lrw-board-filter[data-filter=unpaid]").click(); true');
  await wait('document.querySelectorAll("#workshopBody .lrw-board-row").length === 1 && document.querySelector("#workshopBody .lrw-board-row").dataset.lead === "Unpaid Deal"');
  const f2 = await c.evalJs('[...document.querySelectorAll("#workshopBody .lrw-board-row")].map(x=>x.dataset.lead)');
  await c.evalJs('document.querySelector("#workshopBody .lrw-board-filter[data-filter=all]").click(); true');
  await wait('document.querySelectorAll("#workshopBody .lrw-board-row").length === 9');
  rec('filter clicks show the right rows', JSON.stringify(f1) === JSON.stringify(['Found Fresh']) && JSON.stringify(f2) === JSON.stringify(['Unpaid Deal']), JSON.stringify({ f1, f2 }));

  // Live next-step jump: Chase unpaid invoice scrolls to the unpaid row and marks it.
  const jump = await c.evalJs('(() => { const row=[...document.querySelectorAll("#workshopBody .lrw-board-row")].find(x=>x.dataset.lead==="Unpaid Deal"); const b=row && row.querySelector(".lrw-next-step"); if(!b) return null; b.click(); const hit=[...document.querySelectorAll("#workshopBody .lrw-jump-hit")].map(x=>x.dataset.jump); return { label: b.textContent, hit }; })()');
  rec('next-step tap jumps to the unpaid invoice card', jump && jump.label === 'Chase unpaid invoice' && JSON.stringify(jump.hit) === JSON.stringify(['unpaid:unpaid-deal']), JSON.stringify(jump));

  // Live one-tap log with a retried request ref: one real event and a note.
  const log1 = await c.evalJs('window.rook.lrwPipelineLog("Found Fresh", "call", "Short call, wants a demo first", "proof-ref-found-call")');
  const log2 = await c.evalJs('window.rook.lrwPipelineLog("Found Fresh", "call", "Short call, wants a demo first", "proof-ref-found-call")');
  const afterLog = await c.evalJs('window.rook.lrwGet()');
  const callRows = afterLog.workspace.events.filter((e) => e.kind === 'call_made' && e.name === 'Found Fresh');
  rec('log call writes one real call_made event with note and retry does not double it', log1.ok === true && log1.duplicate === false && log2.ok === true && log2.duplicate === true && callRows.length === 1 && callRows[0].note === 'Short call, wants a demo first', JSON.stringify({ first: log1.message, again: log2.message, rows: callRows.length }));
  const dash = await c.evalJs('window.rook.lrwDashboard("7d")');
  rec('dashboard counts the live logged call', dash.ok && dash.metrics && dash.metrics.top.calls === 1, JSON.stringify(dash.metrics && dash.metrics.top));

  // Live stage override and return to automatic.
  const st1 = await c.evalJs('window.rook.lrwPipelineStage("Demo Ready", "call_booked")');
  await sleep(500);
  const stageLine = await c.evalJs('(() => { const row=[...document.querySelectorAll("#workshopBody .lrw-board-row")].find(x=>x.dataset.lead==="Demo Ready"); return row ? row.querySelector(".lrw-board-stage").textContent : ""; })()');
  const st2 = await c.evalJs('window.rook.lrwPipelineStage("Demo Ready", "auto")');
  rec('hand stage override shows set by you and automatic clears it', st1.ok === true && /Stage: Call booked · set by you/.test(stageLine) && st2.ok === true, stageLine);

  // Reset the proof workspace for clean screenshots.
  seedWorkspace();
  await sleep(600);
  await openWorkshop();
  for (const [w, h] of [[1280, 800], [640, 800]]) {
    await viewport(w, h);
    await wait('!document.querySelector("#workshopView").classList.contains("hidden")', 5000);
    await c.evalJs('document.querySelector("#workshopBody .lrw-board-filter[data-filter=all]").click(); true').catch(() => {});
    await sleep(300);
    await scrollToBoard();
    await c.shot(`board-top-${w}x${h}.png`);
    const bad1 = await overflow('#workshopBody .lrw-board, #workshopBody .lrw-board-filters, #workshopBody .lrw-board-filter, #workshopBody .lrw-board-row, #workshopBody .lrw-board-head, #workshopBody .lrw-board-contact, #workshopBody .lrw-board-next');
    rec(`no horizontal overflow on board top at ${w}x${h}`, bad1.length === 0, bad1.slice(0, 5).join('; '));

    // Scroll the Unpaid Deal row into view to show next step, stage select, note and log actions.
    await c.evalJs('(() => { const row=[...document.querySelectorAll("#workshopBody .lrw-board-row")].find(x=>x.dataset.lead==="Unpaid Deal"); if(row){row.scrollIntoView({block:"start"}); window.scrollBy(0,-75);} return !!row; })()');
    await sleep(500);
    await c.shot(`board-row-${w}x${h}.png`);
    const bad2 = await overflow('#workshopBody .lrw-board-row, #workshopBody .lrw-next-step, #workshopBody .lrw-board-stage-row, #workshopBody .lrw-stage-select, #workshopBody .lrw-board-note, #workshopBody .lrw-board-log-actions, #workshopBody .lrw-log-btn');
    rec(`no horizontal overflow on row actions at ${w}x${h}`, bad2.length === 0, bad2.slice(0, 5).join('; '));
  }
  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2) + '\n', 'utf8');
  const failed = results.filter((r) => !r.pass);
  console.log(`RESULT ${results.length} checks, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
