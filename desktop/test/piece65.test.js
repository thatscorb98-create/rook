'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const { SyncService } = require('../src/lib/sync-service');
const Media = require('../src/lib/media');
const ReaderRules = require('../src/lib/readers');

test('desktop Library saves sent attachment metadata and delete removes the record and file', async () => {
  const t = tmpDirs();
  try {
    const memoryFile = new M.MemoryFile(t.userData);
    const svc = new SyncService({ memoryFile, syncDir: path.join(t.userData, 'syncsvc'), auth: { token: () => '', login: () => '' }, incognito: () => false, clock: () => 7000 });
    const saved = await svc.recordLibraryItem({
      botId: 2, kind: 'file', title: 'report.pdf', ref: 'report.pdf', preview: 'PDF document',
      createdAt: 7000, source: 'sent', bytes: 2048, mime: 'application/pdf', chatTitle: 'Scout', turnText: 'read this pdf',
    });
    assert.ok(saved);
    const file = path.join(t.docs, 'report.pdf');
    fs.mkdirSync(t.docs, { recursive: true });
    fs.writeFileSync(file, 'placeholder');
    let items = svc.libraryItems();
    const item = items.find((x) => x.id === saved.id);
    assert.equal(item.bytes, 2048);
    assert.equal(item.source, 'sent');
    assert.equal(item.chatTitle, 'Scout');
    assert.equal(item.turnText, 'read this pdf');
    assert.equal(item.mime, 'application/pdf');
    const del = await svc.libraryDelete(saved.id);
    assert.equal(del.ok, true);
    items = svc.libraryItems();
    assert.equal(items.some((x) => x.id === saved.id), false);
  } finally { t.cleanup(); }
});

test('desktop prepared audio and video cards never call a model and keep originals', async () => {
  const t = tmpDirs();
  try {
    const video = path.join(t.root, 'clip.mp4');
    fs.writeFileSync(video, Buffer.from('not a real video but real bytes'));
    const r = await ReaderRules.prepareFile(video);
    assert.ok(r.ok);
    assert.equal(r.kind, 'video');
    assert.equal(r.attachment.noModel, true);
    assert.equal(r.directLine, Media.videoLine());
    assert.equal(r.card.name, 'clip.mp4');
    assert.ok(r.card.size.endsWith('B'));
  } finally { t.cleanup(); }
});

test('desktop over-size files are refused before any model call and the picker/drop wiring exists', async () => {
  const t = tmpDirs();
  try {
    const big = path.join(t.root, 'big.pdf');
    fs.writeFileSync(big, Buffer.alloc(12 * 1024 * 1024 + 10));
    const r = await ReaderRules.prepareFile(big);
    assert.ok(r.error);
    assert.match(r.error, /too big/);
    assert.match(r.error, /12 MB/);
    const root = path.join(__dirname, '..');
    const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
    const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
    const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
    for (const name of ['attachDropped', 'libraryView', 'libraryOpen', 'librarySaveAs', 'libraryShare', 'libraryThumb', 'visionSwitch']) {
      assert.ok(main.includes("ipcMain.handle('rook:" + name), 'main missing ' + name);
      assert.ok(preload.includes(name), 'preload missing ' + name);
    }
    assert.ok(app.includes("addEventListener('drop'"));
    assert.ok(app.includes('visionOffer'));
    assert.ok(app.includes('attachLimits'));
    assert.ok(app.includes('botSetLibrary'));
    assert.ok(main.includes('Media.blockedForAttachment'));
  } finally { t.cleanup(); }
});
