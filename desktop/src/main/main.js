'use strict';
// Rook desktop main process: owns the window, the model calls, memory, files and tools.
// Plain JavaScript, no build step. Works on Windows 10 and 11 x64.

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, net, Tray, Menu, nativeImage, safeStorage } = require('electron');

const keysLib = require('../lib/keys');
const Endpoints = require('../lib/endpoints');
const Models = require('../lib/models');
const Agent = require('../lib/agent');
const Team = require('../lib/team');
const Prompt = require('../lib/prompt');
const Memory = require('../lib/memory');
const Files = require('../lib/files');
const Readers = require('../lib/readers');
const Media = require('../lib/media');
const Viewer = require('../lib/viewer');
const Tools = require('../lib/tools');
const GitHub = require('../lib/github');
const { SyncService } = require('../lib/sync-service');
const { SyncRules } = require('../lib/sync');
const Control = require('../lib/control');
const Delegation = require('../lib/delegation');
const BotPeer = require('../lib/bot-peer');
const Skills = require('../lib/skills');
const LocalModel = require('../lib/local-model');
const Updates = require('../lib/updates');
const WhatsNew = require('../lib/whats-new');
const Fallback = require('../lib/fallback');
const Timers = require('../lib/timers');
const Alarms = require('../lib/alarms');
const Triggers = require('../lib/triggers');
const Outreach = require('../lib/lrw-outreach');
const Deals = require('../lib/lrw-deals');
const Pipeline = require('../lib/lrw-pipeline');
const Performance = require('../lib/lrw-performance');
const Lrw = require('../lib/lrw');
const LrwTools = require('../lib/lrw-tools');
const WebActions = require('../lib/web-actions');
const Bookings = require('../lib/bookings');
const BrowserScripts = require('../lib/browser-scripts');
const Dashboard = require('../lib/dashboard');
const LrwMetrics = require('../lib/lrw-metrics');
const LrwWeekly = require('../lib/lrw-weekly');
const LrwMonthly = require('../lib/lrw-monthly');
const Pages = require('../lib/pages');
const OwnEmail = require('../lib/own-email');
const Library = require('../lib/library');
const Vault = require('../lib/vault');
const Nav = require('../lib/nav');
const BotTemplates = require('../lib/bot-templates');
const Marketplace = require('../lib/marketplace');
const AutoReview = require('../lib/auto-review');
const ApprovalInbox = require('../lib/approval-inbox');
const { AlwaysAllowRules } = require('../lib/always-allow');
const FollowUps = require('../lib/follow-ups');
const ModelCenter = require('../lib/models-center');
const Groups = require('../lib/groups');
const Teams = require('../lib/teams');
const RunQueue = require('../lib/run-queue');
const Video = require('../lib/video');
const Connections = require('../lib/connections');
const ConnectorAccounts = require('../lib/connector-accounts');
const BotModel = require('../lib/bot-model');
const ModelAllowlist = require('../lib/model-allowlist');
const Drafts = require('../lib/drafts');
const Machines = require('../lib/machines');
const Handoffs = require('../lib/handoffs');
const { HandoffService } = require('../lib/handoff-service');
const Permissions = require('../lib/bot-permissions');
const ChatOrg = require('../lib/chat-org');
const Channels = require('../lib/channels');
const Routines = require('../lib/routines');
const { LocationRules, PageRules } = Pages;

const VERSION = require('../../package.json').version;
const NORMAL = 'NORMAL';
const ABLITERATED = 'ABLITERATED';

let win = null;
let tray = null;
let isQuitting = false;
let mode = NORMAL;
let busy = false;
let abort = null;
const keys = keysLib.loadKeys();

function appDataDir() {
  // %APPDATA%/Rook on Windows (Electron appData is %APPDATA%).
  return path.join(app.getPath('appData'), 'Rook');
}
function docsDir() {
  return path.join(app.getPath('documents'), 'Rook');
}

const store = new Memory.MemoryFile(appDataDir());
store.load();
const channelState = { activeChannelId: Number(store.load().activeChannelId) || Channels.DEFAULT_ID };
function currentChannelId() { return mode === ABLITERATED ? 0 : channelState.activeChannelId; }
const marketplaceStore = new Marketplace.MarketplaceStore(path.join(appDataDir(), 'marketplace.json'));

function marketplaceSkillsFor(db, botId) {
  return (Array.isArray(db.skills) ? db.skills : []).filter((s) => Number(s.botId) === Number(botId));
}
function marketplaceRoutinesFor(db, botId) {
  return (Array.isArray(db.routines) ? db.routines : []).filter((r) => Number(r.botId) === Number(botId));
}
function marketplaceAddParsed(db, parsed, source, now = Date.now()) {
  db.bots = Array.isArray(db.bots) ? db.bots : [];
  db.skills = Array.isArray(db.skills) ? db.skills : [];
  db.routines = Array.isArray(db.routines) ? db.routines : [];
  const added = [];
  const names = [...db.bots];
  for (const packBot of parsed.bots) {
    const targetName = Marketplace.uniquePackName(packBot.name, names);
    const rec = Marketplace.recordFromPackBot(packBot, targetName, now);
    const id = db.bots.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;
    const bot = { id, ...rec.bot };
    db.bots.push(bot);
    names.push(bot);
    for (const s of rec.skills) {
      db.skills.push({ id: store.nextId(db.skills, 'skills'), botId: id, name: s.name, whenToUse: s.whenToUse, steps: s.steps, createdAt: now, updatedAt: now });
    }
    for (const r of rec.routines) {
      db.routines.push({ id: store.nextId(db.routines, 'routines'), botId: id, ...r, nextRunAt: 0, lastSnapshot: '', lastTriggerAt: 0, createdAt: now });
    }
    added.push({ id, name: targetName, originalName: packBot.name, skills: rec.skills.length, routines: rec.routines.length });
  }
  marketplaceStore.recordAdded({ kind: parsed.kind, name: parsed.kind === 'team' ? parsed.teamName : added[0].name, source, botNames: added.map((b) => b.name), at: now });
  return added;
}
const files = new Files.FileStore({
  docsDir: docsDir(),
  tempDir: path.join(appDataDir(), 'incognito_files'),
  incognito: () => mode === ABLITERATED,
});
let mainSessionId = 0;
const memory = new Memory.MemoryService(store, { incognito: () => mode === ABLITERATED, activeSessionId: () => mainSessionId, channelId: () => channelState.activeChannelId });
const runQueue = new RunQueue.RunQueue(store, { desktop: true });

// ---- Piece 87: recorded routines (teach by recording). ----
const routineRecording = { active: false, botId: 1, channelId: 1, steps: [], pending: null };
function routineRecordingStatus() {
  return { ok: true, active: routineRecording.active, botId: routineRecording.botId, channelId: routineRecording.channelId, steps: routineRecording.steps.slice() };
}
function routineRecordingStart() {
  if (mode === ABLITERATED) return { ok: false, error: Routines.ABL_OFF, active: false };
  routineRecording.active = true;
  routineRecording.botId = 1;
  routineRecording.channelId = currentChannelId() || Channels.DEFAULT_ID;
  routineRecording.steps = [];
  routineRecording.pending = null;
  sendEvent({ type: 'recording', active: true, channelId: routineRecording.channelId });
  return routineRecordingStatus();
}
function routineRecordingStop() {
  const draft = { botId: routineRecording.botId, channelId: routineRecording.channelId, steps: routineRecording.steps.slice() };
  routineRecording.active = false;
  routineRecording.pending = null;
  routineRecording.steps = [];
  sendEvent({ type: 'recording', active: false });
  return { ok: true, active: false, draft, written: draft.steps.length };
}
function routineRecordingClear() {
  if (!routineRecording.active) return;
  routineRecording.active = false;
  routineRecording.pending = null;
  routineRecording.steps = [];
  sendEvent({ type: 'recording', active: false });
}
function routineRecordingStepStart(label, info) {
  if (!routineRecording.active) return;
  let tool = ''; let args = {};
  if (info && info.raw) { try { const raw = JSON.parse(info.raw); tool = raw.tool || ''; args = raw.args || {}; } catch (e) { /* no raw args */ } }
  routineRecording.pending = { tool, args, line: Routines.lowerFirst(label) };
}
function routineRecordingStepEnd(label, ok, snippet, info) {
  if (!routineRecording.active) return;
  const p = routineRecording.pending || { tool: '', args: {}, line: Routines.lowerFirst(label) };
  let tool = p.tool; let args = p.args;
  if ((!tool || !args) && info && info.raw) { try { const raw = JSON.parse(info.raw); tool = tool || raw.tool || ''; args = (raw.args && Object.keys(raw.args).length) ? raw.args : (args || {}); } catch (e) { /* keep pending */ } }
  if (tool) routineRecording.steps.push(Routines.makeStep({ tool, args: args || {}, result: String(info && info.rawResult != null ? info.rawResult : (snippet || '')), line: p.line || Routines.lowerFirst(label) }, routineRecording.steps.length));
  routineRecording.pending = null;
}

async function replayTaughtRoutine({ id, inputs = {}, botId = 1, channelId = null, emit = null } = {}) {
  if (mode === ABLITERATED) return { ok: false, off: true, status: 'routines_off', message: Routines.ABL_OFF, lines: [] };
  const ch = Number(channelId) || currentChannelId() || Channels.DEFAULT_ID;
  const b = Number(botId) || 1;
  const db = store.load();
  const routine = Routines.listChannelRoutines(db.taughtRoutines, { botId: b, channelId: ch }).find((r) => Number(r.id) === Number(id));
  if (!routine) return { ok: false, status: 'not_found', message: 'That routine is not in this channel.', lines: [] };
  const botMemory = new Memory.MemoryService(store, { incognito: () => false, botId: b, channelId: ch });
  const runner = new Tools.ToolRunner({
    memory: botMemory, files, readers: Readers, keys,
    approve: async () => false, vault: null, payment: null,
    libraryAdd: (item) => syncService.recordLibraryItem({ ...(item || {}), source: 'made' }),
    web: webBrowser, hasVision: () => false, onBlocked: () => {},
  });
  const out = await Routines.replaySteps({
    routine, inputs: inputs && typeof inputs === 'object' ? inputs : {},
    runTool: (call) => runner.run(call),
    onStep: (s) => {
      if (typeof emit === 'function') { try { emit(s); } catch (e) { /* UI events never stop a replay */ } }
    },
  });
  return { ...out, routine, botId: b, channelId: ch };
}

// ---- Piece 82: machine heartbeat, peer heartbeats and lost-machine stops. ----
let machineTimer = null;
let proofMachineSeeded = false;
function localMachineId() { return String(store.load().localMachineId || ''); }
function machinePeersUrl() {
  const explicit = String(process.env.ROOK_MACHINE_PEERS_URL || '').trim();
  if (explicit) return explicit;
  const base = String(process.env.ROOK_DRAFT_SEND_BASE || '').trim();
  if (base) return base.replace(/\/$/, '') + '/peers';
  return '';
}
function machineListUi(now = Date.now()) {
  if (mode === ABLITERATED) return { ok: true, off: true, line: Machines.LINES.ABLITERATED, rows: [], currentId: '', now };
  const id = localMachineId();
  const rows = Machines.listRows(memory.allMachines(), id, now);
  return { ok: true, off: false, rows, currentId: id, now, removeNote: Machines.LINES.REMOVE_NOTE };
}
function latestRunRecord() {
  const rows = runQueue.rows().filter((r) => r && r.kind !== 'video').sort((a, b) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0) || (Number(b.id) || 0) - (Number(a.id) || 0));
  return rows[0] || null;
}
function machineAnswer() { return Machines.answerLine(latestRunRecord(), memory.allMachines(), localMachineId(), Date.now()); }
function checkLostMachineRuns(now = Date.now()) {
  if (mode === ABLITERATED) return false;
  const id = localMachineId();
  const all = memory.allMachines();
  let changed = false;
  for (const r of runQueue.active()) {
    if (!r || r.kind === 'video') continue;
    if (r.handoffId) continue; // piece 83: waiting on another machine stays queued until it expires
    if (!r.machineId || r.machineId === id) continue;
    const m = all.find((x) => x && x.id === r.machineId);
    const name = r.machineName || (m && m.name) || 'The machine';
    if (!m || !Machines.isOffered(m, now)) {
      const saved = runQueue.markMachineLost(r.id, name, now);
      if (saved) changed = true;
    }
  }
  if (changed) {
    sendEvent({ type: 'runsUpdated', runs: runQueue.recent(50), machines: machineListUi(now) });
  }
  return changed;
}
function applyMachineHeartbeat(now = Date.now()) {
  if (mode === ABLITERATED) return;
  memory.heartbeatLocal({ now });
  checkLostMachineRuns(now);
}
async function refreshProofPeers() {
  if (mode === ABLITERATED) return;
  const url = machinePeersUrl();
  if (!url) return;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return;
    const data = await res.json();
    const now = Date.now();
    for (const p of (Array.isArray(data.peers) ? data.peers : [])) {
      if (!p || !p.id || !p.name || !Number(p.lastSeen)) continue;
      const beat = Machines.heartbeat({ id: String(p.id), name: String(p.name), platform: String(p.platform || ''), appVersion: String(p.appVersion || ''), canLong: !!p.canLong, lastSeen: Number(p.lastSeen), updatedAt: Number(p.updatedAt) || Number(p.lastSeen) }, now, {
        id: String(p.id), name: String(p.name), platform: String(p.platform || ''), appVersion: String(p.appVersion || ''), canLong: !!p.canLong,
      });
      if (!beat) continue;
      beat.lastSeen = Number(p.lastSeen);
      beat.updatedAt = Number(p.updatedAt) || beat.updatedAt;
      memory.mergeMachine(beat, now);
    }
    checkLostMachineRuns(now);
    if (!proofMachineSeeded) {
      const laptop = memory.allMachines().find((m) => m && m.id === 'laptop-corbin' && !m.deleted && Machines.isOffered(m, now));
      if (laptop) {
        proofMachineSeeded = true;
        try {
          const row = runQueue.add({ botId: 1, botName: 'Rook', prompt: 'Read the local files on the laptop', source: 'chat', startedAt: now, machineId: laptop.id, machineName: laptop.name, machineChoice: laptop.id, machineReason: laptop.name + ' was picked because this job needs local files.', status: RunQueue.STATUS.RUNNING, lastNote: 'reading the local files on the laptop' });
          if (row) runQueue.update(row.id, { status: RunQueue.STATUS.RUNNING, step: 1, lastNote: 'reading the local files on the laptop' });
        } catch (e) { /* proof seed never blocks */ }
        sendEvent({ type: 'runsUpdated', runs: runQueue.recent(50) });
      }
    }
    sendEvent({ type: 'machinesUpdated', state: machineListUi(now) });
  } catch (e) { /* local proof peer server may be off */ }
}
function startMachineHeartbeat() {
  applyMachineHeartbeat();
  if (handoffService) handoffService.stop();
  if (machineTimer) { clearInterval(machineTimer); machineTimer = null; }
  const proof = !!machinePeersUrl();
  machineTimer = setInterval(() => {
    if (mode !== NORMAL) return;
    applyMachineHeartbeat();
    if (machinePeersUrl()) refreshProofPeers().catch(() => {});
  }, proof ? 1000 : 30000);
  if (proof) refreshProofPeers().catch(() => {});
}

/** Piece 77: read-only peer lookup for the current bot. Uses the same memory file and run queue. */
function peerOpsFor(botId, botName) {
  return {
    callerId: Number(botId) || 1,
    callerName: String(botName || 'Rook'),
    bots: () => store.load().bots || [],
    runs: () => runQueue.recent(100),
    approvals: () => store.load().approvals || [],
    incognito: () => mode === ABLITERATED,
  };
}
// Piece 80: plain label of the model each bot used for its last step, and its allowlist helper.
const lastModelUsed = new Map();
function rememberModelUsed(botId, ep) {
  if (!ep) return;
  lastModelUsed.set(Number(botId) || 1, ModelAllowlist.modelLabel(ep));
}
function lastModelUsedFor(botId) { return lastModelUsed.get(Number(botId) || 1) || ''; }
function allowPolicyFor(bot, rawEps) {
  return ModelAllowlist.resolveOrdered(rawEps, bot || {}, mode === ABLITERATED, null);
}
function allowObjectFor(bot) {
  return {
    bot: { name: (bot && bot.name) || 'This bot', allowedModels: String((bot && bot.allowedModels) || ''), allowedProviders: String((bot && bot.allowedProviders) || '') },
    abliterated: mode === ABLITERATED,
  };
}
let quitCleaned = false;
function queueRunActive(id) {
  const r = runQueue.row(id);
  return !!r && (r.status === RunQueue.STATUS.QUEUED || r.status === RunQueue.STATUS.RUNNING);
}

// Piece 42: Electron safeStorage cipher for Vault passwords and custom provider keys.
// No plain password or key is ever logged or returned to the window.
const safeStorageCipher = {
  available() { try { return safeStorage.isEncryptionAvailable() === true; } catch (e) { return false; } },
  encrypt(plain) { return safeStorage.encryptString(String(plain)).toString('base64'); },
  decrypt(enc) { return safeStorage.decryptString(Buffer.from(String(enc), 'base64')); },
};
const vaultStore = new Vault.VaultStore({ file: path.join(appDataDir(), 'vault.json'), cipher: safeStorageCipher });
const paymentCardStore = new Bookings.PaymentCardStore({ file: path.join(appDataDir(), 'payment-card.json'), cipher: safeStorageCipher });
const videoSettingsStore = new Video.VideoSettingsStore({ file: path.join(appDataDir(), 'video-settings.json'), cipher: safeStorageCipher });
const connectionsStore = new Connections.ConnectionsStore({
  file: path.join(appDataDir(), 'connections.json'),
  cipher: safeStorageCipher,
  isAbliterated: () => mode === ABLITERATED,
});
const connections = new Connections.ConnectionsService({
  store: connectionsStore,
  bases: {
    slack: process.env.ROOK_SLACK_API_BASE || 'https://slack.com/api',
    teamsAuth: process.env.ROOK_TEAMS_AUTH_BASE || 'https://login.microsoftonline.com/common/oauth2/v2.0',
    graph: process.env.ROOK_GRAPH_BASE || 'https://graph.microsoft.com/v1.0',
    x: process.env.ROOK_X_API_BASE || 'https://api.x.com/2',
  },
});
// Piece 79: connector accounts (metadata in memory.json; credentials stay in connections.json / github.json).
const connectorChoiceMemory = new Map();
function connectorAccountsRaw() {
  if (mode === ABLITERATED) return ConnectorAccounts.emptyState();
  return ConnectorAccounts.normalizeState(store.load().connectorAccounts);
}
function saveConnectorAccountsRaw(state) {
  if (mode === ABLITERATED) return ConnectorAccounts.emptyState();
  const clean = ConnectorAccounts.normalizeState(state);
  const db = store.load();
  db.connectorAccounts = clean;
  store.save();
  return clean;
}
function ensureLegacyAccounts() {
  if (mode === ABLITERATED) return ConnectorAccounts.emptyState();
  const cur = connectorAccountsRaw();
  const legacy = connectionsStore.load();
  const now = Date.now();
  let state = cur;
  const seed = (connector, label, address, signedIn) => {
    if (state[connector].accounts.length) return;
    const r = ConnectorAccounts.addAccount(state, connector, { id: connector + ':legacy', label, address, signedIn: !!signedIn }, now);
    if (r.ok) state = r.state;
  };
  if (legacy.slackToken) seed('slack', legacy.slackWorkspace || 'Slack', legacy.slackWorkspace || 'Slack workspace', true);
  if (legacy.teamsAccessToken || legacy.teamsRefreshToken) seed('teams', legacy.teamsAccount || 'Microsoft Teams', legacy.teamsAccount || 'Microsoft account', true);
  if (legacy.xApiKey && legacy.xApiSecret && legacy.xAccessToken && legacy.xAccessSecret) seed('x', legacy.xHandle ? '@' + legacy.xHandle : 'X', legacy.xHandle ? '@' + legacy.xHandle : 'X account', true);
  if (auth.signedIn()) seed('github', auth.login() || 'GitHub', auth.login() ? '@' + auth.login() : 'GitHub account', true);
  if (state !== cur) saveConnectorAccountsRaw(state);
  return state;
}
function connectorLocalSignedIn(connector) {
  const m = new Map();
  if (mode === ABLITERATED) return m;
  const d = connectionsStore.load();
  if (connector === 'slack') { for (const a of connectorAccountsRaw().slack.accounts) m.set(a.id, a.id === 'slack:legacy' ? !!d.slackToken : connectionsStore.hasAccount('slack', a.id)); }
  if (connector === 'teams') { for (const a of connectorAccountsRaw().teams.accounts) m.set(a.id, a.id === 'teams:legacy' ? !!(d.teamsAccessToken || d.teamsRefreshToken) : connectionsStore.hasAccount('teams', a.id)); }
  if (connector === 'x') { for (const a of connectorAccountsRaw().x.accounts) m.set(a.id, a.id === 'x:legacy' ? !!(d.xApiKey && d.xApiSecret && d.xAccessToken && d.xAccessSecret) : connectionsStore.hasAccount('x', a.id)); }
  if (connector === 'github') {
    const login = String(auth.login() || '').toLowerCase();
    for (const a of connectorAccountsRaw().github.accounts) {
      const addr = String(a.address || '').replace(/^@/, '').toLowerCase();
      m.set(a.id, auth.signedIn() && (a.id === 'github:legacy' || !login ? true : (addr === login || String(a.label || '').toLowerCase() === login)));
    }
  }
  return m;
}
function connectorAccountsPublic() {
  if (mode === ABLITERATED) {
    return { ok: true, off: true, line: ConnectorAccounts.ABL_OFF, body: ConnectorAccounts.ABL_PICKER, connectors: [], state: ConnectorAccounts.emptyState() };
  }
  let state = ensureLegacyAccounts();
  for (const key of ConnectorAccounts.KEYS) {
    const signed = connectorLocalSignedIn(key);
    state = ConnectorAccounts.overlaySignedIn(state, key, new Set([...signed.entries()].filter(([, v]) => v).map(([k]) => k)));
  }
  const connectors = ConnectorAccounts.KEYS.map((key) => ({
    key, label: ConnectorAccounts.connectorLabel(key),
    accounts: state[key].accounts,
    enabled: state[key].accounts.length > 0,
  }));
  const line = connectors.map((c) => c.accounts.length
    ? `${c.label}: ${c.accounts.length} account${c.accounts.length === 1 ? '' : 's'}`
    : `${c.label}: off`).join(' · ');
  return { ok: true, off: false, line, connectors, state, rules: { abOff: ConnectorAccounts.ABL_OFF, abPicker: ConnectorAccounts.ABL_PICKER, max: ConnectorAccounts.MAX_ACCOUNTS } };
}
function connectorAccountAddMeta(connector, input = {}) {
  const cur = ensureLegacyAccounts();
  const r = ConnectorAccounts.addAccount(cur, connector, input, Date.now());
  if (!r.ok) return r;
  saveConnectorAccountsRaw(r.state);
  return r;
}
function connectorAccountRemoveMeta(connector, accountId) {
  const cur = ensureLegacyAccounts();
  const r = ConnectorAccounts.removeAccount(cur, connector, accountId, Date.now());
  if (!r.ok) return r;
  saveConnectorAccountsRaw(r.state);
  if (r.disabled) {
    if (connector === 'github') { try { auth.clear(); } catch (e) { /* ignore */ } }
    else connectionsStore.clear(connector);
  } else if (!accountId.endsWith(':legacy')) {
    connectionsStore.clearAccount(connector, accountId);
  }
  return r;
}
const vaultSession = new Vault.VaultLockMachine();
const vaultPin = new Vault.VaultPin({ file: path.join(appDataDir(), 'vault-pin.json') });
const vaultClipboard = new Vault.VaultClipboard({
  clipboard,
  onCleared: (cleared) => { if (cleared && win && !win.isDestroyed()) sendEvent({ type: 'vaultNotice', text: Vault.VaultRules.CLIPBOARD_CLEARED }); },
});
const modelHealth = new ModelCenter.ModelHealthStore({ file: path.join(appDataDir(), 'models-health.json') });
const providerStore = new ModelCenter.ProviderStore({ memoryFile: store, cipher: safeStorageCipher });
const ruleStore = new AutoReview.AutoRuleStore({ memoryFile: store, logFile: path.join(appDataDir(), 'rules-log.json') });

/** Piece 46: one run log row for every blocked app, Vault item or tool call. */
function logPermissionBlock(line) {
  try { ruleStore.addRunLog(Date.now(), Permissions.LOG_RULE, String(line || ''), Permissions.LOG_OUTCOME); } catch (e) { /* run log never hides a block line */ }
}

/** Bot-facing Vault lookup: metadata only, never passwords, only while unlocked in Normal. */
const vaultTool = {
  search(query, botId) {
    if (mode === ABLITERATED) return { entries: [], message: Permissions.ABLITERATED_VAULT, ok: false };
    if (!vaultSession.isUnlocked(Date.now())) return { entries: [], message: Vault.VaultRules.LOCKED_TITLE, ok: false };
    vaultSession.touch(Date.now());
    return { entries: vaultStore.search(query, botId), ok: true };
  },
  findForUse({ query = '', pageUrl = '', botId = 1 } = {}) {
    if (mode === ABLITERATED) return { ok: false, message: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, message: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    const entry = vaultStore.findForUse({ botId: Number(botId) || 1, query, pageUrl });
    return { ok: true, entry: entry || null };
  },
  /** Called only after the approval card says yes. Decrypts inside main, fills the page and presses sign in. */
  async use({ id, botId = 1 } = {}) {
    if (mode === ABLITERATED) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    const entry = vaultStore.logins(Number(botId) || 1).find((x) => Number(x.id) === Number(id));
    if (!entry) return { ok: false, error: Vault.VaultRules.NO_ENTRY };
    const secret = vaultStore.secret(entry.id);
    if (secret == null) return { ok: false, error: Vault.VaultRules.DECRYPT_FAILED };
    const r = await webBrowser.fillLoginAndSignIn(entry.username, secret);
    if (!r || !r.ok) return { ok: false, error: 'Could not fill the saved login on this page.' };
    vaultStore.touchLastUsed(entry.id, Date.now());
    return { ok: true, line: Vault.VaultRules.signedInLine(entry.site, entry.username), step: Vault.VaultRules.lockedLine(entry.site, entry.username), entry: { id: entry.id, name: entry.name, site: entry.site, username: entry.username } };
  },
};
/** Piece 68: payment card helper. Decrypts only inside main for an approved payment_use. */
const paymentTool = {
  publicCard() {
    if (mode === ABLITERATED) return null;
    return paymentCardStore.publicCard();
  },
  async use() {
    if (mode === ABLITERATED) return { ok: false, error: Bookings.BookingRules.PAYMENT_OFF_BODY };
    const card = paymentCardStore.card();
    if (!card) return { ok: false, error: Bookings.BookingRules.PAYMENT_NO_CARD };
    const r = await webBrowser.fillPaymentDetails(card);
    if (!r || !r.ok) return { ok: false, error: Bookings.BookingRules.PAYMENT_FILL_FAILED };
    return { ok: true, last4: card.last4 };
  },
};
let vaultIdleTimer = null;
const auth = new GitHub.GitHubAuth(path.join(appDataDir(), 'github.json'));
try { ensureLegacyAccounts(); } catch (e) { /* lazy migration also runs on first accounts read */ }
const localModel = new LocalModel.LocalModelStore(path.join(appDataDir(), 'local-model.json'));
const locationFile = path.join(appDataDir(), 'location.json');
const pageStore = new Pages.PageStore(path.join(appDataDir(), 'pages.json'));
function loadLocation() {
  try {
    const j = JSON.parse(fs.readFileSync(locationFile, 'utf8'));
    return { city: LocationRules.cleanCity(j && j.city) };
  } catch (e) { return { city: '' }; }
}
function saveLocation(city) {
  const clean = LocationRules.cleanCity(city);
  try {
    fs.mkdirSync(path.dirname(locationFile), { recursive: true });
    fs.writeFileSync(locationFile, JSON.stringify({ city: clean }), 'utf8');
  } catch (e) { /* a setting write failure never breaks the chat */ }
  return clean;
}

// Timers / reminders (piece 25). Saved in memory.json, fire only while Normal mode is on.
const timerService = new Timers.TimerService({
  store,
  incognito: () => mode === ABLITERATED,
  channelId: () => channelState.activeChannelId,
  notify: ({ title, body }) => {
    try {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title, body });
      n.on('click', () => {
        if (win && !win.isDestroyed()) { win.show(); win.focus(); }
      });
      n.show();
    } catch (e) { /* a notification failure must not break timers */ }
  },
});

// Update state is saved in update-state.json (piece 71b): Skip, last check time, latest
// version seen, and one failed install card that is shown once and not every launch.
const skippedFile = path.join(appDataDir(), 'update-skip.json');
const updateStateFile = path.join(appDataDir(), 'update-state.json');
const updateDir = path.join(appDataDir(), 'updates');
const installResultFile = path.join(updateDir, 'install-result.txt');
let updatePersist = Updates.readState(updateStateFile, skippedFile);
let skippedVersion = updatePersist.skippedVersion || Updates.readSkipped(skippedFile);
if (skippedVersion && !updatePersist.skippedVersion) updatePersist.skippedVersion = skippedVersion;
let pendingUpdate = false;
let updating = false;
function freshUpdateState() {
  return {
    available: false, version: '', size: 0, name: '', downloadUrl: '', sha256: '', phase: 'idle',
    received: 0, total: 0, error: '', verifiedPath: '', suppressed: false,
    latestVersion: updatePersist.latestVersion || '', lastCheckedAt: updatePersist.lastCheckAt || 0,
  };
}
let update = freshUpdateState();
let backgroundPromise = null;
// Auto update check throttle (piece 26): 10 minutes since last check, or 30 s away.
let lastUpdateCheckAt = updatePersist.lastCheckAt || 0;
let leftAt = 0;
let pendingUpdateEmit = false;

function writeUpdatePersist() {
  updatePersist.skippedVersion = skippedVersion || updatePersist.skippedVersion || '';
  Updates.writeState(updateStateFile, updatePersist);
}
function releaseInfo(u) {
  const version = String((u && u.version) || '').trim();
  return {
    version,
    size: Number(u && u.size) || 0,
    name: String((u && u.name) || (version ? `Rook-Setup-${version}.exe` : '')),
    downloadUrl: String((u && u.downloadUrl) || ''),
    sha256: String((u && u.sha256) || ''),
  };
}

// "What's new" card after an update (piece 26, per-version seen list in piece 71b).
const whatsNewFile = path.join(appDataDir(), 'whats-new.json');
let whatsNew = { show: false, version: VERSION, title: `What's new in Rook ${VERSION}`, notes: [] };
let whatsNewMarked = false;
function initWhatsNew() {
  const seen = WhatsNew.readSeenList(whatsNewFile);
  const card = WhatsNew.card(seen, VERSION, 'NORMAL');
  whatsNew = { show: card.show, version: card.version, title: card.title, notes: card.notes };
  whatsNewMarked = false;
}
function publicWhatsNew() {
  if (mode === ABLITERATED) return { show: false, version: VERSION, title: '', notes: [] };
  if (whatsNew.show && !whatsNewMarked) {
    WhatsNew.writeSeen(whatsNewFile, VERSION);
    whatsNewMarked = true;
  }
  return { show: !!whatsNew.show, version: whatsNew.version, title: whatsNew.title, notes: whatsNew.notes || [] };
}

// Chat history kept in memory for the open window. Normal is also saved to memory.json.
// Abliterated keeps nothing on disk and is wiped when you leave the mode or close the app.
const sessions = { [NORMAL]: [], [ABLITERATED]: [] };

function ensureMainSession() {
  if (mode === ABLITERATED) return null;
  const list = memory.sessions(1);
  if (mainSessionId) {
    const kept = list.find((s) => Number(s.id) === Number(mainSessionId)) || memory.session(mainSessionId);
    if (kept && !kept.hidden) return kept;
  }
  const latest = list[0] || memory.createSession(1, 'New chat');
  mainSessionId = latest ? latest.id : 0;
  return latest;
}
function loadNormalSession() {
  if (!mainSessionId) ensureMainSession();
  const saved = memory.recentMessages(40, mainSessionId || null);
  sessions[NORMAL] = saved.map((m) => ({ role: m.role, content: m.content, at: m.createdAt, attachments: [] }));
}
loadNormalSession();

// ---- Piece 81: draft cards. Persist with the chat, send only on an explicit tap. ----
let draftSendService = null;
const draftSending = new Set();
function draftSessionForBot(botId) {
  if (mode !== NORMAL) return 0;
  const bid = Number(botId) || 1;
  if (bid === 1) {
    if (!mainSessionId) ensureMainSession();
    return Number(mainSessionId) || 0;
  }
  const list = memory.sessions(bid).filter((x) => !x.hidden);
  const found = list[0] || memory.createSession(bid, 'New chat');
  return found ? Number(found.id) || 0 : 0;
}
function getDraftSendService() {
  if (draftSendService) return draftSendService;
  draftSendService = new Drafts.DraftSendService({
    memory,
    ownEmail,
    connections,
    sendBase: process.env.ROOK_DRAFT_SEND_BASE || '',
    clock: () => Date.now(),
    vault: {
      add: (payload) => {
        if (mode !== NORMAL) return { ok: false, error: 'Abliterated mode: secrets are off here. Nothing was saved.' };
        if (!vaultStore.available()) return { ok: false, error: Vault.VaultRules.UNAVAILABLE_LINE };
        if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: 'Unlock the Vault first, then save the secret.' };
        vaultSession.touch(Date.now());
        return vaultStore.add(payload);
      },
    },
  });
  return draftSendService;
}
function onToolDraftCard(botId = 1) {
  return (card) => {
    if (!card) return null;
    const bid = Number(botId) || 1;
    const next = Drafts.normalizeCard({
      ...card,
      botId: bid,
      sessionId: Number(card.sessionId) || draftSessionForBot(bid),
      createdAt: card.createdAt || Date.now(),
      updatedAt: card.updatedAt || Date.now(),
    });
    if (mode === NORMAL) {
      const saved = memory.saveDraftCard(next, { force: true }) || next;
      try { syncService.requestSync(); } catch (e) { /* sync is best effort */ }
      sendEvent({ type: 'draftCard', card: saved, botId: bid });
      return saved;
    }
    return next;
  };
}
function draftUpdateEvent(card) {
  if (mode === NORMAL && card) sendEvent({ type: 'draftCardUpdate', card });
}

// Shared memory sync (v0.2.0). Abliterated never pulls, pushes or writes sync files.
let lrwWorkspace = null;
let ownEmail = null;
let handoffService = null;
const syncService = new SyncService({
  memoryFile: store,
  syncDir: path.join(appDataDir(), 'sync'),
  auth,
  key: keysLib.loadSyncKey() || SyncRules.FALLBACK_KEY,
  apiBase: process.env.ROOK_GITHUB_API_BASE || 'https://api.github.com',
  incognito: () => mode === ABLITERATED,
  onPulled: () => {
    if (mode !== NORMAL) return;
    loadNormalSession();
    if (lrwWorkspace && lrwWorkspace.pullFromSync()) sendEvent({ type: 'lrwUpdated' });
    if (ownEmail) {
      try {
        ownEmail.acceptSyncedRecord(syncService.ownEmailRecord()).catch(() => {});
      } catch (e) { /* ignore */ }
    }
    if (handoffService) { try { handoffService.onSyncPulled(); } catch (e) { /* handoff card updates are best effort */ } }
    sendEvent({ type: 'sync', chat: displayItems(), handoffs: syncService.delegationRecords(), sync: syncService.status() });
    sendEvent({ type: 'groupsUpdated' });
  },
  onStatus: () => {
    if (mode !== NORMAL) return;
    sendEvent({ type: 'syncStatus', sync: syncService.status() });
  },
});
handoffService = new HandoffService({
  memory,
  store,
  runQueue,
  syncService,
  localMachine: () => {
    const db = store.load();
    const id = String(db.localMachineId || '');
    const m = (Array.isArray(db.machines) ? db.machines : []).find((x) => x && x.id === id);
    return { id, name: (m && m.name) || Machines.LOCAL_DEFAULT_NAME };
  },
  syncKey: keysLib.loadSyncKey() || SyncRules.FALLBACK_KEY,
  pollMs: Number(process.env.ROOK_HANDOFF_POLL_MS) || 3000,
  canRun: () => mode === NORMAL && !busy,
  cancelRunner: (id) => {
    try {
      const row = runQueue.rows().find((r) => r.handoffId === id && r.status === RunQueue.STATUS.RUNNING);
      if (row && abort) abort.abort();
    } catch (e) { /* ignore */ }
  },
  runner: (h, row) => {
    if (mode !== NORMAL) return Promise.resolve({ ok: false, error: 'Abliterated mode.' }).then((r) => {
      handoffService.runnerFailed(h.id, r.error);
      return r;
    });
    return Promise.resolve(runTurn(h.prompt, [], false, {
      botId: h.botId, botName: h.botName, source: 'handoff', handoffId: h.id,
      queueRowId: row ? row.id : 0, machineChoice: 'this',
    })).then((res) => {
      if (res && res.ok === false && handoffService) {
        const cur = handoffService.get(h.id);
        if (cur && cur.state !== Handoffs.STATES.CANCELLED && !Handoffs.isTerminal(cur)) {
          handoffService.runnerFailed(h.id, res.error || 'This job could not start on this machine.');
        }
      }
      return res;
    });
  },
  onUpdate: () => {
    if (mode !== NORMAL) return;
    sendEvent({ type: 'runsUpdated', runs: runQueue.recent(50), machines: machineListUi() });
    sendEvent({ type: 'handoffsUpdated', handoffs: handoffService ? handoffService.list() : [] });
  },
  incognito: () => mode === ABLITERATED,
});
const toolVideoStart = (job) => videoStartFor(Number(job && job.botId) || 1, 'Rook')(job);
const videoService = new Video.VideoService({
  settingsStore: videoSettingsStore,
  runQueue,
  files,
  memory,
  libraryAdd: (item) => syncService.recordLibraryItem(item),
  clock: () => Date.now(),
  mode: () => mode,
  onEvent: (ev) => { sendEvent(ev); },
});
function videoStartFor(botId = 1, botName = 'Rook') {
  return async (job) => {
    const out = await videoService.start({ ...(job || {}), botId: Number(botId) || 1, botName: botName || 'Rook' });
    if (out && out.card) sendEvent({ type: 'videoCard', card: out.card });
    else sendEvent({ type: 'videoCard', card: videoService.blockedCard(job || {}, out || {}) });
    return out;
  };
}
let videoPollTimer = null;
function startVideoPolling() {
  if (videoPollTimer) return;
  videoPollTimer = setInterval(() => { videoService.pollAll().catch(() => {}); }, 3000);
  if (videoPollTimer.unref) videoPollTimer.unref();
  if (mode === NORMAL) videoService.pollAll().catch(() => {});
}


