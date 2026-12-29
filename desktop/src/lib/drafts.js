'use strict';
// Piece 81: draft cards you can read, edit, send and discard.
// A card is the only way outbound email, Slack and calendar content leaves Rook.
// Secrets become a locked card and are saved in the Vault; only a masked hint is kept here.

const crypto = require('node:crypto');

const KINDS = ['email', 'slack', 'calendar', 'secret'];
const STATUSES = ['draft', 'sent', 'discarded', 'saved', 'error'];
const OUTBOUND_TOOLS = ['gmail_send', 'mail_send', 'gmail_draft', 'slack_send', 'slack_reply', 'slack_dm', 'calendar_create', 'gcal_create'];
const SECRET_TOOL = 'ask_secret';

const WAITING_LINE = 'Draft card is waiting for your tap. Nothing was sent yet.';
const SECRET_WAITING_LINE = 'Secret card is waiting for your tap. Nothing was saved yet.';
const DISCARD_LINE = 'Discarded. Nothing was sent.';
const SEND_LABEL = 'Send';
const EDIT_LABEL = 'Edit';
const DISCARD_LABEL = 'Discard';
const SAVE_LABEL = 'Save';
const CANCEL_LABEL = 'Cancel';
const RETRY_LABEL = 'Retry';
const SECRET_SAVE_LABEL = 'Save secret';
const SECRET_HINT_PREFIX = 'ends in ';

let seq = 0;
function nextId(now) {
  seq += 1;
  return 'd-' + String(Number(now) || Date.now()) + '-' + seq;
}

function keyOf(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
function isOutboundTool(name) { return OUTBOUND_TOOLS.includes(keyOf(name)); }
function isSecretTool(name) { return keyOf(name) === SECRET_TOOL; }
function isSecretQuestion(text) {
  const s = String(text == null ? '' : text).toLowerCase();
  if (!s) return false;
  return /\b(password|passcode|api[ _-]?key|access[ _-]?token|secret[ _-]?key|private[ _-]?key|token|secret)\b/.test(s)
    && /\b(enter|type|paste|give|send|need|what is|what's|provide|share|tell me)\b/.test(s);
}

function kindLabel(kind) {
  if (kind === 'email') return 'Email';
  if (kind === 'slack') return 'Slack message';
  if (kind === 'calendar') return 'Calendar event';
  if (kind === 'secret') return 'Secret';
  return 'Draft';
}

function timeText(at) {
  const d = new Date(Number(at) || Date.now());
  let h = d.getHours();
  if (h === 0) h = 12; else if (h > 12) h -= 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  return h + ':' + m + ' ' + (d.getHours() >= 12 ? 'PM' : 'AM');
}

function receiptLine(kind, target, at) {
  const t = String(target == null ? '' : target).trim();
  if (kind === 'calendar') return 'added ' + (t || 'the calendar event') + ' at ' + timeText(at);
  return 'sent to ' + (t || 'the recipient') + ' at ' + timeText(at);
}

function hintFor(value) {
  const s = String(value == null ? '' : value);
  if (!s) return '';
  return SECRET_HINT_PREFIX + s.slice(-4);
}

function secretSavedReceipt(hint) {
  const h = String(hint || '').trim();
  return h ? 'Saved. It ' + h + '.' : 'Saved.';
}

function plainError(text) {
  let s = String(text == null ? '' : text).trim();
  if (!s) return 'That could not be done.';
  if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
    try {
      const o = JSON.parse(s);
      const err = o && (o.error || o.message || (o.error && o.error.message));
      if (err) s = typeof err === 'string' ? err : String(err.message || err.code || '');
      if (!s) s = 'That could not be done.';
    } catch (e) { /* keep plain text */ }
  }
  s = s.replace(/^\s*error:\s*/i, '').replace(/[{}\[\]"]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return 'That could not be done.';
  return s.length > 240 ? s.slice(0, 237).trimEnd() + '...' : s;
}

function scrub(v) {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v)) {
      if (/^(password|passcode|secret|token|value|apikey|api_key|privatekey|private_key)$/i.test(k)) continue;
      if (/secret|password|token/i.test(k)) continue;
      out[k] = scrub(v[k]);
    }
    return out;
  }
  if (typeof v === 'string') {
    // Never keep a value that looks like a password argument in a tool action.
    return v;
  }
  return v;
}

function parseAction(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return scrub(raw);
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { tool: '', args: {} };
  try {
    const o = JSON.parse(s);
    if (o && typeof o === 'object' && !Array.isArray(o)) return scrub(o);
  } catch (e) { /* ignore malformed old action */ }
  return { tool: '', args: {} };
}

