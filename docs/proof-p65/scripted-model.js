'use strict';
// Piece 65 scripted OpenAI-compatible provider for the real Electron proof app. NOT a live model.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9395);
const LOG = '/tmp/p65_model.log';
const log = [];
function userContent(messages) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') return messages[i].content;
  return '';
}
function parts(content) {
  if (typeof content === 'string') return { text: content, images: [] };
  const text = (content || []).filter((p) => p.type === 'text').map((p) => p.text || '').join('\n');
  const images = (content || []).filter((p) => p.type === 'image_url').map((p) => (p.image_url && p.image_url.url) || '');
  return { text, images };
}
function replyFor(text, images) {
  const t = text.toLowerCase();
  if (images.length) {
    if (t.includes('scanned')) return `I looked at the scanned page picture. Page 1 has no text layer, only the image (${images.length} page picture received).`;
    if (t.includes('picture') || t.includes('photo') || t.includes('image')) return `I looked at the picture you sent: it is a dark app screenshot with Rook's chat in it (${images.length} picture received).`;
    return `I looked at the ${images.length} attached page picture(s).`;
  }
  if (text.includes('Revenue was 42 thousand dollars')) return 'I read the report: revenue was 42 thousand dollars, office rent was 9 thousand, we gained 120 new customers, and next quarter looks calm and steady.';
  if (text.includes('two bagels')) return 'You need two bagels, coffee beans and oat milk.';
  return 'I read the message.';
}
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let obj = {};
    try { obj = JSON.parse(body || '{}'); } catch (e) {}
    const raw = userContent(Array.isArray(obj.messages) ? obj.messages : []);
    const { text, images } = parts(raw);
    const out = replyFor(text, images);
    const rec = {
      at: new Date().toISOString(), url: req.url, model: obj.model || '',
      images: images.length, imageBytes: images.reduce((n, u) => n + u.length, 0),
      promptHasReportText: text.includes('Revenue was 42 thousand dollars'),
      promptHasAllPages: ['Revenue was 42 thousand dollars', 'Office rent was 9 thousand dollars', 'We gained 120 new customers', 'Next quarter looks calm and steady'].every((x) => text.includes(x)),
      promptStart: text.slice(0, 180), out,
    };
    log.push(rec);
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
      res.end(JSON.stringify({ id: 'scripted', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: out }, finish_reason: 'stop' }] }));
    }
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p65 scripted model on ' + PORT));
