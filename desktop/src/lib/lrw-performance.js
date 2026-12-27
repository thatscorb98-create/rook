'use strict';
// Piece 54: follow-up and draft performance rules shared with the phone.
// Every number comes from workspace.events only. Same words as LrwPerformance.kt.

const Lrw = require('./lrw');

const MIN_SENDS = 5;
const BEST_REPLY_PCT = 20;
const BEST_DPS_CENTS = 1000;
const WEAK_REPLY_BELOW_PCT = 10;
const LABEL_BEST = 'Best so far';
const LABEL_STEADY = 'Steady';
const LABEL_WEAK = 'Weak — replace it';
const LABEL_NOT_ENOUGH = 'Not enough sends yet';
const STEP_DEFS = [
  { key: 'first', label: 'First send' },
  { key: 'step1', label: 'Step 1' },
  { key: 'step2', label: 'Step 2' },
];
const OTHER_KEY = 'other';
const OTHER_LABEL = 'Invoice reminder';
const THRESHOLD_LINE = 'Labels: fewer than 5 sends is Not enough sends yet. Best so far = reply rate 20% or more and dollars per send $10.00 or more. Weak — replace it = reply rate under 10% and no dollars paid. Everything else with enough sends is Steady.';
const RATE_LINE = 'Reply rate = replies ÷ sends. Close rate = deals won ÷ replies. Dollars per send = dollars paid ÷ sends.';
const NOTE_LINE = 'Numbers count every draft that uses the same wording.';
const SEND_KINDS = ['email_sent', 'message_sent', 'follow_up_sent'];
const CONTACT_RE = /^draft:(.+):send$/;

function clean(v, max = 300) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
function num(v) { return Math.max(0, Math.round(Number(v) || 0)); }
function round1(v) { return Math.round(v * 10) / 10; }
function money(cents) { return '$' + (Math.max(0, Number(cents) || 0) / 100).toFixed(2); }
function findDraft(ws, id) {
  const key = String(id == null ? '' : id);
  if (!key || !ws || !Array.isArray(ws.drafts)) return null;
  return ws.drafts.find((d) => d && d.id === key) || null;
}
function sendDraftId(ref) {
  const m = CONTACT_RE.exec(String(ref || ''));
  return m ? m[1] : '';
}
function draftStepKey(ws, draft) {
  if (!draft) return 'first';
  if (draft.invoiceFollowUp) return OTHER_KEY;
  if (draft.followUp) return Number(draft.followUpIndex) >= 2 ? 'step2' : 'step1';
  return 'first';
}
function draftRootId(ws, draft) {
  if (!draft) return '';
  if (draft.followUp || draft.invoiceFollowUp) return clean(draft.id, 80);
  let cur = draft;
  let curId = clean(draft.id, 80);
  for (let i = 0; i < 20; i += 1) {
    const from = clean(cur.fromWording, 80);
    if (!from || from === curId) break;
    const target = findDraft(ws, from);
    if (!target || target.followUp || target.invoiceFollowUp) break;
    cur = target;
    curId = clean(target.id, 80);
  }
  return curId;
}
function stepKeyForSend(ws, event) {
  const id = sendDraftId(event.ref);
  const draft = id ? findDraft(ws, id) : null;
  if (draft) return draftStepKey(ws, draft);
  if (id && /^invoice-followup-/.test(id)) return OTHER_KEY;
  if (id && /^followup-/.test(id)) return /-2$/.test(id) ? 'step2' : 'step1';
  return event.kind === 'follow_up_sent' ? 'step1' : 'first';
}
function labelFor(input) {
  const sent = num(input && input.sent);
  const replies = num(input && input.replies);
  const dollarsPaidCents = num(input && input.dollarsPaidCents);
  if (sent < MIN_SENDS) return LABEL_NOT_ENOUGH;
  const replyOk = replies * 100 >= sent * BEST_REPLY_PCT;
  const dpsOk = dollarsPaidCents >= sent * BEST_DPS_CENTS;
  if (replyOk && dpsOk) return LABEL_BEST;
  const replyLow = replies * 100 < sent * WEAK_REPLY_BELOW_PCT;
  if (replyLow && dollarsPaidCents === 0) return LABEL_WEAK;
  return LABEL_STEADY;
}
function finalize(sentIn, repliesIn, interestedIn, dealsIn, paidIn) {
  const sent = num(sentIn);
  const replies = num(repliesIn);
  const interestedReplies = num(interestedIn);
  const dealsWon = num(dealsIn);
  const dollarsPaidCents = num(paidIn);
  const replyRatePct = sent > 0 ? round1((replies * 100) / sent) : null;
  const closeRatePct = replies > 0 ? round1((dealsWon * 100) / replies) : null;
  const dollarsPerSendCents = sent > 0 ? Math.round(dollarsPaidCents / sent) : null;
  return {
    sent,
    replies,
    interestedReplies,
    dealsWon,
    dollarsPaidCents,
    replyRatePct,
    closeRatePct,
    dollarsPerSendCents,
    label: labelFor({ sent, replies, dollarsPaidCents }),
  };
}
function topText(rows, field, isMoney) {
  const max = rows.reduce((m, r) => Math.max(m, num(r[field])), 0);
  if (max <= 0) return isMoney ? 'No dollars paid yet.' : 'No replies logged yet.';
  const winners = rows.filter((r) => num(r[field]) === max);
  const valueText = isMoney ? money(max) : `${max} ${max === 1 ? 'reply' : 'replies'}`;
  const labels = winners.map((r) => r.name);
  if (labels.length === 1) return `${labels[0]} (${valueText})`;
  return `Tie: ${labels.join(' and ')} (${valueText} each)`;
}

