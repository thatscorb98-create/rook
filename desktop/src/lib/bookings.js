'use strict';
// Piece 68: bookings, saved My details, saved payment card and payment approvals.
// Same words and rules as the phone (Bookings.kt). No typed card value ever leaves
// this module's scripts, logs, approvals or exports.

const fs = require('node:fs');
const path = require('node:path');

const BookingRules = {
  // My details (plain fields, shown and edited in Settings).
  MY_DETAILS_TITLE: 'My details',
  MY_DETAILS_HELP: 'Fill this once. Rook uses it to fill booking and reservation forms. Plain fields you can edit any time.',
  MY_DETAILS_NAME: 'Full name',
  MY_DETAILS_EMAIL: 'Email',
  MY_DETAILS_PHONE: 'Phone',
  MY_DETAILS_DATE: 'Default date',
  MY_DETAILS_TIME: 'Default time',
  MY_DETAILS_PARTY: 'Party size',
  MY_DETAILS_SAVE: 'Save my details',
  MY_DETAILS_SAVED: 'My details saved.',
  MY_DETAILS_REQUIRED: 'My details need a full name, email and phone.',

  // Payment card (encrypted at rest like the Vault; only last 4 shown back).
  PAYMENT_TITLE: 'Payment card',
  PAYMENT_HELP: 'Save a card once for payment forms. It is encrypted like the Vault. Only the last 4 digits are shown; the full number, expiry and CVC are never shown back.',
  PAYMENT_NAME: 'Name on card',
  PAYMENT_NUMBER: 'Card number',
  PAYMENT_EXPIRY: 'Expiry',
  PAYMENT_CVC: 'CVC',
  PAYMENT_SAVE: 'Save payment card',
  PAYMENT_SAVED: 'Payment card saved.',
  PAYMENT_REQUIRED: 'Payment card needs name on card, card number, expiry and CVC.',
  PAYMENT_CARD_LINE: (last4) => `Card: •••• ${String(last4 || '')}`,
  PAYMENT_NAME_LINE: (name) => `Name on card: ${String(name || '').trim()}`,
  PAYMENT_NO_CARD: 'no payment card saved',
  PAYMENT_OFFER_LINE: 'no payment card saved',
  PAYMENT_HANDOFF: 'no payment card saved. I stopped and left the payment page open for you to pay yourself.',
  PAYMENT_FILLED_LINE: 'filled payment details (hidden)',
  PAYMENT_DENIED_LINE: "You said no, so I didn't fill the payment details.",
  PAYMENT_FILL_FAILED: 'Could not fill the payment details on this page.',
  PAYMENT_NOT_PAYMENT_PAGE: 'This page does not look like a payment page, so I did not fill a card.',
  PAYMENT_APPROVE: 'Approve payment',
  PAYMENT_HANDOFF_APPROVE: 'Leave page open',
  PAYMENT_OFF: 'Payment: off',
  PAYMENT_OFF_BODY: 'Abliterated mode: no payment card is read, filled or saved.',

  // Booking flow words.
  BOOKING_TOOL: 'booking_fill',
  PAYMENT_TOOL: 'payment_use',
  BOOKING_FILLED_LINE: 'filled booking details',
  BOOKING_NO_DETAILS: 'No saved My details yet. Add your details in Settings first.',
  BOOKING_NO_FIELDS: 'I did not find booking fields to fill on this page.',
  BOOKING_DENIED_LINE: "You said no, so I didn't book that.",
  BOOKING_CONFIRMED_LINE: (place) => `booked on ${String(place || 'the page').trim()}`,
  PRICE_NOT_SHOWN: 'price not shown on this page',
  NO_CHARGE: 'no charge',
  WARNING_RECURRING: 'Warning: the page mentions refund, subscription, renewal or recurring charges.',
  PAYMENT_APPROVAL_ACTION: 'Approve payment on a page',
  PAYMENT_HANDOFF_ACTION: 'no payment card saved',
  CANCEL_HANDOFF: "cancel this booking on the page, i'll wait",
  CANCEL_OPENED: 'Opened the booking page. Ask Rook in chat to cancel it, or cancel it yourself on the page.',

  // Screens.
  BOOKINGS_TITLE: 'Bookings',
  BOOKINGS_LEAD: 'What Rook booked with your approval. Open the page to cancel it.',
  BOOKINGS_EMPTY: 'No bookings yet. When Rook books something with your approval, it shows here.',
  CANCEL_BOOKING: 'Cancel this booking',
  STATUS_BOOKED: 'booked',
  STATUS_CANCELLED: 'cancelled',
  PAYMENTS_TITLE: 'Payments',
  PAYMENTS_LEAD: 'Payments you approved. Rook only filled the form; check the site for the final charge.',
  PAYMENTS_EMPTY: 'No payments yet. When you approve a payment card fill, it shows here.',
  PAYMENT_STATUS_APPROVED: 'approved',
  ABL_OFF: 'Bookings and payments: off',
  ABL_OFF_BODY: 'Abliterated mode: saved details and payment cards are off here. Nothing is read, written or filled.',
};

