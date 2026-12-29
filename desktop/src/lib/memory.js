'use strict';
// Memory store with the same record shape as the phone's MemoryDb v4 (fixer_memory.db):
// facts(id, text, learnedAt, source, botId), tasks(id, text, status, done, updatedAt, botId),
// messages(id, botId, role, content, createdAt), notes(id, text, createdAt),
// bots(id, name, job, color, archived, createdAt), skills(id, botId, name, whenToUse, steps, createdAt, updatedAt).
// Stored in one JSON file in %APPDATA%/Rook so a later sync piece can share it with the phone.

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic');
const { normalizeRun } = require('./run-queue');
const Bookings = require('./bookings');
const ChatOrg = require('./chat-org');
const { AlwaysAllowRules } = require('./always-allow');
const ConnectorAccounts = require('./connector-accounts');
const Drafts = require('./drafts');
const Machines = require('./machines');
const Handoffs = require('./handoffs');
const Channels = require('./channels');
const Routines = require('./routines');
const crypto = require('node:crypto');

// Schema 20 (piece 87): adds taughtRoutines (recorded step lists) with botId and channelId.
// Schema 19 (piece 85): adds channels and channelId on scoped rows; every old row moves to Main (id 1).
// Schema 18 (piece 83): adds handoffs and runQueue.handoffId; old waiting remote jobs move local.
// Schema 17 (piece 82): adds machines and localMachineId; runQueue rows carry their machine.
// Schema 16 (piece 81): adds draftCards (draft cards for email, Slack, calendar and secrets).
// Schema 15 (piece 80): adds per-bot model and provider allowlists (blank means the global list).
// Schema 14 (piece 79): adds per-connector account lists and defaults (metadata only; tokens stay in connections.json).
// Schema 13 (piece 78): adds per-bot alwaysAllow rules for harmless step kinds.
// Schema 12 (piece 77): adds per-bot peerOpen so one bot can ask another what it is doing (read only).
// Schema 11 (piece 76): adds proactive follow-ups and their quiet-hours/daily-limit settings.
// Schema 10 (piece 74): adds named chat sessions, bot sections/pin/hide/order and session_id on messages.
// Schema 9 (piece 72): adds saved teams, team runs (history) and team thread messages.
// Schema 8 (piece 69): runQueue rows carry kind and video job metadata; no video provider key is stored here.
// Schema 7 (piece 68): adds myDetails, bookings and payments (no card secrets ever stored here).
// Schema 6 (piece 67): adds the vault audit/offer table so memory.json carries the Vault schema.
// Schema 5 (piece 62): adds runQueue with per-run state (id, bot, prompt, startedAt, step, lastNote, status).
const SCHEMA_VERSION = 20;
const ROOK_ID = 1;
const ROOK_BOT = { id: ROOK_ID, name: 'Rook', job: 'Primary bot. Runs chat, memory, files and tools.', color: 'blue', archived: false, model: '', denyApps: '', denyVault: '', denyTools: '', instructions: '', paused: false, autoReview: 'off', followUpAutoSend: false, peerOpen: true, alwaysAllow: '', allowedModels: '', allowedProviders: '', section: '', pinned: false, hidden: false, order: 0 };

function emptyStore(now = Date.now()) {
  const localMachineId = 'desk-' + crypto.randomBytes(4).toString('hex');
  return {
    schema: SCHEMA_VERSION,
    localMachineId,
    machines: [Machines.normalizeMachine({
      id: localMachineId, name: Machines.LOCAL_DEFAULT_NAME, platform: 'desktop',
      appVersion: Machines.APP_VERSION, lastSeen: 0, canLong: true, updatedAt: now,
      deleted: false, nameUpdatedAt: 0,
    }, { now, localId: localMachineId })],
    channels: Channels.normalizeList([], now),
    activeChannelId: Channels.DEFAULT_ID,
    bots: [{ ...ROOK_BOT, createdAt: now }],
    facts: [],
    tasks: [],
    messages: [],
    draftCards: [],
    sessions: [],
    botSections: [...ChatOrg.DEFAULT_SECTIONS],
    notes: [],
    skills: [],
    files: [],
    library: [],
    timers: [],
    routines: [],
    taughtRoutines: [],
    rules: [],
    approvals: [],
    approvalHistory: [],
    providers: [],
    groups: [],
    groupMessages: [],
    teams: [],
    teamRuns: [],
    teamMessages: [],
    runQueue: [],
    handoffs: [],
    followUps: [],
    followUpSettings: { quietEnabled: false, quietStart: 22, quietEnd: 7, dailyMax: 3 },
    vault: [],
    myDetails: { name: '', email: '', phone: '', date: '', time: '', partySize: '' },
    bookings: [],
    payments: [],
    checkin: { enabled: false, hour: 8, minute: 0, threadId: -1, updatedAt: 0 },
    connectorAccounts: ConnectorAccounts.emptyState(),
    nextIds: {},
  };
}

