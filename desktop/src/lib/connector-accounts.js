'use strict';
// Piece 79: narrow per-connector account lists shared by phone and desktop semantics.
// Pure logic only: no files, no tokens, no network. Sessions (signedIn) belong to this device.

const MAX_ACCOUNTS = 8;
const CONNECTORS = {
  slack: { label: 'Slack', noun: 'Slack workspace' },
  teams: { label: 'Microsoft Teams', noun: 'Teams account' },
  x: { label: 'X', noun: 'X account' },
  github: { label: 'GitHub', noun: 'GitHub account' },
};
const KEYS = Object.keys(CONNECTORS);
const ABL_OFF = 'Connections: off';
const ABL_PICKER = 'Abliterated mode: connector accounts are off and nothing is remembered.';

function clean(v, max = 160) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
function display(a) {
  const label = clean(a && a.label, 80);
  const addr = clean(a && a.address, 160);
  if (label && addr) return `${label} (${addr})`;
  return label || addr || 'account';
}
function connectorLabel(connector) { return (CONNECTORS[connector] && CONNECTORS[connector].label) || clean(connector); }
function connectorNoun(connector) { return (CONNECTORS[connector] && CONNECTORS[connector].noun) || connectorLabel(connector) + ' account'; }

function emptyConnector() { return { accounts: [], updatedAt: 0 }; }
function emptyState() {
  const out = {};
  for (const k of KEYS) out[k] = emptyConnector();
  return out;
}

function slug(v) {
  return clean(v, 80).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'account';
}

function normalizeAccount(raw, connector) {
  if (!raw || typeof raw !== 'object') return null;
  const address = clean(raw.address || raw.handle || raw.email || raw.login, 160);
  const label = clean(raw.label || raw.name || address, 80);
  if (!label && !address) return null;
  const id = clean(raw.id, 120) || `${connector}:${slug(address || label)}`;
  return {
    id,
    label: label || address,
    address: address || label,
    addedAt: Math.max(0, Math.trunc(Number(raw.addedAt) || 0)),
    isDefault: !!(raw.isDefault || raw.default),
    signedIn: !!raw.signedIn,
  };
}

function normalizeConnector(raw, connector) {
  let accounts = [];
  let updatedAt = 0;
  if (Array.isArray(raw)) accounts = raw;
  else if (raw && typeof raw === 'object') {
    accounts = Array.isArray(raw.accounts) ? raw.accounts : [];
    updatedAt = Math.max(0, Math.trunc(Number(raw.updatedAt) || 0));
  }
  const seen = new Set();
  const out = [];
  for (const a of accounts) {
    const n = normalizeAccount(a, connector);
    if (!n || seen.has(n.id)) continue;
    seen.add(n.id);
    out.push(n);
    if (out.length >= MAX_ACCOUNTS) break;
  }
  let def = out.findIndex((a) => a.isDefault);
  if (def < 0 && out.length) def = 0;
  for (let i = 0; i < out.length; i++) out[i].isDefault = i === def;
  return { accounts: out, updatedAt };
}

function normalizeState(raw) {
  const out = emptyState();
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const k of KEYS) out[k] = normalizeConnector(src[k], k);
  return out;
}

// One old single account becomes a one-item list with that account as default. Every old field is ignored here and kept by the caller.
function migrateLegacy(raw) {
  const out = emptyState();
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const k of KEYS) {
    const item = src[k];
    if (!item) continue;
    if (Array.isArray(item) || (item && Array.isArray(item.accounts))) out[k] = normalizeConnector(item, k);
    else if (typeof item === 'object') out[k] = normalizeConnector({ accounts: [{ ...item, isDefault: true, addedAt: Number(item.addedAt) || 0 }], updatedAt: Number(item.updatedAt) || 0 }, k);
  }
  return out;
}

function accountsFor(state, connector) {
  const s = normalizeConnector(state && state[connector], connector);
  return s.accounts;
}
function defaultAccount(state, connector) {
  const list = accountsFor(state, connector);
  return list.find((a) => a.isDefault) || list[0] || null;
}
function isEnabled(state, connector) { return accountsFor(state, connector).length > 0; }

