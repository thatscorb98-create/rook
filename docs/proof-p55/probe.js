'use strict';
// Piece 55 Electron proof driver. Connects to the real desktop window on port 9338.
// Uses the real renderer (handleEvent/addFileCard/openFileViewer), preload IPC and file viewer.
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
    if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails).slice(0, 900));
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
  const list = await (await fetch('http://127.0.0.1:9338/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('no main page target');
  return connectTo(page.webSocketDebuggerUrl);
}
async function setSize(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
}
async function main() {
  const cdp = await mainTarget();
  await sleep(800);
  const fileMd = '/tmp/p55home/Rook/cleveland-auto-shops-dossier.md';
  const filePng = '/tmp/p55home/Rook/shop-photo.png';
  const mdBytes = fs.statSync(fileMd).size;
  const pngBytes = fs.statSync(filePng).size;
  await setSize(cdp, 1280, 800);
  await cdp.evalJs(`(() => { const b = document.getElementById('whatsNewClose'); if (b) b.click(); const w = document.getElementById('whatsNewWrap'); if (w) w.classList.add('hidden'); return true; })()`);
  await sleep(150);

  // Real user line and real event sequence, including the streamed raw JSON bubble the old UI kept.
  await cdp.evalJs(`(() => { addUserBubble('Find 10 small auto repair shops in Cleveland and write the dossier.', []); scrollToBottom(); return true; })()`);
  await cdp.evalJs(`(() => { handleEvent({ type: 'delta', text: '{"tool":"web_search","args":{"query":"small auto repair shops in Cleveland"},"thinking":"I need local shops"}' }); return true; })()`);
  await sleep(120);
  const streamedRaw = await cdp.evalJs(`(() => [...document.querySelectorAll('#messages .bubble-row.agent .bubble-text')].some((e) => e.textContent.includes('"tool"')))()`);
  rec('raw streamed tool JSON bubble appears before step (old behaviour)', streamedRaw === true, '');

  const searchRaw = JSON.stringify({ tool: 'web_search', args: { query: 'small auto repair shops in Cleveland' } });
  await cdp.evalJs(`(() => {
    handleEvent({ type: 'step', state: 'running', label: 'Searching the web for small auto repair shops in Cleveland', thinking: 'Find local shops', raw: ${JSON.stringify(searchRaw)} });
    return true;
  })()`);
  await sleep(100);
  let state = await cdp.evalJs(`(() => {
    const rows = [...document.querySelectorAll('#messages .step-row')];
    const last = rows[rows.length - 1];
    const raw = last.querySelector('.step-raw');
    return {
      rawBubbles: document.querySelectorAll('#messages .bubble-row.agent').length,
      label: last.querySelector('.step-label').textContent,
      thinking: last.querySelector('.step-thinking') ? last.querySelector('.step-thinking').textContent : '',
      rawExists: !!raw,
      rawHidden: raw ? raw.classList.contains('hidden') : false,
      defaultText: last.innerText,
      toggle: last.querySelector('.step-toggle') ? last.querySelector('.step-toggle').textContent : '',
    };
  })()`);
  rec('raw JSON bubble is removed when the plain step starts', state.rawBubbles === 0, `agent bubbles=${state.rawBubbles}`);
  rec('step default view is one plain line with short thinking above', state.label === 'Searching the web for small auto repair shops in Cleveland' && state.thinking === 'Find local shops', state.label + ' / ' + state.thinking);
  rec('raw JSON is not in the default step view', state.rawExists && state.rawHidden && !state.defaultText.includes('"tool"'), state.defaultText.replace(/\n/g, ' | '));
  rec('Show command control is present and starts collapsed', state.toggle === 'Show command', state.toggle);

  const opened = await cdp.evalJs(`(() => {
    const row = [...document.querySelectorAll('#messages .step-row')].pop();
    const btn = row.querySelector('.step-toggle');
    btn.click();
    const raw = row.querySelector('.step-raw');
    const shown = { text: btn.textContent, hidden: raw.classList.contains('hidden'), raw: raw.textContent, visible: row.innerText };
    btn.click();
    const collapsed = { text: btn.textContent, hidden: raw.classList.contains('hidden') };
    return { shown, collapsed };
  })()`);
  rec('Show command expands to copyable raw JSON and collapses again', opened.shown.hidden === false && opened.shown.raw.includes('"tool":"web_search"') && opened.collapsed.hidden === true, `labels: ${opened.shown.text} -> ${opened.collapsed.text}`);

  // Finish the search with JSON output to prove the short summary plus Show raw.
  const searchOut = JSON.stringify({ ok: true, results: [{ title: 'Alpha Auto', url: 'https://alpha.example' }, { title: 'Beta', url: 'https://beta.example' }] });
  await cdp.evalJs(`(() => {
    handleEvent({ type: 'step', state: 'done', label: 'Searching the web for small auto repair shops in Cleveland', text: 'Found 8 web results', thinking: 'Find local shops', raw: ${JSON.stringify(searchRaw)}, rawResult: ${JSON.stringify(searchOut)} });
    handleEvent({ type: 'step', state: 'running', label: 'Opening clevelandauto.example', thinking: 'Check the shop page', raw: '{"tool":"open_url","args":{"url":"https://clevelandauto.example"}}' });
    handleEvent({ type: 'step', state: 'done', label: 'Opening clevelandauto.example', text: 'Page loaded: Cleveland Auto', thinking: 'Check the shop page', raw: '{"tool":"open_url","args":{"url":"https://clevelandauto.example"}}', rawResult: 'URL: https://clevelandauto.example\\nTitle: Cleveland Auto' });
    handleEvent({ type: 'step', state: 'running', label: 'Asking Helper 2 to check the websites', thinking: 'Helper checks the rest', raw: '{"tool":"spawn_agent","args":{"name":"Helper 2","brief":"check the websites"}}' });
    handleEvent({ type: 'step', state: 'failed', label: 'Asking Helper 2 to check the websites', text: 'That page failed: HTTP 404', thinking: 'Helper checks the rest', raw: '{"tool":"spawn_agent","args":{"name":"Helper 2","brief":"check the websites"}}', rawResult: 'Error: HTTP 404 from the shop site' });
    handleEvent({ type: 'step', state: 'running', label: 'Writing the file cleveland-auto-shops-dossier.md', thinking: 'Save the dossier', raw: '{"tool":"make_file","args":{"name":"cleveland-auto-shops-dossier.md"}}' });
    handleEvent({ type: 'step', state: 'done', label: 'Writing the file cleveland-auto-shops-dossier.md', text: 'Made cleveland-auto-shops-dossier.md', thinking: 'Save the dossier', raw: '{"tool":"make_file","args":{"name":"cleveland-auto-shops-dossier.md"}}', rawResult: 'Saved cleveland-auto-shops-dossier.md' });
    handleEvent({ type: 'step', state: 'running', label: 'Running check the opening hours', thinking: 'Check the hours', raw: '{"tool":"run_command","args":{"description":"check the opening hours"}}' });
    handleEvent({ type: 'step', state: 'done', label: 'Running check the opening hours', text: 'Command finished', thinking: 'Check the hours', raw: '{"tool":"run_command","args":{"description":"check the opening hours"}}', rawResult: 'ok' });
    handleEvent({ type: 'file', name: 'cleveland-auto-shops-dossier.md', path: ${JSON.stringify(fileMd)}, bytes: ${mdBytes} });
    handleEvent({ type: 'file', name: 'shop-photo.png', path: ${JSON.stringify(filePng)}, bytes: ${pngBytes} });
    return true;
  })()`);
  await sleep(250);

  state = await cdp.evalJs(`(() => {
    const rows = [...document.querySelectorAll('#messages .step-row')];
    const failed = rows.find((r) => r.classList.contains('failed'));
    const search = rows[0];
    const rawToggle = search.querySelector('.step-result-raw') ? [...search.querySelectorAll('.step-toggle')].find((b) => b.textContent === 'Show raw') : null;
    const cards = [...document.querySelectorAll('#messages .file-card')].map((c) => ({
      name: c.querySelector('.file-name').textContent,
      sub: c.querySelector('.file-sub').textContent,
      open: c.querySelector('.file-open').textContent,
      tag: c.querySelector('.file-open').tagName,
    }));
    const failedResult = failed ? failed.querySelector('.step-result') : null;
    return {
      labels: rows.map((r) => r.querySelector('.step-label').textContent),
      failedText: failedResult ? failedResult.textContent : '',
      failedColor: failedResult ? getComputedStyle(failedResult).color : '',
      failedShowCommand: failed ? !!failed.querySelector('.step-toggle') && failed.querySelector('.step-toggle').textContent === 'Show command' : false,
      summary: search.querySelector('.step-result').textContent,
      rawToggle: rawToggle ? rawToggle.textContent : '',
      rawHidden: search.querySelector('.step-result-raw') ? search.querySelector('.step-result-raw').classList.contains('hidden') : false,
      cards,
    };
  })()`);
  rec('named tools get plain lines in the real DOM', state.labels[0] === 'Searching the web for small auto repair shops in Cleveland' && state.labels.includes('Asking Helper 2 to check the websites') && state.labels.includes('Writing the file cleveland-auto-shops-dossier.md') && state.labels.includes('Running check the opening hours'), state.labels.join(' | '));
  rec('failed step shows plain line plus short reason in red and keeps Show command', state.failedText === 'That page failed: HTTP 404' && /rgb\(255/.test(state.failedColor) && state.failedShowCommand, `${state.failedText} / ${state.failedColor}`);
  rec('JSON tool output shows a short summary line with Show raw hidden by default', state.summary === 'Found 8 web results' && state.rawToggle === 'Show raw' && state.rawHidden === true, `${state.summary} / ${state.rawToggle}`);

  // Expand JSON Show raw and verify full text is plain copyable.
  const jsonRaw = await cdp.evalJs(`(() => {
    const search = document.querySelector('#messages .step-row');
    const btn = [...search.querySelectorAll('.step-toggle')].find((b) => b.textContent === 'Show raw');
    btn.click();
    const raw = search.querySelector('.step-result-raw');
    const out = { hidden: raw.classList.contains('hidden'), text: raw.textContent, label: btn.textContent, select: getComputedStyle(raw).userSelect };
    btn.click();
    return out;
  })()`);
  rec('Show raw expands the full JSON output as plain text', jsonRaw.hidden === false && jsonRaw.text.includes('"results"') && jsonRaw.select === 'text', `label=${jsonRaw.label}`);

  rec('file cards show name, type, size and Open for markdown and image files', state.cards.length === 2 && state.cards[0].name === 'cleveland-auto-shops-dossier.md' && /Markdown document/.test(state.cards[0].sub) && /bytes|KB/.test(state.cards[0].sub) && state.cards[0].open === 'Open' && state.cards[0].tag === 'BUTTON' && state.cards[1].name === 'shop-photo.png' && /Image/.test(state.cards[1].sub), JSON.stringify(state.cards));

  // Markdown reply with heading, table and list.
  const reply = '## Cleveland auto shops\n\nHere are the shops I found.\n\n| Shop | Area | Phone | Notes |\n| --- | --- | --- | --- |\n| Alpha Auto Repair | Cleveland Heights | (216) 555-0100 | Family run since 1984. Website lists hours and a contact form, but no online booking yet. |\n| Beta Collision | Euclid | (216) 555-0199 | Good reviews for body work. Site is slow on a phone and has no service list. |\n| Gamma Tires | Lakewood | (216) 555-0142 | Busy tire shop. Only a Facebook page, no own website. |\n\n- Alpha has the clearest service list.\n- Gamma has no website at all.\n\nI wrote all ten shops into cleveland-auto-shops-dossier.md.';
  await cdp.evalJs(`(() => { handleEvent({ type: 'final', text: ${JSON.stringify(reply)} }); handleEvent({ type: 'done' }); scrollToBottom(); return true; })()`);
  await sleep(250);

  // Expand the first Show command for the main screenshot.
  await cdp.evalJs(`(() => { const row = document.querySelector('#messages .step-row'); const b = row.querySelector('.step-toggle'); if (b && b.textContent === 'Show command') b.click(); const s = document.getElementById('chatScroll'); s.scrollTop = Math.min(s.scrollHeight, 120); return true; })()`);
  await sleep(200);
  const replyCheck = await cdp.evalJs(`(() => {
    const bubble = [...document.querySelectorAll('#messages .bubble-row.agent')].pop();
    const body = bubble.querySelector('.bubble-text');
    const table = body.querySelector('.md-table');
    const wrap = body.querySelector('.md-table-wrap');
    const bubbleRect = bubble.getBoundingClientRect();
    const wrapRect = wrap ? wrap.getBoundingClientRect() : null;
    return {
      md: body.classList.contains('md-body'),
      table: !!table,
      headers: table ? [...table.querySelectorAll('thead th')].map((e) => e.textContent) : [],
      rows: table ? table.querySelectorAll('tbody tr').length : 0,
      textHasPipes: body.innerText.includes('|'),
      textHasHash: body.innerText.includes('#'),
      bubbleRight: bubbleRect.right,
      wrapLeft: wrapRect ? wrapRect.left : 0,
      wrapRight: wrapRect ? wrapRect.right : 0,
      viewport: window.innerWidth,
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : '',
      wrapClient: wrap ? wrap.clientWidth : 0,
      wrapScroll: wrap ? wrap.scrollWidth : 0,
    };
  })()`);
  rec('markdown table in a reply renders as a real table with headers and no raw pipes or # marks', replyCheck.md && replyCheck.table && replyCheck.headers.join('|') === 'Shop|Area|Phone|Notes' && replyCheck.rows === 3 && !replyCheck.textHasPipes && !replyCheck.textHasHash, JSON.stringify(replyCheck.headers));
  rec('table stays inside the bubble card at 1280 wide', replyCheck.wrapRight <= replyCheck.bubbleRight + 1 && replyCheck.wrapRight <= replyCheck.viewport, `wrap right=${Math.round(replyCheck.wrapRight)} bubble right=${Math.round(replyCheck.bubbleRight)}`);
  await cdp.shot('run-1280x800.png');
  await cdp.evalJs(`(() => { const c = document.querySelector('#messages .file-card'); if (c) c.scrollIntoView({ block: 'start' }); return true; })()`);
  await sleep(200);
  await cdp.shot('file-cards-1280x800.png');

  // Narrow 640x800: table must stay inside card and scroll sideways inside it if needed.
  await setSize(cdp, 640, 800);
  await cdp.evalJs(`(() => { const bubble = [...document.querySelectorAll('#messages .bubble-row.agent')].pop(); bubble.scrollIntoView({ block: 'start' }); return true; })()`);
  await sleep(250);
  const narrow = await cdp.evalJs(`(() => {
    const bubble = [...document.querySelectorAll('#messages .bubble-row.agent')].pop();
    const wrap = bubble.querySelector('.md-table-wrap');
    const br = bubble.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    return { bubbleLeft: br.left, bubbleRight: br.right, wrapLeft: wr.left, wrapRight: wr.right, viewport: window.innerWidth, docOverflow, wrapClient: wrap.clientWidth, wrapScroll: wrap.scrollWidth, overflowX: getComputedStyle(wrap).overflowX };
  })()`);
  rec('at 640 wide the table stays inside its card and scrolls inside the wrapper, never off screen', narrow.wrapRight <= narrow.bubbleRight + 1 && narrow.wrapRight <= narrow.viewport && !narrow.docOverflow && narrow.overflowX === 'auto', JSON.stringify(narrow));
  await cdp.evalJs(`(() => { const s = document.getElementById('chatScroll'); const bubble = [...document.querySelectorAll('#messages .bubble-row.agent')].pop(); bubble.scrollIntoView({ block: 'start' }); s.scrollTop += 0; return true; })()`);
  await sleep(200);
  await cdp.shot('run-640x800.png');
  await cdp.evalJs(`(() => { const c = document.querySelector('#messages .file-card'); if (c) c.scrollIntoView({ block: 'start' }); return true; })()`);
  await sleep(200);
  await cdp.shot('file-cards-640x800.png');
  await cdp.evalJs(`(() => { const bubble = [...document.querySelectorAll('#messages .bubble-row.agent')].pop(); bubble.scrollIntoView({ block: 'start' }); return true; })()`);
  await sleep(150);

  // Open the real markdown file through its card button and check formatted view + Show raw.
  await setSize(cdp, 1280, 800);
  await cdp.evalJs(`(() => { document.querySelector('#messages .file-card .file-open').click(); return true; })()`);
  await sleep(500);
  let viewer = await cdp.evalJs(`(() => {
    const box = document.getElementById('imageLightbox');
    const stage = document.getElementById('viewerStage');
    const md = stage.querySelector('.viewer-md');
    const raw = stage.querySelector('.viewer-text');
    const rawBtn = document.getElementById('viewerRaw');
    return {
      open: !box.classList.contains('hidden'),
      hasMd: !!md,
      hasTable: !!(md && md.querySelector('.md-table')),
      headers: md && md.querySelector('.md-table') ? [...md.querySelectorAll('thead th')].map((e) => e.textContent) : [],
      mdText: md ? md.innerText : '',
      rawHidden: raw ? raw.classList.contains('hidden') : false,
      rawBtn: rawBtn ? rawBtn.textContent : '',
      rawBtnHidden: rawBtn ? rawBtn.classList.contains('hidden') : true,
      meta: document.getElementById('viewerMeta').textContent,
    };
  })()`);
  rec('opening a markdown file shows formatted headings and a real table, not raw pipes or #', viewer.open && viewer.hasMd && viewer.hasTable && viewer.headers.join('|') === 'Shop|Area|Phone|Notes' && !viewer.mdText.includes('|') && !viewer.mdText.includes('# ') && viewer.rawHidden && viewer.rawBtn === 'Show raw' && !viewer.rawBtnHidden, viewer.headers.join('|'));
  await cdp.shot('viewer-1280x800.png');
  const rawShown = await cdp.evalJs(`(() => {
    document.getElementById('viewerRaw').click();
    const raw = document.querySelector('#viewerStage .viewer-text');
    const md = document.querySelector('#viewerStage .viewer-md');
    const out = { rawVisible: !raw.classList.contains('hidden'), mdHidden: md.classList.contains('hidden'), text: raw.textContent, btn: document.getElementById('viewerRaw').textContent };
    return out;
  })()`);
  const source = fs.readFileSync(fileMd, 'utf8');
  rec('Show raw in the markdown viewer shows the exact source text', rawShown.rawVisible && rawShown.mdHidden && rawShown.text === source && rawShown.btn === 'Show formatted', rawShown.btn);
  await cdp.evalJs(`(() => { document.getElementById('viewerRaw').click(); return true; })()`);
  await sleep(150);

  // Narrow viewer screenshot.
  await setSize(cdp, 640, 800);
  await sleep(250);
  await cdp.shot('viewer-640x800.png');
  const narrowViewer = await cdp.evalJs(`(() => {
    const wrap = document.querySelector('#viewerStage .md-table-wrap');
    const stage = document.getElementById('viewerStage').getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    return { stageRight: stage.right, wrapRight: wr.right, overflowX: getComputedStyle(wrap).overflowX, docOverflow, wrapClient: wrap.clientWidth, wrapScroll: wrap.scrollWidth };
  })()`);
  rec('viewer table at 640 wide stays in the viewer and scrolls inside its wrapper', narrowViewer.wrapRight <= narrowViewer.stageRight + 1 && !narrowViewer.docOverflow && narrowViewer.overflowX === 'auto', JSON.stringify(narrowViewer));
  await cdp.evalJs(`(() => { document.getElementById('viewerClose').click(); return true; })()`);
  await sleep(150);

  fs.writeFileSync(path.join(OUT, 'gui-results.json'), JSON.stringify({ results, replyCheck, narrow, viewer, rawShown, narrowViewer }, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`GUI checks: ${results.length}, failed: ${failed}`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
