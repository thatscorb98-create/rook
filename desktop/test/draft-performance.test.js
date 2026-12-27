'use strict';
// Piece 54: follow-up and draft performance from the real event log only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Lrw = require('../src/lib/lrw');
const Performance = require('../src/lib/lrw-performance');
const Tools = require('../src/lib/lrw-tools');
const Metrics = require('../src/lib/lrw-metrics');

const T0 = Date.UTC(2026, 11, 27, 12, 0, 0);
const DRAFT_A = 'Hi Alpha, I saw your site. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';
const DRAFT_B = 'Hello Beta, your site could look sharper. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';
const OWN_DELTA = 'Hi Delta, this is my own wording. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';
const OWN_GAMMA = 'Hi Gamma, this is my own new wording. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';
const OWN_EPSILON = 'Hi Epsilon, this is my own wording. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';

function tmpDir(prefix = 'p54-') { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }
function draft(id, lead, extra = {}) {
  return { id, lead, to: `${String(lead).toLowerCase()}@example.com`, subject: `Your site for ${lead}`, text: DRAFT_A, status: 'pending', createdAt: T0, ...extra };
}
function ev(id, at, kind, name, extra = {}) {
  return { id, at, kind, name, bot: 'Rook', outcome: 'ok', ref: `${kind}:${id}`, ...extra };
}

// Known set: 14 sends, 3 replies (2 interested), 3 deals, $798.00 paid.
function knownWorkspace() {
  const drafts = [
    draft('d-a', 'Alpha', { kept: false }),
    draft('d-a2', 'Gamma2', { fromWording: 'd-a' }),
    draft('d-a3', 'Gamma3', { fromWording: 'd-a' }),
    draft('d-a4', 'Gamma4', { fromWording: 'd-a' }),
    draft('d-a5', 'Gamma5', { fromWording: 'd-a' }),
    draft('d-gamma', 'Gamma', { text: DRAFT_A }),
    draft('d-b', 'Beta'),
    draft('d-b2', 'Beta2', { fromWording: 'd-b' }),
    draft('d-b3', 'Beta3', { fromWording: 'd-b' }),
    draft('d-b4', 'Beta4', { fromWording: 'd-b' }),
    draft('d-b5', 'Beta5', { fromWording: 'd-b' }),
    draft('followup-alpha-1', 'Alpha', { followUp: true, followUpIndex: 1, text: 'Follow-up 1' }),
    draft('followup-alpha-2', 'Alpha', { followUp: true, followUpIndex: 2, text: 'Follow-up 2' }),
    draft('followup-gamma-1', 'Gamma', { followUp: true, followUpIndex: 1, text: 'Follow-up 1' }),
    draft('invoice-followup-alpha', 'Alpha', { invoiceFollowUp: true, dealId: 'deal-alpha', text: 'Invoice reminder' }),
  ];
  const events = [];
  const add = (at, kind, name, extra) => events.push(ev(`e${events.length + 1}`, T0 + at * 1000, kind, name, extra));
  // A wording: Alpha first send + reply, then follow-up 1. Gamma2 first send + reply + deal + paid.
  add(1, 'email_sent', 'Alpha', { ref: 'draft:d-a:send' });
  add(2, 'reply_received', 'Alpha', { sorter: 'interested' });
  add(3, 'follow_up_sent', 'Alpha', { ref: 'draft:followup-alpha-1:send' });
  add(4, 'deal_won', 'Alpha', { amountCents: 34900 });
  add(5, 'invoice_paid', 'Alpha', { amountCents: 34900 });
  add(6, 'follow_up_sent', 'Alpha', { ref: 'draft:followup-alpha-2:send' });
  add(7, 'reply_received', 'Alpha', { sorter: 'no' });
  add(8, 'follow_up_sent', 'Alpha', { ref: 'draft:invoice-followup-alpha:send' });
  add(10, 'email_sent', 'Gamma2', { ref: 'draft:d-a2:send' });
  add(11, 'email_sent', 'Gamma3', { ref: 'draft:d-a3:send' });
  add(12, 'email_sent', 'Gamma4', { ref: 'draft:d-a4:send' });
  add(13, 'message_sent', 'Gamma5', { ref: 'draft:d-a5:send' });
  add(20, 'reply_received', 'Gamma2', { sorter: 'interested' });
  add(21, 'deal_won', 'Gamma2', { amountCents: 34900 });
  add(22, 'invoice_paid', 'Gamma2', { amountCents: 34900 });
  // B wording: 5 first sends, no replies, no money.
  for (let i = 0; i < 5; i += 1) add(30 + i, i === 4 ? 'message_sent' : 'email_sent', i === 0 ? 'Beta' : `Beta${i + 1}`, { ref: `draft:${i === 0 ? 'd-b' : `d-b${i + 1}`}:send` });
  // Gamma has its own first wording; its follow-up step 1 gets a deal and money.
  add(40, 'email_sent', 'Gamma', { ref: 'draft:d-gamma:send' });
  add(41, 'follow_up_sent', 'Gamma', { ref: 'draft:followup-gamma-1:send' });
  add(42, 'deal_won', 'Gamma', { amountCents: 10000 });
  add(43, 'invoice_paid', 'Gamma', { amountCents: 10000 });
  return { drafts, events };
}