function nextId(connector, list, label, address) {
  const base = `${connector}:${slug(address || label)}`;
  const ids = new Set(list.map((a) => a.id));
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

function addAccount(state, connector, input = {}, now = Date.now()) {
  if (!CONNECTORS[connector]) return { ok: false, error: 'Unknown connector.' };
  const cur = normalizeState(state);
  const list = cur[connector].accounts;
  const raw = input && typeof input === 'object' ? input : {};
  const label = clean(raw.label, 80);
  const address = clean(raw.address || raw.handle || raw.email || raw.login, 160);
  if (!label && !address) return { ok: false, error: 'Add a label or an account address first.' };
  // Same address updates the existing account, so a second sign-in never replaces another account.
  const sameKey = (address || label).toLowerCase();
  const existing = list.find((a) => (a.address || '').toLowerCase() === sameKey || (!address && (a.label || '').toLowerCase() === sameKey));
  if (existing) {
    const next = list.map((a) => a.id === existing.id ? { ...a, label: label || a.label, address: address || a.address, signedIn: raw.signedIn == null ? a.signedIn : !!raw.signedIn, isDefault: a.isDefault } : a);
    cur[connector] = { accounts: next, updatedAt: Math.max(cur[connector].updatedAt + 1, Math.trunc(Number(now) || 0)) };
    return { ok: true, state: cur, account: next.find((a) => a.id === existing.id), updated: true };
  }
  if (list.length >= MAX_ACCOUNTS) return { ok: false, error: `A connector can hold at most ${MAX_ACCOUNTS} accounts.` };
  const acct = {
    id: clean(raw.id, 120) || nextId(connector, list, label, address),
    label: label || address,
    address: address || label,
    addedAt: Math.max(0, Math.trunc(Number(raw.addedAt) || Number(now) || 0)),
    isDefault: list.length === 0 || !!raw.isDefault,
    signedIn: !!raw.signedIn,
  };
  let next = list.map((a) => acct.isDefault ? { ...a, isDefault: false } : a);
  next.push(acct);
  // Keep exactly one default (first if none).
  if (!next.some((a) => a.isDefault)) next = next.map((a, i) => ({ ...a, isDefault: i === 0 }));
  cur[connector] = { accounts: next, updatedAt: Math.max(cur[connector].updatedAt + 1, Math.trunc(Number(now) || 0)) };
  return { ok: true, state: cur, account: next.find((a) => a.id === acct.id) };
}

function removeAccount(state, connector, accountId, now = Date.now()) {
  if (!CONNECTORS[connector]) return { ok: false, error: 'Unknown connector.' };
  const cur = normalizeState(state);
  const list = cur[connector].accounts;
  const gone = list.find((a) => a.id === accountId);
  if (!gone) return { ok: false, error: 'That account is not in the list.' };
  let next = list.filter((a) => a.id !== accountId);
  if (gone.isDefault && next.length) next = next.map((a, i) => ({ ...a, isDefault: i === 0 }));
  cur[connector] = { accounts: next, updatedAt: Math.max(cur[connector].updatedAt + 1, Math.trunc(Number(now) || 0)) };
  return { ok: true, state: cur, removed: gone, disabled: next.length === 0 };
}

function makeDefault(state, connector, accountId, now = Date.now()) {
  const cur = normalizeState(state);
  const list = cur[connector] ? cur[connector].accounts : [];
  if (!list.some((a) => a.id === accountId)) return { ok: false, error: 'That account is not in the list.' };
  cur[connector] = { accounts: list.map((a) => ({ ...a, isDefault: a.id === accountId })), updatedAt: Math.max(cur[connector].updatedAt + 1, Math.trunc(Number(now) || 0)) };
  return { ok: true, state: cur };
}

function setSignedIn(state, connector, accountId, signedIn, now = Date.now()) {
  const cur = normalizeState(state);
  const list = cur[connector] ? cur[connector].accounts : [];
  if (!list.some((a) => a.id === accountId)) return { ok: false, error: 'That account is not in the list.' };
  cur[connector] = { accounts: list.map((a) => a.id === accountId ? { ...a, signedIn: !!signedIn } : a), updatedAt: Math.max(cur[connector].updatedAt + 1, Math.trunc(Number(now) || 0)) };
  return { ok: true, state: cur };
}

function overlaySignedIn(state, connector, signedInIds) {
  const cur = normalizeState(state);
  const ids = signedInIds instanceof Set ? signedInIds : new Set(Array.isArray(signedInIds) ? signedInIds : []);
  cur[connector] = { ...cur[connector], accounts: cur[connector].accounts.map((a) => ({ ...a, signedIn: ids.has(a.id) })) };
  return cur;
}

function questionLine(connector, accounts) {
  const list = Array.isArray(accounts) ? accounts : [];
  const parts = list.map(display);
  return `Which ${connectorNoun(connector)}: ${parts.join(' or ')}?`;
}

function phraseCandidate(text) {
  const s = clean(text, 600);
  if (!s) return '';
  const patterns = [
    /\b(?:use|using|from|on|with|as)\s+(.+?)(?:[,.!?;]|$)/i,
    /\bthe\s+(.+?)\s+one\b/i,
    /\bmy\s+(.+?)(?:[,.!?;]|$)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(s);
    if (m && clean(m[1])) return clean(m[1]);
  }
  return '';
}

function aliasesFor(account) {
  const out = new Set();
  const add = (v) => { const c = clean(v, 160).toLowerCase(); if (c && c.length >= 2) out.add(c); };
  const label = clean(account && account.label, 80).toLowerCase();
  const address = clean(account && account.address, 160).toLowerCase();
  add(label); add(address);
  if (address.includes('@')) add(address.split('@')[0]);
  if (address.startsWith('@')) add(address.slice(1));
  if (label) {
    add(label.replace(/\s+/g, ' '));
    for (const w of label.split(/[^a-z0-9._-]+/i)) if (w.length >= 3) add(w);
  }
  return [...out];
}

// Returns the phrase candidate and the accounts it fits. Never picks between two fits.
function matchExplicit(text, accounts) {
  const phrase = phraseCandidate(text);
  if (!phrase) return { phraseFound: false, matched: [] };
  const low = phrase.toLowerCase();
  const matched = [];
  for (const a of (accounts || [])) {
    const hits = aliasesFor(a).some((alias) => {
      if (alias === low) return true;
      // Whole-token match avoids picking "work" out of "network".
      const re = new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`, 'i');
      return re.test(low);
    });
    if (hits) matched.push(a);
  }
  return { phraseFound: true, matched };
}

// Direct answer or phrase match without requiring "use": used only for the reply to our own question.
function matchAnswer(text, accounts) {
  const low = clean(text, 600).toLowerCase();
  if (!low) return [];
  const out = [];
  for (const a of (accounts || [])) {
    if (aliasesFor(a).some((alias) => alias === low || new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`, 'i').test(low))) out.push(a);
  }
  return out;
}

