'use strict';
// Piece 53: lead pipeline board rules shared with the phone.
// Same stages, filters, next steps and words as LrwPipeline.kt.

const Lrw = require('./lrw');
const Deals = require('./lrw-deals');

const STAGES = [
  { key: 'found', label: 'Found' },
  { key: 'demo_built', label: 'Demo built' },
  { key: 'outreach_sent', label: 'Outreach sent' },
  { key: 'replied', label: 'Replied' },
  { key: 'call_booked', label: 'Call booked' },
  { key: 'visit_booked', label: 'Visit booked' },
  { key: 'deal_won', label: 'Deal won' },
  { key: 'paid', label: 'Paid' },
  { key: 'lost', label: 'Lost' },
  { key: 'cold', label: 'Cold' },
];
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'due_now', label: 'Due now' },
  { key: 'needs_demo', label: 'Needs a demo' },
  { key: 'waiting_on_reply', label: 'Waiting on reply' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'lost', label: 'Lost' },
];
const ACTIONS = [
  { key: 'call', label: 'Log call', kind: 'call_made' },
  { key: 'visit', label: 'Log visit', kind: 'visit_made' },
  { key: 'reply', label: 'Log reply', kind: 'reply_received' },
  { key: 'meeting', label: 'Log meeting', kind: 'meeting_booked' },
  { key: 'deal_won', label: 'Log deal won', kind: 'deal_won' },
  { key: 'deal_lost', label: 'Log deal lost', kind: 'deal_lost' },
];
const EVENT_LABELS = {
  lead_found: 'Lead found',
  site_checked: 'Site checked',
  demo_built: 'Demo built',
  demo_sent: 'Demo sent',
  draft_written: 'Draft written',
  message_sent: 'Message sent',
  email_sent: 'Email sent',
  reply_received: 'Reply received',
  follow_up_sent: 'Follow-up sent',
  follow_up_scheduled: 'Follow-up scheduled',
  follow_up_stopped: 'Follow-up stopped',
  call_made: 'Call made',
  visit_made: 'Visit made',
  meeting_booked: 'Meeting booked',
  deal_won: 'Deal won',
  deal_lost: 'Deal lost',
  invoice_sent: 'Invoice sent',
  invoice_paid: 'Invoice paid',
  run_ok: 'Run finished',
  run_failed: 'Run failed',
};
const CONTACT_KINDS = ['email_sent', 'message_sent', 'follow_up_sent', 'call_made', 'visit_made', 'meeting_booked', 'reply_received'];
const STAGE_KEYS = STAGES.map((s) => s.key);

function clean(v, max = 300) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
function slug(s) {
  const t = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return t || 'lead';
}
function leadKey(lead) {
  return Deals.leadKey(lead) || ('lead-' + slug(lead && lead.name));
}
function stageLabel(key) {
  const row = STAGES.find((s) => s.key === String(key || '').toLowerCase());
  return row ? row.label : 'Found';
}
function normalizeStage(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase().replace(/[\s-]+/g, '_');
  return STAGE_KEYS.includes(s) ? s : '';
}
/** Paid is never set by hand. It comes only from real Stripe data. */
function isValidOverride(v) {
  const s = normalizeStage(v);
  return s && s !== 'paid' ? s : '';
}
function eventLabel(kind) {
  return EVENT_LABELS[String(kind || '')] || clean(kind, 60) || 'Event';
}
function actions() {
  return ACTIONS.map((a) => ({ ...a }));
}
function stages() {
  return STAGES.map((s) => ({ ...s }));
}
function filters() {
  return FILTERS.map((f) => ({ ...f }));
}