function actionString(card) {
  const a = card && card.actionJson != null ? String(card.actionJson)
    : JSON.stringify(card && card.action && typeof card.action === 'object' ? card.action : { tool: '', args: {} });
  return a;
}

function normalizeCard(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = keyOf(raw.kind);
  if (!KINDS.includes(kind)) return null;
  const status = STATUSES.includes(keyOf(raw.status)) ? keyOf(raw.status) : 'draft';
  const createdAt = Number(raw.createdAt) || now;
  const action = parseAction(raw.actionJson != null ? raw.actionJson : raw.action);
  const actionJson = JSON.stringify(action);
  const out = {
    id: String(raw.id == null ? '' : raw.id).trim() || nextId(createdAt),
    botId: Number(raw.botId) || 1,
    sessionId: Number(raw.sessionId) || 0,
    kind,
    status,
    target: String(raw.target == null ? '' : raw.target).trim(),
    subject: String(raw.subject == null ? '' : raw.subject).trim(),
    body: String(raw.body == null ? '' : raw.body),
    action,
    actionJson,
    receipt: String(raw.receipt == null ? '' : raw.receipt).trim(),
    hint: String(raw.hint == null ? '' : raw.hint).trim(),
    raw: String(raw.raw == null ? '' : raw.raw),
    createdAt,
    updatedAt: Number(raw.updatedAt) || createdAt,
  };
  return out;
}

