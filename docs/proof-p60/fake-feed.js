'use strict';
// Local fake GitHub release feed for Piece 60 Electron proof.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const exe = Buffer.from('MZ-fake-setup-for-piece-60-proof-' + 'x'.repeat(200000));
const sha = crypto.createHash('sha256').update(exe).digest('hex');
const port = Number(process.env.PORT || 9345);
const modeFile = '/tmp/p60_feed_mode';
const server = http.createServer((req, res) => {
  const base = `http://127.0.0.1:${port}`;
  const mode = fs.existsSync(modeFile) ? fs.readFileSync(modeFile, 'utf8').trim() : 'update';
  if (req.url.startsWith('/repos/thatscorb98-create/rook/releases/assets/501')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 501, digest: 'sha256:' + sha }));
    return;
  }
  if (req.url.startsWith('/repos/thatscorb98-create/rook/releases?')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (mode !== 'update') { res.end(JSON.stringify([])); return; }
    res.end(JSON.stringify([{
      tag_name: 'desktop-v0.99.0', draft: false, prerelease: false,
      assets: [{
        id: 501, name: 'Rook-Setup-0.99.0.exe', size: exe.length,
        browser_download_url: `${base}/download/Rook-Setup-0.99.0.exe`,
        digest: 'sha256:' + sha,
      }],
    }]));
    return;
  }
  if (req.url === '/download/Rook-Setup-0.99.0.exe') {
    res.writeHead(200, { 'content-length': String(exe.length), 'content-type': 'application/octet-stream' });
    res.end(exe);
    return;
  }
  res.writeHead(404); res.end('not found');
});
server.listen(port, '127.0.0.1', () => console.log('fake feed on ' + port + ' sha256=' + sha));