function leadEvents(ws, lead) {
  const name = clean(lead && lead.name, 160).toLowerCase();
  const list = ws && Array.isArray(ws.events) ? ws.events : [];
  if (!name) return [];
  return list.filter((e) => e && clean(e.name, 160).toLowerCase() === name);
}
function eventByKind(evs, kind) {
  return evs.some((e) => e.kind === kind);
}
function latestEvent(ws, lead, evs) {
  const list = evs || leadEvents(ws, lead);
  let best = null;
  for (const e of list) {
    if (!e) continue;
    if (!best || (Number(e.at) || 0) >= (Number(best.at) || 0)) best = e;
  }
  if (best) return { kind: best.kind, label: eventLabel(best.kind), at: Number(best.at) || 0 };
  const found = Number(lead && lead.foundAt) || 0;
  if (found > 0) return { kind: 'lead_found', label: 'Lead found', at: found };
  return { kind: '', label: 'No events yet', at: 0 };
}
function lastContactAt(ws, lead, evs) {
  const list = evs || leadEvents(ws, lead);
  let last = 0;
  for (const e of list) {
    if (e && CONTACT_KINDS.includes(e.kind)) last = Math.max(last, Number(e.at) || 0);
  }
  last = Math.max(last, Number(lead && lead.lastSendAt) || 0, Number(lead && lead.lastReplyAt) || 0);
  if (last <= 0) last = Math.max(Number(lead && lead.foundAt) || 0, 0);
  return last;
}
function hasDemo(ws, lead) {
  const name = clean(lead && lead.name, 140).toLowerCase();
  if (!name) return false;
  return (ws && Array.isArray(ws.demos) ? ws.demos : []).some((d) => d && clean(d.lead, 140).toLowerCase() === name);
}
function dealForLead(ws, lead) {
  const name = clean(lead && lead.name, 140);
  if (!name || !ws) return null;
  const code = leadKey(lead);
  return (Array.isArray(ws.deals) ? ws.deals : []).find((d) => d && (clean(d.lead, 140).toLowerCase() === name.toLowerCase() || clean(d.leadId, 80) === code)) || null;
}
function autoStageKey(ws, lead, deal, evs) {
  const paid = (deal && (deal.status === 'paid' || deal.invoiceStatus === 'paid' || Number(deal.paidAt) > 0)) || eventByKind(evs, 'invoice_paid');
  if (paid) return 'paid';
  const won = (deal && deal.status !== 'lost' && (deal.status === 'won' || deal.status === 'invoice_sent')) || eventByKind(evs, 'deal_won');
  if (won) return 'deal_won';
  const lost = (deal && deal.status === 'lost') || eventByKind(evs, 'deal_lost');
  if (lost) return 'lost';
  if (eventByKind(evs, 'visit_made')) return 'visit_booked';
  if (eventByKind(evs, 'call_made') || eventByKind(evs, 'meeting_booked')) return 'call_booked';
  if (eventByKind(evs, 'reply_received')) return 'replied';
  const replied = String((deal && deal.sorter) || lead.sorter || '').toLowerCase();
  const stoppedCold = String(lead.followUpState || '') === 'stopped' && String(lead.followUpStopReason || '') === 'two follow-ups sent';
  if (stoppedCold && !replied) return 'cold';
  if (eventByKind(evs, 'email_sent') || eventByKind(evs, 'message_sent') || eventByKind(evs, 'follow_up_sent') || Number(lead.lastSendAt) > 0) return 'outreach_sent';
  if (eventByKind(evs, 'demo_built') || hasDemo(ws, lead)) return 'demo_built';
  return 'found';
}
function stageInfo(ws, lead, deal, evs) {
  const auto = autoStageKey(ws, lead, deal, evs);
  const hand = isValidOverride(lead.stageOverride);
  const useHand = !!hand;
  const key = useHand ? hand : auto;
  return {
    key,
    label: stageLabel(key),
    auto,
    isOverride: useHand,
    line: stageLabel(key) + (useHand ? ' · set by you' : ''),
  };
}
function eventAt(evs, kinds) {
  let at = 0;
  for (const e of evs) if (e && kinds.includes(e.kind)) at = Math.max(at, Number(e.at) || 0);
  return at;
}
function step(kind, label, at, dueNow, target) {
  return { kind, label, at: Math.max(0, Number(at) || 0), dueNow: !!dueNow, target: target || '' };
}
function nextStep(ws, lead, deal, evs, stage, now) {
  const key = stage.key;
  if (key === 'lost') return step('none', 'No next step', 0, false, '');
  if (key === 'cold') return step('none', 'No next step', 0, false, '');
  if (key === 'paid') return step('none', 'Nothing due', 0, false, '');

  if (key === 'deal_won') {
    if (deal) {
      if (deal.invoiceStatus === 'unpaid' && deal.paymentLinkId) return step('chase_invoice', 'Chase unpaid invoice', 0, true, 'unpaid');
      if (deal.invoiceStatus === 'expired') return step('fix_link', 'Fix expired payment link', 0, true, 'deal');
      if (!deal.paymentLink && deal.status !== 'lost') return step('send_link', 'Create payment link', 0, true, 'deal');
      return step('chase_invoice', 'Chase unpaid invoice', 0, true, 'unpaid');
    }
    return step('send_link', 'Create payment link', 0, true, 'deal');
  }
  if (key === 'call_booked') {
    const at = Number(lead.callAt) > 0 ? Number(lead.callAt) : (eventAt(evs, ['call_made', 'meeting_booked']) || Number(lead.stageOverrideAt) || 0);
    return step('call', 'Call booked', at, at > 0 ? at <= now : true, 'lead');
  }
  if (key === 'visit_booked') {
    const at = Number(lead.visitAt) > 0 ? Number(lead.visitAt) : (eventAt(evs, ['visit_made']) || Number(lead.stageOverrideAt) || 0);
    return step('visit', 'Visit booked', at, at > 0 ? at <= now : true, 'lead');
  }
  if (key === 'replied') {
    const latestReply = [...evs].reverse().find((e) => e && e.kind === 'reply_received');
    const sorter = String(lead.sorter || (latestReply && latestReply.sorter) || '').toLowerCase();
    if (sorter === 'interested') return step('book_call', 'Book a call', 0, true, 'lead');
    return step('follow_up_reply', 'Follow up on reply', 0, true, 'lead');
  }
  if (key === 'outreach_sent') {
    const at = Number(lead.nextFollowUpAt) || 0;
    if (at > 0) return step('follow_up', 'Send follow-up', at, at <= now, 'lead');
    return step('follow_up', 'Send follow-up', 0, true, 'lead');
  }
  if (key === 'demo_built') {
    if (hasDemo(ws, lead)) return step('send_demo', 'Send the demo', 0, true, 'demo');
    return step('build_demo', 'Build a demo', 0, true, 'lead');
  }
  // Found (and any stage without a stronger rule): use the real work left to do.
  if (!hasDemo(ws, lead)) return step('build_demo', 'Build a demo', 0, true, 'lead');
  if (!(eventByKind(evs, 'email_sent') || eventByKind(evs, 'message_sent') || eventByKind(evs, 'follow_up_sent') || Number(lead.lastSendAt) > 0)) {
    return step('send_demo', 'Send the demo', 0, true, 'demo');
  }
  const at = Number(lead.nextFollowUpAt) || 0;
  if (at > 0) return step('follow_up', 'Send follow-up', at, at <= now, 'lead');
  return step('follow_up', 'Send follow-up', 0, true, 'lead');
}

