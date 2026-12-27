'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const Vault = require('../src/lib/vault');
const { VaultRules, VaultLockMachine, VaultClipboard, VaultStore, host, siteFromUrl, searchLogins } = Vault;

function fakeCipher({ available = true } = {}) {
  const map = new Map();
  let n = 0;
  return {
    map,
    available: () => available,
    encrypt: (plain) => { const key = 'enc:' + (++n); map.set(key, 'magic:' + Buffer.from(String(plain)).toString('base64')); return key; },
    decrypt: (enc) => { const v = map.get(enc); if (!v) throw new Error('bad ciphertext'); return Buffer.from(v.slice(6), 'base64').toString('utf8'); },
  };
}

test('vault host and url helpers', () => {
  assert.equal(host('https://www.Example.com:8443/login'), 'www.example.com');
  assert.equal(host('example.com/path'), 'example.com');
  assert.equal(host(''), '');
  assert.equal(siteFromUrl('https://www.example.com/x'), 'example.com');
});

test('vault store encrypts passwords, keeps them out of the list and search works', () => {
  const t = tmpDirs();
  try {
    let now = 1000;
    const cipher = fakeCipher();
    const file = path.join(t.userData, 'vault.json');
    const store = new VaultStore({ file, cipher, clock: () => now++ });
    const a = store.add({ site: 'Example Mail', url: 'https://mail.example.com', username: 'me@example.com', password: 'S3cret!', note: 'personal' });
    assert.equal(a.ok, true);
    assert.equal(a.login.hasPassword, true);
    assert.equal('password' in a.login, false);
    const b = store.add({ site: 'Bank', url: 'https://bank.example.com', username: 'corbin', password: 'other pw' });
    assert.equal(b.ok, true);
    assert.equal(store.add({ site: '', password: 'x' }).error, VaultRules.SITE_REQUIRED);
    assert.equal(store.add({ site: 'No pass', password: '' }).error, VaultRules.PASSWORD_REQUIRED);
    const disk = fs.readFileSync(file, 'utf8');
    assert.equal(disk.includes('S3cret!'), false);
    assert.equal(disk.includes('other pw'), false);
    assert.ok(disk.includes('enc:'));
    assert.equal(store.logins().length, 2);
    assert.equal(JSON.stringify(store.logins()).includes('S3cret!'), false);
    assert.equal(store.password(a.login.id), 'S3cret!');
    assert.equal(store.search('bank').length, 1);
    assert.equal(store.search('example.com').length, 2);
    assert.equal(store.search('personal')[0].site, 'Example Mail');
  } finally { t.cleanup(); }
});

test('vault edit keeps old password when blank and can replace it; delete works', () => {
  const t = tmpDirs();
  try {
    let now = 100;
    const cipher = fakeCipher();
    const store = new VaultStore({ file: path.join(t.userData, 'vault.json'), cipher, clock: () => now++ });
    const a = store.add({ site: 'Mail', username: 'old', password: 'first-pass' });
    const id = a.login.id;
    const up = store.update(id, { site: 'Mail 2', username: 'new', password: '' });
    assert.equal(up.ok, true);
    assert.equal(up.login.site, 'Mail 2');
    assert.equal(store.password(id), 'first-pass');
    const up2 = store.update(id, { site: 'Mail 2', username: 'new', password: 'second-pass' });
    assert.equal(up2.ok, true);
    assert.equal(store.password(id), 'second-pass');
    assert.equal(store.update(999, { site: 'X' }).error, VaultRules.NO_ENTRY);
    assert.equal(store.delete(id).ok, true);
    assert.equal(store.logins().length, 0);
    assert.equal(store.delete(id).error, VaultRules.NO_ENTRY);
  } finally { t.cleanup(); }
});

test('vault unavailable stores nothing and cannot decrypt', () => {
  const t = tmpDirs();
  try {
    const cipher = fakeCipher({ available: false });
    const file = path.join(t.userData, 'vault.json');
    const store = new VaultStore({ file, cipher });
    const r = store.add({ site: 'Mail', password: 'secret' });
    assert.equal(r.ok, false);
    assert.equal(r.error, VaultRules.UNAVAILABLE_LINE);
    assert.equal(fs.existsSync(file), false);
    assert.deepEqual(store.logins(), []);
    assert.equal(store.password(1), null);
  } finally { t.cleanup(); }
});

test('vault lock machine locks after 2 minutes idle and on hide', () => {
  const m = new VaultLockMachine();
  assert.equal(m.isUnlocked(0), false);
  m.unlock(1000);
  assert.equal(m.isUnlocked(1000 + 119999), true);
  m.touch(1000 + 60000);
  assert.equal(m.isUnlocked(1000 + 179000), true);
  assert.equal(m.isUnlocked(1000 + 180000), false);
  m.unlock(5000);
  assert.equal(m.onHidden(), true);
  assert.equal(m.isUnlocked(5000), false);
  assert.equal(m.onHidden(), false);
});

test('vault clipboard clears after 30 seconds only if it still holds the copied value', () => {
  let scheduled = null;
  let cleared = 0;
  let clip = '';
  const clipboard = { writeText: (v) => { clip = v; }, readText: () => clip, clear: () => { clip = ''; } };
  const timers = {
    setTimeout: (fn, ms) => { scheduled = { fn, ms }; return 7; },
    clearTimeout: () => { scheduled = null; },
  };
  const c = new VaultClipboard({ clipboard, timers, onCleared: (did) => { if (did) cleared++; } });
  const msg = c.copy('p@ss', 'password');
  assert.equal(msg, VaultRules.COPIED_PASSWORD);
  assert.equal(clip, 'p@ss');
  assert.equal(scheduled.ms, 30000);
  scheduled.fn();
  assert.equal(clip, '');
  assert.equal(cleared, 1);
  c.copy('user1', 'username');
  clip = 'another app value';
  scheduled.fn();
  assert.equal(clip, 'another app value');
  assert.equal(cleared, 1);
  c.copy('abc', 'password');
  assert.equal(c.clearNow(), VaultRules.CLIPBOARD_CLEARED);
  assert.equal(clip, '');
  assert.equal(scheduled, null);
});

test('desktop wiring exposes Vault and never sends a password to the window', () => {
  const root = path.join(__dirname, '..');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  for (const name of ['vaultGet', 'vaultUnlock', 'vaultLock', 'vaultTouch', 'vaultAdd', 'vaultUpdate', 'vaultDelete', 'vaultCopy']) {
    assert.ok(preload.includes(name + ':'), 'preload missing ' + name);
    assert.ok(main.includes("ipcMain.handle('rook:" + name), 'main missing ' + name);
  }
  assert.ok(require('../src/lib/nav').areaRows('computer').some((r) => r.target === 'vault'));
  assert.ok(app.includes('async function renderVault()'));
  assert.ok(main.includes("win.on('hide'"));
  assert.ok(main.includes('safeStorage.isEncryptionAvailable'));
  assert.ok(main.includes('vaultSession.lock()'));
  assert.equal(/console\.(log|error|warn)\([^)]*password/i.test(main), false);
});
