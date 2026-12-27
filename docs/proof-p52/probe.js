'use strict';
// Piece 52 Electron proof driver. Connects to the real desktop window on port 9337.
// Uses a temporary proof-only workspace in /tmp; no sample data ships in the app.
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const WORKSPACE = '/tmp/p52_config/Rook/lrw/workspace.json';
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
  const Deals = require('/workspace/chats/c9c3a065e5805c71f09a5b12/repo46/desktop/src/lib/lrw-deals');
  const now = Date.now();
  const H = 60 * 60 * 1000;
  const D = 24 * H;
  const ws = Lrw.defaultWorkspace(now);
  ws.updatedAt = now + 5000;
  const leadDefs = [
    ['Alpha Barbershop', '1200 W 25th St, Cleveland, OH', '216-555-0100', 'https://alpha-barbershop.example'],
    ['Beta Lawn Care', '45 E Bridge St, Berea, OH', '440-555-0142', 'https://beta-lawn.example'],
    ['Gamma Auto Repair', '7800 Detroit Ave, Cleveland, OH', '216-555-0177', 'https://gamma-auto.example'],
    ['Delta Bakery', '3100 Lorain Ave, Cleveland, OH', '216-555-0188', 'https://delta-bakery.example'],
    ['Echo Studio', '2100 Superior Ave, Cleveland, OH', '', 'https://echo-studio.example'],
    ['Zeta New Lead', '900 Euclid Ave, Cleveland, OH', '216-555-0166', 'https://zeta-new.example'],
  ];
  ws.leads = leadDefs.map(([name, address, phone, url]) => ({
    id: 'lead-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, address, phone, url,
    gap: 'The site is slow on a phone and has no clear call button.', niche: '', service: 'Website', source: 'Tavily', contactForm: '', foundAt: now - 3 * D,
    lastSendAt: now - 2 * D, nextFollowUpAt: 0, followUpCount: 0, followUpState: 'stopped', followUpStopReason: 'stopped', sorter: '', needsPerson: false, lastReplyAt: 0,
  }));
  const event = (kind, name, amountCents, ref, at) => Lrw.addEvent(ws, { name, kind, outcome: 'ok', amountCents, bot: 'Rook', ref }, at || now);

  // Alpha: real payment link and real Stripe paid state (amount from Stripe).
  const alpha = Deals.markWon(ws, 'Alpha Barbershop', now - 15 * D).deal;
  Deals.applyPaymentLink(ws, alpha.id, { id: 'plink_alpha', url: 'https://buy.stripe.com/alpha_proof_123', active: true }, now - 12 * D);
  Deals.applyStripeRead(ws, alpha.id, { id: 'plink_alpha', active: true }, [{ id: 'cs_alpha_paid', payment_link: 'plink_alpha', payment_status: 'paid', amount_total: 34900, created: Math.floor((now - 5 * D) / 1000), payment_intent: 'pi_alpha_proof' }], now - 5 * D);

  // Beta: unpaid 9 days. Gamma: unpaid 2 days. Delta: won, no link, plain Stripe failure reason.
  const beta = Deals.markWon(ws, 'Beta Lawn Care', now - 12 * D).deal;
  Deals.applyPaymentLink(ws, beta.id, { id: 'plink_beta', url: 'https://buy.stripe.com/beta_proof_456', active: true }, now - 9 * D);
  const gamma = Deals.markWon(ws, 'Gamma Auto Repair', now - 4 * D).deal;
  Deals.applyPaymentLink(ws, gamma.id, { id: 'plink_gamma', url: 'https://buy.stripe.com/gamma_proof_789', active: true }, now - 2 * D);
  const delta = Deals.markWon(ws, 'Delta Bakery', now - 1 * D).deal;
  delta.lastError = 'Stripe is not set in this build, so no payment link was made. The deal stays won with no link.';
  const echo = Deals.markWon(ws, 'Echo Studio', now - 20 * D).deal;
  Deals.markLost(ws, echo.id, now - 18 * D);

  ws.drafts = [
    { id: 'draft-alpha', lead: 'Alpha Barbershop', from: 'rook@agentmail.to', to: 'owner@alpha-barbershop.example', subject: 'A faster one-page site for Alpha Barbershop', text: 'Hi Alpha Barbershop,\n\nI saw your barber shop on 25th Street and noticed the site is slow on a phone. I build one-page sites for Cleveland businesses. A one-page site is $349 one time, with hours, services and a call button.\n\nWould a short call this week help?\n\nIf you would rather not hear from me, reply stop and I will not write again.', status: 'sent', createdAt: now - 13 * D, sentAt: now - 12 * D, contactRoute: '', contactType: '', followUp: false, followUpIndex: 0 },
    { id: 'draft-beta', lead: 'Beta Lawn Care', from: 'rook@agentmail.to', to: 'owner@beta-lawn.example', subject: 'A simple site for Beta Lawn Care', text: 'Hi Beta Lawn Care,\n\nI saw your Facebook page and noticed there is no website. A one-page site is $349 one time, with services and a call button.\n\nWould a short call help?\n\nIf you would rather not hear from me, reply stop and I will not write again.', status: 'sent', createdAt: now - 11 * D, sentAt: now - 10 * D, contactRoute: '', contactType: '', followUp: false, followUpIndex: 0 },
    { id: 'draft-gamma', lead: 'Gamma Auto Repair', from: 'rook@agentmail.to', to: 'owner@gamma-auto.example', subject: 'A simple site with booking for Gamma Auto Repair', text: 'Hi Gamma Auto Repair,\n\nI saw your listing and noticed there is no online booking. A one-page site is $349 one time, with services and a call button.\n\nWould a short call help?\n\nIf you would rather not hear from me, reply stop and I will not write again.', status: 'sent', createdAt: now - 3 * D, sentAt: now - 3 * D, contactRoute: '', contactType: '', followUp: false, followUpIndex: 0 },
  ];
  for (const l of ws.leads) event('lead_found', l.name, null, 'proof-lead:' + l.id, now - 16 * D);
  // Existing lifecycle events not tied to a deal also show the dashboard is live.
  event('demo_built', 'Alpha Barbershop', null, 'proof-demo-alpha', now - 15 * D);
  event('email_sent', 'Alpha Barbershop', null, 'proof-email-alpha', now - 14 * D);
  fs.mkdirSync(path.dirname(WORKSPACE), { recursive: true });
  fs.writeFileSync(WORKSPACE, JSON.stringify(ws, null, 2) + '\n', 'utf8');
}

