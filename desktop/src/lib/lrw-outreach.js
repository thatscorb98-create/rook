'use strict';
// Piece 51: approved outreach and follow-up loop rules shared with the phone.
// Same words and same order as LrwOutreach.kt. Old workspaces keep working.

const Lrw = require('./lrw');

const DAY_MS = 24 * 60 * 60 * 1000;
const GAP_1_MS = 3 * DAY_MS;
const GAP_2_MS = 7 * DAY_MS;
const MAX_FOLLOW_UPS = 2;
const STATE_ACTIVE = 'active';
const STATE_PAUSED = 'paused';
const STATE_STOPPED = 'stopped';
const STATES = [STATE_ACTIVE, STATE_PAUSED, STATE_STOPPED];
const SORTER_UNCLEAR = 'unclear';
const NO_ROUTE = 'No message route is wired for this channel yet. Nothing was sent. The draft stays waiting.';
const ALREADY_SENT = 'This draft was already sent. Nothing was sent again.';
const AUTO_SEND_OFF = 'Auto-send follow-ups: Off. Each follow-up waits for your approval.';
const AUTO_SEND_ON = 'Auto-send follow-ups: On for this bot. Due follow-ups send without another approval.';
const FOLLOW_UPS_TITLE = 'Follow-up loop';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SORTERS = ['interested', 'not_now', 'no', 'unclear'];

