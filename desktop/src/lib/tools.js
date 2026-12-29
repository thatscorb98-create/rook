'use strict';
// All Rook desktop tools live in this one module. Laptop control (terminal, apps) can be added
// later as more cases in run(); it is NOT built now.
// Same result shape as Tools.kt: { text, ok, file? }.

const fs = require('node:fs');
const path = require('node:path');
const Endpoints = require('./endpoints');
const { looksLikeImage, mimeFor } = require('./files');
const Keys = require('./keys');
const Models = require('./models');
const LrwTools = require('./lrw-tools');
const Library = require('./library');
const Permissions = require('./bot-permissions');
const Consent = require('./consent');
const WebActions = require('./web-actions');
const Vault = require('./vault');
const Drafts = require('./drafts');
const Bookings = require('./bookings');
const Connections = require('./connections');
const BotPeer = require('./bot-peer');
const ConnectorAccounts = require('./connector-accounts');

const TOOL_NAMES = ['open_url', 'read_page', 'describe_screen', 'click', 'type_into', 'select_option', 'toggle_checkbox', 'scroll', 'wait_for', 'go_back', 'screenshot', 'remember', 'recall', 'which_machine', 'list_files', 'read_file', 'write_file', 'make_file', 'make_image', 'open_file', 'make_video', 'delegate_to_bot', 'join_delegations', 'peer_bot', 'set_timer', 'list_timers', 'cancel_timer', 'set_alarm', 'list_alarms', 'cancel_alarm', ...LrwTools.LRW_TOOL_NAMES];
const ALL_TOOL_NAMES = [...new Set([...TOOL_NAMES, Drafts.SECRET_TOOL, 'spawn_agent', 'send_message', 'read_inbox', 'save_result', 'plan_run', 'final_answer', Permissions.VAULT_TOOL, Permissions.VAULT_USE_TOOL, Bookings.BookingRules.BOOKING_TOOL, Bookings.BookingRules.PAYMENT_TOOL, ...Connections.TOOL_NAMES])];

const IMAGE_EDIT_SYSTEM =
  'You prepare one clean text-to-image prompt for the free image generator. ' +
  'You see the source picture and Corbin\'s edit instruction. Describe the edited result as one short prompt of 60 words or less. ' +
  'Keep what should stay the same and apply the edit. Reply with ONLY the prompt text, no quotes, no JSON, no tool call.';

function editAsk(instruction) {
  return 'Edit this picture as Corbin asks and describe the result as an image prompt.\nEdit instruction: ' + String(instruction || '').trim();
}

// Same sensible defaults as the phone: square 768x768 unless Corbin asks for a size in words.
function imageSizeFor(text) {
  const l = String(text || '').toLowerCase();
  if (/\b(landscape|wide|16:9|horizontal|banner)\b/.test(l)) return { width: 768, height: 432 };
  if (/\b(portrait|tall|vertical|phone|9:16|story)\b/.test(l)) return { width: 432, height: 768 };
  if (/\b(4:3|three by four)\b/.test(l)) return { width: 768, height: 576 };
  if (/\b(3:4|four by three)\b/.test(l)) return { width: 576, height: 768 };
  if (/\b(small|thumbnail|tiny|little)\b/.test(l)) return { width: 512, height: 512 };
  return { width: 768, height: 768 };
}

function imageNameFor(text, editing, sourceName) {
  if (editing) {
    const base = String(sourceName || '').replace(/\.[^.]+$/, '').trim();
    return base ? `edited-${base}` : 'edited-image';
  }
  const l = String(text || '').toLowerCase();
  if (l.includes('receipt')) return 'receipt';
  if (l.includes('youtube')) return 'youtube-screenshot';
  if (l.includes('screenshot')) return 'screenshot';
  if (l.includes('logo')) return 'logo';
  if (l.includes('poster')) return 'poster';
  if (l.includes('wallpaper')) return 'wallpaper';
  if (l.includes('avatar')) return 'avatar';
  return 'image';
}

function decodeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return m; } })
    .replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(Number(d)); } catch (e) { return m; } });
}