function clean(v, max = 160) {
  const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + '…';
}

function cleanMultiline(v, max = 2000) {
  const t = String(v == null ? '' : v).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length <= max ? t : t.slice(0, max - 1) + '…';
}

function normalizeDetails(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  return {
    name: clean(d.name != null ? d.name : d.fullName, 100),
    email: clean(d.email, 120),
    phone: clean(d.phone, 40),
    date: clean(d.date, 40),
    time: clean(d.time, 20),
    partySize: clean(d.partySize != null ? d.partySize : d.party, 10),
  };
}

function validDetails(raw) {
  const d = normalizeDetails(raw);
  if (!d.name || !d.email || !d.phone) return { ok: false, error: BookingRules.MY_DETAILS_REQUIRED, details: d };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return { ok: false, error: BookingRules.MY_DETAILS_REQUIRED, details: d };
  return { ok: true, details: d };
}

function normalizeExpiry(raw) {
  const t = String(raw || '').trim().replace(/\s+/g, '');
  let m = /^(\d{1,2})\/(\d{2}|\d{4})$/.exec(t);
  if (!m) m = /^(\d{1,2})-(\d{2}|\d{4})$/.exec(t);
  if (!m) return null;
  const month = Number(m[1]);
  if (month < 1 || month > 12) return null;
  return `${String(month).padStart(2, '0')}/${m[2]}`;
}

function validateCard(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const nameOnCard = clean(d.nameOnCard != null ? d.nameOnCard : d.name, 80);
  const digits = String(d.number != null ? d.number : (d.cardNumber != null ? d.cardNumber : '')).replace(/[^\d]/g, '');
  const expiry = normalizeExpiry(d.expiry);
  const cvc = String(d.cvc != null ? d.cvc : '').replace(/[^\d]/g, '');
  if (!nameOnCard || digits.length < 12 || digits.length > 19 || !expiry || cvc.length < 3 || cvc.length > 4) {
    return { ok: false, error: BookingRules.PAYMENT_REQUIRED };
  }
  return {
    ok: true,
    card: { nameOnCard, number: digits, expiry, cvc, last4: digits.slice(-4) },
  };
}

function publicCard(card) {
  if (!card || !card.last4) return null;
  return {
    nameOnCard: clean(card.nameOnCard, 80),
    last4: String(card.last4),
    cardLine: BookingRules.PAYMENT_CARD_LINE(card.last4),
    nameLine: BookingRules.PAYMENT_NAME_LINE(card.nameOnCard),
  };
}