function clean(v, max = 400) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
function validEmail(v) { return EMAIL_RE.test(String(v == null ? '' : v).trim()); }
function noRouteLine(contactType) {
  const t = clean(contactType, 40);
  return t ? `No message route is wired for the ${t} channel yet. Nothing was sent. The draft stays waiting.` : NO_ROUTE;
}
function normalizeSorter(raw) {
  const s = String(raw == null ? '' : raw).trim().toLowerCase();
  return SORTERS.includes(s) ? s : '';
}
function slug(s) {
  const t = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return t || 'lead';
}
function findLead(ws, ref) {
  const key = String(ref == null ? '' : ref).trim();
  if (!key || !ws || !Array.isArray(ws.leads)) return null;
  return ws.leads.find((l) => l && (String(l.id || '').toLowerCase() === key.toLowerCase() || String(l.name || '').toLowerCase() === key.toLowerCase())) || null;
}
function findDraft(ws, id) {
  const key = String(id == null ? '' : id).trim();
  if (!key || !ws || !Array.isArray(ws.drafts)) return null;
  return ws.drafts.find((d) => d && d.id === key) || null;
}
function leadKey(lead) { return clean(lead && lead.id, 80) || slug(lead && lead.name); }
function latestSentDraft(ws, leadName) {
  const name = clean(leadName, 140);
  if (!name || !ws || !Array.isArray(ws.drafts)) return null;
  for (let i = ws.drafts.length - 1; i >= 0; i -= 1) {
    const d = ws.drafts[i];
    if (d && d.status === 'sent' && String(d.lead || '').toLowerCase() === name.toLowerCase() && validEmail(d.to)) return d;
  }
  return null;
}
function leadState(lead) { return String((lead && lead.followUpState) || '').trim().toLowerCase(); }
function isStoppedByReply(lead) {
  const s = normalizeSorter(lead && lead.sorter);
  return s === 'interested' || s === 'no';
}
function isDue(lead, now) {
  if (!lead || leadState(lead) !== STATE_ACTIVE || isStoppedByReply(lead)) return false;
  const due = Number(lead.nextFollowUpAt) || 0;
  const count = Number(lead.followUpCount) || 0;
  return due > 0 && due <= now && count < MAX_FOLLOW_UPS;
}
function followUpSubject(original) {
  const base = clean(original && original.subject, 160) || 'my note';
  return ('Following up: ' + base).slice(0, 160);
}
function followUpText(leadName, service) {
  const svc = clean(service, 100) || 'a simple website';
  const who = clean(leadName, 140) || 'your business';
  return `Hi,\n\nJust following up on my note about ${svc} for ${who}. If a short call would help, reply to this email and I will make time.\n\nIf you would rather not hear from me, reply stop and I will not write again.`;
}
function ensureFollowUpDraft(ws, lead, original, stage, now) {
  const id = `followup-${leadKey(lead)}-${stage}`;
  const existing = findDraft(ws, id);
  if (existing) return existing;
  if (!Array.isArray(ws.drafts)) ws.drafts = [];
  const draft = {
    id, lead: clean(lead.name, 140), from: clean(original.from, 200), to: clean(original.to, 200),
    subject: followUpSubject(original), text: followUpText(lead.name, lead.service || original.service || ''),
    status: 'pending', createdAt: now, contactRoute: clean(original.contactRoute, 500),
    contactType: clean(original.contactType, 40), followUp: true, followUpIndex: stage,
  };
  ws.drafts.push(draft);
  return draft;
}
function recordInitialSend(ws, draft, sentFrom, at) {
  draft.status = 'sent';
  draft.sentAt = at;
  draft.lastError = '';
  if (!clean(draft.from, 200) && clean(sentFrom, 200)) draft.from = clean(sentFrom, 200);
  const leadName = clean(draft.lead, 160) || clean(draft.to, 160);
  const event = Lrw.addEvent(ws, { name: leadName, kind: 'email_sent', outcome: 'ok', bot: 'Rook', ref: `draft:${draft.id}:send` }, at);
  const lead = findLead(ws, draft.lead);
  if (lead) {
    lead.lastSendAt = at;
    lead.followUpStopReason = '';
    if (isStoppedByReply(lead)) {
      lead.followUpState = STATE_STOPPED;
      lead.nextFollowUpAt = 0;
    } else {
      lead.followUpState = STATE_ACTIVE;
      lead.followUpCount = 0;
      lead.nextFollowUpAt = at + GAP_1_MS;
      Lrw.addEvent(ws, { name: clean(lead.name, 160), kind: 'follow_up_scheduled', outcome: 'ok', bot: 'Rook', ref: `followup-scheduled:${leadKey(lead)}:0` }, at);
    }
  }
  return event;
}
function recordFollowUpSent(ws, lead, draft, sentFrom, at) {
  const stage = Math.min(MAX_FOLLOW_UPS, Math.max(1, Number(draft.followUpIndex) || (Number(lead.followUpCount) || 0) + 1));
  draft.status = 'sent';
  draft.sentAt = at;
  draft.lastError = '';
  if (!clean(draft.from, 200) && clean(sentFrom, 200)) draft.from = clean(sentFrom, 200);
  const event = Lrw.addEvent(ws, { name: clean(lead.name, 160), kind: 'follow_up_sent', outcome: 'ok', bot: 'Rook', ref: `draft:${draft.id}:send` }, at);
  lead.lastSendAt = at;
  lead.followUpCount = stage;
  if (stage >= MAX_FOLLOW_UPS) {
    lead.followUpState = STATE_STOPPED;
    lead.nextFollowUpAt = 0;
    lead.followUpStopReason = 'two follow-ups sent';
    Lrw.addEvent(ws, { name: clean(lead.name, 160), kind: 'follow_up_stopped', outcome: 'complete', bot: 'Rook', ref: `followup-stopped:${leadKey(lead)}:complete` }, at);
  } else {
    lead.followUpState = STATE_ACTIVE;
    lead.followUpStopReason = '';
    lead.nextFollowUpAt = at + GAP_2_MS;
    Lrw.addEvent(ws, { name: clean(lead.name, 160), kind: 'follow_up_scheduled', outcome: 'ok', bot: 'Rook', ref: `followup-scheduled:${leadKey(lead)}:${stage}` }, at);
  }
  return event;
}
function pause(ws, lead, at) {
  if (leadState(lead) === STATE_PAUSED || leadState(lead) === STATE_STOPPED) return null;
  lead.followUpState = STATE_PAUSED;
  lead.followUpStopReason = 'paused';
  return Lrw.addEvent(ws, { name: clean(lead.name, 160), kind: 'follow_up_stopped', outcome: 'paused', bot: 'Rook', ref: `followup-stopped:${leadKey(lead)}:paused:${at}` }, at);
}
function resume(ws, lead, at) {
  if (leadState(lead) !== STATE_PAUSED) return null;
  if (isStoppedByReply(lead) || (Number(lead.followUpCount) || 0) >= MAX_FOLLOW_UPS) return null;
  lead.followUpState = STATE_ACTIVE;
  lead.followUpStopReason = '';
  if (!(Number(lead.nextFollowUpAt) > 0)) lead.nextFollowUpAt = at + GAP_1_MS;
  return Lrw.addEvent(ws, { name: clean(lead.name, 160), kind: 'follow_up_scheduled', outcome: 'resumed', bot: 'Rook', ref: `followup-scheduled:${leadKey(lead)}:resume:${at}` }, at);
}
function stop(ws, lead, at, reason = 'stopped', outcome = 'stopped', deterministicRef = false) {
  const alreadyStopped = leadState(lead) === STATE_STOPPED && !deterministicRef;
  lead.followUpState = STATE_STOPPED;
  lead.nextFollowUpAt = 0;
  lead.followUpStopReason = reason;
  if (alreadyStopped) return null;
  const ref = deterministicRef ? `followup-stopped:${leadKey(lead)}:${outcome}` : `followup-stopped:${leadKey(lead)}:${outcome}:${at}`;
  return Lrw.addEvent(ws, { name: clean(lead.name, 160), kind: 'follow_up_stopped', outcome, bot: 'Rook', ref }, at);
}
function recordReply(ws, leadName, rawSorter, at, ref = '') {
  const sorter = normalizeSorter(rawSorter);
  if (!sorter) return null;
  const lead = findLead(ws, leadName);
  if (lead) {
    lead.sorter = sorter;
    lead.lastReplyAt = at;
    lead.needsPerson = sorter === SORTER_UNCLEAR;
  }
  const event = Lrw.addEvent(ws, { name: clean(leadName, 160), kind: 'reply_received', outcome: sorter, sorter, bot: 'Rook', ref: clean(ref, 200) }, at);
  if (lead && (sorter === 'interested' || sorter === 'no')) stop(ws, lead, at, `reply_${sorter}`, `reply_${sorter}`, true);
  return event;
}
function autoSendLine(on) { return on ? AUTO_SEND_ON : AUTO_SEND_OFF; }
function stateLine(lead) {
  if (!lead) return 'Not started. Send an approved draft to start it.';
  const last = Number(lead.lastSendAt) || 0;
  const state = leadState(lead);
  if (last <= 0 && !state) return 'Not started. Send an approved draft to start it.';
  if (state === STATE_PAUSED) return 'Paused';
  if (state === STATE_STOPPED) {
    const why = String(lead.followUpStopReason || '');
    if (why === 'two follow-ups sent') return 'Stopped — two follow-ups sent';
    if (why === 'reply_interested') return 'Stopped — reply was interested';
    if (why === 'reply_no') return 'Stopped — reply was no';
    if (why === 'stopped') return 'Stopped — stopped by you';
    return 'Stopped';
  }
  if (state === STATE_ACTIVE) return 'Active';
  return 'Not started. Send an approved draft to start it.';
}
module.exports = {
  DAY_MS, GAP_1_MS, GAP_2_MS, MAX_FOLLOW_UPS, STATE_ACTIVE, STATE_PAUSED, STATE_STOPPED, STATES,
  SORTER_UNCLEAR, NO_ROUTE, ALREADY_SENT, AUTO_SEND_OFF, AUTO_SEND_ON, FOLLOW_UPS_TITLE, SORTERS,
  validEmail, noRouteLine, normalizeSorter, findLead, findDraft, leadKey, latestSentDraft,
  leadState, isStoppedByReply, isDue, followUpSubject, followUpText, ensureFollowUpDraft,
  recordInitialSend, recordFollowUpSent, pause, resume, stop, recordReply, autoSendLine, stateLine,
};
