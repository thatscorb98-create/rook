'use strict';
// Piece 42 + Piece 67: desktop Vault. Same feature and words as the phone.
// Secrets are encrypted with Electron safeStorage at rest. Plain secrets never reach
// vault.json, logs, chat, run notes, action logs or the renderer list.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VaultRules = {
  // Piece 42 words kept for old screens and tests.
  ABL_OFF: 'Vault: off',
  ABL_OFF_BODY: 'Abliterated mode: saved logins are off here. Nothing is read, written or filled.',
  LOCKED_TITLE: 'Vault is locked',
  LOCKED_BODY: 'Unlock to see saved logins.',
  LOCKED_PIN_BODY: 'Enter your PIN to see saved logins.',
  UNLOCK_LABEL: 'Unlock',
  LOCK_LABEL: 'Lock',
  LOCK_NOW: 'Lock now',
  UNAVAILABLE_LINE: 'Vault encryption is unavailable on this machine. Nothing was stored.',
  UNAVAILABLE_BODY: 'Vault encryption is unavailable on this machine. Saved logins cannot be opened here.',
  DECRYPT_FAILED: 'Could not decrypt that saved login. Edit it and enter the password again.',
  NO_ENTRY: 'That saved login was not found.',
  SITE_REQUIRED: 'A saved login needs a site name.',
  NAME_REQUIRED: 'A saved entry needs a name.',
  PASSWORD_REQUIRED: 'A saved login needs a password.',
  TOKEN_REQUIRED: 'A saved key needs a token.',
  COPIED_PASSWORD: 'Password copied. It clears from the clipboard in 30 seconds.',
  COPIED_USERNAME: 'Username copied. It clears from the clipboard in 30 seconds.',
  COPIED_SECRET: 'Secret copied. It clears from the clipboard in 30 seconds.',
  CLIPBOARD_CLEARED: 'Clipboard cleared.',
  IDLE_MS: 120000,
  CLIPBOARD_SECONDS: 30,
  CLIPBOARD_LABEL_PASSWORD: 'Rook vault password',
  CLIPBOARD_LABEL_USERNAME: 'Rook vault username',
  // Piece 67 PIN words (same on the phone).
  PIN_SETUP_TITLE: 'Set a Vault PIN',
  PIN_SETUP_BODY: 'Choose a PIN of 6 or more digits. Rook stores only a salted hash, never the PIN.',
  PIN_MIN_LINE: 'Vault PIN needs at least 6 digits.',
  PIN_WRONG: 'Wrong PIN. Tap Unlock to try again.',
  PIN_LOCKED: 'Too many wrong tries. Vault is locked for one minute.',
  PIN_NO_PIN: 'Set a 6+ digit PIN to lock the Vault.',
  PIN_SET_LABEL: 'Set PIN',
  PIN_UNLOCK_LABEL: 'Unlock',
  // Piece 67 masked list and confirm-before-copy words.
  MASKED_LINE: 'Secret: •••••••• (hidden)',
  COPY_CONFIRM_TITLE: 'Copy saved secret?',
  COPY_CONFIRM_YES: 'Copy secret',
  COPY_CONFIRM_CANCEL: 'Cancel',
  // Piece 67 entry and export/import words.
  PLAIN_EXPORT_REFUSED: 'Plain JSON export is refused because it would write secrets in the open. Use an encrypted export with your PIN.',
  PLAIN_IMPORT_REFUSED: 'Plain JSON vault files are refused. Use an encrypted Rook vault export.',
  EXPORT_BAD_PIN: 'Could not decrypt that backup. Check the PIN and try again.',
  EXPORT_BAD_FILE: 'That file is not a Rook encrypted vault export.',
  EXPORT_PIN_REQUIRED: 'Type your Vault PIN to export or import an encrypted file.',
  EXPORT_FILE_NAME: 'vault-export.rookvault',
  // Piece 67 1Password handoff words.
  ONEPASSWORD_TITLE: '1Password handoff',
  ONEPASSWORD_BODY: "Paste a 1Password secret reference or a service account token. Rook will call 1Password's own API to read that one item at use time. The item's secret is never stored.",
  ONEPASSWORD_NO_CRED: 'No 1Password credential is set. Nothing happens until you add one.',
  ONEPASSWORD_SET: "1Password credential saved. Rook will call 1Password's own API only when a saved entry uses it at use time.",
  ONEPASSWORD_TOKEN_REQUIRED: 'Paste a 1Password secret reference or a service account token first.',
  ONEPASSWORD_BAD_REF: 'Use a 1Password secret reference that starts with op://.',
  ONEPASSWORD_API_FAILED: '1Password did not return that item. Check the secret reference and service account token.',
  ONEPASSWORD_NOT_AVAILABLE: '1Password is not connected for this entry. Set a credential on the Vault screen first.',
  // Piece 67 use in runs / approval words (same on the phone).
  APPROVAL_LABEL: 'Vault use: saved login on a page',
  APPROVAL_ACTION: 'Use saved login on a page',
  SAVE_OFFER_TITLE: 'Save this login in the Vault?',
  SAVE_OFFER_BODY: 'Rook can keep it encrypted and fill it for you next time. He never shows the secret back.',
  SAVE_OFFER_BUTTON: 'Save login',
  SAVE_OFFER_DISMISS: 'Not now',
  VAULT_TOOL: 'vault_use',
};