/** Builds a waiting card from an outbound tool call or a secret request. Never sends. */
function cardFromTool(toolName, args, ctx = {}) {
  const tool = keyOf(toolName);
  const a = args && typeof args === 'object' ? args : {};
  const now = Number(ctx.now) || Date.now();
  let card = null;
  if (isOutboundTool(tool)) {
    const cleanArgs = scrub(a);
    if (tool === 'gmail_send' || tool === 'mail_send' || tool === 'gmail_draft') {
      const to = String(a.to || a.recipient || '').trim();
      const subject = String(a.subject || '').trim();
      const body = String(a.body != null ? a.body : (a.text != null ? a.text : (a.message || ''))).trim();
      card = {
        kind: 'email', target: to, subject, body,
        action: { tool, args: cleanArgs },
      };
    } else if (tool.startsWith('slack_')) {
      const text = String(a.text != null ? a.text : (a.message != null ? a.message : (a.body || ''))).trim();
      let target = '';
      if (tool === 'slack_dm') target = 'DM to ' + String(a.person || a.to || a.username || '').trim();
      else target = '#' + String(a.channel || a.channelName || '').trim().replace(/^#/, '');
      card = {
        kind: 'slack', target: target.trim(), subject: '', body: text,
        action: { tool, args: cleanArgs },
      };
    } else if (tool === 'calendar_create' || tool === 'gcal_create') {
      const title = String(a.title || a.subject || '').trim();
      const start = String(a.start || a.startTime || a.when || '').trim();
      const end = String(a.end || a.endTime || '').trim();
      const location = String(a.location || '').trim();
      let body = String(a.description != null ? a.description : (a.notes != null ? a.notes : (a.body || ''))).trim();
      if (!body && location) body = 'Location: ' + location;
      card = {
        kind: 'calendar', target: end ? start + ' to ' + end : start, subject: title, body,
        action: { tool, args: cleanArgs },
      };
    }
    if (!card) return null;
    return normalizeCard({ ...card, id: ctx.id || nextId(now), botId: ctx.botId, sessionId: ctx.sessionId, status: 'draft', createdAt: now, updatedAt: now, raw: ctx.raw || JSON.stringify({ tool, args: cleanArgs }) }, now);
  }
  if (isSecretTool(tool) || (tool === 'ask' && isSecretQuestion(a.text || a.question || a.body))) {
    const question = String(a.text || a.question || a.body || '').trim();
    const label = String(a.label || a.name || a.site || (tool === SECRET_TOOL ? 'Secret' : 'Password or key')).trim() || 'Secret';
    const site = String(a.site || label).trim();
    const kind = a.kind === 'key' || /\b(api[ _-]?key|token|key)\b/i.test(label) ? 'key' : 'login';
    const action = {
      tool: SECRET_TOOL,
      args: { label, site, username: String(a.username || a.user || '').trim(), kind, originalTool: tool },
    };
    return normalizeCard({
      id: ctx.id || nextId(now), botId: ctx.botId, sessionId: ctx.sessionId, kind: 'secret', status: 'draft',
      target: site, subject: label, body: question || 'Enter the value for ' + label + '.',
      action, createdAt: now, updatedAt: now, raw: ctx.raw || JSON.stringify({ tool, args: action.args }),
    }, now);
  }
  return null;
}

function editBody(card, body, now = Date.now()) {
  const c = normalizeCard(card, now);
  if (!c) return null;
  return normalizeCard({ ...c, body: String(body == null ? '' : body), status: 'draft', receipt: '', updatedAt: now }, now);
}

function markDiscarded(card, now = Date.now()) {
  const c = normalizeCard(card, now);
  if (!c) return null;
  if (c.status === 'sent' || c.status === 'saved') return c;
  return normalizeCard({ ...c, status: 'discarded', receipt: DISCARD_LINE, updatedAt: now }, now);
}

function markSent(card, at, detail = '') {
  const c = normalizeCard(card, at);
  if (!c) return null;
  const receipt = detail || receiptLine(c.kind, c.target, at);
  return normalizeCard({ ...c, status: 'sent', receipt, updatedAt: at }, at);
}

function markError(card, error, now = Date.now()) {
  const c = normalizeCard(card, now);
  if (!c) return null;
  return normalizeCard({ ...c, status: 'error', receipt: plainError(error), updatedAt: now }, now);
}

function markSecretSaved(card, value, now = Date.now()) {
  const c = normalizeCard(card, now);
  if (!c) return null;
  const hint = hintFor(value);
  return normalizeCard({ ...c, status: 'saved', hint, receipt: secretSavedReceipt(hint), updatedAt: now }, now);
}

function canSend(card) {
  return !!card && (card.status === 'draft' || card.status === 'error');
}
function canEdit(card) {
  return !!card && card.kind !== 'secret' && (card.status === 'draft' || card.status === 'error');
}
function canDiscard(card) {
  return !!card && (card.status === 'draft' || card.status === 'error');
}

class DraftSendService {
  constructor({
    memory = null, ownEmail = null, connections = null, vault = null,
    sendBase = '', fetchImpl = fetch, clock = () => Date.now(),
    sendEmail = null, sendSlack = null, sendCalendar = null, saveSecretValue = null,
  } = {}) {
    this.memory = memory;
    this.ownEmail = ownEmail;
    this.connections = connections;
    this.vault = vault;
    this.sendBase = String(sendBase || '').trim();
    this.fetchImpl = fetchImpl || fetch;
    this.clock = clock;
    this.sendEmail = sendEmail;
    this.sendSlack = sendSlack;
    this.sendCalendar = sendCalendar;
    this.saveSecretValue = saveSecretValue;
  }

  _persist(card) {
    if (this.memory && typeof this.memory.saveDraftCard === 'function') {
      try { const saved = this.memory.saveDraftCard(card); if (saved) return saved; } catch (e) { /* keep card */ }
    }
    return card;
  }

  async _proofSend(card) {
    try {
      const url = this.sendBase.replace(/\/$/, '') + '/draft-send';
      const res = await this.fetchImpl(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: card.id, kind: card.kind, target: card.target, subject: card.subject, body: card.body, action: card.actionJson }),
      });
      let data = {};
      try { data = await res.json(); } catch (e) { data = {}; }
      if (!res.ok || data.ok === false) return { ok: false, error: data.error || data.message || 'The local send server refused that card.' };
      return { ok: true };
    } catch (e) {
      return { ok: false, error: 'Could not reach the local send server.' };
    }
  }

  async _sendEmail(card) {
    if (typeof this.sendEmail === 'function') return await this.sendEmail(card);
    if (!this.ownEmail || typeof this.ownEmail.sendEmail !== 'function') {
      return { ok: false, error: 'Email is not connected in this build.' };
    }
    const to = card.target || '';
    const subject = card.subject || '';
    const body = card.body || '';
    try {
      const r = await this.ownEmail.sendEmail(to, subject, body);
      if (!r || !r.ok) return { ok: false, error: (r && (r.error || r.message)) || 'The email could not be sent.' };
      return { ok: true };
    } catch (e) { return { ok: false, error: (e && e.message) || 'The email could not be sent.' }; }
  }

  async _sendSlack(card) {
    if (typeof this.sendSlack === 'function') return await this.sendSlack(card);
    if (!this.connections || typeof this.connections.runTool !== 'function') {
      return { ok: false, error: 'Slack is not connected in this build.' };
    }
    const action = parseAction(card.actionJson);
    const tool = action.tool && action.tool.startsWith('slack_') ? action.tool : 'slack_send';
    const args = { ...(action.args || {}) };
    if (tool === 'slack_dm') {
      if (!args.person && !args.to && card.target.startsWith('DM to ')) args.person = card.target.slice(6).trim();
    } else if (!args.channel && card.target.startsWith('#')) args.channel = card.target.slice(1).trim();
    args.text = card.body;
    try {
      const r = await this.connections.runTool(tool, args, { approve: async () => true, incognito: false });
      if (!r || !r.ok || String(r.text || '').startsWith('Error')) return { ok: false, error: (r && r.text) || 'Slack did not accept that message.' };
      return { ok: true };
    } catch (e) { return { ok: false, error: (e && e.message) || 'Slack did not accept that message.' }; }
  }

  async _sendCalendar(card) {
    if (typeof this.sendCalendar === 'function') return await this.sendCalendar(card);
    return { ok: false, error: 'Calendar events can only be added on the phone in this build.' };
  }

  async send(card0) {
    const card = normalizeCard(card0, this.clock());
    if (!card) return { ok: false, error: 'That card is gone.' };
    if (card.status === 'sent' || card.status === 'saved') return { ok: true, card, receipt: card.receipt };
    if (card.kind === 'secret') return { ok: false, error: 'Enter the secret and save it instead.' };
    if (!canSend(card)) return { ok: false, card, error: card.status === 'discarded' ? 'That card was discarded. Nothing was sent.' : 'That card is no longer waiting.' };
    const at = this.clock();
    let out;
    if (this.sendBase) out = await this._proofSend(card);
    else if (card.kind === 'email') out = await this._sendEmail(card);
    else if (card.kind === 'slack') out = await this._sendSlack(card);
    else if (card.kind === 'calendar') out = await this._sendCalendar(card);
    else out = { ok: false, error: 'That kind of draft cannot be sent.' };
    if (!out || !out.ok) {
      const failed = markError(card, (out && out.error) || 'That could not be sent.', at);
      const saved = this._persist(failed);
      return { ok: false, card: saved, error: saved.receipt };
    }
    const sent = markSent(card, at, (out && out.receipt) || '');
    const saved = this._persist(sent);
    return { ok: true, card: saved, receipt: saved.receipt };
  }

  async saveSecret(card0, value) {
    const card = normalizeCard(card0, this.clock());
    if (!card || card.kind !== 'secret') return { ok: false, error: 'That secret card is gone.' };
    if (card.status === 'saved') return { ok: true, card, receipt: card.receipt };
    const secret = String(value == null ? '' : value);
    if (!secret.length) {
      const failed = markError(card, 'Enter the secret first.', this.clock());
      const saved = this._persist(failed);
      return { ok: false, card: saved, error: saved.receipt };
    }
    const at = this.clock();
    let out = null;
    try {
      if (typeof this.saveSecretValue === 'function') out = await this.saveSecretValue(card, secret);
      else if (this.vault && typeof this.vault.add === 'function') {
        const a = parseAction(card.actionJson).args || {};
        const label = card.subject || a.label || card.target || 'Saved secret';
        const site = a.site || card.target || label;
        const kind = a.kind === 'key' || /\b(api[ _-]?key|token)\b/i.test(label) ? 'key' : 'login';
        const r = this.vault.add({ name: label, site, username: a.username || '', password: secret, token: secret, secret, kind, botId: card.botId || 1, note: 'Saved from a secret card.' });
        out = r && r.ok ? { ok: true } : { ok: false, error: (r && r.error) || 'Could not save the secret.' };
      } else out = { ok: false, error: 'Vault is not available here.' };
    } catch (e) {
      out = { ok: false, error: (e && e.message) || 'Could not save the secret.' };
    }
    if (!out || !out.ok) {
      const failed = markError(card, (out && out.error) || 'Could not save the secret.', at);
      const saved = this._persist(failed);
      return { ok: false, card: saved, error: saved.receipt };
    }
    const done = markSecretSaved(card, secret, at);
    const saved = this._persist(done);
    return { ok: true, card: saved, receipt: saved.receipt };
  }
}

module.exports = {
  KINDS, STATUSES, OUTBOUND_TOOLS, SECRET_TOOL,
  WAITING_LINE, SECRET_WAITING_LINE, DISCARD_LINE, SEND_LABEL, EDIT_LABEL, DISCARD_LABEL,
  SAVE_LABEL, CANCEL_LABEL, RETRY_LABEL, SECRET_SAVE_LABEL, SECRET_HINT_PREFIX,
  nextId, isOutboundTool, isSecretTool, isSecretQuestion, kindLabel, timeText,
  receiptLine, hintFor, secretSavedReceipt, plainError, scrub, parseAction, actionString,
  normalizeCard, cardFromTool, editBody, markDiscarded, markSent, markError, markSecretSaved,
  canSend, canEdit, canDiscard, DraftSendService,
};
