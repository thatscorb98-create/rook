'use strict';
// Piece 44: plain option areas and per-bot settings rows.
// Pure data and checks only, so the desktop UI, main process and tests share one map.

const AREAS = [
  { key: 'chat', title: 'Chat', subtitle: 'Talk with a bot, or open a group chat.' },
  { key: 'bots', title: 'Bots', subtitle: 'Every contact is a bot. Pick one, or make a new one.' },
  { key: 'ai', title: 'AI', subtitle: 'Models, test models, last calls and your own provider.' },
  { key: 'computer', title: 'Computer', subtitle: 'Where a bot works: browser card, vault, email, library and files.' },
  { key: 'apps', title: 'Apps', subtitle: 'Connected apps and MCP server.' },
  { key: 'automations', title: 'Automations', subtitle: 'Schedules, triggers, workflows and group lead check-in.' },
  { key: 'approvals', title: 'Approvals', subtitle: 'Approval Inbox, Approval cards, Auto Review rules and the run log.' },
  { key: 'settings', title: 'Settings', subtitle: 'Look, abliterated, updates, sync, data and wipe.' },
];

const AREA_ROWS = {
  bots: [
    { key: 'marketplace', title: 'Marketplace', subtitle: 'Shared by me, Added by me and the built-in gallery.', target: 'marketplace' },
    { key: 'groups', title: 'Group chats', subtitle: '2 to 6 bots in one thread, with a lead check-in.', target: 'groups' },
    { key: 'teams', title: 'Teams', subtitle: 'Saved teams with a lead, run rules, one-goal runs and history.', target: 'teams' },
  ],
  ai: [
    { key: 'models', title: 'Models', subtitle: 'Model chain, providers and status.', target: 'models' },
    { key: 'test-models', title: 'Test models', subtitle: 'Run one real short test for each model.', target: 'models' },
    { key: 'last-calls', title: 'Last calls', subtitle: 'The last 20 model calls and their result.', target: 'models' },
    { key: 'add-provider', title: 'Add your own provider', subtitle: 'Any OpenAI-compatible chat server.', target: 'models' },
  ],
  computer: [
    { key: 'browser-card', title: 'Browser card control', subtitle: 'A web page opens in a card inside chat while a bot works.', target: 'chat' },
    { key: 'vault', title: 'Vault', subtitle: 'Saved logins, locked until you unlock them.', target: 'vault' },
    { key: 'bookings', title: 'Bookings', subtitle: 'What Rook booked with your approval, with Cancel this booking.', target: 'bookings' },
    { key: 'payments', title: 'Payments', subtitle: 'Payments you approved and the last 4 of the card used.', target: 'payments' },
    { key: 'email', title: 'My email', subtitle: "Rook's own email address and inbox controls.", target: 'settings' },
    { key: 'library', title: 'Library', subtitle: 'Files, images, pages and results by bot.', target: 'library' },
    { key: 'files', title: 'Files', subtitle: "Files in Rook's folder and shared file records.", target: 'memory' },
    { key: 'workshop', title: 'Local Reach Workshop', subtitle: 'The local workspace and its daily run.', target: 'workshop' },
    { key: 'dashboard', title: 'Dashboard', subtitle: 'The Local Reach Workshop overview.', target: 'dashboard' },
    { key: 'week', title: 'This week', subtitle: 'The Local Reach Workshop weekly money review.', target: 'lrwWeek' },
    { key: 'report', title: 'Client report', subtitle: 'One Local Reach Workshop client report for one month.', target: 'lrwReport' },
  ],
  apps: [
    { key: 'connected-apps', title: 'Connected apps', subtitle: 'GitHub sign-in and app connections.', target: 'settings' },
    { key: 'mcp', title: 'MCP server URL', subtitle: 'MCP servers are on the phone build. Nothing to set on this desktop build.', target: '' },
  ],
  automations: [
    { key: 'timers', title: 'Alarms', subtitle: 'Alarms, reminders, timers and bot wake-ups that ring. Replaces old schedules and timers.', target: 'timers' },
    { key: 'triggers', title: 'Triggers', subtitle: 'Start work when something happens.', target: 'triggers' },
    { key: 'workflows', title: 'Workflows', subtitle: 'Multi-step work with a mesh view.', target: 'workflows' },
    { key: 'checkin', title: 'Group lead check-in', subtitle: 'The lead bot asks the group for status on a schedule.', target: 'rules' },
    { key: 'workshop', title: 'Local Reach Workshop', subtitle: 'Daily workspace run.', target: 'workshop' },
  ],
  approvals: [
    { key: 'follow-ups', title: 'Follow-ups', subtitle: 'Open items left half done across all bots. Do it, Not now or Drop.', target: 'followups' },
    { key: 'approval-inbox', title: 'Approval Inbox', subtitle: 'Everything waiting on you from every bot, plus kept history.', target: 'approvals' },
    { key: 'approval-cards', title: 'Approval cards', subtitle: 'When a bot stops to ask, the card opens and waits for your yes.', target: 'chat' },
    { key: 'auto-review', title: 'Auto Review rules', subtitle: 'Simple exact-match rules that decide before a card appears.', target: 'rules' },
    { key: 'run-log', title: 'Run log', subtitle: 'The last automatic decisions.', target: 'rules' },
  ],
  settings: [
    { key: 'machines', title: 'Machines', subtitle: 'This phone, this laptop and paired copies with real heartbeats.', target: 'machines' },
    { key: 'marketplace', title: 'Marketplace', subtitle: 'Shared by me, Added by me and the built-in gallery.', target: 'marketplace' },
    { key: 'look', title: 'Look and Abliterated', subtitle: 'Normal black-blue or Abliterated dark red. Use the switch at the top.', target: 'chat' },
    { key: 'updates', title: 'Updates and What\'s new', subtitle: 'Check for updates, install, or read the What\'s new card.', target: 'settings' },
    { key: 'sync', title: 'Sync', subtitle: 'Last sync, GitHub sign-in and Sync now.', target: 'settings' },
    { key: 'my-details', title: 'My details', subtitle: 'Saved name, email, phone, date, time and party size for booking forms.', target: 'settings' },
    { key: 'payment-card', title: 'Payment card', subtitle: 'Saved card, encrypted like the Vault. Only the last 4 are shown.', target: 'settings' },
    { key: 'data-wipe', title: 'Data and wipe', subtitle: 'Where Rook keeps things and the temporary Abliterated folder.', target: 'settings' },
    { key: 'all-settings', title: 'All app settings', subtitle: 'Built-in keys, local model, start with Windows and connection check.', target: 'settings' },
  ],
};