function normalize(store, now = Date.now()) {
  const out = store && typeof store === 'object' ? store : {};
  const base = emptyStore(now);
  const botsRaw = Array.isArray(out.bots) && out.bots.length ? out.bots : base.bots;
  let localMachineId = String(out.localMachineId || '').trim();
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(localMachineId)) localMachineId = 'desk-' + crypto.randomBytes(4).toString('hex');
  const machineRows = (Array.isArray(out.machines) ? out.machines : [])
    .map((m) => Machines.normalizeMachine(m, { now, localId: localMachineId }))
    .filter(Boolean);
  // This laptop always has a real machine entry. It becomes reachable only after a real heartbeat.
  if (!machineRows.some((m) => m.id === localMachineId)) {
    machineRows.unshift(Machines.normalizeMachine({
      id: localMachineId, name: Machines.LOCAL_DEFAULT_NAME, platform: 'desktop',
      appVersion: Machines.APP_VERSION, lastSeen: 0, canLong: true, updatedAt: now,
      deleted: false, nameUpdatedAt: 0,
    }, { now, localId: localMachineId }));
  }
  const ownMachine = machineRows.find((m) => m.id === localMachineId && !m.deleted) || { name: Machines.LOCAL_DEFAULT_NAME };
  const channelRows = Channels.normalizeList(out.channels, now);
  const wantChannel = Number(out.activeChannelId) || Channels.DEFAULT_ID;
  const activeChannelId = channelRows.some((c) => c.id === wantChannel) ? wantChannel : Channels.DEFAULT_ID;
  const chId = (row) => {
    const id = Number(row && row.channelId) || 0;
    return channelRows.some((c) => c.id === id) ? id : Channels.DEFAULT_ID;
  };
  const merged = {
    schema: SCHEMA_VERSION,
    localMachineId,
    channels: channelRows,
    activeChannelId,
    machines: machineRows,
    // Older bot rows have no model or permission fields: blank model means shared chain, blank deny lists mean all allowed.
    bots: botsRaw.map((b) => ({
      ...b,
      model: typeof (b && b.model) === 'string' ? b.model.trim() : '',
      denyApps: typeof (b && b.denyApps) === 'string' ? b.denyApps : '',
      denyVault: typeof (b && b.denyVault) === 'string' ? b.denyVault : '',
      denyTools: typeof (b && b.denyTools) === 'string' ? b.denyTools : '',
      instructions: typeof (b && b.instructions) === 'string' ? b.instructions : '',
      paused: !!(b && b.paused),
      autoReview: String((b && b.autoReview) || '').trim().toLowerCase() === 'reviewer' ? 'reviewer' : 'off',
      followUpAutoSend: !!(b && b.followUpAutoSend),
      peerOpen: !(b && b.peerOpen === false),
      alwaysAllow: AlwaysAllowRules.encode(AlwaysAllowRules.parse(b && b.alwaysAllow)),
      allowedModels: typeof (b && b.allowedModels) === 'string' ? b.allowedModels.trim() : '',
      allowedProviders: typeof (b && b.allowedProviders) === 'string' ? b.allowedProviders.trim() : '',
      updatedAt: Number(b && b.updatedAt) || Number(b && b.createdAt) || 0,
      section: typeof (b && b.section) === 'string' ? ChatOrg.sectionName(b.section) : 'Bots',
      pinned: !!(b && b.pinned),
      hidden: !!(b && b.hidden),
      order: Number.isFinite(Number(b && b.order)) ? Number(b.order) : 0,
    })),
    facts: Array.isArray(out.facts) ? out.facts.map((f) => ({ ...(f || {}), channelId: chId(f) })) : [],
    tasks: Array.isArray(out.tasks) ? out.tasks.map((t) => ({ ...(t || {}), channelId: chId(t) })) : [],
    messages: Array.isArray(out.messages) ? out.messages.map((m) => ({ ...(m || {}), sessionId: Number(m && m.sessionId) || 0 })) : [],
    draftCards: Array.isArray(out.draftCards) ? out.draftCards.map((c) => {
      const card = Drafts.normalizeCard(c, now);
      return card ? { ...card, channelId: chId(c) } : null;
    }).filter(Boolean) : [],
    sessions: Array.isArray(out.sessions) ? out.sessions.map((s) => ({
      id: Number(s && s.id) || 0,
      botId: Number(s && s.botId) || ROOK_ID,
      channelId: chId(s),
      title: ChatOrg.oneLine(s && s.title, 60),
      titleManual: !!(s && s.titleManual),
      createdAt: Number(s && s.createdAt) || 0,
      updatedAt: Number(s && s.updatedAt) || Number(s && s.createdAt) || 0,
      pinned: !!(s && s.pinned),
      hidden: !!(s && s.hidden),
      unread: Math.max(0, Math.trunc(Number(s && s.unread) || 0)),
    })).filter((s) => s.id > 0) : [],
    botSections: Array.isArray(out.botSections) && out.botSections.length ? out.botSections.map((x) => ChatOrg.sectionName(x)) : [...ChatOrg.DEFAULT_SECTIONS],
    notes: Array.isArray(out.notes) ? out.notes : [],
    skills: Array.isArray(out.skills) ? out.skills : [],
    files: Array.isArray(out.files) ? out.files : [],
    library: Array.isArray(out.library) ? out.library : [],
    timers: Array.isArray(out.timers) ? out.timers.map((t) => ({ ...(t || {}), channelId: chId(t) })) : [],
    routines: Array.isArray(out.routines) ? out.routines.map((r) => ({ ...(r || {}), channelId: chId(r) })) : [],
    // Piece 87 migration: old memory.json starts with no taught routines.
    taughtRoutines: Array.isArray(out.taughtRoutines) ? out.taughtRoutines.map((r, i) => Routines.normalizeRoutine(r, { index: i, now, channelId: chId(r) })).filter(Boolean) : [],
    rules: Array.isArray(out.rules) ? out.rules : [],
    approvals: Array.isArray(out.approvals) ? out.approvals : [],
    approvalHistory: Array.isArray(out.approvalHistory) ? out.approvalHistory : [],
    providers: Array.isArray(out.providers) ? out.providers : [],
    groups: Array.isArray(out.groups) ? out.groups : [],
    groupMessages: Array.isArray(out.groupMessages) ? out.groupMessages : [],
    // Piece 72 migration: older memory.json starts with no saved teams or team history.
    teams: Array.isArray(out.teams) ? out.teams : [],
    teamRuns: Array.isArray(out.teamRuns) ? out.teamRuns : [],
    teamMessages: Array.isArray(out.teamMessages) ? out.teamMessages : [],
    // Piece 62 migration: old memory.json (schema 4 and older) starts with an empty durable run queue.
    // Piece 82 migration: old jobs get this laptop as their machine.
    // Piece 83 migration: an old job still waiting on another machine moves here instead of hanging.
    runQueue: Array.isArray(out.runQueue) ? out.runQueue.map((r) => {
      const row = normalizeRun(r, { machineId: localMachineId, machineName: ownMachine.name });
      if (!row.handoffId && row.machineId && row.machineId !== localMachineId && (row.status === 'queued' || row.status === 'running')) {
        return { ...row, status: 'queued', result: '', finishedAt: 0, step: 0, lastNote: 'running in the background', machineId: localMachineId, machineName: ownMachine.name, machineChoice: 'this', machineReason: 'This job was waiting on another machine. It will run here now.', machineLost: false, updatedAt: Math.max(Number(row.updatedAt) || 0, now) };
      }
      return row;
    }) : [],
    // Piece 83 migration: older memory.json starts with no handoff queue.
    handoffs: Array.isArray(out.handoffs) ? out.handoffs.map((h) => Handoffs.normalizeHandoff(h, { now })).filter((h) => h.id) : [],
    // Piece 76 migration: older memory.json starts with no follow-ups and quiet hours off.
    followUps: Array.isArray(out.followUps) ? out.followUps.filter((r) => r && typeof r === 'object').map((r) => ({ ...r, channelId: chId(r) })) : [],
    followUpSettings: (() => {
      const s = out.followUpSettings && typeof out.followUpSettings === 'object' ? out.followUpSettings : {};
      return {
        quietEnabled: !!s.quietEnabled,
        quietStart: Number.isFinite(Number(s.quietStart)) ? ((Math.trunc(Number(s.quietStart)) % 24) + 24) % 24 : 22,
        quietEnd: Number.isFinite(Number(s.quietEnd)) ? ((Math.trunc(Number(s.quietEnd)) % 24) + 24) % 24 : 7,
        dailyMax: 3,
      };
    })(),
    // Piece 67 migration: older memory.json starts with an empty vault table. Secrets never live here.
    vault: Array.isArray(out.vault) ? out.vault : [],
    // Piece 68 migration: older memory.json starts with empty My details, bookings and payments.
    myDetails: Bookings.normalizeDetails(out.myDetails),
    bookings: Array.isArray(out.bookings) ? out.bookings.map(normalizeBooking).filter(Boolean) : [],
    payments: Array.isArray(out.payments) ? out.payments.map(normalizePayment).filter(Boolean) : [],
    checkin: normalizeCheckin(out.checkin),
    // Piece 79 migration: old single accounts become a one-item list with that account as default.
    connectorAccounts: ConnectorAccounts.normalizeState(out.connectorAccounts || ConnectorAccounts.migrateLegacy(out.connectors)),
    nextIds: out.nextIds && typeof out.nextIds === 'object' ? out.nextIds : {},
  };
  if (!merged.bots.some((b) => b.id === ROOK_ID)) merged.bots.unshift({ ...ROOK_BOT, createdAt: now });
  migrateSessions(merged, out, now);
  return merged;
}



