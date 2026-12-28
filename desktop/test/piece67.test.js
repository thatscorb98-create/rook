'use strict';
// Piece 67: per-bot Vault, salted PIN hash and lockout, masked list, encrypted export/import,
// 1Password handoff and vault_use with approval, permission gate and no secret leaks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const Vault = require('../src/lib/vault');
const Tools = require('../src/lib/tools');
const Permissions = require('../src/lib/bot-permissions');
const ApprovalInbox = require('../src/lib/approval-inbox');
const { VaultRules, VaultPin, VaultStore, VaultPortable, vaultApprovalRequest } = Vault;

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

test('piece 67 vault entries are per bot, support login and key, stay masked and track last used', () => {
  const t = tmpDirs();
  try {
    let now = 1000;
    const cipher = fakeCipher();
    const file = path.join(t.userData, 'vault.json');
    const store = new VaultStore({ file, cipher, clock: () => now++ });
    const a = store.add({ botId: 1, kind: 'login', name: 'Namecheap login', site: 'Namecheap', url: 'https://www.namecheap.com/login', username: 'corbin@example.com', password: 'S3cret!-login', note: 'domains' });
    assert.equal(a.ok, true);
    assert.equal(a.login.name, 'Namecheap login');
    assert.equal(a.login.kind, 'login');
    assert.equal(a.login.botId, 1);
    assert.equal(a.login.hasSecret, true);
    assert.equal('password' in a.login, false);
    assert.equal('secret' in a.login, false);
    const b = store.add({ botId: 2, kind: 'key', name: 'API key', site: 'Example API', username: 'acct', token: 'OP-TOKEN-XYZ-987' });
    assert.equal(b.ok, true);
    assert.equal(b.login.kind, 'key');
    assert.equal(b.login.botId, 2);
    assert.equal(store.add({ site: 'No secret', name: 'n', kind: 'key', token: '' }).error, VaultRules.TOKEN_REQUIRED);
    assert.equal(store.add({ site: 'No secret', name: 'n', kind: 'login', password: '' }).error, VaultRules.PASSWORD_REQUIRED);
    assert.equal(store.logins(1).length, 1);
    assert.equal(store.logins(2).length, 1);
    assert.equal(JSON.stringify(store.logins(1)).includes('S3cret!'), false);
    assert.equal(JSON.stringify(store.logins()).includes('OP-TOKEN'), false);
    const disk = fs.readFileSync(file, 'utf8');
    assert.equal(disk.includes('S3cret!'), false);
    assert.equal(disk.includes('OP-TOKEN'), false);
    assert.equal(store.secret(a.login.id), 'S3cret!-login');
    assert.equal(store.touchLastUsed(a.login.id, 5555).ok, true);
    assert.equal(store.logins(1)[0].lastUsedAt, 5555);
    assert.equal(store.findForUse({ botId: 1, query: 'namecheap' }).id, a.login.id);
    assert.equal(store.findForUse({ botId: 2, query: 'namecheap' }), null);
    assert.equal(store.findForUse({ botId: 2, query: '', pageUrl: 'https://example.com' }), null);
  } finally { t.cleanup(); }
});

test('piece 67 PIN requires 6+ digits, stores only a salted hash, locks one minute after 5 wrong tries', () => {
  const t = tmpDirs();
  try {
    const file = path.join(t.userData, 'vault-pin.json');
    const pin = new VaultPin({ file, clock: () => 1_000_000 });
    assert.equal(pin.isSet(), false);
    assert.equal(pin.set('12345').error, VaultRules.PIN_MIN_LINE);
    assert.equal(pin.set('12ab56').error, VaultRules.PIN_MIN_LINE);
    assert.equal(pin.set('246810').ok, true);
    const disk = fs.readFileSync(file, 'utf8');
    assert.equal(disk.includes('246810'), false);
    assert.ok(disk.includes('"salt"'));
    assert.ok(disk.includes('"hash"'));
    assert.equal(pin.verify('111111').ok, false);
    assert.equal(pin.verify('111111').ok, false);
    assert.equal(pin.verify('111111').ok, false);
    assert.equal(pin.verify('111111').ok, false);
    const fifth = pin.verify('111111');
    assert.equal(fifth.ok, false);
    assert.equal(fifth.locked, true);
    assert.equal(fifth.error, VaultRules.PIN_LOCKED);
    assert.equal(pin.verify('246810').locked, true);
    assert.equal(pin.verify('246810', 1_000_000 + 59999).locked, true);
    assert.equal(pin.verify('246810', 1_000_000 + 60000).ok, true);
  } finally { t.cleanup(); }
});

