'use strict';
// Piece 67 scripted OpenAI-compatible provider for the real Electron proof app. NOT a live model.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9375);
const LOG = '/tmp/p67_model.log';
const log = [];
const PAGES = process.env.P67_PAGES || 'http://127.0.0.1:9397/';

function parts(content) {
  if (typeof content === 'string') return { text: content, images: [] };
  const text = (content || []).filter((p) => p.type === 'text').map((p) => p.text || '').join('\n');
  const images = (content || []).filter((p) => p.type === 'image_url').map((p) => (p.image_url && p.image_url.url) || '');
  return { text, images };
}
const PLANS = {
  vault: {
    match: 'sign in to namecheap',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'namecheap-login.html' }, note: 'opening the namecheap sign in page' },
      { tool: 'read_page', args: {}, note: 'reading the namecheap sign in page' },
      { tool: 'vault_use', args: { query: 'Namecheap', username: 'corbin@example.com' }, note: 'signing in with your saved namecheap login' },
    ],
    final: 'I signed in to Namecheap as corbin@example.com using the saved login. The page shows Welcome back.',
  },
  vaultGet: {
    match: 'what saved login do you have',
    steps: [{ tool: 'vault_get', args: { query: 'Namecheap' }, note: 'checking the saved vault entry' }],
    final: 'I have one saved login for Namecheap as corbin@example.com. The secret stays hidden.',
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
  for (let i = taskIdx + 1; i < list.length; i++) {
    const m = list[i]; if (!m) continue;
    if (m.role === 'assistant') { const p = parts(m.content); if (/^\s*\{/.test(p.text)) step++; }
  }
  if (step < plan.steps.length) { const s = plan.steps[step]; return { out: JSON.stringify({ tool: s.tool, args: s.args, note: s.note }), plan: plan.match, step: step + 1, images: images.length }; }
  return { out: plan.final, plan: plan.match, step: step + 1, images: images.length };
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
    setTimeout(send, 200);
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p67 scripted model on ' + PORT));