// Piece 74 migration: every old saved message gets a named session for its bot, so the chat list is never empty after an update.
function migrateSessions(merged, raw, now) {
  if (!Array.isArray(merged.sessions)) merged.sessions = [];
  if (!merged.messages.length) return;
  const hadSessions = Array.isArray(raw && raw.sessions) && raw.sessions.length > 0;
  const byBot = new Map();
  for (const m of merged.messages) {
    if (!m || !m.content) continue;
    const botId = Number(m.botId) || ROOK_ID;
    if (!byBot.has(botId)) byBot.set(botId, []);
    byBot.get(botId).push(m);
  }
  let maxId = merged.sessions.reduce((m, s) => Math.max(m, s.id), 0);
  for (const [botId, list] of byBot) {
    const known = new Set(merged.sessions.filter((s) => s.botId === botId).map((s) => s.id));
    const orphans = list.filter((m) => !m.sessionId || !known.has(m.sessionId));
    if (!orphans.length) continue;
    let target = hadSessions ? merged.sessions.find((s) => s.botId === botId && s.id === orphans[0].sessionId) : null;
    if (!target) {
      const sorted = orphans.slice().sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0));
      const firstUser = sorted.find((m) => m.role === 'user');
      const created = Number(sorted[0].createdAt) || now;
      const updated = sorted.reduce((mx, m) => Math.max(mx, Number(m.createdAt) || 0), created);
      target = {
        id: ++maxId,
        botId,
        channelId: Channels.DEFAULT_ID,
        title: firstUser ? ChatOrg.suggestTitle(firstUser.content) : 'New chat',
        titleManual: false,
        createdAt: created,
        updatedAt: updated || created,
        pinned: false,
        hidden: false,
        unread: 0,
      };
      merged.sessions.push(target);
    }
    for (const m of orphans) m.sessionId = target.id;
  }
  if (!merged.nextIds || typeof merged.nextIds !== 'object') merged.nextIds = {};
  merged.nextIds.sessions = Math.max(Number(merged.nextIds.sessions) || 0, maxId);
  if (merged.sessions.length) merged.messages = merged.messages.filter((m) => m && m.sessionId);
}

function normalizeBooking(raw) {
  const b = raw && typeof raw === 'object' ? raw : null;
  if (!b) return null;
  const status = String(b.status || '').toLowerCase() === 'cancelled' ? 'cancelled' : 'booked';
  return {
    id: Number(b.id) || 0,
    place: Bookings.clean(b.place, 140),
    dateTime: Bookings.clean(b.dateTime, 140),
    what: Bookings.clean(b.what, 160),
    status,
    pageUrl: Bookings.clean(b.pageUrl, 400),
    price: Bookings.clean(b.price, 240),
    createdAt: Number(b.createdAt) || 0,
    updatedAt: Number(b.updatedAt) || Number(b.createdAt) || 0,
    botId: Number(b.botId) || ROOK_ID,
  };
}

// Payments never carry a card number, expiry or CVC. Only the last 4 are kept.
function normalizePayment(raw) {
  const p = raw && typeof raw === 'object' ? raw : null;
  if (!p) return null;
  const last4 = String(p.last4 || '').replace(/[^0-9]/g, '').slice(-4);
  return {
    id: Number(p.id) || 0,
    merchant: Bookings.clean(p.merchant, 140),
    item: Bookings.clean(p.item, 160),
    amount: Bookings.clean(p.amount, 80),
    total: Bookings.clean(p.total, 80),
    last4,
    status: String(p.status || '').toLowerCase() === 'approved' ? 'approved' : 'approved',
    pageUrl: Bookings.clean(p.pageUrl, 400),
    createdAt: Number(p.createdAt) || 0,
    botId: Number(p.botId) || ROOK_ID,
  };
}

function normalizeCheckin(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const hour = Math.min(23, Math.max(0, Math.trunc(Number(c.hour)) || 0));
  const minute = Math.min(59, Math.max(0, Math.trunc(Number(c.minute)) || 0));
  return {
    enabled: !!c.enabled,
    hour: c.hour == null ? 8 : hour,
    minute: c.minute == null ? 0 : minute,
    threadId: Number.isFinite(Number(c.threadId)) ? Number(c.threadId) : -1,
    updatedAt: Number(c.updatedAt) || 0,
  };
}

class MemoryFile {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'memory.json');
    this.data = null;
  }
  load() {
    if (this.data) return this.data;
    let oldSchema = false;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      oldSchema = !!raw && typeof raw === 'object' && Number(raw.schema) !== SCHEMA_VERSION;
      this.data = normalize(raw);
    } catch (e) {
      this.data = emptyStore();
    }
    // Migrate an older file in place once, atomically, so the new table survives restarts.
    if (oldSchema) { try { this.save(); } catch (e) { /* next save will persist it */ } }
    return this.data;
  }
  save() {
    if (!this.data) return;
    writeFileAtomic(this.file, JSON.stringify(this.data, null, 2));
  }
  // ---- Timers (piece 25). Local only; Abliterated never reaches these helpers. ----
  timers() {
    return [...this.load().timers];
  }
  timer(id) {
    return this.load().timers.find((t) => Number(t.id) === Number(id)) || null;
  }
  addTimer(timer) {
    const db = this.load();
    const id = this.nextId(db.timers, 'timers');
    const saved = { ...timer, id };
    db.timers.push(saved);
    this.save();
    return saved;
  }
  updateTimer(timer) {
    const db = this.load();
    const i = db.timers.findIndex((t) => Number(t.id) === Number(timer.id));
    if (i < 0) return null;
    db.timers[i] = { ...db.timers[i], ...timer };
    this.save();
    return db.timers[i];
  }
  deleteTimer(id) {
    const db = this.load();
    const n = db.timers.length;
    db.timers = db.timers.filter((t) => Number(t.id) !== Number(id));
    if (db.timers.length === n) return false;
    this.save();
    return true;
  }
  nextId(list, kind = null) {
    const max = list.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
    if (!kind) return max + 1;
    // Monotonic per table, like SQLite AUTOINCREMENT on the phone: a deleted id is never reused.
    if (!this.data) this.load();
    if (!this.data.nextIds || typeof this.data.nextIds !== 'object') this.data.nextIds = {};
    const next = Math.max(max, Number(this.data.nextIds[kind]) || 0) + 1;
    this.data.nextIds[kind] = next;
    return next;
  }
}

const TASK_STATUS = { OPEN: 'open', WORKING: 'working', DONE: 'done', FAILED: 'failed' };
const isOpen = (s) => s === TASK_STATUS.OPEN || s === TASK_STATUS.WORKING;

