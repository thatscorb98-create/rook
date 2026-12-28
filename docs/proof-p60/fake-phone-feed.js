'use strict';
// Local fake GitHub release feed for Piece 60 phone screenshots (reachable from the emulator at 10.0.2.2).
const http = require('node:http');
const crypto = require('node:crypto');
const apk = Buffer.from('PK-fake-apk-for-piece-60-proof-' + 'y'.repeat(150000));
const sha = crypto.createHash('sha256').update(apk).digest('hex');
const port = Number(process.env.PORT || 9346);
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/repos/thatscorb98-create/rook/releases/assets/601')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 601, digest: 'sha256:' + sha }));
    return;
  }
  if (req.url.startsWith('/repos/thatscorb98-create/rook/releases?')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([{
      tag_name: 'v1.99.0', draft: false, prerelease: false,
      assets: [{
        id: 601, name: 'pocket-agent.apk', size: apk.length,
        browser_download_url: `http://10.0.2.2:${port}/download/pocket-agent.apk`,
        digest: 'sha256:' + sha,
      }],
    }]));
    return;
  }
  if (req.url === '/download/pocket-agent.apk') {
    res.writeHead(200, { 'content-length': String(apk.length), 'content-type': 'application/vnd.android.package-archive' });
    res.end(apk);
    return;
  }
  res.writeHead(404); res.end('not found');
});
server.listen(port, '0.0.0.0', () => console.log('fake phone feed on ' + port + ' sha256=' + sha));