// Local Reach Workshop workspace (piece 27): separate memory file + shared sync record.
lrwWorkspace = new Lrw.LrwWorkspace({
  dir: path.join(appDataDir(), 'lrw'),
  files,
  syncService,
  incognito: () => mode === ABLITERATED,
});

// Piece 33: Rook's own AgentMail address. Abliterated never creates or uses an inbox.
ownEmail = new OwnEmail.OwnEmailService({
  key: keys.agentmail,
  filePath: path.join(appDataDir(), 'email.json'),
  incognito: () => mode === ABLITERATED,
  syncService,
});

// Piece 63: one trigger system for phone and desktop, fired into the Piece 62 durable queue.
const GITHUB_API_BASE = process.env.ROOK_GITHUB_API_BASE || 'https://api.github.com';
const TRIGGER_WEBHOOK_PORT = Number(process.env.ROOK_WEBHOOK_PORT || Triggers.DEFAULT_PORT);
function triggerBotInfo(trigger) {
  const id = Number(trigger && trigger.botId) || 1;
  const bots = (typeof activeBots === 'function' ? activeBots() : []) || [];
  const b = bots.find((x) => Number(x.id) === id) || bots.find((x) => Number(x.id) === 1);
  return { id, name: (b && b.name) || (trigger && trigger.botName) || 'Rook' };
}
function pendingTriggerRuns() {
  return runQueue.rows().filter((r) => (String(r.source || '').startsWith('trigger:') || String(r.source || '').startsWith('alarm:')) && r.status === RunQueue.STATUS.QUEUED)
    .sort((a, b) => a.startedAt - b.startedAt || a.id - b.id);
}
let triggerDraining = false;
function enqueueTriggerRun(trigger, job) {
  if (mode !== NORMAL) return { ok: false, error: Triggers.ABL_REFUSAL };
  if (updating) return { ok: false, error: 'Rook is updating. Try again in a moment.' };
  const bot = triggerBotInfo(trigger);
  if (botPaused(bot.id)) return { ok: false, error: 'that run did not start because this bot is paused.' };
  const row = runQueue.add({ botId: bot.id, botName: bot.name, prompt: job.prompt, source: 'trigger:' + trigger.id });
  if (mode === NORMAL) sendEvent({ type: 'triggerFired', text: job.line, triggerId: trigger.id, triggerName: trigger.name });
  setTimeout(() => { try { drainTriggerRuns(); } catch (e) { /* queue drain never crashes */ } }, 0);
  return { ok: true, queued: true, rowId: row.id };
}
function drainTriggerRuns() {
  if (triggerDraining || busy || updating || mode !== NORMAL) return;
  const pending = pendingTriggerRuns()[0];
  if (!pending) return;
  triggerDraining = true;
  const bot = triggerBotInfo({ botId: pending.botId, botName: pending.botName });
  Promise.resolve(runTurn(pending.prompt, [], false, {
    triggerRun: true, queueRowId: pending.id, botId: bot.id, botName: bot.name, source: pending.source,
  })).catch((e) => ({ ok: false, error: (e && e.message) || 'that run failed.' })).then((res) => {
    const after = runQueue.row(pending.id);
    if (after && (after.status === RunQueue.STATUS.QUEUED || after.status === RunQueue.STATUS.RUNNING)) {
      runQueue.finish(pending.id, RunQueue.STATUS.FAILED, (res && res.error) || 'that run could not start.');
    }
    if (String(pending.source || '').startsWith('trigger:')) {
      triggerService.completeRun(pending.source.slice('trigger:'.length), {
        ok: !(res && res.ok === false), text: res && (res.text || res.error), error: res && res.error,
      });
    } else if (String(pending.source || '').startsWith('alarm:')) {
      const alarmId = Number(String(pending.source).slice('alarm:'.length));
      const ok = res && res.ok !== false;
      const done = alarmService.completeWake(alarmId, { ok, text: res && (res.text || res.error), error: res && res.error });
      if (mode === NORMAL) {
        const a = alarmService.alarm(alarmId);
        sendEvent({ type: 'alarmWakeDone', alarmId, ok, line: done.line, botName: a ? a.botName : 'Rook' });
      }
    }
    triggerDraining = false;
    setTimeout(() => { try { drainTriggerRuns(); } catch (e) { /* ignore */ } }, 0);
  });
}
const triggerService = new Triggers.TriggerService({
  filePath: path.join(appDataDir(), 'triggers.json'),
  platform: 'desktop',
  isAbliterated: () => mode === ABLITERATED,
  getGithubToken: () => auth.token(),
  getSlackToken: () => (mode === ABLITERATED ? '' : String(connectionsStore.load().slackToken || '')),
  saveSlackToken: (tok) => {
    if (mode === ABLITERATED) return false;
    const clean = String(tok || '').trim();
    const r = clean ? connectionsStore.save({ slackToken: clean }) : connectionsStore.save({ clearSlack: true });
    return !!r.ok;
  },
  githubApiBase: GITHUB_API_BASE,
  webhookPort: TRIGGER_WEBHOOK_PORT,
  runJob: async (trigger, job) => enqueueTriggerRun(trigger, job),
  onChange: (st) => {
    if (mode === NORMAL) sendEvent({ type: 'triggersUpdated', triggers: st });
  },
});

// Piece 64: one alarm system for phone and desktop. Alarms ring in a full-window card with sound.
function alarmShowWindow() {
  try {
    if (!win || win.isDestroyed()) createWindow();
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.setAlwaysOnTop(true, 'screen-saver');
    win.show();
    win.focus();
    if (typeof app.focus === 'function') { try { app.focus({ steal: true }); } catch (e) { /* focus is best effort */ } }
  } catch (e) { /* a window failure never stops the alarm sound path */ }
}
function alarmRelaxWindow() {
  try { if (win && !win.isDestroyed() && alarmService.ringing().length === 0) win.setAlwaysOnTop(false); } catch (e) { /* ignore */ }
}
function alarmBotInfo(alarm) {
  const id = Number(alarm && alarm.botId) || 1;
  const list = (typeof activeBots === 'function' ? activeBots() : []) || [];
  const b = list.find((x) => Number(x.id) === id);
  return { id, name: (b && b.name) || (alarm && alarm.botName) || 'Rook' };
}
function enqueueAlarmWake(alarm, ring) {
  if (mode !== NORMAL) return;
  const bot = alarmBotInfo(alarm);
  if (botPaused(bot.id)) {
    const line = 'i could not wake ' + bot.name + ': that bot is paused.';
    setTimeout(() => { try { alarmService.completeWake(alarm.id, { ok: false, error: line }); } catch (e) { /* ignore */ } }, 0);
    return;
  }
  if (updating) {
    const line = 'i could not wake ' + bot.name + ': Rook is updating.';
    setTimeout(() => { try { alarmService.completeWake(alarm.id, { ok: false, error: line }); } catch (e) { /* ignore */ } }, 0);
    return;
  }
  try {
    runQueue.add({ botId: bot.id, botName: bot.name, prompt: alarm.wakePrompt, source: 'alarm:' + alarm.id });
    setTimeout(() => { try { drainTriggerRuns(); } catch (e) { /* queue drain never crashes */ } }, 0);
  } catch (e) {
    const line = 'i could not wake ' + bot.name + ': ' + ((e && e.message) || 'the run did not start.');
    setTimeout(() => { try { alarmService.completeWake(alarm.id, { ok: false, error: line }); } catch (e2) { /* ignore */ } }, 0);
  }
}
const alarmService = new Alarms.AlarmService({
  filePath: path.join(appDataDir(), 'alarms.json'),
  clock: () => Date.now(),
  isAbliterated: () => mode === ABLITERATED,
  channelId: () => channelState.activeChannelId,
  bots: () => activeBots(),
  onWake: (alarm, ring) => enqueueAlarmWake(alarm, ring),
  onRing: (ring, list) => {
    if (mode !== NORMAL) return;
    alarmShowWindow();
    sendEvent({ type: 'alarmRing', ring, ringing: list });
    sendEvent({ type: 'alarmsUpdated', alarms: alarmService.state() });
  },
  onChange: (st) => {
    if (mode === NORMAL) sendEvent({ type: 'alarmsUpdated', alarms: st });
  },
});

// Laptop control (v0.3.0). OFF by default; Abliterated blocks every step.
// One approval window at a time, with the exact command or full path.
const approvalWindows = new Map();
let approvalInbox = null;

function closeApprovalWindowForRecord(recordId) {
  const key = approvalInbox ? approvalInboxWindowKeys.get(Number(recordId)) : null;
  if (key == null) return;
  approvalInboxWindowKeys.delete(Number(recordId));
  const item = approvalWindows.get(key);
  approvalWindows.delete(key);
  if (item) item.done = true;
  try { if (item && item.win && !item.win.isDestroyed()) item.win.close(); } catch (e) { /* ignore */ }
}

function closeApprovals() {
  for (const item of [...approvalWindows.values()]) {
    try { item.finish(false); } catch (e) { /* ignore */ }
  }
  approvalWindows.clear();
  approvalInboxWindowKeys.clear();
}

function approvalDetails(record) {
  return {
    title: record.target || record.tool || 'Action',
    action: record.tool || '',
    asked: record.what || '',
    detail: record.detail || '',
    extra: record.extra || '',
    recordId: record.id,
    botName: record.botName || 'Rook',
    chat: record.chat || 'Chat',
    riskLabel: ApprovalInbox.ApprovalInboxRules.riskLabel(record.risk),
    alwaysAllowLine: record.alwaysAllowLine || '',
    alwaysAllowKey: record.alwaysAllowKey || '',
    waitingCount: approvalInbox ? approvalInbox.state().waitingCount : 0,
  };
}

const approvalInboxWindowKeys = new Map();

