'use strict';
// Piece 57 Electron proof driver. Connects to the real desktop window on port 9339.
// Uses the real renderer event handler (handleEvent) and real shared Steps.planNotes wording.
const fs = require('fs');
const path = require('path');
const Steps = require('../../desktop/src/lib/steps');
const OUT = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function rec(name, pass, detail) {
  results.push({ name, pass: !!pass, detail: detail || '' });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
}
async function connectTo(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 1200));
    return r.result ? r.result.value : undefined;
  };
  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, 'base64'));
    return file;
  };
  return { send, evalJs, shot };
}
async function mainTarget() {
  const list = await (await fetch('http://127.0.0.1:9339/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}
async function setSize(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
}
async function reset(cdp) {
  await cdp.evalJs(`(() => { document.getElementById('messages').innerHTML = ''; document.getElementById('whatsNewWrap')?.classList.add('hidden'); return true; })()`);
  await sleep(100);
}
function emit(cdp, ev) {
  return cdp.evalJs(`(() => { handleEvent(${JSON.stringify(ev)}); return true; })()`);
}
async function emitStep(cdp, label, note, raw, state, endNote) {
  await emit(cdp, { type: 'step', label, state: 'running', note: note || '', raw });
  await sleep(60);
  if (state === 'done' || state === 'failed') {
    await emit(cdp, { type: 'step', label, state, note: endNote != null ? endNote : note, raw, text: state === 'failed' ? 'Error: page would not load' : 'Done', rawResult: 'x' });
    await sleep(60);
  }
}
async function main() {
  const cdp = await mainTarget();
  await sleep(800);
  await setSize(cdp, 1280, 800);
  await reset(cdp);

  // Realistic multi-helper job. Notes come from the same shared Steps.planNotes used by the app.
  const rawCalls = [
    { tool: 'spawn_agent', args: { name: 'helper1', brief: 'look up 10 auto repair shops around cleveland' } },
    { tool: 'spawn_agent', args: { name: 'helper2', brief: 'check the opening hours' } },
    { tool: 'read_inbox', args: { wait_ms: 15000 } },
    { tool: 'read_inbox', args: { wait_ms: 15000 } },
    { tool: 'make_file', args: { name: 'cleveland-auto-shops.md', format: 'md', content: 'shops' } },
  ];
  const stepPlan = Steps.planNotes([
    { call: { name: 'spawn_agent', args: rawCalls[0].args }, text: 'Helper started' },
    { call: { name: 'spawn_agent', args: rawCalls[1].args }, text: 'Helper started' },
    { call: { name: 'read_inbox', args: rawCalls[2].args }, text: 'From helper1: six of the ten shops have a weak or missing website.' },
    { call: { name: 'read_inbox', args: rawCalls[3].args }, text: 'From helper2: two of them are closed on sundays.' },
    { call: { name: 'make_file', args: rawCalls[4].args }, text: 'Saved' },
  ]);
  const notes = stepPlan.map((p) => p.note);
  rec('shared note plan narrated the multi-helper run', notes.length === 5 && notes.every((n) => n && !/delegat|\{|\}|https?:\/\//i.test(n)), JSON.stringify(notes));

  await emit(cdp, { type: 'user', text: 'find 10 auto repair shops around cleveland with a weak website and check their hours' });
  const labels = ['Asking Helper 1 to look up 10 auto repair shops around cleveland', 'Asking Helper 2 to check the opening hours', 'Waiting for the team', 'Waiting for the team', 'Writing the file cleveland-auto-shops.md'];
  for (let i = 0; i < 4; i++) {
    await emitStep(cdp, labels[i], notes[i], JSON.stringify(rawCalls[i]), 'done', notes[i]);
  }
  // Leave the last note running so the quiet working marker is visible in the run screenshot.
  await emitStep(cdp, labels[4], notes[4], JSON.stringify(rawCalls[4]), 'running');
  await sleep(200);
  const running = await cdp.evalJs(`(() => ({ working: document.querySelectorAll('.step-row.running .note-working').length, notes: [...document.querySelectorAll('.note-text')].map((n) => n.textContent), avatars: document.querySelectorAll('.note-avatar').length }))()`);
  rec('run shows notes under bot avatar with working marker', running.working === 1 && running.avatars === 5 && JSON.stringify(running.notes) === JSON.stringify(notes), JSON.stringify(running));
  await cdp.shot('run-1280x800.png');
  await setSize(cdp, 640, 800);
  await cdp.shot('run-640x800.png');
  await setSize(cdp, 1280, 800);

  await emit(cdp, { type: 'step', label: labels[4], state: 'done', note: notes[4], raw: JSON.stringify(rawCalls[4]), text: 'Saved', rawResult: 'ok' });
  const finalText = [
    'here are the 10 shops, with the 6 that need a better site first.',
    '',
    '| Shop | Hours | Website |',
    '| --- | --- | --- |',
    '| Alpha Auto | Mon-Fri 8-5 | weak site |',
    '| Beta Repair | Closed Sundays | no site |',
    '| Gamma Garage | Mon-Sat 9-6 | slow site |',
    '',
    'helper 1 found six weak sites and helper 2 says two shops are closed on sundays.',
  ].join('\n');
  await emit(cdp, { type: 'final', text: finalText, offer: false, meta: { job: 'shops', steps: labels } });
  await sleep(250);
  const dom = await cdp.evalJs(`(() => {
    const m = document.getElementById('messages');
    const visible = m.innerText;
    const table = m.querySelector('.agent-bubble table, .agent-bubble .md-table');
    const firstRow = m.querySelector('.step-row');
    const rawPre = firstRow ? firstRow.querySelector('.note-raw') : null;
    return {
      text: visible,
      table: !!table,
      rows: table ? table.querySelectorAll('tr').length : 0,
      rawDefault: rawPre ? rawPre.textContent : 'NO_RAW',
      rawHidden: rawPre ? rawPre.classList.contains('hidden') : false,
      rawBtn: m.querySelector('.note-raw-btn')?.textContent || '',
      showCommand: visible.includes('Show command'),
      finalText: m.querySelector('.agent-bubble')?.innerText || '',
    };
  })()`);
  const machineHit = /[{}]|spawn_agent|read_inbox|make_file|https?:\/\/|\bargs\b/i.test(dom.text);
  const delegatHit = /delegat/i.test(dom.text);
  rec('final answer answers first and keeps markdown table', /^here are the 10 shops/.test(dom.finalText) && dom.table && dom.rows === 4, 'table=' + dom.table + ' rows=' + dom.rows);
  rec('default DOM has zero machine text and no delegat', !machineHit && !delegatHit && !dom.showCommand, JSON.stringify({ machine: machineHit, delegat: delegatHit, showCommand: dom.showCommand }));
  rec('raw view starts closed with empty text and a tiny ... control', dom.rawDefault === '' && dom.rawHidden && dom.rawBtn === '...', JSON.stringify({ rawDefault: dom.rawDefault, hidden: dom.rawHidden, btn: dom.rawBtn }));
  await setSize(cdp, 1280, 800);
  await cdp.shot('final-1280x800.png');
  await setSize(cdp, 640, 800);
  await cdp.shot('final-640x800.png');
  await setSize(cdp, 1280, 800);

  // Expand raw on the first note.
  const rawCheck = await cdp.evalJs(`(() => {
    const rows = [...document.querySelectorAll('.step-row')];
    const first = rows[0];
    const second = rows[1];
    first.querySelector('.note-raw-btn').click();
    const pre = first.querySelector('.note-raw');
    const afterOpen = { visible: !pre.classList.contains('hidden'), text: pre.textContent, userSelect: getComputedStyle(pre).userSelect, secondHidden: second.querySelector('.note-raw').classList.contains('hidden') };
    return afterOpen;
  })()`);
  let expectedRaw = '';
  try { expectedRaw = JSON.stringify(JSON.parse(rawCheck.text)); } catch (e) { expectedRaw = ''; }
  rec('raw view opens the real copyable call and state stays per step', rawCheck.visible && expectedRaw === JSON.stringify(rawCalls[0]) && rawCheck.userSelect === 'text' && rawCheck.secondHidden, JSON.stringify(rawCheck));
  await cdp.evalJs(`window.scrollTo(0, 0); document.getElementById('chatScroll').scrollTop = 0; true`);
  await sleep(150);
  await cdp.shot('raw-1280x800.png');
  await setSize(cdp, 640, 800);
  await cdp.shot('raw-640x800.png');
  await setSize(cdp, 1280, 800);
  // Close it again and check it collapses.
  const closed = await cdp.evalJs(`(() => { const first = document.querySelector('.step-row'); first.querySelector('.note-raw-btn').click(); const pre = first.querySelector('.note-raw'); return { hidden: pre.classList.contains('hidden'), text: pre.textContent }; })()`);
  rec('raw view closes again', closed.hidden === true, JSON.stringify(closed));

  // Failure run: plain sentence plus partial result, no stack trace or code block.
  await reset(cdp);
  await emit(cdp, { type: 'user', text: 'finish checking every shop site' });
  const failRaw = JSON.stringify({ tool: 'open_url', args: { url: 'https://example.com/broken-shop' } });
  await emitStep(cdp, 'Opening example.com broken shop', 'let me open the last shop site', failRaw, 'failed', "that hit a wall, so i'm trying another way");
  const partialText = [
    'i could not finish the full list because the last shop site would not load. here are the 10 shops i already found.',
    '',
    '| Shop | Hours | Website |',
    '| --- | --- | --- |',
    '| Alpha Auto | Mon-Fri 8-5 | weak site |',
    '| Beta Repair | Closed Sundays | no site |',
  ].join('\n');
  await emit(cdp, { type: 'final', text: partialText, offer: false, meta: { job: 'shops', steps: ['Opening example.com broken shop'] } });
  await sleep(250);
  const failDom = await cdp.evalJs(`(() => {
    const m = document.getElementById('messages');
    const text = m.innerText;
    return {
      text,
      failedNote: m.querySelector('.step-row.failed .note-text')?.textContent || '',
      partial: m.querySelector('.agent-bubble')?.innerText || '',
      table: !!m.querySelector('.agent-bubble table, .agent-bubble .md-table'),
    };
  })()`);
  const failBad = /Tool output|Step 4 complete|Run finished|stack trace|Error:|The step |delegat/i.test(failDom.text);
  rec('failed step reads as plain sentence plus partial result', failDom.failedNote === "that hit a wall, so i'm trying another way" && /Alpha Auto/.test(failDom.partial) && failDom.table && !failBad, JSON.stringify({ failedNote: failDom.failedNote, bad: failBad }));
  await cdp.shot('failure-1280x800.png');
  await setSize(cdp, 640, 800);
  await cdp.shot('failure-640x800.png');
  await setSize(cdp, 1280, 800);

  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ results, checks: results.length, failed: results.filter((r) => !r.pass).length }, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`SUMMARY ${results.length} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
