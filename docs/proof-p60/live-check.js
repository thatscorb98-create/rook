'use strict';
// Piece 60 live proof: real GitHub API check for both feeds and one real asset download with hash compare.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Updates = require('../../desktop/src/lib/updates');

async function main() {
  const api = 'https://api.github.com';
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'Rook-Piece60-Proof' };
  const out = { ranAt: new Date().toISOString(), repo: 'thatscorb98-create/rook' };

  // Desktop feed through the real desktop update module.
  const desktop = await Updates.checkForUpdate('0.36.0', { timeoutMs: 20000 });
  out.desktop = desktop;

  // Phone feed: real releases API, newest plain vX.Y.Z release with an APK.
  const res = await fetch(`${api}/repos/thatscorb98-create/rook/releases?per_page=30`, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('phone feed HTTP ' + res.status);
  const releases = await res.json();
  const phone = [];
  for (const rel of releases) {
    if (!rel || rel.draft || rel.prerelease) continue;
    const m = /^v(\d+\.\d+\.\d+)$/.exec(String(rel.tag_name || ''));
    if (!m) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const apk = assets.find((a) => a.name === 'pocket-agent.apk') || assets.find((a) => String(a.name).endsWith('.apk'));
    if (!apk) continue;
    phone.push({ tag: rel.tag_name, version: m[1], asset: apk });
  }
  phone.sort((a, b) => Updates.compareVersions(b.version, a.version));
  const newestPhone = phone[0];
  if (!newestPhone) throw new Error('no phone release with APK');
  let phoneDigest = '';
  if (/^sha256:[0-9a-f]{64}$/i.test(String(newestPhone.asset.digest || ''))) phoneDigest = String(newestPhone.asset.digest).split(':')[1].toLowerCase();
  if (!phoneDigest && newestPhone.asset.id) {
    const ar = await fetch(`${api}/repos/thatscorb98-create/rook/releases/assets/${newestPhone.asset.id}`, { headers, signal: AbortSignal.timeout(20000) });
    if (ar.ok) {
      const aj = await ar.json();
      const dm = /^sha256:([0-9a-f]{64})$/i.exec(String(aj.digest || ''));
      if (dm) phoneDigest = dm[1].toLowerCase();
    }
  }
  out.phone = {
    newestTag: newestPhone.tag,
    newestVersion: newestPhone.version,
    assetName: newestPhone.asset.name,
    assetSize: newestPhone.asset.size,
    assetId: newestPhone.asset.id,
    downloadUrl: newestPhone.asset.browser_download_url,
    publishedDigest: phoneDigest ? 'sha256:' + phoneDigest : '',
  };

  // Real download of the phone APK with hash compared against the published digest.
  const dl = await fetch(newestPhone.asset.browser_download_url, { headers: { 'User-Agent': 'Rook-Piece60-Proof' }, signal: AbortSignal.timeout(120000) });
  if (!dl.ok) throw new Error('asset download HTTP ' + dl.status);
  const buf = Buffer.from(await dl.arrayBuffer());
  const got = crypto.createHash('sha256').update(buf).digest('hex');
  out.download = {
    asset: newestPhone.asset.name,
    url: newestPhone.asset.browser_download_url,
    bytes: buf.length,
    sha256: got,
    publishedDigest: phoneDigest ? 'sha256:' + phoneDigest : '',
    matches: !!phoneDigest && got === phoneDigest,
  };
  const dest = path.join('/tmp', 'p60-live-' + newestPhone.asset.name);
  fs.writeFileSync(dest, buf);
  out.download.localPath = dest;

  fs.writeFileSync(path.join(__dirname, 'live-check.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  process.exit(out.download.matches ? 0 : 3);
}
main().catch((e) => { console.error('PROOF FAILED:', e && e.message ? e.message : e); process.exit(2); });
