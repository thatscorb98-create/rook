'use strict';
// Piece 72: saved teams, team rules, team runs and team history on desktop.
// Same rules, wording and limits as the phone Teams.kt (TeamAdminRules / TeamRunner).

const Permissions = require('./bot-permissions');

const MIN_BOTS = 2;
const MAX_BOTS = 6;
const MAX_NAME = 60;
const MAX_STEP_LIMIT = 8;
const DEFAULT_STEP_LIMIT = 4;
const OFF_LINE = 'Teams: off';
const OFF_BODY = 'Abliterated mode has no teams, no team runs, no team history and no team packs. Switch to Normal to use teams.';
const ABLITERATED_ERROR = 'Abliterated mode has no teams.';
const RULES_ABLITERATED = 'Team rules are off in Abliterated mode.';

const SEND_TOOLS = ['gmail_send', 'mail_send', 'send_sms', 'open_sms_draft', 'share_message', 'share_file', 'send_message', 'slack_send', 'slack_reply', 'slack_dm', 'teams_send', 'x_post', 'x_reply'];
const PAY_TOOLS = ['request_payment', 'stripe_payment_link', 'stripe_refund', 'payment_use', 'payment_handoff', 'booking_confirm'];
const DELETE_TOOLS = ['delete_task', 'calendar_delete', 'gcal_delete', 'github_delete_issue', 'github_close_issue', 'cancel_timer', 'delete_timer'];

function oneLine(raw, max = 200) {
  return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, max);
}

function activeBots(bots) { return (Array.isArray(bots) ? bots : []).filter((b) => b && !b.archived); }

function validateTeam(name, botIds, bots, incognito = false) {
  if (incognito) return ABLITERATED_ERROR;
  const n = String(name || '').trim();
  if (!n) return 'A team needs a name.';
  if (n.length > MAX_NAME) return `Keep the team name to ${MAX_NAME} letters or less.`;
  const unique = [...new Set((Array.isArray(botIds) ? botIds : []).map(Number).filter((x) => Number.isFinite(x) && x > 0))];
  if (unique.length < MIN_BOTS) return `Pick at least ${MIN_BOTS} bots for a team.`;
  if (unique.length > MAX_BOTS) return `A team allows at most ${MAX_BOTS} bots.`;
  const active = new Set(activeBots(bots).map((b) => Number(b.id)));
  if (unique.some((id) => !active.has(id))) return 'Pick bots that are still active.';
  return null;
}

/** Lead is the saved team lead when that bot is still a member, else Rook, else the first member. */
function selectLead(team, bots) {
  const ids = (team && Array.isArray(team.botIds) ? team.botIds : []).map(Number);
  const members = ids.map((id) => (bots || []).find((b) => Number(b.id) === id)).filter((b) => b && !b.archived);
  return members.find((b) => Number(b.id) === Number(team && team.leadId))
    || members.find((b) => Number(b.id) === 1)
    || members[0]
    || null;
}

function validateLead(team, leadId, bots) {
  const bot = (bots || []).find((b) => Number(b.id) === Number(leadId) && !b.archived);
  if (!bot) return 'Pick a lead bot from this team.';
  if (!(team.botIds || []).map(Number).includes(Number(leadId))) return 'The lead bot must be a member of this team.';
  return null;
}

function roleOf(bot) {
  return String((bot && bot.job) || '').trim() || 'No role set yet';
}

function defaultRules() {
  return { models: {}, apps: {}, stepLimit: DEFAULT_STEP_LIMIT, requireSend: true, requirePay: true, requireDelete: true };
}