/** Encrypted payment card file. Plain number, expiry and CVC never touch disk. */
class PaymentCardStore {
  constructor({ file, cipher, clock = () => Date.now() } = {}) {
    this.file = file;
    this.cipher = cipher;
    this.clock = clock;
  }
  available() {
    try { return !!(this.cipher && this.cipher.available()); } catch (e) { return false; }
  }
  _read() {
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { return {}; }
  }
  _write(o) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(o, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }
  hasCard() {
    if (!this.available()) return false;
    const o = this._read();
    return typeof o.cardEnc === 'string' && !!o.cardEnc;
  }
  set(raw) {
    const v = validateCard(raw);
    if (!v.ok) return v;
    if (!this.available()) return { ok: false, error: 'Payment card encryption is unavailable on this machine. Nothing was stored.' };
    this._write({ version: 1, cardEnc: this.cipher.encrypt(JSON.stringify(v.card)), updatedAt: this.clock() });
    return { ok: true, card: publicCard(v.card), message: BookingRules.PAYMENT_SAVED };
  }
  /** Decrypts inside the main process only for an approved page fill. Returns null when unavailable. */
  card() {
    if (!this.hasCard()) return null;
    try {
      const plain = this.cipher.decrypt(this._read().cardEnc);
      const o = JSON.parse(plain);
      if (!o || !o.number || !o.last4) return null;
      return o;
    } catch (e) { return null; }
  }
  publicCard() {
    const c = this.card();
    return c ? publicCard(c) : null;
  }
  clear() {
    try { fs.unlinkSync(this.file); } catch (e) { /* already gone */ }
    return { ok: true };
  }
}

function pageText(page) {
  const p = page || {};
  return cleanMultiline(p.text || '', 8000);
}

function parseLabeled(text) {
  const out = { merchant: [], item: [], amount: [], price: [], deposit: [], tax: [], fee: [], total: [] };
  const groups = [
    ['merchant', /^(merchant|seller|pay to|business)$/i],
    ['item', /^(item|service|description)$/i],
    ['amount', /^(amount|subtotal)$/i],
    ['price', /^(price)$/i],
    ['deposit', /^(deposit)$/i],
    ['tax', /^(tax|taxes)$/i],
    ['fee', /^(fee|fees|service fee|booking fee|reservation fee|processing fee)$/i],
    ['total', /^(total|total due|order total|grand total|amount due)$/i],
  ];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    // A line can hold more than one "Label: value" pair. Split before the next known label.
    const parts = line.split(/\s+(?=(?:merchant|seller|pay to|business|item|service|description|amount|subtotal|price|deposit|tax|taxes|fee|fees|total|total due|order total|grand total|amount due)\s*[:\-])/i);
    for (const part of parts) {
      const m = /^([A-Za-z][A-Za-z ]{1,28}?)\s*[:\-]\s*(.+)$/.exec(part.trim());
      if (!m) continue;
      const key = m[1].trim().toLowerCase();
      const val = clean(m[2], 120);
      if (!val) continue;
      for (const [name, re] of groups) {
        if (re.test(key)) { out[name].push(val); break; }
      }
    }
  }
  return out;
}

const CURRENCY_RE = /(?:[$€£]\s?\d[\d,]*(?:\.\d{2})?|\d[\d,]*(?:\.\d{2})?\s?(?:USD|EUR|GBP))/i;
const NO_CHARGE_RE = /\b(?:no charge|no cost|free of charge)\b|(?:[$€£]\s?0(?:\.00)?)\b/i;

function firstValue(list) { return list && list.length ? list[0] : ''; }

/** Exact price lines found on the page. Never guesses when no price is shown. */
function priceLines(page) {
  const text = pageText(page);
  const p = parseLabeled(text);
  const lines = [];
  const add = (label, v) => {
    const val = clean(v, 80);
    if (!val) return;
    const line = `${label}: ${val}`;
    if (!lines.includes(line)) lines.push(line);
  };
  add('Price', firstValue(p.amount) || firstValue(p.price));
  add('Deposit', firstValue(p.deposit));
  add('Total', firstValue(p.total));
  if (lines.length) return lines.slice(0, 4);
  if (NO_CHARGE_RE.test(text)) return [`Price: ${BookingRules.NO_CHARGE}`];
  const m = CURRENCY_RE.exec(text);
  if (m) return [`Price: ${clean(m[0], 60)}`];
  return [`Price: ${BookingRules.PRICE_NOT_SHOWN}`];
}

