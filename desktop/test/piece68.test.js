'use strict';
// Piece 68: bookings, My details, saved payment card, payment approval card,
// hidden card values, Bookings/Payments memory and Abliterated blocks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const Bookings = require('../src/lib/bookings');
const Memory = require('../src/lib/memory');
const Tools = require('../src/lib/tools');
const WebActions = require('../src/lib/web-actions');
const ApprovalInbox = require('../src/lib/approval-inbox');
const AutoReview = require('../src/lib/auto-review');
const Permissions = require('../src/lib/bot-permissions');

const { BookingRules, PaymentCardStore } = Bookings;

function fakeCipher({ available = true } = {}) {
  const map = new Map();
  let n = 0;
  return {
    map,
    available: () => available,
    encrypt: (plain) => { const key = 'enc:' + (++n); map.set(key, 'magic:' + Buffer.from(String(plain)).toString('base64')); return key; },
    decrypt: (enc) => { const v = map.get(enc); if (!v) throw new Error('bad ciphertext'); return Buffer.from(v.slice(6), 'base64').toString('utf8'); },
  };
}

function bookingPage(overrides = {}) {
  return {
    url: 'http://127.0.0.1:47068/book.html',
    title: 'Harbor Bicycle Works - Booking',
    text: 'Book a repair slot\nFull name\nEmail\nPhone\nDate\nTime\nParty size\nPrice: $65.00\nDeposit: $20.00',
    fields: [], buttons: ['Book now'], links: [], hasPassword: false, hasCaptcha: false,
    ...overrides,
  };
}

function paymentPage(overrides = {}) {
  return {
    url: 'http://127.0.0.1:47068/pay.html',
    title: 'Cedar Lane Market - Payment',
    text: 'Pay securely with your card\nMerchant: Cedar Lane Market\nItem: Weekly grocery box\nAmount: $42.50\nTax: $3.19\nFee: $1.00\nTotal: $46.69',
    fields: [], buttons: ['Pay now'], links: [], hasPassword: false, hasCaptcha: false,
    ...overrides,
  };
}

function makeRunner({ t, page, approve, payment, incognito = false, now = 1000 }) {
  const clock = () => now++;
  const store = new Memory.MemoryFile(t.userData);
  const memory = new Memory.MemoryService(store, { incognito: () => incognito, clock });
  const calls = { fillBooking: 0, fillPayment: 0, click: 0, handoff: 0, approve: [], blocked: [] };
  const web = {
    async snapshot() { return page; },
    async fillBookingDetails(details) {
      calls.fillBooking++;
      return { ok: true, filled: [
        { label: 'Full name', value: details.name },
        { label: 'Email', value: details.email },
        { label: 'Phone', value: details.phone },
        { label: 'Date', value: details.date },
        { label: 'Time', value: details.time },
        { label: 'Party size', value: details.partySize },
      ] };
    },
    async fillPaymentDetails(card) { calls.fillPayment++; return { ok: true, filled: ['Card number', 'Name on card', 'Expiry', 'CVC'], last4: card.last4 }; },
    async inspect(action, target) {
      const label = target === 'Book now' || target === 'Cancel booking' ? target : target;
      return { found: true, many: false, rid: 1, label, elementType: target.includes('Book') ? 'button' : 'link', inForm: false, href: '', page };
    },
    async click(target) { calls.click++; return { ok: true, label: target, text: `Clicked "${target}".`, page }; },
    async readPage() { return { ok: true, text: 'Page text', page }; },
    async waitForHandoff(line) { calls.handoff++; calls.handoffLine = line; return true; },
    async setBrowserNote() {},
  };
  const runner = new Tools.ToolRunner({
    memory, web, approve: async (details) => { calls.approve.push(details); return approve ? approve(details, calls) : false; },
    payment: payment || { publicCard: () => null, use: async () => ({ ok: false, error: 'no card' }) },
    onBlocked: (line) => calls.blocked.push(line),
  });
  return { runner, memory, calls, store };
}