(async () => {
  seedWorkspace();
  fs.writeFileSync('/tmp/p52_config/Rook/whats-new.json', JSON.stringify({ seen: '0.28.0' }), 'utf8');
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
    await wait('!document.querySelector("#workshopView").classList.contains("hidden") && document.querySelectorAll("#workshopBody .lrw-deal-card").length >= 5');
    await sleep(500);
  }
  async function scrollToTitle(re) {
    await c.evalJs(`(() => { const all=[...document.querySelectorAll("#workshopBody .page-section-title")]; const t=all.find(x=>${re}.test(x.textContent)); if(t){t.scrollIntoView({block:"start"}); window.scrollBy(0,-20); return t.textContent;} return ""; })()`);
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
  const text = await c.evalJs('document.querySelector("#workshopBody").textContent');
  rec('deal card shows lead, sold, price, date won, status and invoice', /Alpha Barbershop/.test(text) && /What was sold: Website/.test(text) && /Price: \$349\.00/.test(text) && /Date won:/.test(text) && /Status: Paid/.test(text) && /Invoice: Paid/.test(text) && /Paid amount from Stripe: \$349\.00/.test(text), '');
  rec('stored Stripe link is shown with a Copy link button', /https:\/\/buy\.stripe\.com\/alpha_proof_123/.test(text) && (await c.evalJs('document.querySelectorAll("#workshopBody .lrw-copy-link").length')) === 3, '');
  rec('won deal without link shows Create Stripe payment link and plain Stripe failure reason', /Create Stripe payment link/.test(text) && /Stripe is not set in this build, so no payment link was made\. The deal stays won with no link\./.test(text), '');
  rec('lost deal shows Lost and no actions', /Status: Lost/.test(text) && /Invoice: No payment link yet/.test(text), '');

  const unpaidTitles = await c.evalJs('[...document.querySelectorAll("#workshopBody .lrw-unpaid-row h3")].map(x=>x.textContent)');
  const unpaidLines = await c.evalJs('[...document.querySelectorAll("#workshopBody .lrw-unpaid-row")].map(x=>x.textContent)');
  const followupBtns = await c.evalJs('document.querySelectorAll("#workshopBody .lrw-unpaid-row .lrw-invoice-followup").length');
  rec('unpaid list is oldest first with age and one-tap follow-up', JSON.stringify(unpaidTitles) === JSON.stringify(['Beta Lawn Care', 'Gamma Auto Repair']) && /Unpaid for 9 days/.test(unpaidLines[0]) && /Unpaid for 2 days/.test(unpaidLines[1]) && followupBtns === 2 && /Send follow-up draft/.test(unpaidLines[0]), JSON.stringify(unpaidTitles));
  rec('pipeline and lead cards offer one tap Mark demo won', (await c.evalJs('document.querySelectorAll("#workshopBody .lrw-pipe-won").length')) === 1 && (await c.evalJs('document.querySelectorAll("#workshopBody .lrw-lead-won").length')) === 1 && /Zeta New Lead/.test(await c.evalJs('document.querySelector("#workshopBody .lrw-pipeline").textContent')), '');

  // Real UI-to-main checks on the proof workspace.
  const won = await c.evalJs('window.rook.lrwDealWon("Zeta New Lead")');
  const wonAgain = await c.evalJs('window.rook.lrwDealWon("Zeta New Lead")');
  const afterWon = await c.evalJs('window.rook.lrwGet()');
  const zeta = afterWon.workspace.leads.find((l) => l.name === 'Zeta New Lead');
  rec('one-tap won IPC creates one deal_won row and repeats do not double it', won.ok === true && wonAgain.ok === true && /already a deal/.test(wonAgain.message) && afterWon.workspace.deals.filter((d) => d.lead === 'Zeta New Lead').length === 1 && afterWon.workspace.events.filter((e) => e.kind === 'deal_won' && e.name === 'Zeta New Lead').length === 1 && !!zeta, JSON.stringify({ first: won.message, again: wonAgain.message }));

  const beforeRefresh = await c.evalJs('window.rook.lrwGet()');
  const betaBefore = beforeRefresh.workspace.deals.find((d) => d.lead === 'Beta Lawn Care');
  const refresh = await c.evalJs('window.rook.lrwRefreshDeals("deal-lead-beta-lawn-care")');
  const afterRefresh = await c.evalJs('window.rook.lrwGet()');
  const betaAfter = afterRefresh.workspace.deals.find((d) => d.lead === 'Beta Lawn Care');
  rec('Stripe refresh failure gives a plain reason and leaves the deal intact', refresh.ok === false && /Stripe is not set in this build, so no invoice state was read\./.test(refresh.error || '') && betaAfter.status === betaBefore.status && betaAfter.invoiceStatus === betaBefore.invoiceStatus && betaAfter.paymentLink === betaBefore.paymentLink && betaAfter.paymentLinkId === betaBefore.paymentLinkId && betaAfter.paidAt === 0, String(refresh.error || '').slice(0, 160));

  // Reset seed so screenshots show all cards as intended.
  seedWorkspace();
  await sleep(700);
  await openWorkshop();
  const dash = await c.evalJs('window.rook.lrwDashboard("30d")');
  rec('dashboard picks up deal and invoice events with no extra wiring', dash.ok && dash.metrics && dash.metrics.top.dealsWon === 5 && dash.metrics.top.dealsLost === 1 && dash.metrics.top.dollarsInvoicedCents === 104700 && dash.metrics.top.dollarsPaidCents === 34900, JSON.stringify(dash.metrics && dash.metrics.top));

  for (const [w, h] of [[1280, 800], [640, 800]]) {
    await viewport(w, h);
    await wait('!!document.querySelector("#workshopView") && !document.querySelector("#workshopView").classList.contains("hidden")', 5000);
    await scrollToTitle('/^Pipeline/');
    await c.shot(`pipeline-${w}x${h}.png`);
    const bad1 = await overflow('#workshopBody .lrw-pipeline-row, #workshopBody .lrw-deal-block, #workshopBody .mini-btn');
    rec(`no horizontal overflow on pipeline/lead deal at ${w}x${h}`, bad1.length === 0, bad1.slice(0, 4).join('; '));

    await scrollToTitle('/^Unpaid invoices/');
    await c.shot(`unpaid-invoices-${w}x${h}.png`);
    const bad2 = await overflow('#workshopBody .lrw-unpaid-row, #workshopBody .lrw-deal-link, #workshopBody .mini-btn');
    rec(`no horizontal overflow on unpaid invoices at ${w}x${h}`, bad2.length === 0, bad2.slice(0, 4).join('; '));

    await scrollToTitle('/^Deals and invoices/');
    await c.shot(`deals-and-invoices-${w}x${h}.png`);
    const bad3 = await overflow('#workshopBody .lrw-deal-card, #workshopBody .lrw-deal-link-row, #workshopBody .lrw-deal-link, #workshopBody .lrw-deal-actions, #workshopBody .mini-btn');
    rec(`no horizontal overflow on deal cards at ${w}x${h}`, bad3.length === 0, bad3.slice(0, 4).join('; '));
  }
  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2) + '\n', 'utf8');
  const failed = results.filter((r) => !r.pass);
  console.log(`RESULT ${results.length} checks, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
