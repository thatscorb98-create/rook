'use strict';
// Piece 64 scripted OpenAI-compatible provider for the real Electron proof app. NOT a live model.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9391);
const LOG = '/tmp/p64_model.log';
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
    let out = 'I checked and everything is ready for your day.';
    if (text.toLowerCase().includes('check the leads')) out = 'Three new leads are ready for you: Acme, Northside and Harbor. I put them in one short list.';
    log.push({ at: new Date().toISOString(), prompt: text.slice(0, 200), out });
    fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
    if (req.destroyed || res.destroyed) return;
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
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p64 scripted model on ' + PORT));
