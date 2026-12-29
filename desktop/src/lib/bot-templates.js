'use strict';
// Piece 48: the same ready-made bots, duplicate, pause wording and .rookbot export/import as phone BotTemplates.kt.
const Nav = require('./nav');
const Permissions = require('./bot-permissions');

const FORMAT = 'rook-bot';
const VERSION = 1;
const EXTENSION = '.rookbot';
const MAX_INSTRUCTIONS = 2000;
const NO_SECRETS_LINE = 'No keys, no chats, no memory and no Vault values are in the file.';

const PHONE_AND_SEND = [
  'send_sms', 'gmail_send', 'mail_send', 'request_payment', 'stripe_payment_link', 'stripe_refund',
  'read_screen', 'tap_text', 'tap_xy', 'swipe', 'open_app', 'back', 'home', 'recents',
];

const ALL = [
  { key: 'blank', label: 'Blank', job: '', instructions: '', color: 'blue', model: '', denyApps: [], denyVault: [], denyTools: [], notify: true },
  {
    key: 'researcher', label: 'Researcher', job: 'Finds facts and real sources',
    instructions: 'Research questions carefully. Search for real sources and open the pages. Quote exact facts and links. Say clearly what is confirmed and what is a guess. Never invent a source, number or date. Save useful findings when asked.',
    color: 'violet', model: 'gemini', denyApps: [], denyVault: [], denyTools: PHONE_AND_SEND, notify: true,
  },
  {
    key: 'writer', label: 'Writer', job: 'Writes clear drafts and edits',
    instructions: "Write clear, short drafts in Corbin's voice. Ask for the audience and goal if they are missing. Keep sentences plain and show the full draft. Never send anything without approval.",
    color: 'amber', model: 'gemini', denyApps: ['calendar', 'contacts'], denyVault: [], denyTools: PHONE_AND_SEND, notify: true,
  },
  {
    key: 'coder', label: 'Coder', job: 'Writes and checks code',
    instructions: 'Write working code and explain each change briefly. Read the real files first when they exist. Prefer small, checked changes. Never invent commands or results. Do not push, deploy or delete anything without approval.',
    color: 'teal', model: 'nvidia', denyApps: [], denyVault: [], denyTools: PHONE_AND_SEND, notify: true,
  },
  {
    key: 'planner', label: 'Planner', job: 'Turns goals into short plans',
    instructions: 'Turn a goal into a short step-by-step plan with dates when needed. Name the next real action and keep the plan plain. Do not claim a step is done until a tool confirms it.',
    color: 'blue', model: 'gemini', denyApps: [], denyVault: [], denyTools: PHONE_AND_SEND, notify: true,
  },
  {
    key: 'errand', label: 'Errand runner', job: 'Handles everyday errands and reminders',
    instructions: 'Handle everyday errands: calendar events, reminders, messages and web tasks. Check the exact details before sending or paying. Use tools to do the work and report what really happened. Nothing is sent or paid without approval.',
    color: 'green', model: 'gemini', denyApps: [], denyVault: [], denyTools: ['stripe_refund', 'request_payment', 'stripe_payment_link', 'mail_send'], notify: true,
  },
];

function byKey(key) { return ALL.find((t) => t.key === key) || ALL[0]; }

function uniqueCopyName(sourceName, existing) {
  const base = String(sourceName || '').trim() || 'Bot';
  const lower = new Set((Array.isArray(existing) ? existing : []).map((b) => String(b.name || '').trim().toLowerCase()));
  const fit = (suffix) => {
    const room = Math.max(1, Nav.MAX_NAME - suffix.length);
    return base.slice(0, room).trimEnd() + suffix;
  };
  let n = 1;
  while (true) {
    const suffix = n === 1 ? ' copy' : ` copy ${n}`;
    const name = fit(suffix);
    if (!lower.has(name.toLowerCase())) return name;
    n++;
  }
}

function duplicate(source, existing, now = Date.now()) {
  return {
    name: uniqueCopyName(source.name, existing), job: String(source.job || ''), color: source.color, archived: false,
    createdAt: now, notify: source.notify !== false, lead: false, model: String(source.model || ''),
    denyApps: String(source.denyApps || ''), denyVault: String(source.denyVault || ''), denyTools: String(source.denyTools || ''),
    instructions: String(source.instructions || ''), paused: false,
    autoReview: String(source.autoReview || '').toLowerCase() === 'reviewer' ? 'reviewer' : 'off',
    followUpAutoSend: !!source.followUpAutoSend,
    peerOpen: source.peerOpen !== false,
  };
}

