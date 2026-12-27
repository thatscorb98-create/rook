'use strict';
// Piece 42: desktop Vault. Same feature as the phone, using Electron safeStorage per password.
// Plain passwords never reach vault.json, logs, chat or the renderer list.

const fs = require('node:fs');
const path = require('node:path');

const VaultRules = {
  ABL_OFF: 'Vault: off',
  ABL_OFF_BODY: 'Abliterated mode: saved logins are off here. Nothing is read, written or filled.',
  LOCKED_TITLE: 'Vault is locked',
  LOCKED_BODY: 'Unlock to see saved logins.',
  UNLOCK_LABEL: 'Unlock',
  LOCK_LABEL: 'Lock',
  UNAVAILABLE_LINE: 'Vault encryption is unavailable on this machine. Nothing was stored.',
  UNAVAILABLE_BODY: 'Vault encryption is unavailable on this machine. Saved logins cannot be opened here.',
  DECRYPT_FAILED: 'Could not decrypt that saved login. Edit it and enter the password again.',
  NO_ENTRY: 'That saved login was not found.',
  SITE_REQUIRED: 'A saved login needs a site name.',
  PASSWORD_REQUIRED: 'A saved login needs a password.',
  COPIED_PASSWORD: 'Password copied. It clears from the clipboard in 30 seconds.',
  COPIED_USERNAME: 'Username copied. It clears from the clipboard in 30 seconds.',
  CLIPBOARD_CLEARED: 'Clipboard cleared.',
  IDLE_MS: 120000,
  CLIPBOARD_SECONDS: 30,
  CLIPBOARD_LABEL_PASSWORD: 'Rook vault password',
  CLIPBOARD_LABEL_USERNAME: 'Rook vault username',
};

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

function searchLogins(logins, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return logins;
  return logins.filter((x) => [x.site, x.url, x.username, x.note].some((v) => String(v || '').toLowerCase().includes(q)));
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

class VaultStore {
  constructor({ file, cipher, clock = () => Date.now() } = {}) {
    this.file = file;
    this.cipher = cipher;
    this.clock = clock;
  }
  available() {
    try { return !!(this.cipher && this.cipher.available()); } catch (e) { return false; }
  }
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
  _public(row) {
    return {
      id: row.id, site: row.site, url: row.url, username: row.username, note: row.note,
      hasPassword: !!row.passwordEnc, createdAt: row.createdAt, updatedAt: row.updatedAt,
    };
  }
  logins() {
    if (!this.available()) return [];
    return this._readRows().map((r) => this._public(r));
  }
  add({ site, url = '', username = '', password = '', note = '' } = {}) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    const cleanSite = String(site || '').trim();
    if (!cleanSite) return { ok: false, error: VaultRules.SITE_REQUIRED };
    if (!String(password || '').length) return { ok: false, error: VaultRules.PASSWORD_REQUIRED };
    const rows = this._readRows();
    const id = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
    const now = this.clock();
    const row = {
      id, site: cleanSite, url: String(url || '').trim(), username: String(username || '').trim(),
      passwordEnc: this.cipher.encrypt(String(password)), note: String(note || '').trim(),
      createdAt: now, updatedAt: now,
    };
    rows.push(row);
    this._writeRows(rows);
    return { ok: true, login: this._public(row) };
  }
  update(id, { site, url = '', username = '', password = '', note = '' } = {}) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    const rows = this._readRows();
    const row = rows.find((r) => Number(r.id) === Number(id));
    if (!row) return { ok: false, error: VaultRules.NO_ENTRY };
    const cleanSite = String(site || '').trim();
    if (!cleanSite) return { ok: false, error: VaultRules.SITE_REQUIRED };
    row.site = cleanSite;
    row.url = String(url || '').trim();
    row.username = String(username || '').trim();
    row.note = String(note || '').trim();
    // A blank password keeps the old ciphertext, like the phone.
    if (String(password || '').length) row.passwordEnc = this.cipher.encrypt(String(password));
    row.updatedAt = this.clock();
    this._writeRows(rows);
    return { ok: true, login: this._public(row) };
  }
  delete(id) {
    if (!this.available()) return { ok: false, error: VaultRules.UNAVAILABLE_LINE };
    const rows = this._readRows();
    const next = rows.filter((r) => Number(r.id) !== Number(id));
    if (next.length === rows.length) return { ok: false, error: VaultRules.NO_ENTRY };
    this._writeRows(next);
    return { ok: true };
  }
  /** Decrypts only inside the main process for a copy. Returns null when it cannot decrypt. */
  password(id) {
    if (!this.available()) return null;
    const row = this._readRows().find((r) => Number(r.id) === Number(id));
    if (!row || !row.passwordEnc) return null;
    try {
      const plain = this.cipher.decrypt(row.passwordEnc);
      return plain == null || plain === '' ? null : String(plain);
    } catch (e) { return null; }
  }
  search(query) { return searchLogins(this.logins(), query); }
}

module.exports = { VaultRules, VaultLockMachine, VaultClipboard, VaultStore, host, siteFromUrl, searchLogins };
