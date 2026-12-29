'use strict';
// Piece 70: Slack, Microsoft Teams and X connections.
// Tokens and keys live encrypted in connections.json (same safeStorage cipher as Vault and video).
// Writes always stop at the approval card and run only after Approve. Abliterated mode reads nothing and sends nothing.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const RULES = {
  ABL_OFF: 'Connections: off',
  ABL_SLACK: 'Slack: off',
  ABL_TEAMS: 'Teams: off',
  ABL_X: 'X: off',
  ABL_BODY: 'Abliterated mode: Slack, Teams and X are off. No token is read or saved and nothing is sent.',
  SLACK_MISSING: 'Slack is not connected. Open Settings > Connections and paste your Slack bot token.',
  SLACK_WORKSPACE_MISSING: 'Paste the Slack bot token first.',
  SLACK_BAD_TOKEN: 'Slack did not accept the bot token. Check the Slack bot token.',
  SLACK_SCOPE: 'Slack did not allow that action. Check that the Slack bot token has the scopes Rook needs and that the bot is in the channel.',
  SLACK_CHANNEL_MISSING: 'Slack could not find that channel. Check the channel name or pick one from the channel list.',
  SLACK_PERSON_MISSING: 'Slack could not find that person by name. Check the name or use a channel.',
  SLACK_NET: 'Could not reach Slack. Check the internet connection.',
  SLACK_RATE: 'Slack is limiting requests right now. Try again in a minute.',
  SLACK_OK: 'Slack bot token saved. The token stays encrypted and is never shown again.',
  TEAMS_CLIENT_MISSING: 'Teams needs your Microsoft app client ID first. Open Settings > Connections, paste the Application (client) ID and tap Connect Teams.',
  TEAMS_MISSING: 'Teams is not connected. Open Settings > Connections and tap Connect Teams.',
  TEAMS_BAD_TOKEN: 'Microsoft sign-in for Teams is not valid any more. Open Settings > Connections and tap Connect Teams.',
  TEAMS_SCOPE: 'Microsoft did not allow that Teams action. Check that your app has the Teams permissions and reconnect.',
  TEAMS_NOT_FOUND: 'Teams could not find that team, channel or chat.',
  TEAMS_NET: 'Could not reach Microsoft Teams. Check the internet connection.',
  TEAMS_RATE: 'Microsoft is limiting Teams requests right now. Try again later.',
  TEAMS_WAIT: 'Waiting for you to finish Microsoft sign-in. Rook will finish the connection after you approve it.',
  X_MISSING: 'X is not connected. Open Settings > Connections and paste your X API key, API secret, access token and access token secret.',
  X_BAD_KEY: 'X did not accept the keys. Check the X API key, API secret, access token and access token secret.',
  X_WRITE: 'X did not allow posting. Check that your X app has Read and Write permission, and make your access token after setting it.',
  X_SCOPE: 'X did not allow that action. Check that your X app has the permissions Rook needs and reconnect.',
  X_NET: 'Could not reach X. Check the internet connection.',
  X_RATE: 'X is limiting requests right now. Try again in a minute.',
  X_TOO_LONG: 'That post is over 280 characters. Shorten it before posting.',
  X_OK: 'X connected. The keys stay encrypted and are never shown again.',
  SLACK_SCOPES: ['channels:read', 'channels:history', 'groups:read', 'groups:history', 'chat:write', 'users:read', 'im:write', 'search:read'],
  TEAMS_SCOPES: ['offline_access', 'User.Read', 'Team.ReadBasic.All', 'Channel.ReadBasic.All', 'ChannelMessage.Read.All', 'ChannelMessage.Send', 'Chat.Read', 'ChatMessage.Send'],
  X_CHAR_LIMIT: 280,
  X_APPROVAL_NOTE: 'This goes out on X only after you tap Approve.',
};

const TOOL_NAMES = [
  'slack_list_channels', 'slack_read_channel', 'slack_read_thread', 'slack_search',
  'slack_unread', 'slack_send', 'slack_reply', 'slack_dm',
  'teams_list_teams', 'teams_list_channels', 'teams_read_channel', 'teams_list_chats', 'teams_read_chat', 'teams_send',
  'x_home_timeline', 'x_search_posts', 'x_read_post', 'x_post', 'x_reply',
];
const WRITE_TOOL_NAMES = ['slack_send', 'slack_reply', 'slack_dm', 'teams_send', 'x_post', 'x_reply'];

function oneLine(v, max = 240) {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + '…';
}

function cleanText(v, max = 4000) {
  return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);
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