function openApprovalWindow(record) {
  const details = approvalDetails(record);
  const w = new BrowserWindow({
    parent: win && !win.isDestroyed() ? win : undefined,
    modal: !!(win && !win.isDestroyed()),
    width: 640,
    height: 540,
    minWidth: 480,
    minHeight: 400,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    backgroundColor: '#05070C',
    title: 'Rook approval',
    webPreferences: {
      preload: path.join(__dirname, 'approval-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  w.setMenuBarVisibility(false);
  const key = w.webContents.id;
  const item = { win: w, details, recordId: record.id, done: false };
  item.finish = (answer) => {
    if (item.done) return;
    item.done = true;
    approvalWindows.delete(key);
    if (approvalInboxWindowKeys.get(Number(record.id)) === key) approvalInboxWindowKeys.delete(Number(record.id));
    try { if (!w.isDestroyed()) w.close(); } catch (e) { /* ignore */ }
    if (answer === 'always') approvalInbox.approveAlways(record.id);
    else if (answer === true) approvalInbox.approve(record.id);
    else approvalInbox.deny(record.id);
  };
  approvalWindows.set(key, item);
  approvalInboxWindowKeys.set(Number(record.id), key);
  w.on('closed', () => {
    if (!item.done) {
      item.done = true;
      approvalWindows.delete(key);
      if (approvalInboxWindowKeys.get(Number(record.id)) === key) approvalInboxWindowKeys.delete(Number(record.id));
      if (approvalInbox) approvalInbox.deny(record.id);
    }
  });
  w.loadFile(path.join(__dirname, '..', 'renderer', 'approval.html'));
  w.once('ready-to-show', () => { try { w.show(); w.focus(); } catch (e) { /* ignore */ } });
}

function saveAlwaysAllowRule(record) {
  if (mode === ABLITERATED) return { ok: false, error: 'Always allowed is off in Abliterated mode.' };
  if (!record || !record.alwaysTool || !record.alwaysScope) return { ok: false, error: 'This action always asks. Only harmless kinds can be remembered.' };
  const rule = { tool: record.alwaysTool, scope: record.alwaysScope, key: AlwaysAllowRules.key(record.alwaysTool, record.alwaysScope) };
  const db = store.load();
  const bot = (db.bots || []).find((b) => Number(b.id) === Number(record.botId));
  if (!bot) return { ok: false, error: 'That bot no longer exists.' };
  bot.alwaysAllow = AlwaysAllowRules.addRule(bot.alwaysAllow, rule);
  store.save();
  syncService.requestSync();
  const parsed = AlwaysAllowRules.parse(bot.alwaysAllow).find((r) => r.key === rule.key);
  if (!parsed) return { ok: false, error: 'Could not save that rule.' };
  const line = AlwaysAllowRules.chatLine(bot.name || record.botName || 'Rook', parsed);
  sendEvent({ type: 'chatNotice', botId: bot.id, text: line });
  return { ok: true, text: line, line };
}

approvalInbox = new ApprovalInbox.ApprovalInboxService({
  store: new ApprovalInbox.ApprovalInboxStore({ memoryFile: store }),
  incognito: () => mode === ABLITERATED,
  onAsk: (record) => openApprovalWindow(record),
  onSettle: (record) => closeApprovalWindowForRecord(record.id),
  onChange: () => sendEvent({ type: 'approvalsUpdated' }),
  onAlwaysAllow: (record) => saveAlwaysAllowRule(record),
});

// Piece 76: proactive follow-ups from real events only. Abliterated reads and writes none.
const followUpsService = new FollowUps.FollowUpService({
  store: new FollowUps.FollowUpStore({ memoryFile: store }),
  incognito: () => mode === ABLITERATED,
  channelId: () => channelState.activeChannelId,
  alarms: () => { try { return alarmService.state().alarms || []; } catch (e) { return []; } },
  onDo: (row) => {
    const action = String((row && row.action) || '');
    if (action.startsWith('approval:')) {
      const id = Number(action.split(':')[1]) || 0;
      const r = approvalInbox && approvalInbox.approve(id);
      if (r && r.ok) { syncService.requestSync(); return r.text || 'Approved. The action will run now.'; }
    }
    return (row && row.nextStep) || 'Done.';
  },
  onChange: () => { if (mode === NORMAL) sendEvent({ type: 'followUpsUpdated' }); },
});

async function askApproval(order, details, ctx) {
  if (mode === ABLITERATED) return false;
  const c = ctx || { botId: 1, botName: 'Rook', chat: 'Chat' };
  // Piece 78: a remembered narrow rule skips the card for this bot only. Never in Abliterated.
  try {
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === Number(c.botId));
    if (AlwaysAllowRules.allowsForBot(bot, details || {})) return true;
  } catch (e) { /* fall through to asking */ }
  // Piece 68: payment approvals always need a fresh tap. Never remembered, never auto-reviewed.
  const act = String((details && (details.action || details.tool)) || '').trim().toLowerCase();
  if (act.startsWith('payment_')) return approvalInbox.ask(details || {}, c);
  // Auto Review decides simple actions before the card. Deny always wins; restricted actions can only deny.
  const auto = await autoReviewDecision(details, order, c);
  if (auto) return !!auto.allowed;
  return approvalInbox.ask(details || {}, c);
}

const controlService = new Control.ControlService({
  syncService,
  controlDir: path.join(appDataDir(), 'control'),
  incognito: () => mode === ABLITERATED,
  askApproval,
  approveActor: (() => { try { return os.userInfo().username || 'Corbin'; } catch (e) { return 'Corbin'; } })(),
  laptopName: os.hostname() || 'Windows laptop',
  version: VERSION,
  openUrl: async (url) => { await shell.openExternal(url); },
  closeApprovals: () => closeApprovals(),
  onChange: () => {
    if (mode !== NORMAL) return;
    sendEvent({ type: 'control', control: controlService.uiState() });
  },
});

function sendEvent(ev) {
  if (win && !win.isDestroyed()) win.webContents.send('rook:event', ev);
}


// Piece 66: the browser card controller. The renderer owns the <webview>; main drives the guest page.
const webBrowser = {
  guestId: 0,
  cardShown: false,
  state: { visible: false, url: '', title: '', status: '', action: '', signIn: '', interactive: false, busy: false, cancelBookingId: 0 },
  guestWaiters: [],
  signInResolve: null,
  signInPromise: null,

  publicState() {
    const s = this.state;
    return { visible: this.cardShown, url: s.url || '', title: s.title || '', status: s.status || '', action: s.action || '', signIn: s.signIn || '', interactive: !!s.interactive, busy: !!s.busy };
  },

  emit() {
    sendEvent({ type: 'browserState', state: this.publicState() });
  },

  attachGuest(id) {
    const n = Number(id) || 0;
    if (!n) return;
    if (this.guestId === n) return;
    this.guestId = n;
    this.state.visible = true;
    const wc = this.contents();
    if (wc) {
      try {
        wc.on('did-navigate', (e, url) => { this.state.url = url || this.state.url; this.emit(); });
        wc.on('did-navigate-in-page', (e, url) => { this.state.url = url || this.state.url; this.emit(); });
        wc.on('page-title-updated', (e, title) => { this.state.title = title || ''; this.emit(); });
      } catch (e) { /* guest events are best effort */ }
    }
    const waiters = this.guestWaiters.splice(0);
    for (const w of waiters) w(n);
    this.emit();
  },

  contents() {
    if (!this.guestId) return null;
    try {
      if (typeof webContents !== 'undefined') {
        const wc = webContents.fromId(this.guestId);
        if (wc && !wc.isDestroyed()) return wc;
      }
    } catch (e) { /* fall through */ }
    try {
      const all = require('electron').webContents.getAllWebContents();
      const wc = all.find((x) => !x.isDestroyed() && x.id === this.guestId);
      return wc || null;
    } catch (e) { return null; }
  },

  async guest() {
    if (this.contents()) return this.contents();
    if (!this.cardShown) {
      this.cardShown = true;
      this.state.visible = true;
      this.state.status = 'opening the browser card';
      sendEvent({ type: 'browserShow', state: this.publicState() });
    }
    const wait = new Promise((resolve) => {
      const timer = setTimeout(() => { const i = this.guestWaiters.indexOf(done); if (i >= 0) this.guestWaiters.splice(i, 1); resolve(false); }, 12000);
      const done = (id) => { clearTimeout(timer); resolve(!!id); };
      this.guestWaiters.push(done);
      if (this.contents()) done(this.guestId || true);
    });
    await wait;
    return this.contents();
  },

  async exec(js) {
    const wc = this.contents();
    if (!wc) return { error: 'the browser card is not open' };
    try {
      const raw = await wc.executeJavaScript(js, true);
      if (typeof raw === 'string') { try { return JSON.parse(raw); } catch (e) { return { error: 'bad page reply' }; } }
      return raw || {};
    } catch (e) {
      return { error: String((e && e.message) || e || 'page script failed') };
    }
  },

  async loadAndWait(wc, url) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok, err) => {
        if (done) return;
        done = true;
        try { wc.removeListener('did-finish-load', onLoad); wc.removeListener('did-fail-load', onFail); } catch (e) { /* ignore */ }
        clearTimeout(timer);
        resolve({ ok, error: err || '' });
      };
      const onLoad = () => finish(true);
      const onFail = (e, code, desc, validatedURL, isMainFrame) => {
        if (code === -3) return;
        if (isMainFrame === false) return;
        finish(false, desc || 'the page refused to load');
      };
      const timer = setTimeout(() => finish(false, 'the page took too long'), 20000);
      wc.once('did-finish-load', onLoad);
      wc.once('did-fail-load', onFail);
      try {
        Promise.resolve(wc.loadURL(url)).catch((err) => {
          const msg = String((err && err.message) || err || '');
          if (/ERR_ABORTED/i.test(msg)) return;
          finish(false, msg || 'could not load the page');
        });
      } catch (e) { finish(false, String((e && e.message) || 'could not load the page')); }
    });
  },

  async rawPage() {
    const r = await this.exec(BrowserScripts.readPage());
    if (r && r.error) return { url: '', title: '', text: '', fields: [], buttons: [], links: [], hasPassword: false, hasCaptcha: false, error: r.error };
    return {
      url: String(r.url || ''), title: String(r.title || ''), text: String(r.text || ''),
      fields: Array.isArray(r.fields) ? r.fields : [], buttons: Array.isArray(r.buttons) ? r.buttons : [],
      links: Array.isArray(r.links) ? r.links : [], hasPassword: !!r.hasPassword, hasCaptcha: !!r.hasCaptcha,
    };
  },

  async snapshot() {
    return await this.rawPage();
  },

  setStatus(status, action) {
    this.state.status = String(status || '');
    if (action != null) this.state.action = String(action || '');
    this.state.busy = /^opening/i.test(this.state.status);
    this.emit();
  },

  async open(url) {
    this.state.signIn = '';
    this.state.cancelBookingId = 0;
    this.setStatus('opening the page', 'opening the page');
    const wc = await this.guest();
    if (!wc) return { ok: false, text: 'Error: the browser card could not open. I cannot use a web page right now.' };
    const loaded = await this.loadAndWait(wc, url);
    if (!loaded.ok) {
      const why = String(loaded.error || 'the page refused to load').replace(/\s+/g, ' ').slice(0, 120);
      this.setStatus('page did not open', 'the page did not open');
      return { ok: false, text: `Error: that page would not open: ${why}. I stopped there.` };
    }
    const page = await this.rawPage();
    this.state.url = page.url || url;
    this.state.title = page.title || '';
    if (page.error) return { ok: false, text: 'Error: could not read the page after it opened.', page };
    if (WebActions.isCaptchaPage(page)) {
      this.setStatus('the page wants a CAPTCHA', 'stopped at a bot check');
      return { ok: false, text: 'Error: ' + WebActions.CAPTCHA_LINE, captcha: true, page };
    }
    if (/access denied|403 forbidden|too many requests|request blocked|checking your browser|just a moment/i.test(page.text || '')) {
      this.setStatus('the page refused', 'the page refused to load');
      return { ok: false, text: 'Error: the page refused to load for this browser (it looks like a bot check or an access block). I will stop here and not try to get around it.', page };
    }
    this.setStatus('page open', 'reading the page');
    return { ok: true, text: WebActions.formatReadPage(page), page };
  },

  async readPage() {
    const page = await this.rawPage();
    if (page.error) return { ok: false, text: 'Error: could not read the page.', page };
    this.state.url = page.url || this.state.url;
    this.state.title = page.title || this.state.title;
    if (WebActions.isCaptchaPage(page)) return { ok: false, text: 'Error: ' + WebActions.CAPTCHA_LINE, captcha: true, page };
    this.setStatus('page open', 'reading the page');
    return { ok: true, text: WebActions.formatReadPage(page), page };
  },

  async inspect(action, target) {
    const wc = this.contents();
    if (!wc) return { found: false };
    const res = await this.exec(BrowserScripts.collectCandidates(action, target));
    if (!res || res.error || !Array.isArray(res)) return { found: false };
    const pick = WebActions.pickLocator(res, target);
    if (!pick.found) return { found: false };
    const page = await this.rawPage();
    if (pick.many) return { found: true, many: true, page, tier: pick.tier, count: (pick.matches || []).length };
    const c = pick.candidate || {};
    const label = String(c.label || c.aria || c.placeholder || c.name || c.id || c.text || target || '').replace(/\s+/g, ' ').trim();
    return {
      found: true, many: false, rid: c.rid, label, tier: pick.tier,
      elementType: c.type || c.tag || '', tag: c.tag || '', inForm: !!c.inForm, href: c.href || '', isPassword: !!c.isPassword, page,
    };
  },

  async act(kind, rid, payload) {
    const res = await this.exec(BrowserScripts.actOnCandidate(kind, rid, payload));
    try { await this.exec(BrowserScripts.clearMarks()); } catch (e) { /* ignore */ }
    return res || { ok: false, text: 'Error: the page did not answer.' };
  },

  async settle() {
    const wc = this.contents();
    if (!wc) return;
    await new Promise((r) => setTimeout(r, 180));
    if (wc.isLoading()) {
      await new Promise((resolve) => {
        let done = false;
        const fin = () => { if (done) return; done = true; try { wc.removeListener('did-finish-load', fin); } catch (e) {} clearTimeout(t); resolve(); };
        const t = setTimeout(fin, 6000);
        wc.once('did-finish-load', fin);
      });
    }
    await new Promise((r) => setTimeout(r, 280));
  },

  async actionWithPage(prefix, label) {
    const page = await this.rawPage();
    this.state.url = page.url || this.state.url;
    this.state.title = page.title || this.state.title;
    this.setStatus('page open', prefix);
    return { ok: true, label, text: prefix + (page.title || page.url ? `\n\nUpdated page:\n${WebActions.formatReadPage(page)}` : ''), page };
  },

  async click(target) {
    const ins = await this.inspect('click', target);
    if (!ins.found) return { ok: false, text: 'Error: that button is not on the page.', missing: true };
    if (ins.many) return { ok: false, text: 'Error: more than one button matches that label.', many: true };
    const r = await this.act('click', ins.rid, {});
    if (!r || !r.ok) return { ok: false, text: (r && r.text) || 'Error: could not click that.' };
    await this.settle();
    return await this.actionWithPage(`Clicked "${ins.label}".`, ins.label);
  },

  async typeInto(field, text) {
    const ins = await this.inspect('type_into', field);
    if (!ins.found) return { ok: false, text: 'Error: that field is not on the page.', missing: true };
    if (ins.many) return { ok: false, text: 'Error: more than one field matches that label.', many: true };
    const r = await this.act('type_into', ins.rid, { text: String(text == null ? '' : text) });
    if (!r || !r.ok) return { ok: false, text: (r && r.text) || 'Error: could not type into that field.' };
    if (!ins.isPassword) {
      const page = await this.rawPage();
      this.setStatus('page open', `typed in the ${ins.label} box`);
      return { ok: true, label: ins.label, text: `Typed into "${ins.label}".\n\nUpdated page:\n${WebActions.formatReadPage(page)}`, page };
    }
    return { ok: true, label: ins.label, text: `Typed into "${ins.label}".` };
  },

  async selectOption(field, option) {
    const ins = await this.inspect('select_option', field);
    if (!ins.found) return { ok: false, text: 'Error: that select box is not on the page.', missing: true };
    if (ins.many) return { ok: false, text: 'Error: more than one select box matches that label.', many: true };
    const r = await this.act('select_option', ins.rid, { option: String(option == null ? '' : option) });
    if (!r || !r.ok) return { ok: false, text: (r && r.text) || 'Error: could not pick that option.' };
    const page = await this.rawPage();
    this.setStatus('page open', `picked ${r.value || option} in the ${ins.label} box`);
    return { ok: true, label: ins.label, value: r.value || option, text: `Picked "${r.value || option}" in "${ins.label}".\n\nUpdated page:\n${WebActions.formatReadPage(page)}`, page };
  },

  async toggleCheckbox(field, checked) {
    const ins = await this.inspect('toggle_checkbox', field);
    if (!ins.found) return { ok: false, text: 'Error: that checkbox is not on the page.', missing: true };
    if (ins.many) return { ok: false, text: 'Error: more than one checkbox matches that label.', many: true };
    const r = await this.act('toggle_checkbox', ins.rid, { checked: !!checked });
    if (!r || !r.ok) return { ok: false, text: (r && r.text) || 'Error: could not tick that checkbox.' };
    const page = await this.rawPage();
    this.setStatus('page open', `${r.checked ? 'ticked' : 'unticked'} the ${ins.label} box`);
    return { ok: true, label: ins.label, checked: !!r.checked, text: `${r.checked ? 'Ticked' : 'Unticked'} "${ins.label}".\n\nUpdated page:\n${WebActions.formatReadPage(page)}`, page };
  },

  async scroll(direction) {
    const res = await this.exec(BrowserScripts.scrollPage(direction));
    if (!res || !res.ok) return { ok: false, text: (res && res.text) || 'Error: could not scroll the page.' };
    await new Promise((r) => setTimeout(r, 220));
    const page = await this.rawPage();
    this.setStatus('page open', `scrolled ${String(direction || 'down')}`);
    return { ok: true, text: `Scrolled ${String(direction || 'down')}.\n\nUpdated page:\n${WebActions.formatReadPage(page)}`, page };
  },

  async waitFor(ms, text) {
    const capMs = Math.max(250, Math.min(ms != null ? Number(ms) : (text ? 6000 : 800), 15000));
    const start = Date.now();
    if (text) {
      const want = String(text).toLowerCase();
      while (Date.now() - start < capMs) {
        const page = await this.rawPage();
        if (String(page.text || '').toLowerCase().includes(want)) {
          this.setStatus('page open', `saw "${WebActions.clean(text, 50)}" on the page`);
          return { ok: true, text: `"${WebActions.clean(text, 80)}" is on the page now.\n\nUpdated page:\n${WebActions.formatReadPage(page)}`, page };
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      return { ok: false, text: `Error: waited for "${WebActions.clean(text, 80)}" but it did not appear on the page.` };
    }
    await new Promise((r) => setTimeout(r, capMs));
    const page = await this.rawPage();
    this.setStatus('page open', `waited ${capMs} ms`);
    return { ok: true, text: `Waited ${capMs} ms.\n\nUpdated page:\n${WebActions.formatReadPage(page)}`, page };
  },

  async goBack() {
    const wc = this.contents();
    if (!wc) return { ok: false, text: 'Error: there is no page to go back to.' };
    let can = false;
    try { can = wc.navigationHistory && wc.navigationHistory.canGoBack ? wc.navigationHistory.canGoBack() : wc.canGoBack(); } catch (e) { can = false; }
    if (!can) return { ok: false, text: 'Error: there is no earlier page to go back to.' };
    const loaded = new Promise((resolve) => {
      let done = false;
      const fin = () => { if (done) return; done = true; clearTimeout(t); resolve(true); };
      const t = setTimeout(fin, 8000);
      wc.once('did-finish-load', fin);
    });
    try { if (wc.navigationHistory && wc.navigationHistory.goBack) wc.navigationHistory.goBack(); else wc.goBack(); } catch (e) { return { ok: false, text: 'Error: could not go back.' }; }
    await loaded;
    await this.settle();
    return await this.actionWithPage('Went back a page.', '');
  },

  async screenshot() {
    const wc = this.contents();
    if (!wc) return { ok: false, text: 'Error: there is no page to take a screenshot of.' };
    try {
      const img = await wc.capturePage();
      const png = img.toPNG();
      if (!png || !png.length) return { ok: false, text: 'Error: the screenshot came back empty.' };
      const page = await this.rawPage();
      return { ok: true, base64: png.toString('base64'), mime: 'image/png', page };
    } catch (e) { return { ok: false, text: 'Error: could not take a screenshot of the page.' }; }
  },

  async fillLoginAndSignIn(username, secret) {
    const wc = this.contents();
    if (!wc) return { ok: false, error: 'the browser card is not open' };
    const r = await this.exec(Vault.VaultRules.fillAndSignInScript(username, secret, true));
    if (!r || !(r.result === 'signed-in' || r.result === 'filled')) return { ok: false, error: (r && r.error) || 'no login form on the page' };
    this.state.action = 'signed in with the saved login';
    this.state.status = 'signed in';
    this.emit();
    return { ok: true };
  },

  async fillBookingDetails(details) {
    const wc = this.contents();
    if (!wc) return { ok: false, filled: [], error: 'the browser card is not open' };
    const r = await this.exec(Bookings.fillBookingScript(details));
    if (!r || !r.ok || !Array.isArray(r.filled)) return { ok: false, filled: [], error: 'could not fill the booking form' };
    this.state.action = 'filled booking details';
    this.state.status = 'filled booking details';
    this.emit();
    return { ok: true, filled: r.filled };
  },

  async fillPaymentDetails(card) {
    const wc = this.contents();
    if (!wc) return { ok: false, error: 'the browser card is not open' };
    const r = await this.exec(Bookings.fillPaymentScript(card));
    if (!r || !r.ok || !Array.isArray(r.filled) || r.filled.length === 0) return { ok: false, error: 'could not fill the payment form' };
    // Only labels come back. Card values stay in the page.
    this.state.action = Bookings.BookingRules.PAYMENT_FILLED_LINE;
    this.state.status = Bookings.BookingRules.PAYMENT_FILLED_LINE;
    this.emit();
    return { ok: true, filled: r.filled };
  },

  waitForHandoff(line, cancelBookingId = 0) {
    const note = String(line || Bookings.BookingRules.PAYMENT_HANDOFF);
    this.state.signIn = note;
    this.state.interactive = true;
    this.state.busy = false;
    this.state.status = 'waiting for you';
    this.state.action = note;
    this.state.cancelBookingId = Number(cancelBookingId) || 0;
    this.emit();
    if (this.signInPromise) return this.signInPromise;
    this.signInPromise = new Promise((resolve) => { this.signInResolve = resolve; });
    return this.signInPromise;
  },

  async waitForSignIn() {
    this.state.signIn = WebActions.SIGN_IN_PROMPT;
    this.state.interactive = true;
    this.state.busy = false;
    this.state.status = 'waiting for you to sign in';
    this.state.action = 'waiting for you to sign in';
    this.emit();
    if (this.signInPromise) return this.signInPromise;
    this.signInPromise = new Promise((resolve) => { this.signInResolve = resolve; });
    return this.signInPromise;
  },

  signInDone() {
    const resolve = this.signInResolve;
    const cancelId = Number(this.state.cancelBookingId) || 0;
    const priorNote = String(this.state.signIn || '');
    const handoffNote = cancelId > 0 || /no payment card saved|cancel this booking/i.test(priorNote);
    this.state.cancelBookingId = 0;
    this.signInResolve = null;
    this.signInPromise = null;
    this.state.signIn = '';
    this.state.interactive = false;
    this.state.busy = true;
    this.state.status = 'back to work';
    this.state.action = 'going on from here';
    if (cancelId) {
      try { memory.updateBookingStatus(cancelId, 'cancelled'); sendEvent({ type: 'bookingsUpdated' }); } catch (e) { /* best effort */ }
    }
    this.emit();
    if (resolve) resolve(true);
    if (mode === NORMAL && this.state.url && !handoffNote) {
      sendEvent({ type: 'vaultOffer', url: this.state.url, site: Vault.siteFromUrl(this.state.url) });
    }
  },

  setInteractive(on) {
    this.state.interactive = !!on;
    if (!on) this.state.signIn = '';
    this.emit();
  },

  setBrowserNote(kind, text) {
    if (kind === 'signIn') {
      this.state.signIn = String(text || '');
      const wc = this.contents();
      if (!text && wc) { try { wc.focus(); } catch (e) { /* ignore */ } }
      this.emit();
    }
  },

  hide() {
    if (this.signInResolve) { try { this.signInResolve(true); } catch (e) {} }
    this.signInResolve = null;
    this.signInPromise = null;
    this.guestId = 0;
    this.cardShown = false;
    this.state = { visible: false, url: '', title: '', status: '', action: '', signIn: '', interactive: false, busy: false, cancelBookingId: 0 };
    sendEvent({ type: 'browserHide' });
  },
};

function publicUpdate() {
  const latestVersion = update.latestVersion || updatePersist.latestVersion || '';
  const lastCheckedAt = update.lastCheckedAt || updatePersist.lastCheckAt || 0;
  const failedError = update.phase === 'failed' ? (update.error || updatePersist.failedError || '') : (updatePersist.failedVersion ? updatePersist.failedError : '');
  // Self check: never show an update card when this build is already equal or higher.
  const selfCheckBlocked = !!(update.available && (
    Updates.shouldRefuseUpdate(VERSION, update.version) ||
    (latestVersion && Updates.shouldRefuseUpdate(VERSION, latestVersion) && update.phase !== 'check-error')
  ));
  return {
    available: !!update.available,
    version: update.version || '',
    size: update.size || 0,
    phase: update.phase || 'idle',
    received: update.received || 0,
    total: update.total || update.size || 0,
    error: update.error || '',
    scheduled: !!pendingUpdate,
    sha256: update.sha256 || '',
    skippedVersion,
    currentVersion: VERSION,
    latestVersion,
    lastCheckedAt,
    suppressed: !!update.suppressed,
    selfCheckBlocked,
    failure: failedError,
    about: Updates.aboutLine({ currentVersion: VERSION, latestVersion, lastCheckedAt, failedError: updatePersist.failedVersion ? updatePersist.failedError : '' }),
  };
}

function emitUpdate() {
  sendEvent({ type: 'update', update: publicUpdate() });
}

function emitUpdateQuietWhileBusy() {
  // Never put an update card in front of a running turn: show it when the turn ends.
  if (busy && update.available) { pendingUpdateEmit = true; return; }
  emitUpdate();
}

async function checkForUpdate(opts = {}) {
  if (updating || (update.phase === 'downloading' && backgroundPromise)) return { ok: true, update: publicUpdate() };
  if (mode === ABLITERATED) return { ok: true, update: publicUpdate() };
  const checkedAt = Date.now();
  updatePersist.lastCheckAt = checkedAt;
  lastUpdateCheckAt = checkedAt;
  writeUpdatePersist();
  const r = await Updates.checkForUpdate(VERSION);
  if (r.error) {
    // A failed check must clear any old available state; it must not look like an update forever.
    updatePersist.lastCheckError = r.error;
    writeUpdatePersist();
    update = { ...freshUpdateState(), phase: 'check-error', error: r.error };
    backgroundPromise = null;
    if (!busy) emitUpdate();
    return { ok: false, error: r.error, update: publicUpdate() };
  }
  if (!r.available) {
    updatePersist.latestVersion = VERSION;
    updatePersist.lastCheckError = '';
    if (updatePersist.failedVersion && Updates.compareVersions(VERSION, updatePersist.failedVersion) >= 0) {
      updatePersist.failedVersion = '';
      updatePersist.failedError = '';
      updatePersist.failedNoticeShown = false;
      updatePersist.failedRelease = null;
    }
    writeUpdatePersist();
    update = freshUpdateState();
    backgroundPromise = null;
    emitUpdateQuietWhileBusy();
    return { ok: true, upToDate: true, update: publicUpdate() };
  }
  updatePersist.latestVersion = r.version;
  updatePersist.lastCheckError = '';
  writeUpdatePersist();
  if (skippedVersion && Updates.compareVersions(r.version, skippedVersion) <= 0) {
    update = { ...freshUpdateState(), available: false, version: r.version, size: r.size, name: r.name, downloadUrl: r.downloadUrl, sha256: r.sha256 || '', phase: 'skipped' };
    emitUpdateQuietWhileBusy();
    return { ok: true, skipped: true, update: publicUpdate() };
  }
  // A failed install of this exact version shows its failure card once, not a fresh Update prompt.
  if (updatePersist.failedVersion && Updates.compareVersions(r.version, updatePersist.failedVersion) === 0) {
    if (opts.manual && updatePersist.failedNoticeShown) {
      updatePersist.failedNoticeShown = false;
      writeUpdatePersist();
    }
    const plan = Updates.failureCardPlan({ state: updatePersist, currentVersion: VERSION });
    updatePersist = plan.state;
    writeUpdatePersist();
    update = {
      ...freshUpdateState(), available: true, version: r.version, size: r.size, name: r.name,
      downloadUrl: r.downloadUrl, sha256: r.sha256 || '', phase: 'failed',
      error: (plan.failure && plan.failure.error) || updatePersist.failedError || 'Update failed.',
      suppressed: !!plan.suppressed,
    };
    emitUpdateQuietWhileBusy();
    return { ok: true, update: publicUpdate() };
  }
  if (updatePersist.failedVersion && Updates.compareVersions(r.version, updatePersist.failedVersion) !== 0) {
    updatePersist.failedVersion = '';
    updatePersist.failedError = '';
    updatePersist.failedNoticeShown = false;
    updatePersist.failedRelease = null;
    writeUpdatePersist();
  }
  update = {
    ...freshUpdateState(),
    available: true,
    version: r.version,
    size: r.size,
    name: r.name,
    downloadUrl: r.downloadUrl,
    sha256: r.sha256 || '',
    phase: 'available',
    total: r.size,
  };
  emitUpdateQuietWhileBusy();
  // Start the download in the background right away. Nothing installs until Update is tapped.
  if (!busy && mode === NORMAL) beginBackgroundDownload();
  return { ok: true, update: publicUpdate() };
}

/** Records one failed install (persisted so it is shown once, not re-prompted every launch). */
function recordUpdateFailure(u, error) {
  const rel = releaseInfo(u);
  const reason = String(error || 'Update failed.');
  updatePersist.failedVersion = rel.version || updatePersist.failedVersion || '';
  updatePersist.failedError = reason;
  updatePersist.failedNoticeShown = true;
  updatePersist.failedRelease = rel;
  updatePersist.pendingInstall = null;
  writeUpdatePersist();
  update = {
    ...freshUpdateState(), available: true, version: rel.version, size: rel.size, name: rel.name,
    downloadUrl: rel.downloadUrl, sha256: rel.sha256, phase: 'failed',
    received: (u && u.received) || 0, total: (u && u.total) || rel.size || 0,
    error: reason, suppressed: false,
    latestVersion: updatePersist.latestVersion || rel.version,
  };
  emitUpdate();
  return { ok: false, error: reason, update: publicUpdate() };
}

function beginBackgroundDownload() {
  if (backgroundPromise || !update.available || !update.downloadUrl || update.phase === 'ready' || update.phase === 'installing') return backgroundPromise;
  backgroundPromise = downloadUpdateFor(update).finally(() => { backgroundPromise = null; });
  return backgroundPromise;
}

async function downloadUpdateFor(u) {
  update = { ...u, phase: 'downloading', received: 0, total: u.size || 0, error: '', verifiedPath: '' };
  emitUpdate();
  const dir = path.join(appDataDir(), 'updates');
  const setupPath = path.join(dir, u.name || `Rook-Setup-${u.version}.exe`);
  const result = await Updates.downloadUpdate({
    url: u.downloadUrl,
    dest: setupPath,
    expectedSha256: u.sha256 || '',
    onProgress: (received, total) => {
      update.received = received;
      if (total) update.total = total;
      emitUpdate();
    },
  });
  if (!result.ok) {
    const reason = result.error || 'Download failed.';
    update = { ...update, phase: 'failed', error: reason };
    recordUpdateFailure(u, reason);
    return { ok: false, error: reason };
  }
  if (!u.sha256) {
    const reason = 'Update failed: no published sha256 to verify the download.';
    recordUpdateFailure(u, reason);
    return { ok: false, error: reason };
  }
  const check = Updates.verifyFile(result.path, u.sha256);
  if (!check.ok) {
    const reason = check.error || 'Update failed: sha256 mismatch.';
    recordUpdateFailure(u, reason);
    return { ok: false, error: reason };
  }
  update = { ...update, phase: 'ready', received: result.bytes, total: result.bytes, error: '', verifiedPath: result.path };
  emitUpdate();
  return { ok: true, path: result.path, bytes: result.bytes };
}

/** Automatic check on ready, focus, activate and second-instance, throttled and quiet. */
function maybeCheckForUpdate(reason) {
  if (mode === ABLITERATED) return;
  const okay = Updates.shouldCheck({
    lastCheckAt: updatePersist.lastCheckAt || lastUpdateCheckAt, leftAt, now: Date.now(), busy, updating: updating || update.phase === 'downloading', mode,
  });
  if (!okay) return;
  checkForUpdate().catch(() => {});
}

/** Startup reconciliation: detect a finished/failed install-over before the window opens. */
function reconcileUpdateOnStart() {
  let result = null;
  try { result = Updates.readInstallResult(installResultFile); } catch (e) { result = null; }
  try { if (fs.existsSync(installResultFile)) fs.rmSync(installResultFile, { force: true }); } catch (e) { /* ignore */ }
  const rec = Updates.reconcileInstall({ state: updatePersist, currentVersion: VERSION, result, now: Date.now() });
  updatePersist = rec.state;
  writeUpdatePersist();
  const plan = Updates.failureCardPlan({ state: updatePersist, currentVersion: VERSION });
  updatePersist = plan.state;
  writeUpdatePersist();
  if (plan.failure && plan.show) {
    const rel = plan.failure.release || releaseInfo({ version: plan.failure.version });
    update = {
      ...freshUpdateState(), available: true, version: plan.failure.version, size: rel.size, name: rel.name,
      downloadUrl: rel.downloadUrl, sha256: rel.sha256, phase: 'failed',
      error: plan.failure.error || 'Update failed.', suppressed: false,
      latestVersion: updatePersist.latestVersion || plan.failure.version,
    };
  } else if (plan.failure && plan.suppressed) {
    update = {
      ...freshUpdateState(), available: true, version: plan.failure.version, phase: 'failed',
      error: plan.failure.error || 'Update failed.', suppressed: true,
      latestVersion: updatePersist.latestVersion || plan.failure.version,
    };
  } else {
    update = freshUpdateState();
  }
  return rec;
}

function schedulePendingUpdate() {
  if (!pendingUpdate || busy || updating) return;
  pendingUpdate = false;
  setTimeout(() => { startUpdate(); }, 250);
}

async function startUpdate() {
  if (updating) return { ok: false, error: 'Rook is already updating.', update: publicUpdate() };
  if (mode === ABLITERATED) return { ok: false, error: 'Updates are off in Abliterated mode.', update: publicUpdate() };
  if (!update.available || !update.downloadUrl) return { ok: false, error: 'No update is ready.', update: publicUpdate() };
  if (busy) {
    pendingUpdate = true;
    update = { ...update, phase: 'waiting', error: '' };
    emitUpdate();
    return { ok: true, scheduled: true, message: 'A job is running. Rook will update when the job finishes.', update: publicUpdate() };
  }
  updating = true;
  pendingUpdate = false;
  if (update.phase === 'failed' || update.phase === 'error') {
    // Try again covers this attempt; if it fails again a fresh failure card is recorded.
    updatePersist.failedVersion = '';
    updatePersist.failedError = '';
    updatePersist.failedNoticeShown = false;
    updatePersist.failedRelease = null;
    writeUpdatePersist();
    update = { ...update, phase: 'available', error: '', suppressed: false };
  }
  let downloaded = update.phase === 'ready' && update.verifiedPath ? { ok: true, path: update.verifiedPath, bytes: update.received } : null;
  if (!downloaded) {
    if (backgroundPromise) await backgroundPromise;
    if (update.phase === 'ready' && update.verifiedPath) downloaded = { ok: true, path: update.verifiedPath, bytes: update.received };
    else downloaded = await downloadUpdateFor(update);
  }
  if (!downloaded.ok) {
    updating = false;
    if (update.phase !== 'failed') recordUpdateFailure(update, downloaded.error || update.error || 'Update failed.');
    return { ok: false, error: downloaded.error || update.error || 'Update failed.', update: publicUpdate() };
  }
  const recheck = Updates.verifyFile(downloaded.path, update.sha256 || '');
  if (!recheck.ok) {
    updating = false;
    const reason = recheck.error || 'Update failed: sha256 mismatch.';
    recordUpdateFailure(update, reason);
    return { ok: false, error: reason, update: publicUpdate() };
  }
  update = { ...update, phase: 'installing', received: downloaded.bytes, total: downloaded.bytes, error: '' };
  emitUpdate();
  let started;
  try {
    fs.mkdirSync(updateDir, { recursive: true });
    try { fs.rmSync(installResultFile, { force: true }); } catch (e) { /* ignore */ }
    updatePersist.pendingInstall = { ...releaseInfo(update), at: Date.now() };
    writeUpdatePersist();
    started = Updates.installPlan({
      setupPath: downloaded.path,
      exePath: process.execPath,
      expectedSha256: update.sha256 || '',
      appDataDir: appDataDir(),
      docsDir: docsDir(),
      version: update.version || '',
      pid: process.pid,
      resultPath: installResultFile,
    });
  } catch (e) {
    started = { ok: false, error: 'Could not start the installer: ' + Updates.describeError(e) };
  }
  if (!started.ok) {
    updating = false;
    recordUpdateFailure(update, started.error || 'Could not start the installer.');
    return { ok: false, error: started.error, update: publicUpdate() };
  }
  setTimeout(() => { try { app.quit(); } catch (e) { /* ignore */ } }, 400);
  return { ok: true, installing: true, update: publicUpdate() };
}

function displayItems() {
  const items = sessions[mode].map((m) => ({ role: m.role, content: m.content, at: m.at || null }));
  if (mode === NORMAL && mainSessionId && typeof memory.draftCards === 'function') {
    for (const card of memory.draftCards(mainSessionId, 1)) {
      items.push({ role: 'draft', content: '', at: card.createdAt || null, card });
    }
    items.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
  }
  return items;
}

function state() {
  const localEp = localModel.endpoint();
  const st = keysLib.statusLines(keys, localEp);
  return {
    mode,
    version: VERSION,
    busy,
    activeSessionId: mainSessionId,
    channels: channelsPayload(),
    chat: displayItems(),
    runs: mode === ABLITERATED ? [] : runQueue.recent(50),
    machines: machineListUi(),
    handoffs: mode === ABLITERATED ? [] : syncService.delegationRecords(),
    keys: st,
    localModel: localModel.info(),
    update: publicUpdate(),
    whatsNew: publicWhatsNew(),
    sync: syncService.status(),
    email: ownEmail ? ownEmail.getInfo() : { ok: true, off: mode === ABLITERATED, address: '', line: mode === ABLITERATED ? OwnEmail.ABL_OFF : '' },
    control: controlService.uiState(),
    paths: { memory: path.join(appDataDir(), 'memory.json'), rookFolder: docsDir(), incognitoFolder: path.join(appDataDir(), 'incognito_files'), syncFolder: path.join(appDataDir(), 'sync'), controlFolder: path.join(appDataDir(), 'control') },
  };
}

function systemFor(text, hasImages, lrw = false, locationBlock = '') {
  let base = mode === ABLITERATED ? Prompt.abliteratedSystem() : (lrw ? Prompt.lrwSystem(lrwWorkspace ? Lrw.summaryText(lrwWorkspace.load()) : '') : Prompt.normalSystem(memory.promptBlock(text)));
  if (hasImages) base += '\n\nA picture is attached to this message. Look only at that picture and answer from what is really visible: name what is there, read text, and describe what it looks like. If it is blurry or unclear, say so plainly. If the model refuses, say it refused. Never invent details that are not in the picture.';
  if (locationBlock) base += '\n\n' + locationBlock;
  return base;
}

function endpointsFor(hasImages, botChoice = '') {
  if (mode === ABLITERATED) {
    const all = keysLib.endpointsForMode(mode, keys, localModel.endpoint());
    return Endpoints.forAttachments(all, hasImages);
  }
  // Normal: GEMINI -> NVIDIA -> KITANI, then enabled custom OpenAI-compatible providers.
  const all = providerStore.withBuiltins(keysLib.normalEndpoints(keys));
  if (hasImages) {
    const vision = Endpoints.forAttachments(all, true);
    if (vision.length) return vision;
    return Endpoints.forAttachments(all, true);
  }
  // Piece 45: this bot's own model first for text turns, with the shared chain as fallback.
  return BotModel.resolve(Endpoints.forAttachments(all, false), botChoice, false);
}

// ---- Piece 65: media helpers ----
function allEndpointsForMode() {
  return mode === ABLITERATED ? keysLib.endpointsForMode(mode, keys, localModel.endpoint()) : providerStore.withBuiltins(keysLib.normalEndpoints(keys));
}

/** Decides vision capability for the chosen bot model and offers a vision model when it has none. */
function visionPlanFor(botChoice = '') {
  const all = allEndpointsForMode();
  if (mode === ABLITERATED) {
    const vision = Endpoints.forAttachments(all, true);
    return { ok: vision.length > 0, chosen: null, offer: null, endpoints: vision, all };
  }
  const want = BotModel.keyOfChoice(botChoice);
  const chosen = want ? all.find((e) => BotModel.key(e) === want) : null;
  const visionAll = Endpoints.forAttachments(all, true);
  if (chosen && !chosen.supportsImages) {
    const offer = visionAll.find((e) => BotModel.key(e) !== BotModel.key(chosen)) || visionAll[0] || null;
    return { ok: false, chosen, offer, endpoints: [], all: all, reason: 'chosen' };
  }
  if (chosen && chosen.supportsImages) {
    return { ok: true, chosen, endpoints: [chosen, ...visionAll.filter((e) => BotModel.key(e) !== BotModel.key(chosen))], all: all };
  }
  if (visionAll.length) return { ok: true, chosen: visionAll[0], endpoints: visionAll, all: all };
  return { ok: false, chosen: null, offer: null, endpoints: [], all: all, reason: 'none' };
}

function attachmentNeedsVision(a) {
  if (!a) return false;
  if (a.kind === 'image') return true;
  if (String(a.mime || '').startsWith('image/') && a.base64) return true;
  if (a.docInfo && a.docInfo.scanned && Array.isArray(a.docInfo.pageImages) && a.docInfo.pageImages.length) return true;
  return false;
}

/** Builds model-facing attachments from prepared picker objects. No model call happens here. */
function modelAttachmentsFor(atts) {
  const out = [];
  for (const a of Array.isArray(atts) ? atts : []) {
    if (!a || a.noModel) continue;
    if (a.kind === 'image' && a.base64) {
      out.push({ name: a.name, mime: a.mime || 'image/jpeg', base64: a.base64, kind: 'image' });
      continue;
    }
    if (a.kind === 'pdf') {
      if (a.text) out.push({ name: a.name, mime: 'text/plain', text: a.text, kind: 'pdf' });
      const info = a.docInfo;
      if (info && info.scanned && Array.isArray(info.pageImages)) {
        info.pageImages.slice(0, 3).forEach((img, i) => {
          if (img && img.base64) out.push({ name: `${a.name} page ${i + 1}`, mime: img.mime || 'image/jpeg', base64: img.base64, kind: 'image' });
        });
      }
      continue;
    }
    if (a.text) out.push({ name: a.name, mime: 'text/plain', text: a.text, kind: a.kind || 'text' });
  }
  return out;
}

function displayAttachmentsFor(atts) {
  return (Array.isArray(atts) ? atts : []).map((a) => ({
    name: String(a.name || 'file'), bytes: Number(a.bytes) || 0, kind: String(a.kind || 'other'),
    size: (a.card && a.card.size) || Media.sizeLabel(a.bytes), label: (a.card && a.card.label) || 'File',
    thumb: mediaThumb(a),
  }));
}

function mediaThumb(a) {
  if (a && a.card && a.card.thumb) return String(a.card.thumb);
  if (a && a.kind === 'image' && a.base64) return `data:${a.mime || 'image/jpeg'};base64,${a.base64}`;
  return '';
}

/** Saves picked/dropped originals into Rook's folder and returns prepared attachment cards. */
async function preparePickedPaths(paths) {
  const attachments = [];
  const errors = [];
  for (const p of (Array.isArray(paths) ? paths : []).slice(0, 6)) {
    let r = null;
    try { r = await Readers.prepareFile(p); } catch (e) { r = { error: 'I could not read that file.' }; }
    if (!r || r.error) { errors.push((r && r.error) || 'I could not read that file.'); continue; }
    let savedName = '';
    try {
      const buf = fs.readFileSync(p);
      const saved = files.saveSharedBytes(r.name, buf);
      if (saved && saved.ok) savedName = path.basename(saved.file);
    } catch (e) { /* card still shows and the model can still read the copy in memory */ }
    attachments.push({
      name: r.name, mime: r.mime, kind: r.kind, bytes: r.bytes,
      base64: r.attachment && r.attachment.base64 ? r.attachment.base64 : '',
      text: r.attachment && r.attachment.text ? r.attachment.text : '',
      noModel: !!(r.attachment && r.attachment.noModel),
      directLine: r.directLine || '', docInfo: r.docInfo || null,
      card: r.card, savedName,
    });
  }
  return { attachments, errors };
}

function registerAttachmentLibrary(atts, botId, bot, opts, promptText) {
  if (mode !== NORMAL || !Array.isArray(atts) || !atts.length) return;
  const chatTitle = opts.chatTitle || (Number(botId) === 1 ? 'Chat' : (bot && bot.name) || 'Chat');
  const turnText = String(promptText || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Read the attached file';
  for (const a of atts) {
    try {
      const kind = (a.kind === 'image' || String(a.mime || '').startsWith('image/')) ? Library.IMAGE : Library.FILE;
      syncService.recordLibraryItem({
        botId: Number(botId) || 1, kind, title: String(a.name || 'file'), ref: String(a.savedName || ''),
        preview: a.kind === 'image' ? '' : (a.card && a.card.label) || a.kind || 'File',
        createdAt: Date.now(), source: 'sent', bytes: Number(a.bytes) || 0, mime: String(a.mime || ''),
        chatTitle, turnText,
      }).catch(() => {});
    } catch (e) { /* library record is best effort; the file card still shows */ }
  }
}

function pdfSummaryLine(a, lookedAtPictures) {
  if (!a || !a.docInfo) return '';
  const d = a.docInfo;
  return Media.docSummary({ name: a.name, kind: 'pdf', pages: d.pages, readPages: d.readCount, unreadablePages: d.unreadablePages, scanned: d.scanned, lookedAtPictures });
}

/** One model call with the same 45 second budget and health/recent recording as the phone. */
async function modelChatHealth(ep, system, messages, opts = {}) {
  const { purpose = 'Chat', ...rest } = opts || {};
  const started = Date.now();
  try {
    const reply = await ModelCenter.callWithBudget(
      (signal) => Models.chat(ep, system, messages, { ...rest, signal }),
      { timeoutMs: 45000, signal: rest.signal || null, label: (ep && ep.displayName) || 'The model' }
    );
    if (mode === NORMAL) modelHealth.recordSuccess(ep, purpose, Date.now() - started);
    return reply;
  } catch (e) {
    if (mode === NORMAL) modelHealth.recordFailure(ep, purpose, Date.now() - started, e && e.message);
    throw e;
  }
}

// ---- Piece 42: Vault helpers ----
function vaultBots() {
  try {
    const db = store.load();
    const list = Array.isArray(db.bots) ? db.bots : [];
    return list.map((b) => ({ id: Number(b.id) || 1, name: String(b.name || 'Rook') }));
  } catch (e) { return [{ id: 1, name: 'Rook' }]; }
}
function vaultUiRules() {
  const out = {};
  for (const key of Object.keys(Vault.VaultRules)) {
    if (typeof Vault.VaultRules[key] === 'string') out[key] = Vault.VaultRules[key];
  }
  return out;
}
function vaultState() {
  if (mode === ABLITERATED) {
    return { ok: true, off: true, available: false, locked: true, pinSet: false, lockedUntil: 0, onePasswordSet: false, bots: vaultBots(), line: Vault.VaultRules.ABL_OFF, body: Vault.VaultRules.ABL_OFF_BODY, logins: [], rules: vaultUiRules() };
  }
  if (!vaultStore.available()) {
    return { ok: true, off: false, available: false, locked: true, pinSet: vaultPin.isSet(), lockedUntil: vaultPin.lockUntil(), onePasswordSet: vaultStore.hasOnePassword(), bots: vaultBots(), line: Vault.VaultRules.UNAVAILABLE_LINE, body: Vault.VaultRules.UNAVAILABLE_BODY, logins: [], rules: vaultUiRules() };
  }
  const pinSet = vaultPin.isSet();
  const locked = !vaultSession.isUnlocked(Date.now());
  return {
    ok: true, off: false, available: true, locked, pinSet, lockedUntil: vaultPin.lockUntil(), onePasswordSet: vaultStore.hasOnePassword(), bots: vaultBots(),
    logins: locked ? [] : vaultStore.logins(),
    line: locked ? Vault.VaultRules.LOCKED_TITLE : '',
    body: locked ? (pinSet ? Vault.VaultRules.LOCKED_PIN_BODY : Vault.VaultRules.PIN_SETUP_BODY) : '',
    rules: vaultUiRules(),
  };
}
function lockVaultNow() {
  vaultSession.lock();
  vaultClipboard.clearNow();
  if (win && !win.isDestroyed()) sendEvent({ type: 'vaultLocked' });
}
function startVaultIdleTimer() {
  if (vaultIdleTimer) return;
  vaultIdleTimer = setInterval(() => {
    if (vaultSession.checkIdle(Date.now())) {
      vaultClipboard.clearNow();
      if (win && !win.isDestroyed()) sendEvent({ type: 'vaultLocked' });
    }
  }, 5000);
  if (vaultIdleTimer.unref) vaultIdleTimer.unref();
}
function stopVaultIdleTimer() {
  if (vaultIdleTimer) { clearInterval(vaultIdleTimer); vaultIdleTimer = null; }
}

// ---- Piece 42: Models helpers ----
function modelsState() {
  if (mode === ABLITERATED) {
    return { ok: true, off: true, line: 'Models: off', body: 'Abliterated mode: built-in and custom provider settings are off here. Nothing is read or written.' };
  }
  const available = safeStorageCipher.available();
  const items = [];
  for (const ep of keysLib.normalEndpoints(keys)) {
    items.push({
      kind: 'builtin', id: ep.provider, provider: ep.provider, displayName: ep.displayName, model: ep.model,
      baseUrl: ep.baseUrl, keyMasked: 'built into this build', enabled: true, ...modelHealth.summary(ep),
    });
  }
  const rows = available ? providerStore.providers() : [];
  for (const row of rows) {
    const pseudo = { provider: 'custom:' + row.id, displayName: row.name, baseUrl: row.baseUrl, model: row.model, key: '' };
    items.push({
      kind: 'custom', id: row.id, provider: 'custom:' + row.id, displayName: row.name, model: row.model,
      baseUrl: row.baseUrl, keyMasked: row.keyMasked, enabled: !!row.enabled, keyMissing: !!row.keyMissing,
      ...modelHealth.summary(pseudo),
    });
  }
  const db = store.load();
  const bots = (Array.isArray(db.bots) ? db.bots : []).map((b) => ({
    id: b.id, name: String(b.name || 'Bot'), archived: !!b.archived, model: String(b.model || ''),
  }));
  const activeItems = items.filter((i) => i.enabled && !i.keyMissing);
  for (const item of items) item.usedBy = BotModel.botsUsing(bots, item);
  const usageLines = BotModel.usageLines(bots, activeItems, false);
  return { ok: true, off: false, available, items, recent: modelHealth.recent(20), bots, usageLines, line: available ? '' : ModelCenter.ProviderRules.UNAVAILABLE_LINE };
}

async function testAllModels() {
  if (mode === ABLITERATED) return modelsState();
  if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.', models: modelsState() };
  busy = true;
  try {
    const eps = providerStore.withBuiltins(keysLib.normalEndpoints(keys));
    const results = [];
    for (const ep of eps) {
      results.push(await ModelCenter.testOne(ep, { chatImpl: Models.chat, healthStore: modelHealth, timeoutMs: 45000 }));
    }
    return { ok: true, results, models: modelsState() };
  } finally {
    busy = false;
    schedulePendingUpdate();
  }
}

// ---- Piece 42: Auto Review helpers ----
function rulesState() {
  if (mode === ABLITERATED) {
    return { ok: true, off: true, line: AutoReview.AutoReviewRules.OFF_LINE, body: AutoReview.AutoReviewRules.OFF_BODY };
  }
  const R = AutoReview.AutoReviewRules;
  const hints = {};
  for (const [key] of R.ACTION_TYPES) hints[key] = R.matchHint(key);
  const gs = groupsState();
  return {
    ok: true, off: false, rules: ruleStore.rules(), log: ruleStore.runLog(),
    actionTypes: R.ACTION_TYPES.map(([key, label]) => ({ key, label })),
    restricted: [...R.DENY_ONLY], hints, noRulesLine: R.NO_RULES_LINE, maxLog: R.MAX_LOG, maxName: R.MAX_NAME, maxMatch: R.MAX_MATCH,
    checkin: gs.checkin, checkinThreads: gs.eligibleThreads, leadName: gs.leadName,
  };
}
/** Piece 49: one reviewer model call for a low-risk action. Null on any doubt, so the action waits. */
async function reviewerReply(req, bot) {
  try {
    if (!bot || !AutoReview.AutoReviewRules.isReviewer(bot)) return null;
    const rawEps = endpointsFor(false, bot.model || '');
    const policy = allowPolicyFor(bot, rawEps);
    const ep = policy.stopped ? null : (policy.endpoints && policy.endpoints[0]);
    if (!ep) return null;
    const ac = new AbortController();
    const timer = setTimeout(() => { try { ac.abort(); } catch (e) { /* ignore */ } }, AutoReview.AutoReviewRules.REVIEW_TIMEOUT_MS);
    try {
      return await modelChatHealth(ep, AutoReview.AutoReviewRules.reviewerSystem(), [{ role: 'user', content: AutoReview.AutoReviewRules.reviewerPrompt(req) }], { purpose: 'Auto Review', signal: ac.signal });
    } finally { clearTimeout(timer); }
  } catch (e) {
    return null;
  }
}

async function autoReviewDecision(details, order, ctx) {
  if (mode !== NORMAL) return null;
  const c = ctx || { botId: 1, botName: 'Rook', chat: 'Chat' };
  const req = AutoReview.requestFromDetails(details, order);
  const bots = activeBots();
  const bot = bots.find((b) => Number(b.id) === Number(c.botId)) || bots.find((b) => Number(b.id) === 1) || null;
  const d = details && typeof details === 'object' ? details : {};
  const tool = String(d.action || d.tool || '').trim();
  const what = String(d.asked || d.title || d.action || 'Action').trim();
  const risk = ApprovalInbox.ApprovalInboxRules.riskFor(tool, what);
  const decision = await AutoReview.AutoReviewGate.decide({
    ruleStore, bot, req, risk,
    reviewer: (r) => reviewerReply(r, bot),
  });
  if (!decision) return null;
  try { approvalInbox.recordAutoDecision(details, c, !!decision.allowed, decision.source); } catch (e) { /* history is best effort */ }
  if (win && !win.isDestroyed()) sendEvent({ type: 'toast', text: decision.line });
  return decision;
}

function activeBots() {
  const db = store.load();
  return Array.isArray(db.bots) && db.bots.length ? db.bots : [{ id: 1, name: 'Rook', job: 'Primary bot.', archived: false, model: '' }];
}

/** Piece 48: a paused bot does not start automation runs. */
function botPaused(id) {
  const bot = activeBots().find((b) => Number(b.id) === Number(id));
  return !!(bot && bot.paused);
}
function pausedReply(id) {
  if (!botPaused(id)) return null;
  const b = activeBots().find((x) => Number(x.id) === Number(id)) || { name: 'Rook' };
  return { ok: false, error: BotTemplates.PauseRules.blockedLine(b.name || 'Rook') };
}
function leadBotPaused() {
  const bots = activeBots();
  const lead = bots.find((b) => b.lead) || bots.find((b) => Number(b.id) === 1) || bots[0];
  return !!(lead && lead.paused);
}

/** A changed or removed custom provider sends any bot using it back to the shared chain. */
function clearBotsUsingModel(providerKey) {
  const db = store.load();
  const n = BotModel.clearChoice(db.bots || [], providerKey);
  if (n > 0) {
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
  }
  return n;
}

function makeDelegationOps(session, bot, depth, lineage, parentId) {
  return {
    delegate: (args) => session.delegate({
      ...args,
      callerBotId: Number(bot.id),
      callerName: String(bot.name || 'Rook'),
      depth,
      lineage,
      parentId: args.parentId || parentId || '',
    }),
    join: (args) => session.join(args),
  };
}

/** Runs one handed-out piece in the target bot's own chat with its own memory and tools. */
async function runDelegatedPiece(session, piece, depth, lineage, signal, parentId) {
  if (mode === ABLITERATED) throw new Error('Abliterated mode never runs handed-out pieces.');
  const db = store.load();
  const bot = (Array.isArray(db.bots) ? db.bots : []).find((b) => Number(b.id) === Number(piece.targetBotId));
  if (!bot || bot.archived) throw new Error(`Bot ${piece.targetName || piece.targetBotId} is no longer active.`);
  const targetMemory = new Memory.MemoryService(store, {
    incognito: () => mode === ABLITERATED,
    botId: Number(bot.id),
    channelId: () => channelState.activeChannelId,
  });
  if (mode === ABLITERATED) throw new Error('Abliterated mode never runs handed-out pieces.');
  const taskMessage = Delegation.DelegationRules.contextMessage(piece.callerName, piece.task, piece.text, piece.files);
  const prior = targetMemory.recentMessages(20)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: m.content, attachments: [] }));
  targetMemory.saveMessage('user', taskMessage);
  const history = [...prior, { role: 'user', content: taskMessage, attachments: [] }];
  const targetRunner = new Tools.ToolRunner({
    videoStart: toolVideoStart,
    memory: targetMemory,
    files,
    readers: Readers,
    ownEmail,
    connections,
    delegation: makeDelegationOps(session, { id: Number(bot.id), name: bot.name }, depth, lineage, parentId),
    peer: peerOpsFor(bot.id, bot.name),
    onDraftCard: onToolDraftCard(Number(bot.id)),
    draftBotId: Number(bot.id),
    draftSessionId: draftSessionForBot(Number(bot.id)),
    web: webBrowser,
    hasVision: () => eps.some((e) => e.supportsImages),
    libraryAdd: (item) => syncService.recordLibraryItem(item),
    vault: vaultTool,
    payment: paymentTool,
    onBlocked: (line) => {
      logPermissionBlock(line);
      if (mode === NORMAL) sendEvent({ type: 'botStep', botId: Number(bot.id), state: 'failed', label: line, text: '' });
    },
  });
  const rawEps = endpointsFor(false, bot.model || '');
  if (!rawEps.length) throw new Error('No model key is available for a handed-out piece.');
  // Piece 80: a handed-out piece runs inside the target bot's own allowlist; never a shared helper.
  const allowPolicy = allowPolicyFor(bot, rawEps);
  if (allowPolicy.stopped) {
    const line = allowPolicy.stopped;
    targetMemory.saveMessage('assistant', line);
    syncService.requestSync();
    return line;
  }
  const eps = allowPolicy.endpoints;
  const botPurpose = BotModel.purpose('Bot chat', bot.name, bot.model || '');
  let runtimeAllowLine = [allowPolicy.droppedNote, allowPolicy.usedFallback ? allowPolicy.line : ''].filter(Boolean).join('\n');
  const out = await Agent.run({
    endpoints: eps,
    system: Prompt.delegatedSystem(bot, targetMemory.promptBlock(piece.task), piece.callerName, depth),
    history,
    tools: targetRunner,
    maxSteps: 8,
    purpose: botPurpose,
    chatImpl: modelChatHealth,
    signal,
    allow: allowObjectFor(bot),
    onAllowlistFallback: (line) => { if (line && !runtimeAllowLine.includes(line)) runtimeAllowLine = runtimeAllowLine ? runtimeAllowLine + '\n' + line : line; },
    onModelUsed: (ep) => rememberModelUsed(bot.id, ep),
    onActionRetry: (ep) => { if (mode === NORMAL && ep) modelHealth.recordActionRetry(ep, botPurpose); },
        onStepStart: (label, info) => { if (mode === NORMAL) sendEvent({ type: 'botStep', botId: Number(bot.id), state: 'running', label, thinking: (info && info.thinking) || '' }); },
    onStepEnd: (label, ok, snippet, file, info) => { if (mode === NORMAL) sendEvent({ type: 'botStep', botId: Number(bot.id), state: ok ? 'done' : 'failed', label, text: (info && info.resultLine) || '' }); },
  });
  if (mode === ABLITERATED) throw new Error('Abliterated mode never stores handed-out pieces.');
  let result = String(out || '').trim();
  if (runtimeAllowLine && !result.includes(runtimeAllowLine.split('\n')[0])) result = result ? runtimeAllowLine + '\n\n' + result : runtimeAllowLine;
  targetMemory.saveMessage('assistant', result);
  syncService.requestSync();
  return result;
}