function rowFor(ws, lead, now) {
  const evs = leadEvents(ws, lead);
  const deal = dealForLead(ws, lead);
  const stage = stageInfo(ws, lead, deal, evs);
  const ns = nextStep(ws, lead, deal, evs, stage, now);
  const last = latestEvent(ws, lead, evs);
  const unpaid = !!(deal && deal.status !== 'paid' && deal.status !== 'lost' && deal.invoiceStatus === 'unpaid' && deal.paymentLinkId);
  const waitingOnReply = stage.key === 'outreach_sent';
  const needsDemo = ns.kind === 'build_demo';
  const lost = stage.key === 'lost';
  return {
    leadId: leadKey(lead),
    name: clean(lead.name, 140),
    phone: clean(lead.phone, 60),
    address: clean(lead.address, 220),
    stage,
    lastEvent: last,
    nextStep: ns,
    lastContactAt: lastContactAt(ws, lead, evs),
    dealId: deal ? clean(deal.id, 80) : '',
    dollarsCents: deal ? Math.max(0, Math.round(Number(deal.priceCents) || 0)) : null,
    dueNow: ns.dueNow,
    flags: { due_now: ns.dueNow, needs_demo: needsDemo, waiting_on_reply: waitingOnReply, unpaid, lost },
  };
}
function filterKey(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  return FILTERS.some((f) => f.key === s) ? s : 'all';
}
function board(ws, filter = 'all', now = Date.now()) {
  const f = filterKey(filter);
  const rows = (ws && Array.isArray(ws.leads) ? ws.leads : []).filter((l) => l && clean(l.name)).map((l) => rowFor(ws, l, now));
  const counts = {};
  for (const def of FILTERS) counts[def.key] = def.key === 'all' ? rows.length : rows.filter((r) => r.flags[def.key]).length;
  const sorted = rows.slice().sort((a, b) => {
    const ra = a.nextStep.dueNow ? 0 : (a.nextStep.at > 0 ? 1 : 2);
    const rb = b.nextStep.dueNow ? 0 : (b.nextStep.at > 0 ? 1 : 2);
    if (ra !== rb) return ra - rb;
    if (ra === 1 && a.nextStep.at !== b.nextStep.at) return a.nextStep.at - b.nextStep.at;
    if (a.lastContactAt !== b.lastContactAt) return a.lastContactAt - b.lastContactAt;
    return a.name.localeCompare(b.name);
  });
  return {
    filter: f,
    total: rows.length,
    counts,
    filters: FILTERS.map((x) => ({ key: x.key, label: x.label, count: counts[x.key] })),
    rows: f === 'all' ? sorted : sorted.filter((r) => r.flags[f]),
  };
}

