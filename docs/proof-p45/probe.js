'use strict';
// Piece 45 Electron proof driver. Connects to the running Electron window on port 9335.
const fs = require('fs');
const OUT = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect(port) {
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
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
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 700));
    return r.result ? r.result.value : undefined;
  };
  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  };
  const setBounds = async (width, height) => {
    await evalJs(`window.resizeTo(${width}, ${height}); true`);
    await sleep(900);
  };
  return { send, evalJs, shot, setBounds };
}
const results = [];
function rec(name, pass, detail) { results.push({ name, pass: !!pass, detail: detail || '' }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); }
(async () => {
  const c = await connect(9335);
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.evalJs('document.querySelector("#whatsNewClose") && !document.querySelector("#whatsNewWrap").classList.contains("hidden") && document.querySelector("#whatsNewClose").click(); true');
  await sleep(500);
  async function clickTab(name) {
    await c.evalJs(`document.querySelector('.tab-btn[data-view="${name}"]').click(); true`);
    await sleep(800);
  }
  async function overflow(sel) {
    return await c.evalJs(`(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      const bad = [];
      for (const el of document.querySelectorAll(${JSON.stringify(sel)})) {
        if (!vis(el) || el.closest('.hidden')) continue;
        const r = el.getBoundingClientRect();
        if (r.right > innerWidth + 1 || r.left < -1) bad.push((el.className || el.tagName) + ':' + Math.round(r.left) + '-' + Math.round(r.right));
      }
      return { w: innerWidth, h: innerHeight, docSW: document.documentElement.scrollWidth, bodySW: document.body.scrollWidth, bad: bad.slice(0, 10) };
    })()`);
  }
  function overlapsExpr(sel) {
    return `(() => {
      const els = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => {
        if (e.closest('.hidden')) return false;
        const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
      });
      const pairs = [];
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
          pairs.push((els[i].className || els[i].id) + ' vs ' + (els[j].className || els[j].id));
        }
      }
      return pairs.slice(0, 8);
    })()`;
  }

  await c.setBounds(1280, 800);
  await clickTab('hub-bots');
  // Create Scout so there is one shared-chain bot (Rook) and one bot with its own model.
  if (await c.evalJs('!document.querySelector("#newBotName")')) {
    await c.evalJs('document.querySelector("#hubBody .hub-new-bot").click(); true');
    await sleep(400);
  }
  await c.evalJs('(() => { const n=document.querySelector("#newBotName"); n.value="Scout"; n.dispatchEvent(new Event("input")); const j=document.querySelector("#newBotJob"); j.value="Research and page checks"; j.dispatchEvent(new Event("input")); return true; })()');
  await c.evalJs('([...document.querySelectorAll("#hubBody button")].find(b => b.textContent === "Create bot")).click(); true');
  await sleep(1000);
  const mem0 = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.memory()))()'));
  const scout = (mem0.bots || []).find((b) => b.name === 'Scout');
  rec('Scout created and starts on the shared chain', !!scout && scout.model === '', JSON.stringify(scout));

  await c.evalJs(`document.querySelector('[data-bot-settings="${scout.id}"]').click(); true`);
  await sleep(900);
  const modelUi = JSON.parse(await c.evalJs(`(() => {
    const sel = document.querySelector('#botSetModel');
    const card = sel && sel.closest('.card');
    return JSON.stringify({
      hasSel: !!sel,
      tag: sel && sel.tagName,
      options: sel ? [...sel.options].map(o => ({ value: o.value, text: o.textContent, selected: o.selected })) : [],
      help: card ? card.innerText : '',
      off: !!document.querySelector('#botSetModelOff'),
      inlineWarn: [...document.querySelectorAll('#botSettingsBody .p42-warn')].map(e => e.textContent),
    });
  })()`));
  rec('Bot Settings has a Model select after Notify me', modelUi.hasSel && modelUi.tag === 'SELECT', JSON.stringify(modelUi.options));
  rec('Model select lists Shared chain and each available model with the same words', modelUi.options[0].text === 'Use the shared chain' && modelUi.options.some((o) => o.value === 'gemini' && o.text.startsWith('Gemini — ')) && modelUi.options.some((o) => o.value === 'nvidia') && modelUi.options.some((o) => o.value === 'kitani') && modelUi.options[0].selected, JSON.stringify(modelUi.options));
  rec('Model help text matches the phone', modelUi.help.includes('This bot uses its own model for every reply and tool call. If it fails every retry, it falls back to the shared chain and says so.'), modelUi.help.replace(/\n/g, ' | ').slice(-220));

  // Pick NVIDIA (a model on the shared chain, chosen as Scout's own model) and save.
  await c.evalJs('(() => { const s=document.querySelector("#botSetModel"); s.value="nvidia"; s.dispatchEvent(new Event("change")); return true; })()');
  await c.evalJs('document.querySelector("#botSetSave").click(); true');
  await sleep(1200);
  const mem1 = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.memory()))()'));
  const scout1 = (mem1.bots || []).find((b) => b.name === 'Scout');
  const selected1 = await c.evalJs('document.querySelector("#botSetModel") ? document.querySelector("#botSetModel").value : ""');
  rec('Saving Scout keeps its own model (nvidia) and reloads selected', scout1 && scout1.model === 'nvidia' && selected1 === 'nvidia', JSON.stringify({ model: scout1 && scout1.model, selected1 }));
  await c.shot(OUT + '/bot-settings-scout-1280x800.png');
  let o = await overflow('#botSettingsBody .card, #botSettingsBody .hub-row, #botSettingsBody .primary-btn, #botSettingsBody select, .topbar-inner, .view-tabs');
  rec('Bot settings 1280x800 no horizontal overflow', o.bad.length === 0 && o.docSW <= 1281, JSON.stringify(o));
  let ov = await c.evalJs(overlapsExpr('#botSettingsBody .card, #botSettingsBody .hub-row, #botSettingsBody .hub-back, #botSettingsBody .hub-bot-head, .topbar-inner, .view-tabs'));
  rec('Bot settings 1280x800 no overlap', ov.length === 0, JSON.stringify(ov));

  // Models area shows which bots use which model.
  await clickTab('hub-ai');
  await c.evalJs('document.querySelector(\'#hubBody .hub-row[data-row="models"]\').click(); true');
  await sleep(1000);
  const modelsTxt = await c.evalJs('document.querySelector("#modelsBody").innerText');
  const modelsState = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.modelsGet()))()'));
  rec('Models screen shows Bots and their models with Shared chain: Rook', modelsTxt.includes('Bots and their models') && modelsTxt.includes('Shared chain: Rook'), modelsTxt.replace(/\n/g, ' | ').slice(0, 260));
  rec('Models screen shows Scout uses NVIDIA', /NVIDIA — [^:]+: Scout/.test(modelsTxt), modelsTxt.replace(/\n/g, ' | ').slice(0, 320));
  const nvItem = (modelsState.items || []).find((i) => i.provider === 'nvidia');
  rec('Models data marks NVIDIA usedBy Scout and usageLines match', !!nvItem && (nvItem.usedBy || []).includes('Scout') && (modelsState.usageLines || []).some((l) => l === 'Shared chain: Rook'), JSON.stringify({ usedBy: nvItem && nvItem.usedBy, usageLines: modelsState.usageLines }));
  rec('Models provider card shows Used by bots: Scout', modelsTxt.includes('Used by bots: Scout'), modelsTxt.split('\n').filter((l) => l.startsWith('Used by bots:')).join(' | '));
  await c.shot(OUT + '/models-usage-1280x800.png');
  o = await overflow('#modelsBody .card, #modelsBody .primary-btn, .topbar-inner, .view-tabs');
  rec('Models 1280x800 no horizontal overflow', o.bad.length === 0 && o.docSW <= 1281, JSON.stringify(o));

  // Stale synced choice: a saved custom provider missing on this device shows the plain warning and Save returns to shared.
  await c.evalJs(`(async()=>{ await window.rook.botUpdate(${scout.id}, { model: 'custom:99' }); return true; })()`);
  await sleep(300);
  await clickTab('hub-bots');
  await c.evalJs(`document.querySelector('[data-bot-settings="${scout.id}"]').click(); true`);
  await sleep(900);
  const missingUi = JSON.parse(await c.evalJs(`(() => {
    const sel = document.querySelector('#botSetModel');
    return JSON.stringify({
      value: sel ? sel.value : null,
      selectedText: sel && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : '',
      warn: [...document.querySelectorAll('#botSettingsBody .p42-warn')].map(e => e.textContent),
      text: document.querySelector('#botSettingsBody').innerText,
    });
  })()`));
  rec('Missing saved model shows plain warning and selects Shared chain', missingUi.warn.includes('Saved model is not available on this device. Using the shared chain.') && missingUi.value === '' && missingUi.selectedText === 'Use the shared chain', JSON.stringify({ value: missingUi.value, warn: missingUi.warn }));
  await c.shot(OUT + '/bot-settings-missing-model-1280x800.png');
  await c.evalJs('document.querySelector("#botSetSave").click(); true');
  await sleep(1200);
  const mem2 = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.memory()))()'));
  const scout2 = (mem2.bots || []).find((b) => b.name === 'Scout');
  rec('Save with missing model stores blank shared chain cleanly', !!scout2 && scout2.model === '', JSON.stringify({ model: scout2 && scout2.model }));
  // Put Scout back on NVIDIA for the 640 proof and Abliterated check.
  await c.evalJs(`(async()=>{ await window.rook.botUpdate(${scout.id}, { model: 'nvidia' }); return true; })()`);
  await sleep(300);
  await c.evalJs(`document.querySelector('[data-bot-settings="${scout.id}"]').click(); true`);
  await sleep(800);

  await c.setBounds(640, 800);
  const o640 = await overflow('#botSettingsBody .card, #botSettingsBody .hub-row, #botSettingsBody .primary-btn, #botSettingsBody select, .topbar-inner, .view-tabs');
  rec('Bot settings 640x800 no horizontal overflow', o640.bad.length === 0 && o640.docSW <= 641, JSON.stringify(o640));
  const ov640 = await c.evalJs(overlapsExpr('#botSettingsBody .card, #botSettingsBody .hub-row, #botSettingsBody .hub-back, #botSettingsBody .hub-bot-head, .topbar-inner, .view-tabs'));
  rec('Bot settings 640x800 no overlap', ov640.length === 0, JSON.stringify(ov640));
  await c.shot(OUT + '/bot-settings-scout-640x800.png');

  // Rook stays on the shared chain.
  const mem3 = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.memory()))()'));
  const rook = (mem3.bots || []).find((b) => Number(b.id) === 1);
  rec('Rook stays on the shared chain by default', !!rook && rook.model === '', JSON.stringify({ model: rook && rook.model }));

  // Abliterated: Models stays off like other pieces.
  await c.evalJs('document.querySelector("#abliBtn").click(); true');
  await sleep(900);
  const ab = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.modelsGet()))()'));
  rec('Abliterated Models is off with Models: off', ab.off === true && ab.line === 'Models: off', JSON.stringify({ off: ab.off, line: ab.line }));
  await clickTab('hub-bots');
  const ablTxt = await c.evalJs('document.querySelector("#hubBody").innerText');
  rec('Abliterated Bots hub stays off', /Bots are off in Abliterated mode/.test(ablTxt), ablTxt.replace(/\n/g, ' | ').slice(0, 160));
  await c.shot(OUT + '/bots-abliterated-640x800.png');
  await c.evalJs('document.querySelector("#normalBtn").click(); true');
  await sleep(700);

  fs.writeFileSync(OUT + '/gui-results.json', JSON.stringify(results, null, 2));
  const fails = results.filter((r) => !r.pass);
  console.log('SUMMARY checks=' + results.length + ' pass=' + (results.length - fails.length) + ' fail=' + fails.length);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR', e); fs.writeFileSync(OUT + '/gui-results.json', JSON.stringify(results.concat([{ name: 'probe error', pass: false, detail: String(e) }]), null, 2)); process.exit(2); });
