'use strict';
// Piece 42: desktop Auto Review rules, mirrored from AutoReview.kt.
// Same action types, exact-only match, deny-wins order, restricted actions and plain run log.

const fs = require('node:fs');
const path = require('node:path');

const AutoReviewRules = {
  SEND_EMAIL: 'send_email',
  SEND_SMS: 'send_sms',
  MCP_WRITE: 'mcp_write',
  DELETE: 'delete',
  CLOUD_RUN: 'cloud_run',
  PUBLIC_PAGE_PUBLISH: 'public_page_publish',
  PAYMENT: 'payment',
  APPROVE: 'approve',
  DENY: 'deny',
  MAX_NAME: 60,
  MAX_MATCH: 140,
  MAX_LOG: 50,
  OFF_LINE: 'Rules: off',
  OFF_BODY: 'Abliterated mode: no rules and no auto-approval. Everything asks.',
  NO_RULES_LINE: 'No rules yet. With no rules, every action asks as today.',
  MODE_OFF: 'off',
  MODE_REVIEWER: 'reviewer',
  GLOBAL_SOURCE: 'Auto Review (global)',
  BOT_SOURCE: 'Auto Review (this bot)',
  REVIEW_TITLE: 'Auto Review',
  REVIEW_OPTION_OFF: 'Off',
  REVIEW_OPTION_ON: 'Reviewer for this bot',
  REVIEW_OFF_HELP: 'Off means this bot asks as today. Global Auto Review rules still apply.',
  REVIEW_ON_HELP: 'Low-risk actions from this bot can be approved by the reviewer. Medium and high risk actions still wait for you. If the reviewer model is missing, fails, times out or gives an unclear answer, the action waits for you.',
  REVIEW_SOURCE_HELP: 'Decisions show as Auto Review (global) or Auto Review (this bot) in the run log and the Approval Inbox history.',
  REVIEW_TIMEOUT_MS: 12000,
  REVIEWER_RULE_NAME: 'Reviewer',
  REVIEW_APPROVED_LINE: 'Auto-approved by Auto Review (this bot)',
  REVIEW_DENIED_LINE: 'Auto-denied by Auto Review (this bot)',
  normalizeMode(value) { return String(value == null ? '' : value).trim().toLowerCase() === 'reviewer' ? 'reviewer' : 'off'; },
  isReviewer(bot) { return this.normalizeMode(bot && bot.autoReview) === 'reviewer'; },
  sourceLabel(source) {
    const s = String(source || '');
    return s === this.BOT_SOURCE || s === this.GLOBAL_SOURCE ? s : '';
  },
  reviewerEligible(risk) { return String(risk || '').trim().toLowerCase() === 'low'; },
  reviewerSystem() {
    return 'You are the Auto Review reviewer for one bot. Decide only whether the listed low-risk action may run without asking Corbin. ' +
      'Reply with exactly one word: APPROVE or DENY. If you are unsure, reply DENY.';
  },
  reviewerPrompt(req) {
    const r = req || {};
    const detail = String(r.detail == null ? '' : r.detail).replace(/\s+/g, ' ').trim().slice(0, 1200);
    return `Bot: ${String(r.botName || 'Rook').trim() || 'Rook'}\nAction: ${String(r.action || '')}\nTool: ${String(r.tool || '')}\nTarget: ${String(r.target || '')}\nDetail: ${detail}\nApprove this low-risk action? Reply APPROVE or DENY.`;
  },
  /** Exact single word only. Anything else is unclear and fails closed (returns empty). */
  parseReviewerReply(reply) {
    const clean = String(reply == null ? '' : reply).trim().replace(/\.+$/, '').trim().toUpperCase();
    if (clean === 'APPROVE') return 'approve';
    if (clean === 'DENY') return 'deny';
    return '';
  },
  reviewerLine(outcome) { return outcome === 'approve' ? this.REVIEW_APPROVED_LINE : this.REVIEW_DENIED_LINE; },
  ACTION_TYPES: [
    ['send_email', 'Send email'],
    ['send_sms', 'Send SMS'],
    ['mcp_write', 'MCP write tool'],
    ['delete', 'Delete'],
    ['cloud_run', 'Cloud run'],
    ['public_page_publish', 'Public page publish'],
    ['payment', 'Payment / charge'],
  ],
  DENY_ONLY: new Set(['payment', 'delete', 'public_page_publish']),
  actionLabel(type) { return (this.ACTION_TYPES.find(([k]) => k === type) || [type, type])[1]; },
  outcomeLabel(outcome) { return outcome === 'approve' ? 'Auto-approve' : 'Auto-deny'; },
  isRestricted(type) { return this.DENY_ONLY.has(type); },
  isActionType(type) { return this.ACTION_TYPES.some(([k]) => k === type); },
  matchHint(type) {
    if (type === 'send_email') return 'Exact email address (name@example.com) or domain (example.com)';
    if (type === 'send_sms') return 'Exact phone number';
    if (type === 'mcp_write') return 'Exact MCP tool name or mcp_call:tool_name';
    if (type === 'delete') return 'Exact tool or action name (for example delete_task)';
    if (type === 'cloud_run') return 'Exact tool or action name (cloud_run)';
    if (type === 'public_page_publish') return 'Exact tool or action name (share_page)';
    if (type === 'payment') return 'Exact tool or action name (request_payment, stripe_payment_link, stripe_refund)';
    return 'Exact tool or action name';
  },
  matchSummary(rule) {
    const m = String(rule.match || '').trim();
    if (rule.actionType === 'send_email') return m.includes('@') ? 'Exact address: ' + m : 'Domain: ' + m.replace(/^@/, '');
    if (rule.actionType === 'send_sms') return 'Exact number: ' + m;
    return 'Tool or action: ' + m;
  },
  validate(name, actionType, match, outcome, existing, editingId = -1) {
    const n = String(name || '').trim();
    const m = String(match || '').trim();
    if (!n) return 'A rule needs a name.';
    if (n.length > this.MAX_NAME) return `Keep the rule name to ${this.MAX_NAME} letters or less.`;
    if (!this.isActionType(actionType)) return 'Pick what the rule applies to.';
    if (!m) return 'A rule needs an exact match.';
    if (m.length > this.MAX_MATCH) return `Keep the match to ${this.MAX_MATCH} letters or less.`;
    if (m.includes('*') || m.includes('?')) return 'Exact match only: no * or ? wildcards.';
    if (/\s/.test(m)) return 'Exact match only: no spaces in the match.';
    if (outcome !== 'approve' && outcome !== 'deny') return 'Pick auto-approve or auto-deny.';
    if (outcome === 'approve' && this.isRestricted(actionType)) return 'Payment, delete and public page publish rules can only auto-deny.';
    if ((existing || []).some((r) => Number(r.id) !== Number(editingId) && String(r.name || '').toLowerCase() === n.toLowerCase())) return `A rule named ${n} already exists.`;
    return null;
  },
  stepLine(ruleName, outcome) {
    return (outcome === 'approve' ? 'Auto-approved by rule ' : 'Auto-denied by rule ') + String(ruleName || '').trim();
  },
  denyLine(ruleName, why) {
    const clean = String(why || '').trim();
    return `Denied by rule "${String(ruleName || '').trim()}"` + (clean ? ': ' + clean : '.');
  },
  logOutcome(outcome) { return outcome === 'approve' ? 'approved' : 'denied'; },
  actionTypeFor(req) {
    const t = String((req && req.tool) || '').trim().toLowerCase();
    if (t === 'gmail_send' || t === 'mail_send') return 'send_email';
    if (t === 'send_sms') return 'send_sms';
    if (t === 'mcp_call') return 'mcp_write';
    if (t === 'cloud_run') return 'cloud_run';
    if (t === 'request_payment' || t.startsWith('stripe_') || t.includes('pay') || t.includes('charge') || t.includes('refund')) return 'payment';
    if (t.includes('delete') || t.includes('remove') || t.includes('trash')) return 'delete';
    if (t === 'share_page' || t === 'pages_share' || t === 'publish') return 'public_page_publish';
    return null;
  },
  requestTarget(req) {
    const args = req && req.args && typeof req.args === 'object' ? req.args : {};
    const raw = String(args.to || args.recipient || args.number || '').trim();
    if (raw) return raw;
    const action = String((req && req.action) || '').trim();
    const prefix = req && req.tool === 'send_sms' ? 'Send SMS to ' : 'Send email to ';
    return action.startsWith(prefix) ? action.slice(prefix.length).trim() : action;
  },
  mcpToolName(req) {
    return String((req && req.action) || '').replace(/^Call MCP tool /, '').split(' ')[0].trim();
  },
  candidates(req, type) {
    if (type === 'send_email' || type === 'send_sms') return [this.requestTarget(req)];
    const out = [String(req.tool || ''), String(req.action || '')];
    if (type === 'mcp_write') {
      const name = this.mcpToolName(req);
      if (name) { out.push(name); out.push('mcp_call:' + name); }
    }
    return out;
  },
  ruleMatches(rule, type, targets) {
    const m = String(rule.match || '').trim().toLowerCase();
    if (!m) return false;
    if (type === 'send_email') {
      const target = String(targets[0] || '').trim().toLowerCase();
      if (!target.includes('@')) return false;
      const domain = target.slice(target.lastIndexOf('@') + 1);
      if (m.startsWith('@')) return domain === m.slice(1);
      if (m.includes('@')) return target === m;
      return domain === m;
    }
    if (type === 'send_sms') {
      const target = String(targets[0] || '').trim();
      if (m.includes('@')) return target.toLowerCase() === m;
      const digits = (s) => String(s).replace(/\D/g, '');
      const td = digits(target); const md = digits(m);
      return td.length > 0 && td === md;
    }
    return targets.some((t) => String(t || '').trim().toLowerCase() === String(rule.match || '').trim().toLowerCase());
  },
  /** Any matching deny wins over any matching approve. Restricted actions never approve. */
  evaluate(rules, req) {
    const type = this.actionTypeFor(req);
    if (!type) return null;
    const targets = this.candidates(req, type);
    const hits = (rules || []).filter((r) => r && r.enabled && r.actionType === type && this.ruleMatches(r, type, targets))
      .sort((a, b) => (Number(a.id) - Number(b.id)) || String(a.name || '').toLowerCase().localeCompare(String(b.name || '').toLowerCase()));
    const deny = hits.find((r) => r.outcome === 'deny');
    if (deny) return deny;
    if (this.isRestricted(type)) return null;
    return hits.find((r) => r.outcome === 'approve') || null;
  },
  evaluatePublicPage(rules) {
    const targets = ['public_page_publish', 'share_page', 'publish', 'public page publish', 'Share page'];
    return (rules || []).filter((r) => r && r.enabled && r.actionType === 'public_page_publish' && r.outcome === 'deny' &&
      targets.some((t) => t.toLowerCase() === String(r.match || '').trim().toLowerCase()))
      .sort((a, b) => (Number(a.id) - Number(b.id)) || String(a.name || '').toLowerCase().localeCompare(String(b.name || '').toLowerCase()))[0] || null;
  },
};