const BOT_SETTINGS_ROWS = [
  { key: 'chat', title: 'Chat with this bot', subtitle: 'Open this bot\'s own chat.', target: 'bot-chat' },
  { key: 'model', title: 'Model', subtitle: 'This bot uses the AI models in the AI area.', target: 'models' },
  { key: 'memory', title: 'Memory', subtitle: 'Facts this bot remembers.', target: 'memory' },
  { key: 'skills', title: 'Skills', subtitle: 'Saved ways of working this bot can repeat.', target: 'bot-skills' },
  { key: 'library', title: 'Working folder and Library', subtitle: 'Files, images, pages and results for this bot.', target: 'bot-library' },
  { key: 'pages', title: 'Pages', subtitle: 'Published pages for this bot.', target: 'bot-pages' },
  { key: 'permissions', title: 'Permissions', subtitle: 'Apps, Vault entries and tools this bot may use.', target: 'bot-permissions' },
  { key: 'followups', title: 'Follow-ups', subtitle: 'Things this bot left half done, from real events only.', target: 'bot-followups' },
  { key: 'apps', title: 'Apps it can use', subtitle: 'Connected apps and MCP server.', target: 'apps' },
  { key: 'vault', title: 'Vault access', subtitle: 'Saved logins this bot can use.', target: 'vault' },
];

const BOT_COLORS = ['blue', 'green', 'amber', 'violet', 'teal', 'red'];
const ROOK_ID = 1;
const MAX_NAME = 24;
const MAX_JOB = 80;

function area(key) {
  return AREAS.find((a) => a.key === key) || null;
}

function areaRows(key) {
  return (AREA_ROWS[key] || []).map((r) => ({ ...r }));
}

function settingsRows() {
  return areaRows('settings');
}

function botRows(bot) {
  const name = (bot && bot.name) || 'Bot';
  const lead = !!(bot && bot.lead);
  return BOT_SETTINGS_ROWS.map((r) => ({
    ...r,
    subtitle: r.key === 'chat' ? `Talk with ${name} in its own chat.` : r.subtitle,
  })).concat([
    { key: 'notify', title: 'Notify me', subtitle: lead ? `Notifications for ${name}. The lead bot is marked here too.` : `Notifications for ${name}.`, target: 'bot-notify' },
  ]);
}

function validateBot(name, job, existing, editingId = -1) {
  const n = String(name || '').trim();
  const j = String(job || '').trim();
  if (!n) return 'A bot needs a name.';
  if (n.length > MAX_NAME) return `Keep the name to ${MAX_NAME} letters or less.`;
  if (n.includes('@') || n.includes('\n')) return 'The name cannot contain @ or line breaks.';
  if (j.length > MAX_JOB) return `Keep the one-line job to ${MAX_JOB} letters or less.`;
  const list = Array.isArray(existing) ? existing : [];
  if (list.some((b) => Number(b.id) !== Number(editingId) && String(b.name || '').toLowerCase() === n.toLowerCase())) return `A bot named ${n} already exists.`;
  return null;
}

