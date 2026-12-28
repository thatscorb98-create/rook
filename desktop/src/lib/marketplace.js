'use strict';
// Piece 71: portable bot and team packs shared with the phone Marketplace.kt.
// Packs contain only name, purpose, colour, prompt, skills, allowed tools, model and routines.
// No keys, memory, chats, files or Vault entries are ever written to a pack.
const fs = require('node:fs');
const path = require('node:path');
const Nav = require('./nav');
const Permissions = require('./bot-permissions');

const FORMAT = 'rook-pack';
const LEGACY_FORMAT = 'rook-bot';
const VERSION = 1;
const EXTENSION = '.rookpack';
const OLD_EXTENSION = '.rookbot';
const MIN_TEAM = 2;
const MAX_TEAM = 6;
const MAX_PROMPT = 2000;
const MAX_SKILL_NAME = 60;
const MAX_SKILL_WHEN = 300;
const MAX_SKILL_STEPS = 4000;
const MAX_TEAM_NAME = 80;
const MAX_HANDOFF = 1000;
const TRIGGERS = ['MINUTES', 'HOURLY', 'DAILY', 'WEEKDAYS', 'GMAIL', 'WATCH'];
const NO_SECRETS_LINE = 'No keys, no memory, no chats, no files and no Vault entries are in this pack.';
const NO_LINK_LINE = 'No share link service is built in Rook, so the pack file is the handoff.';
const ABLITERATED_LINE = 'Marketplace: off';
const ABLITERATED_BODY = 'Abliterated mode never saves or imports packs.';

const RESOURCE_TOOLS = ['web_search', 'open_url', 'read_page', 'make_file', 'write_file', 'remember', 'recall', 'create_task', 'list_tasks'];
const NOTE_TOOLS = ['make_file', 'write_file', 'remember', 'recall', 'create_task', 'list_tasks', 'web_search', 'open_url', 'read_page'];