VaultRules.lockedLine = (site, username) => {
  const s = String(site || '').trim();
  const u = String(username || '').trim();
  return u ? `signing in to ${s} as ${u}` : `signing in to ${s}`;
};
VaultRules.signedInLine = (site, username) => {
  const s = String(site || '').trim();
  const u = String(username || '').trim();
  return u ? `Signed in to ${s} as ${u}.` : `Signed in to ${s}.`;
};
VaultRules.noEntryLine = (site) =>
  `I don't have a saved login for ${String(site || 'this page').trim()} in the Vault. I can wait while you sign in yourself on the browser card.`;
VaultRules.copyConfirmBody = (name) =>
  `Copy the secret for ${String(name || 'this entry').trim()} to the clipboard? It clears in 30 seconds.`;
VaultRules.approvalDetail = (e) => [
  `Site: ${e.site || ''}`,
  `Address: ${e.url || '(none)'}`,
  `Entry: ${e.name || e.site || ''}`,
  `Username: ${e.username || '(none)'}`,
  'Secret: saved password or token (never shown)',
  'What happens: Rook fills the login form and presses sign in.',
].join('\n');
VaultRules.fillAndSignInScript = (username, secret, submit = true) => {
  const u = JSON.stringify(String(username || ''));
  const pw = JSON.stringify(String(secret || ''));
  return `(function(){
    function vis(e){if(!e)return false;var r=e.getBoundingClientRect();var s=window.getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}
    function setv(e,v){try{var d=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value');if(d&&d.set){d.set.call(e,v);}else{e.value=v;}}catch(x){e.value=v;}e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));}
    var ps=[],us=[];document.querySelectorAll('input').forEach(function(e){if(!vis(e)||e.disabled||e.readOnly)return;var t=(e.type||'text').toLowerCase();if(t==='password')ps.push(e);else if(t==='text'||t==='email'||t==='tel'||t==='username')us.push(e);});
    if(ps.length===0)return JSON.stringify({result:'no-password'});
    var pwEl=ps[0];var uu=null;
    for(var i=0;i<us.length;i++){var r=us[i].getBoundingClientRect(),pr=pwEl.getBoundingClientRect();if(r.top<=pr.bottom&&r.bottom>=pr.top&&r.right<=pr.left+40&&r.left<pr.left){uu=us[i];}}
    if(!uu&&us.length>0){uu=us[0];}
    if(uu)setv(uu,${u});setv(pwEl,${pw});
    if(${submit ? 'true' : 'false'}){
      var b=null;var bs=document.querySelectorAll('button,input[type=submit],input[type=button]');
      for(var j=0;j<bs.length;j++){var x=bs[j];if(!vis(x)||x.disabled)continue;var t=(x.innerText||x.value||'').trim().toLowerCase();if(x.type==='submit'||/sign in|log in|login|submit|continue|go on/.test(t)){b=x;break;}}
      if(b){b.click();return JSON.stringify({result:'signed-in'});}
      if(pwEl.form){try{pwEl.form.requestSubmit();return JSON.stringify({result:'signed-in'});}catch(e){}}
      return JSON.stringify({result:'filled'});
    }
    return JSON.stringify({result:'filled'});
  })()`;
};
VaultRules.exportOkLine = (filePath) => `Encrypted vault exported to ${filePath}.`;
VaultRules.importOkLine = (count) => `Imported ${count} saved entr${Number(count) === 1 ? 'y' : 'ies'}.`;

