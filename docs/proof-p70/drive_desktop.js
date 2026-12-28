'use strict';
// Piece 70 real Electron proof driver. Drives the actual desktop UI against a local mock server
// that answers documented Slack, Microsoft identity/Graph and X request shapes.
const fs = require('fs');
const path = require('path');
const SHOTS = path.join(process.cwd(), 'docs/proof-p70/shots');
const RESULT = path.join(process.cwd(), 'docs/proof-p70/desktop-result.json');
const LOG = '/tmp/p70_mock_log.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9597;
const SIZES = [[1280, 800], [640, 800], [390, 844]];
let R = { checks: {}, shots: [] };
function mark(m) { try { fs.appendFileSync('/tmp/p70_progress.log', new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
async function listTargets() {
  try { return await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); } catch (e) { return []; }
}
async function connect(filterUrl) {
  for (let k = 0; k < 80; k++) {
    const list = await listTargets();
    const page = list.find((t) => t.type === 'page' && t.url.includes(filterUrl));
    if (page) {
      const ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      let seq = 0; const pending = new Map();
      ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
      const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
      const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1400)); return r.result ? r.result.value : undefined; };
      return { ws, send, evalJs, title: page.title, url: page.url };
    }
    await sleep(200);
  }
  throw new Error('target not found: ' + filterUrl);
}
async function shotMain(cdp, name, w, h) {
  await cdp.evalJs(`window.rook.proofResize(${w},${h})`);
  await sleep(420);
  const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(SHOTS, name);
  fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
  const dim = pngSize(file);
  R.shots.push({ name, w: dim.w, h: dim.h });
  console.log('SHOT', name, dim.w + 'x' + dim.h);
  if (dim.w !== w || dim.h !== h) throw new Error('wrong shot size for ' + name + ': ' + dim.w + 'x' + dim.h);
}
async function shotApproval(acdp, name, w, h) {
  await acdp.evalJs(`window.rookApproval.proofResize(${w},${h})`);
  await sleep(320);
  const s = await acdp.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(SHOTS, name);
  fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
  const dim = pngSize(file);
  R.shots.push({ name, w: dim.w, h: dim.h });
  console.log('SHOT', name, dim.w + 'x' + dim.h);
  if (dim.w !== w || dim.h !== h) throw new Error('wrong shot size for ' + name + ': ' + dim.w + 'x' + dim.h);
}
async function closeWhatsNew(cdp) {
  await cdp.evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Close'&&x.offsetParent!==null); if(b){b.click(); return true;} return false;})()`);
}
async function setValue(cdp, id, value) {
  await cdp.evalJs(`(()=>{const e=document.getElementById(${JSON.stringify(id)}); if(!e) return false; e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true;})()`);
}
async function waitFor(cdp, expr, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await cdp.evalJs(expr);
    if (v) return v;
    await sleep(200);
  }
  throw new Error('timeout waiting for: ' + expr);
}
async function waitIdle(cdp, ms = 25000) {
  const end = Date.now() + ms;
  await sleep(600);
  while (Date.now() < end) {
    const busy = await cdp.evalJs(`typeof busy!=='undefined'?busy:false`);
    if (busy === false) { await sleep(450); return; }
    await sleep(200);
  }
  throw new Error('turn did not finish');
}
async function sendTask(cdp, text) {
  console.log('TASK', text);
  await cdp.evalJs(`(()=>{ const i=document.getElementById('input'); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('sendBtn').click(); return true; })()`);
}
async function lastAgent(cdp) {
  return await cdp.evalJs(`(()=>{ const rows=[...document.querySelectorAll('#messages .bubble-row.agent')]; const row=rows[rows.length-1]; if(!row) return null; const b=row.querySelector('.bubble'); const t=row.querySelector('.bubble-text'); return { text:(t||b).textContent||'', all: document.getElementById('messages').textContent||'' }; })()`);
}
async function chatShot(cdp, label) {
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(350);
    await cdp.evalJs(`(()=>{ const rows=[...document.querySelectorAll('#messages .bubble-row.agent')]; const r=rows[rows.length-1]; if(r) r.scrollIntoView({block:'end'}); const msgs=document.getElementById('messages'); if(msgs) msgs.scrollTop=msgs.scrollHeight; return true; })()`);
    await sleep(180);
    await shotMain(cdp, `${label}-${w}x${h}.png`, w, h);
  }
}
async function captureApproval(label, sizes = SIZES) {
  const acdp = await connect('approval.html');
  let text = '';
  for (let k = 0; k < 80; k++) {
    try {
      text = await acdp.evalJs(`(()=>{const a=document.getElementById('actionLabel');const q=document.getElementById('asked');if(!a||!q||a.textContent.trim()==='Action'||!q.textContent.trim())return '';return document.body.innerText||'';})()`);
    } catch (e) { text = ''; }
    if (text && text.length > 20) break;
    await sleep(200);
  }
  await sleep(300);
  R[label + 'Card'] = text;
  console.log('APPROVAL CARD', label, '::', text.replace(/\s+/g, ' ').slice(0, 220));
  for (const [w, h] of sizes) await shotApproval(acdp, `${label}-approval-${w}x${h}.png`, w, h);
  return acdp;
}
async function approveAndWait(main, acdp) {
  try { await Promise.race([acdp.evalJs(`document.getElementById('approveBtn').click(); true`), sleep(1200)]); } catch (e) { /* window closes right after click */ }
  try { acdp.ws.close(); } catch (e) {}
  await sleep(1800);
  await waitIdle(main);
}
async function waitNoApproval(ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const list = await listTargets();
    if (!list.some((t) => t.type === 'page' && t.url.includes('approval.html'))) return true;
    await sleep(200);
  }
  return false;
}
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync('/tmp/p70_progress.log', '');
  const cdp = await connect('index.html');
  await sleep(1200);
  await shotMain(cdp, 'boot-1280x800.png', 1280, 800);
  await closeWhatsNew(cdp);
  await sleep(400);
  await cdp.evalJs(`(async()=>{ if (typeof mode!=='undefined' && mode!=='NORMAL') { await switchMode('NORMAL'); } return true; })()`);
  await sleep(700);
  await cdp.evalJs(`(async()=>{ await showView('settings'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('connectionsCard')`);
  R.startState = await cdp.evalJs(`window.rook.connectionsState()`);

  // Missing-key states: all three not connected, plain lines shown in the Connections area.
  mark('missing-keys');
  R.missing = await cdp.evalJs(`(()=>({ slack: (document.getElementById('connSlackStatus')||{}).textContent||'', teams: (document.getElementById('connTeamsStatus')||{}).textContent||'', x: (document.getElementById('connXStatus')||{}).textContent||'' }))()`);
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(350);
    await cdp.evalJs(`document.getElementById('connectionsCard').scrollIntoView({block:'start'}); true`);
    await sleep(180);
    await shotMain(cdp, `missing-keys-${w}x${h}.png`, w, h);
  }
  // Empty token save shows one plain line and saves nothing.
  await cdp.evalJs(`window.rook.proofResize(1280,800); true`);
  await sleep(300);
  await cdp.evalJs(`document.getElementById('connectionsCard').scrollIntoView({block:'start'}); document.getElementById('connSlackSave').click(); true`);
  await sleep(600);
  R.emptySlackLine = await cdp.evalJs(`document.getElementById('connSlackLine').textContent`);
  await shotMain(cdp, 'missing-token-line-1280x800.png', 1280, 800);

  // Connect Slack through the real Settings form (auth.test + conversations.list).
  mark('connect-slack');
  await setValue(cdp, 'connSlackWorkspace', 'Acme Workspace');
  await setValue(cdp, 'connSlackToken', 'xoxb-mock-team-token');
  await cdp.evalJs(`document.getElementById('connSlackSave').click(); true`);
  await waitFor(cdp, `((document.getElementById('connSlackStatus')||{}).textContent||'').includes('Connected to Acme Workspace')`);
  R.slackStatus = await cdp.evalJs(`document.getElementById('connSlackStatus').textContent`);

  // Connect Teams with the real device-code sign-in card (mock Microsoft identity + Graph /me).
  mark('connect-teams');
  await setValue(cdp, 'connTeamsClientId', 'mock-client-id');
  await cdp.evalJs(`document.getElementById('connTeamsConnect').click(); true`);
  await waitFor(cdp, `!!document.getElementById('connTeamsCode')`);
  R.teamsSignInCode = await cdp.evalJs(`document.getElementById('connTeamsCode').textContent`);
  await cdp.evalJs(`document.getElementById('connectionsCard').scrollIntoView({block:'start'}); true`);
  await cdp.evalJs(`document.getElementById('connTeamsSigninCard').scrollIntoView({block:'center'}); true`);
  await sleep(250);
  await shotMain(cdp, 'teams-signin-1280x800.png', 1280, 800);
  await cdp.evalJs(`document.getElementById('connTeamsDone').click(); true`);
  await waitFor(cdp, `((document.getElementById('connTeamsStatus')||{}).textContent||'').includes('Connected as Corbin J')`);
  R.teamsStatus = await cdp.evalJs(`document.getElementById('connTeamsStatus').textContent`);

  // Connect X through the real Settings form (OAuth1 /users/me).
  mark('connect-x');
  await setValue(cdp, 'connXApiKey', 'proof-x-api-key');
  await setValue(cdp, 'connXApiSecret', 'proof-x-api-secret');
  await setValue(cdp, 'connXAccessToken', 'proof-x-access-token');
  await setValue(cdp, 'connXAccessSecret', 'proof-x-access-secret');
  await cdp.evalJs(`document.getElementById('connXSave').click(); true`);
  await waitFor(cdp, `((document.getElementById('connXStatus')||{}).textContent||'').includes('Connected as @corbin')`);
  R.xStatus = await cdp.evalJs(`document.getElementById('connXStatus').textContent`);
  R.connectedState = await cdp.evalJs(`window.rook.connectionsState()`);

  // Connections area with all three connected and Test/Disconnect shown.
  mark('connections-connected');
  for (const [w, h] of SIZES) {
    await cdp.evalJs(`window.rook.proofResize(${w},${h}); true`);
    await sleep(350);
    await cdp.evalJs(`document.getElementById('connectionsCard').scrollIntoView({block:'start'}); true`);
    await sleep(180);
    await shotMain(cdp, `connections-${w}x${h}.png`, w, h);
  }
  // Test button answers a real auth.test / Graph /me / X /users/me request.
  await cdp.evalJs(`window.rook.proofResize(1280,800); true`); await sleep(300);
  await cdp.evalJs(`document.getElementById('connSlackTest').click(); true`);
  await waitFor(cdp, `((document.getElementById('connSlackLine')||{}).textContent||'').includes('Slack is connected')`);
  R.slackTest = await cdp.evalJs(`document.getElementById('connSlackLine').textContent`);

  // Slack read in chat.
  mark('slack-read');
  await cdp.evalJs(`(async()=>{ await showView('chat'); return true; })()`);
  await sleep(400);
  await sendTask(cdp, "what's new in my slack general channel?");
  await waitIdle(cdp);
  R.slackRead = await lastAgent(cdp);
  await chatShot(cdp, 'slack-read');

  // Slack send approval card -> approve -> real chat.postMessage.
  mark('slack-send');
  await cdp.evalJs(`window.rook.proofResize(1280,800); true`); await sleep(250);
  await sendTask(cdp, "send 'Hello team! Standup moved to 9:30.' to #general on Slack");
  const aSlack = await captureApproval('slack');
  await approveAndWait(cdp, aSlack);
  R.slackSendResult = await lastAgent(cdp);
  await waitNoApproval();
  await cdp.evalJs(`window.rook.proofResize(1280,800); true`); await sleep(250);
  await chatShot(cdp, 'slack-sent');

  // Teams send approval card -> approve -> real Graph POST.
  mark('teams-send');
  await cdp.evalJs(`window.rook.proofResize(1280,800); true`); await sleep(250);
  await sendTask(cdp, "tell Engineering #General on Teams that standup moved to 9:30");
  const aTeams = await captureApproval('teams');
  await approveAndWait(cdp, aTeams);
  R.teamsSendResult = await lastAgent(cdp);
  await waitNoApproval();
  await cdp.evalJs(`window.rook.proofResize(1280,800); true`); await sleep(250);
  await chatShot(cdp, 'teams-sent');

  // X post approval card -> approve -> real X POST /2/tweets with OAuth 1.0a.
  mark('x-post');
  await cdp.evalJs(`window.rook.proofResize(1280,800); true`); await sleep(250);
  await sendTask(cdp, "post 'Hello X world' on X");
  const aX = await captureApproval('x');
  await approveAndWait(cdp, aX);
  R.xPostResult = await lastAgent(cdp);
  await waitNoApproval();
  await cdp.evalJs(`window.rook.proofResize(1280,800); true`); await sleep(250);
  await chatShot(cdp, 'x-posted');

  // Abliterated: Connections off, no token read or shown.
  mark('abliterated');
  await cdp.evalJs(`(async()=>{ await switchMode('ABLITERATED'); return true; })()`);
  await sleep(900);
  await cdp.evalJs(`(async()=>{ await showView('settings'); return true; })()`);
  await waitFor(cdp, `!!document.getElementById('connectionsCard')`);
  R.abliterated = await cdp.evalJs(`(()=>{ const c=document.getElementById('connectionsCard'); return { text: c ? c.innerText : '', off: !!document.getElementById('connectionsOff') }; })()`);
  await cdp.evalJs(`document.getElementById('connectionsCard').scrollIntoView({block:'start'}); true`);
  await sleep(200);
  await shotMain(cdp, 'connections-abliterated-1280x800.png', 1280, 800);

  // Collect real request shapes recorded by the local mock server.
  R.mock = JSON.parse(fs.readFileSync(LOG, 'utf8'));
  const slackPost = R.mock.find((x) => x.note === 'slack chat.postMessage');
  const teamsPost = R.mock.find((x) => x.note === 'graph /teams/team1/channels/ch1/messages' && x.method === 'POST');
  const xPost = R.mock.find((x) => x.method === 'POST' && x.note.startsWith('x /tweets'));
  R.requests = {
    slackAuth: R.mock.some((x) => x.note === 'slack auth.test'),
    slackList: R.mock.some((x) => x.note === 'slack conversations.list'),
    slackHistory: R.mock.some((x) => x.note === 'slack conversations.history'),
    slackPost: slackPost ? JSON.parse(slackPost.body) : null,
    slackAuthHeader: slackPost ? slackPost.auth.slice(0, 12) : '',
    msDeviceCode: R.mock.some((x) => x.note === 'ms /ms/devicecode'),
    msToken: R.mock.some((x) => x.note === 'ms /ms/token'),
    graphMe: R.mock.some((x) => x.note === 'graph /me'),
    teamsPost: teamsPost ? JSON.parse(teamsPost.body) : null,
    xMe: R.mock.some((x) => x.note.startsWith('x /users/me')),
    xAuthHeader: xPost ? xPost.auth.slice(0, 6) : '',
    xPost: xPost ? JSON.parse(xPost.body) : null,
  };
  const chatAll = await cdp.evalJs(`document.getElementById('messages').textContent||''`);
  const L = (s) => String(s || '').toLowerCase();
  R.checks = {
    missingStatesPlain: /Slack is not connected/.test(R.missing.slack) && /Teams needs your Microsoft app client ID|Teams is not connected/.test(R.missing.teams) && /X is not connected/.test(R.missing.x),
    emptyTokenLine: /Paste the Slack bot token first/.test(R.emptySlackLine || ''),
    slackConnected: /Connected to Acme Workspace/.test(R.slackStatus || ''),
    teamsSignInCode: R.teamsSignInCode === 'ABCD-EFGH',
    teamsConnected: /Connected as Corbin J/.test(R.teamsStatus || ''),
    xConnected: /Connected as @corbin/.test(R.xStatus || ''),
    slackTestLine: /Slack is connected as rook in Acme Workspace/.test(R.slackTest || ''),
    slackReadPlain: !!(R.slackRead && /Ship it/.test(R.slackRead.text) && !/slack_read_channel|\{"tool"/.test(R.slackRead.text)),
    slackApprovalCard: /acme workspace/.test(L(R.slackCard)) && /#general/.test(L(R.slackCard)) && /hello team! standup moved to 9:30\./.test(L(R.slackCard)) && /slack workspace, channel and exact message/.test(L(R.slackCard)),
    slackSentRequest: !!(R.requests.slackPost && R.requests.slackPost.channel === 'C1' && R.requests.slackPost.text === 'Hello team! Standup moved to 9:30.'),
    teamsApprovalCard: /corbin j/.test(L(R.teamsCard)) && /engineering/.test(L(R.teamsCard)) && /#general/.test(L(R.teamsCard)) && /standup moved to 9:30\./.test(L(R.teamsCard)) && /teams account, team or chat and exact message/.test(L(R.teamsCard)),
    teamsSentRequest: !!(R.requests.teamsPost && R.requests.teamsPost.body && R.requests.teamsPost.body.content === 'Standup moved to 9:30.'),
    xApprovalCard: /@corbin/.test(L(R.xCard)) && /hello x world/.test(L(R.xCard)) && /characters: 13 \/ 280/.test(L(R.xCard)) && /exact post text and character count/.test(L(R.xCard)),
    xOAuth1Request: R.requests.xAuthHeader === 'OAuth ' && !!(R.requests.xPost && R.requests.xPost.text === 'Hello X world'),
    allRequestsDocumentedShapes: R.requests.slackAuth && R.requests.slackList && R.requests.slackHistory && R.requests.msDeviceCode && R.requests.msToken && R.requests.graphMe && R.requests.xMe,
    abliteratedOff: !!(R.abliterated && R.abliterated.off && /Connections: off/.test(R.abliterated.text) && !/xoxb-mock|proof-x-api-key/.test(R.abliterated.text)),
    chatNoToolNamesOrJson: !/slack_send|teams_send|x_post|slack_read_channel|\{"tool"|"args"/.test(chatAll),
    shotSizesExact: R.shots.every((s) => s.w > 0 && s.h > 0) && R.shots.some((s) => s.name.startsWith('slack-read-390x844')),
  };
  fs.writeFileSync(RESULT, JSON.stringify(R, null, 2));
  console.log(JSON.stringify(R.checks, null, 2));
  console.log('SHOTS', R.shots.length, 'FAILED', Object.entries(R.checks).filter(([, v]) => !v).map(([k]) => k).join(',') || 'none');
  process.exit(Object.values(R.checks).every(Boolean) ? 0 : 2);
})().catch((e) => { console.error(e); fs.writeFileSync(RESULT, JSON.stringify(R, null, 2)); process.exit(1); });
