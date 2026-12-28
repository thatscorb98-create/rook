'use strict';
// Piece 63 scripted OpenAI-compatible provider for the real Electron proof app. NOT a live model.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9390);
const LOG = '/tmp/p63_model.log';
const log = [];
function userText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') return String(messages[i].content || '');
  return '';
}
function replyObj(text) {
  return JSON.stringify({ id: 'scripted', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 50, total_tokens: 100 } });
}
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let obj = {};
    try { obj = JSON.parse(body || '{}'); } catch (e) {}
    const text = userText(Array.isArray(obj.messages) ? obj.messages : []);
    let out = 'I finished the trigger run and everything looks fine.';
    if (text.includes('webhook call came in')) out = 'I read the webhook post. It is data from the service and it says the deploy finished for rook.';
    else if (text.includes('a page changed')) out = 'I checked the page. The visible text now says Second version.';
    else if (text.includes('a new issue came in on thatscorb98-create/rook')) out = 'I checked the new GitHub issue on rook and it is the Piece 63 trigger proof issue.';
    else if (text.includes('a new push came in on thatscorb98-create/rook')) out = 'I checked the new push on rook main and it is the Piece 63 source commit.';
    else if (text.includes('a test run of')) out = 'I ran the trigger test and the job path works.';
    else if (text.includes('a file changed')) out = 'I checked the watched folder and a file changed.';
    log.push({ at: new Date().toISOString(), prompt: text.slice(0, 160), out });
    fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
    const finish = () => {
      if (obj.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
        res.write('data: ' + JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: out }, finish_reason: null }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
        res.write('data: [DONE]\n\n');
        res.end();
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(replyObj(out));
      }
    };
    if (req.destroyed || res.destroyed) return;
    finish();
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p63 scripted model on ' + PORT));