function host(url) {
  const clean = String(url || '').trim().toLowerCase();
  if (!clean) return '';
  const withScheme = clean.startsWith('http://') || clean.startsWith('https://') ? clean : 'https://' + clean;
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/.exec(withScheme);
  if (!m) return '';
  return m[1].split('@').pop().split(':')[0].replace(/\.+$/, '');
}

function siteFromUrl(url) {
  const h = host(url);
  return h ? h.replace(/^www\./, '') : String(url || '').trim();
}

function matchesPage(loginUrl, pageUrl) {
  const a = host(loginUrl).replace(/^www\./, '');
  const b = host(pageUrl).replace(/^www\./, '');
  return !!a && !!b && a === b;
}

function searchLogins(logins, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return logins;
  return logins.filter((x) => [x.site, x.url, x.username, x.note, x.name].some((v) => String(v || '').toLowerCase().includes(q)));
}

function entryMatchesQuery(entry, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  return [entry.name, entry.site, entry.url, entry.username, host(entry.url), siteFromUrl(entry.url)]
    .some((v) => String(v || '').toLowerCase().includes(q));
}

/** Pure lock state: locked on start and on hide; locks after 2 minutes with no touch. */
class VaultLockMachine {
  constructor(idleMs = VaultRules.IDLE_MS) {
    this.idleMs = idleMs;
    this.unlocked = false;
    this.lastActivity = 0;
  }
  unlock(now) { this.unlocked = true; this.lastActivity = Number(now) || Date.now(); }
  lock() { this.unlocked = false; }
  touch(now) { if (this.unlocked) this.lastActivity = Number(now) || Date.now(); }
  checkIdle(now) {
    if (this.unlocked && this.lastActivity > 0 && Number(now) - this.lastActivity >= this.idleMs) {
      this.unlocked = false;
      return true;
    }
    return false;
  }
  isUnlocked(now) { this.checkIdle(now); return this.unlocked; }
  onHidden() { if (this.unlocked) { this.unlocked = false; return true; } return false; }
}

/** Copies a username or password, then clears the clipboard after 30 seconds if it still holds that value. */
class VaultClipboard {
  constructor({ clipboard, timers = { setTimeout, clearTimeout }, clearMs = VaultRules.CLIPBOARD_SECONDS * 1000, onCleared = null } = {}) {
    this.clipboard = clipboard;
    this.timers = timers;
    this.clearMs = clearMs;
    this.onCleared = onCleared;
    this.pending = null;
    this.value = null;
  }
  _clearTimer() {
    if (this.pending != null) { try { this.timers.clearTimeout(this.pending); } catch (e) { /* ignore */ } this.pending = null; }
  }
  _clearIfSame() {
    if (this.value == null) return false;
    let cur = null;
    try { cur = this.clipboard.readText(); } catch (e) { cur = null; }
    if (cur === this.value) {
      try { this.clipboard.clear(); } catch (e) { /* ignore */ }
      this.value = null;
      return true;
    }
    this.value = null;
    return false;
  }
  copy(text, kind = 'password') {
    const value = String(text == null ? '' : text);
    this._clearTimer();
    this.clipboard.writeText(value);
    this.value = value;
    this.pending = this.timers.setTimeout(() => {
      this.pending = null;
      const cleared = this._clearIfSame();
      if (typeof this.onCleared === 'function') { try { this.onCleared(cleared); } catch (e) { /* ignore */ } }
    }, this.clearMs);
    if (this.pending && typeof this.pending.unref === 'function') this.pending.unref();
    return kind === 'username' ? VaultRules.COPIED_USERNAME : VaultRules.COPIED_PASSWORD;
  }
  clearNow() {
    this._clearTimer();
    const cleared = this._clearIfSame();
    return cleared ? VaultRules.CLIPBOARD_CLEARED : '';
  }
}

// ---------- Piece 67: PIN hashing (PBKDF2-HMAC-SHA256 + random salt, never the PIN) ----------
const PIN_ITERATIONS = 120000;
function pbkdf2(pin, saltBuf, iterations = PIN_ITERATIONS, len = 32) {
  return crypto.pbkdf2Sync(String(pin), saltBuf, iterations, len, 'sha256');
}
function validPin(pin) { return /^\d{6,}$/.test(String(pin == null ? '' : pin)); }