function statsOf(o) {
  return {
    sent: o.sent,
    replies: o.replies,
    interestedReplies: o.interestedReplies,
    dealsWon: o.dealsWon,
    dollarsPaidCents: o.dollarsPaidCents,
    replyRatePct: o.replyRatePct,
    closeRatePct: o.closeRatePct,
    dollarsPerSendCents: o.dollarsPerSendCents,
    label: o.label,
  };
}

test('numbers per draft and per follow-up step match a known set of events exactly', () => {
  const ws = knownWorkspace();
  const p = Performance.performance(ws, T0 + 100000);
  const byId = Object.fromEntries(p.drafts.map((d) => [d.draftId, d]));
  // A wording (root d-a): 5 sends, 2 interested replies, 1 deal, $349.00 paid.
  assert.deepEqual(statsOf(byId['d-a']), {
    sent: 5, replies: 2, interestedReplies: 2, dealsWon: 1, dollarsPaidCents: 34900,
    replyRatePct: 40, closeRatePct: 50, dollarsPerSendCents: 6980, label: 'Best so far',
  });
  // B wording: 5 sends, 0 replies, no money.
  assert.deepEqual(statsOf(byId['d-b']), {
    sent: 5, replies: 0, interestedReplies: 0, dealsWon: 0, dollarsPaidCents: 0,
    replyRatePct: 0, closeRatePct: null, dollarsPerSendCents: 0, label: 'Weak — replace it',
  });
  // Copies share the root wording numbers and show the draft count.
  assert.equal(byId['d-a2'].rootId, 'd-a');
  assert.equal(byId['d-a2'].isCopy, true);
  assert.equal(byId['d-a2'].draftCount, 5);
  assert.equal(byId['d-a2'].sent, 5);
  // Step 1: 2 sends, 2 deals, $449.00 paid. Step 2: 1 send, 1 reply, no money.
  assert.deepEqual(statsOf(p.steps[0]), {
    sent: 11, replies: 2, interestedReplies: 2, dealsWon: 1, dollarsPaidCents: 34900,
    replyRatePct: 18.2, closeRatePct: 50, dollarsPerSendCents: 3173, label: 'Steady',
  });
  assert.deepEqual(statsOf(p.steps[1]), {
    sent: 2, replies: 0, interestedReplies: 0, dealsWon: 2, dollarsPaidCents: 44900,
    replyRatePct: 0, closeRatePct: null, dollarsPerSendCents: 22450, label: 'Not enough sends yet',
  });
  assert.deepEqual(statsOf(p.steps[2]), {
    sent: 1, replies: 1, interestedReplies: 0, dealsWon: 0, dollarsPaidCents: 0,
    replyRatePct: 100, closeRatePct: 0, dollarsPerSendCents: 0, label: 'Not enough sends yet',
  });
  // Invoice reminder is its own bucket, shown only when active, and included in totals.
  assert.equal(p.other.active, true);
  assert.equal(p.other.name, 'Invoice reminder');
  assert.equal(p.other.label, 'Not enough sends yet');
  assert.equal(p.other.sent, 1);
  assert.deepEqual({
    sent: p.totals.sent, replies: p.totals.replies, interestedReplies: p.totals.interestedReplies,
    dealsWon: p.totals.dealsWon, dollarsPaidCents: p.totals.dollarsPaidCents,
  }, { sent: 15, replies: 3, interestedReplies: 2, dealsWon: 3, dollarsPaidCents: 79800 });
  assert.equal(p.topReplies, 'First send (2 replies)');
  assert.equal(p.topMoney, 'Step 1 ($449.00)');
  // Invoice reminder and follow-up cards carry their own numbers.
  assert.equal(byId['followup-alpha-1'].sent, 1);
  assert.equal(byId['followup-alpha-1'].dealsWon, 1);
  assert.equal(byId['followup-alpha-1'].dollarsPaidCents, 34900);
  assert.equal(byId['invoice-followup-alpha'].sent, 1);
});