function normalizeRules(raw, bots) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = defaultRules();
  const modelIn = src.models && typeof src.models === 'object' ? src.models : {};
  const models = {};
  for (const b of activeBots(bots)) {
    const v = String(modelIn[String(b.id)] || '').trim();
    if (v) models[String(b.id)] = v.slice(0, 60);
  }
  out.models = models;
  const appsIn = src.apps && typeof src.apps === 'object' ? src.apps : {};
  const apps = {};
  const known = new Set(Permissions.APPS.map((a) => a.key));
  for (const b of activeBots(bots)) {
    if (Object.prototype.hasOwnProperty.call(appsIn, String(b.id))) {
      const arr = Array.isArray(appsIn[String(b.id)]) ? appsIn[String(b.id)] : [];
      const pick = [...new Set(arr.map((x) => String(x || '').trim()).filter((x) => known.has(x)))];
      apps[String(b.id)] = pick;
    }
  }
  out.apps = apps;
  const lim = Number(src.stepLimit);
  out.stepLimit = Number.isFinite(lim) ? Math.min(MAX_STEP_LIMIT, Math.max(1, Math.trunc(lim))) : DEFAULT_STEP_LIMIT;
  out.requireSend = src.requireSend == null ? true : !!src.requireSend;
  out.requirePay = src.requirePay == null ? true : !!src.requirePay;
  out.requireDelete = src.requireDelete == null ? true : !!src.requireDelete;
  return out;
}

function stepLimit(rules) {
  const n = Number(rules && rules.stepLimit);
  return Number.isFinite(n) ? Math.min(MAX_STEP_LIMIT, Math.max(1, Math.trunc(n))) : DEFAULT_STEP_LIMIT;
}

function modelFor(rules, bot) {
  const r = rules || {};
  const v = String((r.models || {})[String(bot.id)] || '').trim();
  return v || String(bot.model || '').trim();
}

/** Null means every app is allowed. An empty list means no apps are allowed. */
function allowedAppsFor(rules, bot) {
  const apps = (rules && rules.apps) || {};
  if (!Object.prototype.hasOwnProperty.call(apps, String(bot.id))) return null;
  const arr = apps[String(bot.id)];
  return Array.isArray(arr) ? arr.map(String) : [];
}

/** A runtime copy of the bot with the team's model and app limits applied. Never saved over the real bot. */
function overlayBot(bot, rules) {
  const allowed = allowedAppsFor(rules, bot);
  let denyApps = String(bot.denyApps || '');
  if (allowed !== null) {
    const keep = new Set(allowed);
    denyApps = Permissions.APPS.map((a) => a.key).filter((k) => !keep.has(k)).join(',');
  }
  return { ...bot, model: modelFor(rules, bot), denyApps };
}

function approvalCategory(tool) {
  const t = String(tool || '').trim();
  if (SEND_TOOLS.includes(t)) return 'send';
  if (PAY_TOOLS.includes(t)) return 'pay';
  if (DELETE_TOOLS.includes(t)) return 'delete';
  return '';
}

/** True when this team rule says the tool must always show an approval card. */
function requiresApproval(rules, tool) {
  const cat = approvalCategory(tool);
  if (!cat) return false;
  const r = rules || {};
  if (cat === 'send') return r.requireSend !== false;
  if (cat === 'pay') return r.requirePay !== false;
  return r.requireDelete !== false;
}

function approvalRuleLine(rules, tool) {
  const cat = approvalCategory(tool);
  if (!cat || !requiresApproval(rules, tool)) return '';
  return `Team rule: ${cat} actions always need an approval card.`;
}

function planPrompt(bots, lead, goal, limit) {
  const names = (bots || []).map((b) => b.name).join(', ');
  return `You are the lead bot ${lead.name}. Goal: ${String(goal || '').trim()}\n` +
    `Break the goal into at most ${limit} short numbered steps and pick which bot does each step. Bots: ${names}.\n` +
    'Reply with one step per line in this exact plain form:\n1. BotName: short step\n2. BotName: short step\n' +
    'Use only the bot names listed. Keep each step under 20 words.';
}

function stepPrompt(bot, step, goal) {
  return `You are ${bot.name}. Team goal: ${String(goal || '').trim()}\nYour step: ${String(step || '').trim()}\n` +
    'Do your step now with your tools. Then reply in first person with a short progress line (20 words or less) saying what you did or found. Do not speak for other bots.';
}

function finalPrompt(lead, goal, steps) {
  const lines = (steps || []).map((s) => `- ${s.botName}: ${s.step} (${s.status}): ${s.result || (s.status === 'done' ? 'done' : 'could not do it')}`).join('\n');
  return `You are the lead bot ${lead.name}. Goal: ${String(goal || '').trim()}\nTeam step results:\n${lines}\n` +
    'Write one short final answer for Corbin in plain words. Say plainly anything the team could not do. Do not invent results.';
}