function merchantFor(page) {
  const p = page || {};
  const parsed = parseLabeled(pageText(p));
  return firstValue(parsed.merchant) || clean(p.title || '', 120) || hostOf(p.url) || 'this page';
}

function itemFor(page, target) {
  const p = page || {};
  const parsed = parseLabeled(pageText(p));
  return firstValue(parsed.item) || clean(p.title || target || '', 120) || 'this item';
}

function summaryForPage(page, target) {
  const p = page || {};
  const parsed = parseLabeled(pageText(p));
  const merchant = merchantFor(p);
  const item = itemFor(p, target);
  const amountVal = firstValue(parsed.amount) || firstValue(parsed.price) || firstValue(parsed.total);
  let amount = amountVal ? clean(amountVal, 80) : '';
  if (!amount) {
    if (NO_CHARGE_RE.test(pageText(p))) amount = BookingRules.NO_CHARGE;
    else amount = BookingRules.PRICE_NOT_SHOWN;
  }
  const total = firstValue(parsed.total) ? clean(firstValue(parsed.total), 80) : '';
  const tax = firstValue(parsed.tax) ? clean(firstValue(parsed.tax), 80) : '';
  const fee = firstValue(parsed.fee) ? clean(firstValue(parsed.fee), 80) : '';
  return { merchant, item, amount, total, tax, fee };
}

function recurringWarn(page, target, typed = []) {
  const p = page || {};
  const bits = [p.title, p.text, ...(Array.isArray(p.buttons) ? p.buttons : []), target, ...(Array.isArray(typed) ? typed.map((x) => x && x.label) : [])];
  const text = bits.map((x) => String(x || '')).join('\n');
  const hit = /\b(?:refund(?:s|able|ed|ing)?|non-?refundable|subscription(?:s)?|renew(?:s|al|ed|ing)?|auto-?renew(?:s|al|ed|ing)?|recurring|recurrence|recur(?:s|red|ring)?)\b/i.test(text);
  return hit ? BookingRules.WARNING_RECURRING : '';
}