const memoryStore = new Map();
function memKey(chatKey, connector) { return `${String(chatKey || 'chat')}|${connector}`; }
function rememberChoice(chatKey, connector, accountId) { memoryStore.set(memKey(chatKey, connector), accountId); }
function choiceFor(chatKey, connector) { return memoryStore.get(memKey(chatKey, connector)) || ''; }
function clearChat(chatKey, memory = null) {
  const prefix = `${String(chatKey || 'chat')}|`;
  const map = memory || memoryStore;
  for (const k of [...map.keys()]) if (k.startsWith(prefix)) map.delete(k);
}
function clearAllChoices() { memoryStore.clear(); }
function createMemory() { const m = new Map(); return m; }

// Deterministic picker for one connector in one task. Returns picked, ask or none.
function pickAccount(state, connector, { userText = '', chatKey = 'chat', memory = null, incognito = false, allowAnswer = false, now = undefined } = {}) {
  if (incognito) return { status: 'off', line: ABL_PICKER };
  const list = accountsFor(state, connector);
  if (!list.length) return { status: 'none', line: `${connectorLabel(connector)} is not connected.` };
  if (list.length === 1) return { status: 'picked', account: list[0], reason: 'only' };
  const explicit = matchExplicit(userText, list);
  if (explicit.phraseFound) {
    if (explicit.matched.length === 1) {
      if (memory) memory.set(memKey(chatKey, connector), explicit.matched[0].id);
      return { status: 'picked', account: explicit.matched[0], reason: 'explicit' };
    }
    return { status: 'ask', question: questionLine(connector, list), accounts: list, reason: explicit.matched.length > 1 ? 'ambiguous' : 'unknown' };
  }
  if (allowAnswer) {
    const ans = matchAnswer(userText, list);
    if (ans.length === 1) {
      if (memory) memory.set(memKey(chatKey, connector), ans[0].id);
      return { status: 'picked', account: ans[0], reason: 'answer' };
    }
  }
  const memoryMap = memory || memoryStore;
  const key = memKey(chatKey, connector);
  const rid = memoryMap.get(key) || '';
  const remembered = rid ? list.find((a) => a.id === rid) : null;
  if (remembered) return { status: 'picked', account: remembered, reason: 'remembered' };
  return { status: 'ask', question: questionLine(connector, list), accounts: list, reason: 'multiple' };
}

