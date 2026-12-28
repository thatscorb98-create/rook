'use strict';
// Piece 66: web actions on a real page, with one stop line before anything goes out.
// Mirrors app/src/main/java/com/corbin/pocketagent/WebActions.kt (same words and order).

const Bookings = require('./bookings');

const LOCATOR_ORDER = ['label', 'aria-label', 'placeholder', 'name', 'id', 'css'];
const DANGER_WORDS = ['pay', 'buy', 'submit', 'send', 'order', 'book', 'confirm', 'delete', 'unsubscribe', 'post'];
const ACTIONS = ['click', 'type_into', 'select_option', 'toggle_checkbox', 'scroll', 'wait_for', 'go_back', 'read_page', 'describe_screen', 'screenshot'];
const WEB_TOOLS = ['open_url', 'read_page', 'describe_screen', 'click', 'type_into', 'select_option', 'toggle_checkbox', 'scroll', 'wait_for', 'go_back', 'screenshot'];

const SIGN_IN_PROMPT = "i need you to sign in, i'll wait";
const SIGN_IN_DONE = "I'm done";
const SIGN_IN_CONTINUE = "thanks. i'll carry on from here.";
const PAYMENT_PAGE_LINE = 'This looks like a payment page, so I stopped before anything goes out.';

const NOT_FOUND = (what) => `i couldn't find ${what || 'that'} on that page`;
const MANY_MATCH = (what) => `i found more than one ${what || 'match'} on that page, so i didn't pick one`;
const CAPTCHA_LINE = "the page wants a captcha or bot check, so i stopped and didn't try to get around it.";
const BLOCKED_PAGE_LINE = "the page refused or blocked the request, so i stopped here.";

function clean(s, max = 160) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + '…';
}

function norm(s) {
  return clean(s, 200).toLowerCase();
}

function looksLikeCss(value) {
  const v = String(value || '').trim();
  if (!v) return false;
  return /^[#.[>]/.test(v) || /[#.[>+~]/.test(v) && /^[a-z0-9_-]+$/i.test(v) === false;
}

/** Friendly name for chat. Never show a raw selector, URL query or JSON. */
function friendly(value, fallback = 'that') {
  const v = clean(value, 60);
  if (!v) return fallback;
  if (looksLikeCss(v)) return fallback;
  if (/^https?:\/\//i.test(v)) return 'the page';
  return v;
}

function pageNameFromUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'page';
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    const seg = u.pathname.split('/').filter(Boolean)[0] || '';
    const slug = decodeURIComponent(seg).replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_]+/g, ' ').trim();
    if (slug && slug.length <= 32) return slug;
    return (u.hostname || 'page').replace(/^www\./i, '').split('.')[0] || 'page';
  } catch (e) {
    return 'page';
  }
}

