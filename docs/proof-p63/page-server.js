'use strict';
// Real local page server for the Page changed proof. Serves /page from /tmp/p63_page.html and /broken with HTTP 500.
const http = require('node:http');
const fs = require('node:fs');
const PORT = 9370;
const LOG = '/tmp/p63_page_requests.log';
const reqs = [];
const server = http.createServer((req, res) => {
  reqs.push({ at: new Date().toISOString(), url: req.url });
  fs.writeFileSync(LOG, JSON.stringify(reqs, null, 2));
  if (req.url === '/broken') { res.writeHead(500, { 'content-type': 'text/html' }); res.end('<html><body>Server error</body></html>'); return; }
  if (req.url === '/page') {
    const html = fs.existsSync('/tmp/p63_page.html') ? fs.readFileSync('/tmp/p63_page.html', 'utf8') : '<html><body>First version.</body></html>';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found');
});
server.listen(PORT, '127.0.0.1', () => console.log('p63 page server on ' + PORT));