async function runTurn(text, attachments, retry, opts = {}) {
  if (busy) return { ok: false, busy: true, error: 'Wait for the current task to finish first.' };
  const lrwMode = !!opts.lrwTrigger;
  const runBotId = Number(opts.botId) || 1;
  const runBotName = String(opts.botName || 'Rook');
  const lrwStartedAt = Date.now();
  if (lrwMode && mode !== NORMAL) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
  const modelText = String(text || '').trim();
  const shownText = modelText;
  if (!modelText && (!attachments || attachments.length === 0)) return { ok: true };
  const activeMode = mode;
  const isNormal = activeMode === NORMAL;
  // Piece 64: plain alarm requests never need a model call. The bot answers in one plain line.
  if (!lrwMode && !opts.triggerRun && !retry && (!attachments || attachments.length === 0) &&
      (alarmService.pendingByChat.has('main') || Alarms.AlarmRules.looksLikeAlarmRequest(modelText))) {
    const handledAlarm = alarmService.handleChat('main', modelText, { bots: activeBots(), now: Date.now() });
    if (handledAlarm && handledAlarm.handled) {
      const reply = handledAlarm.reply;
      sendEvent({ type: 'user', text: modelText, attachments: [] });
      sessions[activeMode].push({ role: 'user', content: modelText, at: Date.now(), attachments: [] });
      sessions[activeMode].push({ role: 'assistant', content: reply, at: Date.now(), attachments: [] });
      if (isNormal) {
        memory.saveMessage('user', modelText, undefined, mainSessionId);
        memory.saveMessage('assistant', reply, undefined, mainSessionId);
        sendEvent({ type: 'chatSessionsUpdated' });
      }
      sendEvent({ type: 'final', text: reply, meta: { job: 'Alarms', steps: [] } });
      sendEvent({ type: 'alarmsUpdated', alarms: alarmService.state() });
      sendEvent({ type: 'done' });
      return { ok: true, text: reply };
    }
  }
  const atts = Array.isArray(attachments) ? attachments : [];
  const rookBot = activeBots().find((b) => Number(b.id) === runBotId) || activeBots().find((b) => Number(b.id) === 1) || { name: runBotName, model: '' };
  if (!retry && !lrwMode && !opts.triggerRun) sendEvent({ type: 'user', text: String(text || ''), attachments: displayAttachmentsFor(atts) });
  if (lrwMode && opts.notice) sendEvent({ type: 'lrwNotice', text: opts.notice });
  if (!retry) registerAttachmentLibrary(atts, runBotId, rookBot, opts, shownText);

  const finishPlainReply = (reply, isError, extra = {}) => {
    if (!retry) sessions[activeMode].push({ role: 'user', content: String(text || ''), at: Date.now(), attachments: atts });
    sessions[activeMode].push({ role: 'assistant', content: reply, at: Date.now(), error: !!isError });
    if (isNormal) {
      if (!retry) memory.saveMessage('user', shownText || 'Read the attached file', undefined, mainSessionId);
      if (!isError) memory.saveMessage('assistant', reply, undefined, mainSessionId);
      sendEvent({ type: 'chatSessionsUpdated' });
    }
    if (isError) sendEvent({ type: 'error', text: reply });
    else {
      sendEvent({ type: 'final', text: reply, meta: { job: shownText || 'Read the attached file', steps: [] }, ...extra });
      sendEvent({ type: 'done' });
    }
    return { ok: true, text: reply, ...extra };
  };

  // Piece 65: size, permission gate, no-model cards and vision capability are checked before any model call.
  if (atts.length) {
    for (const a of atts) {
      const tooBig = Media.checkSize(a.name, a.kind, a.bytes);
      if (tooBig) return finishPlainReply(tooBig, true);
    }
    for (const a of atts) {
      const blockedLine = Media.blockedForAttachment(rookBot, a.name, a.mime, attachmentNeedsVision(a));
      if (blockedLine) return finishPlainReply(blockedLine, true);
    }
  }
  // Piece 87: a saved routine in this bot and channel runs as a fixed step list, no model call.
  if (isNormal && !lrwMode && !opts.triggerRun && !retry && atts.length === 0) {
    const visible = Routines.listChannelRoutines(store.load().taughtRoutines, { botId: runBotId, channelId: currentChannelId() || Channels.DEFAULT_ID });
    const routine = Routines.findAskedRoutine(modelText, visible, { botId: runBotId, channelId: currentChannelId() || Channels.DEFAULT_ID });
    if (routine) {
      const res = await replayTaughtRoutine({
        id: routine.id, botId: runBotId, channelId: currentChannelId() || Channels.DEFAULT_ID,
        emit: (s) => {
          const state = s.state === 'running' ? 'running' : s.state === 'done' ? 'done' : 'failed';
          sendEvent({ type: 'step', label: s.line, state, text: state === 'failed' ? (s.message || '') : '', raw: '', thinking: '', note: state === 'running' ? '' : (s.state === 'done' ? 'Done' : (s.message || 'Stopped here')) });
        },
      });
      const textOut = [...(res.lines || []), res.message].filter(Boolean).join('\n');
      return finishPlainReply(textOut, false, { routineReplay: true, routineStatus: res.status });
    }
  }
  const modelAtts = modelAttachmentsFor(atts);
  const needsVision = atts.some(attachmentNeedsVision) || modelAtts.some((a) => a.base64);
  let visionPlan = null;
  if (needsVision) {
    visionPlan = visionPlanFor(String(rookBot.model || ''));
    if (!visionPlan.ok) {
      const offer = visionPlan.offer;
      const line = Media.visionUnsupportedLine() + (offer ? ' ' + Media.visionOfferLine(offer.displayName) : '') + ' i saved the file in this bot\'s Library.';
      const visionOffer = offer ? { key: BotModel.key(offer), label: offer.displayName, model: offer.model } : null;
      return finishPlainReply(line, false, visionOffer ? { visionOffer } : {});
    }
  }
  const noModelLines = atts.filter((a) => a.noModel || (!a.base64 && !a.text && !(a.docInfo && a.docInfo.text))).map((a) => a.directLine).filter(Boolean);
  const scannedPdfs = atts.filter((a) => a.docInfo && a.docInfo.scanned);
  if (atts.length && !modelAtts.length) {
    const line = [...new Set(noModelLines)].join('\n') || 'i could not read that file. i saved it in this bot\'s Library so you can open it later.';
    return finishPlainReply(line, false);
  }
  const botChoice = String(rookBot.model || '');
  const turnPurpose = BotModel.purpose(lrwMode ? 'Workshop' : 'Chat', rookBot.name || 'Rook', botChoice);
  const rawEps = visionPlan ? visionPlan.endpoints : endpointsFor(false, botChoice);
  if (rawEps.length === 0) {
    if (opts.handoffId && handoffService) {
      const db = store.load();
      const lid = String(db.localMachineId || '');
      const lm = (Array.isArray(db.machines) ? db.machines : []).find((m) => m && m.id === lid);
      const line = ((lm && lm.name) || Machines.LOCAL_DEFAULT_NAME) + ' does not have the key this job needs. You can run it here instead.';
      if (opts.queueRowId) runQueue.finish(opts.queueRowId, RunQueue.STATUS.FAILED, line, { away: true });
      handoffService.runnerFailed(opts.handoffId, '', { missingKey: true });
      return { ok: false, error: line };
    }
    const msg = needsVision
      ? Media.visionUnsupportedLine() + ' i saved the file in this bot\'s Library.'
      : activeMode === ABLITERATED
        ? 'Abliterated mode needs its built-in Kitani key. This build has no Kitani key.'
        : 'This build has no built-in model key, so Normal mode cannot answer. Rebuild with the repo secrets set.';
    return finishPlainReply(msg, true);
  }
  // Piece 80: check the bot's allowlist before any model call. Abliterated wins first.
  const runBot = { ...rookBot, name: rookBot.name || runBotName };
  const allowPolicy = allowPolicyFor(runBot, rawEps);
  const unattendedRun = !!opts.triggerRun || String(opts.source || '').startsWith('trigger:') || String(opts.source || '').startsWith('alarm:');
  if (allowPolicy.stopped) {
    if (unattendedRun) {
      if (isNormal && opts.queueRowId) {
        const row = runQueue.row(opts.queueRowId);
        if (row && (row.status === RunQueue.STATUS.QUEUED || row.status === RunQueue.STATUS.RUNNING)) {
          runQueue.finish(row.id, RunQueue.STATUS.FAILED, allowPolicy.stopped);
        }
      }
      return { ok: false, error: allowPolicy.stopped, text: allowPolicy.stopped };
    }
    return finishPlainReply(allowPolicy.stopped, true);
  }
  const eps = allowPolicy.endpoints;
  let allowPrefix = [allowPolicy.droppedNote, allowPolicy.usedFallback ? allowPolicy.line : ''].filter(Boolean).join('\n');
  const allowNotice = allowPrefix;

  const historySnapshot = sessions[activeMode]
    .filter((m) => !m.error && m.role)
    .map((m) => ({ role: m.role, content: m.content, attachments: m.attachments || [] }));
  historySnapshot.push({ role: 'user', content: modelText, attachments: modelAtts });
  if (!retry && !opts.triggerRun) {
    sessions[activeMode].push({ role: 'user', content: String(text || ''), at: Date.now(), attachments: modelAtts });
  }

  if (isNormal && !lrwMode && !opts.queueRowId && runQueue.findActive(runBotId, shownText || 'Read the attached file')) {
    sendEvent({ type: 'error', text: 'that run is already running in the background.' });
    return { ok: false, error: 'that run is already running in the background.' };
  }
  // Piece 82: every job chooses a real machine. Auto quick work stays here; file/long work goes to a reachable laptop.
  let machinePick = null;
  if (isNormal && !lrwMode) {
    const machineNow = Date.now();
    memory.heartbeatLocal({ now: machineNow });
    const localId = localMachineId();
    const existingRow = opts.queueRowId ? runQueue.row(opts.queueRowId) : null;
    if (existingRow && existingRow.machineId) {
      machinePick = { ok: true, machineId: existingRow.machineId, name: existingRow.machineName, reason: existingRow.machineReason, choice: existingRow.machineChoice || 'this' };
    } else {
      const all = memory.allMachines();
      const spoken = modelText || shownText || 'Read the attached file';
      const choice = opts.machineChoice || Machines.parseChoice(spoken, all.filter((m) => m && !m.deleted && m.lastSeen > 0));
      machinePick = Machines.pick(spoken, all, localId, machineNow, choice, {});
      if (!machinePick.ok) {
        sendEvent({ type: 'error', text: machinePick.error });
        return { ok: false, error: machinePick.error };
      }
      if (machinePick.machineId !== localId && !opts.triggerRun) {
        let row = null;
        let created = null;
        try {
          const own = memory.machine(localId) || { name: Machines.LOCAL_DEFAULT_NAME };
          created = handoffService.send({
            targetMachineId: machinePick.machineId, targetMachineName: machinePick.name,
            askerMachineId: localId, askerMachineName: own.name || Machines.LOCAL_DEFAULT_NAME,
            botId: runBotId, botName: (rookBot && rookBot.name) || runBotName,
            prompt: shownText || 'Read the attached file',
            settings: {
              source: opts.source || 'chat', model: String((rookBot && rookBot.model) || ''),
              machineChoice: machinePick.choice || 'auto', machineReason: machinePick.reason || '',
              fromApp: 'Rook desktop',
            },
            queuedAt: Date.now(), source: opts.source || 'chat',
            machineChoice: machinePick.choice || 'auto', machineReason: machinePick.reason || '',
          });
          row = created && created.row;
          memory.saveMessage('user', shownText || 'Read the attached file', undefined, mainSessionId);
        } catch (e) { /* keep the plain reply */ }
        const line = created && created.handoff
          ? 'Sent this job to ' + machinePick.name + '. Waiting for that machine. Queued at ' + Handoffs.stamp(created.handoff.queuedAt) + '.'
          : 'Sent this job to ' + machinePick.name + '. Waiting for that machine.';
        memory.saveMessage('assistant', line, undefined, mainSessionId);
        sendEvent({ type: 'final', text: line, meta: { job: '', steps: [], machine: machinePick.name } });
        sendEvent({ type: 'runsUpdated', runs: runQueue.recent(50), machines: machineListUi() });
        sendEvent({ type: 'handoffsUpdated', handoffs: handoffService.list() });
        sendEvent({ type: 'done' });
        return { ok: true, text: line, queuedRemote: true, runId: row ? row.id : 0, handoffId: created && created.handoff ? created.handoff.id : '' };
      }
    }
  }
  busy = true;
  abort = new AbortController();
  const taskId = isNormal ? memory.startTask(shownText || 'Read the attached file') : null;
  if (isNormal && !opts.retryRun && !opts.triggerRun) memory.saveMessage('user', shownText || 'Read the attached file', undefined, mainSessionId);
  // Piece 62/63: persist the run row before any model call, then update step and note as it goes.
  let queueRow = null;
  if (isNormal && !lrwMode) {
    if (opts.queueRowId) {
      queueRow = runQueue.row(opts.queueRowId);
      if (queueRow) runQueue.start(queueRow.id, RunQueue.RULES.RUNNING_LINE);
    } else {
      queueRow = runQueue.add({
        botId: runBotId, botName: (rookBot && rookBot.name) || runBotName, prompt: shownText || 'Read the attached file', source: opts.source || 'chat',
        machineId: machinePick ? machinePick.machineId : '', machineName: machinePick ? machinePick.name : '',
        machineChoice: machinePick ? (machinePick.choice || 'auto') : 'auto', machineReason: machinePick ? machinePick.reason : '',
      });
      runQueue.start(queueRow.id, RunQueue.RULES.RUNNING_LINE);
    }
  }

  let delegationSession = null;
  const handoffFiles = [];
  if (isNormal) {
    delegationSession = new Delegation.DelegationSession({
      bots: () => activeBots(),
      runPiece: (piece, depth, lineage, signal) => runDelegatedPiece(delegationSession, piece, depth, lineage, signal, piece.pieceId),
      publish: async (record) => {
        if (mode !== NORMAL) return;
        await syncService.upsertDelegation(record);
      },
      onChange: (record) => {
        if (mode !== NORMAL) return;
        sendEvent({ type: 'handoff', handoff: Delegation.DelegationRules.parseRecord(record) });
      },
      isNormal: () => activeMode === NORMAL && mode === NORMAL,
      isIncognito: () => mode === ABLITERATED,
    });
  }
  const locNeeded = LocationRules.needsLocation(modelText || shownText);
  const locCity = loadLocation().city || '';
  const locBlock = locNeeded ? (locCity ? LocationRules.contextLine(locCity) : LocationRules.unknownContextLine()) : '';
  let team = null;
  const makeHelperRunner = (helperName, depth) => new Tools.ToolRunner({
    videoStart: toolVideoStart,
    memory,
    files,
    readers: Readers,
    keys,
    ownEmail,
    connections,
    team,
    agentName: helperName,
    depth,
    delegation: null,
    peer: peerOpsFor(runBotId, rookBot.name),
    onDraftCard: onToolDraftCard(runBotId),
    draftBotId: runBotId,
    draftSessionId: draftSessionForBot(runBotId),
    machineAnswer,
    timers: null,
    onBlocked: (line) => logPermissionBlock(line),
  });
  team = new Team.AgentTeam({
    isNormal,
    timeCapMs: 60000,
    stepCap: 10,
    log: (line) => { try { console.log(String(line).slice(0, 300)); } catch (e) { /* logging never breaks a run */ } },
    runHelper: async (helperName, brief, depth) => {
      const helperRunner = makeHelperRunner(helperName, depth);
      let memBlock = '';
      try { memBlock = memory.promptBlock ? memory.promptBlock(brief) : ''; } catch (e) { memBlock = ''; }
      const helperSystem = Prompt.helperSystem(helperName, brief, depth, memBlock);
      const out = await Agent.run({
        endpoints: eps,
        system: helperSystem,
        history: [{ role: 'user', content: brief }],
        tools: helperRunner,
        maxSteps: 10,
        purpose: `${turnPurpose} · helper`,
        chatImpl: modelChatHealth,
        signal: abort.signal,
        allow: allowObjectFor(runBot),
        onModelUsed: (ep) => rememberModelUsed(runBotId, ep),
        retryDelayMs: 300,
        modelTimeoutMs: 45000,
        onStepEnd: (label, ok, snippet) => {
          if (ok && team && snippet) team.notePartial(helperName, String(snippet).slice(0, 500));
        },
      });
      return out;
    },
    onDone: (name, ok, line) => { try { console.log(`HELPER ${name} ${ok ? 'DONE' : 'FAILED'}: ${String(line || '').slice(0, 200)}`); } catch (e) { /* ignore */ } },
  });
  const runner = new Tools.ToolRunner({
    videoStart: toolVideoStart,
    memory,
    files,
    readers: Readers,
    timers: timerService,
    alarms: alarmService,
    locationQuery: (q) => (locNeeded && locCity ? LocationRules.applyToQuery(q, locCity) : q),
    team,
    agentName: 'main',
    depth: 0,
    delegation: delegationSession ? makeDelegationOps(delegationSession, { id: 1, name: 'Rook' }, 0, [1], '') : null,
    peer: peerOpsFor(runBotId, rookBot.name),
    lrw: lrwMode ? lrwWorkspace : null,
    keys,
    ownEmail,
    connections,
    userRequest: shownText,
    chatKey: String(mainSessionId || 'main'),
    accountMemory: connectorChoiceMemory,
    onDraftCard: onToolDraftCard(runBotId),
    draftBotId: runBotId,
    draftSessionId: draftSessionForBot(runBotId),
    machineAnswer,
    approve: (details) => askApproval(details && details.action, details, { botId: 1, botName: 'Rook', chat: 'Chat' }),
    web: webBrowser,
    hasVision: () => eps.some((e) => e.supportsImages),
    libraryAdd: (item) => {
      let madeBytes = 0; let madeMime = '';
      try {
        if (item && item.ref) { const f = files.find(item.ref); if (f) { madeBytes = fs.statSync(f).size; madeMime = Files.mimeFor(item.ref); } }
      } catch (e) { /* size stays unknown */ }
      return syncService.recordLibraryItem({
        ...(item || {}), source: 'made', bytes: madeBytes, mime: madeMime,
        chatTitle: opts.chatTitle || (runBotId === 1 ? 'Chat' : rookBot.name || 'Chat'),
        turnText: String(shownText || 'Made a file').replace(/\s+/g, ' ').trim().slice(0, 120),
      });
    },
    onFileMade: (file) => {
      let bytes = 0;
      try { bytes = fs.statSync(file).size; } catch (e) { /* file card still shows */ }
      sendEvent({ type: 'file', name: path.basename(file), path: file, bytes });
      if (opts.handoffId) {
        try {
          const db = store.load();
          const lid = String(db.localMachineId || '');
          const lm = (Array.isArray(db.machines) ? db.machines : []).find((m) => m && m.id === lid);
          handoffFiles.push({ name: path.basename(file), path: String(file), machineId: lid, machineName: (lm && lm.name) || Machines.LOCAL_DEFAULT_NAME });
        } catch (e) { /* file list is best effort */ }
      }
    },
    openDemo: async (file, demo) => {
      const err = await shell.openPath(file);
      return err ? `Could not open demo page: ${err}` : `Demo page for ${demo && demo.lead ? demo.lead : ''} opened in the browser.`;
    },
    openFile: async (file) => {
      const err = await shell.openPath(file);
      return err ? `Could not open ${path.basename(file)}: ${err}` : `Opened ${path.basename(file)} with the default Windows app.`;
    },
    vault: vaultTool,
    payment: paymentTool,
    onBlocked: (line) => {
      logPermissionBlock(line);
      sendEvent({ type: 'step', label: line, state: 'done', text: '', thinking: '', raw: '', permissionBlocked: true });
    },
  });

  const turnSteps = [];
  let modelOffer = false;
  try {
    let finalText = await Agent.run({
      endpoints: eps,
      system: systemFor(modelText, needsVision, lrwMode, locBlock),
      history: historySnapshot,
      tools: runner,
      maxSteps: lrwMode ? 24 : 12,
      purpose: turnPurpose,
      chatImpl: modelChatHealth,
      signal: abort.signal,
      allow: allowObjectFor(runBot),
      onAllowlistFallback: (line) => { if (line && !allowPrefix.includes(line)) allowPrefix = allowPrefix ? allowPrefix + '\n' + line : line; },
      onModelUsed: (ep) => rememberModelUsed(runBotId, ep),
      onActionRetry: (ep) => { if (isNormal && ep) modelHealth.recordActionRetry(ep, turnPurpose); },
      onOfferSkill: (v) => { modelOffer = v === true; },
      onDelta: (t) => sendEvent({ type: 'delta', text: t }),
      onStepStart: (label, info) => {
        if (isNormal) memory.touchTask(taskId, Memory.TASK_STATUS.WORKING, label);
        if (routineRecording.active && isNormal && !lrwMode && !opts.triggerRun && !opts.handoffId && !opts.retryRun && runBotId === routineRecording.botId && (currentChannelId() || Channels.DEFAULT_ID) === routineRecording.channelId) routineRecordingStepStart(label, info);
        if (queueRow) runQueue.progress(queueRow.id, turnSteps.length + 1, (info && info.note) || RunQueue.RULES.RUNNING_LINE);
        if (opts.handoffId && handoffService) handoffService.runnerProgress(opts.handoffId, (info && info.note) || label || RunQueue.RULES.RUNNING_LINE);
        sendEvent({
          type: 'step', label, state: 'running',
          thinking: (info && info.thinking) || '', raw: (info && info.raw) || '',
          note: (info && info.note) || RunQueue.RULES.RUNNING_LINE,
        });
      },
      onStepEnd: (label, ok, snippet, file, info) => {
        turnSteps.push({ label, ok: !!ok });
        if (isNormal) memory.touchTask(taskId, Memory.TASK_STATUS.WORKING, label);
        if (routineRecording.active && isNormal && !lrwMode && !opts.triggerRun && !opts.handoffId && !opts.retryRun && runBotId === routineRecording.botId && (currentChannelId() || Channels.DEFAULT_ID) === routineRecording.channelId) routineRecordingStepEnd(label, ok, snippet, info);
        if (queueRow) runQueue.progress(queueRow.id, turnSteps.length, (info && info.note) || RunQueue.RULES.RUNNING_LINE);
        if (opts.handoffId && handoffService) handoffService.runnerProgress(opts.handoffId, (info && info.note) || label || RunQueue.RULES.RUNNING_LINE);
        sendEvent({
          type: 'step', label, state: ok ? 'done' : 'failed',
          text: (info && info.resultLine) || '',
          thinking: (info && info.thinking) || '',
          raw: (info && info.raw) || '',
          rawResult: (info && info.rawResult) || String(snippet || '').slice(0, 300),
          note: (info && info.note) || '',
        });
      },
      onModelSwitch: (line) => {
        // One plain step line: why the model changed. No raw error text.
        sendEvent({ type: 'step', label: line, state: 'running', thinking: '', raw: '', modelSwitch: true });
        sendEvent({ type: 'step', label: line, state: 'done', text: '', thinking: '', raw: '', modelSwitch: true });
      },
    });
    finalText = Agent.visibleAnswer(finalText);
    if (allowPrefix && !String(finalText).includes(allowPrefix.split('\n')[0])) finalText = finalText ? allowPrefix + '\n\n' + finalText : allowPrefix;
    if (isNormal && allowNotice) sendEvent({ type: 'step', label: allowNotice.split('\n')[0], state: 'done', text: '', thinking: '', raw: '', modelSwitch: true });
    const extraLines = [];
    for (const a of scannedPdfs) if (a.docInfo && a.docInfo.scanned) extraLines.push(pdfSummaryLine(a, true));
    for (const a of atts) if (a.kind === 'pdf' && a.docInfo && !a.docInfo.scanned) extraLines.push(pdfSummaryLine(a, false));
    for (const line of noModelLines) if (!extraLines.includes(line)) extraLines.push(line);
    const cleanExtras = extraLines.map((x) => String(x || '').trim()).filter(Boolean);
    if (cleanExtras.length && !cleanExtras.some((x) => finalText.includes(x))) finalText = finalText.trimEnd() + '\n\n' + cleanExtras.join('\n');
    if (team && team.helperCount() > 0) {
      const block = team.reportBlock();
      if (block && !finalText.includes('helpers came back with a real source')) finalText = finalText.trimEnd() + '\n\n' + block;
    }
    if (locNeeded) finalText = LocationRules.ensureLocationLine(finalText, locCity, true);
    const offer = Skills.shouldOfferSkill({
      isNormal,
      isError: false,
      text: finalText,
      offerSkill: modelOffer,
      turnSteps,
    });
    // If Rook finished while hidden in the tray, the chat says so in plain words.
    const away = !win || win.isDestroyed() || !win.isVisible();
    const chatText = (isNormal && away) ? RunQueue.RULES.DESKTOP_KEPT_GOING + '\n\n' + finalText : finalText;
    if (queueRow) runQueue.finish(queueRow.id, RunQueue.statusForResult(finalText), finalText, { away, actionLog: runner.webActionLog });
    if (opts.handoffId && handoffService) {
      const h = handoffService.get(opts.handoffId);
      if (!h || (h.state !== Handoffs.STATES.CANCELLED && !h.cancelRequested)) {
        if (RunQueue.statusForResult(finalText) === RunQueue.STATUS.FAILED) handoffService.runnerFailed(opts.handoffId, finalText);
        else handoffService.runnerDone(opts.handoffId, finalText, handoffFiles);
      }
    }
    const meta = { job: shownText || modelText, steps: turnSteps.map((s) => s.label), away };
    if (mode === activeMode) {
      sessions[activeMode].push({ role: 'assistant', content: chatText, at: Date.now(), offerSkill: offer });
      sendEvent({ type: 'final', text: chatText, offer, meta });
    }
    if (isNormal) {
      memory.saveMessage('assistant', chatText, undefined, mainSessionId);
      memory.finishTask(taskId, Memory.TASK_STATUS.DONE, 'Answered.');
      sendEvent({ type: 'chatSessionsUpdated' });
    }
    if (lrwMode) {
      try { const low = String(finalText || '').toLowerCase(); const failedRun = low.includes('stopped early') || low.startsWith('run failed') || low.includes('could not run'); await lrwWorkspace.recordRun({ trigger: opts.lrwTrigger, summary: finalText, durationMs: Date.now() - lrwStartedAt, status: failedRun ? 'failed' : 'done' }); } catch (e) { /* workspace file is best effort here */ }
      if (isNormal) sendEvent({ type: 'lrwUpdated' });
    }
    return { ok: true, text: chatText };
  } catch (e) {
    if (e && e.name === 'AbortError') {
      if (opts.handoffId && handoffService) {
        const h = handoffService.get(opts.handoffId);
        if (h && (h.state === Handoffs.STATES.CANCELLED || h.cancelRequested)) {
          if (queueRow) runQueue.finish(queueRow.id, RunQueue.STATUS.FAILED, 'Cancelled.', { away: false });
          return { ok: false, error: 'Cancelled.' };
        }
        handoffService.runnerFailed(opts.handoffId, 'Stopped.');
      }
      if (queueRow) {
        if (isQuitting) runQueue.finish(queueRow.id, RunQueue.STATUS.INTERRUPTED, RunQueue.RULES.DESKTOP_STOPPED, { away: true, actionLog: runner.webActionLog });
        else runQueue.finish(queueRow.id, RunQueue.STATUS.FAILED, 'Stopped.', { away: false });
      }
      if (isNormal) memory.finishTask(taskId, Memory.TASK_STATUS.FAILED, isQuitting ? 'Stopped when Rook closed.' : 'Cancelled.');
      if (lrwMode && isNormal) { try { await lrwWorkspace.recordRun({ trigger: opts.lrwTrigger, summary: 'Stopped by Corbin.', durationMs: Date.now() - lrwStartedAt, status: 'failed' }); } catch (e2) {} }
      if (isQuitting) return { ok: false, error: 'Stopped when Rook closed.' };
      sendEvent({ type: 'error', text: 'Stopped.' });
      return { ok: false, error: 'Stopped by Corbin.' };
    }
    const err = (e && Fallback.isPlainFinal(e))
      ? String(e.message)
      : 'Model call failed: ' + (e && e.message ? e.message : 'unknown error');
    if (queueRow) runQueue.finish(queueRow.id, RunQueue.STATUS.FAILED, err, { away: true });
    if (opts.handoffId && handoffService) handoffService.runnerFailed(opts.handoffId, err);
    if (isNormal) memory.finishTask(taskId, Memory.TASK_STATUS.FAILED, err);
    if (lrwMode && isNormal) { try { await lrwWorkspace.recordRun({ trigger: opts.lrwTrigger, summary: 'Run failed: ' + err, durationMs: Date.now() - lrwStartedAt, status: 'failed' }); } catch (e2) {} sendEvent({ type: 'lrwUpdated' }); }
    if (mode === activeMode) {
      const list = sessions[activeMode];
      const last = list[list.length - 1];
      if (last && last.role === 'user' && last.content === String(text || '')) list.pop();
      sendEvent({ type: 'error', text: err });
    }
    return { ok: false, error: err };
  } finally {
    if (queueRow && queueRunActive(queueRow.id)) runQueue.finish(queueRow.id, RunQueue.STATUS.INTERRUPTED, RunQueue.RULES.DESKTOP_STOPPED, { away: true });
    if (opts.handoffId && handoffService) handoffService.runnerEnded(opts.handoffId);
    if (delegationSession) { try { await delegationSession.shutdown(); } catch (e) { /* ignore */ } }
    busy = false;
    abort = null;
    sendEvent({ type: 'done' });
    // Show an update that was found during the turn now that the turn is over.
    if (pendingUpdateEmit && !updating && mode === NORMAL) {
      pendingUpdateEmit = false;
      emitUpdate();
    }
    // Push after each finished Normal turn, the same as the phone.
    if (isNormal) syncService.requestSync();
    schedulePendingUpdate();
    if (isNormal && !lrwMode && !opts.triggerRun) {
      setTimeout(() => { try { drainTriggerRuns(); } catch (e) { /* ignore */ } }, 0);
    }
  }
}

function lrwNetworkOnline() {
  try { return typeof net.isOnline === 'function' ? net.isOnline() : true; } catch (e) { return true; }
}

/** Starts one LRW run through the same step list as any other turn. */
async function runLrwTurn(trigger) {
  if (mode !== NORMAL) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
  if (botPaused(1)) return pausedReply(1);
  if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
  const ws = lrwWorkspace.load();
  const notice = trigger === 'auto' ? Lrw.autoStartLine(ws) : 'Local Reach Workshop run started.';
  return runTurn('Run the Local Reach Workshop money loop now.', [], false, { lrwTrigger: trigger || 'manual', notice });
}

/** Schedule check: due, Normal, idle and online only. Never on a cold start without network. */
function maybeAutoStartLrw() {
  if (mode !== NORMAL || busy || updating || abort) return false;
  if (botPaused(1)) return false;
  if (!lrwNetworkOnline()) return false;
  const ws = lrwWorkspace.load();
  if (!Lrw.isDue(ws)) return false;
  runLrwTurn('auto').catch(() => {});
  return true;
}

/** Runs a custom workflow's plain steps where a real tool exists. No send or charge without approval. */
async function runCustomWorkflow(id) {
  if (botPaused(1)) return pausedReply(1);
  const ws0 = lrwWorkspace.load();
  const wf0 = Lrw.listWorkflows(ws0).find((x) => x.id === id);
  if (!wf0) return { ok: false, error: 'That workflow was not found.' };
  const started = Date.now();
  const runner = new Tools.ToolRunner({
    videoStart: toolVideoStart,
    memory, files, readers: Readers, keys, lrw: lrwWorkspace, ownEmail, connections,
    libraryAdd: (item) => syncService.recordLibraryItem(item),
    approve: (details) => askApproval(details && details.action, details, { botId: 1, botName: 'Rook', chat: 'Workflow' }),
    openDemo: async (file, demo) => { const err = await shell.openPath(file); return err ? `Could not open demo: ${err}` : `Demo for ${demo && demo.lead ? demo.lead : ''} opened.`; },
    vault: vaultTool,
    payment: paymentTool,
    onBlocked: logPermissionBlock,
  });
  const results = [];
  await lrwWorkspace.update((w) => { for (const n of w.workflows.find((x) => x.id === id).nodes) { if (n.enabled) { n.status = 'waiting'; n.detail = ''; } } });
  sendEvent({ type: 'lrwUpdated' });
  let stopped = false;
  for (const node of wf0.nodes) {
    if (!node.enabled) {
      await lrwWorkspace.update((w) => { Lrw.setWorkflowNode(w, id, node.id, 'skipped', 'Step is off'); });
      sendEvent({ type: 'lrwUpdated' });
      continue;
    }
    const t0 = Date.now();
    await lrwWorkspace.update((w) => { Lrw.setWorkflowNode(w, id, node.id, 'running', 'Running now'); });
    sendEvent({ type: 'lrwUpdated' });
    let status = 'done';
    let detail = '';
    try {
      if (node.type === 'search_web') {
        const r = await LrwTools.run(runner, 'web_search', { query: node.instruction || node.label, max_results: 5 });
        status = r && r.ok ? 'done' : 'failed';
        detail = r ? String(r.text).split('\n').filter(Boolean)[0].slice(0, 160) : 'No result';
      } else if (node.type === 'open_demo') {
        const r = await LrwTools.run(runner, 'lrw_open_demo', {});
        status = r && r.ok ? 'done' : 'failed';
        detail = r ? String(r.text).slice(0, 160) : 'No demo';
      } else if (node.type === 'wait_yes') {
        status = 'waiting';
        detail = 'Waiting for your yes';
        stopped = true;
      } else if (node.type === 'payment_link') {
        const m = String(node.instruction || '').match(/\$?\s*(\d+(?:\.\d{1,2})?)/);
        const amount = m ? m[1] : '349';
        const r = await LrwTools.run(runner, 'stripe_payment_link', { amount, description: node.instruction || node.label });
        status = r && r.ok ? 'done' : 'failed';
        detail = r ? String(r.text).slice(0, 160) : 'No result';
      } else if (node.type === 'mail_draft') {
        status = 'skipped';
        detail = 'Run this step in a Local Reach Workshop run';
      } else {
        status = 'skipped';
        detail = 'Run this step in chat';
      }
    } catch (err) {
      status = 'failed';
      detail = Keys.maskSecrets(err && err.message ? err.message : 'step failed', keys).slice(0, 160);
    }
    results.push(`${node.label}: ${status}${detail ? ' — ' + detail : ''}`);
    await lrwWorkspace.update((w) => { Lrw.setWorkflowNode(w, id, node.id, status, detail, Date.now() - t0); });
    sendEvent({ type: 'lrwUpdated' });
    if (stopped) break;
  }
  const summary = results.join(' | ').slice(0, 390) || 'Finished.';
  await lrwWorkspace.recordWorkflowRun(id, summary, Date.now() - started);
  sendEvent({ type: 'lrwUpdated' });
  return { ok: true, summary };
}

// ---- Piece 43: group chats and lead check-in ----
let groupCheckTimer = null;
let lastGroupCheckKey = '';

function groupBotsList() {
  const db = store.load();
  const bots = (Array.isArray(db.bots) ? db.bots : []).filter((b) => !b.archived)
    .map((b) => ({ id: Number(b.id), name: String(b.name || 'Bot'), job: String(b.job || ''), color: String(b.color || 'blue'), archived: !!b.archived, lead: !!b.lead, model: String(b.model || '') }));
  return bots.sort((a, b) => (a.id === 1 ? 0 : 1) - (b.id === 1 ? 0 : 1) || a.name.localeCompare(b.name));
}

function groupsState() {
  if (mode === ABLITERATED) {
    return { ok: true, off: true, line: Groups.GroupRules.OFF_LINE, body: Groups.GroupRules.OFF_BODY, groups: [], bots: [], leadId: 1, leadName: 'Rook', checkin: { enabled: false, hour: 8, minute: 0, threadId: -1 }, eligibleThreads: [], maxBots: 0, minBots: 2, maxAnswers: 3, timeoutSec: 60 };
  }
  const db = store.load();
  const bots = groupBotsList();
  const lead = Groups.leadOf(db.bots || []);
  const leadId = lead ? Number(lead.id) : 1;
  const groups = syncService.groupsList();
  const checkin = syncService.checkinGet();
  const eligibleThreads = Groups.eligibleThreads(groups, bots, leadId);
  return {
    ok: true, off: false, groups, bots, leadId, leadName: lead ? String(lead.name || 'Rook') : 'Rook', checkin,
    eligibleThreads: eligibleThreads.map((t) => ({ id: Number(t.id), name: t.name })),
    maxBots: Groups.GroupRules.MAX_BOTS, minBots: Groups.GroupRules.MIN_BOTS, maxAnswers: Groups.GroupRules.MAX_ANSWERS, timeoutSec: Groups.GroupRules.BOT_TIMEOUT_MS / 1000,
  };
}

function groupChatState(threadId) {
  if (mode === ABLITERATED) return { ok: true, off: true, line: Groups.GroupRules.OFF_LINE, body: Groups.GroupRules.OFF_BODY };
  const db = store.load();
  const group = (Array.isArray(db.groups) ? db.groups : []).find((g) => Number(g.id) === Number(threadId));
  if (!group) return { ok: false, error: 'That group chat was not found.' };
  const allBots = Array.isArray(db.bots) ? db.bots : [];
  const bots = (Array.isArray(group.botIds) ? group.botIds : []).map((id) => allBots.find((b) => Number(b.id) === Number(id))).filter(Boolean)
    .map((b) => ({ id: Number(b.id), name: String(b.name || 'Bot'), job: String(b.job || ''), color: String(b.color || 'blue'), archived: !!b.archived, lead: !!b.lead, model: String(b.model || '') }));
  const lead = Groups.leadOf(bots);
  return {
    ok: true, off: false, group: { id: Number(group.id), name: group.name, botIds: group.botIds, everyoneReplies: !!group.everyoneReplies, createdAt: group.createdAt },
    bots, leadId: lead ? Number(lead.id) : null, messages: syncService.groupMessages(group.id),
    intro: Groups.GroupRules.introLine(bots, lead || { name: 'Rook' }, !!group.everyoneReplies),
  };
}

function groupHistoryBlock(threadId) {
  const all = syncService.groupMessages(threadId);
  const prior = all.length && all[all.length - 1].isUser ? all.slice(0, -1) : all;
  const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  return prior.slice(-10).map((m) => (
    m.isUser ? `Corbin: ${one(m.text).slice(0, 160)}`
      : Number(m.botId) === 0 ? one(m.text).slice(0, 160)
        : `${m.senderName}: ${one(m.text).slice(0, 200)}`
  )).join('\n').slice(0, 1600);
}

/** Runs one real group turn: plan, ordered bot answers, plain handoff lines, memory, 60 s per bot, no loops. */
async function runGroupTurn(threadId, text) {
  if (mode !== NORMAL) return { ok: false, error: 'Groups: off. Abliterated mode has no groups.' };
  if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
  const clean = String(text || '').trim();
  if (!clean) return { ok: true, messages: syncService.groupMessages(threadId) };
  const db0 = store.load();
  const group = (Array.isArray(db0.groups) ? db0.groups : []).find((g) => Number(g.id) === Number(threadId));
  if (!group) return { ok: false, error: 'That group chat was not found.' };
  const allBots = Array.isArray(db0.bots) ? db0.bots : [];
  const bots = (Array.isArray(group.botIds) ? group.botIds : []).map((id) => allBots.find((b) => Number(b.id) === Number(id))).filter(Boolean)
    .map((b) => ({ id: Number(b.id), name: String(b.name || 'Bot'), job: String(b.job || ''), color: String(b.color || 'blue'), archived: !!b.archived, lead: !!b.lead, model: String(b.model || '') }));
  const lead = Groups.leadOf(bots);
  const tid = Number(group.id);
  const addMessageEvent = async (opts) => {
    const msg = await syncService.addGroupMessage({ ...opts, threadId: tid });
    if (msg) sendEvent({ type: 'groupMessage', threadId: tid, message: msg });
    return msg;
  };
  const addSystem = (line) => addMessageEvent({ botId: 0, senderName: '', color: '', text: String(line), isUser: false });
  if (bots.length < Groups.GroupRules.MIN_BOTS) {
    await addSystem(`This group needs at least ${Groups.GroupRules.MIN_BOTS} bots. Go back to Groups and add another bot.`);
    return { ok: true, threadId: tid, messages: syncService.groupMessages(tid) };
  }
  const eps = endpointsFor(false);
  await addMessageEvent({ botId: 0, senderName: 'You', color: '', text: clean, isUser: true });
  if (!eps.length) {
    await addSystem('This build has no built-in model key, so the bots cannot answer.');
    return { ok: true, threadId: tid, messages: syncService.groupMessages(tid) };
  }
  busy = true;
  abort = new AbortController();
  const signal = abort.signal;
  const historyBlock = groupHistoryBlock(tid);
  sendEvent({ type: 'groupBusy', threadId: tid, busy: true });
  try {
    const plan = Groups.GroupRules.plan(clean, bots, !!group.everyoneReplies, lead);
    const askBot = async (bot, incoming, team, opts = {}) => {
      sendEvent({ type: 'groupThinking', threadId: tid, botId: Number(bot.id), name: bot.name, color: bot.color || 'blue' });
      try {
        const botMemory = new Memory.MemoryService(store, { incognito: () => mode === ABLITERATED, botId: Number(bot.id), channelId: () => channelState.activeChannelId });
        const skills = typeof botMemory.skills === 'function' ? botMemory.skills() : [];
        const system = Prompt.groupSystem(bot, botMemory.promptBlock(incoming), skills, bots.filter((b) => Number(b.id) !== Number(bot.id)),
          Math.max(0, Groups.GroupRules.MAX_HANDOFFS - team.handoffs.length), historyBlock);
        const runner = new Tools.ToolRunner({
    videoStart: toolVideoStart,
          memory: botMemory, files, readers: Readers, keys, ownEmail, connections, timers: timerService, alarms: alarmService, team, agentName: bot.name, depth: 1,
          approve: (details) => askApproval(details && details.action, details, { botId: Number(bot.id), botName: bot.name, chat: 'Group chat' }),
          web: webBrowser,
          onFileMade: (file) => {
      let bytes = 0;
      try { bytes = fs.statSync(file).size; } catch (e) { /* file card still shows */ }
      sendEvent({ type: 'file', name: path.basename(file), path: file, bytes });
    },
          libraryAdd: (item) => syncService.recordLibraryItem(item),
          vault: vaultTool,
          payment: paymentTool,
          onBlocked: (line) => {
            logPermissionBlock(line);
            if (mode === NORMAL) addSystem(line).catch(() => {});
          },
        });
        const botPurpose = BotModel.purpose('Group', bot.name, bot.model || '');
        const botEps = BotModel.resolve(eps, bot.model || '');
        const allowPolicy = allowPolicyFor(bot, botEps);
        if (allowPolicy.stopped) {
          if (mode === NORMAL) await addSystem(allowPolicy.stopped).catch(() => {});
          return null;
        }
        let groupAllowLine = [allowPolicy.droppedNote, allowPolicy.usedFallback ? allowPolicy.line : ''].filter(Boolean).join('\n');
        const out = await Agent.run({
          endpoints: allowPolicy.endpoints, system, history: [{ role: 'user', content: incoming, attachments: [] }], tools: runner,
          maxSteps: 8, purpose: botPurpose, chatImpl: modelChatHealth, signal: opts.signal,
          allow: allowObjectFor(bot),
          onAllowlistFallback: (line) => { if (line && !groupAllowLine.includes(line)) groupAllowLine = groupAllowLine ? groupAllowLine + '\n' + line : line; },
          onModelUsed: (ep) => rememberModelUsed(bot.id, ep),
          onActionRetry: (ep) => { if (mode === NORMAL && ep) modelHealth.recordActionRetry(ep, botPurpose); },
          onStepStart: (label) => { if (mode === NORMAL) sendEvent({ type: 'groupThinking', threadId: tid, botId: Number(bot.id), name: bot.name, color: bot.color || 'blue', label: String(label || '').slice(0, 50) }); },
          onStepEnd: () => {},
          onModelSwitch: (line) => {
            if (mode === NORMAL) {
              sendEvent({ type: 'groupThinking', threadId: tid, botId: Number(bot.id), name: bot.name, color: bot.color || 'blue', label: String(line || '').slice(0, 80) });
              // Say so in the chat as well as Last calls.
              addSystem(line).catch(() => {});
            }
          },
        });
        let reply = String(out || '').trim();
        if (!reply) return null;
        if (groupAllowLine && !reply.includes(groupAllowLine.split('\n')[0])) reply = groupAllowLine + '\n\n' + reply;
        return { reply, shown: reply };
      } catch (e) {
        if (e && (e.name === 'AbortError' || signal.aborted)) return null;
        if (mode === NORMAL) await addSystem(Fallback.finalLine(bot.name, e && e.message ? e.message : 'unknown error'));
        return null;
      } finally {
        sendEvent({ type: 'groupThinking', threadId: tid, botId: null });
      }
    };
    const addBubble = async (bot, shown) => {
      await addMessageEvent({ botId: Number(bot.id), senderName: bot.name, color: bot.color || 'blue', text: shown, isUser: false });
    };
    const remember = async (bot, reply) => {
      try {
        const botMemory = new Memory.MemoryService(store, { incognito: () => mode === ABLITERATED, botId: Number(bot.id), channelId: () => channelState.activeChannelId });
        botMemory.remember(`In group "${group.name}" I said: ` + String(reply).replace(/\s+/g, ' ').slice(0, 120), 'group');
        syncService.requestSync();
      } catch (e) { /* memory note is best effort */ }
    };
    const teamCheck = Groups.isTeamCheckTurn(clean, plan, lead);
    if (teamCheck) {
      const others = bots.filter((b) => Number(b.id) !== Number(lead.id)).slice(0, Groups.GroupRules.MAX_ANSWERS - 1);
      const skipped = bots.filter((b) => Number(b.id) !== Number(lead.id)).slice(Groups.GroupRules.MAX_ANSWERS - 1);
      const guard = new Groups.GroupLoopGuard(Groups.GroupRules.MAX_ANSWERS, 0);
      guard.queueInitial(others.map((b) => b.id));
      await Groups.runTeamCheck({ lead, text: clean, bots, guard, otherTargets: others, skipped, threadName: group.name, askBot, addSystem, addBubble, remember });
    } else {
      await Groups.runRound({ text: clean, plan, bots, threadName: group.name, askBot, addSystem, addBubble, remember });
    }
  } catch (e) {
    if (mode === NORMAL) await addSystem(Fallback.finalLine(null, e && e.message ? e.message : 'unknown error'));
  } finally {
    busy = false;
    abort = null;
    sendEvent({ type: 'groupThinking', threadId: tid, botId: null });
    sendEvent({ type: 'groupBusy', threadId: tid, busy: false });
    sendEvent({ type: 'groupDone', threadId: tid });
    syncService.requestSync();
  }
  return { ok: true, threadId: tid, messages: syncService.groupMessages(tid) };
}

