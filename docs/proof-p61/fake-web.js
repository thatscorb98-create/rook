'use strict';
// Piece 61 proof fixture web server: serves the real consent-wall snapshots and print views.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const PORT = Number(process.env.PORT || 9351);
const DIR = path.join(__dirname, '../../desktop/test/fixtures/consent');
const names = ['midas', 'onetrust', 'trustarc', 'quantcast', 'firestone'];
const log = [];
const cleanPages = {
  midas: 'Midas Auto Service Cleveland, 1234 Euclid Ave, Cleveland, OH 44115. Standard oil change $49.99. Full synthetic oil change $79.99. Brakes from $129.99. Hours Monday to Saturday 7am to 7pm.',
  onetrust: 'OneTrust Cleveland Auto Repair, 500 Superior Ave, Cleveland, OH 44114. Oil change service $59.00. Tire rotation $25.00. Open weekdays 8am to 6pm.',
  trustarc: 'TrustArc Auto Care, 2200 Carnegie Ave, Cleveland, OH 44115. Conventional oil change $45.95. Synthetic oil change $74.95. Saturday hours 8am to 4pm.',
  quantcast: 'Quantcast Garage, 3100 Lorain Ave, Cleveland, OH 44113. Oil change special $54.50. Brake inspection $19.99. Closed Sunday.',
  firestone: 'Firestone Complete Auto Care Cleveland, 4100 Mayfield Rd, Cleveland, OH 44121. Oil change $64.99. Tires and alignment available. Open seven days.',
};
function pageHtml(name) {
  return zlib.gunzipSync(fs.readFileSync(path.join(DIR, name + '.html.gz'))).toString('utf8');
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1:' + PORT);
  log.push({ at: Date.now(), url: req.url });
  fs.writeFileSync('/tmp/p61_web.log', log.map((x) => x.url).join('\n') + '\n');
  const m = /^\/page\/([a-z]+)(\/print)?$/.exec(u.pathname);
  if (m && names.includes(m[1])) {
    const isPrint = !!m[2] || u.searchParams.get('print') === '1';
    if (isPrint) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>${m[1]} print view</title></head><body><h1>${m[1]} print view</h1><p>${cleanPages[m[1]]}</p></body></html>`);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(pageHtml(m[1]));
    return;
  }
  if (u.pathname === '/clean/midas') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Midas Cleveland</title></head><body><p>' + cleanPages.midas + '</p></body></html>');
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('not found');
});
server.listen(PORT, '127.0.0.1', () => console.log('fake web on ' + PORT));