/** Parses numbered lines "BotName: step"; lines without a known bot name are shared round-robin starting with the lead. */
function parsePlan(reply, bots, lead, limit) {
  const members = activeBots(bots);
  const all = [];
  const order = [lead, ...members.filter((b) => Number(b.id) !== Number(lead.id))];
  const lines = String(reply || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  for (const raw of lines) {
    if (all.length >= 20) break;
    let line = raw.replace(/^\s*(?:\d+[.)]|[-*])\s*/, '').trim();
    if (!line) continue;
    if (/^plan:/i.test(line)) line = line.slice(5).trim();
    let bot = null;
    let stepText = line;
    const colon = line.indexOf(':');
    if (colon > 0) {
      const cand = line.slice(0, colon).trim().replace(/^\[|\]$/g, '');
      const found = members.find((b) => String(b.name).toLowerCase() === cand.toLowerCase());
      if (found) { bot = found; stepText = line.slice(colon + 1).trim(); }
    }
    if (!stepText) continue;
    if (!bot) bot = order[all.length % order.length];
    all.push({ botId: Number(bot.id), botName: bot.name, step: stepText.slice(0, 120), status: 'pending', result: '' });
  }
  if (!all.length) return { steps: [], skippedExtra: 0, usedFallback: true };
  const cap = Math.min(MAX_STEP_LIMIT, Math.max(1, Number(limit) || DEFAULT_STEP_LIMIT));
  return { steps: all.slice(0, cap), skippedExtra: Math.max(0, all.length - cap), usedFallback: false };
}

