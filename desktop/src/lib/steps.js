'use strict';
// Plain human step rows for the chat (piece 26). Tool names and raw JSON stay out of the
// default view; they are kept only in the raw detail behind the Details toggle.

function clean(text, max = 80) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, max);
}

function parseUrl(raw) {
  try { return new URL(String(raw || '').trim()); } catch (e) { return null; }
}

function searchQuery(url) {
  if (!url) return '';
  const host = url.hostname.toLowerCase();
  const isSearch = /(^|\.)google\./.test(host) || host.includes('bing.com') || host.includes('duckduckgo.com') || (host.includes('youtube.com') && url.pathname.startsWith('/results'));
  if (!isSearch) return '';
  const q = url.searchParams.get('q') || url.searchParams.get('query') || url.searchParams.get('search_query') || '';
  return clean(q);
}

function hostName(url) {
  return url.hostname.replace(/^www\./i, '');
}

function pageName(url) {
  const host = hostName(url);
  const parts = url.pathname.split('/').filter(Boolean).slice(0, 3);
  const words = [];
  for (const p of parts) {
    let seg = p.replace(/\.(html?|php|aspx?|jsp)$/i, '');
    try { seg = decodeURIComponent(seg); } catch (e) { /* keep raw */ }
    seg = seg.replace(/[-_+]+/g, ' ').replace(/\b\d{4,}\b/g, '').trim();
    if (!seg) continue;
    if (seg.length > 36) seg = seg.slice(0, 35).trim();
    words.push(seg);
  }
  const tail = words.join(' ').trim();
  return tail ? `${host} ${tail}` : host;
}

function shortName(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const base = s.split(/[\\/]/).pop() || s;
  return clean(base, 60);
}

function helperName(value) {
  let s = clean(value, 40);
  if (!s) return '';
  const m = s.match(/^helper[\s_-]*(\d+)$/i);
  if (m) return `Helper ${m[1]}`;
  if (/^helper\b/i.test(s)) s = s.replace(/^helper/i, 'Helper');
  return s;
}

function commandText(a) {
  const said = clean(a.description || a.purpose || a.what || a.title || a.label || '', 70);
  if (said) return said;
  const raw = clean(a.command || a.cmd || a.script || a.line || '', 70);
  return raw;
}