/** Convert one desktop approval detail or control order into the phone-shaped approval request. */
function requestFromDetails(details, order) {
  const d = details && typeof details === 'object' ? details : {};
  const o = order && typeof order === 'object' ? order : {};
  const rawAction = String(d.action || o.action || '').trim();
  const tool = rawAction || 'action';
  const action = String(d.asked || d.title || rawAction || '').trim();
  const args = {};
  if (tool === 'mail_send') {
    const m = /^Send email to\s+([^\s]+)/i.exec(action);
    if (m) args.to = m[1];
    if (d.to) args.to = String(d.to);
  }
  if (tool === 'send_sms') {
    const m = /^Send SMS to\s+([^\s]+)/i.exec(action);
    if (m) args.number = m[1];
  }
  return { tool, action, args, title: d.title || '', asked: d.asked || '' };
}

/** File-backed rules store. Rules live in memory.json so DesktopMirror syncs them as kind "rules". */
class AutoRuleStore {
  constructor({ memoryFile, logFile, clock = () => Date.now() } = {}) {
    this.memoryFile = memoryFile;
    this.logFile = logFile;
    this.clock = clock;
  }
  _db() { return this.memoryFile.load(); }
  rules() {
    const rows = this._db().rules;
    return Array.isArray(rows) ? [...rows].sort((a, b) => Number(a.id) - Number(b.id)) : [];
  }
  add({ name, actionType, match, outcome, enabled = true } = {}) {
    const existing = this.rules();
    const n = String(name || '').trim();
    const m = String(match || '').trim();
    const out = outcome === 'approve' ? 'approve' : 'deny';
    const err = AutoReviewRules.validate(n, actionType, m, out, existing, -1);
    if (err) return { ok: false, error: err };
    const db = this._db();
    if (!Array.isArray(db.rules)) db.rules = [];
    const now = this.clock();
    const id = this.memoryFile.nextId(db.rules, 'rules');
    const rule = { id, name: n, enabled: !!enabled, actionType, match: m, outcome: out, createdAt: now, updatedAt: now };
    db.rules.push(rule);
    this.memoryFile.save();
    return { ok: true, rule, message: `Added rule ${n}.` };
  }
  update(id, { name, actionType, match, outcome, enabled = true } = {}) {
    const db = this._db();
    if (!Array.isArray(db.rules)) db.rules = [];
    const rule = db.rules.find((r) => Number(r.id) === Number(id));
    if (!rule) return { ok: false, error: 'That rule was not found.' };
    const n = String(name || '').trim();
    const m = String(match || '').trim();
    const out = outcome === 'approve' ? 'approve' : 'deny';
    const err = AutoReviewRules.validate(n, actionType, m, out, db.rules, Number(id));
    if (err) return { ok: false, error: err };
    rule.name = n; rule.enabled = !!enabled; rule.actionType = actionType; rule.match = m; rule.outcome = out;
    rule.updatedAt = this.clock();
    this.memoryFile.save();
    return { ok: true, rule, message: `Saved rule ${n}.` };
  }
  delete(id) {
    const db = this._db();
    const rows = Array.isArray(db.rules) ? db.rules : [];
    const row = rows.find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: 'That rule was not found.' };
    db.rules = rows.filter((r) => Number(r.id) !== Number(id));
    this.memoryFile.save();
    return { ok: true, message: `Deleted rule ${row.name}.` };
  }
  setEnabled(id, enabled) {
    const db = this._db();
    const rule = (Array.isArray(db.rules) ? db.rules : []).find((r) => Number(r.id) === Number(id));
    if (!rule) return { ok: false, error: 'That rule was not found.' };
    rule.enabled = !!enabled;
    rule.updatedAt = this.clock();
    this.memoryFile.save();
    return { ok: true, rule, message: `Rule ${rule.name} is ${rule.enabled ? 'on' : 'off'}.` };
  }
  runLog() {
    try {
      const o = JSON.parse(fs.readFileSync(this.logFile, 'utf8'));
      const rows = Array.isArray(o && o.entries) ? o.entries : [];
      return rows.slice(0, AutoReviewRules.MAX_LOG);
    } catch (e) { return []; }
  }
  addRunLog(at, rule, action, outcome, source = AutoReviewRules.GLOBAL_SOURCE) {
    const rows = this.runLog();
    const label = AutoReviewRules.sourceLabel(source) || AutoReviewRules.GLOBAL_SOURCE;
    const entry = { id: (rows[0] ? Number(rows[0].id) || 0 : 0) + 1, at: Number(at) || this.clock(), rule: String(rule || ''), action: String(action || ''), outcome: String(outcome || ''), source: label };
    const next = [entry, ...rows].slice(0, AutoReviewRules.MAX_LOG);
    fs.mkdirSync(path.dirname(this.logFile), { recursive: true });
    const tmp = this.logFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ entries: next }, null, 2), 'utf8');
    fs.renameSync(tmp, this.logFile);
    return entry;
  }
  /** Evaluates one approval request, records the plain log line and returns the decision, or null when no rule matches. */
  decide(req) {
    const rule = AutoReviewRules.evaluate(this.rules(), req);
    if (!rule) return null;
    const outcome = rule.outcome === 'approve' ? 'approve' : 'deny';
    try { this.addRunLog(this.clock(), rule.name, req.action, AutoReviewRules.logOutcome(outcome)); } catch (e) { /* run log never blocks a decision */ }
    return {
      auto: true,
      allowed: outcome === 'approve',
      rule: rule.name,
      outcome,
      source: AutoReviewRules.GLOBAL_SOURCE,
      line: AutoReviewRules.stepLine(rule.name, outcome),
    };
  }
}