function isPaymentLike(page) {
  const p = page || {};
  const url = String(p.url || '').toLowerCase();
  const title = String(p.title || '').toLowerCase();
  const text = String(p.text || '').toLowerCase();
  if (/\/(?:pay|payment|payments|checkout|billing|card|pay-now|make-payment)(?:[/?#.-]|$)/i.test(url)) return true;
  if (/\b(?:payment|checkout|billing|pay now|card details|credit card|debit card|pay securely)\b/i.test(title)) return true;
  if (/\b(?:payment page|card number|credit card|debit card|cvv|billing address|pay securely)\b/i.test(text)) return true;
  return false;
}

function isBookingAction({ action, target, page, typed = [], reason = '' } = {}) {
  if (String(action || '') !== 'click') return false;
  const p = page || {};
  if (isPaymentLike(p)) return false;
  const t = String(target || '');
  const targetBooking = /\b(?:book|booking|reserve|reservation|appointment|schedule)\b/i.test(t) || /\bconfirm\b/i.test(t);
  const pageBooking = /\b(?:book|booking|reserve|reservation|appointment|party size|guests?)\b/i.test(`${p.title || ''}\n${p.text || ''}\n${p.url || ''}`);
  const typedBooking = (Array.isArray(typed) ? typed : []).some((v) => /\b(?:date|day|time|party|guests?|people|size)\b/i.test(String((v && v.label) || '')));
  const whyBooking = /\b(?:ordering|booking|confirming|submitting)\b/i.test(String(reason || ''));
  return (targetBooking && (pageBooking || whyBooking || typedBooking)) || (typedBooking && pageBooking);
}

function typedValueLines(typed) {
  const vals = Array.isArray(typed) ? typed.filter((v) => v && String(v.value == null ? '' : v.value).length) : [];
  if (!vals.length) return ['Values typed by the bot: none'];
  const lines = ['Values typed by the bot:'];
  for (const v of vals) lines.push(`- ${clean(v.label || 'Field', 60)}: ${sensitiveLabel(v.label) ? '(hidden)' : clean(v.value, 180)}`);
  return lines;
}

function sensitiveLabel(label) {
  return /\b(?:card number|name on card|cardholder|card holder|credit card|debit card|cvv|cvc|security code|expiry|expiration|exp date|billing)\b/i.test(String(label || ''));
}

function siteNameFor(page) {
  const p = page || {};
  return clean(p.title || '', 120) || hostOf(p.url) || 'this page';
}

function hostOf(url) {
  try {
    const u = new URL(/^https?:\/\//i.test(String(url || '')) ? String(url) : 'https://' + String(url || ''));
    return (u.hostname || '').replace(/^www\./i, '');
  } catch (e) { return ''; }
}

function bookingApproval({ page, target, typed = [] } = {}) {
  const p = page || {};
  const place = siteNameFor(p);
  const address = clean(p.url || '(no address)', 300);
  const vals = Array.isArray(typed) ? typed : [];
  const findBy = (re) => {
    const hit = vals.find((v) => v && re.test(String(v.label || '')) && String(v.value || '').trim());
    return hit ? clean(hit.value, 80) : '';
  };
  const date = findBy(/\b(?:date|day|when|arrival)\b/i);
  const time = findBy(/\b(?:time|hour)\b/i);
  const party = findBy(/\b(?:party|guests?|people|attendees|pax|size)\b/i);
  const lines = [];
  lines.push(`Place: ${place}`);
  lines.push(`Page address: ${address}`);
  lines.push(`Button: ${clean(target || '(unnamed button)', 120)}`);
  if (date || time) {
    lines.push(`Date and time: ${date || 'date not chosen'}${time ? ' at ' + time : ''}`);
  } else {
    lines.push(`Item: ${place}`);
  }
  if (party) lines.push(`Party size: ${party}`);
  for (const l of typedValueLines(vals)) lines.push(l);
  for (const l of priceLines(p)) lines.push(l);
  const warn = recurringWarn(p, target, vals);
  if (warn) lines.push(warn);
  const when = date || time ? `${date || ''}${time ? ' at ' + time : ''}`.trim() : place;
  return { detail: lines.join('\n'), place, dateTime: when, what: `Confirm booking on ${place}`, title: place };
}

function paymentApproval({ page, target, typed = [] } = {}) {
  const p = page || {};
  const s = summaryForPage(p, target);
  const lines = [];
  lines.push(`Merchant: ${s.merchant}`);
  lines.push(`Item: ${s.item}`);
  lines.push(`Amount: ${s.amount}`);
  if (s.total) lines.push(`Total: ${s.total}`);
  if (s.tax) lines.push(`Tax: ${s.tax}`);
  if (s.fee) lines.push(`Fees: ${s.fee}`);
  lines.push(`Page: ${clean(p.title || 'this page', 120)}`);
  lines.push(`Page address: ${clean(p.url || '(no address)', 300)}`);
  const warn = recurringWarn(p, target, typed);
  if (warn) lines.push(warn);
  return {
    ...s,
    detail: lines.join('\n'),
    what: `Approve payment to ${s.merchant}`,
    title: s.merchant,
  };
}

function paymentHandoffDetail({ page, target } = {}) {
  const p = page || {};
  const s = summaryForPage(p, target);
  const lines = [];
  lines.push(`Merchant: ${s.merchant}`);
  lines.push(`Item: ${s.item}`);
  lines.push(`Amount: ${s.amount}`);
  if (s.total) lines.push(`Total: ${s.total}`);
  lines.push(`Page address: ${clean(p.url || '(no address)', 300)}`);
  lines.push(BookingRules.PAYMENT_NO_CARD);
  lines.push('Rook stopped and left the payment page open for you. Finish the payment yourself on the page.');
  return lines.join('\n');
}

function fillBookingScript(raw) {
  const d = normalizeDetails(raw);
  const payload = JSON.stringify(d);
  return `(function(details){try{
    var clean=function(s){return String(s==null?'':s).replace(/\\s+/g,' ').trim();};
    var vis=function(e){try{var r=e.getBoundingClientRect();var s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}catch(x){return false;}};
    var labelFor=function(el){
      if(el.id){try{var l=document.querySelector('label[for="'+CSS.escape(el.id)+'"]');if(l){var t=clean(l.innerText||l.textContent);if(t)return t;}}catch(e){}}
      var anc=el.closest?el.closest('label'):null;if(anc){var at=clean(anc.innerText||anc.textContent);if(at)return at;}
      var lb=el.getAttribute&&el.getAttribute('aria-labelledby');
      if(lb){var parts=lb.split(/\\s+/).map(function(id){var n=document.getElementById(id);return n?clean(n.innerText||n.textContent):'';}).filter(Boolean);if(parts.length)return parts.join(' ');}
      return '';
    };
    var setv=function(el,v){try{el.focus();var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;var desc=Object.getOwnPropertyDescriptor(proto,'value');if(desc&&desc.set)desc.set.call(el,v);else el.value=v;}catch(x){el.value=v;}el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
    var els=Array.prototype.slice.call(document.querySelectorAll('input,select,textarea'));
    var filled=[];var used={};
    for(var i=0;i<els.length;i++){
      var el=els[i];if(!vis(el)||el.disabled||el.readOnly)continue;
      var type=(el.getAttribute('type')||el.type||'text').toLowerCase();
      if(['hidden','password','file','checkbox','radio','submit','button','image','reset'].indexOf(type)>=0)continue;
      var desc=[labelFor(el),el.getAttribute('aria-label')||'',el.getAttribute('placeholder')||'',el.getAttribute('name')||'',el.id||'',el.getAttribute('autocomplete')||''].join(' ').toLowerCase();
      var kind='';
      if(type==='email'||/\\b(email|e-mail)\\b/.test(desc))kind='email';
      else if(type==='tel'||/\\b(phone|mobile|telephone|tel)\\b/.test(desc))kind='phone';
      else if(type==='date'||/\\b(date|day|when|reservation date|booking date|arrival date)\\b/.test(desc))kind='date';
      else if(type==='time'||/\\b(time|hour|booking time|arrival time)\\b/.test(desc))kind='time';
      else if(/\\b(party|party size|guests?|people|attendees|pax)\\b/.test(desc))kind='partySize';
      else if(/\\b(full name|your name|guest name|customer name|^name$|name)\\b/.test(desc)&&!/\\b(company|business|restaurant|card|user|email|phone|date|time|party|search)\\b/.test(desc))kind='name';
      if(!kind||!details[kind]||used[kind])continue;
      var value=details[kind];
      if(el.tagName==='SELECT'){
        var opts=Array.prototype.slice.call(el.options||[]);
        var want=clean(value).toLowerCase();
        var pick=opts.filter(function(o){return clean(o.textContent).toLowerCase()===want;})[0]||opts.filter(function(o){var t=clean(o.textContent).toLowerCase();return t===want+' guests'||t===want+' people'||t.indexOf(want)===0||String(o.value)===want;})[0];
        if(!pick)continue;
        el.value=pick.value;pick.selected=true;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
        filled.push({label:labelFor(el)||clean(pick.textContent),value:clean(pick.textContent)});
      } else {
        setv(el,value);
        filled.push({label:labelFor(el)||el.getAttribute('name')||el.id||kind,value:value});
      }
      used[kind]=true;
    }
    return JSON.stringify({ok:true,filled:filled});
  }catch(e){return JSON.stringify({ok:false,filled:[],error:'could not fill the booking form'});}})(${payload})`;
}

function fillPaymentScript(card) {
  const c = card || {};
  const payload = JSON.stringify({ number: String(c.number || ''), expiry: String(c.expiry || ''), cvc: String(c.cvc || ''), nameOnCard: String(c.nameOnCard || '') });
  return `(function(card){try{
    var clean=function(s){return String(s==null?'':s).replace(/\\s+/g,' ').trim();};
    var vis=function(e){try{var r=e.getBoundingClientRect();var s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}catch(x){return false;}};
    var labelFor=function(el){
      if(el.id){try{var l=document.querySelector('label[for="'+CSS.escape(el.id)+'"]');if(l){var t=clean(l.innerText||l.textContent);if(t)return t;}}catch(e){}}
      var anc=el.closest?el.closest('label'):null;if(anc){var at=clean(anc.innerText||anc.textContent);if(at)return at;}
      var lb=el.getAttribute&&el.getAttribute('aria-labelledby');
      if(lb){var parts=lb.split(/\\s+/).map(function(id){var n=document.getElementById(id);return n?clean(n.innerText||n.textContent):'';}).filter(Boolean);if(parts.length)return parts.join(' ');}
      return '';
    };
    var setv=function(el,v){try{el.focus();var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;var desc=Object.getOwnPropertyDescriptor(proto,'value');if(desc&&desc.set)desc.set.call(el,v);else el.value=v;}catch(x){el.value=v;}el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
    var els=Array.prototype.slice.call(document.querySelectorAll('input'));
    var filled=[];var used={};
    for(var i=0;i<els.length;i++){
      var el=els[i];if(!vis(el)||el.disabled||el.readOnly)continue;
      var type=(el.getAttribute('type')||el.type||'text').toLowerCase();
      if(['hidden','password','file','checkbox','radio','submit','button','image','reset'].indexOf(type)>=0)continue;
      var desc=[labelFor(el),el.getAttribute('aria-label')||'',el.getAttribute('placeholder')||'',el.getAttribute('name')||'',el.id||'',el.getAttribute('autocomplete')||''].join(' ').toLowerCase();
      var kind='';
      if(/\\b(cvc|cvv|cvc2|security code|cvv code|card security)\\b/.test(desc))kind='cvc';
      else if(/\\b(expiry|expiration|exp date|expiration date|exp month|exp year|mm\\/yy|mm\\/yyyy|valid thru)\\b/.test(desc)||/\\bexp\\b/.test(desc))kind='expiry';
      else if(/\\b(name on card|cardholder|card holder|name on account|cc-name)\\b/.test(desc)||/\\bcc-name\\b/.test(desc))kind='nameOnCard';
      else if(/\\b(card number|card no|credit card|debit card|cc-number|cardnumber|card_number|card-number)\\b/.test(desc)||/\\bcc-number\\b/.test(desc)||(/(^|[^a-z])(ccnum|cardnum|card_number)([^a-z]|$)/.test(desc)))kind='number';
      if(!kind||!card[kind]||used[kind])continue;
      setv(el,String(card[kind]));
      filled.push(kind==='number'?'Card number':kind==='nameOnCard'?'Name on card':kind==='expiry'?'Expiry':'CVC');
      used[kind]=true;
    }
    return JSON.stringify({ok:true,filled:filled});
  }catch(e){return JSON.stringify({ok:false,filled:[],error:'could not fill the payment form'});}})(${payload})`;
}

module.exports = {
  BookingRules, normalizeDetails, validDetails, normalizeExpiry, validateCard, publicCard, PaymentCardStore,
  parseLabeled, priceLines, summaryForPage, recurringWarn, isPaymentLike, isBookingAction,
  bookingApproval, paymentApproval, paymentHandoffDetail, fillBookingScript, fillPaymentScript,
  sensitiveLabel, clean, cleanMultiline, hostOf,
};