function newBotRecord(existing, name, job, color, notify = true, now = Date.now()) {
  const list = Array.isArray(existing) ? existing : [];
  const id = list.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;
  const cleanColor = BOT_COLORS.includes(String(color)) ? String(color) : BOT_COLORS[0];
  return { id, name: String(name || '').trim(), job: String(job || '').trim(), color: cleanColor, archived: false, createdAt: now, notify: !!notify, lead: false, model: '', denyApps: '', denyVault: '', denyTools: '', instructions: '', paused: false, autoReview: 'off', followUpAutoSend: false, peerOpen: true, alwaysAllow: '', allowedModels: '', allowedProviders: '', updatedAt: now };
}

function applyBotUpdate(bot, patch, allBots) {
  if (!bot) return null;
  const next = { ...bot };
  if (patch.name != null && String(patch.name).trim()) next.name = String(patch.name).trim();
  if (patch.job != null) next.job = String(patch.job).trim();
  if (patch.color != null && BOT_COLORS.includes(String(patch.color))) next.color = String(patch.color);
  if (patch.notify != null) next.notify = !!patch.notify;
  if (patch.lead != null) next.lead = !!patch.lead;
  if (patch.model != null) next.model = String(patch.model).trim();
  if (patch.denyApps != null) next.denyApps = require('./bot-permissions').encodeDeny(require('./bot-permissions').parseDeny(patch.denyApps));
  if (patch.denyVault != null) next.denyVault = require('./bot-permissions').encodeDeny(require('./bot-permissions').parseDeny(patch.denyVault));
  if (patch.denyTools != null) next.denyTools = require('./bot-permissions').encodeDeny(require('./bot-permissions').parseDeny(patch.denyTools));
  if (patch.instructions != null) next.instructions = String(patch.instructions).trim();
  if (patch.paused != null) next.paused = !!patch.paused;
  if (patch.autoReview != null) next.autoReview = String(patch.autoReview).trim().toLowerCase() === 'reviewer' ? 'reviewer' : 'off';
  if (patch.followUpAutoSend != null) next.followUpAutoSend = !!patch.followUpAutoSend;
  if (patch.peerOpen != null) next.peerOpen = !!patch.peerOpen;
  if (patch.alwaysAllow != null) next.alwaysAllow = require('./always-allow').AlwaysAllowRules.encode(require('./always-allow').AlwaysAllowRules.parse(patch.alwaysAllow));
  if (patch.allowedModels != null) next.allowedModels = require('./model-allowlist').encode(require('./model-allowlist').parse(String(patch.allowedModels)));
  if (patch.allowedProviders != null) next.allowedProviders = require('./model-allowlist').encode(require('./model-allowlist').parse(String(patch.allowedProviders)));
  next.updatedAt = Date.now();
  if (next.lead) {
    const list = Array.isArray(allBots) ? allBots : [];
    for (const b of list) if (Number(b.id) !== Number(bot.id)) b.lead = false;
  }
  return next;
}

/** The area tab a screen belongs to. Used to keep the right top tab lit. */
function tabForView(view) {
  const map = {
    chat: 'chat', botChat: 'chat', groupChat: 'hub-bots', groups: 'hub-bots', teams: 'hub-bots', teamChat: 'hub-bots',
    bots: 'hub-bots', botSettings: 'hub-bots', marketplace: 'hub-bots', memory: 'hub-bots',
    models: 'hub-ai', vault: 'hub-computer', library: 'hub-computer', workshop: 'hub-computer', dashboard: 'hub-computer', lrwWeek: 'hub-computer', lrwReport: 'hub-computer', timers: 'hub-automations', triggers: 'hub-automations', workflows: 'hub-automations', approvals: 'hub-approvals', followups: 'hub-approvals', botFollowups: 'hub-approvals', rules: 'hub-approvals', machines: 'hub-settings', settings: 'hub-settings',
  };
  return map[view] || view;
}

function oldHome(view) {
  const map = {
    chat: 'Chat', groups: 'Bots > Group chats', teams: 'Bots > Teams', teamChat: 'Bots > Teams', memory: 'Bots > Memory / Computer > Files', timers: 'Automations > Alarms',
    library: 'Computer > Library', workshop: 'Computer / Automations > Local Reach Workshop', dashboard: 'Computer > Dashboard',
    workflows: 'Automations > Workflows', triggers: 'Automations > Triggers', vault: 'Computer > Vault', models: 'AI > Models',
    approvals: 'Approvals > Approval Inbox', followups: 'Approvals > Follow-ups', botFollowups: 'Bots > Follow-ups', rules: 'Approvals > Auto Review rules and run log / Automations > Group lead check-in', machines: 'Settings > Machines', settings: 'Settings',
  };
  return map[view] || '';
}

module.exports = {
  AREAS, AREA_ROWS, BOT_SETTINGS_ROWS, BOT_COLORS, ROOK_ID, MAX_NAME, MAX_JOB,
  area, areaRows, settingsRows, botRows, validateBot, newBotRecord, applyBotUpdate, tabForView, oldHome,
};