test('labels are right at the stated thresholds and just below and above them', () => {
  const L = Performance.labelFor;
  // Cutoff: 4 sends is too few even with perfect replies and money; 5 sends is enough.
  assert.equal(L({ sent: 4, replies: 4, dollarsPaidCents: 100000 }), 'Not enough sends yet');
  assert.equal(L({ sent: 5, replies: 1, dollarsPaidCents: 5000 }), 'Best so far');
  // Best so far: reply rate 20% AND dollars per send $10.00, exactly.
  assert.equal(L({ sent: 5, replies: 1, dollarsPaidCents: 5000 }), 'Best so far');
  assert.equal(L({ sent: 5, replies: 1, dollarsPaidCents: 4999 }), 'Steady', 'one cent under $10 per send');
  assert.equal(L({ sent: 5, replies: 1, dollarsPaidCents: 5000 }), 'Best so far', '$10 per send exact');
  assert.equal(L({ sent: 5, replies: 1, dollarsPaidCents: 5001 }), 'Best so far', 'one cent over $10 per send');
  assert.equal(L({ sent: 6, replies: 1, dollarsPaidCents: 6000 }), 'Steady', '16.7% reply rate, below 20%');
  assert.equal(L({ sent: 10, replies: 1, dollarsPaidCents: 10000 }), 'Steady', '10% reply rate, below 20%');
  assert.equal(L({ sent: 10, replies: 2, dollarsPaidCents: 10000 }), 'Best so far', '20% reply rate exact');
  assert.equal(L({ sent: 10, replies: 3, dollarsPaidCents: 10000 }), 'Best so far', '30% reply rate, above 20%');
  // Weak: reply rate under 10% AND no dollars paid.
  assert.equal(L({ sent: 5, replies: 0, dollarsPaidCents: 0 }), 'Weak — replace it', '0% and no money');
  assert.equal(L({ sent: 10, replies: 0, dollarsPaidCents: 0 }), 'Weak — replace it');
  assert.equal(L({ sent: 11, replies: 1, dollarsPaidCents: 0 }), 'Weak — replace it', '9.1%, just under 10%');
  assert.equal(L({ sent: 10, replies: 1, dollarsPaidCents: 0 }), 'Steady', '10% exact is not weak');
  assert.equal(L({ sent: 9, replies: 1, dollarsPaidCents: 0 }), 'Steady', '11.1%, just over 10%');
  assert.equal(L({ sent: 11, replies: 1, dollarsPaidCents: 100 }), 'Steady', 'under 10% but money paid');
  assert.equal(L({ sent: 5, replies: 0, dollarsPaidCents: 5000 }), 'Steady', 'no replies but money paid');
});

test('Not enough sends yet shows at the real 5-send cutoff on a draft card', () => {
  for (const [n, expected] of [[4, 'Not enough sends yet'], [5, 'Weak — replace it']]) {
    const drafts = [draft('d-x', 'Xavier')];
    const events = [];
    for (let i = 0; i < n; i += 1) {
      // Real send events name the lead; add real leads only where needed for the number count.
      events.push(ev(`s${i}`, T0 + i * 1000 + 1, 'email_sent', 'Xavier', { ref: 'draft:d-x:send' }));
    }
    const p = Performance.performance({ drafts, events }, T0 + 100000);
    assert.equal(p.drafts[0].sent, n);
    assert.equal(p.drafts[0].label, expected);
    assert.equal(p.noteLine, Performance.NOTE_LINE);
  }
});

