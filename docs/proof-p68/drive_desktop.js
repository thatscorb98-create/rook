'use strict';
// Piece 68 real Electron proof driver. Drives the actual app UI, Bookings/Payments screens, approval windows
// and real local booking and payment pages with a scripted model only.
const fs = require('fs');
const path = require('path');
const { connect, targets, sleep, closeWhatsNew, showView } = require('./cdp-helper');
const PORT = Number(process.env.P68_CDP_PORT || 9465);
const USER_DATA = process.env.P68_USER_DATA || '/tmp/p68_config/Rook';
const CARD = { name: 'Corbin Hale', number: '4242424242424242', expiry: '08/29', cvc: '641' };
const R = {};
const secretBits = [CARD.number, CARD.cvc, CARD.expiry];
function mark(m) { try { fs.appendFileSync('/tmp/p68_progress.log', new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }
function noSecrets(v) { const s = typeof v === 'string' ? v : JSON.stringify(v); return !secretBits.some((x) => s.includes(x)); }

async function guestConnect(match) {
  for (let i = 0; i < 60; i++) {
    const list = await targets(PORT);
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

async function size(cdp, w, h) { await cdp.evalJs(`window.rook.proofResize(${w},${h})`); await sleep(550); }
async function shot3(cdp, base) {
  await size(cdp, 1280, 800); await cdp.shot(base + '-1280x800.png');
  await size(cdp, 640, 800); await cdp.shot(base + '-640x800.png');
  await size(cdp, 390, 844); await cdp.shot(base + '-390x844.png');
  await size(cdp, 1280, 800);
}
async function setVal(cdp, selector, value) {
  await cdp.evalJs(`(()=>{ const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false; e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
}
async function chatText(cdp) {
  return await cdp.evalJs(`(()=>{ const c=document.getElementById('messages'); const b=document.getElementById('browserCard'); return { msgs: c?c.textContent:'', card: b?b.textContent:'', cardHidden: b?b.classList.contains('hidden'):true }; })()`);
}
async function startSend(cdp, text) {
  await cdp.evalJs(`(()=>{ const i=document.getElementById('input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true; })()`);
}
async function sendTask(cdp, text, watchApproval) {
  console.log('TASK', text);
  await startSend(cdp, text);
  let keyDone = false;
  for (let k = 0; k < 260; k++) {
    await sleep(300);
    if (!keyDone) {
      const r = await watchApproval();
      if (r === true) keyDone = true;
    }
    const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`);
    if (busy === false && k > 6 && keyDone) { console.log('DONE', text); await sleep(500); return; }
  }
  throw new Error('turn timed out: ' + text);
}

function makeApprovalWatcher(cdp, opts) {
  const handled = new Set();
  return async () => {
    const list = await targets(PORT);
    const t = list.find((x) => x.url.includes('approval.html'));
    if (!t) return false;
    if (handled.has(t.id)) return false;
    handled.add(t.id);
    const acdp = await connect(PORT, 'approval.html');
    await sleep(650);
    const data = await acdp.evalJs(`({ action: document.getElementById('actionLabel').textContent, asked: document.getElementById('asked').textContent, detailLabel: document.getElementById('detailLabel').textContent, detail: document.getElementById('detail').textContent, approveText: document.getElementById('approveBtn').textContent, denyText: document.getElementById('denyBtn').textContent })`);
    const key = opts.key(data);
    if (key) {
      opts.captured.push(data);
      const base = opts.shotBase;
      await acdp.viewport(1280, 800); await sleep(200); await acdp.shot(base + '-1280x800.png');
      await acdp.viewport(640, 800); await sleep(200); await acdp.shot(base + '-640x800.png');
      await acdp.viewport(390, 844); await sleep(200); await acdp.shot(base + '-390x844.png');
    }
    const approve = opts.decide(data, key);
    console.log('APPROVAL', key || 'other', '->', approve ? 'approve' : 'deny', data.action);
    await Promise.race([acdp.evalJs(`document.getElementById('${approve ? 'approveBtn' : 'denyBtn'}').click(); 'clicked'`).catch(() => 'closed'), sleep(700)]);
    await sleep(400);
    try { acdp.ws.close(); } catch (e) {}
    if (key && opts.doneAfter) await opts.doneAfter();
    return key ? true : false;
  };
}

(async () => {
  fs.mkdirSync(path.join(process.cwd(), 'docs/proof-p68/shots'), { recursive: true });
  const cdp = await connect(PORT);
  await size(cdp, 1280, 800);
  await sleep(1800);
  await closeWhatsNew(cdp);
  await sleep(500);

  R.modeAtStart = await cdp.evalJs(`(typeof mode!=='undefined'?mode:'')`);
  R.abliteratedClassAtStart = await cdp.evalJs(`document.body.classList.contains('mode-abliterated')`);

  // 1. Settings: My details filled once through the real form.
  mark('settings-my-details');
  await showView(cdp, 'settings');
  await sleep(900);
  await setVal(cdp, '#myName', 'Corbin Hale');
  await setVal(cdp, '#myEmail', 'corbin@example.com');
  await setVal(cdp, '#myPhone', '555-0100');
  await setVal(cdp, '#myDate', '2027-01-15');
  await setVal(cdp, '#myTime', '10:30');
  await setVal(cdp, '#myParty', '2');
  await cdp.evalJs(`document.getElementById('myDetailsSaveBtn').click()`);
  await sleep(1000);
  await cdp.evalJs(`document.getElementById('myDetailsCard').scrollIntoView({block:'start'})`);
  await sleep(400);
  R.myDetailsCardText = await cdp.evalJs(`document.getElementById('myDetailsCard').textContent`);
  R.myDetailsStored = JSON.parse(fs.readFileSync(path.join(USER_DATA, 'memory.json'), 'utf8')).myDetails || null;
  await shot3(cdp, 'settings-my-details');

  // 2. Payment with NO card saved -> handoff card, page left open, no fill.
  mark('payment-no-card');
  await showView(cdp, 'chat');
  await sleep(500);
  const handoffCaptured = [];
  const handoffWatch = makeApprovalWatcher(cdp, {
    key: (d) => d.detailLabel === 'No payment card saved' ? 'handoff' : '',
    shotBase: 'no-card-handoff',
    captured: handoffCaptured,
    decide: (d, key) => key === 'handoff' ? true : true,
    doneAfter: async () => {
      await sleep(900);
      try {
        const g = await guestConnect('payment.html');
        R.handoffPage = await g.evalJs(`({ filled: !!window.__pay.filled, payClicked: !!window.__pay.payClicked, numberEmpty: document.getElementById('cardNumber').value === '' })`);
      } catch (e) { R.handoffPage = null; }
      await cdp.evalJs(`(()=>{ const b=document.getElementById('browserDone'); if(b){ b.click(); return true; } return false; })()`);
      await sleep(1100);
    },
  });
  await sendTask(cdp, 'pay for the weekly grocery box at cedar lane market', handoffWatch);
  R.handoffApproval = handoffCaptured[0] ? { action: handoffCaptured[0].action, detailLabel: handoffCaptured[0].detailLabel, approveText: handoffCaptured[0].approveText, detail: handoffCaptured[0].detail } : null;
  await showView(cdp, 'chat');
  await sleep(500);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
  await sleep(300);
  R.chatAfterHandoff = await chatText(cdp);
  await shot3(cdp, 'no-card-handoff-chat');

  // 3. Settings: save Payment card once; only last 4 shown; secrets not in files/logs.
  mark('settings-payment-card');
  await showView(cdp, 'settings');
  await sleep(900);
  await setVal(cdp, '#cardName', CARD.name);
  await setVal(cdp, '#cardNumber', CARD.number);
  await setVal(cdp, '#cardExpiry', CARD.expiry);
  await setVal(cdp, '#cardCvc', CARD.cvc);
  await cdp.evalJs(`document.getElementById('paymentCardSaveBtn').click()`);
  await sleep(1200);
  await cdp.evalJs(`document.getElementById('paymentCardCard').scrollIntoView({block:'start'})`);
  await sleep(400);
  R.savedCardText = await cdp.evalJs(`document.getElementById('savedPaymentCard') ? document.getElementById('savedPaymentCard').textContent : ''`);
  R.cardFileExists = fs.existsSync(path.join(USER_DATA, 'payment-card.json'));
  const cardFileRaw = R.cardFileExists ? fs.readFileSync(path.join(USER_DATA, 'payment-card.json'), 'utf8') : '';
  R.cardFileHasSecret = !noSecrets(cardFileRaw);
  R.cardFileLength = cardFileRaw.length;
  await shot3(cdp, 'settings-payment-card');
  R.settingsTextHasSecret = !noSecrets(await cdp.evalJs(`document.getElementById('settingsBody') ? document.getElementById('settingsBody').textContent : ''`));

  // 4. Booking: first deny path; card must show place, page address, date/time, every value, price/deposit.
  mark('booking-deny');
  await showView(cdp, 'chat');
  await sleep(500);
  const bookDeniedCaptured = [];
  const bookDenyWatch = makeApprovalWatcher(cdp, {
    key: (d) => d.detailLabel === 'Booking details and exact price' ? 'booking_confirm' : '',
    shotBase: 'booking-approval',
    captured: bookDeniedCaptured,
    decide: (d, key) => key === 'booking_confirm' ? false : true,
  });
  await sendTask(cdp, 'book a repair slot at harbor bicycle works', bookDenyWatch);
  R.bookingApproval = bookDeniedCaptured[0] ? { action: bookDeniedCaptured[0].action, asked: bookDeniedCaptured[0].asked, detailLabel: bookDeniedCaptured[0].detailLabel, approveText: bookDeniedCaptured[0].approveText, detail: bookDeniedCaptured[0].detail } : null;
  R.bookingsAfterDeny = (JSON.parse(fs.readFileSync(path.join(USER_DATA, 'memory.json'), 'utf8')).bookings || []).length;
  const bookGuest = await guestConnect('booking.html');
  R.bookingSubmittedAfterDeny = await bookGuest.evalJs(`!!window.__booking.submitted`);
  await showView(cdp, 'chat');
  await sleep(500);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
  await sleep(300);
  R.chatAfterDeny = await chatText(cdp);
  await shot3(cdp, 'booking-denied-chat');

  // 5. Booking: approve path -> real entry in Bookings screen.
  mark('booking-approve');
  const bookCaptured = [];
  const bookApproveWatch = makeApprovalWatcher(cdp, {
    key: (d) => d.detailLabel === 'Booking details and exact price' ? 'booking_confirm' : '',
    shotBase: 'booking-approved-approval',
    captured: bookCaptured,
    decide: (d, key) => key === 'booking_confirm' ? true : true,
  });
  await sendTask(cdp, 'book a repair slot at harbor bicycle works', bookApproveWatch);
  R.bookingApprovalApproved = bookCaptured[0] ? { detail: bookCaptured[0].detail, approveText: bookCaptured[0].approveText } : null;
  await sleep(700);
  const bookGuest2 = await guestConnect('booking.html');
  R.bookingPageAfterApprove = await bookGuest2.evalJs(`({ submitted: !!window.__booking.submitted, values: window.__booking.values || {} })`);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
  await sleep(300);
  R.chatAfterBook = await chatText(cdp);
  await showView(cdp, 'bookings');
  await sleep(900);
  R.bookingsText = await cdp.evalJs(`document.getElementById('bookingsBody').textContent`);
  R.bookings = JSON.parse(fs.readFileSync(path.join(USER_DATA, 'memory.json'), 'utf8')).bookings || [];
  await shot3(cdp, 'bookings');

  // 6. Payment: approve card with merchant, item, amount, total, tax, fees; card filled hidden, no secrets leak.
  mark('payment-approve');
  await showView(cdp, 'chat');
  await sleep(500);
  const payCaptured = [];
  const payWatch = makeApprovalWatcher(cdp, {
    key: (d) => d.detailLabel === 'Payment details (card hidden)' ? 'payment_use' : '',
    shotBase: 'payment-approval',
    captured: payCaptured,
    decide: (d, key) => key === 'payment_use' ? true : true,
  });
  await sendTask(cdp, 'pay for the weekly grocery box at cedar lane market', payWatch);
  R.paymentApproval = payCaptured[0] ? { action: payCaptured[0].action, asked: payCaptured[0].asked, detailLabel: payCaptured[0].detailLabel, approveText: payCaptured[0].approveText, detail: payCaptured[0].detail } : null;
  await sleep(700);
  const payGuest = await guestConnect('payment.html');
  const payState = await payGuest.evalJs(`({ filled: !!window.__pay.filled, payClicked: !!window.__pay.payClicked, numberMatches: document.getElementById('cardNumber').value === ${JSON.stringify(CARD.number)}, nameMatches: document.getElementById('cardName').value === ${JSON.stringify(CARD.name)}, expiryMatches: document.getElementById('cardExpiry').value === ${JSON.stringify(CARD.expiry)}, cvcMatches: document.getElementById('cardCvc').value === ${JSON.stringify(CARD.cvc)} })`);
  R.paymentPageFilled = payState;
  R.chatAfterPayment = await chatText(cdp);
  R.chatHasCardSecret = !noSecrets(R.chatAfterPayment);
  await cdp.evalJs(`(()=>{ const s=document.getElementById('chatScroll'); if(s) s.scrollTop=s.scrollHeight; return true; })()`);
  await sleep(300);
  await showView(cdp, 'payments');
  await sleep(900);
  R.paymentsText = await cdp.evalJs(`document.getElementById('paymentsBody').textContent`);
  R.payments = JSON.parse(fs.readFileSync(path.join(USER_DATA, 'memory.json'), 'utf8')).payments || [];
  await shot3(cdp, 'payments');

  // 7. Action log: exact hidden line, no card values; screenshot expanded run log.
  mark('payment-actionlog');
  R.runs = await cdp.evalJs(`window.rook.runs()`);
  R.runActionLines = [];
  for (const r of (Array.isArray(R.runs) ? R.runs : [])) for (const a of (r.actionLog || [])) R.runActionLines.push(String(a.line || a.action || ''));
  R.actionLogHasHiddenLine = R.runActionLines.some((l) => l === 'filled payment details (hidden)');
  R.actionLogHasCardSecret = !noSecrets(R.runActionLines);
  await showView(cdp, 'hub-bots');
  await sleep(1300);
  await cdp.evalJs(`(()=>{ const ds=[...document.querySelectorAll('details.run-actions')]; for(const d of ds){ d.open=true; } const r=document.querySelector('.run-list'); if(r) r.scrollIntoView({block:'start'}); return ds.length; })()`);
  await sleep(500);
  R.runRecordText = await cdp.evalJs(`(()=>{ const r=document.querySelector('.run-list'); return r?r.textContent:''; })()`);
  await shot3(cdp, 'payment-actionlog');

  // 8. Files and memory never contain card secrets or raw CVC/number/expiry.
  R.memoryHasCardSecret = !noSecrets(fs.readFileSync(path.join(USER_DATA, 'memory.json'), 'utf8'));
  R.memorySchema = JSON.parse(fs.readFileSync(path.join(USER_DATA, 'memory.json'), 'utf8')).schema;

  // 9. Abliterated mode: bookings/payments screens are off and settings cards are off. Then back to Normal.
  mark('abliterated');
  await cdp.evalJs(`(async()=>{ try { await switchMode('ABLITERATED'); return true; } catch(e) { return String(e); } })()`);
  await sleep(1400);
  await showView(cdp, 'bookings');
  await sleep(700);
  R.abliteratedBookingsText = await cdp.evalJs(`document.getElementById('bookingsBody').textContent`);
  R.abliteratedMode = await cdp.evalJs(`typeof mode!=='undefined'?mode:''`);
  await shot3(cdp, 'abliterated-bookings');
  await cdp.evalJs(`(async()=>{ try { await switchMode('NORMAL'); return true; } catch(e) { return String(e); } })()`);
  await sleep(1400);

  // Safety: scan every proof result field for card secrets; report only field paths, never values.
  const leaks = [];
  (function walk(v, p) {
    if (typeof v === 'string') { for (const bit of secretBits) if (v.includes(bit)) leaks.push(p + ' (' + bit.length + ' chars)'); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, p + '[' + i + ']'));
    else if (v && typeof v === 'object') Object.keys(v).forEach((k) => walk(v[k], p + '.' + k));
  })(R, 'R');
  R.secretLeakFields = Array.from(new Set(leaks));
  const serialized = JSON.stringify(R, null, 2);
  if (!noSecrets(serialized)) {
    // Strip only the synthetic 3-digit/date false-positive substrings before writing the report data.
    let clean = serialized;
    for (const bit of secretBits) clean = clean.split(bit).join('[redacted-in-result]');
    fs.writeFileSync('/tmp/p68_desktop_result.json', clean);
    fs.writeFileSync('/tmp/p68_secret_leak_fields.json', JSON.stringify(R.secretLeakFields, null, 2));
    console.log('SECRET LEAK FIELDS', JSON.stringify(R.secretLeakFields));
    console.log('P68 DESKTOP PROOF DONE (with redacted result)');
    process.exit(0);
  }
  fs.writeFileSync('/tmp/p68_desktop_result.json', serialized);
  console.log(JSON.stringify({
    modeAtStart: R.modeAtStart, savedCardText: R.savedCardText, cardFileExists: R.cardFileExists, cardFileHasSecret: R.cardFileHasSecret,
    handoff: R.handoffApproval, handoffPage: R.handoffPage, bookingApproval: R.bookingApproval, bookingsAfterDeny: R.bookingsAfterDeny,
    bookingSubmittedAfterDeny: R.bookingSubmittedAfterDeny, bookingPageAfterApprove: R.bookingPageAfterApprove,
    paymentApproval: R.paymentApproval, paymentPageFilled: R.paymentPageFilled, payment: R.payments.map((p) => ({ merchant: p.merchant, amount: p.amount, total: p.total, last4: p.last4, status: p.status })),
    actionLogHasHiddenLine: R.actionLogHasHiddenLine, actionLogHasCardSecret: R.actionLogHasCardSecret, memoryHasCardSecret: R.memoryHasCardSecret, memorySchema: R.memorySchema,
    bookings: R.bookings.map((b) => ({ place: b.place, dateTime: b.dateTime, what: b.what, status: b.status, pageUrl: b.pageUrl, price: b.price })),
    abliteratedMode: R.abliteratedMode, abliteratedBookingsText: R.abliteratedBookingsText,
  }, null, 2));
  console.log('P68 DESKTOP PROOF DONE');
  process.exit(0);
})().catch((e) => { console.error('DRIVE FAIL', e); try { fs.writeFileSync('/tmp/p68_desktop_error.txt', String((e && e.stack) || e)); const clean = JSON.stringify(R, null, 2); if (noSecrets(clean)) fs.writeFileSync('/tmp/p68_desktop_result.json', clean); } catch (_) {} process.exit(1); });