const STOP = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'what', 'when', 'where', 'who', 'why', 'how',
  'are', 'was', 'were', 'you', 'your', 'his', 'her', 'have', 'has', 'had', 'did', 'does',
  'can', 'could', 'would', 'should', 'about', 'from', 'they', 'them', 'then', 'than', 'into',
  'please', 'tell', 'give', 'make', 'just', 'like', 'want', 'need', 'know', 'remember',
]);

function tokens(text) {
  return String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));
}

function rankFacts(facts, query) {
  const q = [...new Set(tokens(query))];
  if (q.length === 0) return facts;
  return [...facts].sort((a, b) => {
    const at = new Set(tokens(a.text));
    const bt = new Set(tokens(b.text));
    return q.filter((w) => bt.has(w)).length - q.filter((w) => at.has(w)).length;
  });
}

function day(at) {
  const dt = new Date(at);
  const p = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}

// Same rules and limits as MemoryService in Memory.kt.
class MemoryService {
  constructor(store, { incognito = () => false, clock = () => Date.now(), botId = ROOK_ID, activeSessionId = () => null, channelId = null } = {}) {
    this.store = store;
    this.incognito = incognito;
    this.clock = clock;
    this.botId = botId;
    this.activeSessionId = activeSessionId;
    this._channelId = channelId;
  }
  isIncognito() { return !!this.incognito(); }
  db() { return this.store.load(); }
  channelId() {
    if (typeof this._channelId === 'function') return Number(this._channelId()) || Channels.DEFAULT_ID;
    const own = Number(this._channelId);
    if (own > 0) return own;
    const db = this.db();
    return Number(db.activeChannelId) || Channels.DEFAULT_ID;
  }
  setChannelId(id) { this._channelId = Number(id) || Channels.DEFAULT_ID; }
  channels() {
    if (this.isIncognito()) return [];
    return Channels.recentFirst(Channels.normalizeList(this.db().channels, this.clock()));
  }
  channel(id) {
    if (this.isIncognito()) return null;
    return this.channels().find((c) => c.id === Number(id)) || null;
  }
  createChannel(name, instructions = '') {
    if (this.isIncognito()) return { ok: false, error: Channels.ABL_OFF };
    const db = this.db();
    db.channels = Channels.normalizeList(db.channels, this.clock());
    const err = Channels.validateName(name, db.channels, -1);
    if (err) return { ok: false, error: err };
    const now = this.clock();
    const id = this.store.nextId(db.channels, 'channels');
    const ch = { id, name: Channels.cleanName(name), instructions: Channels.cleanAbout(instructions), createdAt: now, updatedAt: now, lastUsedAt: 0 };
    db.channels.push(ch);
    this.store.save();
    return { ok: true, channel: ch };
  }
  updateChannel(id, name, instructions = '') {
    if (this.isIncognito()) return { ok: false, error: Channels.ABL_OFF };
    const db = this.db();
    db.channels = Channels.normalizeList(db.channels, this.clock());
    const ch = db.channels.find((c) => c.id === Number(id));
    if (!ch) return { ok: false, error: 'That channel is gone.' };
    const err = Channels.validateName(name, db.channels, ch.id);
    if (err) return { ok: false, error: err };
    ch.name = Channels.cleanName(name);
    ch.instructions = Channels.cleanAbout(instructions);
    ch.updatedAt = this.clock();
    this.store.save();
    return { ok: true, channel: ch };
  }
  touchChannel(id, at = this.clock()) {
    if (this.isIncognito()) return null;
    const db = this.db();
    const ch = (db.channels || []).find((c) => Number(c.id) === Number(id));
    if (!ch) return null;
    ch.lastUsedAt = Number(at) || Date.now();
    ch.updatedAt = Math.max(Number(ch.updatedAt) || 0, ch.lastUsedAt);
    this.store.save();
    return ch;
  }

  remember(text, source = 'chat') {
    if (this.isIncognito()) return { ok: false, message: 'Not saved: incognito mode writes nothing to memory.' };
    const clean = String(text || '').trim().replace(/\s+/g, ' ').slice(0, MemoryService.MAX_FACT_CHARS);
    if (!clean) return { ok: false, message: 'Nothing to remember: the text was empty.' };
    const db = this.db();
    const ch = this.channelId();
    const existing = db.facts.find((f) => f.botId === this.botId && (Number(f.channelId) || Channels.DEFAULT_ID) === ch && String(f.text).toLowerCase() === clean.toLowerCase());
    if (existing) return { ok: true, message: 'Already remembered: ' + clean };
    db.facts.push({ id: this.store.nextId(db.facts, 'facts'), botId: this.botId, channelId: ch, text: clean, source, learnedAt: this.clock() });
    this.store.save();
    return { ok: true, message: 'Remembered: ' + clean };
  }

  facts() {
    if (this.isIncognito()) return [];
    const ch = this.channelId();
    return this.db().facts.filter((f) => f.botId === this.botId && (Number(f.channelId) || Channels.DEFAULT_ID) === ch).sort((a, b) => b.learnedAt - a.learnedAt || b.id - a.id);
  }

  recall(query) {
    if (this.isIncognito()) return [];
    const q = [...new Set(tokens(query))];
    const ranked = rankFacts(this.facts(), query);
    const hits = q.length === 0 ? ranked : ranked.filter((f) => tokens(f.text).some((w) => q.includes(w)));
    return hits.slice(0, MemoryService.RECALL_LIMIT).map((f) => f.text);
  }

  recallText(query) {
    if (this.isIncognito()) return 'Memory is off in incognito mode. Nothing is read or written.';
    const hits = this.recall(query);
    if (hits.length === 0) return 'No matching facts in memory.';
    return hits.map((h) => '- ' + h).join('\n');
  }

  deleteFact(id) {
    if (this.isIncognito()) return false;
    const db = this.db();
    const ch = this.channelId();
    const found = db.facts.find((f) => f.id === id);
    if (!found || (Number(found.channelId) || Channels.DEFAULT_ID) !== ch) return false;
    db.facts = db.facts.filter((f) => f.id !== id);
    this.store.save();
    return true;
  }

  startTask(text) {
    if (this.isIncognito()) return null;
    const clean = String(text || '').trim();
    if (!clean) return null;
    const db = this.db();
    const id = this.store.nextId(db.tasks, 'tasks');
    db.tasks.push({ id, botId: this.botId, channelId: this.channelId(), text: clean.slice(0, MemoryService.MAX_TASK_CHARS), status: TASK_STATUS.OPEN, done: '', updatedAt: this.clock() });
    this.store.save();
    return id;
  }

  touchTask(id, status, step) {
    if (id == null || this.isIncognito()) return;
    const t = this.db().tasks.find((x) => x.id === id);
    if (!t) return;
    t.status = status; t.done = String(step || '').slice(0, 300); t.updatedAt = this.clock();
    this.store.save();
  }

  finishTask(id, status, summary) {
    if (id == null || this.isIncognito()) return;
    const t = this.db().tasks.find((x) => x.id === id);
    if (!t) return;
    t.status = status; t.done = String(summary || '').slice(0, 300); t.updatedAt = this.clock();
    this.store.save();
  }

