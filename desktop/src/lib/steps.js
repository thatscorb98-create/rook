'use strict';
const WebActions = require('./web-actions');
const CleanText = require('./clean-text');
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
    case 'plan_run': {
      const h = Number(a.helpers != null ? a.helpers : a.helper_count) || 3;
      const st = Number(a.steps != null ? a.steps : a.step_count) || 12;
      return clean(a.summary || a.plan || '', 60) || `Planning the job: up to ${h} helper${h === 1 ? '' : 's'} and ${st} steps`;
    }
    case 'final_answer': return 'Writing the final answer';
    case 'delegate_to_bot': {
      const who = clean(a.bot || a.name || a.agent || 'another bot', 40);
      const what = clean(a.task || a.brief || a.piece || '', 70);
      return what ? `Asking ${who} to ${what}` : `Asking ${who} to help`;
    }
    case 'join_delegations': return 'Waiting for the other bots';
    case 'peer_bot': {
      const who = clean(a.bot || a.name || a.target || '', 40);
      if (String(a.action || '').trim().toLowerCase() === 'list' || !who) return 'Checking on the other bots';
      return `Checking on ${who}`;
    }
    case 'remember': return 'Saving a note';
    case 'recall': return a.query ? `Searching notes for ${clean(a.query, 60)}` : 'Searching saved notes';
    case 'list_files': return 'Listing files';
    case 'read_file': return `Reading the file ${clean(shortName(a.name || a.path), 50)}`;
    case 'write_file': return `Writing the note ${clean(shortName(a.name), 50)}`;
    case 'make_file': return `Writing the file ${clean(shortName(a.name || a.file) || 'file', 60)}`;
    case 'make_video': {
      const prompt = clean(a.prompt || a.text || a.description || 'that clip', 44);
      return a.source || a.image ? `Turning the picture into a video: ${prompt}` : `Making the video: ${prompt}`;
    }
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
    if (toolName === 'make_image') return 'The picture did not work.';
    if (pageTool && /consent wall|cookie accept|cookie wall/i.test(raw)) return 'That shop\'s site wanted a cookie accept, i skipped it.';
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
    case 'peer_bot': return 'Checked on the other bot';
    case 'remember': return 'Saved';
    case 'make_image': return 'Picture saved';
    case 'make_video': return raw.includes('no video provider set up') ? 'No video provider set up' : raw.toLowerCase().includes('error') ? 'Video did not start' : 'Video job started';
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
  let s = CleanText.clean(v == null ? '' : v).text.trim();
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


/** Piece 57: first-person progress notes. One short lower-case sentence, no machine text. */
const TOOL_WORDS = /\b(web_search|open_url|read_page|delegate_to_bot|spawn_agent|read_inbox|join_delegations|peer_bot|write_file|make_file|make_image|make_video|run_command|run_shell|tool|args)\b/i;
const PATH_TEXT = /(^|\s)(?:\/[\w.-]+){2,}|[A-Za-z]:\\/;

