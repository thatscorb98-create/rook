'use strict';
// "What's new" after an update (piece 26). Notes are bundled with the app, so the card
// works with no network. It is shown once per version, Normal mode only.

const fs = require('node:fs');
const path = require('node:path');

const NOTES = {
  '0.25.0': [
    "Per-bot Auto Review: each bot's Settings page now has Auto Review with Off (default) or Reviewer for this bot. Reviewer can approve only this bot's low-risk actions; medium and high risk actions still wait in the Approval Inbox and chat card.",
    'It fails closed: if the reviewer model is missing, fails, times out or gives an unclear answer, the action waits for you. Global Auto Review rules stay and still apply first.',
    'The run log and Approval Inbox history show plainly which one decided: Auto Review (global) or Auto Review (this bot). Abliterated keeps it off and approves nothing by itself.',
  ],
  '0.24.0': [
    'Bot templates: New bot starts from Blank, Researcher, Writer, Coder, Planner or Errand runner. Each one fills the job, instructions, colour, model and tool choices, and you can change anything before saving.',
    'Duplicate copies a bot\'s instructions, job, colour, model, permissions and notify setting, with a clear name like Scout copy. Chats, memory, library items and run history are not copied.',
    'Pause stops a bot\'s schedules, triggers, workflows and lead check-ins without deleting anything. Its chat says This bot is paused. with a Resume button, and Resume brings the automations back on.',
    'Export bot writes one .rookbot file with its settings, permissions and instructions, and Import bot reads it back on phone or desktop. No keys, no chats, no memory and no Vault values are in the file.',
  ],
  '0.23.0': [
    'Approval Inbox across bots: one waiting list for every bot\'s approval cards and questions. Each row shows what the bot wants to do, which bot and chat asked, when, and the risk in plain words.',
    'Approve, Deny, Snooze 15 min / 1 hour / Tomorrow, or Dismiss. Approve and Deny act on the real approval, snoozed items return when their time passes, and history stays after the card is gone.',
    'Count badges show in the Approvals hub, tab, chat top bar and approval card. Abliterated shows Approvals: off while the chat Approve path still works.',
  ],
  '0.22.0': [
    'Per-bot permissions: each bot\'s Settings page now has a Permissions section with Apps, Vault entries and Tools switches. Everything is allowed by default for existing bots; turn off anything a bot should not use.',
    'Chats, group chats, helpers, schedules, triggers and workflows follow these switches. A blocked call shows one clear line naming what was blocked and which bot, adds a row to the run log, and is not retried. Bots can read saved Vault login details through vault_get without ever seeing the password.',
  ],
  '0.21.0': [
    'Per-bot model: each bot\'s Settings page now has a Model choice. Use the shared chain (default), or pick one model or custom provider for that bot. The bot uses it for its chats, group chats, handed-out work, routines and workflows, and falls back to the shared chain with a plain line if every retry fails.',
    'Models now shows which bots use which model. Changing or deleting a custom provider sends any bot using it back to the shared chain. Abliterated shows Models: off.',
  ],
  '0.20.0': [
    'Settings hub and six clear area screens: Bots, AI, Computer, Apps, Automations and Approvals. Each area lists its own options, and every old screen is still one or two taps away.',
    'One settings page per bot: instructions, name, colour, lead, notify switch, and links to its model, memory, skills, library, pages, apps, vault and chat.',
    'The top bar now has Chat, Bots, AI, Computer, Apps, Automations, Approvals and Settings. Normal stays black-blue and Abliterated stays dark red; no pink.',
  ],
  '0.19.0': [
    'Groups tab: start a group chat with 2 to 6 bots, name it, and pick who answers to plain text. Each bot answers in order with its own bubble and name, at most 3 answers per round, 60 seconds per bot, and no handoff loops. @Name and @everyone work the same as the phone, and each bot keeps its own memory.',
    'Lead check-in: in Rules, the lead bot can open a check-in chat on a daily schedule or with Run check-in now, using the same wording as the phone. Abliterated shows Groups: off and hides check-ins.',
    'Sync: group definitions and check-in settings share a new groups kind with the phone. Last write wins per group, deleted groups stay deleted, and message bodies are never synced.',
    'Library auto-record: files, images, published pages and saved results made on the desktop are recorded in the Library with the same fields and per-bot privacy as the phone. Save result is in the answer menu. Abliterated records nothing.',
  ],
  '0.18.0': [
    'Vault tab: saved logins encrypted with Electron safeStorage in the desktop data folder, with add, edit, delete, search, Copy username and Copy password, a 30 second clipboard clear, lock and unlock, and auto-lock when the window hides or after 2 minutes idle. If encryption is unavailable, nothing is stored and one plain line says so.',
    'Models tab: same list and status as the phone (Working, Busy, Out of quota, Not checked), Test models, last calls, and Add provider for one OpenAI-compatible https provider with name, base URL, model and API key. Keys are encrypted with safeStorage, masked, replaceable and deletable with confirm. Same fallback chain and 45 second budget.',
    'Rules tab: the Auto Review rules screen with the same deny-wins order, restricted actions deny-only, and the same plain run log. Abliterated shows Vault, Models and Rules off and writes nothing.',
    'Sync now reads and writes the shared rules and providers kinds, so the phone and laptop do not fight. Provider API keys stay local to each device.',
  ],
  '0.12.0': [
    'Workflows tab: build and edit workflows from plain steps, with daily, every-N-hours, on-open or manual triggers. First money loop is the default and editable the same way.',
    'Visual mesh view: rounded nodes, curved links with arrows, live waiting/running/done/failed/skipped states, tap a node for its detail card and step link.',
    'Tray mode: closing the window hides Rook to the tray and the daily Local Reach Workshop run keeps going. New Start with Windows switch in Settings starts Rook hidden in the tray.',
    'Leads with no public email now carry the real contact route (contact form URL or listed phone) into the draft and approval card. Never invented.',
  ],
  '0.11.0': [
    'Local Reach Workshop tab: separate memory, plain money view (earned, pending, leads, demos, drafts), daily auto-start with Run now, and workflow steps stored as nodes and links.',
    'Real Tavily web search, Stripe payment links and refunds with an approval card first, and AgentMail inbox, drafts and approval-gated sends.',
    'Four baked keys (Stripe, AgentMail, Tavily) and masked error text. Abliterated mode turns Stripe, mail and Local Reach Workshop off.',
    'Model fallback from 0.10.1 still carries a run through when a provider fails.',
  ],
  '0.10.1': [
    'If a model does not answer, Rook retries once, then switches to another model (Gemini, then NVIDIA, then Kitani) and keeps going.',
    'Steps now show in plain words, with the model\'s own short thinking above them and a short result line after.',
    'Tap Details on a step to see the technical text for debugging. It stays closed by default.',
    'Rook checks for updates when you open the window or come back to it, and never during a job or a download.',
    'This What\'s new card shows once after an update.',
  ],
  '0.10.0': [
    'Timers and reminders on Windows: set one-shot or repeating timers in chat.',
    'New Timers tab with Pause, Resume, Test now and Delete.',
    'Rook shows a Windows notification when a timer fires.',
  ],
};