/** Piece 49: global rules first, then this bot's reviewer for low-risk actions only. Any doubt returns null so the action waits. */
const AutoReviewGate = {
  async decide({ ruleStore, bot, req, risk, reviewer, timeoutMs = AutoReviewRules.REVIEW_TIMEOUT_MS, clock = () => Date.now() } = {}) {
    if (!ruleStore || !req) return null;
    const global = ruleStore.decide(req);
    if (global) return global;
    if (!bot || !AutoReviewRules.isReviewer(bot)) return null;
    if (!AutoReviewRules.reviewerEligible(risk)) return null;
    if (typeof reviewer !== 'function') return null;
    let reply = null;
    let timer = null;
    try {
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Reviewer timed out.')), Math.max(1, Number(timeoutMs) || 1)); });
      reply = await Promise.race([Promise.resolve().then(() => reviewer(req)), timeout]);
    } catch (e) { reply = null; }
    finally { if (timer) clearTimeout(timer); }
    const outcome = AutoReviewRules.parseReviewerReply(reply);
    if (!outcome) return null;
    try { ruleStore.addRunLog(clock(), AutoReviewRules.REVIEWER_RULE_NAME, req.action, AutoReviewRules.logOutcome(outcome), AutoReviewRules.BOT_SOURCE); } catch (e) { /* run log never blocks a decision */ }
    return {
      auto: true,
      allowed: outcome === 'approve',
      rule: AutoReviewRules.REVIEWER_RULE_NAME,
      outcome,
      source: AutoReviewRules.BOT_SOURCE,
      line: AutoReviewRules.reviewerLine(outcome),
    };
  },
};

module.exports = { AutoReviewRules, AutoRuleStore, AutoReviewGate, requestFromDetails };
