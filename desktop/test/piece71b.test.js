'use strict';
// Piece 71b: update prompt loop fixes. Pure tests for version checks, persisted state,
// failed install once, About state line, installer result script and What's new once per version.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Updates = require('../src/lib/updates');
const WhatsNew = require('../src/lib/whats-new');

function release(version, extra = {}) {
  return {
    tag_name: `desktop-v${version}`,
    draft: false,
    assets: [
      { id: 71, name: `Rook-Setup-${version}.exe`, size: 1234, browser_download_url: `https://example.test/Rook-Setup-${version}.exe`, digest: 'sha256:' + 'a'.repeat(64) },
    ],
    ...extra,
  };
}

test('Piece 71b: same or older version shows no update card; self check refuses equal and higher', () => {
  assert.equal(Updates.pickUpdate([release('0.51.0')], '0.51.0').available, false);
  assert.equal(Updates.pickUpdate([release('0.50.0')], '0.51.0').available, false);
  assert.equal(Updates.shouldRefuseUpdate('0.51.0', '0.51.0'), true);
  assert.equal(Updates.shouldRefuseUpdate('0.51.0', '0.50.0'), true);
  assert.equal(Updates.shouldRefuseUpdate('0.50.0', '0.51.0'), false);
  const update = { available: true, version: '0.51.0', phase: 'available' };
  assert.equal(Updates.cardKind({ ...update, suppressed: true }), 'none');
  assert.equal(Updates.cardKind({ ...update, available: false }), 'none');
  assert.equal(Updates.cardKind(update), 'update');
});

test('Piece 71b: newer version shows once, draft/prerelease/partial releases cannot look newer', () => {
  const valid = release('0.52.0');
  const draft = release('0.53.0', { draft: true });
  const pre = release('0.54.0', { prerelease: true });
  const partial = { tag_name: 'desktop-v0.55.0', draft: false, prerelease: false, assets: [{ name: 'Rook-0.55.0-win.zip', size: 1, browser_download_url: 'https://example.test/Rook-0.55.0-win.zip' }] };
  const r = Updates.pickUpdate([partial, pre, draft, valid], '0.51.0');
  assert.equal(r.available, true);
  assert.equal(r.version, '0.52.0');
  assert.equal(Updates.pickUpdate([partial, pre, draft], '0.51.0').available, false);
  // After installing 0.52.0 the same release offers nothing.
  assert.equal(Updates.pickUpdate([valid], '0.52.0').available, false);
});

test('Piece 71b: skip then restart stays skipped, and a newer version still shows', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p71b-skip-'));
  try {
    const file = path.join(root, 'update-state.json');
    const legacy = path.join(root, 'update-skip.json');
    const state = Updates.freshState();
    state.skippedVersion = '0.52.0';
    state.lastCheckAt = 1700000000000;
    state.latestVersion = '0.52.0';
    Updates.writeState(file, state);
    const restarted = Updates.readState(file, legacy);
    assert.equal(restarted.skippedVersion, '0.52.0');
    assert.equal(restarted.lastCheckAt, 1700000000000);
    assert.equal(Updates.compareVersions('0.52.0', restarted.skippedVersion) <= 0, true);
    assert.equal(Updates.compareVersions('0.53.0', restarted.skippedVersion) > 0, true);
    // A skip saved by the old build is migrated on first read.
    Updates.writeSkipped(legacy, '0.51.0');
    const migrated = Updates.readState(path.join(root, 'missing-state.json'), legacy);
    assert.equal(migrated.skippedVersion, '0.51.0');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Piece 71b: install failed shows one failure card, then stays quiet on every later launch', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p71b-fail-'));
  try {
    const file = path.join(root, 'update-state.json');
    const state = Updates.freshState();
    state.skippedVersion = '';
    state.latestVersion = '0.52.0';
    state.pendingInstall = { version: '0.52.0', size: 1234, name: 'Rook-Setup-0.52.0.exe', downloadUrl: 'https://example.test/Rook-Setup-0.52.0.exe', sha256: 'a'.repeat(64), at: 1700000000000 };
    Updates.writeState(file, state);

    const rec = Updates.reconcileInstall({ state, currentVersion: '0.51.0', result: { version: '0.52.0', exitCode: 0 } });
    assert.equal(rec.outcome, 'failed');
    assert.ok(rec.reason.includes('still version 0.51.0'));
    assert.equal(rec.state.pendingInstall, null);
    assert.equal(rec.state.failedVersion, '0.52.0');
    Updates.writeState(file, rec.state);

    // First launch after the failed install: show the failure card once. It is not a fresh Update prompt.
    const plan1 = Updates.failureCardPlan({ state: Updates.readState(file), currentVersion: '0.51.0' });
    assert.equal(plan1.show, true);
    assert.equal(plan1.suppressed, false);
    assert.ok(plan1.failure.error.length > 10);
    Updates.writeState(file, plan1.state);

    // Restart again: do not prompt every launch.
    const plan2 = Updates.failureCardPlan({ state: Updates.readState(file), currentVersion: '0.51.0' });
    assert.equal(plan2.show, false);
    assert.equal(plan2.suppressed, true);

    // Installing the newer build clears the failure and pending state.
    const fixed = Updates.reconcileInstall({ state: Updates.readState(file), currentVersion: '0.52.0' });
    assert.equal(fixed.outcome, 'none');
    assert.equal(fixed.state.failedVersion, '');
    assert.equal(Updates.failureCardPlan({ state: fixed.state, currentVersion: '0.52.0' }).show, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Piece 71b: failed install stays quiet after restart but a newer release still shows', () => {
  const state = Updates.normalizeState({
    failedVersion: '0.52.0', failedError: 'The installer did not replace this copy.',
    failedNoticeShown: true, failedRelease: { version: '0.52.0', size: 1234, name: 'Rook-Setup-0.52.0.exe' },
    latestVersion: '0.53.0', skippedVersion: '',
  });
  const plan = Updates.failureCardPlan({ state, currentVersion: '0.51.0' });
  assert.equal(plan.show, false);
  assert.equal(plan.suppressed, true);
  // Main's checkForUpdate treats a different newer version as a normal update, not a failure.
  assert.equal(Updates.compareVersions('0.53.0', state.failedVersion) === 0, false);
  assert.ok(Updates.compareVersions('0.53.0', state.failedVersion) > 0);
});