const GALLERY = [
  {
    key: 'researcher', name: 'Researcher', color: 'violet', model: 'gemini',
    purpose: 'Finds facts and real sources',
    prompt: 'Research questions carefully. Search for real sources and open the pages. Quote exact facts and links. Say clearly what is confirmed and what is a guess. Never invent a source, number or date. Save useful findings when asked.',
    allowedTools: [...RESOURCE_TOOLS, 'read_image', 'extract_text'],
    skills: [
      { name: 'Source check', whenToUse: 'Before trusting a claim from a web page', steps: '1. Open the real page.\n2. Quote the exact fact and link.\n3. Mark anything not confirmed on the page as a guess.' },
      { name: 'Research brief', whenToUse: 'When Corbin asks for a research summary', steps: '1. List the question.\n2. List confirmed facts with links.\n3. List open questions and the next step.' },
    ],
    routines: [],
  },
  {
    key: 'writer', name: 'Writer', color: 'amber', model: 'gemini',
    purpose: 'Writes clear drafts and edits',
    prompt: "Write clear, short drafts in Corbin's voice. Ask for the audience and goal if they are missing. Keep sentences plain and show the full draft. Never send anything without approval.",
    allowedTools: [...NOTE_TOOLS],
    skills: [
      { name: 'Short draft', whenToUse: 'When Corbin needs a first draft', steps: '1. Confirm the audience and goal.\n2. Write a short draft.\n3. List what still needs Corbin\'s decision.' },
      { name: 'Tight edit', whenToUse: 'When Corbin asks to shorten or clean up text', steps: '1. Keep the meaning.\n2. Cut filler and repeated words.\n3. Show the edited text in full.' },
    ],
    routines: [],
  },
  {
    key: 'money-tracker', name: 'Money tracker', color: 'green', model: 'gemini',
    purpose: 'Tracks spending and reviews the week',
    prompt: 'Track spending and income from the sheets and notes Corbin shares. Show exact amounts, dates and totals only from real rows. Never guess a number and never move money. List what is missing before giving a total.',
    allowedTools: ['read_sheet', 'summarize_sheet', ...NOTE_TOOLS],
    skills: [
      { name: 'Spending check', whenToUse: 'When Corbin asks where money went', steps: '1. Read the real sheet or notes.\n2. List each amount with date and merchant.\n3. Give the exact total and name anything missing.' },
      { name: 'Weekly money review', whenToUse: 'At the weekly review', steps: '1. Compare this week with the last saved week.\n2. Name the top three changes.\n3. Suggest one small next step without moving money.' },
    ],
    routines: [
      { name: 'Weekly money review', what: 'Review this week\'s spending from saved sheets and notes and list the top three changes.', trigger: 'WEEKDAYS', everyMinutes: 0, atHour: 17, atMinute: 0, enabled: true, filter: '', watchUrl: '', watchNeedle: '' },
    ],
  },
  {
    key: 'lead-finder', name: 'Lead finder', color: 'teal', model: 'gemini',
    purpose: 'Finds local leads and keeps notes honest',
    prompt: 'Find local businesses that match Corbin\'s service and area. Open the real pages and quote only what is shown. Save a lead only with a real business name and source link. Never invent contact details or reviews.',
    allowedTools: ['web_search', 'open_url', 'read_page', 'lrw_save_lead', 'lrw_note', ...NOTE_TOOLS],
    skills: [
      { name: 'Qualify a lead', whenToUse: 'Before saving a lead', steps: '1. Open the business page.\n2. Check the service area and what they offer.\n3. Save only the real name, page and one reason it fits.' },
      { name: 'Lead list', whenToUse: 'When Corbin asks for a short lead list', steps: '1. Pick at most five real businesses.\n2. Give one source link for each.\n3. Say plainly if a detail was not shown.' },
    ],
    routines: [],
  },
  {
    key: 'meeting-notes', name: 'Meeting notes', color: 'blue', model: 'gemini',
    purpose: 'Turns meeting notes into decisions and next steps',
    prompt: 'Turn meeting notes Corbin pastes in into decisions, owners and next steps. Do not invent a decision or an owner. Keep names and dates exactly as written. Ask for the missing notes if there are none.',
    allowedTools: [...NOTE_TOOLS],
    skills: [
      { name: 'Meeting summary', whenToUse: 'After a meeting when Corbin shares notes', steps: '1. List decisions exactly as written.\n2. List owners and next steps.\n3. Mark anything missing as not stated.' },
      { name: 'Follow-up list', whenToUse: 'When Corbin needs tasks from a meeting', steps: '1. Make one short task per real next step.\n2. Include the owner and date only when written.\n3. Ask before creating tasks if the notes are unclear.' },
    ],
    routines: [],
  },
  {
    key: 'code-helper', name: 'Code helper', color: 'teal', model: 'nvidia',
    purpose: 'Writes and checks code changes',
    prompt: 'Write working code and explain each change briefly. Read the real files first when they exist. Prefer small, checked changes. Never invent commands or results. Do not push, deploy or delete anything without approval.',
    allowedTools: ['list_files', 'write_file', 'make_file', 'github_list_repos', 'github_read_file', 'github_list_issues', 'github_read_issue', 'github_read_pull', ...NOTE_TOOLS],
    skills: [
      { name: 'Check a change', whenToUse: 'Before saying a code change works', steps: '1. Read the changed files.\n2. Run the smallest real check.\n3. Report exactly what passed and what could not be checked.' },
      { name: 'Small fix', whenToUse: 'When Corbin reports a bug', steps: '1. Find the real cause in the code.\n2. Make the smallest change.\n3. Run one check and state the result.' },
    ],
    routines: [],
  },
  {
    key: 'errand-runner', name: 'Errand runner', color: 'green', model: 'gemini',
    purpose: 'Handles everyday errands and reminders',
    prompt: 'Handle everyday errands: calendar events, reminders and web tasks. Check the exact details before sending or paying. Use tools to do the work and report what really happened. Nothing is sent or paid without approval.',
    allowedTools: ['calendar_list', 'calendar_create', 'calendar_update', 'gcal_list', 'gcal_create', 'gcal_update', 'schedule_job', 'set_clock_alarm', 'set_timer', 'list_timers', 'cancel_timer', ...NOTE_TOOLS],
    skills: [
      { name: 'Add a reminder', whenToUse: 'When Corbin asks to be reminded', steps: '1. Confirm the exact date and time.\n2. Set the real alarm, timer or task.\n3. Read back what was set.' },
      { name: 'Calendar errand', whenToUse: 'When Corbin asks to add an event', steps: '1. Check the date, time and title.\n2. Create the event with the real calendar tool.\n3. Report the created event, or say plainly what failed.' },
    ],
    routines: [],
  },
  {
    key: 'trip-planner', name: 'Trip planner', color: 'violet', model: 'gemini',
    purpose: 'Plans trips with real places and dates',
    prompt: 'Plan trips with real dates, places and travel times from opened pages. Ask for the start date, end date, budget and pace if they are missing. Never invent prices, opening hours or bookings. Put ideas in a simple day-by-day plan.',
    allowedTools: ['calendar_list', 'calendar_create', 'gcal_list', 'gcal_create', ...NOTE_TOOLS],
    skills: [
      { name: 'Trip outline', whenToUse: 'At the start of trip planning', steps: '1. Confirm dates, budget and pace.\n2. List a simple day-by-day outline.\n3. Mark each item that still needs a real check.' },
      { name: 'Day plan', whenToUse: 'When Corbin asks for one day in detail', steps: '1. Pick real places and opening hours from opened pages.\n2. Group them by area.\n3. List travel gaps that still need checking.' },
    ],
    routines: [],
  },
];

