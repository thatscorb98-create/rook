'use strict';
// Piece 46: per-bot Apps, Vault entries and tool permissions.
// The same keys, words and block lines as phone BotPermissions.kt.
// Empty deny lists mean everything is allowed, so older bots keep every power they had.

const TITLE = 'Permissions';
const DEFAULT_LINE = 'Everything is allowed for this bot. Turn off anything it should not use.';
const OFF_LINE = 'Only the ticked apps, Vault entries and tools are allowed for this bot.';
const HELP = 'Chats, group chats, helpers, schedules, triggers and workflows all follow these switches.';
const APPS_TITLE = 'Apps';
const VAULT_TITLE = 'Vault';
const TOOLS_TITLE = 'Tools';
const APPS_HELP = 'Connected apps and MCP tools this bot may use. Off means every tool for that app is blocked.';
const VAULT_HELP = 'Saved logins this bot may read. Passwords stay hidden; the bot sees the site, username, URL and note.';
const TOOLS_HELP = 'Each tool this bot may call. Off means the call is blocked and listed in the run log.';
const VAULT_NONE = 'No saved Vault entries yet.';
const ABLITERATED_APPS = 'Apps: off';
const ABLITERATED_VAULT = 'Vault: off';
const ABLITERATED_TOOLS = 'Tools: off';
const LOG_RULE = 'Permissions';
const LOG_OUTCOME = 'blocked';
const VAULT_TOOL = 'vault_get';
const VAULT_USE_TOOL = 'vault_use';

const APPS = [
  { key: 'gmail', label: 'Gmail', help: 'Search, read, draft and send Gmail.' },
  { key: 'calendar', label: 'Calendar', help: 'Phone and Google calendar events.' },
  { key: 'drive', label: 'Drive', help: 'Google Drive files and folders.' },
  { key: 'contacts', label: 'Contacts', help: 'Search phone contacts.' },
  { key: 'github', label: 'GitHub', help: 'Repositories, issues and pull requests.' },
  { key: 'mcp', label: 'MCP tools', help: 'Remote MCP tools and calls.' },
  { key: 'workshop', label: 'Local Reach Workshop', help: 'Web search, Stripe payments and AgentMail.' },
];

// Every tool the agent can call. Same names and order as phone BotPermissions.TOOL_NAMES,
// so a bot synced from the laptop has the same switches on both devices.
const TOOL_NAMES = [
  'open_url', 'read_page', 'describe_screen', 'click', 'type_into', 'select_option', 'toggle_checkbox', 'scroll', 'wait_for', 'go_back', 'screenshot', 'upload_file',
  'spawn_agent', 'send_message', 'read_inbox', 'delegate_to_bot', 'join_delegations', 'peer_bot', 'remember', 'recall',
  'make_file', 'make_image', 'make_video', 'write_file', 'list_files', 'share_file', 'attach_files', 'notify', 'ask',
  'set_clock_alarm', 'set_timer', 'list_timers', 'cancel_timer', 'schedule_job', 'read_screen', 'tap_text', 'tap_xy',
  'swipe', 'back', 'home', 'recents', 'open_app', 'read_sheet', 'summarize_sheet', 'read_image', 'extract_text',
  'gmail_search', 'gmail_read', 'gmail_send', 'gmail_draft', 'calendar_list', 'calendar_create', 'calendar_update',
  'calendar_delete', 'gcal_list', 'gcal_create', 'gcal_update', 'gcal_delete', 'drive_list', 'drive_search',
  'drive_read', 'drive_download', 'drive_upload', 'drive_create_folder', 'drive_share_link', 'search_contacts',
  'send_sms', 'open_sms_draft', 'share_message', 'create_task', 'list_tasks', 'pause_task', 'resume_task',
  'run_task_now', 'delete_task', 'task_history', 'use_skill', 'save_skill', 'list_skills', 'github_list_repos',
  'github_read_file', 'github_list_issues', 'github_read_issue', 'github_read_pull', 'github_create_issue',
  'github_comment', 'github_close_issue', 'mcp_list_tools', 'mcp_call', 'request_payment', 'cloud_run',
  'web_search', 'stripe_payment_link', 'stripe_list_payments', 'stripe_get_payment', 'stripe_refund',
  'mail_inbox', 'mail_read', 'mail_draft', 'mail_send', 'lrw_workspace_read', 'lrw_save_lead', 'lrw_make_demo',
  'lrw_open_demo', 'lrw_save_draft', 'lrw_note', VAULT_TOOL, VAULT_USE_TOOL, 'booking_fill', 'payment_use',
];