function stepLabel(call) {
  const name = String((call && call.name) || '');
  const a = (call && call.args) || {};
  switch (name) {
    case 'open_url': {
      const raw = a.url || a.link || '';
      const u = parseUrl(raw);
      if (!u) return 'Opening the page';
      const q = searchQuery(u);
      if (q) return `Searching the web for ${clean(q, 70)}`;
      return `Opening ${clean(pageName(u), 70)}`;
    }
    case 'read_page': return 'Reading the page';
    case 'click': return `Tapping ${clean(a.target || a.text || 'the link', 60)}`;
    case 'type_into': return `Typing into ${clean(a.field || a.name || 'the field', 50)}`;
    case 'scroll': return 'Scrolling the page';
    case 'wait_for': return 'Waiting for the page';
    case 'go_back': return 'Going back a page';
    case 'describe_screen': return 'Checking the screen';
    case 'upload_file': return `Uploading the file ${clean(shortName(a.path || a.name), 50)}`;
    case 'spawn_agent': {
      const who = helperName(a.name || a.helper || a.agent || '');
      const what = clean(a.brief || a.task || a.prompt || '', 70);
      if (who && what) return `Asking ${who} to ${what}`;
      if (who) return `Asking ${who} to help`;
      if (what) return `Asking a helper to ${what}`;
      return 'Asking a helper to help';
    }
    case 'send_message': return `Sending a message to ${helperName(a.to || a.name) || 'the team'}`;
    case 'read_inbox': return 'Waiting for the team';
    case 'delegate_to_bot': {
      const who = clean(a.bot || a.name || a.agent || 'another bot', 40);
      const what = clean(a.task || a.brief || a.piece || '', 70);
      return what ? `Asking ${who} to ${what}` : `Asking ${who} to help`;
    }
    case 'join_delegations': return 'Waiting for the other bots';
    case 'remember': return 'Saving a note';
    case 'recall': return a.query ? `Searching notes for ${clean(a.query, 60)}` : 'Searching saved notes';
    case 'list_files': return 'Listing files';
    case 'read_file': return `Reading the file ${clean(shortName(a.name || a.path), 50)}`;
    case 'write_file': return `Writing the note ${clean(shortName(a.name), 50)}`;
    case 'make_file': return `Writing the file ${clean(shortName(a.name || a.file) || 'file', 60)}`;
    case 'make_image': {
      const prompt = clean(a.prompt || a.text || a.description || '', 70);
      const source = String(a.source || a.image || '').trim();
      return source ? `Editing the picture ${prompt}` : `Making the picture ${prompt}`;
    }
    case 'open_file': return `Opening the file ${clean(shortName(a.name || a.path), 50)}`;
    case 'share_file': return `Sharing the file ${clean(shortName(a.name), 50)}`;
    case 'run_command':
    case 'run_shell':
    case 'shell':
    case 'terminal':
    case 'command': {
      const what = commandText(a);
      return what ? `Running ${what}` : 'Running a command';
    }
    case 'set_timer': return `Setting a timer for ${clean(a.what || 'a reminder', 50)}`;
    case 'list_timers': return 'Checking timers';
    case 'cancel_timer': return `Cancelling timer ${clean(a.id, 10)}`;
    case 'schedule_job': return `Scheduling a job for ${clean(a.what || 'a task', 50)}`;
    case 'notify': return 'Sending a notification';
    case 'ask': return 'Asking Corbin';
    case 'use_skill': return `Using the skill ${clean(a.name || a.skill, 40)}`;
    case 'save_skill': return `Saving the skill ${clean(a.name, 40)}`;
    case 'list_skills': return 'Listing skills';
    case 'github_list_repos': return 'Checking GitHub repositories';
    case 'github_read_file': return `Reading the GitHub file ${clean(shortName(a.path), 50)}`;
    case 'github_list_issues': return 'Checking GitHub issues';
    case 'github_read_issue': return `Reading GitHub issue ${clean(a.number, 10)}`;
    case 'github_read_pull': return `Reading GitHub pull request ${clean(a.number, 10)}`;
    case 'github_create_issue': return 'Opening a GitHub issue';
    case 'github_comment': return 'Writing a GitHub comment';
    case 'github_close_issue': return `Closing GitHub issue ${clean(a.number, 10)}`;
    case 'web_search': return `Searching the web for ${clean(a.query || a.q || '', 70)}`.trim();
    case 'cloud_run': return 'Running the cloud computer';
    case 'stripe_payment_link': return `Making a payment link for $${clean(a.amount || '', 12)} for ${clean(a.description || a.for || '', 50)}`;
    case 'stripe_list_payments': return 'Checking recent payments';
    case 'stripe_get_payment': return `Reading payment ${clean(a.id || a.payment_intent || '', 30)}`;
    case 'stripe_refund': return `Refunding $${clean(a.amount || '', 12)} on ${clean(a.payment_intent || a.charge || a.id || '', 30)}`;
    case 'mail_inbox': return "Reading Rook's own inbox";
    case 'mail_read': return `Reading the email ${clean(a.id || a.message_id || '', 30)}`;
    case 'mail_draft': return `Drafting an email about ${clean(a.subject || '', 55)}`;
    case 'mail_send': return `Sending email to ${clean(a.to || a.recipient || '', 55)}`;
    case 'lrw_workspace_read': return 'Reading Local Reach Workshop memory';
    case 'lrw_save_lead': return `Saving lead ${clean(a.name || a.business || '', 55)}`;
    case 'lrw_make_demo': return `Building a demo page for ${clean(a.lead || a.business || a.name || '', 55)}`;
    case 'lrw_open_demo': return `Opening the demo page ${clean(a.file || a.name || a.lead || '', 55)}`;
    case 'lrw_save_draft': return `Writing an outreach draft for ${clean(a.subject || a.lead || '', 55)}`;
    case 'lrw_note': return 'Saving what worked and what failed';
    case 'read_sheet': return 'Reading the spreadsheet';
    case 'summarize_sheet': return 'Summarising the spreadsheet';
    case 'read_image': return 'Looking at the picture';
    case 'extract_text': return 'Reading text from the picture';
    case 'request_payment': return 'Asking for payment approval';
    case 'create_task': return 'Saving a background task';
    case 'list_tasks': return 'Checking background tasks';
    case 'run_task_now': return 'Running a background task';
    case 'pause_task': return 'Pausing a background task';
    case 'resume_task': return 'Resuming a background task';
    case 'delete_task': return 'Deleting a background task';
    case 'search_contacts': return 'Searching contacts';
    case 'tap_text': return `Tapping ${clean(a.text || 'the text', 50)}`;
    case 'tap_xy': return 'Tapping the phone screen';
    case 'swipe': return 'Swiping the phone screen';
    case 'back': return 'Going back on the phone';
    case 'home': return 'Going to the phone home screen';
    case 'recents': return 'Opening recent apps';
    case 'open_app': return `Opening the app ${clean(a.name, 36)}`;
    case 'read_screen': return 'Reading the phone screen';
    default: return name ? `Working on ${clean(name, 40)}` : 'Working on the next step';
  }
}