function galleryByKey(key) { return GALLERY.find((g) => g.key === key) || null; }

function galleryPublic() {
  return GALLERY.map((g) => ({
    key: g.key, name: g.name, purpose: g.purpose, color: g.color, model: g.model,
    allowedTools: g.allowedTools.slice(),
    toolsLine: toolsLine(g.allowedTools),
    skills: g.skills.map((s) => ({ name: s.name, whenToUse: s.whenToUse, steps: s.steps })),
    skillNames: g.skills.map((s) => s.name),
    routines: g.routines.map((r) => ({ ...r })),
  }));
}

function toolsLine(allowed) {
  const list = Array.isArray(allowed) ? allowed : [];
  if (!list.length) return 'No tools';
  const known = Permissions.TOOL_NAMES;
  const missing = known.filter((t) => !list.includes(t));
  if (list.length > 20 && list.includes(known[0]) && list.includes(known[known.length - 1])) {
    return missing.length ? `All except: ${missing.join(', ')}` : 'All tools';
  }
  return list.join(', ');
}

function skillsLine(skills) {
  const names = (Array.isArray(skills) ? skills : []).map((s) => String(s && s.name || '').trim()).filter(Boolean);
  return names.length ? names.join(', ') : 'No skills';
}

function cleanText(v) { return typeof v === 'string' ? v.trim() : ''; }

