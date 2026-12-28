'use strict';
// Piece 68 scripted OpenAI-compatible provider for the real Electron proof app. NOT a live model.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9475);
const LOG = '/tmp/p68_model.log';
const log = [];
const PAGES = process.env.P68_PAGES || 'http://127.0.0.1:9477/';

function parts(content) {
  if (typeof content === 'string') return { text: content, images: [] };
  const text = (content || []).filter((p) => p.type === 'text').map((p) => p.text || '').join('\n');
  const images = (content || []).filter((p) => p.type === 'image_url').map((p) => (p.image_url && p.image_url.url) || '');
  return { text, images };
}
const PLANS = {
  booking: {
    match: 'book a repair slot at harbor bicycle works',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'booking.html' }, note: 'opening the harbor bicycle works booking page' },
      { tool: 'read_page', args: {}, note: 'reading the booking form' },
      { tool: 'booking_fill', args: {}, note: 'filling the booking form from my details' },
      { tool: 'click', args: { target: 'Book now' }, note: 'booking the repair slot after approval' },
    ],
    final: 'I booked the repair slot at Harbor Bicycle Works after your approval. The page confirms it is booked.',
    denied: 'You said no, so I didn\'t book that.',
  },
  payment: {
    match: 'pay for the weekly grocery box at cedar lane market',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'payment.html' }, note: 'opening the cedar lane market payment page' },
      { tool: 'read_page', args: {}, note: 'reading the payment page' },
      { tool: 'payment_use', args: {}, note: 'preparing the payment after approval' },
    ],
    final: 'I filled the payment details (hidden) after your approval. The final Pay now button is still yours to press.',
    denied: 'You said no, so I didn\'t fill the card.',
    noCard: 'no payment card saved. I stopped and left the payment page open for you to pay yourself.',
  },
};
function pickPlan(task) {
  const t = String(task || '').toLowerCase();
  for (const key of Object.keys(PLANS)) if (t.includes(PLANS[key].match)) return PLANS[key];
  return null;
}
function decide(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let taskIdx = -1; let taskText = ''; let images = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]; if (!m || m.role !== 'user') continue;
    const p = parts(m.content);
    if (/^TOOL RESULT\b/i.test(p.text) || /^STEP BUDGET REACHED/i.test(p.text)) { if (!images.length && p.images.length) images = p.images; continue; }
    taskIdx = i; taskText = p.text; if (p.images.length) images = p.images; break;
  }
  const plan = pickPlan(taskText);
  if (!plan) return { out: 'I read the message.', plan: 'none', step: 0, images: images.length };
  let step = 0;
  let lastTool = '';
  for (let i = taskIdx + 1; i < list.length; i++) {
    const m = list[i]; if (!m) continue;
    if (m.role === 'assistant') { const p = parts(m.content); if (/^\s*\{/.test(p.text)) step++; }
    if (m.role === 'user') {
      const p = parts(m.content);
      if (/^TOOL RESULT\b/i.test(p.text)) lastTool = p.text;
    }
  }
  if (step < plan.steps.length) { const s = plan.steps[step]; return { out: JSON.stringify({ tool: s.tool, args: s.args, note: s.note }), plan: plan.match, step: step + 1, images: images.length }; }
  let final = plan.final;
  if (plan.match === 'book a repair slot at harbor bicycle works' && lastTool.includes('You said no, so I didn\'t book that.')) final = plan.denied;
  if (plan.match === 'pay for the weekly grocery box at cedar lane market' && lastTool.includes('no payment card saved')) final = plan.noCard;
  return { out: final, plan: plan.match, step: step + 1, images: images.length };
}
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let obj = {}; try { obj = JSON.parse(body || '{}'); } catch (e) {}
    const d = decide(Array.isArray(obj.messages) ? obj.messages : []);
    const rec = { at: new Date().toISOString(), url: req.url, plan: d.plan, step: d.step, out: d.out.slice(0, 240) };
    log.push(rec); fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
    if (req.destroyed || res.destroyed) return;
    const send = () => {
      if (obj.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
        res.write('data: ' + JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: d.out }, finish_reason: null }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
        res.write('data: [DONE]\n\n'); res.end();
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id: 'scripted', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: d.out }, finish_reason: 'stop' }] }));
      }
    };
    setTimeout(send, 150);
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p68 scripted model on ' + PORT));