test('keep and drop change which wording new leads get, keep history and keep their numbers', async () => {
  const dir = tmpDir();
  const store = new Lrw.LrwWorkspace({ dir });
  const runner = {
    lrw: store,
    memory: { isIncognito: () => false },
    ownEmail: { ensureInbox: async () => ({ ok: true, address: 'rook@example.com' }), sendLimitError: () => '' },
    approve: async () => true,
  };
  const saveLead = async (name) => {
    const r = await Tools.run(runner, 'lrw_save_lead', { name, url: `https://${name.toLowerCase()}.example`, gap: 'no site', service: 'Website' });
    assert.equal(r.ok, true, r.text);
  };
  const saveDraft = async (lead, subject, text) => {
    const r = await Tools.run(runner, 'lrw_save_draft', { lead, to: `${lead.toLowerCase()}@example.com`, subject, text });
    assert.equal(r.ok, true, r.text);
    const ds = store.load().drafts;
    return ds[ds.length - 1];
  };
  await saveLead('Alpha');
  const a = await saveDraft('Alpha', 'Your site for Alpha', DRAFT_A);
  await saveLead('Beta');
  const b = await saveDraft('Beta', 'Your site for Beta', DRAFT_B);
  const wsBefore = store.load();
  const countsBefore = { drafts: wsBefore.drafts.length, events: wsBefore.events.length };

  // Keep A. A new lead gets A's wording adapted to its name, not the supplied wording.
  const wsKeepA = store.load();
  const keepA = Performance.keepWording(wsKeepA, a.id, T0 + 5000);
  assert.equal(keepA.ok, true);
  store.save(wsKeepA);
  await saveLead('Gamma');
  const g = await saveDraft('Gamma', 'Gamma own subject', OWN_GAMMA);
  assert.equal(g.subject, 'Your site for Gamma');
  assert.match(g.text, /^Hi Gamma, I saw your site\./);
  assert.doesNotMatch(g.text, /my own new wording/);
  assert.equal(g.fromWording, a.id);

  // Drop A. New leads get their own wording again; history and numbers stay.
  const wsDropA = store.load();
  const dropA = Performance.dropWording(wsDropA, a.id, T0 + 6000);
  assert.equal(dropA.ok, true);
  store.save(wsDropA);
  const wsAfterDrop = store.load();
  const aRoot = wsAfterDrop.drafts.find((d) => d.id === a.id);
  assert.equal(aRoot.dropped, true);
  assert.equal(aRoot.kept, false);
  assert.equal(Performance.wordingForLead(wsAfterDrop, 'Delta'), null);
  await saveLead('Delta');
  const delta = await saveDraft('Delta', 'Delta own subject', OWN_DELTA);
  assert.equal(delta.subject, 'Delta own subject');
  assert.equal(delta.text, OWN_DELTA);
  assert.equal(delta.fromWording, '');

  // Keep B. New leads get B's wording adapted; B is used first.
  const wsKeepB = store.load();
  assert.equal(Performance.keepWording(wsKeepB, b.id, T0 + 7000).ok, true);
  store.save(wsKeepB);
  const wsAfterKeepB = store.load();
  assert.equal(wsAfterKeepB.drafts.length, countsBefore.drafts + 2, 'only the two new lead drafts were added');
  assert.equal(wsAfterKeepB.events.filter((e) => e.kind === 'email_sent' || e.kind === 'reply_received' || e.kind === 'deal_won' || e.kind === 'invoice_paid').length, 0);
  await saveLead('Epsilon');
  const eps = await saveDraft('Epsilon', 'Epsilon own subject', OWN_EPSILON);
  assert.equal(eps.subject, 'Your site for Epsilon');
  assert.match(eps.text, /^Hello Epsilon, your site could look sharper\./);
  assert.equal(eps.fromWording, b.id);

  // Dropping B falls back to supplied wording; nothing is deleted and event counts do not change.
  const wsBeforeDropB = store.load();
  const perfBeforeDrop = Performance.performance(wsBeforeDropB, T0 + 9000);
  const wsDropB = store.load();
  assert.equal(Performance.dropWording(wsDropB, b.id, T0 + 8000).ok, true);
  store.save(wsDropB);
  const wsFinal = store.load();
  assert.equal(wsFinal.drafts.length, countsBefore.drafts + 3, 'all drafts kept after drop');
  assert.equal(wsFinal.events.length, wsBeforeDropB.events.length, 'drop deletes no events');
  assert.deepEqual(Performance.performance(wsFinal, T0 + 9000).drafts.map(statsOf), perfBeforeDrop.drafts.map(statsOf), 'drop changes no numbers');
  assert.equal(wsFinal.events.filter((e) => e.kind === 'email_sent').length, 0);
  assert.equal(Performance.wordingForLead(wsFinal, 'Zeta'), null);
});