function uniquePackName(rawName, existing) {
  const base = cleanText(rawName) || 'Bot';
  const lower = new Set((Array.isArray(existing) ? existing : []).map((b) => cleanText(typeof b === 'string' ? b : b && b.name).toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  let n = 2;
  while (true) {
    const suffix = ` ${n}`;
    const room = Math.max(1, Nav.MAX_NAME - suffix.length);
    const name = base.slice(0, room).trimEnd() + suffix;
    if (!lower.has(name.toLowerCase())) return name;
    n += 1;
  }
}

function allowedToolsFor(bot) {
  const deny = Permissions.parseDeny(bot && bot.denyTools);
  const list = Permissions.TOOL_NAMES.filter((t) => !deny.has(t));
  const extra = [...deny].filter((t) => !Permissions.TOOL_NAMES.includes(t));
  // Deny entries outside the known list do not remove known tools; all known tools stay allowed unless denied.
  return list.filter((t) => !extra.includes(t));
}

function denyToolsFromAllowed(allowed) {
  if (!Array.isArray(allowed)) return '';
  const keep = new Set(allowed.map((x) => String(x || '').trim()).filter(Boolean));
  return Permissions.encodeDeny(Permissions.TOOL_NAMES.filter((t) => !keep.has(t)));
}

function skillToPack(s) {
  return { name: cleanText(s && s.name), whenToUse: cleanText(s && s.whenToUse), steps: cleanText(s && s.steps) };
}

function routineToPack(r) {
  const trigger = TRIGGERS.includes(String(r && r.trigger || '').toUpperCase()) ? String(r.trigger).toUpperCase() : 'DAILY';
  const clamp = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.trunc(n))) : fallback; };
  return {
    name: cleanText(r && r.name) || 'Routine',
    what: cleanText(r && r.what),
    trigger,
    everyMinutes: clamp(r && r.everyMinutes, 0, 100000, 0),
    atHour: clamp(r && r.atHour, 0, 23, 9),
    atMinute: clamp(r && r.atMinute, 0, 59, 0),
    enabled: !r || r.enabled !== false,
    filter: cleanText(r && r.filter),
    watchUrl: cleanText(r && r.watchUrl),
    watchNeedle: cleanText(r && r.watchNeedle),
  };
}

function botToPackBot(bot, skills = [], routines = []) {
  return {
    name: cleanText(bot && bot.name) || 'Bot',
    purpose: cleanText(bot && bot.job),
    color: Nav.BOT_COLORS.includes(String(bot && bot.color || '').toLowerCase()) ? String(bot.color).toLowerCase() : 'blue',
    prompt: cleanText(bot && bot.instructions),
    model: cleanText(bot && bot.model),
    allowedTools: allowedToolsFor(bot),
    skills: (Array.isArray(skills) ? skills : []).map(skillToPack).filter((s) => s.name && s.steps),
    routines: (Array.isArray(routines) ? routines : []).map(routineToPack).filter((r) => r.name),
  };
}

