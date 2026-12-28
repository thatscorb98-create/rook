'use strict';
// In-app update checks and installer handoff for Windows.
// Uses the public GitHub releases API with no key. Nothing installs until Update is pressed.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REPO = 'thatscorb98-create/rook';
const RELEASES_PATH = `/repos/${REPO}/releases?per_page=100`;
const ASSET_PREFIX = 'Rook-Setup-';

function apiBase() {
  return String(process.env.ROOK_UPDATE_API_BASE || 'https://api.github.com').replace(/\/+$/, '');
}

function describeError(e) {
  const base = String((e && e.message) || e || 'unknown error').replace(/\s+/g, ' ').trim();
  const cause = e && e.cause;
  const detail = cause && (cause.code || cause.message);
  const line = detail && !base.includes(String(detail)) ? `${base} (${detail})` : base;
  return line.slice(0, 300);
}

function digestHex(value) {
  const m = /^sha256:([0-9a-f]{64})$/i.exec(String(value || '').trim());
  return m ? m[1].toLowerCase() : '';
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(file);
  hash.update(buf);
  return hash.digest('hex');
}

function parseVersion(value) {
  const text = String(value || '').trim().replace(/^desktop-v/i, '').replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(text);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  }
  return 0;
}

/**
 * Picks the newest published desktop-v* release by version, not by list order.
 * A release is ignored as stale when its tag version is not plain x.y.z, when it is a draft or
 * prerelease, or when it has no Rook-Setup-<tag version>.exe asset. Extra assets for other
 * versions in an old tag (the old desktop-v0.14.0 mistake) never make that tag newer.
 */
function pickUpdate(releases, currentVersion) {
  if (!Array.isArray(releases)) return { error: 'The releases list was not readable.' };
  let best = null;
  const ignored = [];
  for (const rel of releases) {
    if (!rel || rel.draft || rel.prerelease) continue;
    const tag = String(rel.tag_name || '').trim();
    if (!tag.startsWith('desktop-v')) continue;
    const version = tag.slice('desktop-v'.length);
    if (!/^\d+\.\d+\.\d+$/.test(version) || !parseVersion(version)) { ignored.push(tag); continue; }
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const wanted = `${ASSET_PREFIX}${version}.exe`;
    const asset = assets.find((a) => a && a.name === wanted && a.browser_download_url);
    if (!asset) { ignored.push(tag); continue; }
    if (!best || compareVersions(version, best.version) > 0) {
      best = { version, asset, wanted, release: rel };
    }
  }
  if (!best) return { available: false, ignored };
  if (compareVersions(best.version, currentVersion) <= 0) return { available: false, version: best.version, ignored };
  return {
    available: true,
    version: best.version,
    size: Number(best.asset.size) || 0,
    name: best.wanted,
    downloadUrl: String(best.asset.browser_download_url),
    assetId: Number(best.asset.id) || 0,
    sha256: digestHex(best.asset.digest),
    ignored,
  };
}