/** Computes wording and step numbers from the real event log only. */
function performance(ws, now = Date.now()) {
  const w = ws && typeof ws === 'object' ? ws : { drafts: [], events: [] };
  const drafts = Array.isArray(w.drafts) ? w.drafts.filter((d) => d && typeof d === 'object') : [];
  const events = Lrw.normalizeEvents(w.events);
  const draftMap = new Map();
  for (const d of drafts) draftMap.set(String(d.id || ''), d);

  const rootOf = (d) => draftRootId(w, d);
  const rootStats = new Map();
  const rootCounts = new Map();
  const rootDraft = new Map();
  const ensureRoot = (id) => {
    if (!id) return null;
    if (!rootStats.has(id)) rootStats.set(id, { sent: 0, replies: 0, interestedReplies: 0, dealsWon: 0, dollarsPaidCents: 0 });
    return rootStats.get(id);
  };
  for (const d of drafts) {
    const rootId = rootOf(d);
    if (!rootId) continue;
    ensureRoot(rootId);
    rootCounts.set(rootId, (rootCounts.get(rootId) || 0) + 1);
    if (!rootDraft.has(rootId)) rootDraft.set(rootId, draftMap.get(rootId) || d);
  }
  const stepStats = {};
  for (const def of STEP_DEFS) stepStats[def.key] = { sent: 0, replies: 0, interestedReplies: 0, dealsWon: 0, dollarsPaidCents: 0 };
  stepStats[OTHER_KEY] = { sent: 0, replies: 0, interestedReplies: 0, dealsWon: 0, dollarsPaidCents: 0 };
  const totals = { sent: 0, replies: 0, interestedReplies: 0, dealsWon: 0, dollarsPaidCents: 0 };
  const unlinked = { replies: 0, interestedReplies: 0, dealsWon: 0, dollarsPaidCents: 0 };

  const sends = [];
  events.forEach((e, idx) => {
    if (!SEND_KINDS.includes(e.kind)) return;
    const draftId = sendDraftId(e.ref);
    const draft = draftId ? draftMap.get(draftId) : null;
    const stepKey = stepKeyForSend(w, e);
    const rootId = draft ? rootOf(draft) : '';
    const row = { event: e, idx, at: Number(e.at) || 0, name: clean(e.name, 160).toLowerCase(), draftId: draft ? String(draft.id || '') : '', rootId, stepKey };
    sends.push(row);
    totals.sent += 1;
    if (stepStats[stepKey]) stepStats[stepKey].sent += 1;
    const rs = ensureRoot(rootId);
    if (rs) rs.sent += 1;
  });
  const latestSend = (name, at) => {
    let best = null;
    for (const s of sends) {
      if (s.name !== name || s.at > at) continue;
      if (!best || s.at > best.at || (s.at === best.at && s.idx > best.idx)) best = s;
    }
    return best;
  };
  const bump = (send, field, amount = 1) => {
    if (!send) {
      if (field in unlinked) unlinked[field] += amount;
      return;
    }
    if (stepStats[send.stepKey] && field in stepStats[send.stepKey]) stepStats[send.stepKey][field] += amount;
    const rs = send.rootId ? rootStats.get(send.rootId) : null;
    if (rs && field in rs) rs[field] += amount;
  };
  for (const e of events) {
    const name = clean(e.name, 160).toLowerCase();
    if (e.kind === 'reply_received') {
      totals.replies += 1;
      const interested = e.sorter === 'interested';
      if (interested) totals.interestedReplies += 1;
      const s = latestSend(name, Number(e.at) || 0);
      bump(s, 'replies');
      if (interested) bump(s, 'interestedReplies');
    } else if (e.kind === 'deal_won') {
      totals.dealsWon += 1;
      bump(latestSend(name, Number(e.at) || 0), 'dealsWon');
    } else if (e.kind === 'invoice_paid') {
      const amount = num(e.amountCents);
      totals.dollarsPaidCents += amount;
      bump(latestSend(name, Number(e.at) || 0), 'dollarsPaidCents', amount);
    }
  }

  const draftRows = drafts.map((d) => {
    const rootId = rootOf(d);
    const rs = rootStats.get(rootId) || { sent: 0, replies: 0, interestedReplies: 0, dealsWon: 0, dollarsPaidCents: 0 };
    const root = rootDraft.get(rootId) || d;
    const fin = finalize(rs.sent, rs.replies, rs.interestedReplies, rs.dealsWon, rs.dollarsPaidCents);
    return {
      draftId: clean(d.id, 80),
      rootId,
      isCopy: rootId !== clean(d.id, 80),
      isFollowUp: !!d.followUp,
      isInvoiceFollowUp: !!d.invoiceFollowUp,
      stepKey: draftStepKey(w, d),
      draftCount: rootCounts.get(rootId) || 1,
      kept: !!root.kept && !root.dropped,
      keptAt: num(root.keptAt),
      dropped: !!root.dropped,
      droppedAt: num(root.droppedAt),
      ...fin,
    };
  });
  const stepRow = (key, name) => {
    const s = stepStats[key];
    return { key, name, ...finalize(s.sent, s.replies, s.interestedReplies, s.dealsWon, s.dollarsPaidCents) };
  };
  const steps = STEP_DEFS.map((def) => stepRow(def.key, def.label));
  const otherRaw = stepStats[OTHER_KEY];
  const otherActive = otherRaw.sent + otherRaw.replies + otherRaw.dealsWon + otherRaw.dollarsPaidCents > 0;
  const other = { ...stepRow(OTHER_KEY, OTHER_LABEL), active: otherActive };
  const topRows = otherActive ? steps.concat([other]) : steps;
  return {
    generatedAt: Number(now) || Date.now(),
    thresholds: { minSends: MIN_SENDS, bestReplyPct: BEST_REPLY_PCT, bestDollarsPerSendCents: BEST_DPS_CENTS, weakReplyBelowPct: WEAK_REPLY_BELOW_PCT },
    thresholdLine: THRESHOLD_LINE,
    rateLine: RATE_LINE,
    noteLine: NOTE_LINE,
    drafts: draftRows,
    steps,
    other,
    totals: { ...finalize(totals.sent, totals.replies, totals.interestedReplies, totals.dealsWon, totals.dollarsPaidCents), unlinked },
    topReplies: topText(topRows, 'replies', false),
    topMoney: topText(topRows, 'dollarsPaidCents', true),
  };
}

