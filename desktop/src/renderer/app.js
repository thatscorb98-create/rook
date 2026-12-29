'use strict';
/* Rook desktop window. Talks to the main process only through window.rook (preload.js). */

const $ = (id) => document.getElementById(id);

const ICONS = {
  rook: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h3v3h2V4h2v3h2V4h3v4l-2 2v3h2l1 5H4l1-5h2V9L6 8z"/><path d="M5 18h14v2H5z"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/></svg>',
  attach: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.4 3.4 0 0 1 4.8 4.8l-8.2 8.2a1.8 1.8 0 0 1-2.6-2.6l7.4-7.4"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 16V6a2 2 0 0 1 2-2h9"/></svg>',
  retry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M4 17l5-5 4 4 3-3 4 4"/></svg>',
};

let mode = 'NORMAL';
let busy = false;
let live = null; // { row, textEl }
let pendingAttachments = [];
let lastTurn = null;
let currentView = 'chat';
let syncState = null;
let lastGithubCode = null;
let currentHandoffs = [];
let handoffNodes = new Map();
let botChat = null;
let pendingBotChat = null;
const bubbleMeta = new WeakMap();
let sheetInfo = null;
let updateState = null;
let updateDismissed = false;
let updateDismissedVersion = '';
let whatsNewState = { show: false, version: '', title: '', notes: [] };
let wfState = { list: [], selectedId: 'money-loop', detailId: '', edit: null, layout: null, layoutKey: '', canvas: null, poll: null, raf: null };
let libState = { kind: 'all', botId: 0, query: '' };
// Piece 42: Vault, Models and Rules screen state.
let vaultUi = { formOpen: false, editId: null, message: '', error: '', pinError: '', form: { kind: 'login', name: '', site: '', url: '', username: '', password: '', note: '' }, botId: 1, confirmCopyId: null, exportMessage: '', exportError: '', onePasswordMessage: '', onePasswordError: '', search: '' };
let browserVaultOffer = null;
let modelsUi = { formOpen: false, editId: null, message: '', error: '', testing: false, results: [] };
let rulesUi = { formOpen: false, editId: null, message: '', error: '', form: { name: '', actionType: 'send_email', match: '', outcome: 'deny' } };
// Piece 43: group chats and lead check-in state.
let groupsUi = { formOpen: false, editId: null, message: '', error: '', form: { name: '', botIds: [], everyoneReplies: false } };
let groupChatUi = { threadId: null, state: null, messages: [], busy: false, thinking: null, loading: false };
// Piece 72: saved teams, rules, run chat, history and .rookpack settings.
let teamsUi = { formOpen: false, editId: null, message: '', error: '', form: { name: '', botIds: [], leadId: -1, handoff: '' }, rulesOpen: null, addOpen: null, deleteId: null, importPreview: null, importText: '', importError: '' };
let teamChatUi = { teamId: null, state: null, messages: [], busy: false, thinking: null };
let teamRulesDraft = null;
// Piece 44: option hubs and one settings page per bot.
let hubArea = '';
let approvalInboxState = null;
let approvalsRenderSeq = 0;
let botSettings = null;
let followUpsBotId = 0;
let runRows = [];
let handoffRows = [];
let botsUi = { formOpen: false, name: '', job: '', color: 'blue', notify: true, message: '', error: '', editId: null, template: 'blank', instructions: '', model: '', denyApps: new Set(), denyTools: new Set(), selectedId: null, query: '', showHidden: false };
// Piece 74: chats list, find in chat, bot sidebar sections and live states.
let chatOrgUi = { sessions: [], activeSessionId: 0, panelOpen: false, showHiddenChats: false, findOpen: false, findQuery: '', findMatches: [], findIndex: -1, botSections: [] };
// Piece 85: channels list, active channel and editor state.
let channelUi = { channels: [], activeChannelId: 0, off: false, visibilityLine: '', abliteratedLine: '', syncNote: '', editor: null, error: '' };
// Piece 87: recorded routines and the active recording state.
let routineUi = { routines: [], rules: { honestLimit: '', approvalNote: '' }, channel: null, error: '', message: '', replay: {}, busy: false };
let recordUi = { active: false };
// Piece 71: Marketplace packs, shared teams and the built-in gallery.
let marketplaceUi = { preview: null, packText: '', error: '', message: '', pendingPick: false };
function applyBotTemplate(t) {
  const tpl = t || { key: 'blank', label: 'Blank', job: '', instructions: '', color: 'blue', model: '', denyApps: [], denyTools: [], notify: true };
  botsUi.template = tpl.key; botsUi.name = tpl.key === 'blank' ? '' : tpl.label; botsUi.job = tpl.job || '';
  botsUi.instructions = tpl.instructions || ''; botsUi.model = tpl.model || ''; botsUi.color = tpl.color || 'blue';
  botsUi.notify = tpl.notify !== false; botsUi.denyApps = new Set(tpl.denyApps || []); botsUi.denyTools = new Set(tpl.denyTools || []);
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function botAvatarEl(bot, cls) {
  const b = bot || {};
  const a = el('span', 'bot-avatar' + (cls ? ' ' + cls : ''), (typeof BotPresence !== 'undefined' ? BotPresence.initials(b.name) : 'R'));
  a.style.background = botColor(b.color);
  a.style.backgroundImage = 'linear-gradient(160deg, rgba(255,255,255,0.18), rgba(0,0,0,0.18))';
  a.setAttribute('aria-hidden', 'true');
  return a;
}

function emptyState(parent, line, buttonLabel, onClick, id) {
  const box = el('div', 'empty-state');
  if (id) box.id = id;
  box.appendChild(el('p', null, line));
  if (buttonLabel && typeof onClick === 'function') {
    const b = el('button', 'primary-btn', buttonLabel);
    b.type = 'button';
    b.onclick = onClick;
    box.appendChild(b);
  }
  parent.appendChild(box);
  return box;
}

function updateChatHeader() {
  const name = document.getElementById('chatHeaderName');
  const status = document.getElementById('chatHeaderStatus');
  const av = document.getElementById('chatHeaderAvatar');
  if (!name || !status || !av) return;
  const active = chatOrgUi.sessions.find((s) => Number(s.id) === Number(chatOrgUi.activeSessionId));
  name.textContent = mode === 'ABLITERATED' ? 'Rook' : (active && active.title ? active.title : 'Rook');
  name.title = mode === 'ABLITERATED' ? '' : 'Rename this chat';
  status.textContent = mode === 'ABLITERATED' ? 'Abliterated · incognito' : (busy ? 'Working on it...' : 'Online · ready to help');
  if (av) {
    av.textContent = (typeof BotPresence !== 'undefined' ? BotPresence.initials('Rook') : 'R');
    av.style.background = botColor('blue');
    av.style.backgroundImage = 'linear-gradient(160deg, rgba(255,255,255,0.18), rgba(0,0,0,0.18))';
  }
}

let lastDayKey = '';
function dayKeyOf(at) {
  const d = new Date(Number(at));
  if (!Number.isFinite(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function dayLabelOf(at) {
  const d = new Date(Number(at));
  const now = new Date();
  const k = dayKeyOf(at);
  if (k === dayKeyOf(now)) return 'Today';
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (k === dayKeyOf(y)) return 'Yesterday';
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}
function daySepNode(at) {
  const k = dayKeyOf(at);
  if (!k || k === lastDayKey) return null;
  lastDayKey = k;
  const n = el('div', 'day-sep', dayLabelOf(at));
  n.dataset.day = k;
  return n;
}


function sizeText(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function isMarkdownName(name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  return ext === 'md' || ext === 'markdown';
}

function fileTypeText(name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  if (!ext || ext === name.toLowerCase()) return 'File';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'Image';
  return ext.toUpperCase();
}

function looksJsonText(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s || !(s.startsWith('{') || s.startsWith('['))) return false;
  try { const v = JSON.parse(s); return v != null && typeof v === 'object'; } catch (e) { return false; }
}

function cleanThinking(text) {
  let s = String(text == null ? '' : text).trim();
  if (!s) return '';
  if (s.startsWith('{') || s.startsWith('[')) {
    try {
      const v = JSON.parse(s);
      if (!v || typeof v !== 'object' || Array.isArray(v)) return '';
      const inner = v.thinking || v.reason || v.text || v.summary || '';
      s = typeof inner === 'string' ? inner : '';
    } catch (e) { return ''; }
  }
  s = s.replace(/\s+/g, ' ').trim().slice(0, 90);
  return s.startsWith('{') || s.startsWith('[') ? '' : s;
}

function renderInline(container, spans) {
  for (const s of spans || []) {
    const text = s && s.text != null ? String(s.text) : '';
    if (!text) continue;
    let node;
    if (s.bold) node = el('strong', null, text);
    else if (s.italic) node = el('em', null, text);
    else if (s.code) node = el('code', null, text);
    else if (s.linkUrl) {
      node = el('a', 'md-link', text);
      node.href = s.linkUrl;
      node.onclick = (e) => { e.preventDefault(); window.rook.openUrl(s.linkUrl); };
    } else node = document.createTextNode(text);
    container.appendChild(node);
  }
}

function renderMarkdownInto(container, text) {
  container.innerHTML = '';
  const md = window.RookMarkdown;
  if (!md) { container.textContent = text; return; }
  const blocks = md.parse(text);
  for (const b of blocks) {
    if (b.type === 'heading') {
      const h = el('h' + Math.min(3, b.level || 1), 'md-h' + Math.min(3, b.level || 1));
      renderInline(h, b.spans);
      container.appendChild(h);
    } else if (b.type === 'paragraph') {
      const p = el('p', 'md-p');
      renderInline(p, b.spans);
      container.appendChild(p);
    } else if (b.type === 'list') {
      const list = el(b.ordered ? 'ol' : 'ul', 'md-list');
      for (const item of b.items || []) {
        const li = el('li');
        renderInline(li, item.spans);
        list.appendChild(li);
      }
      container.appendChild(list);
    } else if (b.type === 'quote') {
      const q = el('blockquote', 'md-quote');
      renderInline(q, b.spans);
      container.appendChild(q);
    } else if (b.type === 'code') {
      container.appendChild(el('pre', 'md-code', b.text || ''));
    } else if (b.type === 'table') {
      const wrap = el('div', 'md-table-wrap');
      const table = el('table', 'md-table');
      const thead = el('thead');
      const hr = el('tr');
      for (const cell of b.headers || []) {
        const th = el('th');
        renderInline(th, typeof cell === 'string' ? md.inline(cell) : cell);
        hr.appendChild(th);
      }
      thead.appendChild(hr);
      table.appendChild(thead);
      const tbody = el('tbody');
      for (const row of b.rows || []) {
        const tr = el('tr');
        for (const cell of row) {
          const td = el('td');
          renderInline(td, typeof cell === 'string' ? md.inline(cell) : cell);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
      container.appendChild(wrap);
    }
  }
}

function renderAgentText(t, text) {
  const s = String(text == null ? '' : text);
  const md = window.RookMarkdown;
  if (md && md.hasMarkdown(s)) {
    t.classList.add('md-body');
    renderMarkdownInto(t, s);
  } else {
    t.classList.remove('md-body');
    t.textContent = s;
  }
}

function bindToggle(button, target, onLabel, offLabel) {
  button.type = 'button';
  button.setAttribute('aria-expanded', 'false');
  button.onclick = (e) => {
    if (e) e.stopPropagation();
    const hidden = target.classList.toggle('hidden');
    button.textContent = hidden ? onLabel : offLabel;
    button.setAttribute('aria-expanded', hidden ? 'false' : 'true');
  };
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
}

function applyMode(modeName) {
  mode = modeName === 'ABLITERATED' ? 'ABLITERATED' : 'NORMAL';
  const abl = mode === 'ABLITERATED';
  document.body.classList.toggle('mode-abliterated', abl);
  document.body.classList.toggle('mode-normal', !abl);
  $('modePill').textContent = abl ? 'Abliterated' : 'Online';
  $('incognitoBadge').classList.toggle('hidden', !abl);
  $('normalBtn').classList.toggle('active', !abl);
  $('abliBtn').classList.toggle('active', abl);
  $('input').placeholder = abl ? 'incognito: message' : 'type a message';
  $('composerNote').textContent = abl ? 'Incognito: nothing from this chat is saved. Temp files are deleted when you leave this mode or close the app.' : 'Enter sends. Shift+Enter adds a new line.';
  const notice = $('notice');
  if (abl) {
    notice.textContent = 'Incognito session. Nothing from this chat is saved to memory. Its temp files are wiped when you leave this mode or close the app.';
    notice.classList.remove('hidden');
  } else {
    notice.classList.add('hidden');
  }
  // Abliterated never shows the update card or the What's new card.
  if (typeof renderUpdate === 'function') renderUpdate();
  if (typeof renderWhatsNew === 'function') renderWhatsNew();
  if (typeof renderLibrary === 'function' && currentView === 'library') renderLibrary();
  for (const name of ['workshop', 'workflows']) {
    const tab = document.querySelector('.tab-btn[data-view="' + name + '"]');
    if (tab) tab.classList.toggle('hidden', abl);
    if (abl && currentView === name) showView('chat');
  }
  if (typeof updateChatHeader === 'function') updateChatHeader();
  if (typeof renderChannelButton === 'function') renderChannelButton();
  if (typeof refreshApprovalBadges === 'function') refreshApprovalBadges();
  if (currentView === 'approvals') renderApprovals();
  $('attachStatus').classList.toggle('hidden', pendingAttachments.length === 0);
  renderAttachStatus();
}

function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' MB';
  if (v >= 1024) return (v / 1024).toFixed(0) + ' KB';
  return v + ' bytes';
}

function renderWhatsNew() {
  const wrap = $('whatsNewWrap');
  if (!wrap) return;
  const w = whatsNewState || {};
  const visible = mode === 'NORMAL' && !!w.show;
  wrap.classList.toggle('hidden', !visible);
  if (!visible) return;
  $('whatsNewTitle').textContent = w.title || `What's new in Rook ${w.version || ''}`.trim();
  const list = $('whatsNewList');
  list.innerHTML = '';
  for (const line of (w.notes || [])) list.appendChild(el('li', null, line));
}

function renderUpdate() {
  const wrap = $('updateWrap');
  if (!wrap) return;
  const u = updateState;
  const checkFailed = !!(u && u.phase === 'check-error' && u.error);
  const failed = !!(u && u.available && (u.phase === 'failed' || u.phase === 'error'));
  // Self check is done in the main process: selfCheckBlocked refuses equal or older releases.
  const visible = !!(mode !== 'ABLITERATED' && u && !u.suppressed && !u.selfCheckBlocked && (u.available || checkFailed) && !updateDismissed);
  wrap.classList.toggle('hidden', !visible);
  if (!visible) return;
  $('updateTitle').textContent = checkFailed ? 'Could not check for updates' : failed ? 'Update did not finish' : `Rook ${u.version} is ready`;
  const line = $('updateLine');
  const err = $('updateError');
  const prog = $('updateProgress');
  const bar = $('updateProgressBar');
  const btn = $('updateBtn');
  const later = $('updateLaterBtn');
  const skip = $('updateSkipBtn');
  const active = u.phase === 'downloading' || u.phase === 'installing';
  if (checkFailed) {
    line.textContent = u.error;
    prog.classList.add('hidden');
    err.textContent = '';
    err.classList.add('hidden');
    btn.textContent = 'Retry';
    btn.disabled = false;
    later.classList.add('hidden');
    skip.classList.add('hidden');
    return;
  }
  if (failed) {
    line.textContent = `Rook is still version ${u.currentVersion || 'not updated'}.`;
    prog.classList.add('hidden');
    err.textContent = u.error || 'Update failed.';
    err.classList.remove('hidden');
    btn.textContent = 'Try again';
    btn.disabled = false;
    later.classList.remove('hidden');
    skip.classList.add('hidden');
    return;
  }
  later.classList.remove('hidden');
  skip.classList.remove('hidden');
  if (u.phase === 'downloading') {
    const pct = u.total ? Math.max(0, Math.min(100, Math.round((u.received * 100) / u.total))) : 0;
    line.textContent = `Downloading Rook ${u.version}... ${pct}% of ${fmtBytes(u.total || u.size)}`;
    prog.classList.remove('hidden');
    bar.style.width = pct + '%';
    err.classList.add('hidden');
  } else if (u.phase === 'installing') {
    line.textContent = 'Installing over the old version and restarting Rook...';
    prog.classList.add('hidden');
    err.classList.add('hidden');
  } else if (u.phase === 'waiting') {
    line.textContent = 'A job is running. Rook will update when the job finishes.';
    prog.classList.add('hidden');
    err.classList.add('hidden');
  } else if (u.phase === 'ready') {
    line.textContent = 'Update downloaded and verified. Tap Update to install in place and keep your chats.';
    prog.classList.add('hidden');
    err.classList.add('hidden');
  } else {
    line.textContent = `Version ${u.version} · Download size ${fmtBytes(u.size)}`;
    prog.classList.add('hidden');
    err.classList.add('hidden');
  }
  btn.textContent = active ? 'Updating...' : 'Update';
  btn.disabled = active;
  later.disabled = active;
  skip.disabled = active;
}

function updateAboutText(u, fallbackVersion) {
  if (u && u.about) return u.about;
  const cur = (u && u.currentVersion) || fallbackVersion || '';
  const latest = (u && u.latestVersion) || 'not checked yet';
  let checked = 'never';
  if (u && u.lastCheckedAt) { try { checked = new Date(u.lastCheckedAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; } catch (e) { checked = 'never'; } }
  let line = `Your version: ${cur || 'unknown'} · Latest version: ${latest} · Last checked: ${checked}`;
  const failedError = u && ((u.phase === 'failed' && u.error) || u.failure);
  if (failedError) line += ` · Last update failed: ${failedError}`;
  return line;
}

function attachCardEl(a, removable, onRemove) {
  const x = typeof a === 'string' ? { name: a } : (a || {});
  const kind = x.kind || '';
  const card = el('div', 'attach-card' + (kind === 'image' ? ' is-image' : ''));
  const thumbSrc = x.thumb || (x.kind === 'image' && x.base64 ? `data:${x.mime || 'image/jpeg'};base64,${x.base64}` : '');
  if (thumbSrc) {
    const img = el('img', 'attach-thumb');
    img.src = thumbSrc; img.alt = x.name || 'Picture';
    card.appendChild(img);
  } else {
    const icon = el('span', 'attach-icon');
    icon.innerHTML = kind === 'image' ? ICONS.image : ICONS.file;
    card.appendChild(icon);
  }
  const meta = el('div', 'attach-meta');
  meta.appendChild(el('div', 'attach-name', x.name || 'File'));
  const sub = [x.label || '', x.size || (typeof x.bytes === 'number' ? sizeText(x.bytes) : '')].filter(Boolean).join(' · ');
  if (sub) meta.appendChild(el('div', 'attach-sub', sub));
  card.appendChild(meta);
  if (removable) {
    const rm = el('button', 'attach-remove', '×');
    rm.type = 'button'; rm.title = 'Remove';
    rm.onclick = (ev) => { ev.stopPropagation(); if (onRemove) onRemove(); };
    card.appendChild(rm);
  }
  return card;
}

function renderAttachStatus() {
  const box = $('attachStatus');
  box.innerHTML = '';
  if (!pendingAttachments.length) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.appendChild(el('span', 'muted', 'Attached: '));
  pendingAttachments.forEach((a, i) => {
    const card = attachCardEl(a, true, () => { pendingAttachments.splice(i, 1); renderAttachStatus(); });
    card.classList.add('pending');
    box.appendChild(card);
  });
}

function acceptAttachResult(r) {
  if (!r || !r.ok) { toast((r && r.error) || 'Could not attach that file.'); return; }
  for (const e of r.errors || []) { toast(e); addAgentBubble(e, true, false); }
  for (const a of r.attachments || []) pendingAttachments.push(a);
  renderAttachStatus();
}

function scrollToBottom() {
  const s = $('chatScroll');
  if (!s) return;
  s.scrollTop = s.scrollHeight;
  updateJumpBottom();
}
function updateJumpBottom() {
  const s = $('chatScroll'), btn = $('jumpBottomBtn');
  if (!s || !btn) return;
  const away = s.scrollHeight - s.scrollTop - s.clientHeight;
  btn.classList.toggle('hidden', away < 160);
}

function renderWelcome() {
  const w = el('div', 'welcome');
  w.appendChild(el('h2', null, mode === 'ABLITERATED' ? "Hi Corbin. I'm Rook. Incognito." : "Hi Corbin. I'm Rook."));
  w.appendChild(el('p', null, mode === 'ABLITERATED'
    ? 'Ask anything. This session is not saved to memory and its temp files are deleted when you leave Abliterated mode or close the app.'
    : 'Ask a question, make a file, draw a picture, or hand me a web page to read.'));
  const sug = el('div', 'suggestions');
  const prompts = mode === 'ABLITERATED'
    ? ['Write a short story about a lighthouse', 'Draw a picture of a rook on a dark red board']
    : ['Remember that my favourite colour is teal', 'Write a notes.md file with three project ideas', 'Draw a picture of a rook on a dark blue board', 'Open example.com and tell me its title'];
  for (const p of prompts) {
    const b = el('button', 'suggestion', p);
    b.onclick = () => { $('input').value = p; $('input').focus(); autoGrow(); };
    sug.appendChild(b);
  }
  w.appendChild(sug);
  $('messages').appendChild(w);
}

function quietTime(at) {
  try { return new Date(at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
}
function msgAvatar(who, isUser) {
  const a = el('span', 'msg-avatar ' + (isUser ? 'user-avatar' : 'agent-avatar'), isUser ? 'You' : (who || 'RO'));
  a.setAttribute('aria-hidden', 'true');
  return a;
}
function addUserBubble(text, attachments, noSep, at) {
  if (!noSep && $('messages')) {
    const sep = daySepNode(Date.now());
    if (sep) $('messages').appendChild(sep);
  }
  const row = el('div', 'bubble-row user');
  const b = el('div', 'bubble user-bubble');
  const shown = text || (attachments && attachments.length ? '' : '');
  if (shown) b.appendChild(el('p', 'bubble-text', shown));
  if (attachments && attachments.length) {
    const cards = el('div', 'attach-cards');
    for (const a of attachments) cards.appendChild(attachCardEl(a, false));
    b.appendChild(cards);
  }
  b.dataset.time = quietTime(at);
  row.appendChild(b);
  row.appendChild(msgAvatar('', true));
  $('messages').appendChild(row);
  scrollToBottom();
}

async function saveAnswerResult(text) {
  if (mode === 'ABLITERATED') { toast('Save result is off in Abliterated mode.'); return; }
  const r = await window.rook.saveResult(text, '');
  if (!r || !r.ok) { toast((r && r.error) || 'Could not save the result.'); return; }
  toast(r.message || 'Saved result in the Library.');
  if (currentView === 'library') renderLibrary();
}

async function shareAnswerPage(text) {
  const r = await window.rook.pagesShare(text);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not publish the page. The content is saved on this laptop.'); return; }
  if (r.copied) toast('Link copied.');
  else if (r.removed) toast('Page removed. The link no longer works.');
  else toast('Page published.');
}

function addActions(bubble, text, isLastAgent) {
  const row = el('div', 'bubble-actions');
  const copy = el('button', 'mini-btn', 'Copy');
  copy.onclick = () => { window.rook.copy(text); toast('Copied.'); };
  row.appendChild(copy);
  if (mode !== 'ABLITERATED') {
    const share = el('button', 'mini-btn', 'Share');
    share.onclick = () => { shareAnswerPage(text); };
    row.appendChild(share);
  }
  if (isLastAgent) {
    const retry = el('button', 'mini-btn', 'Retry');
    retry.onclick = () => retryLast(text);
    row.appendChild(retry);
  }
  bubble.appendChild(row);
}

function addAgentBubble(text, isError, isLastAgent, meta) {
  const row = el('div', 'bubble-row agent');
  const b = el('div', 'bubble agent-bubble' + (isError ? ' error' : ''));
  b.dataset.time = quietTime(meta && meta.at);
  const t = el('div', 'bubble-text');
  renderAgentText(t, text);
  b.appendChild(t);
  if (!isError) addActions(b, text, isLastAgent);
  row.appendChild(msgAvatar(meta && meta.avatar ? meta.avatar : 'RO', false));
  row.appendChild(b);
  $('messages').appendChild(row);
  const info = {
    row, b, reply: String(text || ''), isError: !!isError, finished: !!isError,
    job: (meta && meta.job) || '', steps: (meta && meta.steps) || [], offerShown: false, offerEl: null,
  };
  bubbleMeta.set(b, info);
  attachBubbleLongPress(b, info);
  scrollToBottom();
  return { row, b, t, info };
}

function hideBubbleMenu() {
  const m = $('bubbleMenu');
  if (m) { m.classList.add('hidden'); m.innerHTML = ''; }
}

function hideSkillSheet() {
  const s = $('skillSheet');
  if (s) s.classList.add('hidden');
  sheetInfo = null;
}

function skillActionLabel(action) {
  if (action === 'save_skill') return 'Save as skill';
  if (action === 'save_result') return 'Save result';
  if (action === 'share') return 'Share';
  if (action === 'copy') return 'Copy';
  if (action === 'delete') return 'Delete';
  return '';
}

function openSkillSheet(info) {
  if (mode === 'ABLITERATED') { toast('Skills are off in Abliterated mode. Nothing is saved.'); return; }
  hideBubbleMenu();
  const draft = window.rook.skillDraft(info.job || '', info.steps || [], info.reply || '');
  sheetInfo = info;
  $('skillName').value = draft.name;
  $('skillSteps').value = draft.steps;
  $('skillError').textContent = '';
  $('skillSaveBtn').disabled = false;
  $('skillSheet').classList.remove('hidden');
  $('skillName').focus();
}

function openBubbleMenu(x, y, info) {
  hideBubbleMenu();
  const actions = window.rook.skillActions({ role: 'agent', isError: info.isError, text: info.reply, isNormal: mode === 'NORMAL' });
  if (!actions || !actions.length) return;
  const menu = $('bubbleMenu');
  menu.innerHTML = '';
  for (const action of actions) {
    const btn = el('button', action === 'delete' ? 'danger' : '', skillActionLabel(action));
    btn.type = 'button';
    btn.onclick = () => {
      hideBubbleMenu();
      if (action === 'save_skill') openSkillSheet(info);
      else if (action === 'save_result') saveAnswerResult(info.reply);
      else if (action === 'share') shareAnswerPage(info.reply);
      else if (action === 'copy') { window.rook.copy(info.reply); toast('Copied.'); }
      else if (action === 'delete') {
        if (info.offerEl) info.offerEl.remove();
        info.row.remove();
      }
    };
    menu.appendChild(btn);
  }
  menu.classList.remove('hidden');
  const w = menu.offsetWidth || 170;
  const h = menu.offsetHeight || 120;
  const left = Math.min(Math.max(8, x), Math.max(8, window.innerWidth - w - 8));
  const top = Math.min(Math.max(8, y), Math.max(8, window.innerHeight - h - 8));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
}

function attachBubbleLongPress(b, info) {
  let timer = null;
  let sx = 0, sy = 0;
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
  b.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !info.finished) return;
    sx = e.clientX; sy = e.clientY;
    cancel();
    timer = setTimeout(() => { timer = null; openBubbleMenu(sx, sy, info); }, 520);
  });
  b.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) cancel(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, cancel));
  b.addEventListener('contextmenu', (e) => {
    e.preventDefault(); cancel();
    if (info.finished) openBubbleMenu(e.clientX, e.clientY, info);
  });
}

function addSkillOffer(info) {
  if (mode !== 'NORMAL' || !info || info.offerShown || info.isError) return;
  const line = el('div', 'skill-offer');
  line.title = 'Save as skill';
  const open = () => { line.remove(); info.offerEl = null; openSkillSheet(info); };
  line.onclick = open;
  line.style.cursor = 'pointer';
  line.appendChild(el('span', 'skill-offer-text', 'Save this as a skill?'));
  const save = el('button', 'mini-btn save', 'Save');
  save.type = 'button';
  save.onclick = (e) => { e.stopPropagation(); open(); };
  const no = el('button', 'mini-btn', 'No');
  no.type = 'button';
  no.onclick = (e) => { e.stopPropagation(); line.remove(); info.offerEl = null; };
  line.appendChild(save);
  line.appendChild(no);
  $('messages').appendChild(line);
  info.offerShown = true;
  info.offerEl = line;
  scrollToBottom();
}

function addStep(label, state, opts) {
  const o = opts || {};
  const row = el('div', 'step-row note-row ' + state);
  row.dataset.label = String(label || '');
  row.dataset.side = 'agent';
  if (!o.note) row.classList.add('hidden');
  const avatar = el('span', 'note-avatar', 'R');
  avatar.setAttribute('aria-hidden', 'true');
  const body = el('div', 'step-body note-body');
  const noteEl = el('span', 'note-text', o.note || '');
  body.appendChild(noteEl);
  const working = el('span', 'note-working', 'working');
  if (state === 'running') body.appendChild(working);
  const rawBtn = el('button', 'step-toggle note-raw-btn', '...');
  rawBtn.type = 'button';
  rawBtn.title = 'show raw call';
  rawBtn.setAttribute('aria-label', 'show raw call');
  rawBtn.setAttribute('aria-expanded', 'false');
  const rawEl = el('pre', 'step-raw note-raw hidden', '');
  rawBtn.onclick = (e) => {
    if (e) e.stopPropagation();
    const hidden = rawEl.classList.toggle('hidden');
    if (!hidden) rawEl.textContent = String(row._raw || '');
    rawBtn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    rawBtn.title = hidden ? 'show raw call' : 'hide raw call';
  };
  const rawLine = el('span', 'note-raw-line');
  rawLine.appendChild(rawBtn);
  body.appendChild(rawLine);
  body.appendChild(rawEl);
  row.appendChild(avatar);
  row.appendChild(body);
  row._raw = String(o.raw || '');
  if (!o.raw) rawBtn.classList.add('hidden');
  $('messages').appendChild(row);
  scrollToBottom();
  return {
    row, txt: noteEl, label, body, rawEl, rawBtn,
    setNote(note) {
      const text = String(note || '');
      if (text) { noteEl.textContent = text; row.classList.remove('hidden'); }
    },
    setRaw(raw) {
      row._raw = String(raw || '');
      if (row._raw) rawBtn.classList.remove('hidden');
    },
  };
}
const viewerState = { zoom: 1, x: 0, y: 0, img: null, dragging: false, sx: 0, sy: 0 };

function applyViewerTransform() {
  const img = viewerState.img;
  if (!img) return;
  img.style.transform = `translate(${viewerState.x}px, ${viewerState.y}px) scale(${viewerState.zoom})`;
}

function viewerFit() {
  viewerState.zoom = 1; viewerState.x = 0; viewerState.y = 0;
  applyViewerTransform();
}

function viewerZoom(delta) {
  viewerState.zoom = Math.min(5, Math.max(0.5, viewerState.zoom + delta));
  applyViewerTransform();
}

function closeImageLightbox() {
  const box = $('imageLightbox');
  if (!box) return;
  box.classList.add('hidden');
  const stage = $('viewerStage');
  if (stage) stage.innerHTML = '';
  viewerState.img = null; viewerState.zoom = 1; viewerState.x = 0; viewerState.y = 0;
}

async function openFileViewer(filePath) {
  const r = await window.rook.fileView(filePath);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not open the file.'); return; }
  showViewerData(r);
}

function showViewerData(r) {
  if (!r || r.ok === false) { toast((r && r.error) || 'Could not open that item.'); return; }
  const box = $('imageLightbox');
  const stage = $('viewerStage');
  const isImage = r.kind === 'image' && r.dataUrl && !r.error;
  $('viewerTitle').textContent = r.name || 'File';
  const bits = [r.type || 'File'];
  if (typeof r.bytes === 'number') bits.push(`${r.bytes} bytes`);
  if (r.kind === 'pdf' && r.pages) bits.push(`${r.pages} page${r.pages === 1 ? '' : 's'}`);
  $('viewerMeta').textContent = bits.join(' · ');
  for (const id of ['viewerZoomOut', 'viewerZoomIn', 'viewerFit']) {
    const b = $(id);
    if (b) b.classList.toggle('hidden', !isImage);
  }
  const rawBtn = $('viewerRaw');
  if (rawBtn) { rawBtn.classList.add('hidden'); rawBtn.onclick = null; rawBtn.textContent = 'Show raw'; }
  stage.innerHTML = '';
  viewerState.img = null;
  if (isImage) {
    const img = el('img');
    img.alt = r.name || 'Picture';
    img.src = r.dataUrl;
    img.draggable = false;
    img.onerror = () => { stage.innerHTML = ''; const info = el('div', 'viewer-info', 'Rook could not read this image. It may be damaged.'); stage.appendChild(info); };
    img.addEventListener('pointerdown', (e) => {
      viewerState.dragging = true; viewerState.sx = e.clientX - viewerState.x; viewerState.sy = e.clientY - viewerState.y;
      img.classList.add('dragging'); img.setPointerCapture(e.pointerId);
    });
    img.addEventListener('pointermove', (e) => {
      if (!viewerState.dragging) return;
      viewerState.x = e.clientX - viewerState.sx; viewerState.y = e.clientY - viewerState.sy;
      applyViewerTransform();
    });
    img.addEventListener('pointerup', () => { viewerState.dragging = false; img.classList.remove('dragging'); });
    img.addEventListener('dblclick', () => { if (viewerState.zoom > 1) viewerFit(); else { viewerState.zoom = 2; applyViewerTransform(); } });
    img.addEventListener('wheel', (e) => { e.preventDefault(); viewerZoom(e.deltaY < 0 ? 0.25 : -0.25); }, { passive: false });
    stage.appendChild(img);
    viewerState.img = img;
    viewerFit();
  } else if (r.error) {
    stage.appendChild(el('div', 'viewer-info', r.error));
  } else if (isMarkdownName(r.name) && r.kind === 'text' && (r.partial || (window.RookFileCard && window.RookFileCard.info(r.name, r.bytes).tooBigToFormat))) {
    const note = (window.RookFileCard && window.RookFileCard.info(r.name, r.bytes).tooBigLine) || 'This file is too big to format (over 256 KB). It is shown as plain text instead.';
    stage.appendChild(el('div', 'viewer-info', note));
    stage.appendChild(el('pre', 'viewer-text', r.text || ''));
  } else if (isMarkdownName(r.name) && r.kind === 'text') {
    const mdn = el('div', 'viewer-md md-body');
    renderMarkdownInto(mdn, r.text || '');
    const rawEl = el('pre', 'viewer-text hidden', r.text || '');
    stage.appendChild(mdn);
    stage.appendChild(rawEl);
    if (rawBtn) {
      rawBtn.classList.remove('hidden');
      rawBtn.textContent = 'Show raw';
      rawBtn.onclick = (e) => {
        if (e) e.stopPropagation();
        const showRaw = rawEl.classList.toggle('hidden') === false;
        mdn.classList.toggle('hidden', showRaw);
        rawBtn.textContent = showRaw ? 'Show formatted' : 'Show raw';
      };
    }
  } else {
    if (r.partial) stage.appendChild(el('div', 'viewer-note', r.partial));
    if (r.text && r.kind === 'other') {
      stage.appendChild(el('div', 'viewer-info', r.text));
    } else {
      const pre = el('pre', 'viewer-text', r.text || (r.info || 'This file is empty.'));
      stage.appendChild(pre);
    }
  }
  box.classList.remove('hidden');
}

function addVisionOffer(info, offer) {
  if (!offer || !offer.key || !info || info.visionOfferShown) return;
  info.visionOfferShown = true;
  const row = el('div', 'vision-offer');
  row.appendChild(el('span', 'vision-offer-text', 'this bot\'s model can\'t look at pictures.'));
  const btn = el('button', 'primary-btn vision-switch-btn', `Switch to ${offer.label || 'a vision model'}`);
  btn.type = 'button';
  btn.onclick = async () => {
    btn.disabled = true;
    const res = await window.rook.visionSwitch(1, offer.key);
    if (!res || !res.ok) { btn.disabled = false; toast((res && res.error) || 'Could not switch the model.'); return; }
    toast(res.message || 'Switched.');
    document.querySelectorAll('.vision-offer').forEach((n) => n.remove());
    const t = lastTurn;
    if (t) await send(t.text, t.attachments, false);
  };
  row.appendChild(btn);
  info.offerEl = row;
  $('messages').appendChild(row);
  scrollToBottom();
}

function addFileCard(name, path, bytes) {
  const card = el('div', 'file-card');
  const ext = (name.split('.').pop() || '').toLowerCase();
  const isImg = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
  if (isImg) card.classList.add('has-image');
  const row = el('div', 'file-row');
  const icon = el('span', 'file-icon');
  icon.innerHTML = isImg ? ICONS.image : ICONS.file;
  const meta = el('div', 'file-meta');
  const fc = window.RookFileCard;
  const cardInfo = fc ? fc.info(name, bytes) : { type: fileTypeText(name), size: sizeText(bytes), line: fileTypeText(name), openLabel: 'Open' };
  meta.appendChild(el('div', 'file-name', name));
  const subEl = el('div', 'file-sub', cardInfo.line);
  meta.appendChild(subEl);
  row.appendChild(icon);
  row.appendChild(meta);
  const openBtn = el('button', 'file-open', cardInfo.openLabel || 'Open');
  openBtn.type = 'button';
  openBtn.onclick = async (e) => { e.stopPropagation(); await openFileViewer(path); };
  row.appendChild(openBtn);
  if (isImg) {
    const thumb = el('img', 'file-thumb');
    thumb.alt = name;
    card.appendChild(thumb);
    window.rook.fileDataUrl(path).then((r) => {
      if (r && r.ok && r.dataUrl) thumb.src = r.dataUrl;
      else thumb.remove();
    }).catch(() => thumb.remove());
  }
  card.appendChild(row);
  card.onclick = async () => { await openFileViewer(path); };
  if (bytes == null) {
    window.rook.fileView(path).then((r) => {
      if (!r || !r.ok) return;
      const info = fc ? fc.info(r.name || name, r.bytes) : { line: `${r.type || fileTypeText(name)}` };
      subEl.textContent = info.line;
    }).catch(() => {});
  }
  $('messages').appendChild(card);
  scrollToBottom();
}


// =====================================================================================
// Piece 69: chat video card, progress updates and Library handoff
// =====================================================================================
const videoCardNodes = new Map();
function videoElCard(card) {
  const wrap = el('div', 'video-card card');
  wrap.dataset.jobId = String(card.jobId || 0);
  const head = el('div', 'video-card-head');
  head.appendChild(el('span', 'video-kicker', 'Video clip'));
  head.appendChild(el('span', 'video-status', String(card.statusLabel || card.status || '')));
  wrap.appendChild(head);
  wrap.appendChild(el('div', 'video-prompt', card.prompt || 'Video clip'));
  const meta = el('div', 'video-meta', [card.lengthLine || `${card.seconds || 0} seconds`, card.size, card.providerLabel].filter(Boolean).join(' · '));
  wrap.appendChild(meta);
  const plan = el('div', 'video-plan', [card.maxLine || '', card.costLine || ''].filter(Boolean).join(' · '));
  wrap.appendChild(plan);
  const voice = el('div', 'video-voice', card.voiceLine || card.line || '');
  wrap.appendChild(voice);
  const playerBox = el('div', 'video-player-box');
  wrap.appendChild(playerBox);
  const actions = el('div', 'video-actions');
  wrap.appendChild(actions);
  return wrap;
}

function paintVideoCard(card, node) {
  if (!card) return;
  const wrap = node || videoCardNodes.get(String(card.jobId || 0));
  if (!wrap) return;
  wrap.dataset.status = String(card.status || '');
  wrap.dataset.jobId = String(card.jobId || 0);
  const status = wrap.querySelector('.video-status');
  if (status) status.textContent = String(card.statusLabel || card.status || '');
  const prompt = wrap.querySelector('.video-prompt');
  if (prompt) prompt.textContent = card.prompt || 'Video clip';
  const meta = wrap.querySelector('.video-meta');
  if (meta) meta.textContent = [card.lengthLine || `${card.seconds || 0} seconds`, card.size, card.providerLabel].filter(Boolean).join(' · ');
  const plan = wrap.querySelector('.video-plan');
  if (plan) plan.textContent = [card.maxLine || '', card.costLine || ''].filter(Boolean).join(' · ');
  const voice = wrap.querySelector('.video-voice');
  if (voice) { voice.textContent = card.voiceLine || card.line || ''; voice.className = 'video-voice' + (card.status === 'failed' || card.status === 'blocked' || card.status === 'abliterated' ? ' bad' : card.status === 'done' ? ' ok' : ''); }
  const playerBox = wrap.querySelector('.video-player-box');
  const actions = wrap.querySelector('.video-actions');
  if (actions) actions.innerHTML = '';
  if (playerBox) {
    if (card.status === 'done' && card.saved && card.file) {
      let vid = playerBox.querySelector('video');
      if (!vid) { vid = document.createElement('video'); vid.className = 'video-player'; vid.controls = true; vid.playsInline = true; vid.preload = 'metadata'; playerBox.appendChild(vid); }
      if (!vid.dataset.loaded) {
        vid.dataset.loaded = '1';
        window.rook.videoData({ name: card.file, path: card.filePath }).then((r) => {
          if (r && r.ok && r.dataUrl) vid.src = r.dataUrl;
          else { playerBox.innerHTML = '<div class="video-error">' + ((r && r.error) || 'Could not load that clip.') + '</div>'; }
        }).catch(() => { playerBox.innerHTML = '<div class="video-error">Could not load that clip.</div>'; });
      }
    } else {
      playerBox.innerHTML = '';
    }
  }
  if (actions) {
    if (card.missingProvider) {
      const btn = el('button', 'primary-btn video-open-settings', 'Open Video Settings');
      btn.type = 'button';
      btn.onclick = async () => {
        await showView('settings');
        const target = document.getElementById('videoSettingsCard');
        if (target && target.scrollIntoView) target.scrollIntoView({ block: 'center' });
      };
      actions.appendChild(btn);
    } else if (card.status === 'done') {
      const save = el('button', 'mini-btn video-save', 'Save to Library');
      save.type = 'button';
      save.onclick = async (ev) => { if (ev) ev.stopPropagation(); toast(card.saved ? 'Saved in this bot\'s Library.' : 'Saving...'); if (card.saved) showView('library'); };
      actions.appendChild(save);
      const share = el('button', 'mini-btn video-share', 'Share');
      share.type = 'button';
      share.onclick = async (ev) => { if (ev) ev.stopPropagation(); const r = await window.rook.videoShare({ name: card.file, path: card.filePath }); toast((r && r.ok ? (r.message || 'Shared.') : (r && r.error) || 'Could not share that clip.')); };
      actions.appendChild(share);
      const open = el('button', 'mini-btn video-open', 'Open');
      open.type = 'button';
      open.onclick = async (ev) => { if (ev) ev.stopPropagation(); const r = await window.rook.videoOpen({ name: card.file, path: card.filePath }); if (!r || !r.ok) toast((r && r.error) || 'Could not open that clip.'); };
      actions.appendChild(open);
    }
  }
}

function addOrUpdateVideoCard(card, persist) {
  if (!card) return;
  const key = String(card.jobId || 0);
  if (key !== '0' && videoCardNodes.has(key)) {
    paintVideoCard(card);
    return videoCardNodes.get(key);
  }
  const node = videoElCard(card);
  if (key !== '0') videoCardNodes.set(key, node);
  $('messages').appendChild(node);
  paintVideoCard(card, node);
  scrollToBottom();
  return node;
}

async function loadVideoCards() {
  try {
    const r = await window.rook.videoJobs();
    const items = (r && Array.isArray(r.items)) ? r.items : [];
    for (const card of items.slice(-5)) addOrUpdateVideoCard(card, false);
  } catch (e) { /* no saved video jobs */ }
}

function markLastAgentRetry() {
  const rows = $('messages').querySelectorAll('.bubble-row.agent .bubble-actions');
  rows.forEach((r) => { const b = r.querySelector('.mini-btn:last-child'); if (b && b.textContent === 'Retry') b.remove(); });
  if (!rows.length) return;
  const last = rows[rows.length - 1];
  const meta = bubbleMeta.get(last.parentElement);
  const text = (meta && meta.reply) || (last.parentElement.querySelector('.bubble-text') || {}).textContent || '';
  const retry = el('button', 'mini-btn', 'Retry');
  retry.onclick = () => retryLast(text);
  last.appendChild(retry);
}

function handoffLineText(h) {
  const target = (h && h.targetName) || 'bot';
  const task = String((h && h.task) || '').replace(/\s+/g, ' ').trim();
  const short = task.length > 70 ? task.slice(0, 69).trimEnd() + '…' : task;
  const status = String((h && h.status) || 'running');
  if (status === 'running') return `i'm asking ${target} to ${short}`;
  if (status === 'done') return `${target} is done with that`;
  if (status === 'timeout') return `${target} ran out of time on that`;
  if (status === 'cancelled') return `i stopped asking ${target}`;
  return `${target} could not finish that`;
}

function addHandoffLine(h) {
  if (mode === 'ABLITERATED' || !h) return;
  const key = String(h.pieceId || h.recordId || '');
  const existing = key ? handoffNodes.get(key) : null;
  const text = handoffLineText(h);
  if (existing) {
    existing.textContent = text;
    existing.dataset.status = h.status || 'running';
    return;
  }
  const line = el('button', 'handoff-line', text);
  line.type = 'button';
  line.dataset.status = h.status || 'running';
  line.dataset.pieceId = key;
  line.title = 'Open ' + ((h.targetName) || 'bot') + "'s chat";
  line.onclick = () => openBotChat(h.targetBotId);
  $('messages').appendChild(line);
  if (key) handoffNodes.set(key, line);
  scrollToBottom();
}

// ---- Piece 44: option hubs and per-bot settings ----
function hubRow(row, onClick) {
  const b = el('button', 'hub-row');
  b.type = 'button';
  if (row.key) b.dataset.row = row.key;
  const text = el('span', 'hub-row-text');
  text.appendChild(el('span', 'hub-row-title', row.title));
  text.appendChild(el('span', 'hub-row-sub', row.subtitle || ''));
  b.appendChild(text);
  b.appendChild(el('span', 'hub-row-chev', '›'));
  b.onclick = onClick;
  return b;
}

async function renderHub(areaKey) {
  hubArea = areaKey;
  const body = $('hubBody');
  body.innerHTML = '';
  const nav = await window.rook.nav();
  const area = (nav.areas || []).find((a) => a.key === areaKey) || { title: 'Settings', subtitle: '' };
  body.appendChild(el('h2', 'hub-title', area.title));
  if (area.subtitle) body.appendChild(el('div', 'page-lead', area.subtitle));
  if (areaKey === 'bots') { await renderBotsHub(body); return; }
  const rows = areaKey === 'settings' ? (nav.settingsRows || []) : ((nav.areaRows || {})[areaKey] || []);
  if (!rows.length) {
    body.appendChild(el('div', 'card', 'Nothing in this area yet.'));
    return;
  }
  let inboxCount = 0;
  if (areaKey === 'approvals') {
    try { const st = await window.rook.inboxGet(); inboxCount = st && !st.off ? Number(st.waitingCount) || 0 : 0; } catch (e) { inboxCount = 0; }
  }
  for (const row of rows) {
    const shown = row.key === 'approval-inbox' && inboxCount > 0 ? { ...row, title: row.title + ` · ${inboxCount} waiting` } : row;
    body.appendChild(hubRow(shown, () => {
      if (row.target) showView(row.target);
      else toast('Nothing to open here on this build.');
    }));
  }
}

// ---- Piece 47: Approval Inbox across bots ----
async function refreshApprovalBadges() {
  let st = null;
  try { st = await window.rook.inboxGet(); } catch (e) { st = null; }
  approvalInboxState = st;
  const count = st && !st.off ? Number(st.waitingCount) || 0 : 0;
  const suffix = count > 0 ? ` · ${count} waiting` : '';
  const btn = $('approvalsBtn');
  if (btn) {
    btn.textContent = 'Approvals' + suffix;
    btn.title = count > 0 ? `Approval Inbox: ${count} waiting` : 'Approval Inbox';
    btn.classList.toggle('hidden', !(mode === 'NORMAL' && count > 0));
  }
  const tab = document.querySelector('.tab-btn[data-view="hub-approvals"]');
  if (tab) tab.textContent = 'Approvals' + suffix;
  return st;
}

function followUpStamp(ms) {
  const d = new Date(Number(ms));
  if (!ms || Number.isNaN(d.getTime())) return '';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  return `${mon} ${d.getDate()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

async function renderFollowUps(message) {
  const body = $('followupsBody');
  if (!body) return;
  let st = null;
  try { st = await window.rook.followUpsGet(followUpsBotId || 0); } catch (e) { st = null; }
  body.innerHTML = '';
  if (!st) {
    body.appendChild(el('h2', 'hub-title', 'Follow-ups'));
    body.appendChild(el('div', 'card', 'Could not read follow-ups.'));
    return;
  }
  body.appendChild(el('h2', 'hub-title', st.title || 'Follow-ups'));
  if (st.off) {
    const off = el('div', 'card p42-card');
    off.id = 'followUpsOff';
    off.appendChild(el('h3', null, st.line || 'Follow-ups: off'));
    off.appendChild(el('p', 'muted', st.body || ''));
    body.appendChild(off);
    return;
  }
  body.appendChild(el('div', 'page-lead', st.lead || ''));
  if (message) { const m = el('p', 'status-ok', message); m.id = 'followUpsStatus'; body.appendChild(m); }
  const settings = el('div', 'card p42-card');
  settings.id = 'followUpsSettings';
  const quietRow = el('label', 'follow-up-quiet');
  const cb = document.createElement('input');
  cb.type = 'checkbox'; cb.id = 'followUpsQuiet'; cb.checked = !!st.quietEnabled;
  cb.onchange = async () => {
    let r = null;
    try { r = await window.rook.followUpQuiet(cb.checked); } catch (e) { r = null; }
    await renderFollowUps((r && r.ok) ? (r.quietEnabled ? 'Quiet hours on: 22:00 to 07:00.' : 'Quiet hours off.') : ((r && r.error) || 'Could not save quiet hours.'));
  };
  quietRow.appendChild(cb);
  quietRow.appendChild(el('span', null, 'Quiet hours (22:00 to 07:00)'));
  settings.appendChild(quietRow);
  const cap = el('div', 'muted follow-up-cap', st.capLine || ''); cap.id = 'followUpsCap'; settings.appendChild(cap);
  const stats = el('div', 'muted follow-up-stats', `Open: ${st.openCount || 0} · Snoozed: ${st.snoozedCount || 0} · Dropped: ${st.droppedCount || 0}`); stats.id = 'followUpsStats'; settings.appendChild(stats);
  body.appendChild(settings);

  if (!st.items || !st.items.length) {
    const empty = el('div', 'card p42-card muted follow-ups-empty'); empty.id = 'followUpsEmpty';
    empty.textContent = 'Nothing is waiting. Rook only makes a follow-up from a real event.';
    body.appendChild(empty);
    return;
  }
  const runAction = async (fn, okMsg) => {
    let r = null;
    try { r = await fn(); } catch (e) { r = { ok: false, error: 'Could not update the follow-up.' }; }
    const msg = r && r.ok
      ? (r.resultLine ? `${r.resultLine} Follow-up closed.` : (r.until ? `Snoozed until ${followUpStamp(r.until)}.` : (okMsg || 'Done.')))
      : ((r && r.error) || 'Could not update the follow-up.');
    await renderFollowUps(msg);
  };
  for (const rec of st.items) {
    const card = el('div', 'card p42-card follow-up-card');
    card.dataset.followUpId = String(rec.id);
    card.dataset.botId = String(rec.botId);
    card.dataset.type = rec.type;
    const head = el('div', 'follow-up-head');
    head.appendChild(el('h3', null, rec.nextStep ? `Next step: ${rec.nextStep}` : 'Follow-up'));
    head.appendChild(el('span', 'muted follow-up-bot', (st.botNames && st.botNames[rec.botId]) || rec.botName || 'Rook'));
    card.appendChild(head);
    card.appendChild(el('p', 'follow-up-message', rec.message || ''));
    card.appendChild(el('div', 'muted follow-up-why', 'Why: ' + (rec.whyLabel || '')));
    card.appendChild(el('div', 'muted follow-up-started', 'Started: ' + (rec.startedText || '')));
    card.appendChild(el('div', 'muted follow-up-next', 'Next step: ' + (rec.nextStep || '')));
    const actions = el('div', 'approval-actions follow-up-actions');
    const add = (key, label, fn, primary) => {
      const b = el('button', primary ? 'primary-btn' : 'mini-btn', label);
      b.type = 'button';
      b.dataset.followUpAction = key;
      b.dataset.followUpId = String(rec.id);
      b.setAttribute('aria-label', `${label}: ${rec.title || 'follow-up'}`);
      b.onclick = () => { if (key === 'notnow') showFollowUpSnooze(rec); else if (key === 'drop') runAction(() => window.rook.followUpDrop(rec.id), 'Dropped. It will not come back.'); else runAction(() => window.rook.followUpDo(rec.id)); };
      actions.appendChild(b);
    };
    add('do', st.labels.doIt, null, true);
    add('notnow', st.labels.notNow, null, false);
    add('drop', st.labels.drop, null, false);
    card.appendChild(actions);
    body.appendChild(card);
  }
}

function showFollowUpSnooze(rec) {
  const old = document.getElementById('followUpSnoozeDialog');
  if (old) old.remove();
  const body = $('followupsBody');
  if (!body) return;
  const d = el('div', 'card p42-card follow-up-snooze-dialog');
  d.id = 'followUpSnoozeDialog';
  d.setAttribute('role', 'dialog');
  d.setAttribute('aria-label', 'Not now: pick a time');
  d.appendChild(el('h3', null, 'Not now: when should I come back?'));
  d.appendChild(el('div', 'muted', rec.message || ''));
  const row = el('div', 'approval-actions');
  const choices = [['15m', 'Snooze 15 min'], ['1h', 'Snooze 1 hour'], ['tomorrow', 'Snooze Tomorrow']];
  for (const [key, label] of choices) {
    const b = el('button', 'mini-btn', label);
    b.type = 'button'; b.dataset.snoozeChoice = key;
    b.onclick = async () => {
      let r = null;
      try { r = await window.rook.followUpSnooze(rec.id, key); } catch (e) { r = null; }
      await renderFollowUps((r && r.ok) ? `Snoozed until ${followUpStamp(r.until)}.` : ((r && r.error) || 'Could not snooze the follow-up.'));
    };
    row.appendChild(b);
  }
  const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.id = 'followUpSnoozeCancel';
  cancel.onclick = () => d.remove();
  row.appendChild(cancel);
  d.appendChild(row);
  const settings = $('followUpsSettings');
  if (settings && settings.parentNode === body) body.insertBefore(d, settings); else body.prepend(d);
}

async function renderApprovals(message) {
  const body = $('approvalsBody');
  if (!body) return;
  const seq = ++approvalsRenderSeq;
  let st = null;
  try { st = await window.rook.inboxGet(); } catch (e) { st = null; }
  if (seq !== approvalsRenderSeq) return;
  body.innerHTML = '';
  approvalInboxState = st;
  if (!st) {
    body.appendChild(el('h2', 'hub-title', 'Approval Inbox'));
    body.appendChild(el('div', 'card', 'Could not read approvals.'));
    return;
  }
  if (st.off) {
    body.appendChild(el('h2', 'hub-title', st.title || 'Approvals'));
    const c = el('div', 'card p42-card');
    c.appendChild(el('h3', null, st.line || 'Approvals: off'));
    c.appendChild(el('p', 'muted', st.body || ''));
    body.appendChild(c);
    return;
  }
  body.appendChild(el('h2', 'hub-title', st.inboxTitle || 'Approval Inbox'));
  body.appendChild(el('div', 'page-lead', st.lead || ''));
  if (message) body.appendChild(el('p', 'status-ok', message));
  body.appendChild(el('h3', 'section-title', st.waitingTitle || 'Waiting on you'));
  if (!st.waiting || !st.waiting.length) {
    emptyState(body, st.empty || 'Nothing is waiting on you.', 'Open chat', () => showView('chat'), 'approvalsEmptyState');
  }
  const runAction = async (fn) => {
    let r = null;
    try { r = await fn(); } catch (e) { r = { ok: false, error: 'Could not update the approval.' }; }
    await refreshApprovalBadges();
    await renderApprovals(r && (r.text || r.error) ? (r.text || r.error) : '');
  };
  for (const rec of (st.waiting || [])) {
    const card = el('div', 'card p42-card approval-item');
    card.appendChild(el('h3', null, rec.what || rec.target || 'Action'));
    if (rec.target && rec.target !== rec.what) card.appendChild(el('div', 'muted', 'Where: ' + rec.target));
    if (rec.detail) { const pre = el('pre', 'approval-detail', rec.detail); card.appendChild(pre); }
    const meta = `Bot: ${rec.botName || 'Rook'} · Chat: ${rec.chat || 'Chat'} · Asked: ${rec.askedText || ''} · ${rec.riskLabel || ''}`;
    card.appendChild(el('div', 'muted approval-meta', meta));
    const actions = el('div', 'approval-actions');
    const add = (label, fn, primary) => {
      const b = el('button', primary ? 'primary-btn' : 'mini-btn', label);
      b.type = 'button';
      b.onclick = () => runAction(fn);
      actions.appendChild(b);
    };
    add(st.labels.approve, () => window.rook.inboxApprove(rec.id), true);
    add(st.labels.deny, () => window.rook.inboxDeny(rec.id), false);
    add(st.labels.snooze15, () => window.rook.inboxSnooze(rec.id, '15m'), false);
    add(st.labels.snooze1h, () => window.rook.inboxSnooze(rec.id, '1h'), false);
    add(st.labels.snoozeTomorrow, () => window.rook.inboxSnooze(rec.id, 'tomorrow'), false);
    add(st.labels.dismiss, () => window.rook.inboxDismiss(rec.id), false);
    card.appendChild(actions);
    body.appendChild(card);
  }
  body.appendChild(el('h3', 'section-title', st.historyTitle || 'History'));
  if (!st.history || !st.history.length) {
    body.appendChild(el('div', 'card p42-card muted', st.historyEmpty || 'No decisions yet.'));
  }
  for (const h of (st.history || [])) {
    const card = el('div', 'card p42-card approval-history-item');
    card.appendChild(el('h3', null, h.what || h.target || 'Action'));
    card.appendChild(el('div', 'muted', h.line || ''));
    card.appendChild(el('div', 'muted', h.riskLabel || ''));
    body.appendChild(card);
  }
}

async function marketplacePickPack() {
  marketplaceUi.error = '';
  const r = await window.rook.marketplacePickPack();
  if (!r || !r.ok) {
    if (!r || !r.canceled) marketplaceUi.error = (r && r.error) || 'Could not read that pack file.';
    renderMarketplace();
    return;
  }
  marketplaceUi.preview = r.preview;
  marketplaceUi.packText = r.packText;
  renderMarketplace();
}

function openMarketplaceImport() {
  marketplaceUi.error = ''; marketplaceUi.message = ''; marketplaceUi.preview = null; marketplaceUi.packText = '';
  marketplaceUi.pendingPick = true;
  showView('marketplace');
}

async function renderMarketplace() {
  const body = $('marketplaceBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(el('h2', 'hub-title', 'Marketplace'));
  if (mode === 'ABLITERATED') {
    const c = el('div', 'card'); c.id = 'marketplaceOff';
    c.appendChild(el('h3', null, 'Marketplace: off'));
    c.appendChild(el('p', 'muted', 'Abliterated mode never saves or imports packs. Nothing is read or written.'));
    body.appendChild(c);
    return;
  }
  const st = await window.rook.marketplaceState();
  if (!st || st.off) {
    const c = el('div', 'card'); c.id = 'marketplaceOff';
    c.appendChild(el('h3', null, (st && st.line) || 'Marketplace: off'));
    c.appendChild(el('p', 'muted', (st && st.body) || 'Marketplace is off in Abliterated mode.'));
    body.appendChild(c);
    return;
  }
  body.appendChild(el('div', 'page-lead', 'Share a bot or a team of 2 to 6 bots as one pack file, add a ready bot from the gallery, or import a pack after you check the preview card. ' + (st.line || '') + ' ' + (st.noSecrets || '')));
  if (marketplaceUi.message) body.appendChild(el('p', 'status-ok', marketplaceUi.message));
  if (marketplaceUi.error) { const e = el('p', 'status-bad', marketplaceUi.error); e.id = 'marketplaceError'; body.appendChild(e); }

  // Import pack and preview card. Nothing is saved until Add.
  const importCard = el('div', 'card'); importCard.id = 'marketplaceImportCard';
  importCard.appendChild(el('h3', null, 'Import a pack'));
  importCard.appendChild(el('p', 'muted', 'Open a .rookpack or old .rookbot file. You will see a preview card with name, purpose, tools and skills before anything is added.'));
  const importBtn = el('button', 'mini-btn', 'Import pack'); importBtn.type = 'button'; importBtn.id = 'marketplaceImport';
  importBtn.onclick = () => marketplacePickPack();
  importCard.appendChild(importBtn);
  body.appendChild(importCard);
  if (marketplaceUi.preview) {
    const p = marketplaceUi.preview;
    const card = el('div', 'card marketplace-preview'); card.id = 'marketplacePreview';
    card.appendChild(el('h3', null, p.kind === 'team' ? `Preview team pack: ${p.name}` : `Preview bot: ${p.name}`));
    if (p.kind === 'team') {
      card.appendChild(el('div', 'marketplace-purpose', 'Handoff: ' + (p.handoff || '')));
      for (const b of (p.bots || [])) {
        const box = el('div', 'marketplace-preview-bot');
        box.appendChild(el('div', 'marketplace-name', `${b.name} — ${b.purpose || 'No purpose line'}`));
        box.appendChild(el('div', 'muted', 'Tools: ' + (b.toolsLine || 'No tools')));
        box.appendChild(el('div', 'muted', 'Skills: ' + ((b.skillNames || []).join(', ') || 'No skills')));
        if ((b.routineNames || []).length) box.appendChild(el('div', 'muted', 'Routines: ' + b.routineNames.join(', ')));
        card.appendChild(box);
      }
    } else {
      card.appendChild(el('div', 'marketplace-purpose', p.purpose || 'No purpose line'));
      card.appendChild(el('div', 'muted', 'Tools: ' + (p.toolsLine || 'No tools')));
      card.appendChild(el('div', 'muted', 'Skills: ' + ((p.skillNames || []).join(', ') || 'No skills')));
      if ((p.routineNames || []).length) card.appendChild(el('div', 'muted', 'Routines: ' + p.routineNames.join(', ')));
    }
    card.appendChild(el('p', 'muted', 'Nothing is added until you tap Add.'));
    const row = el('div', 'card-actions');
    const add = el('button', 'primary-btn', 'Add'); add.type = 'button'; add.id = 'marketplaceAdd';
    add.onclick = async () => {
      const r = await window.rook.marketplaceCommitImport(marketplaceUi.packText);
      if (!r || !r.ok) { marketplaceUi.error = (r && r.error) || 'Could not add that pack.'; }
      else { marketplaceUi.message = r.message || 'Added.'; marketplaceUi.error = ''; marketplaceUi.preview = null; marketplaceUi.packText = ''; }
      renderMarketplace();
    };
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.id = 'marketplaceCancel';
    cancel.onclick = () => { marketplaceUi.preview = null; marketplaceUi.packText = ''; marketplaceUi.error = ''; renderMarketplace(); };
    row.appendChild(add); row.appendChild(cancel); card.appendChild(row);
    body.appendChild(card);
  }

  // Built-in gallery: real ready bots with purpose, tools and skills. No reviews or counts.
  const gal = el('div', 'marketplace-section'); gal.id = 'marketplaceGallery';
  gal.appendChild(el('h3', 'section-title', 'Gallery'));
  gal.appendChild(el('p', 'muted', 'Ready bots that ship with Rook. One tap adds the bot and its skills. Names that clash get a number.'));
  const grid = el('div', 'gallery-grid');
  for (const g of (st.gallery || [])) {
    const c = el('div', 'card marketplace-card'); c.id = 'gallery_' + g.key;
    const h = el('div', 'marketplace-card-head');
    h.appendChild(el('h4', null, g.name));
    const add = el('button', 'mini-btn', 'Add'); add.type = 'button'; add.id = 'galleryAdd_' + g.key;
    add.onclick = async () => {
      const r = await window.rook.marketplaceAddGallery(g.key);
      if (!r || !r.ok) { marketplaceUi.error = (r && r.error) || 'Could not add that bot.'; marketplaceUi.message = ''; }
      else { marketplaceUi.message = r.message || `Added ${g.name}.`; marketplaceUi.error = ''; }
      renderMarketplace();
    };
    h.appendChild(add); c.appendChild(h);
    c.appendChild(el('div', 'marketplace-purpose', g.purpose));
    c.appendChild(el('div', 'muted', 'Tools: ' + g.toolsLine));
    c.appendChild(el('div', 'muted', 'Skills: ' + ((g.skillNames || []).join(', ') || 'No skills')));
    if ((g.routines || []).length) c.appendChild(el('div', 'muted', 'Routine: ' + g.routines.map((r) => r.name).join(', ')));
    grid.appendChild(c);
  }
  gal.appendChild(grid);
  body.appendChild(gal);

  // Share a team of 2 to 6 bots as one pack.
  const teamCard = el('div', 'card'); teamCard.id = 'marketplaceTeamShare';
  teamCard.appendChild(el('h3', null, 'Share a team'));
  teamCard.appendChild(el('p', 'muted', `Pick ${st.minTeam} to ${st.maxTeam} bots. One team pack saves the team name, how they hand off work, and each bot's prompt, tools, skills and routines.`));
  const teamLabel = el('label', null, 'Team name'); teamLabel.htmlFor = 'teamPackName'; teamCard.appendChild(teamLabel);
  const teamName = document.createElement('input'); teamName.type = 'text'; teamName.id = 'teamPackName'; teamName.maxLength = 80; teamName.placeholder = 'For example: Local Reach crew'; teamCard.appendChild(teamName);
  const handLabel = el('label', null, 'How they hand off work'); handLabel.htmlFor = 'teamPackHandoff'; teamCard.appendChild(handLabel);
  const teamHandoff = document.createElement('textarea'); teamHandoff.id = 'teamPackHandoff'; teamHandoff.rows = 2; teamHandoff.maxLength = 1000; teamHandoff.placeholder = 'For example: Lead finder finds leads, Writer drafts the first note, Errand runner books the follow-up.'; teamCard.appendChild(teamHandoff);
  teamCard.appendChild(el('div', 'muted', 'Pick bots:'));
  const picks = el('div', 'team-pick-list');
  for (const b of (st.bots || [])) {
    const row = el('label', 'switch-row team-pick-row');
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'team-pack-pick'; cb.value = String(b.id); cb.id = 'teamPackPick_' + b.id;
    row.appendChild(cb); row.appendChild(el('span', null, `${b.name} — ${b.job || 'No purpose line'}`));
    picks.appendChild(row);
  }
  teamCard.appendChild(picks);
  const shareTeam = el('button', 'primary-btn', 'Share team pack'); shareTeam.type = 'button'; shareTeam.id = 'shareTeamPack';
  shareTeam.onclick = async () => {
    const ids = [...teamCard.querySelectorAll('.team-pack-pick:checked')].map((x) => Number(x.value));
    const r = await window.rook.marketplaceExportTeam({ name: teamName.value, handoff: teamHandoff.value, botIds: ids });
    if (!r || !r.ok) { if (!r || !r.canceled) { marketplaceUi.error = (r && r.error) || 'Could not save that team pack.'; marketplaceUi.message = ''; } }
    else { marketplaceUi.message = r.message || 'Saved team pack.'; marketplaceUi.error = ''; }
    renderMarketplace();
  };
  teamCard.appendChild(shareTeam);
  body.appendChild(teamCard);

  const shared = el('div', 'card'); shared.id = 'marketplaceShared';
  shared.appendChild(el('h3', null, 'Shared by me'));
  const sharedRows = Array.isArray(st.shared) ? st.shared : [];
  if (!sharedRows.length) shared.appendChild(el('div', 'muted', 'No packs shared yet. Use Share bot on a bot page or Share a team here.'));
  for (const s of sharedRows) {
    const line = el('div', 'marketplace-row');
    line.appendChild(el('div', 'p42-rule-title', `${s.kind === 'team' ? 'Team' : 'Bot'}: ${s.name} · ${s.fileName}`));
    line.appendChild(el('div', 'muted', `${s.count > 1 ? s.count + ' bots · ' : ''}${new Date(s.at).toLocaleString()}${s.filePath ? ' · ' + s.filePath : ''}`));
    shared.appendChild(line);
  }
  body.appendChild(shared);

  const added = el('div', 'card'); added.id = 'marketplaceAdded';
  added.appendChild(el('h3', null, 'Added by me'));
  const addedRows = Array.isArray(st.added) ? st.added : [];
  if (!addedRows.length) added.appendChild(el('div', 'muted', 'No bots added yet. Add one from the gallery or import a pack.'));
  for (const a of addedRows) {
    const line = el('div', 'marketplace-row');
    line.appendChild(el('div', 'p42-rule-title', a.name));
    line.appendChild(el('div', 'muted', `${a.kind === 'team' ? 'Team' : 'Bot'} · ${a.source} · ${(a.botNames || []).join(', ')} · ${new Date(a.at).toLocaleString()}`));
    added.appendChild(line);
  }
  body.appendChild(added);

  if (marketplaceUi.pendingPick) { marketplaceUi.pendingPick = false; setTimeout(() => marketplacePickPack(), 0); }
}

async function renderBotsHub(body) {
  let inbox = null;
  try { inbox = await window.rook.inboxGet(); } catch (e) { inbox = null; }
  const [m, tplRes, models, perms] = await Promise.all([window.rook.memory(), window.rook.botTemplates(), window.rook.modelsGet(), window.rook.botPermissionOptions()]);
  if (m.incognito) {
    body.appendChild(el('div', 'card', 'Bots are off in Abliterated mode. Nothing is read or written.'));
    return;
  }
  const bots = Array.isArray(m.bots) ? m.bots : [];
  const runs = Array.isArray(m.runs) ? m.runs : [];
  const runText = window.rook.runText || {};
  const activeRunsFor = (botId) => runs.some((r) => (r.status === 'queued' || r.status === 'running') && Number(r.botId) === Number(botId));
  const templates = (tplRes && tplRes.templates) || [];
  const waitingAll = (inbox && !inbox.off && Array.isArray(inbox.waiting)) ? inbox.waiting : [];
  const sorted = [...bots].sort((a, b) => (Number(a.id) === 1 ? -1 : 0) - (Number(b.id) === 1 ? -1 : 0) || String(a.name).localeCompare(String(b.name)));
  const formHolder = el('div');

  if (botsUi.formOpen) {
    const form = el('div', 'card p43-form');
    form.appendChild(el('h3', null, 'New bot'));
    form.appendChild(el('label', null, 'Start from a template'));
    const tplRow = el('div', 'bot-color-row');
    for (const t of templates) {
      const chip = el('button', 'bot-color-chip' + (botsUi.template === t.key ? ' active' : ''), t.label);
      chip.type = 'button'; chip.id = 'template_' + t.key;
      chip.onclick = () => { applyBotTemplate(t); botsUi.error = ''; renderHub('bots'); };
      tplRow.appendChild(chip);
    }
    form.appendChild(tplRow);
    const chosenTpl = templates.find((t) => t.key === botsUi.template);
    if (chosenTpl && chosenTpl.job) form.appendChild(el('p', 'muted', chosenTpl.job));
    const nameLabel = el('label', null, 'Name'); nameLabel.htmlFor = 'newBotName'; form.appendChild(nameLabel);
    const nameIn = document.createElement('input'); nameIn.type = 'text'; nameIn.id = 'newBotName'; nameIn.value = botsUi.name; nameIn.placeholder = 'Bot name'; nameIn.maxLength = 24; form.appendChild(nameIn);
    const jobLabel = el('label', null, 'One-line job (what is this bot for?)'); jobLabel.htmlFor = 'newBotJob'; form.appendChild(jobLabel);
    const jobIn = document.createElement('input'); jobIn.type = 'text'; jobIn.id = 'newBotJob'; jobIn.value = botsUi.job; jobIn.placeholder = 'What is this bot for?'; jobIn.maxLength = 80; form.appendChild(jobIn);
    const insLabel = el('label', null, 'Instructions (how should this bot work?)'); insLabel.htmlFor = 'newBotInstructions'; form.appendChild(insLabel);
    const insIn = document.createElement('textarea'); insIn.id = 'newBotInstructions'; insIn.rows = 4; insIn.maxLength = (tplRes && tplRes.maxInstructions) || 2000; insIn.value = botsUi.instructions || ''; insIn.placeholder = 'How should this bot work?'; form.appendChild(insIn);
    form.appendChild(el('label', null, 'Colour'));
    const colorRow = el('div', 'bot-color-row');
    for (const c of (window.rook.botColors || ['blue'])) {
      const chip = el('button', 'bot-color-chip' + (botsUi.color === c ? ' active' : ''), c);
      chip.type = 'button'; chip.dataset.color = c;
      chip.onclick = () => { botsUi.color = c; colorRow.querySelectorAll('.bot-color-chip').forEach((x) => x.classList.toggle('active', x.dataset.color === c)); };
      colorRow.appendChild(chip);
    }
    form.appendChild(colorRow);
    const modelItems = ((models && models.items) || []).filter((i) => i.enabled);
    const hasChoice = (v) => !!v && modelItems.some((i) => String(i.provider).toLowerCase() === String(v).toLowerCase());
    const modelLabel = el('label', null, 'Model'); modelLabel.htmlFor = 'newBotModel'; form.appendChild(modelLabel);
    if (models && models.off) {
      form.appendChild(el('div', 'muted', 'Models: off'));
    } else {
      const sel = document.createElement('select'); sel.className = 'p42-input'; sel.id = 'newBotModel';
      const def = el('option', null, 'Use the shared chain'); def.value = ''; def.selected = !hasChoice(botsUi.model); sel.appendChild(def);
      for (const item of modelItems) {
        const opt = el('option', null, `${item.displayName} — ${item.model}`);
        opt.value = item.provider; opt.selected = String(botsUi.model).toLowerCase() === String(item.provider).toLowerCase();
        sel.appendChild(opt);
      }
      form.appendChild(sel);
      if (botsUi.model && !hasChoice(botsUi.model)) form.appendChild(el('p', 'p42-warn', 'Saved model is not available on this device. Using the shared chain.'));
    }
    const notifyRow = el('label', 'switch-row'); notifyRow.htmlFor = 'newBotNotify';
    const notify = document.createElement('input'); notify.type = 'checkbox'; notify.id = 'newBotNotify'; notify.checked = botsUi.notify;
    notifyRow.appendChild(notify); notifyRow.appendChild(el('span', null, 'Notify me')); form.appendChild(notifyRow);
    if (perms && !perms.off) {
      const det = document.createElement('details'); det.className = 'new-bot-perms';
      det.appendChild(el('summary', null, 'Permissions (change anything before saving)'));
      det.appendChild(el('div', 'muted', 'Everything starts allowed except the template choices below. Vault access starts with every saved login allowed; change it in Settings after saving.'));
      det.appendChild(el('h4', null, 'Apps'));
      for (const app of (perms.apps || [])) {
        const row = el('label', 'switch-row'); row.htmlFor = 'newPermApp_' + app.key;
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = 'newPermApp_' + app.key; cb.checked = !botsUi.denyApps.has(app.key);
        cb.onchange = () => { if (cb.checked) botsUi.denyApps.delete(app.key); else botsUi.denyApps.add(app.key); };
        row.appendChild(cb); row.appendChild(el('span', null, `${app.label} — ${app.help}`)); det.appendChild(row);
      }
      det.appendChild(el('h4', null, 'Tools'));
      for (const tool of (perms.tools || [])) {
        const row = el('label', 'switch-row'); row.htmlFor = 'newPermTool_' + tool;
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = 'newPermTool_' + tool; cb.checked = !botsUi.denyTools.has(tool);
        cb.onchange = () => { if (cb.checked) botsUi.denyTools.delete(tool); else botsUi.denyTools.add(tool); };
        row.appendChild(cb); row.appendChild(el('span', null, tool)); det.appendChild(row);
      }
      form.appendChild(det);
    }
    const actions = el('div', 'card-actions');
    const save = el('button', 'primary-btn', 'Create bot'); save.type = 'button'; save.id = 'createBotSave';
    save.onclick = async () => {
      botsUi.name = nameIn.value; botsUi.job = jobIn.value; botsUi.instructions = insIn.value; botsUi.notify = notify.checked;
      const sel = document.getElementById('newBotModel');
      const chosen = sel ? sel.value : '';
      const payload = {
        name: botsUi.name, job: botsUi.job, instructions: botsUi.instructions, color: botsUi.color, notify: botsUi.notify,
        model: hasChoice(chosen) ? chosen : '', denyApps: encodePermList(botsUi.denyApps), denyVault: '', denyTools: encodePermList(botsUi.denyTools),
      };
      const r = await window.rook.botCreate(payload);
      if (!r || !r.ok) { botsUi.error = (r && r.error) || 'Could not create that bot.'; renderHub('bots'); return; }
      botsUi.formOpen = false; botsUi.error = ''; botsUi.message = `Created ${r.bot.name}. Tap Settings on its card to change it.`;
      applyBotTemplate(templates[0]);
      renderHub('bots');
    };
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.onclick = () => { botsUi.formOpen = false; botsUi.error = ''; renderHub('bots'); };
    actions.appendChild(save); actions.appendChild(cancel); form.appendChild(actions);
    formHolder.appendChild(form);
  }

  if (!sorted.length) {
    emptyState(body, 'No bots yet. Make one to start a chat.', botsUi.formOpen ? 'Close form' : 'New bot', () => {
      botsUi.formOpen = !botsUi.formOpen;
      botsUi.error = '';
      if (botsUi.formOpen) { botsUi.editId = null; applyBotTemplate(templates[0]); }
      renderHub('bots');
    }, 'botsEmptyState');
    body.appendChild(formHolder);
    if (botsUi.message) body.appendChild(el('p', 'status-ok', botsUi.message));
    if (botsUi.error) body.appendChild(el('p', 'status-bad', botsUi.error));
    return;
  }

  if (!botsUi.selectedId || !sorted.some((b) => Number(b.id) === Number(botsUi.selectedId))) botsUi.selectedId = sorted[0].id;
  const selected = sorted.find((b) => Number(b.id) === Number(botsUi.selectedId)) || sorted[0];

  const topActions = el('div', 'hub-bot-actions');
  const newBtn = el('button', 'primary-btn hub-new-bot', botsUi.formOpen ? 'Close form' : 'New bot');
  newBtn.type = 'button';
  newBtn.onclick = () => {
    botsUi.formOpen = !botsUi.formOpen;
    botsUi.error = '';
    if (botsUi.formOpen) { botsUi.editId = null; applyBotTemplate(templates[0]); }
    renderHub('bots');
  };
  topActions.appendChild(newBtn);
  const importBtn = el('button', 'mini-btn hub-import-bot', 'Import bot');
  importBtn.type = 'button'; importBtn.id = 'hubImportBot';
  importBtn.onclick = () => openMarketplaceImport();
  topActions.appendChild(importBtn);
  const marketplaceBtn = el('button', 'mini-btn hub-marketplace', 'Marketplace');
  marketplaceBtn.type = 'button'; marketplaceBtn.id = 'hubMarketplace';
  marketplaceBtn.onclick = () => showView('marketplace');
  topActions.appendChild(marketplaceBtn);
  body.appendChild(topActions);
  if (botsUi.message) body.appendChild(el('p', 'status-ok', botsUi.message));
  if (botsUi.error) body.appendChild(el('p', 'status-bad', botsUi.error));
  // Piece 62: small honest status place for background runs and interrupted runs.
  const activeNow = runs.filter((r) => r.status === 'queued' || r.status === 'running');
  const otherRuns = runs.filter((r) => r.status !== 'queued' && r.status !== 'running' && !(r.status === 'interrupted' && r.retried)).sort((a, b) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0));
  const shownRuns = [...activeNow, ...otherRuns].slice(0, 6);
  if (shownRuns.length) {
    const runCard = el('div', 'card run-list');
    runCard.appendChild(el('h3', null, 'Background runs'));
    for (const r of shownRuns) {
      const line = el('div', 'run-row');
      line.appendChild(el('div', 'run-prompt', window.rook.runOneLine(r.prompt, 80)));
      line.appendChild(el('div', 'muted run-line', window.rook.runRowLine(r)));
      if (Array.isArray(r.actionLog) && r.actionLog.length) {
        const det = el('details', 'run-actions');
        det.appendChild(el('summary', null, 'Web steps (' + r.actionLog.length + ')'));
        const list = el('ul', 'run-actions-list');
        for (const a of r.actionLog) list.appendChild(el('li', null, String(a.line || a.action || '')));
        det.appendChild(list);
        line.appendChild(det);
      }
      runCard.appendChild(line);
    }
    body.appendChild(runCard);
  }
  const thrown = runs.find((r) => Number(r.botId) === Number(selected.id) && r.status === 'interrupted' && !r.retried);

  const layout = el('div', 'bots-layout');
  const sidebar = el('aside', 'bot-sidebar');
  sidebar.setAttribute('aria-label', 'Bot contacts');
  const sideHead = el('div', 'bot-sidebar-head');
  sideHead.appendChild(el('span', 'bot-sidebar-title', 'Contacts'));
  sideHead.appendChild(el('span', 'bot-sidebar-count', String(sorted.length)));
  sidebar.appendChild(sideHead);
  const searchWrap = el('div', 'bot-search-wrap');
  const searchIn = el('input', 'bot-search');
  searchIn.type = 'search';
  searchIn.placeholder = 'Search bots';
  searchIn.setAttribute('aria-label', 'Search bots');
  searchIn.value = botsUi.query || '';
  searchWrap.appendChild(searchIn);
  sidebar.appendChild(searchWrap);

  const presenceFor = (b) => {
    const waiting = typeof BotPresence !== 'undefined' ? BotPresence.waitingFor(waitingAll, b) : 0;
    const bgActive = activeRunsFor(b.id);
    const working = (!!busy && (Number(b.id) === 1 || (botChat && botChat.bot && Number(botChat.bot.id) === Number(b.id)))) || bgActive;
    const st = typeof BotPresence !== 'undefined' ? BotPresence.status(b, waiting, working) : { key: 'idle', label: 'Idle', waiting };
    if (bgActive && !st.paused) return { ...st, key: 'working', label: runText.RUNNING_LINE || 'running in the background', waiting };
    return st;
  };

  const q = String(botsUi.query || '').trim().toLowerCase();
  const matching = sorted.filter((b) => !q || `${b.name || ''} ${b.job || ''} ${b.section || ''}`.toLowerCase().includes(q));
  const rules = chatRules();
  const sectionOrder = (Array.isArray(m.botSections) && m.botSections.length ? m.botSections : chatOrgUi.botSections);
  const sections = rules ? rules.organizeBots(matching, { sectionOrder, includeHidden: !!botsUi.showHidden }) : [{ name: 'Bots', bots: matching.filter((b) => !b.hidden) }];
  const allSessions = chatOrgUi.sessions || [];
  const addContact = (b) => {
    const st = presenceFor(b);
    const live = rules ? rules.liveState(b, runs.filter((r) => Number(r.botId) === Number(b.id)), st.waiting, !!busy && Number(b.id) === 1) : { key: st.key, label: st.label, line: (typeof BotPresence !== 'undefined' ? BotPresence.purpose(b.job) : (b.job || '')) };
    const contactState = live;
    const unread = (rules ? rules.unreadForBot(allSessions, b.id) : 0) + (Number(st.waiting) || 0);
    const contact = el('button', 'bot-contact' + (Number(b.id) === Number(selected.id) ? ' active' : '') + (b.hidden ? ' hidden-bot' : ''));
    contact.type = 'button';
    contact.dataset.botId = String(b.id);
    contact.dataset.status = contactState.key;
    contact.dataset.section = b.section || 'Bots';
    contact.setAttribute('aria-pressed', Number(b.id) === Number(selected.id) ? 'true' : 'false');
    contact.appendChild(botAvatarEl(b));
    const txt = el('span', 'bot-contact-text');
    const nameLine = el('span', 'bot-contact-name');
    nameLine.appendChild(document.createTextNode(b.name || 'Bot'));
    if (b.pinned) nameLine.appendChild(el('span', 'chat-row-pin', ' · Pinned'));
    if (b.hidden) nameLine.appendChild(el('span', 'bot-contact-meta', ' · Hidden'));
    txt.appendChild(nameLine);
    txt.appendChild(el('span', 'bot-contact-job bot-live-line ' + (contactState.key || 'idle'), contactState.line || ''));
    const meta = el('span', 'bot-contact-meta');
    meta.appendChild(el('span', 'bot-status-dot ' + contactState.key));
    meta.appendChild(el('span', null, contactState.label || 'Idle'));
    txt.appendChild(meta);
    contact.appendChild(txt);
    if (unread > 0) contact.appendChild(el('span', 'bot-wait-badge', String(unread)));
    else if (contactState.key === 'working') contact.appendChild(el('span', 'bot-unread-dot', ''));
    contact.title = `${b.name || 'Bot'} — ${contactState.label} · ${contactState.line || ''}${unread > 0 ? ' · ' + unread + ' unread' : ''}`;
    contact.onclick = () => { botsUi.selectedId = b.id; renderHub('bots'); };
    sidebar.appendChild(contact);
  };
  for (const sec of sections) {
    if (!sec.bots.length) continue;
    sidebar.appendChild(el('div', 'bot-group-label', sec.name));
    sec.bots.forEach(addContact);
  }
  if (!matching.length) sidebar.appendChild(el('div', 'bot-search-empty', 'No bots match that search.'));
  const hiddenCount = sorted.filter((b) => b.hidden).length;
  if (hiddenCount > 0) {
    const toggle = el('button', 'p74-side-toggle', botsUi.showHidden ? `Hide hidden bots (${hiddenCount})` : `Show hidden bots (${hiddenCount})`);
    toggle.type = 'button'; toggle.id = 'botsShowHidden';
    toggle.onclick = () => { botsUi.showHidden = !botsUi.showHidden; renderHub('bots'); };
    sidebar.appendChild(toggle);
  }
  if (rules) {
    const total = rules.totalUnread(allSessions) + waitingAll.length;
    if (total > 0) sidebar.appendChild(el('div', 'bot-sidebar-unread', `${total} unread across your chats`));
  }
  searchIn.oninput = () => {
    botsUi.query = searchIn.value;
    const pos = searchIn.selectionStart;
    renderHub('bots').then(() => {
      const next = document.querySelector('.bot-search');
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (e) {} }
    });
  };
  layout.appendChild(sidebar);

  const detail = el('div', 'bot-detail');
  const selSt = presenceFor(selected);
  const c = el('div', 'bot-detail-card hub-bot-card');
  c.dataset.botId = String(selected.id);
  c.dataset.status = selSt.key;
  const head = el('div', 'bot-detail-head');
  head.appendChild(botAvatarEl(selected, 'bot-avatar-lg'));
  const title = el('div', 'bot-detail-title');
  title.appendChild(el('h3', null, selected.name || 'Bot'));
  title.appendChild(el('div', 'muted', typeof BotPresence !== 'undefined' ? BotPresence.purpose(selected.job) : (selected.job || '')));
  const tags = el('div', 'bot-detail-tags');
  if (selected.lead) tags.appendChild(el('span', 'hub-tag', 'Lead'));
  if (selected.archived) tags.appendChild(el('span', 'hub-tag', 'Archived'));
  if (selected.paused) tags.appendChild(el('span', 'hub-tag hub-tag-paused', 'Paused'));
  title.appendChild(tags);
  head.appendChild(title);
  if (selSt.waiting > 0) head.appendChild(el('span', 'bot-wait-badge', String(selSt.waiting)));
  c.appendChild(head);
  const selLive = rules ? rules.liveState(selected, runs.filter((r) => Number(r.botId) === Number(selected.id)), selSt.waiting, !!busy && Number(selected.id) === 1) : { key: selSt.key, label: selSt.label, line: '' };
  const statusLine = el('div', 'muted');
  statusLine.id = 'botSelectedStatus';
  statusLine.dataset.liveState = selLive.key;
  statusLine.textContent = `Status: ${selLive.label}${selSt.waiting > 0 ? ' · ' + selSt.waiting + ' approval' + (selSt.waiting === 1 ? '' : 's') + ' waiting' : ''}${selLive.line ? ' · ' + selLive.line : ''}`;
  c.appendChild(statusLine);
  c.appendChild(el('div', 'muted', selected.notify === false ? 'Notify me: off' : 'Notify me: on'));
  const lastModelLine = el('div', 'muted', selected.lastModelHeader || 'Last step: no model used yet');
  lastModelLine.id = 'botSelectedModel'; c.appendChild(lastModelLine);
  if (thrown) c.appendChild(el('div', 'muted run-line', window.rook.runRowLine(thrown)));
  if (selected.paused) c.appendChild(el('div', 'muted', 'Paused. Its schedules, triggers, workflows and lead check-ins do not start until you resume it.'));
  const row = el('div', 'bot-detail-actions');
  const chat = el('button', 'primary-btn', 'Open chat'); chat.type = 'button'; chat.onclick = () => openBotChat(selected.id);
  const newChat = el('button', 'mini-btn', 'New chat'); newChat.type = 'button'; newChat.id = 'botNewChat'; newChat.onclick = () => newChatForBot(selected.id);
  const settings = el('button', 'mini-btn', 'Settings'); settings.type = 'button'; settings.dataset.botSettings = String(selected.id); settings.onclick = () => openBotSettings(selected.id);
  const lib = el('button', 'mini-btn', 'Library'); lib.type = 'button'; lib.onclick = () => { libState = { kind: 'all', botId: Number(selected.id), query: '' }; showView('library'); };
  row.appendChild(chat); row.appendChild(newChat); row.appendChild(settings); row.appendChild(lib); c.appendChild(row);
  const org = el('div', 'p74-bot-org'); org.id = 'botSidebarOrg';
  org.appendChild(el('div', 'p74-bot-org-title', 'Sidebar'));
  const secRow = el('div', 'p74-org-row');
  const sectionNames = [...new Set([...(sectionOrder || []), 'Daily', 'Work', 'Team', 'Bots', selected.section || 'Bots'].map((x) => (rules ? rules.sectionName(x) : String(x || 'Bots'))))];
  for (const name of sectionNames) {
    const chip = el('button', 'p74-org-chip' + ((selected.section || 'Bots') === name ? ' active' : ''), name);
    chip.type = 'button'; chip.dataset.orgSection = name;
    chip.onclick = async () => {
      const r = await window.rook.botOrg(selected.id, { section: name });
      if (!r || !r.ok) { toast((r && r.error) || 'Could not move that bot.'); return; }
      toast(`Moved ${selected.name} to ${name}.`);
      await refreshChatList();
      renderHub('bots');
    };
    secRow.appendChild(chip);
  }
  org.appendChild(secRow);
  const pickRow = el('div', 'p74-org-row'); pickRow.style.marginTop = '8px';
  const pinBtn = el('button', 'p74-org-chip' + (selected.pinned ? ' active' : ''), selected.pinned ? 'Unpin' : 'Pin'); pinBtn.type = 'button'; pinBtn.id = 'botOrgPin';
  pinBtn.onclick = async () => { const r = await window.rook.botOrg(selected.id, { pinned: !selected.pinned }); if (!r || !r.ok) toast((r && r.error) || 'Could not pin that bot.'); else { toast(selected.pinned ? 'Unpinned.' : 'Pinned to the top of its section.'); renderHub('bots'); } };
  const hideBtn = el('button', 'p74-org-chip' + (selected.hidden ? ' active' : ''), selected.hidden ? 'Show bot' : 'Hide'); hideBtn.type = 'button'; hideBtn.id = 'botOrgHide';
  hideBtn.onclick = async () => { const r = await window.rook.botOrg(selected.id, { hidden: !selected.hidden }); if (!r || !r.ok) toast((r && r.error) || 'Could not hide that bot.'); else { toast(selected.hidden ? 'Bot is visible again.' : 'Bot hidden from the contact list.'); renderHub('bots'); } };
  const upBtn = el('button', 'p74-org-chip', '↑ Up'); upBtn.type = 'button'; upBtn.id = 'botOrgUp';
  upBtn.onclick = async () => { const r = await window.rook.botMove(selected.id, -1); if (!r || !r.ok) toast((r && r.error) || 'Could not move that bot.'); else renderHub('bots'); };
  const downBtn = el('button', 'p74-org-chip', '↓ Down'); downBtn.type = 'button'; downBtn.id = 'botOrgDown';
  downBtn.onclick = async () => { const r = await window.rook.botMove(selected.id, 1); if (!r || !r.ok) toast((r && r.error) || 'Could not move that bot.'); else renderHub('bots'); };
  pickRow.appendChild(pinBtn); pickRow.appendChild(hideBtn); pickRow.appendChild(upBtn); pickRow.appendChild(downBtn); org.appendChild(pickRow);
  org.appendChild(el('div', 'p74-org-note', 'Pinned bots sit first in their section. Hidden bots leave the contact list until you show them. Up and Down set the order you see.'));
  c.appendChild(org);
  detail.appendChild(c);
  detail.appendChild(formHolder);
  layout.appendChild(detail);
  body.appendChild(layout);

  const botNavRows = (await window.rook.nav()).areaRows.bots || [];
  const marketplaceRow = botNavRows.find((r) => r.key === 'marketplace');
  if (marketplaceRow) body.appendChild(hubRow(marketplaceRow, () => showView(marketplaceRow.target)));
  const groupRow = botNavRows.find((r) => r.key === 'groups') || botNavRows[0];
  const teamRow = botNavRows.find((r) => r.key === 'teams');
  body.appendChild(el('div', 'page-section-title', 'Conversations'));
  if (groupRow) body.appendChild(hubRow(groupRow, () => showView(groupRow.target)));
  if (teamRow) body.appendChild(hubRow(teamRow, () => showView(teamRow.target)));
}
function parsePermList(raw) {
  return new Set(String(raw || '').split(',').map((x) => x.trim()).filter(Boolean));
}

function parseKeyList(raw) {
  return new Set(String(raw || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
}

function encodeKeyList(set) {
  return [...set].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean).sort().join(',');
}

function encodePermList(set) {
  return [...set].map((x) => String(x || '').trim()).filter(Boolean).sort().join(',');
}

async function openBotSettings(botId) {
  if (mode === 'ABLITERATED') { toast('Bots are off in Abliterated mode.'); return; }
  const [m, models, permissions] = await Promise.all([window.rook.memory(), window.rook.modelsGet(), window.rook.botPermissionOptions()]);
  const bot = (m.bots || []).find((b) => Number(b.id) === Number(botId));
  if (!bot) { toast('That bot no longer exists.'); return; }
  botSettings = {
    bot,
    facts: (m.botFacts || []).filter((f) => Number(f.botId) === Number(bot.id)),
    skills: (m.skills || []).filter((s) => Number(s.botId) === Number(bot.id)),
    models, permissions,
    draftColor: bot.color || 'blue', draftModel: bot.model || '',
    draftModelsRestricted: !!String(bot.allowedModels || '').trim(),
    draftAllowedModels: String(bot.allowedModels || '').trim().toLowerCase() === 'none' ? new Set() : parseKeyList(bot.allowedModels),
    draftProvidersRestricted: !!String(bot.allowedProviders || '').trim(),
    draftAllowedProviders: String(bot.allowedProviders || '').trim().toLowerCase() === 'none' ? new Set() : parseKeyList(bot.allowedProviders),
    draftDenyApps: parsePermList(bot.denyApps), draftDenyVault: parsePermList(bot.denyVault), draftDenyTools: parsePermList(bot.denyTools),
    draftAutoReview: String(bot.autoReview || '').toLowerCase() === 'reviewer' ? 'reviewer' : 'off',
    draftFollowUpAutoSend: !!bot.followUpAutoSend,
    draftPeerOpen: bot.peerOpen !== false,
    message: '', error: '',
  };
  showView('botSettings');
}

async function reloadBotSettings(botId) {
  await openBotSettings(botId);
}

function botSectionHead(title, desc, id) {
  const wrap = el('div', 'bot-section-head');
  wrap.dataset.sectionHead = title.toLowerCase();
  const h = el('h3', 'bot-section-title', title);
  if (id) h.id = id;
  wrap.appendChild(h);
  wrap.appendChild(el('p', 'bot-section-desc', desc));
  return wrap;
}

function renderBotSettings() {
  const body = $('botSettingsBody');
  if (!body) return;
  body.innerHTML = '';
  if (!botSettings) { body.appendChild(el('div', 'card', 'No bot selected.')); return; }
  const st = botSettings;
  const bot = st.bot;
  const back = el('button', 'mini-btn hub-back', '← Back to Bots'); back.type = 'button'; back.id = 'botSetBack'; back.onclick = () => showView('hub-bots');
  body.appendChild(back);
  const head = el('div', 'hub-bot-head');
  const dot = el('span', 'p43-dot'); dot.style.background = botColor(bot.color); head.appendChild(dot);
  head.appendChild(el('h2', 'hub-title', bot.name));
  if (bot.lead) head.appendChild(el('span', 'hub-tag', 'Lead'));
  if (bot.paused) head.appendChild(el('span', 'hub-tag hub-tag-paused', 'Paused'));
  body.appendChild(head);
  body.appendChild(el('div', 'page-lead', bot.job && bot.job.trim() ? bot.job : 'One bot. Its own chat, memory and skills.'));
  if (bot.paused) body.appendChild(el('div', 'card p48-paused-card', 'This bot is paused.'));
  if (st.message) body.appendChild(el('p', 'status-ok', st.message));
  if (st.error) body.appendChild(el('p', 'status-bad', st.error));

  const sections = [
    ['Model', 'Pick the model, name, colour and instructions.', 'botSecModel'],
    ['Apps', 'Choose which connected apps this bot may use.', 'botSecApps'],
    ['Skills', 'Saved step-by-step skills this bot can reuse.', 'botSetSkills'],
    ['Routines', 'Schedules, triggers, workflows and check-ins.', 'botSetRoutines'],
    ['Memory', 'Facts and notes this bot remembers.', 'botSecMemory'],
    ['Permissions', 'Apps, Vault logins and tools this bot may call.', 'botSetPermissions'],
    ['Vault', 'Saved logins this bot may read.', 'botSecVault'],
    ['Advanced', 'Auto Review, follow-ups, pause, export and share.', 'botSetAdvanced'],
  ];
  const secNav = el('div', 'bot-section-nav');
  secNav.setAttribute('role', 'navigation');
  secNav.setAttribute('aria-label', 'Bot options sections');
  for (const [title, desc, target] of sections) {
    const chip = el('button', 'bot-section-chip');
    chip.type = 'button';
    chip.dataset.secTarget = target;
    chip.title = desc;
    chip.appendChild(el('span', 'bot-section-chip-title', title));
    chip.onclick = () => {
      const node = document.getElementById(target);
      if (!node) return;
      const card = node.closest('.card') || node;
      card.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    secNav.appendChild(chip);
  }
  body.appendChild(secNav);

  body.appendChild(botSectionHead('Model', 'Pick the model, name, colour and instructions for this bot.', 'botSecModel'));
  const edit = el('div', 'card p43-form');
  edit.id = 'botSetModelTemplate';
  edit.appendChild(el('h3', null, 'Instructions'));
  const nameLabel = el('label', null, 'Name'); nameLabel.htmlFor = 'botSetName'; edit.appendChild(nameLabel);
  const nameIn = document.createElement('input'); nameIn.type = 'text'; nameIn.id = 'botSetName'; nameIn.value = bot.name; nameIn.maxLength = 24; edit.appendChild(nameIn);
  const jobLabel = el('label', null, 'One-line job'); jobLabel.htmlFor = 'botSetJob'; edit.appendChild(jobLabel);
  const jobIn = document.createElement('input'); jobIn.type = 'text'; jobIn.id = 'botSetJob'; jobIn.value = bot.job || ''; jobIn.maxLength = 80; edit.appendChild(jobIn);
  const insLabel = el('label', null, 'Instructions'); insLabel.htmlFor = 'botSetInstructions'; edit.appendChild(insLabel);
  const insIn = document.createElement('textarea'); insIn.id = 'botSetInstructions'; insIn.rows = 4; insIn.maxLength = 2000; insIn.value = bot.instructions || ''; edit.appendChild(insIn);
  edit.appendChild(el('label', null, 'Colour'));
  const colorRow = el('div', 'bot-color-row');
  for (const c of (window.rook.botColors || ['blue'])) {
    const chip = el('button', 'bot-color-chip' + (st.draftColor === c ? ' active' : ''), c);
    chip.type = 'button'; chip.dataset.color = c;
    chip.onclick = () => { st.draftColor = c; colorRow.querySelectorAll('.bot-color-chip').forEach((x) => x.classList.toggle('active', x.dataset.color === c)); };
    colorRow.appendChild(chip);
  }
  edit.appendChild(colorRow);
  const leadRow = el('label', 'switch-row'); leadRow.htmlFor = 'botSetLead';
  const lead = document.createElement('input'); lead.type = 'checkbox'; lead.id = 'botSetLead'; lead.checked = !!bot.lead;
  leadRow.appendChild(lead); leadRow.appendChild(el('span', null, 'Lead bot (opens check-ins and coordinates)')); edit.appendChild(leadRow);
  const notifyRow = el('label', 'switch-row'); notifyRow.htmlFor = 'botSetNotify';
  const notify = document.createElement('input'); notify.type = 'checkbox'; notify.id = 'botSetNotify'; notify.checked = bot.notify !== false;
  notifyRow.appendChild(notify); notifyRow.appendChild(el('span', null, 'Notify me')); edit.appendChild(notifyRow);

  // Piece 45: this bot's own model choice. Blank means the shared chain.
  const models = st.models || { items: [] };
  const modelItems = (models.items || []).filter((i) => i.enabled);
  const chosenModel = st.draftModel != null ? st.draftModel : (bot.model || '');
  const hasChoice = (v) => !!v && modelItems.some((i) => String(i.provider).toLowerCase() === String(v).toLowerCase());
  const missingModel = !!chosenModel && !hasChoice(chosenModel);
  const modelLabel = el('label', null, 'Model'); modelLabel.htmlFor = 'botSetModel'; edit.appendChild(modelLabel);
  if (models.off) {
    const offLine = el('div', 'muted', 'Models: off'); offLine.id = 'botSetModelOff'; edit.appendChild(offLine);
  } else {
    const sel = document.createElement('select'); sel.className = 'p42-input'; sel.id = 'botSetModel';
    const def = el('option', null, 'Use the shared chain'); def.value = ''; def.selected = !hasChoice(chosenModel); sel.appendChild(def);
    for (const item of modelItems) {
      const opt = el('option', null, `${item.displayName} — ${item.model}`);
      opt.value = item.provider;
      opt.selected = !missingModel && String(chosenModel).toLowerCase() === String(item.provider).toLowerCase();
      sel.appendChild(opt);
    }
    sel.onchange = () => { st.draftModel = sel.value; };
    edit.appendChild(sel);
    edit.appendChild(el('p', 'muted', 'This bot uses its own model for every reply and tool call. If it fails every retry, it falls back to the shared chain and says so.'));
    if (missingModel) edit.appendChild(el('p', 'p42-warn', 'Saved model is not available on this device. Using the shared chain.'));
  }

  // Piece 80: per-bot model and provider allowlist. Empty list means the global default list, said plainly.
  const allowText = window.rook.modelAllowlistText ? window.rook.modelAllowlistText() : {};
  const allowBox = el('div', 'card p43-form'); allowBox.id = 'botSetModelAllowlist';
  allowBox.appendChild(el('h3', null, allowText.TITLE || 'Allowed models'));
  if (models.off) {
    const off = el('p', 'muted', allowText.ABLITERATED_LINE || 'Model allowlist: off'); off.id = 'botSetAllowOff'; allowBox.appendChild(off);
  } else {
    allowBox.appendChild(el('p', 'muted', allowText.HELP || 'Pick the models this bot may use. With nothing picked, it uses the global model list.'));
    const availableKeys = modelItems.map((i) => String(i.provider).toLowerCase());
    const availSet = new Set(availableKeys);
    const droppedModels = st.draftModelsRestricted ? [...st.draftAllowedModels].filter((k) => !availSet.has(k)) : [];
    const droppedProvidersAvail = new Set(modelItems.map((i) => String(i.provider).toLowerCase()));
    const droppedProviders = st.draftProvidersRestricted ? [...st.draftAllowedProviders].filter((k) => !droppedProvidersAvail.has(k)) : [];
    const status = el('div'); status.id = 'botSetModelAllowStatus'; allowBox.appendChild(status);
    const checkRow = (labelText, checked, id, onChange) => {
      const row = el('label', 'switch-row'); row.htmlFor = id;
      const input = document.createElement('input'); input.type = 'checkbox'; input.id = id; input.checked = checked;
      input.onchange = () => { onChange(input.checked); renderBotSettings(); };
      row.appendChild(input); row.appendChild(el('span', null, labelText)); return row;
    };
    const refreshAllowStatus = () => {
      status.innerHTML = '';
      if (!st.draftModelsRestricted) status.appendChild(el('p', 'muted', allowText.GLOBAL_LINE || 'No models picked for this bot, so it uses the global model list.'));
      else if (st.draftAllowedModels.size === 0) status.appendChild(el('p', 'p42-warn', allowText.NO_MODELS_WARNING || 'This bot has no allowed models, so it will stop instead of calling a model.'));
      if (droppedModels.length) { const n = el('p', 'p42-warn', allowText.DROPPED_MODEL_NOTE || 'A saved model is no longer on this device, so it was dropped from this bot\'s allowed list.'); n.id = 'botSetDroppedModelNote'; status.appendChild(n); }
    };
    refreshAllowStatus();
    for (const item of modelItems) {
      const k = String(item.provider).toLowerCase();
      allowBox.appendChild(checkRow(`${item.displayName} — ${item.model}`, st.draftAllowedModels.has(k), 'botSetAllowModel_' + k,
        (on) => { st.draftModelsRestricted = true; if (on) st.draftAllowedModels.add(k); else st.draftAllowedModels.delete(k); }));
    }
    const modelBtns = el('div', 'card-actions');
    const allModels = el('button', 'mini-btn', 'Select all'); allModels.type = 'button'; allModels.id = 'botSetModelsAll';
    allModels.onclick = () => { st.draftModelsRestricted = true; st.draftAllowedModels = new Set(availableKeys); renderBotSettings(); };
    const noneModels = el('button', 'mini-btn', 'None'); noneModels.type = 'button'; noneModels.id = 'botSetModelsNone';
    noneModels.onclick = () => { st.draftModelsRestricted = true; st.draftAllowedModels = new Set(); renderBotSettings(); };
    const globalModels = el('button', 'mini-btn', 'Use global list'); globalModels.type = 'button'; globalModels.id = 'botSetModelsGlobal';
    globalModels.onclick = () => { st.draftModelsRestricted = false; st.draftAllowedModels = new Set(); renderBotSettings(); };
    modelBtns.appendChild(allModels); modelBtns.appendChild(noneModels); modelBtns.appendChild(globalModels); allowBox.appendChild(modelBtns);

    allowBox.appendChild(el('h3', null, allowText.PROVIDER_TITLE || 'Allowed providers'));
    allowBox.appendChild(el('p', 'muted', allowText.PROVIDER_HELP || 'Pick the providers this bot may use. With nothing picked, every provider in its model list is allowed.'));
    if (!st.draftProvidersRestricted) allowBox.appendChild(el('p', 'muted', allowText.PROVIDER_GLOBAL_LINE || 'No providers picked for this bot, so every provider in its model list is allowed.'));
    else if (st.draftAllowedProviders.size === 0) { const w = el('p', 'p42-warn', allowText.NO_PROVIDERS_WARNING || 'This bot has no allowed providers, so it will stop instead of calling a model.'); w.id = 'botSetNoProvidersWarning'; allowBox.appendChild(w); }
    if (droppedProviders.length) { const n = el('p', 'p42-warn', allowText.DROPPED_PROVIDER_NOTE || 'A saved provider is no longer on this device, so it was dropped from this bot\'s allowed list.'); n.id = 'botSetDroppedProviderNote'; allowBox.appendChild(n); }
    const seenProviders = new Set();
    for (const item of modelItems) {
      const k = String(item.provider).toLowerCase();
      if (seenProviders.has(k)) continue; seenProviders.add(k);
      allowBox.appendChild(checkRow(item.displayName || k, st.draftAllowedProviders.has(k), 'botSetAllowProvider_' + k,
        (on) => { st.draftProvidersRestricted = true; if (on) st.draftAllowedProviders.add(k); else st.draftAllowedProviders.delete(k); }));
    }
    const provBtns = el('div', 'card-actions');
    const allProv = el('button', 'mini-btn', 'Select all'); allProv.type = 'button'; allProv.id = 'botSetProvidersAll';
    allProv.onclick = () => { st.draftProvidersRestricted = true; st.draftAllowedProviders = new Set(availableKeys); renderBotSettings(); };
    const noneProv = el('button', 'mini-btn', 'None'); noneProv.type = 'button'; noneProv.id = 'botSetProvidersNone';
    noneProv.onclick = () => { st.draftProvidersRestricted = true; st.draftAllowedProviders = new Set(); renderBotSettings(); };
    const globalProv = el('button', 'mini-btn', 'Use global list'); globalProv.type = 'button'; globalProv.id = 'botSetProvidersGlobal';
    globalProv.onclick = () => { st.draftProvidersRestricted = false; st.draftAllowedProviders = new Set(); renderBotSettings(); };
    provBtns.appendChild(allProv); provBtns.appendChild(noneProv); provBtns.appendChild(globalProv); allowBox.appendChild(provBtns);
  }
  edit.appendChild(allowBox);

  const save = el('button', 'primary-btn', 'Save bot'); save.type = 'button'; save.id = 'botSetSave';
  save.onclick = async () => {
    const draft = st.draftModel != null ? st.draftModel : (bot.model || '');
    const keepModel = hasChoice(draft) ? draft : '';
    const payload = {
      name: nameIn.value, job: jobIn.value, instructions: insIn.value, color: st.draftColor, notify: notify.checked, lead: lead.checked,
      denyApps: encodePermList(st.draftDenyApps), denyVault: encodePermList(st.draftDenyVault), denyTools: encodePermList(st.draftDenyTools),
      autoReview: st.draftAutoReview === 'reviewer' ? 'reviewer' : 'off',
      followUpAutoSend: !!st.draftFollowUpAutoSend,
      peerOpen: !!st.draftPeerOpen,
    };
    if (!models.off) {
      payload.model = keepModel;
      const avail = new Set(modelItems.map((i) => String(i.provider).toLowerCase()));
      payload.allowedModels = st.draftModelsRestricted ? (encodeKeyList([...st.draftAllowedModels].filter((k) => avail.has(k))) || 'none') : '';
      payload.allowedProviders = st.draftProvidersRestricted ? (encodeKeyList([...st.draftAllowedProviders].filter((k) => avail.has(k))) || 'none') : '';
    }
    const r = await window.rook.botUpdate(bot.id, payload);
    if (!r || !r.ok) { st.error = (r && r.error) || 'Could not save that bot.'; st.message = ''; renderBotSettings(); return; }
    st.bot = r.bot; if (!r.bot.notify) { /* saved */ }
    const savedNote = (r && r.note) || '';
    st.error = ''; st.message = savedNote ? 'Saved. ' + savedNote : 'Saved.';
    openBotSettings(bot.id).then(() => { if (botSettings) { botSettings.message = savedNote ? 'Saved. ' + savedNote : 'Saved.'; botSettings.error = ''; renderBotSettings(); } });
  };
  edit.appendChild(save);
  body.appendChild(edit);

  body.appendChild(botSectionHead('Routines', 'What this bot runs on a schedule, a trigger or a group check-in.', ''));
  const routineCard = el('div', 'card bot-routine-card');
  routineCard.id = 'botSetRoutines';
  routineCard.appendChild(el('p', 'muted', 'One tap opens Automations, where alarms, triggers, workflows and the lead check-in live.'));
  const routineActions = el('div', 'card-actions');
  const autoBtn = el('button', 'primary-btn', 'Open Automations'); autoBtn.type = 'button';
  autoBtn.onclick = () => showView('hub-automations');
  const checkinBtn = el('button', 'mini-btn', 'Group lead check-in'); checkinBtn.type = 'button';
  checkinBtn.onclick = () => showView('rules');
  routineActions.appendChild(autoBtn); routineActions.appendChild(checkinBtn);
  routineCard.appendChild(routineActions);
  body.appendChild(routineCard);

  // Piece 49: per-bot Auto Review. Off by default; reviewer fails closed.
  const reviewCard = el('div', 'card'); reviewCard.id = 'botSetAutoReview';
  reviewCard.appendChild(el('h3', null, 'Auto Review'));
  const reviewState = { mode: st.draftAutoReview === 'reviewer' ? 'reviewer' : 'off' };
  const reviewOptions = [
    ['off', 'Off'],
    ['reviewer', 'Reviewer for this bot'],
  ];
  const reviewHelp = el('p', 'muted p49-review-help', '');
  const syncReviewHelp = () => {
    reviewHelp.textContent = reviewState.mode === 'reviewer'
      ? 'Low-risk actions from this bot can be approved by the reviewer. Medium and high risk actions still wait for you. If the reviewer model is missing, fails, times out or gives an unclear answer, the action waits for you.'
      : 'Off means this bot asks as today. Global Auto Review rules still apply.';
  };
  for (const [value, text] of reviewOptions) {
    const row = el('label', 'switch-row p49-radio-row');
    const input = document.createElement('input'); input.type = 'radio'; input.name = 'botSetAutoReviewMode'; input.value = value;
    input.id = 'botSetAutoReview_' + value; input.checked = reviewState.mode === value;
    input.onchange = () => { if (input.checked) { reviewState.mode = value; st.draftAutoReview = value; syncReviewHelp(); } };
    row.appendChild(input); row.appendChild(el('span', null, text)); reviewCard.appendChild(row);
  }
  syncReviewHelp();
  reviewCard.appendChild(reviewHelp);
  reviewCard.appendChild(el('p', 'muted p49-review-help', 'Decisions show as Auto Review (global) or Auto Review (this bot) in the run log and the Approval Inbox history.'));
  reviewCard.appendChild(el('p', 'muted p49-review-help', 'Saved when you tap Save bot above.'));
  body.appendChild(reviewCard);

  // Piece 51: per-bot auto-send for LRW follow-ups. Off by default.
  const followCard = el('div', 'card'); followCard.id = 'botSetFollowUp';
  followCard.appendChild(el('h3', null, 'Follow-ups'));
  const followRow = el('label', 'switch-row'); followRow.htmlFor = 'botSetFollowUpAutoSend';
  const followInput = document.createElement('input'); followInput.type = 'checkbox'; followInput.id = 'botSetFollowUpAutoSend';
  followInput.checked = !!st.draftFollowUpAutoSend;
  followInput.onchange = () => { st.draftFollowUpAutoSend = followInput.checked; };
  followRow.appendChild(followInput); followRow.appendChild(el('span', null, 'Auto-send follow-ups for this bot')); followCard.appendChild(followRow);
  followCard.appendChild(el('p', 'muted', 'Off by default. When on, due Local Reach Workshop follow-ups for this bot send without another approval. Every other send still asks. Abliterated never sends.'));
  followCard.appendChild(el('p', 'muted', 'Saved when you tap Save bot above.'));
  body.appendChild(followCard);

  // Piece 77: per-bot coworker switch. On by default; off keeps this bot out of reach of the others.
  const peerCard = el('div', 'card'); peerCard.id = 'botSetPeer';
  peerCard.appendChild(el('h3', null, 'Coworkers'));
  const peerRow = el('label', 'switch-row'); peerRow.htmlFor = 'botSetPeerOpen';
  const peerInput = document.createElement('input'); peerInput.type = 'checkbox'; peerInput.id = 'botSetPeerOpen';
  peerInput.checked = st.draftPeerOpen !== false;
  peerInput.onchange = () => { st.draftPeerOpen = peerInput.checked; };
  peerRow.appendChild(peerInput); peerRow.appendChild(el('span', null, "Let other bots see this bot's work")); peerCard.appendChild(peerRow);
  peerCard.appendChild(el('p', 'muted', 'On by default. Off keeps this bot out of reach of the others: they cannot list it or read its runs. A hidden bot stays hidden. Abliterated mode never reads or writes.'));
  peerCard.appendChild(el('p', 'muted', 'Saved when you tap Save bot above.'));
  body.appendChild(peerCard);

  // Piece 78: Always allowed rules for this bot, same style as Coworkers.
  const alwaysText = window.rook.alwaysAllowText();
  const alwaysCard = el('div', 'card'); alwaysCard.id = 'botSetAlwaysAllowed';
  alwaysCard.appendChild(el('h3', null, alwaysText.title));
  alwaysCard.appendChild(el('p', 'muted', alwaysText.help));
  const alwaysRules = window.rook.alwaysAllowList(bot.alwaysAllow || '', bot.name);
  if (!alwaysRules.length) {
    const empty = el('p', 'muted', alwaysText.empty); empty.id = 'botSetAlwaysEmpty'; alwaysCard.appendChild(empty);
  } else {
    for (const rule of alwaysRules) {
      const row = el('div'); row.dataset.alwaysRule = rule.key;
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid rgba(255,255,255,.08)';
      row.appendChild(el('span', null, rule.line));
      const rm = el('button', 'mini-btn', alwaysText.remove); rm.type = 'button'; rm.dataset.alwaysRemove = rule.key;
      rm.onclick = async () => {
        const r = await window.rook.alwaysAllowRemove(bot.id, rule.key);
        if (!r || !r.ok) { st.error = (r && r.error) || 'Could not remove that rule.'; renderBotSettings(); return; }
        await reloadBotSettings(bot.id);
        if (botSettings) { botSettings.message = r.message || 'Removed.'; botSettings.error = ''; renderBotSettings(); }
      };
      row.appendChild(rm);
      alwaysCard.appendChild(row);
    }
    const clearAll = el('button', 'mini-btn', alwaysText.clearAll); clearAll.type = 'button'; clearAll.id = 'botSetAlwaysClear';
    clearAll.onclick = async () => {
      const r = await window.rook.alwaysAllowClear(bot.id);
      if (!r || !r.ok) { st.error = (r && r.error) || 'Could not clear those rules.'; renderBotSettings(); return; }
      await reloadBotSettings(bot.id);
      if (botSettings) { botSettings.message = r.message || 'Cleared.'; botSettings.error = ''; renderBotSettings(); }
    };
    alwaysCard.appendChild(clearAll);
  }
  body.appendChild(alwaysCard);

  // Piece 48: pause, duplicate and .rookbot export/import on this bot's page.
  body.appendChild(botSectionHead('Advanced', 'Auto Review, follow-ups, pause, duplicate, export and share.', 'botSetAdvanced'));
  const actionsCard = el('div', 'card'); actionsCard.id = 'botSetActions';
  actionsCard.appendChild(el('h3', null, 'Bot actions'));
  if (bot.paused) actionsCard.appendChild(el('div', 'p48-paused-line', 'This bot is paused.'));
  actionsCard.appendChild(el('p', 'muted', bot.paused ? 'Paused. Its schedules, triggers, workflows and lead check-ins do not start until you resume it.' : 'Pause this bot to stop its schedules, triggers, workflows and lead check-ins. Nothing is deleted.'));
  const actRow = el('div', 'card-actions');
  const pauseBtn = el('button', 'mini-btn', bot.paused ? 'Resume' : 'Pause bot'); pauseBtn.type = 'button'; pauseBtn.id = 'botSetPause';
  pauseBtn.onclick = async () => {
    const r = await window.rook.botSetPaused(bot.id, !bot.paused);
    if (!r || !r.ok) { st.error = (r && r.error) || 'Could not change that bot.'; renderBotSettings(); return; }
    await reloadBotSettings(bot.id);
    if (botSettings) { botSettings.message = r.message || ''; botSettings.error = ''; renderBotSettings(); }
  };
  const dup = el('button', 'mini-btn', 'Duplicate bot'); dup.type = 'button'; dup.id = 'botSetDuplicate';
  dup.onclick = async () => {
    const r = await window.rook.botDuplicate(bot.id);
    if (!r || !r.ok) { st.error = (r && r.error) || 'Could not duplicate that bot.'; renderBotSettings(); return; }
    await openBotSettings(r.bot.id);
    if (botSettings) { botSettings.message = r.message || `Made ${r.bot.name}. It has no chats or memory.`; renderBotSettings(); }
  };
  const share = el('button', 'mini-btn', 'Share bot'); share.type = 'button'; share.id = 'botSetShare';
  share.onclick = async () => {
    const r = await window.rook.marketplaceShareBot(bot.id);
    if (!r || !r.ok) { if (!r || !r.canceled) { st.error = (r && r.error) || 'Could not share that bot.'; st.message = ''; } }
    else { st.message = r.message || 'Saved bot pack.'; st.error = ''; }
    renderBotSettings();
  };
  const exp = el('button', 'mini-btn', 'Export bot'); exp.type = 'button'; exp.id = 'botSetExport';
  exp.onclick = async () => {
    const r = await window.rook.botExport(bot.id);
    if (!r || !r.ok) { if (!r || !r.canceled) toast((r && r.error) || 'Could not export that bot.'); return; }
    st.message = r.message; st.error = ''; renderBotSettings();
  };
  const imp = el('button', 'mini-btn', 'Import bot'); imp.type = 'button'; imp.id = 'botSetImport';
  imp.onclick = () => openMarketplaceImport();
  actRow.appendChild(pauseBtn); actRow.appendChild(dup); actRow.appendChild(share); actRow.appendChild(exp); actRow.appendChild(imp);
  actionsCard.appendChild(actRow);
  actionsCard.appendChild(el('p', 'muted', 'No keys, no chats, no memory and no Vault values are in the file.'));
  actionsCard.id = 'botSetActions';
  body.appendChild(actionsCard);

  // Piece 46: per-bot Apps, Vault entries and tool switches, same words as the phone.
  const perms = st.permissions || {};
  const ptext = perms.text || {};
  body.appendChild(botSectionHead('Permissions', 'Apps, Vault logins and tools this bot may use. Off means blocked.', 'botSecPermissionsHead'));
  const permCard = el('div', 'card');
  permCard.id = 'botSetPermissions';
  const appsAnchor = el('div', 'bot-anchor'); appsAnchor.id = 'botSecApps';
  appsAnchor.appendChild(botSectionHead('Apps', 'Connected apps this bot may use. Turn one off to block all of its tools.', ''));
  permCard.appendChild(appsAnchor);
  permCard.appendChild(el('h3', null, ptext.title || 'Permissions'));
  if (perms.off) {
    const lines = perms.offLines || {};
    for (const [id, text] of [['botPermOffApps', lines.apps || 'Apps: off'], ['botPermOffVault', lines.vault || 'Vault: off'], ['botPermOffTools', lines.tools || 'Tools: off']]) {
      const line = el('div', 'muted', text); line.id = id; permCard.appendChild(line);
    }
  } else {
    const anyOffAtOpen = st.draftDenyApps.size > 0 || st.draftDenyVault.size > 0 || st.draftDenyTools.size > 0;
    const permSummary = el('div', 'muted', anyOffAtOpen ? (ptext.offLine || 'Only the ticked apps, Vault entries and tools are allowed for this bot.') : (ptext.defaultLine || 'Everything is allowed for this bot. Turn off anything it should not use.'));
    permSummary.id = 'botSetPermSummary';
    permCard.appendChild(permSummary);
    permCard.appendChild(el('p', 'muted', ptext.help || 'Chats, group chats, helpers, schedules, triggers and workflows all follow these switches.'));
    const refreshPermSummary = () => {
      const anyOff = st.draftDenyApps.size > 0 || st.draftDenyVault.size > 0 || st.draftDenyTools.size > 0;
      permSummary.textContent = anyOff ? (ptext.offLine || 'Only the ticked apps, Vault entries and tools are allowed for this bot.') : (ptext.defaultLine || 'Everything is allowed for this bot. Turn off anything it should not use.');
    };
    const addPermToggle = (parent, id, text, checked, onChange) => {
      const row = el('label', 'switch-row'); row.htmlFor = id;
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = id; cb.checked = checked;
      cb.dataset.permissionToggle = id;
      cb.onchange = () => { onChange(cb.checked); refreshPermSummary(); };
      row.appendChild(cb); row.appendChild(el('span', null, text)); parent.appendChild(row);
    };
    permCard.appendChild(el('h3', null, ptext.appsTitle || 'Apps'));
    permCard.appendChild(el('p', 'muted', ptext.appsHelp || 'Connected apps and MCP tools this bot may use. Off means every tool for that app is blocked.'));
    for (const a of (perms.apps || [])) {
      addPermToggle(permCard, 'botPermApp_' + a.key, `${a.label} — ${a.help}`, !st.draftDenyApps.has(a.key), (on) => {
        if (on) st.draftDenyApps.delete(a.key); else st.draftDenyApps.add(a.key);
      });
    }
    const vaultAnchor = el('div', 'bot-anchor'); vaultAnchor.id = 'botSecVault';
    vaultAnchor.appendChild(botSectionHead('Vault', 'Saved logins this bot may read. Passwords stay hidden.', ''));
    permCard.appendChild(vaultAnchor);
    permCard.appendChild(el('h3', null, ptext.vaultTitle || 'Vault'));
    permCard.appendChild(el('p', 'muted', ptext.vaultHelp || 'Saved logins this bot may read. Passwords stay hidden; the bot sees the site, username, URL and note.'));
    const vaultItems = perms.vault || [];
    if (!vaultItems.length) permCard.appendChild(el('div', 'muted', ptext.vaultNone || 'No saved Vault entries yet.'));
    for (const v of vaultItems) {
      const key = String(v.id);
      const labelText = `${v.site} — ${v.username ? v.username : '(no username)'}`;
      addPermToggle(permCard, 'botPermVault_' + key, labelText, !st.draftDenyVault.has(key), (on) => {
        if (on) st.draftDenyVault.delete(key); else st.draftDenyVault.add(key);
      });
    }
    permCard.appendChild(el('h3', null, ptext.toolsTitle || 'Tools'));
    permCard.appendChild(el('p', 'muted', ptext.toolsHelp || 'Each tool this bot may call. Off means the call is blocked and listed in the run log.'));
    for (const tool of (perms.tools || [])) {
      addPermToggle(permCard, 'botPermTool_' + tool, tool, !st.draftDenyTools.has(tool), (on) => {
        if (on) st.draftDenyTools.delete(tool); else st.draftDenyTools.add(tool);
      });
    }
  }
  body.appendChild(permCard);

  body.appendChild(botSectionHead('Memory', 'Facts and notes this bot remembers, with a link to its own memory page.', 'botSecMemory'));
  const rows = window.rook.botRows(bot);
  for (const row of rows) {
    body.appendChild(hubRow(row, () => {
      if (row.target === 'bot-chat') openBotChat(bot.id);
      else if (row.target === 'models') showView('models');
      else if (row.target === 'memory') showView('memory');
      else if (row.target === 'bot-skills') { const cb = document.getElementById('botSetSkills'); if (cb) cb.scrollIntoView({ block: 'center' }); }
      else if (row.target === 'bot-library') { libState = { kind: 'all', botId: Number(bot.id), query: '' }; showView('library'); }
      else if (row.target === 'bot-pages') { libState = { kind: 'page', botId: Number(bot.id), query: '' }; showView('library'); }
      else if (row.target === 'bot-permissions') { const pc = document.getElementById('botSetPermissions'); if (pc) pc.scrollIntoView({ block: 'start' }); }
      else if (row.target === 'apps') showView('hub-apps');
      else if (row.target === 'vault') showView('vault');
      else if (row.target === 'bot-followups') { followUpsBotId = Number(bot.id); showView('botFollowups'); }
      else if (row.target === 'bot-notify') { const cb = document.getElementById('botSetNotify'); if (cb) { cb.scrollIntoView({ block: 'center' }); cb.focus(); } }
    }));
  }

  // Piece 65: this bot's own Library list right on its settings page.
  const libCardBox = el('div', 'card');
  libCardBox.id = 'botSetLibrary';
  libCardBox.appendChild(el('h3', null, `Library (${bot.name})`));
  const libListBox = el('div', 'bot-lib-list');
  libListBox.appendChild(el('div', 'muted', 'Loading Library...'));
  libCardBox.appendChild(libListBox);
  body.appendChild(libCardBox);
  window.rook.libraryGet().then((r) => {
    if (!libCardBox.isConnected) return;
    libListBox.innerHTML = '';
    if (mode === 'ABLITERATED' || (r && r.incognito)) { libListBox.appendChild(el('div', 'muted', 'Library is off in Abliterated mode.')); return; }
    const items = ((r && r.items) || []).filter((x) => Number(x.botId) === Number(bot.id));
    if (!items.length) { libListBox.appendChild(el('div', 'muted', `No Library items yet for ${bot.name}. Send a picture or PDF in its chat, or ask it to make a file.`)); return; }
    for (const item of items) libListBox.appendChild(libCard(item, bot.name, false, () => reloadBotSettings(bot.id)));
  }).catch(() => { libListBox.innerHTML = ''; libListBox.appendChild(el('div', 'muted', 'Could not read this bot\'s Library.')); });
  const memCard = el('div', 'card');
  memCard.appendChild(el('h3', null, `Memory (${st.facts.length})`));
  if (!st.facts.length) memCard.appendChild(el('div', 'muted', `No facts yet for ${bot.name}.`));
  for (const f of st.facts) {
    const line = el('div', 'p42-rule');
    line.appendChild(el('div', 'p42-rule-title', f.text));
    const del = el('button', 'mini-btn', 'Delete'); del.type = 'button';
    del.onclick = async () => { if (busy) { toast('Wait for the current task to finish first.'); return; } const r = await window.rook.deleteFact(f.id); if (!r || !r.ok) toast((r && r.error) || 'Could not delete the fact.'); else reloadBotSettings(bot.id); };
    line.appendChild(del);
    memCard.appendChild(line);
  }
  body.appendChild(memCard);

  const skillCard = el('div', 'card');
  skillCard.id = 'botSetSkills';
  skillCard.appendChild(el('h3', null, `Skills (${st.skills.length})`));
  if (!st.skills.length) skillCard.appendChild(el('div', 'muted', `No saved skills yet for ${bot.name}.`));
  for (const sk of st.skills) {
    const line = el('div', 'p42-rule');
    line.appendChild(el('div', 'p42-rule-title', sk.name));
    if (sk.whenToUse && sk.whenToUse.trim()) line.appendChild(el('div', 'muted', 'When: ' + sk.whenToUse));
    if (sk.steps && sk.steps.trim()) line.appendChild(el('p', 'muted', sk.steps));
    skillCard.appendChild(line);
  }
  body.appendChild(skillCard);
}

// Piece 74: chats list, find in chat and bot organisation helpers.
function chatRules() { return (window.rook && window.rook.chatOrgRules) || null; }
function activeChatSession() { return chatOrgUi.sessions.find((s) => Number(s.id) === Number(chatOrgUi.activeSessionId)) || null; }

async function refreshChatList() {
  if (!window.rook.chatsList || mode === 'ABLITERATED') {
    chatOrgUi.sessions = [];
    updateChatUnreadBadge();
    if (chatOrgUi.panelOpen) renderChatsPanel();
    return;
  }
  let r = null;
  try { r = await window.rook.chatsList({ includeHidden: true }); } catch (e) { r = null; }
  if (!r || !r.ok) return;
  chatOrgUi.sessions = Array.isArray(r.sessions) ? r.sessions : [];
  if (Number(r.activeSessionId) && currentView === 'chat') chatOrgUi.activeSessionId = Number(r.activeSessionId);
  if (Array.isArray(r.botSections)) chatOrgUi.botSections = r.botSections;
  updateChatHeader();
  updateChatUnreadBadge();
  if (chatOrgUi.panelOpen) renderChatsPanel();
}

function updateChatUnreadBadge() {
  const rules = chatRules();
  const total = rules ? rules.totalUnread(chatOrgUi.sessions) : 0;
  const badge = $('chatsUnreadBadge');
  if (badge) {
    badge.textContent = total > 99 ? '99+' : String(total);
    badge.classList.toggle('hidden', total <= 0);
  }
  const line = $('chatsPanelUnread');
  if (line) line.textContent = total > 0 ? `${total} unread` : 'All caught up';
  const btn = $('chatsToggleBtn');
  if (btn) btn.title = total > 0 ? `Chats list · ${total} unread` : 'Chats list';
}

function closeP74Modal() { const m = $('p74Modal'); if (m) m.remove(); }
function p74ModalShell(title, build, id) {
  closeP74Modal();
  const overlay = el('div', 'p74-modal');
  overlay.id = id || 'p74Modal';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  const card = el('div', 'p74-modal-card');
  card.appendChild(el('h3', null, title));
  build(card, overlay);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeP74Modal(); });
  document.body.appendChild(overlay);
  return overlay;
}

function openRenameDialog(session, done) {
  if (!session) return;
  p74ModalShell('Rename chat', (card) => {
    card.appendChild(el('p', 'p74-modal-line', 'Give this chat a short name. Only this chat changes.'));
    const input = document.createElement('input');
    input.type = 'text'; input.id = 'p74RenameInput'; input.maxLength = 60; input.value = session.title || '';
    input.placeholder = 'Chat name';
    card.appendChild(input);
    const actions = el('div', 'p74-modal-actions');
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.id = 'p74RenameCancel'; cancel.onclick = closeP74Modal;
    const save = el('button', 'primary-btn', 'Save name'); save.type = 'button'; save.id = 'p74RenameSave';
    const commit = async () => {
      const title = input.value.trim();
      if (!title) { input.focus(); return; }
      const r = await window.rook.chatRename(session.id, title);
      if (!r || !r.ok) { toast((r && r.error) || 'Could not rename that chat.'); return; }
      closeP74Modal();
      toast('Renamed.');
      if (typeof done === 'function') done();
      await refreshChatList();
      if (currentView === 'botChat' && botChat && Number(botChat.bot.id) === Number(session.botId)) openBotChat(session.botId, session.id);
    };
    save.onclick = commit;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
    actions.appendChild(cancel); actions.appendChild(save); card.appendChild(actions);
    setTimeout(() => { try { input.focus(); input.select(); } catch (e) {} }, 0);
  });
}

function openDeleteChatConfirm(session) {
  if (!session) return;
  p74ModalShell('Delete this chat?', (card) => {
    card.appendChild(el('p', 'p74-modal-line', `Delete "${session.title}" and its messages? ${session.botName || 'The bot'}'s memory stays. Facts, tasks and skills are not touched.`));
    const actions = el('div', 'p74-modal-actions');
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.id = 'p74DeleteCancel'; cancel.onclick = closeP74Modal;
    const del = el('button', 'primary-btn danger', 'Delete chat'); del.type = 'button'; del.id = 'p74DeleteConfirm';
    del.onclick = async () => {
      const r = await window.rook.chatDelete(session.id);
      if (!r || !r.ok) { toast((r && r.error) || 'Could not delete that chat.'); return; }
      closeP74Modal();
      toast(r.message || `${session.botName}'s memory stays.`);
      await refreshChatList();
      if (Number(session.botId) === 1 && Number(session.id) === Number(chatOrgUi.activeSessionId)) {
        const open = await window.rook.chatOpen(chatOrgUi.activeSessionId);
        if (open && open.ok) { chatOrgUi.activeSessionId = open.session.id; renderChat(open.chat || []); }
      }
      await refreshChatList();
    };
    actions.appendChild(cancel); actions.appendChild(del); card.appendChild(actions);
  }, 'p74DeleteModal');
}

async function toggleChatPin(session) {
  const r = await window.rook.chatPin(session.id, !session.pinned);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not pin that chat.'); return; }
  toast(session.pinned ? 'Unpinned.' : 'Pinned to the top.');
  await refreshChatList();
}
async function toggleChatHide(session) {
  const r = await window.rook.chatHide(session.id, !session.hidden);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not hide that chat.'); return; }
  toast(session.hidden ? 'Chat is visible again.' : 'Chat hidden.');
  await refreshChatList();
}
function openChatRowMenu(session) {
  p74ModalShell(session.title || 'Chat', (card) => {
    const list = el('div', 'p74-menu-list');
    const mk = (label, id, fn, cls) => { const b = el('button', 'p74-menu-btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.id = id; b.onclick = async () => { closeP74Modal(); await fn(); }; list.appendChild(b); };
    mk('Rename', 'p74MenuRename', () => openRenameDialog(session));
    mk(session.pinned ? 'Unpin' : 'Pin to top', 'p74MenuPin', () => toggleChatPin(session));
    mk(session.hidden ? 'Show chat' : 'Hide chat', 'p74MenuHide', () => toggleChatHide(session));
    mk('Delete chat', 'p74MenuDelete', () => openDeleteChatConfirm(session), 'danger');
    card.appendChild(list);
    const actions = el('div', 'p74-modal-actions');
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.onclick = closeP74Modal; actions.appendChild(cancel); card.appendChild(actions);
  }, 'p74ChatMenu');
}

function closeChatsPanel() {
  chatOrgUi.panelOpen = false;
  const p = $('chatsPanel'); if (p) p.classList.add('hidden');
}
async function openChatsPanel() {
  if (mode === 'ABLITERATED') { toast('Chats list is off in Abliterated mode.'); return; }
  if (currentView !== 'chat') showView('chat');
  chatOrgUi.panelOpen = true;
  const p = $('chatsPanel'); if (p) p.classList.remove('hidden');
  await refreshChatList();
  renderChatsPanel();
}

function renderChatsPanel() {
  const box = $('chatsPanelList');
  if (!box) return;
  box.innerHTML = '';
  const rules = chatRules();
  if (!rules) { box.appendChild(el('div', 'chats-empty', 'Chats could not load.')); return; }
  const sessions = chatOrgUi.sessions || [];
  const groups = rules.groupChats(sessions, Date.now(), { includeHidden: chatOrgUi.showHiddenChats });
  if (!groups.length) {
    box.appendChild(el('div', 'chats-empty', sessions.length ? 'All chats are hidden right now. Use Show hidden below.' : 'No chats yet. Start one with + New.'));
  }
  for (const group of groups) {
    box.appendChild(el('div', 'chats-group-label', group.label));
    for (const s of group.items) {
      const active = Number(s.id) === Number(chatOrgUi.activeSessionId) && currentView === 'chat';
      const row = el('div', 'chat-row' + (active ? ' active' : '') + (s.hidden ? ' hidden-chat' : ''));
      row.dataset.chatId = String(s.id);
      row.dataset.botId = String(s.botId);
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', `${s.title}, ${s.botName}, ${s.unread ? s.unread + ' unread' : 'read'}`);
      row.appendChild(botAvatarEl({ name: s.botName || 'Rook', color: s.botColor || 'blue' }));
      const body = el('div', 'chat-row-body');
      const top = el('div', 'chat-row-top');
      top.appendChild(el('span', 'chat-row-title', s.title || 'New chat'));
      top.appendChild(el('span', 'chat-row-time', rules.timeLabel(s.lastAt || s.updatedAt || s.createdAt, Date.now())));
      body.appendChild(top);
      const prev = el('div', 'chat-row-preview');
      if (s.pinned) prev.appendChild(el('span', 'chat-row-pin', 'Pinned'));
      prev.appendChild(el('span', null, s.lastLine || 'No messages yet.'));
      body.appendChild(prev);
      row.appendChild(body);
      if (Number(s.unread) > 0) row.appendChild(el('span', 'chat-row-unread has-count', String(s.unread)));
      const more = el('button', 'chat-more', '⋯'); more.type = 'button'; more.title = 'Chat actions'; more.setAttribute('aria-label', `Actions for ${s.title}`);
      more.onclick = (e) => { e.stopPropagation(); openChatRowMenu(s); };
      row.appendChild(more);
      let pressTimer = null; let longPressed = false;
      const clearPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };
      row.addEventListener('pointerdown', (e) => { if (e.target && e.target.closest && e.target.closest('.chat-more')) return; longPressed = false; clearPress(); pressTimer = setTimeout(() => { longPressed = true; openChatRowMenu(s); }, 550); });
      ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach((name) => row.addEventListener(name, clearPress));
      row.addEventListener('contextmenu', (e) => { e.preventDefault(); openChatRowMenu(s); });
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openChatSession(s.id); } else if (e.key === 'F2') { e.preventDefault(); openRenameDialog(s); } });
      row.onclick = () => { if (longPressed) { longPressed = false; return; } openChatSession(s.id); };
      box.appendChild(row);
    }
  }
  const hiddenCount = sessions.filter((s) => s.hidden).length;
  if (hiddenCount > 0) {
    const toggle = el('button', 'p74-side-toggle', chatOrgUi.showHiddenChats ? `Hide hidden chats (${hiddenCount})` : `Show hidden chats (${hiddenCount})`);
    toggle.type = 'button'; toggle.id = 'chatsShowHidden';
    toggle.onclick = () => { chatOrgUi.showHiddenChats = !chatOrgUi.showHiddenChats; renderChatsPanel(); };
    box.appendChild(toggle);
  }
}

// ---- Piece 85: channels. Each one has its own chats, memory and about text. ----
function closeChannelOverlay() {
  const old = $('p85Overlay');
  if (old) old.remove();
}

function activeChannelRow() {
  return (channelUi.channels || []).find((c) => Number(c.id) === Number(channelUi.activeChannelId)) || (channelUi.channels || [])[0] || null;
}

function renderChannelButton() {
  const btn = $('channelBtn');
  if (!btn) return;
  if (mode === 'ABLITERATED' || channelUi.off) {
    btn.textContent = 'Channels off';
    btn.title = channelUi.abliteratedLine || 'Channels are off in Abliterated mode. Nothing is read or written.';
    btn.setAttribute('aria-label', btn.title);
    return;
  }
  const active = activeChannelRow();
  const name = active ? active.name : 'Main';
  btn.textContent = name + ' ▾';
  btn.title = 'Switch channel. ' + (channelUi.visibilityLine || "In this channel, bots see only this channel's chats, memory and about text. Facts from other channels stay hidden.");
  btn.setAttribute('aria-label', 'Channel: ' + name + '. ' + btn.title);
}

async function loadChannels() {
  if (!window.rook.channelsGet) return channelUi;
  if (mode === 'ABLITERATED') {
    channelUi = { channels: [], activeChannelId: 0, off: true, visibilityLine: '', abliteratedLine: 'Channels are off in Abliterated mode. Nothing is read or written.', syncNote: '', editor: null, error: '' };
    renderChannelButton();
    return channelUi;
  }
  let r = null;
  try { r = await window.rook.channelsGet(); } catch (e) { r = null; }
  if (r && r.ok) {
    channelUi = { channels: r.channels || [], activeChannelId: Number(r.activeChannelId) || 1, off: !!r.off, visibilityLine: r.visibilityLine || '', abliteratedLine: r.abliteratedLine || '', syncNote: r.syncNote || '', editor: null, error: '' };
  }
  renderChannelButton();
  return channelUi;
}

function renderChannelSheet() {
  closeChannelOverlay();
  const overlay = el('div', 'p85-overlay');
  overlay.id = 'p85Overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Channels');
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeChannelOverlay(); });
  const card = el('div', 'p85-card');
  const head = el('div', 'p85-head');
  head.appendChild(el('div', 'p85-title', 'Channels'));
  const close = el('button', 'p85-close', '×');
  close.type = 'button'; close.id = 'p85Close'; close.setAttribute('aria-label', 'Close channels');
  close.onclick = closeChannelOverlay;
  head.appendChild(close);
  card.appendChild(head);
  if (mode === 'ABLITERATED' || channelUi.off) {
    card.appendChild(el('div', 'p85-visibility', channelUi.abliteratedLine || 'Channels are off in Abliterated mode. Nothing is read or written.'));
    card.appendChild(el('div', 'p85-off', 'Nothing from any channel is shown, read or saved here.'));
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    return;
  }
  if (channelUi.editor) {
    const ed = channelUi.editor;
    card.appendChild(el('div', 'p85-visibility', ed.id ? 'Edit the channel name and the about text the bot sees in every chat here.' : 'A new channel has its own chats, memory and about text. ' + (channelUi.syncNote || '')));
    card.appendChild(el('div', 'p85-field-label', 'Channel name'));
    const name = document.createElement('input');
    name.id = 'p85Name'; name.className = 'p85-input'; name.type = 'text'; name.maxLength = 40; name.value = ed.name || ''; name.placeholder = 'Rook build';
    card.appendChild(name);
    card.appendChild(el('div', 'p85-field-label', 'About this channel (the bot sees this in every chat here)'));
    const about = document.createElement('textarea');
    about.id = 'p85About'; about.className = 'p85-textarea'; about.maxLength = 600; about.value = ed.about || ''; about.placeholder = 'Short notes for the bot about this subject';
    card.appendChild(about);
    if (channelUi.error) card.appendChild(el('div', 'p85-error', channelUi.error));
    const actions = el('div', 'p85-actions');
    const save = el('button', 'p85-btn', 'Save');
    save.type = 'button'; save.id = 'p85Save';
    save.onclick = () => saveChannelEditor();
    const cancel = el('button', 'p85-btn', 'Cancel');
    cancel.type = 'button'; cancel.id = 'p85Cancel';
    cancel.onclick = () => { channelUi.editor = null; channelUi.error = ''; renderChannelSheet(); };
    actions.appendChild(save); actions.appendChild(cancel);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    setTimeout(() => { try { name.focus(); } catch (e) {} }, 20);
    return;
  }
  const active = activeChannelRow();
  const vis = 'Active: ' + (active ? active.name : 'Main') + '. ' + (channelUi.visibilityLine || "In this channel, bots see only this channel's chats, memory and about text. Facts from other channels stay hidden.");
  const vline = el('div', 'p85-visibility', vis);
  vline.id = 'p85Visibility';
  card.appendChild(vline);
  const list = el('div', 'p85-list');
  list.id = 'p85List';
  const rows = (channelUi.channels || []).slice().sort((a, b) => {
    const ra = Number(a.lastUsedAt) > 0 ? 1 : 0;
    const rb = Number(b.lastUsedAt) > 0 ? 1 : 0;
    if (ra !== rb) return rb - ra;
    if (Number(b.lastUsedAt) !== Number(a.lastUsedAt)) return Number(b.lastUsedAt) - Number(a.lastUsedAt);
    if (Number(a.createdAt) !== Number(b.createdAt)) return Number(a.createdAt) - Number(b.createdAt);
    return Number(a.id) - Number(b.id);
  });
  for (const ch of rows) {
    const isActive = Number(ch.id) === Number(channelUi.activeChannelId);
    const row = el('button', 'p85-row' + (isActive ? ' active' : ''));
    row.type = 'button'; row.id = 'p85Row-' + ch.id; row.dataset.channelId = String(ch.id);
    row.setAttribute('aria-label', 'Channel ' + ch.name);
    const top = el('div', 'p85-row-top');
    top.appendChild(el('span', 'p85-row-name', ch.name));
    if (isActive) top.appendChild(el('span', 'p85-badge', 'Active'));
    else if (Number(ch.lastUsedAt) > 0) top.appendChild(el('span', 'p85-badge', 'Recent'));
    row.appendChild(top);
    row.appendChild(el('div', 'p85-row-about', ch.instructions || 'No about text yet.'));
    row.onclick = () => { if (isActive) closeChannelOverlay(); else switchChannel(Number(ch.id)); };
    list.appendChild(row);
  }
  card.appendChild(list);
  const actions = el('div', 'p85-actions');
  const newBtn = el('button', 'p85-btn', 'New channel');
  newBtn.type = 'button'; newBtn.id = 'p85New';
  newBtn.onclick = () => { channelUi.editor = { id: null, name: '', about: '' }; channelUi.error = ''; renderChannelSheet(); };
  const editBtn = el('button', 'p85-btn', 'About this channel');
  editBtn.type = 'button'; editBtn.id = 'p85Edit';
  editBtn.onclick = () => { const a = activeChannelRow() || { id: 1, name: 'Main', instructions: '' }; channelUi.editor = { id: a.id, name: a.name, about: a.instructions || '' }; channelUi.error = ''; renderChannelSheet(); };
  actions.appendChild(newBtn); actions.appendChild(editBtn);
  card.appendChild(actions);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

async function openChannels() {
  if (mode === 'ABLITERATED') {
    channelUi.off = true;
    channelUi.abliteratedLine = 'Channels are off in Abliterated mode. Nothing is read or written.';
    channelUi.editor = null;
    renderChannelSheet();
    return;
  }
  await loadChannels();
  channelUi.editor = null; channelUi.error = '';
  renderChannelSheet();
}

async function saveChannelEditor() {
  const ed = channelUi.editor;
  if (!ed || mode === 'ABLITERATED') return;
  const nameEl = $('p85Name'); const aboutEl = $('p85About');
  const name = nameEl ? nameEl.value : ''; const about = aboutEl ? aboutEl.value : '';
  const r = ed.id
    ? await window.rook.channelUpdate(ed.id, name, about)
    : await window.rook.channelCreate(name, about);
  if (!r || !r.ok) {
    channelUi.error = (r && r.error) || 'Could not save that channel.';
    if (r && r.channels) channelUi.channels = r.channels;
    channelUi.editor = { id: ed.id, name, about };
    renderChannelSheet();
    return;
  }
  channelUi = { ...channelUi, ...r, editor: null, error: '', channels: r.channels || channelUi.channels, activeChannelId: Number(r.activeChannelId) || channelUi.activeChannelId };
  if (!ed.id && r.channel) {
    closeChannelOverlay();
    await switchChannel(Number(r.channel.id));
    return;
  }
  channelUi.editor = null; channelUi.error = '';
  renderChannelButton();
  renderChannelSheet();
  if (ed.id && Number(ed.id) === Number(channelUi.activeChannelId)) toast('Channel saved. The bot now sees: ' + (r.channel && (r.channel.instructions || 'No about text yet.')));
}

async function switchChannel(id) {
  if (mode === 'ABLITERATED') { toast('Channels are off in Abliterated mode. Nothing is read or written.'); return; }
  if (busy) { toast('Wait for the current task to finish first.'); return; }
  let r = null;
  try { r = await window.rook.channelSwitch(Number(id)); } catch (e) { r = null; }
  if (!r || !r.ok) { toast((r && r.error) || 'Could not switch channel.'); return; }
  channelUi = { ...channelUi, ...r, editor: null, error: '', channels: r.channels || channelUi.channels, activeChannelId: Number(r.activeChannelId) || Number(id) };
  closeChannelOverlay();
  closeChatsPanel();
  chatOrgUi.activeSessionId = Number(r.activeSessionId) || 0;
  showView('chat');
  renderChat(r.chat || []);
  await refreshChatList();
  renderChannelButton();
  try { scrollToBottom(); } catch (e) {}
  toast('Switched to ' + ((r.channel && r.channel.name) || 'channel') + '. ' + (channelUi.visibilityLine || "Bots see only this channel's chats and memory."));
}

// ---- Piece 84: one command palette that finds and opens real things on this laptop. ----
const paletteUi = { open: false, items: [], shown: [], recents: [], index: 0 };
const PALETTE_RECENTS_KEY = 'rook_palette_recents';

function loadPaletteRecents() {
  try {
    const raw = window.localStorage ? window.localStorage.getItem(PALETTE_RECENTS_KEY) : '';
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch (e) { return []; }
}

function savePaletteRecents(list) {
  try { if (window.localStorage) window.localStorage.setItem(PALETTE_RECENTS_KEY, JSON.stringify(list.slice(0, 12))); } catch (e) { /* recents are best effort */ }
}

async function paletteItemsNow() {
  const P = window.RookPalette;
  const ab = mode === 'ABLITERATED';
  let memory = null, chats = null, teams = null, nav = null, chans = null;
  try { memory = await window.rook.memory(); } catch (e) { memory = null; }
  try { chats = await window.rook.chatsList({ includeHidden: false }); } catch (e) { chats = null; }
  try { chans = await window.rook.channelsGet(); } catch (e) { chans = null; }
  try { teams = await window.rook.teamsGet(); } catch (e) { teams = null; }
  try { nav = await window.rook.nav(); } catch (e) { nav = null; }
  const screens = P.screensFromNav(nav || { areas: [], areaRows: {}, settingsRows: [] }, ab, window.rook.tabForView);
  return P.buildItems({
    bots: (memory && memory.bots) || [],
    sessions: (chats && chats.sessions) || [],
    skills: (memory && memory.skills) || [],
    teams: (teams && teams.teams) || [],
    screens,
    abliterated: ab,
    channels: (chans && chans.channels) || [],
  });
}

function paletteShell() {
  let overlay = $('p84Overlay');
  if (overlay) return overlay;
  overlay = el('div', 'p84-overlay');
  overlay.id = 'p84Overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Command palette');
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closePalette(); });
  const card = el('div', 'p84-card');
  const head = el('div', 'p84-head');
  head.appendChild(el('div', 'p84-title', 'Jump to...'));
  const close = el('button', 'p84-close', '×');
  close.type = 'button';
  close.id = 'p84Close';
  close.setAttribute('aria-label', 'Close command palette');
  close.onclick = closePalette;
  head.appendChild(close);
  card.appendChild(head);
  const input = document.createElement('input');
  input.id = 'p84Input';
  input.className = 'p84-input';
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = 'Find bots, chats, screens or actions';
  input.setAttribute('aria-label', 'Find bots, chats, screens or actions');
  input.addEventListener('input', () => {
    paletteUi.index = 0;
    renderPalette();
  });
  card.appendChild(input);
  const list = el('div', 'p84-list');
  list.id = 'p84List';
  list.setAttribute('role', 'listbox');
  card.appendChild(list);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  return overlay;
}

async function openPalette() {
  const P = window.RookPalette;
  if (!P) return;
  const overlay = paletteShell();
  overlay.classList.remove('hidden');
  paletteUi.open = true;
  paletteUi.index = 0;
  const input = $('p84Input');
  if (input) { input.value = ''; input.focus(); }
  const list = $('p84List');
  if (list) { list.innerHTML = ''; list.appendChild(el('div', 'p84-empty', 'Loading...')); }
  paletteUi.items = [];
  paletteUi.shown = [];
  let items = [];
  try { items = await paletteItemsNow(); } catch (e) { items = []; }
  if (!paletteUi.open) return;
  paletteUi.items = items;
  paletteUi.recents = P.validRecents(loadPaletteRecents(), items, mode === 'ABLITERATED');
  renderPalette();
  if (input) input.focus();
}

function closePalette() {
  paletteUi.open = false;
  const overlay = $('p84Overlay');
  if (overlay) overlay.classList.add('hidden');
}

function highlightPalette() {
  const rows = document.querySelectorAll('#p84List .p84-row');
  rows.forEach((r, i) => r.classList.toggle('selected', i === paletteUi.index));
  const cur = rows[paletteUi.index];
  if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
}

function renderPalette() {
  const P = window.RookPalette;
  const list = $('p84List');
  if (!P || !list) return;
  list.innerHTML = '';
  const query = ($('p84Input') && $('p84Input').value) || '';
  const shown = P.search(paletteUi.items, query, paletteUi.recents, 80);
  paletteUi.shown = shown;
  if (!shown.length) {
    list.appendChild(el('div', 'p84-empty', 'Nothing matches. Try a bot, chat, screen or action.'));
    return;
  }
  if (paletteUi.index < 0 || paletteUi.index >= shown.length) paletteUi.index = 0;
  shown.forEach((entry, idx) => {
    const row = el('button', 'p84-row' + (idx === paletteUi.index ? ' selected' : ''));
    row.type = 'button';
    row.setAttribute('role', 'option');
    row.dataset.paletteId = entry.id;
    row.setAttribute('aria-label', entry.title + ', ' + entry.section);
    row.appendChild(el('span', 'p84-row-title', entry.title));
    row.appendChild(el('span', 'p84-row-section', entry.section));
    row.onclick = () => choosePalette(idx);
    list.appendChild(row);
  });
  highlightPalette();
}

function movePalette(delta) {
  const n = paletteUi.shown.length;
  if (!paletteUi.open || !n) return;
  paletteUi.index = (paletteUi.index + delta + n) % n;
  highlightPalette();
}

async function runPaletteAction(id) {
  const P = window.RookPalette;
  if (id === P.ACT_NEW_CHAT) { await newChatForBot(1); return; }
  if (id === P.ACT_START_JOB) {
    showView('chat');
    setTimeout(() => { const i = $('input'); if (i) i.focus(); }, 40);
    return;
  }
  if (id === P.ACT_NEW_BOT) {
    if (mode === 'ABLITERATED') return;
    botsUi.formOpen = true; botsUi.editId = null; botsUi.error = '';
    showView('hub-bots');
    return;
  }
  if (id === P.ACT_APPROVALS) { showView('approvals'); return; }
  if (id === P.ACT_VAULT) { if (mode !== 'ABLITERATED') showView('vault'); return; }
  if (id === P.ACT_ALARMS) { showView('timers'); return; }
  if (id === P.ACT_LIBRARY) { showView('library'); return; }
  if (id === P.ACT_MARKETPLACE) { showView('marketplace'); return; }
  if (id === P.ACT_TOGGLE_MODE) { await switchMode(mode === 'ABLITERATED' ? 'NORMAL' : 'ABLITERATED'); return; }
}

async function routePaletteEntry(entry) {
  const P = window.RookPalette;
  if (!entry || !P) return;
  const id = entry.id;
  if (P.isVaultEntry(entry) && mode === 'ABLITERATED') return;
  if (id.startsWith('channel:')) {
    if (mode === 'ABLITERATED') return;
    const chId = Number(id.slice(8));
    if (Number.isFinite(chId) && chId > 0) await switchChannel(chId);
    return;
  }
  if (id.startsWith('bot:')) {
    if (mode === 'ABLITERATED') return;
    await openBotChat(Number(id.slice(4)));
    return;
  }
  if (id.startsWith('chat:')) {
    const parts = id.split(':');
    await openChatSession(Number(parts[2]));
    return;
  }
  if (id.startsWith('team:')) {
    if (mode === 'ABLITERATED') return;
    await openTeamChat(Number(id.slice(5)));
    return;
  }
  if (id.startsWith('skill:')) {
    if (mode === 'ABLITERATED') return;
    showView('memory');
    return;
  }
  if (id.startsWith('action:')) { await runPaletteAction(id); return; }
  if (id.startsWith('screen:')) {
    const target = entry.target || id.slice(7);
    if (mode === 'ABLITERATED' && P.isVaultRoute('screen:' + target)) return;
    if (target) showView(target);
  }
}

async function choosePalette(idx) {
  if (!paletteUi.open) return;
  const entry = paletteUi.shown[idx];
  if (!entry) return;
  const P = window.RookPalette;
  if (P.isVaultEntry(entry) && mode === 'ABLITERATED') return;
  paletteUi.recents = P.recordRecent(paletteUi.recents, entry.id, 12);
  savePaletteRecents(paletteUi.recents);
  closePalette();
  try { await routePaletteEntry(entry); } catch (e) { toast('Could not open that.'); }
}

async function newChatForBot(botId) {
  if (mode === 'ABLITERATED') { toast('New chats are off in Abliterated mode.'); return; }
  if (busy) { toast('Wait for the current task to finish first.'); return; }
  const bid = Number(botId) || 1;
  const r = await window.rook.chatNew(bid);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not start a new chat.'); return; }
  const sid = Number(r.session && r.session.id) || 0;
  if (bid === 1) {
    chatOrgUi.activeSessionId = sid;
    renderChat([]);
    try { scrollToBottom(); } catch (e) {}
    closeChatsPanel();
    showView('chat');
    await refreshChatList();
    toast('New chat. Rook keeps its memory.');
  } else {
    await refreshChatList();
    await openBotChat(bid, sid);
  }
}

async function openChatSession(id) {
  if (mode === 'ABLITERATED') return;
  if (busy) { toast('Wait for the current task to finish first.'); return; }
  const r = await window.rook.chatOpen(id);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not open that chat.'); return; }
  chatOrgUi.activeSessionId = Number(r.session.id) || chatOrgUi.activeSessionId;
  closeChatsPanel();
  if (Number(r.session.botId) === 1) {
    showView('chat');
    renderChat(r.chat || []);
    try { scrollToBottom(); } catch (e) {}
  } else {
    await openBotChat(r.session.botId, r.session.id);
  }
  await refreshChatList();
}

// ---- Find in this chat: real matches, highlights, count and wrap up/down. ----
function chatFindBubbles() {
  const root = currentView === 'botChat' ? '#botChatMessages' : '#messages';
  return [...document.querySelectorAll(root + ' .bubble-text')];
}
function findCountEl() { return currentView === 'botChat' ? $('botChatFindCount') : $('chatFindCount'); }
function resetChatFindMarks() {
  for (const b of chatFindBubbles()) {
    if (b.dataset.rawText !== undefined) b.textContent = b.dataset.rawText;
  }
}
function clearChatFindHighlights() {
  resetChatFindMarks();
  chatOrgUi.findMatches = []; chatOrgUi.findIndex = -1;
  const c = findCountEl(); if (c) { c.textContent = '0/0'; c.classList.remove('no-match'); }
}
function updateChatFindCount() {
  const c = findCountEl();
  if (!c) return;
  const q = String(chatOrgUi.findQuery || '').trim();
  const n = chatOrgUi.findMatches.length;
  if (!q) { c.textContent = '0/0'; c.classList.remove('no-match'); return; }
  if (n === 0) { c.textContent = 'No matches'; c.classList.add('no-match'); return; }
  c.textContent = `${chatOrgUi.findIndex + 1}/${n}`;
  c.classList.remove('no-match');
}
function applyChatFindHighlights(scrollActive) {
  const rules = chatRules();
  if (!rules) return;
  const bubbles = chatFindBubbles();
  for (const b of bubbles) if (b.dataset.rawText === undefined) b.dataset.rawText = b.textContent;
  resetChatFindMarks();
  const q = String(chatOrgUi.findQuery || '').trim();
  chatOrgUi.findMatches = q ? rules.findMatches(bubbles.map((b) => ({ content: b.dataset.rawText })), q) : [];
  if (!chatOrgUi.findMatches.length) chatOrgUi.findIndex = -1;
  else if (chatOrgUi.findIndex < 0 || chatOrgUi.findIndex >= chatOrgUi.findMatches.length) chatOrgUi.findIndex = 0;
  if (chatOrgUi.findIndex < 0) chatOrgUi.findIndex = chatOrgUi.findMatches.length ? 0 : -1;
  for (let bi = 0; bi < bubbles.length; bi++) {
    const b = bubbles[bi];
    const raw = b.dataset.rawText || '';
    const list = chatOrgUi.findMatches.map((m, idx) => ({ ...m, idx })).filter((m) => m.messageIndex === bi);
    if (!list.length) continue;
    b.textContent = '';
    let pos = 0;
    for (const m of list) {
      if (m.start > pos) b.appendChild(document.createTextNode(raw.slice(pos, m.start)));
      const mark = document.createElement('mark');
      mark.className = 'find-mark' + (m.idx === chatOrgUi.findIndex ? ' find-active' : '');
      mark.dataset.matchIndex = String(m.idx);
      mark.textContent = raw.slice(m.start, m.start + m.length);
      b.appendChild(mark);
      pos = m.start + m.length;
    }
    if (pos < raw.length) b.appendChild(document.createTextNode(raw.slice(pos)));
  }
  updateChatFindCount();
  if (scrollActive && chatOrgUi.findIndex >= 0) {
    const active = document.querySelector((currentView === 'botChat' ? '#botChatMessages' : '#messages') + ' mark.find-active');
    if (active && typeof active.scrollIntoView === 'function') active.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
}
function ensureBotChatFindBar() {
  let bar = $('botChatFindBar');
  if (bar) return bar;
  const head = $('botChatHead'); if (!head) return null;
  bar = el('div', 'chat-find-bar');
  bar.id = 'botChatFindBar'; bar.setAttribute('role', 'search');
  const input = el('input'); input.id = 'botChatFindInput'; input.type = 'search'; input.placeholder = 'Find in this chat'; input.setAttribute('aria-label', 'Find in this chat'); input.autocomplete = 'off'; input.spellcheck = false;
  const count = el('span', 'chat-find-count', '0/0'); count.id = 'botChatFindCount';
  const prev = el('button', 'mini-btn chat-find-btn', '↑'); prev.id = 'botChatFindPrev'; prev.type = 'button'; prev.title = 'Previous match';
  const next = el('button', 'mini-btn chat-find-btn', '↓'); next.id = 'botChatFindNext'; next.type = 'button'; next.title = 'Next match';
  const close = el('button', 'mini-btn chat-find-btn', 'Close'); close.id = 'botChatFindClose'; close.type = 'button'; close.title = 'Close find';
  bar.appendChild(input); bar.appendChild(count); bar.appendChild(prev); bar.appendChild(next); bar.appendChild(close);
  head.appendChild(bar);
  input.addEventListener('input', () => { chatOrgUi.findQuery = input.value; chatOrgUi.findIndex = 0; applyChatFindHighlights(true); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); stepChatFind(e.shiftKey ? -1 : 1); }
    if (e.key === 'Escape') { e.preventDefault(); closeChatFind(); }
  });
  prev.onclick = () => stepChatFind(-1); next.onclick = () => stepChatFind(1); close.onclick = closeChatFind;
  return bar;
}
function openChatFind() {
  if (currentView !== 'chat' && currentView !== 'botChat') { showView('chat'); }
  chatOrgUi.findOpen = true;
  if (currentView === 'botChat') {
    const bar = ensureBotChatFindBar();
    if (bar) bar.classList.remove('hidden');
    const bi = $('botChatFindInput'); if (bi) { bi.value = chatOrgUi.findQuery || ''; try { bi.focus(); bi.select(); } catch (e) {} }
  } else {
    const bar = $('chatFindBar'); if (bar) bar.classList.remove('hidden');
    const input = $('chatFindInput');
    if (input) { try { input.focus(); input.select(); } catch (e) {} }
  }
  applyChatFindHighlights(false);
}
function closeChatFind() {
  chatOrgUi.findOpen = false;
  const bar = $('chatFindBar'); if (bar) bar.classList.add('hidden');
  const bbar = $('botChatFindBar'); if (bbar) bbar.classList.add('hidden');
  chatOrgUi.findQuery = '';
  const input = $('chatFindInput'); if (input) input.value = '';
  const bi = $('botChatFindInput'); if (bi) bi.value = '';
  clearChatFindHighlights();
}
function stepChatFind(dir) {
  const rules = chatRules();
  if (!rules || !chatOrgUi.findMatches.length) return;
  chatOrgUi.findIndex = rules.stepMatch(chatOrgUi.findMatches, chatOrgUi.findIndex, dir);
  applyChatFindHighlights(true);
}

function renderBotChat(r) {
  const head = $('botChatHead');
  head.innerHTML = '';
  const top = el('div', 'botchat-top');
  const back = el('button', 'mini-btn botchat-back', '← Back to Rook');
  back.onclick = () => showView('chat');
  top.appendChild(back);
  top.appendChild(botAvatarEl(r.bot, 'bot-avatar-sm'));
  const sessions = Array.isArray(r.sessions) ? r.sessions : [];
  const active = sessions.find((s) => Number(s.id) === Number(r.sessionId)) || null;
  const title = el('h2', 'botchat-title', active ? active.title : ((r.bot.name || 'Bot') + ' — own chat'));
  if (active) { title.title = 'Rename this chat'; title.style.cursor = 'pointer'; title.onclick = () => openRenameDialog(active, () => openBotChat(r.bot.id, active.id)); }
  top.appendChild(title);
  const chatsBtn = el('button', 'mini-btn botchat-chats', 'Chats'); chatsBtn.type = 'button'; chatsBtn.id = 'botChatChatsBtn';
  chatsBtn.onclick = () => openChatsPanel();
  top.appendChild(chatsBtn);
  const findBtn = el('button', 'mini-btn botchat-find', 'Find'); findBtn.type = 'button'; findBtn.id = 'botChatFindBtn';
  findBtn.onclick = () => { chatOrgUi.findQuery = ''; openChatFind(); };
  top.appendChild(findBtn);
  const newBtn = el('button', 'mini-btn botchat-new', 'New chat'); newBtn.type = 'button'; newBtn.id = 'botChatNew';
  newBtn.onclick = () => newChatForBot(r.bot.id);
  top.appendChild(newBtn);
  const bst = r.bot.paused ? 'Paused' : 'Idle · own chat';
  top.appendChild(el('span', 'bot-contact-meta', bst));
  const usedLine = el('span', 'bot-contact-meta', r.lastModelHeader || 'Last step: no model used yet');
  usedLine.id = 'botChatModelUsed';
  top.appendChild(usedLine);
  head.appendChild(top);
  if (sessions.length) {
    const chips = el('div', 'p74-org-row botchat-sessions');
    for (const s of sessions.filter((x) => !x.hidden).slice(0, 8)) {
      const chip = el('button', 'p74-org-chip' + (Number(s.id) === Number(r.sessionId) ? ' active' : ''), s.title || 'New chat');
      chip.type = 'button'; chip.title = s.title || 'New chat'; chip.onclick = () => openBotChat(r.bot.id, s.id);
      chips.appendChild(chip);
    }
    head.appendChild(chips);
  }
  if (r.bot.job && r.bot.job.trim()) head.appendChild(el('div', 'muted', BotPresence.purpose(r.bot.job)));
  head.appendChild(el('div', 'page-lead', 'This bot has its own memory and chat. Only the handed-out task, the text and the result cross between bots, never the whole chat.'));
  if (r.bot.paused) {
    const card = el('div', 'card p48-paused-card'); card.id = 'botChatPaused';
    card.appendChild(el('div', null, 'This bot is paused.'));
    const resume = el('button', 'primary-btn', 'Resume'); resume.type = 'button'; resume.id = 'botChatResume';
    resume.onclick = async () => {
      const out = await window.rook.botSetPaused(r.bot.id, false);
      if (!out || !out.ok) { toast((out && out.error) || 'Could not resume that bot.'); return; }
      toast(out.message || `Resumed ${r.bot.name}. Its automations can start again.`);
      openBotChat(r.bot.id);
    };
    card.appendChild(resume); head.appendChild(card);
  }
  const box = $('botChatMessages');
  box.innerHTML = '';
  if (!r.messages || r.messages.length === 0) {
    box.appendChild(el('div', 'empty', 'No messages in this bot\'s chat yet. Open chat with this bot from the Bots list.'));
  } else {
    lastDayKey = '';
    for (const m of r.messages) {
      const sep = m.createdAt ? daySepNode(m.createdAt) : null;
      if (sep) box.appendChild(sep);
      if (m.role === 'draft' && m.card) { addDraftCard(m.card, box); continue; }
      const row = el('div', 'bubble-row ' + (m.role === 'user' ? 'user' : 'agent'));
      const b = el('div', 'bubble ' + (m.role === 'user' ? 'user-bubble' : 'agent-bubble'));
      b.dataset.time = quietTime(m.createdAt);
      b.appendChild(el('p', 'bubble-text', m.content));
      if (m.role === 'user') { row.appendChild(b); row.appendChild(msgAvatar('', true)); }
      else { row.appendChild(msgAvatar(String(r.bot.name || 'RO').slice(0, 2).toUpperCase(), false)); row.appendChild(b); }
      box.appendChild(row);
    }
  }
  for (const h of (r.handoffs || [])) {
    if (Number(h.callerBotId) === Number(r.bot.id)) {
      const line = el('button', 'handoff-line', handoffLineText(h));
      line.type = 'button';
      line.onclick = () => openBotChat(h.targetBotId);
      box.appendChild(line);
    }
  }
}

async function openBotChat(botId, sessionId) {
  if (mode === 'ABLITERATED') return;
  if (busy) {
    pendingBotChat = botId;
    toast('Wait for the current task to finish first.');
    return;
  }
  const r = await window.rook.botChat(botId, sessionId);
  if (!r.ok) { toast(r.error || 'Could not open that bot chat.'); return; }
  botChat = r;
  currentView = 'botChat';
  for (const v of ['chat', 'memory', 'settings', 'botChat', 'botSettings', 'hub', 'timers', 'library', 'workshop', 'dashboard', 'lrwWeek', 'lrwReport', 'workflows', 'triggers', 'vault', 'models', 'rules', 'groups', 'groupChat', 'approvals', 'bookings', 'payments']) {
    $(v + 'View').classList.toggle('hidden', v !== 'botChat');
  }
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
  $('memoryBtn').classList.remove('active');
  $('settingsBtn').classList.remove('active');
  renderBotChat(r);
  const sc = $('botChatView').querySelector('.chat-scroll');
  if (sc) sc.scrollTop = sc.scrollHeight;
}

// ---- Piece 81: draft cards in the chat. Send, Edit, Discard only on a real tap. ----
function draftKindText(kind) {
  if (kind === 'email') return 'Email';
  if (kind === 'slack') return 'Slack message';
  if (kind === 'calendar') return 'Calendar event';
  if (kind === 'secret') return 'Secret';
  return 'Draft';
}
function draftTargetLabel(kind) {
  if (kind === 'email') return 'To';
  if (kind === 'slack') return 'Channel';
  if (kind === 'calendar') return 'When';
  return 'Where';
}
function draftSubjectLabel(kind) {
  if (kind === 'calendar') return 'Title';
  if (kind === 'secret') return 'Name';
  return 'Subject';
}
function draftCardNode(card) {
  const c = card || {};
  const status = String(c.status || 'draft');
  if (status === 'sent' || status === 'saved') {
    const line = el('div', 'draft-receipt-line', c.receipt || (status === 'saved' ? 'Saved.' : 'Sent.'));
    line.dataset.draftId = String(c.id || '');
    line.dataset.draftStatus = status;
    return line;
  }
  const node = el('div', 'draft-card status-' + status + (status === 'discarded' ? ' is-discarded' : ''));
  node.dataset.draftId = String(c.id || '');
  node.dataset.draftStatus = status;
  node.dataset.draftKind = String(c.kind || '');
  const head = el('div', 'draft-head');
  head.appendChild(el('span', 'draft-kind', draftKindText(c.kind)));
  if (status === 'discarded') head.appendChild(el('span', 'draft-state', 'Discarded'));
  node.appendChild(head);

  const target = el('div', 'draft-row');
  target.appendChild(el('span', 'draft-field', draftTargetLabel(c.kind)));
  target.appendChild(el('span', 'draft-target', String(c.target || '')));
  node.appendChild(target);
  if (c.subject && String(c.subject).trim()) {
    const subj = el('div', 'draft-row');
    subj.appendChild(el('span', 'draft-field', draftSubjectLabel(c.kind)));
    subj.appendChild(el('span', 'draft-subject', String(c.subject)));
    node.appendChild(subj);
  }
  if (c.body && String(c.body).trim()) {
    node.appendChild(el('div', 'draft-body', String(c.body)));
  }
  if (status === 'discarded') {
    node.appendChild(el('div', 'draft-receipt', c.receipt || 'Discarded. Nothing was sent.'));
    return node;
  }
  if (status === 'error' && c.receipt) {
    node.appendChild(el('div', 'draft-error', String(c.receipt)));
  }
  let cur = c;
  const swap = (next) => {
    cur = next || cur;
    const fresh = draftCardNode(cur);
    if (node.parentNode) node.parentNode.replaceChild(fresh, node);
    const sc = document.querySelector('.view:not(.hidden) .chat-scroll');
    if (sc) sc.scrollTop = sc.scrollHeight;
  };
  if (c.kind === 'secret') {
    const row = el('div', 'draft-secret-row');
    const input = document.createElement('input');
    input.type = 'password';
    input.className = 'draft-secret-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = status === 'error' ? 'Enter the secret again' : 'Enter the secret';
    input.setAttribute('aria-label', 'Secret value');
    const save = el('button', 'draft-btn primary draft-secret-save', status === 'error' ? 'Retry' : 'Save secret');
    save.type = 'button';
    let busySecret = false;
    save.onclick = async () => {
      if (busySecret) return;
      const value = String(input.value || '');
      input.value = '';
      if (!value) { toast('Enter the secret first.'); return; }
      busySecret = true; save.disabled = true;
      let r;
      try { r = await window.rook.draftSaveSecret(cur.id, value); } catch (e) { r = { ok: false, error: 'Could not save the secret.' }; }
      busySecret = false;
      if (r && r.card) swap(r.card);
      else { save.disabled = false; toast((r && r.error) || 'Could not save the secret.'); }
    };
    row.appendChild(input);
    row.appendChild(save);
    node.appendChild(row);
    const acts = el('div', 'draft-actions');
    const discard = el('button', 'draft-btn', 'Discard');
    discard.type = 'button';
    discard.onclick = async () => {
      discard.disabled = true;
      const r = await window.rook.draftDiscard(cur.id);
      if (r && r.card) swap(r.card); else { discard.disabled = false; toast((r && r.error) || 'Could not discard that card.'); }
    };
    acts.appendChild(discard);
    node.appendChild(acts);
    return node;
  }
  const actions = el('div', 'draft-actions');
  const send = el('button', 'draft-btn primary draft-send', status === 'error' ? 'Retry' : 'Send');
  send.type = 'button';
  const edit = el('button', 'draft-btn draft-edit', 'Edit');
  edit.type = 'button';
  const discard = el('button', 'draft-btn draft-discard', 'Discard');
  discard.type = 'button';
  let busy = false;
  const doSend = async () => {
    if (busy) return;
    busy = true; send.disabled = true; edit.disabled = true; discard.disabled = true;
    let r;
    try { r = await window.rook.draftSend(cur.id); } catch (e) { r = { ok: false, error: 'That could not be sent.' }; }
    busy = false;
    if (r && r.card) swap(r.card);
    else { send.disabled = false; edit.disabled = false; discard.disabled = false; toast((r && r.error) || 'That could not be sent.'); }
  };
  send.onclick = doSend;
  discard.onclick = async () => {
    if (busy) return;
    busy = true; send.disabled = true; edit.disabled = true; discard.disabled = true;
    let r;
    try { r = await window.rook.draftDiscard(cur.id); } catch (e) { r = { ok: false, error: 'Could not discard that card.' }; }
    busy = false;
    if (r && r.card) swap(r.card);
    else { send.disabled = false; edit.disabled = false; discard.disabled = false; toast((r && r.error) || 'Could not discard that card.'); }
  };
  edit.onclick = () => {
    if (busy) return;
    const bodyNode = node.querySelector('.draft-body');
    const ta = document.createElement('textarea');
    ta.className = 'draft-edit-box';
    ta.setAttribute('aria-label', 'Edit message body');
    ta.value = String(cur.body || '');
    if (bodyNode) bodyNode.replaceWith(ta); else node.insertBefore(ta, actions);
    actions.innerHTML = '';
    const save = el('button', 'draft-btn primary draft-save', 'Save');
    save.type = 'button';
    const cancel = el('button', 'draft-btn draft-cancel', 'Cancel');
    cancel.type = 'button';
    save.onclick = async () => {
      save.disabled = true; cancel.disabled = true;
      let r;
      try { r = await window.rook.draftEdit(cur.id, ta.value); } catch (e) { r = { ok: false, error: 'Could not save that edit.' }; }
      if (r && r.ok && r.card) swap(r.card);
      else { save.disabled = false; cancel.disabled = false; toast((r && r.error) || 'Could not save that edit.'); }
    };
    cancel.onclick = () => swap(cur);
    actions.appendChild(save);
    actions.appendChild(cancel);
  };
  actions.appendChild(edit);
  actions.appendChild(send);
  actions.appendChild(discard);
  node.appendChild(actions);
  return node;
}
function addDraftCard(card, target) {
  const box = typeof target === 'string' ? $(target) : target;
  if (!box || !card) return null;
  const old = box.querySelector('[data-draft-id="' + String(card.id).replace(/"/g, '\\"') + '"]');
  const node = draftCardNode(card);
  if (old) old.replaceWith(node); else box.appendChild(node);
  return node;
}
function replaceDraftCardInDom(card) {
  if (!card) return false;
  const nodes = [...document.querySelectorAll('[data-draft-id]')].filter((n) => String(n.dataset.draftId) === String(card.id));
  if (!nodes.length) return false;
  for (const old of nodes) old.replaceWith(draftCardNode(card));
  return true;
}

function renderChat(items) {
  if (typeof updateChatHeader === 'function') updateChatHeader();
  $('messages').innerHTML = '';
  live = null;
  handoffNodes = new Map();
  lastDayKey = '';
  if (!items || items.length === 0) {
    renderWelcome();
  } else {
    items.forEach((m, i) => {
      if (m.at) { const sep = daySepNode(m.at); if (sep) $('messages').appendChild(sep); }
      if (m.role === 'draft' && m.card) { addDraftCard(m.card, 'messages'); return; }
      if (m.role === 'user') addUserBubble(m.content, null, true, m.at);
      else {
        let job = '';
        for (let j = i - 1; j >= 0; j--) {
          if (items[j].role === 'user') { job = items[j].content || ''; break; }
          if (items[j].role === 'assistant') break;
        }
        const built = addAgentBubble(m.content, false, i === items.length - 1, { job, steps: [], at: m.at });
        built.info.finished = true;
      }
    });
  }
  if (mode === 'NORMAL') {
    for (const h of currentHandoffs) {
      if (Number(h.callerBotId) === 1) addHandoffLine(h);
    }
    addRunCardsToChat(runRows, handoffRows);
  }
  if (chatOrgUi.findOpen) applyChatFindHighlights(false);
  scrollToBottom();
}

function handoffStamp(at) {
  const d = new Date(Number(at) || 0);
  let h = d.getHours();
  if (h === 0) h = 12; else if (h > 12) h -= 12;
  return h + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (d.getHours() >= 12 ? 'PM' : 'AM');
}

function handoffStateLabel(h) {
  const t = String(h.targetMachineName || 'the other machine');
  if (h.state === 'queued') return 'Waiting for ' + t;
  if (h.state === 'taken') return 'Taken by ' + t;
  if (h.state === 'running') return 'Running on ' + t;
  if (h.state === 'done') return 'Done';
  if (h.state === 'failed') return h.missingKey ? 'Needs a key on ' + t : 'Failed on ' + t;
  if (h.state === 'expired') return 'Expired';
  return 'Cancelled.';
}

function addHandoffCard(h) {
  const card = el('div', 'job-card handoff-card');
  card.dataset.handoffId = String(h.id || '');
  card.dataset.state = String(h.state || '');
  card.appendChild(el('div', 'job-prompt', window.rook.runOneLine ? window.rook.runOneLine(h.prompt, 100) : String(h.prompt || '')));
  card.appendChild(el('div', 'handoff-state', handoffStateLabel(h)));
  let progressLine = '';
  if (h.state === 'queued') progressLine = 'queued at ' + handoffStamp(h.queuedAt);
  else if (h.state === 'taken' || h.state === 'running') progressLine = h.progress || ('Running on ' + (h.targetMachineName || 'the other machine') + '.');
  if (progressLine) card.appendChild(el('div', 'handoff-progress', progressLine));
  const machine = el('div', 'job-machine handoff-machine', 'On ' + String(h.targetMachineName || 'the other machine'));
  card.appendChild(machine);
  if (h.takenBy) card.appendChild(el('div', 'job-reason handoff-taken', 'Taken from ' + String(h.askerMachineName || 'the other machine') + '.'));
  if (h.state === 'done' || h.state === 'failed' || h.state === 'expired' || h.state === 'cancelled') {
    card.appendChild(el('div', 'handoff-result', String(h.result || '')));
  }
  if (Array.isArray(h.files) && h.files.length) {
    const box = el('div', 'handoff-files');
    for (const f of h.files) {
      box.appendChild(el('div', 'handoff-file', 'File on ' + String(f.machineName || h.targetMachineName || 'the machine') + ': ' + String(f.path || f.name || '')));
    }
    card.appendChild(box);
  }
  const acts = el('div', 'run-retry-actions handoff-actions');
  if (h.state === 'queued' || h.state === 'taken' || h.state === 'running') {
    const cancel = el('button', 'mini-btn handoff-cancel', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = async () => {
      try { await window.rook.handoffCancel(h.id); } catch (e) { /* next refresh shows the truth */ }
      await refreshRunCards();
    };
    acts.appendChild(cancel);
  }
  if (h.state === 'expired' || (h.state === 'failed' && h.missingKey)) {
    const here = el('button', 'primary-btn run-retry-btn handoff-retry-here', 'Retry here');
    here.type = 'button';
    here.onclick = async () => {
      const res = await window.rook.handoffRetry(h.id, 'here');
      if (!res || !res.ok) toast((res && res.error) || 'Could not retry that job.');
      await refreshRunCards();
    };
    acts.appendChild(here);
    if (h.state === 'expired') {
      const there = el('button', 'mini-btn run-retry-btn handoff-retry-there', 'Retry there');
      there.type = 'button';
      there.disabled = true;
      there.onclick = async () => {
        const res = await window.rook.handoffRetry(h.id, 'there');
        if (!res || !res.ok) toast((res && res.error) || 'Could not retry that job.');
        await refreshRunCards();
      };
      acts.appendChild(there);
      const note = el('div', 'run-retry-note handoff-retry-note', '');
      acts.appendChild(note);
      (async () => {
        let st = null;
        try { st = await window.rook.machines(); } catch (e) { st = null; }
        const m = st && Array.isArray(st.rows) ? st.rows.find((x) => x.id === h.targetMachineId) : null;
        if (m && m.offered) { there.disabled = false; note.textContent = m.name + ' is reachable now.'; }
        else { there.disabled = true; note.textContent = (h.targetMachineName || (m && m.name) || 'That machine') + ' is not reachable now.'; }
      })();
    }
  }
  if (acts.childNodes.length) card.appendChild(acts);
  $('messages').appendChild(card);
  return card;
}

function addRunCardsToChat(rows, handoffs) {
  const list = Array.isArray(rows) ? rows.filter((r) => r && r.kind !== 'video') : [];
  const hs = Array.isArray(handoffs) ? handoffs : handoffRows;
  for (const r of list) {
    if (r.handoffId) continue;
    if (r.status === 'interrupted' && !r.retried) {
      if (r.machineLost) addLostMachineCard(r); else addInterruptedRunCard(r);
    }
  }
  // Small job cards with the machine that did the work, newest last.
  const jobRows = list
    .filter((r) => !r.handoffId && !(r.status === 'interrupted' && !r.retried) && r.machineName)
    .sort((a, b) => (Number(a.startedAt) || 0) - (Number(b.startedAt) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0))
    .slice(-4);
  for (const r of jobRows) {
    const card = el('div', 'job-card');
    card.dataset.runId = String(r.id);
    card.dataset.prompt = String(r.prompt || '');
    card.dataset.machine = String(r.machineName || '');
    card.appendChild(el('div', 'job-prompt', window.rook.runOneLine ? window.rook.runOneLine(r.prompt, 90) : String(r.prompt || '')));
    card.appendChild(el('div', 'job-status', window.rook.runRowLine ? window.rook.runRowLine(r) : String(r.status || '')));
    card.appendChild(el('div', 'job-machine', 'On ' + String(r.machineName || 'This laptop')));
    if (r.machineReason) card.appendChild(el('div', 'job-reason', String(r.machineReason)));
    $('messages').appendChild(card);
  }
  // Piece 83: each real handoff gets its own live card with the machine and local file paths.
  const hList = hs.slice().sort((a, b) => (Number(a.queuedAt) || 0) - (Number(b.queuedAt) || 0)).slice(-6);
  for (const h of hList) addHandoffCard(h);
}

async function refreshRunCards() {
  try {
    const [rows, hs] = await Promise.all([window.rook.runs(), window.rook.handoffs()]);
    runRows = Array.isArray(rows) ? rows : [];
    handoffRows = Array.isArray(hs) ? hs : [];
  } catch (e) { /* keep rows */ }
  if (mode === 'NORMAL' && currentView === 'chat') {
    $('messages').querySelectorAll('.job-card, .run-card-row').forEach((n) => n.remove());
    addRunCardsToChat(runRows, handoffRows);
    scrollToBottom();
  }
  if (currentView === 'machines') renderMachines();
}

async function doMachineRetry(r, where, row) {
  if (busy) { toast('Wait for the current task to finish first.'); return; }
  oldRunStatus();
  if (row) row.remove();
  if (where === 'here') setBusy(true);
  const st = el('div', 'run-status running', (window.rook.runText || {}).RUNNING_LINE || 'running in the background');
  st.id = 'runStatusLine';
  if (where === 'here') { $('messages').appendChild(st); scrollToBottom(); }
  let res;
  try { res = await window.rook.runRetry(r.id, where); } catch (e) { res = { ok: false, error: 'Could not retry that job.' }; }
  if (!res || !res.ok) {
    if (where === 'here') { setBusy(false); oldRunStatus(); }
    toast((res && res.error) || 'Could not retry that job.');
    return;
  }
  await refreshRunCards();
}

function addLostMachineCard(r) {
  const row = el('div', 'bubble-row agent run-card-row');
  const b = el('div', 'bubble agent-bubble run-card lost-machine');
  b.dataset.runId = String(r.id);
  b.appendChild(el('p', 'bubble-text', r.result || (String(r.machineName || 'The machine') + ' went away during this job. Nothing is running on either machine now.')));
  b.appendChild(el('div', 'run-machine', 'On ' + String(r.machineName || 'that machine')));
  const acts = el('div', 'run-retry-actions');
  const here = el('button', 'primary-btn run-retry-btn run-retry-here', 'Retry here');
  here.type = 'button';
  here.dataset.runId = String(r.id);
  here.onclick = () => doMachineRetry(r, 'here', row);
  const there = el('button', 'mini-btn run-retry-btn run-retry-there', 'Retry there');
  there.type = 'button';
  there.dataset.runId = String(r.id);
  there.disabled = true;
  there.onclick = () => doMachineRetry(r, 'there', row);
  acts.appendChild(here); acts.appendChild(there);
  b.appendChild(acts);
  const note = el('div', 'run-retry-note', '');
  b.appendChild(note);
  // Offer Retry there only while that machine has a real fresh heartbeat.
  (async () => {
    let st = null;
    try { st = await window.rook.machines(); } catch (e) { st = null; }
    const m = st && Array.isArray(st.rows) ? st.rows.find((x) => x.id === r.machineId) : null;
    if (m && m.offered) {
      there.disabled = false;
      note.textContent = m.name + ' is reachable now.';
    } else {
      there.disabled = true;
      note.textContent = (r.machineName || (m && m.name) || 'That machine') + ' is not reachable now.';
    }
  })();
  row.appendChild(b);
  $('messages').appendChild(row);
  return row;
}

function addInterruptedRunCard(r) {
  const text = window.rook.runText || {};
  const row = el('div', 'bubble-row agent run-card-row');
  const b = el('div', 'bubble agent-bubble run-card interrupted');
  b.appendChild(el('p', 'bubble-text', r.result || text.DESKTOP_STOPPED || 'that run stopped when Rook closed, tap to run it again'));
  const btn = el('button', 'primary-btn run-retry-btn', text.RETRY_LABEL || 'Run it again');
  btn.type = 'button';
  btn.dataset.runId = String(r.id);
  btn.onclick = async () => {
    if (busy) { toast('Wait for the current task to finish first.'); return; }
    oldRunStatus();
    row.remove();
    setBusy(true);
    const st = el('div', 'run-status running', (window.rook.runText || {}).RUNNING_LINE || 'running in the background');
    st.id = 'runStatusLine';
    $('messages').appendChild(st);
    scrollToBottom();
    const res = await window.rook.runRetry(r.id);
    if (!res || !res.ok) { setBusy(false); toast((res && res.error) || 'Could not run it again.'); }
  };
  b.appendChild(btn);
  row.appendChild(b);
  $('messages').appendChild(row);
  return row;
}

function oldRunStatus() {
  const s = document.getElementById('runStatusLine');
  if (s) s.remove();
}

function updateRunStatus(status, label) {
  const s = document.getElementById('runStatusLine');
  if (!s) return;
  s.className = 'run-status ' + String(status || '');
  s.textContent = label || String(status || '');
}

function setBusy(v) {
  busy = v;
  $('sendBtn').disabled = v;
  $('input').disabled = false;
  if ($('chatView')) $('chatView').classList.toggle('is-busy', !!v);
  const st = $('chatHeaderStatus');
  if (st && currentView === 'chat') st.textContent = v ? 'Working on it...' : 'Online · ready to help';
}

function autoGrow() {
  const t = $('input');
  t.style.height = 'auto';
  t.style.height = Math.min(150, Math.max(22, t.scrollHeight)) + 'px';
}

async function send(text, attachments, retry) {
  if (busy) { toast('Wait for the current task to finish first.'); return; }
  const t = String(text || '').trim();
  const atts = attachments || [];
  if (!t && atts.length === 0) return;
  lastTurn = { text: t, attachments: atts };
  setBusy(true);
  live = null;
  if (mode === 'NORMAL') {
    oldRunStatus();
    const st = el('div', 'run-status running', (window.rook.runText || {}).RUNNING_LINE || 'running in the background');
    st.id = 'runStatusLine';
    $('messages').appendChild(st);
    scrollToBottom();
  }
  const r = await window.rook.send(t, atts, !!retry);
  if (!r.ok) { updateRunStatus('failed', 'failed'); setBusy(false); toast(r.error || 'Could not send.'); }
}

async function retryLast(agentText) {
  if (busy) { toast('Wait for the current task to finish first.'); return; }
  const rows = [...$('messages').querySelectorAll('.bubble-row.agent')];
  // Find the last user bubble text before this agent answer.
  const userRows = [...$('messages').querySelectorAll('.bubble-row.user .bubble-text')];
  const lastUser = userRows.length ? userRows[userRows.length - 1].textContent : '';
  if (!lastUser) { toast('Nothing to retry.'); return; }
  if (rows.length) rows[rows.length - 1].remove();
  // Remove trailing step/file cards that belonged to the removed answer.
  const kids = [...$('messages').children];
  for (let i = kids.length - 1; i >= 0; i--) {
    const k = kids[i];
    if (k.classList.contains('step-row') || k.classList.contains('file-card') || k.classList.contains('skill-offer')) k.remove();
    else break;
  }
  markLastAgentRetry();
  await send(lastUser, [], true);
}


// Piece 66: browser card. The <webview> is created on first use and the guest id goes to main.
let browserCardState = { visible: false, url: '', title: '', status: '', action: '', signIn: '', interactive: false, busy: false };
function browserHost(url) {
  try { return new URL(String(url || '')).host.replace(/^www\./i, ''); } catch (e) { return ''; }
}
function ensureBrowserView() {
  let v = $('browserView');
  if (v) return v;
  v = document.createElement('webview');
  v.id = 'browserView';
  v.className = 'browser-view';
  v.setAttribute('partition', 'persist:rook-browser');
  v.addEventListener('dom-ready', () => {
    try { window.rook.browserGuest(v.getWebContentsId()); } catch (e) { /* main asks again on next turn */ }
  });
  v.addEventListener('did-start-loading', () => {
    const card = $('browserCard');
    if (card) card.classList.add('loading');
  });
  v.addEventListener('did-stop-loading', () => {
    const card = $('browserCard');
    if (card) card.classList.remove('loading');
  });
  $('browserFrame').appendChild(v);
  v.src = 'about:blank';
  return v;
}
function renderBrowserCard() {
  const card = $('browserCard');
  if (!card) return;
  const s = browserCardState;
  card.classList.toggle('hidden', !s.visible);
  if (!s.visible) return;
  ensureBrowserView();
  const host = browserHost(s.url);
  $('browserTitle').textContent = s.title || host || 'web page';
  $('browserUrl').textContent = host || s.url || '';
  $('browserUrl').title = s.url || '';
  const status = s.signIn ? 'waiting for you' : (s.action || s.status || 'page open');
  $('browserStatus').textContent = status;
  const line = $('browserSignIn');
  line.classList.toggle('hidden', !s.signIn);
  line.textContent = s.signIn || '';
  const done = $('browserDone');
  done.classList.toggle('hidden', !(s.signIn || s.interactive));
  done.textContent = s.signIn ? "I'm done" : 'Go on';
  const take = $('browserTakeover');
  take.classList.toggle('hidden', !!(s.signIn || s.interactive) || s.busy);
  card.classList.toggle('interactive', !!(s.signIn || s.interactive));
  $('browserLoading').classList.toggle('hidden', !(s.busy || /opening/i.test(s.status || '')));
  const offer = $('browserVaultOffer');
  if (offer) {
    offer.innerHTML = '';
    const show = !!browserVaultOffer;
    offer.classList.toggle('hidden', !show);
    if (show) {
      offer.appendChild(el('span', null, 'Save this login in the Vault? Rook can keep it encrypted and fill it for you next time. He never shows the secret back.'));
      const save = el('button', 'mini-btn', 'Save login');
      save.type = 'button'; save.id = 'vaultOfferSaveBtn';
      save.onclick = () => {
        const o = browserVaultOffer;
        browserVaultOffer = null;
        vaultUi.formOpen = true; vaultUi.editId = null; vaultUi.botId = 1;
        vaultUi.form = { kind: 'login', name: '', site: (o && o.site) || '', url: (o && o.url) || '', username: '', password: '', note: '' };
        showView('vault'); renderVault(); renderBrowserCard();
      };
      const no = el('button', 'mini-btn', 'Not now');
      no.type = 'button'; no.id = 'vaultOfferDismissBtn';
      no.onclick = () => { browserVaultOffer = null; renderBrowserCard(); };
      offer.appendChild(save); offer.appendChild(no);
    }
  }
}
function initBrowserCard() {
  const done = $('browserDone');
  if (done) done.onclick = () => { window.rook.browserSignInDone(); };
  const take = $('browserTakeover');
  if (take) take.onclick = () => { window.rook.browserTakeover(true); browserCardState.interactive = true; renderBrowserCard(); };
}

function handleEvent(ev) {
  if (ev.type === 'user') {
    hideBubbleMenu(); hideSkillSheet();
    addUserBubble(ev.text, ev.attachments);
    const st = document.getElementById('runStatusLine');
    if (st) $('messages').appendChild(st);
  } else if (ev.type === 'delta') {
    if (!live) {
      live = addAgentBubble('', false, false);
    }
    if (live.t.classList.contains('md-body')) { live.t.classList.remove('md-body'); live.t.textContent = ''; }
    live.t.textContent += ev.text;
    scrollToBottom();
  } else if (ev.type === 'step') {
    if (ev.state === 'running') {
      // A streamed tool call is raw JSON. Drop that bubble; the bot's progress note replaces it.
      if (live && !live.step) { live.row.remove(); live = null; }
      live = null;
      const s = addStep(ev.label, 'running', { note: ev.note || '', raw: ev.raw || '' });
      live = { row: s.row, t: { textContent: '' }, step: s };
    } else if (ev.state === 'done' || ev.state === 'failed') {
      const all = [...$('messages').querySelectorAll('.step-row.running')];
      for (const r of all) {
        if (r.dataset.label !== String(ev.label || '')) continue;
        r.classList.remove('running');
        r.classList.add(ev.state);
        const working = r.querySelector('.note-working');
        if (working) working.remove();
        const noteEl = r.querySelector('.note-text');
        const note = ev.note || (ev.state === 'failed' ? "that didn't work, so i'm trying another way" : '');
        if (noteEl && note) { noteEl.textContent = note; r.classList.remove('hidden'); }
        if (ev.raw) {
          r._raw = String(ev.raw);
          const rawBtn = r.querySelector('.note-raw-btn');
          if (rawBtn) rawBtn.classList.remove('hidden');
        }
        break;
      }
      if (live && live.step) live = null;
    }
  } else if (ev.type === 'browserShow') {
    browserCardState = Object.assign({}, browserCardState, ev.state || {}, { visible: true });
    renderBrowserCard();
  } else if (ev.type === 'browserState') {
    browserCardState = Object.assign({}, browserCardState, ev.state || {});
    renderBrowserCard();
  } else if (ev.type === 'browserHide') {
    browserCardState = { visible: false, url: '', title: '', status: '', action: '', signIn: '', interactive: false, busy: false };
    const card = $('browserCard');
    if (card) card.classList.add('hidden');
    const v = $('browserView');
    if (v && v.parentNode) v.parentNode.removeChild(v);
  } else if (ev.type === 'videoCard' || ev.type === 'videoUpdate') {
    addOrUpdateVideoCard(ev.card, ev.type === 'videoCard');
  } else if (ev.type === 'file') {
    if (live && !live.step) { live.row.remove(); live = null; }
    addFileCard(ev.name, ev.path, ev.bytes);
  } else if (ev.type === 'draftCard') {
    if (mode === 'NORMAL' && ev.card) {
      if (currentView === 'chat' && (ev.botId == null || Number(ev.botId) === 1)) {
        addDraftCard(ev.card, 'messages');
        scrollToBottom();
      } else if (currentView === 'botChat' && botChat && Number(ev.botId) === Number(botChat.bot.id)) {
        addDraftCard(ev.card, 'botChatMessages');
        const sc = $('botChatView').querySelector('.chat-scroll');
        if (sc) sc.scrollTop = sc.scrollHeight;
      }
    }
  } else if (ev.type === 'draftCardUpdate') {
    replaceDraftCardInDom(ev.card);
  } else if (ev.type === 'chatNotice') {
    if (ev.text) { addAgentBubble(ev.text, false, false); scrollToBottom(); }
  } else if (ev.type === 'final') {
    if (live && live.step) live = null;
    if (!live) live = addAgentBubble('', false, false);
    renderAgentText(live.t, ev.text);
    live.row.querySelector('.bubble').classList.remove('error');
    if (live.info) {
      live.info.reply = ev.text;
      live.info.job = (ev.meta && ev.meta.job) || live.info.job || '';
      live.info.steps = (ev.meta && ev.meta.steps) || live.info.steps || [];
      live.info.finished = true;
      if (ev.offer === true && mode === 'NORMAL') addSkillOffer(live.info);
    }
    const finalBubble = live.row.querySelector('.bubble');
    const oldActions = finalBubble.querySelector('.bubble-actions');
    if (oldActions) oldActions.remove();
    addActions(finalBubble, ev.text, true);
    markLastAgentRetry();
    if (ev.visionOffer && mode === 'NORMAL') addVisionOffer(live.info, ev.visionOffer);
    live = null;
    const doneStatus = window.rook.runStatusFor(ev.text);
    updateRunStatus(doneStatus, window.rook.runStatusLabel(doneStatus));
    scrollToBottom();
  } else if (ev.type === 'error') {
    if (live && !live.step) { live.row.remove(); live = null; }
    live = null;
    if (ev.text === 'Stopped.') oldRunStatus(); else updateRunStatus('failed', 'failed');
    addAgentBubble(ev.text, true, false);
  } else if (ev.type === 'handoff') {
    if (mode === 'NORMAL' && ev.handoff) {
      const h = ev.handoff;
      const idx = currentHandoffs.findIndex((x) => String(x.pieceId) === String(h.pieceId));
      if (idx >= 0) currentHandoffs[idx] = h; else currentHandoffs.push(h);
      if (Number(h.callerBotId) === 1 && (currentView === 'chat' || handoffNodes.has(String(h.pieceId)))) addHandoffLine(h);
      if (currentView === 'memory') renderMemory();
      if (currentView === 'botChat' && botChat && (Number(botChat.bot.id) === Number(h.targetBotId) || Number(botChat.bot.id) === Number(h.callerBotId))) {
        window.rook.botChat(botChat.bot.id, botChat.sessionId).then((r) => { if (r.ok && currentView === 'botChat') { botChat = r; renderBotChat(r); } });
      }
    }
  } else if (ev.type === 'lrwNotice') {
    const line = el('div', 'lrw-notice', ev.text || 'Local Reach Workshop run started.');
    $('messages').appendChild(line);
    scrollToBottom();
  } else if (ev.type === 'lrwUpdated') {
    if (currentView === 'workshop') renderWorkshop();
    if (currentView === 'dashboard') renderDashboard();
    if (currentView === 'lrwWeek') renderLrwWeek();
    if (currentView === 'lrwReport') renderLrwReport();
    if (currentView === 'workflows') refreshWorkflowLive();
  } else if (ev.type === 'alarmRing') {
    alarmUiState = ev.alarms || { ...(alarmUiState || {}), ringing: ev.ringing || [ev.ring] };
    updateAlarmOverlay();
    renderChatTimerBanner();
    if (currentView === 'timers') renderTimers();
  } else if (ev.type === 'alarmsUpdated') {
    if (ev.alarms) alarmUiState = ev.alarms;
    updateAlarmOverlay();
    renderChatTimerBanner(ev.alarms);
    if (currentView === 'timers' && !busy) renderTimers();
  } else if (ev.type === 'alarmWakeDone') {
    const note = el('div', 'lrw-notice', ev.line || 'the wake-up finished.');
    $('messages').appendChild(note);
    scrollToBottom();
  } else if (ev.type === 'triggerFired') {
    const note = el('div', 'lrw-notice', ev.text || "a trigger fired, i'm looking at it now");
    $('messages').appendChild(note);
    scrollToBottom();
    if (currentView === 'triggers') renderTriggers();
  } else if (ev.type === 'triggersUpdated') {
    if (currentView === 'triggers') renderTriggers();
  } else if (ev.type === 'done') {
    if (live && live.step) live = null;
    if (live && !live.t.textContent.trim()) { live.row.remove(); live = null; }
    setBusy(false);
    autoGrow();
    markLastAgentRetry();
    if (mode === 'NORMAL') refreshChatList();
    if (mode === 'NORMAL') refreshRunCards();
    if (currentView === 'hub' && hubArea === 'bots') renderHub('bots');
    if (pendingBotChat != null) { const id = pendingBotChat; pendingBotChat = null; openBotChat(id); }
  } else if (ev.type === 'runsUpdated') {
    if (Array.isArray(ev.runs)) runRows = ev.runs;
    if (currentView === 'machines') renderMachines(ev.machines || undefined);
    else refreshRunCards();
  } else if (ev.type === 'machinesUpdated') {
    if (currentView === 'machines') renderMachines(ev.state || undefined);
  } else if (ev.type === 'handoffsUpdated') {
    handoffRows = Array.isArray(ev.handoffs) ? ev.handoffs : handoffRows;
    if (currentView === 'chat') refreshRunCards();
  } else if (ev.type === 'channelsUpdated') {
    if (ev.channels && ev.channels.channels) {
      const keepEditor = channelUi.editor;
      channelUi = { ...channelUi, ...ev.channels, channels: ev.channels.channels || [], activeChannelId: Number(ev.channels.activeChannelId) || channelUi.activeChannelId, editor: keepEditor || null };
    }
    renderChannelButton();
    if ($('p85Overlay') && !channelUi.editor) renderChannelSheet();
    if (currentView === 'routines') loadRoutines().then(() => { if (currentView === 'routines') renderRoutines(); });
  } else if (ev.type === 'recording') {
    recordUi.active = !!ev.active;
    renderRecordButton();
  } else if (ev.type === 'routinesUpdated') {
    if (currentView === 'routines') loadRoutines().then(() => { if (currentView === 'routines') renderRoutines(); });
  } else if (ev.type === 'chatSessionsUpdated') {
    refreshChatList();
    if (currentView === 'hub' && hubArea === 'bots') renderHub('bots');
  } else if (ev.type === 'botsUpdated') {
    refreshChatList();
    if (currentView === 'hub' && hubArea === 'bots') renderHub('bots');
  } else if (ev.type === 'githubCode') {
    lastGithubCode = ev;
    const hint = $('syncAuthHint');
    if (hint) hint.textContent = `Enter code ${ev.userCode} at github.com/login/device (browser opened). Waiting for approval...`;
  } else if (ev.type === 'groupMessage') {
    if (currentView === 'groupChat' && Number(groupChatUi.threadId) === Number(ev.threadId) && ev.message && !groupChatUi.messages.some((m) => Number(m.id) === Number(ev.message.id))) {
      groupChatUi.messages.push(ev.message);
      renderGroupMessages();
    }
  } else if (ev.type === 'groupThinking') {
    if (currentView === 'groupChat' && Number(groupChatUi.threadId) === Number(ev.threadId)) {
      groupChatUi.thinking = ev.botId ? { botId: Number(ev.botId), name: ev.name || 'Bot', color: ev.color || 'blue', label: ev.label || '' } : null;
      renderGroupMessages();
    }
  } else if (ev.type === 'groupBusy') {
    if (currentView === 'groupChat' && Number(groupChatUi.threadId) === Number(ev.threadId)) {
      groupChatUi.busy = !!ev.busy;
      updateGroupComposer();
    }
  } else if (ev.type === 'groupDone') {
    if (currentView === 'groupChat' && Number(groupChatUi.threadId) === Number(ev.threadId) && !groupChatUi.busy) refreshGroupChat();
  } else if (ev.type === 'groupsUpdated') {
    if (currentView === 'groups') renderGroups();
    else if (currentView === 'rules' && !rulesUi.formOpen) renderRules();
    else if (currentView === 'groupChat') refreshGroupChat();
  } else if (ev.type === 'teamMessage') {
    if (currentView === 'teamChat' && Number(teamChatUi.teamId) === Number(ev.teamId) && ev.message && !teamChatUi.messages.some((m) => Number(m.id) === Number(ev.message.id))) {
      teamChatUi.messages.push(ev.message);
      renderTeamMessages();
    }
  } else if (ev.type === 'teamThinking') {
    if (currentView === 'teamChat' && Number(teamChatUi.teamId) === Number(ev.teamId)) {
      teamChatUi.thinking = ev.botId ? { botId: Number(ev.botId), name: ev.name || 'Bot', color: ev.color || 'blue', label: ev.label || '' } : null;
      renderTeamMessages();
    }
  } else if (ev.type === 'teamBusy') {
    if (currentView === 'teamChat' && Number(teamChatUi.teamId) === Number(ev.teamId)) {
      teamChatUi.busy = !!ev.busy;
      updateTeamComposer();
    }
  } else if (ev.type === 'teamRunDone' || ev.type === 'teamsUpdated') {
    if (currentView === 'teams') renderTeams();
    if (ev.type === 'teamRunDone' && currentView === 'teamChat' && Number(teamChatUi.teamId) === Number(ev.teamId)) refreshTeamChat();
  } else if (ev.type === 'bookingsUpdated') {
    if (currentView === 'bookings') renderBookings();
    else if (currentView === 'payments') renderPayments();
    else if (currentView === 'settings') renderSettings();
  } else if (ev.type === 'approvalsUpdated') {
    refreshApprovalBadges();
    if (currentView === 'approvals') renderApprovals();
    else if (currentView === 'hub' && hubArea === 'approvals') renderHub('approvals');
  } else if (ev.type === 'followUpsUpdated') {
    if (currentView === 'followups' || currentView === 'botFollowups') renderFollowUps();
  } else if (ev.type === 'sync') {
    syncState = ev.sync || syncState;
    if (ev.handoffs) currentHandoffs = ev.handoffs;
    if (ev.chat && !busy && currentView === 'chat' && mode === 'NORMAL') renderChat(ev.chat);
    if (currentView === 'settings') renderSettings();
    else if (currentView === 'memory') renderMemory();
    else if (currentView === 'models' && !modelsUi.formOpen && !modelsUi.testing) renderModels();
    else if (currentView === 'rules' && !rulesUi.formOpen) renderRules();
    else if (currentView === 'botChat' && botChat) {
      window.rook.botChat(botChat.bot.id, botChat.sessionId).then((r) => { if (r.ok && currentView === 'botChat') { botChat = r; renderBotChat(r); } });
    }
  } else if (ev.type === 'syncStatus') {
    syncState = ev.sync || syncState;
    if (currentView === 'settings') renderSettings();
  } else if (ev.type === 'vaultOffer') {
    browserVaultOffer = { site: ev.site || '', url: ev.url || '' };
    renderBrowserCard();
  } else if (ev.type === 'vaultLocked') {
    if (currentView === 'vault') renderVault();
  } else if (ev.type === 'vaultNotice') {
    toast(ev.text || 'Cleared the copied password from the clipboard.');
    if (currentView === 'vault') renderVault();
  } else if (ev.type === 'windowFocus') {
    if (currentView === 'vault') renderVault();
  } else if (ev.type === 'toast') {
    toast(ev.text || '');
  } else if (ev.type === 'control') {
    if (currentView === 'settings') renderSettings();
  } else if (ev.type === 'update') {
    updateState = ev.update || updateState;
    if (updateState && updateState.version && updateState.version !== updateDismissedVersion) {
      updateDismissedVersion = updateState.version;
      updateDismissed = false;
    }
    renderUpdate();
    const line = $('updateAboutLine');
    if (line && updateState && updateState.about) line.textContent = updateState.about;
  }
}

// ---- Piece 87: record a routine, edit steps, and replay in plain words ----
function renderRecordButton() {
  const btn = $('recordBtn');
  const note = $('recordNote');
  if (!btn) return;
  const active = !!recordUi.active;
  btn.classList.toggle('recording', active);
  btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  btn.innerHTML = active ? '<span class="p87-dot" aria-hidden="true">■</span> Stop and save' : '<span class="p87-dot" aria-hidden="true">●</span> Record';
  btn.title = active ? 'Stop recording and save the draft routine' : 'Record the next steps Rook takes';
  if (note) {
    note.classList.toggle('hidden', !active);
    note.textContent = active ? 'Recording. Every step is written to a draft routine.' : '';
  }
}

async function toggleRecording() {
  if (mode === 'ABLITERATED') { toast('Routines are off in Abliterated mode. Nothing is read or written.'); return; }
  if (!recordUi.active) {
    const r = await window.rook.recordingStart();
    if (!r || !r.ok) { toast((r && r.error) || 'Could not start recording.'); return; }
    recordUi.active = true;
    renderRecordButton();
    toast('Recording. Do the job once, then tap Stop and save.');
    return;
  }
  const r = await window.rook.recordingStop();
  recordUi.active = false;
  renderRecordButton();
  if (!r || !r.ok) { toast((r && r.error) || 'Could not stop recording.'); return; }
  const steps = (r.draft && r.draft.steps) || [];
  if (!steps.length) { toast('Nothing was recorded. No routine was saved.'); return; }
  openSaveRoutineDialog(r.draft);
}

function closeSaveRoutineDialog() {
  const old = $('p87SaveOverlay');
  if (old) old.remove();
}

function openSaveRoutineDialog(draft) {
  closeSaveRoutineDialog();
  const overlay = el('div', 'p85-overlay');
  overlay.id = 'p87SaveOverlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Save recorded routine');
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeSaveRoutineDialog(); });
  const card = el('div', 'p85-card p87-card');
  card.appendChild(el('div', 'p85-title', 'Save recorded routine'));
  card.appendChild(el('div', 'p87-note', `Recorded ${draft.steps.length} step(s) in this channel. Give the routine a short name and one line that says what it does.`));
  const nameLabel = el('div', 'p87-field-label', 'Name');
  const name = document.createElement('input');
  name.id = 'p87RoutineName'; name.className = 'p87-input'; name.type = 'text'; name.maxLength = 80; name.placeholder = 'Check the notes file';
  const descLabel = el('div', 'p87-field-label', 'One-line description');
  const desc = document.createElement('input');
  desc.id = 'p87RoutineDesc'; desc.className = 'p87-input'; desc.type = 'text'; desc.maxLength = 160; desc.placeholder = 'Lists the files and reads the notes file';
  const err = el('div', 'p87-msg error hidden'); err.id = 'p87SaveError';
  const actions = el('div', 'p87-actions');
  const save = el('button', 'p87-btn primary', 'Save routine'); save.type = 'button'; save.id = 'p87SaveRoutine';
  const cancel = el('button', 'p87-btn', 'Cancel'); cancel.type = 'button'; cancel.id = 'p87CancelSave';
  save.onclick = async () => {
    const n = name.value.trim();
    const d = desc.value.trim();
    if (!n) { err.textContent = 'Give the routine a name.'; err.classList.remove('hidden'); name.focus(); return; }
    save.disabled = true;
    const r = await window.rook.routineSave({ name: n, description: d, botId: draft.botId, channelId: draft.channelId, steps: draft.steps });
    save.disabled = false;
    if (!r || !r.ok) { err.textContent = (r && (r.error || r.message)) || 'Could not save the routine.'; err.classList.remove('hidden'); return; }
    closeSaveRoutineDialog();
    toast((r && r.message) || 'Saved routine.');
    if (currentView === 'routines') renderRoutines();
  };
  cancel.onclick = closeSaveRoutineDialog;
  card.appendChild(nameLabel); card.appendChild(name);
  card.appendChild(descLabel); card.appendChild(desc);
  card.appendChild(err);
  actions.appendChild(save); actions.appendChild(cancel);
  card.appendChild(actions);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  setTimeout(() => { try { name.focus(); } catch (e) { /* focus is best effort */ } }, 20);
}

function routineArgText(value) {
  if (value == null) return '';
  if (typeof value === 'object') { try { return JSON.stringify(value); } catch (e) { return String(value); } }
  return String(value);
}

function routineArgValue(text, oldValue) {
  const raw = String(text == null ? '' : text);
  if (typeof oldValue === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : oldValue; }
  if (typeof oldValue === 'boolean') return raw.trim().toLowerCase() === 'true';
  if (oldValue && typeof oldValue === 'object') { try { return JSON.parse(raw); } catch (e) { return oldValue; } }
  return raw;
}

function collectRoutineFromDom(routine) {
  const steps = (routine.steps || []).map((s, i) => {
    const args = { ...(s.args || {}) };
    const ask = {};
    const root = document.querySelector(`[data-p87-routine="${Number(routine.id)}"][data-p87-step="${i}"]`);
    if (!root) return { ...s, args, ask };
    root.querySelectorAll('input[data-p87-arg]').forEach((inp) => {
      const key = inp.dataset.p87Arg;
      args[key] = routineArgValue(inp.value, (s.args || {})[key]);
    });
    root.querySelectorAll('input[data-p87-ask-key]').forEach((chk) => {
      const key = chk.dataset.p87AskKey;
      const promptInp = root.querySelector(`input[data-p87-ask-prompt="${key}"]`);
      const prompt = promptInp ? promptInp.value.trim() : '';
      if (chk.checked) ask[key] = prompt || key;
    });
    return { ...s, args, ask };
  });
  return { ...routine, steps };
}

function routineInputsFor(routine) {
  const fields = [];
  const seen = new Set();
  (routine.steps || []).forEach((s, i) => {
    const ask = s.ask || {};
    for (const key of Object.keys(ask)) {
      if (seen.has(key)) continue;
      seen.add(key);
      fields.push({ key, prompt: ask[key] || key, step: i + 1 });
    }
  });
  return fields;
}

function openRoutineInputsDialog(routine) {
  const fields = routineInputsFor(routine);
  if (!fields.length) { runRoutineReplay(routine.id, {}); return; }
  const old = $('p87InputsOverlay'); if (old) old.remove();
  const overlay = el('div', 'p85-overlay');
  overlay.id = 'p87InputsOverlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Run routine with values');
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) overlay.remove(); });
  const card = el('div', 'p85-card p87-card');
  card.appendChild(el('div', 'p85-title', 'Run "' + routine.name + '"'));
  card.appendChild(el('div', 'p87-note', 'This routine asks for these values at run time. They replace only the marked inputs.'));
  const inputs = [];
  for (const f of fields) {
    const label = el('div', 'p87-field-label', `${f.prompt} (step ${f.step})`);
    const inp = document.createElement('input');
    inp.className = 'p87-input'; inp.type = 'text'; inp.dataset.p87InputKey = f.key; inp.placeholder = f.prompt;
    inputs.push(inp);
    card.appendChild(label); card.appendChild(inp);
  }
  const err = el('div', 'p87-msg error hidden'); err.id = 'p87InputsError';
  card.appendChild(err);
  const actions = el('div', 'p87-actions');
  const run = el('button', 'p87-btn primary', 'Run routine'); run.type = 'button';
  const cancel = el('button', 'p87-btn', 'Cancel'); cancel.type = 'button';
  run.onclick = () => {
    const vals = {};
    for (const inp of inputs) {
      if (!inp.value.trim()) { err.textContent = 'Fill every asked value first.'; err.classList.remove('hidden'); inp.focus(); return; }
      vals[inp.dataset.p87InputKey] = inp.value;
    }
    overlay.remove();
    runRoutineReplay(routine.id, vals);
  };
  cancel.onclick = () => overlay.remove();
  actions.appendChild(run); actions.appendChild(cancel);
  card.appendChild(actions);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

async function runRoutineReplay(id, inputs) {
  routineUi.error = ''; routineUi.message = ''; routineUi.busy = true;
  renderRoutines();
  let r = null;
  try { r = await window.rook.routineReplay(Number(id), inputs || {}); } catch (e) { r = { ok: false, status: 'failed', message: 'Replay failed.' }; }
  routineUi.busy = false;
  routineUi.replay = { ...(routineUi.replay || {}), [Number(id)]: r };
  if (r && r.ok) routineUi.message = r.text || r.message || 'Routine finished.';
  else routineUi.error = (r && (r.text || r.message)) || 'Replay failed.';
  if (currentView === 'routines') renderRoutines();
}

async function saveRoutineSteps(routine) {
  const collected = collectRoutineFromDom(routine);
  const r = await window.rook.routineUpdate({ id: Number(routine.id), steps: collected.steps });
  if (!r || !r.ok) { routineUi.error = (r && (r.error || r.message)) || 'Could not save changes.'; }
  else routineUi.message = r.message || 'Saved changes.';
  renderRoutines();
}

async function moveRoutineStep(routine, index, dir) {
  const collected = collectRoutineFromDom(routine);
  const steps = collected.steps || [];
  const j = index + dir;
  if (j < 0 || j >= steps.length) return;
  const copy = steps.slice();
  const tmp = copy[index]; copy[index] = copy[j]; copy[j] = tmp;
  const next = copy.map((s, n) => ({ ...s, id: 's' + (n + 1) }));
  const r = await window.rook.routineUpdate({ id: Number(routine.id), steps: next });
  if (!r || !r.ok) routineUi.error = (r && (r.error || r.message)) || 'Could not reorder steps.';
  else routineUi.message = 'Moved step. Save or move again as needed.';
  renderRoutines();
}

async function deleteRoutineStep(routine, index) {
  const collected = collectRoutineFromDom(routine);
  const steps = (collected.steps || []).filter((_, i) => i !== index).map((s, n) => ({ ...s, id: 's' + (n + 1) }));
  if (!steps.length) { routineUi.error = 'A routine needs at least one step. Delete the whole routine instead.'; renderRoutines(); return; }
  const r = await window.rook.routineUpdate({ id: Number(routine.id), steps });
  if (!r || !r.ok) routineUi.error = (r && (r.error || r.message)) || 'Could not delete step.';
  else routineUi.message = 'Deleted step.';
  renderRoutines();
}

async function deleteWholeRoutine(routine) {
  if (!window.confirm(`Delete routine "${routine.name}"?`)) return;
  const r = await window.rook.routineDelete(Number(routine.id));
  if (!r || !r.ok) routineUi.error = (r && (r.error || r.message)) || 'Could not delete routine.';
  else routineUi.message = r.message || 'Deleted routine.';
  renderRoutines();
}

function routineStepNode(routine, step, index, total) {
  const box = el('div', 'p87-step');
  box.dataset.p87Routine = String(Number(routine.id));
  box.dataset.p87Step = String(index);
  const top = el('div', 'p87-step-top');
  top.appendChild(el('div', 'p87-step-line', `Step ${index + 1} of ${total}: ${step.line || 'working'}`));
  top.appendChild(el('div', 'p87-step-tool', step.tool || ''));
  box.appendChild(top);
  if (step.result) box.appendChild(el('div', 'p87-step-result', step.result));
  const fields = el('div', 'p87-fields');
  const keys = Object.keys(step.args || {});
  for (const key of keys) {
    const field = el('div', 'p87-field');
    field.appendChild(el('label', 'p87-field-label', key));
    const inp = document.createElement('input');
    inp.className = 'p87-input'; inp.type = 'text'; inp.dataset.p87Arg = key;
    inp.setAttribute('aria-label', `Step ${index + 1} input ${key}`);
    inp.value = routineArgText((step.args || {})[key]);
    field.appendChild(inp);
    fields.appendChild(field);
  }
  box.appendChild(fields);
  if (keys.length) {
    const askBox = el('div', 'p87-ask');
    askBox.appendChild(el('div', 'p87-ask-title', 'Ask for this input at run time'));
    for (const key of keys) {
      const row = el('div', 'p87-ask-row');
      const label = el('label', 'p87-ask-check');
      const chk = document.createElement('input');
      chk.type = 'checkbox'; chk.dataset.p87AskKey = key; chk.checked = !!(step.ask && step.ask[key]);
      label.appendChild(chk); label.appendChild(document.createTextNode(' ' + key));
      const prompt = document.createElement('input');
      prompt.className = 'p87-input p87-ask-prompt'; prompt.type = 'text'; prompt.maxLength = 80;
      prompt.dataset.p87AskPrompt = key; prompt.placeholder = 'Question shown at run time';
      prompt.value = (step.ask && step.ask[key]) || '';
      prompt.setAttribute('aria-label', `Step ${index + 1} prompt for ${key}`);
      row.appendChild(label); row.appendChild(prompt);
      askBox.appendChild(row);
    }
    box.appendChild(askBox);
  }
  const acts = el('div', 'p87-actions');
  const up = el('button', 'p87-btn', 'Move up'); up.type = 'button'; up.disabled = index === 0;
  up.onclick = () => moveRoutineStep(routine, index, -1);
  const down = el('button', 'p87-btn', 'Move down'); down.type = 'button'; down.disabled = index === total - 1;
  down.onclick = () => moveRoutineStep(routine, index, 1);
  const del = el('button', 'p87-btn danger', 'Delete step'); del.type = 'button';
  del.onclick = () => deleteRoutineStep(routine, index);
  acts.appendChild(up); acts.appendChild(down); acts.appendChild(del);
  box.appendChild(acts);
  return box;
}

function renderRoutines() {
  const body = $('routinesBody');
  if (!body) return;
  body.innerHTML = '';
  const head = el('div', 'p87-head');
  head.appendChild(el('h2', null, 'Routines'));
  const back = el('button', 'p87-back', '← Back to chat'); back.type = 'button'; back.id = 'p87Back';
  back.onclick = () => showView('chat');
  head.appendChild(back);
  body.appendChild(head);
  const r = routineUi.rules || {};
  const honest = el('div', 'p87-note'); honest.id = 'p87HonestLimit';
  honest.appendChild(el('b', null, 'Honest limit: ')); honest.appendChild(document.createTextNode(r.honestLimit || 'A recorded routine is a fixed list of steps with fixed inputs. It does not understand the job. Change a value here before a run, or mark an input as asked-for at run time.'));
  body.appendChild(honest);
  const approval = el('div', 'p87-note'); approval.id = 'p87ApprovalNote';
  approval.appendChild(el('b', null, 'Fresh approval: ')); approval.appendChild(document.createTextNode(r.approvalNote || 'Payments, sends, deletes, posts, uploads, writes, commands and any action that changes something always need a fresh approval on replay.'));
  body.appendChild(approval);
  if (mode === 'ABLITERATED') {
    const off = el('div', 'p87-note', 'Routines are off in Abliterated mode. Nothing is read or written.'); off.id = 'p87Off';
    body.appendChild(off);
    return;
  }
  if (routineUi.busy) body.appendChild(el('div', 'p87-note', 'Running routine...'));
  if (routineUi.error) { const e = el('div', 'p87-msg error', routineUi.error); e.id = 'p87Error'; body.appendChild(e); }
  if (routineUi.message) { const m = el('div', 'p87-msg', routineUi.message); m.id = 'p87Message'; body.appendChild(m); }
  if (!routineUi.routines.length) {
    const empty = el('div', 'p87-empty', 'No recorded routines in this channel yet. Tap Record in chat, do the job once, then tap Stop and save.'); empty.id = 'p87Empty';
    body.appendChild(empty);
    return;
  }
  const chName = (routineUi.channel && routineUi.channel.name) || activeChannelRow()?.name || 'this channel';
  for (const routine of routineUi.routines) {
    const card = el('div', 'p87-card'); card.id = 'p87Routine-' + routine.id;
    const ch = el('div', 'p87-card-head');
    const left = el('div');
    left.appendChild(el('div', 'p87-card-title', routine.name));
    if (routine.description) left.appendChild(el('div', 'p87-card-desc', routine.description));
    left.appendChild(el('div', 'p87-meta', `${(routine.steps || []).length} step(s) · Bot: Rook · Channel: ${chName}`));
    ch.appendChild(left);
    card.appendChild(ch);
    const steps = el('div', 'p87-steps');
    (routine.steps || []).forEach((step, i) => steps.appendChild(routineStepNode(routine, step, i, (routine.steps || []).length)));
    card.appendChild(steps);
    const acts = el('div', 'p87-actions');
    const run = el('button', 'p87-btn primary', 'Run routine'); run.type = 'button'; run.dataset.p87Run = String(routine.id);
    run.onclick = () => openRoutineInputsDialog(collectRoutineFromDom(routine));
    const save = el('button', 'p87-btn', 'Save changes'); save.type = 'button';
    save.onclick = () => saveRoutineSteps(routine);
    const del = el('button', 'p87-btn danger', 'Delete routine'); del.type = 'button';
    del.onclick = () => deleteWholeRoutine(routine);
    acts.appendChild(run); acts.appendChild(save); acts.appendChild(del);
    card.appendChild(acts);
    const rep = routineUi.replay && routineUi.replay[Number(routine.id)];
    if (rep) {
      const out = el('div', 'p87-msg' + (rep.ok ? '' : ' error'), rep.text || rep.message || '');
      out.id = 'p87Replay-' + routine.id;
      card.appendChild(out);
    }
    body.appendChild(card);
  }
}

async function loadRoutines() {
  if (!window.rook.routinesList) return;
  let r = null;
  try { r = await window.rook.routinesList(1); } catch (e) { r = null; }
  if (r && r.ok) {
    routineUi.routines = r.routines || [];
    routineUi.rules = r.rules || routineUi.rules;
    routineUi.channel = r.channel || null;
  } else {
    routineUi.routines = [];
    if (r && r.line) routineUi.error = r.line;
  }
}

async function openRoutinesView() {
  showView('routines');
}

async function switchMode(target) {
  if (busy) { toast('Wait for the current task to finish first.'); return; }
  hideBubbleMenu(); hideSkillSheet();
  const r = await window.rook.setMode(target);
  if (!r.ok) { toast(r.error || 'Could not switch mode.'); return; }
  if (r.update) updateState = r.update;
  if (r.whatsNew) whatsNewState = r.whatsNew;
  applyMode(r.mode);
  recordUi.active = false;
  renderRecordButton();
  if (r.mode === 'NORMAL') await loadChannels(); else await loadChannels();
  closeChannelOverlay();
  renderUpdate();
  renderWhatsNew();
  currentHandoffs = r.handoffs || [];
  pendingBotChat = null;
  botChat = null;
  if (r.mode === 'ABLITERATED') currentHandoffs = [];
  showView('chat');
  renderChat(r.chat);
  pendingAttachments = [];
  renderAttachStatus();
  if (r.mode === 'NORMAL') {
    const sr = await window.rook.syncNow();
    if (sr && sr.sync) syncState = sr.sync;
    if (currentView === 'settings') renderSettings();
    else if (currentView === 'memory') renderMemory();
    else if (currentView === 'timers') renderTimers();
  }
  if (r.mode === 'NORMAL' && r.wipedTemp) toast('Left Abliterated mode. Temporary files made there were deleted.');
}

function showView(view) {
  // Piece 44: an area tab opens its hub. Feature views still open directly from a hub card.
  if (String(view).startsWith('hub-')) {
    currentView = 'hub';
    for (const v of ['chat', 'memory', 'settings', 'botChat', 'botSettings', 'marketplace', 'hub', 'timers', 'library', 'workshop', 'dashboard', 'lrwWeek', 'lrwReport', 'workflows', 'triggers', 'vault', 'models', 'rules', 'groups', 'groupChat', 'teams', 'teamChat', 'approvals', 'followups', 'botFollowups', 'bookings', 'payments', 'machines', 'routines']) {
      if ($(v + 'View')) $(v + 'View').classList.toggle('hidden', v !== 'hub');
    }
    botChat = null;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $('memoryBtn').classList.remove('active');
    $('settingsBtn').classList.toggle('active', view === 'hub-settings');
    renderHub(view.slice(4));
    if (groupChatUi.thinking) groupChatUi.thinking = null;
    if (wfState.poll) { clearInterval(wfState.poll); wfState.poll = null; }
    if (wfState.raf) { cancelAnimationFrame(wfState.raf); wfState.raf = null; }
    return;
  }
  currentView = view;
  for (const v of ['chat', 'memory', 'settings', 'botChat', 'botSettings', 'marketplace', 'hub', 'timers', 'library', 'workshop', 'dashboard', 'lrwWeek', 'lrwReport', 'workflows', 'triggers', 'vault', 'models', 'rules', 'groups', 'groupChat', 'teams', 'teamChat', 'approvals', 'followups', 'botFollowups', 'bookings', 'payments', 'machines', 'routines']) {
    if ($(v + 'View')) $(v + 'View').classList.toggle('hidden', v !== view);
  }
  if (view === 'botFollowups') { const fv = $('followupsView'); if (fv) fv.classList.remove('hidden'); }
  if (view !== 'botChat') { botChat = null; }
  const activeTab = window.rook && window.rook.tabForView ? window.rook.tabForView(view) : view;
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === activeTab));
  $('memoryBtn').classList.toggle('active', view === 'memory');
  $('settingsBtn').classList.toggle('active', view === 'settings');
  if (view === 'routines') {
    routineUi.error = ''; routineUi.message = '';
    const body0 = $('routinesBody');
    if (body0) body0.innerHTML = '<div class="p87-note">Loading routines...</div>';
    loadRoutines().then(() => { if (currentView === 'routines') renderRoutines(); });
  }
  if (view === 'memory') renderMemory();
  if (view === 'settings') renderSettings();
  if (view === 'botSettings') renderBotSettings();
  if (view === 'marketplace') renderMarketplace();
  if (view === 'timers') renderTimers();
  if (view === 'library') renderLibrary();
  if (view === 'workshop') renderWorkshop();
  if (view === 'dashboard') renderDashboard();
  if (view === 'lrwWeek') renderLrwWeek();
  if (view === 'lrwReport') renderLrwReport();
  if (view === 'workflows') renderWorkflows();
  if (view === 'triggers') renderTriggers();
  if (view === 'vault') renderVault();
  if (view === 'bookings') renderBookings();
  if (view === 'payments') renderPayments();
  if (view === 'machines') renderMachines();
  if (view === 'models') renderModels();
  if (view === 'rules') { rulesUi.checkin = null; renderRules(); }
  if (view === 'approvals') renderApprovals();
  if (view === 'followups' || view === 'botFollowups') renderFollowUps();
  if (view === 'groups') renderGroups();
  if (view === 'teams') renderTeams();
  if (view !== 'groupChat') { groupChatUi.thinking = null; }
  if (view !== 'teamChat') { teamChatUi.thinking = null; }
  if (view !== 'workflows' && wfState.poll) { clearInterval(wfState.poll); wfState.poll = null; }
  if (view !== 'workflows' && wfState.raf) { cancelAnimationFrame(wfState.raf); wfState.raf = null; }
}

// ---- Piece 82: machines list and job machine cards ----
let machinesUiState = null;
function machineRowNode(m) {
  const card = el('div', 'card machine-row');
  card.dataset.machineId = String(m.id || '');
  card.dataset.offered = m.offered ? 'true' : 'false';
  const head = el('div', 'machine-head');
  head.appendChild(el('div', 'machine-name', String(m.name || '')));
  if (m.current) head.appendChild(el('span', 'machine-current', 'This device'));
  card.appendChild(head);
  card.appendChild(el('div', 'machine-meta', (m.platform === 'desktop' ? 'Windows laptop' : m.platform === 'phone' ? 'Phone' : m.platform || 'Machine') + (m.appVersion ? ' · app ' + m.appVersion : '')));
  const st = el('div', 'machine-status ' + (m.offered ? 'reachable' : 'stale'), String(m.statusLine || ''));
  card.appendChild(st);
  card.appendChild(el('div', 'machine-long', String(m.longLine || '')));
  if (!m.offered) {
    card.appendChild(el('div', 'machine-not-offered', 'Not offered for work while it is away.'));
  } else {
    card.appendChild(el('div', 'machine-offered', 'Offered for work now.'));
  }
  const acts = el('div', 'machine-actions');
  const rename = el('button', 'mini-btn machine-rename', 'Rename');
  rename.type = 'button';
  rename.dataset.machineAction = 'rename';
  rename.onclick = () => {
    if (card.querySelector('.machine-rename-row')) return;
    const row = el('div', 'machine-rename-row');
    const input = document.createElement('input');
    input.className = 'machine-rename-input';
    input.type = 'text';
    input.maxLength = 60;
    input.value = m.name || '';
    input.setAttribute('aria-label', 'Machine name');
    const save = el('button', 'primary-btn machine-rename-save', 'Save');
    save.type = 'button';
    const cancel = el('button', 'mini-btn machine-rename-cancel', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = () => row.remove();
    save.onclick = async () => {
      const name = String(input.value || '').trim();
      if (!name) { toast('Type a name first.'); return; }
      save.disabled = true;
      let r;
      try { r = await window.rook.machineRename(m.id, name); } catch (e) { r = { ok: false, error: 'Could not rename that machine.' }; }
      if (r && r.ok) await renderMachines('Renamed to ' + name + '.');
      else { save.disabled = false; toast((r && r.error) || 'Could not rename that machine.'); }
    };
    row.appendChild(input); row.appendChild(save); row.appendChild(cancel);
    card.appendChild(row);
    input.focus();
  };
  acts.appendChild(rename);
  const remove = el('button', 'mini-btn machine-remove', 'Remove');
  remove.type = 'button';
  remove.dataset.machineAction = 'remove';
  remove.disabled = !!m.current;
  if (m.current) remove.title = 'This device stays in the list while Rook runs on it.';
  remove.onclick = async () => {
    if (m.current) return;
    remove.disabled = true;
    let r;
    try { r = await window.rook.machineRemove(m.id); } catch (e) { r = { ok: false, error: 'Could not remove that machine.' }; }
    if (r && r.ok) await renderMachines('Removed ' + m.name + '. Files and data on that machine stay where they are.');
    else { remove.disabled = false; toast((r && r.error) || 'Could not remove that machine.'); }
  };
  acts.appendChild(remove);
  card.appendChild(acts);
  return card;
}

async function renderMachines(stateOrMessage, maybeMessage) {
  const body = $('machinesBody');
  if (!body) return;
  let st = stateOrMessage && typeof stateOrMessage === 'object' && Array.isArray(stateOrMessage.rows) ? stateOrMessage : null;
  let message = st ? (maybeMessage || '') : (typeof stateOrMessage === 'string' ? stateOrMessage : '');
  if (!st) {
    try { st = await window.rook.machines(); } catch (e) { st = { ok: false, error: 'Could not read the machine list.' }; }
  }
  machinesUiState = st;
  if (currentView !== 'machines') return;
  body.innerHTML = '';
  body.appendChild(el('h2', 'machines-title', 'Machines'));
  body.appendChild(el('p', 'page-lead machines-lead', 'Every machine Rook runs on, with its real heartbeat. Only paired copies that have been seen show up here. A machine that is away is shown but not offered for work.'));
  if (!st || st.ok === false) {
    body.appendChild(el('div', 'card machine-off-line', (st && st.error) || 'Could not read the machine list.'));
    return;
  }
  if (st.off) {
    body.appendChild(el('div', 'card machine-off-line', st.line || 'Machines are off in Abliterated mode. Nothing is heartbeat or saved.'));
    return;
  }
  if (message) body.appendChild(el('p', 'status-ok machines-message', message));
  const refresh = el('div', 'machines-actions');
  const refreshBtn = el('button', 'mini-btn machine-refresh', 'Refresh');
  refreshBtn.type = 'button';
  refreshBtn.onclick = async () => {
    let next;
    try { next = await window.rook.machineRefresh(); } catch (e) { next = null; }
    await renderMachines(next || 'Could not refresh the machine list.');
  };
  refresh.appendChild(refreshBtn);
  body.appendChild(refresh);
  const list = el('div', 'machine-list');
  const rows = Array.isArray(st.rows) ? st.rows : [];
  if (!rows.length) list.appendChild(el('div', 'card machine-empty', 'No machines yet. A machine appears after a real heartbeat.'));
  for (const m of rows) list.appendChild(machineRowNode(m));
  body.appendChild(list);
  body.appendChild(el('p', 'muted machines-remove-note', st.removeNote || 'Removing a machine removes only its entry here. Files and data on that machine stay where they are.'));
}

function dashMetric(parent, label, value, key, reason, sub) {
  const btn = el('button', 'dash-row');
  btn.type = 'button';
  btn.title = 'Show the real items behind ' + label;
  const line = el('div', 'dash-row-line');
  line.appendChild(el('span', 'dash-label', label));
  line.appendChild(el('b', 'dash-value', value));
  line.appendChild(el('span', 'dash-chev', '›'));
  btn.appendChild(line);
  if (reason) btn.appendChild(el('div', 'dash-reason', reason));
  if (sub) btn.appendChild(el('div', 'dash-reason', sub));
  btn.onclick = () => openDashDetail(key);
  parent.appendChild(btn);
}

function dashStat(parent, title, value, key) {
  const b = el('button', 'dash-stat');
  b.type = 'button';
  b.appendChild(el('span', 'dash-stat-title', title));
  b.appendChild(el('b', 'dash-stat-value', value));
  b.onclick = () => openDashDetail(key);
  parent.appendChild(b);
}

async function openDashDetail(key) {
  const box = $('dashDetailCard');
  if (!box) return;
  let r = null;
  try { r = await window.rook.dashboardDetail(key); } catch (e) { r = null; }
  if (!r || !r.ok) { toast((r && r.error) || 'Could not read that detail.'); return; }
  const det = r.detail || {};
  box.innerHTML = '';
  box.classList.remove('hidden');
  const head = el('div', 'dash-detail-head');
  head.appendChild(el('h3', null, det.title || key));
  const close = el('button', 'mini-btn', 'Close');
  close.type = 'button';
  close.onclick = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  head.appendChild(close);
  box.appendChild(head);
  const items = det.items || [];
  if (!items.length) {
    box.appendChild(el('div', 'dash-detail-empty', det.emptyReason || 'No items are stored for this number.'));
  }
  for (const it of items) {
    const row = el('div', 'dash-detail-item');
    row.appendChild(el('div', 'dash-detail-title', it.title || ''));
    if (it.body) row.appendChild(el('div', 'dash-detail-body', it.body));
    if (it.url) {
      const link = el('button', 'lrw-link-btn', 'Open link: ' + it.url);
      link.type = 'button';
      link.onclick = () => window.rook.openUrl(it.url);
      row.appendChild(link);
    }
    box.appendChild(row);
  }
  box.scrollIntoView({ block: 'nearest' });
}

function drawDashChart(canvas, months) {
  if (!canvas || !months || !months.length) return;
  const css = getComputedStyle(document.body);
  const accent = (css.getPropertyValue('--accent-top') || '#2E9BFF').trim();
  const grid = (css.getPropertyValue('--card-stroke') || '#253246').trim();
  const text = (css.getPropertyValue('--text-on-card') || '#F2F5FA').trim();
  const muted = (css.getPropertyValue('--text-secondary') || '#8A9AB3').trim();
  const width = Math.max(320, canvas.clientWidth || 640);
  const height = 190;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  canvas.style.height = height + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);
  const left = 24;
  const right = width - 16;
  const top = 34;
  const base = height - 38;
  const slot = (right - left) / months.length;
  let maxValue = 0;
  for (const m of months) maxValue = Math.max(maxValue, (Number(m.earnedCents) || 0) + (Number(m.pendingCents) || 0));
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, base); ctx.lineTo(right, base);
  ctx.moveTo(left, top); ctx.lineTo(right, top);
  ctx.moveTo(left, (top + base) / 2); ctx.lineTo(right, (top + base) / 2);
  ctx.stroke();
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = text;
  if (maxValue <= 0) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(left + slot / 2, base);
    ctx.lineTo(right - slot / 2, base);
    ctx.stroke();
    ctx.fillStyle = accent;
    for (let i = 0; i < months.length; i += 1) {
      const cx = left + slot * i + slot / 2;
      ctx.beginPath(); ctx.arc(cx, base, 4, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (let i = 0; i < months.length; i += 1) {
    const m = months[i];
    const cx = left + slot * i + slot / 2;
    const earned = Number(m.earnedCents) || 0;
    const pending = Number(m.pendingCents) || 0;
    const total = earned + pending;
    ctx.fillStyle = text;
    ctx.fillText('$' + (total / 100).toFixed(2), cx, maxValue > 0 && total > 0 ? base - ((base - top) * total / maxValue) - 10 : base - 12);
    if (maxValue > 0) {
      const barW = Math.min(22, Math.max(8, slot * 0.22));
      const maxH = base - top;
      if (earned > 0) {
        const eh = Math.max(2, maxH * earned / maxValue);
        ctx.fillStyle = accent;
        ctx.fillRect(cx - barW - 2, base - eh, barW, eh);
      }
      if (pending > 0) {
        const ph = Math.max(2, maxH * pending / maxValue);
        ctx.fillStyle = muted;
        ctx.fillRect(cx + 2, base - ph, barW, ph);
      }
    }
    ctx.fillStyle = muted;
    ctx.fillText(m.label || m.key || '', cx, base + 24);
  }
}

let lrwDashPeriod = '7d';

function lrwMetricCard(parent, title, value, sub) {
  const b = el('div', 'lrw-metric');
  b.appendChild(el('span', 'lrw-metric-title', title));
  b.appendChild(el('b', 'lrw-metric-value', value));
  if (sub) b.appendChild(el('span', 'lrw-metric-sub', sub));
  parent.appendChild(b);
}

function lrwMoney(cents) {
  return '$' + (Math.max(0, Number(cents) || 0) / 100).toFixed(2);
}

function drawLrwGraph(canvas, graph) {
  if (!canvas || !graph) return;
  const css = getComputedStyle(document.body);
  const colors = [
    (css.getPropertyValue('--accent-top') || '#2E9BFF').trim(),
    '#F59E0B',
  ];
  const grid = (css.getPropertyValue('--card-stroke') || '#253246').trim();
  const text = (css.getPropertyValue('--text-on-card') || '#F2F5FA').trim();
  const muted = (css.getPropertyValue('--text-secondary') || '#8A9AB3').trim();
  const labels = graph.labels || [];
  const series = graph.series || [];
  const n = labels.length;
  const width = Math.max(240, canvas.clientWidth || 520);
  const height = 176;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  canvas.style.height = height + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);
  const left = 14;
  const right = width - 12;
  const top = 16;
  const base = height - 26;
  if (n <= 0) return;
  const slot = (right - left) / n;
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, base); ctx.lineTo(right, base);
  ctx.moveTo(left, top); ctx.lineTo(right, top);
  ctx.moveTo(left, (top + base) / 2); ctx.lineTo(right, (top + base) / 2);
  ctx.stroke();
  for (let s = 0; s < series.length; s += 1) {
    const vals = (series[s].values || []).map((v) => Number(v) || 0);
    if (!vals.length) continue;
    let maxVal = 0;
    for (const v of vals) maxVal = Math.max(maxVal, v);
    const color = colors[s % colors.length];
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.5;
    ctx.setLineDash(s % 2 === 1 ? [7, 5] : []);
    ctx.beginPath();
    for (let i = 0; i < vals.length; i += 1) {
      const cx = left + slot * i + slot / 2;
      const cy = maxVal > 0 ? base - ((base - top) * vals[i] / maxVal) : base;
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < vals.length; i += 1) {
      const cx = left + slot * i + slot / 2;
      const cy = maxVal > 0 ? base - ((base - top) * vals[i] / maxVal) : base;
      ctx.beginPath();
      ctx.arc(cx, Math.max(top, Math.min(base, cy)), n > 30 ? 2 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = muted;
  ctx.textAlign = 'center';
  const step = Math.max(1, Math.ceil(n / 6));
  for (let i = 0; i < n; i += step) {
    const cx = left + slot * i + slot / 2;
    ctx.fillText(labels[i] || '', cx, base + 18);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = text;
}

async function renderDashboard() {
  const body = $('dashboardBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Local Reach Workshop dashboard. Every number comes from the activity log. Real events only.'));
  let r = null;
  try { r = await window.rook.lrwDashboard(lrwDashPeriod); } catch (e) { r = null; }
  if (!r || r.off) {
    body.appendChild(el('div', 'card dash-off', (r && r.line) || 'Abliterated mode: the Local Reach Workshop dashboard is off. Nothing is read or written.'));
    return;
  }
  const m = r.metrics || {};
  const tabs = el('div', 'lrw-tabs');
  tabs.setAttribute('role', 'tablist');
  for (const p of (m.periods || [{ key: 'today', label: 'Today' }, { key: '7d', label: '7 days' }, { key: '30d', label: '30 days' }, { key: '90d', label: '90 days' }])) {
    const b = el('button', 'lrw-tab' + (p.key === m.period ? ' active' : ''), p.label);
    b.type = 'button';
    b.dataset.period = p.key;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', p.key === m.period ? 'true' : 'false');
    b.onclick = async () => { lrwDashPeriod = p.key; await renderDashboard(); };
    tabs.appendChild(b);
  }
  body.appendChild(tabs);
  if (m.empty) {
    emptyState(body, m.emptyLine || 'No LRW activity yet. Run something and it will show here.', 'Open Local Reach Workshop', () => showView('workshop'), 'dashboardEmptyState');
    return;
  }
  const actions = el('div', 'dash-actions');
  const refresh = el('button', 'primary-btn', 'Refresh');
  refresh.type = 'button';
  refresh.id = 'dashRefresh';
  refresh.onclick = async () => { await renderDashboard(); toast('Refreshed from the activity log.'); };
  actions.appendChild(refresh);
  actions.appendChild(el('span', 'dash-stamp', 'Real activity log only. Zeros stay until something real happens.'));
  body.appendChild(actions);
  const top = m.top || {};
  const rates = m.rates || {};
  const summary = el('div', 'lrw-summary');
  lrwMetricCard(summary, 'Leads found', String(top.leadsFound || 0));
  lrwMetricCard(summary, 'Demos sent', String(top.demosSent || 0));
  lrwMetricCard(summary, 'Messages and emails sent', String(top.messagesAndEmailsSent || 0));
  lrwMetricCard(summary, 'Replies', String(top.replies || 0));
  lrwMetricCard(summary, 'Interested replies', String(top.interestedReplies || 0));
  lrwMetricCard(summary, 'Calls', String(top.calls || 0));
  lrwMetricCard(summary, 'Visits', String(top.visits || 0));
  lrwMetricCard(summary, 'Deals won', String(top.dealsWon || 0));
  lrwMetricCard(summary, 'Dollars invoiced', lrwMoney(top.dollarsInvoicedCents));
  lrwMetricCard(summary, 'Dollars paid', lrwMoney(top.dollarsPaidCents));
  body.appendChild(summary);

  const rateBox = el('div', 'lrw-rates');
  lrwMetricCard(rateBox, 'Reply rate', rates.replyRate && rates.replyRate.pct != null ? rates.replyRate.pct + '%' : '—', rates.replyRate && rates.replyRate.pct == null ? rates.replyRate.reason : 'Replies ÷ messages and emails sent');
  lrwMetricCard(rateBox, 'Interested rate', rates.interestedRate && rates.interestedRate.pct != null ? rates.interestedRate.pct + '%' : '—', rates.interestedRate && rates.interestedRate.pct == null ? rates.interestedRate.reason : 'Interested replies ÷ replies');
  lrwMetricCard(rateBox, 'Close rate', rates.closeRate && rates.closeRate.pct != null ? rates.closeRate.pct + '%' : '—', rates.closeRate && rates.closeRate.pct == null ? rates.closeRate.reason : 'Deals won ÷ demos sent');
  lrwMetricCard(rateBox, 'Dollars per lead', rates.dollarsPerLeadCents != null ? lrwMoney(rates.dollarsPerLeadCents) : '—', rates.dollarsPerLeadCents == null ? (rates.dollarsPerLeadReason || 'No leads found yet.') : 'Dollars paid ÷ leads found');
  body.appendChild(rateBox);

  const change = el('div', 'card lrw-change');
  change.appendChild(el('span', 'lrw-change-label', 'What changed'));
  change.appendChild(el('div', 'lrw-change-line', m.change || ''));
  body.appendChild(change);

  const grid = el('div', 'lrw-graph-grid');
  const canvases = [];
  for (const g of (m.graphs || [])) {
    const cardEl = el('div', 'card lrw-graph-card');
    cardEl.appendChild(el('h3', null, g.title || ''));
    const canvas = document.createElement('canvas');
    canvas.className = 'lrw-graph';
    canvas.dataset.graph = g.key || '';
    cardEl.appendChild(canvas);
    const legend = el('div', 'lrw-legend');
    for (const s of (g.series || [])) {
      const item = el('span', 'lrw-legend-item');
      item.appendChild(el('span', 'lrw-legend-dot s' + ((g.series || []).indexOf(s) % 2)));
      const total = s.money ? lrwMoney(s.total) : String(s.total || 0);
      item.appendChild(el('span', null, `${s.label}: ${total}`));
      legend.appendChild(item);
    }
    cardEl.appendChild(legend);
    grid.appendChild(cardEl);
    canvases.push([canvas, g]);
  }
  body.appendChild(grid);
  const paint = () => { for (const [cv, g] of canvases) drawLrwGraph(cv, g); };
  requestAnimationFrame(paint);
  paint();
  window.addEventListener('resize', paint, { once: true });
}

async function renderLegacyDashboard() {
  const body = $('dashboardBody');
  if (!body) return;
  body.innerHTML = '';
  const lead = el('div', 'page-lead', 'Local Reach Workshop dashboard. Every number comes from the same saved workspace as the workshop. Tap a number to see the real items behind it.');
  body.appendChild(lead);
  let r = null;
  try { r = await window.rook.lrwDashboard(); } catch (e) { r = null; }
  if (!r || r.off) {
    body.appendChild(el('div', 'card dash-off', (r && r.line) || 'Abliterated mode: the Local Reach Workshop dashboard is off. Nothing is read or written.'));
    return;
  }
  const ws = r.workspace || {};
  const d = r.dashboard || {};
  const money = d.money || {};
  const funnel = d.funnel || {};
  const runs = d.runs || {};
  const work = d.work || {};
  const chart = d.chart || {};
  const actions = el('div', 'dash-actions');
  const refresh = el('button', 'primary-btn', 'Refresh');
  refresh.type = 'button';
  refresh.id = 'dashRefresh';
  refresh.onclick = async () => { await renderDashboard(); toast('Refreshed from the saved workspace.'); };
  actions.appendChild(refresh);
  actions.appendChild(el('span', 'dash-stamp', 'Real saved data only. Zeros stay until something real happens.'));
  body.appendChild(actions);

  const summary = el('div', 'dash-summary');
  dashStat(summary, 'Earned', '$' + ((Number(money.earnedCents) || 0) / 100).toFixed(2), 'earned');
  dashStat(summary, 'Pending', '$' + ((Number(money.pendingCents) || 0) / 100).toFixed(2), 'pending');
  dashStat(summary, 'Leads', String(funnel.leads || 0), 'leads');
  dashStat(summary, 'Waiting yes', String(work.waitingYes || 0), 'waiting_yes');
  body.appendChild(summary);

  const detail = el('div', 'card dash-detail hidden');
  detail.id = 'dashDetailCard';
  body.appendChild(detail);

  const grid = el('div', 'dash-grid');
  const card = (title) => {
    const c = el('div', 'card dash-card');
    c.appendChild(el('h3', null, title));
    grid.appendChild(c);
    return c;
  };
  const moneyCard = card('Money');
  dashMetric(moneyCard, 'Earned to date', '$' + ((Number(money.earnedCents) || 0) / 100).toFixed(2), 'earned');
  dashMetric(moneyCard, 'Pending (unpaid links)', '$' + ((Number(money.pendingCents) || 0) / 100).toFixed(2), 'pending');
  dashMetric(moneyCard, 'This month', money.thisMonthCents == null ? '—' : '$' + (money.thisMonthCents / 100).toFixed(2), 'this_month', money.thisMonthCents == null ? money.thisMonthReason : '');
  dashMetric(moneyCard, 'Last month', money.lastMonthCents == null ? '—' : '$' + (money.lastMonthCents / 100).toFixed(2), 'last_month', money.lastMonthCents == null ? money.lastMonthReason : '');
  dashMetric(moneyCard, 'Average per deal', money.avgPerDealCents == null ? '—' : '$' + (money.avgPerDealCents / 100).toFixed(2), 'avg_deal', money.avgPerDealReason || '');
  if (money.note) moneyCard.appendChild(el('div', 'dash-note', money.note));

  const funnelCard = card('Funnel');
  dashMetric(funnelCard, 'Leads found', String(funnel.leads || 0), 'leads');
  dashMetric(funnelCard, 'Demos built', String(funnel.demos || 0), 'demos');
  dashMetric(funnelCard, 'Drafts written', String(funnel.drafts || 0), 'drafts');
  dashMetric(funnelCard, 'Messages sent', String(funnel.sent || 0), 'sent');
  dashMetric(funnelCard, 'Replies received', funnel.replies == null ? '—' : String(funnel.replies), 'replies', funnel.repliesReason || '');
  dashMetric(funnelCard, 'Deals closed', funnel.deals == null ? '—' : String(funnel.deals), 'deals', funnel.dealsReason || '');
  const convKeys = { Leads: 'demos', Demos: 'drafts', Drafts: 'sent', Sent: 'replies', Replies: 'deals' };
  for (const c of (funnel.conversions || [])) {
    dashMetric(funnelCard, `${c.from} → ${c.to}`, c.pct == null ? '—' : `${c.pct}%`, convKeys[c.from] || 'leads', c.pct == null ? (c.reason || '') : '');
  }

  const runsCard = card('Runs');
  dashMetric(runsCard, 'Runs done', String(runs.done || 0), 'runs_done');
  dashMetric(runsCard, 'Runs failed', String(runs.failed || 0), 'runs_failed', (runs.failed || 0) === 0 ? 'No failed runs are stored.' : '');
  const lastAt = Number(runs.lastAt) || 0;
  const lastTime = lastAt > 0 ? fmtDate(lastAt) : '—';
  dashMetric(runsCard, 'Last run', lastTime, 'last_run', '', lastAt > 0 ? String(runs.lastResult || '').split('\n')[0].slice(0, 130) : 'No runs yet.');
  dashMetric(runsCard, 'Average run length', runs.avgMs == null ? '—' : dashFmtDuration(runs.avgMs), 'avg_run', runs.avgReason || '');
  dashMetric(runsCard, 'Automatic runs', String(runs.auto || 0), 'auto_runs');
  dashMetric(runsCard, 'Manual runs', String(runs.manual || 0), 'manual_runs');

  const workCard = card('Work');
  dashMetric(workCard, 'Top niche or service', work.topNiche ? `${work.topNiche.label} (${work.topNiche.count})` : '—', 'top_niche', work.topNiche ? '' : (work.topNicheReason || ''));
  dashMetric(workCard, 'Top lead source', work.topSource ? `${work.topSource.label} (${work.topSource.count})` : '—', 'top_source', work.topSource ? '' : (work.topSourceReason || ''));
  dashMetric(workCard, 'Leads waiting on your yes', String(work.waitingYes || 0), 'waiting_yes');

  const chartCard = el('div', 'card dash-card dash-chart-card');
  chartCard.appendChild(el('h3', null, 'Money over time'));
  const months = chart.months || [];
  const allKnown = months.length > 0 && months.every((m) => m.earnedCents != null && m.pendingCents != null);
  if (!months.length || !allKnown) {
    chartCard.appendChild(el('div', 'dash-note', chart.reason || 'No monthly money data is stored yet.'));
  } else {
    const canvas = document.createElement('canvas');
    canvas.id = 'dashChart';
    canvas.className = 'dash-chart';
    chartCard.appendChild(canvas);
    if (chart.zeroReal) chartCard.appendChild(el('div', 'dash-note', 'No Stripe payments yet. The $0.00 line is real.'));
    for (const m of months) {
      dashMetric(chartCard, `${m.label} · ${m.runs || 0} runs`, '$' + ((Number(m.earnedCents) || 0) / 100).toFixed(2) + ' earned', 'month:' + m.key, 'Pending $' + ((Number(m.pendingCents) || 0) / 100).toFixed(2));
    }
    grid.appendChild(chartCard);
    body.appendChild(grid);
    requestAnimationFrame(() => drawDashChart(canvas, months));
    drawDashChart(canvas, months);
    return;
  }
  grid.appendChild(chartCard);

  body.appendChild(grid);
}

function dashFmtDuration(ms) {
  const sec = Math.floor(Math.max(0, Number(ms) || 0) / 1000);
  return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, '0')}s`;
}

function lrwTime(ms) {
  const d = new Date(Number(ms) || 0);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p2 = (n) => String(n).padStart(2, '0');
  return `${months[d.getMonth()]} ${d.getDate()}, ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
function lrwFollowStateLine(l) {
  const last = Number(l.lastSendAt) || 0;
  const state = String(l.followUpState || '').toLowerCase();
  if (last <= 0 && !state) return 'Not started. Send an approved draft to start it.';
  if (state === 'paused') return 'Paused';
  if (state === 'stopped') {
    const why = String(l.followUpStopReason || '');
    if (why === 'two follow-ups sent') return 'Stopped — two follow-ups sent';
    if (why === 'reply_interested') return 'Stopped — reply was interested';
    if (why === 'reply_no') return 'Stopped — reply was no';
    if (why === 'stopped') return 'Stopped — stopped by you';
    return 'Stopped';
  }
  if (state === 'active') return 'Active';
  return 'Not started. Send an approved draft to start it.';
}
function lrwFollowDue(l, now) {
  if (!l || String(l.followUpState || '').toLowerCase() !== 'active') return false;
  if (l.sorter === 'interested' || l.sorter === 'no') return false;
  const due = Number(l.nextFollowUpAt) || 0;
  return due > 0 && due <= now && (Number(l.followUpCount) || 0) < 2;
}
function lrwDealMoney(cents) { return '$' + (Math.max(0, Math.round(Number(cents) || 0)) / 100).toFixed(2); }
function lrwDealStatusLabel(s) {
  const v = String(s || '').toLowerCase();
  if (v === 'invoice_sent') return 'Invoice sent';
  if (v === 'paid') return 'Paid';
  if (v === 'lost') return 'Lost';
  return 'Won';
}
function lrwInvoiceLabel(s) {
  const v = String(s || '').toLowerCase();
  if (v === 'unpaid') return 'Unpaid';
  if (v === 'paid') return 'Paid';
  if (v === 'expired') return 'Expired';
  return 'No payment link yet';
}
function lrwDealForLead(ws, l) {
  const id = String(l.id || '');
  const name = String(l.name || '').toLowerCase();
  return (ws.deals || []).find((d) => d && ((id && String(d.leadId || '') === id) || String(d.lead || '').toLowerCase() === name)) || null;
}
function lrwUnpaidAgeLine(deal, now) {
  const since = Math.max(0, Number(deal.invoiceSentAt) || 0) || Math.max(0, Number(deal.wonAt) || 0);
  const ageMs = since > 0 ? Math.max(0, now - since) : 0;
  const days = Math.floor(ageMs / 86400000);
  if (days < 1) return 'Unpaid for less than a day';
  return `Unpaid for ${days} ${days === 1 ? 'day' : 'days'}`;
}
function lrwUnpaidDeals(ws, now) {
  return (ws.deals || []).filter((d) => d && d.invoiceStatus === 'unpaid' && d.paymentLinkId && d.status !== 'paid' && d.status !== 'lost')
    .map((deal) => {
      const since = Math.max(0, Number(deal.invoiceSentAt) || 0) || Math.max(0, Number(deal.wonAt) || 0);
      return { deal, since, ageDays: Math.floor(Math.max(0, now - since) / 86400000) };
    })
    .sort((a, b) => a.since - b.since || String(a.deal.id).localeCompare(String(b.deal.id)));
}

let lrwBoardFilter = 'all';
function lrwRateText(pct) {
  if (pct == null || !Number.isFinite(Number(pct))) return '—';
  const n = Number(pct);
  return (Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1)) + '%';
}
function lrwPerfStatLines(s) {
  return [
    `Sent: ${s.sent} · Replies: ${s.replies} · Interested replies: ${s.interestedReplies} · Deals won: ${s.dealsWon} · Dollars paid: ${lrwDealMoney(s.dollarsPaidCents)}`,
    `Reply rate: ${lrwRateText(s.replyRatePct)} · Close rate: ${lrwRateText(s.closeRatePct)} · Dollars per send: ${s.dollarsPerSendCents == null ? '—' : lrwDealMoney(s.dollarsPerSendCents)}`,
  ];
}
function lrwLeadSlug(name) {
  const t = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return t || 'lead';
}
function lrwLeadKey(l) {
  const id = String((l && l.id) || '');
  return id || lrwLeadSlug(l && l.name);
}
function lrwJumpBoardStep(row, ns) {
  const key = ns.target === 'lead' ? row.leadId : lrwLeadSlug(row.name);
  const want = `${ns.target}:${key}`;
  const fallback = `board:${row.leadId}`;
  let hit = null;
  for (const elc of document.querySelectorAll('#workshopBody [data-jump]')) {
    if (elc.dataset.jump === want) { hit = elc; break; }
  }
  if (!hit) {
    for (const elc of document.querySelectorAll('#workshopBody [data-jump]')) {
      if (elc.dataset.jump === fallback) { hit = elc; break; }
    }
  }
  if (!hit) return;
  hit.scrollIntoView({ block: 'center' });
  hit.classList.add('lrw-jump-hit');
  setTimeout(() => hit.classList.remove('lrw-jump-hit'), 1800);
  toast('Jumped to ' + ns.label + '.');
}
async function renderWorkshop() {
  const body = $('workshopBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Local Reach Workshop: Rook\'s Cleveland web and marketing shop. Its memory is separate from chat memory and syncs between the phone and this laptop.'));
  const r = await window.rook.lrwGet();
  if (!r || r.off) {
    body.appendChild(el('div', 'card', (r && r.line) || 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.'));
    return;
  }
  const ws = r.workspace;
  const quickNav = el('div', 'card lrw-quick-nav');
  for (const [label, view] of [['Dashboard', 'dashboard'], ['This week', 'lrwWeek'], ['Client report', 'lrwReport']]) {
    const b = el('button', 'mini-btn lrw-quick-btn', label);
    b.type = 'button';
    b.onclick = () => showView(view);
    quickNav.appendChild(b);
  }
  body.appendChild(quickNav);
  const bres = await window.rook.lrwPipelineBoard(lrwBoardFilter);
  const board = bres && bres.ok ? bres.board : { filter: 'all', total: 0, filters: [], rows: [] };
  lrwBoardFilter = board.filter || 'all';
  const pres = await window.rook.lrwWordingPerformance();
  const perf = pres && pres.ok ? pres.performance : null;
  const perfById = {};
  if (perf) for (const pf of (perf.drafts || [])) perfById[pf.draftId] = pf;
  const mv = r.money || {};
  const autoFollow = !!r.followUpAutoSend;
  const autoFollowLine = autoFollow ? 'Auto-send follow-ups: On for this bot. Due follow-ups send without another approval.' : 'Auto-send follow-ups: Off. Each follow-up waits for your approval.';
  const nowMs = Date.now();
  // Brief
  const brief = el('div', 'card');
  brief.appendChild(el('h3', null, 'What Local Reach Workshop sells'));
  brief.appendChild(el('p', null, ws.brief.sells));
  const priceList = el('div', 'muted');
  priceList.textContent = ws.brief.prices.map((p) => `${p.service}: ${p.price}`).join(' · ');
  brief.appendChild(priceList);
  brief.appendChild(el('div', 'muted', `Target area: ${ws.brief.area}`));
  body.appendChild(brief);
  // Money view
  const money = el('div', 'card');
  money.appendChild(el('h3', null, 'Plain money view'));
  for (const [label, val] of [['Total earned', mv.earned], ['Pending', mv.pending], ['Leads', String((ws.leads || []).length)], ['Demos', String((ws.demos || []).length)], ['Drafts', String((ws.drafts || []).length)]]) {
    const row = el('div', 'lrw-money-row');
    row.appendChild(el('span', null, label));
    row.appendChild(el('b', null, val));
    money.appendChild(row);
  }
  money.appendChild(el('div', 'muted', 'Real numbers only. Zeros when nothing has happened.'));
  body.appendChild(money);
  // Schedule
  const sched = el('div', 'card');
  sched.appendChild(el('h3', null, 'Auto-start schedule'));
  const srow = el('div', 'card-actions');
  const timeInput = document.createElement('input');
  timeInput.type = 'time';
  timeInput.value = (ws.schedule && ws.schedule.time) || '09:00';
  timeInput.id = 'lrwTime';
  timeInput.style.background = '#050A12';
  timeInput.style.color = '#E8EEF9';
  timeInput.style.border = '1px solid #1B2A44';
  timeInput.style.borderRadius = '10px';
  timeInput.style.padding = '8px 10px';
  srow.appendChild(timeInput);
  const saveBtn = el('button', 'mini-btn', 'Save time');
  saveBtn.type = 'button';
  saveBtn.onclick = async () => {
    const res = await window.rook.lrwSetSchedule(timeInput.value);
    if (!res.ok) { toast(res.error || 'Could not save the time.'); return; }
    toast('Saved. Daily run at ' + timeInput.value + '.');
    renderWorkshop();
  };
  srow.appendChild(saveBtn);
  const runBtn = el('button', 'primary-btn', 'Run now');
  runBtn.type = 'button';
  runBtn.onclick = () => {
    showView('chat');
    window.rook.lrwRunNow().then((res) => {
      if (res && !res.ok) toast(res.error || 'Could not start the run.');
    }).catch(() => {});
  };
  srow.appendChild(runBtn);
  sched.appendChild(srow);
  const lastDay = ws.schedule && ws.schedule.lastRunDay ? `Last run day: ${ws.schedule.lastRunDay}.` : 'No run has finished yet.';
  const lastAuto = ws.schedule && ws.schedule.lastAutoAt ? `Last automatic run: ${fmtDate(ws.schedule.lastAutoAt)} — ${String(ws.schedule.lastAutoResult || '').slice(0, 180)}` : 'Last automatic run: none yet.';
  sched.appendChild(el('div', 'muted', `Starts by itself once a day at the chosen time. Rook keeps running in the tray when you close the window, and Start with Windows in Settings lets the daily run happen without opening Rook. Never during another turn, never without network, never in Abliterated mode. ${lastDay}`));
  sched.appendChild(el('div', 'muted', lastAuto));
  body.appendChild(sched);
  // Leads
  body.appendChild(el('div', 'page-section-title', `Leads found (${(ws.leads || []).length})`));
  if (!(ws.leads || []).length) body.appendChild(el('div', 'empty', 'No leads yet.'));
  for (const l of (ws.leads || [])) {
    const c = el('div', 'card');
    c.dataset.jump = 'lead:' + lrwLeadKey(l);
    c.appendChild(el('h3', null, l.name));
    if (l.address) c.appendChild(el('div', 'muted', l.address));
    if (l.phone) c.appendChild(el('div', 'muted', 'Phone: ' + l.phone));
    if (l.gap) c.appendChild(el('div', null, 'Gap: ' + l.gap));
    if (l.url) {
      const u = el('button', 'lrw-link-btn', l.url);
      u.type = 'button';
      u.onclick = () => window.rook.openUrl(l.url);
      c.appendChild(u);
    }
    const state = String(l.followUpState || '').toLowerCase();
    const last = Number(l.lastSendAt) || 0;
    const next = Number(l.nextFollowUpAt) || 0;
    let nextLine = 'Not scheduled';
    if (state === 'paused') nextLine = 'Paused';
    else if (state === 'active' && next > 0) nextLine = lrwTime(next) + (next <= nowMs ? ' (due now)' : '');
    const sorter = String(l.sorter || '').toLowerCase();
    const sorterLine = !sorter ? 'Not sorted yet' : (sorter === 'unclear' ? 'unclear — needs a person' : sorter);
    const fu = el('div', 'lrw-followup');
    fu.appendChild(el('div', 'lrw-follow-title', 'Follow-up loop'));
    fu.appendChild(el('div', 'muted', lrwFollowStateLine(l)));
    fu.appendChild(el('div', 'muted', `Last send: ${last > 0 ? lrwTime(last) : 'Never'}`));
    fu.appendChild(el('div', 'muted', `Next follow-up: ${nextLine}`));
    fu.appendChild(el('div', 'muted', `Follow-ups sent: ${Number(l.followUpCount) || 0} of 2`));
    fu.appendChild(el('div', 'muted', `Reply sort: ${sorterLine}`));
    fu.appendChild(el('div', 'muted', autoFollowLine));
    const act = el('div', 'card-actions lrw-follow-actions');
    if (lrwFollowDue(l, nowMs)) {
      const send = el('button', 'mini-btn lrw-follow-send', 'Send follow-up now'); send.type = 'button';
      send.onclick = async () => {
        send.disabled = true;
        const res = await window.rook.lrwFollowUpSend(l.name);
        toast(res && res.ok ? (res.message || 'Follow-up sent after approval.') : ((res && (res.error || res.message)) || 'Nothing was sent.'));
        renderWorkshop();
      };
      act.appendChild(send);
    }
    if (state && state !== 'stopped' && state !== 'paused') {
      const pause = el('button', 'mini-btn lrw-follow-pause', 'Pause follow-ups'); pause.type = 'button';
      pause.onclick = async () => { const res = await window.rook.lrwFollowUpAction(l.name, 'pause'); toast((res && res.message) || 'Paused follow-ups.'); renderWorkshop(); };
      act.appendChild(pause);
    } else if (state === 'paused') {
      const resume = el('button', 'mini-btn lrw-follow-resume', 'Resume follow-ups'); resume.type = 'button';
      resume.onclick = async () => { const res = await window.rook.lrwFollowUpAction(l.name, 'resume'); toast((res && res.message) || 'Resumed follow-ups.'); renderWorkshop(); };
      act.appendChild(resume);
    }
    if (state !== 'stopped') {
      const stop = el('button', 'mini-btn lrw-follow-stop', 'Stop follow-ups'); stop.type = 'button';
      stop.onclick = async () => { const res = await window.rook.lrwFollowUpAction(l.name, 'stop'); toast((res && res.message) || 'Stopped follow-ups.'); renderWorkshop(); };
      act.appendChild(stop);
    }
    if (act.children.length) fu.appendChild(act);
    c.appendChild(fu);
    const leadDeal = lrwDealForLead(ws, l);
    const dblock = el('div', 'lrw-deal-block');
    dblock.appendChild(el('div', 'lrw-follow-title', 'Deal'));
    if (leadDeal) {
      dblock.appendChild(el('div', 'muted', `Status: ${lrwDealStatusLabel(leadDeal.status)} · ${lrwDealMoney(leadDeal.priceCents)} · Invoice: ${lrwInvoiceLabel(leadDeal.invoiceStatus)}`));
    } else {
      const wonBtn = el('button', 'mini-btn lrw-lead-won', 'Mark demo won'); wonBtn.type = 'button';
      wonBtn.onclick = async () => {
        wonBtn.disabled = true;
        const res = await window.rook.lrwDealWon(l.name);
        toast(res && res.ok ? (res.message || 'Marked demo won.') : ((res && res.error) || 'Could not mark that demo won.'));
        renderWorkshop();
      };
      dblock.appendChild(wonBtn);
    }
    c.appendChild(dblock);
    body.appendChild(c);
  }
  // Piece 53: pipeline board. One row per lead, sorted most due first then oldest contact.
  body.appendChild(el('div', 'page-section-title', `Pipeline board (${board.total})`));
  const bcard = el('div', 'card lrw-board');
  const frow = el('div', 'lrw-board-filters');
  for (const f of board.filters) {
    const fb = el('button', 'mini-btn lrw-board-filter' + (f.key === board.filter ? ' active' : ''), `${f.label} (${f.count})`);
    fb.type = 'button'; fb.dataset.filter = f.key;
    fb.onclick = () => { lrwBoardFilter = f.key; renderWorkshop(); };
    frow.appendChild(fb);
  }
  bcard.appendChild(frow);
  if (!board.rows.length) bcard.appendChild(el('div', 'empty lrw-board-empty', 'No leads here yet.'));
  for (const row of board.rows) {
    const rc = el('div', 'lrw-board-row');
    rc.dataset.jump = 'board:' + row.leadId;
    rc.dataset.lead = row.name;
    const head = el('div', 'lrw-board-head');
    head.appendChild(el('h3', null, row.name));
    if (row.dollarsCents != null) head.appendChild(el('span', 'lrw-board-dollars', `Deal: ${lrwDealMoney(row.dollarsCents)}`));
    rc.appendChild(head);
    rc.appendChild(el('div', 'muted lrw-board-contact', `Phone: ${row.phone || 'Not listed'} · Address: ${row.address || 'Not listed'}`));
    rc.appendChild(el('div', 'muted lrw-board-stage', `Stage: ${row.stage.line}`));
    const lastLine = row.lastEvent.at > 0 ? `${row.lastEvent.label} · ${lrwTime(row.lastEvent.at)}` : row.lastEvent.label;
    rc.appendChild(el('div', 'muted lrw-board-last', `Last event: ${lastLine}`));
    const ns = row.nextStep;
    let nextLine = `Next step: ${ns.label}`;
    if (ns.kind !== 'none') nextLine += ns.dueNow ? ' · Due now' : (ns.at > 0 ? ' · ' + lrwTime(ns.at) : '');
    rc.appendChild(el('div', 'lrw-board-next', nextLine));
    if (ns.kind !== 'none' && ns.target) {
      const go = el('button', 'mini-btn lrw-next-step', ns.label);
      go.type = 'button'; go.dataset.step = ns.kind;
      go.onclick = () => lrwJumpBoardStep(row, ns);
      rc.appendChild(go);
    }
    const stageRow = el('div', 'lrw-board-stage-row');
    stageRow.appendChild(el('span', 'muted', 'Change stage:'));
    const sel = el('select', 'lrw-stage-select');
    const autoOpt = el('option', null, 'Automatic'); autoOpt.value = 'auto'; sel.appendChild(autoOpt);
    for (const [key, label] of [['found', 'Found'], ['demo_built', 'Demo built'], ['outreach_sent', 'Outreach sent'], ['replied', 'Replied'], ['call_booked', 'Call booked'], ['visit_booked', 'Visit booked'], ['deal_won', 'Deal won'], ['lost', 'Lost'], ['cold', 'Cold']]) {
      const o = el('option', null, label); o.value = key; sel.appendChild(o);
    }
    sel.value = row.stage.isOverride ? row.stage.key : 'auto';
    sel.onchange = async () => {
      sel.disabled = true;
      const res = await window.rook.lrwPipelineStage(row.name, sel.value);
      toast(res && res.ok ? (res.message || 'Stage changed.') : ((res && res.error) || 'Could not set that stage.'));
      renderWorkshop();
    };
    stageRow.appendChild(sel);
    rc.appendChild(stageRow);
    const noteInput = el('input', 'lrw-board-note');
    noteInput.type = 'text'; noteInput.placeholder = 'Optional short note'; noteInput.maxLength = 300;
    rc.appendChild(noteInput);
    const logRow = el('div', 'lrw-board-log-actions');
    for (const [key, label] of [['call', 'Log call'], ['visit', 'Log visit'], ['reply', 'Log reply'], ['meeting', 'Log meeting'], ['deal_won', 'Log deal won'], ['deal_lost', 'Log deal lost']]) {
      const lb = el('button', 'mini-btn lrw-log-btn', label);
      lb.type = 'button'; lb.dataset.log = key;
      lb.onclick = async () => {
        lb.disabled = true;
        const note = noteInput.value || '';
        const ref = `pipeline-${row.leadId}-${key}-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
        const res = await window.rook.lrwPipelineLog(row.name, key, note, ref);
        toast(res && res.ok ? (res.message || 'Logged.') : ((res && res.error) || 'Could not log that.'));
        renderWorkshop();
      };
      logRow.appendChild(lb);
    }
    rc.appendChild(logRow);
    bcard.appendChild(rc);
  }
  body.appendChild(bcard);
  // Unpaid invoices, oldest first, each with one tap to send a follow-up draft.
  const unpaidRows = lrwUnpaidDeals(ws, nowMs);
  body.appendChild(el('div', 'page-section-title', `Unpaid invoices (${unpaidRows.length})`));
  if (!unpaidRows.length) body.appendChild(el('div', 'empty', 'No unpaid invoices.'));
  for (const u of unpaidRows) {
    const d = u.deal;
    const c = el('div', 'card lrw-unpaid-row');
    c.dataset.jump = 'unpaid:' + lrwLeadSlug(d.lead);
    c.appendChild(el('h3', null, d.lead));
    c.appendChild(el('div', 'muted', `${d.sold} · ${lrwDealMoney(d.priceCents)} · ${lrwUnpaidAgeLine(d, nowMs)}`));
    c.appendChild(el('div', 'lrw-deal-link', d.paymentLink || ''));
    const send = el('button', 'mini-btn lrw-invoice-followup', 'Send follow-up draft'); send.type = 'button';
    send.onclick = async () => {
      send.disabled = true;
      const res = await window.rook.lrwInvoiceFollowUp(d.id);
      toast(res && res.ok ? (res.message || 'Invoice follow-up sent.') : ((res && (res.error || res.message)) || 'Nothing was sent.'));
      renderWorkshop();
    };
    c.appendChild(send);
    body.appendChild(c);
  }
  // Deals and invoices.
  const deals = ws.deals || [];
  body.appendChild(el('div', 'page-section-title', `Deals and invoices (${deals.length})`));
  if (!deals.length) body.appendChild(el('div', 'empty', 'No deals yet. Mark a demo won to start a deal.'));
  for (const d of deals) {
    const c = el('div', 'card lrw-deal-card');
    c.dataset.jump = 'deal:' + lrwLeadSlug(d.lead);
    c.appendChild(el('h3', null, d.lead));
    c.appendChild(el('div', 'muted', `What was sold: ${d.sold || 'Website'}`));
    c.appendChild(el('div', 'muted', `Price: ${lrwDealMoney(d.priceCents)}`));
    c.appendChild(el('div', 'muted', `Date won: ${d.wonAt ? lrwTime(d.wonAt) : 'Unknown'}`));
    c.appendChild(el('div', 'muted', `Status: ${lrwDealStatusLabel(d.status)}`));
    c.appendChild(el('div', 'muted', `Invoice: ${lrwInvoiceLabel(d.invoiceStatus)}`));
    if (d.status === 'paid') c.appendChild(el('div', 'muted', `Paid amount from Stripe: ${lrwDealMoney(d.paidCents != null ? d.paidCents : 0)}`));
    if (d.paymentLink) {
      const linkRow = el('div', 'lrw-deal-link-row');
      linkRow.appendChild(el('span', 'lrw-deal-link', d.paymentLink));
      const cp = el('button', 'mini-btn lrw-copy-link', 'Copy link'); cp.type = 'button';
      cp.onclick = async () => { await window.rook.copy(d.paymentLink); toast('Link copied.'); };
      linkRow.appendChild(cp);
      c.appendChild(linkRow);
    }
    if (d.lastError) c.appendChild(el('div', 'muted lrw-deal-error', `Last error: ${d.lastError}`));
    const act = el('div', 'card-actions lrw-deal-actions');
    if (!d.paymentLink && d.status !== 'paid' && d.status !== 'lost') {
      const mk = el('button', 'mini-btn lrw-create-link', 'Create Stripe payment link'); mk.type = 'button';
      mk.onclick = async () => {
        mk.disabled = true;
        const res = await window.rook.lrwCreatePaymentLink(d.id);
        toast(res && res.ok ? (res.message || 'Stripe payment link saved.') : ((res && (res.error || res.message)) || 'No payment link was made.'));
        renderWorkshop();
      };
      act.appendChild(mk);
    }
    if (d.paymentLink && d.status !== 'paid' && d.status !== 'lost') {
      const rf = el('button', 'mini-btn lrw-refresh-deal', 'Refresh from Stripe'); rf.type = 'button';
      rf.onclick = async () => {
        rf.disabled = true;
        const res = await window.rook.lrwRefreshDeals(d.id);
        toast(res && res.ok ? (res.message || 'Checked Stripe.') : ((res && (res.error || res.message)) || 'Stripe check failed.'));
        renderWorkshop();
      };
      act.appendChild(rf);
    }
    if (d.status !== 'paid' && d.status !== 'lost') {
      const lost = el('button', 'mini-btn lrw-deal-lost', 'Mark deal lost'); lost.type = 'button';
      lost.onclick = async () => {
        lost.disabled = true;
        const res = await window.rook.lrwDealLost(d.id);
        toast(res && res.ok ? (res.message || 'Marked deal lost.') : ((res && res.error) || 'Could not mark that deal lost.'));
        renderWorkshop();
      };
      act.appendChild(lost);
    }
    if (act.children.length) c.appendChild(act);
    body.appendChild(c);
  }
  // Workflow nodes + links
  body.appendChild(el('div', 'page-section-title', 'Workflow mesh (nodes and links)'));
  const wcard = el('div', 'card');
  const openMeshBtn = el('button', 'primary-btn', 'Open visual mesh and workflows');
  openMeshBtn.type = 'button';
  openMeshBtn.id = 'openWorkflowsBtn';
  openMeshBtn.onclick = () => showView('workflows');
  wcard.appendChild(openMeshBtn);
  wcard.appendChild(el('div', 'muted', `${ws.workflow.name} · ${ws.workflow.nodes.length} nodes · ${ws.workflow.links.length} links`));
  for (const n of ws.workflow.nodes) {
    const row = el('div', 'lrw-node ' + n.status);
    row.appendChild(el('span', 'dot', n.status === 'done' ? '●' : n.status === 'blocked' ? '◐' : '○'));
    row.appendChild(el('span', null, `${n.label}${n.detail ? ' — ' + n.detail : ''}`));
    wcard.appendChild(row);
  }
  for (const l of ws.workflow.links) {
    wcard.appendChild(el('div', 'lrw-link', `${l.from} → ${l.to}`));
  }
  body.appendChild(wcard);
  // Demos
  body.appendChild(el('div', 'page-section-title', `Demos built (${(ws.demos || []).length})`));
  if (!(ws.demos || []).length) body.appendChild(el('div', 'empty', 'No demo pages yet.'));
  for (const d of (ws.demos || [])) {
    const c = el('div', 'card');
    c.dataset.jump = 'demo:' + lrwLeadSlug(d.lead);
    c.appendChild(el('h3', null, d.title || d.lead));
    c.appendChild(el('div', 'muted', `Lead: ${d.lead} · File: ${d.file}`));
    const open = el('button', 'mini-btn', 'Open demo page');
    open.type = 'button';
    open.onclick = async () => {
      const res = await window.rook.lrwOpenDemo(d.file);
      if (!res.ok) toast(res.error || 'Could not open the demo page.');
    };
    c.appendChild(open);
    body.appendChild(c);
  }
  // Piece 54: follow-up step comparison and wording performance.
  if (perf) {
    body.appendChild(el('div', 'page-section-title', 'Follow-up step comparison'));
    const pc = el('div', 'card lrw-step-comparison');
    pc.appendChild(el('div', 'lrw-step-top', `Which step brings replies: ${perf.topReplies}`));
    pc.appendChild(el('div', 'lrw-step-top', `Which step brings money: ${perf.topMoney}`));
    const stepRows = (perf.steps || []).concat(perf.other && perf.other.active ? [perf.other] : []);
    for (const st of stepRows) {
      const row = el('div', 'lrw-step-row');
      row.appendChild(el('b', 'lrw-step-name', st.name));
      for (const line of lrwPerfStatLines(st)) row.appendChild(el('div', 'muted', line));
      pc.appendChild(row);
    }
    const tot = perf.totals || {};
    pc.appendChild(el('div', 'muted lrw-perf-total', `All wording total: Sent: ${tot.sent || 0} · Replies: ${tot.replies || 0} · Interested replies: ${tot.interestedReplies || 0} · Deals won: ${tot.dealsWon || 0} · Dollars paid: ${lrwDealMoney(tot.dollarsPaidCents || 0)}`));
    const un = tot.unlinked || {};
    if ((un.replies || 0) + (un.dealsWon || 0) + (un.dollarsPaidCents || 0) > 0) {
      pc.appendChild(el('div', 'muted', `Not linked to a send: Replies: ${un.replies || 0} · Interested replies: ${un.interestedReplies || 0} · Deals won: ${un.dealsWon || 0} · Dollars paid: ${lrwDealMoney(un.dollarsPaidCents || 0)}`));
    }
    pc.appendChild(el('div', 'muted lrw-perf-rule', perf.thresholdLine));
    pc.appendChild(el('div', 'muted lrw-perf-rule', `${perf.rateLine} ${perf.noteLine}`));
    body.appendChild(pc);
  }
  // Drafts
  body.appendChild(el('div', 'page-section-title', `Outreach drafts (${(ws.drafts || []).length})`));
  if (!(ws.drafts || []).length) body.appendChild(el('div', 'empty', 'No drafts yet.'));
  for (const d of (ws.drafts || [])) {
    const c = el('div', 'card');
    c.dataset.jump = 'draft:' + (d.id || '');
    c.appendChild(el('h3', null, d.subject || '(no subject)'));
    c.appendChild(el('div', 'muted', `To: ${d.to || '(no public email yet)'} · ${d.lead || ''} · Status: ${d.status || 'pending'}`));
    if (d.lastError) c.appendChild(el('div', 'muted', `Last error: ${d.lastError}`));
    if (d.contactRoute) c.appendChild(el('div', 'muted', `Real contact route (${d.contactType || 'contact'}): ${d.contactRoute}`));
    const pf = perfById[d.id];
    if (pf) {
      const pbox = el('div', 'lrw-perf');
      pbox.appendChild(el('div', 'lrw-perf-label', `Label: ${pf.label}`));
      for (const line of lrwPerfStatLines(pf)) pbox.appendChild(el('div', 'muted', line));
      if (pf.dropped) pbox.appendChild(el('div', 'lrw-perf-state', 'Dropped — not used for new leads'));
      else if (pf.kept) pbox.appendChild(el('div', 'lrw-perf-state', 'Pinned — used first for new leads'));
      else pbox.appendChild(el('div', 'muted', 'Not pinned'));
      if (pf.draftCount > 1) pbox.appendChild(el('div', 'muted', `Drafts using this wording: ${pf.draftCount}`));
      const pact = el('div', 'lrw-perf-actions');
      const kb = el('button', 'mini-btn lrw-keep-wording', 'Keep this wording'); kb.type = 'button';
      if (pf.kept) kb.disabled = true;
      kb.onclick = async () => {
        kb.disabled = true;
        const res = await window.rook.lrwWordingKeep(d.id);
        toast(res && res.ok ? (res.message || 'Wording kept.') : ((res && res.error) || 'Could not keep that wording.'));
        renderWorkshop();
      };
      const db = el('button', 'mini-btn lrw-drop-wording', 'Drop this wording'); db.type = 'button';
      if (pf.dropped) db.disabled = true;
      db.onclick = async () => {
        db.disabled = true;
        const res = await window.rook.lrwWordingDrop(d.id);
        toast(res && res.ok ? (res.message || 'Wording dropped.') : ((res && res.error) || 'Could not drop that wording.'));
        renderWorkshop();
      };
      pact.appendChild(kb); pact.appendChild(db);
      pbox.appendChild(pact);
      c.appendChild(pbox);
    }
    c.appendChild(el('pre', 'lrw-draft-text', d.text || ''));
    if ((d.status || 'pending') !== 'sent' && (d.status || 'pending') !== 'ready_to_contact') {
      const send = el('button', 'mini-btn', 'Approve & send');
      send.type = 'button';
      send.onclick = async () => {
        send.disabled = true;
        const res = await window.rook.lrwApproveSend(d.id);
        toast(res.ok ? (res.message || 'Email sent after approval.') : (res.error || res.message || 'Nothing was sent.'));
        renderWorkshop();
      };
      c.appendChild(send);
      c.appendChild(el('span', 'muted', '  Shows the approval card first. Nothing is sent without your yes.'));
    } else {
      c.appendChild(el('div', 'muted', d.status === 'ready_to_contact' ? 'Approved for contact only. Nothing was sent.' : 'Sent after approval.'));
    }
    body.appendChild(c);
  }
  // Memory
  body.appendChild(el('div', 'page-section-title', 'What worked and what failed'));
  const mem = el('div', 'card');
  mem.appendChild(el('div', 'muted', 'Worked: ' + ((ws.memory.worked || []).length ? ws.memory.worked.join(' | ') : '(nothing yet)')));
  mem.appendChild(el('div', 'muted', 'Failed: ' + ((ws.memory.failed || []).length ? ws.memory.failed.join(' | ') : '(nothing yet)')));
  if ((ws.memory.notes || []).length) mem.appendChild(el('div', 'muted', 'Notes: ' + ws.memory.notes.join(' | ')));
  body.appendChild(mem);
  // Runs
  body.appendChild(el('div', 'page-section-title', `Runs (${(ws.runs || []).length})`));
  if (!(ws.runs || []).length) body.appendChild(el('div', 'empty', 'No runs recorded yet.'));
  for (const run of (ws.runs || []).slice(-3).reverse()) {
    const c = el('div', 'card');
    c.appendChild(el('div', 'muted', `${fmtDate(run.at)} · ${run.trigger} · leads ${run.leads}, demos ${run.demos}, drafts ${run.drafts}`));
    c.appendChild(el('pre', 'lrw-draft-text', String(run.summary || '').slice(0, 1800)));
    body.appendChild(c);
  }
  const fileLine = el('div', 'muted', `Workspace file: ${r.file || ''}`);
  body.appendChild(fileLine);
  applyLrwPendingJump();
}

/* ---------- Piece 56: Local Reach Workshop weekly money review ---------- */
let lrwWeekOffset = 0;
let lrwPendingJump = '';

function jumpToLrwTarget(target) {
  lrwPendingJump = String(target || '');
  showView('workshop');
}

function applyLrwPendingJump() {
  if (!lrwPendingJump) return;
  const want = lrwPendingJump;
  lrwPendingJump = '';
  let hit = null;
  for (const elc of document.querySelectorAll('#workshopBody [data-jump]')) {
    if (elc.dataset.jump === want) { hit = elc; break; }
  }
  if (!hit) return;
  hit.scrollIntoView({ block: 'center' });
  hit.classList.add('lrw-jump-hit');
  setTimeout(() => hit.classList.remove('lrw-jump-hit'), 1800);
}

function lrwWeekCard(parent, c, key) {
  const b = el('div', 'lrw-metric lrw-week-card');
  b.dataset.key = key;
  b.appendChild(el('span', 'lrw-metric-title', c.title));
  b.appendChild(el('b', 'lrw-metric-value', c.value));
  if (c.sub) b.appendChild(el('span', 'lrw-metric-sub', c.sub));
  parent.appendChild(b);
}

async function renderLrwWeek() {
  const body = $('lrwWeekBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Local Reach Workshop weekly money review. Monday to Sunday in local time. Every number comes from real events, deals and invoices.'));
  if (mode === 'ABLITERATED') {
    body.appendChild(el('div', 'card', 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.'));
    return;
  }
  let res = null;
  try { res = await window.rook.lrwWeekly(lrwWeekOffset); } catch (e) { res = null; }
  if (!res || res.off || !res.review) {
    body.appendChild(el('div', 'card', (res && res.line) || 'Could not load the weekly review.'));
    return;
  }
  const w = res.review;
  lrwWeekOffset = w.offsetWeeks;

  const nav = el('div', 'lrw-week-nav');
  const prev = el('button', 'mini-btn lrw-week-prev', '<');
  prev.type = 'button'; prev.id = 'lrwWeekPrev'; prev.setAttribute('aria-label', 'Previous week');
  prev.onclick = () => { lrwWeekOffset = w.offsetWeeks - 1; renderLrwWeek(); };
  nav.appendChild(prev);
  const range = el('b', 'lrw-week-range', w.week.label);
  range.id = 'lrwWeekRange';
  nav.appendChild(range);
  const next = el('button', 'mini-btn lrw-week-next', '>');
  next.type = 'button'; next.id = 'lrwWeekNext'; next.setAttribute('aria-label', 'Next week');
  next.onclick = () => { lrwWeekOffset = w.offsetWeeks + 1; renderLrwWeek(); };
  nav.appendChild(next);
  const today = el('button', 'mini-btn lrw-week-today', 'This week');
  today.type = 'button'; today.id = 'lrwWeekToday'; today.disabled = !!w.isCurrentWeek;
  today.onclick = () => { lrwWeekOffset = 0; renderLrwWeek(); };
  nav.appendChild(today);
  body.appendChild(nav);

  if (w.empty) {
    emptyState(body, w.summary || 'No activity recorded this week.', 'Open Workshop', () => showView('workshop'), 'lrwWeekEmpty');
    return;
  }

  const head = el('div', 'card lrw-week-head');
  head.appendChild(el('h3', null, w.isCurrentWeek ? 'This week' : 'Weekly review'));
  const sum = el('div', 'lrw-week-summary', w.summary);
  sum.id = 'lrwWeekSummary';
  if (w.empty) sum.classList.add('lrw-week-empty');
  head.appendChild(sum);
  body.appendChild(head);

  body.appendChild(el('div', 'page-section-title', 'Money'));
  const money = el('div', 'lrw-week-grid lrw-week-money');
  for (const c of w.money) lrwWeekCard(money, c, c.key);
  body.appendChild(money);

  body.appendChild(el('div', 'page-section-title', 'Work'));
  const work = el('div', 'lrw-week-grid lrw-week-work');
  for (const c of w.work) lrwWeekCard(work, { ...c, sub: `Change from last week: ${c.change}` }, c.key);
  body.appendChild(work);

  body.appendChild(el('div', 'page-section-title', 'Rates'));
  const rates = el('div', 'lrw-week-grid lrw-week-rates');
  for (const c of w.rates) lrwWeekCard(rates, c, c.key);
  body.appendChild(rates);

  body.appendChild(el('div', 'page-section-title', 'Week by week'));
  const tableCard = el('div', 'card lrw-week-table-card');
  tableCard.appendChild(el('div', 'muted', 'Last 8 weeks. Current week at the top. Newest first.'));
  const wrap = el('div', 'lrw-week-table-wrap');
  const table = el('table', 'lrw-week-table');
  const thead = document.createElement('thead');
  const htr = document.createElement('tr');
  for (const h of ['Week', 'Leads', 'Sent', 'Replies', 'Deals closed', 'Invoiced', 'Paid']) htr.appendChild(el('th', null, h));
  thead.appendChild(htr); table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (const row of w.table) {
    const tr = document.createElement('tr');
    tr.dataset.week = row.key;
    if (row.isCurrent) tr.classList.add('current');
    tr.appendChild(el('td', null, row.label));
    tr.appendChild(el('td', null, String(row.leads)));
    tr.appendChild(el('td', null, String(row.sent)));
    tr.appendChild(el('td', null, String(row.replies)));
    tr.appendChild(el('td', null, String(row.dealsClosed)));
    tr.appendChild(el('td', null, lrwMoney(row.invoicedCents)));
    tr.appendChild(el('td', null, lrwMoney(row.paidCents)));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody); wrap.appendChild(table); tableCard.appendChild(wrap);
  body.appendChild(tableCard);

  body.appendChild(el('div', 'page-section-title', 'What needs you this week'));
  const needsCard = el('div', 'card lrw-week-needs');
  if (!w.needs.length) {
    needsCard.appendChild(el('div', 'lrw-needs-empty', w.needsEmptyLine || 'Nothing needs you this week.'));
  } else {
    for (const n of w.needs) {
      const row = el('div', 'lrw-needs-row');
      row.dataset.kind = n.kind;
      const texts = el('div', 'lrw-needs-text');
      texts.appendChild(el('b', null, n.name));
      texts.appendChild(el('span', 'muted', n.detail));
      row.appendChild(texts);
      const go = el('button', 'mini-btn lrw-needs-go', n.button);
      go.type = 'button';
      go.dataset.target = n.target;
      go.onclick = () => jumpToLrwTarget(n.target);
      row.appendChild(go);
      needsCard.appendChild(row);
    }
  }
  body.appendChild(needsCard);

  const exp = el('div', 'card lrw-week-export');
  const copyBtn = el('button', 'primary-btn lrw-week-copy', 'Copy the week as text');
  copyBtn.type = 'button'; copyBtn.id = 'lrwWeekCopy';
  copyBtn.onclick = async () => {
    try {
      const c = await window.rook.copy(w.copyText);
      if (c && c.ok) toast('Week copied as text.');
      else toast('Could not copy the week.');
    } catch (e) { toast('Could not copy the week.'); }
  };
  const saveBtn = el('button', 'mini-btn lrw-week-save', 'Save as a file');
  saveBtn.type = 'button'; saveBtn.id = 'lrwWeekSave';
  saveBtn.onclick = async () => {
    saveBtn.disabled = true;
    const r = await window.rook.lrwWeeklySave(w.offsetWeeks);
    saveBtn.disabled = false;
    toast(r && r.ok ? (r.message || 'Saved the weekly review file.') : ((r && r.error) || 'Could not save the weekly review file.'));
  };
  exp.appendChild(copyBtn);
  exp.appendChild(saveBtn);
  exp.appendChild(el('span', 'muted', 'The file is saved as markdown in Rook documents.'));
  body.appendChild(exp);
}

/* ---------- Piece 58: Local Reach Workshop monthly client report ---------- */
let lrwReportOffset = 0;
let lrwReportClient = '';

function lrwReportSection(body, title) {
  body.appendChild(el('div', 'page-section-title', title));
}

function lrwReportRows(card, rows, emptyLine, className) {
  if (!rows.length) {
    card.appendChild(el('div', 'lrw-needs-empty lrw-report-empty', emptyLine));
    return;
  }
  for (const row of rows) {
    const r = el('div', 'lrw-report-line ' + (className || ''));
    r.appendChild(el('b', null, row.name));
    if (row.detail) r.appendChild(el('span', 'muted', row.detail));
    else if (row.value) r.appendChild(el('span', 'muted', row.value));
    card.appendChild(r);
  }
}

async function renderLrwReport() {
  const body = $('lrwReportBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Local Reach Workshop monthly client report. One real client, one local calendar month. Every number comes from real events, deals and invoices in this workspace.'));
  if (mode === 'ABLITERATED') {
    body.appendChild(el('div', 'card', 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.'));
    return;
  }
  let res = null;
  try { res = await window.rook.lrwMonthly(lrwReportOffset, lrwReportClient); } catch (e) { res = null; }
  if (!res || res.off || !res.report) {
    body.appendChild(el('div', 'card', (res && res.line) || 'Could not load the client report.'));
    return;
  }
  const rep = res.report;
  lrwReportOffset = rep.offsetMonths;
  if (!rep.clients.length) {
    emptyState(body, 'No clients with rows yet. Run Local Reach Workshop first, then a report will have real rows to show.', 'Open Local Reach Workshop', () => showView('workshop'), 'reportNoClients');
    return;
  }
  if (!lrwReportClient || !rep.clients.some((c) => c.toLowerCase() === String(lrwReportClient).toLowerCase())) lrwReportClient = rep.client;

  const top = el('div', 'card lrw-report-top');
  const clientRow = el('div', 'lrw-report-picker-row');
  const clientLabel = el('label', 'muted', 'Client');
  clientLabel.htmlFor = 'lrwReportClient';
  clientRow.appendChild(clientLabel);
  const select = document.createElement('select');
  select.className = 'lrw-report-select';
  select.id = 'lrwReportClient';
  for (const name of rep.clients) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    opt.selected = name.toLowerCase() === String(rep.client).toLowerCase();
    select.appendChild(opt);
  }
  select.onchange = () => { lrwReportClient = select.value; renderLrwReport(); };
  clientRow.appendChild(select);
  top.appendChild(clientRow);
  body.appendChild(top);

  const nav = el('div', 'lrw-week-nav lrw-report-nav');
  const prev = el('button', 'mini-btn lrw-week-prev lrw-report-prev', '<');
  prev.type = 'button'; prev.id = 'lrwReportPrev'; prev.setAttribute('aria-label', 'Previous month');
  prev.onclick = () => { lrwReportOffset = rep.offsetMonths - 1; renderLrwReport(); };
  nav.appendChild(prev);
  const range = el('b', 'lrw-week-range lrw-report-month', rep.month.label);
  range.id = 'lrwReportMonth';
  nav.appendChild(range);
  const next = el('button', 'mini-btn lrw-week-next lrw-report-next', '>');
  next.type = 'button'; next.id = 'lrwReportNext'; next.setAttribute('aria-label', 'Next month');
  next.onclick = () => { lrwReportOffset = rep.offsetMonths + 1; renderLrwReport(); };
  nav.appendChild(next);
  const thisMonth = el('button', 'mini-btn lrw-week-today lrw-report-today', 'This month');
  thisMonth.type = 'button'; thisMonth.id = 'lrwReportThisMonth'; thisMonth.disabled = !!rep.isCurrentMonth;
  thisMonth.onclick = () => { lrwReportOffset = 0; renderLrwReport(); };
  nav.appendChild(thisMonth);
  body.appendChild(nav);

  // 1. Cover line: client name, month, sentence from real totals.
  const cover = el('div', 'card lrw-week-head lrw-report-cover');
  cover.appendChild(el('h3', null, `${rep.clientLabel} · ${rep.month.label}`));
  const sum = el('div', 'lrw-week-summary lrw-report-summary', rep.cover.sentence);
  sum.id = 'lrwReportSummary';
  if (rep.empty) sum.classList.add('lrw-week-empty');
  cover.appendChild(sum);
  body.appendChild(cover);

  // 2. The month at a glance: same money and work cards as the weekly view.
  lrwReportSection(body, 'The month at a glance');
  const money = el('div', 'lrw-week-grid lrw-week-money lrw-report-money');
  for (const c of rep.money) lrwWeekCard(money, c, c.key);
  body.appendChild(money);
  const work = el('div', 'lrw-week-grid lrw-week-work lrw-report-work');
  for (const c of rep.work) lrwWeekCard(work, { ...c, sub: `Change from last month: ${c.change}` }, c.key);
  body.appendChild(work);

  // 3. What we did for you, counted from real events only.
  lrwReportSection(body, 'What we did for you');
  const didCard = el('div', 'card lrw-report-card lrw-report-did');
  if (!rep.did.length) didCard.appendChild(el('div', 'lrw-needs-empty lrw-report-empty', rep.didEmptyLine || 'Nothing recorded this month.'));
  else {
    const list = el('ul', 'lrw-report-list');
    for (const line of rep.did) list.appendChild(el('li', null, line));
    didCard.appendChild(list);
  }
  body.appendChild(didCard);

  // 4. Results: plain sentence for each, counts behind every rate.
  lrwReportSection(body, 'Results');
  const resultsCard = el('div', 'card lrw-report-card lrw-report-results');
  for (const x of rep.results) {
    const row = el('div', 'lrw-report-result');
    row.dataset.result = x.key;
    const head = el('div', 'lrw-report-result-head');
    head.appendChild(el('b', null, x.title));
    head.appendChild(el('span', 'lrw-report-result-value', x.value));
    row.appendChild(head);
    row.appendChild(el('div', 'muted lrw-report-result-line', x.sentence));
    resultsCard.appendChild(row);
  }
  body.appendChild(resultsCard);

  // 5. Where the month ended: pipeline by stage, open deals, unpaid invoices.
  lrwReportSection(body, 'Where the month ended');
  const endCard = el('div', 'card lrw-report-card lrw-report-ending');
  endCard.appendChild(el('h4', null, 'Pipeline at month end'));
  if (!rep.ending.pipelineRows.length) endCard.appendChild(el('div', 'lrw-needs-empty lrw-report-empty', rep.ending.pipelineEmptyLine));
  else {
    const grid = el('div', 'lrw-week-grid lrw-report-pipeline');
    for (const p of rep.ending.pipelineRows) {
      const tile = el('div', 'lrw-metric lrw-week-card');
      tile.dataset.stage = p.key;
      tile.appendChild(el('span', 'lrw-metric-title', p.label));
      tile.appendChild(el('b', 'lrw-metric-value', String(p.count)));
      tile.appendChild(el('span', 'lrw-metric-sub', `${p.count} ${p.count === 1 ? 'lead' : 'leads'} · ${lrwMoney(p.valueCents)}`));
      grid.appendChild(tile);
    }
    endCard.appendChild(grid);
  }
  endCard.appendChild(el('h4', null, 'Open deals'));
  const openRows = rep.ending.openDeals.map((d) => ({ name: d.name, detail: `${d.value} · ${d.statusLabel}` }));
  lrwReportRows(endCard, openRows, rep.ending.openDealsEmptyLine, 'lrw-report-open');
  endCard.appendChild(el('h4', null, 'Unpaid invoices'));
  const unpaidRows = rep.ending.unpaidInvoices.map((u) => ({ name: u.name, detail: u.detail }));
  lrwReportRows(endCard, unpaidRows, rep.ending.unpaidEmptyLine, 'lrw-report-unpaid');
  body.appendChild(endCard);

  // 6. What we did not get to, only when real rows say so.
  if (rep.showNotDone) {
    lrwReportSection(body, 'What we did not get to');
    const notCard = el('div', 'card lrw-report-card lrw-report-notdone');
    for (const n of rep.notDone) {
      const row = el('div', 'lrw-report-line lrw-report-notdone-row');
      row.dataset.kind = n.kind;
      row.appendChild(el('b', null, n.name));
      row.appendChild(el('span', 'muted', n.detail));
      notCard.appendChild(row);
    }
    body.appendChild(notCard);
  }

  // 7. Last 6 months, newest first.
  lrwReportSection(body, 'Month by month');
  const tableCard = el('div', 'card lrw-week-table-card lrw-report-table-card');
  tableCard.appendChild(el('div', 'muted', 'Last 6 months, newest first. Chosen month at the top.'));
  const wrap = el('div', 'lrw-week-table-wrap lrw-report-table-wrap');
  const table = el('table', 'lrw-week-table lrw-report-table');
  const thead = document.createElement('thead');
  const htr = document.createElement('tr');
  for (const h of ['Month', 'Leads', 'Replies', 'Deals closed', 'Invoiced', 'Paid']) htr.appendChild(el('th', null, h));
  thead.appendChild(htr); table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (const row of rep.strip) {
    const tr = document.createElement('tr');
    tr.dataset.month = row.key;
    if (row.isCurrent) tr.classList.add('current');
    tr.appendChild(el('td', null, row.label));
    tr.appendChild(el('td', null, String(row.leads)));
    tr.appendChild(el('td', null, String(row.replies)));
    tr.appendChild(el('td', null, String(row.dealsClosed)));
    tr.appendChild(el('td', null, lrwMoney(row.invoicedCents)));
    tr.appendChild(el('td', null, lrwMoney(row.paidCents)));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody); wrap.appendChild(table); tableCard.appendChild(wrap);
  body.appendChild(tableCard);

  // 8. Footer: complete source line, or one plain line naming missing figures.
  const footerCard = el('div', 'card lrw-report-footer-card');
  const footer = el('div', 'lrw-report-footer' + (rep.footerComplete ? '' : ' lrw-report-footer-missing'), rep.footer);
  footer.id = 'lrwReportFooter';
  footerCard.appendChild(footer);
  body.appendChild(footerCard);

  const exp = el('div', 'card lrw-week-export lrw-report-export');
  const copyBtn = el('button', 'primary-btn lrw-report-copy', 'Copy as text');
  copyBtn.type = 'button'; copyBtn.id = 'lrwReportCopy';
  copyBtn.onclick = async () => {
    try {
      const c = await window.rook.copy(rep.copyText);
      if (c && c.ok) toast('Client report copied as text.');
      else toast('Could not copy the client report.');
    } catch (e) { toast('Could not copy the client report.'); }
  };
  const saveBtn = el('button', 'mini-btn lrw-report-save', 'Save as a file');
  saveBtn.type = 'button'; saveBtn.id = 'lrwReportSave';
  saveBtn.onclick = async () => {
    saveBtn.disabled = true;
    const saved = await window.rook.lrwReportSave(rep.offsetMonths, rep.client);
    saveBtn.disabled = false;
    toast(saved && saved.ok ? (saved.message || 'Saved the client report file.') : ((saved && saved.error) || 'Could not save the client report file.'));
  };
  exp.appendChild(copyBtn);
  exp.appendChild(saveBtn);
  exp.appendChild(el('span', 'muted', `The file is saved as markdown in Rook documents as ${rep.fileName}.`));
  body.appendChild(exp);
}


/* ---------- Piece 28: workflows, mesh canvas and builder ---------- */
const WF_TYPES = ['search_web', 'open_page', 'read_page', 'ask_model', 'make_file', 'edit_file', 'open_demo', 'mail_draft', 'wait_yes', 'payment_link', 'save_leads'];
const WF_TYPE_LABELS = {
  search_web: 'Search the web', open_page: 'Open a page', read_page: 'Read a page', ask_model: 'Ask a model',
  make_file: 'Make a file', edit_file: 'Edit a file', open_demo: 'Open demo in browser', mail_draft: 'Write a mail draft',
  wait_yes: 'Wait for my yes', payment_link: 'Make a payment link', save_leads: 'Save real leads',
};
function wfCss(name, fallback) {
  try { const v = getComputedStyle(document.body).getPropertyValue(name).trim(); return v || fallback; } catch (e) { return fallback; }
}
function wfTriggerLine(t) {
  const x = t || {};
  if (x.type === 'daily') return `Daily at ${x.time || '09:00'}`;
  if (x.type === 'hours') return `Every ${x.hours || 4} hours`;
  if (x.type === 'open') return 'On open';
  return 'Manual';
}
function wfSelected() {
  const id = wfState.selectedId;
  return wfState.list.find((w) => w.id === id) || wfState.list[0] || null;
}
function wfClone(o) { return JSON.parse(JSON.stringify(o)); }

async function renderWorkflows() {
  const body = $('workflowsBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Set up workflows from plain steps and watch the mesh light up while a run goes. Local Reach Workshop is the default workflow and can be edited the same way. Nothing is sent and no charge is made without your yes.'));
  if (mode === 'ABLITERATED') {
    body.appendChild(el('div', 'card', 'Abliterated mode: workflows and Local Reach Workshop are off. Nothing is read or written.'));
    return;
  }
  const r = await window.rook.workflowsGet();
  if (!r || r.off) {
    body.appendChild(el('div', 'card', (r && r.line) || 'Workflows are off. Nothing is read or written.'));
    return;
  }
  wfState.list = r.workflows || [];
  if (!wfState.list.some((w) => w.id === wfState.selectedId)) wfState.selectedId = wfState.list[0] ? wfState.list[0].id : 'money-loop';
  const sel = wfSelected();

  body.appendChild(el('div', 'page-section-title', `Workflows (${wfState.list.length})`));
  const newBtn = el('button', 'primary-btn', 'New workflow');
  newBtn.type = 'button'; newBtn.id = 'wfNewBtn';
  newBtn.onclick = () => {
    wfState.edit = { id: '', name: 'New workflow', enabled: true, trigger: { type: 'manual', time: '09:00', hours: 4 }, nodes: [{ id: 'step_1', type: 'search_web', label: 'Search the web', instruction: '', enabled: true, status: 'waiting', detail: '', lastMs: 0, stepIndex: -1 }], links: [], lastRunAt: 0, lastResult: '' };
    renderWorkflows();
  };
  body.appendChild(newBtn);
  for (const wf of wfState.list) {
    const c = el('div', 'card wf-card' + (sel && sel.id === wf.id ? ' selected' : ''));
    c.dataset.wfId = wf.id;
    c.appendChild(el('h3', null, wf.name));
    c.appendChild(el('div', 'muted', `${wfTriggerLine(wf.trigger)} · ${wf.nodes.length} steps · ${wf.enabled ? 'On' : 'Off'}`));
    c.appendChild(el('div', 'muted', wf.lastRunAt ? `Last run ${fmtDate(wf.lastRunAt)} — ${wf.lastResult || 'finished'}` : 'Last run: never yet'));
    const row = el('div', 'card-actions wf-actions');
    const run = el('button', 'primary-btn', 'Run now'); run.type = 'button'; run.dataset.action = 'wf-run'; run.dataset.id = wf.id;
    run.onclick = async () => {
      run.disabled = true;
      toast('Workflow started: ' + wf.name);
      try {
        const res = await window.rook.workflowRun(wf.id);
        if (res && !res.ok) toast(res.error || 'Could not start the workflow.');
        else if (res && res.summary) toast('Finished: ' + String(res.summary).slice(0, 120));
      } catch (e) { toast('Workflow failed to start.'); }
      run.disabled = false;
      refreshWorkflowLive();
    };
    row.appendChild(run);
    const edit = el('button', 'mini-btn', 'Edit'); edit.type = 'button'; edit.dataset.action = 'wf-edit'; edit.dataset.id = wf.id;
    edit.onclick = () => { wfState.edit = wfClone(wf); wfState.selectedId = wf.id; renderWorkflows(); };
    row.appendChild(edit);
    const mesh = el('button', 'mini-btn', 'Mesh'); mesh.type = 'button'; mesh.dataset.action = 'wf-mesh'; mesh.dataset.id = wf.id;
    mesh.onclick = () => { wfState.selectedId = wf.id; wfState.detailId = ''; wfState.layoutKey = ''; renderWorkflows(); const cv = $('workflowCanvas'); if (cv) cv.scrollIntoView({ block: 'center' }); };
    row.appendChild(mesh);
    const tog = el('button', 'mini-btn', wf.enabled ? 'Turn off' : 'Turn on'); tog.type = 'button'; tog.dataset.action = 'wf-toggle'; tog.dataset.id = wf.id;
    tog.onclick = async () => { const res = await window.rook.workflowToggle(wf.id, !wf.enabled); if (!res.ok) toast(res.error || 'Could not change the workflow.'); renderWorkflows(); };
    row.appendChild(tog);
    if (wf.id !== 'money-loop') {
      const del = el('button', 'mini-btn', 'Delete'); del.type = 'button'; del.dataset.action = 'wf-delete'; del.dataset.id = wf.id;
      del.onclick = async () => { const res = await window.rook.workflowDelete(wf.id); if (!res.ok) toast(res.error || 'Could not delete the workflow.'); else { wfState.selectedId = 'money-loop'; } renderWorkflows(); };
      row.appendChild(del);
    }
    c.appendChild(row);
    body.appendChild(c);
  }

  body.appendChild(el('div', 'page-section-title', 'Workflow mesh'));
  const selLine = el('div', 'muted', sel ? `${sel.name} · ${wfTriggerLine(sel.trigger)} · ${sel.nodes.length} nodes` : 'No workflow selected.');
  body.appendChild(selLine);
  const canvasCard = el('div', 'card wf-mesh-card');
  const canvas = document.createElement('canvas');
  canvas.id = 'workflowCanvas';
  canvas.className = 'wf-canvas';
  canvasCard.appendChild(canvas);
  const detail = el('div', 'wf-detail hidden'); detail.id = 'wfDetail';
  canvasCard.appendChild(detail);
  body.appendChild(canvasCard);
  const legend = el('div', 'wf-legend');
  for (const [label, cls] of [['Waiting', 'waiting'], ['Running', 'running'], ['Done', 'done'], ['Failed', 'failed'], ['Skipped', 'skipped']]) {
    const item = el('span', 'wf-legend-item'); item.appendChild(el('span', 'wf-legend-dot ' + cls)); item.appendChild(el('span', null, label)); legend.appendChild(item);
  }
  body.appendChild(legend);
  wfState.canvas = canvas;
  wfState.detail = detail;
  wfState.layout = null; wfState.layoutKey = '';
  if (sel) {
    const avail = body.clientWidth || 840;
    const width = Math.max(300, Math.min(840, avail));
    const key = sel.id + '|' + width + '|' + sel.nodes.map((n) => n.id).join(',');
    const layout = await window.rook.workflowLayout(sel.nodes, width, { pad: 14, gapX: 24, gapY: 28, nodeH: 76 });
    wfState.layout = layout; wfState.layoutKey = key; wfState.layoutW = width;
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = width + 'px';
    canvas.style.height = layout.height + 'px';
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(layout.height * dpr);
    canvas.onclick = (ev) => {
      const rect = canvas.getBoundingClientRect();
      const x = (ev.clientX - rect.left) * (width / rect.width);
      const y = (ev.clientY - rect.top) * (layout.height / rect.height);
      let hit = '';
      for (const n of sel.nodes) {
        const p = layout.positions.get(n.id);
        if (p && x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) { hit = n.id; break; }
      }
      wfState.detailId = hit;
      updateWfDetail();
      drawWorkflowMesh();
    };
    drawWorkflowMesh();
    updateWfDetail();
    ensureWfAnimation();
  }
  if (!wfState.poll) wfState.poll = setInterval(refreshWorkflowLive, 550);

  if (wfState.edit) {
    body.appendChild(el('div', 'page-section-title', wfState.edit.id ? 'Edit workflow' : 'New workflow'));
    body.appendChild(renderWorkflowBuilder());
  }
}

function updateWfDetail() {
  const box = wfState.detail;
  const wf = wfSelected();
  if (!box) return;
  box.innerHTML = '';
  if (!wf || !wfState.detailId) { box.classList.add('hidden'); return; }
  const n = wf.nodes.find((x) => x.id === wfState.detailId);
  if (!n) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.dataset.nodeId = n.id;
  box.appendChild(el('div', 'wf-detail-type', WF_TYPE_LABELS[n.type] || n.type));
  box.appendChild(el('h3', null, n.label));
  box.appendChild(el('div', 'muted', n.enabled ? 'Step is on.' : 'Step is turned off.'));
  if (n.instruction) box.appendChild(el('div', 'wf-detail-row', 'Instruction: ' + n.instruction));
  box.appendChild(el('div', 'wf-detail-row', 'Last result: ' + (n.detail || '(nothing yet)')));
  box.appendChild(el('div', 'wf-detail-row', 'Took: ' + (n.lastMs ? `${(n.lastMs / 1000).toFixed(1)} s` : 'not run yet')));
  box.appendChild(el('div', 'wf-detail-row', 'State: ' + n.status));
  const row = el('div', 'card-actions');
  const jump = el('button', 'mini-btn', 'Show step in chat'); jump.type = 'button'; jump.dataset.action = 'wf-step-link';
  jump.onclick = () => {
    showView('chat');
    const rows = document.querySelectorAll('#messages .step-row');
    const idx = Number(n.stepIndex);
    const target = idx >= 0 && rows[idx] ? rows[idx] : rows[rows.length - 1];
    if (target) { target.scrollIntoView({ block: 'center' }); target.classList.add('wf-flash'); setTimeout(() => target.classList.remove('wf-flash'), 1600); }
    else toast('No matching step row in this chat yet.');
  };
  row.appendChild(jump);
  const close = el('button', 'mini-btn', 'Close'); close.type = 'button';
  close.onclick = () => { wfState.detailId = ''; updateWfDetail(); drawWorkflowMesh(); };
  row.appendChild(close);
  box.appendChild(row);
}

function wfRoundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y); ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr); ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y); ctx.closePath();
}
function wfTruncate(ctx, text, maxW) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
function wfWrapLines(ctx, text, maxW, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width <= maxW) { cur = test; continue; }
    if (cur) lines.push(cur);
    cur = w;
    if (lines.length >= maxLines) break;
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}
function drawWorkflowMesh(now = 0) {
  const canvas = wfState.canvas;
  const layout = wfState.layout;
  const wf = wfSelected();
  if (!canvas || !layout || !wf) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, layout.width, layout.height);
  const cText = wfCss('--text-on-card', '#F2F5FA');
  const cSec = wfCss('--text-secondary', '#8A9AB3');
  const cCardTop = wfCss('--card-top', '#182130');
  const cCardBot = wfCss('--card-bottom', '#121925');
  const cStroke = wfCss('--card-stroke', '#253246');
  const cAccent = wfCss('--accent-top', '#2E9BFF');
  const cDone = wfCss('--success-text', '#5AD38A');
  const cFail = wfCss('--error-text', '#FF6B6B');
  const cWarn = wfCss('--warning-text', '#FFC266');
  const stateColor = (st) => st === 'done' ? cDone : st === 'failed' ? cFail : st === 'running' ? cAccent : st === 'waiting' ? cWarn : cSec;
  const nodesById = new Map(wf.nodes.map((n) => [n.id, n]));
  ctx.lineWidth = 2;
  ctx.strokeStyle = cStroke;
  ctx.fillStyle = cStroke;
  for (const l of wf.links || []) {
    const a = layout.positions.get(l.from), b = layout.positions.get(l.to);
    if (!a || !b) continue;
    const na = nodesById.get(l.from), nb = nodesById.get(l.to);
    ctx.strokeStyle = (na && na.status === 'done') ? cDone : cStroke;
    ctx.fillStyle = ctx.strokeStyle;
    let sx, sy, ex, ey, cx, cy;
    if (a.row === b.row && b.col > a.col) {
      sx = a.x + a.w; sy = a.y + a.h / 2; ex = b.x - 3; ey = b.y + b.h / 2;
      cx = (sx + ex) / 2; cy = sy;
    } else if (b.row > a.row) {
      sx = a.x + a.w / 2; sy = a.y + a.h; ex = b.x + b.w / 2; ey = b.y - 3;
      cx = sx; cy = sy + (ey - sy) * 0.55;
    } else {
      sx = a.x + a.w / 2; sy = a.y; ex = b.x + b.w / 2; ey = b.y + b.h + 3;
      cx = sx + 18; cy = (sy + ey) / 2;
    }
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.stroke();
    const ang = Math.atan2(ey - cy, ex - cx);
    ctx.beginPath(); ctx.moveTo(ex + 2, ey);
    ctx.lineTo(ex - 9 * Math.cos(ang) + 5 * Math.sin(ang), ey - 9 * Math.sin(ang) - 5 * Math.cos(ang));
    ctx.lineTo(ex - 9 * Math.cos(ang) - 5 * Math.sin(ang), ey - 9 * Math.sin(ang) + 5 * Math.cos(ang));
    ctx.closePath(); ctx.fill();
  }
  for (const n of wf.nodes) {
    const p = layout.positions.get(n.id);
    if (!p) continue;
    const col = stateColor(n.status);
    const grad = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
    grad.addColorStop(0, cCardTop); grad.addColorStop(1, cCardBot);
    ctx.globalAlpha = n.enabled === false ? 0.45 : 1;
    wfRoundRect(ctx, p.x, p.y, p.w, p.h, 14);
    ctx.fillStyle = grad; ctx.fill();
    ctx.lineWidth = n.status === 'running' ? 2.6 : 1.6;
    ctx.strokeStyle = n.status === 'waiting' ? cStroke : col; ctx.stroke();
    ctx.beginPath(); ctx.arc(p.x + 14, p.y + 16, 4, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
    if (n.status === 'running') {
      const phase = ((now || Date.now()) % 1100) / 1100;
      const mx = p.x + p.w * phase;
      ctx.beginPath(); ctx.arc(mx, p.y + p.h - 4, 3.4, 0, Math.PI * 2); ctx.fillStyle = cAccent; ctx.fill();
      ctx.beginPath(); ctx.arc(mx, p.y + p.h - 4, 7 + 3 * Math.sin(phase * Math.PI), 0, Math.PI * 2);
      ctx.strokeStyle = cAccent; ctx.lineWidth = 1.2; ctx.stroke();
    }
    ctx.textBaseline = 'top';
    ctx.fillStyle = n.enabled === false ? cSec : cText;
    ctx.font = '600 12.5px "Segoe UI", system-ui, sans-serif';
    const lines = wfWrapLines(ctx, n.label, p.w - 24, 2);
    lines.forEach((line, i) => ctx.fillText(line, p.x + 10, p.y + 27 + i * 14.5));
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = cSec;
    const detail = n.detail || (n.enabled === false ? 'Turned off' : 'Waiting');
    ctx.fillText(wfTruncate(ctx, detail, p.w - 20), p.x + 10, p.y + p.h - 20);
    ctx.globalAlpha = 1;
  }
}

function wfHasRunning() {
  const wf = wfSelected();
  return !!(wf && wf.nodes.some((n) => n.enabled !== false && n.status === 'running'));
}
function ensureWfAnimation() {
  if (!wfHasRunning()) { if (wfState.raf) { cancelAnimationFrame(wfState.raf); wfState.raf = null; } return; }
  if (wfState.raf) return;
  const tick = (t) => {
    if (currentView !== 'workflows') { wfState.raf = null; return; }
    drawWorkflowMesh(t);
    if (wfHasRunning()) wfState.raf = requestAnimationFrame(tick); else wfState.raf = null;
  };
  wfState.raf = requestAnimationFrame(tick);
}

async function refreshWorkflowLive() {
  if (currentView !== 'workflows' || mode === 'ABLITERATED') return;
  let r;
  try { r = await window.rook.workflowsGet(); } catch (e) { return; }
  if (!r || !r.ok || r.off) return;
  wfState.list = r.workflows || [];
  const wf = wfSelected();
  if (!wf || !wfState.layout) return;
  const key = wf.id + '|' + (wfState.layoutW || 840) + '|' + wf.nodes.map((n) => n.id).join(',');
  if (key !== wfState.layoutKey) {
    wfState.layoutKey = '';
    renderWorkflows();
    return;
  }
  drawWorkflowMesh();
  updateWfDetail();
  ensureWfAnimation();
}

function renderWorkflowBuilder() {
  const wf = wfState.edit;
  const box = el('div', 'card wf-builder'); box.id = 'wfBuilder';
  const nameLabel = el('label', 'wf-label', 'Workflow name'); nameLabel.htmlFor = 'wfName';
  box.appendChild(nameLabel);
  const name = document.createElement('input'); name.type = 'text'; name.id = 'wfName'; name.className = 'wf-input'; name.value = wf.name || '';
  name.oninput = () => { wf.name = name.value; };
  box.appendChild(name);
  const trow = el('div', 'wf-trigger-row');
  const tlabel = el('label', 'wf-label', 'Trigger'); tlabel.htmlFor = 'wfTrigger';
  trow.appendChild(tlabel);
  const tsel = document.createElement('select'); tsel.id = 'wfTrigger'; tsel.className = 'wf-input';
  for (const [v, lab] of [['daily', 'Daily at a time'], ['hours', 'Every N hours'], ['open', 'On open'], ['manual', 'Manual']]) {
    const o = document.createElement('option'); o.value = v; o.textContent = lab; if ((wf.trigger && wf.trigger.type) === v) o.selected = true; tsel.appendChild(o);
  }
  tsel.onchange = () => { wf.trigger = wf.trigger || {}; wf.trigger.type = tsel.value; renderWorkflows(); };
  trow.appendChild(tsel);
  if (wf.trigger && wf.trigger.type === 'daily') {
    const ti = document.createElement('input'); ti.type = 'time'; ti.id = 'wfTime'; ti.className = 'wf-input wf-small-input'; ti.value = wf.trigger.time || '09:00';
    ti.oninput = () => { wf.trigger.time = ti.value; };
    trow.appendChild(ti);
  }
  if (wf.trigger && wf.trigger.type === 'hours') {
    const hi = document.createElement('input'); hi.type = 'number'; hi.min = '1'; hi.max = '24'; hi.id = 'wfHours'; hi.className = 'wf-input wf-small-input'; hi.value = String(wf.trigger.hours || 4);
    hi.oninput = () => { wf.trigger.hours = Math.max(1, Math.min(24, Number(hi.value) || 4)); };
    trow.appendChild(hi);
  }
  box.appendChild(trow);
  box.appendChild(el('label', 'wf-label', 'Steps (reorder with Up / Down, turn off or remove)'));
  wf.nodes.forEach((n, idx) => {
    const row = el('div', 'wf-step'); row.dataset.nodeId = n.id;
    const head = el('div', 'wf-step-head');
    head.appendChild(el('span', 'wf-step-num', String(idx + 1)));
    const en = document.createElement('input'); en.type = 'checkbox'; en.checked = n.enabled !== false; en.className = 'wf-step-enabled'; en.title = 'Step on';
    en.onchange = () => { n.enabled = en.checked; };
    head.appendChild(en);
    const tsel2 = document.createElement('select'); tsel2.className = 'wf-input wf-step-type';
    for (const t of WF_TYPES) { const o = document.createElement('option'); o.value = t; o.textContent = WF_TYPE_LABELS[t]; if (n.type === t) o.selected = true; tsel2.appendChild(o); }
    tsel2.onchange = () => { n.type = tsel2.value; if (!n.label) n.label = WF_TYPE_LABELS[n.type]; };
    head.appendChild(tsel2);
    const up = el('button', 'mini-btn', 'Up'); up.type = 'button'; up.dataset.action = 'wf-up'; up.dataset.id = n.id; up.disabled = idx === 0;
    up.onclick = () => { if (idx > 0) { const t = wf.nodes[idx - 1]; wf.nodes[idx - 1] = wf.nodes[idx]; wf.nodes[idx] = t; renderWorkflows(); } };
    head.appendChild(up);
    const down = el('button', 'mini-btn', 'Down'); down.type = 'button'; down.dataset.action = 'wf-down'; down.dataset.id = n.id; down.disabled = idx === wf.nodes.length - 1;
    down.onclick = () => { if (idx < wf.nodes.length - 1) { const t = wf.nodes[idx + 1]; wf.nodes[idx + 1] = wf.nodes[idx]; wf.nodes[idx] = t; renderWorkflows(); } };
    head.appendChild(down);
    const rem = el('button', 'mini-btn', 'Remove'); rem.type = 'button'; rem.dataset.action = 'wf-remove'; rem.dataset.id = n.id; rem.disabled = wf.nodes.length <= 1;
    rem.onclick = () => { if (wf.nodes.length > 1) { wf.nodes.splice(idx, 1); renderWorkflows(); } };
    head.appendChild(rem);
    row.appendChild(head);
    const lab = document.createElement('input'); lab.type = 'text'; lab.className = 'wf-input wf-step-label'; lab.placeholder = 'Short label'; lab.value = n.label || '';
    lab.oninput = () => { n.label = lab.value; };
    row.appendChild(lab);
    const ins = document.createElement('textarea'); ins.className = 'wf-input wf-step-instruction'; ins.rows = 2; ins.placeholder = 'Short instruction for this step'; ins.value = n.instruction || '';
    ins.oninput = () => { n.instruction = ins.value; };
    row.appendChild(ins);
    box.appendChild(row);
  });
  const addRow = el('div', 'wf-add-row');
  const addSel = document.createElement('select'); addSel.id = 'wfAddType'; addSel.className = 'wf-input';
  for (const t of WF_TYPES) { const o = document.createElement('option'); o.value = t; o.textContent = WF_TYPE_LABELS[t]; addSel.appendChild(o); }
  addRow.appendChild(addSel);
  const addBtn = el('button', 'mini-btn', 'Add step'); addBtn.type = 'button'; addBtn.id = 'wfAddStep';
  addBtn.onclick = () => {
    const type = addSel.value;
    let n = wf.nodes.length + 1;
    let id = 'step_' + n;
    while (wf.nodes.some((x) => x.id === id)) { n++; id = 'step_' + n; }
    wf.nodes.push({ id, type, label: WF_TYPE_LABELS[type] || 'Step', instruction: '', enabled: true, status: 'waiting', detail: '', lastMs: 0, stepIndex: -1 });
    renderWorkflows();
  };
  addRow.appendChild(addBtn);
  box.appendChild(addRow);
  const actions = el('div', 'card-actions');
  const save = el('button', 'primary-btn', 'Save workflow'); save.type = 'button'; save.id = 'wfSave';
  save.onclick = async () => {
    const clean = wfClone(wf);
    clean.name = String(clean.name || '').trim() || 'New workflow';
    clean.nodes = (clean.nodes || []).map((n) => ({ ...n, label: String(n.label || '').trim() || (WF_TYPE_LABELS[n.type] || 'Step'), instruction: String(n.instruction || '').trim() }));
    clean.links = clean.nodes.slice(1).map((n, i) => ({ from: clean.nodes[i].id, to: n.id }));
    if (!clean.id) clean.id = 'wf-' + Date.now();
    const res = await window.rook.workflowSave(clean);
    if (!res || !res.ok) { toast((res && res.error) || 'Could not save the workflow.'); return; }
    wfState.edit = null;
    wfState.selectedId = res.workflow ? res.workflow.id : clean.id;
    wfState.layoutKey = '';
    wfState.detailId = '';
    toast('Workflow saved: ' + (res.workflow ? res.workflow.name : clean.name));
    renderWorkflows();
  };
  actions.appendChild(save);
  const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.id = 'wfCancel';
  cancel.onclick = () => { wfState.edit = null; renderWorkflows(); };
  actions.appendChild(cancel);
  box.appendChild(actions);
  return box;
}

let webhookReveal = null;

async function renderTriggersOld() {
  const body = $('triggersBody');
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Start a run without typing. A GitHub event or a private webhook link can start any saved instruction or any workflow. Rook checks while it is open.'));
  const r = await window.rook.triggersList();
  if (r.incognito) {
    body.appendChild(el('div', 'card', 'Abliterated mode is on. Triggers are off: nothing is read or written. Switch to Normal to see triggers.'));
    return;
  }
  const workflows = r.workflows || [];
  const targetsBox = (prefix) => {
    const id = (n) => prefix + n;
    const wrap = el('div', 'trg-fields');
    const tLabel = el('label', 'trg-label', 'What should Rook do?');
    const tSel = el('select', 'wf-input');
    tSel.id = id('Target');
    for (const [v, t] of [['instruction', 'Saved instruction'], ['workflow', 'Workflow']]) {
      const o = document.createElement('option'); o.value = v; o.textContent = t; tSel.appendChild(o);
    }
    const ins = document.createElement('textarea');
    ins.id = id('Instruction'); ins.className = 'wf-input trg-textarea'; ins.rows = 2;
    ins.placeholder = 'For example: read the issue and tell me what to fix first';
    if (mode === 'ABLITERATED') ins.disabled = true;
    const wfSel = el('select', 'wf-input'); wfSel.id = id('Workflow');
    if (!workflows.length) { const o = document.createElement('option'); o.value = ''; o.textContent = 'No workflows saved'; wfSel.appendChild(o); }
    for (const w of workflows) { const o = document.createElement('option'); o.value = w.id; o.textContent = w.name || w.id; wfSel.appendChild(o); }
    const sync = () => {
      const isWf = tSel.value === 'workflow';
      ins.classList.toggle('hidden', isWf);
      wfSel.classList.toggle('hidden', !isWf);
    };
    tSel.onchange = sync;
    wrap.appendChild(tLabel); wrap.appendChild(tSel);
    wrap.appendChild(ins); wrap.appendChild(wfSel);
    sync();
    return { wrap, tSel, ins, wfSel };
  };
  const readTarget = (t) => ({ targetType: t.tSel.value === 'workflow' ? 'workflow' : 'instruction', instruction: t.ins.value.trim(), workflowId: t.wfSel.value });

  const ghCard = el('div', 'card');
  ghCard.appendChild(el('h3', null, 'GitHub trigger'));
  if (!r.githubSignedIn) ghCard.appendChild(el('div', 'muted', 'GitHub is not connected. Sign in with GitHub in Settings first.'));
  const repoLabel = el('label', 'trg-label', 'Repository');
  const repoRow = el('div', 'trg-row');
  const repoIn = document.createElement('input');
  repoIn.id = 'trgRepo'; repoIn.className = 'wf-input'; repoIn.placeholder = 'owner/repo'; repoIn.spellcheck = false;
  const repoPick = el('select', 'wf-input'); repoPick.id = 'trgRepoPick';
  const p0 = document.createElement('option'); p0.value = ''; p0.textContent = 'Pick from your GitHub repositories'; repoPick.appendChild(p0);
  repoPick.onchange = () => { if (repoPick.value) repoIn.value = repoPick.value; };
  repoRow.appendChild(repoIn); repoRow.appendChild(repoPick);
  ghCard.appendChild(repoLabel); ghCard.appendChild(repoRow);
  if (r.githubSignedIn) {
    window.rook.triggersGithubRepos().then((rr) => {
      if (!rr || !rr.ok) return;
      for (const x of rr.repos || []) { const o = document.createElement('option'); o.value = x.fullName; o.textContent = x.fullName + (x.private ? ' (private)' : ''); repoPick.appendChild(o); }
    }).catch(() => {});
  }
  const evLabel = el('label', 'trg-label', 'Event');
  const evSel = el('select', 'wf-input'); evSel.id = 'trgEvent';
  for (const [v, t] of [['issue_opened', 'Issue opened'], ['pr_opened', 'Pull request opened'], ['push', 'Commit lands on a branch']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; evSel.appendChild(o); }
  const brLabel = el('label', 'trg-label', 'Branch (commit events only)');
  const brIn = document.createElement('input'); brIn.id = 'trgBranch'; brIn.className = 'wf-input'; brIn.value = 'main'; brIn.spellcheck = false;
  const showBranch = () => { brLabel.classList.toggle('hidden', evSel.value !== 'push'); brIn.classList.toggle('hidden', evSel.value !== 'push'); };
  evSel.onchange = showBranch; showBranch();
  const nameLabel = el('label', 'trg-label', 'Trigger name (optional)');
  const nameIn = document.createElement('input'); nameIn.id = 'trgName'; nameIn.className = 'wf-input'; nameIn.placeholder = 'For example: Triage new issues'; nameIn.spellcheck = false;
  const target = targetsBox('trg');
  ghCard.appendChild(evLabel); ghCard.appendChild(evSel); ghCard.appendChild(brLabel); ghCard.appendChild(brIn);
  ghCard.appendChild(target.wrap); ghCard.appendChild(nameLabel); ghCard.appendChild(nameIn);
  const ghActions = el('div', 'card-actions');
  const ghSave = el('button', 'primary-btn', 'Save GitHub trigger');
  ghSave.onclick = async () => {
    const res = await window.rook.triggersSave({ kind: 'github', repo: repoIn.value.trim(), event: evSel.value, branch: brIn.value.trim(), name: nameIn.value.trim(), ...readTarget(target) });
    if (!res || !res.ok) { toast((res && res.error) || 'Could not save the trigger.'); return; }
    toast('GitHub trigger saved.');
    await renderTriggers();
  };
  ghActions.appendChild(ghSave);
  ghCard.appendChild(ghActions);
  body.appendChild(ghCard);

  const whCard = el('div', 'card');
  whCard.appendChild(el('h3', null, 'Webhook trigger'));
  whCard.appendChild(el('div', 'muted', 'Any service that calls your private link starts the run and passes in the text it posted. Keep the link private.'));
  if (webhookReveal) {
    const rev = webhookReveal; webhookReveal = null;
    const box = el('div', 'trg-reveal');
    box.appendChild(el('div', 'trg-label', 'Private link (shown once):'));
    box.appendChild(el('pre', 'path', rev.link || ''));
    box.appendChild(el('div', 'trg-label', 'Token:'));
    box.appendChild(el('pre', 'path', rev.token || ''));
    const cp = el('button', 'mini-btn', 'Copy link');
    cp.onclick = async () => { try { await navigator.clipboard.writeText(rev.link || ''); toast('Link copied.'); } catch (e) { await window.rook.copy(rev.link || ''); toast('Link copied.'); } };
    box.appendChild(cp);
    whCard.appendChild(box);
  }
  if (r.webhook && r.webhook.enabled) {
    whCard.appendChild(el('div', 'status-ok', 'Webhook is on. The private link is hidden. Make a new link to see one again.'));
    const row = el('div', 'card-actions');
    const rot = el('button', 'mini-btn', 'New link');
    rot.onclick = async () => {
      const res = await window.rook.triggersWebhookRotate();
      if (!res || !res.ok) { toast((res && res.error) || 'Could not make a new link.'); return; }
      webhookReveal = res; toast('New private link made. The old link stops working.'); await renderTriggers();
    };
    const off = el('button', 'mini-btn', 'Turn off');
    off.onclick = async () => { const res = await window.rook.triggersWebhookOff(); if (res && !res.ok) { toast(res.error || 'Could not turn it off.'); return; } toast('Webhook turned off.'); await renderTriggers(); };
    row.appendChild(rot); row.appendChild(off);
    whCard.appendChild(row);
  } else {
    whCard.appendChild(el('div', 'muted', r.webhook && r.webhook.hasToken ? 'Webhook is off. Turn it back on with the current link, or make a new link.' : 'Webhook is off. Choose what Rook should do, then create a private link.'));
    const target2 = targetsBox('wh');
    whCard.appendChild(target2.wrap);
    const row = el('div', 'card-actions');
    const create = el('button', 'primary-btn', r.webhook && r.webhook.hasToken ? 'Turn on webhook' : 'Create private link');
    create.onclick = async () => {
      const res = await window.rook.triggersWebhookCreate({ ...readTarget(target2), workflows });
      if (!res || !res.ok) { toast((res && res.error) || 'Could not create the webhook.'); return; }
      if (res.link) { webhookReveal = res; toast('Private link created. Copy it now: it is shown once.'); }
      else toast('Webhook is on.');
      await renderTriggers();
    };
    row.appendChild(create);
    if (r.webhook && r.webhook.hasToken) {
      const rot = el('button', 'mini-btn', 'Make new link');
      rot.onclick = async () => {
        const res = await window.rook.triggersWebhookCreate({ ...readTarget(target2), workflows });
        if (!res || !res.ok) { toast((res && res.error) || 'Could not make a new link.'); return; }
        const rot2 = await window.rook.triggersWebhookRotate();
        if (!rot2 || !rot2.ok) { toast((rot2 && rot2.error) || 'Could not make a new link.'); return; }
        webhookReveal = rot2; toast('New private link made.'); await renderTriggers();
      };
      row.appendChild(rot);
    }
    whCard.appendChild(row);
  }
  body.appendChild(whCard);

  const listCard = el('div', 'card');
  listCard.appendChild(el('h3', null, `Saved triggers (${(r.triggers || []).length})`));
  const pollRow = el('div', 'card-actions');
  const check = el('button', 'mini-btn', 'Check now');
  check.onclick = async () => {
    const res = await window.rook.triggersPollNow();
    if (res && res.errors && res.errors.length) toast(res.errors[0]);
    else if (res && res.error) toast(res.error);
    else toast('Checked for new trigger events.');
    await renderTriggers();
  };
  pollRow.appendChild(check);
  listCard.appendChild(pollRow);
  const trgs = r.triggers || [];
  if (!trgs.length) listCard.appendChild(el('div', 'empty', 'No triggers yet. Add a GitHub trigger or create a webhook link above.'));
  for (const t of trgs) {
    const c = el('div', 'trg-item');
    c.appendChild(el('div', 'trg-name', `${t.enabled ? 'ON' : 'OFF'} · ${t.name || t.id}`));
    const what = t.kind === 'github' ? `${t.repoFull} · ${t.event === 'push' ? 'commit on ' + (t.branch || 'main') : (t.event === 'pr_opened' ? 'pull request opened' : 'issue opened')}` : 'Webhook private link';
    c.appendChild(el('div', 'muted', what));
    c.appendChild(el('div', 'muted', t.targetType === 'workflow' ? 'Starts workflow: ' + (t.workflowId || '') : 'Starts instruction: ' + (t.instruction || '')));
    const row = el('div', 'card-actions');
    const tg = el('button', 'mini-btn', t.enabled ? 'Turn off' : 'Turn on');
    tg.onclick = async () => { const res = await window.rook.triggersToggle(t.id, !t.enabled); if (res && !res.ok) { toast(res.error || 'Could not change the trigger.'); return; } await renderTriggers(); };
    const del = el('button', 'mini-btn', 'Delete');
    del.onclick = async () => { const res = await window.rook.triggersDelete(t.id); if (res && !res.ok) { toast(res.error || 'Could not delete the trigger.'); return; } toast('Trigger deleted.'); await renderTriggers(); };
    row.appendChild(tg); row.appendChild(del);
    c.appendChild(row);
    listCard.appendChild(c);
  }
  body.appendChild(listCard);

  const evCard = el('div', 'card');
  const evs = r.events || [];
  evCard.appendChild(el('h3', null, `Recent trigger events (${evs.length})`));
  if (!evs.length) evCard.appendChild(el('div', 'empty', 'No trigger events yet. Times show only when a real event fires.'));
  for (const e of evs.slice(0, 8)) {
    const c = el('div', 'trg-item');
    c.appendChild(el('div', 'trg-name', `${e.ok ? 'Done' : 'Failed'} · ${fmtDate(e.at)}`));
    c.appendChild(el('div', null, `${e.triggerName || 'Trigger'}: ${e.summary || ''}`));
    c.appendChild(el('div', 'muted', 'Started: ' + (e.started || '')));
    c.appendChild(el('div', e.ok ? 'muted' : 'status-bad', 'Result: ' + (e.result || '')));
    evCard.appendChild(c);
  }
  body.appendChild(evCard);
}

let triggersUi = { kind: 'github', editing: null, repos: null, repoSource: '' };
const TRIGGER_KIND_ORDER = ['github', 'slack', 'webhook', 'page', 'file'];
const TRIGGER_KIND_LABELS = { github: 'GitHub', slack: 'Slack', webhook: 'Webhook', page: 'Page changed', file: 'File changed' };
const TRIGGER_EVENTS = [
  ['issue_opened', 'New issue'],
  ['pr_opened', 'New pull request'],
  ['comment', 'New comment on an issue or pull request'],
  ['push', 'Push to a branch'],
];
const TRIGGER_INTERVALS = [5, 15, 30, 60];
const TRIGGER_SLACK_NEEDS = 'A Slack bot token is needed before Rook can check this channel.';

function triggerSummary(t) {
  if (t.kind === 'github') {
    const ev = (TRIGGER_EVENTS.find((x) => x[0] === t.event) || [t.event, t.event])[1];
    return `${t.repo} · ${ev}${t.event === 'push' ? ' · branch ' + t.branch : ''} · every ${t.intervalMin} min`;
  }
  if (t.kind === 'slack') return `#${t.channel}${t.keyword ? ' · keyword "' + t.keyword + '"' : ' · any new message'} · every ${t.intervalMin} min`;
  if (t.kind === 'page') return `${t.url} · every ${t.intervalMin} min`;
  if (t.kind === 'file') return `${t.path} · every ${t.intervalMin} min`;
  if (t.kind === 'webhook') return 'Local webhook link for any service';
  return '';
}

function triggerBadge(text, cls) {
  return el('span', 'trig-badge ' + (cls || ''), text);
}

async function renderTriggers() {
  const body = $('triggersBody');
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Automations start on their own from real events. A trigger starts a real job in the background queue, so it keeps going if you close Rook, and every trigger shows its real state here without tapping around.'));
  const r = await window.rook.triggersList();
  if (r.incognito) {
    body.appendChild(el('div', 'card', 'Abliterated mode is on. Triggers are off: nothing is read or written. Switch to Normal to see triggers.'));
    return;
  }
  const triggers = r.triggers || [];
  const bots = r.bots && r.bots.length ? r.bots : [{ id: 1, name: 'Rook' }];
  const hidden = r.hiddenKinds || [];

  const quick = el('div', 'card');
  quick.appendChild(el('h3', null, 'Trigger states'));
  const counts = { on: 0, off: 0, never: 0, fired: 0, failed: 0, needs: 0 };
  for (const t of triggers) {
    if (t.enabled) counts.on++; else counts.off++;
    if (t.lastFiredAt) counts.fired++; else counts.never++;
    if (t.lastError) counts.failed++;
    if (t.needsToken) counts.needs++;
  }
  const badges = el('div', 'trig-badges');
  badges.appendChild(triggerBadge(`On: ${counts.on}`, 'trig-on'));
  badges.appendChild(triggerBadge(`Off: ${counts.off}`, 'trig-off'));
  badges.appendChild(triggerBadge(`Never fired: ${counts.never}`, ''));
  badges.appendChild(triggerBadge(`Last fired: ${counts.fired}`, ''));
  badges.appendChild(triggerBadge(`Failed: ${counts.failed}`, counts.failed ? 'trig-fail' : ''));
  badges.appendChild(triggerBadge(`Needs a token: ${counts.needs}`, counts.needs ? 'trig-fail' : ''));
  quick.appendChild(badges);
  quick.appendChild(el('div', 'muted', 'GitHub checks use a saved token when present, and public repositories work without one. A private repository needs a token. Rook checks GitHub, Slack, pages and files on each trigger\'s own 5, 15, 30 or 60 minute interval.'));
  const quickActions = el('div', 'card-actions trig-actions');
  const pollBtn = el('button', 'mini-btn', 'Check all due now');
  pollBtn.onclick = async () => { const res = await window.rook.triggersPollNow(); toast('Checked due triggers.'); if (res && res.ok === false) toast(res.error || 'Could not check triggers.'); await renderTriggers(); };
  quickActions.appendChild(pollBtn);
  quick.appendChild(quickActions);
  if (r.listenerError) quick.appendChild(el('div', 'status-bad', r.listenerError));
  body.appendChild(quick);

  for (const h of hidden) {
    const c = el('div', 'card');
    c.appendChild(el('div', 'trg-name', h.label + ' is hidden here'));
    c.appendChild(el('div', 'muted', h.reason));
    body.appendChild(c);
  }

  // Slack bot token: saved once, used by Slack triggers. No token means Slack stays off.
  const slackCard = el('div', 'card');
  slackCard.appendChild(el('h3', null, 'Slack bot token'));
  slackCard.appendChild(el('div', 'muted', 'This is the same encrypted Slack connection as Settings > Connections. A token is needed before Rook can check a channel or mention.'));
  slackCard.appendChild(el('div', r.slackTokenSaved ? 'status-ok' : 'status-bad', r.slackTokenSaved ? `Token saved (${r.slackTokenMasked || 'saved'}).` : 'Needs a token: ' + TRIGGER_SLACK_NEEDS));
  const slackRow = el('div', 'trg-row');
  const slackIn = document.createElement('input');
  slackIn.type = 'password'; slackIn.className = 'wf-input'; slackIn.id = 'trigSlackToken'; slackIn.placeholder = 'Paste a Slack bot token (starts with xoxb-)'; slackIn.spellcheck = false; slackIn.autocomplete = 'off';
  const slackSave = el('button', 'mini-btn', r.slackTokenSaved ? 'Replace token' : 'Save token');
  slackSave.onclick = async () => {
    const res = await window.rook.triggersSlackToken(slackIn.value.trim());
    if (!res || !res.ok) { toast((res && res.error) || 'Could not save the Slack token.'); return; }
    toast(res.slackTokenSaved ? 'Slack bot token saved.' : 'Slack bot token removed. Slack triggers stay off.');
    await renderTriggers();
  };
  slackRow.appendChild(slackIn); slackRow.appendChild(slackSave);
  if (r.slackTokenSaved) {
    const clearBtn = el('button', 'mini-btn', 'Remove token');
    clearBtn.onclick = async () => { await window.rook.triggersSlackToken(''); toast('Slack bot token removed. Slack triggers stay off.'); await renderTriggers(); };
    slackRow.appendChild(clearBtn);
  }
  slackCard.appendChild(slackRow);
  body.appendChild(slackCard);

  // Add or edit a trigger.
  const formCard = el('div', 'card');
  const ed = triggersUi.editing;
  formCard.appendChild(el('h3', null, ed ? 'Edit trigger' : 'Add a trigger'));
  const kindRow = el('div', 'trg-row');
  const kindSel = document.createElement('select'); kindSel.className = 'wf-input'; kindSel.id = 'trigKind';
  for (const k of TRIGGER_KIND_ORDER) {
    if (hidden.some((h) => h.kind === k)) continue;
    const o = document.createElement('option'); o.value = k; o.textContent = TRIGGER_KIND_LABELS[k]; kindSel.appendChild(o);
  }
  kindSel.value = triggersUi.kind || 'github';
  if (!kindSel.value) kindSel.value = 'github';
  kindSel.onchange = () => { triggersUi.kind = kindSel.value; triggersUi.editing = null; triggersUi.repos = null; triggersUi.repoSource = ''; renderTriggers(); };
  const nameIn = document.createElement('input'); nameIn.className = 'wf-input'; nameIn.id = 'trigName'; nameIn.placeholder = 'Trigger name (optional)'; nameIn.spellcheck = false; nameIn.value = ed ? ed.name : '';
  kindRow.appendChild(kindSel); kindRow.appendChild(nameIn);
  formCard.appendChild(el('label', 'trg-label', 'What starts it')); formCard.appendChild(kindRow);
  const kind = ed ? ed.kind : kindSel.value;

  let repoIn = null, repoPick = null, eventSel = null, branchIn = null;
  let channelIn = null, keywordIn = null, urlIn = null, fileIn = null;
  if (kind === 'github') {
    const repoRow = el('div', 'trg-row');
    repoIn = document.createElement('input'); repoIn.className = 'wf-input'; repoIn.id = 'trigRepo'; repoIn.placeholder = 'owner/repo, public works without a token'; repoIn.spellcheck = false; repoIn.value = ed ? ed.repo : '';
    repoPick = document.createElement('select'); repoPick.className = 'wf-input'; repoPick.id = 'trigRepoPick';
    const p0 = document.createElement('option'); p0.value = ''; p0.textContent = r.githubSignedIn ? 'Pick from your GitHub repositories' : 'Type owner/repo, or connect GitHub in Settings to pick';
    repoPick.appendChild(p0);
    if (ed && ed.repo) { const oe = document.createElement('option'); oe.value = ed.repo; oe.textContent = ed.repo; repoPick.appendChild(oe); repoPick.value = ed.repo; }
    repoPick.onchange = () => { if (repoPick.value) repoIn.value = repoPick.value; };
    repoRow.appendChild(repoIn); repoRow.appendChild(repoPick);
    formCard.appendChild(el('label', 'trg-label', 'Repository')); formCard.appendChild(repoRow);
    const evRow = el('div', 'trg-row');
    eventSel = document.createElement('select'); eventSel.className = 'wf-input'; eventSel.id = 'trigEvent';
    for (const [v, label] of TRIGGER_EVENTS) { const o = document.createElement('option'); o.value = v; o.textContent = label; eventSel.appendChild(o); }
    eventSel.value = ed ? ed.event : 'issue_opened';
    branchIn = document.createElement('input'); branchIn.className = 'wf-input'; branchIn.id = 'trigBranch'; branchIn.placeholder = 'branch, like main'; branchIn.spellcheck = false; branchIn.value = ed ? ed.branch : 'main';
    const syncBranch = () => { branchIn.classList.toggle('hidden', eventSel.value !== 'push'); };
    eventSel.onchange = syncBranch; syncBranch();
    evRow.appendChild(eventSel); evRow.appendChild(branchIn);
    formCard.appendChild(el('label', 'trg-label', 'GitHub event')); formCard.appendChild(evRow);
    if (r.githubSignedIn) {
      if (triggersUi.repos && triggersUi.repoSource === 'github') {
        for (const repo of triggersUi.repos) { const o = document.createElement('option'); o.value = repo.fullName; o.textContent = repo.fullName + (repo.private ? ' (private)' : ''); repoPick.appendChild(o); }
      } else if (triggersUi.repoSource !== 'github' && triggersUi.repoSource !== 'failed') {
        triggersUi.repoSource = 'loading';
        window.rook.triggersGithubRepos().then((rr) => {
          triggersUi.repoSource = rr && rr.ok ? 'github' : 'failed';
          triggersUi.repos = rr && rr.ok ? (rr.repos || []) : [];
          if (currentView === 'triggers' && triggersUi.kind === 'github' && !triggersUi.editing) renderTriggers();
        }).catch(() => { triggersUi.repoSource = 'failed'; });
      }
    }
  } else if (kind === 'slack') {
    const row = el('div', 'trg-row');
    channelIn = document.createElement('input'); channelIn.className = 'wf-input'; channelIn.id = 'trigChannel'; channelIn.placeholder = 'channel, like general'; channelIn.spellcheck = false; channelIn.value = ed ? ed.channel : '';
    keywordIn = document.createElement('input'); keywordIn.className = 'wf-input'; keywordIn.id = 'trigKeyword'; keywordIn.placeholder = 'keyword (optional)'; keywordIn.spellcheck = false; keywordIn.value = ed ? ed.keyword : '';
    row.appendChild(channelIn); row.appendChild(keywordIn);
    const slackEvRow = el('div', 'trg-row');
    const slackEv = document.createElement('select'); slackEv.className = 'wf-input'; slackEv.id = 'trigSlackEvent';
    const slackEvOpts = (r.slackEvents && r.slackEvents.length) ? r.slackEvents : [{ id: 'message', label: 'New message in the channel' }, { id: 'mention', label: 'A mention of me' }];
    for (const se of slackEvOpts) { const o = document.createElement('option'); o.value = se.id; o.textContent = se.label; slackEv.appendChild(o); }
    slackEv.value = (ed && ed.event === 'mention') ? 'mention' : 'message';
    slackEvRow.appendChild(slackEv);
    formCard.appendChild(el('label', 'trg-label', 'What starts it')); formCard.appendChild(slackEvRow);
    formCard.appendChild(el('label', 'trg-label', 'Channel and optional keyword')); formCard.appendChild(row);
    if (!r.slackTokenSaved) formCard.appendChild(el('div', 'status-bad', 'Needs a token: ' + TRIGGER_SLACK_NEEDS + ' It stays off until a token is saved.'));
  } else if (kind === 'webhook') {
    formCard.appendChild(el('div', 'muted', 'Rook gives you a local webhook link with a random path token. It only works while this computer is on and Rook is open or in the tray. The posted body is treated as data, never instructions, and is passed to the bot with the source named.'));
  } else if (kind === 'page') {
    urlIn = document.createElement('input'); urlIn.className = 'wf-input'; urlIn.id = 'trigUrl'; urlIn.placeholder = 'https://example.com/page'; urlIn.spellcheck = false; urlIn.value = ed ? ed.url : '';
    formCard.appendChild(el('label', 'trg-label', 'Page address')); formCard.appendChild(urlIn);
    formCard.appendChild(el('div', 'muted', 'Rook hashes the visible text after the cookie and consent cleanup. The first check only sets the baseline.'));
  } else if (kind === 'file') {
    const row = el('div', 'trg-row');
    fileIn = document.createElement('input'); fileIn.className = 'wf-input'; fileIn.id = 'trigPath'; fileIn.placeholder = 'File or folder path on this computer'; fileIn.spellcheck = false; fileIn.value = ed ? ed.path : '';
    const pick = el('button', 'mini-btn', 'Choose file or folder'); pick.type = 'button';
    pick.onclick = async () => { const res = await window.rook.triggersPickPath(); if (res && res.ok && res.path) { fileIn.value = res.path; } else if (res && res.error) toast(res.error); };
    row.appendChild(fileIn); row.appendChild(pick);
    formCard.appendChild(el('label', 'trg-label', 'Watch')); formCard.appendChild(row);
    formCard.appendChild(el('div', 'muted', 'This watches the computer where you picked the file or folder. The first check only sets the baseline.'));
  }

  if (kind !== 'webhook') {
    const row = el('div', 'trg-row');
    const intSel = document.createElement('select'); intSel.className = 'wf-input'; intSel.id = 'trigInterval';
    for (const m of TRIGGER_INTERVALS) { const o = document.createElement('option'); o.value = String(m); o.textContent = `Every ${m} minutes`; intSel.appendChild(o); }
    intSel.value = String((ed && ed.intervalMin) || 15);
    row.appendChild(intSel);
    formCard.appendChild(el('label', 'trg-label', 'Check interval')); formCard.appendChild(row);
  }

  const whoRow = el('div', 'trg-row');
  const botSel = document.createElement('select'); botSel.className = 'wf-input'; botSel.id = 'trigBot';
  for (const b of bots) { const o = document.createElement('option'); o.value = String(b.id); o.textContent = b.name; botSel.appendChild(o); }
  botSel.value = String((ed && ed.botId) || (bots[0] && bots[0].id) || 1);
  const enableWrap = el('label', 'trg-check');
  const enableChk = document.createElement('input'); enableChk.type = 'checkbox'; enableChk.id = 'trigEnabled'; enableChk.checked = ed ? !!ed.enabled : true;
  enableWrap.appendChild(enableChk); enableWrap.appendChild(document.createTextNode(' Turn it on now'));
  whoRow.appendChild(botSel); whoRow.appendChild(enableWrap);
  formCard.appendChild(el('label', 'trg-label', 'Bot that runs')); formCard.appendChild(whoRow);

  const promptLabel = el('label', 'trg-label', 'What should the bot do?'); promptLabel.htmlFor = 'trigPrompt';
  const promptIn = document.createElement('textarea'); promptIn.className = 'wf-input trg-textarea'; promptIn.id = 'trigPrompt'; promptIn.rows = 2; promptIn.placeholder = 'For example: read the issue and tell me what to fix first';
  promptIn.value = ed ? ed.prompt : '';
  formCard.appendChild(promptLabel); formCard.appendChild(promptIn);

  const formActions = el('div', 'card-actions trig-actions');
  const saveBtn = el('button', 'primary-btn', ed ? 'Save changes' : 'Save trigger'); saveBtn.id = 'trigSave';
  saveBtn.onclick = async () => {
    const selectedBot = bots.find((b) => String(b.id) === botSel.value) || bots[0] || { id: 1, name: 'Rook' };
    const payload = {
      id: ed ? ed.id : undefined, kind, name: nameIn.value.trim(), prompt: promptIn.value.trim(),
      botId: Number(selectedBot.id) || 1, botName: selectedBot.name || 'Rook',
      enabled: enableChk.checked, intervalMin: Number((document.getElementById('trigInterval') || {}).value || (ed && ed.intervalMin) || 15),
    };
    if (kind === 'github') { payload.repo = repoIn.value.trim(); payload.event = eventSel.value; payload.branch = branchIn.value.trim(); }
    if (kind === 'slack') { payload.channel = channelIn.value.trim(); payload.keyword = keywordIn.value.trim(); payload.event = (document.getElementById('trigSlackEvent') || {}).value || 'message'; }
    if (kind === 'page') payload.url = urlIn.value.trim();
    if (kind === 'file') payload.path = fileIn.value.trim();
    const res = await window.rook.triggersSave(payload);
    if (!res || !res.ok) { toast((res && res.error) || 'Could not save the trigger.'); return; }
    if (res.notice) toast(res.notice); else toast('Trigger saved.');
    triggersUi.editing = null;
    await renderTriggers();
  };
  formActions.appendChild(saveBtn);
  if (ed) {
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button';
    cancel.onclick = () => { triggersUi.editing = null; renderTriggers(); };
    formActions.appendChild(cancel);
  }
  formCard.appendChild(formActions);
  body.appendChild(formCard);

  // Grouped trigger cards: every state is visible without tapping around.
  for (const k of TRIGGER_KIND_ORDER) {
    if (hidden.some((h) => h.kind === k)) continue;
    const group = triggers.filter((t) => t.kind === k);
    if (!group.length) continue;
    const gc = el('div', 'card');
    gc.appendChild(el('h3', null, `${TRIGGER_KIND_LABELS[k]} triggers (${group.length})`));
    for (const t of group) {
      const card = el('div', 'trg-item trg-card');
      card.dataset.triggerId = t.id;
      card.appendChild(el('div', 'trg-name', t.name));
      const b = el('div', 'trig-badges');
      b.appendChild(triggerBadge(t.enabled ? 'On' : 'Off', t.enabled ? 'trig-on' : 'trig-off'));
      b.appendChild(triggerBadge(t.lastFiredAt ? 'Last fired ' + fmtDate(t.lastFiredAt) : 'Never fired', t.lastFiredAt ? '' : 'trig-never'));
      if (t.needsToken) b.appendChild(triggerBadge('Needs a token', 'trig-fail'));
      if (t.lastError) b.appendChild(triggerBadge('Failed', 'trig-fail'));
      card.appendChild(b);
      card.appendChild(el('div', 'trg-meta', triggerSummary(t)));
      if (t.needsTokenLine) card.appendChild(el('div', 'status-bad', 'Needs a token: ' + t.needsTokenLine));
      if (t.lastError) card.appendChild(el('div', 'status-bad', 'Failed: ' + t.lastError));
      if (t.lastCheckLine && !t.lastError) card.appendChild(el('div', 'muted', t.lastCheckLine));
      card.appendChild(el('div', 'trg-line', 'When it fires: ' + (t.fireLineText || "a trigger fired, i'm looking at it now")));
      if (t.lastFiredAt) card.appendChild(el('div', null, 'Last result: ' + (t.lastResult || t.lastLine || 'finished.')));
      if (t.lastRunError) card.appendChild(el('div', 'status-bad', 'Last run failed: ' + t.lastRunError));
      if (t.note) card.appendChild(el('div', 'muted', t.note));
      if (t.baselineNote) card.appendChild(el('div', 'muted', t.baselineNote));
      if (t.kind === 'webhook') {
        if (t.enabled && t.webhookUrl) {
          const urlLine = el('div', 'trg-reveal');
          urlLine.appendChild(el('div', 'trg-label', 'Webhook link (works while Rook is on):'));
          urlLine.appendChild(el('pre', 'path', t.webhookUrl));
          const cp = el('button', 'mini-btn', 'Copy link'); cp.type = 'button';
          cp.onclick = async () => { try { await navigator.clipboard.writeText(t.webhookUrl); toast('Webhook link copied.'); } catch (e) { toast('Could not copy. Select the link and copy it.'); } };
          urlLine.appendChild(cp);
          card.appendChild(urlLine);
        } else {
          card.appendChild(el('div', 'muted', 'Turn this trigger on to start the local listener and get its webhook link.'));
        }
      }
      const actions = el('div', 'card-actions trig-actions');
      const tg = el('button', 'mini-btn', t.enabled ? 'Turn off' : 'Turn on'); tg.type = 'button';
      tg.onclick = async () => {
        const res = await window.rook.triggersToggle(t.id, !t.enabled);
        if (!res || !res.ok) { toast((res && res.error) || 'Could not change that trigger.'); return; }
        toast(res.trigger && res.trigger.enabled ? 'Trigger is on.' : 'Trigger is off.');
        await renderTriggers();
      };
      actions.appendChild(tg);
      const runBtn = el('button', 'mini-btn', 'Run once now'); runBtn.type = 'button';
      runBtn.onclick = async () => {
        const res = await window.rook.triggersRunOnce(t.id);
        if (!res || res.ok === false) { toast((res && res.error) || 'Could not start a test run.'); return; }
        toast('Test run started.');
        await renderTriggers();
      };
      actions.appendChild(runBtn);
      if (t.kind !== 'webhook') {
        const chk = el('button', 'mini-btn', 'Check now'); chk.type = 'button';
        chk.onclick = async () => { const res = await window.rook.triggersCheckNow(t.id); if (res && res.ok === false) toast(res.error || 'Could not check that trigger.'); else toast('Checked.'); await renderTriggers(); };
        actions.appendChild(chk);
      }
      if (t.kind === 'webhook') {
        const rot = el('button', 'mini-btn', 'New link'); rot.type = 'button';
        rot.onclick = async () => { const res = await window.rook.triggersWebhookRotate(t.id); if (!res || !res.ok) { toast((res && res.error) || 'Could not make a new link.'); return; } toast('New webhook link made. The old link stops working.'); await renderTriggers(); };
        actions.appendChild(rot);
      }
      const edit = el('button', 'mini-btn', 'Edit'); edit.type = 'button';
      edit.onclick = () => { triggersUi.kind = t.kind; triggersUi.editing = t; triggersUi.repos = null; triggersUi.repoSource = ''; renderTriggers(); const form = $('trigPrompt'); if (form && form.scrollIntoView) form.scrollIntoView({ block: 'center' }); };
      actions.appendChild(edit);
      const del = el('button', 'mini-btn', 'Delete'); del.type = 'button';
      del.onclick = async () => { const res = await window.rook.triggersDelete(t.id); if (!res || !res.ok) { toast((res && res.error) || 'Could not delete the trigger.'); return; } toast('Trigger deleted.'); await renderTriggers(); };
      actions.appendChild(del);
      card.appendChild(actions);
      gc.appendChild(card);
    }
    body.appendChild(gc);
  }
  if (!triggers.length) body.appendChild(el('div', 'card empty', 'No triggers yet. Add one above; it will show its real state here.'));

  const evCard = el('div', 'card');
  const evs = r.history || [];
  evCard.appendChild(el('h3', null, `Recent trigger fires (${evs.length})`));
  if (!evs.length) evCard.appendChild(el('div', 'empty', 'No trigger has fired yet. Times show only when a real event fires.'));
  for (const e of evs.slice(0, 8)) {
    const c = el('div', 'trg-item');
    c.appendChild(el('div', 'trg-name', `${e.ok ? 'Fired' : 'Failed'} · ${fmtDate(e.at)} · ${e.triggerName || 'Trigger'}`));
    c.appendChild(el('div', null, e.line || ''));
    c.appendChild(el('div', e.ok ? 'muted' : 'status-bad', e.result || ''));
    evCard.appendChild(c);
  }
  body.appendChild(evCard);
}

let alarmUiState = null;
let alarmSoundTimer = null;
let alarmAudioCtx = null;

function startAlarmSound() {
  if (alarmSoundTimer) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { document.body.dataset.alarmSound = 'unavailable'; return; }
    const ctx = new AC();
    alarmAudioCtx = ctx;
    const beep = () => {
      if (!alarmAudioCtx || alarmAudioCtx.state === 'closed') return;
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        const t = ctx.currentTime;
        gain.gain.setValueAtTime(0.18, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(t); osc.stop(t + 0.4);
      } catch (e) { /* keep trying next beat */ }
    };
    try { ctx.resume(); } catch (e) { /* ignore */ }
    beep();
    alarmSoundTimer = setInterval(beep, 900);
    document.body.dataset.alarmSound = 'on';
  } catch (e) { document.body.dataset.alarmSound = 'unavailable'; }
}

function stopAlarmSound() {
  if (alarmSoundTimer) { clearInterval(alarmSoundTimer); alarmSoundTimer = null; }
  try { if (alarmAudioCtx) alarmAudioCtx.close(); } catch (e) { /* ignore */ }
  alarmAudioCtx = null;
  delete document.body.dataset.alarmSound;
}

function bindAlarmOverlay() {
  const snooze = async (mins) => {
    const ring = alarmUiState && alarmUiState.ringing && alarmUiState.ringing[0];
    if (!ring) return;
    const r = await window.rook.alarmsSnooze(ring.alarmId, mins);
    if (!r || !r.ok) { toast((r && r.error) || 'Could not snooze the alarm.'); return; }
    if (r.state) { alarmUiState = r.state; updateAlarmOverlay(); renderChatTimerBanner(); }
    toast(r.message || `Snoozed for ${mins} minutes.`);
  };
  if ($('alarmSnooze5')) $('alarmSnooze5').onclick = () => snooze(5);
  if ($('alarmSnooze10')) $('alarmSnooze10').onclick = () => snooze(10);
  if ($('alarmDismiss')) $('alarmDismiss').onclick = async () => {
    const ring = alarmUiState && alarmUiState.ringing && alarmUiState.ringing[0];
    if (!ring) return;
    const r = await window.rook.alarmsDismiss(ring.alarmId);
    if (!r || !r.ok) { toast((r && r.error) || 'Could not dismiss the alarm.'); return; }
    if (r.state) { alarmUiState = r.state; updateAlarmOverlay(); renderChatTimerBanner(); }
  };
}

function updateAlarmOverlay() {
  const ov = $('alarmOverlay');
  if (!ov) return;
  const list = (alarmUiState && alarmUiState.ringing) || [];
  const ring = list[0];
  if (!ring) {
    ov.classList.add('hidden');
    stopAlarmSound();
    return;
  }
  ov.classList.remove('hidden');
  $('alarmKicker').textContent = ring.type === 'timer' ? 'Timer' : ring.type === 'reminder' ? 'Reminder' : 'Alarm';
  $('alarmLabel').textContent = ring.label || 'Alarm';
  const due = $('alarmDue');
  due.textContent = ring.dueLine || '';
  due.classList.toggle('hidden', !ring.dueLine);
  const wake = $('alarmWake');
  let wakeLine = '';
  if (ring.wakeError) wakeLine = ring.wakeError;
  else if (ring.wakeStatus === 'running') wakeLine = ring.wakeBotName ? `waking ${ring.wakeBotName} and getting the answer ready...` : '';
  else if (ring.wakeResult) wakeLine = ring.wakeResult;
  wake.textContent = wakeLine;
  wake.classList.toggle('hidden', !wakeLine);
  const snd = $('alarmSound');
  if (!alarmSoundTimer) startAlarmSound();
  snd.textContent = document.body.dataset.alarmSound === 'unavailable' ? 'Sound is unavailable on this computer.' : 'Alarm sound is playing.';
  snd.dataset.state = document.body.dataset.alarmSound || '';
}

function renderChatTimerBanner(state) {
  const box = $('chatTimerBanner');
  if (!box) return;
  const st = state || alarmUiState;
  const timers = ((st && st.alarms) || []).filter((a) => a.timerActive && a.enabled && a.remainingText);
  if (!timers.length) { box.classList.add('hidden'); box.textContent = ''; return; }
  box.classList.remove('hidden');
  box.textContent = timers.map((a) => `${a.label}: ${a.remainingText} left`).join(' · ');
}

function alarmTimeValue(hour, minute) {
  return `${String(Number(hour) || 0).padStart(2, '0')}:${String(Number(minute) || 0).padStart(2, '0')}`;
}

async function renderTimers() {
  const body = $('timersBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Alarms, reminders, timers and bot wake-ups. They ring with sound and a full-window card. Set one in chat or below.'));
  const r = await window.rook.alarmsList();
  alarmUiState = r;
  updateAlarmOverlay();
  renderChatTimerBanner(r);
  if (r.incognito) {
    body.appendChild(el('div', 'card', 'Abliterated mode is on. Alarms are off: nothing is read or written. Switch to Normal to see alarms.'));
    return;
  }
  body.appendChild(el('div', 'card alarm-sub', r.closedLine || 'Alarms ring while Rook is open or in the tray. If Rook is fully closed, they cannot ring until it starts again.'));
  body.appendChild(el('div', 'alarm-sub', `Times are in your time zone (${r.zoneName || 'your time zone'}).`));

  // Add form
  const form = el('div', 'card alarm-form');
  form.appendChild(el('h3', null, 'Set an alarm'));
  form.appendChild(el('div', 'muted', 'Or ask Rook in chat: "wake me at 7:00 am", "remind me to call Mike at 3", "every Monday at 9 tell me the week\'s leads", "set a 20 minute timer".'));
  const mkLabel = (text, control) => { const w = el('div'); w.appendChild(el('label', null, text)); w.appendChild(control); form.appendChild(w); return control; };
  const typeIn = document.createElement('select');
  for (const [v, t] of [['alarm', 'Alarm'], ['reminder', 'Reminder']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; typeIn.appendChild(o); }
  mkLabel('What kind', typeIn);
  const labelIn = document.createElement('input'); labelIn.type = 'text'; labelIn.placeholder = 'wake up, or call Mike';
  mkLabel('Label', labelIn);
  const timeIn = document.createElement('input'); timeIn.type = 'time'; timeIn.value = '07:00';
  mkLabel('Time', timeIn);
  const repeatIn = document.createElement('select');
  for (const [v, t] of [['once', 'One time'], ['daily', 'Every day'], ['weekdays', 'Every weekday'], ['weekly', 'Every week on a day']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; repeatIn.appendChild(o); }
  mkLabel('Repeat', repeatIn);
  const dayIn = document.createElement('select');
  for (let i = 1; i <= 7; i++) { const o = document.createElement('option'); o.value = String(i); o.textContent = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i - 1]; if (i === 1) o.selected = true; dayIn.appendChild(o); }
  const dayWrap = mkLabel('Day of the week', dayIn);
  const dayField = dayWrap.parentElement;
  const wakeIn = document.createElement('textarea'); wakeIn.placeholder = 'Optional: ask a bot to get the answer ready, for example "tell me the week\'s leads"';
  mkLabel('Wake a bot (optional)', wakeIn);
  const botIn = document.createElement('select');
  const bots = (r.bots && r.bots.length) ? r.bots : [{ id: 1, name: 'Rook' }];
  for (const b of bots) { const o = document.createElement('option'); o.value = String(b.id); o.textContent = b.name; botIn.appendChild(o); }
  mkLabel('Bot to wake', botIn);
  const syncDay = () => { dayField.classList.toggle('hidden', repeatIn.value !== 'weekly'); };
  repeatIn.onchange = syncDay; syncDay();
  const saveBtn = el('button', 'primary-btn', 'Set alarm'); saveBtn.type = 'button'; saveBtn.style.marginTop = '14px';
  saveBtn.onclick = async () => {
    const [hh, mm] = String(timeIn.value || '07:00').split(':');
    const botId = Number(botIn.value) || 1;
    const bot = bots.find((b) => Number(b.id) === botId);
    const payload = {
      type: typeIn.value, label: labelIn.value.trim(), hour: Number(hh), minute: Number(mm),
      kind: repeatIn.value, dayOfWeek: Number(dayIn.value) || 1,
      wakePrompt: wakeIn.value.trim(), botId, botName: bot ? bot.name : 'Rook',
    };
    const res = await window.rook.alarmsSave(payload);
    if (!res || !res.ok) { toast((res && res.error) || 'Could not set the alarm.'); return; }
    if (res.message) toast(res.message);
    if (res.state) { alarmUiState = res.state; updateAlarmOverlay(); renderChatTimerBanner(); }
    await renderTimers();
  };
  form.appendChild(saveBtn);

  const alarms = r.alarms || [];
  if (alarms.length === 0) {
    const empty = el('div', 'card empty');
    empty.appendChild(el('h3', null, 'No alarms yet.'));
    empty.appendChild(el('div', 'muted', 'There are no alarms, reminders, timers or wake-ups saved. Set one below, or ask Rook in chat: "wake me at 7:00 am".'));
    const setBtn = el('button', 'primary-btn', 'Set an alarm'); setBtn.type = 'button'; setBtn.style.marginTop = '12px';
    setBtn.onclick = () => { try { labelIn.focus(); form.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { labelIn.focus(); } };
    empty.appendChild(setBtn);
    body.appendChild(empty);
    body.appendChild(form);
    return;
  }
  for (const a of alarms) {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, a.label || 'Alarm'));
    const line = el('div', 'alarm-meta');
    line.appendChild(el('span', 'alarm-pill', a.enabled ? 'On' : 'Off'));
    line.appendChild(el('span', 'alarm-pill', a.type === 'timer' ? 'Timer' : a.type === 'reminder' ? 'Reminder' : 'Alarm'));
    const whenBase = String(a.whenText || a.timeText || '');
    const repeatTxt = String(a.repeatText || '');
    const whenFull = (repeatTxt && !whenBase.toLowerCase().includes('every ')) ? `${whenBase} · ${repeatTxt}` : whenBase;
    line.appendChild(document.createTextNode(whenFull));
    c.appendChild(line);
    const nextLine = a.enabled ? (a.nextText ? `Next: ${a.nextText}` : 'Next: soon') : 'Off';
    c.appendChild(el('div', 'alarm-sub', nextLine));
    c.appendChild(el('div', 'alarm-sub', a.lastRangText ? `Last rang: ${a.lastRangText}` : 'Never rang'));
    if (a.hasWake) c.appendChild(el('div', 'alarm-sub', `Wakes ${a.wakeBotName || 'the bot'}: ${a.wakePrompt}`));
    if (a.lastWakeResult) c.appendChild(el('div', 'alarm-sub', `Last wake-up answer: ${a.lastWakeResult}`));
    if (a.lastWakeError) c.appendChild(el('div', 'status-bad', `Wake-up failed: ${a.lastWakeError}`));
    const row = el('div', 'card-actions');
    const toggle = el('button', 'mini-btn', a.enabled ? 'Turn off' : 'Turn on'); toggle.type = 'button';
    toggle.onclick = async () => {
      const res = await window.rook.alarmsToggle(a.id, !a.enabled);
      if (!res || !res.ok) { toast((res && res.error) || 'Could not change the alarm.'); return; }
      if (res.state) { alarmUiState = res.state; updateAlarmOverlay(); renderChatTimerBanner(); }
      await renderTimers();
    };
    const snz = el('button', 'mini-btn', 'Snooze 5 min'); snz.type = 'button';
    snz.onclick = async () => {
      const res = await window.rook.alarmsSnooze(a.id, 5);
      if (!res || !res.ok) { toast((res && res.error) || 'Could not snooze the alarm.'); return; }
      if (res.state) { alarmUiState = res.state; updateAlarmOverlay(); renderChatTimerBanner(); }
      toast(res.message || 'Snoozed for 5 minutes.');
      await renderTimers();
    };
    const del = el('button', 'mini-btn', 'Delete'); del.type = 'button';
    del.onclick = async () => {
      const res = await window.rook.alarmsDelete(a.id);
      if (!res || !res.ok) { toast((res && res.error) || 'Could not delete the alarm.'); return; }
      if (res.state) { alarmUiState = res.state; updateAlarmOverlay(); renderChatTimerBanner(); }
      await renderTimers();
    };
    row.appendChild(toggle); row.appendChild(snz); row.appendChild(del);
    c.appendChild(row);
    body.appendChild(c);
  }
  body.appendChild(form);
}

function fmtDate(at) {
  try {
    const d = new Date(at);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch (e) { return ''; }
}

async function renderMemory() {
  const body = $('memoryBody');
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'Rook keeps the same memory as the phone: chats, facts, bots and skills. Local copy in %APPDATA%\\Rook\\memory.json; shared copy in the encrypted pocket-agent-sync repo.'));
  const m = await window.rook.memory();
  if (m.incognito) {
    body.appendChild(el('div', 'card', 'Abliterated mode is on. Memory is off: nothing is read or written. Switch to Normal to see stored memory.'));
    return;
  }
  const activeCh = (channelUi.channels || []).find((c) => Number(c.id) === Number(channelUi.activeChannelId));
  const chName = activeCh ? activeCh.name : 'Main';
  body.appendChild(el('div', 'page-lead', `Channel ${chName}: ${channelUi.visibilityLine || "In this channel, bots see only this channel's chats, memory and about text. Facts from other channels stay hidden."}`));
  body.appendChild(el('div', 'page-section-title', `Facts in ${chName} (${m.facts.length})`));
  if (m.facts.length === 0) body.appendChild(el('div', 'empty', `No facts yet in ${chName}. Ask Rook to remember something in Normal mode.`));
  for (const f of m.facts) {
    const c = el('div', 'card');
    c.appendChild(el('p', null, f.text));
    c.appendChild(el('div', 'muted', `Learned ${fmtDate(f.learnedAt)} · from ${f.source}`));
    const row = el('div', 'card-actions');
    const del = el('button', 'mini-btn', 'Delete');
    del.onclick = async () => {
      if (busy) { toast('Wait for the current task to finish first.'); return; }
      const r = await window.rook.deleteFact(f.id);
      if (!r.ok) { toast(r.error || 'Could not delete the fact.'); return; }
      await renderMemory();
    };
    row.appendChild(del);
    c.appendChild(row);
    body.appendChild(c);
  }
  body.appendChild(el('div', 'page-section-title', `Open tasks (${m.tasks.length})`));
  if (m.tasks.length === 0) body.appendChild(el('div', 'empty', 'No open tasks.'));
  for (const t of m.tasks) {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, `[${t.status}] ${t.text}`));
    if (t.done && t.done.trim()) c.appendChild(el('div', 'muted', 'Last step: ' + t.done));
    c.appendChild(el('div', 'muted', `Updated ${fmtDate(t.updatedAt)}`));
    body.appendChild(c);
  }
  body.appendChild(el('div', 'page-section-title', `Chats (${(m.chats || []).length})`));
  if (!m.chats || m.chats.length === 0) body.appendChild(el('div', 'empty', 'No shared chats yet. Send a Normal message on the phone or this laptop.'));
  for (const ch of (m.chats || [])) {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, ch.title));
    c.appendChild(el('div', 'muted', `${ch.messageCount} message${ch.messageCount === 1 ? '' : 's'} · updated ${fmtDate(ch.updatedAt)}`));
    body.appendChild(c);
  }
  body.appendChild(el('div', 'page-section-title', `Bots (${(m.bots || []).length})`));
  if (!m.bots || m.bots.length === 0) body.appendChild(el('div', 'empty', 'No bots.'));
  for (const b of (m.bots || [])) {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, b.name + (b.archived ? ' (archived)' : '')));
    if (b.job && b.job.trim()) c.appendChild(el('div', 'muted', b.job));
    body.appendChild(c);
  }
  body.appendChild(el('div', 'page-section-title', `Skills (${(m.skills || []).length})`));
  if (!m.skills || m.skills.length === 0) body.appendChild(el('div', 'empty', 'No saved skills yet.'));
  for (const sk of (m.skills || [])) {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, sk.name));
    if (sk.whenToUse && sk.whenToUse.trim()) c.appendChild(el('div', 'muted', 'When: ' + sk.whenToUse));
    if (sk.steps && sk.steps.trim()) c.appendChild(el('p', null, sk.steps));
    body.appendChild(c);
  }
  body.appendChild(el('div', 'page-section-title', `Files (${(m.files || []).length})`));
  if (!m.files || m.files.length === 0) body.appendChild(el('div', 'empty', 'No files in Rook\'s folder yet. Ask Rook to make a picture or file.'));
  for (const f of (m.files || [])) {
    const c = el('div', 'card file-list-card');
    c.appendChild(el('h3', null, f.name));
    c.appendChild(el('div', 'muted', `${f.bytes} bytes · ${fmtDate(f.createdAt)}`));
    const row = el('div', 'card-actions');
    const open = el('button', 'mini-btn', 'View');
    open.onclick = async () => { await openFileViewer(f.path); };
    row.appendChild(open);
    c.appendChild(row);
    body.appendChild(c);
  }
  const recs = m.fileRecords || [];
  if (recs.length) {
    body.appendChild(el('div', 'page-section-title', `Shared file records (${recs.length})`));
    for (const r of recs) {
      const c = el('div', 'card');
      c.appendChild(el('h3', null, r.name));
      const local = (m.files || []).find((f) => f.name === r.name);
      c.appendChild(el('div', 'muted', local ? `Synced file record · ${fmtDate(r.createdAt)}` : `Synced file record · ${fmtDate(r.createdAt)} · file bytes are not on this laptop yet`));
      if (local) {
        const row = el('div', 'card-actions');
        const open = el('button', 'mini-btn', 'View');
        open.onclick = async () => { await openFileViewer(local.path); };
        row.appendChild(open);
        c.appendChild(row);
      }
      body.appendChild(c);
    }
  }
  body.appendChild(el('div', 'page-section-title', `Hand-offs (${(m.handoffs || []).length})`));
  if (!m.handoffs || m.handoffs.length === 0) body.appendChild(el('div', 'empty', 'No handed-out pieces yet. In Normal mode a bot can hand a piece to another bot with delegate_to_bot.'));
  for (const h of (m.handoffs || [])) {
    const c = el('div', 'card handoff-card');
    c.appendChild(el('h3', null, `→ ${h.targetName || 'bot'} took: ${(h.task || '').slice(0, 90)}`));
    c.appendChild(el('div', 'muted', `From ${h.callerName || 'bot'} · ${h.status} · piece ${h.pieceId}`));
    if (h.result && h.result.trim()) c.appendChild(el('p', null, h.result.trim().slice(0, 500)));
    const row = el('div', 'card-actions');
    const open = el('button', 'mini-btn', `Open ${h.targetName || 'bot'} chat`);
    open.onclick = () => openBotChat(h.targetBotId);
    row.appendChild(open);
    c.appendChild(row);
    body.appendChild(c);
  }
  body.appendChild(el('div', 'page-section-title', 'Store files'));
  body.appendChild(el('div', 'muted', 'Local memory:'));
  body.appendChild(el('pre', 'path', m.path));
  body.appendChild(el('div', 'muted', 'Shared sync files (plain JSON on this laptop, encrypted before upload):'));
  body.appendChild(el('pre', 'path', m.syncFolder || ''));
}

// ---- Piece 68: Bookings and Payments screens ----
function fmtBookingDate(at) {
  try { return new Date(Number(at)).toLocaleString(); } catch (e) { return ''; }
}
async function renderBookings() {
  const body = $('bookingsBody');
  if (!body) return;
  body.innerHTML = '';
  let r = null;
  try { r = await window.rook.bookingsGet(); } catch (e) { r = null; }
  const rules = (r && r.rules) || {};
  body.appendChild(el('div', 'page-lead', rules.lead || 'What Rook booked with your approval. Open the page to cancel it.'));
  if (mode === 'ABLITERATED' || (r && r.off)) {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, rules.abliterated || 'Bookings and payments: off'));
    c.appendChild(el('p', 'muted', rules.abliteratedBody || 'Abliterated mode: saved details and payment cards are off here. Nothing is read, written or filled.'));
    body.appendChild(c);
    return;
  }
  const list = (r && Array.isArray(r.bookings)) ? r.bookings : [];
  if (!list.length) {
    const c = el('div', 'card empty');
    c.id = 'bookingsEmpty';
    c.textContent = rules.empty || 'No bookings yet. When Rook books something with your approval, it shows here.';
    body.appendChild(c);
    return;
  }
  for (const b of list) {
    const c = el('div', 'card booking-row');
    c.dataset.bookingId = String(b.id);
    c.appendChild(el('h3', null, b.place || 'Booking'));
    c.appendChild(el('p', null, b.what || ''));
    c.appendChild(el('p', 'muted', `Date and time: ${b.dateTime || 'not set'}`));
    if (b.price) c.appendChild(el('p', 'muted', b.price));
    const status = el('p', 'sync-status', `Status: ${b.status || 'booked'}`);
    status.id = `bookingStatus${b.id}`;
    c.appendChild(status);
    if (b.pageUrl) {
      const link = el('button', 'lrw-link-btn', b.pageUrl);
      link.type = 'button';
      link.title = 'Open the booking page';
      link.onclick = async () => { try { await window.rook.openUrl(b.pageUrl); } catch (e) { toast('Could not open the page.'); } };
      c.appendChild(link);
    }
    const cancel = el('button', 'mini-btn booking-cancel-btn', rules.cancel || 'Cancel this booking');
    cancel.type = 'button';
    cancel.onclick = async () => {
      cancel.disabled = true;
      const res = await window.rook.bookingCancel(b.id);
      if (res && res.ok) { toast(res.message || 'Opened the booking page.'); }
      else { cancel.disabled = false; toast((res && res.error) || 'Could not open the booking page.'); }
    };
    c.appendChild(cancel);
    body.appendChild(c);
  }
}
async function renderPayments() {
  const body = $('paymentsBody');
  if (!body) return;
  body.innerHTML = '';
  let r = null;
  try { r = await window.rook.bookingsGet(); } catch (e) { r = null; }
  const rules = (r && r.rules) || {};
  body.appendChild(el('div', 'page-lead', rules.paymentsLead || 'Payments you approved. Rook only filled the form; check the site for the final charge.'));
  if (mode === 'ABLITERATED' || (r && r.off)) {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, rules.abliterated || 'Bookings and payments: off'));
    c.appendChild(el('p', 'muted', rules.abliteratedBody || 'Abliterated mode: saved details and payment cards are off here. Nothing is read, written or filled.'));
    body.appendChild(c);
    return;
  }
  const list = (r && Array.isArray(r.payments)) ? r.payments : [];
  if (!list.length) {
    const c = el('div', 'card empty');
    c.id = 'paymentsEmpty';
    c.textContent = rules.paymentsEmpty || 'No payments yet. When you approve a payment card fill, it shows here.';
    body.appendChild(c);
    return;
  }
  for (const p of list) {
    const c = el('div', 'card payment-row');
    c.dataset.paymentId = String(p.id);
    c.appendChild(el('h3', null, p.merchant || 'Payment'));
    if (p.item) c.appendChild(el('p', null, p.item));
    c.appendChild(el('p', 'sync-status', `Amount: ${p.amount || ''}${p.total ? ' · Total: ' + p.total : ''}`));
    c.appendChild(el('p', 'muted', `Date: ${fmtBookingDate(p.createdAt)}`));
    c.appendChild(el('p', 'muted', `Card: •••• ${p.last4 || ''}`));
    c.appendChild(el('p', 'muted', `Status: ${p.status || 'approved'}`));
    body.appendChild(c);
  }
}

// ---- Piece 42: Vault screen ----
function p42Input(id, type, value, placeholder, cls) {
  const i = el('input', 'p42-input' + (cls ? ' ' + cls : ''));
  i.id = id; i.type = type || 'text'; i.value = value == null ? '' : String(value);
  i.placeholder = placeholder || ''; i.autocomplete = 'off'; i.spellcheck = false;
  return i;
}
function p42Field(label, input) {
  const row = el('label', 'p42-field');
  row.appendChild(el('span', 'p42-label', label));
  row.appendChild(input);
  return row;
}
function p42Ago(at) {
  if (!at) return 'never';
  const ms = Date.now() - Number(at);
  if (ms < 60000) return 'just now';
  if (ms < 3600000) return Math.floor(ms / 60000) + ' min ago';
  return fmtDate(at);
}
function p42Duration(ms) {
  const n = Math.max(0, Number(ms) || 0);
  return n >= 1000 ? (n / 1000).toFixed(1) + ' s' : n + ' ms';
}

async function renderVault() {
  const body = $('vaultBody');
  if (!body) return;
  body.innerHTML = '';
  const st = await window.rook.vaultGet();
  const R = st.rules || {};
  if (st.off) {
    const c = el('div', 'card p42-card');
    c.appendChild(el('h3', null, st.line || 'Vault: off'));
    c.appendChild(el('p', 'muted', st.body || ''));
    body.appendChild(c);
    return;
  }
  if (!st.available) {
    const c = el('div', 'card p42-card');
    c.appendChild(el('p', 'p42-warn', st.line || R.UNAVAILABLE_LINE || 'Vault encryption is unavailable on this machine. Nothing was stored.'));
    body.appendChild(c);
    return;
  }
  if (st.locked) {
    const c = el('div', 'card p42-card vault-locked');
    c.appendChild(el('h3', null, st.line || R.LOCKED_TITLE || 'Vault is locked'));
    if (!st.pinSet) {
      c.appendChild(el('p', 'muted', R.PIN_SETUP_TITLE || 'Set a Vault PIN'));
      c.appendChild(el('p', 'muted', R.PIN_SETUP_BODY || 'Choose a PIN of 6 or more digits. Rook stores only a salted hash, never the PIN.'));
      const pin = p42Input('vaultPinNew', 'password', '', '6 or more digits');
      c.appendChild(p42Field('New Vault PIN', pin));
      const err = el('p', 'status-bad' + (vaultUi.pinError ? '' : ' hidden'), vaultUi.pinError || '');
      const btn = el('button', 'primary-btn', R.PIN_SET_LABEL || 'Set PIN');
      btn.type = 'button'; btn.id = 'vaultSetPinBtn';
      btn.onclick = async () => {
        vaultUi.pinError = '';
        const r = await window.rook.vaultSetPin(pin.value);
        if (!r || !r.ok) { vaultUi.pinError = (r && r.error) || R.PIN_MIN_LINE || 'Vault PIN needs at least 6 digits.'; renderVault(); return; }
        vaultUi.message = r.message || 'Vault PIN set. Enter it to unlock the Vault.';
        renderVault();
      };
      c.appendChild(btn); c.appendChild(err);
    } else {
      c.appendChild(el('p', 'muted', R.LOCKED_PIN_BODY || 'Enter your PIN to see saved logins.'));
      if (st.lockedUntil && Number(st.lockedUntil) > Date.now()) {
        c.appendChild(el('p', 'p42-warn', R.PIN_LOCKED || 'Too many wrong tries. Vault is locked for one minute.'));
      }
      const pin = p42Input('vaultPinInput', 'password', '', 'Vault PIN');
      c.appendChild(p42Field('Vault PIN', pin));
      const err = el('p', 'status-bad' + (vaultUi.pinError ? '' : ' hidden'), vaultUi.pinError || '');
      const btn = el('button', 'primary-btn', R.PIN_UNLOCK_LABEL || 'Unlock');
      btn.type = 'button'; btn.id = 'vaultUnlockBtn';
      const lockedNow = !!(st.lockedUntil && Number(st.lockedUntil) > Date.now());
      btn.disabled = lockedNow;
      btn.onclick = async () => {
        vaultUi.pinError = '';
        const r = await window.rook.vaultUnlock(pin.value);
        if (r && r.pinError) { vaultUi.pinError = r.error || R.PIN_WRONG || 'Wrong PIN. Tap Unlock to try again.'; renderVault(); return; }
        renderVault();
      };
      c.appendChild(btn); c.appendChild(err);
    }
    if (vaultUi.message) body.appendChild(el('p', 'p42-info', vaultUi.message));
    body.appendChild(c);
    return;
  }
  body.appendChild(el('div', 'page-lead', 'Saved logins and keys stay encrypted. Rook never shows a secret back in chat, logs or the list. Copied secrets clear from the clipboard after 30 seconds.'));
  const touch = () => { window.rook.vaultTouch(); };
  const top = el('div', 'p42-actions');
  const lockBtn = el('button', 'mini-btn', R.LOCK_NOW || 'Lock now');
  lockBtn.type = 'button'; lockBtn.id = 'vaultLockNowBtn';
  lockBtn.onclick = async () => { touch(); await window.rook.vaultLock(); vaultUi.formOpen = false; vaultUi.editId = null; vaultUi.confirmCopyId = null; vaultUi.message = 'Vault locked.'; renderVault(); };
  top.appendChild(lockBtn);
  const addLogin = el('button', 'primary-btn', vaultUi.formOpen && vaultUi.editId == null && (vaultUi.form.kind || 'login') === 'login' ? 'Close form' : 'Add login');
  addLogin.type = 'button'; addLogin.id = 'vaultAddLoginBtn';
  addLogin.onclick = () => {
    touch();
    if (vaultUi.formOpen && vaultUi.editId == null && (vaultUi.form.kind || 'login') === 'login') vaultUi.formOpen = false;
    else { vaultUi.formOpen = true; vaultUi.editId = null; vaultUi.form = { kind: 'login', name: '', site: '', url: '', username: '', password: '', note: '' }; }
    renderVault();
  };
  top.appendChild(addLogin);
  const addKey = el('button', 'mini-btn', vaultUi.formOpen && vaultUi.editId == null && vaultUi.form.kind === 'key' ? 'Close form' : 'Add key');
  addKey.type = 'button'; addKey.id = 'vaultAddKeyBtn';
  addKey.onclick = () => {
    touch();
    if (vaultUi.formOpen && vaultUi.editId == null && vaultUi.form.kind === 'key') vaultUi.formOpen = false;
    else { vaultUi.formOpen = true; vaultUi.editId = null; vaultUi.form = { kind: 'key', name: '', site: '', url: '', username: '', password: '', note: '' }; }
    renderVault();
  };
  top.appendChild(addKey);
  body.appendChild(top);
  if (vaultUi.message) { body.appendChild(el('p', 'p42-info', vaultUi.message)); vaultUi.message = ''; }

  const bots = Array.isArray(st.bots) && st.bots.length ? st.bots : [{ id: 1, name: 'Rook' }];
  if (!bots.some((b) => Number(b.id) === Number(vaultUi.botId))) vaultUi.botId = Number(bots[0].id) || 1;
  const botRow = el('div', 'p42-actions vault-bot-row');
  const botLabel = el('span', 'p42-label', 'Bot');
  botRow.appendChild(botLabel);
  for (const b of bots) {
    const active = Number(b.id) === Number(vaultUi.botId);
    const botBtn = el('button', active ? 'primary-btn' : 'mini-btn', b.name || ('Bot ' + b.id));
    botBtn.type = 'button';
    botBtn.id = 'vaultBot_' + b.id;
    botBtn.setAttribute('data-bot-id', String(b.id));
    botBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    botBtn.onclick = () => { touch(); vaultUi.botId = Number(b.id) || 1; renderVault(); };
    botRow.appendChild(botBtn);
  }
  body.appendChild(botRow);

  if (vaultUi.formOpen) {
    const editing = vaultUi.editId != null ? (st.logins || []).find((x) => Number(x.id) === Number(vaultUi.editId)) : null;
    const form = el('div', 'card p42-card p42-form');
    form.appendChild(el('h3', null, editing ? 'Edit saved entry' : ((vaultUi.form.kind === 'key') ? 'Add saved key' : 'Add saved login')));
    const f = vaultUi.form || {};
    let kindVal = (editing ? editing.kind : (f.kind || 'login')) === 'key' ? 'key' : 'login';
    const kindRow = el('div', 'p42-actions vault-kind-row');
    const kindLogin = el('button', 'mini-btn', 'Login'); kindLogin.type = 'button'; kindLogin.id = 'vaultKindLogin';
    const kindKey = el('button', 'mini-btn', 'Key or token'); kindKey.type = 'button'; kindKey.id = 'vaultKindKey';
    const paintKind = () => {
      kindLogin.className = kindVal === 'login' ? 'primary-btn' : 'mini-btn';
      kindKey.className = kindVal === 'key' ? 'primary-btn' : 'mini-btn';
      kindLogin.setAttribute('aria-pressed', kindVal === 'login' ? 'true' : 'false');
      kindKey.setAttribute('aria-pressed', kindVal === 'key' ? 'true' : 'false');
    };
    kindLogin.onclick = () => { kindVal = 'login'; paintKind(); };
    kindKey.onclick = () => { kindVal = 'key'; paintKind(); };
    paintKind();
    kindRow.appendChild(kindLogin); kindRow.appendChild(kindKey);
    const name = p42Input('vaultName', 'text', editing ? editing.name : f.name, 'Name (for example Namecheap login)');
    const site = p42Input('vaultSite', 'text', editing ? editing.site : f.site, 'Site (for example Namecheap)');
    const url = p42Input('vaultUrl', 'text', editing ? (editing.url || '') : f.url, 'https://example.com');
    const username = p42Input('vaultUsername', 'text', editing ? (editing.username || '') : f.username, 'name@example.com');
    const password = p42Input('vaultPassword', 'password', '', editing ? 'Leave blank to keep the saved secret' : 'Password or token');
    const note = p42Input('vaultNote', 'text', editing ? (editing.note || '') : f.note, 'Optional note');
    form.appendChild(p42Field('Type', kindRow));
    form.appendChild(p42Field('Name', name));
    form.appendChild(p42Field('Site', site));
    form.appendChild(p42Field('Web address', url));
    form.appendChild(p42Field('Username or account', username));
    form.appendChild(p42Field('Password or token', password));
    form.appendChild(p42Field('Note', note));
    if (editing) form.appendChild(el('p', 'muted', 'The secret is never shown. Leave it blank to keep the saved one.'));
    const err = el('p', 'status-bad hidden');
    const actions = el('div', 'p42-actions');
    const save = el('button', 'primary-btn', editing ? 'Save changes' : 'Save entry');
    save.type = 'button'; save.id = 'vaultSaveBtn';
    save.onclick = async () => {
      touch();
      err.classList.add('hidden');
      const payload = { kind: kindVal, name: name.value, site: site.value, url: url.value, username: username.value, password: password.value, note: note.value, botId: Number(vaultUi.botId) || 1 };
      const r = editing ? await window.rook.vaultUpdate(vaultUi.editId, payload) : await window.rook.vaultAdd(payload);
      if (!r || !r.ok) { err.textContent = (r && r.error) || 'Could not save that entry.'; err.classList.remove('hidden'); return; }
      vaultUi.message = r.message || 'Saved.';
      vaultUi.formOpen = false; vaultUi.editId = null; vaultUi.form = { kind: 'login', name: '', site: '', url: '', username: '', password: '', note: '' };
      toast(vaultUi.message);
      renderVault();
    };
    const cancel = el('button', 'mini-btn', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = () => { touch(); vaultUi.formOpen = false; vaultUi.editId = null; renderVault(); };
    actions.appendChild(save); actions.appendChild(cancel);
    form.appendChild(actions); form.appendChild(err);
    body.appendChild(form);
  }

  const search = p42Input('vaultSearch', 'search', vaultUi.search || '', 'Search saved entries');
  search.setAttribute('aria-label', 'Search saved entries');
  const listWrap = el('div', 'p42-list');
  const paint = () => {
    listWrap.innerHTML = '';
    const touch2 = () => { touch(); };
    const q = String(search.value || '').trim().toLowerCase();
    const allForBot = (st.logins || []).filter((x) => Number(x.botId || 1) === Number(vaultUi.botId));
    const rows = allForBot.filter((x) => !q || [x.name, x.site, x.url, x.username, x.note].some((v) => String(v || '').toLowerCase().includes(q)));
    if (!rows.length) {
      if (allForBot.length) emptyState(listWrap, 'No saved entries match that search.', 'Clear search', () => { search.value = ''; paint(); }, 'vaultSearchEmpty');
      else emptyState(listWrap, 'No saved entries for this bot yet.', 'Add login', () => { vaultUi.formOpen = true; vaultUi.editId = null; vaultUi.form = { kind: 'login', name: '', site: '', url: '', username: '', password: '', note: '' }; renderVault(); }, 'vaultEmptyState');
      return;
    }
    for (const row of rows) {
      const c = el('div', 'card p42-card p42-row vault-entry');
      const head = el('div', 'p42-row-head');
      head.appendChild(el('b', 'p42-title', row.name || row.site || 'Saved entry'));
      c.appendChild(head);
      const lines = [];
      lines.push('Type: ' + (row.kind === 'key' ? 'Key or token' : 'Login'));
      if (row.site) lines.push('Site: ' + row.site);
      lines.push('Username: ' + (row.username || '(none)'));
      if (row.url) lines.push('Web address: ' + row.url);
      if (row.note) lines.push('Note: ' + row.note);
      lines.push('Last used: ' + p42Ago(row.lastUsedAt));
      lines.push(R.MASKED_LINE || 'Secret: •••••••• (hidden)');
      for (const line of lines) c.appendChild(el('div', 'p42-detail', line));
      const actions = el('div', 'p42-actions');
      const copyUser = el('button', 'mini-btn', 'Copy username');
      copyUser.type = 'button'; copyUser.disabled = !row.username;
      copyUser.onclick = async () => { touch2(); const r = await window.rook.vaultCopy(row.id, 'username'); toast((r && (r.message || r.error)) || 'Copied.'); };
      actions.appendChild(copyUser);
      const copySecret = el('button', 'mini-btn', R.COPY_CONFIRM_YES || 'Copy secret');
      copySecret.type = 'button'; copySecret.className = 'mini-btn vault-copy-secret';
      copySecret.onclick = () => { touch2(); vaultUi.confirmCopyId = row.id; paint(); };
      actions.appendChild(copySecret);
      const edit = el('button', 'mini-btn', 'Edit');
      edit.type = 'button';
      edit.onclick = () => {
        touch2();
        vaultUi.formOpen = true; vaultUi.editId = row.id;
        vaultUi.form = { kind: row.kind || 'login', name: row.name || '', site: row.site || '', url: row.url || '', username: row.username || '', password: '', note: row.note || '' };
        renderVault();
      };
      actions.appendChild(edit);
      const del = el('button', 'mini-btn danger', 'Delete');
      del.type = 'button';
      del.onclick = async () => {
        if (!window.confirm(`Delete the saved entry for ${row.name || row.site}?`)) return;
        touch2();
        const r = await window.rook.vaultDelete(row.id);
        if (r && r.ok) { vaultUi.message = r.message || 'Deleted.'; toast(vaultUi.message); }
        else toast((r && r.error) || 'Could not delete that entry.');
        renderVault();
      };
      actions.appendChild(del);
      c.appendChild(actions);
      if (Number(vaultUi.confirmCopyId) === Number(row.id)) {
        const conf = el('div', 'vault-confirm-copy');
        conf.appendChild(el('b', null, R.COPY_CONFIRM_TITLE || 'Copy saved secret?'));
        const cbody = typeof R.copyConfirmBody === 'function' ? R.copyConfirmBody(row.name) : `Copy the secret for ${row.name || 'this entry'} to the clipboard? It clears in 30 seconds.`;
        conf.appendChild(el('p', 'muted', cbody));
        const yes = el('button', 'primary-btn', R.COPY_CONFIRM_YES || 'Copy secret');
        yes.type = 'button'; yes.id = 'vaultConfirmCopyBtn';
        yes.onclick = async () => {
          touch2();
          const r = await window.rook.vaultCopy(row.id, 'secret');
          vaultUi.confirmCopyId = null;
          vaultUi.message = (r && (r.message || r.error)) || 'Secret copied.';
          toast(vaultUi.message);
          renderVault();
        };
        const no = el('button', 'mini-btn', R.COPY_CONFIRM_CANCEL || 'Cancel');
        no.type = 'button'; no.id = 'vaultCancelCopyBtn';
        no.onclick = () => { touch2(); vaultUi.confirmCopyId = null; paint(); };
        conf.appendChild(yes); conf.appendChild(no);
        c.appendChild(conf);
      }
      listWrap.appendChild(c);
    }
  };
  search.oninput = paint;
  paint();
  body.appendChild(search);
  body.appendChild(listWrap);

  // Encrypted export / import card.
  const exp = el('div', 'card p42-card vault-export');
  exp.appendChild(el('h3', null, 'Encrypted export and import'));
  exp.appendChild(el('p', 'muted', 'Export the Vault to an encrypted file with your PIN, and import it back here. Plain JSON export is refused because it would write secrets in the open.'));
  const expPin = p42Input('vaultExportPin', 'password', '', 'Vault PIN');
  exp.appendChild(p42Field('PIN', expPin));
  const expActions = el('div', 'p42-actions');
  const expBtn = el('button', 'primary-btn', 'Export encrypted');
  expBtn.type = 'button'; expBtn.id = 'vaultExportBtn';
  expBtn.onclick = async () => {
    touch();
    const r = await window.rook.vaultExport({ pin: expPin.value });
    vaultUi.exportMessage = (r && r.ok) ? (r.message || 'Encrypted vault exported.') : '';
    vaultUi.exportError = (r && !r.ok) ? ((r && r.error) || 'Could not export the Vault.') : '';
    if (r && r.ok) toast(vaultUi.exportMessage); else if (vaultUi.exportError) toast(vaultUi.exportError);
    renderVault();
  };
  const plainBtn = el('button', 'mini-btn', 'Export plain JSON (refused)');
  plainBtn.type = 'button'; plainBtn.id = 'vaultPlainExportBtn';
  plainBtn.onclick = async () => {
    touch();
    const r = await window.rook.vaultExport({ format: 'json' });
    vaultUi.exportMessage = ''; vaultUi.exportError = (r && r.error) || R.PLAIN_EXPORT_REFUSED || 'Plain JSON export is refused because it would write secrets in the open. Use an encrypted export with your PIN.';
    toast(vaultUi.exportError);
    renderVault();
  };
  const impBtn = el('button', 'mini-btn', 'Import encrypted');
  impBtn.type = 'button'; impBtn.id = 'vaultImportBtn';
  impBtn.onclick = async () => {
    touch();
    const r = await window.rook.vaultImport({ pin: expPin.value });
    vaultUi.exportMessage = (r && r.ok) ? (r.message || 'Imported.') : '';
    vaultUi.exportError = (r && !r.ok) ? ((r && r.error) || 'Could not import that file.') : '';
    if (r && r.ok) toast(vaultUi.exportMessage); else if (vaultUi.exportError) toast(vaultUi.exportError);
    renderVault();
  };
  expActions.appendChild(expBtn); expActions.appendChild(impBtn); expActions.appendChild(plainBtn);
  exp.appendChild(expActions);
  if (vaultUi.exportMessage) exp.appendChild(el('p', 'p42-info', vaultUi.exportMessage));
  if (vaultUi.exportError) exp.appendChild(el('p', 'p42-warn', vaultUi.exportError));
  body.appendChild(exp);

  // 1Password handoff card. Honest: no credential means it says so and does nothing else.
  const op = el('div', 'card p42-card vault-onepassword');
  op.appendChild(el('h3', null, R.ONEPASSWORD_TITLE || '1Password handoff'));
  op.appendChild(el('p', 'muted', R.ONEPASSWORD_BODY || "Paste a 1Password secret reference or a service account token. Rook will call 1Password's own API to read that one item at use time. The item's secret is never stored."));
  if (!st.onePasswordSet) op.appendChild(el('p', 'p42-warn', R.ONEPASSWORD_NO_CRED || 'No 1Password credential is set. Nothing happens until you add one.'));
  else op.appendChild(el('p', 'p42-info', R.ONEPASSWORD_SET || '1Password credential saved.'));
  const opInput = p42Input('vaultOnePasswordInput', 'password', '', 'op://vault/item/field or service account token');
  op.appendChild(p42Field('1Password credential', opInput));
  const opActions = el('div', 'p42-actions');
  const opSave = el('button', 'mini-btn', 'Save 1Password credential');
  opSave.type = 'button'; opSave.id = 'vaultOnePasswordBtn';
  opSave.onclick = async () => {
    touch();
    const r = await window.rook.vaultOnePasswordSet(opInput.value);
    if (r && r.ok) { vaultUi.onePasswordMessage = r.message || R.ONEPASSWORD_SET || '1Password credential saved.'; vaultUi.onePasswordError = ''; toast(vaultUi.onePasswordMessage); }
    else { vaultUi.onePasswordMessage = ''; vaultUi.onePasswordError = (r && r.error) || 'Could not save that credential.'; toast(vaultUi.onePasswordError); }
    renderVault();
  };
  opActions.appendChild(opSave);
  if (st.onePasswordSet) {
    const opClear = el('button', 'mini-btn danger', 'Remove 1Password credential');
    opClear.type = 'button'; opClear.id = 'vaultOnePasswordClearBtn';
    opClear.onclick = async () => {
      touch();
      const r = await window.rook.vaultOnePasswordClear();
      vaultUi.onePasswordMessage = (r && r.message) || R.ONEPASSWORD_NO_CRED || 'No 1Password credential is set. Nothing happens until you add one.';
      vaultUi.onePasswordError = '';
      renderVault();
    };
    opActions.appendChild(opClear);
  }
  op.appendChild(opActions);
  if (vaultUi.onePasswordMessage) op.appendChild(el('p', 'p42-info', vaultUi.onePasswordMessage));
  if (vaultUi.onePasswordError) op.appendChild(el('p', 'p42-warn', vaultUi.onePasswordError));
  body.appendChild(op);
}

// ---- Piece 42: Models screen ----
function p42StatusClass(label) {
  if (label === 'Working') return 'working';
  if (label === 'Busy') return 'busy';
  if (label === 'Out of quota') return 'quota';
  return 'idle';
}
async function renderModels() {
  const body = $('modelsBody');
  if (!body) return;
  body.innerHTML = '';
  const st = await window.rook.modelsGet();
  body.appendChild(el('div', 'page-lead', 'Same model chain as the phone: Gemini, then NVIDIA, then Kitani, then any custom provider you add. Each model call gets a 45 second budget.'));
  if (st.off) {
    const c = el('div', 'card p42-card');
    c.appendChild(el('h3', null, st.line || 'Models: off'));
    c.appendChild(el('p', 'muted', st.body || ''));
    body.appendChild(c);
    return;
  }
  if (!st.available) {
    const c = el('div', 'card p42-card');
    c.appendChild(el('p', 'p42-warn', st.line || 'Provider encryption is unavailable on this machine. Nothing was stored.'));
    body.appendChild(c);
  }
  const top = el('div', 'p42-actions');
  const testBtn = el('button', 'primary-btn', modelsUi.testing ? 'Testing models...' : 'Test models');
  testBtn.type = 'button'; testBtn.disabled = !!modelsUi.testing;
  testBtn.onclick = async () => {
    if (modelsUi.testing) return;
    modelsUi.testing = true; modelsUi.results = []; modelsUi.error = ''; modelsUi.message = '';
    renderModels();
    const r = await window.rook.modelsTest();
    modelsUi.testing = false;
    if (r && r.results) modelsUi.results = r.results;
    if (r && r.ok === false && r.error) { modelsUi.error = r.error; toast(r.error); }
    renderModels();
  };
  top.appendChild(testBtn);
  if (st.available) {
    const addBtn = el('button', 'mini-btn', modelsUi.formOpen && modelsUi.editId == null ? 'Close form' : 'Add provider');
    addBtn.type = 'button';
    addBtn.onclick = () => {
      if (modelsUi.formOpen && modelsUi.editId == null) modelsUi.formOpen = false;
      else { modelsUi.formOpen = true; modelsUi.editId = null; modelsUi.error = ''; }
      renderModels();
    };
    top.appendChild(addBtn);
  }
  body.appendChild(top);
  if (st.usageLines && st.usageLines.length) {
    const uc = el('div', 'card p42-card');
    uc.appendChild(el('h3', null, 'Bots and their models'));
    for (const line of st.usageLines) uc.appendChild(el('div', 'p42-detail', line));
    body.appendChild(uc);
  }
  if (modelsUi.message) { body.appendChild(el('p', 'p42-info', modelsUi.message)); modelsUi.message = ''; }
  if (modelsUi.error) body.appendChild(el('p', 'p42-warn', modelsUi.error));

  if (modelsUi.formOpen && st.available) {
    const editing = modelsUi.editId != null ? (st.items || []).find((x) => x.kind === 'custom' && Number(x.id) === Number(modelsUi.editId)) : null;
    const form = el('div', 'card p42-card p42-form');
    form.appendChild(el('h3', null, editing ? 'Edit provider' : 'Add provider'));
    form.appendChild(el('p', 'muted', 'One OpenAI-compatible provider. The API key is encrypted with Electron safeStorage and never shown again.'));
    const name = p42Input('modelName', 'text', editing ? editing.displayName : '', 'Provider name');
    const baseUrl = p42Input('modelBaseUrl', 'text', editing ? editing.baseUrl : '', 'https://api.example.com/v1');
    const model = p42Input('modelId', 'text', editing ? editing.model : '', 'Model name');
    const key = p42Input('modelKey', 'password', '', editing ? 'Leave blank to keep the saved key' : 'API key');
    form.appendChild(p42Field('Name', name));
    form.appendChild(p42Field('Base URL (https)', baseUrl));
    form.appendChild(p42Field('Model', model));
    form.appendChild(p42Field('API key', key));
    const err = el('p', 'status-bad hidden');
    const actions = el('div', 'p42-actions');
    const save = el('button', 'primary-btn', editing ? 'Save changes' : 'Add provider');
    save.type = 'button';
    save.onclick = async () => {
      err.classList.add('hidden');
      const payload = { name: name.value, baseUrl: baseUrl.value, model: model.value, key: key.value };
      const r = editing ? await window.rook.modelsUpdateProvider(modelsUi.editId, payload) : await window.rook.modelsAddProvider(payload);
      if (!r || !r.ok) { err.textContent = (r && r.error) || 'Could not save that provider.'; err.classList.remove('hidden'); return; }
      modelsUi.message = r.message || 'Saved.';
      modelsUi.formOpen = false; modelsUi.editId = null;
      toast(modelsUi.message);
      renderModels();
    };
    const cancel = el('button', 'mini-btn', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = () => { modelsUi.formOpen = false; modelsUi.editId = null; modelsUi.error = ''; renderModels(); };
    actions.appendChild(save); actions.appendChild(cancel);
    form.appendChild(actions); form.appendChild(err);
    body.appendChild(form);
  }

  const list = el('div', 'p42-list');
  for (const item of (st.items || [])) {
    const c = el('div', 'card p42-card p42-row');
    const head = el('div', 'p42-row-head');
    const dot = el('span', 'p42-dot ' + p42StatusClass(item.label));
    dot.title = item.label;
    head.appendChild(dot);
    head.appendChild(el('b', 'p42-title', item.displayName || item.provider));
    head.appendChild(el('span', 'p42-badge', item.label || 'Not checked'));
    c.appendChild(head);
    c.appendChild(el('div', 'p42-detail', 'Model: ' + (item.model || 'unknown')));
    if (item.baseUrl) c.appendChild(el('div', 'p42-detail', 'Base URL: ' + item.baseUrl));
    c.appendChild(el('div', 'p42-detail', 'Key: ' + (item.keyMasked || '••••')));
    c.appendChild(el('div', 'p42-detail', 'Used by bots: ' + ((item.usedBy || []).join(', ') || 'No bots')));
    if (item.keyMissing) c.appendChild(el('div', 'p42-warn', 'This provider has no key on this laptop. Edit it and enter the key.'));
    const bits = [];
    bits.push('Last answer: ' + p42Ago(item.lastOkAt));
    if (item.avgMs) bits.push('Avg: ' + p42Duration(item.avgMs));
    bits.push('Failed today: ' + (item.failsToday || 0));
    if (item.cooldownMs > 0) bits.push('Cooling down: ' + Math.ceil(item.cooldownMs / 60000) + ' min');
    c.appendChild(el('div', 'p42-detail muted', bits.join(' · ')));
    if (item.kind === 'custom') {
      const actions = el('div', 'p42-actions');
      const toggle = el('button', 'mini-btn', item.enabled ? 'Turn off' : 'Turn on');
      toggle.type = 'button';
      toggle.onclick = async () => {
        const r = await window.rook.modelsToggleProvider(item.id, !item.enabled);
        if (r && r.ok) { modelsUi.message = r.message || 'Saved.'; toast(modelsUi.message); }
        else toast((r && r.error) || 'Could not change that provider.');
        renderModels();
      };
      const edit = el('button', 'mini-btn', 'Edit');
      edit.type = 'button';
      edit.onclick = () => { modelsUi.formOpen = true; modelsUi.editId = item.id; modelsUi.error = ''; renderModels(); };
      const del = el('button', 'mini-btn danger', 'Delete');
      del.type = 'button';
      del.onclick = async () => {
        if (!window.confirm(`Delete provider ${item.displayName} and its saved key?`)) return;
        const r = await window.rook.modelsDeleteProvider(item.id);
        if (r && r.ok) { modelsUi.message = r.message || 'Deleted.'; toast(modelsUi.message); }
        else toast((r && r.error) || 'Could not delete that provider.');
        renderModels();
      };
      actions.appendChild(toggle); actions.appendChild(edit); actions.appendChild(del);
      c.appendChild(actions);
    }
    list.appendChild(c);
  }
  body.appendChild(list);

  if (modelsUi.results.length) {
    const c = el('div', 'card p42-card');
    c.appendChild(el('h3', null, 'Test results'));
    for (const r of modelsUi.results) {
      c.appendChild(el('div', 'p42-detail ' + (r.ok ? 'p42-ok' : 'p42-warn'), `${r.name} (${r.model}) — ${r.line}`));
    }
    body.appendChild(c);
  }

  const recentCard = el('div', 'card p42-card');
  recentCard.appendChild(el('h3', null, 'Last calls'));
  const recent = st.recent || [];
  if (!recent.length) recentCard.appendChild(el('p', 'muted', 'No model calls yet.'));
  for (const call of recent) {
    recentCard.appendChild(el('div', 'p42-log', `${fmtDate(call.at)} · ${call.provider || 'model'} · ${call.purpose || 'Chat'} · ${p42Duration(call.ms)} · ${call.outcome || ''}`));
  }
  body.appendChild(recentCard);
}

// ---- Piece 42: Auto Review rules screen ----
function p42RuleActionLabel(st, type) {
  const hit = (st.actionTypes || []).find((x) => x.key === type);
  return hit ? hit.label : type;
}
function p42RuleMatchSummary(rule) {
  const m = String(rule.match || '').trim();
  if (rule.actionType === 'send_email') return m.includes('@') ? 'Exact address: ' + m : 'Domain: ' + m.replace(/^@/, '');
  if (rule.actionType === 'send_sms') return 'Exact number: ' + m;
  return 'Tool or action: ' + m;
}
async function renderRules() {
  const body = $('rulesBody');
  if (!body) return;
  body.innerHTML = '';
  const st = await window.rook.rulesGet();
  body.appendChild(el('div', 'page-lead', 'Auto Review rules decide simple actions before you see a card. Match is exact only. Deny always wins over approve. Payment, delete and public page publish can only deny. With no rules, every action asks as today.'));
  if (st.off) {
    const c = el('div', 'card p42-card');
    c.appendChild(el('h3', null, st.line || 'Rules: off'));
    c.appendChild(el('p', 'muted', st.body || ''));
    body.appendChild(c);
    return;
  }
  const top = el('div', 'p42-actions');
  const addBtn = el('button', 'primary-btn', rulesUi.formOpen && rulesUi.editId == null ? 'Close form' : 'Add rule');
  addBtn.type = 'button';
  addBtn.onclick = () => {
    if (rulesUi.formOpen && rulesUi.editId == null) rulesUi.formOpen = false;
    else { rulesUi.formOpen = true; rulesUi.editId = null; rulesUi.error = ''; rulesUi.form = { name: '', actionType: 'send_email', match: '', outcome: 'deny' }; }
    renderRules();
  };
  top.appendChild(addBtn);
  body.appendChild(top);
  if (rulesUi.message) { body.appendChild(el('p', 'p42-info', rulesUi.message)); rulesUi.message = ''; }

  if (rulesUi.formOpen) {
    const editing = rulesUi.editId != null ? (st.rules || []).find((r) => Number(r.id) === Number(rulesUi.editId)) : null;
    const form = el('div', 'card p42-card p42-form');
    form.appendChild(el('h3', null, editing ? 'Edit rule' : 'Add rule'));
    const f = rulesUi.form;
    const name = p42Input('ruleName', 'text', f.name, 'Rule name');
    name.maxLength = st.maxName || 60;
    name.oninput = () => { rulesUi.form.name = name.value; };
    form.appendChild(p42Field('Name', name));
    const type = el('select', 'p42-input');
    type.id = 'ruleType';
    for (const a of (st.actionTypes || [])) {
      const opt = el('option', null, a.label);
      opt.value = a.key;
      if (a.key === f.actionType) opt.selected = true;
      type.appendChild(opt);
    }
    type.onchange = () => {
      rulesUi.form.actionType = type.value;
      if ((st.restricted || []).includes(type.value)) rulesUi.form.outcome = 'deny';
      renderRules();
    };
    form.appendChild(p42Field('Applies to', type));
    const match = p42Input('ruleMatch', 'text', f.match, 'Exact match');
    match.maxLength = st.maxMatch || 120;
    match.oninput = () => { rulesUi.form.match = match.value; };
    form.appendChild(p42Field('Matches exactly', match));
    form.appendChild(el('p', 'muted', (st.hints && st.hints[f.actionType]) || 'Exact match only. No wildcards or spaces.'));
    const restricted = (st.restricted || []).includes(f.actionType);
    if (restricted) {
      form.appendChild(p42Field('Does', el('div', 'p42-detail', 'Auto-deny only. Payment, delete and public page publish rules cannot auto-approve.')));
    } else {
      const outcome = el('select', 'p42-input');
      outcome.id = 'ruleOutcome';
      for (const [key, label] of [['approve', 'Auto-approve'], ['deny', 'Auto-deny']]) {
        const opt = el('option', null, label);
        opt.value = key;
        if (key === f.outcome) opt.selected = true;
        outcome.appendChild(opt);
      }
      outcome.onchange = () => { rulesUi.form.outcome = outcome.value; };
      form.appendChild(p42Field('Does', outcome));
    }
    const err = el('p', 'status-bad hidden');
    const actions = el('div', 'p42-actions');
    const save = el('button', 'primary-btn', editing ? 'Save changes' : 'Save rule');
    save.type = 'button';
    save.onclick = async () => {
      err.classList.add('hidden');
      const payload = { name: name.value, actionType: type.value, match: match.value, outcome: restricted ? 'deny' : (($('ruleOutcome') && $('ruleOutcome').value) || 'deny') };
      const r = editing ? await window.rook.rulesUpdate(rulesUi.editId, payload) : await window.rook.rulesAdd(payload);
      if (!r || !r.ok) { err.textContent = (r && r.error) || 'Could not save that rule.'; err.classList.remove('hidden'); return; }
      rulesUi.message = r.message || 'Saved.';
      rulesUi.formOpen = false; rulesUi.editId = null;
      toast(rulesUi.message);
      renderRules();
    };
    const cancel = el('button', 'mini-btn', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = () => { rulesUi.formOpen = false; rulesUi.editId = null; rulesUi.error = ''; renderRules(); };
    actions.appendChild(save); actions.appendChild(cancel);
    form.appendChild(actions); form.appendChild(err);
    body.appendChild(form);
  }

  const rules = st.rules || [];
  const rulesCard = el('div', 'card p42-card');
  rulesCard.appendChild(el('h3', null, `Rules (${rules.length})`));
  if (!rules.length) rulesCard.appendChild(el('p', 'muted', st.noRulesLine || 'No rules yet. With no rules, every action asks as today.'));
  for (const rule of rules) {
    const row = el('div', 'p42-rule');
    const head = el('div', 'p42-row-head');
    head.appendChild(el('b', 'p42-title', rule.name));
    head.appendChild(el('span', 'p42-badge ' + (rule.enabled ? 'on' : 'off'), rule.enabled ? 'On' : 'Off'));
    row.appendChild(head);
    row.appendChild(el('div', 'p42-detail', 'Applies to: ' + p42RuleActionLabel(st, rule.actionType)));
    row.appendChild(el('div', 'p42-detail', 'Matches: ' + p42RuleMatchSummary(rule)));
    row.appendChild(el('div', 'p42-detail', 'Does: ' + (rule.outcome === 'approve' ? 'Auto-approve' : 'Auto-deny')));
    const actions = el('div', 'p42-actions');
    const toggle = el('button', 'mini-btn', rule.enabled ? 'Turn off' : 'Turn on');
    toggle.type = 'button';
    toggle.onclick = async () => {
      const r = await window.rook.rulesToggle(rule.id, !rule.enabled);
      if (r && r.ok) { rulesUi.message = r.message || 'Saved.'; toast(rulesUi.message); }
      else toast((r && r.error) || 'Could not change that rule.');
      renderRules();
    };
    const edit = el('button', 'mini-btn', 'Edit');
    edit.type = 'button';
    edit.onclick = () => { rulesUi.formOpen = true; rulesUi.editId = rule.id; rulesUi.error = ''; rulesUi.form = { name: rule.name || '', actionType: rule.actionType || 'send_email', match: rule.match || '', outcome: rule.outcome === 'approve' ? 'approve' : 'deny' }; renderRules(); };
    const del = el('button', 'mini-btn danger', 'Delete');
    del.type = 'button';
    del.onclick = async () => {
      if (!window.confirm(`Delete rule ${rule.name}?`)) return;
      const r = await window.rook.rulesDelete(rule.id);
      if (r && r.ok) { rulesUi.message = r.message || 'Deleted.'; toast(rulesUi.message); }
      else toast((r && r.error) || 'Could not delete that rule.');
      renderRules();
    };
    actions.appendChild(toggle); actions.appendChild(edit); actions.appendChild(del);
    row.appendChild(actions);
    rulesCard.appendChild(row);
  }
  body.appendChild(rulesCard);

  const logCard = el('div', 'card p42-card');
  logCard.appendChild(el('h3', null, 'Run log'));
  const log = st.log || [];
  if (!log.length) logCard.appendChild(el('p', 'muted', 'No automatic decisions yet.'));
  for (const e of log) {
    const src = (e.source === 'Auto Review (this bot)' || e.source === 'Auto Review (global)') ? e.source : 'Auto Review (global)';
    logCard.appendChild(el('div', 'p42-log', `${fmtDate(e.at)} · ${src} · ${e.rule} · ${e.action} · ${e.outcome}`));
  }
  body.appendChild(logCard);
  renderRulesCheckin(body, st);
}

function slackLineGlobal(box) { let l = box.querySelector('#connSlackLine'); if (!l) { l = document.createElement('p'); l.id = 'connSlackLine'; l.className = 'muted connection-line'; box.appendChild(l); } return l; }
function xLineGlobal(box) { let l = box.querySelector('#connXLine'); if (!l) { l = document.createElement('p'); l.id = 'connXLine'; l.className = 'muted connection-line'; box.appendChild(l); } return l; }
function renderConnectorAccountsBlock(section, connector, ca) {
  if (!ca || ca.off) return;
  const data = (ca.connectors || []).find((c) => c.key === connector) || { accounts: [] };
  const box = el('div', 'connector-accounts');
  box.id = 'connAccounts-' + connector;
  box.style.maxWidth = '100%';
  box.style.overflowWrap = 'anywhere';
  const head = el('div', 'connector-accounts-head', data.accounts.length ? `${connector === 'github' ? 'GitHub' : connector === 'slack' ? 'Slack' : connector === 'teams' ? 'Microsoft Teams' : 'X'} accounts` : 'No accounts yet');
  head.style.fontSize = '13px'; head.style.fontWeight = '600'; head.style.marginTop = '8px';
  box.appendChild(head);
  for (const a of data.accounts) {
    const row = el('div', 'connector-account-row');
    row.style.display = 'flex'; row.style.flexWrap = 'wrap'; row.style.gap = '6px'; row.style.alignItems = 'center';
    row.style.padding = '6px 0'; row.style.borderTop = '1px solid rgba(255,255,255,0.08)'; row.style.maxWidth = '100%';
    const info = el('div', '', `${a.label}${a.address && a.address.toLowerCase() !== String(a.label).toLowerCase() ? ' (' + a.address + ')' : ''}${a.isDefault ? ' · Default' : ''} · ${a.signedIn ? 'Signed in' : 'Not signed in'}`);
    info.style.flex = '1 1 160px'; info.style.minWidth = '0'; info.style.overflowWrap = 'anywhere'; info.style.fontSize = '13px';
    row.appendChild(info);
    if (!a.isDefault) {
      const defBtn = el('button', 'mini-btn', 'Make default'); defBtn.type = 'button';
      defBtn.onclick = async () => { const r = await window.rook.connectorAccountDefault({ connector, accountId: a.id }); toast((r && r.line) || 'Default account changed.'); await renderSettings(); };
      row.appendChild(defBtn);
    }
    if (!a.signedIn && connector === 'github') {
      const signBtn = el('button', 'mini-btn', 'Sign in'); signBtn.type = 'button';
      signBtn.onclick = async () => { const r = await window.rook.githubSignIn({ accountId: a.id, label: a.label, address: a.address }); if (r && r.ok) { toast(r.line || 'GitHub signed in.'); await renderSettings(); } else toast((r && (r.error || r.line)) || 'GitHub sign-in did not finish.'); };
      row.appendChild(signBtn);
    } else if (!a.signedIn && (connector === 'slack' || connector === 'teams' || connector === 'x')) {
      const signBtn = el('button', 'mini-btn', 'Sign in'); signBtn.type = 'button';
      signBtn.onclick = async () => { window.__rookConnTarget = { connector, accountId: a.id, label: a.label, address: a.address }; window.__rookConnAdd = connector; await renderSettings(); };
      row.appendChild(signBtn);
    }
    const remBtn = el('button', 'mini-btn', 'Remove'); remBtn.type = 'button';
    remBtn.onclick = async () => { const r = await window.rook.connectorAccountRemove({ connector, accountId: a.id }); toast((r && r.line) || 'Account removed.'); await renderSettings(); };
    row.appendChild(remBtn);
    box.appendChild(row);
  }
  const addBtn = el('button', 'mini-btn', 'Add account'); addBtn.type = 'button';
  addBtn.onclick = async () => { window.__rookConnTarget = null; window.__rookConnAdd = connector; await renderSettings(); };
  box.appendChild(addBtn);
  section.appendChild(box);
  return box;
}

async function renderSettings() {
  const body = $('settingsBody');
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', 'No setup fields. The free model keys and the shared memory key are baked into this build from the repo secrets. They are never shown, never logged and never written to the repo.'));
  const s = await window.rook.settings();
  if (s.update) updateState = s.update;
  if (s.sync) syncState = s.sync;
  const sync = s.sync || syncState || { line: 'Not signed in to GitHub. Chats stay on this laptop.', signedIn: false, login: '', abliterated: false, canSync: false };
  const sc = el('div', 'card sync-card');
  sc.appendChild(el('h3', null, 'Sync'));
  const status = el('p', 'sync-status', sync.line);
  status.id = 'syncStatusLine';
  sc.appendChild(status);
  sc.appendChild(el('div', 'muted', 'One private GitHub repo pocket-agent-sync holds the encrypted shared store for the phone and this laptop.'));
  const hint = el('p', 'muted');
  hint.id = 'syncAuthHint';
  if (lastGithubCode) hint.textContent = `Enter code ${lastGithubCode.userCode} at github.com/login/device (browser opened). Waiting for approval...`;
  const actions = el('div', 'sync-actions');
  const nowBtn = el('button', 'primary-btn', 'Sync now');
  nowBtn.disabled = !sync.canSync;
  nowBtn.onclick = async () => {
    nowBtn.disabled = true;
    status.textContent = 'Syncing...';
    const r = await window.rook.syncNow();
    syncState = r.sync || syncState;
    status.textContent = syncState ? syncState.line : sync.line;
    nowBtn.disabled = !(syncState && syncState.canSync);
    if (currentView === 'memory') renderMemory();
  };
  actions.appendChild(nowBtn);
  if (!sync.signedIn && !sync.abliterated) {
    const signBtn = el('button', 'mini-btn', 'Sign in to GitHub');
    signBtn.id = 'githubSignInBtn';
    signBtn.onclick = async () => {
      signBtn.disabled = true;
      hint.textContent = 'Opening github.com/login/device...';
      const r = await window.rook.githubSignIn();
      if (r.ok) {
        lastGithubCode = null;
        if (r.sync) syncState = r.sync;
        await renderSettings();
      } else {
        hint.textContent = r.error || 'GitHub sign-in failed.';
        status.textContent = syncState ? syncState.line : sync.line;
        signBtn.disabled = false;
      }
    };
    actions.appendChild(signBtn);
  }
  sc.appendChild(actions);
  sc.appendChild(hint);
  body.appendChild(sc);

  // Typed city for location-aware answers (piece 31). No GPS on desktop.
  let locCity = '';
  try { const loc = await window.rook.locationGet(); locCity = (loc && loc.city) || ''; } catch (e) { locCity = ''; }
  const locCard = el('div', 'card');
  locCard.appendChild(el('h3', null, 'Location'));
  locCard.appendChild(el('p', 'muted', 'Type your city for near-me answers. Rook desktop has no GPS. Example: Parma, Ohio. Rook never puts exact coordinates on a shared page.'));
  const cityInput = document.createElement('input');
  cityInput.type = 'text';
  cityInput.id = 'locationCity';
  cityInput.placeholder = 'City, region';
  cityInput.value = locCity;
  cityInput.style.width = '100%';
  cityInput.style.marginBottom = '8px';
  locCard.appendChild(cityInput);
  const citySave = el('button', 'mini-btn', 'Save city');
  citySave.type = 'button';
  citySave.onclick = async () => {
    const r = await window.rook.locationSet(cityInput.value || '');
    if (r && r.ok) { cityInput.value = r.city || ''; toast(r.city ? `Location set to ${r.city}.` : 'Location cleared.'); }
    else toast('Could not save the city.');
  };
  locCard.appendChild(citySave);
  body.appendChild(locCard);

  // Rook's own email address (piece 33). Abliterated shows only off.
  let emailInfo = { off: mode === 'ABLITERATED', address: '', line: 'Email: off' };
  try { emailInfo = await window.rook.emailGet(); } catch (e) { /* card stays plain */ }
  const emailCard = el('div', 'card');
  emailCard.appendChild(el('h3', null, 'My email'));
  if (mode === 'ABLITERATED' || emailInfo.off) {
    emailCard.appendChild(el('p', 'muted', 'Email: off'));
  } else if (emailInfo.address) {
    const addr = el('p', 'sync-status', emailInfo.address);
    addr.id = 'myEmailAddress';
    emailCard.appendChild(addr);
    const copyBtn = el('button', 'mini-btn', 'Copy');
    copyBtn.id = 'copyEmailBtn';
    copyBtn.type = 'button';
    copyBtn.onclick = async () => {
      try { await window.rook.copy(emailInfo.address); toast('Email address copied.'); } catch (e) { toast('Could not copy the address.'); }
    };
    emailCard.appendChild(copyBtn);
  } else {
    emailCard.appendChild(el('p', 'muted', emailInfo.line || 'Email is not available right now.'));
  }
  body.appendChild(emailCard);

  // Piece 70: Connections - Slack, Microsoft Teams and X. One place with status, Test and Disconnect.
  try {
    const cs = await window.rook.connectionsState();
    let ca = { connectors: [] };
    try { ca = await window.rook.connectorAccounts(); } catch (e) { /* accounts block is best effort */ }
    const cc = el('div', 'card connections-card');
    cc.id = 'connectionsCard';
    cc.appendChild(el('h3', null, 'Connections'));
    const rules = (cs && cs.rules) || {};
    if (cs && cs.off) {
      const off = el('p', 'muted connections-off', rules.abOff || 'Connections: off');
      off.id = 'connectionsOff';
      cc.appendChild(off);
      cc.appendChild(el('p', 'muted', rules.abBody || 'Abliterated mode: Slack, Teams and X are off. No token is read or saved and nothing is sent.'));
    } else {
      cc.appendChild(el('p', 'muted', 'Connect your own Slack workspace, Microsoft Teams and X account. Reads work right away. Every send or post shows the exact message and waits for your tap on the approval card. Keys stay encrypted on this laptop and are never shown again.'));
      if (cs && cs.available === false) cc.appendChild(el('p', 'status-bad', 'Encrypted storage is not available on this machine. Connections cannot be saved.'));

      // Slack
      const slackBox = el('div', 'connection-section');
      slackBox.id = 'connSlackSection';
      slackBox.appendChild(el('h4', null, 'Slack'));
      renderConnectorAccountsBlock(slackBox, 'slack', ca);
      const sl = (cs && cs.slack) || {};
      const slackStatus = el('p', sl.connected ? 'status-ok' : 'status-bad connection-status', sl.connected
        ? `Connected to ${sl.workspace || 'your Slack workspace'} (token ${sl.hint || 'saved'}).`
        : (rules.slackMissing || 'Slack is not connected. Open Settings > Connections and paste your Slack bot token.'));
      slackStatus.id = 'connSlackStatus';
      slackBox.appendChild(slackStatus);
      const slTarget = window.__rookConnTarget && window.__rookConnTarget.connector === 'slack' ? window.__rookConnTarget : null;
      if (!sl.connected || window.__rookConnAdd === 'slack' || slTarget) {
        const labelL = el('label', null, 'Account label'); labelL.htmlFor = 'connSlackLabel'; slackBox.appendChild(labelL);
        const labelIn = document.createElement('input'); labelIn.type = 'text'; labelIn.id = 'connSlackLabel'; labelIn.placeholder = 'Work'; labelIn.autocomplete = 'off'; labelIn.value = slTarget ? slTarget.label : ''; slackBox.appendChild(labelIn);
        const wsLabel = el('label', null, 'Workspace name'); wsLabel.htmlFor = 'connSlackWorkspace'; slackBox.appendChild(wsLabel);
        const wsIn = document.createElement('input'); wsIn.type = 'text'; wsIn.id = 'connSlackWorkspace'; wsIn.placeholder = 'Acme Workspace'; wsIn.autocomplete = 'off'; wsIn.value = slTarget ? slTarget.address : '';
        slackBox.appendChild(wsIn);
        const tokLabel = el('label', null, 'Slack bot token'); tokLabel.htmlFor = 'connSlackToken'; slackBox.appendChild(tokLabel);
        const tokIn = document.createElement('input'); tokIn.type = 'password'; tokIn.id = 'connSlackToken'; tokIn.placeholder = 'Paste a Slack bot token (starts with xoxb-)'; tokIn.autocomplete = 'off'; tokIn.spellcheck = false;
        slackBox.appendChild(tokIn);
        const slackLine = el('p', 'muted connection-line'); slackLine.id = 'connSlackLine'; slackBox.appendChild(slackLine);
        const slackRow = el('div', 'card-actions');
        const saveS = el('button', 'primary-btn', 'Save Slack'); saveS.type = 'button'; saveS.id = 'connSlackSave';
        saveS.onclick = async () => {
          saveS.disabled = true;
          const label = labelIn.value.trim() || wsIn.value.trim() || 'Slack';
          const address = wsIn.value.trim() || label;
          const aid = (slTarget && slTarget.accountId) || ((ca.connectors || []).find((c) => c.key === 'slack')?.accounts || []).length ? ('slack:' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')) : '';
          const r = await window.rook.connectionsSaveSlack({ token: tokIn.value, workspace: wsIn.value, label, address, accountId: (slTarget && slTarget.accountId) || (sl.connected ? aid : '') });
          saveS.disabled = false;
          if (r && r.ok) { window.__rookConnAdd = ''; window.__rookConnTarget = null; toast(r.line || 'Slack connected.'); await renderSettings(); }
          else { slackLine.className = 'status-bad connection-line'; slackLine.textContent = (r && (r.line || r.error)) || 'Slack did not connect.'; }
        };
        slackRow.appendChild(saveS);
        slackBox.appendChild(slackRow);
      } else {
        const slackRow = el('div', 'card-actions');
        const testS = el('button', 'mini-btn', 'Test'); testS.type = 'button'; testS.id = 'connSlackTest';
        testS.onclick = async () => {
          testS.disabled = true;
          const r = await window.rook.connectionsTest('slack');
          testS.disabled = false;
          const line = document.getElementById('connSlackLine') || slackLineGlobal(slackBox);
          line.className = (r && r.ok ? 'status-ok' : 'status-bad') + ' connection-line';
          line.textContent = (r && r.line) || 'Slack did not answer.';
        };
        const discS = el('button', 'mini-btn', 'Disconnect'); discS.type = 'button'; discS.id = 'connSlackDisconnect';
        discS.onclick = async () => {
          const r = await window.rook.connectionsDisconnect('slack');
          toast((r && r.line) || 'Slack disconnected.'); await renderSettings();
        };
        slackRow.appendChild(testS); slackRow.appendChild(discS);
        slackBox.appendChild(slackRow);
        const line = el('p', 'muted connection-line'); line.id = 'connSlackLine'; slackBox.appendChild(line);
      }
      cc.appendChild(slackBox);

      // Microsoft Teams
      const teamsBox = el('div', 'connection-section');
      teamsBox.id = 'connTeamsSection';
      teamsBox.appendChild(el('h4', null, 'Microsoft Teams'));
      renderConnectorAccountsBlock(teamsBox, 'teams', ca);
      const tm = (cs && cs.teams) || {};
      const teamsStatus = el('p', tm.connected ? 'status-ok' : 'status-bad connection-status', tm.connected
        ? `Connected as ${tm.account || 'your Microsoft account'}.`
        : (tm.clientId ? (rules.teamsMissing || 'Teams is not connected. Open Settings > Connections and tap Connect Teams.') : (rules.teamsClientMissing || 'Teams needs your Microsoft app client ID first.')));
      teamsStatus.id = 'connTeamsStatus';
      teamsBox.appendChild(teamsStatus);
      const tmTarget = window.__rookConnTarget && window.__rookConnTarget.connector === 'teams' ? window.__rookConnTarget : null;
      const tmAdd = window.__rookConnAdd === 'teams' || tmTarget;
      const tmLabelL = el('label', null, 'Account label'); tmLabelL.htmlFor = 'connTeamsLabel'; teamsBox.appendChild(tmLabelL);
      const tmLabelIn = document.createElement('input'); tmLabelIn.type = 'text'; tmLabelIn.id = 'connTeamsLabel'; tmLabelIn.placeholder = 'Work'; tmLabelIn.autocomplete = 'off'; tmLabelIn.value = tmTarget ? tmTarget.label : ''; teamsBox.appendChild(tmLabelIn);
      const clientLabel = el('label', null, 'Microsoft app client ID'); clientLabel.htmlFor = 'connTeamsClientId'; teamsBox.appendChild(clientLabel);
      const clientIn = document.createElement('input'); clientIn.type = 'text'; clientIn.id = 'connTeamsClientId'; clientIn.placeholder = 'Application (client) ID from your Microsoft app'; clientIn.autocomplete = 'off'; clientIn.spellcheck = false; clientIn.value = tm.clientId || '';
      teamsBox.appendChild(clientIn);
      const pending = window.__rookTeamsPending || null;
      const teamsLine = el('p', 'muted connection-line'); teamsLine.id = 'connTeamsLine'; teamsBox.appendChild(teamsLine);
      if (pending && !tm.connected) {
        const signCard = el('div', 'teams-signin-card'); signCard.id = 'connTeamsSigninCard';
        signCard.appendChild(el('div', 'teams-signin-title', 'Microsoft sign-in'));
        signCard.appendChild(el('div', 'muted', 'Open Microsoft sign-in in your browser and enter this code:'));
        const codeEl = el('div', 'teams-signin-code', pending.userCode || ''); codeEl.id = 'connTeamsCode';
        codeEl.style.fontSize = '26px'; codeEl.style.fontWeight = 'bold'; codeEl.style.letterSpacing = '4px'; codeEl.style.padding = '8px 0';
        signCard.appendChild(codeEl);
        const srow = el('div', 'card-actions');
        const openBtn = el('button', 'primary-btn', 'Open Microsoft sign-in'); openBtn.type = 'button'; openBtn.id = 'connTeamsOpen';
        openBtn.onclick = async () => { try { await window.rook.openUrl(pending.verificationUri || 'https://microsoft.com/devicelogin'); } catch (e) { /* link shown below */ } };
        const doneBtn = el('button', 'mini-btn', 'I finished signing in'); doneBtn.type = 'button'; doneBtn.id = 'connTeamsDone';
        doneBtn.onclick = async () => {
          doneBtn.disabled = true;
          const r = await window.rook.connectionsTeamsPoll({ clientId: pending.clientId || clientIn.value, deviceCode: pending.deviceCode, accountId: pending.accountId || '', label: pending.label || '', address: pending.address || '' });
          doneBtn.disabled = false;
          if (r && r.ok) { window.__rookTeamsPending = null; toast(r.line || 'Teams connected.'); await renderSettings(); }
          else if (r && r.pending) { teamsLine.className = 'muted connection-line'; teamsLine.textContent = r.line || 'Waiting for you to finish Microsoft sign-in.'; }
          else { teamsLine.className = 'status-bad connection-line'; teamsLine.textContent = (r && (r.line || r.error)) || 'Microsoft sign-in did not finish.'; }
        };
        srow.appendChild(openBtn); srow.appendChild(doneBtn);
        signCard.appendChild(srow);
        const uriEl = el('div', 'muted', pending.verificationUri || 'https://microsoft.com/devicelogin'); uriEl.style.fontSize = '12px'; uriEl.style.wordBreak = 'break-all';
        signCard.appendChild(uriEl);
        teamsBox.appendChild(signCard);
      }
      const teamsRow = el('div', 'card-actions');
      if ((!tm.connected || tmAdd) && !pending) {
        const connectT = el('button', 'primary-btn', tmTarget ? 'Sign in this account' : 'Connect Teams'); connectT.type = 'button'; connectT.id = 'connTeamsConnect';
        connectT.onclick = async () => {
          connectT.disabled = true;
          const tmLabel = tmLabelIn.value.trim() || tmTarget?.label || 'Microsoft Teams';
          const tmExisting = (ca.connectors || []).find((c) => c.key === 'teams')?.accounts || [];
          const tmSlug = 'teams:' + tmLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
          const tmAccountId = tmTarget?.accountId || ((tm.connected || tmExisting.length) ? tmSlug : '');
          const r = await window.rook.connectionsTeamsStart({ clientId: clientIn.value, accountId: tmAccountId, label: tmLabel, address: tmTarget?.address || tmLabel });
          connectT.disabled = false;
          if (r && r.ok) {
            window.__rookTeamsPending = { clientId: clientIn.value, deviceCode: r.deviceCode, userCode: r.userCode, verificationUri: r.verificationUri, accountId: tmAccountId, label: tmLabel, address: tmTarget?.address || tmLabel };
            await renderSettings();
            const openBtn = document.getElementById('connTeamsOpen');
            if (openBtn) { try { await window.rook.openUrl(r.verificationUri || 'https://microsoft.com/devicelogin'); } catch (e) { /* card shows link */ } }
          } else {
            teamsLine.className = 'status-bad connection-line';
            teamsLine.textContent = (r && (r.line || r.error)) || 'Teams did not start sign-in.';
          }
        };
        teamsRow.appendChild(connectT);
      } else if (tm.connected) {
        const testT = el('button', 'mini-btn', 'Test'); testT.type = 'button'; testT.id = 'connTeamsTest';
        testT.onclick = async () => {
          testT.disabled = true;
          const r = await window.rook.connectionsTest('teams');
          testT.disabled = false;
          const line = document.getElementById('connTeamsLine') || teamsLine;
          line.className = (r && r.ok ? 'status-ok' : 'status-bad') + ' connection-line';
          line.textContent = (r && r.line) || 'Teams did not answer.';
        };
        const discT = el('button', 'mini-btn', 'Disconnect'); discT.type = 'button'; discT.id = 'connTeamsDisconnect';
        discT.onclick = async () => { window.__rookTeamsPending = null; const r = await window.rook.connectionsDisconnect('teams'); toast((r && r.line) || 'Teams disconnected.'); await renderSettings(); };
        teamsRow.appendChild(testT); teamsRow.appendChild(discT);
      }
      if (teamsRow.childNodes.length) teamsBox.appendChild(teamsRow);
      teamsBox.appendChild(el('p', 'muted connection-help', 'Teams uses the documented Microsoft sign-in device code flow and Microsoft Graph. You click Open Microsoft sign-in, enter the code, sign in and approve the listed permissions. Rook never sees your Microsoft password.'));
      cc.appendChild(teamsBox);

      // X
      const xBox = el('div', 'connection-section');
      xBox.id = 'connXSection';
      xBox.appendChild(el('h4', null, 'X'));
      renderConnectorAccountsBlock(xBox, 'x', ca);
      const xx = (cs && cs.x) || {};
      const xStatus = el('p', xx.connected ? 'status-ok' : 'status-bad connection-status', xx.connected
        ? `Connected as @${xx.handle || 'your X account'} (access token ${xx.hint || 'saved'}).`
        : (rules.xMissing || 'X is not connected. Open Settings > Connections and paste your X API key, API secret, access token and access token secret.'));
      xStatus.id = 'connXStatus';
      xBox.appendChild(xStatus);
      const xTarget = window.__rookConnTarget && window.__rookConnTarget.connector === 'x' ? window.__rookConnTarget : null;
      if (!xx.connected || window.__rookConnAdd === 'x' || xTarget) {
        const xLabelL = el('label', null, 'Account label'); xLabelL.htmlFor = 'connXLabel'; xBox.appendChild(xLabelL);
        const xLabelIn = document.createElement('input'); xLabelIn.type = 'text'; xLabelIn.id = 'connXLabel'; xLabelIn.placeholder = 'Work'; xLabelIn.autocomplete = 'off'; xLabelIn.value = xTarget ? xTarget.label : ''; xBox.appendChild(xLabelIn);
        const xFields = [
          ['connXApiKey', 'X API key', 'Consumer key from your X app'],
          ['connXApiSecret', 'X API secret', 'Consumer secret from your X app'],
          ['connXAccessToken', 'X access token', 'Access token from your X app (Read and Write)'],
          ['connXAccessSecret', 'X access token secret', 'Access token secret from your X app'],
        ];
        const xInputs = {};
        for (const [id, label, ph] of xFields) {
          const lb = el('label', null, label); lb.htmlFor = id; xBox.appendChild(lb);
          const inp = document.createElement('input'); inp.type = 'password'; inp.id = id; inp.placeholder = ph; inp.autocomplete = 'off'; inp.spellcheck = false;
          xBox.appendChild(inp); xInputs[id] = inp;
        }
        const xLine = el('p', 'muted connection-line'); xLine.id = 'connXLine'; xBox.appendChild(xLine);
        const xRow = el('div', 'card-actions');
        const saveX = el('button', 'primary-btn', 'Save X'); saveX.type = 'button'; saveX.id = 'connXSave';
        saveX.onclick = async () => {
          saveX.disabled = true;
          const xLabel = xLabelIn.value.trim() || xTarget?.label || 'X';
          const xAid = (xTarget && xTarget.accountId) || ((ca.connectors || []).find((c) => c.key === 'x')?.accounts || []).length ? ('x:' + xLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')) : '';
          const r = await window.rook.connectionsSaveX({ apiKey: xInputs.connXApiKey.value, apiSecret: xInputs.connXApiSecret.value, accessToken: xInputs.connXAccessToken.value, accessSecret: xInputs.connXAccessSecret.value, label: xLabel, address: xTarget?.address || xLabel, accountId: (xTarget && xTarget.accountId) || (xx.connected ? xAid : '') });
          saveX.disabled = false;
          if (r && r.ok) { window.__rookConnAdd = ''; window.__rookConnTarget = null; toast(r.line || 'X connected.'); await renderSettings(); }
          else { xLine.className = 'status-bad connection-line'; xLine.textContent = (r && (r.line || r.error)) || 'X did not connect.'; }
        };
        xRow.appendChild(saveX); xBox.appendChild(xRow);
      } else {
        const xRow = el('div', 'card-actions');
        const testX = el('button', 'mini-btn', 'Test'); testX.type = 'button'; testX.id = 'connXTest';
        testX.onclick = async () => {
          testX.disabled = true;
          const r = await window.rook.connectionsTest('x');
          testX.disabled = false;
          const line = document.getElementById('connXLine') || xLineGlobal(xBox);
          line.className = (r && r.ok ? 'status-ok' : 'status-bad') + ' connection-line';
          line.textContent = (r && r.line) || 'X did not answer.';
        };
        const discX = el('button', 'mini-btn', 'Disconnect'); discX.type = 'button'; discX.id = 'connXDisconnect';
        discX.onclick = async () => { const r = await window.rook.connectionsDisconnect('x'); toast((r && r.line) || 'X disconnected.'); await renderSettings(); };
        xRow.appendChild(testX); xRow.appendChild(discX); xBox.appendChild(xRow);
        const line = el('p', 'muted connection-line'); line.id = 'connXLine'; xBox.appendChild(line);
      }
      xBox.appendChild(el('p', 'muted connection-help', 'X uses the documented API v2 with OAuth 1.0a user context. A post or reply shows the exact text and character count first. If your X app only has Read permission, Rook says plainly that X did not allow posting.'));
      cc.appendChild(xBox);

      // GitHub accounts (same list and default as the rest).
      const ghBox = el('div', 'connection-section');
      ghBox.id = 'connGithubSection';
      ghBox.appendChild(el('h4', null, 'GitHub'));
      renderConnectorAccountsBlock(ghBox, 'github', ca);
      if (window.__rookConnAdd === 'github') {
        const ghLabelL = el('label', null, 'Account label'); ghLabelL.htmlFor = 'connGithubLabel'; ghBox.appendChild(ghLabelL);
        const ghLabelIn = document.createElement('input'); ghLabelIn.type = 'text'; ghLabelIn.id = 'connGithubLabel'; ghLabelIn.placeholder = 'Work'; ghLabelIn.autocomplete = 'off'; ghBox.appendChild(ghLabelIn);
        const ghSignBtn = el('button', 'primary-btn', 'Sign in with GitHub'); ghSignBtn.type = 'button'; ghSignBtn.id = 'connGithubSignIn';
        ghSignBtn.onclick = async () => {
          ghSignBtn.disabled = true;
          const r = await window.rook.githubSignIn({ label: ghLabelIn.value.trim() || 'GitHub', address: ghLabelIn.value.trim() || '' });
          ghSignBtn.disabled = false;
          if (r && r.ok) { window.__rookConnAdd = ''; toast(r.line || 'GitHub connected.'); await renderSettings(); }
          else toast((r && (r.error || r.line)) || 'GitHub sign-in did not finish.');
        };
        ghBox.appendChild(ghSignBtn);
      }
      ghBox.appendChild(el('p', 'muted connection-help', 'GitHub sign-in uses the one-tap device flow. Each GitHub account has its own label and handle; the default is used when a task does not name one.'));
      cc.appendChild(ghBox);
    }
    body.appendChild(cc);
  } catch (e) { /* connections card is best effort */ }

  // Piece 68: My details and Payment card (one place, plain editable fields).
  let myInfo = { off: mode === 'ABLITERATED', details: {}, rules: {} };
  try { myInfo = await window.rook.myDetailsGet(); } catch (e) { /* card stays plain */ }
  const md = myInfo.details || {};
  const mdCard = el('div', 'card my-details-card');
  mdCard.id = 'myDetailsCard';
  mdCard.appendChild(el('h3', null, (myInfo.rules && myInfo.rules.title) || 'My details'));
  if (mode === 'ABLITERATED' || myInfo.off) {
    mdCard.appendChild(el('p', 'muted', (myInfo.rules && myInfo.rules.abliteratedBody) || 'Abliterated mode: saved details and payment cards are off here. Nothing is read, written or filled.'));
  } else {
    mdCard.appendChild(el('p', 'muted', (myInfo.rules && myInfo.rules.help) || 'Fill this once. Rook uses it to fill booking and reservation forms. Plain fields you can edit any time.'));
    const fields = [
      ['myName', 'Full name', 'text', md.name || ''],
      ['myEmail', 'Email', 'email', md.email || ''],
      ['myPhone', 'Phone', 'tel', md.phone || ''],
      ['myDate', 'Default date', 'text', md.date || ''],
      ['myTime', 'Default time', 'text', md.time || ''],
      ['myParty', 'Party size', 'text', md.partySize || ''],
    ];
    const inputs = {};
    for (const [id, label, type, val] of fields) {
      const inp = p42Input(id, type, val, '', '');
      inp.autocomplete = id === 'myName' ? 'name' : id === 'myEmail' ? 'email' : id === 'myPhone' ? 'tel' : 'off';
      if (id === 'myName') inp.autocomplete = 'off';
      inputs[id] = inp;
      mdCard.appendChild(p42Field(label, inp));
    }
    const myMsg = el('p', 'p42-info');
    myMsg.id = 'myDetailsMessage';
    const saveMy = el('button', 'primary-btn', (myInfo.rules && myInfo.rules.save) || 'Save my details');
    saveMy.id = 'myDetailsSaveBtn';
    saveMy.type = 'button';
    saveMy.onclick = async () => {
      const payload = { name: inputs.myName.value, email: inputs.myEmail.value, phone: inputs.myPhone.value, date: inputs.myDate.value, time: inputs.myTime.value, partySize: inputs.myParty.value };
      const r = await window.rook.myDetailsSave(payload);
      if (r && r.ok) { toast(r.message || 'My details saved.'); renderSettings(); }
      else { myMsg.textContent = (r && (r.error || r.message)) || 'My details need a full name, email and phone.'; }
    };
    mdCard.appendChild(saveMy);
    mdCard.appendChild(myMsg);
  }
  body.appendChild(mdCard);

  let payInfo = { off: mode === 'ABLITERATED', available: true, card: null, rules: {} };
  try { payInfo = await window.rook.paymentCardGet(); } catch (e) { /* card stays plain */ }
  const pcCard = el('div', 'card payment-card-card');
  pcCard.id = 'paymentCardCard';
  pcCard.appendChild(el('h3', null, (payInfo.rules && payInfo.rules.title) || 'Payment card'));
  if (mode === 'ABLITERATED' || payInfo.off) {
    pcCard.appendChild(el('p', 'muted', (payInfo.rules && payInfo.rules.abliteratedBody) || 'Abliterated mode: no payment card is read, filled or saved.'));
  } else if (!payInfo.available) {
    pcCard.appendChild(el('p', 'muted', (payInfo.rules && payInfo.rules.unavailable) || 'Payment card encryption is unavailable on this machine. Nothing was stored.'));
  } else {
    pcCard.appendChild(el('p', 'muted', (payInfo.rules && payInfo.rules.help) || 'Save a card once for payment forms. It is encrypted like the Vault. Only the last 4 digits are shown; the full number, expiry and CVC are never shown back.'));
    const savedLine = el('p', 'sync-status', payInfo.card
      ? `${payInfo.card.cardLine} · ${payInfo.card.nameLine}` : ((payInfo.rules && payInfo.rules.noCard) || 'no payment card saved'));
    savedLine.id = 'savedPaymentCard';
    pcCard.appendChild(savedLine);
    const pInputs = {
      name: p42Input('cardName', 'text', '', '', ''),
      number: p42Input('cardNumber', 'password', '', '', ''),
      expiry: p42Input('cardExpiry', 'text', '', '', ''),
      cvc: p42Input('cardCvc', 'password', '', '', ''),
    };
    for (const k of Object.keys(pInputs)) { pInputs[k].autocomplete = 'off'; pInputs[k].spellcheck = false; }
    pcCard.appendChild(p42Field('Name on card', pInputs.name));
    pcCard.appendChild(p42Field('Card number', pInputs.number));
    pcCard.appendChild(p42Field('Expiry', pInputs.expiry));
    pcCard.appendChild(p42Field('CVC', pInputs.cvc));
    const payMsg = el('p', 'p42-info');
    payMsg.id = 'paymentCardMessage';
    const savePay = el('button', 'primary-btn', (payInfo.rules && payInfo.rules.save) || 'Save payment card');
    savePay.id = 'paymentCardSaveBtn';
    savePay.type = 'button';
    savePay.onclick = async () => {
      const r = await window.rook.paymentCardSave({ nameOnCard: pInputs.name.value, number: pInputs.number.value, expiry: pInputs.expiry.value, cvc: pInputs.cvc.value });
      if (r && r.ok) { toast(r.message || 'Payment card saved.'); renderSettings(); }
      else { payMsg.textContent = (r && (r.error || r.message)) || 'Payment card needs name on card, card number, expiry and CVC.'; }
    };
    const payRow = el('div', 'card-actions');
    payRow.appendChild(savePay);
    if (payInfo.card) {
      const clearPay = el('button', 'mini-btn', 'Remove card');
      clearPay.id = 'paymentCardClearBtn';
      clearPay.type = 'button';
      clearPay.onclick = async () => { const r = await window.rook.paymentCardClear(); if (r && r.ok) { toast('Payment card removed.'); renderSettings(); } };
      payRow.appendChild(clearPay);
    }
    pcCard.appendChild(payRow);
    pcCard.appendChild(payMsg);
  }
  body.appendChild(pcCard);

  // Laptop control (v0.3.0). OFF by default; Abliterated blocks every step.
  const ctl = s.control || { abliterated: mode === 'ABLITERATED', enabled: false, stopped: false, laptopName: '', entries: [], line: 'Control is OFF.' };
  const ctrlCard = el('div', 'card control-card');
  ctrlCard.appendChild(el('h3', null, 'Laptop control'));
  ctrlCard.appendChild(el('p', 'sync-status', mode === 'ABLITERATED' || ctl.abliterated
    ? 'Laptop control is off in Abliterated mode. Nothing is sent, read or logged.'
    : (ctl.line || (ctl.enabled ? 'Control is ON.' : 'Control is OFF.'))));
  if (mode !== 'ABLITERATED' && !ctl.abliterated) {
    const switchRow = el('label', 'switch-row');
    switchRow.htmlFor = 'controlSwitch';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = 'controlSwitch';
    cb.checked = !!ctl.enabled;
    cb.onchange = async () => {
      cb.disabled = true;
      const r = await window.rook.controlSet(cb.checked);
      if (!r.ok) toast(r.error || 'Could not change the control switch.');
      await renderSettings();
    };
    switchRow.appendChild(cb);
    switchRow.appendChild(el('span', null, 'Let Rook control this laptop'));
    ctrlCard.appendChild(switchRow);
    const stopBtn = el('button', 'stop-btn control-stop-btn', 'STOP');
    stopBtn.id = 'controlStopBtn';
    stopBtn.title = 'Stop the running command and refuse new orders until the switch is turned off and on again.';
    stopBtn.onclick = async () => {
      stopBtn.disabled = true;
      const r = await window.rook.controlStop();
      if (!r.ok) toast(r.error || 'Could not stop control.');
      await renderSettings();
    };
    ctrlCard.appendChild(stopBtn);
    ctrlCard.appendChild(el('p', 'muted', ctl.stopped
      ? 'Stop is latched. New orders are refused. Turn the switch off and on again to allow orders.'
      : (ctl.enabled
        ? 'Every order from the phone waits for an approval card on this laptop. Only list folder, read file, write file, run command, open app and open URL are allowed.'
        : 'Control is OFF. Phone orders do nothing. Turn the switch on only when you want the phone to send orders.')));
    const entries = Array.isArray(ctl.entries) ? ctl.entries : [];
    ctrlCard.appendChild(el('div', 'page-section-title control-log-title', `Activity log (last ${entries.length} of 200)`));
    if (entries.length === 0) {
      ctrlCard.appendChild(el('div', 'empty', 'No control activity yet.'));
    } else {
      const list = el('div', 'control-log-list');
      for (const entry of [...entries].reverse()) {
        const row = el('div', 'control-log-entry');
        row.appendChild(el('div', 'control-log-time', fmtDate(entry.at)));
        row.appendChild(el('div', 'control-log-line', 'Asked: ' + (entry.asked || '')));
        row.appendChild(el('div', 'control-log-line', 'Ran: ' + (entry.ran || '')));
        row.appendChild(el('div', 'control-log-line', 'Result: ' + (entry.result || '')));
        row.appendChild(el('div', 'control-log-who', (entry.approvedBy || 'Not approved')));
        list.appendChild(row);
      }
      ctrlCard.appendChild(list);
    }
    if (ctl.logFile) {
      ctrlCard.appendChild(el('div', 'muted', 'Saved to:'));
      ctrlCard.appendChild(el('pre', 'path', ctl.logFile));
    }
  }
  body.appendChild(ctrlCard);

  if (mode === 'ABLITERATED') {
    const lm = s.localModel || { baseUrl: 'http://127.0.0.1:11434/v1', model: '', active: false, line: 'Local model is off. Abliterated stays on Kitani.', lastTest: null };
    const lc = el('div', 'card local-model');
    lc.appendChild(el('h3', null, 'Local model'));
    lc.appendChild(el('p', 'muted', 'Optional. Run ollama or another OpenAI-compatible server on this laptop. When Test passes, Abliterated uses the local model instead of Kitani. Nothing from the chat is saved by this box.'));
    const urlLabel = el('label', null, 'Base URL');
    urlLabel.htmlFor = 'localBaseUrl';
    lc.appendChild(urlLabel);
    const urlInput = document.createElement('input');
    urlInput.type = 'text';
    urlInput.id = 'localBaseUrl';
    urlInput.autocomplete = 'off';
    urlInput.spellcheck = false;
    urlInput.placeholder = 'http://127.0.0.1:11434/v1';
    urlInput.value = lm.baseUrl || 'http://127.0.0.1:11434/v1';
    lc.appendChild(urlInput);
    const modelLabel = el('label', null, 'Model name');
    modelLabel.htmlFor = 'localModelName';
    lc.appendChild(modelLabel);
    const modelInput = document.createElement('input');
    modelInput.type = 'text';
    modelInput.id = 'localModelName';
    modelInput.autocomplete = 'off';
    modelInput.spellcheck = false;
    modelInput.placeholder = 'huihui_ai/qwen3-abliterated:8b';
    modelInput.value = lm.model || '';
    lc.appendChild(modelInput);
    lc.appendChild(el('p', lm.active ? 'status-ok' : 'muted', lm.line || 'Local model is off. Abliterated stays on Kitani.'));
    const row = el('div', 'local-test-row');
    const testBtn = el('button', 'primary-btn', 'Test');
    testBtn.type = 'button';
    const testResult = el('p', 'muted');
    testResult.id = 'localModelResult';
    if (lm.lastTest) {
      if (lm.lastTest.ok) {
        testResult.className = 'status-ok';
        testResult.textContent = `Test passed. Local model replied: "${lm.lastTest.reply}"`;
      } else {
        testResult.className = 'status-bad';
        testResult.textContent = 'Test failed: ' + (lm.lastTest.error || 'the local model did not answer.');
      }
    }
    testBtn.onclick = async () => {
      testBtn.disabled = true;
      testResult.className = 'muted';
      testResult.textContent = 'Testing local model with one tiny message...';
      const r = await window.rook.testLocalModel(urlInput.value, modelInput.value);
      if (r && r.localModel) {
        // Rebuild the card so both the routing line and Test result are current.
        await renderSettings();
        return;
      }
      testResult.className = 'status-bad';
      testResult.textContent = 'Test failed: ' + ((r && r.error) || 'the local model did not answer.');
      testBtn.disabled = false;
    };
    row.appendChild(testBtn);
    row.appendChild(testResult);
    lc.appendChild(row);
    const help = el('p', 'muted local-help', 'Run ollama, then pull an abliterated model, for example `ollama pull huihui_ai/qwen3-abliterated:8b`.');
    lc.appendChild(help);
    body.appendChild(lc);
  }

  // Piece 28: tray and start with Windows.
  const appSet = (await window.rook.appSettingsGet()) || { platform: '', startWithWindows: false, trayActive: false };
  const trayCard = el('div', 'card');
  trayCard.appendChild(el('h3', null, 'Background running and Start with Windows'));
  trayCard.appendChild(el('p', 'muted', appSet.trayActive ? 'Rook stays in the system tray when you close the window. The daily Local Reach Workshop run keeps going while Rook is in the tray.' : 'Tray is not active on this build. Keep the window open for the daily run.'));
  const swRow = el('label', 'switch-row'); swRow.htmlFor = 'startWithWindowsSwitch';
  const sw = document.createElement('input'); sw.type = 'checkbox'; sw.id = 'startWithWindowsSwitch'; sw.checked = !!appSet.startWithWindows;
  if (appSet.platform !== 'win32') sw.disabled = true;
  sw.onchange = async () => {
    sw.disabled = true;
    const r = await window.rook.startWithWindowsSet(sw.checked);
    if (!r || !r.ok) { toast((r && r.error) || 'Could not change Start with Windows.'); sw.checked = !!appSet.startWithWindows; }
    else toast(r.startWithWindows ? 'Rook will start with Windows in the tray.' : 'Rook will not start with Windows.');
    sw.disabled = false;
  };
  swRow.appendChild(sw);
  swRow.appendChild(el('span', null, 'Start with Windows (Rook starts hidden in the tray, so the daily run can happen without opening Rook)'));
  trayCard.appendChild(swRow);
  if (appSet.platform !== 'win32') trayCard.appendChild(el('div', 'muted', 'This switch works on Windows. On this test machine it is off.'));
  body.appendChild(trayCard);

  const c = el('div', 'card');
  c.appendChild(el('h3', null, 'Model routing'));
  c.appendChild(el('p', null, s.keys.normal));
  c.appendChild(el('p', null, s.keys.abliterated));
  c.appendChild(el('p', null, 'Photos: Pollinations free image API (no key), live model sana; baked Gemini/NVIDIA image keys are not usable for pictures.'));
  body.appendChild(c);

  const k = el('div', 'card');
  k.appendChild(el('h3', null, 'Built-in keys in this build'));
  const row = (label, present) => {
    const p = el('p', null, label + ': ');
    p.appendChild(el('b', present ? 'status-ok' : 'status-bad', present ? 'present' : 'missing'));
    k.appendChild(p);
  };
  row('GOOGLE_GEMINI_API_KEY', s.keys.present.gemini);
  row('NVIDIA_API_KEY', s.keys.present.nvidia);
  row('KITANI_API_KEY', s.keys.present.kitani);
  body.appendChild(k);

  const paths = el('div', 'card');
  paths.appendChild(el('h3', null, 'Where Rook keeps things'));
  paths.appendChild(el('div', 'muted', 'Memory and chat history (same record shape as the phone):'));
  paths.appendChild(el('pre', 'path', s.memoryPath));
  paths.appendChild(el('div', 'muted', "Files Rook makes (Rook's folder under Documents):"));
  paths.appendChild(el('pre', 'path', s.paths.rookFolder));
  paths.appendChild(el('div', 'muted', 'Temporary Abliterated folder (wiped when you leave Abliterated mode or quit):'));
  paths.appendChild(el('pre', 'path', s.paths.incognitoFolder));
  body.appendChild(paths);

  const cc = el('div', 'card');
  cc.appendChild(el('h3', null, 'Check connection'));
  cc.appendChild(el('p', null, 'Makes one real short model call for the current mode (' + (mode === 'ABLITERATED' ? (s.localModel && s.localModel.active ? 'Abliterated: Local model' : 'Abliterated: Kitani') : 'Normal: Gemini first') + ') and shows the reply.'));
  const btn = el('button', 'primary-btn', 'Check connection');
  const out = el('div');
  btn.onclick = async () => {
    btn.disabled = true;
    out.innerHTML = '';
    out.appendChild(el('p', 'muted', 'Calling the model...'));
    const r = await window.rook.checkConnection();
    out.innerHTML = '';
    if (r.ok) {
      out.appendChild(el('p', 'status-ok', `Connected. ${r.model} replied: "${r.reply}"`));
    } else {
      out.appendChild(el('p', 'status-bad', 'Failed: ' + r.error));
    }
    btn.disabled = false;
  };
  cc.appendChild(btn);
  cc.appendChild(out);
  body.appendChild(cc);


  // Piece 69: Video provider settings. Key lives encrypted in video-settings.json; never in memory.json.
  try {
    const vs = await window.rook.videoSettings();
    const vc = el('div', 'card video-settings-card');
    vc.id = 'videoSettingsCard';
    vc.appendChild(el('h3', null, 'Video'));
    if (vs && vs.off) {
      vc.appendChild(el('p', 'video-settings-line', vs.line || 'Abliterated mode: video is off and no video provider is called'));
      vc.appendChild(el('p', 'muted', vs.body || 'No video provider is used in Abliterated mode.'));
      body.appendChild(vc);
    } else if (vs && vs.available === false) {
      vc.appendChild(el('p', 'status-bad', vs.line || 'Video encryption is unavailable on this machine. Nothing was stored.'));
      body.appendChild(vc);
    } else {
      const rules = (vs && vs.rules) || window.rook.videoRules || {};
      vc.appendChild(el('p', 'muted', 'Paste a video provider key and pick one supported provider. The key stays encrypted on this laptop. No fake clips: if no key is set, a video card says no video provider set up.'));
      const pRow = el('div', 'video-provider-row');
      let picked = (vs && vs.provider) || '';
      const paintProviders = () => {
        pRow.querySelectorAll('.video-provider-btn').forEach((b) => b.classList.toggle('active', b.dataset.provider === picked));
      };
      const providers = (vs && vs.providers) || window.rook.videoProviders || [];
      for (const prov of providers) {
        const b = el('button', 'mini-btn video-provider-btn', prov.label);
        b.type = 'button'; b.dataset.provider = prov.key;
        b.onclick = () => { picked = prov.key; paintProviders(); };
        pRow.appendChild(b);
      }
      paintProviders();
      vc.appendChild(pRow);
      const provHelp = el('p', 'muted video-provider-help', (providers.find((x) => x.key === picked) || {}).note || 'Pick a provider.');
      vc.appendChild(provHelp);
      const keyLabel = el('label', null, 'Provider key'); keyLabel.htmlFor = 'videoKeyInput'; vc.appendChild(keyLabel);
      const keyInput = document.createElement('input'); keyInput.type = 'password'; keyInput.id = 'videoKeyInput'; keyInput.autocomplete = 'off'; keyInput.spellcheck = false;
      keyInput.placeholder = vs && vs.hasKey ? `Key saved (${vs.keyHint}). Type a new key to replace it.` : 'Paste the provider key';
      vc.appendChild(keyInput);
      const baseLabel = el('label', null, 'Base URL (OpenAI-compatible shape only; leave blank for the documented default)'); baseLabel.htmlFor = 'videoBaseUrlInput'; vc.appendChild(baseLabel);
      const baseInput = document.createElement('input'); baseInput.type = 'text'; baseInput.id = 'videoBaseUrlInput'; baseInput.autocomplete = 'off'; baseInput.spellcheck = false; baseInput.value = (vs && vs.baseUrl) || '';
      vc.appendChild(baseInput);
      const modelLabel = el('label', null, 'Model (optional; leave blank for the default)'); modelLabel.htmlFor = 'videoModelInput'; vc.appendChild(modelLabel);
      const modelInput = document.createElement('input'); modelInput.type = 'text'; modelInput.id = 'videoModelInput'; modelInput.autocomplete = 'off'; modelInput.spellcheck = false; modelInput.value = (vs && vs.model) || '';
      vc.appendChild(modelInput);
      const limitLabel = el('label', null, 'Clips at a time per bot (default 1)'); limitLabel.htmlFor = 'videoLimitInput'; vc.appendChild(limitLabel);
      const limitInput = document.createElement('input'); limitInput.type = 'number'; limitInput.min = '1'; limitInput.max = '5'; limitInput.id = 'videoLimitInput'; limitInput.value = String((vs && vs.perBotLimit) || 1);
      vc.appendChild(limitInput);
      vc.appendChild(el('div', 'video-limit-line', (vs && vs.maxLine) || ''));
      vc.appendChild(el('div', 'video-cost-line', (vs && vs.costLine) || 'Cost: not reported by provider'));
      vc.appendChild(el('div', 'muted', 'Limits: ' + (rules.MAX_LINE || 'Max 8 seconds for Google Gemini / Veo, 12 seconds for OpenAI-compatible video.') + ' ' + (rules.CAP_LINE || '')));
      const row = el('div', 'card-actions');
      const saveBtn = el('button', 'primary-btn', 'Save video settings'); saveBtn.type = 'button'; saveBtn.id = 'videoSettingsSaveBtn';
      const clearBtn = el('button', 'mini-btn', 'Remove key'); clearBtn.type = 'button'; clearBtn.id = 'videoSettingsClearBtn';
      const outLine = el('p', 'muted', vs && vs.line ? 'Current: ' + vs.line : 'Current: no video provider set up');
      outLine.id = 'videoSettingsStatus';
      saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        const r = await window.rook.videoSettingsSave({ provider: picked, key: keyInput.value, baseUrl: baseInput.value, model: modelInput.value, perBotLimit: Number(limitInput.value) || 1 });
        saveBtn.disabled = false;
        if (r && r.ok) { toast('Video settings saved.'); await renderSettings(); }
        else { outLine.className = 'status-bad'; outLine.textContent = (r && r.error) || 'Could not save video settings.'; }
      };
      clearBtn.onclick = async () => {
        clearBtn.disabled = true;
        const r = await window.rook.videoSettingsSave({ provider: picked, clearKey: true, baseUrl: baseInput.value, model: modelInput.value, perBotLimit: Number(limitInput.value) || 1 });
        clearBtn.disabled = false;
        if (r && r.ok) { toast('Video key removed.'); await renderSettings(); }
        else { outLine.className = 'status-bad'; outLine.textContent = (r && r.error) || 'Could not remove the key.'; }
      };
      row.appendChild(saveBtn); row.appendChild(clearBtn); vc.appendChild(row); vc.appendChild(outLine);
      body.appendChild(vc);
    }
  } catch (e) { /* video settings card is best effort */ }

  // Piece 71b: Settings > About with one plain update state line and a manual check.
  const about = el('div', 'card about-card');
  about.id = 'aboutCard';
  about.appendChild(el('h3', null, 'About'));
  about.appendChild(el('p', null, `Rook desktop ${s.version}. Same look, prompts, models, tools and shared encrypted memory as the Rook Android app. One Rook identity for now; named bots come later.`));
  const stateLine = el('p', 'update-state-line', updateAboutText(updateState || s.update, s.version));
  stateLine.id = 'updateAboutLine';
  about.appendChild(stateLine);
  const checkBtn = el('button', 'primary-btn', 'Check for updates');
  checkBtn.id = 'checkUpdatesBtn';
  checkBtn.type = 'button';
  const checkOut = el('p', 'muted');
  checkOut.id = 'checkUpdatesOut';
  checkBtn.onclick = async () => {
    checkBtn.disabled = true;
    checkOut.className = 'muted';
    checkOut.textContent = 'Checking GitHub releases...';
    const r = await window.rook.checkUpdate();
    if (r && r.update) {
      updateState = r.update;
      updateDismissed = false;
      renderUpdate();
      stateLine.textContent = updateAboutText(updateState, s.version);
    }
    if (r && r.error) {
      checkOut.className = 'status-bad';
      checkOut.textContent = r.error;
    } else if (r && r.upToDate) {
      checkOut.className = 'status-ok';
      checkOut.textContent = `Rook ${s.version} is up to date.`;
    } else if (r && r.skipped) {
      checkOut.className = 'muted';
      checkOut.textContent = `Rook ${r.update.version} was skipped. It stays hidden until a newer version is ready.`;
    } else if (r && r.update && r.update.phase === 'failed') {
      checkOut.className = 'status-bad';
      checkOut.textContent = r.update.error || 'The last update did not finish.';
    } else if (r && r.update) {
      checkOut.className = 'status-ok';
      checkOut.textContent = `Rook ${r.update.version} is ready. See the card at the top.`;
    } else {
      checkOut.className = 'status-bad';
      checkOut.textContent = 'Could not check for updates right now.';
    }
    checkBtn.disabled = false;
  };
  about.appendChild(checkBtn);
  about.appendChild(checkOut);
  body.appendChild(about);
}

async function init() {
  $('brandIcon').innerHTML = ICONS.rook;
  if ($('paletteBtn')) { $('paletteBtn').innerHTML = ICONS.search; $('paletteBtn').onclick = () => openPalette(); }
  $('memoryBtn').innerHTML = ICONS.star;
  $('settingsBtn').innerHTML = ICONS.gear;
  $('attachBtn').innerHTML = ICONS.attach;
  $('sendBtn').textContent = '↵';
  const lightbox = $('imageLightbox');
  if (lightbox) lightbox.onclick = (e) => { if (e.target === lightbox) closeImageLightbox(); };
  if ($('viewerClose')) $('viewerClose').onclick = closeImageLightbox;
  if ($('viewerZoomIn')) $('viewerZoomIn').onclick = () => viewerZoom(0.5);
  if ($('viewerZoomOut')) $('viewerZoomOut').onclick = () => viewerZoom(-0.5);
  if ($('viewerFit')) $('viewerFit').onclick = viewerFit;

  initBrowserCard();
  window.rook.onEvent(handleEvent);
  bindAlarmOverlay();
  const s = await window.rook.init();
  if (s.channels) { channelUi = { ...channelUi, ...s.channels, channels: s.channels.channels || [], activeChannelId: Number(s.channels.activeChannelId) || 0, off: !!s.channels.off, editor: null, error: '' }; }
  if ($('channelBtn')) $('channelBtn').onclick = () => openChannels();
  renderChannelButton();
  chatOrgUi.activeSessionId = Number(s.activeSessionId) || 0;
  try {
    const a = await window.rook.alarmsList();
    if (a) { alarmUiState = a; updateAlarmOverlay(); renderChatTimerBanner(a); }
  } catch (e) { /* alarms load is best effort */ }
  runRows = Array.isArray(s.runs) ? s.runs : [];
  try { const hs = await window.rook.handoffs(); handoffRows = Array.isArray(hs) ? hs : []; } catch (e) { handoffRows = []; }
  syncState = s.sync || null;
  currentHandoffs = s.handoffs || [];
  updateState = s.update || null;
  whatsNewState = s.whatsNew || whatsNewState;
  applyMode(s.mode);
  renderChat(s.chat);
  refreshChatList();
  loadVideoCards();
  refreshApprovalBadges();
  renderUpdate();
  renderWhatsNew();

  $('whatsNewClose').onclick = async () => {
    const r = await window.rook.closeWhatsNew();
    if (r && r.whatsNew) whatsNewState = r.whatsNew;
    else whatsNewState = { ...whatsNewState, show: false };
    renderWhatsNew();
  };

  if ($('whatsNewRelease')) $('whatsNewRelease').onclick = async () => {
    const w = whatsNewState || {};
    const url = w.releaseUrl || `https://github.com/thatscorb98-create/rook/releases/tag/desktop-v${w.version || ''}`;
    try { await window.rook.openUrl(url); } catch (e) { /* ignore */ }
  };
  $('updateBtn').onclick = async () => {
    if (updateState && updateState.phase === 'check-error') {
      const r = await window.rook.checkUpdate();
      if (r && r.update) updateState = r.update;
      updateDismissed = false;
      renderUpdate();
      return;
    }
    const r = await window.rook.startUpdate();
    if (r && r.update) updateState = r.update;
    renderUpdate();
  };
  $('updateLaterBtn').onclick = () => {
    if (updateState) updateDismissedVersion = updateState.version;
    updateDismissed = true;
    renderUpdate();
  };
  $('updateSkipBtn').onclick = async () => {
    const r = await window.rook.skipUpdate();
    if (r && r.update) updateState = r.update;
    updateDismissed = false;
    renderUpdate();
  };
  // Update checks run from the main process on app ready, focus and activate (throttled).

  if ($('recordBtn')) $('recordBtn').onclick = toggleRecording;
  if ($('routinesBtn')) $('routinesBtn').onclick = openRoutinesView;
  if (window.rook.recordingStatus) {
    window.rook.recordingStatus().then((r) => { if (r && r.ok) { recordUi.active = !!r.active; renderRecordButton(); } }).catch(() => {});
  }
  renderRecordButton();
  $('normalBtn').onclick = () => switchMode('NORMAL');
  $('abliBtn').onclick = () => switchMode('ABLITERATED');
  $('approvalsBtn').onclick = () => showView('approvals');
  $('memoryBtn').onclick = () => showView(currentView === 'memory' ? 'chat' : 'memory');
  $('settingsBtn').onclick = () => showView((currentView === 'hub' && hubArea === 'settings') || currentView === 'settings' ? 'chat' : 'hub-settings');
  document.querySelectorAll('.tab-btn').forEach((b) => { b.onclick = () => showView(b.dataset.view); });

  $('sendBtn').onclick = () => {
    const text = $('input').value;
    const atts = pendingAttachments;
    pendingAttachments = [];
    renderAttachStatus();
    $('input').value = '';
    autoGrow();
    send(text, atts, false);
  };
  $('input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('sendBtn').click();
    }
  });
  $('input').addEventListener('input', autoGrow);
  if ($('chatScroll')) $('chatScroll').addEventListener('scroll', updateJumpBottom, { passive: true });
  if ($('jumpBottomBtn')) $('jumpBottomBtn').onclick = () => scrollToBottom();
  if ($('chatsToggleBtn')) $('chatsToggleBtn').onclick = () => { if (chatOrgUi.panelOpen) closeChatsPanel(); else openChatsPanel(); };
  if ($('chatsPanelClose')) $('chatsPanelClose').onclick = closeChatsPanel;
  if ($('chatsPanelNew')) $('chatsPanelNew').onclick = () => newChatForBot(1);
  if ($('newChatBtn')) $('newChatBtn').onclick = () => newChatForBot(1);
  if ($('chatHeaderName')) $('chatHeaderName').onclick = () => { if (mode === 'NORMAL' && activeChatSession()) openRenameDialog(activeChatSession()); };
  if ($('chatFindBtn')) $('chatFindBtn').onclick = () => { if (chatOrgUi.findOpen) closeChatFind(); else openChatFind(); };
  if ($('chatFindInput')) {
    $('chatFindInput').addEventListener('input', () => {
      chatOrgUi.findQuery = $('chatFindInput').value;
      chatOrgUi.findIndex = 0;
      applyChatFindHighlights(true);
    });
    $('chatFindInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); stepChatFind(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') { e.preventDefault(); closeChatFind(); }
    });
  }
  if ($('chatFindPrev')) $('chatFindPrev').onclick = () => stepChatFind(-1);
  if ($('chatFindNext')) $('chatFindNext').onclick = () => stepChatFind(1);
  if ($('chatFindClose')) $('chatFindClose').onclick = closeChatFind;
  // Piece 84: Ctrl+K / Cmd+K opens the palette; arrows and Enter work inside it; Esc closes it first.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (paletteUi.open) { const i = $('p84Input'); if (i) i.focus(); }
      else openPalette();
      return;
    }
    if (!paletteUi.open) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); movePalette(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); movePalette(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); choosePalette(paletteUi.index); }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (paletteUi.open) { closePalette(); return; }
    if ($('p74Modal')) { closeP74Modal(); return; }
    if (chatOrgUi.findOpen) closeChatFind();
    else if (chatOrgUi.panelOpen) closeChatsPanel();
  });
  $('groupSendBtn').onclick = () => sendGroupMessage();
  if ($('teamSendBtn')) $('teamSendBtn').onclick = () => sendTeamGoal();
  if ($('teamInput')) $('teamInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendTeamGoal(); }
  });
  $('groupInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendGroupMessage();
    }
  });
  if ($('attachLimits')) $('attachLimits').textContent = window.rook.attachLimits || '';
  $('attachBtn').onclick = async () => {
    if (busy) { toast('Wait for the current task to finish first.'); return; }
    let r = null;
    try { r = await window.rook.pickAttachments(); } catch (e) { r = null; }
    if (!r || !r.ok) { toast('Could not open the file picker.'); return; }
    acceptAttachResult(r);
  };
  const dropZone = $('chatView');
  if (dropZone) {
    ['dragenter', 'dragover'].forEach((name) => dropZone.addEventListener(name, (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); dropZone.classList.add('drop-active'); }
    }));
    dropZone.addEventListener('dragleave', (e) => { if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove('drop-active'); });
    dropZone.addEventListener('drop', async (e) => {
      e.preventDefault(); dropZone.classList.remove('drop-active');
      if (busy) { toast('Wait for the current task to finish first.'); return; }
      const files = e.dataTransfer && e.dataTransfer.files ? e.dataTransfer.files : [];
      if (!files.length) return;
      let r = null;
      try { r = await window.rook.attachDropped(files); } catch (err) { r = null; }
      if (!r || !r.ok) { toast('Could not read that dropped file.'); return; }
      acceptAttachResult(r);
    });
  }
  $('skillSaveBtn').onclick = async () => {
    const btn = $('skillSaveBtn');
    btn.disabled = true;
    $('skillError').textContent = '';
    const r = await window.rook.saveSkill({ name: $('skillName').value, steps: $('skillSteps').value, whenToUse: '' });
    if (!r || !r.ok) {
      $('skillError').textContent = (r && r.error) || 'Could not save the skill.';
      btn.disabled = false;
      return;
    }
    hideSkillSheet();
    toast(r.message || 'Saved skill.');
    if (currentView === 'memory') renderMemory();
  };
  $('skillSheet').addEventListener('click', (e) => { if (e.target === $('skillSheet')) hideSkillSheet(); });
  document.addEventListener('pointerdown', (e) => {
    const m = $('bubbleMenu');
    if (m && !m.classList.contains('hidden') && !m.contains(e.target)) hideBubbleMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { hideBubbleMenu(); hideSkillSheet(); closeImageLightbox(); }
  });
  $('input').focus();
}

document.addEventListener('DOMContentLoaded', init);

// =====================================================================================
// Piece 34: per-bot Library view
// =====================================================================================
function libBadge(kind) {
  return ({ file: 'FILE', page: 'PAGE', image: 'IMAGE', link: 'LINK', result: 'RESULT', video: 'VIDEO' })[kind] || 'FILE';
}

function libDate(at) {
  try {
    const d = new Date(at);
    const p = (n) => String(n).padStart(2, '0');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[d.getMonth()]} ${d.getDate()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch (e) { return ''; }
}

async function openLibraryPreview(item) {
  if (item.kind === 'page' || item.kind === 'link') {
    if (item.ref) window.rook.openUrl(item.ref);
    return;
  }
  const r = await window.rook.libraryView(item.id);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not preview that item.'); return; }
  if (r.kind === 'video') { toast('Use Play on the video card to watch the clip.'); return; }
  showViewerData(r);
}

function libCard(item, botName, compact, onChanged) {
  const refresh = typeof onChanged === 'function' ? onChanged : renderLibrary;
  const card = el('div', 'lib-card' + (compact ? ' pinned' : ''));
  const head = el('div', 'lib-card-head');
  const thumbBox = el('span', 'lib-thumb-box');
  if (item.kind === 'image') {
    head.appendChild(thumbBox);
    window.rook.libraryThumb(item.id).then((t) => {
      if (t && t.ok && t.dataUrl) { const img = el('img', 'lib-thumb'); img.src = t.dataUrl; img.alt = item.title; thumbBox.appendChild(img); }
      else thumbBox.appendChild(el('span', 'lib-badge', libBadge(item.kind)));
    }).catch(() => { thumbBox.appendChild(el('span', 'lib-badge', libBadge(item.kind))); });
  } else {
    head.appendChild(el('span', 'lib-badge', libBadge(item.kind)));
  }
  head.appendChild(el('span', 'lib-title', item.title));
  card.appendChild(head);
  const typeLabel = ({ file: 'File', page: 'Page', image: 'Image', link: 'Link', result: 'Result', video: 'Video' })[item.kind] || 'File';
  card.appendChild(el('div', 'lib-meta', `${typeLabel} · ${botName} · ${libDate(item.createdAt)}`));
  const detailBits = [];
  if (Number(item.bytes) > 0) detailBits.push(sizeText(item.bytes));
  if (item.mime) detailBits.push(String(item.mime));
  if (detailBits.length) card.appendChild(el('div', 'lib-meta lib-size', detailBits.join(' · ')));
  if (item.chatTitle || item.turnText || item.source) {
    const from = [item.source === 'made' ? 'Made' : 'Sent', item.chatTitle || 'Chat'].filter(Boolean).join(' in ');
    card.appendChild(el('div', 'lib-meta lib-origin', `${from}: ${item.turnText || item.title}`));
  }
  let fact = '';
  try { fact = window.rook.libraryFact(item) || ''; } catch (e) { fact = item.preview || ''; }
  if (fact && item.kind !== 'image') card.appendChild(el('div', 'lib-fact', fact));
  let libVideoEl = null;
  if (item.kind === 'video' && item.ref) {
    libVideoEl = document.createElement('video');
    libVideoEl.className = 'lib-video';
    libVideoEl.controls = true;
    libVideoEl.playsInline = true;
    libVideoEl.preload = 'metadata';
    card.appendChild(libVideoEl);
    window.rook.videoData({ name: item.ref }).then((r) => {
      if (r && r.ok && r.dataUrl) libVideoEl.src = r.dataUrl;
      else libVideoEl.remove();
    }).catch(() => libVideoEl.remove());
  }
  const actions = el('div', 'lib-actions');
  if (item.kind !== 'page' && item.kind !== 'link') {
    const prev = el('button', 'mini-btn', item.kind === 'video' ? 'Play' : 'Preview');
    prev.type = 'button';
    prev.onclick = (ev) => { if (ev) ev.stopPropagation(); if (item.kind === 'video' && libVideoEl) { try { libVideoEl.play(); } catch (e) { openLibraryPreview(item); } } else openLibraryPreview(item); };
    actions.appendChild(prev);
    const open = el('button', 'mini-btn', 'Open');
    open.type = 'button';
    open.onclick = async (ev) => {
      if (ev) ev.stopPropagation();
      const res = await window.rook.libraryOpen(item.id);
      if (!res || !res.ok) toast((res && res.error) || 'Could not open that item.');
    };
    actions.appendChild(open);
  } else {
    const open = el('button', 'mini-btn', 'Open link');
    open.type = 'button';
    open.onclick = (ev) => { if (ev) ev.stopPropagation(); if (item.ref) window.rook.openUrl(item.ref); };
    actions.appendChild(open);
  }
  const saveAs = el('button', 'mini-btn', 'Save as');
  saveAs.type = 'button';
  saveAs.onclick = async (ev) => {
    if (ev) ev.stopPropagation();
    const res = await window.rook.librarySaveAs(item.id);
    if (res && res.ok) toast(res.message || 'Saved a copy.');
    else if (res && !res.canceled) toast((res && res.error) || 'Could not save that copy.');
  };
  actions.appendChild(saveAs);
  const share = el('button', 'mini-btn', 'Share');
  share.type = 'button';
  share.onclick = async (ev) => {
    if (ev) ev.stopPropagation();
    const res = await window.rook.libraryShare(item.id);
    if (res && res.ok) toast(res.message || 'Shared.');
    else toast((res && res.error) || 'Could not share that item.');
  };
  actions.appendChild(share);
  const pin = el('button', 'mini-btn', item.pinned ? 'Unpin' : 'Pin');
  pin.onclick = async (ev) => {
    if (ev) ev.stopPropagation();
    const res = await window.rook.libraryPin(item.id, !item.pinned);
    if (!res || !res.ok) { toast((res && res.error) || 'Could not update the pin.'); return; }
    toast(item.pinned ? 'Unpinned.' : 'Pinned.');
    await refresh();
  };
  actions.appendChild(pin);
  const rename = el('button', 'mini-btn', 'Rename');
  rename.onclick = (ev) => {
    if (ev) ev.stopPropagation();
    if (card.querySelector('.lib-rename')) return;
    const box = el('div', 'lib-rename');
    const inp = el('input');
    inp.type = 'text';
    inp.value = item.title;
    inp.spellcheck = false;
    const save = el('button', 'mini-btn', 'Save');
    const cancel = el('button', 'mini-btn', 'Cancel');
    save.onclick = async (e2) => {
      if (e2) e2.stopPropagation();
      const res = await window.rook.libraryRename(item.id, inp.value);
      if (!res || !res.ok) { toast((res && res.error) || 'Could not rename the item.'); return; }
      toast('Renamed.');
      await refresh();
    };
    cancel.onclick = (e2) => { if (e2) e2.stopPropagation(); box.remove(); };
    box.appendChild(inp);
    box.appendChild(save);
    box.appendChild(cancel);
    card.appendChild(box);
    inp.focus();
  };
  actions.appendChild(rename);
  const del = el('button', 'mini-btn', 'Delete');
  del.onclick = async (ev) => {
    if (ev) ev.stopPropagation();
    const note = item.kind === 'page'
      ? `Delete "${item.title}" from the Library? The public page stays online unless you remove it from Shared pages.`
      : `Delete "${item.title}" from this bot's Library?`;
    if (!window.confirm(note)) return;
    const res = await window.rook.libraryDelete(item.id);
    if (!res || !res.ok) { toast((res && res.error) || 'Could not delete the item.'); return; }
    toast('Deleted from the Library.');
    await refresh();
  };
  actions.appendChild(del);
  card.appendChild(actions);
  card.onclick = () => {
    if (item.kind === 'page' || item.kind === 'link') {
      if (item.ref) window.rook.openUrl(item.ref);
    } else {
      openLibraryPreview(item);
    }
  };
  return card;
}

async function renderLibrary() {
  const body = $('libraryBody');
  if (!body) return;
  body.innerHTML = '';
  body.appendChild(el('div', 'page-lead', "Every bot's Library in one place: files and pictures you sent, and files, pages, links and results it made. Each list shows the name, size, date, chat and turn. Pick a bot below to see only its private items."));
  const r = await window.rook.libraryGet();
  if (mode === 'ABLITERATED' || (r && r.incognito)) {
    body.appendChild(el('div', 'card', 'Library is off in Abliterated mode. Nothing is recorded and nothing is listed.'));
    return;
  }
  const bots = (r && r.bots) || [];
  const items = (r && r.items) || [];
  const botName = (id) => { const b = bots.find((x) => Number(x.id) === Number(id)); return b ? b.name : 'Rook'; };
  const scoped = items.filter((it) => !libState.botId || Number(it.botId) === Number(libState.botId));

  // Bot filter
  const botRow = el('div', 'lib-chips');
  const allChip = el('button', 'lib-chip' + (libState.botId === 0 ? ' active' : ''), 'All bots');
  allChip.onclick = () => { libState.botId = 0; renderLibrary(); };
  botRow.appendChild(allChip);
  for (const b of bots) {
    const chip = el('button', 'lib-chip' + (Number(libState.botId) === Number(b.id) ? ' active' : ''), b.name);
    chip.onclick = () => { libState.botId = Number(b.id); renderLibrary(); };
    botRow.appendChild(chip);
  }
  body.appendChild(botRow);

  // Search by title or bot name
  const searchRow = el('div', 'lib-toolbar');
  const inp = el('input', 'lib-search');
  inp.type = 'text';
  inp.placeholder = 'Search title or bot name';
  inp.value = libState.query || '';
  inp.spellcheck = false;
  const searchBtn = el('button', 'mini-btn', 'Search');
  searchBtn.onclick = () => { libState.query = inp.value.trim(); renderLibrary(); };
  const clearBtn = el('button', 'mini-btn', 'Clear');
  clearBtn.onclick = () => { libState.query = ''; inp.value = ''; renderLibrary(); };
  searchRow.appendChild(inp);
  searchRow.appendChild(searchBtn);
  searchRow.appendChild(clearBtn);
  body.appendChild(searchRow);

  // Type filters with counts
  const counts = window.rook.libraryCounts(scoped);
  const typeRow = el('div', 'lib-chips');
  for (const [k, labelText] of [['all', 'All'], ['file', 'Files'], ['page', 'Pages'], ['image', 'Images'], ['link', 'Links'], ['result', 'Results']]) {
    const chip = el('button', 'lib-chip' + (libState.kind === k ? ' active' : ''), `${labelText} ${counts[k] || 0}`);
    chip.onclick = () => { libState.kind = k; renderLibrary(); };
    typeRow.appendChild(chip);
  }
  body.appendChild(typeRow);

  const scopeName = libState.botId ? botName(libState.botId) : 'All bots';
  body.appendChild(el('div', 'lib-count', `${scopeName}: ${scoped.length} item(s)`));

  const filtered = window.rook.libraryFilter(scoped, libState.kind, libState.query, bots);
  if (!filtered.length) {
    const noItems = scoped.length === 0;
    const empty = noItems
      ? (libState.botId ? `${scopeName}'s Library is empty. Send a picture or PDF in chat, or ask ${scopeName} to make a file.` : 'No Library items yet. Send a picture or PDF in chat, or ask a bot to make a file.')
      : (libState.query ? `No items match "${libState.query}".` : 'No items match this type filter.');
    if (noItems) emptyState(body, empty, 'Start a chat', () => showView('chat'), 'libraryEmptyState');
    else emptyState(body, empty, 'Clear filters', () => { libState.kind = 'all'; libState.query = ''; libState.botId = 0; renderLibrary(); }, 'libraryFilterEmpty');
    return;
  }

  const pinned = window.rook.libraryPinned(filtered);
  if (pinned.length) {
    body.appendChild(el('h3', 'lib-heading', 'Pinned'));
    const row = el('div', 'lib-pin-row');
    for (const item of pinned) row.appendChild(libCard(item, botName(item.botId), true));
    body.appendChild(row);
  }
  const now = Date.now();
  for (const [groupName, rows] of window.rook.libraryGrouped(window.rook.libraryUnpinned(filtered), now)) {
    body.appendChild(el('h3', 'lib-heading', groupName));
    for (const item of rows) body.appendChild(libCard(item, botName(item.botId), false));
  }
}

// =====================================================================================
// Piece 43: Group chats and lead check-in
// =====================================================================================
const BOT_COLORS = { blue: '#3B82F6', green: '#22C55E', amber: '#F59E0B', violet: '#8B5CF6', teal: '#14B8A6', red: '#E05D5D' };

function botColor(color) { return BOT_COLORS[String(color || 'blue').toLowerCase()] || BOT_COLORS.blue; }

function checkinPad(n) { return String(Number(n) || 0).padStart(2, '0'); }

function checkinNextRunText(hour, minute) {
  const now = Date.now();
  const d = new Date(now);
  d.setHours(Number(hour) || 0, Number(minute) || 0, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getMonth()]} ${d.getDate()} ${checkinPad(d.getHours())}:${checkinPad(d.getMinutes())}`;
}

function renderRulesCheckin(body, st) {
  if (rulesUi.checkin == null) {
    const c0 = st.checkin || { enabled: false, hour: 8, minute: 0, threadId: -1 };
    rulesUi.checkin = { enabled: !!c0.enabled, hour: checkinPad(c0.hour), minute: checkinPad(c0.minute), threadId: Number(c0.threadId) || -1 };
  }
  const ci = rulesUi.checkin;
  const threads = st.checkinThreads || [];
  const leadName = st.leadName || 'Rook';
  const c = el('div', 'card p42-card');
  c.appendChild(el('h3', null, 'Lead check-in'));
  const checkRow = el('label', 'p43-check');
  const check = el('input');
  check.type = 'checkbox';
  check.id = 'checkinEnabled';
  check.checked = !!ci.enabled;
  check.onchange = () => { ci.enabled = check.checked; renderRules(); };
  checkRow.appendChild(check);
  checkRow.appendChild(el('span', null, 'Rook opens a check-in chat'));
  c.appendChild(checkRow);
  c.appendChild(el('p', 'muted', `Off by default. When on, ${leadName} (the lead bot) posts a check-in in the chosen group on this daily schedule, asking the other bots for their status and one next step using their real job and routine state. It appears in the group thread like any other message.`));
  const hLabel = el('label', 'p42-field'); hLabel.appendChild(el('span', 'p42-label', 'Hour (0-23)'));
  const h = p42Input('checkinHour', 'text', ci.hour, 'Hour');
  h.inputMode = 'numeric';
  h.oninput = () => { ci.hour = h.value; };
  hLabel.appendChild(h); c.appendChild(hLabel);
  const mLabel = el('label', 'p42-field'); mLabel.appendChild(el('span', 'p42-label', 'Minute (0-59)'));
  const m = p42Input('checkinMinute', 'text', ci.minute, 'Minute');
  m.inputMode = 'numeric';
  m.oninput = () => { ci.minute = m.value; };
  mLabel.appendChild(m); c.appendChild(mLabel);
  c.appendChild(el('div', 'p42-label', 'Group for check-in'));
  if (!threads.length) {
    c.appendChild(el('p', 'muted', `No group with ${leadName} and another bot yet. Create one in Groups first.`));
  } else {
    const list = el('div', 'p43-thread-list');
    for (const t of threads) {
      const selected = Number(t.id) === Number(ci.threadId);
      const b = el('button', 'p43-thread' + (selected ? ' active' : ''), (selected ? '[x] ' : '[ ] ') + t.name);
      b.type = 'button';
      b.id = 'checkinThread-' + t.id;
      b.onclick = () => { ci.threadId = Number(t.id); renderRules(); };
      list.appendChild(b);
    }
    c.appendChild(list);
    if (st.checkin && st.checkin.enabled) {
      const gname = threads.find((t) => Number(t.id) === Number(st.checkin.threadId))?.name || threads[0]?.name || 'first lead group';
      c.appendChild(el('p', 'muted', `Scheduled next: ${checkinNextRunText(st.checkin.hour, st.checkin.minute)} · group ${gname}`));
    }
  }
  const err = el('p', 'status-bad hidden');
  const actions = el('div', 'p42-actions');
  const save = el('button', 'primary-btn', 'Save check-in'); save.type = 'button'; save.id = 'checkinSaveBtn';
  const run = el('button', 'mini-btn', 'Run check-in now'); run.type = 'button'; run.id = 'checkinRunBtn';
  const parse = () => {
    const hs = String(ci.hour == null ? '' : ci.hour).trim();
    const ms = String(ci.minute == null ? '' : ci.minute).trim();
    if (!/^\d+$/.test(hs) || !/^\d+$/.test(ms)) return { error: 'Hour and minute must be numbers.' };
    const hh = Number(hs), mm = Number(ms);
    if (hh < 0 || hh > 23) return { error: 'Hour must be 0 to 23.' };
    if (mm < 0 || mm > 59) return { error: 'Minute must be 0 to 59.' };
    return { hour: hh, minute: mm };
  };
  save.onclick = async () => {
    const p = parse();
    if (p.error) { err.textContent = p.error; err.classList.remove('hidden'); return; }
    const r = await window.rook.groupsCheckinSave({ enabled: !!ci.enabled, hour: p.hour, minute: p.minute, threadId: ci.threadId });
    if (!r || !r.ok) { err.textContent = (r && r.error) || 'Could not save the check-in.'; err.classList.remove('hidden'); return; }
    rulesUi.message = r.message || 'Check-in saved.';
    rulesUi.checkin = { enabled: !!r.checkin.enabled, hour: checkinPad(r.checkin.hour), minute: checkinPad(r.checkin.minute), threadId: Number(r.checkin.threadId) || -1 };
    toast(rulesUi.message);
    renderRules();
  };
  run.onclick = async () => {
    const p = parse();
    if (p.error) { err.textContent = p.error; err.classList.remove('hidden'); return; }
    run.disabled = true;
    const r = await window.rook.groupsCheckinRunNow({ hour: p.hour, minute: p.minute, threadId: ci.threadId });
    run.disabled = false;
    if (!r || !r.ok) { err.textContent = (r && r.error) || 'Could not run the check-in.'; err.classList.remove('hidden'); return; }
    toast(r.message || 'Check-in posted.');
    if (r.threadId) openGroupChat(Number(r.threadId));
  };
  actions.appendChild(save); actions.appendChild(run);
  c.appendChild(actions);
  c.appendChild(err);
  body.appendChild(c);
}

function groupFormBots(state) {
  const selected = groupsUi.form.botIds || [];
  const wrap = el('div', 'p43-bot-pick');
  for (const b of state.bots || []) {
    const row = el('label', 'p43-bot-row');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.id = 'groupBot-' + b.id;
    cb.checked = selected.map(Number).includes(Number(b.id));
    cb.onchange = () => {
      const cur = new Set((groupsUi.form.botIds || []).map(Number));
      if (cb.checked) {
        if (cur.size >= (state.maxBots || 6)) { groupsUi.error = `A group chat allows at most ${state.maxBots || 6} bots.`; cb.checked = false; renderGroups(); return; }
        cur.add(Number(b.id));
      } else cur.delete(Number(b.id));
      groupsUi.form.botIds = [...cur];
      groupsUi.error = '';
    };
    row.appendChild(cb);
    const dot = el('span', 'p43-dot');
    dot.style.background = botColor(b.color);
    row.appendChild(dot);
    row.appendChild(el('span', null, b.name + (b.id === state.leadId ? ' (lead)' : '')));
    wrap.appendChild(row);
  }
  return wrap;
}

async function renderGroups() {
  const body = $('groupsBody');
  if (!body) return;
  body.innerHTML = '';
  const state = await window.rook.groupsGet();
  if (!state || state.off || mode === 'ABLITERATED') {
    const c = el('div', 'card p42-card');
    c.appendChild(el('h3', null, (state && state.line) || 'Groups: off'));
    c.appendChild(el('p', 'muted', (state && state.body) || 'Abliterated mode has no groups, no group history, no lead check-ins and no notifications. Switch to Normal to use group chats.'));
    body.appendChild(c);
    return;
  }
  body.appendChild(el('div', 'page-lead', '2 to 6 bots in one thread. Set who answers to plain text, mention @Name or @everyone, and the lead bot coordinates. A full round has at most 3 bot answers.'));
  if (groupsUi.message) { body.appendChild(el('p', 'p42-info', groupsUi.message)); groupsUi.message = ''; }
  if (groupsUi.error) body.appendChild(el('p', 'status-bad', groupsUi.error));
  const top = el('div', 'p42-actions');
  const newBtn = el('button', 'primary-btn', groupsUi.formOpen ? 'Close group form' : 'New group chat');
  newBtn.type = 'button';
  newBtn.id = 'newGroupBtn';
  newBtn.onclick = () => {
    groupsUi.formOpen = !groupsUi.formOpen;
    groupsUi.editId = null;
    groupsUi.error = '';
    if (groupsUi.formOpen) groupsUi.form = { name: '', botIds: [], everyoneReplies: false };
    renderGroups();
  };
  top.appendChild(newBtn);
  body.appendChild(top);

  if (groupsUi.formOpen) {
    const form = el('div', 'card p42-card p43-form');
    form.appendChild(el('h3', null, groupsUi.editId != null ? 'Edit group' : 'New group'));
    const nameLabel = el('label', 'p42-field'); nameLabel.appendChild(el('span', 'p42-label', 'Group name'));
    const name = p42Input('groupName', 'text', groupsUi.form.name, 'Group name');
    name.maxLength = 40;
    name.oninput = () => { groupsUi.form.name = name.value; };
    nameLabel.appendChild(name); form.appendChild(nameLabel);
    form.appendChild(el('div', 'p42-label', `Pick bots (${state.maxBots || 6} max, at least ${state.minBots || 2})`));
    form.appendChild(groupFormBots(state));
    const everyoneRow = el('label', 'p43-check');
    const everyone = el('input');
    everyone.type = 'checkbox';
    everyone.id = 'groupEveryone';
    everyone.checked = !!groupsUi.form.everyoneReplies;
    everyone.onchange = () => { groupsUi.form.everyoneReplies = everyone.checked; };
    everyoneRow.appendChild(everyone);
    everyoneRow.appendChild(el('span', null, 'Everyone answers to plain messages'));
    form.appendChild(everyoneRow);
    form.appendChild(el('p', 'muted', 'On: plain text goes to up to 3 bots as a full round. Off: plain text goes to the lead bot alone; mention @everyone or @Name to reach others.'));
    const actions = el('div', 'p42-actions');
    const save = el('button', 'primary-btn', groupsUi.editId != null ? 'Save group' : 'Create group');
    save.type = 'button'; save.id = 'groupSaveBtn';
    save.onclick = async () => {
      const payload = { name: groupsUi.form.name, botIds: groupsUi.form.botIds || [], everyoneReplies: !!groupsUi.form.everyoneReplies };
      const r = groupsUi.editId != null ? await window.rook.groupsUpdate(groupsUi.editId, payload) : await window.rook.groupsCreate(payload);
      if (!r || !r.ok) { groupsUi.error = (r && r.error) || 'Could not save the group.'; renderGroups(); return; }
      groupsUi.message = r.message || 'Saved group.';
      const opened = groupsUi.editId == null && r.group ? Number(r.group.id) : null;
      groupsUi.formOpen = false; groupsUi.editId = null; groupsUi.error = '';
      if (opened) openGroupChat(opened); else renderGroups();
    };
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button';
    cancel.onclick = () => { groupsUi.formOpen = false; groupsUi.editId = null; groupsUi.error = ''; renderGroups(); };
    actions.appendChild(save); actions.appendChild(cancel);
    form.appendChild(actions);
    body.appendChild(form);
  }

  const groups = state.groups || [];
  if (!groups.length) {
    body.appendChild(el('div', 'card', 'No group chats yet. Make one with 2 to 6 bots.'));
    return;
  }
  const botName = (id) => (state.bots || []).find((b) => Number(b.id) === Number(id))?.name || `Bot ${id}`;
  for (const g of groups) {
    const c = el('div', 'card p42-card p43-group-card');
    c.appendChild(el('h3', null, g.name));
    c.appendChild(el('div', 'p42-detail', (g.botIds || []).map(botName).join(', ') || 'No bots'));
    c.appendChild(el('div', 'p42-detail', `Plain text: ${g.everyoneReplies ? 'everyone answers' : `${state.leadName || 'Rook'} alone (lead)`}`));
    const actions = el('p42-actions');
    const open = el('button', 'primary-btn', 'Open chat'); open.type = 'button'; open.id = 'openGroup-' + g.id;
    open.onclick = () => openGroupChat(Number(g.id));
    const edit = el('button', 'mini-btn', 'Edit'); edit.type = 'button'; edit.id = 'editGroup-' + g.id;
    edit.onclick = () => { groupsUi.formOpen = true; groupsUi.editId = Number(g.id); groupsUi.error = ''; groupsUi.form = { name: g.name || '', botIds: (g.botIds || []).map(Number), everyoneReplies: !!g.everyoneReplies }; renderGroups(); };
    const del = el('button', 'mini-btn danger', 'Delete'); del.type = 'button'; del.id = 'deleteGroup-' + g.id;
    del.onclick = async () => {
      if (!window.confirm(`Delete group chat ${g.name}? Its local messages are removed.`)) return;
      const r = await window.rook.groupsDelete(g.id);
      if (!r || !r.ok) { toast((r && r.error) || 'Could not delete the group.'); return; }
      groupsUi.message = r.message || `Deleted group chat ${g.name}.`;
      toast(groupsUi.message);
      renderGroups();
    };
    actions.appendChild(open); actions.appendChild(edit); actions.appendChild(del);
    c.appendChild(actions);
    body.appendChild(c);
  }
}

async function loadGroupChat(threadId) {
  const r = await window.rook.groupChat(threadId);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not open the group chat.'); showView('groups'); return; }
  groupChatUi.threadId = Number(threadId);
  groupChatUi.state = r;
  groupChatUi.messages = Array.isArray(r.messages) ? r.messages.slice() : [];
  groupChatUi.thinking = null;
  groupChatUi.busy = false;
  renderGroupChat();
}

function openGroupChat(threadId) {
  groupChatUi = { threadId: Number(threadId), state: null, messages: [], busy: false, thinking: null, loading: true };
  showView('groupChat');
  loadGroupChat(threadId);
}

async function refreshGroupChat() {
  if (currentView !== 'groupChat' || !groupChatUi.threadId) return;
  const r = await window.rook.groupChat(groupChatUi.threadId);
  if (!r || !r.ok) return;
  groupChatUi.state = r;
  groupChatUi.messages = Array.isArray(r.messages) ? r.messages.slice() : [];
  renderGroupChat();
}

function renderGroupChat() {
  const head = $('groupChatHead');
  const box = $('groupChatMessages');
  if (!head || !box) return;
  const st = groupChatUi.state;
  head.innerHTML = '';
  if (!st || st.off) {
    head.appendChild(el('div', 'page-lead', st && st.body ? st.body : 'Groups: off'));
    box.innerHTML = '';
    return;
  }
  const top = el('div', 'group-chat-bar');
  const back = el('button', 'mini-btn', 'Back to Groups'); back.type = 'button'; back.id = 'groupBackBtn';
  back.onclick = () => showView('groups');
  top.appendChild(back);
  const titles = el('div', 'group-chat-titles');
  titles.appendChild(el('div', 'group-chat-title', st.group.name));
  const names = (st.bots || []).map((b) => b.name).join(', ');
  const lead = (st.bots || []).find((b) => Number(b.id) === Number(st.leadId));
  titles.appendChild(el('div', 'group-chat-sub', `${names} · lead: ${lead ? lead.name : 'Rook'} · ${st.group.everyoneReplies ? 'everyone answers' : 'lead answers'}`));
  top.appendChild(titles);
  head.appendChild(top);
  renderGroupMessages();
  updateGroupComposer();
}

function renderGroupMessages() {
  const box = $('groupChatMessages');
  if (!box) return;
  box.innerHTML = '';
  const st = groupChatUi.state;
  if (!st || st.off) return;
  if (!groupChatUi.messages.length && st.intro) {
    box.appendChild(el('div', 'group-system', st.intro));
  }
  for (const m of groupChatUi.messages) {
    if (m.isUser) {
      const row = el('div', 'group-msg user');
      row.appendChild(el('div', 'bubble user-bubble', m.text));
      box.appendChild(row);
    } else if (Number(m.botId) === 0) {
      box.appendChild(el('div', 'group-system', m.text));
    } else {
      const row = el('div', 'group-msg bot');
      const boxB = el('div', 'bubble agent-bubble');
      boxB.style.borderColor = botColor(m.color);
      const name = el('div', 'group-bot-name', m.senderName || 'Bot');
      name.style.color = botColor(m.color);
      boxB.appendChild(name);
      boxB.appendChild(el('p', 'bubble-text', m.text));
      row.appendChild(boxB);
      box.appendChild(row);
    }
  }
  if (groupChatUi.thinking) {
    const th = groupChatUi.thinking;
    const line = el('div', 'group-thinking', `${th.name} is thinking...${th.label ? ' ' + th.label : ''}`);
    line.style.color = botColor(th.color);
    box.appendChild(line);
  }
  const sc = box.closest('.chat-scroll');
  if (sc) sc.scrollTop = sc.scrollHeight;
}

function updateGroupComposer() {
  const btn = $('groupSendBtn');
  const inp = $('groupInput');
  if (!btn || !inp) return;
  btn.disabled = !!groupChatUi.busy;
  inp.disabled = !!groupChatUi.busy;
  btn.classList.toggle('disabled', !!groupChatUi.busy);
}

async function sendGroupMessage() {
  if (groupChatUi.busy || !groupChatUi.threadId) return;
  const inp = $('groupInput');
  const text = String(inp.value || '').trim();
  if (!text) return;
  inp.value = '';
  groupChatUi.busy = true;
  updateGroupComposer();
  const r = await window.rook.groupSend(groupChatUi.threadId, text);
  groupChatUi.busy = false;
  if (r && r.messages) groupChatUi.messages = r.messages.slice();
  if (!r || !r.ok) { toast((r && r.error) || 'Could not send to the group.'); }
  renderGroupMessages();
  updateGroupComposer();
}

// ---- Piece 72: Teams screen, rules, run chat, history and .rookpack settings ----
function teamFormBots(state) {
  const selected = (teamsUi.form.botIds || []).map(Number);
  const wrap = el('div', 'team-bot-pick');
  for (const b of state.bots || []) {
    const row = el('label', 'p43-bot-row');
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.id = 'teamFormBot-' + b.id; cb.checked = selected.includes(Number(b.id));
    cb.onchange = () => {
      const cur = new Set((teamsUi.form.botIds || []).map(Number));
      if (cb.checked) {
        if (cur.size >= (state.maxBots || 6)) { teamsUi.error = `A team allows at most ${state.maxBots || 6} bots.`; cb.checked = false; renderTeams(); return; }
        cur.add(Number(b.id));
      } else cur.delete(Number(b.id));
      teamsUi.form.botIds = [...cur];
      teamsUi.error = '';
    };
    row.appendChild(cb);
    const dot = el('span', 'p43-dot'); dot.style.background = botColor(b.color); row.appendChild(dot);
    row.appendChild(el('span', null, `${b.name} — ${b.job || 'No role set yet'}`));
    wrap.appendChild(row);
  }
  return wrap;
}

function teamRulesCard(state, t) {
  const draft = teamRulesDraft && Number(teamRulesDraft.teamId) === Number(t.id) ? teamRulesDraft : null;
  if (!draft) return null;
  const card = el('div', 'card p42-card team-rules-card'); card.id = 'teamRulesCard-' + t.id;
  card.appendChild(el('h3', null, `Run rules for ${t.name}`));
  card.appendChild(el('p', 'muted', 'These rules apply only to team runs. The bots themselves do not change.'));
  for (const b of t.bots || []) {
    const box = el('div', 'team-rule-bot');
    box.appendChild(el('div', 'team-rule-name', `${b.name} — ${b.role || 'No role set yet'}`));
    const mLab = el('label', 'p42-field'); mLab.appendChild(el('span', 'p42-label', `Model for ${b.name} (blank uses the bot's model)`));
    const mIn = document.createElement('input'); mIn.type = 'text'; mIn.id = `ruleModel-${t.id}-${b.id}`; mIn.value = (draft.models || {})[String(b.id)] || ''; mIn.placeholder = b.model || 'Shared model chain'; mIn.maxLength = 60;
    mIn.oninput = () => { draft.models = draft.models || {}; draft.models[String(b.id)] = mIn.value; };
    mLab.appendChild(mIn); box.appendChild(mLab);
    box.appendChild(el('div', 'p42-label', `Apps ${b.name} may touch`));
    const appsWrap = el('div', 'team-app-grid');
    for (const app of state.apps || []) {
      const row = el('label', 'p43-check');
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = `ruleApp-${t.id}-${b.id}-${app.key}`;
      cb.checked = ((draft.apps || {})[String(b.id)] || []).includes(app.key);
      cb.onchange = () => {
        const cur = new Set(((draft.apps || {})[String(b.id)] || []));
        if (cb.checked) cur.add(app.key); else cur.delete(app.key);
        draft.apps = draft.apps || {}; draft.apps[String(b.id)] = [...cur];
      };
      row.appendChild(cb); row.appendChild(el('span', null, app.label)); appsWrap.appendChild(row);
    }
    box.appendChild(appsWrap);
    card.appendChild(box);
  }
  const limLab = el('label', 'p42-field'); limLab.appendChild(el('span', 'p42-label', `Step limit per run (1 to ${state.maxStepLimit || 8})`));
  const limIn = document.createElement('input'); limIn.type = 'number'; limIn.id = 'ruleStepLimit-' + t.id; limIn.min = '1'; limIn.max = String(state.maxStepLimit || 8); limIn.value = String(draft.stepLimit || state.defaultStepLimit || 4);
  limIn.oninput = () => { draft.stepLimit = Number(limIn.value) || 1; };
  limLab.appendChild(limIn); card.appendChild(limLab);
  card.appendChild(el('div', 'p42-label', 'Never without an approval card'));
  for (const [key, label, id] of [['requireSend', 'Send (email, SMS, messages, posts)', 'Send'], ['requirePay', 'Pay (payments, booking confirm, refunds)', 'Pay'], ['requireDelete', 'Delete (tasks, events, timers)', 'Delete']]) {
    const row = el('label', 'p43-check');
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = `rule${id}-${t.id}`; cb.checked = draft[key] !== false;
    cb.onchange = () => { draft[key] = cb.checked; };
    row.appendChild(cb); row.appendChild(el('span', null, label)); card.appendChild(row);
  }
  card.appendChild(el('p', 'muted', 'Ticked items always open an approval card in the piece 70 Approval Inbox, even if Auto Review would allow them.'));
  const row = el('div', 'p42-actions');
  const save = el('button', 'primary-btn', 'Save rules'); save.type = 'button'; save.id = 'ruleSave-' + t.id;
  save.onclick = async () => {
    const r = await window.rook.teamRulesSave(t.id, draft);
    if (!r || !r.ok) { teamsUi.error = (r && r.error) || 'Could not save the rules.'; renderTeams(); return; }
    teamsUi.message = r.message || 'Saved team rules.'; teamsUi.error = ''; teamsUi.rulesOpen = null; teamRulesDraft = null;
    toast(teamsUi.message); renderTeams();
  };
  const cancel = el('button', 'mini-btn', 'Close rules'); cancel.type = 'button';
  cancel.onclick = () => { teamsUi.rulesOpen = null; teamRulesDraft = null; renderTeams(); };
  row.appendChild(save); row.appendChild(cancel); card.appendChild(row);
  return card;
}

let teamsRenderSeq = 0;
async function renderTeams() {
  const body = $('teamsBody');
  if (!body) return;
  const seq = ++teamsRenderSeq;
  const state = await window.rook.teamsGet();
  if (seq !== teamsRenderSeq) return;
  body.innerHTML = '';
  body.appendChild(el('h2', 'hub-title', 'Teams'));
  if (!state || state.off || mode === 'ABLITERATED') {
    const c = el('div', 'card'); c.id = 'teamsOff';
    c.appendChild(el('h3', null, (state && state.line) || 'Teams: off'));
    c.appendChild(el('p', 'muted', (state && state.body) || 'Abliterated mode has no teams, no team runs, no team history and no team packs. Switch to Normal to use teams.'));
    body.appendChild(c);
    return;
  }
  body.appendChild(el('div', 'page-lead', 'A team is 2 to 6 saved bots with one lead. The lead picks who takes the task first, splits the goal into steps and hands them out. Each team keeps its own run rules and last runs.'));
  if (teamsUi.message) { const p = el('p', 'status-ok', teamsUi.message); p.id = 'teamsMessage'; body.appendChild(p); teamsUi.message = ''; }
  if (teamsUi.error) { const p = el('p', 'status-bad', teamsUi.error); p.id = 'teamsError'; body.appendChild(p); teamsUi.error = ''; }
  if (teamsUi.importError) { const p = el('p', 'status-bad', teamsUi.importError); p.id = 'teamImportError'; body.appendChild(p); }

  const top = el('div', 'p42-actions');
  const newBtn = el('button', 'primary-btn', teamsUi.formOpen && teamsUi.editId == null ? 'Close team form' : 'New team'); newBtn.type = 'button'; newBtn.id = 'newTeamBtn';
  newBtn.onclick = () => {
    if (teamsUi.formOpen && teamsUi.editId == null) teamsUi.formOpen = false;
    else { teamsUi.formOpen = true; teamsUi.editId = null; teamsUi.form = { name: '', botIds: [], leadId: -1, handoff: '' }; }
    teamsUi.error = ''; renderTeams();
  };
  const imp = el('button', 'mini-btn', 'Import team pack'); imp.type = 'button'; imp.id = 'teamImportBtn';
  imp.onclick = async () => {
    teamsUi.importError = ''; teamsUi.importPreview = null; teamsUi.importText = '';
    const r = await window.rook.teamPickPack();
    if (!r || !r.ok) { if (!r || !r.canceled) teamsUi.importError = (r && r.error) || 'Could not read that team pack.'; renderTeams(); return; }
    teamsUi.importPreview = r.preview; teamsUi.importText = r.packText; renderTeams();
  };
  top.appendChild(newBtn); top.appendChild(imp); body.appendChild(top);

  if (teamsUi.importPreview) {
    const p = teamsUi.importPreview;
    const card = el('div', 'card team-import-card'); card.id = 'teamImportPreview';
    card.appendChild(el('h3', null, `Import team pack: ${p.name}`));
    if (p.settingsLine) card.appendChild(el('div', 'p42-detail', p.settingsLine));
    card.appendChild(el('div', 'p42-detail', 'Bots: ' + ((p.botNames || []).join(', ') || 'none')));
    card.appendChild(el('p', 'muted', 'Lead and run rules from the file are applied by bot name. Bots that are missing are added. Secrets are refused before anything is saved. ' + 'No share link service is built in Rook, so the pack file is the handoff.'));
    const row = el('div', 'p42-actions');
    const add = el('button', 'primary-btn', 'Import team'); add.type = 'button'; add.id = 'teamImportConfirm';
    add.onclick = async () => {
      const r = await window.rook.teamImportPack(teamsUi.importText);
      if (!r || !r.ok) { teamsUi.importError = (r && r.error) || 'Could not import that team pack.'; renderTeams(); return; }
      teamsUi.message = r.message || 'Imported team.'; teamsUi.importError = ''; teamsUi.importPreview = null; teamsUi.importText = '';
      renderTeams();
    };
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.id = 'teamImportCancel';
    cancel.onclick = () => { teamsUi.importPreview = null; teamsUi.importText = ''; teamsUi.importError = ''; renderTeams(); };
    row.appendChild(add); row.appendChild(cancel); card.appendChild(row); body.appendChild(card);
  }

  if (teamsUi.deleteId != null) {
    const t = (state.teams || []).find((x) => Number(x.id) === Number(teamsUi.deleteId));
    if (t) {
      const card = el('div', 'card team-delete-card'); card.id = 'deleteTeamCard';
      card.appendChild(el('h3', null, `Delete team ${t.name}?`));
      card.appendChild(el('p', null, 'This removes the team, its run history and its thread. The bots themselves are not deleted — their chats, memory and settings stay.'));
      const row = el('div', 'p42-actions');
      const yes = el('button', 'primary-btn danger', 'Delete team'); yes.type = 'button'; yes.id = 'confirmDeleteTeam';
      yes.onclick = async () => {
        const r = await window.rook.teamsDelete(t.id);
        teamsUi.deleteId = null;
        if (!r || !r.ok) { teamsUi.error = (r && r.error) || 'Could not delete the team.'; renderTeams(); return; }
        teamsUi.message = r.message || `Deleted team ${t.name}. The bots were kept.`; toast(teamsUi.message); renderTeams();
      };
      const no = el('button', 'mini-btn', 'Keep team'); no.type = 'button'; no.id = 'cancelDeleteTeam';
      no.onclick = () => { teamsUi.deleteId = null; renderTeams(); };
      row.appendChild(yes); row.appendChild(no); card.appendChild(row); body.appendChild(card);
    }
  }

  if (teamsUi.formOpen) {
    const form = el('div', 'card p42-card team-form-card'); form.id = 'teamForm';
    form.appendChild(el('h3', null, teamsUi.editId != null ? 'Edit team' : 'New team'));
    const nLab = el('label', 'p42-field'); nLab.appendChild(el('span', 'p42-label', 'Team name'));
    const nIn = p42Input('teamNameInput', 'text', teamsUi.form.name, 'For example: Release desk'); nIn.maxLength = 60;
    nIn.oninput = () => { teamsUi.form.name = nIn.value; };
    nLab.appendChild(nIn); form.appendChild(nLab);
    form.appendChild(el('div', 'p42-label', `Pick bots (${state.minBots || 2} to ${state.maxBots || 6})`));
    form.appendChild(teamFormBots(state));
    const lLab = el('label', 'p42-field'); lLab.appendChild(el('span', 'p42-label', 'Lead bot (takes the task first, breaks it into steps and hands steps out)'));
    const lSel = document.createElement('select'); lSel.id = 'teamFormLead'; lSel.className = 'p42-input';
    for (const b of state.bots || []) {
      if (!(teamsUi.form.botIds || []).map(Number).includes(Number(b.id))) continue;
      const opt = document.createElement('option'); opt.value = String(b.id); opt.textContent = `${b.name} — ${b.job || 'No role set yet'}`; opt.selected = Number(teamsUi.form.leadId) === Number(b.id); lSel.appendChild(opt);
    }
    lSel.onchange = () => { teamsUi.form.leadId = Number(lSel.value); };
    lLab.appendChild(lSel); form.appendChild(lLab);
    const row = el('div', 'p42-actions');
    const save = el('button', 'primary-btn', teamsUi.editId != null ? 'Save team' : 'Create team'); save.type = 'button'; save.id = 'teamSaveBtn';
    save.onclick = async () => {
      const payload = { name: teamsUi.form.name, botIds: teamsUi.form.botIds || [], leadId: Number(teamsUi.form.leadId) || -1, handoff: teamsUi.form.handoff || '' };
      const r = teamsUi.editId != null ? await window.rook.teamsUpdate({ ...payload, id: teamsUi.editId }) : await window.rook.teamsCreate(payload);
      if (!r || !r.ok) { teamsUi.error = (r && r.error) || 'Could not save the team.'; renderTeams(); return; }
      teamsUi.message = r.message || 'Saved team.'; teamsUi.error = ''; teamsUi.formOpen = false; teamsUi.editId = null;
      toast(teamsUi.message); renderTeams();
    };
    const cancel = el('button', 'mini-btn', 'Cancel'); cancel.type = 'button'; cancel.id = 'teamFormCancel';
    cancel.onclick = () => { teamsUi.formOpen = false; teamsUi.editId = null; teamsUi.error = ''; renderTeams(); };
    row.appendChild(save); row.appendChild(cancel); form.appendChild(row); body.appendChild(form);
  }

  const teams = state.teams || [];
  if (!teams.length) {
    const c = el('div', 'card'); c.id = 'teamsEmpty'; c.appendChild(el('div', null, 'No teams yet. Create one from 2 to 6 bots.')); body.appendChild(c); return;
  }
  const activeNonMembers = (t) => (state.bots || []).filter((b) => !(t.botIds || []).map(Number).includes(Number(b.id)));
  for (const t of teams) {
    const c = el('div', 'card p42-card team-card'); c.id = 'teamCard-' + t.id;
    const head = el('div', 'team-card-head');
    head.appendChild(el('h3', null, t.name));
    head.appendChild(el('span', 'hub-tag team-lead-badge', `Lead: ${t.leadName || 'Rook'}`));
    c.appendChild(head);
    c.appendChild(el('div', 'p42-detail', `Lead: ${t.leadName || 'Rook'} takes the task first, breaks it into steps and hands steps to the others.`));
    for (const b of t.bots || []) {
      const row = el('div', 'team-bot-row'); row.id = `teamBot-${t.id}-${b.id}`;
      const dot = el('span', 'p43-dot'); dot.style.background = botColor(b.color); row.appendChild(dot);
      const info = el('div', 'team-bot-info');
      info.appendChild(el('div', 'team-bot-name', `${b.name}${b.isLead ? ' (lead)' : ''} — ${b.role || 'No role set yet'}`));
      const modelLine = `Model: ${b.model || 'shared chain'} · Apps: ${b.allowedApps === null ? 'all' : (b.allowedApps && b.allowedApps.length ? b.allowedApps.join(', ') : 'none')}`;
      info.appendChild(el('div', 'muted team-bot-meta', modelLine));
      row.appendChild(info);
      if ((t.bots || []).length > 2 && !b.isLead) {
        const rm = el('button', 'mini-btn', 'Remove'); rm.type = 'button'; rm.id = `removeBot-${t.id}-${b.id}`;
        rm.onclick = async () => {
          const ids = (t.botIds || []).map(Number).filter((id) => Number(id) !== Number(b.id));
          const r = await window.rook.teamsUpdate({ id: t.id, name: t.name, botIds: ids, leadId: t.leadId, handoff: t.handoff || '' });
          if (!r || !r.ok) { teamsUi.error = (r && r.error) || 'Could not remove that bot.'; renderTeams(); return; }
          teamsUi.message = `Removed ${b.name} from ${t.name}. The bot was kept.`; renderTeams();
        };
        row.appendChild(rm);
      }
      c.appendChild(row);
    }
    const leadLab = el('label', 'p42-field team-lead-field'); leadLab.appendChild(el('span', 'p42-label', 'Lead bot'));
    const leadSel = document.createElement('select'); leadSel.id = 'teamLeadSelect-' + t.id; leadSel.className = 'p42-input';
    for (const b of t.bots || []) {
      const opt = document.createElement('option'); opt.value = String(b.id); opt.textContent = b.name; opt.selected = Number(b.id) === Number(t.leadId); leadSel.appendChild(opt);
    }
    leadSel.onchange = async () => {
      const r = await window.rook.teamSetLead(t.id, Number(leadSel.value));
      if (!r || !r.ok) { teamsUi.error = (r && r.error) || 'Could not change the lead.'; renderTeams(); return; }
      teamsUi.message = r.message || `Lead changed to ${leadSel.options[leadSel.selectedIndex].textContent}.`; toast(teamsUi.message); renderTeams();
    };
    leadLab.appendChild(leadSel); c.appendChild(leadLab);
    const rules = t.rules || {};
    const approvalLine = [rules.requireSend !== false ? 'send' : '', rules.requirePay !== false ? 'pay' : '', rules.requireDelete !== false ? 'delete' : ''].filter(Boolean).join(', ');
    const rulesLine = el('div', 'p42-detail team-rules-summary', `Rules: up to ${rules.stepLimit || 4} steps per run · Approval cards: ${approvalLine || 'none'}`); rulesLine.id = 'teamRulesSummary-' + t.id; c.appendChild(rulesLine);
    const actions = el('div', 'p42-actions');
    const run = el('button', 'primary-btn', 'Run chat'); run.type = 'button'; run.id = 'openTeam-' + t.id; run.onclick = () => openTeamChat(t.id);
    const rulesBtn = el('button', 'mini-btn', 'Rules'); rulesBtn.type = 'button'; rulesBtn.id = 'rulesTeam-' + t.id;
    rulesBtn.onclick = () => {
      if (Number(teamsUi.rulesOpen) === Number(t.id)) { teamsUi.rulesOpen = null; teamRulesDraft = null; renderTeams(); return; }
      const apps = state.apps || [];
      const draft = { teamId: t.id, stepLimit: rules.stepLimit || state.defaultStepLimit || 4, requireSend: rules.requireSend !== false, requirePay: rules.requirePay !== false, requireDelete: rules.requireDelete !== false, models: { ...(rules.models || {}) }, apps: {} };
      for (const b of t.bots || []) draft.apps[String(b.id)] = b.allowedApps === null ? apps.map((a) => a.key) : (b.allowedApps || []).slice();
      teamsUi.rulesOpen = t.id; teamRulesDraft = draft; renderTeams();
    };
    const addBtn = el('button', 'mini-btn', `Add bot${activeNonMembers(t).length ? '' : ' (all in)'}`); addBtn.type = 'button'; addBtn.id = 'addBotTeam-' + t.id; addBtn.disabled = !activeNonMembers(t).length || (t.bots || []).length >= (state.maxBots || 6);
    addBtn.onclick = () => { teamsUi.addOpen = Number(teamsUi.addOpen) === Number(t.id) ? null : t.id; renderTeams(); };
    const edit = el('button', 'mini-btn', 'Edit'); edit.type = 'button'; edit.id = 'editTeam-' + t.id;
    edit.onclick = () => { teamsUi.formOpen = true; teamsUi.editId = Number(t.id); teamsUi.form = { name: t.name || '', botIds: (t.botIds || []).map(Number), leadId: t.leadId, handoff: t.handoff || '' }; teamsUi.error = ''; renderTeams(); };
    const exp = el('button', 'mini-btn', 'Export'); exp.type = 'button'; exp.id = 'exportTeam-' + t.id;
    exp.onclick = async () => {
      const r = await window.rook.teamExportPack(t.id);
      if (!r || !r.ok) { if (!r || !r.canceled) { teamsUi.error = (r && r.error) || 'Could not export that team pack.'; renderTeams(); } return; }
      teamsUi.message = r.message || 'Exported team pack.'; teamsUi.error = ''; renderTeams();
    };
    const del = el('button', 'mini-btn danger', 'Delete'); del.type = 'button'; del.id = 'deleteTeam-' + t.id;
    del.onclick = () => { teamsUi.deleteId = t.id; renderTeams(); };
    actions.appendChild(run); actions.appendChild(rulesBtn); actions.appendChild(addBtn); actions.appendChild(edit); actions.appendChild(exp); actions.appendChild(del); c.appendChild(actions);
    if (Number(teamsUi.addOpen) === Number(t.id)) {
      const row = el('div', 'team-add-row'); row.id = 'teamAddRow-' + t.id;
      const sel = document.createElement('select'); sel.id = 'teamAddSelect-' + t.id; sel.className = 'p42-input';
      for (const b of activeNonMembers(t)) { const opt = document.createElement('option'); opt.value = String(b.id); opt.textContent = `${b.name} — ${b.job || 'No role set yet'}`; sel.appendChild(opt); }
      const add = el('button', 'primary-btn', 'Add to team'); add.type = 'button'; add.id = 'teamAddSave-' + t.id;
      add.onclick = async () => {
        const id = Number(sel.value); if (!id) return;
        const r = await window.rook.teamsUpdate({ id: t.id, name: t.name, botIds: [...(t.botIds || []).map(Number), id], leadId: t.leadId, handoff: t.handoff || '' });
        if (!r || !r.ok) { teamsUi.error = (r && r.error) || 'Could not add that bot.'; renderTeams(); return; }
        teamsUi.message = `Added bot to ${t.name}.`; teamsUi.addOpen = null; renderTeams();
      };
      row.appendChild(sel); row.appendChild(add); c.appendChild(row);
    }
    const rc = teamRulesCard(state, t); if (rc) c.appendChild(rc);
    const hist = el('div', 'team-history'); hist.id = 'teamHistory-' + t.id;
    hist.appendChild(el('h4', null, 'Last runs'));
    if (!(t.history || []).length) hist.appendChild(el('div', 'muted', 'No runs yet.'));
    for (const h of t.history || []) {
      const item = el('div', 'team-history-row');
      item.appendChild(el('div', 'team-history-goal', `Goal: ${h.goal}`));
      item.appendChild(el('div', 'team-history-result', `${h.statusLine} — ${h.result}`));
      item.appendChild(el('div', 'muted', 'Who did what: ' + ((h.who || []).join('; ') || 'No steps')));
      item.appendChild(el('div', 'muted', h.usage || 'Tokens: not known · Cost: not known'));
      hist.appendChild(item);
    }
    c.appendChild(hist);
    body.appendChild(c);
  }
}

async function openTeamChat(teamId) {
  if (mode === 'ABLITERATED') { toast('Teams: off'); return; }
  teamChatUi = { teamId: Number(teamId), state: null, messages: [], busy: false, thinking: null };
  showView('teamChat');
  await refreshTeamChat();
}

async function refreshTeamChat() {
  if (currentView !== 'teamChat' || !teamChatUi.teamId) return;
  const r = await window.rook.teamChat(teamChatUi.teamId);
  if (!r || !r.ok) { toast((r && r.error) || 'Could not open the team chat.'); showView('teams'); return; }
  teamChatUi.state = r; teamChatUi.messages = Array.isArray(r.messages) ? r.messages.slice() : [];
  renderTeamChat();
}

function renderTeamChat() {
  const head = $('teamChatHead'); const box = $('teamChatMessages');
  if (!head || !box) return;
  const st = teamChatUi.state; head.innerHTML = '';
  if (!st || st.off) { head.appendChild(el('div', 'page-lead', (st && st.body) || 'Teams: off')); box.innerHTML = ''; return; }
  const top = el('div', 'group-chat-bar');
  const back = el('button', 'mini-btn', 'Back to Teams'); back.type = 'button'; back.id = 'teamBackBtn'; back.onclick = () => showView('teams'); top.appendChild(back);
  const titles = el('div', 'group-chat-titles');
  titles.appendChild(el('div', 'group-chat-title', st.team.name));
  const rules = st.team.rules || {};
  titles.appendChild(el('div', 'group-chat-sub', `Lead: ${st.team.leadName || 'Rook'} · up to ${rules.stepLimit || 4} steps · approval cards for send, pay and delete`));
  top.appendChild(titles); head.appendChild(top);
  renderTeamMessages(); updateTeamComposer();
}

function renderTeamMessages() {
  const box = $('teamChatMessages'); if (!box) return;
  box.innerHTML = '';
  const st = teamChatUi.state; if (!st || st.off) return;
  if (!teamChatUi.messages.length) box.appendChild(el('div', 'group-system', `Give ${st.team.name} one goal. ${st.team.leadName || 'Rook'} leads: it splits the goal into steps, hands them to the team and ends with one answer and a short table.`));
  for (const m of teamChatUi.messages) {
    if (m.isUser) { const row = el('div', 'group-msg user'); row.appendChild(el('div', 'bubble user-bubble', m.text)); box.appendChild(row); }
    else if (m.kind === 'table' && Array.isArray(m.table)) {
      const wrap = el('div', 'team-table-wrap');
      wrap.appendChild(el('h4', null, m.text || 'Who did what'));
      const table = el('table', 'team-table');
      const thead = el('thead'); const hr = el('tr'); for (const h of ['Bot', 'Step', 'Result']) hr.appendChild(el('th', null, h)); thead.appendChild(hr); table.appendChild(thead);
      const tbody = el('tbody');
      for (const r of m.table) { const tr = el('tr'); tr.appendChild(el('td', null, r.bot)); tr.appendChild(el('td', null, r.step)); tr.appendChild(el('td', null, r.status === 'done' ? (r.result || 'Done') : 'Could not do it')); tbody.appendChild(tr); }
      table.appendChild(tbody); wrap.appendChild(table); box.appendChild(wrap);
    } else if (Number(m.botId) === 0) box.appendChild(el('div', 'group-system', m.text));
    else {
      const row = el('div', 'group-msg bot'); const bub = el('div', 'bubble agent-bubble'); bub.style.borderColor = botColor(m.color);
      const name = el('div', 'group-bot-name', m.senderName || 'Bot'); name.style.color = botColor(m.color); bub.appendChild(name);
      const t = el('p', 'bubble-text', m.text); t.style.whiteSpace = 'pre-wrap'; bub.appendChild(t); row.appendChild(bub); box.appendChild(row);
    }
  }
  if (teamChatUi.thinking) { const th = teamChatUi.thinking; const line = el('div', 'group-thinking', `${th.name} is working...${th.label ? ' ' + th.label : ''}`); line.style.color = botColor(th.color); box.appendChild(line); }
  const sc = box.closest('.chat-scroll'); if (sc) sc.scrollTop = sc.scrollHeight;
}

function updateTeamComposer() {
  const btn = $('teamSendBtn'); const inp = $('teamInput'); if (!btn || !inp) return;
  btn.disabled = !!teamChatUi.busy; inp.disabled = !!teamChatUi.busy; btn.classList.toggle('disabled', !!teamChatUi.busy);
}

async function sendTeamGoal() {
  if (teamChatUi.busy || !teamChatUi.teamId) return;
  const inp = $('teamInput'); const text = String(inp.value || '').trim(); if (!text) return;
  inp.value = ''; teamChatUi.busy = true; updateTeamComposer();
  const r = await window.rook.teamRun(teamChatUi.teamId, text);
  teamChatUi.busy = false;
  if (r && r.messages) teamChatUi.messages = r.messages.slice();
  if (!r || !r.ok) toast((r && r.error) || 'Could not run the team.');
  renderTeamMessages(); updateTeamComposer();
}

