'use strict';
// Piece 84: one command palette that finds and opens real things on this laptop.
// Pure rules only, shared by the renderer and unit tests.

const SECTION_CHANNELS = 'Channels';
const SECTION_BOTS = 'Bots';
const SECTION_CHATS = 'Chats';
const SECTION_TEAMS = 'Teams';
const SECTION_SCREENS = 'Screens';
const SECTION_SKILLS = 'Skills';
const SECTION_ACTIONS = 'Actions';

const ACT_NEW_CHAT = 'action:new_chat';
const ACT_START_JOB = 'action:start_job';
const ACT_NEW_BOT = 'action:new_bot';
const ACT_APPROVALS = 'action:approvals';
const ACT_VAULT = 'action:vault';
const ACT_ALARMS = 'action:alarms';
const ACT_LIBRARY = 'action:library';
const ACT_MARKETPLACE = 'action:marketplace';
const ACT_TOGGLE_MODE = 'action:toggle_mode';

function isVaultRoute(id) {
  return id === ACT_VAULT || id === 'screen:vault';
}

function isVaultEntry(entry) {
  if (!entry) return false;
  return isVaultRoute(entry.id) || entry.target === 'vault' || isVaultRoute('screen:' + entry.target);
}

/** Main actions that exist on this device. Vault and New bot are Normal-only. */
function actions(abliterated) {
  const out = [
    { id: ACT_NEW_CHAT, title: 'New chat', section: SECTION_ACTIONS },
    { id: ACT_START_JOB, title: 'Start a job', section: SECTION_ACTIONS },
    { id: ACT_APPROVALS, title: 'Approvals', section: SECTION_ACTIONS },
    { id: ACT_ALARMS, title: 'Alarms', section: SECTION_ACTIONS },
    { id: ACT_LIBRARY, title: 'Library', section: SECTION_ACTIONS },
    { id: ACT_MARKETPLACE, title: 'Marketplace', section: SECTION_ACTIONS },
    { id: ACT_TOGGLE_MODE, title: 'Toggle mode', section: SECTION_ACTIONS },
  ];
  if (!abliterated) {
    out.splice(2, 0, { id: ACT_NEW_BOT, title: 'New bot', section: SECTION_ACTIONS });
    out.splice(5, 0, { id: ACT_VAULT, title: 'Vault', section: SECTION_ACTIONS });
  }
  return out;
}

/** Builds screens from the real desktop nav map. Rows without a real target are skipped. */
function screensFromNav(nav, abliterated, tabForView) {
  const out = [];
  const seen = new Set();
  const add = (id, title, section, target) => {
    if (!title || !id || seen.has(id)) return;
    if (abliterated && (isVaultRoute(id) || target === 'vault')) return;
    seen.add(id);
    out.push({ id, title: String(title), section, target });
  };
  const areas = (nav && nav.areas) || [];
  for (const a of areas) {
    if (!a || !a.key) continue;
    if (String(a.key) === 'chat') {
      add('screen:chat', a.title || 'Chat', SECTION_SCREENS, 'chat');
    } else {
      add('screen:hub-' + a.key, a.title || a.key, SECTION_SCREENS, 'hub-' + a.key);
    }
    const rows = (nav.areaRows && nav.areaRows[a.key]) || [];
    for (const r of rows) {
      if (!r || !r.target) continue; // no dead link for rows with nothing to open
      add('screen:row:' + a.key + ':' + r.key, r.title || r.key, a.title || SECTION_SCREENS, r.target);
    }
  }
  for (const r of ((nav && nav.settingsRows) || [])) {
    if (!r || !r.target) continue;
    add('screen:row:settings:' + r.key, r.title || r.key, 'Settings', r.target);
  }
  return out;
}