async function runScheduledCheckin() {
  if (mode !== NORMAL || busy || updating) return;
  if (leadBotPaused()) return;
  const cfg = syncService.checkinGet();
  if (!Groups.LeadCheckinRules.canRun(false, cfg.enabled)) return;
  const now = Date.now();
  if (!Groups.LeadCheckinRules.shouldFire(cfg, now, lastGroupCheckKey)) return;
  lastGroupCheckKey = Groups.LeadCheckinRules.dayKey(now);
  const out = await syncService.postCheckinNow({ hour: cfg.hour, minute: cfg.minute, threadId: cfg.threadId });
  if (out && out.ok) {
    sendEvent({ type: 'groupsUpdated' });
    sendEvent({ type: 'toast', text: out.message });
    sendEvent({ type: 'groupDone', threadId: out.threadId });
  }
}

function startGroupCheckTimer() {
  if (groupCheckTimer) clearInterval(groupCheckTimer);
  groupCheckTimer = setInterval(() => { runScheduledCheckin().catch(() => {}); }, 20000);
}

// ---- Piece 72: saved teams, team rules, team run, history and .rookpack settings ----
let runningTeamId = null;
let teamAbort = null;

function teamBotsRaw(db) {
  return (Array.isArray(db.bots) ? db.bots : []).filter((b) => b && !b.archived);
}

function teamMembersOf(db, team) {
  return ((team && team.botIds) || []).map((id) => (db.bots || []).find((b) => Number(b.id) === Number(id))).filter((b) => b && !b.archived);
}

function teamPublicBot(bot) {
  return { id: Number(bot.id), name: String(bot.name || 'Bot'), job: String(bot.job || ''), color: String(bot.color || 'blue'), archived: !!bot.archived, model: String(bot.model || '') };
}

function teamPublicRecord(db, team) {
  const members = teamMembersOf(db, team);
  const bots = members.map(teamPublicBot);
  const lead = Teams.selectLead(team, bots);
  const rules = Teams.normalizeRules(team.rules, bots);
  const runs = Teams.historyRows(db.teamRuns || [], team.id, 5).map(Teams.historyEntry);
  return {
    id: Number(team.id), name: String(team.name || 'Team'), botIds: (team.botIds || []).map(Number),
    handoff: String(team.handoff || ''), createdAt: Number(team.createdAt) || 0, updatedAt: Number(team.updatedAt) || 0,
    leadId: lead ? Number(lead.id) : null, leadName: lead ? String(lead.name || 'Bot') : '',
    rules, bots: members.map((b) => ({
      ...teamPublicBot(b), role: Teams.roleOf(b),
      model: Teams.modelFor(rules, b), modelSet: String((rules.models || {})[String(b.id)] || ''),
      allowedApps: Teams.allowedAppsFor(rules, b), isLead: !!lead && Number(lead.id) === Number(b.id),
    })),
    history: runs,
  };
}

function teamsState() {
  if (mode === ABLITERATED) {
    return { ok: true, off: true, line: Teams.OFF_LINE, body: Teams.OFF_BODY, teams: [], bots: [], apps: [], maxBots: 0, minBots: 2, maxStepLimit: Teams.MAX_STEP_LIMIT, defaultStepLimit: Teams.DEFAULT_STEP_LIMIT };
  }
  const db = store.load();
  const bots = teamBotsRaw(db).map(teamPublicBot).sort((a, b) => (a.id === 1 ? -1 : 0) - (b.id === 1 ? -1 : 0) || a.name.localeCompare(b.name));
  const teams = (Array.isArray(db.teams) ? db.teams : []).slice()
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0) || Number(b.id) - Number(a.id))
    .map((t) => teamPublicRecord(db, t));
  return {
    ok: true, off: false, teams, bots, apps: Permissions.APPS.map((a) => ({ key: a.key, label: a.label, help: a.help || '' })),
    maxBots: Teams.MAX_BOTS, minBots: Teams.MIN_BOTS, maxStepLimit: Teams.MAX_STEP_LIMIT, defaultStepLimit: Teams.DEFAULT_STEP_LIMIT,
  };
}

function teamChatPublic(db, team) {
  const pub = teamPublicRecord(db, team);
  const messages = (Array.isArray(db.teamMessages) ? db.teamMessages : [])
    .filter((m) => Number(m.teamId) === Number(team.id)).slice().sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
  return { ok: true, off: false, team: pub, bots: pub.bots, leadId: pub.leadId, messages, history: pub.history };
}

function teamChatState(teamId) {
  if (mode === ABLITERATED) return { ok: true, off: true, line: Teams.OFF_LINE, body: Teams.OFF_BODY };
  const db = store.load();
  const team = (Array.isArray(db.teams) ? db.teams : []).find((t) => Number(t.id) === Number(teamId));
  if (!team) return { ok: false, error: 'That team was not found.' };
  return teamChatPublic(db, team);
}

function saveTeamRecord(db, payload, existing = null) {
  const now = Date.now();
  const name = String(payload.name != null ? payload.name : (existing ? existing.name : '')).trim();
  const botIds = [...new Set((Array.isArray(payload.botIds) ? payload.botIds : (existing ? existing.botIds : [])).map(Number).filter((x) => Number.isFinite(x) && x > 0))];
  const err = Teams.validateTeam(name, botIds, db.bots || [], mode === ABLITERATED);
  if (err) return { ok: false, error: err };
  const members = botIds.map((id) => (db.bots || []).find((b) => Number(b.id) === id)).filter(Boolean);
  let leadId = payload.leadId != null ? Number(payload.leadId) : (existing ? Number(existing.leadId) : -1);
  if (!botIds.includes(leadId)) leadId = members.find((b) => Number(b.id) === 1) ? 1 : Number(botIds[0]);
  const leadErr = Teams.validateLead({ botIds }, leadId, db.bots || []);
  if (leadErr) return { ok: false, error: leadErr };
  const rules = Teams.normalizeRules(payload.rules != null ? payload.rules : (existing ? existing.rules : {}), members);
  const handoff = String(payload.handoff != null ? payload.handoff : (existing ? existing.handoff : '')).trim().slice(0, 1000);
  if (!existing) {
    if (!Array.isArray(db.teams)) db.teams = [];
    const rec = { id: store.nextId(db.teams, 'teams'), name, botIds, leadId, rules, handoff, createdAt: now, updatedAt: now };
    db.teams.push(rec);
    return { ok: true, team: rec, message: `Created team ${name}. Lead: ${leadName(db, rec)}.` };
  }
  existing.name = name;
  existing.botIds = botIds;
  existing.leadId = leadId;
  existing.rules = rules;
  existing.handoff = handoff;
  existing.updatedAt = now;
  return { ok: true, team: existing, message: `Saved team ${name}. Lead: ${leadName(db, existing)}.` };
}

function leadName(db, team) {
  const lead = Teams.selectLead(team, teamMembersOf(db, team).map(teamPublicBot));
  return lead ? lead.name : 'Rook';
}

async function addTeamMessage(teamId, opts) {
  if (mode === ABLITERATED) return null;
  let saved = null;
  await syncService.applyLocal(() => {
    if (mode === ABLITERATED) return;
    const db = store.load();
    if (!Array.isArray(db.teamMessages)) db.teamMessages = [];
    const rec = {
      id: store.nextId(db.teamMessages, 'teamMessages'), teamId: Number(teamId), botId: Number(opts.botId) || 0,
      senderName: String(opts.senderName || ''), color: String(opts.color || 'blue'), text: String(opts.text || ''),
      isUser: !!opts.isUser, kind: String(opts.kind || 'text'), createdAt: Date.now(),
    };
    if (opts.table && Array.isArray(opts.table)) rec.table = opts.table.map((r) => ({ bot: String(r.bot || ''), step: String(r.step || ''), result: String(r.result || ''), status: r.status === 'skipped' ? 'skipped' : 'done' }));
    db.teamMessages.push(rec);
    store.save();
    saved = rec;
  });
  return saved;
}

const TEAM_SELF_APPROVING = ['gmail_send', 'mail_send', 'send_sms', 'request_payment', 'stripe_payment_link', 'stripe_refund', 'payment_use', 'payment_handoff', 'booking_confirm', 'vault_use', ...Connections.TOOL_NAMES];

async function teamAskBot(team, rules, bot, prompt, eps, signal, onStep) {
  const overlay = Teams.overlayBot(bot, rules);
  const botMemory = new Memory.MemoryService(store, { incognito: () => mode === ABLITERATED, botId: Number(bot.id), channelId: () => channelState.activeChannelId });
  botMemory.permissionBot = () => overlay;
  const skills = typeof botMemory.listSkills === 'function' ? botMemory.listSkills() : [];
  const others = teamMembersOf(store.load(), team).filter((b) => Number(b.id) !== Number(bot.id)).map(teamPublicBot);
  const system = Prompt.groupSystem(overlay, botMemory.promptBlock(prompt), skills, others, 0, '', { maxAnswers: 1, maxHandoffs: 0 });
  const approve = async (details = {}) => {
    const tool = String(details.tool || details.action || '').trim();
    const ctx = { botId: Number(bot.id), botName: String(bot.name || 'Bot'), chat: `Team: ${String(team.name || 'Team').slice(0, 60)}` };
    if (Teams.requiresApproval(rules, tool)) return approvalInbox.ask(details, ctx);
    return askApproval(details.action || tool, details, ctx);
  };
  const preApproval = async (name, args) => {
    if (!Teams.requiresApproval(rules, name)) return null;
    if (TEAM_SELF_APPROVING.includes(name)) return null;
    const argText = Teams.oneLine(JSON.stringify(args || {}), 200);
    return { needs: true, details: { action: name, tool: name, title: `Team: ${String(team.name || 'Team')}`, asked: `${bot.name} wants to use ${name}`, detail: argText || 'Team rule requires an approval card.', extra: '', target: argText } };
  };
  const runner = new Tools.ToolRunner({
    memory: botMemory, files, readers: Readers, keys, ownEmail, connections, timers: timerService, alarms: alarmService, team, agentName: bot.name, depth: 1,
    approve, web: webBrowser,
    onFileMade: (file) => { let bytes = 0; try { bytes = fs.statSync(file).size; } catch (e) { /* size optional */ } sendEvent({ type: 'file', name: path.basename(file), path: file, bytes }); },
    libraryAdd: (item) => syncService.recordLibraryItem(item),
    vault: vaultTool, payment: paymentTool,
    onBlocked: (line) => { logPermissionBlock(line); if (mode === NORMAL) onStep(line).catch(() => {}); },
  });
  runner.preApproval = preApproval;
  const model = Teams.modelFor(rules, bot) || overlay.model || '';
  const botEps = BotModel.resolve(eps, model);
  // Piece 80: each team member runs inside its own allowlist; never a shared helper with more reach.
  const allowPolicy = allowPolicyFor(overlay, botEps);
  if (allowPolicy.stopped) return allowPolicy.stopped;
  let teamAllowLine = [allowPolicy.droppedNote, allowPolicy.usedFallback ? allowPolicy.line : ''].filter(Boolean).join('\n');
  const ctl = new AbortController();
  let timedOut = false;
  let timer = null;
  if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', () => ctl.abort(), { once: true }); }
  const timeout = new Promise((resolve) => { timer = setTimeout(() => { timedOut = true; ctl.abort(); resolve(null); }, Groups.GroupRules.BOT_TIMEOUT_MS); });
  try {
    const work = Promise.resolve().then(() => Agent.run({
      endpoints: allowPolicy.endpoints, system, history: [{ role: 'user', content: prompt, attachments: [] }], tools: runner,
      maxSteps: Teams.stepLimit(rules), purpose: BotModel.purpose('Team', bot.name, model || ''), chatImpl: modelChatHealth, signal: ctl.signal,
      allow: allowObjectFor(overlay),
      onAllowlistFallback: (line) => { if (line && !teamAllowLine.includes(line)) teamAllowLine = teamAllowLine ? teamAllowLine + '\n' + line : line; },
      onModelUsed: (ep) => rememberModelUsed(bot.id, ep),
      onStepStart: (label) => { if (mode === NORMAL) sendEvent({ type: 'teamThinking', teamId: Number(team.id), botId: Number(bot.id), name: bot.name, color: bot.color || 'blue', label: String(label || '').slice(0, 50) }); },
      onStepEnd: () => {},
      onActionRetry: (ep) => { if (mode === NORMAL && ep) modelHealth.recordActionRetry(ep, 'Team'); },
      onModelSwitch: (line) => { if (mode === NORMAL) onStep(line).catch(() => {}); },
    }));
    const out = await Promise.race([work, timeout]);
    if (timedOut || out == null) return null;
    let reply = String(out || '').trim();
    if (!reply) return null;
    if (teamAllowLine && !reply.includes(teamAllowLine.split('\n')[0])) reply = teamAllowLine + '\n\n' + reply;
    return reply || null;
  } catch (e) {
    if (e && (e.name === 'AbortError' || signal && signal.aborted)) return null;
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    sendEvent({ type: 'teamThinking', teamId: Number(team.id), botId: null });
  }
}

async function runTeamGoal(teamId, goal) {
  if (mode !== NORMAL) return { ok: false, error: 'Teams: off. Abliterated mode has no teams.' };
  if (busy || updating || runningTeamId != null) return { ok: false, error: 'Wait for the current task to finish first.' };
  const clean = String(goal || '').trim();
  if (!clean) return { ok: true, messages: (teamChatState(teamId) || {}).messages || [] };
  const db0 = store.load();
  const team = (Array.isArray(db0.teams) ? db0.teams : []).find((t) => Number(t.id) === Number(teamId));
  if (!team) return { ok: false, error: 'That team was not found.' };
  const members = teamMembersOf(db0, team);
  const tid = Number(team.id);
  const addMessageEvent = async (opts) => {
    const msg = await addTeamMessage(tid, opts);
    if (msg) sendEvent({ type: 'teamMessage', teamId: tid, message: msg });
    return msg;
  };
  const addSystem = (line) => addMessageEvent({ botId: 0, senderName: '', color: '', text: String(line), isUser: false, kind: 'system' });
  if (members.length < Teams.MIN_BOTS) {
    await addSystem(`This team needs at least ${Teams.MIN_BOTS} active bots. Open Teams and add another bot.`);
    return { ok: true, teamId: tid, messages: (teamChatState(tid) || {}).messages || [] };
  }
  const eps = endpointsFor(false);
  await addMessageEvent({ botId: 0, senderName: 'You', color: '', text: clean, isUser: true });
  if (!eps.length) {
    await addSystem('This build has no built-in model key, so the team cannot run.');
    return { ok: true, teamId: tid, messages: (teamChatState(tid) || {}).messages || [] };
  }
  busy = true; runningTeamId = tid; teamAbort = new AbortController();
  const signal = teamAbort.signal;
  sendEvent({ type: 'teamBusy', teamId: tid, busy: true });
  const rules = Teams.normalizeRules(team.rules, members.map(teamPublicBot));
  try {
    const run = await Teams.runTeamRun({
      team, bots: members, goal: clean, rules,
      askLead: async (bot, prompt, modeName) => {
        sendEvent({ type: 'teamThinking', teamId: tid, botId: Number(bot.id), name: bot.name, color: bot.color || 'blue', label: modeName === 'plan' ? 'planning the steps' : 'writing the answer' });
        return teamAskBot(team, rules, bot, prompt, eps, signal, addSystem);
      },
      askStep: async (bot, step, teamGoal) => {
        sendEvent({ type: 'teamThinking', teamId: tid, botId: Number(bot.id), name: bot.name, color: bot.color || 'blue', label: `working on: ${Teams.oneLine(step.step, 40)}` });
        return teamAskBot(team, rules, bot, Teams.stepPrompt(bot, step.step, teamGoal), eps, signal, addSystem);
      },
      addSystem,
      addBubble: async (name, color, text) => {
        const mem = teamMembersOf(store.load(), team).find((b) => String(b.name) === String(name));
        await addMessageEvent({ botId: mem ? Number(mem.id) : 0, senderName: name, color, text, isUser: false, kind: 'text' });
      },
    });
    await addMessageEvent({ botId: 0, senderName: '', color: '', text: 'Who did what', isUser: false, kind: 'table', table: run.table });
    let savedRun = null;
    await syncService.applyLocal(() => {
      if (mode === ABLITERATED) return;
      const db = store.load();
      if (!Array.isArray(db.teamRuns)) db.teamRuns = [];
      savedRun = { id: store.nextId(db.teamRuns, 'teamRuns'), ...run };
      db.teamRuns.push(savedRun);
      store.save();
    });
    sendEvent({ type: 'teamRunDone', teamId: tid, run: savedRun });
    sendEvent({ type: 'teamsUpdated' });
  } catch (e) {
    if (mode === NORMAL) await addSystem(Fallback.finalLine(null, e && e.message ? e.message : 'unknown error'));
  } finally {
    busy = false; runningTeamId = null; teamAbort = null;
    sendEvent({ type: 'teamThinking', teamId: tid, botId: null });
    sendEvent({ type: 'teamBusy', teamId: tid, busy: false });
  }
  return { ok: true, teamId: tid, messages: (teamChatState(tid) || {}).messages || [] };
}

function teamPackFor(db, team) {
  const members = teamMembersOf(db, team);
  const lead = Teams.selectLead(team, members.map(teamPublicBot));
  const handoff = String(team.handoff || '').trim() || `Lead ${lead ? lead.name : 'Rook'} splits the goal into steps and hands them to the team.`;
  return Marketplace.buildTeamPack({
    name: team.name, handoff,
    members: members.map((bot) => ({ bot, skills: marketplaceSkillsFor(db, bot.id), routines: marketplaceRoutinesFor(db, bot.id) })),
    settings: Teams.settingsForPack(team, db.bots || []),
  });
}

async function commitTeamPackText(packText, sourceLabel = 'team pack') {
  if (mode === ABLITERATED) return { ok: false, error: Marketplace.ABLITERATED_BODY };
  if (!packText) return { ok: false, error: 'That pack is empty.' };
  const db = store.load();
  const res = Marketplace.parsePack(packText, db.bots || []);
  if (!res.ok) return { ok: false, error: res.error, field: res.field, refused: !!res.refused };
  if (res.kind !== 'team') return { ok: false, error: 'That file is a bot pack, not a team pack.' };
  const now = Date.now();
  const added = [];
  const memberIds = [];
  for (const pb of res.bots) {
    let existing = (db.bots || []).find((b) => b && !b.archived && String(b.name || '').toLowerCase() === String(pb.name || '').toLowerCase());
    if (!existing) {
      const targetName = Marketplace.uniquePackName(pb.name, db.bots || []);
      const rec = Marketplace.recordFromPackBot(pb, targetName, now);
      const id = db.bots.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;
      const bot = { id, ...rec.bot };
      db.bots.push(bot);
      added.push({ id, name: targetName, originalName: pb.name, skills: rec.skills.length, routines: rec.routines.length });
      for (const s of rec.skills) db.skills.push({ id: store.nextId(db.skills, 'skills'), botId: id, name: s.name, whenToUse: s.whenToUse, steps: s.steps, createdAt: now, updatedAt: now });
      for (const r of rec.routines) db.routines.push({ id: store.nextId(db.routines, 'routines'), botId: id, ...r, nextRunAt: 0, lastSnapshot: '', lastTriggerAt: 0, createdAt: now });
      existing = bot;
    }
    if (existing && !memberIds.includes(Number(existing.id))) memberIds.push(Number(existing.id));
  }
  if (memberIds.length < Teams.MIN_BOTS) return { ok: false, error: `A team pack needs ${Teams.MIN_BOTS} to ${Teams.MAX_BOTS} bots.` };
  const members = memberIds.map((id) => db.bots.find((b) => Number(b.id) === id)).filter(Boolean);
  const existingTeam = (Array.isArray(db.teams) ? db.teams : []).find((t) => String(t.name || '').toLowerCase() === String(res.teamName || '').toLowerCase());
  const applied = Teams.applySettings(res.settings, members);
  let leadId = applied.leadId;
  if (!memberIds.includes(Number(leadId))) leadId = memberIds.includes(1) ? 1 : memberIds[0];
  let team = existingTeam || null;
  if (!team) {
    if (!Array.isArray(db.teams)) db.teams = [];
    team = { id: store.nextId(db.teams, 'teams'), name: res.teamName, botIds: memberIds, leadId, rules: applied.rules, handoff: res.handoff, createdAt: now, updatedAt: now };
    db.teams.push(team);
  } else {
    team.botIds = memberIds; team.leadId = leadId; team.rules = applied.rules; team.handoff = res.handoff; team.updatedAt = now;
  }
  marketplaceStore.recordAdded({ kind: 'team', name: team.name, source: sourceLabel, botNames: members.map((b) => b.name), at: now });
  store.save();
  syncService.requestSync();
  sendEvent({ type: 'botsUpdated' });
  sendEvent({ type: 'teamsUpdated' });
  const importedSettings = res.settings ? ` Lead: ${leadName(db, team)}. Rules: ${applied.rules.stepLimit} steps.` : '';
  return { ok: true, added, team: teamPublicRecord(db, team), kind: 'team', message: `Imported team ${team.name} with ${memberIds.length} bots.${importedSettings} ${Marketplace.NO_SECRETS_LINE}` };
}

// Piece 74: chat sessions and bot section/pin/hide/order state for the window.
function chatsPayload(opts = {}) {
  if (mode === ABLITERATED) return { ok: true, incognito: true, sessions: [], activeSessionId: 0, botSections: [] };
  const db = store.load();
  const bots = Array.isArray(db.bots) ? db.bots : [];
  const botId = Number(opts.botId) || 0;
  const channelId = channelState.activeChannelId;
  const includeHidden = !!opts.includeHidden;
  const sessionsOut = (HasSessions(db) ? db.sessions : [])
    .filter((s) => (Number(s.channelId) || Channels.DEFAULT_ID) === channelId && (!botId || Number(s.botId) === botId) && (includeHidden || !s.hidden))
    .map((s) => {
      const bot = bots.find((b) => Number(b.id) === Number(s.botId)) || { name: 'Rook', color: 'blue' };
      const msgs = db.messages.filter((m) => Number(m.sessionId) === Number(s.id)).sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || a.id - b.id);
      const last = msgs[msgs.length - 1];
      return {
        id: Number(s.id), botId: Number(s.botId) || 1, channelId: Number(s.channelId) || Channels.DEFAULT_ID, botName: bot.name || 'Bot', botColor: bot.color || 'blue',
        title: s.title || 'New chat', pinned: !!s.pinned, hidden: !!s.hidden, unread: Math.max(0, Math.trunc(Number(s.unread) || 0)),
        createdAt: Number(s.createdAt) || 0, updatedAt: Number(s.updatedAt) || Number(s.createdAt) || 0,
        lastLine: last ? ChatOrg.oneLine(last.content, 90) : 'No messages yet.', lastAt: last ? Number(last.createdAt) || 0 : Number(s.updatedAt) || 0,
        count: msgs.length,
      };
    });
  return {
    ok: true, incognito: false, sessions: sessionsOut, activeSessionId: mainSessionId, activeChannelId: channelId,
    botSections: Array.isArray(db.botSections) && db.botSections.length ? db.botSections : ChatOrg.DEFAULT_SECTIONS,
  };
}

// Piece 85: channels list and switch. Abliterated returns off and never reads a channel.
function channelsPayload() {
  if (mode === ABLITERATED) {
    return { ok: true, off: true, channels: [], activeChannelId: 0, visibilityLine: Channels.VISIBILITY_LINE, abliteratedLine: Channels.ABL_OFF, syncNote: Channels.SYNC_NOTE };
  }
  const rows = memory.channels();
  const active = rows.find((c) => c.id === channelState.activeChannelId) || rows.find((c) => c.id === Channels.DEFAULT_ID) || rows[0] || null;
  if (active && active.id !== channelState.activeChannelId) {
    channelState.activeChannelId = active.id;
    store.load().activeChannelId = active.id;
    store.save();
  }
  return { ok: true, off: false, channels: rows, activeChannelId: channelState.activeChannelId, visibilityLine: Channels.VISIBILITY_LINE, syncNote: Channels.SYNC_NOTE };
}
function switchChannelState(id) {
  const ch = memory.channel(id);
  if (!ch) return { ok: false, error: 'That channel is gone.' };
  memory.touchChannel(ch.id);
  const db = store.load();
  db.activeChannelId = ch.id;
  store.save();
  channelState.activeChannelId = ch.id;
  mainSessionId = 0;
  ensureMainSession();
  loadNormalSession();
  sendEvent({ type: 'chatSessionsUpdated' });
  sendEvent({ type: 'channelsUpdated', channels: channelsPayload() });
  return { ok: true, channel: ch, ...channelsPayload(), ...chatsPayload({ includeHidden: true }), chat: displayItems(), activeSessionId: mainSessionId };
}
function HasSessions(db) { return Array.isArray(db.sessions); }