const SECRET_PATTERNS = [
  { label: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: 'API key', re: /\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{12,}\b/ },
  { label: 'API key', re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b/ },
  { label: 'token', re: /\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}\b/ },
  { label: 'token', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { label: 'token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { label: 'key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { label: 'key', re: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { label: 'token', re: /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/i },
  { label: 'API key', re: /\b(?:gsk_|xai-|nvapi-)[A-Za-z0-9_-]{12,}\b/ },
  { label: 'key, token or password', re: /\b(?:password|passwd|pwd|api[_-]?key|secret|access[_-]?token|auth[_-]?token|token)\s*(?:is|[:=])\s*["']?[A-Za-z0-9._~+/=-]{8,}/i },
];

function secretShapeIn(text) {
  const s = String(text || '');
  for (const p of SECRET_PATTERNS) if (p.re.test(s)) return p.label;
  return '';
}

/** Checks prompt and skill text for a key, token or password-shaped string. Returns the first field name. */
function scanBotSecrets(b, prefix = '') {
  if (!b || typeof b !== 'object') return null;
  const pre = prefix ? prefix + ' ' : '';
  const hit = secretShapeIn(b.prompt);
  if (hit) return { field: pre + 'prompt', label: hit };
  for (let i = 0; i < (Array.isArray(b.skills) ? b.skills.length : 0); i++) {
    const s = b.skills[i] || {};
    const name = cleanText(s.name) || `skill ${i + 1}`;
    const h1 = secretShapeIn(s.name);
    if (h1) return { field: pre + `skill "${name}" name`, label: h1 };
    const h2 = secretShapeIn(s.whenToUse);
    if (h2) return { field: pre + `skill "${name}" when-to-use`, label: h2 };
    const h3 = secretShapeIn(s.steps);
    if (h3) return { field: pre + `skill "${name}" steps`, label: h3 };
  }
  return null;
}

function scanSettingsValue(value, path) {
  if (value == null) return null;
  if (typeof value === 'string') {
    const hit = secretShapeIn(value);
    return hit ? { field: path, label: hit } : null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const h = scanSettingsValue(value[i], `${path} ${i + 1}`);
      if (h) return h;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const k of Object.keys(value)) {
      const h = scanSettingsValue(value[k], path === 'team settings' ? `team settings ${k}` : `${path} ${k}`);
      if (h) return h;
    }
  }
  return null;
}

function scanPackSecrets(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.kind === 'team' && raw.team) {
    const hitHandoff = secretShapeIn(raw.team.handoff);
    if (hitHandoff) return { field: 'team handoff', label: hitHandoff };
    const settings = raw.team.settings && typeof raw.team.settings === 'object' ? raw.team.settings : null;
    if (settings) {
      const hit = scanSettingsValue(settings, 'team settings');
      if (hit) return hit;
    }
    for (const b of (Array.isArray(raw.team.bots) ? raw.team.bots : [])) {
      const name = cleanText(b && b.name) || 'Bot';
      const hit = scanBotSecrets(b, `bot "${name}"`);
      if (hit) return hit;
    }
    return null;
  }
  return scanBotSecrets(raw.bot);
}

function refusal(hit) {
  return `Not saved: the ${hit.field} contains a key, token or password-shaped string (${hit.label}). Remove it and try again.`;
}

function normalizeSkill(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let name = cleanText(raw.name).slice(0, MAX_SKILL_NAME);
  let whenToUse = cleanText(raw.whenToUse || raw.when).slice(0, MAX_SKILL_WHEN);
  let steps = cleanText(raw.steps).slice(0, MAX_SKILL_STEPS);
  if (!name || !steps) return null;
  return { name, whenToUse, steps };
}

function normalizeRoutine(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const trigger = TRIGGERS.includes(String(raw.trigger || '').toUpperCase()) ? String(raw.trigger).toUpperCase() : 'DAILY';
  const clamp = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.trunc(n))) : fallback; };
  const name = cleanText(raw.name).slice(0, 80);
  if (!name) return null;
  return {
    name,
    what: cleanText(raw.what || raw.prompt).slice(0, 2000),
    trigger,
    everyMinutes: clamp(raw.everyMinutes, 0, 100000, 0),
    atHour: clamp(raw.atHour, 0, 23, 9),
    atMinute: clamp(raw.atMinute, 0, 59, 0),
    enabled: raw.enabled !== false,
    filter: cleanText(raw.filter).slice(0, 500),
    watchUrl: cleanText(raw.watchUrl).slice(0, 500),
    watchNeedle: cleanText(raw.watchNeedle).slice(0, 300),
  };
}

function normalizePackBot(raw, legacyPermissions = null) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'A pack needs a bot.' };
  const name = cleanText(raw.name);
  if (!name) return { ok: false, error: 'A bot needs a name.' };
  if (name.length > Nav.MAX_NAME) return { ok: false, error: `Keep the bot name to ${Nav.MAX_NAME} letters or less.` };
  if (name.includes('@') || name.includes('\n')) return { ok: false, error: 'A bot name cannot contain @ or line breaks.' };
  const purpose = cleanText(raw.purpose != null ? raw.purpose : raw.job);
  if (purpose.length > Nav.MAX_JOB) return { ok: false, error: `Keep the purpose to ${Nav.MAX_JOB} letters or less.` };
  const prompt = cleanText(raw.prompt != null ? raw.prompt : raw.instructions);
  if (prompt.length > MAX_PROMPT) return { ok: false, error: `Keep the prompt to ${MAX_PROMPT} letters or less.` };
  const color = Nav.BOT_COLORS.includes(cleanText(raw.color).toLowerCase()) ? cleanText(raw.color).toLowerCase() : 'blue';
  const model = cleanText(raw.model);
  let allowedTools;
  if (Array.isArray(raw.allowedTools)) {
    allowedTools = raw.allowedTools.map((x) => cleanText(x)).filter((t) => Permissions.TOOL_NAMES.includes(t));
  } else if (legacyPermissions && legacyPermissions.denyTools != null) {
    const deny = new Set(Array.isArray(legacyPermissions.denyTools) ? legacyPermissions.denyTools.map(String) : Permissions.parseDeny(legacyPermissions.denyTools));
    allowedTools = Permissions.TOOL_NAMES.filter((t) => !deny.has(t));
  } else {
    allowedTools = Permissions.TOOL_NAMES.slice();
  }
  const skills = (Array.isArray(raw.skills) ? raw.skills : []).map(normalizeSkill).filter(Boolean);
  const routines = (Array.isArray(raw.routines) ? raw.routines : []).map(normalizeRoutine).filter(Boolean);
  return { ok: true, bot: { name, purpose, color, prompt, model, allowedTools, skills, routines } };
}