function appLabel(key) {
  const a = APPS.find((x) => x.key === key);
  return a ? a.label : String(key || '');
}

function appForTool(tool) {
  const t = String(tool || '').trim();
  if (t === VAULT_TOOL || t === VAULT_USE_TOOL) return null;
  if (t.startsWith('gmail_')) return 'gmail';
  if (t.startsWith('calendar_') || t.startsWith('gcal_')) return 'calendar';
  if (t.startsWith('drive_')) return 'drive';
  if (t === 'search_contacts') return 'contacts';
  if (t.startsWith('github_') || t === 'cloud_run') return 'github';
  if (t === 'mcp_list_tools' || t === 'mcp_call') return 'mcp';
  if (t === 'web_search' || t.startsWith('stripe_') || t.startsWith('mail_') || t.startsWith('lrw_')) return 'workshop';
  return null;
}

function parseDeny(raw) {
  return new Set(String(raw || '').split(',').map((x) => x.trim()).filter(Boolean));
}

function encodeDeny(values) {
  const list = typeof values === 'string' ? [...parseDeny(values)] : (values && typeof values[Symbol.iterator] === 'function' ? [...values] : []);
  return [...new Set(list.map((x) => String(x || '').trim()).filter(Boolean))].sort().join(',');
}

const appAllowed = (bot, key) => !parseDeny(bot && bot.denyApps).has(String(key || ''));
const toolAllowed = (bot, tool) => !parseDeny(bot && bot.denyTools).has(String(tool || '').trim());
const vaultAllowed = (bot, id) => !parseDeny(bot && bot.denyVault).has(String(id));

function hasAnyOff(bot) {
  return parseDeny(bot && bot.denyApps).size > 0 || parseDeny(bot && bot.denyVault).size > 0 || parseDeny(bot && bot.denyTools).size > 0;
}

function summaryLine(bot) { return hasAnyOff(bot) ? OFF_LINE : DEFAULT_LINE; }
function blockedToolLine(bot, tool) { return `Blocked for ${bot.name}: tool ${tool} is off for this bot.`; }
function blockedAppLine(bot, appKey, tool) { return `Blocked for ${bot.name}: app ${appLabel(appKey)} is off for this bot (${tool}).`; }
function blockedVaultLine(bot, site) { return `Blocked for ${bot.name}: Vault item "${String(site || '').trim()}" is off for this bot.`; }

function blockedLine(bot, tool) {
  if (!bot) return null;
  const name = String(tool || '').trim();
  if (!toolAllowed(bot, name)) return blockedToolLine(bot, name);
  const app = appForTool(name);
  if (app && !appAllowed(bot, app)) return blockedAppLine(bot, app, name);
  return null;
}

/** Same words as the phone formatter. Password never leaves the Vault. */
function vaultText(entries) {
  return (entries || []).map((e) => {
    const site = String(e.site || '');
    const username = String(e.username || '').trim() || '(none)';
    const url = String(e.url || '').trim() || '(none)';
    const note = String(e.note || '').trim() || '(none)';
    return `Saved login: ${site}\nUsername: ${username}\nURL: ${url}\nNote: ${note}`;
  }).join('\n\n') + '\n\nPassword stays hidden. Open Vault to copy it.';
}

function sanitizeTriple(bot) {
  return {
    denyApps: encodeDeny(parseDeny(bot && bot.denyApps)),
    denyVault: encodeDeny(parseDeny(bot && bot.denyVault)),
    denyTools: encodeDeny(parseDeny(bot && bot.denyTools)),
  };
}

module.exports = {
  TITLE, DEFAULT_LINE, OFF_LINE, HELP, APPS_TITLE, VAULT_TITLE, TOOLS_TITLE,
  APPS_HELP, VAULT_HELP, TOOLS_HELP, VAULT_NONE, ABLITERATED_APPS, ABLITERATED_VAULT, ABLITERATED_TOOLS,
  LOG_RULE, LOG_OUTCOME, VAULT_TOOL, VAULT_USE_TOOL, APPS, TOOL_NAMES, appLabel, appForTool, parseDeny, encodeDeny,
  appAllowed, toolAllowed, vaultAllowed, hasAnyOff, summaryLine, blockedToolLine, blockedAppLine,
  blockedVaultLine, blockedLine, vaultText, sanitizeTriple,
};