function registerIpc() {
  ipcMain.handle('rook:init', () => state());
  ipcMain.on('rook:browserGuest', (e, id) => { webBrowser.attachGuest(id); });
  ipcMain.on('rook:browserSignInDone', () => { webBrowser.signInDone(); });

  // Piece 68: My details, payment card, bookings and payments.
  ipcMain.handle('rook:myDetailsGet', () => {
    const off = mode === ABLITERATED;
    return { ok: true, off, details: memory.myDetails(), rules: { title: Bookings.BookingRules.MY_DETAILS_TITLE, help: Bookings.BookingRules.MY_DETAILS_HELP, abliterated: Bookings.BookingRules.ABL_OFF, abliteratedBody: Bookings.BookingRules.ABL_OFF_BODY } };
  });
  ipcMain.handle('rook:myDetailsSave', (e, payload) => {
    if (mode === ABLITERATED) return { ok: false, error: Bookings.BookingRules.ABL_OFF_BODY };
    const r = memory.saveMyDetails(payload || {});
    if (r.ok) { syncService.requestSync(); sendEvent({ type: 'bookingsUpdated' }); }
    return r;
  });
  ipcMain.handle('rook:paymentCardGet', () => {
    const off = mode === ABLITERATED;
    const available = paymentCardStore.available();
    return { ok: true, off, available, card: off ? null : paymentCardStore.publicCard(), rules: {
      title: Bookings.BookingRules.PAYMENT_TITLE, help: Bookings.BookingRules.PAYMENT_HELP,
      abliterated: Bookings.BookingRules.PAYMENT_OFF, abliteratedBody: Bookings.BookingRules.PAYMENT_OFF_BODY,
      save: Bookings.BookingRules.PAYMENT_SAVE, saved: Bookings.BookingRules.PAYMENT_SAVED,
      noCard: Bookings.BookingRules.PAYMENT_NO_CARD,
      unavailable: 'Payment card encryption is unavailable on this machine. Nothing was stored.',
    } };
  });
  ipcMain.handle('rook:paymentCardSave', (e, payload) => {
    if (mode === ABLITERATED) return { ok: false, error: Bookings.BookingRules.PAYMENT_OFF_BODY };
    const r = paymentCardStore.set(payload || {});
    if (r.ok) { syncService.requestSync(); sendEvent({ type: 'bookingsUpdated' }); }
    return r;
  });
  ipcMain.handle('rook:paymentCardClear', () => {
    if (mode === ABLITERATED) return { ok: false, error: Bookings.BookingRules.PAYMENT_OFF_BODY };
    const r = paymentCardStore.clear();
    syncService.requestSync(); sendEvent({ type: 'bookingsUpdated' });
    return r;
  });
  ipcMain.handle('rook:bookingsGet', () => {
    const off = mode === ABLITERATED;
    return { ok: true, off, bookings: memory.bookings(), payments: memory.payments(), rules: {
      title: Bookings.BookingRules.BOOKINGS_TITLE, lead: Bookings.BookingRules.BOOKINGS_LEAD,
      empty: Bookings.BookingRules.BOOKINGS_EMPTY, cancel: Bookings.BookingRules.CANCEL_BOOKING,
      paymentsTitle: Bookings.BookingRules.PAYMENTS_TITLE, paymentsLead: Bookings.BookingRules.PAYMENTS_LEAD,
      paymentsEmpty: Bookings.BookingRules.PAYMENTS_EMPTY, abliterated: Bookings.BookingRules.ABL_OFF,
      abliteratedBody: Bookings.BookingRules.ABL_OFF_BODY, opened: Bookings.BookingRules.CANCEL_OPENED,
    } };
  });
  ipcMain.handle('rook:bookingCancel', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Bookings.BookingRules.ABL_OFF_BODY };
    const b = memory.bookings().find((x) => Number(x.id) === Number(id));
    if (!b) return { ok: false, error: 'That booking was not found.' };
    if (!b.pageUrl) return { ok: false, error: 'That booking has no page address.' };
    const opened = await webBrowser.open(b.pageUrl);
    if (!opened || !opened.ok) return { ok: false, error: (opened && opened.text) || 'Could not open the booking page.' };
    webBrowser.setStatus('page open', 'cancel this booking');
    webBrowser.waitForHandoff(Bookings.BookingRules.CANCEL_HANDOFF, b.id);
    return { ok: true, id: b.id, message: Bookings.BookingRules.CANCEL_OPENED };
  });
  ipcMain.on('rook:browserTakeover', (e, on) => { webBrowser.setInteractive(!!on); });

  ipcMain.handle('rook:setMode', (e, { mode: wanted }) => {
    const next = wanted === ABLITERATED ? ABLITERATED : NORMAL;
    if (next === mode) return { ok: true, ...state() };
    if (busy) return { ok: false, error: 'Wait for the current task to finish first.' };
    if (next === ABLITERATED && runQueue.active().length > 0) return { ok: false, error: 'Wait for the background run to finish first.' };
    if (next === ABLITERATED && mode === ABLITERATED) return { ok: true, ...state() };
    const leaving = mode === ABLITERATED;
    const hadTemp = leaving && files.hasTempFiles();
    if (next === ABLITERATED) {
      // Abliterated never controls the laptop: close any approval card and stop a running order.
      routineRecordingClear();
      mode = next;
      vaultSession.lock();
      vaultClipboard.clearNow();
      closeApprovals();
      controlService.onAbliterated();
      files.wipeTemp();
      whatsNew = { ...whatsNew, show: false };
      update = { ...update, available: false, phase: update.phase === 'skipped' ? 'skipped' : 'idle' };
    } else {
      mode = next;
    }
    if (leaving) {
      sessions[ABLITERATED] = [];
      files.wipeTemp();
    }
    // Abliterated never fires or arms timers; leaving it re-arms and fires anything due.
    timerService.onModeChange(next === NORMAL);
    alarmService.onModeChange(next === NORMAL);
    if (next === NORMAL) { triggerService.syncListener().catch(() => {}); setTimeout(() => { try { drainTriggerRuns(); } catch (e) { /* ignore */ } }, 0); }
    else { triggerService.stopListener().catch(() => {}); }
    if (next === NORMAL) {
      maybeCheckForUpdate('mode');
      if (ownEmail) ownEmail.ensureInbox().catch(() => {});
    }
    return { ok: true, wipedTemp: hadTemp && next === NORMAL, ...state() };
  });

  // Piece 74: named chat sessions, delete keeps memory, and bot sidebar organisation.
  ipcMain.handle('rook:channelsGet', () => channelsPayload());
  // Piece 87: recorded routines, channel scoped. Abliterated reads and writes nothing.
  ipcMain.handle('rook:recordingStart', () => routineRecordingStart());
  ipcMain.handle('rook:recordingStop', () => routineRecordingStop());
  ipcMain.handle('rook:recordingStatus', () => routineRecordingStatus());
  ipcMain.handle('rook:routinesList', (e, { botId } = {}) => {
    if (mode === ABLITERATED) return { ok: true, off: true, line: Routines.ABL_OFF, routines: [], rules: { honestLimit: Routines.HONEST_LIMIT, approvalNote: Routines.APPROVAL_NOTE } };
    const b = Number(botId) || 1;
    const ch = currentChannelId() || Channels.DEFAULT_ID;
    const routines = Routines.listChannelRoutines(store.load().taughtRoutines, { botId: b, channelId: ch });
    const channel = (store.load().channels || []).find((c) => Number(c.id) === Number(ch)) || { id: ch, name: Channels.DEFAULT_NAME };
    return { ok: true, off: false, botId: b, channelId: ch, channel, routines, rules: { honestLimit: Routines.HONEST_LIMIT, approvalNote: Routines.APPROVAL_NOTE } };
  });
  ipcMain.handle('rook:routineSave', (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Routines.ABL_OFF };
    const b = Number(payload.botId) || 1;
    const wantCh = Number(payload.channelId) || 0;
    const dbCh = store.load();
    const ch = wantCh && (Array.isArray(dbCh.channels) ? dbCh.channels : []).some((c) => Number(c.id) === wantCh) ? wantCh : (currentChannelId() || Channels.DEFAULT_ID);
    const r = memory.saveRoutine({ name: payload.name, description: payload.description || '', steps: payload.steps || [], botId: b, channelId: ch });
    if (r.ok) { syncService.requestSync(); sendEvent({ type: 'routinesUpdated' }); }
    return r;
  });
  ipcMain.handle('rook:routineUpdate', (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Routines.ABL_OFF };
    const r = memory.updateRoutine(Number(payload.id), payload || {});
    if (r.ok) { syncService.requestSync(); sendEvent({ type: 'routinesUpdated' }); }
    return r;
  });
  ipcMain.handle('rook:routineDelete', (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Routines.ABL_OFF };
    const r = memory.deleteRoutine(Number(id));
    if (r.ok) { syncService.requestSync(); sendEvent({ type: 'routinesUpdated' }); }
    return r;
  });
  ipcMain.handle('rook:routineReplay', async (e, { id, inputs } = {}) => {
    return replayTaughtRoutine({ id, inputs: inputs || {}, botId: 1, channelId: currentChannelId() || Channels.DEFAULT_ID });
  });
  ipcMain.handle('rook:channelCreate', (e, { name, instructions } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Channels.ABL_OFF };
    const r = memory.createChannel(name, instructions || '');
    if (!r.ok) return { ...r, ...channelsPayload() };
    sendEvent({ type: 'channelsUpdated', channels: channelsPayload() });
    return { ok: true, channel: r.channel, ...channelsPayload() };
  });
  ipcMain.handle('rook:channelUpdate', (e, { id, name, instructions } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Channels.ABL_OFF };
    const r = memory.updateChannel(Number(id), name, instructions || '');
    if (!r.ok) return { ...r, ...channelsPayload() };
    sendEvent({ type: 'channelsUpdated', channels: channelsPayload() });
    return { ok: true, channel: r.channel, ...channelsPayload() };
  });
  ipcMain.handle('rook:channelSwitch', (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Channels.ABL_OFF };
    if (busy) return { ok: false, error: 'Wait for the current task to finish first.' };
    routineRecordingClear();
    return switchChannelState(Number(id));
  });
  ipcMain.handle('rook:chatsList', (e, opts = {}) => chatsPayload(opts || {}));
  ipcMain.handle('rook:chatNew', (e, { botId } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Chats are off in Abliterated mode.' };
    const bid = Number(botId) || 1;
    const bot = (store.load().bots || []).find((b) => Number(b.id) === bid);
    if (!bot) return { ok: false, error: 'That bot no longer exists.' };
    const saved = memory.createSession(bid, 'New chat');
    if (!saved) return { ok: false, error: 'Could not start a new chat.' };
    if (bid === 1) { mainSessionId = saved.id; sessions[NORMAL] = []; }
    sendEvent({ type: 'chatSessionsUpdated' });
    return { ok: true, session: saved, ...chatsPayload({ includeHidden: true }) };
  });
  ipcMain.handle('rook:chatOpen', (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Chats are off in Abliterated mode.' };
    const session = memory.session(Number(id));
    if (!session) return { ok: false, error: 'That chat is gone.' };
    memory.markSessionRead(session.id);
    const bot = (store.load().bots || []).find((b) => Number(b.id) === Number(session.botId)) || { id: session.botId, name: 'Rook', job: '', paused: false };
    if (Number(session.botId) === 1) {
      mainSessionId = session.id;
      loadNormalSession();
    }
    const messages = memory.messagesForSession(session.id, 200).map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt, sessionId: m.sessionId }));
    for (const card of memory.draftCards(session.id, Number(session.botId))) messages.push({ id: 'draft-' + card.id, role: 'draft', content: '', createdAt: card.createdAt, sessionId: card.sessionId, card });
    messages.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    sendEvent({ type: 'chatSessionsUpdated' });
    return { ok: true, session, bot: { id: bot.id, name: bot.name || 'Bot', job: bot.job || '', paused: !!bot.paused, color: bot.color || 'blue' }, messages, chat: Number(session.botId) === 1 ? displayItems() : null, ...chatsPayload({ includeHidden: true }) };
  });
  ipcMain.handle('rook:chatRename', (e, { id, title } = {}) => {
    const r = memory.renameSession(Number(id), title);
    if (r.ok) sendEvent({ type: 'chatSessionsUpdated' });
    return r;
  });
  ipcMain.handle('rook:chatPin', (e, { id, pinned } = {}) => {
    const r = memory.pinSession(Number(id), !!pinned);
    if (r.ok) sendEvent({ type: 'chatSessionsUpdated' });
    return r;
  });
  ipcMain.handle('rook:chatHide', (e, { id, hidden } = {}) => {
    const r = memory.hideSession(Number(id), !!hidden);
    if (r.ok && hidden && Number(id) === Number(mainSessionId)) { mainSessionId = 0; ensureMainSession(); loadNormalSession(); }
    if (r.ok) sendEvent({ type: 'chatSessionsUpdated' });
    return r;
  });
  ipcMain.handle('rook:chatDelete', (e, { id } = {}) => {
    const r = memory.deleteSession(Number(id));
    if (!r.ok) return r;
    const bot = (store.load().bots || []).find((b) => Number(b.id) === Number(r.botId)) || { name: 'Rook' };
    if (Number(id) === Number(mainSessionId)) { mainSessionId = 0; ensureMainSession(); loadNormalSession(); }
    sendEvent({ type: 'chatSessionsUpdated' });
    return { ...r, activeSessionId: mainSessionId, message: `Chat deleted. ${bot.name || 'Rook'}'s memory stays.` };
  });
  ipcMain.handle('rook:chatMarkRead', (e, { id } = {}) => {
    const s = memory.markSessionRead(Number(id));
    if (s) sendEvent({ type: 'chatSessionsUpdated' });
    return { ok: !!s };
  });
  ipcMain.handle('rook:botOrg', (e, { id, section, pinned, hidden, order } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.' };
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === Number(id));
    if (!bot) return { ok: false, error: 'That bot no longer exists.' };
    if (section != null) {
      const name = ChatOrg.sectionName(section);
      bot.section = name;
      if (!Array.isArray(db.botSections)) db.botSections = [...ChatOrg.DEFAULT_SECTIONS];
      if (!db.botSections.includes(name)) db.botSections.push(name);
    }
    if (pinned != null) bot.pinned = !!pinned;
    if (hidden != null) bot.hidden = !!hidden;
    if (order != null && Number.isFinite(Number(order))) bot.order = Number(order);
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, bot, botSections: Array.isArray(db.botSections) ? db.botSections : [...ChatOrg.DEFAULT_SECTIONS] };
  });
  ipcMain.handle('rook:botMove', (e, { id, dir } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.' };
    const db = store.load();
    const moved = ChatOrg.moveBot(db.bots || [], id, dir);
    for (const m of moved) {
      const bot = (db.bots || []).find((b) => Number(b.id) === Number(m.id));
      if (bot) bot.order = m.order;
    }
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, order: moved };
  });

  // ---- Piece 81: draft card actions. Only these explicit taps send or discard. ----
  function findDraftCard(id) {
    if (mode !== NORMAL) return null;
    return memory.draftCard(String(id == null ? '' : id));
  }
  function saveDraftResult(card) {
    if (!card || mode !== NORMAL) return card;
    const saved = memory.saveDraftCard(card, { force: true }) || card;
    try { syncService.requestSync(); } catch (e) { /* best effort */ }
    draftUpdateEvent(saved);
    return saved;
  }
  ipcMain.handle('rook:draftCards', (e, { sessionId, botId } = {}) => {
    if (mode !== NORMAL) return { ok: true, cards: [] };
    const sid = Number(sessionId) || mainSessionId;
    const bid = Number(botId) || 1;
    return { ok: true, cards: memory.draftCards(sid, bid) };
  });
  ipcMain.handle('rook:draftEdit', (e, { id, body } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Drafts are off in Abliterated mode.' };
    const card = findDraftCard(id);
    if (!card) return { ok: false, error: 'That draft card is gone.' };
    if (!Drafts.canEdit(card)) return { ok: false, error: card.status === 'sent' ? 'That card was already sent.' : 'That card cannot be edited now.' };
    const next = Drafts.editBody(card, body, Date.now());
    const saved = saveDraftResult(next);
    return { ok: true, card: saved };
  });
  ipcMain.handle('rook:draftDiscard', (e, { id } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Drafts are off in Abliterated mode.' };
    const card = findDraftCard(id);
    if (!card) return { ok: false, error: 'That draft card is gone.' };
    if (!Drafts.canDiscard(card)) return { ok: false, error: card.status === 'sent' ? 'That card was already sent.' : 'That card cannot be discarded now.' };
    const next = Drafts.markDiscarded(card, Date.now());
    const saved = saveDraftResult(next);
    return { ok: true, card: saved, receipt: saved.receipt };
  });
  ipcMain.handle('rook:draftSend', async (e, { id } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Drafts are off in Abliterated mode.' };
    const card = findDraftCard(id);
    if (!card) return { ok: false, error: 'That draft card is gone.' };
    if (card.status === 'sent') return { ok: true, card, receipt: card.receipt };
    if (!Drafts.canSend(card)) return { ok: false, error: card.kind === 'secret' ? 'Save the secret instead.' : 'That card is no longer waiting.' };
    if (draftSending.has(card.id)) return { ok: false, error: 'That card is sending now.' };
    draftSending.add(card.id);
    try {
      const r = await getDraftSendService().send(card);
      const saved = saveDraftResult(r.card || card);
      if (r.ok) return { ok: true, card: saved, receipt: saved.receipt };
      return { ok: false, card: saved, error: saved.receipt || r.error || 'That could not be sent.' };
    } catch (err) {
      const failed = Drafts.markError(card, (err && err.message) || 'That could not be sent.', Date.now());
      const saved = saveDraftResult(failed);
      return { ok: false, card: saved, error: saved.receipt };
    } finally {
      draftSending.delete(card.id);
    }
  });
  ipcMain.handle('rook:draftSaveSecret', async (e, { id, value } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Secret cards are off in Abliterated mode.' };
    const card = findDraftCard(id);
    if (!card || card.kind !== 'secret') return { ok: false, error: 'That secret card is gone.' };
    if (card.status === 'saved') return { ok: true, card, receipt: card.receipt };
    if (draftSending.has(card.id)) return { ok: false, error: 'That card is saving now.' };
    draftSending.add(card.id);
    try {
      const r = await getDraftSendService().saveSecret(card, value);
      const saved = saveDraftResult(r.card || card);
      if (r.ok) return { ok: true, card: saved, receipt: saved.receipt };
      return { ok: false, card: saved, error: saved.receipt || r.error || 'Could not save the secret.' };
    } catch (err) {
      const failed = Drafts.markError(card, (err && err.message) || 'Could not save the secret.', Date.now());
      const saved = saveDraftResult(failed);
      return { ok: false, card: saved, error: saved.receipt };
    } finally {
      draftSending.delete(card.id);
    }
  });

  ipcMain.handle('rook:send', async (e, { text, attachments, retry }) => {
    if (updating) return { ok: false, error: 'Rook is updating. Wait for it to finish first.' };
    if (busy) return { ok: false, error: 'Wait for the current task to finish first.' };
    if (retry) {
      // Remove the last assistant answer (and the step rows the UI drops) before running again.
      const list = sessions[mode];
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].role === 'assistant') { list.splice(i, 1); break; }
      }
    } else {
      if (retry) {
        // The last user turn stays in history; only the old answer was removed above.
      }
    }
    return runTurn(text, attachments || [], !!retry);
  });

  ipcMain.handle('rook:stop', () => {
    if (abort) { try { abort.abort(); } catch (e) { /* ignore */ } }
    return { ok: true };
  });

  ipcMain.handle('rook:runs', () => (mode === ABLITERATED ? [] : runQueue.recent(50)));
  ipcMain.handle('rook:handoffs', () => (mode === ABLITERATED ? [] : handoffService.list()));
  ipcMain.handle('rook:handoffCancel', (e, { id } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Abliterated mode has no handoffs.' };
    return handoffService.cancel(String(id || ''), localMachineId(), Date.now());
  });
  ipcMain.handle('rook:handoffRetry', async (e, { id, where } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Abliterated mode has no handoffs.' };
    if (busy) return { ok: false, error: 'Wait for the current task to finish first.' };
    const now = Date.now();
    memory.heartbeatLocal({ now });
    const r = handoffService.retry(String(id || ''), where === 'there' ? 'there' : 'here', now);
    if (!r.ok) return r;
    if (r.where === 'here') runTurn(r.prompt, [], false, { botId: r.botId, botName: r.botName, source: 'chat', machineChoice: 'this' }).catch(() => {});
    return r;
  });

  ipcMain.handle('rook:machines', () => machineListUi());
  ipcMain.handle('rook:machineRefresh', async () => {
    if (mode !== NORMAL) return machineListUi();
    applyMachineHeartbeat();
    await refreshProofPeers();
    return machineListUi();
  });
  ipcMain.handle('rook:machineRename', (e, { id, name } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: Machines.LINES.ABLITERATED, state: machineListUi() };
    const r = memory.renameMachine(String(id || ''), name);
    if (r.ok) { try { syncService.requestSync(); } catch (err) { /* best effort */ } sendEvent({ type: 'machinesUpdated', state: machineListUi() }); }
    return { ...r, state: machineListUi() };
  });
  ipcMain.handle('rook:machineRemove', (e, { id } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: Machines.LINES.ABLITERATED, state: machineListUi() };
    const r = memory.removeMachine(String(id || ''));
    if (r.ok) { try { syncService.requestSync(); } catch (err) { /* best effort */ } sendEvent({ type: 'machinesUpdated', state: machineListUi() }); }
    return { ...r, state: machineListUi() };
  });

  ipcMain.handle('rook:runRetry', async (e, { id, where } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Abliterated mode never keeps or reruns a background run.' };
    if (busy) return { ok: false, error: 'Wait for the current task to finish first.' };
    const old = runQueue.row(id);
    if (!old) return { ok: false, error: 'that run is gone.' };
    if (old.machineLost && (where === 'here' || where === 'there')) {
      const now = Date.now();
      memory.heartbeatLocal({ now });
      const all = memory.allMachines();
      const localId = localMachineId();
      const target = where === 'here' ? all.find((m) => m && m.id === localId) : all.find((m) => m && m.id === old.machineId);
      const r = runQueue.retryOn(old.id, target, where, now);
      if (!r.ok) return { ok: false, error: r.error };
      sendEvent({ type: 'runsUpdated', runs: runQueue.recent(50), machines: machineListUi(now) });
      if (where === 'there' && r.run.machineId !== localId) {
        const line = 'Sent this job to ' + r.run.machineName + '. Waiting for that machine.';
        sendEvent({ type: 'final', text: line, meta: { job: '', steps: [], machine: r.run.machineName } });
        sendEvent({ type: 'done' });
        return { ok: true, text: line, queuedRemote: true };
      }
      return runTurn(old.prompt, [], true, { retryRun: true, queueRowId: r.run.id, machineChoice: 'this' });
    }
    runQueue.retry(old.id);
    return runTurn(old.prompt, [], true, { retryRun: true });
  });

  ipcMain.handle('rook:memory', () => {
    const inc = mode === ABLITERATED;
    const db = store.load();
    const facts = memory.facts().map((f) => ({ id: f.id, text: f.text, learnedAt: f.learnedAt, source: f.source }));
    const tasks = memory.openTasks().map((t) => ({ id: t.id, text: t.text, status: t.status, done: t.done, updatedAt: t.updatedAt }));
    const bots = inc ? [] : (db.bots || []).map((b) => ({ id: b.id, name: b.name, job: b.job, color: b.color, archived: !!b.archived, createdAt: b.createdAt, notify: b.notify !== false, lead: !!b.lead, model: String(b.model || ''), denyApps: String(b.denyApps || ''), denyVault: String(b.denyVault || ''), denyTools: String(b.denyTools || ''), instructions: String(b.instructions || ''), paused: !!b.paused, autoReview: String(b.autoReview || '').toLowerCase() === 'reviewer' ? 'reviewer' : 'off', followUpAutoSend: !!b.followUpAutoSend, peerOpen: b.peerOpen !== false, alwaysAllow: String(b.alwaysAllow || ''), allowedModels: String(b.allowedModels || ''), allowedProviders: String(b.allowedProviders || ''), lastModelUsed: lastModelUsedFor(b.id), lastModelHeader: ModelAllowlist.headerLine(lastModelUsedFor(b.id), mode === ABLITERATED), section: String(b.section || 'Bots'), pinned: !!b.pinned, hidden: !!b.hidden, order: Number(b.order) || 0 }));
    const chNow = channelState.activeChannelId;
    const botFacts = inc ? [] : (Array.isArray(db.facts) ? db.facts : []).filter((f) => (Number(f.channelId) || Channels.DEFAULT_ID) === chNow).map((f) => ({ id: f.id, botId: Number(f.botId) || 1, channelId: Number(f.channelId) || Channels.DEFAULT_ID, text: f.text, learnedAt: f.learnedAt, source: f.source }));
    const skills = inc ? [] : (db.skills || []).map((x) => ({ id: x.id, botId: x.botId, name: x.name, whenToUse: x.whenToUse, steps: x.steps, updatedAt: x.updatedAt }));
    const chats = syncService.chatsSummary();
    const handoffs = inc ? [] : syncService.delegationRecords();
    const listedFiles = files.newestFirst().map((f) => ({ name: path.basename(f), path: f, bytes: fs.statSync(f).size, createdAt: fs.statSync(f).mtimeMs }));
    const fileRecords = inc ? [] : (Array.isArray(db.files) ? db.files : []);
    const sessions = inc ? [] : (Array.isArray(db.sessions) ? db.sessions : []).filter((s) => (Number(s.channelId) || Channels.DEFAULT_ID) === chNow).map((s) => ({ ...s, channelId: Number(s.channelId) || Channels.DEFAULT_ID }));
    const botSections = inc ? [] : (Array.isArray(db.botSections) && db.botSections.length ? db.botSections : ChatOrg.DEFAULT_SECTIONS);
    return { facts, botFacts, tasks, bots, skills, chats, handoffs, files: listedFiles, fileRecords, runs: inc ? [] : runQueue.recent(50), sessions, channels: channelsPayload(), channelId: inc ? 0 : chNow, botSections, path: path.join(appDataDir(), 'memory.json'), syncFolder: path.join(appDataDir(), 'sync'), incognito: inc };
  });

  ipcMain.handle('rook:botPermissionOptions', () => {
    if (mode === ABLITERATED) {
      return { ok: true, off: true, offLines: { apps: Permissions.ABLITERATED_APPS, vault: Permissions.ABLITERATED_VAULT, tools: Permissions.ABLITERATED_TOOLS }, apps: [], tools: [], vault: [] };
    }
    const db = store.load();
    const vault = mode === NORMAL ? vaultStore.logins().map((l) => ({ id: l.id, site: l.site, username: l.username })) : [];
    return {
      ok: true, off: false, apps: Permissions.APPS, tools: Permissions.TOOL_NAMES, vault,
      text: {
        title: Permissions.TITLE, defaultLine: Permissions.DEFAULT_LINE, offLine: Permissions.OFF_LINE, help: Permissions.HELP,
        appsTitle: Permissions.APPS_TITLE, vaultTitle: Permissions.VAULT_TITLE, toolsTitle: Permissions.TOOLS_TITLE,
        appsHelp: Permissions.APPS_HELP, vaultHelp: Permissions.VAULT_HELP, toolsHelp: Permissions.TOOLS_HELP, vaultNone: Permissions.VAULT_NONE,
      },
      bots: (db.bots || []).map((b) => ({ id: b.id, denyApps: String(b.denyApps || ''), denyVault: String(b.denyVault || ''), denyTools: String(b.denyTools || '') })),
    };
  });

  ipcMain.handle('rook:library', () => {
    if (mode === ABLITERATED) return { ok: true, incognito: true, items: [], bots: [] };
    const db = store.load();
    const bots = (db.bots || []).map((b) => ({ id: b.id, name: b.name, color: b.color, archived: !!b.archived }));
    return { ok: true, incognito: false, items: syncService.libraryItems(), bots };
  });
  ipcMain.handle('rook:videoSettings', () => {
    if (mode === ABLITERATED) return { ok: true, off: true, line: Video.RULES.ABL_OFF, body: Video.RULES.ABL_BODY, providers: Video.PROVIDER_LIST, rules: Video.RULES, state: null };
    return { ok: true, off: false, ...videoSettingsStore.state() };
  });
  ipcMain.handle('rook:videoSettingsSave', (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Video.RULES.ABL_OFF };
    const r = videoSettingsStore.save(payload || {});
    return r.ok ? { ok: true, ...r.state } : r;
  });
  ipcMain.handle('rook:connectionsState', () => connectionsStore.state());
  ipcMain.handle('rook:connectorAccounts', () => connectorAccountsPublic());
  ipcMain.handle('rook:connectorAccountAdd', (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: ConnectorAccounts.ABL_OFF, line: ConnectorAccounts.ABL_OFF };
    const r = connectorAccountAddMeta(String(payload.connector || ''), { label: payload.label, address: payload.address, signedIn: false });
    if (!r.ok) return { ok: false, error: r.error, line: r.error };
    return { ok: true, line: 'Account added.', account: r.account, ...connectorAccountsPublic() };
  });
  ipcMain.handle('rook:connectorAccountRemove', (e, { connector, accountId } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: ConnectorAccounts.ABL_OFF, line: ConnectorAccounts.ABL_OFF };
    const r = connectorAccountRemoveMeta(String(connector || ''), String(accountId || ''));
    if (!r.ok) return { ok: false, error: r.error, line: r.error };
    const label = ConnectorAccounts.connectorLabel(String(connector || ''));
    return { ok: true, line: r.disabled ? `${label} is off now.` : `${label} account removed. The other accounts stay signed in.`, disabled: !!r.disabled, ...connectorAccountsPublic() };
  });
  ipcMain.handle('rook:connectorAccountDefault', (e, { connector, accountId } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: ConnectorAccounts.ABL_OFF, line: ConnectorAccounts.ABL_OFF };
    const cur = ensureLegacyAccounts();
    const r = ConnectorAccounts.makeDefault(cur, String(connector || ''), String(accountId || ''), Date.now());
    if (!r.ok) return { ok: false, error: r.error, line: r.error };
    saveConnectorAccountsRaw(r.state);
    return { ok: true, line: 'Default account changed.', ...connectorAccountsPublic() };
  });
  ipcMain.handle('rook:connectionsSaveSlack', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, line: Connections.RULES.ABL_OFF };
    const p = payload && typeof payload === 'object' ? payload : {};
    const accountId = String(p.accountId || '').trim();
    const r = accountId && accountId !== 'slack:legacy'
      ? await connections.withAccount('slack', accountId, () => connections.slackValidateAndSave(p))
      : await connections.slackValidateAndSave(p);
    if (r && r.ok) {
      const meta = connectorAccountAddMeta('slack', { id: accountId || undefined, label: p.label || p.workspace || 'Slack', address: p.address || p.workspace || p.label || 'Slack workspace', signedIn: true });
      if (meta.ok) saveConnectorAccountsRaw(meta.state);
    }
    return { ...r, state: connectionsStore.state(), accounts: connectorAccountsPublic() };
  });
  ipcMain.handle('rook:connectionsSaveX', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, line: Connections.RULES.ABL_OFF };
    const p = payload && typeof payload === 'object' ? payload : {};
    const accountId = String(p.accountId || '').trim();
    const r = accountId && accountId !== 'x:legacy'
      ? await connections.withAccount('x', accountId, () => connections.xValidateAndSave(p))
      : await connections.xValidateAndSave(p);
    if (r && r.ok) {
      const handle = String(p.address || p.handle || '').trim() || '@x';
      const meta = connectorAccountAddMeta('x', { id: accountId || undefined, label: p.label || handle, address: handle, signedIn: true });
      if (meta.ok) saveConnectorAccountsRaw(meta.state);
    }
    return { ...r, state: connectionsStore.state(), accounts: connectorAccountsPublic() };
  });
  let teamsPendingAccountId = '';
  ipcMain.handle('rook:connectionsTeamsStart', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, line: Connections.RULES.ABL_OFF };
    const p = payload && typeof payload === 'object' ? payload : {};
    teamsPendingAccountId = String(p.accountId || '').trim();
    const r = teamsPendingAccountId && teamsPendingAccountId !== 'teams:legacy'
      ? await connections.withAccount('teams', teamsPendingAccountId, () => connections.teamsDeviceStart(p))
      : await connections.teamsDeviceStart(p);
    return { ...r, state: connectionsStore.state() };
  });
  ipcMain.handle('rook:connectionsTeamsPoll', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, line: Connections.RULES.ABL_OFF };
    const p = payload && typeof payload === 'object' ? payload : {};
    const accountId = String(p.accountId || teamsPendingAccountId || '').trim();
    const label = String(p.label || '').trim();
    const address = String(p.address || '').trim();
    const r = accountId && accountId !== 'teams:legacy'
      ? await connections.withAccount('teams', accountId, () => connections.teamsDevicePoll(p))
      : await connections.teamsDevicePoll(p);
    if (r && r.ok) {
      teamsPendingAccountId = '';
      const meta = connectorAccountAddMeta('teams', { id: accountId || undefined, label: label || address || r.account || 'Microsoft Teams', address: address || r.account || label || 'Microsoft account', signedIn: true });
      if (meta.ok) saveConnectorAccountsRaw(meta.state);
    }
    return { ...r, state: connectionsStore.state(), accounts: r && r.ok ? connectorAccountsPublic() : undefined };
  });
  ipcMain.handle('rook:connectionsTest', async (e, { service } = {}) => {
    if (mode === ABLITERATED) return { ok: false, line: Connections.RULES.ABL_OFF };
    const r = await connections.test(String(service || ''));
    return { ...r, state: connectionsStore.state() };
  });
  ipcMain.handle('rook:connectionsDisconnect', (e, { service } = {}) => {
    if (mode === ABLITERATED) return { ok: false, line: Connections.RULES.ABL_OFF, error: Connections.RULES.ABL_OFF };
    const svc = String(service || '');
    const r = connectionsStore.clear(svc);
    if (!r.ok) return { ok: false, line: r.error || 'Could not disconnect.', error: r.error || 'Could not disconnect.' };
    if (ConnectorAccounts.KEYS.includes(svc)) {
      const cur = connectorAccountsRaw();
      cur[svc] = { accounts: [], updatedAt: Date.now() };
      saveConnectorAccountsRaw(cur);
    }
    const line = svc === 'slack' ? 'Slack disconnected. The saved token was removed.'
      : svc === 'teams' ? 'Teams disconnected. The saved Microsoft sign-in was removed.'
      : svc === 'x' ? 'X disconnected. The saved keys were removed.' : 'Disconnected.';
    return { ok: true, line, state: connectionsStore.state(), accounts: connectorAccountsPublic() };
  });
  ipcMain.handle('rook:videoJobs', () => {
    if (mode === ABLITERATED) return { ok: true, off: true, items: [], line: Video.RULES.ABL_OFF };
    return { ok: true, off: false, items: videoService.rows() };
  });
  ipcMain.handle('rook:videoData', (e, { path: filePath, name } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Video.RULES.ABL_OFF };
    let target = null;
    if (filePath) target = filePath;
    else if (name) target = files.find(name);
    if (!target || !fs.existsSync(target)) return { ok: false, error: 'That clip is no longer in Rook\'s folder.' };
    try {
      const bytes = fs.readFileSync(target);
      if (bytes.length > 60 * 1024 * 1024) return { ok: false, error: 'That clip is too large to play inline. Use Open.' };
      const ext = path.extname(target).slice(1).toLowerCase();
      const mime = ext === 'webm' ? 'video/webm' : 'video/mp4';
      return { ok: true, dataUrl: `data:${mime};base64,${bytes.toString('base64')}`, bytes: bytes.length };
    } catch (err) { return { ok: false, error: 'Could not read that clip.' }; }
  });
  ipcMain.handle('rook:videoOpen', async (e, { path: filePath, name } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Video.RULES.ABL_OFF };
    const target = filePath || (name ? files.find(name) : null);
    if (!target) return { ok: false, error: 'That clip is no longer in Rook\'s folder.' };
    const err = await shell.openPath(target);
    return err ? { ok: false, error: 'Could not open that clip.' } : { ok: true };
  });
  ipcMain.handle('rook:videoShare', async (e, { path: filePath, name } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Video.RULES.ABL_OFF };
    const target = filePath || (name ? files.find(name) : null);
    if (!target) return { ok: false, error: 'That clip is no longer in Rook\'s folder.' };
    shell.showItemInFolder(target);
    return { ok: true, message: 'Shown in its folder so you can share it.' };
  });
  ipcMain.handle('rook:videoPickSource', async () => {
    if (mode === ABLITERATED) return { ok: false, error: Video.RULES.ABL_OFF };
    const out = await dialog.showOpenDialog(win, { title: 'Pick a picture', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (out.canceled || !out.filePaths.length) return { ok: false, canceled: true };
    try {
      const bytes = fs.readFileSync(out.filePaths[0]);
      const ext = path.extname(out.filePaths[0]).slice(1).toLowerCase();
      return { ok: true, name: path.basename(out.filePaths[0]), bytes, mime: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' };
    } catch (err) { return { ok: false, error: 'Could not read that picture.' }; }
  });
  ipcMain.handle('rook:libraryPin', async (e, { id, pinned } = {}) => syncService.libraryPin(id, !!pinned));
  ipcMain.handle('rook:libraryRename', async (e, { id, title } = {}) => syncService.libraryRename(id, title));
  ipcMain.handle('rook:libraryDelete', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Library is off in Abliterated mode.' };
    if (!id) return { ok: false, error: 'That Library item was not found.' };
    const item = syncService.libraryItems().find((x) => String(x.id) === String(id));
    const res = await syncService.libraryDelete(id);
    if (res && res.ok && item && (item.kind === Library.FILE || item.kind === Library.IMAGE || item.kind === Library.VIDEO) && item.ref) {
      const stillUsed = syncService.libraryItems().some((x) => x.ref === item.ref && (x.kind === Library.FILE || x.kind === Library.IMAGE || x.kind === Library.VIDEO));
      const target = files.find(item.ref);
      if (!stillUsed && target) { try { fs.unlinkSync(target); } catch (err) { /* file may already be gone */ } }
      try {
        const db = store.load();
        if (Array.isArray(db.files)) {
          const next = db.files.filter((f) => f.name !== item.ref);
          if (next.length !== db.files.length) { db.files = next; store.save(); }
        }
      } catch (err) { /* best effort */ }
    }
    return res;
  });
  ipcMain.handle('rook:libraryView', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Library is off in Abliterated mode.' };
    const item = syncService.libraryItems().find((x) => String(x.id) === String(id));
    if (!item) return { ok: false, error: 'That Library item was not found.' };
    if (item.kind === Library.PAGE || item.kind === Library.LINK) {
      return { ok: false, error: 'This is a link item. Use Copy link or Open link.' };
    }
    if (item.kind === Library.RESULT) {
      const text = String(item.ref || item.preview || '');
      return { ok: true, kind: 'text', name: item.title, type: 'Result', bytes: Buffer.byteLength(text, 'utf8'), text };
    }
    const target = item.ref ? files.find(item.ref) : null;
    if (!target) return { ok: false, error: 'That file is no longer in Rook\'s folder.' };
    if (item.kind === Library.VIDEO) {
      try {
        const bytes = fs.readFileSync(target);
        const ext = path.extname(target).slice(1).toLowerCase();
        return { ok: true, kind: 'video', name: item.title, type: 'Video', bytes: bytes.length, dataUrl: `data:${ext === 'webm' ? 'video/webm' : 'video/mp4'};base64,${bytes.toString('base64')}`, text: item.preview || '' };
      } catch (err) { return { ok: false, error: 'Could not read that clip.' }; }
    }
    const r = await Viewer.viewFile(target);
    return r && r.ok === false ? r : { ...r, ok: true, title: item.title };
  });
  ipcMain.handle('rook:libraryThumb', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false };
    const item = syncService.libraryItems().find((x) => String(x.id) === String(id));
    if (!item || !item.ref || item.kind !== Library.IMAGE) return { ok: false };
    const target = files.find(item.ref);
    if (!target) return { ok: false };
    const ext = path.extname(target).slice(1).toLowerCase();
    if (!['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) return { ok: false };
    if (fs.statSync(target).size > 8 * 1024 * 1024) return { ok: false };
    try {
      const mime = ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : ext === 'bmp' ? 'image/bmp' : 'image/jpeg';
      return { ok: true, dataUrl: `data:${mime};base64,${fs.readFileSync(target).toString('base64')}` };
    } catch (err) { return { ok: false }; }
  });
  ipcMain.handle('rook:libraryOpen', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Library is off in Abliterated mode.' };
    const item = syncService.libraryItems().find((x) => String(x.id) === String(id));
    if (!item) return { ok: false, error: 'That Library item was not found.' };
    if (item.kind === Library.PAGE || item.kind === Library.LINK) {
      if (!/^https?:\/\//i.test(String(item.ref || ''))) return { ok: false, error: 'That link cannot open.' };
      try { await shell.openExternal(item.ref); return { ok: true }; } catch (err) { return { ok: false, error: 'Could not open the link.' }; }
    }
    const target = item.ref ? files.find(item.ref) : null;
    if (!target) return { ok: false, error: 'That file is no longer in Rook\'s folder.' };
    const err = await shell.openPath(target);
    return err ? { ok: false, error: 'Could not open that file.' } : { ok: true };
  });
  ipcMain.handle('rook:librarySaveAs', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Library is off in Abliterated mode.' };
    const item = syncService.libraryItems().find((x) => String(x.id) === String(id));
    if (!item) return { ok: false, error: 'That Library item was not found.' };
    const target = (item.kind === Library.FILE || item.kind === Library.IMAGE || item.kind === Library.VIDEO) && item.ref ? files.find(item.ref) : null;
    if (!target && item.kind !== Library.RESULT && item.kind !== Library.PAGE && item.kind !== Library.LINK) return { ok: false, error: 'That file is no longer in Rook\'s folder.' };
    try {
      const out = await dialog.showSaveDialog(win, { title: 'Save a copy', defaultPath: item.ref || item.title || 'file' });
      if (out.canceled || !out.filePath) return { ok: false, canceled: true, error: 'Save canceled.' };
      if (target) fs.copyFileSync(target, out.filePath);
      else fs.writeFileSync(out.filePath, String(item.ref || item.preview || ''), 'utf8');
      return { ok: true, filePath: out.filePath, message: `Saved a copy as ${path.basename(out.filePath)}.` };
    } catch (err) { return { ok: false, error: 'Could not save that copy.' }; }
  });
  ipcMain.handle('rook:libraryShare', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Library is off in Abliterated mode.' };
    const item = syncService.libraryItems().find((x) => String(x.id) === String(id));
    if (!item) return { ok: false, error: 'That Library item was not found.' };
    if (item.kind === Library.PAGE || item.kind === Library.LINK) {
      clipboard.writeText(String(item.ref || ''));
      return { ok: true, message: 'Link copied.' };
    }
    const target = item.ref ? files.find(item.ref) : null;
    if (!target) {
      clipboard.writeText(String(item.ref || item.preview || ''));
      return { ok: true, message: 'Copied the text.' };
    }
    shell.showItemInFolder(target);
    return { ok: true, message: 'Shown in its folder so you can share it.' };
  });
  ipcMain.handle('rook:visionSwitch', async (e, { botId, providerKey } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Models: off' };
    const db = store.load();
    const list = Array.isArray(db.bots) ? db.bots : [];
    const cur = list.find((b) => Number(b.id) === Number(botId || 1));
    if (!cur) return { ok: false, error: 'That bot no longer exists.' };
    const key = String(providerKey || '').trim().toLowerCase();
    const all = allEndpointsForMode();
    const ep = all.find((x) => BotModel.key(x) === key);
    if (!ep || !ep.supportsImages) return { ok: false, error: 'That model cannot look at pictures.' };
    cur.model = key;
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, bot: cur, message: `Switched to ${ep.displayName} — ${ep.model}.` };
  });

  ipcMain.handle('rook:saveResult', async (e, { text, title, botId } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Save result is off in Abliterated mode.' };
    const clean = String(text || '').trim();
    if (!clean) return { ok: false, error: 'There is nothing to save.' };
    const db = store.load();
    const bid = Number(botId) || 1;
    const bot = (Array.isArray(db.bots) ? db.bots : []).find((b) => Number(b.id) === bid) || { name: 'Rook' };
    const item = await syncService.recordLibraryItem({
      botId: bid, kind: Library.RESULT, title: String(title || '').trim() || Library.titleFromText(clean),
      ref: clean, preview: Library.previewLine(clean), createdAt: Date.now(),
    });
    if (!item) return { ok: false, error: 'Save result is off in Abliterated mode.' };
    return { ok: true, item, message: `Saved result in ${bot.name}'s Library.` };
  });

  // Piece 43: group chats and lead check-in. Abliterated reads and writes nothing.
  ipcMain.handle('rook:groupsGet', () => groupsState());
  ipcMain.handle('rook:groupsCreate', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode has no groups.' };
    const r = await syncService.groupCreate(payload || {});
    if (r.ok) sendEvent({ type: 'groupsUpdated' });
    return r;
  });
  ipcMain.handle('rook:groupsUpdate', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode has no groups.' };
    const r = await syncService.groupUpdate(payload || {});
    if (r.ok) sendEvent({ type: 'groupsUpdated' });
    return r;
  });
  ipcMain.handle('rook:groupsDelete', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode has no groups.' };
    const r = await syncService.groupDelete(id);
    if (r.ok) sendEvent({ type: 'groupsUpdated' });
    return r;
  });
  ipcMain.handle('rook:groupChat', (e, { threadId } = {}) => groupChatState(threadId));
  ipcMain.handle('rook:groupSend', (e, { threadId, text } = {}) => runGroupTurn(threadId, text));
  ipcMain.handle('rook:groupsCheckinSave', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Groups.LeadCheckinRules.ABLITERATED_OFF };
    const r = await syncService.checkinSave(payload || {});
    if (r.ok) sendEvent({ type: 'groupsUpdated' });
    return r;
  });
  ipcMain.handle('rook:groupsCheckinRunNow', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Groups.LeadCheckinRules.ABLITERATED_OFF };
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    return syncService.postCheckinNow({ ...(payload || {}), persistConfig: false });
  });

  // Piece 72: saved teams, team rules, team run, history and team pack settings. Abliterated reads/writes nothing.
  ipcMain.handle('rook:teamsGet', () => teamsState());
  ipcMain.handle('rook:teamsCreate', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Teams.ABLITERATED_ERROR };
    let out = null;
    await syncService.applyLocal(() => { if (mode === ABLITERATED) return; const db = store.load(); out = saveTeamRecord(db, payload || {}); if (out.ok) store.save(); });
    if (!out) return { ok: false, error: Teams.ABLITERATED_ERROR };
    if (out.ok) sendEvent({ type: 'teamsUpdated' });
    return out;
  });
  ipcMain.handle('rook:teamsUpdate', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Teams.ABLITERATED_ERROR };
    let out = null;
    await syncService.applyLocal(() => {
      if (mode === ABLITERATED) return;
      const db = store.load();
      const cur = (Array.isArray(db.teams) ? db.teams : []).find((t) => Number(t.id) === Number(payload.id));
      if (!cur) { out = { ok: false, error: 'That team was not found.' }; return; }
      out = saveTeamRecord(db, payload || {}, cur);
      if (out.ok) store.save();
    });
    if (!out) return { ok: false, error: Teams.ABLITERATED_ERROR };
    if (out.ok) sendEvent({ type: 'teamsUpdated' });
    return out;
  });
  ipcMain.handle('rook:teamSetLead', async (e, { id, leadId } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Teams.ABLITERATED_ERROR };
    const db = store.load();
    const cur = (Array.isArray(db.teams) ? db.teams : []).find((t) => Number(t.id) === Number(id));
    if (!cur) return { ok: false, error: 'That team was not found.' };
    const err = Teams.validateLead(cur, Number(leadId), db.bots || []);
    if (err) return { ok: false, error: err };
    cur.leadId = Number(leadId);
    cur.updatedAt = Date.now();
    store.save();
    sendEvent({ type: 'teamsUpdated' });
    return { ok: true, team: teamPublicRecord(db, cur), message: `Lead changed to ${leadName(db, cur)}.` };
  });
  ipcMain.handle('rook:teamRulesSave', async (e, { id, rules } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Teams.RULES_ABLITERATED };
    const db = store.load();
    const cur = (Array.isArray(db.teams) ? db.teams : []).find((t) => Number(t.id) === Number(id));
    if (!cur) return { ok: false, error: 'That team was not found.' };
    cur.rules = Teams.normalizeRules(rules || {}, teamMembersOf(db, cur).map(teamPublicBot));
    cur.updatedAt = Date.now();
    store.save();
    sendEvent({ type: 'teamsUpdated' });
    return { ok: true, team: teamPublicRecord(db, cur), message: 'Saved team rules.' };
  });
  ipcMain.handle('rook:teamsDelete', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Teams.ABLITERATED_ERROR };
    let out = null;
    await syncService.applyLocal(() => {
      if (mode === ABLITERATED) return;
      const db = store.load();
      const list = Array.isArray(db.teams) ? db.teams : [];
      const cur = list.find((t) => Number(t.id) === Number(id));
      if (!cur) { out = { ok: false, error: 'That team was not found.' }; return; }
      db.teams = list.filter((t) => Number(t.id) !== Number(id));
      db.teamRuns = (Array.isArray(db.teamRuns) ? db.teamRuns : []).filter((r) => Number(r.teamId) !== Number(id));
      db.teamMessages = (Array.isArray(db.teamMessages) ? db.teamMessages : []).filter((m) => Number(m.teamId) !== Number(id));
      store.save();
      out = { ok: true, message: `Deleted team ${cur.name}. The bots were kept.` };
    });
    if (!out) return { ok: false, error: Teams.ABLITERATED_ERROR };
    if (out.ok) sendEvent({ type: 'teamsUpdated' });
    return out;
  });
  ipcMain.handle('rook:teamChat', (e, { teamId } = {}) => teamChatState(teamId));
  ipcMain.handle('rook:teamRun', (e, { teamId, goal } = {}) => runTeamGoal(teamId, goal));
  ipcMain.handle('rook:teamExportPack', async (e, { teamId } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Marketplace.ABLITERATED_BODY };
    const db = store.load();
    const team = (Array.isArray(db.teams) ? db.teams : []).find((t) => Number(t.id) === Number(teamId));
    if (!team) return { ok: false, error: 'That team was not found.' };
    const built = teamPackFor(db, team);
    if (!built.ok) return { ok: false, error: built.error, field: built.field, refused: !!built.refused };
    try {
      const out = await dialog.showSaveDialog(win, { title: 'Export team pack', defaultPath: built.fileName, filters: [{ name: 'Rook team pack', extensions: ['rookpack'] }] });
      if (out.canceled || !out.filePath) return { ok: false, canceled: true, error: 'Export canceled.' };
      const fileName = path.basename(out.filePath).endsWith(Marketplace.EXTENSION) ? path.basename(out.filePath) : path.basename(out.filePath) + Marketplace.EXTENSION;
      const target = path.join(path.dirname(out.filePath), fileName);
      fs.writeFileSync(target, built.text, 'utf8');
      marketplaceStore.recordShared({ kind: 'team', name: team.name, fileName, count: (team.botIds || []).length, filePath: target });
      return { ok: true, filePath: target, fileName, message: `Exported team pack ${fileName} with lead and rules. ${Marketplace.NO_LINK_LINE} ${Marketplace.NO_SECRETS_LINE}` };
    } catch (err) { return { ok: false, error: 'Could not write that team pack.' }; }
  });
  ipcMain.handle('rook:teamPickPack', async () => {
    if (mode === ABLITERATED) return { ok: false, error: Marketplace.ABLITERATED_BODY };
    try {
      const picked = await dialog.showOpenDialog(win, { title: 'Import team pack', properties: ['openFile'], filters: [{ name: 'Rook team pack', extensions: ['rookpack', 'json'] }] });
      if (picked.canceled || !picked.filePaths || !picked.filePaths[0]) return { ok: false, canceled: true, error: 'Import canceled.' };
      const text = fs.readFileSync(picked.filePaths[0], 'utf8');
      const res = Marketplace.parsePack(text, store.load().bots || []);
      if (!res.ok) return { ok: false, error: res.error, field: res.field, refused: !!res.refused };
      if (res.kind !== 'team') return { ok: false, error: 'That file is a bot pack, not a team pack.' };
      return { ok: true, preview: res.preview, packText: text, fileName: path.basename(picked.filePaths[0]), settings: res.settings || null };
    } catch (err) { return { ok: false, error: 'Could not read that pack file.' }; }
  });
  ipcMain.handle('rook:teamImportPack', async (e, { packText } = {}) => commitTeamPackText(packText || '', 'team pack'));

  // Piece 44: Bots area. New bot and one settings page per bot. Abliterated reads and writes no bots.
  ipcMain.handle('rook:botCreate', (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.' };
    const db = store.load();
    const err = Nav.validateBot(payload.name, payload.job, db.bots || []);
    if (err) return { ok: false, error: err };
    const instructions = String(payload.instructions || '').trim();
    if (instructions.length > BotTemplates.MAX_INSTRUCTIONS) return { ok: false, error: `Keep the instructions to ${BotTemplates.MAX_INSTRUCTIONS} letters or less.` };
    const bot = Nav.newBotRecord(db.bots || [], payload.name, payload.job, payload.color, payload.notify !== false, Date.now());
    const cleanAllow = ModelAllowlist.sanitizeBotFields({ allowedModels: payload.allowedModels, allowedProviders: payload.allowedProviders }, allEndpointsForMode());
    Object.assign(bot, Nav.applyBotUpdate(bot, {
      model: payload.model != null ? String(payload.model) : '', denyApps: payload.denyApps != null ? payload.denyApps : '',
      denyVault: payload.denyVault != null ? payload.denyVault : '', denyTools: payload.denyTools != null ? payload.denyTools : '',
      instructions, paused: false, autoReview: payload.autoReview, followUpAutoSend: payload.followUpAutoSend === true, peerOpen: payload.peerOpen !== false,
      alwaysAllow: payload.alwaysAllow != null ? String(payload.alwaysAllow) : '',
      allowedModels: cleanAllow.allowedModels, allowedProviders: cleanAllow.allowedProviders,
    }, db.bots || []));
    db.bots = Array.isArray(db.bots) ? db.bots : [];
    db.bots.push(bot);
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, bot, note: cleanAllow.note };
  });
  ipcMain.handle('rook:botUpdate', (e, { id, ...payload } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.' };
    const db = store.load();
    const list = Array.isArray(db.bots) ? db.bots : [];
    const cur = list.find((b) => Number(b.id) === Number(id));
    if (!cur) return { ok: false, error: 'That bot no longer exists.' };
    const nextName = payload.name != null ? payload.name : cur.name;
    const nextJob = payload.job != null ? payload.job : cur.job;
    const err = Nav.validateBot(nextName, nextJob, list, cur.id);
    if (err) return { ok: false, error: err };
    if (payload.instructions != null && String(payload.instructions).trim().length > BotTemplates.MAX_INSTRUCTIONS) return { ok: false, error: `Keep the instructions to ${BotTemplates.MAX_INSTRUCTIONS} letters or less.` };
    const allowSrc = {
      allowedModels: payload.allowedModels != null ? payload.allowedModels : cur.allowedModels,
      allowedProviders: payload.allowedProviders != null ? payload.allowedProviders : cur.allowedProviders,
    };
    const cleanAllow = ModelAllowlist.sanitizeBotFields(allowSrc, allEndpointsForMode());
    const next = Nav.applyBotUpdate(cur, { ...payload, name: nextName, job: nextJob, allowedModels: cleanAllow.allowedModels, allowedProviders: cleanAllow.allowedProviders }, list);
    Object.assign(cur, next);
    cur.updatedAt = Date.now();
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, bot: cur, note: cleanAllow.note };
  });
  ipcMain.handle('rook:alwaysAllowRemove', (e, { botId, key } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Always allowed is off in Abliterated mode.' };
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === Number(botId));
    if (!bot) return { ok: false, error: 'That bot no longer exists.' };
    const next = AlwaysAllowRules.removeRule(bot.alwaysAllow, String(key || ''));
    if (next === AlwaysAllowRules.encode(AlwaysAllowRules.parse(bot.alwaysAllow))) return { ok: false, error: 'That rule is no longer there.' };
    bot.alwaysAllow = next;
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, message: `Removed. ${bot.name} will ask again from the next step.` };
  });
  ipcMain.handle('rook:alwaysAllowClear', (e, { botId } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Always allowed is off in Abliterated mode.' };
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === Number(botId));
    if (!bot) return { ok: false, error: 'That bot no longer exists.' };
    if (!AlwaysAllowRules.parse(bot.alwaysAllow).length) return { ok: false, error: 'There are no always-allowed rules to clear.' };
    bot.alwaysAllow = '[]';
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, message: `Cleared all always-allowed rules for ${bot.name}.` };
  });
  ipcMain.handle('rook:botTemplates', () => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.', templates: [] };
    return { ok: true, templates: BotTemplates.ALL, noSecrets: BotTemplates.NO_SECRETS_LINE, maxInstructions: BotTemplates.MAX_INSTRUCTIONS, pauseRules: BotTemplates.publicPauseRules() };
  });
  ipcMain.handle('rook:botDuplicate', (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.' };
    const db = store.load();
    db.bots = Array.isArray(db.bots) ? db.bots : [];
    const src = db.bots.find((b) => Number(b.id) === Number(id));
    if (!src) return { ok: false, error: 'That bot no longer exists.' };
    if (Number(src.id) === 1) { /* Rook can be copied as a new bot */ }
    const rec = BotTemplates.duplicate(src, db.bots, Date.now());
    const newId = db.bots.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;
    const copy = { id: newId, ...rec };
    db.bots.push(copy);
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, bot: copy, message: `Made ${copy.name}. It has no chats or memory.`, line: `It has no chats or memory.` };
  });
  ipcMain.handle('rook:botSetPaused', (e, { id, paused } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.' };
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === Number(id));
    if (!bot) return { ok: false, error: 'That bot no longer exists.' };
    bot.paused = !!paused;
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    return { ok: true, bot, message: bot.paused ? BotTemplates.PauseRules.pauseLine(bot.name) : BotTemplates.PauseRules.resumeLine(bot.name) };
  });
  ipcMain.handle('rook:botExport', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.' };
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === Number(id));
    if (!bot) return { ok: false, error: 'That bot no longer exists.' };
    const defaultName = BotTemplates.exportFileName(bot.name);
    try {
      const out = await dialog.showSaveDialog(win, { title: 'Export bot', defaultPath: defaultName, filters: [{ name: 'Rook bot', extensions: ['rookbot'] }] });
      if (out.canceled || !out.filePath) return { ok: false, canceled: true, error: 'Export canceled.' };
      const name = path.basename(out.filePath).endsWith(BotTemplates.EXTENSION) ? path.basename(out.filePath) : path.basename(out.filePath) + BotTemplates.EXTENSION;
      const target = path.join(path.dirname(out.filePath), name);
      fs.writeFileSync(target, BotTemplates.exportJson(bot), 'utf8');
      return { ok: true, filePath: target, fileName: name, message: BotTemplates.exportLine(bot.name, name) };
    } catch (err) { return { ok: false, error: 'Could not write that file.' }; }
  });
  ipcMain.handle('rook:botImport', async () => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bots are off in Abliterated mode.' };
    try {
      const picked = await dialog.showOpenDialog(win, { title: 'Import bot', properties: ['openFile'], filters: [{ name: 'Rook bot', extensions: ['rookbot', 'json'] }] });
      if (picked.canceled || !picked.filePaths || !picked.filePaths[0]) return { ok: false, canceled: true, error: 'Import canceled.' };
      const text = fs.readFileSync(picked.filePaths[0], 'utf8');
      const db = store.load();
      db.bots = Array.isArray(db.bots) ? db.bots : [];
      const res = BotTemplates.importBot(text, db.bots, Date.now());
      if (!res.ok) return { ok: false, error: res.error };
      const newId = db.bots.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;
      const bot = { id: newId, ...res.bot };
      db.bots.push(bot);
      store.save();
      syncService.requestSync();
      sendEvent({ type: 'botsUpdated' });
      return { ok: true, bot, message: BotTemplates.importedLine(bot) };
    } catch (err) { return { ok: false, error: 'Could not read that file.' }; }
  });

  // Piece 71: Marketplace packs, shared teams and the built-in gallery.
  ipcMain.handle('rook:marketplaceState', () => {
    if (mode === ABLITERATED) return { ok: true, off: true, line: Marketplace.ABLITERATED_LINE, body: Marketplace.ABLITERATED_BODY };
    const db = store.load();
    const saved = marketplaceStore.load();
    const bots = (db.bots || []).filter((b) => !b.archived).map((b) => ({ id: b.id, name: b.name, job: b.job || '', color: b.color || 'blue' }));
    return {
      ok: true, off: false, line: Marketplace.NO_LINK_LINE, noSecrets: Marketplace.NO_SECRETS_LINE,
      gallery: Marketplace.galleryPublic(), shared: saved.shared, added: saved.added, bots,
      minTeam: Marketplace.MIN_TEAM, maxTeam: Marketplace.MAX_TEAM,
    };
  });
  ipcMain.handle('rook:marketplaceAddGallery', (e, { key } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Marketplace.ABLITERATED_BODY };
    const g = Marketplace.galleryByKey(key);
    if (!g) return { ok: false, error: 'That gallery bot was not found.' };
    const db = store.load();
    const packed = { name: g.name, purpose: g.purpose, color: g.color, prompt: g.prompt, model: g.model, allowedTools: g.allowedTools, skills: g.skills, routines: g.routines };
    const now = Date.now();
    const added = marketplaceAddParsed(db, { kind: 'bot', teamName: '', handoff: '', bots: [packed] }, 'gallery', now);
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    const b = added[0];
    return { ok: true, bot: { id: b.id, name: b.name }, message: `Added ${b.name} from the gallery.`, added: b };
  });
  ipcMain.handle('rook:marketplaceShareBot', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Marketplace.ABLITERATED_BODY };
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === Number(id));
    if (!bot) return { ok: false, error: 'That bot no longer exists.' };
    const built = Marketplace.buildBotPack({ bot, skills: marketplaceSkillsFor(db, bot.id), routines: marketplaceRoutinesFor(db, bot.id) });
    if (!built.ok) return { ok: false, error: built.error, field: built.field, refused: !!built.refused };
    try {
      const out = await dialog.showSaveDialog(win, { title: 'Share bot pack', defaultPath: built.fileName, filters: [{ name: 'Rook pack', extensions: ['rookpack'] }] });
      if (out.canceled || !out.filePath) return { ok: false, canceled: true, error: 'Share canceled.' };
      const fileName = path.basename(out.filePath).endsWith(Marketplace.EXTENSION) ? path.basename(out.filePath) : path.basename(out.filePath) + Marketplace.EXTENSION;
      const target = path.join(path.dirname(out.filePath), fileName);
      fs.writeFileSync(target, built.text, 'utf8');
      marketplaceStore.recordShared({ kind: 'bot', name: bot.name, fileName, count: 1, filePath: target });
      return { ok: true, filePath: target, fileName, message: `Saved ${fileName}. ${Marketplace.NO_LINK_LINE} ${Marketplace.NO_SECRETS_LINE}` };
    } catch (err) { return { ok: false, error: 'Could not write that pack.' }; }
  });
  ipcMain.handle('rook:marketplaceExportTeam', async (e, { name, handoff, botIds } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Marketplace.ABLITERATED_BODY };
    const db = store.load();
    const ids = Array.isArray(botIds) ? botIds.map(Number).filter((n) => Number.isFinite(n)) : [];
    const members = ids.map((id) => {
      const bot = (db.bots || []).find((b) => Number(b.id) === id);
      return bot ? { bot, skills: marketplaceSkillsFor(db, bot.id), routines: marketplaceRoutinesFor(db, bot.id) } : null;
    }).filter(Boolean);
    const built = Marketplace.buildTeamPack({ name, handoff, members });
    if (!built.ok) return { ok: false, error: built.error, field: built.field, refused: !!built.refused };
    try {
      const out = await dialog.showSaveDialog(win, { title: 'Share team pack', defaultPath: built.fileName, filters: [{ name: 'Rook team pack', extensions: ['rookpack'] }] });
      if (out.canceled || !out.filePath) return { ok: false, canceled: true, error: 'Share canceled.' };
      const fileName = path.basename(out.filePath).endsWith(Marketplace.EXTENSION) ? path.basename(out.filePath) : path.basename(out.filePath) + Marketplace.EXTENSION;
      const target = path.join(path.dirname(out.filePath), fileName);
      fs.writeFileSync(target, built.text, 'utf8');
      marketplaceStore.recordShared({ kind: 'team', name: String(name || '').trim(), fileName, count: members.length, filePath: target });
      return { ok: true, filePath: target, fileName, message: `Saved team pack ${fileName} with ${members.length} bots. ${Marketplace.NO_LINK_LINE} ${Marketplace.NO_SECRETS_LINE}` };
    } catch (err) { return { ok: false, error: 'Could not write that team pack.' }; }
  });
  ipcMain.handle('rook:marketplacePickPack', async () => {
    if (mode === ABLITERATED) return { ok: false, error: Marketplace.ABLITERATED_BODY };
    try {
      const picked = await dialog.showOpenDialog(win, { title: 'Import pack', properties: ['openFile'], filters: [{ name: 'Rook pack', extensions: ['rookpack', 'rookbot', 'json'] }] });
      if (picked.canceled || !picked.filePaths || !picked.filePaths[0]) return { ok: false, canceled: true, error: 'Import canceled.' };
      const text = fs.readFileSync(picked.filePaths[0], 'utf8');
      const db = store.load();
      const res = Marketplace.parsePack(text, db.bots || []);
      if (!res.ok) return { ok: false, error: res.error, field: res.field, refused: !!res.refused };
      return { ok: true, preview: res.preview, packText: text, fileName: path.basename(picked.filePaths[0]) };
    } catch (err) { return { ok: false, error: 'Could not read that pack file.' }; }
  });
  ipcMain.handle('rook:marketplaceCommitImport', async (e, { packText } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: Marketplace.ABLITERATED_BODY };
    if (!packText) return { ok: false, error: 'That pack is empty.' };
    const db = store.load();
    const res = Marketplace.parsePack(packText, db.bots || []);
    if (!res.ok) return { ok: false, error: res.error, field: res.field, refused: !!res.refused };
    if (res.kind === 'team') return commitTeamPackText(packText, 'pack');
    const added = marketplaceAddParsed(db, res, 'pack', Date.now());
    store.save();
    syncService.requestSync();
    sendEvent({ type: 'botsUpdated' });
    const names = added.map((b) => b.name).join(', ');
    const message = res.kind === 'team' ? `Added team ${res.teamName}: ${names}.` : `Added ${names}.`;
    return { ok: true, added, message, kind: res.kind };
  });

  ipcMain.handle('rook:botChat', (e, { botId, sessionId } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Bot chats are off in Abliterated mode.' };
    const bot = activeBots().find((b) => Number(b.id) === Number(botId));
    if (!bot) return { ok: false, error: 'That bot is not in the bot list yet. Sync with the phone first.' };
    const botMemory = new Memory.MemoryService(store, { incognito: () => false, botId: Number(bot.id), channelId: () => channelState.activeChannelId });
    const all = chatsPayload({ botId: Number(bot.id), includeHidden: true }).sessions || [];
    let chosen = Number(sessionId) ? all.find((s) => Number(s.id) === Number(sessionId)) : null;
    if (!chosen) chosen = all.find((s) => !s.hidden && Number(s.id) === Number(mainSessionId)) || all.find((s) => !s.hidden) || all[0] || null;
    if (chosen) memory.markSessionRead(chosen.id);
    const messages = chosen ? memory.messagesForSession(chosen.id, 200).map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt, sessionId: m.sessionId })) : [];
    const cards = chosen ? memory.draftCards(chosen.id, Number(bot.id)) : [];
    for (const card of cards) messages.push({ id: 'draft-' + card.id, role: 'draft', content: '', createdAt: card.createdAt, sessionId: card.sessionId, card });
    messages.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    const handoffs = syncService.delegationRecords().filter((h) => Number(h.callerBotId) === Number(bot.id) || Number(h.targetBotId) === Number(bot.id));
    return { ok: true, bot: { id: Number(bot.id), name: bot.name || 'Bot', job: bot.job || '', paused: !!bot.paused, color: bot.color || 'blue', allowedModels: String(bot.allowedModels || ''), allowedProviders: String(bot.allowedProviders || '') }, lastModelUsed: lastModelUsedFor(bot.id), lastModelHeader: ModelAllowlist.headerLine(lastModelUsedFor(bot.id), mode === ABLITERATED), messages, handoffs, sessions: all, sessionId: chosen ? chosen.id : 0 };
  });

  ipcMain.handle('rook:saveSkill', (e, { name, steps, whenToUse }) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Skills are off in Abliterated mode. Nothing is saved.' };
    const r = memory.saveSkill(name, steps, { whenToUse: whenToUse || '' });
    if (!r.ok) return { ok: false, error: r.message.replace(/^Error: /, '') };
    syncService.requestSync();
    return { ok: true, skill: r.skill, message: r.message };
  });

  ipcMain.handle('rook:deleteFact', (e, { id }) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Memory is off in Abliterated mode.' };
    const ok = memory.deleteFact(Number(id));
    if (ok) syncService.requestSync();
    return { ok };
  });

  ipcMain.handle('rook:syncNow', async () => {
    await syncService.syncNow();
    return { ok: true, sync: syncService.status() };
  });

  ipcMain.handle('rook:controlSet', async (e, { enabled }) => {
    if (mode === ABLITERATED) return { ok: false, error: Control.ControlRules.ABLITERATED_LINE, control: controlService.uiState() };
    const r = await controlService.setEnabled(!!enabled);
    return { ...r, control: controlService.uiState() };
  });

  ipcMain.handle('rook:controlStop', async () => {
    if (mode === ABLITERATED) return { ok: false, error: Control.ControlRules.ABLITERATED_LINE, control: controlService.uiState() };
    const r = await controlService.stop('Stopped on the laptop.');
    return { ...r, control: controlService.uiState() };
  });

  ipcMain.handle('rook:githubSignIn', async (e, payload = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Sync is off in Abliterated mode.' };
    const p = payload && typeof payload === 'object' ? payload : {};
    const wantedAccountId = String(p.accountId || '').trim();
    if (syncService.signedIn() && !wantedAccountId) {
      await syncService.pull();
      return { ok: true, login: syncService.login(), sync: syncService.status() };
    }
    const flow = new GitHub.GitHubDeviceFlow();
    const result = await GitHub.signInWithDeviceFlow({
      flow,
      auth,
      apiBase: process.env.ROOK_GITHUB_API_BASE || 'https://api.github.com',
      openUrl: async (url) => { await shell.openExternal(url); },
      onCode: (code) => sendEvent({ type: 'githubCode', userCode: code.userCode, verificationUri: code.verificationUri }),
    });
    if (result.ok) {
      await syncService.pull();
      const login = String(auth.login() || result.login || 'GitHub').trim();
      const meta = connectorAccountAddMeta('github', { id: wantedAccountId || undefined, label: p.label || login, address: '@' + login, signedIn: true });
      if (meta.ok) {
        let st = meta.state;
        for (const a of st.github.accounts) st = ConnectorAccounts.setSignedIn(st, 'github', a.id, a.id === meta.account.id, Date.now()).state || st;
        saveConnectorAccountsRaw(st);
      }
      sendEvent({ type: 'sync', chat: mode === NORMAL ? displayItems() : [], handoffs: mode === NORMAL ? syncService.delegationRecords() : [], sync: syncService.status() });
    }
    return { ...result, sync: syncService.status(), accounts: result.ok ? connectorAccountsPublic() : undefined };
  });

  ipcMain.handle('rook:settings', () => ({ ...state(), memoryPath: path.join(appDataDir(), 'memory.json') }));

  ipcMain.handle('rook:updateCheck', async () => checkForUpdate({ manual: true }));

  ipcMain.handle('rook:whatsNewClose', () => {
    whatsNew = { ...whatsNew, show: false };
    return { ok: true, whatsNew: publicWhatsNew() };
  });

  ipcMain.handle('rook:updateStart', async () => startUpdate());

  ipcMain.handle('rook:updateSkip', () => {
    if (update.version) {
      skippedVersion = update.version;
      updatePersist.skippedVersion = skippedVersion;
      Updates.writeSkipped(skippedFile, skippedVersion);
      writeUpdatePersist();
      update = { ...update, available: false, phase: 'skipped', suppressed: false, error: '' };
      emitUpdate();
    }
    return { ok: true, update: publicUpdate() };
  });

  ipcMain.handle('rook:localModelTest', async (e, { baseUrl, model }) => {
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    const b = String(baseUrl == null ? '' : baseUrl).trim();
    const m = String(model == null ? '' : model).trim();
    const ep = Endpoints.local(b, m);
    if (!ep) {
      const error = (!b || !m)
        ? 'Fill in the base URL and model name first.'
        : 'Base URL must start with http:// or https://.';
      localModel.setResult({ baseUrl: b, model: m, ok: false, error });
      return { ok: false, error, localModel: localModel.info() };
    }
    busy = true;
    try {
      const reply = await Models.chat(
        ep,
        'You are a connection check. Reply with the single word OK.',
        [{ role: 'user', content: 'Reply with the single word OK.' }],
        { signal: AbortSignal.timeout(30000), nonStream: true }
      );
      const text = String(reply).trim();
      localModel.setResult({ baseUrl: b, model: m, ok: true, reply: text });
      return { ok: true, reply: text, model: `${ep.displayName} (${ep.model})`, localModel: localModel.info() };
    } catch (err) {
      const error = err && err.message ? err.message : 'The local model call failed.';
      localModel.setResult({ baseUrl: b, model: m, ok: false, error });
      return { ok: false, error, localModel: localModel.info() };
    } finally {
      busy = false;
      schedulePendingUpdate();
    }
  });

  ipcMain.handle('rook:checkConnection', async () => {
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    const eps = endpointsFor(false);
    if (eps.length === 0) return { ok: false, error: 'No model is set for this mode in this build.' };
    const ep = eps[0];
    busy = true;
    try {
      const reply = await Models.chat(ep, 'You are a connection check. Reply with the single word OK.', [{ role: 'user', content: 'Connection check. Reply with the single word OK.' }], { signal: AbortSignal.timeout(45000) });
      return { ok: true, reply: String(reply).trim(), model: `${ep.displayName} (${ep.model})`, mode };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : 'The model call failed.' };
    } finally {
      busy = false;
      schedulePendingUpdate();
    }
  });

  ipcMain.handle('rook:openFile', async (e, { path: filePath }) => {
    if (!filePath || !files.isInside(filePath) || !fs.existsSync(filePath)) return { ok: false, error: 'That file is not in Rook\'s folder.' };
    const err = await shell.openPath(filePath);
    return err ? { ok: false, error: err } : { ok: true };
  });

  ipcMain.handle('rook:fileView', async (e, { path: filePath }) => {
    if (!filePath || !files.isInside(filePath) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return { ok: false, error: 'That file is not in Rook\'s folder.' };
    return Viewer.viewFile(filePath);
  });

  ipcMain.handle('rook:fileDataUrl', async (e, { path: filePath }) => {
    if (!filePath || !files.isInside(filePath) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return { ok: false, error: 'That file is not in Rook\'s folder.' };
    const name = path.basename(filePath);
    const ext = path.extname(name).slice(1).toLowerCase();
    if (!['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return { ok: false, error: 'That file is not a picture.' };
    if (fs.statSync(filePath).size > 8 * 1024 * 1024) return { ok: false, error: 'That picture is too large to preview.' };
    try {
      const b64 = fs.readFileSync(filePath).toString('base64');
      return { ok: true, dataUrl: `data:${Files.mimeFor(name)};base64,${b64}` };
    } catch (err) {
      return { ok: false, error: 'Could not read that picture.' };
    }
  });

  ipcMain.handle('rook:pickAttachments', async () => {
    if (busy) return { ok: true, attachments: [], errors: ['Wait for the current task to finish first.'] };
    const res = await dialog.showOpenDialog(win, {
      title: 'Attach files for Rook',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Readable files', extensions: ['txt', 'md', 'csv', 'tsv', 'json', 'log', 'html', 'htm', 'xlsx', 'pdf', 'docx', 'png', 'jpg', 'jpeg', 'webp', 'gif'] },
        { name: 'Pictures, PDFs, audio and video', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'pdf', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'mp4', 'mkv', 'mov', 'avi', 'webm', 'm4v'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths.length) return { ok: true, attachments: [], errors: [], limits: Media.limitsLine() };
    const prepared = await preparePickedPaths(res.filePaths);
    return { ok: true, attachments: prepared.attachments, errors: prepared.errors, limits: Media.limitsLine() };
  });
  ipcMain.handle('rook:attachDropped', async (e, { paths } = {}) => {
    if (busy) return { ok: true, attachments: [], errors: ['Wait for the current task to finish first.'] };
    if (mode === ABLITERATED) return { ok: true, attachments: [], errors: ['Attach from the button in Abliterated mode. Nothing is kept.'] };
    const list = (Array.isArray(paths) ? paths : []).filter((p) => typeof p === 'string' && p && fs.existsSync(p) && fs.statSync(p).isFile());
    const prepared = await preparePickedPaths(list);
    return { ok: true, attachments: prepared.attachments, errors: prepared.errors.length ? prepared.errors : (list.length === 0 ? ['Drop a file from your computer onto the chat.'] : []), limits: Media.limitsLine() };
  });

  ipcMain.handle('rook:openUrl', async (e, { url }) => {
    const raw = String(url || '').trim();
    if (!/^https?:\/\//i.test(raw)) return { ok: false, error: 'Only http and https links can open.' };
    try { await shell.openExternal(raw); return { ok: true }; } catch (err) { return { ok: false, error: 'Could not open the link.' }; }
  });

  ipcMain.handle('rook:copy', (e, { text }) => {
    clipboard.writeText(String(text || ''));
    return { ok: true };
  });

  ipcMain.handle('rook:timers', () => {
    if (mode === ABLITERATED) return { incognito: true, timers: [] };
    return { incognito: false, timers: timerService.uiList() };
  });

  ipcMain.handle('rook:timerToggle', (e, { id }) => {
    const idNum = Number(id);
    if (!Number.isFinite(idNum)) return { ok: false, error: 'That timer is not valid.' };
    const t = store.timer(idNum);
    if (!t) return { ok: false, error: 'That timer no longer exists.' };
    const r = t.enabled ? timerService.pause(idNum) : timerService.resume(idNum);
    return { ok: !!r.ok, message: r.message, error: r.ok ? '' : r.message, timers: mode === ABLITERATED ? [] : timerService.uiList() };
  });

  ipcMain.handle('rook:timerDelete', (e, { id }) => {
    const r = timerService.cancel(Number(id));
    return { ok: !!r.ok, message: r.message, error: r.ok ? '' : r.message, timers: mode === ABLITERATED ? [] : timerService.uiList() };
  });

  ipcMain.handle('rook:timerTest', (e, { id }) => {
    const r = timerService.testNow(Number(id));
    return { ok: !!r.ok, message: r.message, error: r.ok ? '' : r.message };
  });

  ipcMain.handle('rook:alarmsList', () => ({ ...alarmService.state(), bots: activeBots().map((b) => ({ id: b.id, name: b.name })) }));
  ipcMain.handle('rook:alarmsSave', (e, payload) => {
    if (mode === ABLITERATED) return { ok: false, error: Alarms.ABL_REFUSAL, state: alarmService.state() };
    const d = payload && typeof payload === 'object' ? payload : {};
    const type = d.type === 'reminder' ? 'reminder' : 'alarm';
    let label = String(d.label || '').trim();
    if (!label) label = type === 'alarm' ? 'wake up' : 'reminder';
    const hour = Number(d.hour);
    const minute = Number(d.minute);
    if (!Number.isFinite(hour) || hour < 0 || hour > 23 || !Number.isFinite(minute) || minute < 0 || minute > 59) {
      return { ok: false, error: 'Pick a time for the alarm.', state: alarmService.state() };
    }
    const kind = ['daily', 'weekdays', 'weekly'].includes(String(d.kind)) ? String(d.kind) : 'once';
    const dayOfWeek = Number(d.dayOfWeek) || 1;
    let fireAt = 0;
    if (kind === 'once') {
      const now = Date.now();
      const t = new Date(now); t.setHours(hour, minute, 0, 0);
      if (t.getTime() <= now) t.setDate(t.getDate() + 1);
      fireAt = t.getTime();
    }
    const wakePrompt = String(d.wakePrompt || '').trim();
    let botId = Number(d.botId) || 1;
    const bots = activeBots();
    const bot = bots.find((b) => Number(b.id) === botId) || bots.find((b) => Number(b.id) === 1) || { id: 1, name: 'Rook' };
    botId = Number(bot.id) || 1;
    const res = alarmService.create({ type, label, kind, hour, minute, dayOfWeek, fireAt, whenText: '', wakePrompt, botId, botName: bot.name || 'Rook' });
    if (!res.ok) return { ok: false, error: res.error, state: alarmService.state() };
    if (mode === NORMAL) sendEvent({ type: 'alarmsUpdated', alarms: alarmService.state() });
    return { ok: true, alarm: res.alarm, message: res.message, state: alarmService.state() };
  });
  ipcMain.handle('rook:alarmsToggle', (e, { id, enabled }) => {
    const r = alarmService.toggle(Number(id), !!enabled);
    if (mode === NORMAL) sendEvent({ type: 'alarmsUpdated', alarms: alarmService.state() });
    return { ...r, state: alarmService.state() };
  });
  ipcMain.handle('rook:alarmsDelete', (e, { id }) => {
    const r = alarmService.remove(Number(id));
    alarmRelaxWindow();
    if (mode === NORMAL) sendEvent({ type: 'alarmsUpdated', alarms: alarmService.state() });
    return { ...r, state: alarmService.state() };
  });
  ipcMain.handle('rook:alarmsSnooze', (e, { id, minutes }) => {
    const r = alarmService.snooze(Number(id), Number(minutes) || 5);
    alarmRelaxWindow();
    if (mode === NORMAL) sendEvent({ type: 'alarmsUpdated', alarms: alarmService.state() });
    return { ...r, state: alarmService.state() };
  });
  ipcMain.handle('rook:alarmsDismiss', (e, { id }) => {
    const r = alarmService.dismiss(Number(id));
    alarmRelaxWindow();
    if (mode === NORMAL) sendEvent({ type: 'alarmsUpdated', alarms: alarmService.state() });
    return { ...r, state: alarmService.state() };
  });

  ipcMain.handle('rook:lrwGet', () => {
    if (mode === ABLITERATED) return { ok: true, off: true, line: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === 1) || { followUpAutoSend: false };
    return { ok: true, off: false, workspace: ws, money: Lrw.moneyView(ws), summary: Lrw.summaryText(ws), file: lrwWorkspace.filePath, followUpAutoSend: !!bot.followUpAutoSend };
  });

  ipcMain.handle('rook:lrwDashboard', (e, opts = {}) => {
    if (mode === ABLITERATED) return { ok: true, off: true, line: 'Abliterated mode: the Local Reach Workshop dashboard is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    const period = String((opts && opts.period) || '7d');
    return { ok: true, off: false, workspace: ws, dashboard: Dashboard.computeDashboard(ws), metrics: LrwMetrics.computeLrwMetrics(ws, period) };
  });

  ipcMain.handle('rook:lrwWeekly', (e, opts = {}) => {
    if (mode === ABLITERATED) return { ok: true, off: true, line: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    const offset = Math.trunc(Number((opts && opts.offsetWeeks) || 0));
    return { ok: true, off: false, review: LrwWeekly.weeklyReview(ws, Date.now(), offset) };
  });

  ipcMain.handle('rook:lrwWeeklySave', async (e, opts = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    const review = LrwWeekly.weeklyReview(ws, Date.now(), Math.trunc(Number((opts && opts.offsetWeeks) || 0)));
    try {
      const dir = docsDir();
      fs.mkdirSync(dir, { recursive: true });
      const target = path.join(dir, review.fileName);
      fs.writeFileSync(target, review.markdown, 'utf8');
      return { ok: true, fileName: review.fileName, path: target, message: `Saved ${review.fileName} in Rook documents.` };
    } catch (err) {
      return { ok: false, error: 'Could not save the weekly review file.' };
    }
  });

  ipcMain.handle('rook:lrwMonthly', (e, opts = {}) => {
    if (mode === ABLITERATED) return { ok: true, off: true, line: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    const offset = Math.trunc(Number((opts && opts.offsetMonths) || 0));
    const client = String((opts && opts.client) || '');
    return { ok: true, off: false, report: LrwMonthly.monthlyReview(ws, Date.now(), offset, client) };
  });

  ipcMain.handle('rook:lrwReportSave', async (e, opts = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    const report = LrwMonthly.monthlyReview(ws, Date.now(), Math.trunc(Number((opts && opts.offsetMonths) || 0)), String((opts && opts.client) || ''));
    try {
      const dir = docsDir();
      fs.mkdirSync(dir, { recursive: true });
      const target = path.join(dir, report.fileName);
      fs.writeFileSync(target, report.markdown, 'utf8');
      return { ok: true, fileName: report.fileName, path: target, message: `Saved ${report.fileName} in Rook documents.` };
    } catch (err) {
      return { ok: false, error: 'Could not save the client report file.' };
    }
  });

  ipcMain.handle('rook:dashboardDetail', (e, { key }) => {
    if (mode === ABLITERATED) return { ok: false, off: true, error: 'Abliterated mode: the Local Reach Workshop dashboard is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    return { ok: true, detail: Dashboard.dashboardDetail(ws, String(key || ''), Dashboard.computeDashboard(ws)) };
  });

  ipcMain.handle('rook:lrwSetSchedule', async (e, { time }) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const r = await lrwWorkspace.setScheduleTime(time);
    if (r.ok) sendEvent({ type: 'lrwUpdated' });
    return r;
  });

  ipcMain.handle('rook:lrwRunNow', async () => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    return runLrwTurn('manual');
  });

  function lrwRunner() {
    const db = store.load();
    const bot = (db.bots || []).find((b) => Number(b.id) === 1) || { followUpAutoSend: false };
    return new Tools.ToolRunner({
    videoStart: toolVideoStart,
      memory, files, readers: Readers, keys, lrw: lrwWorkspace, ownEmail, connections,
      libraryAdd: (item) => syncService.recordLibraryItem(item),
      approve: (details) => askApproval(details && details.action, details, { botId: 1, botName: 'Rook', chat: 'Local Reach Workshop' }),
      vault: vaultTool,
      payment: paymentTool,
      onBlocked: logPermissionBlock,
      autoFollowUp: () => !!bot.followUpAutoSend,
    });
  }

  ipcMain.handle('rook:lrwApproveSend', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is sent or saved.' };
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    const r = await LrwTools.run(lrwRunner(), 'lrw_send_draft', { id });
    if (r && r.ok) sendEvent({ type: 'lrwUpdated' });
    return { ok: !!(r && r.ok), message: r ? r.text : 'Nothing was sent.', error: r && !r.ok ? r.text : '' };
  });

  ipcMain.handle('rook:lrwFollowUpSend', async (e, { lead } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is sent or saved.' };
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    const r = await LrwTools.run(lrwRunner(), 'lrw_send_follow_up', { lead });
    if (r && r.ok) sendEvent({ type: 'lrwUpdated' });
    return { ok: !!(r && r.ok), message: r ? r.text : 'Nothing was sent.', error: r && !r.ok ? r.text : '' };
  });

  ipcMain.handle('rook:lrwFollowUpAction', async (e, { lead, action } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    const l = Outreach.findLead(ws, lead);
    if (!l) return { ok: false, error: 'That lead was not found.' };
    const at = Date.now();
    let event = null;
    const r = await lrwWorkspace.update((w) => {
      const row = Outreach.findLead(w, lead);
      if (!row) return;
      if (action === 'pause') event = Outreach.pause(w, row, at);
      else if (action === 'resume') event = Outreach.resume(w, row, at);
      else if (action === 'stop') event = Outreach.stop(w, row, at, 'stopped', 'stopped');
    });
    if (!r) return { ok: false, error: 'Local Reach Workshop cannot save right now.' };
    sendEvent({ type: 'lrwUpdated' });
    return { ok: true, message: action === 'pause' ? `Paused follow-ups for ${l.name}.` : action === 'resume' ? `Resumed follow-ups for ${l.name}.` : `Stopped follow-ups for ${l.name}.`, workspace: r };
  });

  ipcMain.handle('rook:lrwDealWon', async (e, { lead } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const at = Date.now();
    let res = null;
    const ws = await lrwWorkspace.update((w) => { res = Deals.markWon(w, lead, at); });
    if (!ws || !res || !res.ok) return { ok: false, error: (res && res.error) || 'Could not mark that demo won. Nothing changed.' };
    sendEvent({ type: 'lrwUpdated' });
    return {
      ok: true,
      message: res.created ? `Marked ${res.deal.lead} as a won deal for ${Deals.money(res.deal.priceCents)}.` : `${res.deal.lead} is already a deal.`,
      workspace: ws, deal: res.deal, created: !!res.created,
    };
  });

  ipcMain.handle('rook:lrwWordingPerformance', async () => {
    if (mode === ABLITERATED) return { ok: false, off: true, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    return { ok: true, performance: Performance.performance(ws, Date.now()) };
  });

  ipcMain.handle('rook:lrwWordingKeep', async (e, { draft } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const at = Date.now();
    let res = null;
    const ws = await lrwWorkspace.update((w) => { res = Performance.keepWording(w, draft, at); });
    if (!ws || !res || !res.ok) return { ok: false, error: (res && res.error) || 'Could not keep that wording. Nothing changed.' };
    sendEvent({ type: 'lrwUpdated' });
    return { ok: true, message: res.message, draft: res.draft || null, workspace: ws };
  });

  ipcMain.handle('rook:lrwWordingDrop', async (e, { draft } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const at = Date.now();
    let res = null;
    const ws = await lrwWorkspace.update((w) => { res = Performance.dropWording(w, draft, at); });
    if (!ws || !res || !res.ok) return { ok: false, error: (res && res.error) || 'Could not drop that wording. Nothing changed.' };
    sendEvent({ type: 'lrwUpdated' });
    return { ok: true, message: res.message, draft: res.draft || null, workspace: ws };
  });

  ipcMain.handle('rook:lrwPipelineBoard', async (e, { filter } = {}) => {
    if (mode === ABLITERATED) return { ok: false, off: true, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const ws = lrwWorkspace.load();
    return { ok: true, board: Pipeline.board(ws, filter || 'all', Date.now()) };
  });

  ipcMain.handle('rook:lrwPipelineLog', async (e, { lead, action, note, ref } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const at = Date.now();
    let res = null;
    const ws = await lrwWorkspace.update((w) => { res = Pipeline.logAction(w, lead, action, { note, ref }, at); });
    if (!ws || !res || !res.ok) return { ok: false, error: (res && res.error) || 'Could not log that action. Nothing changed.' };
    sendEvent({ type: 'lrwUpdated' });
    return { ok: true, message: res.message, duplicate: !!res.duplicate, event: res.event || null, workspace: ws };
  });

  ipcMain.handle('rook:lrwPipelineStage', async (e, { lead, stage } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const at = Date.now();
    let res = null;
    const ws = await lrwWorkspace.update((w) => { res = Pipeline.setStageOverride(w, lead, stage, at); });
    if (!ws || !res || !res.ok) return { ok: false, error: (res && res.error) || 'Could not set that stage. Nothing changed.' };
    sendEvent({ type: 'lrwUpdated' });
    return { ok: true, message: res.message, stage: res.stage, workspace: ws };
  });

  ipcMain.handle('rook:lrwDealLost', async (e, { deal } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const at = Date.now();
    let res = null;
    const ws = await lrwWorkspace.update((w) => { res = Deals.markLost(w, deal, at); });
    if (!ws || !res || res.error) return { ok: false, error: (res && res.error) || 'Could not mark that deal lost.', workspace: ws || null };
    sendEvent({ type: 'lrwUpdated' });
    return { ok: true, message: `Marked ${res.deal.lead} as lost.`, workspace: ws, deal: res.deal };
  });

  ipcMain.handle('rook:lrwCreatePaymentLink', async (e, { deal } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is sent or saved.' };
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    const r = await LrwTools.run(lrwRunner(), 'lrw_create_payment_link', { deal });
    if (r && r.ok) sendEvent({ type: 'lrwUpdated' });
    return { ok: !!(r && r.ok), message: r ? r.text : 'No payment link was made.', error: r && !r.ok ? r.text : '', workspace: lrwWorkspace.load() };
  });

  ipcMain.handle('rook:lrwRefreshDeals', async (e, { deal } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    const r = await LrwTools.run(lrwRunner(), 'lrw_refresh_deals', deal ? { deal } : {});
    if (r && r.ok) sendEvent({ type: 'lrwUpdated' });
    return { ok: !!(r && r.ok), message: r ? r.text : 'Nothing was checked.', error: r && !r.ok ? r.text : '', workspace: lrwWorkspace.load() };
  });

  ipcMain.handle('rook:lrwInvoiceFollowUp', async (e, { deal } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is sent or saved.' };
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    const r = await LrwTools.run(lrwRunner(), 'lrw_send_follow_up', { deal });
    if (r && r.ok) sendEvent({ type: 'lrwUpdated' });
    return { ok: !!(r && r.ok), message: r ? r.text : 'Nothing was sent.', error: r && !r.ok ? r.text : '', workspace: lrwWorkspace.load() };
  });

  ipcMain.handle('rook:lrwOpenDemo', async (e, { file }) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    const target = file && path.isAbsolute(String(file)) ? String(file) : path.join(docsDir(), path.basename(String(file || '')));
    if (!file || !files.isInside(target) || !fs.existsSync(target)) return { ok: false, error: 'That demo page was not found in Rook\'s folder.' };
    const err = await shell.openPath(target);
    return err ? { ok: false, error: err } : { ok: true };
  });

  ipcMain.handle('rook:workflowsGet', () => {
    if (mode === ABLITERATED) return { ok: true, off: true, line: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.', workflows: [] };
    const ws = lrwWorkspace.load();
    return { ok: true, off: false, workflows: Lrw.listWorkflows(ws), legacy: ws.workflow };
  });

  ipcMain.handle('rook:workflowSave', async (e, { workflow }) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Workflows are off. Nothing is saved.' };
    if (!workflow || typeof workflow !== 'object') return { ok: false, error: 'No workflow given.' };
    const ws = lrwWorkspace.load();
    const id = String(workflow.id || '');
    const exists = (ws.workflows || []).some((x) => x.id === id) || (!id && false);
    let saved;
    await lrwWorkspace.update((w) => {
      saved = exists ? Lrw.updateWorkflow(w, id, workflow) : Lrw.addWorkflow(w, { ...workflow, id: workflow.id || undefined });
      if (!exists && !id) saved = w.workflows[w.workflows.length - 1];
      if (saved && saved.id === 'money-loop') Lrw.syncLegacyWorkflow(w, saved);
    });
    sendEvent({ type: 'lrwUpdated' });
    return { ok: true, workflow: saved, workflows: Lrw.listWorkflows(lrwWorkspace.load()) };
  });

  ipcMain.handle('rook:workflowDelete', async (e, { id }) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Workflows are off. Nothing is saved.' };
    let ok = false;
    await lrwWorkspace.update((w) => { ok = Lrw.deleteWorkflow(w, id); });
    if (ok) sendEvent({ type: 'lrwUpdated' });
    return { ok, error: ok ? '' : 'That workflow cannot be deleted.' };
  });

  ipcMain.handle('rook:workflowToggle', async (e, { id, enabled }) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Workflows are off. Nothing is saved.' };
    let wf = null;
    await lrwWorkspace.update((w) => { wf = Lrw.updateWorkflow(w, id, { enabled: enabled !== false }); });
    if (wf) sendEvent({ type: 'lrwUpdated' });
    return { ok: !!wf, workflow: wf, error: wf ? '' : 'That workflow was not found.' };
  });

  ipcMain.handle('rook:workflowRun', async (e, { id }) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Abliterated mode: Local Reach Workshop is off. Nothing is read or written.' };
    if (busy || updating) return { ok: false, error: 'Wait for the current task to finish first.' };
    const ws = lrwWorkspace.load();
    const wf = Lrw.listWorkflows(ws).find((x) => x.id === id);
    if (!wf) return { ok: false, error: 'That workflow was not found.' };
    if (!wf.enabled) return { ok: false, error: 'Turn this workflow on first.' };
    if (botPaused(1)) return pausedReply(1);
    if (id === 'money-loop') return runLrwTurn('manual');
    return runCustomWorkflow(id);
  });

  ipcMain.handle('rook:locationGet', () => ({ ok: true, city: loadLocation().city || '' }));
  ipcMain.handle('rook:locationSet', (e, { city } = {}) => ({ ok: true, city: saveLocation(city) }));
  ipcMain.handle('rook:pagesList', () => (mode === ABLITERATED ? { ok: true, pages: [] } : { ok: true, pages: pageStore.all() }));
  ipcMain.handle('rook:pagesRemove', async (e, { id } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Share is off in Abliterated mode.' };
    const page = pageStore.all().find((p) => p.id === id);
    if (!page) return { ok: false, error: 'That page is not in the saved list.' };
    const service = new Pages.PagesService({ token: auth.token(), base: process.env.ROOK_GITHUB_API_BASE || 'https://api.github.com' });
    const out = await Pages.removePage(page, service);
    if (out.error) { pageStore.upsert(out); return { ok: false, error: out.error, page: out }; }
    pageStore.remove(page.id);
    return { ok: true, removed: true, page: out };
  });
  ipcMain.handle('rook:pagesShare', async (e, { text } = {}) => {
    if (mode === ABLITERATED) return { ok: false, error: 'Share is off in Abliterated mode. No page is made or published.' };
    const clean = String(text || '').trim();
    if (!clean) return { ok: false, error: 'There is nothing to share.' };
    const pageRule = AutoReview.AutoReviewRules.evaluatePublicPage(ruleStore.rules());
    if (pageRule) {
      try { ruleStore.addRunLog(Date.now(), pageRule.name, 'Publish a public page', 'denied'); } catch (e) { /* run log is best effort */ }
      return { ok: false, error: AutoReview.AutoReviewRules.denyLine(pageRule.name, 'the page was not published.') };
    }
    const draft = Pages.makeDraft(clean, Date.now(), keys);
    pageStore.upsert(draft);
    const service = new Pages.PagesService({ token: auth.token(), base: process.env.ROOK_GITHUB_API_BASE || 'https://api.github.com' });
    const out = await Pages.publishDraft(draft, service, Date.now(), keys);
    pageStore.upsert(out);
    if (!out.published) return { ok: false, error: out.error || 'Could not publish the page. The content is saved on this laptop.', page: out };
    try {
      await syncService.recordLibraryItem({ botId: 1, kind: 'page', title: Library.titleFromText(clean), ref: out.url, preview: out.url, createdAt: Date.now() });
    } catch (e) { /* library record is best effort; the page itself is saved */ }
    const opts = {
      type: 'info',
      title: 'Page published',
      message: 'Public link:\n' + out.url + '\n\nAnyone with this link can open the page.',
      detail: 'The link is shown only here to you. A saved copy is in %APPDATA%/Rook/pages.json.',
      buttons: ['Copy link', 'Remove page', 'Close'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    };
    let choice;
    try { choice = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts); }
    catch (err) { return { ok: true, page: out }; }
    if (choice.response === 0) {
      clipboard.writeText(out.url);
      return { ok: true, page: out, copied: true };
    }
    if (choice.response === 1) {
      const removed = await Pages.removePage(out, service);
      if (removed.error) { pageStore.upsert(removed); return { ok: false, error: removed.error, page: removed }; }
      pageStore.remove(out.id);
      return { ok: true, removed: true, page: removed };
    }
    return { ok: true, page: out };
  });

  ipcMain.handle('rook:emailGet', async () => {
    if (mode === ABLITERATED) return { ok: true, off: true, address: '', line: OwnEmail.ABL_OFF };
    if (!ownEmail) return { ok: true, off: false, address: '', line: OwnEmail.UNAVAILABLE };
    let info = ownEmail.getInfo();
    if (!info.address) {
      const out = await ownEmail.ensureInbox();
      info = ownEmail.getInfo();
      if (!out.ok) info.line = OwnEmail.UNAVAILABLE;
    }
    return info;
  });

  ipcMain.handle('rook:appSettingsGet', () => {
    let startWithWindows = false;
    try { if (process.platform === 'win32') startWithWindows = !!app.getLoginItemSettings().openAtLogin; } catch (e) { startWithWindows = false; }
    return { ok: true, platform: process.platform, startWithWindows, trayActive: !!tray, version: VERSION };
  });

  ipcMain.handle('rook:startWithWindowsSet', (e, { enabled }) => {
    if (process.platform !== 'win32') return { ok: false, error: 'Start with Windows is only available on Windows.' };
    try {
      app.setLoginItemSettings({ openAtLogin: !!enabled, args: ['--hidden'] });
      return { ok: true, startWithWindows: !!app.getLoginItemSettings().openAtLogin };
    } catch (err) {
      return { ok: false, error: 'Could not change the start with Windows setting.' };
    }
  });

  // Piece 63: one trigger system on top of the durable queue.
  const triggerStateWithBots = () => ({
    ...triggerService.state(),
    githubSignedIn: auth.signedIn(),
    bots: (mode === ABLITERATED ? [] : activeBots()).map((b) => ({ id: Number(b.id) || 1, name: b.name || 'Rook' })),
  });
  ipcMain.handle('rook:triggersList', () => {
    if (mode === ABLITERATED) return { ok: true, ...triggerService.state() };
    return triggerStateWithBots();
  });
  ipcMain.handle('rook:triggersSave', (e, { trigger }) => triggerService.saveTrigger(trigger || {}));
  ipcMain.handle('rook:triggersDelete', (e, { id }) => triggerService.deleteTrigger(String(id || '')));
  ipcMain.handle('rook:triggersToggle', (e, { id, enabled }) => triggerService.setEnabled(String(id || ''), !!enabled));
  ipcMain.handle('rook:triggersRunOnce', (e, { id }) => triggerService.runOnceNow(String(id || '')));
  ipcMain.handle('rook:triggersCheckNow', (e, { id }) => triggerService.checkTrigger(String(id || ''), { force: true }));
  ipcMain.handle('rook:triggersPickPath', async () => {
    if (mode === ABLITERATED) return { ok: false, error: Triggers.ABL_REFUSAL };
    try {
      const picked = await dialog.showOpenDialog(win, { title: 'Choose a file or folder for Rook to watch', properties: ['openFile', 'openDirectory'] });
      if (picked.canceled || !picked.filePaths || !picked.filePaths.length) return { ok: false, canceled: true };
      return { ok: true, path: picked.filePaths[0] };
    } catch (e) { return { ok: false, error: 'Could not open the picker.' }; }
  });
  ipcMain.handle('rook:triggersSlackToken', (e, { token }) => triggerService.saveSlackToken(String(token || '')));
  ipcMain.handle('rook:triggersWebhookCreate', (e, payload) => triggerService.createWebhook(payload));
  ipcMain.handle('rook:triggersWebhookRotate', (e, payload) => triggerService.rotateWebhook(payload && payload.id ? String(payload.id) : undefined));
  ipcMain.handle('rook:triggersWebhookOff', () => triggerService.webhookOff());
  ipcMain.handle('rook:triggersPollNow', async () => {
    if (mode === ABLITERATED) return { ok: false, error: Triggers.ABL_REFUSAL, ...triggerService.state() };
    return triggerService.poll({ force: true });
  });
  ipcMain.handle('rook:triggersGithubRepos', async () => {
    if (mode === ABLITERATED) return { ok: false, error: Triggers.ABL_REFUSAL, repos: [] };
    const token = auth.token();
    if (!token) return { ok: false, error: 'GitHub is not connected. Sign in with GitHub in Settings first, or type owner/repo.', repos: [] };
    try {
      const res = await fetch(`${GITHUB_API_BASE}/user/repos?sort=updated&per_page=50`, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'Rook-Desktop/0.14.0' },
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) return { ok: false, error: `GitHub error ${res.status}: ${(body && body.message) || 'request failed'}`, repos: [] };
      const repos = (Array.isArray(body) ? body : []).map((r) => ({ fullName: String(r.full_name || ''), private: !!r.private, defaultBranch: String(r.default_branch || 'main') })).filter((r) => r.fullName);
      return { ok: true, repos };
    } catch (e) { return { ok: false, error: 'GitHub is unreachable: ' + (e && e.message ? e.message : 'network error'), repos: [] }; }
  });

  // Piece 42: Vault. Abliterated reads and writes nothing. Plain passwords never reach the window.
  ipcMain.handle('rook:vaultGet', () => {
    if (mode === NORMAL) vaultSession.touch(Date.now());
    return vaultState();
  });
  ipcMain.handle('rook:vaultSetPin', (e, { pin } = {}) => {
    if (mode !== NORMAL || !vaultStore.available()) return { ...vaultState(), ok: false, error: mode === ABLITERATED ? Vault.VaultRules.ABL_OFF_BODY : Vault.VaultRules.UNAVAILABLE_LINE };
    const r = vaultPin.set(pin);
    if (!r.ok) return { ...vaultState(), ok: false, error: r.error };
    return { ...vaultState(), ok: true, message: 'Vault PIN set. Enter it to unlock the Vault.' };
  });
  ipcMain.handle('rook:vaultUnlock', (e, { pin } = {}) => {
    if (mode !== NORMAL || !vaultStore.available()) return vaultState();
    if (!vaultPin.isSet()) return { ...vaultState(), ok: false, error: Vault.VaultRules.PIN_NO_PIN, pinError: true };
    const r = vaultPin.verify(pin, Date.now());
    if (!r.ok) {
      vaultSession.lock();
      return { ...vaultState(), ok: false, error: r.error, pinError: true, locked: true, lockedUntil: r.lockUntil || vaultPin.lockUntil() };
    }
    vaultSession.unlock(Date.now());
    vaultClipboard.clearNow();
    startVaultIdleTimer();
    return vaultState();
  });
  ipcMain.handle('rook:vaultLock', () => { lockVaultNow(); return vaultState(); });
  ipcMain.handle('rook:vaultTouch', () => {
    if (mode !== NORMAL) return { ok: false };
    vaultSession.touch(Date.now());
    return { ok: true };
  });
  ipcMain.handle('rook:vaultAdd', (e, payload) => {
    if (mode !== NORMAL) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    const r = vaultStore.add(payload || {});
    return r.ok ? { ...r, state: vaultState() } : r;
  });
  ipcMain.handle('rook:vaultUpdate', (e, { id, ...payload } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    const r = vaultStore.update(id, payload || {});
    return r.ok ? { ...r, state: vaultState() } : r;
  });
  ipcMain.handle('rook:vaultDelete', (e, { id } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    const r = vaultStore.delete(id);
    return r.ok ? { ...r, state: vaultState() } : r;
  });
  ipcMain.handle('rook:vaultCopy', (e, { id, field } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultStore.available()) return { ok: false, error: Vault.VaultRules.UNAVAILABLE_LINE };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    const row = vaultStore.logins().find((x) => Number(x.id) === Number(id));
    if (!row) return { ok: false, error: Vault.VaultRules.NO_ENTRY };
    let value = '';
    if (field === 'username') value = row.username;
    else {
      value = vaultStore.secret(id);
      if (value == null) return { ok: false, error: Vault.VaultRules.DECRYPT_FAILED };
    }
    const message = vaultClipboard.copy(value, field === 'username' ? 'username' : 'password');
    return { ok: true, message: field === 'username' ? message : Vault.VaultRules.COPIED_SECRET };
  });
  ipcMain.handle('rook:vaultExport', (e, { pin, format, filePath } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (format === 'json') return vaultStore.exportPlainJson(filePath);
    if (!vaultStore.available()) return { ok: false, error: Vault.VaultRules.UNAVAILABLE_LINE };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    if (!vaultPin.isSet()) return { ok: false, error: Vault.VaultRules.PIN_NO_PIN };
    const v = vaultPin.verify(pin, Date.now());
    if (!v.ok) return { ok: false, error: v.error, locked: !!v.locked };
    vaultSession.touch(Date.now());
    const r = vaultStore.exportEncrypted({ pin, filePath });
    return r;
  });
  ipcMain.handle('rook:vaultImport', (e, { pin, filePath, text } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultStore.available()) return { ok: false, error: Vault.VaultRules.UNAVAILABLE_LINE };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    const r = vaultStore.importEncrypted({ pin, filePath, text });
    if (r.ok) syncService.requestSync();
    return r;
  });
  ipcMain.handle('rook:vaultOnePasswordSet', (e, { value } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    return vaultStore.setOnePassword(value);
  });
  ipcMain.handle('rook:vaultOnePasswordClear', () => {
    if (mode !== NORMAL) return { ok: false, error: Vault.VaultRules.ABL_OFF_BODY };
    if (!vaultSession.isUnlocked(Date.now())) return { ok: false, error: Vault.VaultRules.LOCKED_TITLE };
    vaultSession.touch(Date.now());
    return vaultStore.clearOnePassword();
  });

  // Piece 42: Models list, health, Test models and custom providers.
  ipcMain.handle('rook:modelsGet', () => modelsState());
  ipcMain.handle('rook:modelsAddProvider', (e, payload) => {
    if (mode !== NORMAL) return { ok: false, error: 'Models: off' };
    const r = providerStore.add(payload || {});
    if (r.ok) syncService.requestSync();
    return r.ok ? { ...r, models: modelsState() } : r;
  });
  ipcMain.handle('rook:modelsUpdateProvider', (e, { id, ...payload } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Models: off' };
    const r = providerStore.update(id, payload || {});
    if (r.ok) {
      const cleared = clearBotsUsingModel('custom:' + id);
      if (cleared) r.message = `${r.message} ${cleared} bot(s) now use the shared chain.`;
      syncService.requestSync();
    }
    return r.ok ? { ...r, models: modelsState() } : r;
  });
  ipcMain.handle('rook:modelsDeleteProvider', (e, { id } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Models: off' };
    const r = providerStore.delete(id);
    if (r.ok) {
      const cleared = clearBotsUsingModel('custom:' + id);
      if (cleared) r.message = `${r.message} ${cleared} bot(s) now use the shared chain.`;
      syncService.requestSync();
    }
    return r.ok ? { ...r, models: modelsState() } : r;
  });
  ipcMain.handle('rook:modelsToggleProvider', (e, { id, enabled } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Models: off' };
    const r = providerStore.setEnabled(id, !!enabled);
    if (r.ok) syncService.requestSync();
    return r.ok ? { ...r, models: modelsState() } : r;
  });
  ipcMain.handle('rook:modelsTest', async () => testAllModels());

  // Piece 47: Approval Inbox. Approve and Deny drive the same live askApproval promise as the card.
  ipcMain.handle('rook:inboxGet', () => approvalInbox.state());
  ipcMain.handle('rook:inboxApprove', (e, { id } = {}) => {
    const r = approvalInbox.approve(id);
    if (r.ok) syncService.requestSync();
    return { ...r, state: approvalInbox.state() };
  });
  ipcMain.handle('rook:inboxDeny', (e, { id } = {}) => {
    const r = approvalInbox.deny(id);
    if (r.ok) syncService.requestSync();
    return { ...r, state: approvalInbox.state() };
  });
  ipcMain.handle('rook:inboxSnooze', (e, { id, choice } = {}) => {
    const r = approvalInbox.snooze(id, choice);
    if (r.ok) syncService.requestSync();
    return { ...r, state: approvalInbox.state() };
  });
  ipcMain.handle('rook:inboxDismiss', (e, { id } = {}) => {
    const r = approvalInbox.dismiss(id);
    if (r.ok) syncService.requestSync();
    return { ...r, state: approvalInbox.state() };
  });

  // Piece 76: proactive follow-ups. Sync reads real events only; Abliterated returns off and writes nothing.
  ipcMain.handle('rook:followUpsGet', (e, { botId } = {}) => {
    followUpsService.sync();
    const st = followUpsService.state(Number(botId) || 0);
    if (!st.off) {
      const db = store.load();
      const bots = Array.isArray(db.bots) ? db.bots : [];
      const names = {};
      for (const b of bots) names[Number(b.id)] = b.name || 'Rook';
      st.botNames = names;
      if (Number(botId) > 0) st.title = `Follow-ups for ${names[Number(botId)] || 'this bot'}`;
    }
    return st;
  });
  ipcMain.handle('rook:followUpDo', (e, { id } = {}) => {
    const r = followUpsService.doIt(id);
    if (r && r.ok) syncService.requestSync();
    return { ...r, state: followUpsService.state() };
  });
  ipcMain.handle('rook:followUpSnooze', (e, { id, choice } = {}) => {
    const r = followUpsService.snooze(id, choice);
    if (r && r.ok) syncService.requestSync();
    return { ...r, state: followUpsService.state() };
  });
  ipcMain.handle('rook:followUpDrop', (e, { id } = {}) => {
    const r = followUpsService.drop(id);
    if (r && r.ok) syncService.requestSync();
    return { ...r, state: followUpsService.state() };
  });
  ipcMain.handle('rook:followUpQuiet', (e, { enabled } = {}) => {
    const r = followUpsService.setQuiet(!!enabled);
    if (r && r.ok) syncService.requestSync();
    return { ...r, state: followUpsService.state() };
  });

  // Piece 42: Auto Review rules and plain run log. Abliterated reads and writes nothing.
  ipcMain.handle('rook:rulesGet', () => rulesState());
  ipcMain.handle('rook:rulesAdd', (e, payload) => {
    if (mode !== NORMAL) return { ok: false, error: 'Rules: off' };
    const r = ruleStore.add(payload || {});
    if (r.ok) syncService.requestSync();
    return r.ok ? { ...r, state: rulesState() } : r;
  });
  ipcMain.handle('rook:rulesUpdate', (e, { id, ...payload } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Rules: off' };
    const r = ruleStore.update(id, payload || {});
    if (r.ok) syncService.requestSync();
    return r.ok ? { ...r, state: rulesState() } : r;
  });
  ipcMain.handle('rook:rulesDelete', (e, { id } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Rules: off' };
    const r = ruleStore.delete(id);
    if (r.ok) syncService.requestSync();
    return r.ok ? { ...r, state: rulesState() } : r;
  });
  ipcMain.handle('rook:rulesToggle', (e, { id, enabled } = {}) => {
    if (mode !== NORMAL) return { ok: false, error: 'Rules: off' };
    const r = ruleStore.setEnabled(id, !!enabled);
    if (r.ok) syncService.requestSync();
    return r.ok ? { ...r, state: rulesState() } : r;
  });

  ipcMain.handle('rookApproval:get', (e) => {
    const item = approvalWindows.get(e.sender.id);
    return item ? item.details : null;
  });

  ipcMain.on('rookApproval:answer', (e, answer) => {
    const item = approvalWindows.get(e.sender.id);
    if (item) item.finish(answer === true ? true : answer === 'always' ? 'always' : false);
  });
}

let syncTimer = null;
let controlTimer = null;
let lrwTimer = null;
let triggersTimer = null;
let triggersStarting = false;
let alarmsTimer = null;
let alarmZoneTick = 0;
function startAlarmsTimer() {
  if (alarmsTimer) return;
  alarmsTimer = setInterval(() => {
    if (mode !== NORMAL) return;
    alarmZoneTick++;
    if (alarmZoneTick % 30 === 0) { try { alarmService.checkTimeZone(); } catch (e) { /* ignore */ } }
    const st = alarmService.state();
    if (st.alarms.some((a) => a.timerActive)) sendEvent({ type: 'alarmsUpdated', alarms: st });
  }, 1000);
  if (alarmsTimer.unref) alarmsTimer.unref();
}
function stopAlarmsTimer() {
  if (alarmsTimer) { clearInterval(alarmsTimer); alarmsTimer = null; }
}
function startTriggersTimer() {
  if (triggersTimer) return;
  const tick = () => {
    if (mode !== NORMAL || triggersStarting) return;
    triggersStarting = true;
    triggerService.poll().catch(() => {}).finally(() => { triggersStarting = false; });
  };
  // Each trigger keeps its own 5/15/30/60 minute interval; this timer only checks which are due.
  triggersTimer = setInterval(tick, 15000);
  if (triggersTimer.unref) triggersTimer.unref();
  setTimeout(tick, 2000);
}
function stopTriggersTimer() {
  if (triggersTimer) { clearInterval(triggersTimer); triggersTimer = null; }
}
function startControlTimer() {
  if (controlTimer) return;
  // Control tick checks Abliterated and signed-in first, and does nothing when the switch is off.
  const tick = () => { controlService.tick().catch(() => {}); };
  controlTimer = setInterval(tick, Control.ControlRules.POLL_MS);
  if (controlTimer.unref) controlTimer.unref();
  setTimeout(tick, 500);
}
function stopControlTimer() {
  if (controlTimer) { clearInterval(controlTimer); controlTimer = null; }
}

function startSyncTimer() {
  if (syncTimer) return;
  syncTimer = setInterval(() => {
    if (win && !win.isDestroyed() && win.isFocused()) syncService.pull();
  }, SyncRules.INTERVAL_MS);
  if (syncTimer.unref) syncTimer.unref();
}
function stopSyncTimer() {
  if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
}

let lrwFollowUpBusy = false;
async function maybeAutoFollowUps() {
  if (mode !== NORMAL || busy || updating || lrwFollowUpBusy || botPaused(1)) return;
  const ws = lrwWorkspace.load();
  if (!ws) return;
  const db = store.load();
  const bot = (db.bots || []).find((b) => Number(b.id) === 1) || { followUpAutoSend: false };
  if (!bot.followUpAutoSend) return;
  const now = Date.now();
  const due = (ws.leads || []).filter((l) => Outreach.isDue(l, now) && Outreach.latestSentDraft(ws, l.name));
  if (!due.length) return;
  lrwFollowUpBusy = true;
  try {
    for (const l of due) {
      if (mode !== NORMAL) break;
      await LrwTools.run(lrwRunner(), 'lrw_send_follow_up', { lead: l.name });
    }
    sendEvent({ type: 'lrwUpdated' });
  } catch (e) { /* best effort */ } finally { lrwFollowUpBusy = false; }
}

function startLrwTimer() {
  if (lrwTimer) return;
  lrwTimer = setInterval(() => {
    maybeAutoStartLrw();
    maybeAutoFollowUps().catch(() => {});
  }, 60000);
  if (lrwTimer.unref) lrwTimer.unref();
  setTimeout(() => { maybeAutoStartLrw(); }, 1500);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1040,
    height: 860,
    minWidth: 430,
    minHeight: 620,
    title: 'Rook',
    backgroundColor: '#05070C',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.on('close', (e) => {
    if (!isQuitting && tray) { e.preventDefault(); win.hide(); }
  });
  // Pull on open and on a short interval while the window is in front.
  win.on('focus', () => {
    leftAt = 0;
    syncService.pull();
    maybeAutoStartLrw();
    startSyncTimer();
    maybeCheckForUpdate('focus');
    sendEvent({ type: 'windowFocus' });
  });
  win.on('blur', () => { stopSyncTimer(); leftAt = Date.now(); });
  // Piece 42: auto-lock the Vault when the window is hidden or closed.
  win.on('hide', () => {
    vaultSession.lock();
    vaultClipboard.clearNow();
    sendEvent({ type: 'vaultLocked' });
  });
  win.on('closed', () => {
    stopSyncTimer(); leftAt = Date.now();
    vaultSession.lock(); vaultClipboard.clearNow();
    stopVaultIdleTimer();
    win = null;
  });
  if (process.argv.includes('--hidden')) { try { win.hide(); } catch (e) { /* ignore */ } }
  syncService.pull();
  startControlTimer();
}

function createTray() {
  if (tray) return;
  try {
    let icon = nativeImage.createEmpty();
    try {
      const p = path.join(__dirname, '..', 'renderer', 'tray.png');
      if (fs.existsSync(p)) icon = nativeImage.createFromPath(p);
    } catch (e) { /* empty icon fallback */ }
    tray = new Tray(icon);
    tray.setToolTip('Rook');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Rook', click: () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } else createWindow(); } },
      { label: 'Run Local Reach Workshop now', click: () => { runLrwTurn('manual').catch(() => {}); } },
      { type: 'separator' },
      { label: 'Quit Rook', click: () => { isQuitting = true; app.quit(); } },
    ]));
    tray.on('click', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } else createWindow(); });
  } catch (e) { tray = null; }
}