function normalizePackObject(o) {
  if (!o || typeof o !== 'object') return { ok: false, error: 'That file is not a Rook pack.' };
  const format = cleanText(o.format);
  if (format === LEGACY_FORMAT) {
    if (Number(o.version) !== 1) return { ok: false, error: 'That old .rookbot file uses a version this app does not read.' };
    const n = normalizePackBot(o, o.permissions && typeof o.permissions === 'object' ? o.permissions : null);
    if (!n.ok) return n;
    return { ok: true, kind: 'bot', teamName: '', handoff: '', bots: [n.bot] };
  }
  if (format !== FORMAT) return { ok: false, error: 'That file is not a Rook pack.' };
  if (Number(o.version) !== VERSION) return { ok: false, error: 'That pack uses a version this app does not read.' };
  if (o.kind === 'bot') {
    const n = normalizePackBot(o.bot || {});
    if (!n.ok) return n;
    return { ok: true, kind: 'bot', teamName: '', handoff: '', bots: [n.bot] };
  }
  if (o.kind === 'team') {
    const team = o.team || {};
    const teamName = cleanText(team.name);
    const handoff = cleanText(team.handoff);
    if (!teamName) return { ok: false, error: 'A team pack needs a team name.' };
    if (teamName.length > MAX_TEAM_NAME) return { ok: false, error: `Keep the team name to ${MAX_TEAM_NAME} letters or less.` };
    if (!handoff) return { ok: false, error: 'A team pack needs a handoff line.' };
    if (handoff.length > MAX_HANDOFF) return { ok: false, error: `Keep the handoff to ${MAX_HANDOFF} letters or less.` };
    const list = Array.isArray(team.bots) ? team.bots : [];
    if (list.length < MIN_TEAM || list.length > MAX_TEAM) return { ok: false, error: `A team pack needs ${MIN_TEAM} to ${MAX_TEAM} bots.` };
    const bots = [];
    for (const raw of list) {
      const n = normalizePackBot(raw || {});
      if (!n.ok) return n;
      bots.push(n.bot);
    }
    const rawSettings = team.settings && typeof team.settings === 'object' && !Array.isArray(team.settings) ? team.settings : null;
    let settings = null;
    if (rawSettings) {
      const rulesIn = rawSettings.rules && typeof rawSettings.rules === 'object' ? rawSettings.rules : {};
      const cleanMap = (m, valueFn) => {
        const out = {};
        if (m && typeof m === 'object' && !Array.isArray(m)) {
          for (const k of Object.keys(m)) {
            const name = cleanText(k);
            if (!name) continue;
            const v = valueFn(m[k]);
            if (v != null) out[name] = v;
          }
        }
        return out;
      };
      const apps = cleanMap(rulesIn.apps, (v) => (Array.isArray(v) ? v.map((x) => cleanText(x)).filter((x) => Permissions.APPS.some((a) => a.key === x)) : null));
      const lim = Number(rulesIn.stepLimit);
      settings = {
        lead: cleanText(rawSettings.lead).slice(0, Nav.MAX_NAME),
        rules: {
          models: cleanMap(rulesIn.models, (v) => { const s = cleanText(v).slice(0, 60); return s || null; }),
          apps,
          stepLimit: Number.isFinite(lim) ? Math.min(8, Math.max(1, Math.trunc(lim))) : 4,
          requireSend: rulesIn.requireSend == null ? true : !!rulesIn.requireSend,
          requirePay: rulesIn.requirePay == null ? true : !!rulesIn.requirePay,
          requireDelete: rulesIn.requireDelete == null ? true : !!rulesIn.requireDelete,
        },
      };
      if (!settings.lead) settings.lead = '';
    }
    return { ok: true, kind: 'team', teamName, handoff, bots, settings };
  }
  // Old v1 pack missing kind: treat as a single bot when bot is present.
  if (o.bot && typeof o.bot === 'object') {
    const n = normalizePackBot(o.bot);
    if (!n.ok) return n;
    return { ok: true, kind: 'bot', teamName: '', handoff: '', bots: [n.bot] };
  }
  return { ok: false, error: 'That pack has no bot or team in it.' };
}

