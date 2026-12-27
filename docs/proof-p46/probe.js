'use strict';
// Piece 46 Electron proof driver. Connects to the running Electron window on port 9336.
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
  const c = await connect(9336);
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
  async function sendChat(text) {
    await c.evalJs(`(() => { const i=document.querySelector('#input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#sendBtn').click(); return true; })()`);
    await sleep(2200);
  }

  await c.setBounds(1280, 800);
  // Seed two Vault entries through the real Vault IPC with the proof-only stub cipher.
  await c.evalJs('(async()=>{ await window.rook.vaultUnlock(); await window.rook.vaultAdd({ site: "SauceDemo", url: "https://saucedemo.com", username: "corbin", password: "secret-one", note: "Shop test" }); await window.rook.vaultAdd({ site: "Bank", url: "https://bank.example", username: "corbin-bank", password: "secret-two", note: "Savings" }); return true; })()');
  const vault = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.vaultGet()))()'));
  rec('Vault has two saved entries for the GUI proof', (vault.logins || []).length === 2, JSON.stringify((vault.logins || []).map((l) => l.site)));

  await clickTab('hub-bots');
  if (await c.evalJs('!document.querySelector("#newBotName")')) {
    await c.evalJs('document.querySelector("#hubBody .hub-new-bot").click(); true');
    await sleep(400);
  }
  await c.evalJs('(() => { const n=document.querySelector("#newBotName"); n.value="Scout"; n.dispatchEvent(new Event("input")); const j=document.querySelector("#newBotJob"); j.value="Research and page checks"; j.dispatchEvent(new Event("input")); return true; })()');
  await c.evalJs('([...document.querySelectorAll("#hubBody button")].find(b => b.textContent === "Create bot")).click(); true');
  await sleep(1000);
  const mem0 = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.memory()))()'));
  const scout = (mem0.bots || []).find((b) => b.name === 'Scout');
  rec('New Scout starts with all permissions allowed', !!scout && scout.denyApps === '' && scout.denyVault === '' && scout.denyTools === '', JSON.stringify(scout));

  await c.evalJs(`document.querySelector('[data-bot-settings="${scout.id}"]').click(); true`);
  await sleep(900);
  const permUi = JSON.parse(await c.evalJs(`(() => {
    const pc = document.querySelector('#botSetPermissions');
    const cards = [...document.querySelectorAll('#botSettingsBody > .card')];
    const editCard = document.querySelector('#botSetName') ? document.querySelector('#botSetName').closest('.card') : null;
    return JSON.stringify({
      exists: !!pc,
      text: pc ? pc.innerText : '',
      afterEdit: !!(pc && editCard && cards.indexOf(pc) === cards.indexOf(editCard) + 1),
      summary: document.querySelector('#botSetPermSummary') ? document.querySelector('#botSetPermSummary').textContent : '',
      apps: [...document.querySelectorAll('#botSetPermissions [id^="botPermApp_"]')].map(e => ({ id: e.id, checked: e.checked, text: e.closest('label').innerText.trim() })),
      vault: [...document.querySelectorAll('#botSetPermissions [id^="botPermVault_"]')].map(e => ({ id: e.id, checked: e.checked, text: e.closest('label').innerText.trim() })),
      tools: [...document.querySelectorAll('#botSetPermissions [id^="botPermTool_"]')].map(e => ({ id: e.id, checked: e.checked, text: e.closest('label').innerText.trim() })),
    });
  })()`));
  rec('Permissions card sits on Bot Settings right after the bot form', permUi.exists && permUi.afterEdit, JSON.stringify({ exists: permUi.exists, afterEdit: permUi.afterEdit }));
  rec('Permissions card has the shared default line in plain words', permUi.summary === 'Everything is allowed for this bot. Turn off anything it should not use.', permUi.summary);
  rec('Permissions has Apps, Vault and Tools headings with help', ['Permissions', 'Apps', 'Vault', 'Tools', 'Chats, group chats, helpers, schedules, triggers and workflows all follow these switches.'].every((w) => permUi.text.includes(w)), permUi.text.replace(/\n/g, ' | ').slice(0, 240));
  rec('Apps lists all 7 connected apps and all start checked', permUi.apps.length === 7 && permUi.apps.every((a) => a.checked) && permUi.apps.some((a) => a.text === 'Gmail — Search, read, draft and send Gmail.') && permUi.apps.some((a) => a.text.startsWith('MCP tools — ')), JSON.stringify(permUi.apps.map((a) => a.id)));
  rec('Vault lists both saved entries and both start checked', permUi.vault.length === 2 && permUi.vault.every((v) => v.checked) && permUi.vault.some((v) => v.text === 'SauceDemo — corbin') && permUi.vault.some((v) => v.text === 'Bank — corbin-bank'), JSON.stringify(permUi.vault.map((v) => v.text)));
  rec('Tools lists all 102 tools and all start checked', permUi.tools.length === 102 && permUi.tools.every((t) => t.checked) && permUi.tools.some((t) => t.text === 'gmail_search') && permUi.tools.some((t) => t.text === 'vault_get'), String(permUi.tools.length));
  let o = await overflow('#botSettingsBody .card, #botSettingsBody .switch-row, #botSettingsBody .primary-btn, .topbar-inner, .view-tabs');
  rec('Permissions card 1280x800 no horizontal overflow', o.bad.length === 0 && o.docSW <= 1281, JSON.stringify(o));
  let ov = await c.evalJs(overlapsExpr('#botSettingsBody .card, #botSettingsBody .hub-row, #botSettingsBody .hub-back, #botSettingsBody .hub-bot-head, .topbar-inner, .view-tabs'));
  rec('Bot settings 1280x800 no overlap', ov.length === 0, JSON.stringify(ov));
  await c.evalJs('document.querySelector("#botSetPermissions").scrollIntoView({ block: "start" }); true');
  await sleep(300);
  await c.shot(OUT + '/permissions-default-1280x800.png');

  // Turn off Gmail app, Bank Vault entry and remember tool for Scout, then save.
  for (const id of ['botPermApp_gmail', 'botPermVault_2', 'botPermTool_remember']) {
    await c.evalJs(`(() => { const cb=document.querySelector('#${id}'); cb.click(); return true; })()`);
  }
  const offSummary = await c.evalJs('document.querySelector("#botSetPermSummary").textContent');
  rec('Changing a switch updates the summary line', offSummary === 'Only the ticked apps, Vault entries and tools are allowed for this bot.', offSummary);
  await c.evalJs('document.querySelector("#botSetSave").click(); true');
  await sleep(1200);
  let mem = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.memory()))()'));
  let sc = (mem.bots || []).find((b) => Number(b.id) === Number(scout.id));
  rec('Saving Scout stores gmail app, Bank Vault and remember tool as off', sc && sc.denyApps === 'gmail' && sc.denyVault === '2' && sc.denyTools === 'remember', JSON.stringify({ denyApps: sc && sc.denyApps, denyVault: sc && sc.denyVault, denyTools: sc && sc.denyTools }));
  rec('Reopened Settings shows the three switches unchecked and the off summary', await c.evalJs('!document.querySelector("#botPermApp_gmail").checked && !document.querySelector("#botPermVault_2").checked && !document.querySelector("#botPermTool_remember").checked && document.querySelector("#botSetPermSummary").textContent === "Only the ticked apps, Vault entries and tools are allowed for this bot."'), '');
  await c.evalJs('document.querySelector("#botSetPermissions").scrollIntoView({ block: "start" }); true');
  await sleep(250);
  await c.shot(OUT + '/permissions-scout-off-1280x800.png');

  // Set Rook's own switches through its Settings UI to prove real blocking in chat and the run log.
  await clickTab('hub-bots');
  await c.evalJs('document.querySelector(\'[data-bot-settings="1"]\').click(); true');
  await sleep(900);
  for (const id of ['botPermVault_2', 'botPermTool_remember']) {
    await c.evalJs(`(() => { const cb=document.querySelector('#${id}'); if (cb.checked) cb.click(); return true; })()`);
  }
  await c.evalJs('document.querySelector("#botSetSave").click(); true');
  await sleep(1200);
  mem = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.memory()))()'));
  const rook = (mem.bots || []).find((b) => Number(b.id) === 1);
  rec('Rook saved with Bank Vault and remember tool off', rook && rook.denyVault === '2' && rook.denyTools === 'remember' && rook.denyApps === '', JSON.stringify({ denyApps: rook.denyApps, denyVault: rook.denyVault, denyTools: rook.denyTools }));

  await clickTab('chat');
  await c.evalJs('document.querySelector("#messages").innerHTML = ""; true');
  await sendChat('remember GUI permission test');
  let chatText = await c.evalJs('document.querySelector("#messages").innerText');
  rec('Blocked tool shows one clear chat line naming Rook and the tool', chatText.includes('Blocked for Rook: tool remember is off for this bot.'), chatText.replace(/\n/g, ' | ').slice(0, 250));
  rec('Blocked tool did not run', !/Remembered: GUI permission test/.test(chatText), '');
  await c.shot(OUT + '/chat-blocked-tool-1280x800.png');

  await sendChat('vault Bank');
  chatText = await c.evalJs('document.querySelector("#messages").innerText');
  rec('Blocked Vault item shows one clear chat line naming Rook and Bank', chatText.includes('Blocked for Rook: Vault item "Bank" is off for this bot.'), chatText.replace(/\n/g, ' | ').slice(-400));
  rec('Blocked Vault item did not reveal Bank username or password', !chatText.includes('corbin-bank') && !chatText.includes('secret-two'), '');

  await sendChat('vault SauceDemo');
  chatText = await c.evalJs('document.querySelector("#messages").innerText');
  rec('Allowed Vault item still reads metadata without password', chatText.includes('Saved login: SauceDemo') && chatText.includes('Username: corbin') && !chatText.includes('secret-one') && !chatText.includes('secret-two'), chatText.replace(/\n/g, ' | ').slice(-360));
  await c.shot(OUT + '/chat-vault-allowed-1280x800.png');

  // Run log: the Permissions rows are written for both blocked attempts.
  await clickTab('hub-approvals');
  await c.evalJs('document.querySelector(\'#hubBody .hub-row[data-row="auto-review"]\').click(); true');
  await sleep(1000);
  const rulesState = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.rulesGet()))()'));
  const logEntries = rulesState.log || [];
  const toolBlocks = logEntries.filter((e) => e.rule === 'Permissions' && e.action === 'Blocked for Rook: tool remember is off for this bot.' && e.outcome === 'blocked');
  rec('Run log has both blocked lines and one row per blocked attempt', toolBlocks.length === 1 && logEntries.some((e) => e.rule === 'Permissions' && e.action === 'Blocked for Rook: Vault item "Bank" is off for this bot.' && e.outcome === 'blocked'), JSON.stringify(logEntries.slice(0, 4)));
  const rulesText = await c.evalJs('document.querySelector("#rulesBody").innerText');
  rec('Rules screen shows the Permissions run log rows', rulesText.includes('Permissions · Blocked for Rook: tool remember is off for this bot. · blocked') && rulesText.includes('Permissions · Blocked for Rook: Vault item "Bank" is off for this bot. · blocked'), '');
  await c.shot(OUT + '/run-log-blocked-1280x800.png');

  // 640 width proof for the Permissions card.
  await clickTab('hub-bots');
  await c.evalJs(`document.querySelector('[data-bot-settings="${scout.id}"]').click(); true`);
  await sleep(900);
  await c.setBounds(640, 800);
  await c.evalJs('(() => { for (const sel of ["#botSettingsView .chat-scroll", "#botSettingsView", "#botSettingsBody"]) { const el=document.querySelector(sel); if (el) el.scrollTop = 0; } window.scrollTo(0, 0); return true; })()');
  await sleep(300);
  const o640 = await overflow('#botSettingsBody .card, #botSettingsBody .switch-row, #botSettingsBody .primary-btn, .topbar-inner, .view-tabs');
  rec('Permissions card 640x800 no horizontal overflow', o640.bad.length === 0 && o640.docSW <= 641, JSON.stringify(o640));
  const ov640 = await c.evalJs(overlapsExpr('#botSettingsBody .card, #botSettingsBody .hub-row, #botSettingsBody .hub-back, #botSettingsBody .hub-bot-head, .topbar-inner, .view-tabs'));
  rec('Bot settings 640x800 no overlap', ov640.length === 0, JSON.stringify(ov640));
  await c.evalJs('document.querySelector("#botSetPermissions").scrollIntoView({ block: "start" }); true');
  await sleep(250);
  await c.shot(OUT + '/permissions-scout-off-640x800.png');

  // Abliterated keeps permissions off with the same lines.
  await c.evalJs('document.querySelector("#abliBtn").click(); true');
  await sleep(900);
  const ab = JSON.parse(await c.evalJs('(async()=>JSON.stringify(await window.rook.botPermissionOptions()))()'));
  rec('Abliterated permissions are off with Apps: off, Vault: off, Tools: off', ab.off === true && ab.offLines && ab.offLines.apps === 'Apps: off' && ab.offLines.vault === 'Vault: off' && ab.offLines.tools === 'Tools: off', JSON.stringify(ab.offLines));
  await c.evalJs('document.querySelector("#normalBtn").click(); true');
  await sleep(700);

  fs.writeFileSync(OUT + '/gui-results.json', JSON.stringify(results, null, 2));
  const fails = results.filter((r) => !r.pass);
  console.log('SUMMARY checks=' + results.length + ' pass=' + (results.length - fails.length) + ' fail=' + fails.length);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('PROBE ERROR', e); fs.writeFileSync(OUT + '/gui-results.json', JSON.stringify(results.concat([{ name: 'probe error', pass: false, detail: String(e) }]), null, 2)); process.exit(2); });