app.setName('Rook');
if (process.platform === 'win32') app.setAppUserModelId('com.corbin.rook.desktop');

// One Rook window: a second launch or shortcut focuses the open window and checks updates (throttled).
const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    } else if (app.isReady()) {
      createWindow();
    }
    maybeCheckForUpdate('second-instance');
  });
}

// Abliterated mode deletes its temp files and history when the app exits. Nothing is saved to memory.
// Piece 62: on quit, abort a running turn cleanly and persist the plain interrupted card before exit.
app.on('before-quit', (e) => {
  isQuitting = true;
  if (!quitCleaned && busy && abort) {
    e.preventDefault();
    try { abort.abort(); } catch (e2) { /* ignore */ }
    const startedAt = Date.now();
    const wait = setInterval(() => {
      if (!busy || Date.now() - startedAt > 2000) {
        clearInterval(wait);
        if (app && app.quit) app.quit();
      }
    }, 25);
    return;
  }
  if (quitCleaned) return;
  quitCleaned = true;
  if (mode === NORMAL) {
    for (const r of runQueue.active()) runQueue.finish(r.id, RunQueue.STATUS.INTERRUPTED, RunQueue.RULES.DESKTOP_STOPPED, { away: true });
  }
  if (machineTimer) { clearInterval(machineTimer); machineTimer = null; }
  if (lrwTimer) { clearInterval(lrwTimer); lrwTimer = null; }
  if (groupCheckTimer) { clearInterval(groupCheckTimer); groupCheckTimer = null; }
  stopTriggersTimer();
  try { triggerService.stopListener().catch(() => {}); } catch (e) { /* ignore */ }
  stopVaultIdleTimer();
  vaultSession.lock();
  vaultClipboard.clearNow();
  syncService.stop();
  stopSyncTimer();
  stopControlTimer();
  timerService.stop();
  stopAlarmsTimer();
  alarmService.stop();
  try { controlService.shutdown(); } catch (e) { /* ignore */ }
  if (mode === ABLITERATED) {
    try { files.wipeTemp(); } catch (e) { /* ignore */ }
    sessions[ABLITERATED] = [];
  } else {
    try { memory.logSession(); } catch (e) { /* ignore */ }
  }
});