test('piece 68 My details and card validation, expiry, public card and exact wording', () => {
  assert.equal(BookingRules.MY_DETAILS_TITLE, 'My details');
  assert.equal(BookingRules.PAYMENT_NO_CARD, 'no payment card saved');
  assert.equal(BookingRules.PAYMENT_FILLED_LINE, 'filled payment details (hidden)');
  assert.equal(BookingRules.PRICE_NOT_SHOWN, 'price not shown on this page');
  assert.equal(BookingRules.CANCEL_BOOKING, 'Cancel this booking');
  const bad = Bookings.validDetails({ name: 'Corbin', email: 'nope', phone: '555' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, BookingRules.MY_DETAILS_REQUIRED);
  const good = Bookings.validDetails({ name: 'Corbin Hale', email: 'corbin@example.com', phone: '555-0100', date: '2027-01-15', time: '10:30', partySize: '2' });
  assert.equal(good.ok, true);
  assert.equal(good.details.partySize, '2');
  assert.equal(Bookings.validateCard({ nameOnCard: '', number: '4242424242424242', expiry: '12/28', cvc: '123' }).ok, false);
  assert.equal(Bookings.validateCard({ nameOnCard: 'Corbin Hale', number: '4242', expiry: '12/28', cvc: '123' }).ok, false);
  assert.equal(Bookings.validateCard({ nameOnCard: 'Corbin Hale', number: '4242424242424242', expiry: '13/28', cvc: '123' }).ok, false);
  assert.equal(Bookings.validateCard({ nameOnCard: 'Corbin Hale', number: '4242424242424242', expiry: '12/28', cvc: '12' }).ok, false);
  const card = Bookings.validateCard({ nameOnCard: 'Corbin Hale', number: '4242 4242 4242 4242', expiry: '12/28', cvc: '123' });
  assert.equal(card.ok, true);
  assert.equal(card.card.last4, '4242');
  assert.equal(card.card.expiry, '12/28');
  const pub = Bookings.publicCard(card.card);
  assert.equal(pub.cardLine, 'Card: •••• 4242');
  assert.equal(pub.nameLine, 'Name on card: Corbin Hale');
  assert.equal(JSON.stringify(pub).includes('4242424242424242'), false);
  assert.equal(JSON.stringify(pub).includes('123'), false);
});

test('piece 68 payment card store encrypts number, expiry and CVC and never shows them back', () => {
  const t = tmpDirs();
  try {
    const file = path.join(t.userData, 'payment-card.json');
    const cipher = fakeCipher();
    const store = new PaymentCardStore({ file, cipher, clock: () => 12345 });
    assert.equal(store.hasCard(), false);
    assert.equal(store.set({ nameOnCard: '', number: '', expiry: '', cvc: '' }).ok, false);
    const saved = store.set({ nameOnCard: 'Corbin Hale', number: '4242424242424242', expiry: '12/28', cvc: '987' });
    assert.equal(saved.ok, true);
    assert.equal(saved.card.last4, '4242');
    const disk = fs.readFileSync(file, 'utf8');
    assert.equal(disk.includes('4242424242424242'), false);
    assert.equal(disk.includes('4242'), false);
    assert.equal(disk.includes('987'), false);
    assert.equal(disk.includes('12/28'), false);
    assert.equal(JSON.stringify(store.publicCard()).includes('4242424242424242'), false);
    assert.equal(store.card().number, '4242424242424242');
    assert.equal(store.card().cvc, '987');
    store.clear();
    assert.equal(store.hasCard(), false);
    const off = new PaymentCardStore({ file: path.join(t.userData, 'off.json'), cipher: fakeCipher({ available: false }) });
    assert.equal(off.set({ nameOnCard: 'Corbin', number: '4242424242424242', expiry: '12/28', cvc: '123' }).ok, false);
  } finally { t.cleanup(); }
});

test('piece 68 exact price lines, no charge, price not shown, recurring warning and approval text', () => {
  assert.deepEqual(Bookings.priceLines({ text: 'Price: $65.00\nDeposit: $20.00\nTotal: $65.00' }), ['Price: $65.00', 'Deposit: $20.00', 'Total: $65.00']);
  assert.deepEqual(Bookings.priceLines({ text: 'Total: $73.25' }), ['Total: $73.25']);
  assert.deepEqual(Bookings.priceLines({ text: 'This class is no charge for members.' }), ['Price: no charge']);
  assert.deepEqual(Bookings.priceLines({ text: 'Book a table for two. No price listed.' }), ['Price: price not shown on this page']);
  assert.equal(Bookings.priceLines({ text: 'Nothing here' })[0], 'Price: price not shown on this page');
  const page = paymentPage({ text: paymentPage().text + '\nThis is a recurring subscription that renews every month. No refunds.' });
  assert.equal(Bookings.recurringWarn(page, 'Pay now'), BookingRules.WARNING_RECURRING);
  assert.equal(Bookings.recurringWarn(bookingPage({ title: 'Refundable booking' }), 'Book now'), BookingRules.WARNING_RECURRING);
  assert.equal(Bookings.recurringWarn(bookingPage(), 'Book now'), '');
  const b = Bookings.bookingApproval({
    page: bookingPage(),
    target: 'Book now',
    typed: [
      { label: 'Full name', value: 'Corbin Hale' },
      { label: 'Email', value: 'corbin@example.com' },
      { label: 'Phone', value: '555-0100' },
      { label: 'Date', value: '2027-01-15' },
      { label: 'Time', value: '10:30' },
      { label: 'Party size', value: '2' },
    ],
  });
  for (const line of ['Place: Harbor Bicycle Works - Booking', 'Page address: http://127.0.0.1:47068/book.html', 'Button: Book now', 'Date and time: 2027-01-15 at 10:30', 'Party size: 2', '- Full name: Corbin Hale', '- Email: corbin@example.com', '- Phone: 555-0100', 'Price: $65.00', 'Deposit: $20.00']) {
    assert.ok(b.detail.includes(line), `booking detail missing: ${line}`);
  }
  const noPrice = Bookings.bookingApproval({ page: bookingPage({ text: 'Book a repair slot' }), target: 'Book now', typed: [] });
  assert.ok(noPrice.detail.includes('Price: price not shown on this page'));
  const p = Bookings.paymentApproval({ page: paymentPage(), target: '', typed: [] });
  for (const line of ['Merchant: Cedar Lane Market', 'Item: Weekly grocery box', 'Amount: $42.50', 'Total: $46.69', 'Tax: $3.19', 'Fees: $1.00']) {
    assert.ok(p.detail.includes(line), `payment detail missing: ${line}`);
  }
  assert.equal(Bookings.isPaymentLike(paymentPage()), true);
  assert.equal(Bookings.isBookingAction({ action: 'click', target: 'Book now', page: bookingPage(), typed: [], reason: 'ordering or booking on the page' }), true);
  assert.equal(Bookings.isBookingAction({ action: 'click', target: 'Pay now', page: paymentPage(), typed: [], reason: 'paying or buying on the page' }), false);
  const handoff = Bookings.paymentHandoffDetail({ page: paymentPage(), target: '' });
  assert.ok(handoff.includes('no payment card saved'));
  assert.ok(handoff.includes('Total: $46.69'));
  assert.ok(handoff.includes('left the payment page open'));
});

test('piece 68 memory schema 7 stores My details, bookings and payments only without card secrets', () => {
  const t = tmpDirs();
  try {
    let now = 2000;
    const file = new Memory.MemoryFile(t.userData);
    const m = new Memory.MemoryService(file, { clock: () => now++ });
    assert.equal(Memory.SCHEMA_VERSION, 14);
    assert.equal(m.saveMyDetails({ name: 'Corbin Hale', email: 'corbin@example.com', phone: '555-0100' }).ok, true);
    assert.equal(m.myDetails().email, 'corbin@example.com');
    const b = m.addBooking({ place: 'Harbor Bicycle Works', dateTime: '2027-01-15 at 10:30', what: 'Confirm booking', pageUrl: 'http://127.0.0.1/book.html', price: 'Price: $65.00' });
    assert.equal(b.status, 'booked');
    assert.equal(m.updateBookingStatus(b.id, 'cancelled').status, 'cancelled');
    const p = m.addPayment({ merchant: 'Cedar Lane Market', item: 'Weekly grocery box', amount: '$42.50', total: '$46.69', last4: '4242', pageUrl: 'http://127.0.0.1/pay.html', number: '4242424242424242', cvc: '987', expiry: '12/28' });
    assert.equal(p.last4, '4242');
    assert.equal('number' in p, false);
    const disk = fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8');
    assert.equal(disk.includes('4242424242424242'), false);
    assert.equal(disk.includes('987'), false);
    assert.equal(JSON.parse(disk).schema, 14);
    assert.equal(m.bookings()[0].status, 'cancelled');
    assert.equal(m.payments()[0].merchant, 'Cedar Lane Market');
    const inc = new Memory.MemoryService(file, { incognito: () => true });
    assert.equal(inc.saveMyDetails({ name: 'X', email: 'x@example.com', phone: '1' }).ok, false);
    assert.deepEqual(inc.bookings(), []);
    assert.deepEqual(inc.payments(), []);
    assert.equal(inc.addPayment({ merchant: 'X', amount: '$1' }), null);
    assert.equal(JSON.stringify(JSON.parse(disk).payments).includes('4242424242424242'), false);
  } finally { t.cleanup(); }
});

test('piece 68 booking fill and click approval card shows typed values and exact price; deny cancels; approve records booking; cancel marks it cancelled', async () => {
  const t = tmpDirs();
  try {
    let allowBook = false;
    const ctx = makeRunner({ t, page: bookingPage(), approve: (d) => d.action === 'booking_confirm' && allowBook });
    ctx.memory.saveMyDetails({ name: 'Corbin Hale', email: 'corbin@example.com', phone: '555-0100', date: '2027-01-15', time: '10:30', partySize: '2' });
    const fill = await ctx.runner.run({ name: 'booking_fill', args: {} });
    assert.equal(fill.ok, true);
    assert.equal(ctx.calls.fillBooking, 1);
    assert.equal(ctx.runner.webActionLog.some((e) => e.line === 'filled booking details'), true);
    assert.ok(fill.text.includes('Corbin Hale'));
    const deny = await ctx.runner.run({ name: 'click', args: { target: 'Book now' } });
    assert.equal(deny.ok, false);
    assert.equal(deny.text, BookingRules.BOOKING_DENIED_LINE);
    assert.equal(ctx.memory.bookings().length, 0);
    const req = ctx.calls.approve.find((d) => d.action === 'booking_confirm');
    assert.ok(req);
    for (const line of ['Place: Harbor Bicycle Works - Booking', 'Page address: http://127.0.0.1:47068/book.html', 'Date and time: 2027-01-15 at 10:30', '- Full name: Corbin Hale', '- Email: corbin@example.com', 'Price: $65.00', 'Deposit: $20.00']) {
      assert.ok(req.detail.includes(line), `approval missing: ${line}`);
    }
    allowBook = true;
    const ok = await ctx.runner.run({ name: 'click', args: { target: 'Book now' } });
    assert.equal(ok.ok, true);
    const list = ctx.memory.bookings();
    assert.equal(list.length, 1);
    assert.equal(list[0].place, 'Harbor Bicycle Works - Booking');
    assert.equal(list[0].dateTime, '2027-01-15 at 10:30');
    assert.equal(list[0].status, 'booked');
    assert.ok(list[0].price.includes('Price: $65.00'));
    assert.ok(list[0].pageUrl.includes('/book.html'));
    const cancel = await ctx.runner.run({ name: 'click', args: { target: 'Cancel booking' } });
    assert.equal(cancel.ok, true);
    assert.equal(ctx.memory.bookings()[0].status, 'cancelled');
  } finally { t.cleanup(); }
});

test('piece 68 booking fill with no My details returns a plain line and fills nothing', async () => {
  const t = tmpDirs();
  try {
    const ctx = makeRunner({ t, page: bookingPage(), approve: () => true });
    const r = await ctx.runner.run({ name: 'booking_fill', args: {} });
    assert.equal(r.ok, false);
    assert.equal(r.text, BookingRules.BOOKING_NO_DETAILS);
    assert.equal(ctx.calls.fillBooking, 0);
  } finally { t.cleanup(); }
});

test('piece 68 payment with no card saved shows no payment card saved and hands off with the page left open', async () => {
  const t = tmpDirs();
  try {
    const ctx = makeRunner({ t, page: paymentPage(), approve: () => true });
    const r = await ctx.runner.run({ name: 'payment_use', args: {} });
    assert.equal(r.ok, true);
    assert.equal(r.handoff, true);
    const req = ctx.calls.approve[0];
    assert.equal(req.action, 'payment_handoff');
    assert.ok(req.detail.includes('no payment card saved'));
    assert.ok(req.detail.includes('Merchant: Cedar Lane Market'));
    assert.ok(req.detail.includes('Total: $46.69'));
    assert.equal(ctx.calls.fillPayment, 0);
    assert.equal(ctx.calls.handoff, 1);
    assert.equal(ctx.memory.payments().length, 0);
    assert.equal(ctx.runner.webActionLog.some((e) => e.line === 'no payment card saved'), true);
  } finally { t.cleanup(); }
});

test('piece 68 payment approve has fresh card with merchant and total, deny fills nothing, approve fills hidden and logs only hidden line', async () => {
  const t = tmpDirs();
  try {
    const secret = '4242424242424242';
    const cvc = '987';
    let useCalls = 0;
    const payment = {
      publicCard: () => ({ nameOnCard: 'Corbin Hale', last4: '4242', cardLine: 'Card: •••• 4242', nameLine: 'Name on card: Corbin Hale' }),
      use: async () => { useCalls++; return { ok: true, last4: '4242' }; },
    };
    const ctx = makeRunner({ t, page: paymentPage(), payment, approve: (d) => d.action === 'payment_use' && !ctx.deniedOnce ? (ctx.deniedOnce = true, false) : true });
    ctx.deniedOnce = false;
    const denied = await ctx.runner.run({ name: 'payment_use', args: {} });
    assert.equal(denied.ok, false);
    assert.equal(denied.denied, true);
    assert.equal(denied.text, BookingRules.PAYMENT_DENIED_LINE);
    assert.equal(useCalls, 0);
    assert.equal(ctx.memory.payments().length, 0);
    const req = ctx.calls.approve[0];
    assert.equal(req.action, 'payment_use');
    for (const line of ['Merchant: Cedar Lane Market', 'Item: Weekly grocery box', 'Amount: $42.50', 'Total: $46.69', 'Tax: $3.19', 'Fees: $1.00']) assert.ok(req.detail.includes(line));
    for (const secretBit of [secret, cvc, '12/28']) assert.equal(JSON.stringify(req).includes(secretBit), false);
    const ok = await ctx.runner.run({ name: 'payment_use', args: {} });
    assert.equal(ok.ok, true);
    assert.equal(useCalls, 1);
    assert.equal(ok.text.includes(secret), false);
    assert.equal(ok.text.includes(cvc), false);
    assert.equal(ok.text.includes('Filled payment details (hidden)'), true);
    assert.equal(ctx.runner.webActionLog.some((e) => e.line === 'filled payment details (hidden)'), true);
    assert.equal(JSON.stringify(ctx.runner.webActionLog).includes(secret), false);
    const rows = ctx.memory.payments();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].merchant, 'Cedar Lane Market');
    assert.equal(rows[0].amount, '$42.50');
    assert.equal(rows[0].total, '$46.69');
    assert.equal(rows[0].last4, '4242');
    assert.equal(rows[0].status, 'approved');
    const all = JSON.stringify(ctx.store.load());
    assert.equal(all.includes(secret), false);
    assert.equal(all.includes(cvc), false);
  } finally { t.cleanup(); }
});