function firstLine(text, max = 80) {
  const line = String(text == null ? '' : text).split(/\r?\n/).map((s) => s.trim()).find((s) => s.length > 0) || '';
  return clean(line.replace(/^Error:\s*/i, ''), max);
}

function itemCount(text) {
  const s = String(text == null ? '' : text);
  const found = s.match(/found\s+(\d+)/i) || s.match(/(\d+)\s+(?:results?|items?|matches?|files?|links?)/i);
  if (found) return Number(found[1]);
  const lines = s.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(?:[-*•]|\d+[.)])\s+/.test(l) || /^https?:\/\//i.test(l));
  return lines.length >= 3 ? lines.length : 0;
}

/** One short plain result line shown below the step. Readable even when the step failed. */
function resultLine(toolName, ok, text) {
  const raw = String(text == null ? '' : text);
  const pageTool = toolName === 'open_url' || toolName === 'read_page';
  if (!ok) {
    const line = firstLine(raw, 70);
    if (pageTool) return line ? `That page failed: ${line}` : 'That page failed to load.';
    return line ? `That did not work: ${line}` : 'That did not work.';
  }
  switch (toolName) {
    case 'open_url':
    case 'read_page': {
      const title = raw.match(/^Title:\s*(.+)$/im);
      if (title && clean(title[1])) return `Page loaded: ${clean(title[1], 55)}`;
      return 'Page loaded';
    }
    case 'list_files':
    case 'recall':
    case 'list_timers':
    case 'list_skills':
    case 'read_inbox':
    case 'join_delegations': {
      if (toolName === 'read_inbox' || toolName === 'join_delegations') return 'Team results are in';
      const n = itemCount(raw);
      if (n) return `Found ${n} item${n === 1 ? '' : 's'}`;
      if (/^no\s|^none\b/i.test(raw.trim())) return 'None found';
      return 'Done';
    }
    case 'spawn_agent': return 'Helper started';
    case 'send_message': return 'Message sent';
    case 'remember': return 'Saved';
    case 'make_image': return 'Picture saved';
    case 'make_file':
    case 'write_file': return 'Saved';
    case 'use_skill': return 'Skill loaded';
    case 'ask': return 'Answered';
    case 'web_search': {
      const n = itemCount(raw);
      return n ? `Found ${n} web results` : 'No results found';
    }
    case 'stripe_payment_link': return raw.includes('Denied:') ? 'Not created: denied' : 'Payment link ready';
    case 'stripe_refund': return raw.includes('Denied:') ? 'Not refunded: denied' : 'Refund done';
    case 'stripe_list_payments': {
      const n = itemCount(raw);
      return n ? `Found ${n} payment${n === 1 ? '' : 's'}` : 'No payments found';
    }
    case 'stripe_get_payment': return 'Payment loaded';
    case 'mail_inbox': {
      const n = itemCount(raw);
      return n ? `Found ${n} message${n === 1 ? '' : 's'}` : 'Inbox empty';
    }
    case 'mail_read': return 'Email loaded';
    case 'mail_draft': return 'Draft saved (not sent)';
    case 'mail_send': return raw.includes('Denied:') ? 'Not sent: denied' : 'Email sent';
    case 'lrw_save_lead': return raw.match(/Leads now: (\d+)/) ? `Lead saved (${raw.match(/Leads now: (\d+)/)[1]} total)` : 'Lead saved';
    case 'lrw_make_demo': return 'Demo page saved';
    case 'lrw_open_demo': return 'Demo page opened';
    case 'lrw_save_draft': return raw.includes('Nothing was sent') ? 'Draft saved (not sent)' : 'Draft saved';
    case 'lrw_note': return 'Note saved';
    case 'lrw_workspace_read': return 'Workshop memory loaded';
    default: {
      const json = jsonSummary(raw);
      if (json) return json;
      const n = itemCount(raw);
      if (n) return `Found ${n} items`;
      return firstLine(raw, 60) || 'Done';
    }
  }
}

