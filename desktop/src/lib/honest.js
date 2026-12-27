'use strict';
// Piece 41: same narrow action-claim check as the phone HonestActions.kt.
// A final reply may not claim an action happened unless a matching real tool ran and succeeded.

const PLAIN_LINE = 'I did not do that. My model did not run the step. Want me to try again?';
const ANY = '*';

const ALL_TOOLS = [
  'open_url', 'read_file', 'write_file', 'make_file', 'make_image', 'remember', 'recall',
  'list_files', 'set_timer', 'list_timers', 'cancel_timer', 'open_file', 'share_file', 'ask',
  'notify', 'schedule_job', 'spawn_agent', 'send_message', 'read_inbox', 'delegate_to_bot',
  'join_delegations', 'web_search', 'stripe_payment_link', 'stripe_list_payments',
  'stripe_get_payment', 'stripe_refund', 'mail_inbox', 'mail_read', 'mail_draft', 'mail_send',
  'lrw_workspace_read', 'lrw_save_lead', 'lrw_make_demo', 'lrw_open_demo', 'lrw_save_draft',
  'lrw_note', 'github_close_issue', 'github_comment', 'github_create_issue', 'github_list_issues',
  'github_list_repos', 'github_read_file', 'github_read_issue', 'github_read_pull', 'save_skill',
  'list_skills', 'use_skill', 'click', 'type_into', 'upload_file', 'scroll', 'wait_for',
  'go_back', 'describe_screen', 'read_page', 'read_sheet', 'summarize_sheet', 'read_image',
  'extract_text',
];

const PAST_WORDS = [
  'sent', 'created', 'saved', 'added', 'deleted', 'posted', 'published', 'emailed',
  'texted', 'messaged', 'opened', 'wrote', 'shared', 'uploaded', 'downloaded',
  'scheduled', 'cancelled', 'canceled', 'closed', 'commented', 'updated', 'removed', 'refunded',
];

const SENT_TOOLS = ['mail_send', 'send_message', 'share_file'];
const CREATE_TOOLS = ['make_file', 'make_image', 'write_file', 'save_skill', 'lrw_make_demo', 'lrw_open_demo'];
const SAVE_TOOLS = ['remember', 'write_file', 'make_file', 'make_image', 'mail_draft', 'lrw_save_lead', 'lrw_save_draft', 'lrw_note'];
const ADD_TOOLS = ['remember', 'make_file', 'write_file'];
const DELETE_TOOLS = ['cancel_timer'];
const SHARE_TOOLS = ['share_file'];
const SCHEDULE_TOOLS = ['schedule_job', 'set_timer'];

const NEGATIVE = /\b(not|never|no|none|nothing|nobody|failed|unable|cannot|can't|couldn't|didn't|doesn't|don't|wasn't|weren't|hasn't|haven't|hadn't|won't|wouldn't|shouldn't|isn't|aren't|ain't)\b/;
const OFFER = /\b(can|could|would|should|will|shall|may|might|must|want me to|like me to|let me|going to|gonna|happy to|able to|if you|whether|try to|trying to|to set|to send|to create|to save|to add|to delete|to post|to publish|to email|to open|to write|to share|to upload|to download|to schedule|to cancel|to close|to comment|to update|to remove|should i|do you want|need to)\b|'ll\b/;
const SUCCESS_WORD = /\b(ran|called|invoked|used|completed|succeeded|worked|finished)\b/;