app.whenReady().then(() => {
  if (!gotSingleLock) return;
  // Piece 62: any queued or running row from a dead process becomes the plain interrupted card.
  try { if (mode === NORMAL) runQueue.recoverOnStart(); } catch (e) { /* recovery never blocks launch */ }
  registerIpc();
  // Piece 71b: check the result of the last install-over before showing any card.
  try { reconcileUpdateOnStart(); } catch (e) { /* reconcile never blocks launch */ }
  initWhatsNew();
  createTray();
  createWindow();
  startLrwTimer();
  startMachineHeartbeat();
  if (handoffService) handoffService.start();
  startTriggersTimer();
  if (mode === NORMAL) { triggerService.syncListener().catch(() => {}); setTimeout(() => { try { drainTriggerRuns(); } catch (e) { /* ignore */ } }, 0); }
  // Re-arm saved timers on every app start so they survive restarts.
  timerService.start();
  // Piece 64: load alarms, recompute repeats in the current time zone and ring anything due while closed.
  try { alarmService.start(); } catch (e) { /* alarm start never blocks launch */ }
  startAlarmsTimer();
  startVideoPolling();
  startGroupCheckTimer();
  // Check for updates on app ready (throttled, never during a turn or a download).
  maybeCheckForUpdate('ready');
  if (mode === NORMAL && ownEmail) ownEmail.ensureInbox().catch(() => {});
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    if (win && !win.isDestroyed()) { win.show(); win.focus(); }
    maybeCheckForUpdate('activate');
  });
});

app.on('window-all-closed', () => {
  if (tray) return;
  if (process.platform !== 'darwin') app.quit();
});
