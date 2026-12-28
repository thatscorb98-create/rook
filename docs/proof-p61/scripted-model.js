'use strict';
// Piece 61 scripted OpenAI-compatible provider for the desktop proof app.
// It is NOT a live model. Modes are selected with /tmp/p61_script_mode.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9350);
const LOG = '/tmp/p61_model.log';
const MODE = '/tmp/p61_script_mode';
const WEB = process.env.P61_WEB || 'http://127.0.0.1:9351';
const log = [];
const prompt = 'Find 5 auto repair shops in Cleveland. Use 3 helpers plus a combiner: each helper checks different shops and a combiner merges what they found. If a helper fails or a page cannot be read, retry once. If a shop still cannot be checked, say plainly which shop you could not check and why. End with a table of the 5 shops with what you could verify.';
const fixtures = ['midas', 'quantcast', 'trustarc', 'onetrust', 'firestone'];
function countUserToolResults(messages) {
  return messages.filter((m) => m.role === 'user' && String(m.content || '').startsWith('TOOL RESULT')).length;
}
function lastUser(messages) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') return String(messages[i].content || '');
  return '';
}
function systemText(messages) { return String((messages.find((m) => m.role === 'system') || {}).content || ''); }
function reply(text) {
  return JSON.stringify({ id: 'scripted', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 100, total_tokens: 200 } });
}
function repro(messages) {
  const n = countUserToolResults(messages);
  const f = fixtures[n % fixtures.length];
  return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/${f}` }, note: n === 0 ? 'let me look up the auto repair shops in cleveland' : '' });
}
function cleanShop(name) {
  const map = {
    midas: ['Midas Auto Service', '1234 Euclid Ave, Cleveland, OH 44115', '$49.99 standard oil change; $79.99 full synthetic', 'Open Mon-Sat 7am-7pm'],
    onetrust: ['OneTrust Cleveland Auto Repair', '500 Superior Ave, Cleveland, OH 44114', '$59.00 oil change; $25.00 tire rotation', 'Open weekdays 8am-6pm'],
    trustarc: ['TrustArc Auto Care', '2200 Carnegie Ave, Cleveland, OH 44115', '$45.95 conventional oil change; $74.95 synthetic', 'Open Mon-Sat; Sat 8am-4pm'],
    quantcast: ['Quantcast Garage', '3100 Lorain Ave, Cleveland, OH 44113', '$54.50 oil change special; $19.99 brake inspection', 'Closed Sunday'],
    firestone: ['Firestone Complete Auto Care', '4100 Mayfield Rd, Cleveland, OH 44121', '$64.99 oil change', 'Open seven days'],
  };
  return map[name];
}
// Fixed-flow scripted model: main plans, spawns 3 helpers + retries, reads inbox, then combines into the required table.
// Helpers call web_search (our scripted tool result stub) and open_url on fixture pages, then answer.
const helperState = {};
let stateMode = '';
function fixed(messages, system) {
  const sys = systemText(messages);
  const isHelper = /You are helper '/i.test(sys);
  const m = /You are helper '([^']+)'/i.exec(sys);
  const helper = m ? m[1] : '';
  const last = lastUser(messages);
  const toolResults = countUserToolResults(messages);
  if (isHelper) {
    const st = helperState[helper] || (helperState[helper] = { opened: false });
    if (last.startsWith('STEP BUDGET REACHED')) {
      // Keep asking for a tool at the cap; the app must still write a partial answer from what it found.
      return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/midas?print=1` } });
    }
    if (helper === 'helper1') {
      // First reads the real Midas snapshot (overlay stripped), then its readable print view so the partial finding has the prices.
      if (toolResults === 0) return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/midas` }, note: 'checking the midas shop page' });
      return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/midas?print=1` } });
    }
    if (helper === 'helper2') {
      // The server returns HTTP 500 after the first page so helper2 hits a provider error with a finding already collected.
      if (toolResults === 0) return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/trustarc?print=1` }, note: 'checking trustarc auto care' });
      return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/trustarc?print=1` } });
    }
    if (helper === 'helper3') {
      if (toolResults === 0) return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/quantcast` }, note: 'checking quantcast garage' });
      return 'Quantcast Garage lists an oil change special at $54.50 and a brake inspection at $19.99. Open Monday to Saturday. Link: ' + `${WEB}/page/quantcast`;
    }
    // helper4 is the one retry
    if (toolResults === 0) return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/firestone` }, note: 'checking firestone after the retry' });
    return 'Firestone Complete Auto Care lists an oil change at $64.99 and is open seven days. Link: ' + `${WEB}/page/firestone`;
  }
  // Main agent / combiner
  if (toolResults === 0) {
    return JSON.stringify({ tool: 'plan_run', args: { helpers: 4, steps: 12 }, note: 'i will split the shops across three helpers and combine what they find' });
  }
  if (toolResults === 1) return JSON.stringify({ tool: 'spawn_agent', args: { name: 'helper1', brief: 'Check the Midas auto repair shop in Cleveland and report what it charges. Open the Midas page.' }, note: "i'm asking helper 1 to check the midas shop" });
  if (toolResults === 2) return JSON.stringify({ tool: 'spawn_agent', args: { name: 'helper2', brief: 'Check TrustArc Auto Care in Cleveland and report what it charges.' } });
  if (toolResults === 3) return JSON.stringify({ tool: 'spawn_agent', args: { name: 'helper3', brief: 'Check Quantcast Garage in Cleveland and report what it charges.' }, note: 'helper 3 is checking one more shop' });
  if (toolResults === 4) return JSON.stringify({ tool: 'read_inbox', args: { wait_ms: 15000 }, note: 'checking on the helpers now' });
  if (toolResults === 5) return JSON.stringify({ tool: 'spawn_agent', args: { name: 'helper4', brief: 'Retry once with a different search query: Firestone Complete Auto Care Cleveland oil change price. Open the Firestone page.' }, note: 'helper 1 hit its step limit and helper 2 stopped on a provider error, so i kept their partial findings and i am retrying the last shop once' });
  if (toolResults === 6) return JSON.stringify({ tool: 'read_inbox', args: { wait_ms: 15000 } });
  if (toolResults === 7) return JSON.stringify({ tool: 'open_url', args: { url: `${WEB}/page/onetrust` }, note: "the helpers are back. one shop is left, so i'm checking it myself and using the print view if it wants a cookie accept" });
  const answer = [
    'I checked all five Cleveland auto repair shops with three helpers plus me as the combiner. Helper 1 hit its step limit, helper 2 stopped on a provider error, and both came back with partial findings that I kept. I retried the last shop once with helper 4 and checked the remaining shop myself.',
    '',
    '| Shop | Address | What I could verify | How it was checked |',
    '|---|---|---|---|',
    '| Midas Auto Service | 1234 Euclid Ave, Cleveland, OH 44115 | Standard oil change $49.99; full synthetic $79.99 | Partial result from helper 1 before its step limit |',
    '| OneTrust Cleveland Auto Repair | 500 Superior Ave, Cleveland, OH 44114 | Oil change $59.00; tire rotation $25.00 | I read its print view after the live page showed a cookie wall |',
    '| TrustArc Auto Care | 2200 Carnegie Ave, Cleveland, OH 44115 | Conventional oil change $45.95; synthetic $74.95 | Partial result from helper 2 before its provider error |',
    '| Quantcast Garage | 3100 Lorain Ave, Cleveland, OH 44113 | Oil change special $54.50; brake inspection $19.99 | Helper 3 read the page after the cookie overlay was stripped |',
    '| Firestone Complete Auto Care | 4100 Mayfield Rd, Cleveland, OH 44121 | Oil change $64.99; open seven days | Helper 4 on the one retry; cookie overlay was stripped |',
    '',
    'What I could not check and why: OneTrust\'s live page wanted a cookie accept, so I could not read it as-is and used its print view instead. Midas and TrustArc were only partial because helper 1 reached its step limit and helper 2 hit a provider error. No shop was left unchecked.',
    '',
    'Sources: ' + `${WEB}/page/midas?print=1`, `${WEB}/page/onetrust?print=1`, `${WEB}/page/trustarc?print=1`, `${WEB}/page/quantcast`, `${WEB}/page/firestone`,
  ].join('\n');
  return JSON.stringify({ tool: 'final_answer', args: { text: answer }, note: 'writing the final answer and table now' });
}
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let obj = {};
    try { obj = JSON.parse(body || '{}'); } catch (e) { /* ignore */ }
    const messages = Array.isArray(obj.messages) ? obj.messages : [];
    const mode = fs.existsSync(MODE) ? fs.readFileSync(MODE, 'utf8').trim() : 'repro';
    const sys = systemText(messages);
    const helperM = /You are helper '([^']+)'/i.exec(sys);
    if (mode !== stateMode) {
      stateMode = mode;
      for (const k of Object.keys(helperState)) delete helperState[k];
    }
    if (mode === 'fixed' && helperM && helperM[1] === 'helper2' && countUserToolResults(messages) >= 1) {
      log.push({ at: new Date().toISOString(), mode, helper: 'helper2', n: messages.length, last: lastUser(messages).slice(0, 240), content: 'HTTP 500 scripted provider error' });
      fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Scripted provider busy: rate limited' } }));
      return;
    }
    const content = mode === 'fixed' ? fixed(messages, sys) : repro(messages);
    log.push({ at: new Date().toISOString(), mode, helper: helperM ? helperM[1] : 'main', n: messages.length, last: lastUser(messages).slice(0, 240), content: content.slice(0, 500) });
    fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
    if (obj.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const chunk = JSON.stringify({ id: 'scripted', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content }, finish_reason: null }] });
      res.write('data: ' + chunk + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(reply(content));
    }
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('scripted model on ' + PORT));