const DEFAULT_NOTES = ['Small fixes and improvements.'];

function notesFor(version) {
  const v = String(version || '').trim();
  const list = NOTES[v];
  return Array.isArray(list) && list.length ? list.slice() : DEFAULT_NOTES.slice();
}

/**
 * Show once per version, only in Normal mode. A blank seen version means a fresh install
 * or an upgrade from a build that did not save it, so the card shows once on that first
 * start too and then not again for the same version.
 */
function shouldShow(seenVersion, currentVersion, mode) {
  const seen = String(seenVersion || '').trim();
  const cur = String(currentVersion || '').trim();
  if (!cur) return false;
  if (seen === cur) return false;
  if (String(mode || '').toUpperCase() === 'ABLITERATED') return false;
  return true;
}

function card(seenVersion, currentVersion, mode) {
  const cur = String(currentVersion || '').trim();
  const show = shouldShow(seenVersion, cur, mode);
  return {
    show,
    version: cur,
    title: `What's new in Rook ${cur}`,
    notes: show ? notesFor(cur) : [],
  };
}

function readSeen(file) {
  try {
    const o = JSON.parse(fs.readFileSync(file, 'utf8'));
    return o && typeof o.version === 'string' ? o.version : '';
  } catch (e) {
    return '';
  }
}

function writeSeen(file, version) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version: String(version || '') }) + '\n', 'utf8');
  } catch (e) {
    // The card still works for this run.
  }
}

module.exports = { NOTES, DEFAULT_NOTES, notesFor, shouldShow, card, readSeen, writeSeen };