/** Builds the real list from current device data. Hidden bots, their chats and skills stay out. */
function buildItems({ bots = [], sessions = [], skills = [], teams = [], screens = [], abliterated = false, channels = [] } = {}) {
  const visibleBots = abliterated ? [] : bots.filter((b) => b && !b.archived && !b.hidden);
  const visibleIds = new Set(visibleBots.map((b) => Number(b.id)));
  const out = [];
  if (!abliterated) {
    const ordered = (Array.isArray(channels) ? channels : []).slice().sort((a, b) => {
      const ra = Number(a && a.lastUsedAt) > 0 ? 1 : 0;
      const rb = Number(b && b.lastUsedAt) > 0 ? 1 : 0;
      if (ra !== rb) return rb - ra;
      if (Number(b && b.lastUsedAt) !== Number(a && a.lastUsedAt)) return Number(b && b.lastUsedAt) - Number(a && a.lastUsedAt);
      if (Number(a && a.createdAt) !== Number(b && b.createdAt)) return Number(a && a.createdAt) - Number(b && b.createdAt);
      return Number(a && a.id) - Number(b && b.id);
    });
    for (const ch of ordered) {
      const name = String((ch && ch.name) || '').trim();
      if (!name) continue;
      // Recent channels first; Main is not pinned above more recent channels.
      out.push({ id: 'channel:' + Number(ch.id), title: name, section: SECTION_CHANNELS, pinned: false });
    }
  }
  for (const b of visibleBots) {
    const name = String(b.name || '').trim();
    if (!name) continue;
    out.push({ id: 'bot:' + Number(b.id), title: name, section: SECTION_BOTS, pinned: !!b.pinned });
  }
  if (!abliterated) {
    for (const s of sessions) {
      if (!s || s.hidden) continue;
      const botId = Number(s.botId) || 1;
      if (!visibleIds.has(botId)) continue;
      const title = String(s.title || '').trim() || 'New chat';
      out.push({ id: 'chat:' + botId + ':' + Number(s.id), title, section: SECTION_CHATS, pinned: !!s.pinned });
    }
    // Teams: a team with a hidden bot or no bot ids stays out.
    for (const t of teams) {
      if (!t) continue;
      const name = String(t.name || '').trim();
      if (!name) continue;
      const ids = Array.isArray(t.botIds) ? t.botIds.map(Number)
        : (Array.isArray(t.bots) ? t.bots.map((b) => Number(b && b.id)).filter(Number.isFinite)
          : (Array.isArray(t.members) ? t.members.map((m) => Number(m.botId != null ? m.botId : (m.bot && m.bot.id))).filter(Number.isFinite) : []));
      if (!ids.length || ids.some((id) => !visibleIds.has(id))) continue;
      out.push({ id: 'team:' + Number(t.id), title: name, section: SECTION_TEAMS });
    }
    // Skills: only the saved name, never steps or whenToUse.
    for (const sk of skills) {
      if (!sk) continue;
      const botId = Number(sk.botId) || 1;
      if (!visibleIds.has(botId)) continue;
      const name = String(sk.name || '').trim();
      if (!name) continue;
      out.push({ id: 'skill:' + botId + ':' + Number(sk.id), title: name, section: SECTION_SKILLS });
    }
  }
  for (const sc of screens) {
    if (!sc || !sc.id || !sc.title) continue;
    if (abliterated && isVaultEntry(sc)) continue;
    out.push(sc);
  }
  out.push(...actions(abliterated));
  return out;
}

function looksSensitive(text) {
  const low = String(text || '').toLowerCase();
  if (low.includes('sk-') || low.includes('ghp_') || low.includes('gho_') || low.includes('bearer ') || low.includes('api key') || low.includes('password') || low.includes('secret') || low.includes('token')) return true;
  return /[A-Za-z0-9_\-]{32,}/.test(String(text || ''));
}

