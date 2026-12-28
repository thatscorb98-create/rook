'use strict';
// Piece 69b real Electron proof: long What's new notes at 1280x800, 640x800 and 390x844.
const fs = require('fs');
const path = require('path');
const SHOTS = path.join(process.cwd(), 'docs/proof-p69b/shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect(port = 9585) {
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!page) throw new Error('target not found');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1800)); return r.result ? r.result.value : undefined; };
  const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); console.log('SHOT', name); };
  return { ws, send, evalJs, shot, page };
}
const LONG_NOTES_BASE = [
  "The What's new card always fits the screen now. The title and Close stay pinned at the top, the release notes scroll inside the card with a visible scrollbar, and Full release stays pinned at the bottom. Close is a 48dp tap target on phone and at least 44px on desktop.",
  "Long unbroken lines wrap inside the card instead of widening it off screen. Example link: https://github.com/thatscorb98-create/rook/commit/742f7dc549589d6696c93ec624d3f9ef282f6e32?diff=split&w=1&notes=whats-new-overflow-check-very-long-query-string",
  "Commit hash check: 742f7dc549589d6696c93ec624d3f9ef282f6e32f1e9dff63c561fb1d03786754e926935a75836b3bc7f703959cb324ea7246c68f1e9dff63c561fb1d03786754",
  "The same shared constrained wrapper bounds the update and update-failure card, the desktop approval window and the skill sheet, so a long message shrinks and scrolls its body while the action row stays reachable.",
  "The look and copy are unchanged: normal black-blue, Abliterated dark red with no pink, same Close and Full release labels.",
  "Notes item 6: booking, payment, vault and video settings cards keep their scrolling pages and long links now wrap inside each card instead of widening the page.",
  "Notes item 7: the scroll thumb inside the card shows there is more below, and the card takes at most the window height minus a small margin.",
  "Notes item 8: Close is always reachable at every size, even with a long release-notes list that is much taller than the screen.",
  "Notes item 9: the body uses normal momentum scroll and overscroll is contained inside the card.",
  "Notes item 10: the final action row stays outside the scrolling body so Full release is always visible.",
  "Notes item 11: desktop 0.47.0, phone 1.63.0 (versionCode 88).",
  "Notes item 12: end of base release notes for the What's new overflow proof."
];
const LONG_NOTES = [];
for (let i = 1; i <= 28; i++) {
  const base = LONG_NOTES_BASE[(i - 1) % LONG_NOTES_BASE.length];
  LONG_NOTES.push(`Item ${i} of 28: ${base}`);
}
LONG_NOTES.push("End of the long release-notes list. The body must scroll inside the card at every proof size, with the Close button and Full release action still on screen.");
async function size(cdp, w, h) {
  await cdp.evalJs(`window.rook.proofResize(${w},${h})`);
  await sleep(500);
}
async function measure(cdp) {
  return await cdp.evalJs(`(()=>{
    const vw = innerWidth, vh = innerHeight;
    const wrap = document.getElementById('whatsNewWrap');
    const card = wrap.querySelector('.whats-new-card');
    const head = wrap.querySelector('.dialog-head');
    const close = document.getElementById('whatsNewClose');
    const body = wrap.querySelector('.whats-new-body');
    const action = wrap.querySelector('.constrained-dialog-actions');
    const release = document.getElementById('whatsNewRelease');
    const rect = (e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) }; };
    return {
      viewport: { w: vw, h: vh },
      card: rect(card), head: rect(head), close: rect(close), body: rect(body), action: rect(action), release: rect(release),
      cardBottomMargin: Math.round(vh - card.getBoundingClientRect().bottom),
      cardFits: card.getBoundingClientRect().top >= 0 && card.getBoundingClientRect().bottom <= vh,
      closeVisible: close.offsetParent !== null && close.getBoundingClientRect().top >= 0 && close.getBoundingClientRect().bottom <= vh,
      closeTap: close.getBoundingClientRect().height >= 44 && close.getBoundingClientRect().width >= 44,
      actionVisible: action.getBoundingClientRect().top >= body.getBoundingClientRect().bottom - 1 && action.getBoundingClientRect().bottom <= vh,
      bodyScrollable: body.scrollHeight > body.clientHeight + 2,
      bodyScroll: { scrollTop: Math.round(body.scrollTop), clientHeight: body.clientHeight, scrollHeight: body.scrollHeight, offsetWidth: body.offsetWidth, clientWidth: body.clientWidth },
      bodyScrollbarGutter: body.offsetWidth - body.clientWidth,
      longLineWrapped: body.scrollWidth <= body.clientWidth + 1,
      cardNotWider: card.getBoundingClientRect().left >= 0 && card.getBoundingClientRect().right <= vw,
      pageNoHScroll: document.documentElement.scrollWidth <= vw + 1,
      title: document.getElementById('whatsNewTitle').textContent,
      closeText: close.textContent.trim(), releaseText: release.textContent.trim()
    };
  })()`);
}
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const cdp = await connect();
  await size(cdp, 1280, 800);
  await sleep(1200);
  // Close any first-run card, then force the long release-notes state in the real UI.
  await cdp.evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Close'&&x.offsetParent!==null); if(b) b.click(); return true;})()`);
  const mode = await cdp.evalJs(`typeof mode !== 'undefined' ? mode : 'unknown'`);
  const notes = JSON.stringify(LONG_NOTES);
  if (mode !== 'NORMAL') {
    await cdp.evalJs(`(async()=>{ await switchMode('NORMAL'); return mode; })()`);
    await sleep(800);
  }
  await cdp.evalJs(`(()=>{ whatsNewState = { show: true, version: '1.63.0', title: "What's new in Rook 1.63.0", notes: ${notes} }; renderWhatsNew(); return true; })()`);
  await sleep(500);
  const R = { modeAtStart: mode, sizes: {} };
  for (const [w, h] of [[1280, 800], [640, 800], [390, 844]]) {
    const key = `${w}x${h}`;
    await size(cdp, w, h);
    await cdp.evalJs(`(()=>{ const b=document.querySelector('.whats-new-body'); b.scrollTop = 0; return true; })()`);
    await sleep(300);
    await cdp.shot(`whatsnew-${key}.png`);
    R.sizes[key] = await measure(cdp);
    await cdp.evalJs(`(()=>{ const b=document.querySelector('.whats-new-body'); b.scrollTop = Math.round((b.scrollHeight - b.clientHeight) * 0.55); return b.scrollTop; })()`);
    await sleep(300);
    await cdp.shot(`whatsnew-scrolled-${key}.png`);
    R.sizes[key + '-scrolled'] = await measure(cdp);
  }
  // Abliterated: hidden by design; force visibility proof-only to check the dark red palette, no pink.
  await size(cdp, 1280, 800);
  await cdp.evalJs(`(async()=>{ await switchMode('ABLITERATED'); return mode; })()`);
  await sleep(1000);
  R.modeAbliterated = await cdp.evalJs(`mode`);
  R.abliteratedHiddenByDesign = await cdp.evalJs(`document.getElementById('whatsNewWrap').classList.contains('hidden')`);
  await cdp.evalJs(`(()=>{ document.getElementById('whatsNewWrap').classList.remove('hidden'); const b=document.querySelector('.whats-new-body'); b.scrollTop = 0; return true; })()`);
  await sleep(400);
  await cdp.shot('whatsnew-abliterated-1280x800.png');
  R.abliterated = await measure(cdp);
  R.abliteratedColors = await cdp.evalJs(`(()=>{
    const cs = (sel, pseudo) => { const e = document.querySelector(sel); const c = getComputedStyle(e, pseudo || null); return { color: c.color, background: c.backgroundImage, border: c.borderColor, outline: c.outlineColor }; };
    return { card: cs('.whats-new-card'), close: cs('#whatsNewClose'), body: cs('.whats-new-body'), thumb: cs('.whats-new-body', '::-webkit-scrollbar-thumb') };
  })()`);
  // Restore Normal before the next proof step.
  await cdp.evalJs(`(async()=>{ await switchMode('NORMAL'); return mode; })()`);
  await sleep(800);
  fs.writeFileSync('/tmp/p69b_whatsnew_result.json', JSON.stringify(R, null, 2));
  console.log(JSON.stringify(R, null, 2));
  console.log('P69B WHATSNEW PROOF DONE');
  process.exit(0);
})().catch((e) => { console.error('DRIVE FAIL', e); try { fs.writeFileSync('/tmp/p69b_whatsnew_error.txt', String((e && e.stack) || e)); } catch (_) {} process.exit(1); });