function setStageOverride(ws, leadRef, stageRaw, now = Date.now()) {
  const lead = Deals.findLead(ws, leadRef);
  if (!lead) return { ok: false, error: 'That lead was not found.' };
  const raw = String(stageRaw == null ? '' : stageRaw).trim().toLowerCase();
  if (raw === '' || raw === 'auto' || raw === 'automatic') {
    lead.stageOverride = '';
    lead.stageOverrideAt = 0;
    return { ok: true, stage: { key: '', label: 'Automatic', line: 'Automatic' }, message: `Stage for ${lead.name} follows real events again.` };
  }
  const key = normalizeStage(raw);
  if (!key) return { ok: false, error: 'That stage was not recognized.' };
  if (key === 'paid') return { ok: false, error: 'Paid comes only from Stripe. Pick another stage.' };
  lead.stageOverride = key;
  lead.stageOverrideAt = Number(now) || Date.now();
  return { ok: true, stage: { key, label: stageLabel(key), line: stageLabel(key) + ' · set by you' }, message: `Stage for ${lead.name} set to ${stageLabel(key)} by you.` };
}

function logAction(ws, leadRef, actionRaw, opts = {}, now = Date.now()) {
  const lead = Deals.findLead(ws, leadRef);
  if (!lead) return { ok: false, error: 'That lead was not found.' };
  const action = String(actionRaw || '').trim().toLowerCase();
  const def = ACTIONS.find((a) => a.key === action);
  if (!def) return { ok: false, error: 'That log action was not recognized.' };
  const note = clean(opts && opts.note, 300);
  const requestRef = clean(opts && (opts.ref || opts.requestId), 180);
  const dupCheck = (ref) => {
    if (!ref || !Array.isArray(ws.events)) return null;
    return ws.events.find((e) => e && e.ref === ref && e.name === lead.name && e.kind === def.kind) || null;
  };
  const existingByRef = dupCheck(requestRef);
  if (existingByRef) return { ok: true, event: existingByRef, duplicate: true, message: `Already logged: ${eventLabel(def.kind)} for ${lead.name}.` };
  const ref = requestRef || ('pipeline:' + leadKey(lead) + ':' + def.kind + ':' + Number(now) + ':' + Math.floor(Math.random() * 1000000));
  const deal = dealForLead(ws, lead);

  if (action === 'deal_won') {
    if (deal) {
      const old = Array.isArray(ws.events) ? ws.events.find((e) => e && e.kind === 'deal_won' && clean(e.name, 160).toLowerCase() === clean(lead.name, 160).toLowerCase()) : null;
      if (old) return { ok: true, event: old, duplicate: true, message: `${lead.name} is already a won deal.` };
      const ev = Lrw.addEvent(ws, { name: lead.name, kind: 'deal_won', outcome: 'ok', amountCents: deal.priceCents, bot: 'Rook', ref, note }, now);
      return { ok: true, event: ev, duplicate: false, message: `Logged deal won for ${lead.name} (${Deals.money(deal.priceCents)}).` };
    }
    const res = Deals.markWon(ws, lead.name, now);
    if (!res.ok) return { ok: false, error: res.error || 'Could not log that deal won.' };
    const old = Array.isArray(ws.events) ? ws.events.find((e) => e && e.kind === 'deal_won' && clean(e.name, 160).toLowerCase() === clean(lead.name, 160).toLowerCase()) : null;
    if (old) {
      if (note) old.note = note;
      if (requestRef) old.ref = requestRef;
    }
    const ev = old || (Array.isArray(ws.events) ? ws.events.find((e) => e && e.kind === 'deal_won' && e.name === lead.name) : null);
    return { ok: true, event: ev || null, duplicate: !res.created, message: `Logged deal won for ${lead.name} (${Deals.money(res.deal.priceCents)}).` };
  }
  if (action === 'deal_lost') {
    if (deal && deal.status === 'paid') return { ok: false, error: 'This deal is already paid, so it cannot be marked lost.' };
    if (deal) {
      if (deal.status === 'lost') {
        const old = Array.isArray(ws.events) ? ws.events.find((e) => e && e.kind === 'deal_lost' && clean(e.name, 160).toLowerCase() === clean(lead.name, 160).toLowerCase()) : null;
        return { ok: true, event: old || null, duplicate: true, message: `${lead.name} is already marked lost.` };
      }
      const res = Deals.markLost(ws, deal.id, now);
      if (!res.ok) return { ok: false, error: res.error || 'Could not log that deal lost.' };
      const ev = Array.isArray(ws.events) ? ws.events.find((e) => e && e.kind === 'deal_lost' && clean(e.name, 160).toLowerCase() === clean(lead.name, 160).toLowerCase()) : null;
      if (ev && note) ev.note = note;
      if (ev && requestRef) ev.ref = requestRef;
      return { ok: true, event: ev || null, duplicate: false, message: `Logged deal lost for ${lead.name}.` };
    }
    const old = Array.isArray(ws.events) ? ws.events.find((e) => e && e.kind === 'deal_lost' && clean(e.name, 160).toLowerCase() === clean(lead.name, 160).toLowerCase()) : null;
    if (old) return { ok: true, event: old, duplicate: true, message: `${lead.name} is already marked lost.` };
    const ev = Lrw.addEvent(ws, { name: lead.name, kind: 'deal_lost', outcome: 'logged', amountCents: null, bot: 'Rook', ref, note }, now);
    if (!ev) return { ok: false, error: 'Could not log that deal lost.' };
    return { ok: true, event: ev, duplicate: false, message: `Logged deal lost for ${lead.name}.` };
  }
  const kind = def.kind;
  const ev = Lrw.addEvent(ws, { name: lead.name, kind, outcome: kind === 'reply_received' ? 'logged' : 'ok', amountCents: null, bot: 'Rook', ref, note }, now);
  if (!ev) return { ok: false, error: 'Could not log that event.' };
  if (action === 'call' || action === 'meeting') lead.callAt = now;
  if (action === 'visit') lead.visitAt = now;
  return { ok: true, event: ev, duplicate: false, message: `Logged ${def.label.replace(/^Log /, '')} for ${lead.name}.` };
}

module.exports = {
  STAGES, FILTERS, ACTIONS, EVENT_LABELS,
  leadKey, stageLabel, normalizeStage, isValidOverride, eventLabel, stages, filters, actions,
  leadEvents, latestEvent, autoStageKey, stageInfo, nextStep, rowFor, board, setStageOverride, logAction,
};