function stripHtml(html) {
  const cleaned = Consent.cleanHtml(html);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(cleaned);
  const title = titleMatch ? decodeHtml(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';
  const text = decodeHtml(cleaned
    .replace(/<title[\s\S]*?<\/title>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  return { title, text };
}

/** Runs one fetch and its body read with a real timeout, even when fetchImpl ignores the abort signal. */
async function fetchWithTimeout(fetchImpl, url, options, timeoutMs, label, mode = 'text') {
  const ctl = new AbortController();
  const ms = Math.max(1, Number(timeoutMs) || 30000);
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { ctl.abort(); } catch (e) { /* already aborted */ }
      const err = new Error(`${label} timed out after ${Math.max(1, Math.round(ms / 1000))} s.`);
      err.name = 'TimeoutError';
      err.timedOut = true;
      reject(err);
    }, ms);
  });
  try {
    const work = (async () => {
      const res = await fetchImpl(url, { ...(options || {}), signal: ctl.signal });
      if (mode === 'buffer') return { res, bytes: Buffer.from(await res.arrayBuffer()) };
      return { res, raw: await res.text() };
    })();
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Pollinations Free API Classic: no key, one image per 45 s, sana model, 768x768 max (live checked).
async function fetchImage(prompt, { seed = Date.now() % 1000000, width = 768, height = 768, fetchImpl = fetch } = {}) {
  const clean = String(prompt || '').trim();
  if (!clean) throw new Error('make_image needs a prompt that describes the picture.');
  let out;
  try {
    out = await fetchWithTimeout(fetchImpl, Endpoints.pollinationsImageUrl(clean, seed, width, height), { headers: { 'User-Agent': 'Rook/0.6.0' } }, 90000, 'The free image service', 'buffer');
  } catch (e) {
    if (e && e.timedOut) throw new Error(e.message);
    throw new Error('Could not reach the free image service: ' + (e.message || 'network error'));
  }
  const res = out.res;
  const bytes = out.bytes;
  if (bytes.length === 0) throw new Error('The image service returned an empty image.');
  if (bytes.length > 8 * 1024 * 1024) throw new Error('That image is too large to save (over 8 MB).');
  if (!looksLikeImage(bytes)) throw new Error('The image service did not return an image. Try again in a moment.');
  return bytes;
}

// Uses the baked Normal vision model to turn an edit instruction + source picture into one prompt.
async function rewriteEditPrompt(instruction, sourceBytes, mime, { keys = null, chatImpl = Models.chat, fetchImpl = fetch } = {}) {
  const loaded = keys || Keys.loadKeys();
  const ep = Keys.normalEndpoints(loaded).find((e) => e.supportsImages);
  if (!ep) throw new Error('Editing a picture needs the Normal vision model, and this build has no key for it.');
  const source = { name: 'source', mime: String(mime || 'image/jpeg'), base64: Buffer.from(sourceBytes).toString('base64') };
  const reply = await chatImpl(ep, IMAGE_EDIT_SYSTEM, [{ role: 'user', content: editAsk(instruction), attachments: [source] }], { nonStream: true, fetchImpl, signal: AbortSignal.timeout(90000) });
  return String(reply || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim().replace(/^"|"$/g, '').trim().slice(0, 600);
}

class ToolRunner {
  constructor({ memory, files, readers, fetchImpl = fetch, networkTimeoutMs = null, imageBytes = null, imageEditBytes = null, videoStart = null, onFileMade = null, libraryAdd = null, openFile = null, openDemo = null, docsDir = null, tempDir = null, delegation = null, team = null, agentName = 'main', depth = 0, keys = null, timers = null, alarms = null, lrw = null, approve = null, ownEmail = null, connections = null, vault = null, payment = null, onBlocked = null, autoFollowUp = null, web = null, hasVision = null, peer = null, userRequest = '', chatKey = 'chat', accountMemory = null, onDraftCard = null, draftBotId = 0, draftSessionId = 0, machineAnswer = null }) {
    this.memory = memory;
    this.files = files;
    this.readers = readers;
    this.fetchImpl = fetchImpl;
    this.networkTimeoutMs = networkTimeoutMs;
    this.imageBytes = imageBytes;
    this.videoStart = videoStart;
    this.imageEditBytes = imageEditBytes;
    this.keys = keys;
    this.imageGen = (prompt, width, height) => fetchImage(prompt, { width, height, fetchImpl });
    this.onFileMade = onFileMade;
    this.libraryAdd = libraryAdd;
    this.team = team;
    this.agentName = String(agentName || 'main');
    this.depth = Number(depth) || 0;
    this.openFile = openFile;
    this.docsDir = docsDir;
    this.tempDir = tempDir;
    this.delegation = delegation;
    this.peer = peer;
    this.timers = timers;
    this.alarms = alarms;
    this.lrw = lrw;
    this.ownEmail = ownEmail;
    this.connections = connections;
    this.userRequest = String(userRequest || '');
    this.chatKey = String(chatKey || 'chat');
    this.accountMemory = accountMemory;
    this.onDraftCard = typeof onDraftCard === 'function' ? onDraftCard : null;
    this.draftBotId = Number(draftBotId) || 0;
    this.draftSessionId = Number(draftSessionId) || 0;
    this.machineAnswer = typeof machineAnswer === 'function' ? machineAnswer : null;
    this.approve = approve;
    this.openDemo = openDemo;
    this.vault = vault;
    this.payment = payment;
    this.onBlocked = onBlocked;
    this.autoFollowUp = autoFollowUp;
    this.web = web;
    this.hasVision = hasVision;
    this.preApproval = null;
    this.skipApprovalFor = '';
    this.webActionLog = [];
    this.webTyped = [];
    this.webSignInUrls = new Set();
    this.plan = null;
    this.planSpawns = 0;
    this.planSteps = 0;
    this.planHelpers = 0;
  }

  /** Clear line for chat and run log. No silent retry. */
  blocked(line) {
    if (this.onBlocked) { try { this.onBlocked(line); } catch (e) { /* logging must not hide the block line */ } }
    return { text: line, ok: false };
  }

  /** Helper is missing or not available: the main bot does that part itself instead of dead-ending. */
  helperFallback(text) {
    return {
      text: `${text} The main bot does this part itself instead. Do not call that helper again; use your own tools now and say what you changed.`,
      ok: false,
      helperFallback: true,
    };
  }


  /** Tracks one plain step in the per-turn web action log. No raw selectors or JSON. */
  logWeb(action, ok, text, info = {}) {
    const line = WebActions.clean(String(text || '').replace(/^Error:\s*/i, ''), 220);
    this.webActionLog.push({ at: this.clockWeb ? this.clockWeb() : Date.now(), action, ok: !!ok, line, label: WebActions.clean((info && info.label) || '', 80) });
  }

  async webPage() {
    if (!this.web) return null;
    if (typeof this.web.snapshot === 'function') {
      try { return await this.web.snapshot(); } catch (e) { return null; }
    }
    return null;
  }

  /** True when this bot may fill the current login page from a saved Vault entry, so no manual handoff is needed. */
  async vaultCanFillPage(page) {
    if (!page || !this.vault || typeof this.vault.findForUse !== 'function') return false;
    if (this.memory && typeof this.memory.isIncognito === 'function' && this.memory.isIncognito()) return false;
    const bot = this.memory && typeof this.memory.permissionBot === 'function' ? this.memory.permissionBot() : null;
    if (!bot || !Permissions.toolAllowed(bot, Permissions.VAULT_USE_TOOL)) return false;
    const botId = Number(this.memory && this.memory.botId) || bot.id || 1;
    let lookup = null;
    try { lookup = await this.vault.findForUse({ query: '', pageUrl: page.url || '', botId }); } catch (e) { return false; }
    const entry = lookup && lookup.entry;
    if (!entry) return false;
    return Permissions.vaultAllowed(bot, entry.id);
  }

  async ensureSignIn() {
    if (!this.web) return { waited: false };
    const page = await this.webPage();
    if (!page || !WebActions.signInNeeded(page)) return { waited: false, page };
    if (await this.vaultCanFillPage(page)) return { waited: false, page };
    const key = String(page.url || '') + '|' + String(page.title || '');
    if (this.webSignInUrls.has(key)) return { waited: false, page };
    this.webSignInUrls.add(key);
    const line = WebActions.SIGN_IN_PROMPT;
    this.logWeb('sign_in', true, 'waited for Corbin to sign in on ' + (page.url || 'the page'));
    if (typeof this.web.setBrowserNote === 'function') { try { await this.web.setBrowserNote('signIn', line); } catch (e) { /* UI only */ } }
    try { await this.web.waitForSignIn(); } catch (e) { /* keep going after the user says done */ }
    if (typeof this.web.setBrowserNote === 'function') { try { await this.web.setBrowserNote('signIn', ''); } catch (e) { /* UI only */ } }
    this.logWeb('sign_in_done', true, 'Corbin says he is done signing in');
    return { waited: true, page: await this.webPage() };
  }

  /** Checks one page for a CAPTCHA or bot check. Never tries to get around it. */
  async captchaStop() {
    const page = await this.webPage();
    if (page && WebActions.isCaptchaPage(page)) {
      this.logWeb('stop', false, WebActions.CAPTCHA_LINE);
      return { text: 'Error: ' + WebActions.CAPTCHA_LINE, ok: false };
    }
    return null;
  }

  webWhat(name, target, loc) {
    const fallback = ['click'].includes(name) ? 'the button' : 'the field';
    const label = loc && loc.label ? WebActions.friendly(loc.label, fallback) : WebActions.friendly(target, fallback);
    if (/^the (button|field|option|box)$/i.test(label)) return label;
    if (name === 'click') return `the ${label} button`;
    return `the ${label} box`;
  }

  async runWebAction(name, a) {
    if (!this.web) return { text: `Error: the browser is not open. Call open_url first.`, ok: false };
    if (name === 'open_url') {
      const raw = String(a.url || '').trim();
      if (!raw) return { text: 'Error: open_url needs a url argument.', ok: false };
      const full = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
      const reason = WebActions.stopReason('open_url', full, { page: { url: full, title: '', text: '' } });
      if (reason) {
        const copy = WebActions.approvalDetails({ action: 'open_url', target: 'Open the payment page', page: { url: full, title: 'payment page', text: '' }, typed: this.webTyped, reason });
        if (typeof this.approve === 'function') {
          const yes = await this.approve({ action: 'web_action', tool: 'web_action', title: copy.title, asked: copy.what, detail: copy.detail, extra: '', reason, page: { title: copy.title, url: copy.address }, target: copy.button });
          if (!yes) {
            this.logWeb('open_url', false, 'denied — ' + copy.what);
            return { text: `Denied: cancelled — ${copy.what}.`, ok: false, denied: true };
          }
          this.logWeb('approval', true, 'approved — ' + copy.what);
        }
      }
      let r;
      try { r = await this.web.open(full); } catch (e) { r = { ok: false, text: 'Error: could not open the page: ' + (e && e.message ? e.message : 'network error') }; }
      if (!r || !r.ok) {
        const text = String((r && r.text) || 'Error: could not open the page.');
        this.logWeb('open_url', false, text);
        return { text, ok: false };
      }
      if (r.captcha) {
        this.logWeb('stop', false, WebActions.CAPTCHA_LINE);
        return { text: 'Error: ' + WebActions.CAPTCHA_LINE, ok: false };
      }
      this.logWeb('open_url', true, `opened ${r.page && r.page.title ? r.page.title : full} (${(r.page && r.page.url) || full})`);
      const cap = await this.captchaStop();
      if (cap) return cap;
      const sign = await this.ensureSignIn();
      let text = String(r.text || '');
      if (sign.waited) {
        const after = await this.readPageInternal('read_page');
        text = `You signed in. I'll carry on from here.\n` + (after.text || text);
        return { text, ok: true, narration: WebActions.SIGN_IN_PROMPT, label: r.label || '', actionLog: this.webActionLog };
      }
      return { text, ok: true, narration: WebActions.narration('open_url', a, (r.page && r.page.title) || ''), label: r.label || '', actionLog: this.webActionLog };
    }
    if (name === 'read_page' || name === 'describe_screen') {
      const sign = await this.ensureSignIn();
      if (sign.waited) { /* page refreshed below */ }
      const cap = await this.captchaStop();
      if (cap) return cap;
      return this.readPageInternal(name);
    }
    if (name === 'screenshot') {
      if (!this.web || typeof this.web.screenshot !== 'function') return { text: 'Error: screenshots are not available in this browser.', ok: false };
      const r = await this.web.screenshot();
      if (!r || !r.ok) { this.logWeb('screenshot', false, (r && r.text) || 'could not take a screenshot'); return { text: (r && r.text) || 'Error: could not take a screenshot.', ok: false }; }
      const vision = typeof this.hasVision === 'function' ? await this.hasVision() : true;
      if (!vision) {
        const line = "this bot's model can't look at pictures. switch to a vision model to look at screenshots.";
        this.logWeb('screenshot', false, line);
        return { text: line, ok: false };
      }
      this.logWeb('screenshot', true, 'took a fresh screenshot of ' + ((r.page && r.page.url) || 'the page'));
      return { text: 'Took a fresh screenshot of the page. Look at it now and answer from what is visible.', ok: true, attachments: [{ name: 'page-screenshot.png', mime: 'image/png', base64: r.base64, kind: 'image' }], narration: WebActions.narration('screenshot', a), actionLog: this.webActionLog };
    }
    const targetMap = { click: ['target', 'text', 'label'], type_into: ['field', 'name', 'label'], select_option: ['field', 'name', 'label'], toggle_checkbox: ['field', 'name', 'label'] };
    let target = '';
    if (targetMap[name]) {
      for (const k of targetMap[name]) { if (a[k] != null && String(a[k]).trim()) { target = String(a[k]).trim(); break; } }
    }
    if (name === 'click' && !target) return { text: 'Error: click needs a target (button or link label).', ok: false };
    if (name === 'type_into' && !target) return { text: 'Error: type_into needs a field (visible label) and text.', ok: false };
    if (name === 'type_into' && a.text == null && a.value == null) return { text: 'Error: type_into needs the text to type.', ok: false };
    if ((name === 'select_option' || name === 'toggle_checkbox') && !target) return { text: `Error: ${name} needs a field (visible label).`, ok: false };
    if (name === 'select_option' && a.option == null && a.value == null && a.text == null) return { text: 'Error: select_option needs the option to pick.', ok: false };
    if (name === 'scroll') {
      const r = await this.web.scroll(String(a.direction || 'down'));
      const text = String((r && r.text) || '');
      this.logWeb('scroll', !!(r && r.ok), text || 'Scrolled the page');
      if (!r || !r.ok) return { text: text || 'Error: could not scroll the page.', ok: false };
      return { text, ok: true, narration: WebActions.narration('scroll', a), actionLog: this.webActionLog };
    }
    if (name === 'wait_for') {
      const ms = a.ms != null ? Number(a.ms) : null;
      const waitText = a.text != null ? String(a.text) : (a.for != null ? String(a.for) : null);
      if (!waitText && (ms == null || !Number.isFinite(ms))) return { text: 'Error: wait_for needs text or ms.', ok: false };
      const r = await this.web.waitFor(ms, waitText);
      const text = String((r && r.text) || '');
      this.logWeb('wait_for', !!(r && r.ok), text || 'The page was ready');
      if (!r || !r.ok) return { text: text || 'Error: the page did not show what I waited for.', ok: false };
      return { text, ok: true, narration: WebActions.narration('wait_for', a), actionLog: this.webActionLog };
    }
    if (name === 'go_back') {
      const r = await this.web.goBack();
      const text = String((r && r.text) || '');
      this.logWeb('go_back', !!(r && r.ok), text || 'Went back a page');
      if (!r || !r.ok) return { text: text || 'Error: could not go back a page.', ok: false };
      return { text, ok: true, narration: WebActions.narration('go_back', a), actionLog: this.webActionLog };
    }
    // click / type_into / select_option / toggle_checkbox
    await this.ensureSignIn();
    const cap = await this.captchaStop();
    if (cap) return cap;
    let loc;
    try { loc = await this.web.inspect(name, target); } catch (e) { loc = { found: false }; }
    const what = this.webWhat(name, target, loc);
    if (!loc || !loc.found) {
      const text = `Error: ${WebActions.NOT_FOUND(what)}. Read the page again and use a real label from it.`;
      this.logWeb(name, false, WebActions.NOT_FOUND(what));
      return { text, ok: false, missing: true, actionLog: this.webActionLog };
    }
    if (loc.many) {
      const text = `Error: ${WebActions.MANY_MATCH(what)}. Read the page again and use a more exact label.`;
      this.logWeb(name, false, WebActions.MANY_MATCH(what));
      return { text, ok: false, many: true, actionLog: this.webActionLog };
    }
    const page = loc.page || (await this.webPage()) || {};
    const actual = String(loc.label || target || '');
    const fieldLabel = String(loc.label || WebActions.friendly(target, 'field'));
    const detail = { elementType: loc.elementType || '', inForm: !!loc.inForm, href: loc.href || '', fieldLabel, page };
    const reason = WebActions.stopReason(name, name === 'click' ? actual : fieldLabel, detail);
    let approval = null;
    let bookingInfo = null;
    if (reason) {
      const typedFor = this.webTyped.slice();
      if (name === 'type_into' && !loc.isPassword) typedFor.push({ label: fieldLabel, value: String(a.text != null ? a.text : a.value) });
      if (name === 'select_option') typedFor.push({ label: fieldLabel, value: String(a.option != null ? a.option : (a.value != null ? a.value : a.text)) });
      if (name === 'toggle_checkbox') typedFor.push({ label: fieldLabel, value: a.checked === false || a.tick === false ? 'unticked' : 'ticked' });
      const bookingHere = name === 'click' && Bookings.isBookingAction({ action: name, target: actual, page, typed: typedFor, reason });
      let approvalAction = 'web_action';
      if (bookingHere) {
        bookingInfo = Bookings.bookingApproval({ page, target: actual, typed: typedFor });
        approval = { title: bookingInfo.title, address: page.url || '', button: actual, detail: bookingInfo.detail, what: bookingInfo.what, reason };
        approvalAction = 'booking_confirm';
        approval.title = bookingInfo.title;
      } else {
        approval = WebActions.approvalDetails({ action: name, target: actual, page, typed: typedFor, reason });
      }
      if (typeof this.approve !== 'function') {
        this.logWeb(name, false, 'stopped — ' + reason);
        return { text: `Error: this action needs approval, but approvals are not available here.`, ok: false };
      }
      const yes = await this.approve({
        action: approvalAction, tool: approvalAction, title: approval.title,
        asked: approval.what, detail: approval.detail, extra: '',
        reason, page: { title: approval.title, url: approval.address },
        button: approval.button, typed: typedFor,
      });
      this.logWeb(name, !!yes, `${approval.what} — approval ${yes ? 'given' : 'denied'}`);
      if (!yes) {
        if (bookingInfo) return { text: Bookings.BookingRules.BOOKING_DENIED_LINE, ok: false, denied: true, actionLog: this.webActionLog };
        return { text: `Denied: cancelled — ${approval.what}.`, ok: false, denied: true, actionLog: this.webActionLog };
      }
    }
    let r;
    try {
      if (name === 'click') r = await this.web.click(target);
      else if (name === 'type_into') r = await this.web.typeInto(target, String(a.text != null ? a.text : a.value));
      else if (name === 'select_option') r = await this.web.selectOption(target, String(a.option != null ? a.option : (a.value != null ? a.value : a.text)));
      else if (name === 'toggle_checkbox') r = await this.web.toggleCheckbox(target, a.checked === false || a.tick === false ? false : true);
    } catch (e) { r = { ok: false, text: `Error: the page action failed: ${e && e.message ? e.message : 'unknown error'}` }; }
    const text = String((r && r.text) || '');
    if (!r || !r.ok) {
      this.logWeb(name, false, text || 'the action failed');
      return { text: text || 'Error: the action failed on the page.', ok: false, actionLog: this.webActionLog };
    }
    if (name === 'type_into' && !loc.isPassword) {
      const val = String(a.text != null ? a.text : a.value);
      this.webTyped.push({ label: fieldLabel, value: val });
    }
    if (name === 'select_option') {
      this.webTyped.push({ label: fieldLabel, value: String(a.option != null ? a.option : (a.value != null ? a.value : a.text)) });
    }
    const actualLabel = String((r && r.label) || loc.label || target || '');
    if (name === 'click' && this.memory) {
      try {
        const afterPage = (r && r.page) || page || {};
        if (bookingInfo && typeof this.memory.addBooking === 'function') {
          const price = Bookings.priceLines(afterPage).join('; ');
          this.memory.addBooking({ place: bookingInfo.place, dateTime: bookingInfo.dateTime, what: bookingInfo.what, pageUrl: afterPage.url || page.url || '', price });
        } else if (/\bcancel\b/i.test(actualLabel) && typeof this.memory.bookings === 'function' && typeof this.memory.updateBookingStatus === 'function') {
          const hit = this.memory.bookings().find((b) => b.status === 'booked' && b.pageUrl && (b.pageUrl === afterPage.url || b.pageUrl === page.url));
          if (hit) this.memory.updateBookingStatus(hit.id, 'cancelled');
        }
      } catch (e) { /* the list is best effort after a real click */ }
    }
    this.logWeb(name, true, `${WebActions.narration(name, { ...a, target, field: target }, actualLabel)}${approval ? ' — after approval' : ''}`);
    return {
      text, ok: true,
      narration: WebActions.narration(name, { ...a, target, field: target }, actualLabel),
      label: actualLabel, approval: approval ? { what: approval.what, detail: approval.detail } : null,
      actionLog: this.webActionLog,
    };
  }

  async readPageInternal(name) {
    let r;
    try { r = await this.web.readPage(); } catch (e) { r = { ok: false, text: 'Error: could not read the page.' }; }
    const text = String((r && r.text) || '');
    if (!r || !r.ok) { this.logWeb(name, false, text || 'could not read the page'); return { text: text || 'Error: could not read the page.', ok: false, actionLog: this.webActionLog }; }
    if (r.captcha || WebActions.isCaptchaPage(r.page)) {
      this.logWeb('stop', false, WebActions.CAPTCHA_LINE);
      return { text: 'Error: ' + WebActions.CAPTCHA_LINE, ok: false, actionLog: this.webActionLog };
    }
    this.logWeb(name, true, `read the page ${r.page && r.page.url ? r.page.url : ''}`.trim());
    return { text, ok: true, narration: WebActions.narration(name, {}), actionLog: this.webActionLog };
  }

  async run(call) {
    const name = String((call && call.name) || '').trim();
    const a = (call && call.args && typeof call.args === 'object') ? call.args : {};
    try {
      const bot = this.memory && typeof this.memory.permissionBot === 'function' ? this.memory.permissionBot() : null;
      const blocked = Permissions.blockedLine(bot, name);
      if (blocked) return this.blocked(blocked);
      // Piece 81: outbound email, Slack and calendar calls become waiting draft cards.
      // A secret request becomes a locked card. Neither sends, asks approval or auto-confirms.
      const asksSecret = name === 'ask' && Drafts.isSecretQuestion(a.text || a.question || a.body);
      if (Drafts.isOutboundTool(name) || Drafts.isSecretTool(name) || asksSecret) {
        const incognito = !!(this.memory && typeof this.memory.isIncognito === 'function' && this.memory.isIncognito());
        if (incognito) {
          return { text: (Drafts.isSecretTool(name) || asksSecret) ? 'Abliterated mode: secrets are off here. Nothing was saved.' : 'Abliterated mode: drafts are off here. Nothing was sent or saved.', ok: false };
        }
        const ctx = {
          botId: this.draftBotId || Number(bot && bot.id) || Number(this.memory && this.memory.botId) || 1,
          sessionId: this.draftSessionId || Number(this.chatKey) || 0,
          raw: JSON.stringify({ tool: name, args: Drafts.scrub(a) }),
        };
        const built = Drafts.cardFromTool(name, a, ctx);
        if (built) {
          let saved = built;
          if (this.onDraftCard) {
            try { const r = await this.onDraftCard(built); if (r) saved = r; } catch (e) { /* keep built card */ }
          }
          return { text: built.kind === 'secret' ? Drafts.SECRET_WAITING_LINE : Drafts.WAITING_LINE, ok: false, draftCard: saved };
        }
      }
      if (typeof this.preApproval === 'function') {
        const pre = await this.preApproval(name, a);
        if (pre && pre.needs) {
          if (typeof this.approve !== 'function') return { text: 'Error: this action needs approval, but approvals are not available here.', ok: false };
          const yes = await this.approve(pre.details);
          if (!yes) return { text: `Denied: cancelled — ${pre.details.asked || pre.details.action || name}.`, ok: false, denied: true };
          this.skipApprovalFor = name;
        }
      }
      if (Connections.TOOL_NAMES.includes(name)) {
        if (!this.connections) return { text: 'Connections are not available here. Open Settings > Connections.', ok: false };
        const incognito = !!(this.memory && typeof this.memory.isIncognito === 'function' && this.memory.isIncognito());
        const connector = name.startsWith('slack_') ? 'slack' : name.startsWith('teams_') ? 'teams' : name.startsWith('x_') ? 'x' : '';
        let state = null;
        if (this.memory && typeof this.memory.connectorAccounts === 'function') state = this.memory.connectorAccounts();
        // Legacy path: no account list stored yet (tests and old installs before migration).
        if (connector && state && ConnectorAccounts.accountsFor(state, connector).length > 0) {
          const picked = ConnectorAccounts.pickAccount(state, connector, {
            userText: this.userRequest, chatKey: this.chatKey, memory: this.accountMemory, incognito, allowAnswer: true,
          });
          if (incognito) return { text: picked.line || ConnectorAccounts.ABL_OFF, ok: false };
          if (picked.status === 'ask') return { text: picked.question, ok: false, needsAccount: true, connector };
          if (picked.status === 'none') return { text: picked.line || 'That connector is not connected.', ok: false };
          const res = await this.connections.runTool(name, a, { approve: typeof this.approve === 'function' ? this.approve : null, incognito, accountId: picked.account.id });
          if (res && typeof res.text === 'string' && res.ok && !res.text.startsWith('Error')) {
            const line = ConnectorAccounts.sourceLine(connector, picked.account);
            res.text = line + '\n' + res.text;
          }
          return res;
        }
        return await this.connections.runTool(name, a, { approve: typeof this.approve === 'function' ? this.approve : null, incognito });
      }
      if (name === Bookings.BookingRules.BOOKING_TOOL) {
        if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) return this.blocked(Bookings.BookingRules.ABL_OFF_BODY);
        if (!this.web || typeof this.web.fillBookingDetails !== 'function') return { text: 'Error: the browser is not open. Call open_url first.', ok: false };
        const details = this.memory && typeof this.memory.myDetails === 'function' ? this.memory.myDetails() : {};
        const valid = Bookings.validDetails(details);
        if (!valid.ok) {
          this.logWeb('booking_fill', false, Bookings.BookingRules.BOOKING_NO_DETAILS);
          return { text: Bookings.BookingRules.BOOKING_NO_DETAILS, ok: false, actionLog: this.webActionLog };
        }
        let r;
        try { r = await this.web.fillBookingDetails(valid.details); } catch (e) { r = { ok: false }; }
        if (!r || !r.ok || !Array.isArray(r.filled) || r.filled.length === 0) {
          const line = Bookings.BookingRules.BOOKING_NO_FIELDS;
          this.logWeb('booking_fill', false, line);
          return { text: line, ok: false, actionLog: this.webActionLog };
        }
        const values = [];
        for (const f of r.filled) {
          const label = Bookings.clean((f && f.label) || 'Field', 60);
          const value = String((f && f.value) == null ? '' : f.value);
          if (!value) continue;
          this.webTyped = this.webTyped.filter((x) => String(x.label || '').toLowerCase() !== label.toLowerCase());
          this.webTyped.push({ label, value });
          values.push(`${label}: ${value}`);
        }
        this.logWeb('booking_fill', true, Bookings.BookingRules.BOOKING_FILLED_LINE);
        return {
          text: `Filled the booking form from My details.\n${values.map((v) => '- ' + v).join('\n')}\nThe final book or confirm button still needs your approval.`,
          ok: true,
          narration: 'filling your booking details',
          actionLog: this.webActionLog,
        };
      }
      if (name === Bookings.BookingRules.PAYMENT_TOOL) {
        if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) return this.blocked(Bookings.BookingRules.PAYMENT_OFF);
        if (!this.web) return { text: 'Error: the browser is not open. Call open_url first.', ok: false };
        const page = await this.webPage();
        if (!page || !Bookings.isPaymentLike(page)) {
          this.logWeb('payment_use', false, Bookings.BookingRules.PAYMENT_NOT_PAYMENT_PAGE);
          return { text: Bookings.BookingRules.PAYMENT_NOT_PAYMENT_PAGE, ok: false, actionLog: this.webActionLog };
        }
        const card = this.payment && typeof this.payment.publicCard === 'function' ? this.payment.publicCard() : null;
        if (!card) {
          const detail = Bookings.paymentHandoffDetail({ page, target: '' });
          if (typeof this.approve !== 'function') {
            this.logWeb('payment_handoff', false, Bookings.BookingRules.PAYMENT_NO_CARD);
            return { text: Bookings.BookingRules.PAYMENT_NO_CARD, ok: false, actionLog: this.webActionLog };
          }
          const yes = await this.approve({
            action: 'payment_handoff', tool: 'payment_handoff', title: 'Payment',
            asked: Bookings.BookingRules.PAYMENT_OFFER_LINE, detail, extra: '', target: Bookings.BookingRules.PAYMENT_NO_CARD,
          });
          if (!yes) {
            this.logWeb('payment_handoff', false, 'denied — ' + Bookings.BookingRules.PAYMENT_NO_CARD);
            return { text: Bookings.BookingRules.PAYMENT_NO_CARD, ok: false, denied: true, actionLog: this.webActionLog };
          }
          this.logWeb('payment_handoff', true, Bookings.BookingRules.PAYMENT_NO_CARD);
          if (typeof this.web.waitForHandoff === 'function') {
            const wait = this.web.waitForHandoff(Bookings.BookingRules.PAYMENT_HANDOFF);
            try { await wait; } catch (e) { /* keep going when Corbin is done */ }
            this.logWeb('handoff_done', true, 'Corbin finished on the payment page');
          }
          return { text: Bookings.BookingRules.PAYMENT_HANDOFF, ok: true, handoff: true, actionLog: this.webActionLog };
        }
        const approval = Bookings.paymentApproval({ page, target: '', typed: this.webTyped });
        if (typeof this.approve !== 'function') {
          this.logWeb('payment_use', false, 'stopped — payment approval is not available here');
          return { text: 'Error: this payment needs approval, but approvals are not available here.', ok: false, actionLog: this.webActionLog };
        }
        const yes = await this.approve({
          action: 'payment_use', tool: 'payment_use', title: 'Approve payment',
          asked: approval.what, detail: approval.detail, extra: '', target: approval.merchant,
        });
        if (!yes) {
          this.logWeb('payment_use', false, 'payment denied — ' + approval.merchant);
          return { text: Bookings.BookingRules.PAYMENT_DENIED_LINE, ok: false, denied: true, actionLog: this.webActionLog };
        }
        this.logWeb('approval', true, `approved payment to ${approval.merchant}`);
        let r;
        try { r = await this.payment.use(); } catch (e) { r = { ok: false }; }
        if (!r || !r.ok) {
          const line = (r && r.error) || Bookings.BookingRules.PAYMENT_FILL_FAILED;
          this.logWeb('payment_use', false, line);
          return { text: line, ok: false, actionLog: this.webActionLog };
        }
        if (this.memory && typeof this.memory.addPayment === 'function') {
          this.memory.addPayment({ merchant: approval.merchant, item: approval.item, amount: approval.amount, total: approval.total, last4: r.last4 || card.last4, pageUrl: page.url || '' });
        }
        this.logWeb('payment_use', true, Bookings.BookingRules.PAYMENT_FILLED_LINE);
        return {
          text: `Filled payment details (hidden) for ${approval.merchant}. The final pay button still needs your approval.`,
          ok: true,
          narration: 'filling payment details (hidden)',
          actionLog: this.webActionLog,
        };
      }
      if (name === Permissions.VAULT_TOOL) {
        const query = String(a.query != null ? a.query : (a.site != null ? a.site : (a.name != null ? a.name : ''))).trim();
        if (!this.vault) return { text: 'Vault is not available here.', ok: false };
        const lookup = await this.vault.search(query);
        if (lookup && lookup.message) return { text: lookup.message, ok: lookup.ok !== false };
        const entries = (lookup && Array.isArray(lookup.entries)) ? lookup.entries : [];
        if (entries.length === 0) return { text: `No saved login matched "${query}".`, ok: true };
        const denied = bot ? entries.find((e) => !Permissions.vaultAllowed(bot, e.id)) : null;
        if (denied) return this.blocked(Permissions.blockedVaultLine(bot, denied.site));
        return { text: Permissions.vaultText(entries), ok: true };
      }
      if (name === Permissions.VAULT_USE_TOOL) {
        if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) return this.blocked(Permissions.ABLITERATED_VAULT);
        if (!this.vault || typeof this.vault.findForUse !== 'function') return { text: 'Vault is not available here.', ok: false };
        const botId = Number(this.memory && this.memory.botId) || 1;
        let pageUrl = '';
        try { const pg = await this.webPage(); pageUrl = (pg && pg.url) || ''; } catch (e) { pageUrl = ''; }
        const query = String(a.query != null ? a.query : (a.site != null ? a.site : (a.name != null ? a.name : (a.entry != null ? a.entry : '')))).trim();
        const lookup = await this.vault.findForUse({ query, pageUrl, botId });
        if (lookup && lookup.message) return { text: lookup.message, ok: lookup.ok !== false };
        const entry = lookup && lookup.entry;
        if (!entry) {
          if (this.web && typeof this.web.snapshot === 'function') {
            try {
              const page = await this.webPage();
              if (page && WebActions.signInNeeded(page)) await this.ensureSignIn();
            } catch (e) { /* the sign-in offer is best effort */ }
          }
          const site = query || (pageUrl ? Vault.siteFromUrl(pageUrl) : 'this page');
          const line = Vault.VaultRules.noEntryLine(site);
          this.logWeb('vault_use', false, 'no saved entry for ' + site);
          return { text: line, ok: false, actionLog: this.webActionLog };
        }
        if (bot && !Permissions.vaultAllowed(bot, entry.id)) return this.blocked(Permissions.blockedVaultLine(bot, entry.site));
        if (!this.web) return { text: 'Error: the browser is not open. Call open_url first.', ok: false };
        const req = Vault.vaultApprovalRequest(entry, pageUrl);
        const yes = typeof this.approve === 'function'
          ? await this.approve({ action: 'vault_use', tool: 'vault_use', asked: req.asked, title: req.target, detail: req.detail, label: req.label, extra: '', target: req.target })
          : false;
        if (!yes) {
          const line = `You said no, so I didn't use the saved login for ${entry.site || 'this page'}.`;
          this.logWeb('vault_use', false, line);
          return { text: line, ok: false, denied: true, actionLog: this.webActionLog };
        }
        this.logWeb('approval', true, 'approved — ' + req.label);
        const r = await this.vault.use({ id: entry.id, botId });
        if (!r || !r.ok) {
          const line = (r && r.error) || 'Could not fill the saved login on this page.';
          this.logWeb('vault_use', false, line);
          return { text: line, ok: false, actionLog: this.webActionLog };
        }
        const step = r.step || Vault.VaultRules.lockedLine(entry.site, entry.username);
        this.logWeb('vault_use', true, step, '', entry.site || '');
        return { text: r.line || Vault.VaultRules.signedInLine(entry.site, entry.username), ok: true, narration: step, actionLog: this.webActionLog };
      }
      const lrwOut = await LrwTools.run(this, name, a);
      if (lrwOut) return lrwOut;
      if (['read_page', 'describe_screen', 'click', 'type_into', 'select_option', 'toggle_checkbox', 'scroll', 'wait_for', 'go_back', 'screenshot'].includes(name) || (name === 'open_url' && this.web)) {
        return await this.runWebAction(name, a);
      }
      switch (name) {
        case 'remember': {
          const r = this.memory.remember(String(a.text || ''));
          return { text: r.message, ok: r.ok };
        }
        case 'recall': {
          return { text: this.memory.recallText(String(a.query || '')), ok: true };
        }
        case 'which_machine': {
          if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) {
            return { text: 'Abliterated mode keeps no job or machine record.', ok: false };
          }
          const line = this.machineAnswer ? this.machineAnswer() : 'No job has run yet. This device is This laptop.';
          return { text: String(line || '').trim(), ok: true };
        }
        case 'save_result': {
          const text = String(a.text != null ? a.text : (a.result != null ? a.result : '')).trim();
          const rawTitle = String(a.title || '').trim();
          if (!text) return { text: 'Error: save_result needs text.', ok: false };
          if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) {
            return { text: 'Not saved: Abliterated mode records nothing in any bot\'s Library.', ok: false };
          }
          if (!this.libraryAdd) return { text: 'Error: the Library is not available here.', ok: false };
          const title = rawTitle || Library.titleFromText(text);
          const botId = Number(this.memory && this.memory.botId) || 1;
          await this.libraryAdd({ botId, kind: Library.RESULT, title, ref: text, preview: Library.previewLine(text), createdAt: Date.now() });
          return { text: `Saved result "${title}" in this bot's Library.`, ok: true };
        }
        case 'plan_run': {
          const helpers = Math.max(0, Math.min(6, Math.round(Number(a.helpers != null ? a.helpers : a.helper_count) || 3)));
          const steps = Math.max(4, Math.min(30, Math.round(Number(a.steps != null ? a.steps : a.step_count) || 12)));
          this.plan = { helpers, steps, summary: String(a.summary || a.plan || '').trim() };
          this.planSpawns = 0;
          this.planSteps = steps;
          this.planHelpers = helpers;
          return { text: `Plan saved: up to ${helpers} helper attempt${helpers === 1 ? '' : 's'} and ${steps} steps. Start now. When the answer is ready, call final_answer with the finished answer.`, ok: true };
        }
        case 'final_answer': {
          const text = String(a.text != null ? a.text : (a.answer != null ? a.answer : (a.final != null ? a.final : ''))).trim();
          if (!text) return { text: 'Error: final_answer needs text.', ok: false };
          return { text, ok: true };
        }
        case 'spawn_agent': {
          const name = String(a.name || '').trim();
          const brief = String(a.brief || '').trim();
          if (!name || !brief) return { text: 'Error: spawn_agent needs name and brief.', ok: false };
          if (this.depth >= 2) return { text: 'Error: helper depth limit reached (max 2 levels). A helper at this level cannot spawn more helpers.', ok: false };
          if (!this.team) return this.helperFallback('Helpers are not available here.');
          if (this.plan && this.planSpawns >= this.plan.helpers) {
            return { text: `Error: the plan allows ${this.plan.helpers} helper attempt${this.plan.helpers === 1 ? '' : 's'} and they are all used. Continue with the findings you have and call final_answer.`, ok: false };
          }
          const r = await this.team.spawn(this.agentName, this.depth, name, brief);
          const okSpawn = !String(r).startsWith('Error');
          if (okSpawn && this.plan) this.planSpawns++;
          return { text: String(r), ok: okSpawn };
        }
        case 'send_message': {
          const to = String(a.agent != null ? a.agent : (a.to != null ? a.to : '')).trim();
          const text = String(a.text || '').trim();
          if (!to || !text) return { text: 'Error: send_message needs agent and text.', ok: false };
          if (!this.team) return this.helperFallback('Helpers are not available here.');
          const r = await this.team.send(this.agentName, to, text);
          return { text: String(r), ok: !String(r).startsWith('Error') };
        }
        case 'read_inbox': {
          if (!this.team) return this.helperFallback('Helpers are not available here.');
          const wait = a.wait_ms != null ? Math.max(0, Math.min(15000, Number(a.wait_ms) || 0)) : 0;
          const r = await this.team.readInbox(this.agentName, wait);
          return { text: String(r), ok: !String(r).startsWith('Error') };
        }
        case 'list_files':
          return { text: this.files.list(), ok: true };
        case 'read_file': {
          const raw = String(a.name || a.path || a.file || '').trim();
          if (!raw) return { text: 'Error: read_file needs a file name.', ok: false };
          let file = this.files.find(raw);
          if (!file && path.isAbsolute(raw) && fs.existsSync(raw) && fs.statSync(raw).isFile()) file = raw;
          if (!file) return { text: `Error: no file named ${raw} in Rook's folder. Use list_files to see what exists.`, ok: false };
          const r = await this.readers.readFile(file);
          return { text: r.text, ok: r.ok };
        }
        case 'write_file': {
          const r = this.files.write(String(a.name || ''), a.text == null ? '' : String(a.text));
          if (r.ok) await this.notifyFile(r.file);
          return { text: r.message, ok: r.ok, file: r.ok ? r.file : undefined };
        }
        case 'make_file': {
          const r = this.files.makeFile(String(a.name || a.file || ''), String(a.format || a.type || ''), a.content == null ? '' : String(a.content));
          if (r.ok) await this.notifyFile(r.file);
          return { text: r.message, ok: r.ok, file: r.ok ? r.file : undefined };
        }
        case 'make_video': {
          const prompt = String((a && (a.prompt || a.text || a.description)) || '').trim();
          if (!prompt) return { text: 'Error: make_video needs a prompt that describes the clip.', ok: false };
          if (!this.videoStart) return { text: 'no video provider set up', ok: false };
          const seconds = Number(a && (a.seconds || a.length || a.duration)) || 5;
          const source = String((a && (a.source || a.image)) || '').trim();
          const out = await this.videoStart({ prompt, seconds, sourceName: source, botId: this.memory && this.memory.botId ? Number(this.memory.botId) : 1, botName: 'Rook' });
          if (!out || !out.ok) {
            const line = (out && (out.line || out.text)) || 'no video provider set up';
            return { text: out && out.kind === 'refused' ? line : (out && out.kind === 'no_provider' ? 'no video provider set up' : 'Error: ' + line), ok: false };
          }
          return { text: out.text || 'making the clip now, this takes a minute', ok: true, video: out.card || null };
        }
        case 'make_image': {
          const prompt = String(a.prompt || a.text || a.description || '').trim();
          const rawName = String(a.name || '').trim();
          const sourceRaw = String(a.source || a.image || '').trim();
          if (!prompt) return { text: 'Error: make_image needs a prompt that describes the picture, or an edit instruction with a source picture.', ok: false };
          const isEdit = !!sourceRaw;
          const { width, height } = imageSizeFor(prompt);
          const verb = isEdit ? 'edit' : 'make';
          const step = isEdit ? 'image edit' : 'image generation';
          let sourceFile = null;
          let sourceMime = '';
          if (isEdit) {
            sourceFile = this.files.find(sourceRaw);
            const ext = path.extname(sourceRaw).slice(1).toLowerCase();
            if (!sourceFile) return { text: `Error: could not edit the picture. Failing step: source picture. No file named ${sourceRaw} in Rook's folder. Use list_files to see what exists.`, ok: false };
            if (!['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) return { text: `Error: could not edit the picture. Failing step: source picture. ${sourceRaw} is not a picture file.`, ok: false };
            sourceMime = mimeFor(sourceRaw);
          }
          let bytes;
          try {
            if (isEdit) {
              const src = fs.readFileSync(sourceFile);
              if (!src.length) throw new Error('That source picture is empty.');
              if (src.length > 8 * 1024 * 1024) throw new Error('That source picture is too large to edit (over 8 MB).');
              if (!looksLikeImage(src)) throw new Error('That source file is not a readable picture.');
              if (this.imageEditBytes) {
                bytes = await this.imageEditBytes(prompt, src, sourceMime, width, height);
              } else {
                const rewritten = await rewriteEditPrompt(prompt, src, sourceMime, { keys: this.keys, fetchImpl: this.fetchImpl });
                bytes = await this.imageGen(rewritten, width, height);
              }
            } else if (this.imageBytes) {
              bytes = await this.imageBytes(prompt);
            } else {
              bytes = await this.imageGen(prompt, width, height);
            }
          } catch (e) {
            return { text: `Error: could not ${verb} the picture. Failing step: ${step}. ${e && e.message ? e.message : 'unknown error'}`, ok: false };
          }
          const defaultName = imageNameFor(prompt, isEdit, sourceFile ? path.basename(sourceFile) : '');
          const r = this.files.saveImageBytes(rawName || defaultName, bytes);
          if (r.ok) await this.notifyFile(r.file);
          return { text: r.message, ok: r.ok, file: r.ok ? r.file : undefined };
        }
        case 'open_file': {
          const raw = String(a.name || a.path || '').trim();
          if (!raw) return { text: 'Error: open_file needs a file name.', ok: false };
          let file = this.files.find(raw);
          if (!file && path.isAbsolute(raw) && fs.existsSync(raw) && fs.statSync(raw).isFile()) file = raw;
          if (!file) return { text: `Error: no file named ${raw} in Rook's folder.`, ok: false };
          if (!this.files.isInside(file)) return { text: 'Error: open_file only opens files in Rook\'s folder.', ok: false };
          if (!this.openFile) return { text: `File is at ${file}. Opening apps is not available here.`, ok: true, file };
          const r = await this.openFile(file);
          return { text: r, ok: true, file };
        }
        case 'peer_bot': {
          if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) {
            return { text: BotPeer.RULES.ABL_OFF, ok: false };
          }
          if (!this.peer) return { text: "I can't see other bots here. Nothing was read.", ok: false };
          const ctrl = BotPeer.controller({ ...this.peer, incognito: () => !!(this.memory && this.memory.isIncognito && this.memory.isIncognito()) });
          const action = String(a.action || '').trim().toLowerCase();
          const wanted = String(a.bot || a.name || a.target || '').trim();
          const caller = Number(this.peer.callerId || (this.memory && this.memory.botId) || 1);
          const out = (action === 'list' || (!action && !wanted)) ? ctrl.list(caller) : ctrl.read(caller, wanted);
          return { text: out.text, ok: out.ok };
        }
        case 'delegate_to_bot': {
          if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) {
            return { text: 'Error: delegation is off in Abliterated mode. Nothing was handed out.', ok: false };
          }
          if (!this.delegation) return this.helperFallback('Bot delegation is not available here.');
          const bot = String(a.bot || a.name || a.agent || a.to || '').trim();
          const task = String(a.task || a.brief || '').trim();
          if (!bot) return { text: 'Error: say which bot should take the piece (bot name or id).', ok: false };
          if (!task) return { text: 'Error: say what the piece is in plain words (task).', ok: false };
          const inputText = String(a.text || a.input || a.context || a.notes || '');
          const files = Array.isArray(a.files) ? a.files : (a.files ? [a.files] : []);
          const wait = a.wait === undefined ? true : a.wait !== false;
          const out = await this.delegation.delegate({ target: bot, task, text: inputText, files, wait, parentId: String(a.parent_id || a.parentId || '') });
          const textOut = String(out);
          if (/^Error: no active bot named/i.test(textOut)) {
            const m = /no active bot named "([^"]+)"/i.exec(textOut);
            const who = m && m[1] ? m[1] : 'that bot';
            return this.helperFallback(`No active helper bot named "${who}" is available.`);
          }
          return { text: textOut, ok: !textOut.startsWith('Error') };
        }
        case 'join_delegations': {
          if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) {
            return { text: 'Error: delegation is off in Abliterated mode. Nothing was joined.', ok: false };
          }
          if (!this.delegation) return this.helperFallback('Bot delegation is not available here.');
          const ids = Array.isArray(a.ids) ? a.ids : (a.ids ? [a.ids] : []);
          const waitMs = a.wait_ms != null ? Number(a.wait_ms) : undefined;
          const out = await this.delegation.join({ ids, waitMs });
          return { text: String(out), ok: !String(out).startsWith('Error') };
        }
        case 'open_url': {
          const url = String(a.url || '').trim();
          if (!url) return { text: 'Error: open_url needs a url argument.', ok: false };
          const full = /^https?:\/\//i.test(url) ? url : 'https://' + url;
          const fetchPage = async (target) => {
            const got = await fetchWithTimeout(this.fetchImpl, target, { headers: { 'User-Agent': 'Rook/0.6.0' } }, Number(this.networkTimeoutMs) || 30000, 'The page fetch');
            return got;
          };
          let res;
          let raw;
          try {
            const got = await fetchPage(full);
            res = got.res;
            raw = got.raw;
          } catch (e) {
            return { text: `Error: could not fetch ${full}: ${e && e.message ? e.message : 'network error'}`, ok: false };
          }
          if (!res.ok) return { text: `Error: the page returned HTTP ${res.status}.`, ok: false };
          let page = stripHtml(raw);
          let usedUrl = res.url || full;
          const rawPlain = String(raw || '').replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
          const rawWall = Consent.looksLikeConsentWall(rawPlain);
          let sawWall = Consent.looksLikeConsentWall(page.text) || (page.text.length < 80 && rawWall);
          let triedTemp = false;
          let viaPrint = false;
          if (sawWall || page.text.length < 80) {
            // Same page in print view / reader view, then a reader proxy. Never hand over a consent wall.
            const candidates = [Consent.withPrintParam(full), Consent.withReaderParam(full), 'https://r.jina.ai/' + full];
            for (const target of candidates) {
              try {
                const got = await fetchPage(target);
                if (!got.res.ok) continue;
                triedTemp = true;
                const nextPage = stripHtml(got.raw);
                if (!Consent.looksLikeConsentWall(nextPage.text) && nextPage.text.length >= 40) {
                  page = nextPage;
                  sawWall = false;
                  viaPrint = true;
                  break;
                }
                if (Consent.looksLikeConsentWall(nextPage.text)) sawWall = true;
              } catch (e) { /* try the next view */ }
            }
          }
          if (sawWall) return { text: Consent.consentWallNote(full), ok: false, consentWall: true };
          if (!page.text.trim()) {
            return { text: `Error: could not read ${full}, the page had almost no readable text. I skipped it and did not use it as a source.`, ok: false };
          }
          const noteLine = viaPrint ? 'Note: the live page wanted a cookie accept, so I read the print view instead.\n' : '';
          return { text: `${noteLine}URL: ${usedUrl}\nTitle: ${page.title}\nVisible text:\n${page.text.slice(0, 3000)}`, ok: true };
        }
        case 'set_alarm':
        case 'set_timer': {
          const isAlarmSvc = !!this.alarms;
          if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) {
            return { text: isAlarmSvc ? 'Not saved: Abliterated mode never sets alarms.' : 'Not saved: Abliterated mode never sets timers.', ok: false };
          }
          const when = String(a.when || a.time || a.at || '').trim();
          const what = String(a.what || a.text || a.task || a.label || '').trim();
          if (isAlarmSvc) {
            if (!when) return { text: 'Error: set_alarm needs a when (for example "7:00 am" or "in 20 minutes").', ok: false };
            const typeRaw = String(a.type || '').toLowerCase();
            const botName = String(a.bot || a.bot_name || '').trim();
            let phrase = '';
            const whenPhrase = /^(?:at|in|today|tomorrow|every|daily|weekdays)\b/i.test(when) ? when : `at ${when}`;
            if (typeRaw === 'timer' || /^\d+\s*(?:second|minute|hour)/i.test(when) && name === 'set_timer') {
              phrase = `set a ${when.replace(/^in\s+/i, '')} timer${what ? ' for ' + what : ''}`;
            } else if (typeRaw === 'reminder') {
              if (/^in\s+/i.test(whenPhrase)) phrase = `${whenPhrase} remind me ${what}`;
              else phrase = `remind me to ${what} ${whenPhrase}`;
            } else {
              const wakeBot = botName && !/^rook$/i.test(botName) && !/^me$/i.test(botName);
              phrase = wakeBot ? `wake ${botName} ${whenPhrase}${what ? ' and ' + what : ''}` : (what && !/^wake up$/i.test(what) & name === 'set_alarm' ? `set an alarm ${whenPhrase} ${what}` : `wake me ${whenPhrase}`);
            }
            const out = this.alarms.handleChat('tool', phrase, { now: Date.now(), bots: (this.alarms.bots ? this.alarms.bots() : []) });
            if (!out || !out.handled) return { text: 'Error: could not read that alarm time. Try 7:00 am, 6:30 tomorrow or in 20 minutes.', ok: false };
            return { text: out.reply, ok: !out.error };
          }
          if (!this.timers) return { text: 'Error: timers are not available here.', ok: false };
          if (!when) return { text: 'Error: set_timer needs a when (for example "at 3pm" or "in 20 minutes").', ok: false };
          if (!what) return { text: 'Error: set_timer needs a what (what the reminder says).', ok: false };
          const out = this.timers.add(when, what);
          return { text: out.message, ok: !!out.ok };
        }
        case 'list_alarms':
        case 'list_timers': {
          const isAlarmSvc = !!this.alarms;
          if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) {
            return { text: isAlarmSvc ? 'Abliterated mode: alarms are off. Nothing is read or written.' : 'Abliterated mode: timers are off. Nothing is read or written.', ok: false };
          }
          if (isAlarmSvc) {
            const st = this.alarms.state();
            if (!st.alarms.length) return { text: 'No alarms saved.', ok: true };
            return { text: st.alarms.map((x) => `#${x.id}: ${x.label} — ${x.timeText} ${x.repeatText} — ${x.enabled ? 'next ' + x.nextText : 'off'}`).join('\n'), ok: true };
          }
          if (!this.timers) return { text: 'Error: timers are not available here.', ok: false };
          return { text: this.timers.listText(), ok: true };
        }
        case 'cancel_alarm':
        case 'cancel_timer': {
          const isAlarmSvc = !!this.alarms;
          if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) {
            return { text: isAlarmSvc ? 'Abliterated mode: alarms are off. Nothing is changed.' : 'Abliterated mode: timers are off. Nothing is changed.', ok: false };
          }
          if (isAlarmSvc) {
            const id = Number(a.id);
            if (!Number.isFinite(id) || id <= 0) return { text: 'Error: cancel_alarm needs an alarm id (a number from list_alarms).', ok: false };
            const out = this.alarms.remove(id);
            return { text: out.ok ? 'alarm deleted.' : (out.error || 'That alarm no longer exists.'), ok: !!out.ok };
          }
          if (!this.timers) return { text: 'Error: timers are not available here.', ok: false };
          const id = Number(a.id);
          if (!Number.isFinite(id) || id <= 0) return { text: 'Error: cancel_timer needs a timer id (a number from list_timers).', ok: false };
          const out = this.timers.cancel(id);
          return { text: out.message, ok: !!out.ok };
        }
        default:
          return { text: `Error: unknown tool '${name}'. Available desktop tools: ${ALL_TOOL_NAMES.join(', ')}.`, ok: false };
      }
    } catch (e) {
      return { text: `Error: ${e && e.message ? e.message : 'tool failed'}`, ok: false };
    }
  }

  async notifyFile(file) {
    if (!file) return;
    if (this.onFileMade) { try { this.onFileMade(file); } catch (e) { /* UI callback must not break tools */ } }
    if (!this.libraryAdd) return;
    if (this.memory && this.memory.isIncognito && this.memory.isIncognito()) return;
    const name = path.basename(String(file));
    if (!name) return;
    const botId = Number(this.memory && this.memory.botId) || 1;
    try {
      await this.libraryAdd({ botId, kind: Library.kindOfFile(name), title: name, ref: name, preview: '', createdAt: Date.now() });
    } catch (e) { /* Library recording is best effort and must never break a tool */ }
  }
}

module.exports = { ToolRunner, TOOL_NAMES, ALL_TOOL_NAMES, fetchImage, stripHtml, decodeHtml, imageSizeFor, imageNameFor, rewriteEditPrompt, IMAGE_EDIT_SYSTEM, editAsk };