function keepWording(ws, draftId, now = Date.now()) {
  const draft = findDraft(ws, draftId);
  if (!draft) return { ok: false, error: 'That draft was not found.' };
  const rootId = draftRootId(ws, draft);
  const root = findDraft(ws, rootId) || draft;
  root.kept = true;
  root.keptAt = Number(now) || Date.now();
  root.dropped = false;
  root.droppedAt = 0;
  return { ok: true, draft: root, message: `Pinned "${clean(root.subject, 160) || root.id}" so new leads use this wording first.` };
}
function dropWording(ws, draftId, now = Date.now()) {
  const draft = findDraft(ws, draftId);
  if (!draft) return { ok: false, error: 'That draft was not found.' };
  const rootId = draftRootId(ws, draft);
  const root = findDraft(ws, rootId) || draft;
  root.dropped = true;
  root.droppedAt = Number(now) || Date.now();
  root.kept = false;
  root.keptAt = 0;
  return { ok: true, draft: root, message: `Dropped "${clean(root.subject, 160) || root.id}". Nothing was deleted; its numbers stay.` };
}
/** Picks the newest kept wording that is not dropped. Null means use the new draft's own wording. */
function pickWording(ws) {
  if (!ws || !Array.isArray(ws.drafts)) return null;
  const roots = ws.drafts.filter((d) => d && !d.followUp && !d.invoiceFollowUp && draftRootId(ws, d) === clean(d.id, 80));
  const kept = roots.filter((d) => d.kept && !d.dropped);
  if (!kept.length) return null;
  kept.sort((a, b) => (num(b.keptAt) - num(a.keptAt)) || String(b.id).localeCompare(String(a.id)));
  return kept[0];
}
function adaptLeadName(text, oldLead, newLead) {
  const oldName = clean(oldLead, 140);
  const newName = clean(newLead, 140);
  if (!oldName || !newName || oldName.toLowerCase() === newName.toLowerCase()) return String(text == null ? '' : text);
  const re = new RegExp(oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return String(text == null ? '' : text).replace(re, () => newName);
}
/** Wording a brand new lead gets first. Returns null when no wording is kept. */
function wordingForLead(ws, leadName) {
  const root = pickWording(ws);
  if (!root) return null;
  const newLead = clean(leadName, 140);
  return {
    draftId: clean(root.id, 80),
    lead: clean(root.lead, 140),
    subject: adaptLeadName(root.subject, root.lead, newLead),
    text: adaptLeadName(root.text, root.lead, newLead),
  };
}

module.exports = {
  MIN_SENDS, BEST_REPLY_PCT, BEST_DPS_CENTS, WEAK_REPLY_BELOW_PCT, LABEL_BEST, LABEL_STEADY, LABEL_WEAK, LABEL_NOT_ENOUGH,
  STEP_DEFS, OTHER_KEY, OTHER_LABEL, THRESHOLD_LINE, RATE_LINE, NOTE_LINE,
  findDraft, draftRootId, labelFor, finalize, performance, keepWording, dropWording, pickWording, wordingForLead, adaptLeadName, money,
};