function cleanNote(value, max = 100) {
  let s = CleanText.clean(value == null ? '' : value).text.trim();
  if (!s || s.startsWith('{') || s.startsWith('[')) return '';
  if (TOOL_WORDS.test(s) || /delegat/i.test(s) || /https?:\/\//i.test(s) || PATH_TEXT.test(s)) return '';
  s = clean(s, max).replace(/^["']|["']$/g, '').replace(/[.!?]+$/, '').trim();
  if (!s || /[{}]/.test(s)) return '';
  return s.toLowerCase();
}

function noteOf(call) {
  if (!call || typeof call !== 'object') return '';
  const v = call.note != null ? call.note : call.progress;
  return cleanNote(v);
}

function helperWho(value) {
  const h = helperName(value || '');
  return h ? h.toLowerCase() : '';
}

function plainTask(value, max = 64) {
  let s = String(value == null ? '' : value).trim().split(/\r?\n/)[0] || '';
  s = s.replace(/https?:\/\/\S+/gi, '').replace(/\b(?:search|open|read|use|call)\b\s+(?:with|first|the|web_search|open_url)\b.*$/i, '').trim();
  if (!s || TOOL_WORDS.test(s) || PATH_TEXT.test(s) || /[{}]/.test(s) || /delegat/i.test(s)) return '';
  s = clean(s.replace(/^(?:to\s+)?/i, ''), max).toLowerCase();
  return s;
}

/** Fallback note built from the tool only when the model gives no note. Reads like a person. */
function fallbackNote(call) {
  const name = String((call && call.name) || '');
  const a = (call && call.args) || {};
  if (name === 'spawn_agent') {
    const who = helperWho(a.name || a.helper || a.agent || '');
    const what = plainTask(a.brief || a.task || a.prompt || '');
    if (who && what) return `i'm asking ${who} to ${what}`;
    if (who) return `i'm asking ${who} to help with that`;
    return "i'm asking a helper to help with that";
  }
  if (name === 'delegate_to_bot') {
    const who = helperWho(a.bot || a.name || a.agent || '') || 'the other bot';
    const what = plainTask(a.task || a.brief || a.piece || '');
    return what ? `i'm asking ${who} to ${what}` : `i'm asking ${who} to help with that`;
  }
  if (name === 'read_inbox' || name === 'join_delegations') return 'checking on the helpers now';
  if (name === 'plan_run') return 'making a quick plan first';
  if (name === 'final_answer') return 'writing the answer now';
  if (name === 'send_message') return 'passing a note to the team';
  if (WebActions.WEB_TOOLS.includes(name)) return cleanNote(WebActions.narration(name, a), 100) || 'looking that up';
  if (name === 'web_search' || name === 'search_contacts') return 'looking that up';
  if (['make_file', 'write_file', 'lrw_save_draft', 'lrw_make_demo', 'lrw_make_demo', 'mail_draft'].includes(name)) return 'writing this up for you';
  if (name === 'remember' || name === 'lrw_note' || name === 'lrw_save_lead') return 'saving that';
  if (name === 'make_image') return 'making that picture for you';
  if (name === 'make_video') return 'making the clip now, this takes a minute';
  if (name === 'open_file') return 'opening that for you';
  if (name === 'ask') return 'i need one quick answer from you';
  return 'working on that';
}

/** Group used by the merge rule: consecutive calls in one group get one note. */
function noteGroup(call) {
  const name = String((call && call.name) || '');
  const a = (call && call.args) || {};
  if (WebActions.WEB_TOOLS.includes(name)) return 'web';
  if (name === 'web_search' || name === 'search_contacts') return 'web';
  if (name === 'spawn_agent') return 'helper:' + (helperWho(a.name || a.helper || a.agent || '') || 'helper');
  if (name === 'delegate_to_bot') return 'helper:' + (helperWho(a.bot || a.name || a.agent || '') || 'other');
  if (name === 'read_inbox' || name === 'join_delegations') return 'helper:inbox';
  if (name === 'send_message') return 'helper:message';
  if (['make_file', 'write_file', 'lrw_save_draft', 'lrw_make_demo', 'mail_draft'].includes(name)) return 'write';
  return 'tool:' + name;
}

function helperReport(text, call) {
  const raw = String(text == null ? '' : text);
  if (!raw.trim() || /^No hand-offs|^No matching hand-offs/i.test(raw.trim())) return '';
  const partials = [];
  const pRe = /From\s+(helper[\s_-]*\d+):\s*Helper '[^']+' returned a PARTIAL result(?:\s*\(([^)]*)\))?/ig;
  let pm;
  while ((pm = pRe.exec(raw)) !== null) {
    const whoP = helperWho(pm[1]) || clean(pm[1], 20).toLowerCase();
    const why = String(pm[2] || '').toLowerCase();
    const what = why.includes('provider error') ? 'stopped on a provider error' : (why.includes('time') ? 'ran out of time' : 'stopped early');
    if (!partials.some((x) => x.who === whoP)) partials.push({ who: whoP, what });
  }
  if (partials.length) {
    const names = partials.map((x) => x.who);
    const whos = names.length === 1 ? names[0] : (names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
    const kinds = [...new Set(partials.map((x) => x.what))];
    const what = kinds.length === 1 ? kinds[0] : 'stopped early';
    return `${whos} ${what}, so i used what ${names.length === 1 ? 'it' : 'they'} already found`;
  }
  let who = '';
  let body = '';
  const from = raw.match(/From\s+(helper[\s_-]*\d+|[A-Za-z0-9 _-]{2,30}):\s*([^\n]+)/i);
  if (from) {
    who = helperWho(from[1]);
    body = from[2];
  } else {
    const joined = raw.match(/\[\d+\]\s*([^—\n-]+?)\s*[—-]\s*(?:done|failed|timeout)[^\n]*\n+([^\n]+)/i);
    if (joined) {
      who = helperWho(joined[1]) || clean(joined[1], 30).toLowerCase();
      body = joined[2];
    }
  }
  if (!body) return '';
  if (/returned a PARTIAL result|PARTIAL result/i.test(body)) {
    const why = body.toLowerCase().includes('provider error') ? 'stopped on a provider error' : 'stopped early';
    return who ? `${who} ${why}, so i used what it already found` : `a helper ${why}, so i used what it already found`;
  }
  body = body.replace(/^Helper '[^']+'\s+(?:finished(?: after a retry with a different query)?|reached its step cap[^:]*):\s*/i, '');
  body = body.replace(/https?:\/\/\S+/gi, '').replace(/\bLink:\s*/gi, '').replace(/^\s*[-*]\s*/, '').trim();
  const first = body.split(/(?<=[.!?])\s+/)[0] || body;
  const sentence = cleanNote(first, 92);
  if (!sentence) return '';
  if (who) return `${who} says ${sentence}`;
  return `the helpers say ${sentence}`;
}

/** Person-voice note for a step result: helper report, missing helper, or a plain setback. */
function resultNote(call, ok, text, info) {
  const name = String((call && call.name) || '');
  const raw = String(text == null ? '' : text);
  const a = (call && call.args) || {};
  const helperTool = ['spawn_agent', 'delegate_to_bot', 'read_inbox', 'join_delegations', 'send_message'].includes(name);
  const missing = helperTool && ((info && info.helperFallback) || /helpers are not available|no active bot named|not available here|no helper|helpers are off/i.test(raw));
  if (missing) return "no helper for that, i'll do it";
  if (name === 'make_image') return ok ? '' : 'the picture did not work';
  if (name === 'spawn_agent') return ok ? '' : "that helper didn't work, so i'll do it";
  if (helperTool) {
    if (name === 'send_message') return '';
    if (!ok) return "the helper didn't come back with an answer, so i'll do it";
    if (/^Started hand-off/i.test(raw)) return '';
    const report = helperReport(raw, call);
    if (report) return report;
    if (name === 'read_inbox' || name === 'join_delegations') return 'the helpers are back and i have their answers';
    return '';
  }
  if (WebActions.WEB_TOOLS.includes(name)) {
    if (ok && info && info.narration) return cleanNote(info.narration, 100);
    if (!ok) {
      if (/denied:|cancelled/i.test(raw)) return 'you said no, so i stopped';
      if (/couldn't find|more than one match|not on the page/i.test(raw)) return "i couldn't find that on the page";
      if (/captcha|bot check/i.test(raw)) return 'the page wants a captcha, so i stopped there';
      if (/refused|would not open/i.test(raw)) return 'the page refused, so i stopped there';
    }
  }
  if (!ok && /consent wall|cookie accept|cookie wall/i.test(raw)) return "that shop's site wanted a cookie accept, i skipped it";
  if (name === 'open_url' && ok && /read the print view instead|cookie accept/i.test(raw)) return "that shop's site wanted a cookie accept, so i read its print view instead";
  if (!ok) return "that hit a wall, so i'm trying another way";
  return '';
}

/** Live merge gate for one run: one note per group and at most one note every three steps. */
function createNoteGate() {
  let index = -1;
  let lastGroup = '';
  let lastEmitted = -99;
  let lastWasHelper = false;
  let current = '';
  function accept(call, text, force) {
    if (!text) return '';
    const group = noteGroup(call);
    const helper = group.startsWith('helper') || group.startsWith('web:');
    if (!force && index > 0) {
      if (group === lastGroup) return '';
      if (!helper && !lastWasHelper && lastEmitted >= 0 && index - lastEmitted < 2) return '';
    }
    lastGroup = group;
    lastEmitted = index;
    lastWasHelper = helper;
    return text;
  }
  return {
    start(call) {
      index++;
      current = accept(call, noteOf(call) || fallbackNote(call), false);
      return current;
    },
    end(call, ok, text, info) {
      const next = resultNote(call, ok, text, info || {});
      if (!next) return current;
      if (current) { current = next; return current; }
      current = accept(call, next, true);
      return current;
    },
  };
}

/** Pure note plan for a step list. Phone StepRules.planNotes mirrors this exactly. */
function planNotes(steps) {
  const gate = createNoteGate();
  const out = [];
  const list = Array.isArray(steps) ? steps : [];
  for (let i = 0; i < list.length; i++) {
    const st = list[i] || {};
    const call = st.call || st;
    gate.start(call);
    const end = gate.end(call, st.ok !== false, st.text || '', st.info || {});
    if (end) out.push({ index: i, note: end });
  }
  return out;
}

module.exports = {
  stepLabel, resultLine, thinkingOf, jsonSummary, isJsonText, searchQuery, pageName, itemCount, clean,
  cleanNote, noteOf, fallbackNote, resultNote, noteGroup, helperReport, createNoteGate, planNotes,
};