async function checkForUpdate(currentVersion, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const base = String(opts.apiBase || apiBase()).replace(/\/+$/, '');
  const timeoutMs = opts.timeoutMs || 30000;
  try {
    const res = await fetchImpl(`${base}${RELEASES_PATH}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Rook-Desktop/${currentVersion}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { error: `GitHub releases API answered HTTP ${res.status}.` };
    const releases = await res.json();
    const picked = pickUpdate(releases, currentVersion);
    if (picked.error) return { error: picked.error };
    if (picked.available && !picked.sha256) {
      if (!picked.assetId) return { error: 'Update check failed: GitHub did not publish a sha256 for this file.' };
      const assetRes = await fetchImpl(`${base}/repos/${REPO}/releases/assets/${picked.assetId}`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Rook-Desktop/${currentVersion}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!assetRes.ok) return { error: `Update check failed: GitHub asset API answered HTTP ${assetRes.status}.` };
      const assetJson = await assetRes.json();
      picked.sha256 = digestHex(assetJson && assetJson.digest);
      if (!picked.sha256) return { error: 'Update check failed: GitHub did not publish a sha256 for this file.' };
    }
    return picked;
  } catch (e) {
    return { error: `Could not check for updates: ${describeError(e)}` };
  }
}

/** Downloads the installer to dest, reporting byte progress. Never throws. */
async function downloadUpdate({ url, dest, expectedSha256 = '', fetchImpl = fetch, onProgress, timeoutMs = 120000 }) {
  let handle = null;
  const part = `${dest}.part`;
  try {
    if (!url) return { ok: false, error: 'Download failed: no download link.' };
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    let res;
    try {
      res = await fetchImpl(url, {
        headers: { 'User-Agent': 'Rook-Desktop-updater' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      return { ok: false, error: `Download failed: ${describeError(e)}` };
    }
    if (!res.ok) return { ok: false, error: `Download failed: GitHub answered HTTP ${res.status}.` };
    if (!res.body) return { ok: false, error: 'Download failed: the reply had no file data.' };
    const total = Number(res.headers.get('content-length')) || 0;
    handle = await fs.promises.open(part, 'w');
    const reader = res.body.getReader();
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const buf = Buffer.from(value);
      await handle.write(buf);
      received += buf.length;
      if (onProgress) onProgress(received, total);
    }
    await handle.close();
    handle = null;
    if (received === 0) {
      await fs.promises.rm(part, { force: true });
      return { ok: false, error: 'Download failed: the file was empty.' };
    }
    if (expectedSha256) {
      const got = sha256File(part);
      if (got.toLowerCase() !== String(expectedSha256).toLowerCase()) {
        await fs.promises.rm(part, { force: true });
        return { ok: false, error: 'Update failed: the downloaded file did not match the published sha256.' };
      }
    }
    await fs.promises.rename(part, dest);
    return { ok: true, path: dest, bytes: received, sha256: sha256File(dest), verified: !!expectedSha256 };
  } catch (e) {
    if (handle) { try { await handle.close(); } catch (err) { /* ignore */ } }
    try { await fs.promises.rm(part, { force: true }); } catch (err) { /* ignore */ }
    return { ok: false, error: `Download failed: ${describeError(e)}` };
  }
}

/**
 * The helper script for a silent install-over. It waits for this Rook process to exit,
 * installs into the same folder this copy runs from (/D=), records the installer exit code
 * and target version, then starts Rook again. The result file lets the next launch catch
 * an installer that never ran or did not replace the old build.
 */
function windowsDirname(p) {
  const s = String(p || '');
  const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  return i > 0 ? s.slice(0, i) : '';
}

function installerScript(setupPath, exePath, opts = {}) {
  const pid = Number(opts.pid) || 0;
  const installDir = String(opts.installDir || windowsDirname(exePath) || '');
  const version = String(opts.version || '');
  const resultPath = String(opts.resultPath || '');
  const lines = ['@echo off'];
  if (pid > 0) {
    lines.push(`powershell -NoProfile -Command "try { Wait-Process -Id ${pid} -Timeout 20 -ErrorAction SilentlyContinue } catch {}" >nul 2>&1`);
  }
  const dirArg = installDir ? ` /D=${installDir}` : '';
  lines.push(`start "" /wait "${setupPath}" /S${dirArg}`);
  lines.push('set ROOK_INSTALL_CODE=%ERRORLEVEL%');
  if (resultPath) {
    lines.push(`> "${resultPath}" echo version=${version}`);
    lines.push(`>> "${resultPath}" echo exit=%ROOK_INSTALL_CODE%`);
  }
  if (exePath) lines.push(`start "" "${exePath}"`);
  lines.push('');
  return lines.join('\r\n');
}

function runInstaller({ setupPath, exePath, spawnImpl, fsImpl = fs, platform = process.platform, version = '', pid = 0, installDir = '', resultPath = '' }) {
  const spawn = spawnImpl || require('node:child_process').spawn;
  if (platform !== 'win32') return { ok: false, error: 'Update install is available on Windows only.' };
  const scriptPath = path.join(path.dirname(setupPath), 'apply-update.cmd');
  fsImpl.writeFileSync(scriptPath, installerScript(setupPath, exePath, { version, pid, installDir, resultPath }), 'utf8');
  const child = spawn('cmd.exe', ['/d', '/c', scriptPath], { detached: true, windowsHide: true, stdio: 'ignore' });
  child.unref();
  return { ok: true };
}

function verifyFile(file, expectedSha256) {
  try {
    if (!fs.existsSync(file)) return { ok: false, error: 'Update failed: the downloaded installer is missing.' };
    const got = sha256File(file);
    if (!expectedSha256 || got.toLowerCase() !== String(expectedSha256).toLowerCase()) {
      return { ok: false, sha256: got, error: 'Update failed: the downloaded file did not match the published sha256.' };
    }
    return { ok: true, sha256: got };
  } catch (e) {
    return { ok: false, error: `Update failed: ${describeError(e)}` };
  }
}

/** The install plan only touches the setup file and starts the installer. Chat data lives outside the install folder. */
function installPlan({ setupPath, exePath, expectedSha256 = '', appDataDir = '', docsDir = '', spawnImpl, platform = process.platform, version = '', pid = 0, resultPath = '' } = {}) {
  const check = expectedSha256 ? verifyFile(setupPath, expectedSha256) : { ok: fs.existsSync(setupPath), error: 'Update failed: the downloaded installer is missing.' };
  if (!check.ok) return { ok: false, error: check.error || 'Update failed: the downloaded installer is missing.' };
  const installDir = exePath ? windowsDirname(exePath) : '';
  const script = installerScript(setupPath, exePath, { version, pid, installDir, resultPath });
  const start = runInstaller({ setupPath, exePath: exePath || '', spawnImpl, fsImpl: { writeFileSync: () => {} }, platform, version, pid, installDir, resultPath });
  return {
    ok: !!start.ok,
    error: start.ok ? '' : start.error,
    script,
    setupPath,
    exePath: exePath || '',
    installDir,
    resultPath,
    dataPaths: {
      memory: appDataDir ? path.join(appDataDir, 'memory.json') : '',
      sqlite: appDataDir ? path.join(appDataDir, 'sync', 'rook.db') : '',
      documents: docsDir || '',
    },
  };
}

function readSkipped(file) {
  try {
    const o = JSON.parse(fs.readFileSync(file, 'utf8'));
    return o && typeof o.version === 'string' ? o.version : '';
  } catch (e) {
    return '';
  }
}

function writeSkipped(file, version) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version: String(version || '') }) + '\n', 'utf8');
  } catch (e) {
    // Skip still works for this run.
  }
}

const TEN_MINUTES = 10 * 60 * 1000;
const AWAY_30S = 30 * 1000;

/** Persistent update state (piece 71b): skip, check throttle, last check, and one failed install. */
function freshState() {
  return {
    skippedVersion: '',
    lastCheckAt: 0,
    latestVersion: '',
    lastCheckError: '',
    failedVersion: '',
    failedError: '',
    failedNoticeShown: false,
    failedRelease: null,
    pendingInstall: null,
  };
}

function cleanRelease(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const version = String(raw.version || '').trim();
  if (!version) return null;
  return {
    version,
    size: Number(raw.size) || 0,
    name: String(raw.name || `Rook-Setup-${version}.exe`),
    downloadUrl: String(raw.downloadUrl || ''),
    sha256: String(raw.sha256 || ''),
  };
}

function normalizeState(raw) {
  const base = freshState();
  const o = raw && typeof raw === 'object' ? raw : {};
  base.skippedVersion = String(o.skippedVersion || '').trim();
  base.lastCheckAt = Number(o.lastCheckAt) || 0;
  base.latestVersion = String(o.latestVersion || '').trim();
  base.lastCheckError = String(o.lastCheckError || '');
  base.failedVersion = String(o.failedVersion || '').trim();
  base.failedError = String(o.failedError || '');
  base.failedNoticeShown = !!o.failedNoticeShown;
  base.failedRelease = cleanRelease(o.failedRelease);
  const pending = o.pendingInstall && typeof o.pendingInstall === 'object' ? { ...cleanRelease(o.pendingInstall), at: Number(o.pendingInstall.at) || 0 } : null;
  base.pendingInstall = pending && pending.version ? pending : null;
  return base;
}

function readState(file, legacySkipFile = '') {
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { raw = null; }
  const state = normalizeState(raw);
  if (!state.skippedVersion && legacySkipFile) {
    const old = readSkipped(legacySkipFile);
    if (old) state.skippedVersion = old;
  }
  return state;
}

function writeState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const clean = normalizeState(state);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
  } catch (e) {
    // Update state is best effort; a disk error must not break the app.
  }
}

function readInstallResult(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const version = (/^version=(.+)$/m.exec(text) || [])[1];
    const codeText = (/^exit=(.+)$/m.exec(text) || [])[1];
    if (!version) return null;
    const exitCode = Number(String(codeText || '0').trim());
    return { version: String(version).trim(), exitCode: Number.isFinite(exitCode) ? exitCode : 1 };
  } catch (e) {
    return null;
  }
}

/**
 * Uses a pending install record and the installer result file to decide what happened on the
 * last update attempt. A finished installer that left Rook on the old version is a failure,
 * not a fresh update prompt.
 */
function reconcileInstall({ state, currentVersion, result = null, now = Date.now() } = {}) {
  const next = normalizeState(state);
  const pending = next.pendingInstall;
  if (!pending) {
    if (next.failedVersion && compareVersions(currentVersion, next.failedVersion) >= 0) {
      next.failedVersion = '';
      next.failedError = '';
      next.failedNoticeShown = false;
      next.failedRelease = null;
    }
    if (result && result.version && compareVersions(result.version, currentVersion) > 0) {
      next.failedVersion = result.version;
      next.failedError = `The installer finished, but Rook is still version ${currentVersion}. The update did not replace this copy.`;
      next.failedNoticeShown = false;
      next.failedRelease = next.failedRelease || { version: result.version, size: 0, name: `Rook-Setup-${result.version}.exe`, downloadUrl: '', sha256: '' };
      return { state: next, outcome: 'failed', reason: next.failedError };
    }
    return { state: next, outcome: 'none' };
  }
  if (compareVersions(currentVersion, pending.version) >= 0) {
    next.pendingInstall = null;
    next.failedVersion = '';
    next.failedError = '';
    next.failedNoticeShown = false;
    next.failedRelease = null;
    return { state: next, outcome: 'installed' };
  }
  let reason;
  if (!result) {
    reason = `The installer did not leave a result, and Rook is still version ${currentVersion}. The update did not replace this copy.`;
  } else if (Number(result.exitCode) !== 0) {
    reason = `The installer exited with code ${result.exitCode}, so Rook is still version ${currentVersion}.`;
  } else {
    reason = `The installer finished, but Rook is still version ${currentVersion}. The update did not replace this copy.`;
  }
  next.pendingInstall = null;
  next.failedVersion = pending.version;
  next.failedError = reason;
  next.failedNoticeShown = false;
  next.failedRelease = cleanRelease(pending);
  return { state: next, outcome: 'failed', reason };
}

/** Decides whether a failed install card is due now (once) or must stay quiet on later launches. */
function failureCardPlan({ state, currentVersion } = {}) {
  const next = normalizeState(state);
  if (!next.failedVersion || compareVersions(currentVersion, next.failedVersion) >= 0) {
    next.failedVersion = '';
    next.failedError = '';
    next.failedNoticeShown = false;
    next.failedRelease = null;
    return { state: next, show: false, suppressed: false, failure: null };
  }
  if (next.failedNoticeShown) {
    return { state: next, show: false, suppressed: true, failure: { version: next.failedVersion, error: next.failedError, release: next.failedRelease } };
  }
  next.failedNoticeShown = true;
  return { state: next, show: true, suppressed: false, failure: { version: next.failedVersion, error: next.failedError, release: next.failedRelease } };
}

function isSameVersion(a, b) {
  if (!a || !b) return false;
  return compareVersions(a, b) === 0;
}

/** Self check: refuse an update when the running version is already equal or higher. */
function shouldRefuseUpdate(currentVersion, candidateVersion) {
  return !!(currentVersion && candidateVersion && compareVersions(currentVersion, candidateVersion) >= 0);
}

/** Whether the update card should be visible for a public update object. */
function cardKind(update) {
  if (!update || update.suppressed) return 'none';
  if (update.phase === 'check-error' && update.error) return 'check-error';
  if (!update.available) return 'none';
  if (update.phase === 'failed' || update.phase === 'error') return 'failure';
  return 'update';
}

function formatCheckedAt(at) {
  const n = Number(at) || 0;
  if (n <= 0) return 'never';
  try { return new Date(n).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; } catch (e) { return 'never'; }
}

/** One plain state line for Settings > About. */
function aboutLine({ currentVersion = '', latestVersion = '', lastCheckedAt = 0, failedError = '' } = {}) {
  const cur = String(currentVersion || '').trim() || 'unknown';
  const latest = String(latestVersion || '').trim() || 'not checked yet';
  let line = `Your version: ${cur} · Latest version: ${latest} · Last checked: ${formatCheckedAt(lastCheckedAt)}`;
  const err = String(failedError || '').trim();
  if (err) line += ` · Last update failed: ${err}`;
  return line;
}

/**
 * Throttle rule for automatic update checks (piece 26): check when 10 minutes passed since
 * the last check, or the window was away for at least 30 seconds. Never during a turn or a
 * download. Pure, so it is easy to test.
 */
function shouldCheck({ lastCheckAt = 0, leftAt = 0, now = Date.now(), busy = false, updating = false, mode = 'NORMAL' } = {}) {
  if (busy || updating) return false;
  if (String(mode).toUpperCase() === 'ABLITERATED') return false;
  if (!lastCheckAt) return true;
  // Piece 60: at most one check every 10 minutes, even after a short return to the window.
  return now - lastCheckAt >= TEN_MINUTES;
}

module.exports = {
  REPO, ASSET_PREFIX, apiBase, describeError, parseVersion, compareVersions, pickUpdate,
  checkForUpdate, downloadUpdate, verifyFile, sha256File, installPlan, installerScript, runInstaller, readSkipped, writeSkipped,
  shouldCheck, TEN_MINUTES, AWAY_30S,
  freshState, normalizeState, readState, writeState, readInstallResult, reconcileInstall, failureCardPlan,
  isSameVersion, shouldRefuseUpdate, cardKind, formatCheckedAt, aboutLine,
};