  /** This bot's saved row for permission checks; null means all allowed. */
  permissionBot() {
    const db = this.db();
    return (db.bots || []).find((b) => Number(b.id) === Number(this.botId)) || null;
  }

  openTasks() {
    if (this.isIncognito()) return [];
    const ch = this.channelId();
    return this.db().tasks.filter((t) => t.botId === this.botId && (Number(t.channelId) || Channels.DEFAULT_ID) === ch && isOpen(t.status)).sort((a, b) => b.updatedAt - a.updatedAt || b.id - a.id);
  }

  // ---- Piece 74: named chat sessions. Abliterated reads and writes nothing. ----
  sessions(botId = this.botId, { includeHidden = false } = {}) {
    if (this.isIncognito()) return [];
    const ch = this.channelId();
    return this.db().sessions
      .filter((s) => Number(s.botId) === Number(botId) && (Number(s.channelId) || Channels.DEFAULT_ID) === ch && (includeHidden || !s.hidden))
      .slice()
      .sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || ((Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)) || (b.id - a.id));
  }

  session(id) {
    if (this.isIncognito()) return null;
    const s = this.db().sessions.find((x) => Number(x.id) === Number(id)) || null;
    if (!s) return null;
    if ((Number(s.channelId) || Channels.DEFAULT_ID) !== this.channelId()) return null;
    return s;
  }

  ensureSession(botId = this.botId, title = 'New chat', sessionId = null) {
    if (this.isIncognito()) return null;
    const db = this.db();
    const ch = this.channelId();
    const wanted = Number(sessionId) || 0;
    if (wanted) {
      const found = db.sessions.find((s) => Number(s.id) === wanted && Number(s.botId) === Number(botId) && (Number(s.channelId) || Channels.DEFAULT_ID) === ch);
      if (found) return found;
    }
    const latest = this.sessions(botId).find((s) => !s.hidden);
    if (latest) return latest;
    return this.createSession(botId, title);
  }

  createSession(botId = this.botId, title = '') {
    if (this.isIncognito()) return null;
    const db = this.db();
    if (!Array.isArray(db.sessions)) db.sessions = [];
    const now = this.clock();
    const id = this.store.nextId(db.sessions, 'sessions');
    const clean = ChatOrg.oneLine(title, 60) || 'New chat';
    const saved = { id, botId: Number(botId) || ROOK_ID, channelId: this.channelId(), title: clean, titleManual: clean !== 'New chat', createdAt: now, updatedAt: now, pinned: false, hidden: false, unread: 0 };
    db.sessions.push(saved);
    this.store.save();
    return saved;
  }

  renameSession(id, title) {
    if (this.isIncognito()) return { ok: false, error: 'Chats are off in Abliterated mode.' };
    const db = this.db();
    const s = db.sessions.find((x) => Number(x.id) === Number(id));
    const clean = ChatOrg.oneLine(title, 60);
    if (!s) return { ok: false, error: 'That chat is gone.' };
    if (!clean) return { ok: false, error: 'A chat needs a short title.' };
    s.title = clean;
    s.titleManual = true;
    s.updatedAt = this.clock();
    this.store.save();
    return { ok: true, session: s };
  }

  pinSession(id, pinned) {
    if (this.isIncognito()) return { ok: false, error: 'Chats are off in Abliterated mode.' };
    const s = this.db().sessions.find((x) => Number(x.id) === Number(id));
    if (!s) return { ok: false, error: 'That chat is gone.' };
    s.pinned = !!pinned;
    this.store.save();
    return { ok: true, session: s };
  }

  hideSession(id, hidden) {
    if (this.isIncognito()) return { ok: false, error: 'Chats are off in Abliterated mode.' };
    const s = this.db().sessions.find((x) => Number(x.id) === Number(id));
    if (!s) return { ok: false, error: 'That chat is gone.' };
    s.hidden = !!hidden;
    this.store.save();
    return { ok: true, session: s };
  }

  markSessionRead(id) {
    if (this.isIncognito()) return null;
    const s = this.db().sessions.find((x) => Number(x.id) === Number(id));
    if (!s) return null;
    if (Number(s.unread) !== 0) { s.unread = 0; this.store.save(); }
    return s;
  }

  /** Deletes the chat and its messages only. Facts, tasks and skills for the bot stay. */
  deleteSession(id) {
    if (this.isIncognito()) return { ok: false, error: 'Chats are off in Abliterated mode.' };
    const db = this.db();
    const s = db.sessions.find((x) => Number(x.id) === Number(id));
    if (!s) return { ok: false, error: 'That chat is gone.' };
    db.sessions = db.sessions.filter((x) => Number(x.id) !== Number(id));
    db.messages = db.messages.filter((m) => Number(m.sessionId) !== Number(id));
    if (Array.isArray(db.draftCards)) db.draftCards = db.draftCards.filter((c) => Number(c.sessionId) !== Number(id));
    this.store.save();
    return { ok: true, botId: Number(s.botId) || ROOK_ID, memoryKept: true };
  }

  // ---- Piece 81: draft cards stored with the chat. Abliterated reads and writes none. ----
  draftCards(sessionId = null, botId = null) {
    if (this.isIncognito()) return [];
    const bid = botId == null ? this.botId : Number(botId);
    const sid = sessionId == null ? Number(this.activeSessionId()) : Number(sessionId);
    const ch = this.channelId();
    const sessionCh = new Map((this.db().sessions || []).map((s) => [Number(s.id), Number(s.channelId) || Channels.DEFAULT_ID]));
    return (Array.isArray(this.db().draftCards) ? this.db().draftCards : [])
      .map((c) => Drafts.normalizeCard(c))
      .filter((c) => c && ((Number(c.channelId) || sessionCh.get(Number(c.sessionId)) || Channels.DEFAULT_ID) === ch) && (!bid || Number(c.botId) === Number(bid)) && (!sid || Number(c.sessionId) === Number(sid)))
      .sort((a, b) => (a.createdAt - b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  draftCard(id) {
    if (this.isIncognito()) return null;
    const want = String(id == null ? '' : id);
    if (!want) return null;
    return (Array.isArray(this.db().draftCards) ? this.db().draftCards : []).map((c) => Drafts.normalizeCard(c)).find((c) => c && c.id === want) || null;
  }

  /** Saves a card, new or updated. Newest updatedAt wins when an older copy arrives. */
  saveDraftCard(card0, { force = false } = {}) {
    const card = Drafts.normalizeCard(card0, this.clock());
    if (!card) return null;
    if (this.isIncognito()) return card;
    const db = this.db();
    if (!Array.isArray(db.draftCards)) db.draftCards = [];
    let sid = Number(card.sessionId) || 0;
    if (!sid) {
      let s = Number(this.activeSessionId()) ? this.session(Number(this.activeSessionId())) : null;
      if (!s) s = this.ensureSession(card.botId || this.botId, 'New chat');
      sid = s ? Number(s.id) : 0;
    }
    card.sessionId = sid;
    card.channelId = this.channelId();
    const idx = db.draftCards.findIndex((c) => String(c && c.id) === String(card.id));
    if (idx < 0) {
      db.draftCards.push(card);
    } else {
      const cur = Drafts.normalizeCard(db.draftCards[idx]);
      if (!force && cur && cur.updatedAt > card.updatedAt) return cur;
      db.draftCards[idx] = card;
    }
    const sess = this.session(sid);
    if (sess) sess.updatedAt = Math.max(Number(sess.updatedAt) || 0, Number(card.updatedAt) || 0);
    this.store.save();
    return card;
  }

  updateDraftCard(id, patch = {}, { force = false } = {}) {
    const cur = this.draftCard(id);
    if (!cur) return null;
    const at = this.clock();
    const next = Drafts.normalizeCard({ ...cur, ...(patch || {}), id: cur.id, createdAt: cur.createdAt, updatedAt: Number(patch && patch.updatedAt) || at }, at);
    return this.saveDraftCard(next, { force });
  }

  deleteDraftCard(id) {
    if (this.isIncognito()) return false;
    const db = this.db();
    if (!Array.isArray(db.draftCards)) return false;
    const n = db.draftCards.length;
    db.draftCards = db.draftCards.filter((c) => String(c && c.id) !== String(id));
    if (db.draftCards.length === n) return false;
    this.store.save();
    return true;
  }

  messagesForSession(id, limit = 200) {
    if (this.isIncognito()) return [];
    const s = this.session(id);
    if (!s) return [];
    return this.db().messages
      .filter((m) => Number(m.botId) === Number(s.botId) && Number(m.sessionId) === Number(s.id))
      .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || a.id - b.id)
      .slice(-limit)
      .map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt, sessionId: m.sessionId }));
  }

  saveMessage(role, content, at = this.clock(), sessionId = null) {
    if (this.isIncognito()) return null;
    const db = this.db();
    let session = Number(sessionId) ? this.session(sessionId) : null;
    if (!session) session = this.ensureSession(this.botId, 'New chat');
    if (!session) return null;
    const id = this.store.nextId(db.messages, 'messages');
    const clean = String(content || '').slice(0, MemoryService.MAX_MESSAGE_CHARS);
    db.messages.push({ id, botId: this.botId, sessionId: session.id, role, content: clean, createdAt: at });
    if (role === 'user' && !session.titleManual && (!session.title || session.title === 'New chat')) {
      session.title = ChatOrg.suggestTitle(clean);
    }
    session.updatedAt = Math.max(Number(session.updatedAt) || 0, Number(at) || 0);
    if (role === 'assistant' && Number(this.activeSessionId()) !== Number(session.id)) {
      session.unread = Math.max(0, Math.trunc(Number(session.unread) || 0)) + 1;
    }
    this.store.save();
    return id;
  }

  recentMessages(limit = 40, sessionId = null) {
    if (this.isIncognito()) return [];
    const ch = this.channelId();
    const sessionCh = new Map((this.db().sessions || []).map((s) => [Number(s.id), Number(s.channelId) || Channels.DEFAULT_ID]));
    // Sort by time so messages pulled from the phone land in the right place; id breaks ties.
    const list = this.db().messages
      .filter((m) => Number(m.botId) === Number(this.botId) && (Number(sessionCh.get(Number(m.sessionId))) || Channels.DEFAULT_ID) === ch && (!sessionId || Number(m.sessionId) === Number(sessionId)))
      .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || a.id - b.id);
    return list.slice(-limit).map((m) => ({ role: m.role, content: m.content, createdAt: m.createdAt, id: m.id, sessionId: m.sessionId }));
  }

  addNote(text) {
    if (this.isIncognito()) return;
    const db = this.db();
    db.notes.push({ id: this.store.nextId(db.notes, 'notes'), text: String(text || '').slice(0, 1000), createdAt: this.clock() });
    this.store.save();
  }

  /** Saved skills for this bot. Empty in Abliterated mode. */
  listSkills() {
    if (this.isIncognito()) return [];
    return this.db().skills
      .filter((s) => (Number(s.botId) || ROOK_ID) === Number(this.botId))
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0) || Number(b.id) - Number(a.id));
  }

  /** Saves a skill to the local memory store. Abliterated writes nothing. */
  saveSkill(name, steps, { whenToUse = '' } = {}) {
    if (this.isIncognito()) return { ok: false, message: 'Not saved: Abliterated mode writes nothing to any bot\'s skills.' };
    const SkillRules = require('./skills');
    const cleanName = String(name || '').trim();
    const cleanSteps = String(steps || '').trim();
    const cleanWhen = String(whenToUse || '').trim();
    const db = this.db();
    const existing = db.skills.filter((s) => (Number(s.botId) || ROOK_ID) === Number(this.botId));
    const err = SkillRules.validate(cleanName, cleanSteps, existing);
    if (err) return { ok: false, message: 'Error: ' + err };
    const now = this.clock();
    const id = this.store.nextId(db.skills, 'skills');
    const skill = { id, botId: this.botId, name: cleanName, whenToUse: cleanWhen, steps: cleanSteps, createdAt: now, updatedAt: now };
    db.skills.push(skill);
    this.store.save();
    return { ok: true, message: `Saved skill "${cleanName}" for this bot.`, skill };
  }

  /** Piece 87: recorded routines for this bot and channel only. Empty in Abliterated mode. */
  listRoutines() {
    if (this.isIncognito()) return [];
    return Routines.listChannelRoutines(this.db().taughtRoutines, { botId: this.botId, channelId: this.channelId() });
  }

  routine(id) {
    return this.listRoutines().find((r) => Number(r.id) === Number(id)) || null;
  }

  saveRoutine({ name, description = '', steps = [], botId = null, channelId = null } = {}) {
    if (this.isIncognito()) return { ok: false, error: Routines.ABL_OFF };
    const db = this.db();
    if (!Array.isArray(db.taughtRoutines)) db.taughtRoutines = [];
    const b = Number(botId) || this.botId;
    const ch = Number(channelId) || this.channelId();
    const normSteps = Routines.normalizeSteps(steps);
    const existing = Routines.listChannelRoutines(db.taughtRoutines, { botId: b, channelId: ch });
    const err = Routines.validateRoutine({ name, description, steps: normSteps, existing });
    if (err) return { ok: false, error: err };
    const now = this.clock();
    const id = this.store.nextId(db.taughtRoutines, 'taughtRoutines');
    const routine = Routines.normalizeRoutine({ id, name, description, botId: b, channelId: ch, steps: normSteps, createdAt: now, updatedAt: now }, { now, channelId: ch });
    db.taughtRoutines.push(routine);
    this.store.save();
    return { ok: true, routine, message: `Saved routine "${routine.name}".` };
  }

  updateRoutine(id, patch = {}) {
    if (this.isIncognito()) return { ok: false, error: Routines.ABL_OFF };
    const db = this.db();
    if (!Array.isArray(db.taughtRoutines)) db.taughtRoutines = [];
    const cur = db.taughtRoutines.find((r) => Number(r.id) === Number(id));
    if (!cur) return { ok: false, error: 'That routine is gone.' };
    if ((Number(cur.botId) || 1) !== Number(this.botId) || (Number(cur.channelId) || 1) !== Number(this.channelId())) return { ok: false, error: 'That routine is in another channel.' };
    const b = Number(cur.botId) || 1;
    const ch = Number(cur.channelId) || 1;
    const normSteps = patch.steps === undefined ? Routines.normalizeSteps(cur.steps) : Routines.normalizeSteps(patch.steps);
    const name = patch.name === undefined ? cur.name : patch.name;
    const description = patch.description === undefined ? cur.description : patch.description;
    const existing = Routines.listChannelRoutines(db.taughtRoutines, { botId: b, channelId: ch }).filter((r) => Number(r.id) !== Number(cur.id));
    const err = Routines.validateRoutine({ name, description, steps: normSteps, existing, editId: cur.id });
    if (err) return { ok: false, error: err };
    const now = Math.max(this.clock(), (Number(cur.updatedAt) || 0) + 1);
    const updated = Routines.normalizeRoutine({ ...cur, name, description, steps: normSteps, createdAt: cur.createdAt, updatedAt: now }, { now, channelId: ch });
    updated.id = Number(cur.id);
    const idx = db.taughtRoutines.findIndex((r) => Number(r.id) === Number(cur.id));
    db.taughtRoutines[idx] = updated;
    this.store.save();
    return { ok: true, routine: updated, message: `Saved routine "${updated.name}".` };
  }

  deleteRoutine(id) {
    if (this.isIncognito()) return { ok: false, error: Routines.ABL_OFF };
    const db = this.db();
    if (!Array.isArray(db.taughtRoutines)) db.taughtRoutines = [];
    const cur = db.taughtRoutines.find((r) => Number(r.id) === Number(id));
    if (!cur) return { ok: false, error: 'That routine is gone.' };
    if ((Number(cur.botId) || 1) !== Number(this.botId) || (Number(cur.channelId) || 1) !== Number(this.channelId())) return { ok: false, error: 'That routine is in another channel.' };
    db.taughtRoutines = db.taughtRoutines.filter((r) => Number(r.id) !== Number(id));
    this.store.save();
    return { ok: true, message: `Deleted routine "${cur.name}".` };
  }

  logSession() {
    if (this.isIncognito()) return;
    const msgs = this.recentMessages(1000);
    if (msgs.length === 0) return;
    const lastUser = (msgs.filter((m) => m.role === 'user').pop() || { content: '' }).content.replace(/\s+/g, ' ').slice(0, 80);
    const open = this.openTasks().length;
    this.addNote(`Session: ${msgs.length} messages, ${open} open task(s), last ask: ${lastUser}`);
  }


  // ---- Piece 68: My details, bookings and payments. Abliterated reads and writes nothing. ----
  myDetails() {
    if (this.isIncognito()) return { name: '', email: '', phone: '', date: '', time: '', partySize: '' };
    return Bookings.normalizeDetails(this.db().myDetails);
  }

  saveMyDetails(raw) {
    if (this.isIncognito()) return { ok: false, error: Bookings.BookingRules.ABL_OFF_BODY, details: Bookings.normalizeDetails({}) };
    const v = Bookings.validDetails(raw);
    if (!v.ok) return v;
    const db = this.db();
    db.myDetails = v.details;
    this.store.save();
    return { ok: true, details: v.details, message: Bookings.BookingRules.MY_DETAILS_SAVED };
  }

  bookings() {
    if (this.isIncognito()) return [];
    return this.db().bookings.slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0) || Number(b.id) - Number(a.id));
  }

  addBooking(entry) {
    if (this.isIncognito()) return null;
    const db = this.db();
    const now = this.clock();
    const saved = normalizeBooking({
      ...(entry || {}),
      id: this.store.nextId(db.bookings, 'bookings'),
      status: 'booked',
      createdAt: now,
      updatedAt: now,
      botId: this.botId,
    });
    if (!saved) return null;
    db.bookings.push(saved);
    this.store.save();
    return saved;
  }

  updateBookingStatus(id, status) {
    if (this.isIncognito()) return null;
    const db = this.db();
    const b = db.bookings.find((x) => Number(x.id) === Number(id));
    if (!b) return null;
    b.status = String(status || '').toLowerCase() === 'cancelled' ? 'cancelled' : 'booked';
    b.updatedAt = this.clock();
    this.store.save();
    return normalizeBooking(b);
  }

  payments() {
    if (this.isIncognito()) return [];
    return this.db().payments.slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0) || Number(b.id) - Number(a.id));
  }

  addPayment(entry) {
    if (this.isIncognito()) return null;
    const db = this.db();
    const now = this.clock();
    const saved = normalizePayment({
      ...(entry || {}),
      id: this.store.nextId(db.payments, 'payments'),
      status: 'approved',
      createdAt: now,
      botId: this.botId,
    });
    if (!saved) return null;
    // Belt and braces: keep only the public, non-secret fields.
    const cleanRow = {
      id: saved.id, merchant: saved.merchant, item: saved.item, amount: saved.amount, total: saved.total,
      last4: saved.last4, status: saved.status, pageUrl: saved.pageUrl, createdAt: saved.createdAt, botId: saved.botId,
    };
    db.payments.push(cleanRow);
    this.store.save();
    return cleanRow;
  }

  // ---- Piece 79: connector accounts (metadata only, never tokens). ----
  connectorAccounts() {
    if (this.isIncognito()) return ConnectorAccounts.emptyState();
    return ConnectorAccounts.normalizeState(this.db().connectorAccounts);
  }
  saveConnectorAccounts(state) {
    if (this.isIncognito()) return { ok: false, error: ConnectorAccounts.ABL_OFF, state: ConnectorAccounts.emptyState() };
    const clean = ConnectorAccounts.normalizeState(state);
    this.db().connectorAccounts = clean;
    this.store.save();
    return { ok: true, state: clean };
  }
  connectorAccountAdd(connector, input = {}) {
    if (this.isIncognito()) return { ok: false, error: ConnectorAccounts.ABL_OFF };
    const r = ConnectorAccounts.addAccount(this.connectorAccounts(), connector, input, this.clock());
    if (!r.ok) return r;
    this.db().connectorAccounts = r.state; this.store.save();
    return r;
  }
  // ---- Piece 82: machines. Only real heartbeats make a machine; secrets never live here. ----
  allMachines() {
    if (this.isIncognito()) return [];
    const db = this.db();
    const ownId = String(db.localMachineId || '');
    return (Array.isArray(db.machines) ? db.machines : []).map((m) => Machines.normalizeMachine(m, { now: this.clock(), localId: ownId })).filter(Boolean);
  }
  machines(now = this.clock()) {
    if (this.isIncognito()) return [];
    const ownId = String(this.db().localMachineId || '');
    return this.allMachines().filter((m) => !m.deleted).map((m) => ({ ...m, current: m.id === ownId, reachable: Machines.isOffered(m, now) }));
  }
  machine(id) {
    if (this.isIncognito()) return null;
    const want = String(id || '');
    return this.allMachines().find((m) => m.id === want) || null;
  }
  saveMachine(machine, { force = false } = {}) {
    if (this.isIncognito()) return null;
    const db = this.db();
    if (!Array.isArray(db.machines)) db.machines = [];
    const ownId = String(db.localMachineId || '');
    const next = Machines.normalizeMachine(machine, { now: this.clock(), localId: ownId });
    if (!next && !force) return null;
    if (!next && force) return null;
    const i = db.machines.findIndex((m) => m && m.id === next.id);
    if (i >= 0) db.machines[i] = force ? next : Machines.mergeNewest(db.machines[i], next, this.clock());
    else db.machines.push(next);
    this.store.save();
    return force ? next : (i >= 0 ? db.machines[i] : next);
  }
  heartbeatLocal(opts = {}) {
    if (this.isIncognito()) return null;
    const db = this.db();
    const ownId = String(db.localMachineId || '');
    const cur = (Array.isArray(db.machines) ? db.machines : []).find((m) => m && m.id === ownId) || null;
    const beat = Machines.heartbeat(cur || { id: ownId }, opts.now || this.clock(), {
      id: ownId, localId: ownId, name: (cur && cur.name) || Machines.LOCAL_DEFAULT_NAME,
      platform: 'desktop', appVersion: opts.appVersion || Machines.APP_VERSION, canLong: true,
    });
    return this.saveMachine(beat, { force: true });
  }
  renameMachine(id, name) {
    if (this.isIncognito()) return { ok: false, error: Machines.LINES.ABLITERATED };
    const db = this.db();
    const i = (Array.isArray(db.machines) ? db.machines : []).findIndex((m) => m && m.id === String(id));
    if (i < 0) return { ok: false, error: 'That machine is gone.' };
    const next = Machines.renameMachine(db.machines[i], name, this.clock());
    if (!next || !Machines.trimName(name)) return { ok: false, error: 'Type a name first.' };
    db.machines[i] = next;
    this.store.save();
    return { ok: true, machine: next };
  }
  removeMachine(id) {
    if (this.isIncognito()) return { ok: false, error: Machines.LINES.ABLITERATED };
    const db = this.db();
    const i = (Array.isArray(db.machines) ? db.machines : []).findIndex((m) => m && m.id === String(id));
    if (i < 0) return { ok: false, error: 'That machine is gone.' };
    if (String(id) === String(db.localMachineId || '')) return { ok: false, error: 'This device stays in the list while Rook runs on it.' };
    db.machines[i] = Machines.removeMachine(db.machines[i], this.clock());
    this.store.save();
    return { ok: true, line: Machines.LINES.REMOVE_NOTE };
  }
  mergeMachine(remote, now = this.clock()) {
    if (this.isIncognito()) return null;
    const db = this.db();
    if (!Array.isArray(db.machines)) db.machines = [];
    const incoming = Machines.normalizeMachine(remote, { now, localId: db.localMachineId });
    if (!incoming) return null;
    const i = db.machines.findIndex((m) => m && m.id === incoming.id);
    const merged = i >= 0 ? Machines.mergeNewest(db.machines[i], incoming, now) : incoming;
    if (!merged) return null;
    if (i >= 0) db.machines[i] = merged; else db.machines.push(merged);
    this.store.save();
    return merged;
  }

  connectorAccountRemove(connector, accountId) {
    if (this.isIncognito()) return { ok: false, error: ConnectorAccounts.ABL_OFF };
    const r = ConnectorAccounts.removeAccount(this.connectorAccounts(), connector, accountId, this.clock());
    if (!r.ok) return r;
    this.db().connectorAccounts = r.state; this.store.save();
    return r;
  }
  connectorAccountDefault(connector, accountId) {
    if (this.isIncognito()) return { ok: false, error: ConnectorAccounts.ABL_OFF };
    const r = ConnectorAccounts.makeDefault(this.connectorAccounts(), connector, accountId, this.clock());
    if (!r.ok) return r;
    this.db().connectorAccounts = r.state; this.store.save();
    return r;
  }
  connectorAccountSignedIn(connector, accountId, signedIn) {
    if (this.isIncognito()) return { ok: false, error: ConnectorAccounts.ABL_OFF };
    const r = ConnectorAccounts.setSignedIn(this.connectorAccounts(), connector, accountId, signedIn, this.clock());
    if (!r.ok) return r;
    this.db().connectorAccounts = r.state; this.store.save();
    return r;
  }
  migrateLegacyConnectorAccounts(legacy) {
    if (this.isIncognito()) return ConnectorAccounts.emptyState();
    const cur = this.connectorAccounts();
    let changed = false;
    const mig = ConnectorAccounts.migrateLegacy(legacy);
    for (const k of ConnectorAccounts.KEYS) {
      if (cur[k].accounts.length === 0 && mig[k].accounts.length > 0) { cur[k] = mig[k]; changed = true; }
    }
    if (changed) { this.db().connectorAccounts = cur; this.store.save(); }
    return cur;
  }

  // Same format as MemoryService.promptBlock.
  promptBlock(query) {
    if (this.isIncognito()) return '';
    const facts = rankFacts(this.facts(), query).slice(0, MemoryService.PROMPT_FACTS);
    const tasks = this.openTasks().slice(0, MemoryService.PROMPT_TASKS);
    const channel = this.channel(this.channelId()) || { id: Channels.DEFAULT_ID, name: Channels.DEFAULT_NAME, instructions: '' };
    const hasChannelBlock = (Number(channel.id) || Channels.DEFAULT_ID) !== Channels.DEFAULT_ID || !!String(channel.instructions || '').trim();
    let out = hasChannelBlock ? Channels.promptBlock(channel) + '\n' : '';
    if (facts.length) {
      out += (hasChannelBlock ? 'What you remember in this channel (most relevant first):\n' : 'What you remember about Corbin (most relevant first):\n');
      for (const f of facts) out += `- ${f.text} (learned ${day(f.learnedAt)}, from ${f.source})\n`;
    }
    if (tasks.length) {
      out += (hasChannelBlock ? 'Open tasks from this channel (not finished yet):\n' : 'Open tasks from earlier (not finished yet):\n');
      for (const t of tasks) {
        out += `- [${t.status}] ${t.text}`;
        if (t.done && t.done.trim()) out += ` (last step: ${t.done})`;
        out += '\n';
      }
    }
    out = out.trim();
    out = out.trim();
    if (out.length > MemoryService.MAX_PROMPT_CHARS) {
      const cut = out.slice(0, MemoryService.MAX_PROMPT_CHARS);
      const nl = cut.lastIndexOf('\n');
      out = (nl > 0 ? cut.slice(0, nl) : cut).trim();
    }
    return out;
  }
}

Object.assign(MemoryService, {
  PROMPT_FACTS: 15, PROMPT_TASKS: 10, RECALL_LIMIT: 5,
  MAX_FACT_CHARS: 200, MAX_TASK_CHARS: 300, MAX_MESSAGE_CHARS: 4000, MAX_PROMPT_CHARS: 2200,
});

module.exports = { SCHEMA_VERSION, ROOK_ID, ROOK_BOT, TASK_STATUS, MemoryFile, MemoryService, emptyStore, normalize, tokens, rankFacts };
