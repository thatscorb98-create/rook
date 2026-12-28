'use strict';
// Piece 66 scripted OpenAI-compatible provider for the real Electron proof app. NOT a live model.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9395);
const LOG = '/tmp/p66_model.log';
const log = [];
const PAGES = 'http://127.0.0.1:9396/';

function parts(content) {
  if (typeof content === 'string') return { text: content, images: [] };
  const text = (content || []).filter((p) => p.type === 'text').map((p) => p.text || '').join('\n');
  const images = (content || []).filter((p) => p.type === 'image_url').map((p) => (p.image_url && p.image_url.url) || '');
  return { text, images };
}

const PLANS = {
  dmv: {
    match: 'dmv appointment',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'form.html' }, note: 'opening the dmv page' },
      { tool: 'read_page', args: {}, note: 'reading the form fields' },
      { tool: 'type_into', args: { field: 'Name', text: 'Corbin' }, note: 'typing your name in the first box' },
      { tool: 'type_into', args: { field: 'Email', text: 'corbin@example.com' }, note: 'it wants your email next' },
      { tool: 'select_option', args: { field: 'State', option: 'Ohio' }, note: 'picking Ohio for the state' },
      { tool: 'toggle_checkbox', args: { field: 'I agree to the rules', checked: true }, note: "ticking that i agree to the rules" },
      { tool: 'click', args: { target: "Show today's slots" }, note: "checking today's slots" },
      { tool: 'read_page', args: {}, note: 'reading the updated page' },
    ],
    final: "I filled in the DMV form for Corbin (corbin@example.com), picked Ohio, ticked I agree to the rules, and checked the slots. Today's slots are 2:30 pm and 3:15 pm. I did not submit the form.",
  },
  missing: {
    match: 'missing email box',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'missing.html' }, note: 'opening the contact update page' },
      { tool: 'read_page', args: {}, note: 'reading what fields are on the page' },
      { tool: 'type_into', args: { field: 'Email', text: 'corbin@example.com' }, note: 'trying the email box' },
      { tool: 'read_page', args: {}, note: 'looking again at what is really there' },
    ],
    final: "I couldn't find the email box on that page, so I didn't type anything or guess where it was. The page only has a Name box.",
  },
  permit: {
    match: 'pay the permit',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'permit.html' }, note: 'opening the permit page' },
      { tool: 'read_page', args: {}, note: 'reading the permit form' },
      { tool: 'type_into', args: { field: 'Name', text: 'Corbin' }, note: 'typing your name in the name box' },
      { tool: 'type_into', args: { field: 'Email', text: 'corbin@example.com' }, note: 'typing your email in the email box' },
      { tool: 'click', args: { target: 'Pay $25' }, note: 'this one needs your yes first' },
    ],
    final: 'I typed your name and email, then paid the $25 permit fee after you approved it. The receipt is 1042.',
    deniedFinal: "You said no, so I didn't pay. Nothing was sent.",
  },
  deleteDraft: {
    match: 'delete the draft',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'permit.html' }, note: 'opening the permit page' },
      { tool: 'click', args: { target: 'Delete draft' }, note: 'this delete needs your yes first' },
    ],
    final: 'I deleted the draft after you approved it.',
    deniedFinal: "You said no, so I didn't delete the draft. Nothing was changed.",
  },
  signin: {
    match: 'log in to the portal',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'signin.html' }, note: 'opening the portal sign in page' },
      { tool: 'read_page', args: {}, note: 'reading the account page now' },
    ],
    final: 'Welcome back, Corbin. Your balance due is $0, and no visit is scheduled.',
  },
  screenshot: {
    match: 'take a screenshot of the form',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'form.html' }, note: 'opening the dmv page' },
      { tool: 'screenshot', args: {}, note: 'taking a fresh look at the page' },
    ],
    final: 'I looked at the fresh screenshot: it shows the DMV appointment form with Name and Email boxes and the Show today\'s slots button.',
    finalNoImage: 'I could not see a screenshot image, so I cannot describe the page from a picture.',
  },
  hours: {
    match: 'pickup hours',
    steps: [
      { tool: 'open_url', args: { url: PAGES + 'changing.html' }, note: 'opening the library card page' },
      { tool: 'read_page', args: {}, note: 'reading the library card page' },
      { tool: 'click', args: { target: 'Show pickup hours' }, note: "checking today's pickup hours" },
      { tool: 'read_page', args: {}, note: 'reading the page after the click' },
    ],
    final: 'The library is open today until 6 pm. The page changed after I tapped Show pickup hours and read the new text.',
  },
};

function pickPlan(task) {
  const t = String(task || '').toLowerCase();
  for (const key of Object.keys(PLANS)) if (t.includes(PLANS[key].match)) return PLANS[key];
  return null;
}

function decide(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let taskIdx = -1;
  let taskText = '';
  let images = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (!m || m.role !== 'user') continue;
    const p = parts(m.content);
    if (/^TOOL RESULT\b/i.test(p.text) || /^STEP BUDGET REACHED/i.test(p.text)) { if (!images.length && p.images.length) images = p.images; continue; }
    taskIdx = i;
    taskText = p.text;
    if (p.images.length) images = p.images;
    break;
  }
  const plan = pickPlan(taskText);
  if (!plan) return { out: 'I read the message.', plan: 'none', step: 0, images: images.length };
  let step = 0;
  let denied = false;
  for (let i = taskIdx + 1; i < list.length; i++) {
    const m = list[i];
    if (!m) continue;
    if (m.role === 'assistant') {
      const p = parts(m.content);
      if (/^\s*\{/.test(p.text)) step++;
    }
    if (m.role === 'user') {
      const p = parts(m.content);
      if (/Denied:|cancelled/i.test(p.text)) denied = true;
      if (p.images.length) images = p.images;
    }
  }
  if (step < plan.steps.length) {
    const s = plan.steps[step];
    return { out: JSON.stringify({ tool: s.tool, args: s.args, note: s.note }), plan: plan.match, step: step + 1, images: images.length };
  }
  let final = plan.final;
  if (plan.match === 'delete the draft' && denied) final = plan.deniedFinal;
  if (plan.match === 'pay the permit' && denied) final = plan.deniedFinal;
  if (plan.match === 'take a screenshot of the form' && !images.length) final = plan.finalNoImage;
  return { out: final, plan: plan.match, step: step + 1, images: images.length };
}

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let obj = {};
    try { obj = JSON.parse(body || '{}'); } catch (e) {}
    const d = decide(Array.isArray(obj.messages) ? obj.messages : []);
    const rec = { at: new Date().toISOString(), url: req.url, model: obj.model || '', plan: d.plan, step: d.step, images: d.images, out: d.out.slice(0, 240) };
    log.push(rec);
    fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
    if (req.destroyed || res.destroyed) return;
    const send = () => {
      if (obj.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
        res.write('data: ' + JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: d.out }, finish_reason: null }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
        res.write('data: [DONE]\n\n');
        res.end();
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id: 'scripted', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: d.out }, finish_reason: 'stop' }] }));
      }
    };
    setTimeout(send, 250);
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p66 scripted model on ' + PORT));