class VaultPin {
  constructor({ file, clock = () => Date.now(), iterations = PIN_ITERATIONS } = {}) {
    this.file = file;
    this.clock = clock;
    this.iterations = iterations;
  }
  _read() {
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')) || null; } catch (e) { return null; }
  }
  _write(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }
  isSet() {
    const d = this._read();
    return !!(d && typeof d.salt === 'string' && typeof d.hash === 'string');
  }
  lockUntil() { const d = this._read(); return d ? Number(d.lockUntil) || 0 : 0; }
  /** Stores only a random salt and the PBKDF2 hash. The PIN is never written. */
  set(pin) {
    if (!validPin(pin)) return { ok: false, error: VaultRules.PIN_MIN_LINE };
    if (this.isSet()) return { ok: false, error: 'A Vault PIN is already set.' };
    const salt = crypto.randomBytes(16);
    const hash = pbkdf2(pin, salt, this.iterations);
    this._write({ salt: salt.toString('hex'), hash: hash.toString('hex'), iterations: this.iterations, failed: 0, lockUntil: 0 });
    return { ok: true };
  }
  verify(pin, now = this.clock()) {
    const d = this._read();
    if (!d || !d.hash) return { ok: false, error: VaultRules.PIN_NO_PIN, notSet: true };
    const t = Number(now);
    if (Number(d.lockUntil) > t) {
      return { ok: false, locked: true, error: VaultRules.PIN_LOCKED, lockUntil: Number(d.lockUntil) };
    }
    const salt = Buffer.from(String(d.salt), 'hex');
    const expected = Buffer.from(String(d.hash), 'hex');
    const got = pbkdf2(pin, salt, Number(d.iterations) || this.iterations, expected.length);
    const good = got.length === expected.length && crypto.timingSafeEqual(got, expected);
    if (good) {
      if (Number(d.failed) || Number(d.lockUntil)) { d.failed = 0; d.lockUntil = 0; this._write(d); }
      return { ok: true };
    }
    d.failed = (Number(d.failed) || 0) + 1;
    if (d.failed >= 5) {
      d.failed = 0;
      d.lockUntil = t + 60000;
      this._write(d);
      return { ok: false, locked: true, error: VaultRules.PIN_LOCKED, lockUntil: d.lockUntil };
    }
    this._write(d);
    return { ok: false, error: VaultRules.PIN_WRONG, triesLeft: 5 - d.failed };
  }
}

// ---------- Piece 67: encrypted export / import (PBKDF2 + AES-256-GCM) ----------
const VaultPortable = {
  encrypt(payload, pin, iterations = PIN_ITERATIONS) {
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = pbkdf2(pin, salt, iterations, 32);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([c.update(JSON.stringify(payload), 'utf8'), c.final()]);
    const tag = c.getAuthTag();
    return JSON.stringify({
      rookVaultExport: 1, kdf: 'pbkdf2-sha256', iterations,
      salt: salt.toString('base64'), iv: iv.toString('base64'), tag: tag.toString('base64'),
      ciphertext: body.toString('base64'),
    }, null, 2);
  },
  decrypt(text, pin) {
    let o;
    try { o = JSON.parse(String(text || '')); } catch (e) { return { ok: false, error: VaultRules.EXPORT_BAD_FILE }; }
    if (!o || typeof o !== 'object' || o.rookVaultExport !== 1) {
      if (o && typeof o === 'object' && (Array.isArray(o.rows) || Array.isArray(o.entries) || Array.isArray(o.logins))) {
        return { ok: false, error: VaultRules.PLAIN_IMPORT_REFUSED };
      }
      return { ok: false, error: VaultRules.EXPORT_BAD_FILE };
    }
    try {
      const salt = Buffer.from(String(o.salt || ''), 'base64');
      const iv = Buffer.from(String(o.iv || ''), 'base64');
      const tag = Buffer.from(String(o.tag || ''), 'base64');
      const body = Buffer.from(String(o.ciphertext || ''), 'base64');
      const key = pbkdf2(pin, salt, Number(o.iterations) || PIN_ITERATIONS, 32);
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      const plain = Buffer.concat([d.update(body), d.final()]).toString('utf8');
      const payload = JSON.parse(plain);
      return { ok: true, payload };
    } catch (e) {
      return { ok: false, error: VaultRules.EXPORT_BAD_PIN };
    }
  },
};

