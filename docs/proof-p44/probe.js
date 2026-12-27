'use strict';
// Piece 44 Electron proof driver. Connects to the running Electron window on port 9334.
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
  const c = await connect(9334);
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
  async function activeTab() {
    return await c.evalJs('(document.querySelector(".tab-btn.active") || {}).dataset ? document.querySelector(".tab-btn.active").dataset.view : ""');
  }
  async function hubText() {
    return await c.evalJs('document.querySelector("#hubBody").innerText');
  }
  async function visibleView() {
    return await c.evalJs('([...document.querySelectorAll(".view")].find(v => !v.classList.contains("hidden")) || {}).id || ""');
  }

  await c.setBounds(1280, 800);
  let sz = JSON.parse(await c.evalJs('JSON.stringify({w:innerWidth,h:innerHeight})'));
  rec('1280x800 window', sz.w === 1280 && sz.h === 800, JSON.stringify(sz));
  const tabs = JSON.parse(await c.evalJs('JSON.stringify([...document.querySelectorAll(".tab-btn")].map(b => b.textContent.trim()))'));
  rec('Top tabs are Chat, Bots, AI, Computer, Apps, Automations, Approvals, Settings', tabs.join(',') === 'Chat,Bots,AI,Computer,Apps,Automations,Approvals,Settings', tabs.join(','));
  const accentNormal = await c.evalJs('getComputedStyle(document.body).getPropertyValue("--accent-top").trim()');
  rec('Normal accent is black-blue', accentNormal.toUpperCase() === '#2E9BFF', accentNormal);

  const areas = [
    { key: 'bots', title: 'Bots', texts: ['New bot', 'Group chats'] },
    { key: 'ai', title: 'AI', texts: ['Models', 'Test models', 'Last calls', 'Add your own provider'] },
    { key: 'computer', title: 'Computer', texts: ['Browser card control', 'Vault', 'My email', 'Library', 'Files'] },
    { key: 'apps', title: 'Apps', texts: ['Connected apps', 'MCP server URL'] },
    { key: 'automations', title: 'Automations', texts: ['Schedules and timers', 'Triggers', 'Workflows', 'Group lead check-in'] },
    { key: 'approvals', title: 'Approvals', texts: ['Approval cards', 'Auto Review rules', 'Run log'] },
    { key: 'settings', title: 'Settings', texts: ['Look and Abliterated', "Updates and What's new", 'Sync', 'Data and wipe', 'All app settings'] },
  ];
  const allOverflowSel = '#hubBody .hub-row, #hubBody .hub-bot-card, #hubBody .card, #hubBody .primary-btn, #botSettingsBody .hub-row, #botSettingsBody .card, #botSettingsBody .primary-btn, #botSettingsBody .bot-color-chip, .view-tabs, .topbar-inner, .subbar-inner';
  for (const a of areas) {
    await clickTab('hub-' + a.key);
    const txt = await hubText();
    rec(a.title + ' hub title and rows', txt.includes(a.title) && a.texts.every((t) => txt.includes(t)), txt.replace(/\n/g, ' | ').slice(0, 260));
    const o = await overflow(allOverflowSel);
    rec(a.title + ' hub 1280x800 no horizontal overflow', o.bad.length === 0 && o.docSW <= 1281, JSON.stringify(o));
    const ov = await c.evalJs(overlapsExpr('#hubBody .hub-row, #hubBody .hub-bot-card, #hubBody .hub-new-bot, #hubBody .page-section-title, .topbar-inner, .view-tabs'));
    rec(a.title + ' hub 1280x800 no overlap', ov.length === 0, JSON.stringify(ov));
    await c.shot(OUT + '/' + a.key + '-1280x800.png');
  }

  // Bots: create a bot through the UI, then open its one settings page.
  await clickTab('hub-bots');
  if (await c.evalJs('!document.querySelector("#newBotName")')) {
    await c.evalJs('document.querySelector("#hubBody .hub-new-bot").click(); true');
    await sleep(400);
  }
  await c.evalJs('(() => { const n=document.querySelector("#newBotName"); n.value="Scout"; n.dispatchEvent(new Event("input")); const j=document.querySelector("#newBotJob"); j.value="Research and page checks"; j.dispatchEvent(new Event("input")); return true; })()');
  await sleep(200);
  await c.shot(OUT + '/bots-new-form-1280x800.png');
  await c.evalJs('([...document.querySelectorAll("#hubBody button")].find(b => b.textContent === "Create bot")).click(); true');
  await sleep(1000);
  let txt = await hubText();
  rec('New bot created through Bots hub', /Scout/.test(txt) && /Created Scout/.test(txt) && /Research and page checks/.test(txt), txt.replace(/\n/g, ' | ').slice(0, 300));
  await c.shot(OUT + '/bots-list-1280x800.png');
  await c.evalJs('document.querySelector(\'[data-bot-settings="2"]\').click(); true');
  await sleep(900);
  let bodyTxt = await c.evalJs('document.querySelector("#botSettingsBody").innerText');
  rec('Bot settings page opened for Scout', /Scout/.test(bodyTxt) && /Instructions/.test(bodyTxt) && /Save bot/.test(bodyTxt), bodyTxt.replace(/\n/g, ' | ').slice(0, 260));
  for (const word of ['Instructions', 'Model', 'Memory', 'Skills', 'Working folder and Library', 'Pages', 'Apps it can use', 'Vault access', 'Notify me', 'Chat with this bot']) {
    rec('Bot page holds ' + word, bodyTxt.includes(word));
  }
  await c.evalJs('(() => { const j=document.querySelector("#botSetJob"); j.value="Research, pages and briefs"; j.dispatchEvent(new Event("input")); const c=document.querySelector(\'#botSettingsBody .bot-color-chip[data-color="teal"]\'); if (c) c.click(); const n=document.querySelector("#botSetNotify"); if (n.checked) n.click(); return true; })()');
  await c.evalJs('document.querySelector("#botSetSave").click(); true');
  await sleep(1200);
  const mem = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.memory()))()'));
  const scout = (mem.bots || []).find((b) => b.name === 'Scout');
  rec('Bot settings Save updates job, colour and notify', !!scout && scout.job === 'Research, pages and briefs' && scout.color === 'teal' && scout.notify === false, JSON.stringify(scout));
  const bodyTxt2 = await c.evalJs('document.querySelector("#botSettingsBody").innerText');
  const notifyChecked = await c.evalJs('document.querySelector("#botSetNotify").checked');
  rec('Bot page shows Saved and off notify', /Saved\./.test(bodyTxt2) && notifyChecked === false, 'notifyChecked=' + notifyChecked + ' txt=' + bodyTxt2.replace(/\n/g, ' | ').slice(0, 200));
  const oBot = await overflow(allOverflowSel);
  rec('Bot settings 1280x800 no horizontal overflow', oBot.bad.length === 0 && oBot.docSW <= 1281, JSON.stringify(oBot));
  const ovBot = await c.evalJs(overlapsExpr('#botSettingsBody .card, #botSettingsBody .hub-row, #botSettingsBody .hub-back, #botSettingsBody .hub-bot-head, .topbar-inner, .view-tabs'));
  rec('Bot settings 1280x800 no overlap', ovBot.length === 0, JSON.stringify(ovBot));
  await c.shot(OUT + '/bot-settings-1280x800.png');

  // Bot page links open real old screens and keep the Bots tab active.
  await c.evalJs('document.querySelector(\'#botSettingsBody .hub-row[data-row="memory"]\').click(); true');
  await sleep(700);
  rec('Bot page Memory opens memory screen', (await visibleView()) === 'memoryView' && (await activeTab()) === 'hub-bots', 'view=' + (await visibleView()) + ' tab=' + (await activeTab()));
  const memTxt = await c.evalJs('document.querySelector("#memoryBody").innerText');
  rec('Memory screen loads for bots', /Scout/.test(memTxt) || /Rook/.test(memTxt), memTxt.replace(/\n/g, ' | ').slice(0, 200));
  await c.shot(OUT + '/bot-memory-1280x800.png');
  await clickTab('hub-bots');
  await c.evalJs('document.querySelector(\'[data-bot-settings="2"]\').click(); true');
  await sleep(700);
  await c.evalJs('document.querySelector(\'#botSettingsBody .hub-row[data-row="library"]\').click(); true');
  await sleep(800);
  const libTxt = await c.evalJs('document.querySelector("#libraryBody").innerText');
  const libChip = await c.evalJs('(document.querySelector("#libraryBody .lib-chip.active")||{}).textContent||""');
  rec('Working folder and Library opens Library filtered to Scout', (await visibleView()) === 'libraryView' && (await activeTab()) === 'hub-computer' && libChip === 'Scout' && /Scout: 0 item/.test(libTxt), 'view=' + (await visibleView()) + ' tab=' + (await activeTab()) + ' chip=' + libChip + ' txt=' + libTxt.replace(/\n/g, ' | ').slice(0, 200));
  await c.shot(OUT + '/bot-library-1280x800.png');
  await clickTab('hub-bots');
  await c.evalJs('document.querySelector(\'[data-bot-settings="2"]\').click(); true');
  await sleep(700);
  await c.evalJs('document.querySelector(\'#botSettingsBody .hub-row[data-row="pages"]\').click(); true');
  await sleep(800);
  const pageChips = JSON.parse(await c.evalJs('JSON.stringify([...document.querySelectorAll("#libraryBody .lib-chip.active")].map(x => x.textContent))'));
  const pageTxt = await c.evalJs('document.querySelector("#libraryBody").innerText');
  rec('Bot page Pages opens Library in pages mode for Scout', (await visibleView()) === 'libraryView' && (await activeTab()) === 'hub-computer' && pageChips.includes('Scout') && pageChips.some((x) => /^Pages/.test(x)) && /Scout/.test(pageTxt), 'view=' + (await visibleView()) + ' tab=' + (await activeTab()) + ' chips=' + JSON.stringify(pageChips) + ' txt=' + pageTxt.replace(/\n/g, ' | ').slice(0, 160));
  await clickTab('hub-bots');
  await c.evalJs('document.querySelector(\'[data-bot-settings="2"]\').click(); true');
  await sleep(700);
  await c.evalJs('document.querySelector(\'#botSettingsBody .hub-row[data-row="apps"]\').click(); true');
  await sleep(700);
  rec('Bot page Apps it can use opens Apps hub', (await visibleView()) === 'hubView' && (await activeTab()) === 'hub-apps', 'view=' + (await visibleView()) + ' tab=' + (await activeTab()));
  await clickTab('hub-bots');
  await c.evalJs('document.querySelector(\'[data-bot-settings="2"]\').click(); true');
  await sleep(700);
  await c.evalJs('document.querySelector(\'#botSettingsBody .hub-row[data-row="vault"]\').click(); true');
  await sleep(700);
  rec('Bot page Vault access opens Vault', (await visibleView()) === 'vaultView' && (await activeTab()) === 'hub-computer', 'view=' + (await visibleView()) + ' tab=' + (await activeTab()));
  await c.shot(OUT + '/bot-vault-1280x800.png');

  // Each hub row opens its old feature screen and the right top tab stays active.
  async function openRowFrom(area, rowKey, expectView) {
    await clickTab('hub-' + area);
    await c.evalJs(`document.querySelector('#hubBody .hub-row[data-row="${rowKey}"]').click(); true`);
    await sleep(800);
    return { view: await visibleView(), tab: await activeTab(), expected: expectView };
  }
  let r = await openRowFrom('ai', 'models', 'modelsView');
  rec('AI -> Models opens Models with AI tab active', r.view === r.expected && r.tab === 'hub-ai', JSON.stringify(r));
  const modelsTxt = await c.evalJs('document.querySelector("#modelsBody").innerText');
  const modelsSt = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.modelsGet()))()'));
  const addProviderOk = modelsSt.available ? /Add provider/.test(modelsTxt) : /Provider encryption is unavailable/.test(modelsTxt);
  rec('Models screen has Test models, last calls and Add provider (or honest encryption note on this VM)', /Test models/.test(modelsTxt) && /Last calls/.test(modelsTxt) && addProviderOk, 'available=' + modelsSt.available + ' ' + modelsTxt.replace(/\n/g, ' | ').slice(0, 240));
  await c.shot(OUT + '/ai-models-1280x800.png');
  r = await openRowFrom('computer', 'vault', 'vaultView');
  rec('Computer -> Vault opens Vault with Computer tab active', r.view === r.expected && r.tab === 'hub-computer', JSON.stringify(r));
  r = await openRowFrom('computer', 'email', 'settingsView');
  rec('Computer -> My email opens Settings', r.view === r.expected, JSON.stringify(r));
  const setEmailTxt = await c.evalJs('document.querySelector("#settingsBody").innerText');
  rec('Settings screen exposes My email card', /My email/.test(setEmailTxt) && (/Copy/.test(setEmailTxt) || /Email is not available right now|Email: off/.test(setEmailTxt)), setEmailTxt.replace(/\n/g, ' | ').slice(0, 240));
  r = await openRowFrom('computer', 'files', 'memoryView');
  rec('Computer -> Files opens the files/data screen', r.view === r.expected, JSON.stringify(r));
  r = await openRowFrom('apps', 'connected-apps', 'settingsView');
  rec('Apps -> Connected apps opens Settings', r.view === r.expected, JSON.stringify(r));
  await clickTab('hub-apps');
  await c.evalJs('document.querySelector(\'#hubBody .hub-row[data-row="mcp"]\').click(); true');
  await sleep(500);
  const toastTxt = await c.evalJs('(document.querySelector("#toast")||{}).innerText||""');
  rec('Apps -> MCP server URL gives honest desktop note (no MCP screen)', await visibleView() === 'hubView' && /Nothing to open here on this build/.test(toastTxt), toastTxt);
  r = await openRowFrom('automations', 'timers', 'timersView');
  rec('Automations -> Schedules opens Timers', r.view === r.expected && r.tab === 'hub-automations', JSON.stringify(r));
  r = await openRowFrom('automations', 'triggers', 'triggersView');
  rec('Automations -> Triggers opens Triggers', r.view === r.expected && r.tab === 'hub-automations', JSON.stringify(r));
  r = await openRowFrom('automations', 'workflows', 'workflowsView');
  rec('Automations -> Workflows opens Workflows', r.view === r.expected && r.tab === 'hub-automations', JSON.stringify(r));
  r = await openRowFrom('automations', 'checkin', 'rulesView');
  rec('Automations -> Group lead check-in opens Rules (Auto Review and check-in screen)', r.view === r.expected, JSON.stringify(r));
  const rulesTxt = await c.evalJs('document.querySelector("#rulesBody").innerText');
  rec('Rules screen still holds Lead check-in, Auto Review rules and run log', /Lead check-in/.test(rulesTxt) && /Auto Review/.test(rulesTxt) && /Run log/.test(rulesTxt), rulesTxt.replace(/\n/g, ' | ').slice(0, 240));
  await c.shot(OUT + '/automations-rules-1280x800.png');
  r = await openRowFrom('approvals', 'auto-review', 'rulesView');
  rec('Approvals -> Auto Review rules opens Rules', r.view === r.expected && r.tab === 'hub-approvals', JSON.stringify(r));
  r = await openRowFrom('approvals', 'approval-cards', 'chatView');
  rec('Approvals -> Approval cards opens chat', r.view === r.expected, JSON.stringify(r));
  r = await openRowFrom('settings', 'all-settings', 'settingsView');
  rec('Settings -> All app settings opens Settings with Settings tab active', r.view === r.expected && r.tab === 'hub-settings', JSON.stringify(r));
  const settingsTxt = await c.evalJs('document.querySelector("#settingsBody").innerText');
  rec('Settings screen has updates, sync and connection check', /App updates/.test(settingsTxt) && /Sync/.test(settingsTxt) && /Check connection/.test(settingsTxt), settingsTxt.replace(/\n/g, ' | ').slice(0, 240));
  await c.shot(OUT + '/settings-all-1280x800.png');

  // 640x800 pass over every area and the bot page.
  await c.setBounds(640, 800);
  sz = JSON.parse(await c.evalJs('JSON.stringify({w:innerWidth,h:innerHeight})'));
  rec('640x800 window', sz.w === 640 && sz.h === 800, JSON.stringify(sz));
  for (const a of areas) {
    await clickTab('hub-' + a.key);
    const o = await overflow(allOverflowSel);
    rec(a.title + ' hub 640x800 no horizontal overflow', o.bad.length === 0 && o.docSW <= 641, JSON.stringify(o));
    const ov = await c.evalJs(overlapsExpr('#hubBody .hub-row, #hubBody .hub-bot-card, #hubBody .hub-new-bot, #hubBody .page-section-title, .topbar-inner, .view-tabs'));
    rec(a.title + ' hub 640x800 no overlap', ov.length === 0, JSON.stringify(ov));
    await c.shot(OUT + '/' + a.key + '-640x800.png');
  }
  await clickTab('hub-bots');
  await c.evalJs('document.querySelector(\'[data-bot-settings="2"]\').click(); true');
  await sleep(800);
  const oBot640 = await overflow(allOverflowSel);
  rec('Bot settings 640x800 no horizontal overflow', oBot640.bad.length === 0 && oBot640.docSW <= 641, JSON.stringify(oBot640));
  const ovBot640 = await c.evalJs(overlapsExpr('#botSettingsBody .card, #botSettingsBody .hub-row, #botSettingsBody .hub-back, #botSettingsBody .hub-bot-head, .topbar-inner, .view-tabs'));
  rec('Bot settings 640x800 no overlap', ovBot640.length === 0, JSON.stringify(ovBot640));
  await c.shot(OUT + '/bot-settings-640x800.png');

  // Abliterated: dark red, Bots off, Settings hub still available, no pink computed colours on hubs.
  await c.evalJs('document.querySelector("#abliBtn").click(); true');
  await sleep(900);
  rec('Abliterated mode class', await c.evalJs('document.body.classList.contains("mode-abliterated")'));
  const accentAbl = await c.evalJs('getComputedStyle(document.body).getPropertyValue("--accent-top").trim()');
  rec('Abliterated accent is dark red', accentAbl.toUpperCase() === '#C23038', accentAbl);
  await clickTab('hub-bots');
  let ablTxt = await hubText();
  rec('Abliterated Bots hub says bots are off', /Bots are off in Abliterated mode/.test(ablTxt), ablTxt.replace(/\n/g, ' | ').slice(0, 200));
  await c.shot(OUT + '/bots-abliterated-640x800.png');
  await clickTab('hub-settings');
  ablTxt = await hubText();
  rec('Abliterated Settings hub still lists areas and Settings rows', /Look and Abliterated/.test(ablTxt) && /All app settings/.test(ablTxt), ablTxt.replace(/\n/g, ' | ').slice(0, 220));
  await c.shot(OUT + '/settings-abliterated-640x800.png');
  const pink = await c.evalJs(`(() => {
    const bad = [];
    for (const el of document.querySelectorAll('.tab-btn, .hub-row, .hub-bot-card, .primary-btn, .page-lead, .hub-title')) {
      const s = getComputedStyle(el);
      for (const prop of ['color', 'backgroundColor', 'borderTopColor']) {
        const m = (s[prop] || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);
        if (!m) continue;
        const r = +m[1], g = +m[2], b = +m[3];
        if (r > 180 && g > 80 && g < 190 && b > 120 && r > b + 30 && b > g + 10) bad.push(prop + ':' + s[prop]);
      }
    }
    return bad.slice(0, 8);
  })()`);
  rec('No pink computed colours on hubs in Abliterated', pink.length === 0, JSON.stringify(pink));
  await c.evalJs('document.querySelector("#normalBtn").click(); true');
  await sleep(700);

  fs.writeFileSync(OUT + '/gui-results.json', JSON.stringify(results, null, 2));
  const fails = results.filter((r) => !r.pass);
  console.log('SUMMARY checks=' + results.length + ' pass=' + (results.length - fails.length) + ' fail=' + fails.length);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR', e); fs.writeFileSync(OUT + '/gui-results.json', JSON.stringify(results.concat([{ name: 'probe error', pass: false, detail: String(e) }]), null, 2)); process.exit(2); });
