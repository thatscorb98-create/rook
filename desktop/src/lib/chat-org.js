'use strict';
// Piece 74: chat organisation rules. Pure data only, so the window, main process and tests share one set of words.
// Mirrors ChatOrgRules in app/src/main/java/com/corbin/pocketagent/ChatOrg.kt.

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TITLE = 48;
const DEFAULT_SECTIONS = ['Daily', 'Work', 'Team', 'Bots'];

const GREETING = new Set([
  'hi', 'hello', 'hey', 'yo', 'ok', 'okay', 'thanks', 'thank', 'please', 'can', 'could', 'would',
  'will', 'you', 'your', 'me', 'my', 'i', 'we', 'us', 'just', 'need', 'want', 'and', 'tell', 'ask',
]);

function oneLine(value, max = 120) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  const n = Math.max(1, Math.trunc(Number(max) || 120));
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

function cleanText(value) {
  return String(value == null ? '' : value)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/^[\s>#*\-•\d.)]+/, '')
    .replace(/[*_~#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Short title from the first real user exchange. Accepts a string or a list of messages ({role, content}). */
function suggestTitle(input) {
  let source = '';
  if (Array.isArray(input)) {
    const first = input.find((m) => m && String(m.role || '').toLowerCase() === 'user' && cleanText(m.content));
    const fallback = input.find((m) => m && cleanText(m.content));
    source = cleanText((first || fallback || {}).content || '');
  } else {
    source = cleanText(input);
  }
  if (!source) return 'New chat';
  const words = source.split(' ').map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9']+$/g, '')).filter(Boolean);
  const meaningful = words.filter((w) => !GREETING.has(w.toLowerCase()));
  const picked = (meaningful.length ? meaningful : words).slice(0, 6);
  let title = picked.join(' ').trim();
  if (!title) return 'New chat';
  if (title.length > MAX_TITLE) title = title.slice(0, MAX_TITLE - 1).trimEnd() + '…';
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function dayStart(at) {
  const d = new Date(Number(at) || 0);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function groupKey(at, now = Date.now()) {
  const t = Number(at) || 0;
  if (t <= 0) return 'older';
  const today = dayStart(now);
  const day = dayStart(t);
  if (day === today) return 'today';
  if (day === today - DAY_MS) return 'yesterday';
  if (day > today - 7 * DAY_MS) return 'week';
  return 'older';
}

const GROUP_LABELS = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['week', 'This week'],
  ['older', 'Older'],
];

function groupChats(sessions, now = Date.now(), opts = {}) {
  const includeHidden = !!opts.includeHidden;
  const list = (Array.isArray(sessions) ? sessions : [])
    .filter((s) => s && (includeHidden || !s.hidden))
    .slice()
    .sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || ((Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)) || ((Number(b.id) || 0) - (Number(a.id) || 0)));
  const buckets = new Map(GROUP_LABELS.map(([key]) => [key, []]));
  for (const s of list) buckets.get(groupKey(s.updatedAt || s.createdAt, now)).push(s);
  return GROUP_LABELS.map(([key, label]) => ({ key, label, items: buckets.get(key) })).filter((g) => g.items.length);
}

/** All text matches in chat order. Each match is {messageIndex, start, length}. No matches for an empty query. */
function findMatches(messages, query) {
  const q = String(query == null ? '' : query).trim().toLowerCase();
  if (!q) return [];
  const out = [];
  const list = Array.isArray(messages) ? messages : [];
  for (let i = 0; i < list.length; i++) {
    const text = String((list[i] && (list[i].content != null ? list[i].content : list[i].text)) || '').toLowerCase();
    if (!text) continue;
    let from = 0;
    while (from <= text.length - q.length) {
      const at = text.indexOf(q, from);
      if (at < 0) break;
      out.push({ messageIndex: i, start: at, length: q.length });
      from = at + Math.max(1, q.length);
    }
  }
  return out;
}

function stepMatch(matches, index, dir) {
  const count = Array.isArray(matches) ? matches.length : 0;
  if (count === 0) return -1;
  const cur = Number.isFinite(Number(index)) ? Math.trunc(Number(index)) : 0;
  if (!Number.isFinite(Number(index)) || cur < 0) return 0;
  const next = cur + (Number(dir) < 0 ? -1 : 1);
  return ((next % count) + count) % count;
}

function unreadForBot(sessions, botId) {
  return (Array.isArray(sessions) ? sessions : [])
    .filter((s) => s && !s.hidden && Number(s.botId) === Number(botId))
    .reduce((sum, s) => sum + Math.max(0, Math.trunc(Number(s.unread) || 0)), 0);
}

function totalUnread(sessions, extraWaiting = 0) {
  const chats = (Array.isArray(sessions) ? sessions : [])
    .filter((s) => s && !s.hidden)
    .reduce((sum, s) => sum + Math.max(0, Math.trunc(Number(s.unread) || 0)), 0);
  return chats + Math.max(0, Math.trunc(Number(extraWaiting) || 0));
}

function sectionName(value) {
  const s = oneLine(value, 20).replace(/[<>]/g, '');
  return s || 'Bots';
}

/**
 * Orders bots into visible sections. Pinned bots first, then the order he set, then name.
 * Hidden bots are left out unless includeHidden is true.
 */
function organizeBots(bots, opts = {}) {
  const includeHidden = !!opts.includeHidden;
  const order = [];
  const wanted = Array.isArray(opts.sectionOrder) ? opts.sectionOrder : DEFAULT_SECTIONS;
  for (const raw of wanted) {
    const name = sectionName(raw);
    if (name && !order.includes(name)) order.push(name);
  }
  if (!order.includes('Bots')) order.push('Bots');
  const all = (Array.isArray(bots) ? bots : []).filter(Boolean);
  const visible = all.filter((b) => includeHidden || !b.hidden);
  const names = [...order];
  for (const b of visible) {
    const n = sectionName(b.section);
    if (!names.includes(n)) names.push(n);
  }
  const sections = [];
  for (const name of names) {
    const items = visible
      .filter((b) => sectionName(b.section) === name)
      .slice()
      .sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) ||
        ((Number(a.order) || 0) - (Number(b.order) || 0)) ||
        String(a.name || '').localeCompare(String(b.name || '')) ||
        ((Number(a.id) || 0) - (Number(b.id) || 0)));
    if (items.length) sections.push({ name, bots: items });
  }
  return sections;
}

/** Moves one bot one step up or down inside its section order, and returns the new order values. */
function moveBot(bots, botId, dir) {
  const all = (Array.isArray(bots) ? bots : []).filter((b) => b && !b.hidden);
  const target = all.find((b) => Number(b.id) === Number(botId));
  if (!target) return [];
  const section = sectionName(target.section);
  const list = all
    .filter((b) => sectionName(b.section) === section)
    .slice()
    .sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || ((Number(a.order) || 0) - (Number(b.order) || 0)) || String(a.name || '').localeCompare(String(b.name || '')));
  const i = list.findIndex((b) => Number(b.id) === Number(target.id));
  const j = i + (Number(dir) < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return list.map((b) => ({ id: Number(b.id), order: Number(b.order) || 0 }));
  const tmp = list[i];
  list[i] = list[j];
  list[j] = tmp;
  return list.map((b, idx) => ({ id: Number(b.id), order: idx }));
}

/** Live bot state in person voice: Working, Waiting for you, Idle (or Paused). */
function liveState(bot, runs = [], waiting = 0, busy = false) {
  const b = bot || {};
  const wait = Array.isArray(waiting) ? waiting.length : Math.max(0, Math.trunc(Number(waiting) || 0));
  const list = Array.isArray(runs) ? runs.filter(Boolean) : [];
  const active = list.find((r) => r.status === 'running') || list.find((r) => r.status === 'queued');
  if (b.paused) return { key: 'paused', label: 'Idle', line: 'paused for now.' };
  if (wait > 0) return { key: 'waiting', label: 'Waiting for you', line: wait === 1 ? 'needs your approval to keep going.' : `needs ${wait} approvals to keep going.` };
  if (active || busy) {
    const step = active && (active.lastNote || active.step || active.lastStep);
    const prompt = active && active.prompt ? oneLine(active.prompt, 36) : '';
    let line = 'working on the answer...';
    if (step) line = oneLine(step, 60).toLowerCase();
    else if (prompt) line = `working on "${prompt}"...`;
    return { key: 'working', label: 'Working', line };
  }
  const job = oneLine(b.job, 60);
  return { key: 'idle', label: 'Idle', line: job ? job.toLowerCase() : 'here when you need help.' };
}

function timeLabel(at, now = Date.now()) {
  const t = Number(at) || 0;
  if (!t) return '';
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  const key = groupKey(t, now);
  if (key === 'today') return `${p(d.getHours())}:${p(d.getMinutes())}`;
  if (key === 'yesterday') return 'Yesterday';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getMonth()]} ${d.getDate()}`;
}

module.exports = {
  DEFAULT_SECTIONS,
  MAX_TITLE,
  oneLine,
  cleanText,
  suggestTitle,
  dayStart,
  groupKey,
  GROUP_LABELS,
  groupChats,
  findMatches,
  stepMatch,
  unreadForBot,
  totalUnread,
  sectionName,
  organizeBots,
  moveBot,
  liveState,
  timeLabel,
};