test('piece 68 Abliterated blocks booking fill and payment use, and payment approvals are never auto-approved', async () => {
  const t = tmpDirs();
  try {
    let publicCalls = 0;
    const payment = { publicCard: () => { publicCalls++; return { last4: '4242' }; }, use: async () => ({ ok: false }) };
    const ctx = makeRunner({ t, page: paymentPage(), payment, approve: () => true, incognito: true });
    const pay = await ctx.runner.run({ name: 'payment_use', args: {} });
    assert.equal(pay.ok, false);
    assert.equal(publicCalls, 0);
    assert.equal(pay.text, BookingRules.PAYMENT_OFF);
    const book = await ctx.runner.run({ name: 'booking_fill', args: {} });
    assert.equal(book.ok, false);
    assert.equal(book.text, BookingRules.ABL_OFF_BODY);
    assert.equal(ctx.calls.fillBooking, 0);
    assert.equal(ctx.calls.fillPayment, 0);
    const risk = ApprovalInbox.ApprovalInboxRules.riskFor('payment_use', 'Approve payment');
    assert.equal(risk, 'high');
    const type = AutoReview.AutoReviewRules.actionTypeFor({ tool: 'payment_use', action: 'Approve payment' });
    assert.equal(type, 'payment');
    assert.equal(AutoReview.AutoReviewRules.isRestricted(type), true);
    assert.equal(AutoReview.AutoReviewRules.validate('Pay rule', 'payment', 'payment_use', 'approve', []), 'Payment, delete and public page publish rules can only auto-deny.');
  } finally { t.cleanup(); }
});