test('piece 67 encrypted export and import with PIN; plain JSON export and import are refused', () => {
  const t = tmpDirs();
  try {
    let now = 10;
    const cipher = fakeCipher();
    const store = new VaultStore({ file: path.join(t.userData, 'vault.json'), cipher, clock: () => now++ });
    store.add({ botId: 1, kind: 'login', name: 'Namecheap login', site: 'Namecheap', username: 'corbin@example.com', password: 'ExportSecret!42' });
    store.add({ botId: 2, kind: 'key', name: 'API key', site: 'Example API', token: 'TokenSecret!43' });
    const out = path.join(t.userData, 'vault-export.rookvault');
    const plainPath = path.join(t.userData, 'plain.json');
    const refused = store.exportPlainJson(plainPath);
    assert.equal(refused.ok, false);
    assert.equal(refused.error, VaultRules.PLAIN_EXPORT_REFUSED);
    assert.equal(fs.existsSync(plainPath), false);
    const ex = store.exportEncrypted({ pin: '135790', filePath: out });
    assert.equal(ex.ok, true);
    const text = fs.readFileSync(out, 'utf8');
    assert.equal(text.includes('ExportSecret'), false);
    assert.equal(text.includes('TokenSecret'), false);
    assert.equal(JSON.parse(text).rookVaultExport, 1);
    // wrong PIN
    const store2 = new VaultStore({ file: path.join(t.userData, 'vault2.json'), cipher, clock: () => now++ });
    const bad = store2.importEncrypted({ pin: '000000', filePath: out });
    assert.equal(bad.ok, false);
    assert.equal(bad.error, VaultRules.EXPORT_BAD_PIN);
    const good = store2.importEncrypted({ pin: '135790', filePath: out });
    assert.equal(good.ok, true);
    assert.equal(good.imported, 2);
    assert.equal(store2.logins(1)[0].username, 'corbin@example.com');
    assert.equal(store2.secret(store2.logins(1)[0].id), 'ExportSecret!42');
    assert.equal(store2.logins(2)[0].kind, 'key');
    // plain JSON import refused
    const plainFile = path.join(t.userData, 'plain-in.json');
    fs.writeFileSync(plainFile, JSON.stringify({ entries: [{ site: 'x', secret: 'leak' }] }));
    const plainImport = store2.importEncrypted({ pin: '135790', filePath: plainFile });
    assert.equal(plainImport.ok, false);
    assert.equal(plainImport.error, VaultRules.PLAIN_IMPORT_REFUSED);
    // portable round trip is encrypted
    const enc = VaultPortable.encrypt({ entries: [{ secret: 'abc' }] }, '135790');
    assert.equal(enc.includes('abc'), false);
    assert.equal(VaultPortable.decrypt(enc, '135790').payload.entries[0].secret, 'abc');
    assert.equal(VaultPortable.decrypt(enc, '999999').ok, false);
  } finally { t.cleanup(); }
});