test('keeping two wordings uses the newest kept one, and dropping it falls back to the other kept one', () => {
  const ws = { drafts: [draft('d-a', 'Alpha', { kept: true, keptAt: 100 }), draft('d-b', 'Beta', { kept: true, keptAt: 200 })], events: [] };
  assert.equal(Performance.wordingForLead(ws, 'New Lead').draftId, 'd-b');
  Performance.dropWording(ws, 'd-b', 300);
  assert.equal(Performance.wordingForLead(ws, 'New Lead').draftId, 'd-a');
  Performance.keepWording(ws, 'd-b', 400);
  assert.equal(Performance.wordingForLead(ws, 'New Lead').draftId, 'd-b');
  assert.equal(ws.drafts.find((d) => d.id === 'd-b').dropped, false);
});

test('dashboard numbers still agree with the performance card totals', () => {
  const ws = Lrw.normalize(knownWorkspace());
  const now = T0 + 100000;
  const perf = Performance.performance(ws, now);
  const dash = Metrics.computeLrwMetrics(ws, '7d', now);
  assert.equal(perf.totals.sent, dash.top.messagesAndEmailsSent);
  assert.equal(perf.totals.replies, dash.top.replies);
  assert.equal(perf.totals.interestedReplies, dash.top.interestedReplies);
  assert.equal(perf.totals.dealsWon, dash.top.dealsWon);
  assert.equal(perf.totals.dollarsPaidCents, dash.top.dollarsPaidCents);
  assert.equal(perf.totals.sent, 15);
  assert.equal(perf.totals.replies, 3);
  assert.equal(perf.totals.interestedReplies, 2);
  assert.equal(perf.totals.dealsWon, 3);
  assert.equal(perf.totals.dollarsPaidCents, 79800);
  assert.equal(dash.top.replies, 3);
  assert.match(perf.thresholdLine, /fewer than 5 sends/);
  assert.match(perf.thresholdLine, /20%/);
  assert.match(perf.thresholdLine, /\$10\.00/);
  assert.match(perf.thresholdLine, /under 10%/);
});

test('replies before any send are counted in totals and shown as not linked, not on a draft or step', () => {
  const ws = {
    drafts: [draft('d-a', 'Alpha')],
    events: [
      ev('r1', T0 + 1000, 'reply_received', 'Walk In', { sorter: 'interested' }),
      ev('s1', T0 + 2000, 'email_sent', 'Alpha', { ref: 'draft:d-a:send' }),
      ev('d1', T0 + 3000, 'deal_won', 'Walk In', { amountCents: 5000 }),
    ],
  };
  const p = Performance.performance(ws, T0 + 10000);
  assert.equal(p.totals.replies, 1);
  assert.equal(p.totals.interestedReplies, 1);
  assert.equal(p.totals.dealsWon, 1);
  assert.equal(p.totals.dollarsPaidCents, 0);
  assert.equal(p.totals.unlinked.replies, 1);
  assert.equal(p.totals.unlinked.interestedReplies, 1);
  assert.equal(p.totals.unlinked.dealsWon, 1);
  assert.equal(p.drafts[0].replies, 0);
  assert.equal(p.steps[0].replies, 0);
  assert.equal(p.steps[0].dealsWon, 0);
});
