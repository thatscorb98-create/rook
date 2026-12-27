'use strict';
// Piece 54b Electron proof driver. Connects to the real desktop window on port 9337.
// Runs the real chat loop, renderer IPC, Agent.run and ToolRunner against a local proof model server.
const fs = require('fs');
const path = require('path');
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
    if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 700));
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
  const list = await (await fetch('http://127.0.0.1:9337/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}
async function main() {
  const cdp = await mainTarget();
  await sleep(800);
  const added = [];
  for (const p of [
    ['Helper', 'https://127.0.0.1:9443/helper/v1'],
    ['Slow', 'https://127.0.0.1:9443/slow/v1'],
    ['Fast', 'https://127.0.0.1:9443/fast/v1'],
  ]) {
    const r = await cdp.evalJs(`window.rook.modelsAddProvider({ name: ${JSON.stringify(p[0])}, baseUrl: ${JSON.stringify(p[1])}, model: 'proof', key: 'proof-key' })`);
    added.push(r);
  }
  rec('added three proof providers through real IPC', added.every((r) => r && r.ok), JSON.stringify(added.map((r) => r && r.ok)));
  await cdp.evalJs(`window.rook.modelsToggleProvider(${added[1].provider.id}, false)`);
  await cdp.evalJs(`window.rook.modelsToggleProvider(${added[2].provider.id}, false)`);
  await sleep(300);

  async function sendPrompt(text) {
    await cdp.evalJs(`(() => { const i = document.getElementById('input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return true; })()`);
  }
  async function snapshot() {
    return cdp.evalJs(`(() => {
      const bubbles = [...document.querySelectorAll('#messages .bubble-row.agent .bubble-text')].map((e) => e.textContent.trim());
      const steps = [...document.querySelectorAll('#messages .step-row')].map((e) => e.textContent.trim());
      return { bubbles, steps, busy: document.getElementById('sendBtn').disabled, input: document.getElementById('input').value };
    })()`);
  }
  async function waitFinal(needle, timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const s = await snapshot();
      if (s.bubbles.some((b) => b.includes(needle)) && !s.busy) return { ...s, elapsedMs: Date.now() - started };
      await sleep(250);
    }
    return { ...(await snapshot()), elapsedMs: Date.now() - started, timedOutWait: true };
  }

  // Run 1: model calls spawn_agent with no desktop team. The tool must return fallback guidance and the run must finish.
  await sendPrompt('Find 5 shops and split the work across helpers.');
  const r1 = await waitFinal('I could not use a helper', 12000);
  const r1Text = r1.bubbles.join('\n');
  const r1Steps = r1.steps.join('\n');
  rec('helper unavailable run ended with final answer', !r1.timedOutWait && r1Text.includes('I did the shop search myself'), `elapsed=${r1.elapsedMs}ms`);
  rec('helper step shows main bot does it itself', /That helper is not available\. The main bot does this part itself\./.test(r1Steps), r1Steps.slice(0, 260).replace(/\n/g, ' | '));
  rec('chat does not dead-end on helpers are not available here', !r1Text.includes('Error: helpers are not available here.'), '');
  await cdp.shot('helper-fallback-1280x800.png');

  // Run 2: first provider never answers. Model timeout must switch to the next provider and finish.
  await cdp.evalJs(`window.rook.modelsToggleProvider(${added[0].provider.id}, false)`);
  await cdp.evalJs(`window.rook.modelsToggleProvider(${added[1].provider.id}, true)`);
  await cdp.evalJs(`window.rook.modelsToggleProvider(${added[2].provider.id}, true)`);
  await sleep(300);
  await sendPrompt('Test the slow model timeout fallback.');
  const r2 = await waitFinal('I switched models after the first one was slow', 70000);
  const r2Text = r2.bubbles.join('\n');
  const r2Steps = r2.steps.join('\n');
  rec('hanging model timed out and fell back to final answer', !r2.timedOutWait && r2Text.includes('finished the answer'), `elapsed=${r2.elapsedMs}ms`);
  rec('model switch line says too slow to answer', /too slow to answer/i.test(r2Steps), r2Steps.slice(-220).replace(/\n/g, ' | '));
  rec('run ended and send button is enabled', !r2.busy, '');
  await cdp.shot('model-timeout-fallback-1280x800.png');

  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ results, run1: r1, run2: r2 }, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`GUI checks: ${results.length}, failed: ${failed}`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