function isPaymentPage(page) {
  const p = page || {};
  const url = String(p.url || '').toLowerCase();
  const title = String(p.title || '').toLowerCase();
  const text = String(p.text || '').toLowerCase();
  if (/\/(?:pay|payment|payments|checkout|billing|card|pay-now|make-payment)(?:[\/?#.-]|$)/i.test(url)) return true;
  if (/\b(?:payment|checkout|billing|pay now|card details|credit card|debit card|pay securely)\b/i.test(title)) return true;
  if (/\b(?:payment page|card number|credit card|debit card|cvv|billing address|pay securely)\b/i.test(text)) return true;
  return false;
}

function isCaptchaPage(page) {
  const p = page || {};
  const text = String(p.text || '').toLowerCase();
  const url = String(p.url || '').toLowerCase();
  if (p.hasCaptcha) return true;
  if (/\b(?:captcha|recaptcha|hcaptcha|i'?m not a robot|verify you are human|bot check|are you a robot|cloudflare)\b/i.test(text)) return true;
  return /\/(?:captcha|challenge)(?:[\/?#.-]|$)/i.test(url);
}

function dangerWordsIn(text) {
  const s = String(text || '').toLowerCase();
  const out = [];
  for (const w of DANGER_WORDS) {
    if (new RegExp(`\\b${w}\\b`, 'i').test(s)) out.push(w);
  }
  return out;
}

function dangerReasonForWord(word) {
  switch (word) {
    case 'pay':
    case 'buy':
      return 'paying or buying on the page';
    case 'submit':
      return 'submitting a form';
    case 'send':
      return 'sending a message or email';
    case 'order':
    case 'book':
      return 'ordering or booking on the page';
    case 'delete':
    case 'unsubscribe':
      return 'deleting data or unsubscribing';
    case 'confirm':
    case 'post':
      return 'confirming or posting on the page';
    default:
      return '';
  }
}

/**
 * Returns the plain reason the action must stop for approval, or '' when it may run.
 * actionDetail: { elementType, inForm, href, fieldLabel, value, page }
 */
function stopReason(action, target, detail = {}) {
  const act = String(action || '').trim();
  const what = String(target || '');
  const d = detail || {};
  const page = d.page || {};
  if (act === 'open_url') {
    const url = String(what || d.url || '');
    if (isPaymentPage({ url })) return 'entering a payment page';
    return '';
  }
  if (act === 'click') {
    const words = dangerWordsIn(what) || [];
    if (words.length) return dangerReasonForWord(words[0]);
    const type = String(d.elementType || '').toLowerCase();
    if (type === 'submit') return 'submitting a form';
    if (d.href && isPaymentPage({ url: d.href })) return 'entering a payment page';
    if (isPaymentPage(page)) return 'using a payment page';
    if (d.inForm && (type === 'button' || type === 'submit' || !type)) {
      // A plain button inside a form may submit it. Stop so Corbin sees the exact button.
      return 'submitting a form';
    }
    return '';
  }
  if (act === 'type_into' || act === 'select_option' || act === 'toggle_checkbox') {
    const label = String(what || '');
    if (isPaymentPage(page)) return 'using a payment page';
    if (/\b(?:card number|credit card|debit card|name on card|cardholder|card holder|cvv|cvc|security code|expiry|expiration|exp date|billing)\b/i.test(label)) return 'entering payment details';
    const words = dangerWordsIn(label);
    if (words.length) return dangerReasonForWord(words[0]);
    return '';
  }
  return '';
}

function requiresApproval(action, target, detail = {}) {
  return stopReason(action, target, detail) !== '';
}

function yellowFlagReason(action, target, detail = {}) {
  return stopReason(action, target, detail);
}

/** Clean approval card text. No JSON, no selectors, no paths. */
function approvalDetails({ action, target, page, typed = [], reason = '', actionLine = '' }) {
  const p = page || {};
  const title = clean(p.title || 'this page', 120);
  const address = clean(p.url || '', 300);
  const button = clean(target || '', 120);
  const lines = [];
  lines.push(`Page: ${title}`);
  lines.push(`Address: ${address || '(no address)'}`);
  if (actionLine) lines.push(`Action: ${clean(actionLine, 160)}`);
  else if (action === 'click') lines.push(`Button: ${button || '(unnamed button)'}`);
  else if (action === 'open_url') lines.push(`Button: Open the payment page`);
  else lines.push(`Action: ${action === 'type_into' ? 'Type into' : action === 'select_option' ? 'Choose an option in' : action === 'toggle_checkbox' ? 'Tick' : 'Use'} ${button || 'the page'}`);
  if (reason) lines.push(`Why it waits: ${clean(reason, 120)}`);
  const vals = Array.isArray(typed) ? typed.filter((v) => v && String(v.value || '').length) : [];
  if (vals.length) {
    lines.push('Values typed by the bot:');
    for (const v of vals) {
      const secret = Bookings.sensitiveLabel(v.label);
      lines.push(`- ${clean(v.label || 'Field', 60)}: ${secret ? '(hidden)' : clean(v.value, 180)}`);
    }
  } else {
    lines.push('Values typed by the bot: none');
  }
  const what = action === 'click'
    ? `Click "${button || 'button'}" on ${title}`
    : action === 'open_url'
      ? `Open the payment page on ${title}`
      : `Use "${button || 'the page'}" on ${title}`;
  return { title, address, button, actionLine: what, detail: lines.join('\n'), what, reason };
}

function signInNeeded(page) {
  const p = page || {};
  if (typeof p.hasPassword === 'boolean' && p.hasPassword) return true;
  return false;
}

/** Person-voice narration in the chat. Never a raw selector or URL. */
function narration(action, args = {}, info = {}) {
  const a = args || {};
  switch (String(action || '').trim()) {
    case 'open_url': return `opening the ${pageNameFromUrl(a.url || info.url || '')} page`;
    case 'read_page':
    case 'describe_screen': return "reading what's on the screen now";
    case 'click': {
      const label = friendly(info.label || a.target || a.text, 'the button');
      return `tapping ${label}`;
    }
    case 'type_into': {
      const label = friendly(info.label || a.field || a.name, 'the box');
      if (/\bemail\b/i.test(label)) return 'typing your email';
      if (/\bname\b/i.test(label)) return `typing your name in the ${label.toLowerCase()} box`;
      return `typing in the ${label.toLowerCase()} box`;
    }
    case 'select_option': {
      const label = friendly(info.label || a.field || a.name, 'the option');
      return `picking ${friendly(a.option || a.value || a.text, 'an option')} in ${label}`;
    }
    case 'toggle_checkbox': {
      const label = friendly(info.label || a.field || a.name, 'the box');
      const on = a.checked === false || a.tick === false ? 'unticking' : 'ticking';
      return `${on} ${label}`;
    }
    case 'scroll': {
      const d = String(a.direction || 'down').toLowerCase();
      return d === 'up' || d === 'top' ? 'scrolling up the page' : 'scrolling down the page';
    }
    case 'wait_for': return a.text ? `waiting for "${clean(a.text, 40)}" to appear` : 'waiting a moment for the page';
    case 'go_back': return 'going back a page';
    case 'screenshot': return 'taking a fresh look at the page';
    default: return 'working on the page';
  }
}

function actionLogLine(action, ok, text, info = {}) {
  const stamp = new Date().toISOString();
  const line = clean(text || '', 220);
  return { at: stamp, action: String(action || ''), ok: !!ok, line, label: clean((info && info.label) || friendly((info && info.args && (info.args.target || info.args.field)) || '', ''), 80) };
}

function resultLine(action, ok, text) {
  const raw = String(text || '');
  if (!ok) return raw.startsWith('Error:') ? raw : raw;
  switch (String(action || '')) {
    case 'open_url': {
      const m = /Title:\s*([^\n]+)/i.exec(raw);
      return `Page loaded${m && m[1] ? ': ' + clean(m[1], 44) : ''}`;
    }
    case 'read_page':
    case 'describe_screen': return 'Read what is on the screen now';
    case 'click': {
      const m = /Clicked "([^"]+)"/i.exec(raw);
      return m ? `Tapped ${clean(m[1], 44)}` : 'Tapped the element';
    }
    case 'type_into': {
      const m = /Typed into ([^.]+)/i.exec(raw);
      return m ? `Typed in ${clean(m[1], 44)}` : 'Typed in the field';
    }
    case 'select_option': return 'Picked the option';
    case 'toggle_checkbox': return 'Ticked the box';
    case 'scroll': return 'Scrolled the page';
    case 'wait_for': return 'The page was ready';
    case 'go_back': return 'Went back a page';
    case 'screenshot': return 'Took a fresh screenshot of the page';
    default: return 'Done';
  }
}


/**
 * Picks one candidate using the fixed preference order:
 * visible label text -> aria label -> placeholder -> name -> id -> CSS selector.
 * Returns { found, many?, candidate?, tier? }. Never guesses a position.
 */
function pickLocator(candidates, locator) {
  const list = Array.isArray(candidates) ? candidates.filter((c) => c && c.visible !== false) : [];
  const want = norm(locator);
  if (!want) return { found: false };
  const tiers = [
    ['label', (c) => c.label],
    ['aria-label', (c) => c.aria],
    ['placeholder', (c) => c.placeholder],
    ['name', (c) => c.name],
    ['id', (c) => c.id],
    ['css', null],
  ];
  for (const [tier, getter] of tiers) {
    let hits;
    if (tier === 'css') {
      hits = list.filter((c) => c.cssMatch === true);
    } else {
      hits = list.filter((c) => {
        const v = getter(c);
        return v != null && norm(v) === want;
      });
    }
    if (hits.length === 1) return { found: true, candidate: hits[0], tier };
    if (hits.length > 1) return { found: true, many: true, matches: hits, tier };
  }
  return { found: false };
}

function formatReadPage(page) {
  const p = page || {};
  const lines = [];
  lines.push(`URL: ${p.url || ''}`);
  lines.push(`Title: ${p.title || ''}`);
  const text = cleanTextBlock(p.text || '').slice(0, 2400);
  lines.push('Visible text:');
  lines.push(text || '(the page has no visible text)');
  if (Array.isArray(p.fields) && p.fields.length) {
    lines.push('Fields:');
    for (const f of p.fields) {
      const bits = [];
      if (f.label) bits.push(`label "${clean(f.label, 60)}"`);
      if (f.placeholder) bits.push(`placeholder "${clean(f.placeholder, 60)}"`);
      if (f.name) bits.push(`name "${clean(f.name, 40)}"`);
      if (f.id) bits.push(`id "${clean(f.id, 40)}"`);
      if (f.type) bits.push(`type ${f.type}`);
      if (f.type === 'checkbox' || f.type === 'radio') bits.push(f.checked ? 'ticked' : 'not ticked');
      else if (f.value && f.type !== 'password') bits.push(`value "${clean(f.value, 40)}"`);
      lines.push('- ' + bits.join(', '));
    }
  }
  if (Array.isArray(p.buttons) && p.buttons.length) {
    lines.push('Buttons:');
    for (const b of p.buttons.slice(0, 20)) lines.push('- ' + clean(b, 80));
  }
  if (Array.isArray(p.links) && p.links.length) {
    lines.push('Links:');
    for (const l of p.links.slice(0, 20)) lines.push('- ' + clean(l, 100));
  }
  return lines.join('\n');
}

function cleanTextBlock(text) {
  return String(text == null ? '' : text).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

module.exports = {
  LOCATOR_ORDER, DANGER_WORDS, ACTIONS, WEB_TOOLS, SIGN_IN_PROMPT, SIGN_IN_DONE, SIGN_IN_CONTINUE,
  PAYMENT_PAGE_LINE, NOT_FOUND, MANY_MATCH, CAPTCHA_LINE, BLOCKED_PAGE_LINE,
  clean, norm, looksLikeCss, friendly, pageNameFromUrl, isPaymentPage, isCaptchaPage,
  dangerWordsIn, dangerReasonForWord, stopReason, requiresApproval, yellowFlagReason,
  approvalDetails, signInNeeded, narration, actionLogLine, resultLine, pickLocator, formatReadPage, cleanTextBlock,
};