test('piece 67 1Password handoff is honest: no credential does nothing, credential is encrypted and one item is read at use time', async () => {
  const t = tmpDirs();
  try {
    const cipher = fakeCipher();
    const file = path.join(t.userData, 'vault.json');
    const store = new VaultStore({ file, cipher });
    assert.equal(store.hasOnePassword(), false);
    const none = await store.readOnePassword({ reference: 'op://Personal/Mail/password', fetchImpl: () => { throw new Error('must not call'); } });
    assert.equal(none.ok, false);
    assert.equal(none.error, VaultRules.ONEPASSWORD_NOT_AVAILABLE);
    const saved = store.setOnePassword('ops_service_account_token_123456');
    assert.equal(saved.ok, true);
    assert.equal(store.hasOnePassword(), true);
    for (const f of [file, store.metaFile]) {
      if (fs.existsSync(f)) assert.equal(fs.readFileSync(f, 'utf8').includes('service_account_token'), false);
    }
    let seen = null;
    const r = await store.readOnePassword({
      reference: 'op://Personal/Mail/password',
      fetchImpl: async (url, opts) => {
        seen = { url, auth: opts.headers.Authorization };
        return { ok: true, async json() { return { fields: [{ id: 'username', value: 'u' }, { id: 'password', value: 'ItemSecret!99' }] }; } };
      },
    });
    assert.equal(r.ok, true);
    assert.equal(r.value, 'ItemSecret!99');
    assert.equal(seen.url, 'https://api.1password.com/v1/vaults/Personal/items/Mail');
    assert.equal(seen.auth, 'Bearer ops_service_account_token_123456');
    // The item's secret is never stored in the vault or meta files.
    for (const f of [file, store.metaFile]) {
      if (fs.existsSync(f)) assert.equal(fs.readFileSync(f, 'utf8').includes('ItemSecret'), false);
    }
    const badRef = await store.readOnePassword({ reference: 'not-a-reference', fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
    assert.equal(badRef.ok, false);
    assert.equal(badRef.error, VaultRules.ONEPASSWORD_BAD_REF);
    store.clearOnePassword();
    assert.equal(store.hasOnePassword(), false);
  } finally { t.cleanup(); }
});

test('piece 67 vault_use shows a vault-use approval line before a secret is used, fills and presses sign in, and leaks nothing', async () => {
  const t = tmpDirs();
  try {
    const cipher = fakeCipher();
    const store = new VaultStore({ file: path.join(t.userData, 'vault.json'), cipher });
    const added = store.add({ botId: 1, kind: 'login', name: 'Namecheap login', site: 'Namecheap', url: 'https://www.namecheap.com/login', username: 'corbin@example.com', password: 'RunSecret!77' });
    const secret = store.secret(added.login.id);
    let approvedReq = null;
    let used = 0;
    const webCalls = [];
    const fakeWeb = {
      async snapshot() { return { url: 'https://www.namecheap.com/login', title: 'Namecheap sign in', text: 'Sign in', fields: [], buttons: ['Sign in'], links: [], hasPassword: true, hasCaptcha: false }; },
      async waitForSignIn() { return true; },
      async setBrowserNote() {},
    };
    const vault = {
      search: () => ({ entries: store.logins(1), ok: true }),
      async findForUse({ query, pageUrl, botId }) { return { ok: true, entry: store.findForUse({ query, pageUrl, botId }) }; },
      async use({ id }) {
        used++;
        const row = store.logins(1).find((x) => x.id === id);
        const s = store.secret(id);
        assert.equal(s, secret);
        store.touchLastUsed(id, 4242);
        return { ok: true, line: VaultRules.signedInLine(row.site, row.username), step: VaultRules.lockedLine(row.site, row.username) };
      },
    };
    const bot = { id: 1, name: 'Rook', denyApps: '', denyVault: '', denyTools: '' };
    const runner = new Tools.ToolRunner({
      memory: { permissionBot: () => bot, botId: 1, isIncognito: () => false },
      vault,
      web: fakeWeb,
      approve: async (req) => { approvedReq = req; return true; },
    });
    const r = await runner.run({ name: 'vault_use', args: { query: 'Namecheap' } });
    assert.equal(r.ok, true);
    assert.equal(used, 1);
    assert.equal(approvedReq.asked, VaultRules.APPROVAL_LABEL);
    assert.equal(approvedReq.action, 'vault_use');
    assert.equal(approvedReq.asked, 'Vault use: saved login on a page');
    assert.ok(approvedReq.detail.includes('Namecheap'));
    assert.ok(approvedReq.detail.includes('corbin@example.com'));
    assert.equal(approvedReq.detail.includes(secret), false);
    assert.equal(r.text, 'Signed in to Namecheap as corbin@example.com.');
    assert.equal(r.narration, 'signing in to Namecheap as corbin@example.com');
    assert.equal(JSON.stringify(r.actionLog).includes(secret), false);
    assert.equal(JSON.stringify(r).includes(secret), false);
    assert.ok(r.actionLog.some((x) => x.line === 'signing in to Namecheap as corbin@example.com'));
    assert.ok(r.actionLog.some((x) => x.line.includes('Vault use')));
    assert.equal(store.logins(1)[0].lastUsedAt, 4242);

    // Deny means no secret is used on the page.
    let used2 = 0;
    const runnerDeny = new Tools.ToolRunner({
      memory: { permissionBot: () => bot, botId: 1, isIncognito: () => false },
      vault: { ...vault, use: async () => { used2++; return { ok: true }; } },
      web: fakeWeb,
      approve: async () => false,
    });
    const denied = await runnerDeny.run({ name: 'vault_use', args: { query: 'Namecheap' } });
    assert.equal(denied.ok, false);
    assert.equal(used2, 0);
    assert.match(denied.text, /You said no/);

    // Missing entry says so plainly and offers the sign-in handoff.
    const noEntryRunner = new Tools.ToolRunner({
      memory: { permissionBot: () => bot, botId: 1, isIncognito: () => false },
      vault: { findForUse: async () => ({ ok: true, entry: null }) },
      web: fakeWeb,
      approve: async () => true,
    });
    const missing = await noEntryRunner.run({ name: 'vault_use', args: { query: 'Unknown Site' } });
    assert.equal(missing.ok, false);
    assert.match(missing.text, /don't have a saved login for Unknown Site/);
    assert.match(missing.text, /sign in yourself on the browser card/);

    // Piece 46 permission gate: a switched-off Vault item blocks use before approval.
    const restricted = { id: 1, name: 'Rook', denyApps: '', denyVault: String(added.login.id), denyTools: '' };
    let approvedBlocked = 0;
    const blockedRunner = new Tools.ToolRunner({
      memory: { permissionBot: () => restricted, botId: 1, isIncognito: () => false },
      vault,
      web: fakeWeb,
      approve: async () => { approvedBlocked++; return true; },
    });
    const blocked = await blockedRunner.run({ name: 'vault_use', args: { query: 'Namecheap' } });
    assert.equal(blocked.ok, false);
    assert.match(blocked.text, /Vault item "Namecheap" is off for this bot/);
    assert.equal(approvedBlocked, 0);
    assert.ok(Permissions.TOOL_NAMES.includes('vault_use'));
    assert.equal(Permissions.appForTool('vault_use'), null);
  } finally { t.cleanup(); }
});

test('piece 67 approval inbox shows the vault-use line and the desktop wiring exposes the new Vault calls', () => {
  const t = tmpDirs();
  try {
    const ApprovalInboxFile = require('../src/lib/memory');
    const file = new ApprovalInboxFile.MemoryFile(t.userData);
    const store = new ApprovalInbox.ApprovalInboxStore({ memoryFile: file });
    const inbox = new ApprovalInbox.ApprovalInboxService({ store, incognito: () => false });
    const req = { action: 'vault_use', tool: 'vault_use', asked: VaultRules.APPROVAL_LABEL, title: 'Use saved login for Namecheap as corbin@example.com', detail: 'Site: Namecheap\nSecret: saved password or token (never shown)' };
    const rec = inbox.ask(req, { botId: 1, botName: 'Rook', chat: 'Chat' });
    const rec2 = store.waiting(Date.now())[0];
    assert.equal(rec2.what, 'Vault use: saved login on a page');
    assert.match(rec2.target, /Namecheap as corbin@example.com/);
    const st = inbox.state();
    assert.equal(st.waiting[0].what, 'Vault use: saved login on a page');
    assert.equal(st.waiting[0].risk, 'low');
    inbox.deny(rec2.id);
    assert.ok(rec); // promise exists; deny settles it
  } finally { t.cleanup(); }
  const root = path.join(__dirname, '..');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  for (const name of ['vaultSetPin', 'vaultUnlock', 'vaultExport', 'vaultImport', 'vaultOnePasswordSet', 'vaultOnePasswordClear']) {
    assert.ok(preload.includes(name + ':'), 'preload missing ' + name);
    assert.ok(main.includes("ipcMain.handle('rook:" + name), 'main missing ' + name);
  }
  assert.ok(main.includes('new Vault.VaultPin'));
  assert.ok(main.includes('findForUse'));
  assert.ok(main.includes('fillAndSignIn'));
  assert.ok(app.includes('vaultPinInput'));
  assert.ok(app.includes('vaultLockNowBtn'));
  assert.ok(app.includes('vaultOnePasswordInput'));
  assert.ok(app.includes('vaultPlainExportBtn'));
  assert.ok(app.includes("ev.type === 'vaultOffer'"));
  assert.equal(main.includes('VaultAuth'), false);
});
