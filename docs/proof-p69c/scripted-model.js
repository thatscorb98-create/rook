'use strict';
// Piece 69c proof scripted model. No live model is called. It emits plain prose replies like the real
// model did in Corbin's reports, including raw OFFER_SKILL and raw make_image({...}) text.
const http = require('http');
const fs = require('fs');
const LOG = '/tmp/p69c_model_log.json';
let log = [];
const PORT = 9586;

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (p && (p.text || p.content)) || '').join('\n');
  return String(content || '');
}

function decide(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let task = '';
  let sawToolResult = false;
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]; if (!m || m.role !== 'user') continue;
    const t = textOf(m.content).trim();
    if (/^TOOL RESULT\b/i.test(t)) { sawToolResult = true; continue; }
    if (!task) task = t;
  }
  const low = task.toLowerCase();
  if (/fedex|postage|generate a picture/.test(low)) {
    if (sawToolResult) {
      if (/fails/i.test(low)) return 'The picture did not work.';
      return 'Here is the FedEx postage label.';
    }
    return 'done\nmake_image({ "prompt": "a realistic shipping postage label for FedEx with barcode, tracking number, sender and recipient addresses, high detail" })';
  }
  if (/fail.*picture|picture.*fail/.test(low)) {
    if (sawToolResult) return 'The picture did not work.';
    return 'done\nmake_image({ "prompt": "a label that fails" })';
  }
  if (/clear|browser cache|steps/.test(low)) {
    return '1. Open Settings.\n2. Choose Privacy and security.\n3. Select Clear browsing data.\n4. Pick Cached images and files, then choose Clear data.\nOFFER_SKILL: yes';
  }
  return 'The capital of France is Paris.';
}

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let obj = {};
    try { obj = JSON.parse(body || '{}'); } catch (e) {}
    const out = decide(Array.isArray(obj.messages) ? obj.messages : []);
    const rec = { at: new Date().toISOString(), url: req.url, out: out.slice(0, 300) };
    log.push(rec);
    try { fs.writeFileSync(LOG, JSON.stringify(log, null, 2)); } catch (e) {}
    if (req.destroyed || res.destroyed) return;
    const send = () => {
      if (obj.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
        res.write('data: ' + JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: out }, finish_reason: null }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
        res.write('data: [DONE]\n\n'); res.end();
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id: 'scripted', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: out }, finish_reason: 'stop' }] }));
      }
    };
    setTimeout(send, 120);
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p69c scripted model on ' + PORT));
