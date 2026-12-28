'use strict';
// Piece 62 scripted OpenAI-compatible provider for the desktop proof app. NOT a live model.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9360);
const LOG = '/tmp/p62_model.log';
const MODE = '/tmp/p62_model_mode';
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
    const messages = Array.isArray(obj.messages) ? obj.messages : [];
    const text = userText(messages);
    const mode = fs.existsSync(MODE) ? fs.readFileSync(MODE, 'utf8').trim() : 'normal';
    let out = 'I kept the answer short and plain.';
    if (text.includes('Tray proof')) {
      out = 'The tray run finished and the answer is 42.';
    } else if (text.includes('Needs you proof')) {
      out = 'I need you to pick a day before I book the visit.';
    } else if (text.includes('Interrupted proof')) {
      out = mode === 'finish' ? 'The retried run is done and the answer is 7.' : 'This slow answer should not be reached before quit.';
    }
    let delay = 0;
    if (text.includes('Tray proof') && mode !== 'fast') delay = 12000;
    if (text.includes('Interrupted proof') && mode !== 'finish') delay = 25000;
    log.push({ at: new Date().toISOString(), mode, delay, prompt: text.slice(0, 120), out });
    fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
    const finish = () => {
      if (obj.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
        const chunk = JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: out }, finish_reason: null }] });
        const done = JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
        res.write('data: ' + chunk + '\n\n');
        res.write('data: ' + done + '\n\n');
        res.write('data: [DONE]\n\n');
        res.end();
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(replyObj(out));
      }
    };
    if (req.destroyed || res.destroyed) return;
    if (delay > 0) setTimeout(finish, delay); else finish();
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p62 scripted model on ' + PORT));