function answerAccount(state, connector, answerText, { chatKey = 'chat', memory = null, incognito = false } = {}) {
  if (incognito) return { status: 'off', line: ABL_PICKER };
  const list = accountsFor(state, connector);
  if (list.length === 1) return { status: 'picked', account: list[0], reason: 'only' };
  const explicit = matchExplicit(answerText, list);
  let hits = explicit.matched;
  if (!explicit.phraseFound || hits.length !== 1) {
    const direct = matchAnswer(answerText, list);
    if (direct.length === 1) hits = direct;
  }
  if (hits.length === 1) {
    const memoryMap = memory || memoryStore;
    memoryMap.set(memKey(chatKey, connector), hits[0].id);
    return { status: 'picked', account: hits[0], reason: 'answer' };
  }
  return { status: 'ask', question: questionLine(connector, list), accounts: list, reason: hits.length > 1 ? 'ambiguous' : 'unknown' };
}

function sourceLine(connector, account) {
  if (!account) return '';
  return `Source: ${connectorLabel(connector)} account ${display(account)}.`;
}

function syncRecord(state, connector, now = undefined) {
  const s = normalizeState(state)[connector] || emptyConnector();
  const stamp = Math.max(1, Number(s.updatedAt) || Number(now) || 1);
  return {
    recordKind: 'connector_accounts',
    connector,
    updatedAt: stamp,
    accounts: s.accounts.map((a) => ({
      id: a.id, label: a.label, address: a.address, addedAt: a.addedAt, isDefault: !!a.isDefault, signedIn: false,
    })),
  };
}

// Newest change wins. A removed account stays removed because the older remote list loses.
function mergeRemote(state, connector, remote, { localSignedIn = null } = {}) {
  const cur = normalizeState(state);
  const local = cur[connector] || emptyConnector();
  const r = remote && typeof remote === 'object' ? remote : null;
  if (!r || r.connector !== connector || !Array.isArray(r.accounts)) return { state: cur, changed: false };
  const stamp = Math.max(0, Math.trunc(Number(r.updatedAt) || 0));
  if (stamp <= local.updatedAt) return { state: cur, changed: false };
  const incoming = normalizeConnector({ accounts: r.accounts, updatedAt: stamp }, connector);
  const localIds = localSignedIn instanceof Set ? localSignedIn : new Set(Array.isArray(localSignedIn) ? localSignedIn : []);
  cur[connector] = {
    accounts: incoming.accounts.map((a) => ({ ...a, signedIn: localIds.has(a.id) || (localSignedIn == null && a.signedIn) })),
    updatedAt: stamp,
  };
  return { state: cur, changed: true };
}

module.exports = {
  MAX_ACCOUNTS, CONNECTORS, KEYS, ABL_OFF, ABL_PICKER,
  clean, display, connectorLabel, connectorNoun, emptyConnector, emptyState,
  normalizeAccount, normalizeConnector, normalizeState, migrateLegacy,
  accountsFor, defaultAccount, isEnabled, addAccount, removeAccount, makeDefault, setSignedIn, overlaySignedIn,
  questionLine, phraseCandidate, matchExplicit, matchAnswer,
  rememberChoice, choiceFor, clearChat, clearAllChoices, createMemory,
  pickAccount, answerAccount, sourceLine, syncRecord, mergeRemote,
};