test('piece 68 stop list always covers payment fields and approvals redact typed card values', () => {
  const page = paymentPage();
  for (const label of ['Card number', 'Name on card', 'Cardholder name', 'CVV', 'CVC', 'Expiry', 'Security code']) {
    assert.equal(WebActions.stopReason('type_into', label, { page }), 'using a payment page');
  }
  assert.equal(WebActions.stopReason('type_into', 'Card number', { page: bookingPage() }), 'entering payment details');
  assert.equal(WebActions.stopReason('click', 'Submit', { page: bookingPage(), elementType: 'submit' }), 'submitting a form');
  const copy = WebActions.approvalDetails({
    action: 'click', target: 'Pay now', page, reason: 'paying or buying on the page',
    typed: [{ label: 'Card number', value: '4242424242424242' }, { label: 'CVC', value: '987' }, { label: 'Email', value: 'corbin@example.com' }],
  });
  assert.equal(copy.detail.includes('4242424242424242'), false);
  assert.equal(copy.detail.includes('987'), false);
  assert.ok(copy.detail.includes('Card number: (hidden)'));
  assert.ok(copy.detail.includes('CVC: (hidden)'));
  assert.ok(copy.detail.includes('Email: corbin@example.com'));
  assert.equal(Permissions.TOOL_NAMES.includes('booking_fill'), true);
  assert.equal(Permissions.TOOL_NAMES.includes('payment_use'), true);
});
