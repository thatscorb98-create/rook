'use strict';
// Piece 47: Approval Inbox. Shared words and rules mirror ApprovalInbox.kt.
// One waiting list for every bot's approvals, plus kept history. Approve/Deny drive the live askApproval promise.

const { AlwaysAllowRules } = require('./always-allow');

const ApprovalInboxRules = {
  TITLE: 'Approvals',
  INBOX_TITLE: 'Approval Inbox',
  WAITING_TITLE: 'Waiting on you',
  HISTORY_TITLE: 'History',
  EMPTY: 'Nothing is waiting on you.',
  HISTORY_EMPTY: 'No decisions yet.',
  OFF_LINE: 'Approvals: off',
  OFF_BODY: 'Abliterated mode: approvals list is off. The Approve button in chat still works.',
  LEAD: 'Everything waiting on you from every bot. Approve or deny here acts on the real card.',

  APPROVE: 'Approve',
  DENY: 'Deny',
  DISMISS: 'Dismiss',
  SNOOZE_15: 'Snooze 15 min',
  SNOOZE_1H: 'Snooze 1 hour',
  SNOOZE_TOMORROW: 'Snooze Tomorrow',

  SNOOZE_15_KEY: '15m',
  SNOOZE_1H_KEY: '1h',
  SNOOZE_TOMORROW_KEY: 'tomorrow',
  SNOOZE_CHOICES: ['15m', '1h', 'tomorrow'],

  BOT_PREFIX: 'Bot: ',
  CHAT_PREFIX: 'Chat: ',
  ASKED_PREFIX: 'Asked: ',
  RISK_HIGH: 'High risk',
  RISK_MEDIUM: 'Medium risk',
  RISK_LOW: 'Low risk',

  STATUS_WAITING: 'waiting',
  STATUS_APPROVED: 'approved',
  STATUS_DENIED: 'denied',
  STATUS_SNOOZED: 'snoozed',
  STATUS_DISMISSED: 'dismissed',

  APPROVED: 'Approved',
  DENIED: 'Denied',
  SNOOZED: 'Snoozed',
  DISMISSED: 'Dismissed',

  riskFor(tool, action = '') {
    const t = String(tool || '').trim().toLowerCase();
    const a = String(action || '').trim().toLowerCase();
    const high = new Set(['request_payment', 'stripe_payment_link', 'stripe_refund', 'delete_task', 'calendar_delete', 'gcal_delete', 'github_close_issue', 'github_delete_issue', 'web_action', 'booking_confirm', 'booking_cancel', 'payment_use', 'payment_handoff']);
    if (high.has(t)) return 'high';
    if (a.includes('delete') || a.includes('refund') || a.includes('pay ') || a.startsWith('pay ')) return 'high';
    const medium = new Set(['gmail_send', 'send_sms', 'open_sms_draft', 'share_message', 'calendar_create', 'calendar_update', 'gcal_create', 'gcal_update', 'drive_upload', 'github_create_issue', 'github_comment', 'request_payment', 'mail_send', 'stripe_payment_link', 'stripe_refund', 'mcp_call', 'open_url', 'run_command', 'open_app', 'slack_send', 'slack_reply', 'slack_dm', 'teams_send', 'x_post', 'x_reply']);
    if (medium.has(t)) return 'medium';
    return 'low';
  },

  riskLabel(risk) {
    const r = String(risk || '').trim().toLowerCase();
    if (r === 'high') return this.RISK_HIGH;
    if (r === 'medium') return this.RISK_MEDIUM;
    return this.RISK_LOW;
  },

  badgeSuffix(count) { return Number(count) > 0 ? ` · ${Number(count)} waiting` : ''; },
  waitingTitle(count) { return this.WAITING_TITLE + this.badgeSuffix(count); },

  snoozeLabel(choice) {
    if (choice === this.SNOOZE_15_KEY) return this.SNOOZE_15;
    if (choice === this.SNOOZE_1H_KEY) return this.SNOOZE_1H;
    if (choice === this.SNOOZE_TOMORROW_KEY) return this.SNOOZE_TOMORROW;
    return '';
  },

  /** 15 min or 1 hour from now. Tomorrow means the next local day at 09:00. */
  snoozeUntil(now, choice) {
    if (choice === this.SNOOZE_15_KEY) return now + 15 * 60 * 1000;
    if (choice === this.SNOOZE_1H_KEY) return now + 60 * 60 * 1000;
    if (choice === this.SNOOZE_TOMORROW_KEY) {
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d.getTime();
    }
    return now + 15 * 60 * 1000;
  },

  formatTime(at) {
    const n = Number(at) || 0;
    if (n <= 0) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const d = new Date(n);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${months[d.getMonth()]} ${d.getDate()}, ${hh}:${mm}`;
  },

  historyTitle(action) {
    if (action === this.STATUS_APPROVED) return this.APPROVED;
    if (action === this.STATUS_DENIED) return this.DENIED;
    if (action === this.STATUS_SNOOZED) return this.SNOOZED;
    if (action === this.STATUS_DISMISSED) return this.DISMISSED;
    return String(action || '');
  },

  historyLine(e) {
    const whenText = this.formatTime(e.at);
    const snooze = e.action === this.STATUS_SNOOZED && Number(e.snoozeUntil) > 0 ? ` until ${this.formatTime(e.snoozeUntil)}` : '';
    const src = String(e.source || '');
    const auto = (src === 'Auto Review (global)' || src === 'Auto Review (this bot)') ? ` · ${src}` : '';
    return `${this.historyTitle(e.action)}${snooze}${auto} · ${this.BOT_PREFIX}${e.botName || 'Rook'} · ${this.CHAT_PREFIX}${e.chat || 'Chat'} · ${whenText}`;
  },
};

function cleanText(v, max = 400) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

class ApprovalInboxStore {
  constructor({ memoryFile, clock = () => Date.now() } = {}) {
    this.memoryFile = memoryFile;
    this.clock = clock;
  }
  _db() {
    const db = this.memoryFile.load();
    if (!Array.isArray(db.approvals)) db.approvals = [];
    if (!Array.isArray(db.approvalHistory)) db.approvalHistory = [];
    return db;
  }
  all() {
    const db = this._db();
    return [...db.approvals].sort((a, b) => Number(a.id) - Number(b.id));
  }
  get(id) {
    return this.all().find((r) => Number(r.id) === Number(id)) || null;
  }
  /** Snoozed rows come back to the waiting list when their time has passed. */
  waiting(now = this.clock()) {
    const db = this._db();
    let changed = false;
    for (const r of db.approvals) {
      if (r && r.status === ApprovalInboxRules.STATUS_SNOOZED && Number(r.snoozeUntil) > 0 && Number(r.snoozeUntil) <= now) {
        r.status = ApprovalInboxRules.STATUS_WAITING;
        r.decided = 0;
        r.snoozeUntil = 0;
        changed = true;
      }
    }
    if (changed) this.memoryFile.save();
    return db.approvals.filter((r) => r && r.status === ApprovalInboxRules.STATUS_WAITING)
      .sort((a, b) => Number(a.id) - Number(b.id));
  }
  history() {
    const db = this._db();
    return [...db.approvalHistory].sort((a, b) => Number(b.at) - Number(a.at) || Number(b.id) - Number(a.id));
  }
  add(details, ctx = {}, now = this.clock()) {
    const db = this._db();
    const d = details && typeof details === 'object' ? details : {};
    const c = ctx && typeof ctx === 'object' ? ctx : {};
    const tool = cleanText(d.action || d.tool || '', 80);
    const what = cleanText(d.asked || d.title || d.action || 'Action', 300);
    const target = cleanText(d.title || '', 160);
    const detail = String(d.detail == null ? '' : d.detail).slice(0, 4000);
    const extra = String(d.extra == null ? '' : d.extra).slice(0, 4000);
    const id = this.memoryFile.nextId(db.approvals, 'approvals');
    const botName = cleanText(c.botName || c.name || 'Rook', 60) || 'Rook';
    const offer = AlwaysAllowRules.offerForDetails(d, c);
    const rec = {
      id,
      tool,
      what,
      target,
      detail,
      extra,
      status: ApprovalInboxRules.STATUS_WAITING,
      made: now,
      decided: 0,
      botId: Number(c.botId) || 1,
      botName,
      chat: cleanText(c.chat || 'Chat', 80) || 'Chat',
      risk: ApprovalInboxRules.riskFor(tool, what),
      snoozeUntil: 0,
      alwaysAllowKey: offer ? offer.key : '',
      alwaysAllowLine: offer ? AlwaysAllowRules.cardLine(botName, offer) : '',
      alwaysTool: offer ? offer.tool : '',
      alwaysScope: offer ? offer.scope : '',
    };
    db.approvals.push(rec);
    this.memoryFile.save();
    return { ...rec };
  }
  setStatus(id, status, now = this.clock()) {
    const db = this._db();
    const rec = db.approvals.find((r) => Number(r.id) === Number(id));
    if (!rec) return false;
    rec.status = status;
    rec.decided = now;
    if (status !== ApprovalInboxRules.STATUS_SNOOZED) rec.snoozeUntil = 0;
    this.memoryFile.save();
    return true;
  }
  setSnooze(id, until, now = this.clock()) {
    const db = this._db();
    const rec = db.approvals.find((r) => Number(r.id) === Number(id));
    if (!rec) return false;
    rec.status = ApprovalInboxRules.STATUS_SNOOZED;
    rec.decided = now;
    rec.snoozeUntil = until;
    this.memoryFile.save();
    return true;
  }
  addHistory(rec, action, at, snoozeUntil = 0, source = '') {
    const db = this._db();
    const id = this.memoryFile.nextId(db.approvalHistory, 'approvalHistory');
    const entry = {
      id,
      approvalId: Number(rec.id) || 0,
      what: cleanText(rec.what || '', 300),
      target: rec.target || '',
      botId: Number(rec.botId) || 1,
      botName: rec.botName || 'Rook',
      chat: rec.chat || 'Chat',
      risk: rec.risk || 'medium',
      action,
      at,
      snoozeUntil,
      source: String(source || ''),
    };
    db.approvalHistory.push(entry);
    this.memoryFile.save();
    return entry;
  }
}

function decorateRecord(r) {
  return {
    ...r,
    riskLabel: ApprovalInboxRules.riskLabel(r.risk),
    askedText: ApprovalInboxRules.formatTime(r.made),
    canAct: r.status === ApprovalInboxRules.STATUS_WAITING || r.status === ApprovalInboxRules.STATUS_SNOOZED,
  };
}

class ApprovalInboxService {
  constructor({ store, incognito = () => false, clock = () => Date.now(), onAsk = null, onSettle = null, onChange = null, onAlwaysAllow = null } = {}) {
    this.store = store;
    this.incognito = incognito;
    this.clock = clock;
    this.onAsk = onAsk;
    this.onSettle = onSettle;
    this.onChange = onChange;
    this.onAlwaysAllow = onAlwaysAllow;
    this.pending = new Map();
  }
  _changed() { try { if (this.onChange) this.onChange(this.state()); } catch (e) { /* UI refresh is best effort */ } }
  isOff() { return !!this.incognito(); }
  /** Piece 49: records an automatic decision in history with its source label. No waiting card is made. */
  recordAutoDecision(details, ctx = {}, approved = false, source = '') {
    if (this.isOff()) return null;
    const d = details && typeof details === 'object' ? details : {};
    const c = ctx && typeof ctx === 'object' ? ctx : {};
    const tool = cleanText(d.action || d.tool || '', 80);
    const what = cleanText(d.asked || d.title || d.action || 'Action', 300);
    const rec = {
      what,
      target: cleanText(d.title || '', 160),
      botId: Number(c.botId) || 1,
      botName: cleanText(c.botName || c.name || 'Rook', 60) || 'Rook',
      chat: cleanText(c.chat || 'Chat', 80) || 'Chat',
      risk: ApprovalInboxRules.riskFor(tool, what),
    };
    const action = approved ? ApprovalInboxRules.STATUS_APPROVED : ApprovalInboxRules.STATUS_DENIED;
    const entry = this.store.addHistory(rec, action, this.clock(), 0, source);
    this._changed();
    return entry;
  }
  ask(details, ctx = {}) {
    if (this.isOff()) return Promise.resolve(false);
    const rec = this.store.add(details, ctx, this.clock());
    const promise = new Promise((resolve) => {
      this.pending.set(rec.id, { resolve, record: rec });
    });
    if (this.onAsk) { try { this.onAsk(rec); } catch (e) { /* modal is best effort */ } }
    this._changed();
    return promise;
  }
  _live(id) { return this.pending.get(Number(id)) || null; }
  _settle(rec, approved) {
    const live = this._live(rec.id);
    if (live) {
      this.pending.delete(Number(rec.id));
      try { live.resolve(!!approved); } catch (e) { /* ignore */ }
    }
    if (this.onSettle) { try { this.onSettle(rec, !!approved); } catch (e) { /* ignore */ } }
  }
  _eligible(id) {
    const rec = this.store.get(id);
    if (!rec) return { ok: false, error: 'That approval no longer exists.' };
    if (![ApprovalInboxRules.STATUS_WAITING, ApprovalInboxRules.STATUS_SNOOZED].includes(rec.status)) {
      return { ok: false, error: 'That approval was already decided.' };
    }
    return { ok: true, rec };
  }
  _decide(id, approve) {
    if (this.isOff()) return { ok: false, error: ApprovalInboxRules.OFF_LINE };
    const check = this._eligible(id);
    if (!check.ok) return check;
    const rec = check.rec;
    const now = this.clock();
    const status = approve ? ApprovalInboxRules.STATUS_APPROVED : ApprovalInboxRules.STATUS_DENIED;
    this.store.setStatus(rec.id, status, now);
    this.store.addHistory(rec, status, now);
    const live = this._live(rec.id);
    this._settle(rec, approve);
    this._changed();
    const action = rec.what || rec.target || 'Action';
    return { ok: true, live: !!live, text: approve ? `Approved: ${action}` : `Denied: cancelled — ${action}.` };
  }
  approve(id) { return this._decide(id, true); }
  deny(id) { return this._decide(id, false); }
  approveAlways(id) {
    if (this.isOff()) return { ok: false, error: ApprovalInboxRules.OFF_LINE };
    const check = this._eligible(id);
    if (!check.ok) return check;
    const rec = check.rec;
    if (!rec.alwaysAllowKey || !rec.alwaysTool || !rec.alwaysScope) return { ok: false, error: 'This action always asks. Only harmless kinds can be remembered.' };
    if (typeof this.onAlwaysAllow !== 'function') return { ok: false, error: 'Always allow is not available here.' };
    let saved = null;
    try { saved = this.onAlwaysAllow(rec); } catch (e) { saved = { ok: false, error: 'Could not save that rule.' }; }
    if (!saved || !saved.ok) return saved || { ok: false, error: 'Could not save that rule.' };
    const now = this.clock();
    this.store.setStatus(rec.id, ApprovalInboxRules.STATUS_APPROVED, now);
    this.store.addHistory(rec, ApprovalInboxRules.STATUS_APPROVED, now, 0, 'Always allowed');
    const live = this._live(rec.id);
    this._settle(rec, true);
    this._changed();
    return { ok: true, live: !!live, text: saved.text || saved.message || `Approved: ${rec.what || rec.target || 'Action'}` };
  }
  snooze(id, choice) {
    if (this.isOff()) return { ok: false, error: ApprovalInboxRules.OFF_LINE };
    if (!ApprovalInboxRules.SNOOZE_CHOICES.includes(choice)) return { ok: false, error: 'Pick 15 min, 1 hour or Tomorrow.' };
    const check = this._eligible(id);
    if (!check.ok) return check;
    const rec = check.rec;
    const now = this.clock();
    const until = ApprovalInboxRules.snoozeUntil(now, choice);
    this.store.setSnooze(rec.id, until, now);
    this.store.addHistory(rec, ApprovalInboxRules.STATUS_SNOOZED, now, until);
    this._changed();
    return { ok: true, until, text: `Snoozed until ${ApprovalInboxRules.formatTime(until)}.` };
  }
  dismiss(id) {
    if (this.isOff()) return { ok: false, error: ApprovalInboxRules.OFF_LINE };
    const check = this._eligible(id);
    if (!check.ok) return check;
    const rec = check.rec;
    const now = this.clock();
    this.store.setStatus(rec.id, ApprovalInboxRules.STATUS_DISMISSED, now);
    this.store.addHistory(rec, ApprovalInboxRules.STATUS_DISMISSED, now);
    this._settle(rec, false);
    this._changed();
    return { ok: true, text: `Dismissed: cancelled — ${rec.what || rec.target || 'Action'}.` };
  }
  state(now = this.clock()) {
    if (this.isOff()) {
      return {
        off: true, line: ApprovalInboxRules.OFF_LINE, body: ApprovalInboxRules.OFF_BODY,
        title: ApprovalInboxRules.TITLE, inboxTitle: ApprovalInboxRules.INBOX_TITLE, lead: ApprovalInboxRules.LEAD,
        waitingTitle: ApprovalInboxRules.WAITING_TITLE, waitingCount: 0, waiting: [], history: [],
        empty: ApprovalInboxRules.EMPTY, historyEmpty: ApprovalInboxRules.HISTORY_EMPTY,
        historyTitle: ApprovalInboxRules.HISTORY_TITLE,
        labels: {
          approve: ApprovalInboxRules.APPROVE, deny: ApprovalInboxRules.DENY, always: AlwaysAllowRules.BUTTON,
          snooze15: ApprovalInboxRules.SNOOZE_15, snooze1h: ApprovalInboxRules.SNOOZE_1H,
          snoozeTomorrow: ApprovalInboxRules.SNOOZE_TOMORROW, dismiss: ApprovalInboxRules.DISMISS,
        },
      };
    }
    const waiting = this.store.waiting(now).map(decorateRecord);
    const history = this.store.history().map((h) => ({
      ...h,
      title: ApprovalInboxRules.historyTitle(h.action),
      line: ApprovalInboxRules.historyLine(h),
      riskLabel: ApprovalInboxRules.riskLabel(h.risk),
    }));
    return {
      off: false, title: ApprovalInboxRules.TITLE, inboxTitle: ApprovalInboxRules.INBOX_TITLE,
      lead: ApprovalInboxRules.LEAD, waitingTitle: ApprovalInboxRules.waitingTitle(waiting.length),
      waitingCount: waiting.length, waiting, history,
      empty: ApprovalInboxRules.EMPTY, historyEmpty: ApprovalInboxRules.HISTORY_EMPTY,
      historyTitle: ApprovalInboxRules.HISTORY_TITLE,
      labels: {
        approve: ApprovalInboxRules.APPROVE, deny: ApprovalInboxRules.DENY,
        snooze15: ApprovalInboxRules.SNOOZE_15, snooze1h: ApprovalInboxRules.SNOOZE_1H,
        snoozeTomorrow: ApprovalInboxRules.SNOOZE_TOMORROW, dismiss: ApprovalInboxRules.DISMISS,
      },
      badgeSuffix: ApprovalInboxRules.badgeSuffix(waiting.length),
      waitingPrefix: ApprovalInboxRules.WAITING_TITLE,
    };
  }
}

module.exports = { ApprovalInboxRules, ApprovalInboxStore, ApprovalInboxService };
