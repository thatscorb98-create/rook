'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const Updates = require('../src/lib/updates');

function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

async function fakeFeed({ payload, asset, withDigest = true, assetStatus = 200 } = {}) {
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url.startsWith('/repos/thatscorb98-create/rook/releases/assets/501')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 501, name: 'Rook-Setup-0.99.0.exe', size: asset.length, digest: `sha256:${sha(asset)}` }));
      return;
    }
    if (req.url.startsWith('/repos/thatscorb98-create/rook/releases?')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      const releases = [{
        tag_name: 'desktop-v0.99.0', draft: false, prerelease: false,
        assets: [{
          id: 501, name: 'Rook-Setup-0.99.0.exe', size: asset.length,
          browser_download_url: `${base}/download/Rook-Setup-0.99.0.exe`,
          ...(withDigest ? { digest: `sha256:${sha(asset)}` } : {}),
        }],
      }];
      res.end(JSON.stringify(releases));
      return;
    }
    if (req.url === '/download/Rook-Setup-0.99.0.exe') {
      res.writeHead(assetStatus, { 'content-length': String(asset.length) });
      res.end(asset);
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

test('piece 60 full flow: live-style feed -> check -> background download -> sha256 verify -> install plan leaves memory.json and SQLite untouched', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p60-'));
  const appData = path.join(root, 'appdata');
  const docs = path.join(root, 'documents');
  fs.mkdirSync(appData, { recursive: true }); fs.mkdirSync(docs, { recursive: true });
  const memoryFile = path.join(appData, 'memory.json');
  const sqliteFile = path.join(appData, 'sync', 'rook.db');
  fs.mkdirSync(path.dirname(sqliteFile), { recursive: true });
  fs.writeFileSync(memoryFile, JSON.stringify({ schema: 4, note: 'keep my chats' }));
  const sqliteBytes = Buffer.from('SQLite format 3\u0000real rows keep me');
  fs.writeFileSync(sqliteFile, sqliteBytes);
  const memoryBefore = fs.readFileSync(memoryFile);
  const installerBytes = Buffer.from('fake signed setup exe bytes');
  const feed = await fakeFeed({ payload: installerBytes, asset: installerBytes });
  try {
    const checked = await Updates.checkForUpdate('0.36.0', { apiBase: feed.base, fetchImpl: fetch, timeoutMs: 5000 });
    assert.equal(checked.error, undefined);
    assert.equal(checked.available, true);
    assert.equal(checked.version, '0.99.0');
    assert.equal(checked.sha256, sha(installerBytes));
    assert.equal(checked.assetId, 501);

    const dest = path.join(appData, 'updates', checked.name);
    const progress = [];
    const dl = await Updates.downloadUpdate({
      url: checked.downloadUrl, dest, expectedSha256: checked.sha256, fetchImpl: fetch, timeoutMs: 5000,
      onProgress: (got, total) => progress.push([got, total]),
    });
    assert.equal(dl.ok, true);
    assert.equal(dl.verified, true);
    assert.equal(Updates.sha256File(dest), checked.sha256);
    assert.ok(progress.length >= 1);
    assert.equal(Updates.verifyFile(dest, checked.sha256).ok, true);

    let spawned = null;
    const plan = Updates.installPlan({
      setupPath: dest, exePath: 'C:\\Users\\Corbin\\AppData\\Local\\Programs\\Rook\\Rook.exe',
      expectedSha256: checked.sha256, appDataDir: appData, docsDir: docs, platform: 'win32',
      spawnImpl: (cmd, args) => { spawned = { cmd, args }; return { unref() {} }; },
    });
    assert.equal(plan.ok, true);
    assert.equal(plan.error, '');
    assert.equal(spawned.cmd, 'cmd.exe');
    assert.match(plan.script, /start "" \/wait ".*Rook-Setup-0\.99\.0\.exe" \/S/);
    assert.match(plan.script, /start "" "C:\\Users\\Corbin\\AppData\\Local\\Programs\\Rook\\Rook\.exe"/);
    // Chat data lives outside the install folder and is untouched by the update flow.
    assert.equal(path.dirname(dest), path.join(appData, 'updates'));
    assert.equal(plan.dataPaths.memory, memoryFile);
    assert.equal(plan.dataPaths.sqlite, sqliteFile);
    assert.deepEqual(fs.readFileSync(memoryFile), memoryBefore);
    assert.deepEqual(fs.readFileSync(sqliteFile), sqliteBytes);
  } finally {
    await feed.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('piece 60 rejects a wrong sha256 and deletes the partial file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p60-bad-'));
  const installerBytes = Buffer.from('real setup bytes');
  const feed = await fakeFeed({ payload: installerBytes, asset: installerBytes });
  try {
    const dest = path.join(root, 'updates', 'Rook-Setup-0.99.0.exe');
    const r = await Updates.downloadUpdate({
      url: `${feed.base}/download/Rook-Setup-0.99.0.exe`, dest, expectedSha256: 'b'.repeat(64), fetchImpl: fetch, timeoutMs: 5000,
    });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'Update failed: the downloaded file did not match the published sha256.');
    assert.equal(fs.existsSync(dest), false);
    assert.equal(fs.existsSync(dest + '.part'), false);
  } finally {
    await feed.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('piece 60 reads the sha256 from the asset API when the releases list has no digest', async () => {
  const bytes = Buffer.from('setup-bytes');
  const feed = await fakeFeed({ payload: bytes, asset: bytes, withDigest: false });
  try {
    const r = await Updates.checkForUpdate('0.36.0', { apiBase: feed.base, fetchImpl: fetch, timeoutMs: 5000 });
    assert.equal(r.available, true);
    assert.equal(r.sha256, sha(bytes));
  } finally {
    await feed.close();
  }
});

test('piece 60 check, download and install failures each give one plain sentence and never half-install', async () => {
  const bytes = Buffer.from('setup-bytes');
  const feed = await fakeFeed({ payload: bytes, asset: bytes, assetStatus: 503 });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p60-fail-'));
  try {
    const dl = await Updates.downloadUpdate({ url: `${feed.base}/download/Rook-Setup-0.99.0.exe`, dest: path.join(root, 'x.exe'), fetchImpl: fetch, timeoutMs: 5000 });
    assert.equal(dl.ok, false);
    assert.match(dl.error, /^Download failed: GitHub answered HTTP 503\.$/);
    const missing = Updates.installPlan({ setupPath: path.join(root, 'missing.exe'), exePath: 'Rook.exe', expectedSha256: 'a'.repeat(64), platform: 'win32', spawnImpl: () => { throw new Error('must not spawn'); } });
    assert.equal(missing.ok, false);
    assert.match(missing.error, /downloaded installer is missing/);
    const badCheck = await Updates.checkForUpdate('0.36.0', { fetchImpl: async () => ({ ok: false, status: 500, json: async () => [] }), apiBase: 'https://api.test' });
    assert.match(badCheck.error, /^GitHub releases API answered HTTP 500\.$/);
  } finally {
    await feed.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('piece 60 uses the rook repository and the desktop-v tag names', () => {
  assert.equal(Updates.REPO, 'thatscorb98-create/rook');
  const src = fs.readFileSync(path.join(__dirname, '../src/lib/updates.js'), 'utf8');
  assert.ok(src.includes('/repos/${REPO}/releases/assets/'));
  assert.ok(src.includes("tag.startsWith('desktop-v')"));
  assert.ok(src.includes('expectedSha256'));
});