/** Simple order when the lead cannot plan: the lead starts, then the other bots take turns. */
function fallbackPlan(goal, bots, lead, limit) {
  const members = activeBots(bots);
  const order = [lead, ...members.filter((b) => Number(b.id) !== Number(lead.id))];
  const cap = Math.min(MAX_STEP_LIMIT, Math.max(1, Number(limit) || DEFAULT_STEP_LIMIT));
  const count = Math.min(cap, Math.max(1, order.length));
  const cleanGoal = String(goal || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  const steps = [];
  for (let i = 0; i < count; i++) {
    const b = order[i % order.length];
    const text = count === 1 ? cleanGoal : (i === 0 ? `Start: ${cleanGoal}` : `Help with: ${cleanGoal}`);
    steps.push({ botId: Number(b.id), botName: b.name, step: text.slice(0, 120), status: 'pending', result: '' });
  }
  return { steps, skippedExtra: 0, usedFallback: true };
}

function planLine(plan) {
  return 'Plan: ' + ((plan && plan.steps) || []).map((s) => `${s.botName} — ${s.step}`).join('; ');
}
function retryLine(name, step) { return `${name} failed on "${step}". Retrying once.`; }
function skippedLine(name, step) { return `Skipped ${name} after one retry: it could not do "${step}".`; }
function retryDoneLine(name) { return `${name} finished after one retry.`; }
function extraStepsLine(count) {
  return count > 0 ? `Step limit reached: skipped ${count} extra step${count === 1 ? '' : 's'}.` : '';
}

function tableRows(steps) {
  return (steps || []).map((s) => ({
    bot: s.botName,
    step: s.step,
    result: s.status === 'done' ? (s.result || 'Done') : 'Could not do it',
    status: s.status,
  }));
}

function costLine(run) {
  const t = String((run && run.tokens) || '').trim() || 'not known';
  const c = String((run && run.cost) || '').trim() || 'not known';
  return `Tokens: ${t} · Cost: ${c}`;
}

function historyRows(runs, teamId, limit = 5) {
  return (runs || []).filter((r) => Number(r.teamId) === Number(teamId))
    .sort((a, b) => (Number(b.finishedAt) || 0) - (Number(a.finishedAt) || 0) || Number(b.id) - Number(a.id))
    .slice(0, limit);
}

/** Thin summary of one history row: goal, result, who did what and optional usage. */
function historyEntry(run) {
  const rows = Array.isArray(run.table) ? run.table : [];
  return {
    id: Number(run.id) || 0,
    goal: String(run.goal || ''),
    result: String(run.result || ''),
    status: run.status === 'partial' ? 'partial' : 'done',
    statusLine: run.status === 'partial' ? 'Finished with skipped work' : 'Finished',
    who: rows.map((r) => `${r.bot}: ${r.status === 'done' ? 'done' : 'skipped'} — ${r.step}`),
    usage: costLine(run),
    at: Number(run.finishedAt) || Number(run.startedAt) || 0,
  };
}

/** Portable settings block for .rookpack team files, keyed by bot name. */
function settingsForPack(team, bots) {
  const r = normalizeRules(team && team.rules, bots);
  const lead = selectLead(team, bots);
  const members = ((team && team.botIds) || []).map((id) => (bots || []).find((b) => Number(b.id) === Number(id))).filter(Boolean);
  const models = {};
  const apps = {};
  for (const b of members) {
    const m = modelFor(r, b);
    if (m) models[b.name] = m;
    if (allowedAppsFor(r, b) !== null) apps[b.name] = allowedAppsFor(r, b);
  }
  return {
    lead: lead ? lead.name : '',
    rules: {
      models, apps, stepLimit: stepLimit(r),
      requireSend: !!r.requireSend, requirePay: !!r.requirePay, requireDelete: !!r.requireDelete,
    },
  };
}

/** Applies imported settings by bot name. Returns leadId (or -1) and normalized rules for the member bots. */
function applySettings(settings, bots) {
  if (!settings || typeof settings !== 'object') return { leadId: -1, rules: defaultRules() };
  const byName = new Map(activeBots(bots).map((b) => [String(b.name || '').trim().toLowerCase(), b]));
  const lead = byName.get(String(settings.lead || '').trim().toLowerCase());
  const rulesIn = settings.rules && typeof settings.rules === 'object' ? settings.rules : {};
  const modelsIn = rulesIn.models && typeof rulesIn.models === 'object' ? rulesIn.models : {};
  const appsIn = rulesIn.apps && typeof rulesIn.apps === 'object' ? rulesIn.apps : {};
  const models = {};
  const apps = {};
  const known = new Set(Permissions.APPS.map((a) => a.key));
  for (const b of activeBots(bots)) {
    const m = String(modelsIn[b.name] || '').trim();
    if (m) models[String(b.id)] = m.slice(0, 60);
    if (Object.prototype.hasOwnProperty.call(appsIn, b.name)) {
      const arr = Array.isArray(appsIn[b.name]) ? appsIn[b.name] : [];
      apps[String(b.id)] = [...new Set(arr.map((x) => String(x || '').trim()).filter((x) => known.has(x)))];
    }
  }
  const raw = {
    models, apps, stepLimit: rulesIn.stepLimit, requireSend: rulesIn.requireSend,
    requirePay: rulesIn.requirePay, requireDelete: rulesIn.requireDelete,
  };
  return { leadId: lead ? Number(lead.id) : -1, rules: normalizeRules(raw, bots) };
}

/**
 * Runs one team goal through the lead and its members.
 * askLead(bot, prompt) plans then writes the last answer; askStep(bot, step, goal) runs one step and returns text or null.
 */
async function runTeamRun({ team, bots, goal, rules, asked = null, now = () => Date.now(), askLead, askStep, addSystem = () => {}, addBubble = () => {} } = {}) {
  const members = ((team && team.botIds) || []).map((id) => (bots || []).find((b) => Number(b.id) === Number(id))).filter((b) => b && !b.archived);
  const lead = selectLead(team, members);
  const started = now();
  const cleanGoal = oneLine(goal, 500);
  if (!lead) return { teamId: team && team.id, goal: cleanGoal, result: 'This team has no lead bot.', table: [], tokens: '', cost: '', status: 'partial', startedAt: started, finishedAt: now() };
  const r = normalizeRules(rules || team.rules, members);
  const limit = stepLimit(r);
  let plan = null;
  try {
    const reply = await askLead(lead, planPrompt(members, lead, cleanGoal, limit), 'plan');
    plan = parsePlan(reply, members, lead, limit);
    if (!plan.steps.length) throw new Error('empty plan');
  } catch (e) {
    plan = fallbackPlan(cleanGoal, members, lead, limit);
    try { await addSystem(`Lead ${lead.name} could not make a plan. Using a simple order instead.`); } catch (err) { /* UI only */ }
  }
  if (plan.steps.length) {
    try { await addBubble(lead.name, lead.color || 'blue', `I'll lead this goal and split it into ${plan.steps.length} step${plan.steps.length === 1 ? '' : 's'}.`); } catch (e) { /* UI only */ }
    try { await addSystem(planLine(plan)); } catch (e) { /* UI only */ }
  }
  if (plan.skippedExtra > 0) { try { await addSystem(extraStepsLine(plan.skippedExtra)); } catch (e) { /* UI only */ } }
  const done = [];
  for (const step of plan.steps) {
    const bot = members.find((b) => Number(b.id) === Number(step.botId));
    if (!bot) continue;
    const overlay = overlayBot(bot, r);
    let reply = null;
    try { reply = await askStep(overlay, step, cleanGoal); } catch (e) { reply = null; }
    let triedRetry = false;
    if (!String(reply || '').trim()) {
      triedRetry = true;
      try { await addSystem(retryLine(bot.name, step.step)); } catch (e) { /* UI only */ }
      try { reply = await askStep(overlay, step, cleanGoal); } catch (e) { reply = null; }
    }
    if (!String(reply || '').trim()) {
      try { await addSystem(skippedLine(bot.name, step.step)); } catch (e) { /* UI only */ }
      done.push({ ...step, status: 'skipped', result: 'Could not do it' });
    } else {
      if (triedRetry) { try { await addSystem(retryDoneLine(bot.name)); } catch (e) { /* UI only */ } }
      const line = oneLine(reply, 180);
      done.push({ ...step, status: 'done', result: line });
      try { await addBubble(bot.name, bot.color || 'blue', line); } catch (e) { /* UI only */ }
    }
  }
  let final = null;
  try { final = await askLead(lead, finalPrompt(lead, cleanGoal, done), 'final'); } catch (e) { final = null; }
  if (!String(final || '').trim()) {
    const good = done.filter((s) => s.status === 'done');
    const bad = done.filter((s) => s.status !== 'done');
    const lines = [good.length ? 'Here is what the team finished.' : 'The team could not finish this goal.'];
    for (const s of good) lines.push(`- ${s.botName}: ${s.result}`);
    if (bad.length) {
      lines.push('', 'What the team could not do:');
      for (const s of bad) lines.push(`- ${s.botName}: ${s.step}`);
    }
    final = lines.join('\n');
  }
  let answer = String(final || '').trim();
  const badDone = done.filter((s) => s.status !== 'done');
  if (badDone.length && !answer.includes('What the team could not do')) {
    answer += '\n\nWhat the team could not do:' + badDone.map((s) => `\n- ${s.botName}: ${s.step}`).join('');
  }
  try { await addBubble(lead.name, lead.color || 'blue', answer); } catch (e) { /* UI only */ }
  return {
    teamId: Number(team.id), goal: cleanGoal, result: answer, table: tableRows(done),
    tokens: '', cost: '', status: done.some((s) => s.status === 'skipped') ? 'partial' : 'done',
    startedAt: started, finishedAt: now(),
  };
}

module.exports = {
  MIN_BOTS, MAX_BOTS, MAX_NAME, MAX_STEP_LIMIT, DEFAULT_STEP_LIMIT, OFF_LINE, OFF_BODY, ABLITERATED_ERROR, RULES_ABLITERATED,
  SEND_TOOLS, PAY_TOOLS, DELETE_TOOLS, oneLine, activeBots, validateTeam, selectLead, validateLead, roleOf,
  defaultRules, normalizeRules, stepLimit, modelFor, allowedAppsFor, overlayBot, approvalCategory, requiresApproval, approvalRuleLine,
  planPrompt, stepPrompt, finalPrompt, parsePlan, fallbackPlan, planLine, retryLine, skippedLine, retryDoneLine, extraStepsLine,
  tableRows, costLine, historyRows, historyEntry, settingsForPack, applySettings, runTeamRun,
};