/** Fuzzy score: exact and prefix rank highest, then word starts, substrings and subsequences. */
function fuzzyScore(text, query) {
  const rawQ = String(query || '').trim().toLowerCase();
  if (!rawQ) return 0;
  const t = String(text || '').toLowerCase();
  if (t === rawQ) return 1000;
  if (t.startsWith(rawQ)) return 800 - (t.length - rawQ.length);
  let wordStart = false;
  let at = -1;
  while (true) {
    at = t.indexOf(rawQ, at + 1);
    if (at < 0) break;
    wordStart = at === 0 || !/[a-z0-9]/.test(t[at - 1]);
    if (wordStart) break;
  }
  if (at >= 0) return wordStart ? 650 - (t.length - rawQ.length) - at * 2 : 500 - (t.length - rawQ.length) - at * 3;
  let qi = 0;
  let last = -2;
  let score = 180;
  for (let i = 0; i < t.length && qi < rawQ.length; i++) {
    if (t[i] !== rawQ[qi]) continue;
    const boundary = i === 0 || !/[a-z0-9]/.test(t[i - 1]);
    if (i === last + 1) score += 14;
    if (boundary) score += 18;
    score -= Math.max(0, i - last - 1);
    last = i;
    qi++;
  }
  if (qi < rawQ.length) return null;
  return Math.max(1, score - (t.length - rawQ.length));
}

/** Empty box: recents first, then the rest in their real order. Typed box: best match first. */
function search(items, query, recents, limit = 80) {
  const list = Array.isArray(items) ? items : [];
  const recentRank = new Map();
  (Array.isArray(recents) ? recents : []).forEach((id, idx) => { if (!recentRank.has(id)) recentRank.set(id, idx); });
  if (!String(query || '').trim()) {
    const ordered = [...list].sort((a, b) => {
      const ra = recentRank.has(a.id) ? recentRank.get(a.id) : Number.MAX_SAFE_INTEGER;
      const rb = recentRank.has(b.id) ? recentRank.get(b.id) : Number.MAX_SAFE_INTEGER;
      return ra - rb || (Number(!!b.pinned) - Number(!!a.pinned));
    });
    return ordered.slice(0, limit);
  }
  const scored = [];
  for (const it of list) {
    if (looksSensitive(it.title)) continue;
    const titleScore = fuzzyScore(it.title, query);
    const sectionScore = fuzzyScore(it.section, query);
    const best = Math.max(titleScore == null ? -Infinity : titleScore, sectionScore == null ? -Infinity : sectionScore - 250);
    if (!Number.isFinite(best)) continue;
    scored.push({ it, score: best });
  }
  scored.sort((a, b) => b.score - a.score
    || ((recentRank.has(a.it.id) ? recentRank.get(a.it.id) : Number.MAX_SAFE_INTEGER) - (recentRank.has(b.it.id) ? recentRank.get(b.it.id) : Number.MAX_SAFE_INTEGER))
    || (Number(!!b.it.pinned) - Number(!!a.it.pinned))
    || String(a.it.title).toLowerCase().localeCompare(String(b.it.title).toLowerCase()));
  return scored.slice(0, limit).map((x) => x.it);
}

function recordRecent(recents, id, max = 12) {
  const list = Array.isArray(recents) ? recents : [];
  if (!id) return list.slice(0, max);
  const out = [id];
  for (const r of list) if (r && r !== id && out.length < max) out.push(r);
  return out;
}

function validRecents(recents, items, abliterated) {
  const exists = new Set((items || []).map((it) => it.id));
  const byId = new Map((items || []).map((it) => [it.id, it]));
  return (Array.isArray(recents) ? recents : []).filter((id) => exists.has(id) && !(abliterated && (isVaultRoute(id) || isVaultEntry(byId.get(id))))).slice(0, 12);
}

const API = {
  SECTION_CHANNELS, SECTION_BOTS, SECTION_CHATS, SECTION_TEAMS, SECTION_SCREENS, SECTION_SKILLS, SECTION_ACTIONS,
  ACT_NEW_CHAT, ACT_START_JOB, ACT_NEW_BOT, ACT_APPROVALS, ACT_VAULT, ACT_ALARMS, ACT_LIBRARY, ACT_MARKETPLACE, ACT_TOGGLE_MODE,
  actions, screensFromNav, buildItems, looksSensitive, fuzzyScore, search, recordRecent, validRecents, isVaultRoute, isVaultEntry,
};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.RookPalette = API;