function stripTags(html) {
  return decodeHtml(String(html == null ? '' : html)
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

function charCount(text) {
  return Array.from(String(text || '')).length;
}

function maskHint(value) {
  const s = String(value || '');
  return s.length >= 4 ? 'ends in ' + s.slice(-4) : (s ? 'saved' : '');
}

class ConnectionsStore {
  constructor({ file = '', cipher = null, isAbliterated = () => false } = {}) {
    this.file = file;
    this.cipher = cipher;
    this.isAbliterated = isAbliterated;
  }

  _empty() {
    return {
      slackToken: '', slackWorkspace: '',
      teamsClientId: '', teamsAccessToken: '', teamsRefreshToken: '', teamsExpiresAt: 0, teamsAccount: '',
      xApiKey: '', xApiSecret: '', xAccessToken: '', xAccessSecret: '', xHandle: '',
    };
  }

  _available() {
    try { return !!(this.cipher && this.cipher.available()); } catch (e) { return false; }
  }

  _decrypt(v) {
    const raw = String(v || '');
    if (!raw) return '';
    if (!this._available()) return '';
    try { return String(this.cipher.decrypt(raw) || ''); } catch (e) { return ''; }
  }

  _encrypt(v) {
    const raw = String(v || '');
    if (!raw) return '';
    if (!this._available()) return '';
    try { return String(this.cipher.encrypt(raw) || ''); } catch (e) { return ''; }
  }

  _read() {
    if (this.isAbliterated()) return this._empty();
    let j = {};
    try { if (this.file && fs.existsSync(this.file)) j = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { j = {}; }
    return {
      slackToken: this._decrypt(j.slackTokenEnc),
      slackWorkspace: String(j.slackWorkspace || '').trim(),
      teamsClientId: String(j.teamsClientId || '').trim(),
      teamsAccessToken: this._decrypt(j.teamsAccessTokenEnc),
      teamsRefreshToken: this._decrypt(j.teamsRefreshTokenEnc),
      teamsExpiresAt: Number(j.teamsExpiresAt) || 0,
      teamsAccount: String(j.teamsAccount || '').trim(),
      xApiKey: this._decrypt(j.xApiKeyEnc),
      xApiSecret: this._decrypt(j.xApiSecretEnc),
      xAccessToken: this._decrypt(j.xAccessTokenEnc),
      xAccessSecret: this._decrypt(j.xAccessSecretEnc),
      xHandle: String(j.xHandle || '').trim(),
    };
  }

  load() { return this._read(); }

  _write(d) {
    if (this.isAbliterated()) return { ok: false, error: RULES.ABL_OFF };
    if (!this._available()) return { ok: false, error: 'Encrypted storage is not available on this machine, so nothing was saved.' };
    const out = {
      version: 1,
      slackTokenEnc: this._encrypt(d.slackToken),
      slackWorkspace: d.slackWorkspace || '',
      teamsClientId: d.teamsClientId || '',
      teamsAccessTokenEnc: this._encrypt(d.teamsAccessToken),
      teamsRefreshTokenEnc: this._encrypt(d.teamsRefreshToken),
      teamsExpiresAt: Number(d.teamsExpiresAt) || 0,
      teamsAccount: d.teamsAccount || '',
      xApiKeyEnc: this._encrypt(d.xApiKey),
      xApiSecretEnc: this._encrypt(d.xApiSecret),
      xAccessTokenEnc: this._encrypt(d.xAccessToken),
      xAccessSecretEnc: this._encrypt(d.xAccessSecret),
      xHandle: d.xHandle || '',
      updatedAt: Date.now(),
    };
    try {
      if (!this.file) return { ok: true };
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(out, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: 'Could not save connections. Nothing was changed.' };
    }
  }

  save(payload = {}) {
    if (this.isAbliterated()) return { ok: false, error: RULES.ABL_OFF };
    const cur = this._read();
    const p = payload && typeof payload === 'object' ? payload : {};
    if (p.clearSlack) { cur.slackToken = ''; cur.slackWorkspace = ''; }
    if (p.clearTeams) { cur.teamsClientId = ''; cur.teamsAccessToken = ''; cur.teamsRefreshToken = ''; cur.teamsExpiresAt = 0; cur.teamsAccount = ''; }
    if (p.clearX) { cur.xApiKey = ''; cur.xApiSecret = ''; cur.xAccessToken = ''; cur.xAccessSecret = ''; cur.xHandle = ''; }
    if (p.slackWorkspace != null) cur.slackWorkspace = String(p.slackWorkspace).trim();
    if (p.slackToken != null && String(p.slackToken).trim()) cur.slackToken = String(p.slackToken).trim();
    if (p.teamsClientId != null) cur.teamsClientId = String(p.teamsClientId).trim();
    if (p.teamsAccessToken != null && String(p.teamsAccessToken).trim()) cur.teamsAccessToken = String(p.teamsAccessToken).trim();
    if (p.teamsRefreshToken != null && String(p.teamsRefreshToken).trim()) cur.teamsRefreshToken = String(p.teamsRefreshToken).trim();
    if (p.teamsExpiresAt != null) cur.teamsExpiresAt = Number(p.teamsExpiresAt) || 0;
    if (p.teamsAccount != null) cur.teamsAccount = String(p.teamsAccount).trim();
    if (p.xApiKey != null && String(p.xApiKey).trim()) cur.xApiKey = String(p.xApiKey).trim();
    if (p.xApiSecret != null && String(p.xApiSecret).trim()) cur.xApiSecret = String(p.xApiSecret).trim();
    if (p.xAccessToken != null && String(p.xAccessToken).trim()) cur.xAccessToken = String(p.xAccessToken).trim();
    if (p.xAccessSecret != null && String(p.xAccessSecret).trim()) cur.xAccessSecret = String(p.xAccessSecret).trim();
    if (p.xHandle != null) cur.xHandle = String(p.xHandle).trim();
    const w = this._write(cur);
    if (!w.ok) return w;
    return { ok: true, state: this.state() };
  }

  clear(service) {
    if (this.isAbliterated()) return { ok: false, error: RULES.ABL_OFF };
    if (service === 'slack') return this.save({ clearSlack: true });
    if (service === 'teams') return this.save({ clearTeams: true });
    if (service === 'x') return this.save({ clearX: true });
    return { ok: false, error: 'Unknown connection.' };
  }

  // ---- Piece 79: per-account credentials. Old single-account fields stay untouched. ----
  _raw() {
    if (this.isAbliterated()) return {};
    let j = {};
    try { if (this.file && fs.existsSync(this.file)) j = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { j = {}; }
    return j && typeof j === 'object' ? j : {};
  }

  _writeRaw(raw) {
    if (this.isAbliterated()) return { ok: false, error: RULES.ABL_OFF };
    if (!this._available()) return { ok: false, error: 'Encrypted storage is not available on this machine, so nothing was saved.' };
    try {
      if (!this.file) return { ok: true };
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(raw, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
      return { ok: true };
    } catch (e) { return { ok: false, error: 'Could not save connections. Nothing was changed.' }; }
  }

  accountKey(connector, accountId) { return String(connector || '') + ':' + String(accountId || ''); }

  accountBox(connector, accountId) {
    const raw = this._raw();
    const box = raw.accountTokens && typeof raw.accountTokens === 'object' ? raw.accountTokens[this.accountKey(connector, accountId)] : null;
    if (!box || typeof box !== 'object') return null;
    return {
      slackToken: this._decrypt(box.slackTokenEnc), slackWorkspace: String(box.slackWorkspace || '').trim(),
      teamsAccessToken: this._decrypt(box.teamsAccessTokenEnc), teamsRefreshToken: this._decrypt(box.teamsRefreshTokenEnc),
      teamsExpiresAt: Number(box.teamsExpiresAt) || 0, teamsAccount: String(box.teamsAccount || '').trim(),
      xApiKey: this._decrypt(box.xApiKeyEnc), xApiSecret: this._decrypt(box.xApiSecretEnc),
      xAccessToken: this._decrypt(box.xAccessTokenEnc), xAccessSecret: this._decrypt(box.xAccessSecretEnc),
      xHandle: String(box.xHandle || '').trim(),
    };
  }

  hasAccount(connector, accountId) { return !!this.accountBox(connector, accountId); }

  saveAccount(connector, accountId, patch = {}) {
    if (this.isAbliterated()) return { ok: false, error: RULES.ABL_OFF };
    if (!this._available()) return { ok: false, error: 'Encrypted storage is not available on this machine, so nothing was saved.' };
    const raw = this._raw();
    if (!raw.accountTokens || typeof raw.accountTokens !== 'object') raw.accountTokens = {};
    const key = this.accountKey(connector, accountId);
    const old = this.accountBox(connector, accountId) || {};
    const cur = { ...old };
    const p = patch && typeof patch === 'object' ? patch : {};
    if (p.clearSlack) { cur.slackToken = ''; cur.slackWorkspace = ''; }
    if (p.clearTeams) { cur.teamsAccessToken = ''; cur.teamsRefreshToken = ''; cur.teamsExpiresAt = 0; cur.teamsAccount = ''; }
    if (p.clearX) { cur.xApiKey = ''; cur.xApiSecret = ''; cur.xAccessToken = ''; cur.xAccessSecret = ''; cur.xHandle = ''; }
    if (p.slackWorkspace != null) cur.slackWorkspace = String(p.slackWorkspace).trim();
    if (p.slackToken != null && String(p.slackToken).trim()) cur.slackToken = String(p.slackToken).trim();
    if (p.teamsAccessToken != null && String(p.teamsAccessToken).trim()) cur.teamsAccessToken = String(p.teamsAccessToken).trim();
    if (p.teamsRefreshToken != null && String(p.teamsRefreshToken).trim()) cur.teamsRefreshToken = String(p.teamsRefreshToken).trim();
    if (p.teamsExpiresAt != null) cur.teamsExpiresAt = Number(p.teamsExpiresAt) || 0;
    if (p.teamsAccount != null) cur.teamsAccount = String(p.teamsAccount).trim();
    if (p.xApiKey != null && String(p.xApiKey).trim()) cur.xApiKey = String(p.xApiKey).trim();
    if (p.xApiSecret != null && String(p.xApiSecret).trim()) cur.xApiSecret = String(p.xApiSecret).trim();
    if (p.xAccessToken != null && String(p.xAccessToken).trim()) cur.xAccessToken = String(p.xAccessToken).trim();
    if (p.xAccessSecret != null && String(p.xAccessSecret).trim()) cur.xAccessSecret = String(p.xAccessSecret).trim();
    if (p.xHandle != null) cur.xHandle = String(p.xHandle).trim();
    raw.accountTokens[key] = {
      connector: String(connector || ''), updatedAt: Date.now(),
      slackTokenEnc: this._encrypt(cur.slackToken || ''), slackWorkspace: cur.slackWorkspace || '',
      teamsAccessTokenEnc: this._encrypt(cur.teamsAccessToken || ''), teamsRefreshTokenEnc: this._encrypt(cur.teamsRefreshToken || ''),
      teamsExpiresAt: Number(cur.teamsExpiresAt) || 0, teamsAccount: cur.teamsAccount || '',
      xApiKeyEnc: this._encrypt(cur.xApiKey || ''), xApiSecretEnc: this._encrypt(cur.xApiSecret || ''),
      xAccessTokenEnc: this._encrypt(cur.xAccessToken || ''), xAccessSecretEnc: this._encrypt(cur.xAccessSecret || ''), xHandle: cur.xHandle || '',
    };
    return this._writeRaw(raw);
  }

  clearAccount(connector, accountId) {
    if (this.isAbliterated()) return { ok: false, error: RULES.ABL_OFF };
    const raw = this._raw();
    if (raw.accountTokens && typeof raw.accountTokens === 'object') delete raw.accountTokens[this.accountKey(connector, accountId)];
    return this._writeRaw(raw);
  }

  status() {
    const d = this._read();
    const slack = !!d.slackToken;
    const teams = !!(d.teamsAccessToken || d.teamsRefreshToken);
    const x = !!(d.xApiKey && d.xApiSecret && d.xAccessToken && d.xAccessSecret);
    return {
      off: !!this.isAbliterated(),
      available: this._available(),
      slack: { connected: slack, workspace: d.slackWorkspace, hint: maskHint(d.slackToken) },
      teams: { connected: teams, clientId: d.teamsClientId, account: d.teamsAccount, hint: maskHint(d.teamsAccessToken) },
      x: { connected: x, handle: d.xHandle, hint: maskHint(d.xAccessToken) },
    };
  }

  state() {
    const s = this.status();
    const line = s.off ? RULES.ABL_OFF
      : [
        s.slack.connected ? 'Slack: connected' + (s.slack.workspace ? ' to ' + s.slack.workspace : '') : 'Slack: not connected',
        s.teams.connected ? 'Teams: connected' + (s.teams.account ? ' as ' + s.teams.account : '') : 'Teams: not connected',
        s.x.connected ? 'X: connected' + (s.x.handle ? ' as @' + s.x.handle : '') : 'X: not connected',
      ].join(' · ');
    return {
      ok: true,
      off: s.off,
      available: s.available,
      line,
      slack: s.slack,
      teams: s.teams,
      x: s.x,
      rules: {
        abOff: RULES.ABL_OFF, abSlack: RULES.ABL_SLACK, abTeams: RULES.ABL_TEAMS, abX: RULES.ABL_X, abBody: RULES.ABL_BODY,
        slackMissing: RULES.SLACK_MISSING, teamsClientMissing: RULES.TEAMS_CLIENT_MISSING, teamsMissing: RULES.TEAMS_MISSING,
        xMissing: RULES.X_MISSING, slackOk: RULES.SLACK_OK, xOk: RULES.X_OK, xCharLimit: RULES.X_CHAR_LIMIT,
        teamsScopes: RULES.TEAMS_SCOPES,
      },
    };
  }
}

// ---------- OAuth 1.0a for X (documented HMAC-SHA1 user context) ----------

function percentEncode(v) {
  return encodeURIComponent(String(v == null ? '' : v)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function parseQueryParams(url) {
  const q = String(url || '').includes('?') ? String(url).slice(String(url).indexOf('?') + 1).split('#')[0] : '';
  const out = [];
  for (const pair of q.split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    const k = i >= 0 ? pair.slice(0, i) : pair;
    const v = i >= 0 ? pair.slice(i + 1) : '';
    try { out.push([decodeURIComponent(k.replace(/\+/g, ' ')), decodeURIComponent(v.replace(/\+/g, ' '))]); } catch (e) { out.push([k, v]); }
  }
  return out;
}

function oauth1Header({ method, url, consumerKey, consumerSecret, accessToken, accessTokenSecret, nonce, timestamp }) {
  const oauth = {
    oauth_consumer_key: String(consumerKey || ''),
    oauth_nonce: String(nonce || ''),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(timestamp || ''),
    oauth_token: String(accessToken || ''),
    oauth_version: '1.0',
  };
  const params = [...Object.entries(oauth), ...parseQueryParams(url)];
  const encoded = params.map(([k, v]) => [percentEncode(k), percentEncode(v)]);
  encoded.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)));
  const paramString = encoded.map(([k, v]) => k + '=' + v).join('&');
  const baseUrl = String(url || '').split('?')[0].split('#')[0];
  const base = String(method || 'GET').toUpperCase() + '&' + percentEncode(baseUrl) + '&' + percentEncode(paramString);
  const key = percentEncode(consumerSecret || '') + '&' + percentEncode(accessTokenSecret || '');
  const signature = crypto.createHmac('sha1', key).update(base).digest('base64');
  const headerParams = { ...oauth, oauth_signature: signature };
  const order = ['oauth_consumer_key', 'oauth_nonce', 'oauth_signature', 'oauth_signature_method', 'oauth_timestamp', 'oauth_token', 'oauth_version'];
  return 'OAuth ' + order.map((k) => percentEncode(k) + '="' + percentEncode(headerParams[k]) + '"').join(', ');
}

// ---------- Service ----------

class ConnectionsService {
  constructor({ store, fetchImpl = null, clock = () => Date.now(), bases = {}, timeoutMs = 20000 } = {}) {
    this.store = store;
    this.fetchImpl = fetchImpl || fetch;
    this.clock = clock;
    this.timeoutMs = Number(timeoutMs) || 20000;
    this.bases = {
      slack: String(bases.slack || 'https://slack.com/api').replace(/\/+$/, ''),
      teamsAuth: String(bases.teamsAuth || 'https://login.microsoftonline.com/common/oauth2/v2.0').replace(/\/+$/, ''),
      graph: String(bases.graph || 'https://graph.microsoft.com/v1.0').replace(/\/+$/, ''),
      x: String(bases.x || 'https://api.x.com/2').replace(/\/+$/, ''),
    };
  }

  // Piece 79: selected account context for one tool call. Null uses the legacy single account.
  withAccount(connector, accountId, fn) {
    const prev = this._active;
    this._active = { connector: String(connector || ''), accountId: String(accountId || '') };
    let out;
    try { out = fn(); } catch (e) { this._active = prev; throw e; }
    if (out && typeof out.then === 'function') return out.finally(() => { this._active = prev; });
    this._active = prev;
    return out;
  }

  _load() {
    const base = this.store.load();
    if (!this._active || !this._active.accountId) return base;
    const box = this.store.accountBox(this._active.connector, this._active.accountId);
    if (!box) return base;
    return { ...base, ...box, teamsClientId: base.teamsClientId };
  }

  _save(patch = {}) {
    if (this._active && this._active.accountId) {
      const w = this.store.saveAccount(this._active.connector, this._active.accountId, patch);
      if (!w.ok) return w;
      return { ok: true, state: this.store.state() };
    }
    return this.store.save(patch);
  }

  isOff() {
    try { return !!this.store.isAbliterated(); } catch (e) { return false; }
  }

  async http(url, { method = 'GET', headers = {}, body = null } = {}) {
    const opts = { method, headers: { Accept: 'application/json', ...headers } };
    if (body != null) opts.body = body;
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
      try { opts.signal = AbortSignal.timeout(this.timeoutMs); } catch (e) { /* older runtime */ }
    }
    let res;
    try { res = await this.fetchImpl(url, opts); } catch (e) { return { ok: false, status: 0, data: null, text: '', network: true }; }
    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    return { ok: !!res.ok, status: Number(res.status) || 0, data, text, network: false };
  }

  async form(url, pairs) {
    const body = pairs.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    return this.http(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  }

  // ---------- Slack ----------

  slackErrorLine(error, status = 0) {
    const e = String(error || '');
    if (e === 'network') return RULES.SLACK_NET;
    if (['invalid_auth', 'not_authed', 'account_inactive', 'token_revoked', 'token_expired'].includes(e) || status === 401) return RULES.SLACK_BAD_TOKEN;
    if (['missing_scope', 'not_allowed_token_type', 'not_allowed', 'ekm_access_denied'].includes(e) || status === 403) return RULES.SLACK_SCOPE;
    if (e === 'channel_not_found') return RULES.SLACK_CHANNEL_MISSING;
    if (e === 'user_not_found' || e === 'users_not_found') return RULES.SLACK_PERSON_MISSING;
    if (e === 'ratelimited' || status === 429) return RULES.SLACK_RATE;
    return 'Slack returned an error' + (e ? ': ' + oneLine(e, 160) : '.') + ' Try again.';
  }

  async slackCall(method, { token, query = '', body = null } = {}) {
    if (!token) return { ok: false, error: RULES.SLACK_MISSING, line: RULES.SLACK_MISSING };
    const url = this.bases.slack + '/' + method + (query ? (query.startsWith('?') ? query : '?' + query) : '');
    const headers = { Authorization: 'Bearer ' + token };
    let opts = { method: 'GET', headers };
    if (body != null) { opts = { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) }; }
    const r = await this.http(url, opts);
    if (r.network) return { ok: false, error: 'network', line: RULES.SLACK_NET };
    const data = r.data && typeof r.data === 'object' ? r.data : null;
    if (!data) {
      const line = r.ok ? 'Slack sent a reply Rook could not read.' : this.slackErrorLine('', r.status);
      return { ok: false, error: line, line };
    }
    if (data.ok !== true) {
      const line = this.slackErrorLine(data.error || data.needed || '', r.status);
      return { ok: false, error: data.error || line, line, needed: data.needed || '' };
    }
    return { ok: true, data };
  }

  async slackValidateAndSave({ token = '', workspace = '' } = {}) {
    if (this.isOff()) return { ok: false, line: RULES.ABL_OFF };
    const tok = String(token || '').trim();
    if (!tok) return { ok: false, line: RULES.SLACK_WORKSPACE_MISSING };
    const auth = await this.slackCall('auth.test', { token: tok });
    if (!auth.ok) return { ok: false, line: auth.line };
    const chans = await this.slackCall('conversations.list', { token: tok, query: 'types=public_channel,private_channel&limit=1' });
    if (!chans.ok) return { ok: false, line: chans.line };
    const ws = String(workspace || '').trim() || String(auth.data.team || auth.data.team_id || '').trim() || 'your Slack workspace';
    const saved = this._save({ slackToken: tok, slackWorkspace: ws });
    if (!saved.ok) return { ok: false, line: saved.error || 'Could not save Slack.' };
    return { ok: true, line: RULES.SLACK_OK + ' Workspace: ' + ws + '.', state: saved.state };
  }

  async slackAuthTest(token) {
    const tok = String(token || '').trim();
    if (!tok) return { ok: false, line: RULES.SLACK_MISSING };
    const auth = await this.slackCall('auth.test', { token: tok });
    if (!auth.ok) return { ok: false, line: auth.line };
    const ws = String(auth.data.team || auth.data.team_id || '').trim() || 'your Slack workspace';
    const who = String(auth.data.user || auth.data.user_id || '').trim() || 'Rook';
    return { ok: true, line: `Slack is connected as ${who} in ${ws}.`, team: ws, userId: String(auth.data.user_id || ''), userName: who };
  }

  async slackChannels(token) {
    const r = await this.slackCall('conversations.list', { token, query: 'types=public_channel,private_channel&limit=1000&exclude_archived=true' });
    if (!r.ok) return r;
    const arr = Array.isArray(r.data.channels) ? r.data.channels : [];
    return { ok: true, channels: arr.map((c) => ({ id: String(c.id || ''), name: String(c.name || ''), isPrivate: !!c.is_private, members: Number(c.num_members) || 0, lastRead: String(c.last_read || '') })).filter((c) => c.id) };
  }

  async slackUsers(token) {
    const r = await this.slackCall('users.list', { token, query: 'limit=200' });
    if (!r.ok) return r;
    const map = {};
    for (const u of (Array.isArray(r.data.members) ? r.data.members : [])) {
      if (!u || !u.id || u.deleted) continue;
      const p = u.profile || {};
      map[String(u.id)] = String(p.display_name || p.real_name || u.real_name || u.name || u.id).trim();
    }
    return { ok: true, users: map };
  }

  slackText(raw, users = {}) {
    let s = String(raw || '');
    s = s.replace(/<@([A-Z0-9]+)(?:\|[^>]+)?>/g, (m, id) => '@' + (users[id] || id));
    s = s.replace(/<#([A-Z0-9]+)(?:\|([^>]+))?>/g, (m, id, name) => '#' + (name || id));
    s = s.replace(/<([^>|]+)\|([^>]+)>/g, '$1 ($2)').replace(/<([^>]+)>/g, '$1');
    return decodeHtml(s).replace(/\s+/g, ' ').trim();
  }

  slackTime(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return String(ts || '');
    try { return new Date(n * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; } catch (e) { return String(ts || ''); }
  }

  async resolveChannel(token, raw) {
    const wanted = String(raw || '').trim().replace(/^#+/, '');
    if (!wanted) return { ok: false, line: RULES.SLACK_CHANNEL_MISSING };
    if (/^[CGD][A-Z0-9]{5,}$/.test(wanted)) return { ok: true, id: wanted, name: wanted };
    const list = await this.slackChannels(token);
    if (!list.ok) return { ok: false, line: list.line };
    const hit = list.channels.find((c) => c.name.toLowerCase() === wanted.toLowerCase()) || list.channels.find((c) => c.id === wanted);
    if (!hit) return { ok: false, line: RULES.SLACK_CHANNEL_MISSING };
    return { ok: true, id: hit.id, name: hit.name };
  }

  async slackWorkspace() {
    const d = this._load();
    if (d.slackWorkspace) return d.slackWorkspace;
    const auth = await this.slackAuthTest(d.slackToken);
    return auth.ok ? auth.team : 'your Slack workspace';
  }

  async slackAsk(tool, { workspace, what, targetLabel, text, extra = '' }) {
    const detail = `Workspace: ${workspace || 'your Slack workspace'}\nTo: ${targetLabel}\n\nMessage:\n${text}\n\nThis message goes out as Rook from your Slack bot.`;
    const req = {
      action: tool, tool,
      title: 'Slack · ' + (workspace || 'workspace') + ' · ' + targetLabel,
      asked: what,
      detail,
      extra,
      target: targetLabel,
      workspace,
      text,
    };
    return req;
  }

  async askAndSend(req, sendFn) {
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    if (typeof this.approve !== 'function') return { ok: false, text: 'Error: this Slack send needs approval, but approvals are not available here.' };
    const yes = await this.approve(req);
    if (!yes) return { ok: false, denied: true, text: `Denied: cancelled — ${req.asked.toLowerCase()}.` };
    return sendFn();
  }

  async slackListChannels() {
    const d = this._load();
    if (!d.slackToken) return { ok: false, text: RULES.SLACK_MISSING };
    const list = await this.slackChannels(d.slackToken);
    if (!list.ok) return { ok: false, text: list.line };
    if (!list.channels.length) return { ok: true, text: 'No Slack channels are visible to this bot yet. Add the bot to a channel or check its channel scopes.' };
    const ws = d.slackWorkspace || 'Slack workspace';
    const lines = list.channels.slice(0, 50).map((c) => `- #${c.name} (${c.id})${c.isPrivate ? ' private' : ''}${c.members ? ' · ' + c.members + ' members' : ''}`);
    return { ok: true, text: `Slack channels in ${ws}:\n${lines.join('\n')}` };
  }

  async slackReadChannel({ channel = '', limit = 10 } = {}) {
    const d = this._load();
    if (!d.slackToken) return { ok: false, text: RULES.SLACK_MISSING };
    const ch = await this.resolveChannel(d.slackToken, channel);
    if (!ch.ok) return { ok: false, text: ch.line };
    const n = Math.max(1, Math.min(50, Number(limit) || 10));
    const hist = await this.slackCall('conversations.history', { token: d.slackToken, query: `channel=${encodeURIComponent(ch.id)}&limit=${n}` });
    if (!hist.ok) return { ok: false, text: hist.line };
    const users = await this.slackUsers(d.slackToken);
    const names = users.ok ? users.users : {};
    const msgs = (Array.isArray(hist.data.messages) ? hist.data.messages : []).slice().reverse();
    if (!msgs.length) return { ok: true, text: `No recent messages in #${ch.name}.` };
    const lines = msgs.map((m) => `- ${names[m.user] || m.username || m.user || m.bot_id || 'someone'} (${this.slackTime(m.ts)}): ${this.slackText(m.text, names) || '(no text)'}`);
    return { ok: true, text: `Recent messages in #${ch.name}:\n${lines.join('\n')}` };
  }

  async slackReadThread({ channel = '', ts = '', limit = 30 } = {}) {
    const d = this._load();
    if (!d.slackToken) return { ok: false, text: RULES.SLACK_MISSING };
    const threadTs = String(ts || '').trim();
    if (!threadTs) return { ok: false, text: 'Error: slack_read_thread needs the message timestamp (ts) from the channel or search result.' };
    const ch = await this.resolveChannel(d.slackToken, channel);
    if (!ch.ok) return { ok: false, text: ch.line };
    const n = Math.max(1, Math.min(100, Number(limit) || 30));
    const r = await this.slackCall('conversations.replies', { token: d.slackToken, query: `channel=${encodeURIComponent(ch.id)}&ts=${encodeURIComponent(threadTs)}&limit=${n}` });
    if (!r.ok) return { ok: false, text: r.line };
    const users = await this.slackUsers(d.slackToken);
    const names = users.ok ? users.users : {};
    const msgs = Array.isArray(r.data.messages) ? r.data.messages : [];
    if (!msgs.length) return { ok: true, text: `No messages found in that thread in #${ch.name}.` };
    const lines = msgs.map((m) => `- ${names[m.user] || m.username || m.user || 'someone'} (${this.slackTime(m.ts)}): ${this.slackText(m.text, names) || '(no text)'}`);
    return { ok: true, text: `Thread in #${ch.name}:\n${lines.join('\n')}` };
  }

  async slackSearch({ query = '', count = 20 } = {}) {
    const d = this._load();
    if (!d.slackToken) return { ok: false, text: RULES.SLACK_MISSING };
    const q = String(query || '').trim();
    if (!q) return { ok: false, text: 'Error: slack_search needs a search phrase.' };
    const n = Math.max(1, Math.min(100, Number(count) || 20));
    const r = await this.slackCall('search.messages', { token: d.slackToken, query: `query=${encodeURIComponent(q)}&count=${n}` });
    if (!r.ok) return { ok: false, text: r.line };
    const matches = (r.data.messages && Array.isArray(r.data.messages.matches)) ? r.data.messages.matches : [];
    if (!matches.length) return { ok: true, text: `No Slack messages matched "${q}".` };
    const users = await this.slackUsers(d.slackToken);
    const names = users.ok ? users.users : {};
    const lines = matches.slice(0, n).map((m) => {
      const channel = m.channel && (m.channel.name ? '#' + m.channel.name : '') || '';
      const who = names[m.user] || m.username || m.user || 'someone';
      return `- ${channel ? channel + ' · ' : ''}${who} (${this.slackTime(m.ts)}): ${this.slackText(m.text, names) || '(no text)'}`;
    });
    return { ok: true, text: `Slack messages matching "${q}":\n${lines.join('\n')}` };
  }

  async slackUnread() {
    const d = this._load();
    if (!d.slackToken) return { ok: false, text: RULES.SLACK_MISSING };
    const auth = await this.slackAuthTest(d.slackToken);
    if (!auth.ok) return { ok: false, text: auth.line };
    const list = await this.slackCall('conversations.list', { token: d.slackToken, query: 'types=public_channel,private_channel&limit=100&exclude_archived=true' });
    if (!list.ok) return { ok: false, text: list.line };
    const channels = (Array.isArray(list.data.channels) ? list.data.channels : []).filter((c) => c && c.id).slice(0, 15);
    const users = await this.slackUsers(d.slackToken);
    const names = users.ok ? users.users : {};
    const unread = [];
    const mentions = [];
    for (const c of channels) {
      const hist = await this.slackCall('conversations.history', { token: d.slackToken, query: `channel=${encodeURIComponent(c.id)}&limit=20` });
      if (!hist.ok) continue;
      const lastRead = Number(c.last_read) || 0;
      for (const m of (Array.isArray(hist.data.messages) ? hist.data.messages : [])) {
        const ts = Number(m.ts) || 0;
        const text = this.slackText(m.text, names);
        const line = `- #${c.name} · ${names[m.user] || m.username || m.user || 'someone'} (${this.slackTime(m.ts)}): ${text || '(no text)'}`;
        if (auth.userId && String(m.text || '').includes('<@' + auth.userId + '>')) mentions.push(line);
        if (lastRead > 0 && ts > lastRead) unread.push(line);
      }
    }
    const parts = [];
    if (unread.length) parts.push(`Unread Slack messages:\n${unread.slice(0, 20).join('\n')}`);
    if (mentions.length) parts.push(`Slack mentions of you:\n${mentions.slice(0, 20).join('\n')}`);
    if (!parts.length) return { ok: true, text: 'No unread Slack messages or mentions in recent channels.' };
    return { ok: true, text: parts.join('\n\n') };
  }

  async slackSend({ channel = '', text = '' } = {}) {
    const d = this._load();
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    if (!d.slackToken) return { ok: false, text: RULES.SLACK_MISSING };
    const msg = cleanText(text);
    if (!msg) return { ok: false, text: 'Error: slack_send needs the message text.' };
    const ch = await this.resolveChannel(d.slackToken, channel);
    if (!ch.ok) return { ok: false, text: ch.line };
    const ws = await this.slackWorkspace();
    const req = await this.slackAsk('slack_send', { workspace: ws, what: `Send Slack message to #${ch.name}`, targetLabel: '#' + ch.name, text: msg });
    this._approve = this.approve;
    if (typeof this.approve !== 'function') return { ok: false, text: 'Error: this Slack send needs approval, but approvals are not available here.' };
    const yes = await this.approve(req);
    if (!yes) return { ok: false, denied: true, text: `Denied: cancelled — Slack message to #${ch.name}.` };
    const r = await this.slackCall('chat.postMessage', { token: d.slackToken, body: { channel: ch.id, text: msg } });
    if (!r.ok) return { ok: false, text: r.line };
    return { ok: true, text: `Sent the Slack message to #${ch.name} in ${ws}.`, sent: true };
  }

  async slackReply({ channel = '', ts = '', text = '' } = {}) {
    const d = this._load();
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    if (!d.slackToken) return { ok: false, text: RULES.SLACK_MISSING };
    const threadTs = String(ts || '').trim();
    if (!threadTs) return { ok: false, text: 'Error: slack_reply needs the thread timestamp (ts) from the message.' };
    const msg = cleanText(text);
    if (!msg) return { ok: false, text: 'Error: slack_reply needs the reply text.' };
    const ch = await this.resolveChannel(d.slackToken, channel);
    if (!ch.ok) return { ok: false, text: ch.line };
    const ws = await this.slackWorkspace();
    const req = await this.slackAsk('slack_reply', { workspace: ws, what: `Reply in the #${ch.name} thread`, targetLabel: '#' + ch.name + ' thread', text: msg, extra: 'Thread: ' + threadTs });
    if (typeof this.approve !== 'function') return { ok: false, text: 'Error: this Slack reply needs approval, but approvals are not available here.' };
    const yes = await this.approve(req);
    if (!yes) return { ok: false, denied: true, text: `Denied: cancelled — Slack reply in #${ch.name}.` };
    const r = await this.slackCall('chat.postMessage', { token: d.slackToken, body: { channel: ch.id, thread_ts: threadTs, text: msg } });
    if (!r.ok) return { ok: false, text: r.line };
    return { ok: true, text: `Replied in the #${ch.name} thread in ${ws}.`, sent: true };
  }

  async slackDm({ person = '', text = '' } = {}) {
    const d = this._load();
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    if (!d.slackToken) return { ok: false, text: RULES.SLACK_MISSING };
    const wanted = String(person || '').trim().replace(/^@+/, '').toLowerCase();
    if (!wanted) return { ok: false, text: 'Error: slack_dm needs the person\'s name.' };
    const msg = cleanText(text);
    if (!msg) return { ok: false, text: 'Error: slack_dm needs the message text.' };
    const users = await this.slackUsers(d.slackToken);
    if (!users.ok) return { ok: false, text: users.line };
    const raw = await this.slackCall('users.list', { token: d.slackToken, query: 'limit=500' });
    if (!raw.ok) return { ok: false, text: raw.line };
    const members = Array.isArray(raw.data.members) ? raw.data.members : [];
    const hit = members.find((u) => {
      if (!u || !u.id || u.deleted || u.is_bot) return false;
      const p = u.profile || {};
      const names = [u.name, u.real_name, p.display_name, p.real_name, p.real_name_normalized, p.display_name_normalized].map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
      return names.includes(wanted);
    });
    if (!hit) return { ok: false, text: RULES.SLACK_PERSON_MISSING };
    const p = hit.profile || {};
    const label = String(p.display_name || hit.real_name || hit.name || person).trim();
    const open = await this.slackCall('conversations.open', { token: d.slackToken, body: { users: String(hit.id) } });
    if (!open.ok) return { ok: false, text: open.line };
    const channelId = String((open.data.channel && open.data.channel.id) || '').trim();
    if (!channelId) return { ok: false, text: RULES.SLACK_PERSON_MISSING };
    const ws = await this.slackWorkspace();
    const req = await this.slackAsk('slack_dm', { workspace: ws, what: `Send a Slack DM to ${label}`, targetLabel: 'DM to ' + label, text: msg });
    if (typeof this.approve !== 'function') return { ok: false, text: 'Error: this Slack DM needs approval, but approvals are not available here.' };
    const yes = await this.approve(req);
    if (!yes) return { ok: false, denied: true, text: `Denied: cancelled — Slack DM to ${label}.` };
    const r = await this.slackCall('chat.postMessage', { token: d.slackToken, body: { channel: channelId, text: msg } });
    if (!r.ok) return { ok: false, text: r.line };
    return { ok: true, text: `Sent the Slack DM to ${label} in ${ws}.`, sent: true };
  }

  // ---------- Microsoft Teams (documented Microsoft identity + Graph endpoints) ----------

  teamsErrorLine(status, data) {
    const msg = (data && data.error && (data.error.message || data.error_description || data.error)) || (data && (data.error_description || data.error)) || '';
    const detail = typeof msg === 'string' ? msg : (msg && msg.message) || '';
    if (status === 0) return RULES.TEAMS_NET;
    if (status === 401) return RULES.TEAMS_BAD_TOKEN;
    if (status === 403) return RULES.TEAMS_SCOPE + (detail ? ' (' + oneLine(detail, 120) + ')' : '');
    if (status === 404) return RULES.TEAMS_NOT_FOUND;
    if (status === 429) return RULES.TEAMS_RATE;
    return 'Microsoft Teams returned an error' + (detail ? ': ' + oneLine(detail, 140) : '') + '. Try again later.';
  }

  async teamsDeviceStart({ clientId = '', tenant = 'common' } = {}) {
    if (this.isOff()) return { ok: false, line: RULES.ABL_OFF };
    const d = this._load();
    const cid = String(clientId || '').trim() || d.teamsClientId;
    if (!cid) return { ok: false, line: RULES.TEAMS_CLIENT_MISSING };
    const base = this.bases.teamsAuth;
    const r = await this.form(base + '/devicecode', [['client_id', cid], ['scope', RULES.TEAMS_SCOPES.join(' ')]]);
    if (r.network) return { ok: false, line: RULES.TEAMS_NET };
    if (!r.ok || !r.data || !r.data.device_code) return { ok: false, line: this.teamsErrorLine(r.status, r.data) };
    this._save({ teamsClientId: cid });
    return {
      ok: true,
      deviceCode: String(r.data.device_code || ''),
      userCode: String(r.data.user_code || ''),
      verificationUri: String(r.data.verification_uri || r.data.verification_url || 'https://microsoft.com/devicelogin'),
      interval: Math.max(3, Number(r.data.interval) || 5),
      expiresIn: Math.max(60, Number(r.data.expires_in) || 900),
      line: 'Open ' + String(r.data.verification_uri || 'https://microsoft.com/devicelogin') + ' and enter code ' + String(r.data.user_code || '') + '. Then tap I finished signing in.',
    };
  }

  async teamsDevicePoll({ deviceCode = '', clientId = '' } = {}) {
    if (this.isOff()) return { ok: false, line: RULES.ABL_OFF };
    const d = this._load();
    const cid = String(clientId || '').trim() || d.teamsClientId;
    if (!cid) return { ok: false, line: RULES.TEAMS_CLIENT_MISSING };
    const code = String(deviceCode || '').trim();
    if (!code) return { ok: false, line: 'Start Connect Teams first to get a sign-in code.' };
    const r = await this.form(this.bases.teamsAuth + '/token', [
      ['grant_type', 'urn:ietf:params:oauth:grant-type:device_code'],
      ['client_id', cid],
      ['device_code', code],
    ]);
    if (r.network) return { ok: false, line: RULES.TEAMS_NET };
    const err = r.data && r.data.error ? String(r.data.error) : '';
    if (err === 'authorization_pending' || err === 'slow_down') return { ok: false, pending: true, line: RULES.TEAMS_WAIT };
    if (err === 'authorization_declined') return { ok: false, line: 'Microsoft sign-in was cancelled. Tap Connect Teams to try again.' };
    if (err === 'expired_token') return { ok: false, line: 'The Microsoft sign-in code expired. Tap Connect Teams for a new code.' };
    if (!r.ok || !r.data || !r.data.access_token) return { ok: false, line: this.teamsErrorLine(r.status, r.data) };
    const access = String(r.data.access_token || '');
    const refresh = String(r.data.refresh_token || '');
    const expiresIn = Number(r.data.expires_in) || 3600;
    const me = await this.graph('/me', { token: access });
    if (!me.ok) return { ok: false, line: me.line };
    const account = String((me.data && (me.data.displayName || me.data.userPrincipalName || me.data.mail)) || 'your Microsoft account');
    const saved = this._save({
      teamsClientId: cid,
      teamsAccessToken: access,
      teamsRefreshToken: refresh,
      teamsExpiresAt: this.clock() + expiresIn * 1000,
      teamsAccount: account,
    });
    if (!saved.ok) return { ok: false, line: saved.error || 'Could not save Teams.' };
    return { ok: true, line: `Teams connected as ${account}.`, account, state: saved.state };
  }

  async teamsToken() {
    const d = this._load();
    const cid = d.teamsClientId;
    if (!d.teamsAccessToken && !d.teamsRefreshToken) return { ok: false, line: RULES.TEAMS_MISSING };
    if (d.teamsAccessToken && this.clock() < Number(d.teamsExpiresAt || 0) - 60000) return { ok: true, token: d.teamsAccessToken };
    if (!d.teamsRefreshToken) return { ok: false, line: RULES.TEAMS_BAD_TOKEN };
    if (!cid) return { ok: false, line: RULES.TEAMS_CLIENT_MISSING };
    const r = await this.form(this.bases.teamsAuth + '/token', [
      ['grant_type', 'refresh_token'], ['client_id', cid], ['refresh_token', d.teamsRefreshToken],
      ['scope', RULES.TEAMS_SCOPES.join(' ')],
    ]);
    if (r.network) return { ok: false, line: RULES.TEAMS_NET };
    if (!r.ok || !r.data || !r.data.access_token) return { ok: false, line: this.teamsErrorLine(r.status, r.data) };
    const access = String(r.data.access_token || '');
    const refresh = String(r.data.refresh_token || d.teamsRefreshToken);
    const expiresIn = Number(r.data.expires_in) || 3600;
    this._save({ teamsAccessToken: access, teamsRefreshToken: refresh, teamsExpiresAt: this.clock() + expiresIn * 1000 });
    return { ok: true, token: access };
  }

  async graph(pathname, { method = 'GET', token = '', body = null } = {}) {
    let tok = token;
    if (!tok) {
      const t = await this.teamsToken();
      if (!t.ok) return { ok: false, status: 401, line: t.line };
      tok = t.token;
    }
    const url = this.bases.graph + pathname;
    const headers = { Authorization: 'Bearer ' + tok };
    const opts = { method, headers };
    if (body != null) { opts.headers = { ...headers, 'Content-Type': 'application/json; charset=utf-8' }; opts.body = JSON.stringify(body); }
    const r = await this.http(url, opts);
    if (r.network) return { ok: false, status: 0, line: RULES.TEAMS_NET };
    if (!r.ok) return { ok: false, status: r.status, data: r.data, line: this.teamsErrorLine(r.status, r.data) };
    return { ok: true, status: r.status, data: r.data || {} };
  }

  async teamsTest() {
    if (this.isOff()) return { ok: false, line: RULES.ABL_OFF };
    const d = this._load();
    if (!d.teamsAccessToken && !d.teamsRefreshToken) return { ok: false, line: d.teamsClientId ? RULES.TEAMS_MISSING : RULES.TEAMS_CLIENT_MISSING };
    const me = await this.graph('/me');
    if (!me.ok) return { ok: false, line: me.line };
    const name = String((me.data && (me.data.displayName || me.data.userPrincipalName)) || d.teamsAccount || 'your Microsoft account');
    return { ok: true, line: `Teams is connected as ${name}.`, account: name };
  }

  async teamsJoinedTeams() {
    const r = await this.graph('/me/joinedTeams');
    if (!r.ok) return r;
    const arr = Array.isArray(r.data.value) ? r.data.value : [];
    return { ok: true, teams: arr.map((t) => ({ id: String(t.id || ''), name: String(t.displayName || ''), description: String(t.description || '') })).filter((t) => t.id) };
  }

  async resolveTeam(raw) {
    const wanted = String(raw || '').trim().replace(/^#+/, '').toLowerCase();
    if (!wanted) return { ok: false, line: 'Say which Teams team to use. Call teams_list_teams first.' };
    if (/^[0-9a-f-]{20,}$/i.test(wanted)) return { ok: true, id: wanted, name: wanted };
    const list = await this.teamsJoinedTeams();
    if (!list.ok) return { ok: false, line: list.line };
    const hit = list.teams.find((t) => t.name.toLowerCase() === wanted) || list.teams.find((t) => t.name.toLowerCase().includes(wanted)) || list.teams.find((t) => t.id === wanted);
    if (!hit) return { ok: false, line: 'Teams could not find a team named "' + raw + '". Call teams_list_teams to see the real names.' };
    return { ok: true, id: hit.id, name: hit.name };
  }

  async resolveTeamChannel(teamId, raw) {
    const wanted = String(raw || '').trim().replace(/^#+/, '').toLowerCase();
    if (!wanted) return { ok: false, line: 'Say which Teams channel to use.' };
    const r = await this.graph('/teams/' + encodeURIComponent(teamId) + '/channels');
    if (!r.ok) return { ok: false, line: r.line };
    const arr = Array.isArray(r.data.value) ? r.data.value : [];
    const channels = arr.map((c) => ({ id: String(c.id || ''), name: String(c.displayName || '') })).filter((c) => c.id);
    const hit = channels.find((c) => c.id === String(raw).trim()) || channels.find((c) => c.name.toLowerCase() === wanted) || channels.find((c) => c.name.toLowerCase().includes(wanted));
    if (!hit) return { ok: false, line: 'Teams could not find a channel named "' + raw + '". Call teams_list_channels for that team first.' };
    return { ok: true, id: hit.id, name: hit.name, channels };
  }

  async teamsChats() {
    const r = await this.graph('/me/chats?$top=50&$expand=members');
    if (!r.ok) return r;
    const arr = Array.isArray(r.data.value) ? r.data.value : [];
    const chats = arr.map((c) => {
      const members = Array.isArray(c.members) ? c.members : [];
      const names = members.map((m) => String((m.displayName || (m.email || '')).trim())).filter(Boolean);
      const label = String(c.topic || '').trim() || (names.length ? names.join(', ') : (c.chatType || 'chat'));
      return { id: String(c.id || ''), topic: String(c.topic || ''), chatType: String(c.chatType || ''), members: names, label };
    }).filter((c) => c.id);
    return { ok: true, chats };
  }

  async resolveChat(raw) {
    const wanted = String(raw || '').trim().toLowerCase();
    if (!wanted) return { ok: false, line: 'Say which Teams chat or person to use. Call teams_list_chats first.' };
    if (/^[0-9a-f:-]{20,}$/i.test(wanted) && !wanted.includes(' ')) return { ok: true, id: String(raw).trim(), label: 'chat' };
    const list = await this.teamsChats();
    if (!list.ok) return { ok: false, line: list.line };
    const hit = list.chats.find((c) => c.id === String(raw).trim())
      || list.chats.find((c) => c.label.toLowerCase() === wanted || c.topic.toLowerCase() === wanted)
      || list.chats.find((c) => c.label.toLowerCase().includes(wanted) || c.members.some((m) => m.toLowerCase().includes(wanted)));
    if (!hit) return { ok: false, line: 'Teams could not find a chat with "' + raw + '". Call teams_list_chats first.' };
    return { ok: true, id: hit.id, label: hit.label, chat: hit };
  }

  graphMessage(m) {
    const user = (m && m.from && (m.from.user || m.from.application)) || {};
    const who = String(user.displayName || user.userPrincipalName || user.id || 'someone');
    const content = stripTags(m && m.body && (m.body.content || m.body.contentType === 'text' ? m.body.content : ''));
    const when = String((m && (m.createdDateTime || m.lastModifiedDateTime)) || '').replace('T', ' ').slice(0, 16);
    return { id: String((m && m.id) || ''), who, text: content || '(no text)', when };
  }

  async teamsListTeams() {
    const r = await this.teamsJoinedTeams();
    if (!r.ok) return { ok: false, text: r.line };
    if (!r.teams.length) return { ok: true, text: 'No Teams teams were found for this Microsoft account.' };
    const lines = r.teams.map((t) => `- ${t.name} (${t.id})${t.description ? ' — ' + oneLine(t.description, 120) : ''}`);
    return { ok: true, text: 'Teams teams:\n' + lines.join('\n') };
  }

  async teamsListChannels({ team = '' } = {}) {
    const t = await this.resolveTeam(team);
    if (!t.ok) return { ok: false, text: t.line };
    const r = await this.graph('/teams/' + encodeURIComponent(t.id) + '/channels');
    if (!r.ok) return { ok: false, text: r.line };
    const arr = Array.isArray(r.data.value) ? r.data.value : [];
    if (!arr.length) return { ok: true, text: `No channels found in the Teams team ${t.name}.` };
    const lines = arr.filter((c) => c && c.id).map((c) => `- #${c.displayName || c.id} (${c.id})${c.description ? ' — ' + oneLine(c.description, 100) : ''}`);
    return { ok: true, text: `Teams channels in ${t.name}:\n${lines.join('\n')}` };
  }

  async teamsReadChannel({ team = '', channel = '', limit = 15 } = {}) {
    const t = await this.resolveTeam(team);
    if (!t.ok) return { ok: false, text: t.line };
    const ch = await this.resolveTeamChannel(t.id, channel);
    if (!ch.ok) return { ok: false, text: ch.line };
    const n = Math.max(1, Math.min(50, Number(limit) || 15));
    const r = await this.graph('/teams/' + encodeURIComponent(t.id) + '/channels/' + encodeURIComponent(ch.id) + '/messages?$top=' + n);
    if (!r.ok) return { ok: false, text: r.line };
    const arr = (Array.isArray(r.data.value) ? r.data.value : []).slice().reverse();
    if (!arr.length) return { ok: true, text: `No recent messages in ${t.name} / #${ch.name}.` };
    const lines = arr.map((m) => { const g = this.graphMessage(m); return `- ${g.who}${g.when ? ' (' + g.when + ')' : ''}: ${g.text}`; });
    return { ok: true, text: `Recent Teams messages in ${t.name} / #${ch.name}:\n${lines.join('\n')}` };
  }

  async teamsListChats() {
    const list = await this.teamsChats();
    if (!list.ok) return { ok: false, text: list.line };
    if (!list.chats.length) return { ok: true, text: 'No Teams chats were found for this Microsoft account.' };
    const lines = list.chats.slice(0, 30).map((c) => `- ${c.label} (${c.id})${c.chatType ? ' · ' + c.chatType : ''}`);
    return { ok: true, text: 'Teams chats:\n' + lines.join('\n') };
  }

  async teamsReadChat({ chat = '', limit = 15 } = {}) {
    const c = await this.resolveChat(chat);
    if (!c.ok) return { ok: false, text: c.line };
    const n = Math.max(1, Math.min(50, Number(limit) || 15));
    const r = await this.graph('/chats/' + encodeURIComponent(c.id) + '/messages?$top=' + n);
    if (!r.ok) return { ok: false, text: r.line };
    const arr = (Array.isArray(r.data.value) ? r.data.value : []).slice().reverse();
    if (!arr.length) return { ok: true, text: `No recent messages in the Teams chat ${c.label}.` };
    const lines = arr.map((m) => { const g = this.graphMessage(m); return `- ${g.who}${g.when ? ' (' + g.when + ')' : ''}: ${g.text}`; });
    return { ok: true, text: `Recent Teams messages in ${c.label}:\n${lines.join('\n')}` };
  }

  async teamsSend({ team = '', channel = '', chat = '', text = '' } = {}) {
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    const d = this._load();
    if (!d.teamsAccessToken && !d.teamsRefreshToken) return { ok: false, text: d.teamsClientId ? RULES.TEAMS_MISSING : RULES.TEAMS_CLIENT_MISSING };
    const msg = cleanText(text);
    if (!msg) return { ok: false, text: 'Error: teams_send needs the message text.' };
    const account = d.teamsAccount || 'your Microsoft account';
    let targetLabel = '';
    let url = '';
    let req;
    if (String(chat || '').trim()) {
      const c = await this.resolveChat(chat);
      if (!c.ok) return { ok: false, text: c.line };
      targetLabel = 'Teams chat · ' + c.label;
      url = '/chats/' + encodeURIComponent(c.id) + '/messages';
      req = await this.slackAsk('teams_send', {
        workspace: account,
        what: `Send a Teams message to ${c.label}`,
        targetLabel: 'chat with ' + c.label,
        text: msg,
      });
      req.title = 'Teams · ' + account + ' · chat with ' + c.label;
      req.detail = `Account: ${account}\nChat: ${c.label}\n\nMessage:\n${msg}\n\nThis message goes out as Rook from your Microsoft account.`;
    } else {
      const t = await this.resolveTeam(team);
      if (!t.ok) return { ok: false, text: t.line };
      const ch = await this.resolveTeamChannel(t.id, channel);
      if (!ch.ok) return { ok: false, text: ch.line };
      targetLabel = t.name + ' / #' + ch.name;
      url = '/teams/' + encodeURIComponent(t.id) + '/channels/' + encodeURIComponent(ch.id) + '/messages';
      req = await this.slackAsk('teams_send', {
        workspace: account,
        what: `Send a Teams message to ${t.name} / #${ch.name}`,
        targetLabel: 'team ' + t.name + ' / #' + ch.name,
        text: msg,
      });
      req.title = 'Teams · ' + account + ' · ' + t.name + ' / #' + ch.name;
      req.detail = `Account: ${account}\nTeam: ${t.name}\nChannel: #${ch.name}\n\nMessage:\n${msg}\n\nThis message goes out as Rook from your Microsoft account.`;
    }
    if (typeof this.approve !== 'function') return { ok: false, text: 'Error: this Teams send needs approval, but approvals are not available here.' };
    const yes = await this.approve(req);
    if (!yes) return { ok: false, denied: true, text: `Denied: cancelled — Teams message to ${targetLabel}.` };
    const r = await this.graph(url, { method: 'POST', body: { body: { contentType: 'text', content: msg } } });
    if (!r.ok) return { ok: false, text: r.line };
    return { ok: true, text: `Sent the Teams message to ${targetLabel} as ${account}.`, sent: true };
  }

  // ---------- X (documented API v2 + OAuth 1.0a user context) ----------

  xCreds() {
    const d = this._load();
    return {
      apiKey: d.xApiKey, apiSecret: d.xApiSecret, accessToken: d.xAccessToken, accessSecret: d.xAccessSecret, handle: d.xHandle,
    };
  }

  async xRequest(method, pathWithQuery, { body = null, creds = null, write = false } = {}) {
    const c = creds || this.xCreds();
    if (!c.apiKey || !c.apiSecret || !c.accessToken || !c.accessSecret) return { ok: false, line: RULES.X_MISSING };
    const url = this.bases.x + pathWithQuery;
    const nonce = crypto.randomBytes(16).toString('hex');
    const timestamp = String(Math.floor(this.clock() / 1000));
    const auth = oauth1Header({
      method, url, consumerKey: c.apiKey, consumerSecret: c.apiSecret,
      accessToken: c.accessToken, accessTokenSecret: c.accessSecret, nonce, timestamp,
    });
    const headers = { Authorization: auth, Accept: 'application/json' };
    const opts = { method, headers };
    if (body != null) { opts.headers = { ...headers, 'Content-Type': 'application/json; charset=utf-8' }; opts.body = JSON.stringify(body); }
    const r = await this.http(url, opts);
    if (r.network) return { ok: false, line: RULES.X_NET };
    const data = r.data && typeof r.data === 'object' ? r.data : null;
    const detail = (data && Array.isArray(data.errors) && data.errors[0] && (data.errors[0].detail || data.errors[0].message)) || (data && data.detail) || (data && data.title) || '';
    if (r.status === 401) return { ok: false, status: 401, line: RULES.X_BAD_KEY };
    if (r.status === 403) return { ok: false, status: 403, line: write ? RULES.X_WRITE : RULES.X_SCOPE };
    if (r.status === 429) return { ok: false, status: 429, line: RULES.X_RATE };
    if (!r.ok) return { ok: false, status: r.status, line: 'X returned an error' + (detail ? ': ' + oneLine(detail, 160) : '') + '. Try again later.' };
    if (data && Array.isArray(data.errors) && data.errors.length && !data.data) {
      const e = data.errors[0] || {};
      if (String(e.detail || e.message || '').toLowerCase().includes('permission') || write) return { ok: false, status: 403, line: write ? RULES.X_WRITE : RULES.X_SCOPE };
      return { ok: false, line: 'X returned an error: ' + oneLine(e.detail || e.message || e.title || 'unknown error', 160) };
    }
    return { ok: true, data: data || {} };
  }

  async xValidateAndSave({ apiKey = '', apiSecret = '', accessToken = '', accessSecret = '' } = {}) {
    if (this.isOff()) return { ok: false, line: RULES.ABL_OFF };
    const c = { apiKey: String(apiKey || '').trim(), apiSecret: String(apiSecret || '').trim(), accessToken: String(accessToken || '').trim(), accessSecret: String(accessSecret || '').trim() };
    if (!c.apiKey || !c.apiSecret || !c.accessToken || !c.accessSecret) return { ok: false, line: RULES.X_MISSING };
    const me = await this.xRequest('GET', '/users/me', { creds: c });
    if (!me.ok) return { ok: false, line: me.line };
    const handle = String((me.data.data && me.data.data.username) || '').trim();
    const saved = this._save({ xApiKey: c.apiKey, xApiSecret: c.apiSecret, xAccessToken: c.accessToken, xAccessSecret: c.accessSecret, xHandle: handle });
    if (!saved.ok) return { ok: false, line: saved.error || 'Could not save X.' };
    return { ok: true, line: RULES.X_OK + (handle ? ' Signed in as @' + handle + '.' : ''), handle, state: saved.state };
  }

  async xMe(creds = null) {
    const r = await this.xRequest('GET', '/users/me', { creds });
    if (!r.ok) return r;
    const u = r.data.data || {};
    return { ok: true, id: String(u.id || ''), username: String(u.username || ''), name: String(u.name || '') };
  }

  async xTest() {
    if (this.isOff()) return { ok: false, line: RULES.ABL_OFF };
    const c = this.xCreds();
    if (!c.apiKey || !c.apiSecret || !c.accessToken || !c.accessSecret) return { ok: false, line: RULES.X_MISSING };
    const me = await this.xMe(c);
    if (!me.ok) return { ok: false, line: me.line };
    return { ok: true, line: `X is connected as @${me.username || 'your X account'}.` };
  }

  xFormatPosts(posts, usersMap = {}, heading = 'Posts') {
    const arr = Array.isArray(posts) ? posts : [];
    if (!arr.length) return { ok: true, text: 'No X posts were found.' };
    const lines = arr.map((p) => {
      const author = usersMap[p.author_id] || 'someone';
      const when = String(p.created_at || '').replace('T', ' ').slice(0, 16);
      return `- @${author} (${p.id || ''}${when ? ', ' + when : ''}): ${oneLine(String(p.text || '').replace(/\s+/g, ' '), 280)}`;
    });
    return { ok: true, text: heading + ':\n' + lines.join('\n') };
  }

  async xHomeTimeline({ max = 15 } = {}) {
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    const me = await this.xMe();
    if (!me.ok) return { ok: false, text: me.line };
    if (!me.id) return { ok: false, text: RULES.X_BAD_KEY };
    const n = Math.max(5, Math.min(100, Number(max) || 15));
    const r = await this.xRequest('GET', `/users/${encodeURIComponent(me.id)}/timelines/reverse_chronological?max_results=${n}&tweet.fields=created_at,public_metrics&expansions=author_id&user.fields=username,name`);
    if (!r.ok) return { ok: false, text: r.line };
    const users = {};
    for (const u of (r.data.includes && Array.isArray(r.data.includes.users) ? r.data.includes.users : [])) users[String(u.id)] = String(u.username || u.name || u.id);
    return this.xFormatPosts(r.data.data, users, 'Your X home timeline');
  }

  async xSearchPosts({ query = '', max = 15 } = {}) {
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    const q = String(query || '').trim();
    if (!q) return { ok: false, text: 'Error: x_search_posts needs a search phrase.' };
    const n = Math.max(10, Math.min(100, Number(max) || 15));
    const r = await this.xRequest('GET', `/tweets/search/recent?query=${encodeURIComponent(q)}&max_results=${n}&tweet.fields=created_at,public_metrics&expansions=author_id&user.fields=username,name`);
    if (!r.ok) return { ok: false, text: r.line };
    const users = {};
    for (const u of (r.data.includes && Array.isArray(r.data.includes.users) ? r.data.includes.users : [])) users[String(u.id)] = String(u.username || u.name || u.id);
    return this.xFormatPosts(r.data.data, users, `X posts matching "${q}"`);
  }

  async xReadPost({ id = '' } = {}) {
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    const postId = String(id || '').trim();
    if (!postId) return { ok: false, text: 'Error: x_read_post needs the post id.' };
    const r = await this.xRequest('GET', `/tweets/${encodeURIComponent(postId)}?tweet.fields=created_at,public_metrics,author_id&expansions=author_id&user.fields=username,name`);
    if (!r.ok) return { ok: false, text: r.line };
    const users = {};
    for (const u of (r.data.includes && Array.isArray(r.data.includes.users) ? r.data.includes.users : [])) users[String(u.id)] = String(u.username || u.name || u.id);
    const p = r.data.data || {};
    const author = users[p.author_id] || 'someone';
    const metrics = p.public_metrics || {};
    const head = `Post ${p.id || postId} by @${author}${p.created_at ? ' (' + String(p.created_at).replace('T', ' ').slice(0, 16) + ')' : ''}:\n${String(p.text || '').trim()}\nLikes: ${Number(metrics.like_count) || 0} · Reposts: ${Number(metrics.retweet_count) || 0} · Replies: ${Number(metrics.reply_count) || 0}`;
    const rep = await this.xRequest('GET', `/tweets/search/recent?query=${encodeURIComponent('conversation_id:' + (p.id || postId) + ' -is:retweet')}&max_results=20&tweet.fields=created_at,author_id&expansions=author_id&user.fields=username,name`);
    if (!rep.ok) return { ok: true, text: head + '\n\nCould not read the replies: ' + rep.line };
    const ru = {};
    for (const u of (rep.data.includes && Array.isArray(rep.data.includes.users) ? rep.data.includes.users : [])) ru[String(u.id)] = String(u.username || u.name || u.id);
    const replies = Array.isArray(rep.data.data) ? rep.data.data : [];
    const replyLines = replies.map((x) => `- @${ru[x.author_id] || 'someone'} (${x.id || ''}): ${oneLine(String(x.text || '').replace(/\s+/g, ' '), 240)}`);
    return { ok: true, text: head + (replyLines.length ? '\n\nReplies:\n' + replyLines.join('\n') : '\n\nNo replies yet.') };
  }

  async xAsk(tool, { handle, text, replyTo = '' }) {
    const count = charCount(text);
    const target = handle ? '@' + handle : 'X';
    const detail = (replyTo ? `Reply to post: ${replyTo}\n\n` : '') + `Post text:\n${text}\n\nCharacters: ${count} / ${RULES.X_CHAR_LIMIT}\n\nThis goes out on X as ${handle ? '@' + handle : 'your X account'} only after you tap Approve.`;
    return {
      action: tool, tool,
      title: 'X · ' + target + (replyTo ? ' · reply' : ' · new post'),
      asked: replyTo ? `Reply on X to post ${replyTo}` : 'Post on X',
      detail,
      target,
      text,
      characters: count,
      limit: RULES.X_CHAR_LIMIT,
    };
  }

  async xPost({ text = '' } = {}) {
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    const c = this.xCreds();
    if (!c.apiKey || !c.apiSecret || !c.accessToken || !c.accessSecret) return { ok: false, text: RULES.X_MISSING };
    const msg = cleanText(text, 2000);
    if (!msg) return { ok: false, text: 'Error: x_post needs the post text.' };
    const count = charCount(msg);
    if (count > RULES.X_CHAR_LIMIT) return { ok: false, text: RULES.X_TOO_LONG + ` (${count} characters.)` };
    const me = await this.xMe(c);
    if (!me.ok) return { ok: false, text: me.line };
    const handle = me.username || c.handle;
    const req = await this.xAsk('x_post', { handle, text: msg });
    if (typeof this.approve !== 'function') return { ok: false, text: 'Error: this X post needs approval, but approvals are not available here.' };
    const yes = await this.approve(req);
    if (!yes) return { ok: false, denied: true, text: 'Denied: cancelled — X post.' };
    const r = await this.xRequest('POST', '/tweets', { body: { text: msg }, creds: c, write: true });
    if (!r.ok) return { ok: false, text: r.line };
    const postedId = String((r.data.data && r.data.data.id) || '');
    return { ok: true, text: `Posted on X as @${handle || 'your account'}${postedId ? ' (post ' + postedId + ')' : ''}.`, sent: true };
  }

  async xReply({ id = '', text = '' } = {}) {
    if (this.isOff()) return { ok: false, text: RULES.ABL_OFF };
    const c = this.xCreds();
    if (!c.apiKey || !c.apiSecret || !c.accessToken || !c.accessSecret) return { ok: false, text: RULES.X_MISSING };
    const postId = String(id || '').trim();
    if (!postId) return { ok: false, text: 'Error: x_reply needs the post id to reply to.' };
    const msg = cleanText(text, 2000);
    if (!msg) return { ok: false, text: 'Error: x_reply needs the reply text.' };
    const count = charCount(msg);
    if (count > RULES.X_CHAR_LIMIT) return { ok: false, text: RULES.X_TOO_LONG + ` (${count} characters.)` };
    const me = await this.xMe(c);
    if (!me.ok) return { ok: false, text: me.line };
    const handle = me.username || c.handle;
    const req = await this.xAsk('x_reply', { handle, text: msg, replyTo: postId });
    if (typeof this.approve !== 'function') return { ok: false, text: 'Error: this X reply needs approval, but approvals are not available here.' };
    const yes = await this.approve(req);
    if (!yes) return { ok: false, denied: true, text: 'Denied: cancelled — X reply.' };
    const r = await this.xRequest('POST', '/tweets', { body: { text: msg, reply: { in_reply_to_tweet_id: postId } }, creds: c, write: true });
    if (!r.ok) return { ok: false, text: r.line };
    const postedId = String((r.data.data && r.data.data.id) || '');
    return { ok: true, text: `Replied on X as @${handle || 'your account'}${postedId ? ' (post ' + postedId + ')' : ''}.`, sent: true };
  }

  // ---------- Tool runner for the agent ----------

  handles(name) { return TOOL_NAMES.includes(String(name || '')); }

  async runTool(name, args = {}, { approve = null, incognito = null, accountId = null } = {}) {
    const a = args && typeof args === 'object' ? args : {};
    const connector = String(name || '').startsWith('slack_') ? 'slack' : String(name || '').startsWith('teams_') ? 'teams' : String(name || '').startsWith('x_') ? 'x' : '';
    const prevActive = this._active;
    if (connector && accountId) this._active = { connector, accountId: String(accountId) }; else this._active = prevActive;
    const off = incognito == null ? this.isOff() : !!incognito;
    if (off) {
      if (String(name).startsWith('slack_')) return { ok: false, text: RULES.ABL_SLACK };
      if (String(name).startsWith('teams_')) return { ok: false, text: RULES.ABL_TEAMS };
      if (String(name).startsWith('x_')) return { ok: false, text: RULES.ABL_X };
    }
    const oldApprove = this.approve;
    this.approve = typeof approve === 'function' ? approve : null;
    try {
      if (!this.handles(name)) return null;
      let out;
      if (name === 'slack_list_channels') out = await this.slackListChannels();
      else if (name === 'slack_read_channel') out = await this.slackReadChannel(a);
      else if (name === 'slack_read_thread') out = await this.slackReadThread(a);
      else if (name === 'slack_search') out = await this.slackSearch(a);
      else if (name === 'slack_unread') out = await this.slackUnread();
      else if (name === 'slack_send') out = await this.slackSend(a);
      else if (name === 'slack_reply') out = await this.slackReply(a);
      else if (name === 'slack_dm') out = await this.slackDm(a);
      else if (name === 'teams_list_teams') out = await this.teamsListTeams();
      else if (name === 'teams_list_channels') out = await this.teamsListChannels(a);
      else if (name === 'teams_read_channel') out = await this.teamsReadChannel(a);
      else if (name === 'teams_list_chats') out = await this.teamsListChats();
      else if (name === 'teams_read_chat') out = await this.teamsReadChat(a);
      else if (name === 'teams_send') out = await this.teamsSend(a);
      else if (name === 'x_home_timeline') out = await this.xHomeTimeline(a);
      else if (name === 'x_search_posts') out = await this.xSearchPosts(a);
      else if (name === 'x_read_post') out = await this.xReadPost(a);
      else if (name === 'x_post') out = await this.xPost(a);
      else if (name === 'x_reply') out = await this.xReply(a);
      else out = { ok: false, text: 'Error: unknown connection tool.' };
      if (!out || typeof out.text !== 'string') out = { ok: false, text: (out && out.line) || 'That connection action did not work.' };
      return { text: String(out.text).trim(), ok: !!out.ok, denied: !!out.denied, sent: !!out.sent };
    } catch (e) {
      return { ok: false, text: 'That connection action failed. Check the connection in Settings > Connections and try again.' };
    } finally {
      this.approve = oldApprove;
      this._active = prevActive;
    }
  }

  async test(service) {
    if (this.isOff()) return { ok: false, line: RULES.ABL_OFF };
    if (service === 'slack') {
      const d = this._load();
      if (!d.slackToken) return { ok: false, line: RULES.SLACK_MISSING };
      const r = await this.slackAuthTest(d.slackToken);
      return { ok: r.ok, line: r.line };
    }
    if (service === 'teams') return this.teamsTest();
    if (service === 'x') return this.xTest();
    return { ok: false, line: 'Unknown connection.' };
  }
}

module.exports = {
  RULES, TOOL_NAMES, WRITE_TOOL_NAMES, ConnectionsStore, ConnectionsService,
  oauth1Header, percentEncode, parseQueryParams, oneLine, stripTags, decodeHtml, charCount, maskHint,
};