class VaultStore {
  constructor({ file, cipher, clock = () => Date.now() } = {}) {
    this.file = file;
    this.cipher = cipher;
    this.clock = clock;
  }
  available() {
    try { return !!(this.cipher && this.cipher.available()); } catch (e) { return false; }
  }
  get metaFile() { return this.file + '.meta.json'; }
  _readRows() {
    try {
      const o = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(o && o.rows) ? o.rows : [];
    } catch (e) { return []; }
  }
  _writeRows(rows) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, rows }, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }
  _normalRow(row) {
    return {
      id: row.id,
      botId: Number(row.botId) || 1,
      kind: row.kind === 'key' ? 'key' : 'login',
      name: String(row.name || row.site || '').trim(),
      site: String(row.site || '').trim(),
      url: String(row.url || '').trim(),
      username: String(row.username || '').trim(),
      note: String(row.note || '').trim(),
      passwordEnc: row.passwordEnc,
      lastUsedAt: Number(row.lastUsedAt) || 0,
      createdAt: Number(row.createdAt) || 0,
      updatedAt: Number(row.updatedAt) || 0,
    };
  }
  _public(row0) {
    const row = this._normalRow(row0);
    return {
      id: row.id, botId: row.botId, kind: row.kind, name: row.name,
      site: row.site, url: row.url, username: row.username, note: row.note,
      hasSecret: !!row.passwordEnc, hasPassword: !!row.passwordEnc,
      lastUsedAt: row.lastUsedAt, createdAt: row.createdAt, updatedAt: row.updatedAt,
    };
  }
  logins(botId) {
    if (!this.available()) return [];
    const all = this._readRows().map((r) => this._public(r));
    if (botId == null) return all;
    return all.filter((r) => Number(r.botId) === Number(botId));
  }
  entriesForBot(botId) { return this.logins(botId); }
  login(id) { return this.logins().find((x) => Number(x.id) === Number(id)) || null; }
  add({ name = '', site = '', url = '', username = '', password = '', token = '', secret = '', note = '', kind = 'login', botId = 1, lastUsedAt = 0 } = {}) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    const cleanSite = String(site || '').trim();
    if (!cleanSite) return { ok: false, error: VaultRules.SITE_REQUIRED };
    const cleanName = String(name || cleanSite).trim();
    if (!cleanName) return { ok: false, error: VaultRules.NAME_REQUIRED };
    const k = kind === 'key' ? 'key' : 'login';
    const value = String(secret || password || token || '');
    if (!value.length) return { ok: false, error: k === 'key' ? VaultRules.TOKEN_REQUIRED : VaultRules.PASSWORD_REQUIRED };
    const rows = this._readRows().map((r) => this._normalRow(r));
    const id = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
    const now = this.clock();
    const row = {
      id, botId: Number(botId) || 1, kind: k, name: cleanName, site: cleanSite,
      url: String(url || '').trim(), username: String(username || '').trim(),
      passwordEnc: this.cipher.encrypt(value), note: String(note || '').trim(),
      lastUsedAt: Number(lastUsedAt) || 0, createdAt: now, updatedAt: now,
    };
    rows.push(row);
    this._writeRows(rows);
    return { ok: true, login: this._public(row), message: `Saved ${k} for ${cleanName}.` };
  }
  update(id, { name, site, url = '', username = '', password = '', token = '', secret = '', note = '', kind, botId, lastUsedAt } = {}) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    const rows = this._readRows().map((r) => this._normalRow(r));
    const row = rows.find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: VaultRules.NO_ENTRY };
    const cleanSite = String(site == null ? row.site : site).trim();
    if (!cleanSite) return { ok: false, error: VaultRules.SITE_REQUIRED };
    const cleanName = String(name == null ? row.name || cleanSite : name).trim() || cleanSite;
    row.name = cleanName;
    row.site = cleanSite;
    row.url = String(url || '').trim();
    row.username = String(username || '').trim();
    row.note = String(note || '').trim();
    if (kind === 'key' || kind === 'login') row.kind = kind;
    if (botId != null) row.botId = Number(botId) || 1;
    if (lastUsedAt != null) row.lastUsedAt = Number(lastUsedAt) || 0;
    const value = String(secret || password || token || '');
    // A blank password/token keeps the old ciphertext, like the phone.
    if (value.length) row.passwordEnc = this.cipher.encrypt(value);
    row.updatedAt = this.clock();
    this._writeRows(rows);
    return { ok: true, login: this._public(row), message: `Saved ${row.kind} for ${cleanName}.` };
  }
  delete(id) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    const rows = this._readRows();
    const next = rows.filter((r) => Number(r.id) !== Number(id));
    if (next.length === rows.length) return { ok: false, error: VaultRules.NO_ENTRY };
    this._writeRows(next);
    return { ok: true, message: 'Deleted saved entry.' };
  }
  touchLastUsed(id, at = this.clock()) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    const rows = this._readRows().map((r) => this._normalRow(r));
    const row = rows.find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: VaultRules.NO_ENTRY };
    row.lastUsedAt = Number(at) || Date.now();
    this._writeRows(rows);
    return { ok: true };
  }
  /** Decrypts only inside the main process for a copy or an approved page fill. Returns null when it cannot decrypt. */
  password(id) {
    if (!this.available()) return null;
    const row = this._readRows().find((r) => Number(r.id) === Number(id));
    if (!row || !row.passwordEnc) return null;
    try {
      const plain = this.cipher.decrypt(row.passwordEnc);
      return plain == null || plain === '' ? null : String(plain);
    } catch (e) { return null; }
  }
  secret(id) { return this.password(id); }
  search(query, botId) { return searchLogins(this.logins(botId), query); }
  /** Finds one entry for the bot by exact id, or by site/name/url/username query. */
  findForUse({ botId = 1, query = '', pageUrl = '', id = null } = {}) {
    const rows = this.logins(botId);
    if (id != null) return rows.find((r) => Number(r.id) === Number(id)) || null;
    const q = String(query || '').trim();
    if (q) {
      const exact = rows.find((r) => [r.name, r.site, r.url, siteFromUrl(r.url)].some((v) => String(v || '').toLowerCase() === q.toLowerCase()));
      if (exact) return exact;
      const byQuery = rows.filter((r) => entryMatchesQuery(r, q));
      if (byQuery.length) return byQuery[0];
    }
    const page = String(pageUrl || '').trim();
    if (page) return rows.find((r) => matchesPage(r.url, page)) || null;
    return null;
  }
  // ---------- Piece 67: 1Password credential (encrypted, never the item's secret) ----------
  _readMeta() {
    try { return JSON.parse(fs.readFileSync(this.metaFile, 'utf8')) || {}; } catch (e) { return {}; }
  }
  _writeMeta(o) {
    fs.mkdirSync(path.dirname(this.metaFile), { recursive: true });
    const tmp = this.metaFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(o || {}, null, 2), 'utf8');
    fs.renameSync(tmp, this.metaFile);
  }
  setOnePassword(value) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    const clean = String(value || '').trim();
    if (!clean) return { ok: false, error: VaultRules.ONEPASSWORD_TOKEN_REQUIRED };
    const meta = this._readMeta();
    meta.onePasswordEnc = this.cipher.encrypt(clean);
    meta.onePasswordAt = this.clock();
    this._writeMeta(meta);
    return { ok: true, message: VaultRules.ONEPASSWORD_SET };
  }
  hasOnePassword() {
    if (!this.available()) return false;
    const m = this._readMeta();
    return !!(m && typeof m.onePasswordEnc === 'string' && m.onePasswordEnc);
  }
  onePasswordCredential() {
    if (!this.hasOnePassword()) return null;
    try { return this.cipher.decrypt(this._readMeta().onePasswordEnc) || null; } catch (e) { return null; }
  }
  clearOnePassword() {
    const m = this._readMeta();
    delete m.onePasswordEnc; delete m.onePasswordAt;
    this._writeMeta(m);
    return { ok: true, message: VaultRules.ONEPASSWORD_NO_CRED };
  }
  /** Reads one item through 1Password's own API at use time. Never stores the item's secret. */
  async readOnePassword({ reference, fetchImpl = fetch, apiBase = 'https://api.1password.com' } = {}) {
    const cred = this.onePasswordCredential();
    if (!cred) return { ok: false, error: VaultRules.ONEPASSWORD_NOT_AVAILABLE };
    const ref = String(reference || cred || '').trim();
    const m = /^op:\/\/([^/]+)\/([^/]+)\/([^/]+)\/?$/.exec(ref);
    if (!m) return { ok: false, error: VaultRules.ONEPASSWORD_BAD_REF };
    const token = String(cred).startsWith('op://') ? '' : String(cred);
    if (!token) return { ok: false, error: VaultRules.ONEPASSWORD_TOKEN_REQUIRED };
    try {
      const url = `${String(apiBase).replace(/\/+$/, '')}/v1/vaults/${encodeURIComponent(m[1])}/items/${encodeURIComponent(m[2])}`;
      const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      if (!res || !res.ok) return { ok: false, error: VaultRules.ONEPASSWORD_API_FAILED };
      const item = await res.json();
      const fields = Array.isArray(item && item.fields) ? item.fields : [];
      const f = fields.find((x) => String(x && (x.id || x.label || '')).toLowerCase() === String(m[3]).toLowerCase())
        || fields.find((x) => x && typeof x.value === 'string');
      if (!f || typeof f.value !== 'string') return { ok: false, error: VaultRules.ONEPASSWORD_API_FAILED };
      return { ok: true, value: f.value };
    } catch (e) {
      return { ok: false, error: VaultRules.ONEPASSWORD_API_FAILED };
    }
  }
  // ---------- Piece 67: encrypted export / import ----------
  exportEncrypted({ pin, filePath } = {}) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    if (!validPin(pin)) return { ok: false, error: VaultRules.PIN_MIN_LINE };
    const rows = this._readRows().map((r) => this._normalRow(r));
    const entries = [];
    for (const r of rows) {
      const secret = this.password(r.id);
      if (secret == null) return { ok: false, error: VaultRules.DECRYPT_FAILED };
      entries.push({
        botId: r.botId, kind: r.kind, name: r.name, site: r.site, url: r.url,
        username: r.username, secret, note: r.note, lastUsedAt: r.lastUsedAt,
        createdAt: r.createdAt, updatedAt: r.updatedAt,
      });
    }
    const text = VaultPortable.encrypt({ version: 1, entries }, pin);
    const target = filePath || path.join(path.dirname(this.file), VaultRules.EXPORT_FILE_NAME);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text, 'utf8');
    return { ok: true, filePath: target, message: VaultRules.exportOkLine(target) };
  }
  exportPlainJson(filePath) {
    // Refuse plainly, never write a plaintext secret file.
    return { ok: false, refused: true, error: VaultRules.PLAIN_EXPORT_REFUSED, filePath: null };
  }
  importEncrypted({ pin, filePath, text } = {}) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    if (!validPin(pin)) return { ok: false, error: VaultRules.PIN_MIN_LINE };
    let raw = text;
    if (raw == null) {
      try { raw = fs.readFileSync(filePath || path.join(path.dirname(this.file), VaultRules.EXPORT_FILE_NAME), 'utf8'); } catch (e) {
        return { ok: false, error: VaultRules.EXPORT_BAD_FILE };
      }
    }
    const d = VaultPortable.decrypt(raw, pin);
    if (!d.ok) return d;
    const entries = d.payload && Array.isArray(d.payload.entries) ? d.payload.entries : [];
    let count = 0;
    for (const e of entries) {
      if (!e || typeof e !== 'object') continue;
      const r = this.add({
        botId: e.botId, kind: e.kind, name: e.name, site: e.site, url: e.url,
        username: e.username, secret: String(e.secret || ''), note: e.note,
        lastUsedAt: e.lastUsedAt,
      });
      if (r.ok) count++;
    }
    return { ok: true, imported: count, message: VaultRules.importOkLine(count) };
  }
}

/** Selector for one approved page fill. Keeps the secret out of every log and result line. */
function vaultApprovalRequest(entry, pageUrl = '') {
  return {
    tool: VaultRules.VAULT_TOOL,
    action: VaultRules.APPROVAL_ACTION,
    target: entry ? `${entry.site}${entry.username ? ' as ' + entry.username : ''}` : String(pageUrl || ''),
    asked: VaultRules.APPROVAL_LABEL,
    detail: entry ? VaultRules.approvalDetail(entry) : '',
    label: VaultRules.APPROVAL_LABEL,
    argsJson: '',
  };
}

module.exports = {
  VaultRules, VaultLockMachine, VaultClipboard, VaultPin, VaultPortable, VaultStore,
  host, siteFromUrl, searchLogins, matchesPage, validPin, pbkdf2, vaultApprovalRequest,
};