function exportFileName(name) {
  const clean = String(name || '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '') || 'bot';
  return clean.slice(0, 60) + EXTENSION;
}

function exportObject(bot) {
  return {
    format: FORMAT, version: VERSION, name: String(bot.name || ''), job: String(bot.job || ''),
    instructions: String(bot.instructions || ''), color: String(bot.color || 'blue'), model: String(bot.model || ''),
    notify: bot.notify !== false, lead: !!bot.lead, paused: !!bot.paused,
    autoReview: String(bot.autoReview || '').toLowerCase() === 'reviewer' ? 'reviewer' : 'off',
    followUpAutoSend: !!bot.followUpAutoSend,
    peerOpen: bot.peerOpen !== false,
    permissions: {
      denyApps: [...Permissions.parseDeny(bot.denyApps)].sort(),
      denyVault: [...Permissions.parseDeny(bot.denyVault)].sort(),
      denyTools: [...Permissions.parseDeny(bot.denyTools)].sort(),
    },
  };
}

function exportJson(bot, indent = 2) { return JSON.stringify(exportObject(bot), null, indent); }

function denyField(v) {
  if (Array.isArray(v)) return Permissions.encodeDeny(v);
  if (typeof v === 'string') return Permissions.encodeDeny(Permissions.parseDeny(v));
  return '';
}

function importBot(text, existing, now = Date.now()) {
  let o;
  try { o = JSON.parse(String(text || '')); } catch (e) { return { ok: false, error: 'That file is not a valid .rookbot file.' }; }
  if (!o || typeof o !== 'object' || o.format !== FORMAT) return { ok: false, error: 'That file is not a Rook bot file.' };
  if (Number(o.version) !== VERSION) return { ok: false, error: 'That .rookbot file uses a version this app does not read.' };
  const rawName = String(o.name || '').trim();
  if (!rawName) return { ok: false, error: 'A bot needs a name.' };
  const list = Array.isArray(existing) ? existing : [];
  const name = list.some((b) => String(b.name || '').toLowerCase() === rawName.toLowerCase()) ? uniqueCopyName(rawName, list) : rawName;
  const job = String(o.job || '').trim();
  const instructions = String(o.instructions || '').trim();
  if (instructions.length > MAX_INSTRUCTIONS) return { ok: false, error: `Keep the instructions to ${MAX_INSTRUCTIONS} letters or less.` };
  const err = Nav.validateBot(name, job, list, -1);
  if (err) return { ok: false, error: err };
  const color = Nav.BOT_COLORS.includes(String(o.color || '').toLowerCase()) ? String(o.color).toLowerCase() : 'blue';
  const p = o.permissions && typeof o.permissions === 'object' ? o.permissions : {};
  return {
    ok: true,
    bot: {
      name, job, color, archived: false, createdAt: now, notify: o.notify !== false, lead: false,
      model: String(o.model || '').trim(), denyApps: denyField(p.denyApps), denyVault: denyField(p.denyVault), denyTools: denyField(p.denyTools),
      instructions, paused: !!o.paused,
      autoReview: String(o.autoReview || '').toLowerCase() === 'reviewer' ? 'reviewer' : 'off',
      followUpAutoSend: !!o.followUpAutoSend,
      peerOpen: o.peerOpen !== false,
    },
  };
}

const exportLine = (botName, fileName) => `Exported ${botName} to ${fileName}. ${NO_SECRETS_LINE}`;
const importedLine = (bot) => `Imported ${bot.name}. ${NO_SECRETS_LINE}`;

const PauseRules = {
  CHAT_LINE: 'This bot is paused.', PAUSE: 'Pause bot', RESUME: 'Resume', TAG: 'Paused',
  LINE: 'Paused. Its schedules, triggers, workflows and lead check-ins do not start until you resume it.',
  BLOCKED: 'is paused. Nothing started.',
  isPaused: (bots, botId) => !!(Array.isArray(bots) ? bots : []).find((b) => Number(b.id) === Number(botId) && b.paused),
  blockedLine: (name) => `${name} ${'is paused. Nothing started.'}`,
  pauseLine: (name) => `Paused ${name}. Its automations will not start until you resume it.`,
  resumeLine: (name) => `Resumed ${name}. Its automations can start again.`,
};

/** Plain strings only: Electron IPC cannot clone functions across the bridge. */
function publicPauseRules() {
  return { CHAT_LINE: PauseRules.CHAT_LINE, PAUSE: PauseRules.PAUSE, RESUME: PauseRules.RESUME, TAG: PauseRules.TAG, LINE: PauseRules.LINE };
}

module.exports = { FORMAT, VERSION, EXTENSION, MAX_INSTRUCTIONS, NO_SECRETS_LINE, ALL, byKey, uniqueCopyName, duplicate, exportFileName, exportObject, exportJson, importBot, exportLine, importedLine, PauseRules, publicPauseRules };