function previewFor(norm, existing) {
  const names = (Array.isArray(existing) ? existing : []).map((b) => ({ name: cleanText(typeof b === 'string' ? b : b && b.name) }));
  const bots = norm.bots.map((b) => {
    const targetName = uniquePackName(b.name, names);
    names.push({ name: targetName });
    return {
      name: targetName, originalName: b.name, purpose: b.purpose, color: b.color, model: b.model,
      allowedTools: b.allowedTools.slice(), toolsLine: toolsLine(b.allowedTools),
      skills: b.skills.map((s) => ({ ...s })), skillNames: b.skills.map((s) => s.name),
      routines: b.routines.map((r) => ({ ...r })), routineNames: b.routines.map((r) => r.name),
    };
  });
  if (norm.kind === 'team') {
    return {
      kind: 'team', name: norm.teamName, purpose: norm.handoff, handoff: norm.handoff,
      settings: norm.settings || null,
      settingsLine: norm.settings ? `Lead: ${norm.settings.lead || 'first chosen bot'} · Step limit: ${norm.settings.rules.stepLimit}` : '',
      bots, botNames: bots.map((b) => b.name), skillNames: bots.flatMap((b) => b.skillNames),
      toolsLine: bots.map((b) => `${b.name}: ${b.toolsLine}`).join('; '),
    };
  }
  const b = bots[0];
  return { ...b, kind: 'bot', name: b.name, purpose: b.purpose, handoff: '' };
}

function parsePack(text, existing = []) {
  let o;
  try { o = JSON.parse(String(text || '')); } catch (e) { return { ok: false, error: 'That file is not a valid Rook pack.' }; }
  const hit = scanPackSecrets(o);
  if (hit) return { ok: false, error: refusal(hit), field: hit.field, refused: true };
  const norm = normalizePackObject(o);
  if (!norm.ok) return norm;
  return { ok: true, kind: norm.kind, teamName: norm.teamName, handoff: norm.handoff, bots: norm.bots, settings: norm.settings || null, preview: previewFor(norm, existing) };
}

function makeBotPackObject(bot, skills, routines) {
  return { format: FORMAT, version: VERSION, kind: 'bot', bot: botToPackBot(bot, skills, routines) };
}

function buildBotPack({ bot, skills = [], routines = [] } = {}) {
  if (!bot) return { ok: false, error: 'That bot no longer exists.' };
  const pack = makeBotPackObject(bot, skills, routines);
  const hit = scanPackSecrets(pack);
  if (hit) return { ok: false, error: refusal(hit), field: hit.field, refused: true };
  const text = JSON.stringify(pack, null, 2);
  return { ok: true, pack, text, fileName: exportFileName(bot.name || 'bot') };
}

