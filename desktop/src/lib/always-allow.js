'use strict';
// Piece 78: Always allowed rules. Mirrors app/src/main/java/com/corbin/pocketagent/Approvals.kt.
// One narrow rule is same bot + same tool + same scope. Sending, posting, deleting, paying,
// installing, changing settings, running commands and anything high risk always asks.

const AlwaysAllowRules = {
  TITLE: 'Always allowed',
  BUTTON: 'Always allow this',
  REMOVE: 'Remove',
  CLEAR_ALL: 'Clear all',
  EMPTY_LINE: 'No always-allowed rules yet.',
  OPTIONS_HELP: 'Rules you chose with Always allow this. Remove one to make the bot ask again from the next step.',
  ABL_OFF: 'Always allowed: off',
  ABL_OFF_BODY: 'Abliterated mode keeps no always-allowed rules and shows none. Every action asks.',

  ALLOWED_TOOLS: ['calendar_create', 'gcal_create', 'read_file', 'list_folder'],

  NEVER_TOOLS: [
    // Email and messages
    'gmail_send', 'mail_send', 'send_sms', 'open_sms_draft', 'share_message',
    'lrw_send_draft', 'lrw_send_follow_up', 'slack_send', 'slack_reply', 'slack_dm', 'teams_send',
    // Posting
    'x_post', 'x_reply', 'github_create_issue', 'github_comment', 'publish', 'share_page',
    // Deleting
    'delete_task', 'calendar_delete', 'gcal_delete', 'github_close_issue', 'github_delete_issue',
    'booking_cancel', 'delete_file', 'drive_delete', 'cancel_timer', 'cancel_alarm', 'delete_timer',
    // Paying and spending
    'request_payment', 'stripe_payment_link', 'stripe_refund', 'payment_use', 'payment_handoff',
    'booking_confirm', 'booking_fill',
    // Installing, settings, shell and high-risk actions
    'install_tool', 'install_app', 'change_settings', 'update_settings', 'set_settings', 'settings_update',
    'run_command', 'run_shell', 'shell', 'terminal', 'mcp_call', 'cloud_run', 'vault_use', 'web_action',
  ],

  NEVER_WORDS: ['delete', 'remove', 'refund', 'send', 'post', 'reply', 'publish', 'share', 'install', 'settings', 'config', 'shell', 'terminal', 'command', 'payment', 'vault', 'web_action'],
  HIGH_TOOLS: ['request_payment', 'stripe_payment_link', 'stripe_refund', 'delete_task', 'calendar_delete', 'gcal_delete', 'github_close_issue', 'github_delete_issue', 'web_action', 'booking_confirm', 'booking_cancel', 'payment_use', 'payment_handoff'],

  key(tool, scope) {
    return String(tool || '').trim().toLowerCase() + '|' + String(scope || '').trim().toLowerCase();
  },

  isNever(tool, action = '') {
    const t = String(tool || '').trim().toLowerCase();
    const a = String(action || '').trim().toLowerCase();
    if (!t) return true;
    if (this.NEVER_TOOLS.includes(t)) return true;
    if (!t.includes('calendar_create') && !t.includes('read_file') && !t.includes('list_folder')) {
      if (this.NEVER_WORDS.some((w) => t.includes(w))) return true;
      if (t.startsWith('payment_') || t.startsWith('stripe_') || t.startsWith('install_') || t.startsWith('set_') || t.startsWith('update_')) return true;
    }
    if (a.includes('delete') || a.includes('refund') || a.includes('pay ') || a.startsWith('pay ') || a.includes('install') || a.includes('settings')) return true;
    return this.HIGH_TOOLS.includes(t);
  },

  folderName(rawPath) {
    const p = String(rawPath || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
    if (!p) return '';
    const parts = p.split('/').filter((x) => x && x !== '.');
    const docs = parts.find((x) => x.toLowerCase() === 'documents');
    if (docs) return 'Documents';
    const last = parts.length ? parts[parts.length - 1].split(':').pop() : '';
    return String(last || '').trim();
  },

  _argsFrom(args) {
    if (args && typeof args === 'object') return args;
    try { return JSON.parse(String(args || '{}')) || {}; } catch (e) { return {}; }
  },

  offerFor(tool, action = '', target = '', args = {}) {
    const t = String(tool || '').trim().toLowerCase();
    const a = String(action || '');
    const tg = String(target || '');
    if (this.isNever(t, a)) return null;
    if (!this.ALLOWED_TOOLS.includes(t)) return null;
    const ao = this._argsFrom(args);
    if (t === 'calendar_create' || t === 'gcal_create') {
      const isGoogle = t === 'gcal_create' || /google/i.test(tg) || /google/i.test(a) || /google/i.test(String(ao.account || ''));
      const scope = isGoogle ? 'Google Calendar' : 'Phone calendar';
      return { tool: t, scope, key: this.key(t, scope), actionPhrase: `create calendar events in ${scope}`, shortPhrase: `create calendar events in ${scope}` };
    }
    let rawPath = String(ao.path || ao.file || '').trim();
    if (!rawPath) {
      const idx = a.indexOf(':');
      if (idx >= 0) rawPath = a.slice(idx + 1).trim();
    }
    const folder = this.folderName(rawPath);
    if (!folder) return null;
    if (t === 'read_file') return { tool: t, scope: folder, key: this.key(t, folder), actionPhrase: `read files in ${folder}`, shortPhrase: `read ${folder}` };
    return { tool: t, scope: folder, key: this.key(t, folder), actionPhrase: `list folders in ${folder}`, shortPhrase: `list ${folder}` };
  },

  _targetFrom(details) {
    const d = details && typeof details === 'object' ? details : {};
    return String(d.title || d.target || '');
  },

  offerForDetails(details, ctx = {}) {
    const d = details && typeof details === 'object' ? details : {};
    const tool = String(d.tool || d.action || '').trim();
    const action = String(d.action || d.tool || '').trim();
    const args = d.args && typeof d.args === 'object' ? d.args : {
      path: d.path || d.file || '',
      file: d.file || '',
      account: d.account || '',
    };
    return this.offerFor(tool, action, this._targetFrom(d), args);
  },

  cardLine(botName, rule) {
    return `always allow ${String(botName || '').trim() || 'Rook'} to ${rule.actionPhrase}`;
  },

  chatLine(botName, rule) {
    return `${String(botName || '').trim() || 'Rook'} can ${rule.shortPhrase} without asking now. Change that in Options.`;
  },

  optionsLine(botName, rule) {
    return `${String(botName || '').trim() || 'Rook'} can ${rule.actionPhrase}`;
  },

  parse(raw) {
    const out = [];
    const seen = new Set();
    let arr = [];
    try {
      if (Array.isArray(raw)) arr = raw;
      else arr = JSON.parse(String(raw || '[]'));
      if (!Array.isArray(arr)) arr = [];
    } catch (e) { arr = []; }
    for (const line of arr) {
      const s = String(line || '');
      const cut = s.indexOf('|');
      if (cut <= 0) continue;
      const tool = s.slice(0, cut).trim();
      const scope = s.slice(cut + 1).trim();
      if (this.isNever(tool)) continue;
      let rule = null;
      const low = tool.toLowerCase();
      if (low === 'calendar_create' || low === 'gcal_create') {
        const calScope = low === 'gcal_create' ? 'Google Calendar' : (scope || 'Phone calendar');
        if (calScope !== 'Google Calendar' && calScope !== 'Phone calendar') continue;
        rule = { tool: low, scope: calScope, key: this.key(low, calScope), actionPhrase: `create calendar events in ${calScope}`, shortPhrase: `create calendar events in ${calScope}` };
      } else if (low === 'read_file' || low === 'list_folder') {
        if (!scope) continue;
        const sc = scope.toLowerCase() === 'documents' ? 'Documents' : scope;
        rule = low === 'read_file'
          ? { tool: low, scope: sc, key: this.key(low, sc), actionPhrase: `read files in ${sc}`, shortPhrase: `read ${sc}` }
          : { tool: low, scope: sc, key: this.key(low, sc), actionPhrase: `list folders in ${sc}`, shortPhrase: `list ${sc}` };
      }
      if (!rule || seen.has(rule.key)) continue;
      seen.add(rule.key);
      out.push(rule);
    }
    return out;
  },

  encode(rules) {
    const arr = [];
    const seen = new Set();
    for (const r of (Array.isArray(rules) ? rules : [])) {
      if (!r || this.isNever(r.tool)) continue;
      const tool = String(r.tool || '').trim().toLowerCase();
      const scope = String(r.scope || '').trim();
      if (!tool || !scope) continue;
      const key = this.key(tool, scope);
      if (seen.has(key)) continue;
      seen.add(key);
      arr.push(tool + '|' + scope);
    }
    return JSON.stringify(arr);
  },

  matchesRule(raw, offer) {
    if (!offer) return false;
    return this.parse(raw).some((r) => r.key === offer.key);
  },

  matches(raw, tool, action = '', target = '', args = {}) {
    const offer = this.offerFor(tool, action, target, args);
    return this.matchesRule(raw, offer);
  },

  addRule(raw, rule) {
    return this.encode(this.parse(raw).concat(rule ? [rule] : []));
  },

  removeRule(raw, key) {
    return this.encode(this.parse(raw).filter((r) => r.key !== key));
  },

  allowsForBot(bot, details) {
    const offer = this.offerForDetails(details, bot || {});
    return this.matchesRule(bot && bot.alwaysAllow, offer);
  },
};

module.exports = { AlwaysAllowRules };