test('Piece 71b: installer script waits for the app pid, installs into the same folder, records the result and restarts', () => {
  const setup = 'C:\\Users\\Corbin\\AppData\\Roaming\\Rook\\updates\\Rook-Setup-0.52.0.exe';
  const exe = 'C:\\Users\\Corbin\\AppData\\Local\\Programs\\Rook\\Rook.exe';
  const result = 'C:\\Users\\Corbin\\AppData\\Roaming\\Rook\\updates\\install-result.txt';
  const s = Updates.installerScript(setup, exe, { pid: 4242, version: '0.52.0', resultPath: result });
  assert.match(s, /Wait-Process -Id 4242 -Timeout 20/);
  assert.match(s, /\/wait ".*Rook-Setup-0\.52\.0\.exe" \/S \/D=C:\\Users\\Corbin\\AppData\\Local\\Programs\\Rook/);
  assert.match(s, /ROOK_INSTALL_CODE=%ERRORLEVEL%/);
  assert.match(s, /> ".*install-result\.txt" echo version=0\.52\.0/);
  assert.match(s, />> ".*install-result\.txt" echo exit=%ROOK_INSTALL_CODE%/);
  assert.match(s, /start "" "C:\\Users\\Corbin\\AppData\\Local\\Programs\\Rook\\Rook\.exe"/);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p71b-result-'));
  try {
    const file = path.join(root, 'install-result.txt');
    fs.writeFileSync(file, 'version=0.52.0\r\nexit=0\r\n');
    assert.deepEqual(Updates.readInstallResult(file), { version: '0.52.0', exitCode: 0 });
    fs.writeFileSync(file, 'version=0.52.0\r\nexit=2\r\n');
    assert.deepEqual(Updates.readInstallResult(file), { version: '0.52.0', exitCode: 2 });
    const failed = Updates.reconcileInstall({ state: { pendingInstall: { version: '0.52.0', at: 1 } }, currentVersion: '0.51.0', result: { version: '0.52.0', exitCode: 2 } });
    assert.equal(failed.outcome, 'failed');
    assert.ok(failed.reason.includes('exited with code 2'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Piece 71b: About state line shows your version, latest version, last checked and a plain failure', () => {
  const fresh = Updates.aboutLine({ currentVersion: '0.51.0', latestVersion: '', lastCheckedAt: 0 });
  assert.equal(fresh, 'Your version: 0.51.0 · Latest version: not checked yet · Last checked: never');
  const checked = Updates.aboutLine({ currentVersion: '0.51.0', latestVersion: '0.52.0', lastCheckedAt: Date.UTC(2026, 11, 28, 16, 20) });
  assert.equal(checked, 'Your version: 0.51.0 · Latest version: 0.52.0 · Last checked: 2026-12-28 16:20 UTC');
  const failed = Updates.aboutLine({ currentVersion: '0.51.0', latestVersion: '0.52.0', lastCheckedAt: Date.UTC(2026, 11, 28, 16, 20), failedError: 'The installer finished, but Rook is still version 0.51.0.' });
  assert.ok(failed.includes('· Last update failed: The installer finished, but Rook is still version 0.51.0.'));
  assert.equal(Updates.cardKind({ available: true, phase: 'failed', error: 'x' }), 'failure');
  assert.equal(Updates.cardKind({ available: false, phase: 'check-error', error: 'offline' }), 'check-error');
});

test("Piece 71b: What's new shows once per version across restarts and upgrades", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p71b-whatsnew-'));
  try {
    const file = path.join(root, 'whats-new.json');
    // Old single-version file from the previous build still counts as seen.
    fs.writeFileSync(file, JSON.stringify({ version: '0.50.0' }));
    assert.deepEqual(WhatsNew.readSeenList(file), ['0.50.0']);
    assert.equal(WhatsNew.shouldShow(WhatsNew.readSeenList(file), '0.51.0', 'NORMAL'), true);
    assert.equal(WhatsNew.shouldShow(WhatsNew.readSeenList(file), '0.51.0', 'ABLITERATED'), false);
    // Once shown, 0.51.0 is saved as a new entry and the old one is kept.
    WhatsNew.writeSeen(file, '0.51.0');
    assert.deepEqual(WhatsNew.readSeenList(file), ['0.50.0', '0.51.0']);
    assert.equal(WhatsNew.shouldShow(WhatsNew.readSeenList(file), '0.51.0', 'NORMAL'), false);
    // Restart again and writing the same version does not duplicate it.
    WhatsNew.writeSeen(file, '0.51.0');
    assert.deepEqual(WhatsNew.readSeenList(file), ['0.50.0', '0.51.0']);
    assert.equal(WhatsNew.card(WhatsNew.readSeenList(file), '0.51.0', 'NORMAL').show, false);
    // A downgrade to a version already seen does not show the card again either.
    assert.equal(WhatsNew.shouldShow(WhatsNew.readSeenList(file), '0.50.0', 'NORMAL'), false);
    // The next new version shows once.
    assert.equal(WhatsNew.shouldShow(WhatsNew.readSeenList(file), '0.52.0', 'NORMAL'), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