const DONE_PATTERN = /^(?:all\s+|ok(?:ay)?,?\s+)?done\b|\b(?:all|everything|that's|it's|i'm|i am|we're|we are|task|job|work)\s+done\b|\bdone\s+(?:for you|now|here)\b/;
const SET_PATTERN = /(?:^|\b)(?:i|we)\s+(?:have\s+|had\s+|just\s+|already\s+|successfully\s+|also\s+|now\s+)?set\b|\b(?:i've|we've)\s+(?:just\s+|already\s+)?set\b|\b(?:is|are|was|were|has been|have been|had been|got|'s)\s+(?:now\s+|already\s+|all\s+)?set\b|^(?:alarm|timer|reminder|task|event|meeting|calendar|everything|all)\s+(?:is\s+|was\s+|has been\s+|now\s+)?set\b|^(?:all|everything)\s+set\b|^set\s+for\b/;

function pastPatterns(word) {
  const forms = word === 'wrote' ? ['wrote', 'written'] : word === 'cancelled' ? ['cancelled', 'canceled'] : [word];
  const passive = word === 'wrote' ? ['written'] : forms;
  const first = forms.join('|');
  const pass = passive.join('|');
  return [
    new RegExp(`(?:\\bi\\s+(?:have\\s+|had\\s+|just\\s+|already\\s+|successfully\\s+|also\\s+|now\\s+)?|\\bi've\\s+|\\bwe've\\s+|\\bwe\\s+(?:have\\s+|had\\s+|just\\s+|already\\s+|successfully\\s+)?)(?:${first})\\b`),
    new RegExp(`\\b(?:is|are|was|were|has been|have been|had been|got|'s)\\s+(?:now\\s+|already\\s+|successfully\\s+)?(?:${pass})\\b`),
    new RegExp(`^(?:alarm|timer|email|mail|message|text|file|note|task|event|reminder|job|post|comment|issue|payment|refund|page|picture|image|document|result|item|everything|all)\\s+(?:is\\s+|was\\s+|were\\s+|are\\s+|has been\\s+|have been\\s+|now\\s+)?(?:${first})\\b`),
    new RegExp(`^(?:${first})\\b`),
  ];
}
const PAST_PATTERNS = {};
for (const w of PAST_WORDS) PAST_PATTERNS[w] = pastPatterns(w);

function normalize(t) {
  return String(t || '').replace(/[\u2018\u2019]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();
}
function sentences(t) {
  return normalize(t).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}
function has(ctx, ...words) { return words.some((w) => ctx.includes(w)); }
function isOfferOrNegated(s) { return s.endsWith('?') || NEGATIVE.test(s) || OFFER.test(s); }

function expectedForSet(ctx) {
  const out = [];
  if (has(ctx, 'alarm', 'alarms', 'clock', 'timer', 'timers', 'countdown', 'reminder', 'reminders', 'remind')) out.push('set_timer');
  if (has(ctx, 'event', 'meeting', 'calendar', 'appointment')) out.push('set_timer');
  if (has(ctx, 'task', 'job')) { out.push('schedule_job'); out.push('set_timer'); }
  if (has(ctx, 'skill')) out.push('save_skill');
  if (out.length) return [...new Set(out)];
  if (has(ctx, 'email', 'mail')) return ['mail_send'];
  if (has(ctx, 'remember', 'memory', 'fact', 'note')) return ['remember', 'lrw_note'];
  if (has(ctx, 'file', 'document', 'report')) return ['make_file', 'write_file'];
  if (has(ctx, 'picture', 'image', 'draw')) return ['make_image'];
  return [ANY];
}
function expectedForDone(ctx) {
  const set = expectedForSet(ctx);
  if (!(set.length === 1 && set[0] === ANY)) return set;
  if (has(ctx, 'email', 'mail')) return SENT_TOOLS;
  if (has(ctx, 'shared', 'share')) return SHARE_TOOLS;
  if (has(ctx, 'opened', 'open', 'page', 'url', 'website', 'browser')) return ['open_url', 'open_file'];
  return [ANY];
}

function expectedTools(word, ctx) {
  if (word === 'done') return expectedForDone(ctx);
  if (word === 'set') return expectedForSet(ctx);
  if (word === 'sent') {
    const out = [];
    if (has(ctx, 'email', 'mail')) out.push('mail_send');
    if (has(ctx, 'message', 'text', 'sms')) out.push('send_message');
    if (!out.length) out.push(...SENT_TOOLS);
    return [...new Set(out)];
  }
  if (word === 'emailed') return ['mail_send'];
  if (word === 'texted' || word === 'messaged') return ['send_message'];
  if (word === 'created') {
    const out = [];
    if (has(ctx, 'image', 'picture', 'draw')) out.push('make_image');
    if (has(ctx, 'file', 'document', 'report')) { out.push('make_file'); out.push('write_file'); }
    if (has(ctx, 'skill')) out.push('save_skill');
    if (has(ctx, 'demo')) { out.push('lrw_make_demo'); out.push('lrw_open_demo'); }
    return out.length ? [...new Set(out)] : CREATE_TOOLS;
  }
  if (word === 'saved') {
    const out = [];
    if (has(ctx, 'file', 'document', 'report')) { out.push('make_file'); out.push('write_file'); }
    if (has(ctx, 'image', 'picture')) out.push('make_image');
    if (has(ctx, 'memory', 'fact', 'remember')) out.push('remember');
    if (has(ctx, 'draft', 'email', 'mail')) out.push('mail_draft');
    if (has(ctx, 'lead')) out.push('lrw_save_lead');
    if (has(ctx, 'note')) { out.push('remember'); out.push('lrw_note'); out.push('write_file'); }
    if (has(ctx, 'skill')) out.push('save_skill');
    return out.length ? [...new Set(out)] : SAVE_TOOLS;
  }
  if (word === 'added') {
    const out = [];
    if (has(ctx, 'memory', 'fact', 'note')) out.push('remember');
    if (has(ctx, 'file', 'document')) { out.push('make_file'); out.push('write_file'); }
    return out.length ? [...new Set(out)] : ADD_TOOLS;
  }
  if (word === 'deleted' || word === 'removed' || word === 'cancelled' || word === 'canceled') return DELETE_TOOLS;
  if (word === 'posted') return ['github_comment'];
  if (word === 'published') return ['github_comment'];
  if (word === 'opened') {
    if (has(ctx, 'file')) return ['open_file'];
    if (has(ctx, 'page', 'url', 'website', 'site', 'link', 'browser')) return ['open_url'];
    if (has(ctx, 'demo')) return ['lrw_open_demo'];
    return ['open_url', 'open_file', 'lrw_open_demo'];
  }
  if (word === 'wrote') {
    const out = [];
    if (has(ctx, 'email', 'mail')) out.push('mail_draft');
    if (has(ctx, 'issue', 'github')) out.push('github_create_issue');
    if (has(ctx, 'comment')) out.push('github_comment');
    if (has(ctx, 'file', 'note', 'document', 'story', 'letter', 'text')) { out.push('write_file'); out.push('make_file'); }
    return out.length ? [...new Set(out)] : ['write_file', 'make_file', 'mail_draft'];
  }
  if (word === 'shared') return SHARE_TOOLS;
  if (word === 'uploaded') return ['upload_file'];
  if (word === 'downloaded') return ['read_file'];
  if (word === 'scheduled') {
    const out = [];
    if (has(ctx, 'alarm', 'clock', 'timer', 'reminder')) out.push('set_timer');
    if (has(ctx, 'job', 'task')) out.push('schedule_job');
    return out.length ? [...new Set(out)] : SCHEDULE_TOOLS;
  }
  if (word === 'closed') {
    if (has(ctx, 'issue', 'github')) return ['github_close_issue'];
    return ['github_close_issue', 'cancel_timer'];
  }
  if (word === 'commented') return ['github_comment'];
  if (word === 'updated') return ['write_file'];
  if (word === 'refunded') return ['stripe_refund'];
  return [];
}

function claims(text, request = '') {
  const out = [];
  const req = normalize(request);
  for (const sentence of sentences(text)) {
    if (isOfferOrNegated(sentence)) continue;
    if (DONE_PATTERN.test(sentence)) out.push({ word: 'done', expectedTools: expectedTools('done', `${sentence} ${req}`) });
    if (SET_PATTERN.test(sentence)) out.push({ word: 'set', expectedTools: expectedTools('set', `${sentence} ${req}`) });
    for (const word of PAST_WORDS) {
      if (PAST_PATTERNS[word].some((re) => re.test(sentence))) {
        out.push({ word, expectedTools: expectedTools(word, `${sentence} ${req}`) });
      }
    }
    if (SUCCESS_WORD.test(sentence)) {
      for (const tool of ALL_TOOLS) {
        if (new RegExp(`\\b${tool}\\b`).test(sentence)) out.push({ word: tool, expectedTools: [tool] });
      }
    }
  }
  const seen = new Set();
  return out.filter((c) => {
    const key = `${c.word}|${c.expectedTools.join(',')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function firstUnbacked(list, okTools) {
  for (const c of list) {
    if (!c.expectedTools.length) continue;
    const backed = c.expectedTools.includes(ANY) ? okTools.length > 0 : okTools.some((t) => c.expectedTools.includes(t));
    if (!backed) return c;
  }
  return null;
}

function nudge(claim) {
  const any = claim.expectedTools.length === 0 || claim.expectedTools.includes(ANY);
  const tools = any ? 'the matching tool (for example set_timer, make_file, write_file, remember, mail_send)' : claim.expectedTools.slice(0, 6).join(', ');
  return `ACTION CHECK: Your last reply claimed an action happened, but no matching tool ran. Call the tool now: ${tools}. Reply with one JSON tool call only, or say plainly that you did not do it.`;
}

module.exports = { PLAIN_LINE, ALL_TOOLS, claims, firstUnbacked, nudge, expectedTools, isActionWord: (w) => w === 'done' || w === 'set' || PAST_WORDS.includes(w) };