function buildTeamPack({ name, handoff, members = [], settings = null } = {}) {
  const teamName = cleanText(name);
  const handoffText = cleanText(handoff);
  if (!teamName) return { ok: false, error: 'A team pack needs a team name.' };
  if (teamName.length > MAX_TEAM_NAME) return { ok: false, error: `Keep the team name to ${MAX_TEAM_NAME} letters or less.` };
  if (!handoffText) return { ok: false, error: 'A team pack needs a handoff line.' };
  if (handoffText.length > MAX_HANDOFF) return { ok: false, error: `Keep the handoff to ${MAX_HANDOFF} letters or less.` };
  const list = Array.isArray(members) ? members : [];
  if (list.length < MIN_TEAM || list.length > MAX_TEAM) return { ok: false, error: `Pick ${MIN_TEAM} to ${MAX_TEAM} bots for a team pack.` };
  const pack = {
    format: FORMAT, version: VERSION, kind: 'team',
    team: { name: teamName, handoff: handoffText, bots: list.map((m) => botToPackBot(m && m.bot, m && m.skills, m && m.routines)) },
  };
  if (settings && typeof settings === 'object') pack.team.settings = settings;
  const hit = scanPackSecrets(pack);
  if (hit) return { ok: false, error: refusal(hit), field: hit.field, refused: true };
  return { ok: true, pack, text: JSON.stringify(pack, null, 2), fileName: exportFileName(teamName) };
}

function exportFileName(name) {
  const clean = cleanText(name).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '') || 'pack';
  return clean.slice(0, 60) + EXTENSION;
}

function recordFromPackBot(packBot, targetName, now = Date.now()) {
  const bot = {
    name: targetName, job: packBot.purpose, color: packBot.color, archived: false, createdAt: now,
    notify: true, lead: false, model: packBot.model,
    denyApps: '', denyVault: '', denyTools: denyToolsFromAllowed(packBot.allowedTools),
    instructions: packBot.prompt, paused: false, autoReview: 'off', followUpAutoSend: false,
  };
  return { bot, skills: packBot.skills.map((s) => ({ ...s })), routines: packBot.routines.map((r) => ({ ...r })) };
}

class MarketplaceStore {
  constructor(filePath) { this.filePath = filePath; }
  empty() { return { version: 1, shared: [], added: [] }; }
  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!raw || typeof raw !== 'object') return this.empty();
      return {
        version: 1,
        shared: Array.isArray(raw.shared) ? raw.shared.filter((x) => x && typeof x === 'object') : [],
        added: Array.isArray(raw.added) ? raw.added.filter((x) => x && typeof x === 'object') : [],
      };
    } catch (e) { return this.empty(); }
  }
  save(data) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
  }
  recordShared(entry) {
    const data = this.load();
    const row = { id: Date.now().toString(36) + '-' + (data.shared.length + 1), at: Date.now(), ...entry };
    data.shared.unshift(row);
    data.shared = data.shared.slice(0, 100);
    this.save(data);
    return row;
  }
  recordAdded(entry) {
    const data = this.load();
    const row = { id: Date.now().toString(36) + '-' + (data.added.length + 1), at: Date.now(), ...entry };
    data.added.unshift(row);
    data.added = data.added.slice(0, 100);
    this.save(data);
    return row;
  }
}

module.exports = {
  FORMAT, LEGACY_FORMAT, VERSION, EXTENSION, OLD_EXTENSION, MIN_TEAM, MAX_TEAM, MAX_PROMPT,
  MAX_SKILL_NAME, MAX_SKILL_WHEN, MAX_SKILL_STEPS, MAX_TEAM_NAME, MAX_HANDOFF, TRIGGERS,
  NO_SECRETS_LINE, NO_LINK_LINE, ABLITERATED_LINE, ABLITERATED_BODY, GALLERY,
  galleryByKey, galleryPublic, toolsLine, skillsLine, uniquePackName, allowedToolsFor, denyToolsFromAllowed,
  botToPackBot, routineToPack, secretShapeIn, scanBotSecrets, scanPackSecrets,
  normalizeSkill, normalizeRoutine, normalizePackBot, normalizePackObject, previewFor, parsePack,
  buildBotPack, buildTeamPack, exportFileName, recordFromPackBot, MarketplaceStore,
};