function parseJsonText(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s || !(s.startsWith('{') || s.startsWith('['))) return { ok: false };
  try { return { ok: true, value: JSON.parse(s) }; } catch (e) { return { ok: false }; }
}

function isJsonText(text) {
  const p = parseJsonText(text);
  return p.ok && p.value != null && typeof p.value === 'object';
}

/** Short plain line for JSON tool output. Never shows braces or field syntax. */
function jsonSummary(text) {
  const p = parseJsonText(text);
  if (!p.ok || p.value == null || typeof p.value !== 'object') return '';
  if (Array.isArray(p.value)) {
    const n = p.value.length;
    return `Got a JSON list with ${n} item${n === 1 ? '' : 's'}.`;
  }
  const keys = Object.keys(p.value);
  if (keys.includes('results') && Array.isArray(p.value.results)) {
    const n = p.value.results.length;
    return `Found ${n} result${n === 1 ? '' : 's'}.`;
  }
  if (keys.includes('items') && Array.isArray(p.value.items)) {
    const n = p.value.items.length;
    return `Found ${n} item${n === 1 ? '' : 's'}.`;
  }
  const n = keys.length;
  return `Got a JSON object with ${n} field${n === 1 ? '' : 's'}.`;
}

/** Sanitises model thinking text: plain words only, short, and never raw JSON. */
function thinkingOf(call) {
  let v = call && typeof call === 'object' ? (call.thinking != null ? call.thinking : call.reason) : call;
  if (v == null) return '';
  if (typeof v === 'object') {
    v = v.thinking || v.reason || v.text || v.summary || '';
  }
  let s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (s.startsWith('{') || s.startsWith('[')) {
    const p = parseJsonText(s);
    if (!p.ok || !p.value || typeof p.value !== 'object' || Array.isArray(p.value)) return '';
    const inner = p.value.thinking || p.value.reason || p.value.text || p.value.summary || '';
    s = typeof inner === 'string' ? inner : '';
  }
  s = clean(s, 90);
  return s.startsWith('{') || s.startsWith('[') ? '' : s;
}

module.exports = { stepLabel, resultLine, thinkingOf, jsonSummary, isJsonText, searchQuery, pageName, itemCount, clean };
