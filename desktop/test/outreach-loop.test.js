'use strict';
// Piece 51: approved outreach sends, follow-up scheduling, reply sorter and events.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Lrw = require('../src/lib/lrw');
const Outreach = require('../src/lib/lrw-outreach');
const Tools = require('../src/lib/lrw-tools');
const Metrics = require('../src/lib/lrw-metrics');
const Memory = require('../src/lib/memory');
const Nav = require('../src/lib/nav');
const BotTemplates = require('../src/lib/bot-templates');

const T0 = Date.UTC(2026, 11, 27, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const DRAFT_TEXT = 'Hi Alpha, I saw your site. A one-page site is $349 one time. If you would rather not hear from me, reply stop and I will not write again.';

function tmpDir(prefix = 'p51-') { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }

function makeEnv({ autoFollowUp = false, failSend = () => false, approve = async () => true } = {}) {
  const dir = tmpDir();
  const store = new Lrw.LrwWorkspace({ dir });
  const sent = [];
  const approvals = [];
  const ownEmail = {
    ensureInbox: async () => ({ ok: true, address: 'rook@example.com' }),
    sendLimitError: () => '',
    sendEmail: async (to, subject, text) => {
      if (failSend()) return { ok: false, error: 'SMTP down. The draft stays waiting.' };
      sent.push({ to, subject, text });
      return { ok: true, address: 'rook@example.com', messageId: 'm-' + sent.length };
    },
  };
  const runner = {
    lrw: store, memory: { isIncognito: () => false }, ownEmail,
    approve: async (d) => { approvals.push(d); return approve(d); },
    autoFollowUp: () => autoFollowUp,
  };
  return { dir, store, sent, approvals, ownEmail, runner };
}

async function seedDraft(runner, lead = 'Alpha', to = 'ada@example.com', extra = {}) {
  let r = await Tools.run(runner, 'lrw_save_lead', { name: lead, url: `https://${lead.toLowerCase()}.example`, gap: 'no site', service: 'Website' });
  assert.equal(r.ok, true);
  r = await Tools.run(runner, 'lrw_save_draft', { lead, to, subject: `Your site for ${lead}`, text: DRAFT_TEXT, ...extra });
  assert.equal(r.ok, true);
  return runner.lrw.load().drafts[runner.lrw.load().drafts.length - 1];
}

test('approval sends an approved draft exactly once and starts the 3-day loop', async () => {
  const e = makeEnv();
  const draft = await seedDraft(e.runner);
  const r1 = await Tools.run(e.runner, 'lrw_send_draft', { id: draft.id });
  assert.equal(r1.ok, true);
  assert.equal(e.sent.length, 1);
  assert.equal(e.approvals.length, 1);
  assert.equal(e.approvals[0].action, 'lrw_send_draft');
  let ws = e.store.load();
  assert.equal(ws.drafts.find((d) => d.id === draft.id).status, 'sent');
  assert.equal(ws.events.filter((x) => x.kind === 'email_sent').length, 1);
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_scheduled').length, 1);
  const lead = Outreach.findLead(ws, 'Alpha');
  assert.equal(lead.followUpState, 'active');
  assert.equal(lead.followUpCount, 0);
  assert.equal(lead.nextFollowUpAt, ws.events.find((x) => x.kind === 'email_sent').at + 3 * DAY);

  const r2 = await Tools.run(e.runner, 'lrw_send_draft', { id: draft.id });
  assert.equal(r2.ok, true);
  assert.match(r2.text, /already sent/i);
  assert.equal(e.sent.length, 1, 'repeated send must not call email again');
  assert.equal(e.approvals.length, 1, 'repeated send must not ask again');
  ws = e.store.load();
  assert.equal(ws.events.filter((x) => x.kind === 'email_sent').length, 1, 'repeated send must not write a second event');
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_scheduled').length, 1);
});

test('denied approval and failed send leave the draft waiting with no sent event', async () => {
  let yes = false;
  let fail = false;
  const e = makeEnv({ approve: async () => yes, failSend: () => fail });
  const draft = await seedDraft(e.runner);
  let r = await Tools.run(e.runner, 'lrw_send_draft', { id: draft.id });
  assert.equal(r.ok, false);
  assert.match(r.text, /Denied/);
  assert.equal(e.sent.length, 0);
  let ws = e.store.load();
  assert.equal(ws.drafts.find((d) => d.id === draft.id).status, 'pending');
  assert.equal(ws.events.filter((x) => x.kind === 'email_sent').length, 0);

  yes = true; fail = true;
  r = await Tools.run(e.runner, 'lrw_send_draft', { id: draft.id });
  assert.equal(r.ok, false);
  assert.match(r.text, /SMTP down/);
  assert.equal(e.sent.length, 0);
  ws = e.store.load();
  assert.equal(ws.drafts.find((d) => d.id === draft.id).status, 'pending');
  assert.match(ws.drafts.find((d) => d.id === draft.id).lastError, /SMTP down/);
  assert.equal(ws.events.filter((x) => x.kind === 'email_sent').length, 0);
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_scheduled').length, 0);

  fail = false;
  r = await Tools.run(e.runner, 'lrw_send_draft', { id: draft.id });
  assert.equal(r.ok, true);
  assert.equal(e.sent.length, 1);
  ws = e.store.load();
  assert.equal(ws.events.filter((x) => x.kind === 'email_sent').length, 1);
});

test('no message route stays waiting and writes no sent event', async () => {
  const e = makeEnv();
  const draft = await seedDraft(e.runner, 'Phone Only', '', { contact_route: '216-555-0100', contact_type: 'phone' });
  const r = await Tools.run(e.runner, 'lrw_send_draft', { id: draft.id });
  assert.equal(r.ok, false);
  assert.match(r.text, /No message route is wired for the phone channel yet\. Nothing was sent\. The draft stays waiting\./);
  assert.equal(e.sent.length, 0);
  assert.equal(e.approvals.length, 0);
  const ws = e.store.load();
  assert.equal(ws.drafts.find((d) => d.id === draft.id).status, 'pending');
  assert.equal(ws.events.filter((x) => x.kind === 'message_sent' || x.kind === 'email_sent').length, 0);
});

test('schedule gaps are 3 days then 7 days then stop; pause and stop are one tap', () => {
  const ws = Lrw.defaultWorkspace(T0);
  ws.leads.push({ name: 'Alpha', id: 'lead-alpha', service: 'Website' });
  const lead = ws.leads[0];
  const draft = { id: 'draft-1', lead: 'Alpha', to: 'ada@example.com', subject: 'Your site', text: DRAFT_TEXT, status: 'pending' };
  ws.drafts.push(draft);
  Outreach.recordInitialSend(ws, draft, 'rook@example.com', T0);
  assert.equal(lead.lastSendAt, T0);
  assert.equal(lead.nextFollowUpAt, T0 + 3 * DAY);
  assert.equal(lead.followUpCount, 0);
  assert.equal(Outreach.isDue(lead, T0 + 3 * DAY - 1), false);
  assert.equal(Outreach.isDue(lead, T0 + 3 * DAY), true);

  const original = draft;
  const fu1 = Outreach.ensureFollowUpDraft(ws, lead, original, 1, T0 + 3 * DAY);
  Outreach.recordFollowUpSent(ws, lead, fu1, 'rook@example.com', T0 + 3 * DAY);
  assert.equal(lead.followUpCount, 1);
  assert.equal(lead.lastSendAt, T0 + 3 * DAY);
  assert.equal(lead.nextFollowUpAt, T0 + 10 * DAY);
  assert.equal(lead.followUpState, 'active');
  assert.equal(Outreach.isDue(lead, T0 + 10 * DAY - 1), false);
  assert.equal(Outreach.isDue(lead, T0 + 10 * DAY), true);

  const fu2 = Outreach.ensureFollowUpDraft(ws, lead, original, 2, T0 + 10 * DAY);
  Outreach.recordFollowUpSent(ws, lead, fu2, 'rook@example.com', T0 + 10 * DAY);
  assert.equal(lead.followUpCount, 2);
  assert.equal(lead.nextFollowUpAt, 0);
  assert.equal(lead.followUpState, 'stopped');
  assert.equal(lead.followUpStopReason, 'two follow-ups sent');
  assert.equal(Outreach.isDue(lead, T0 + 90 * DAY), false);
  assert.equal(ws.events.filter((e) => e.kind === 'follow_up_scheduled').length, 2);
  assert.equal(ws.events.filter((e) => e.kind === 'follow_up_sent').length, 2);
  assert.equal(ws.events.filter((e) => e.kind === 'follow_up_stopped').length, 1);
  assert.equal(ws.events.filter((e) => e.kind === 'follow_up_sent').map((e) => e.ref).filter((v, i, a) => a.indexOf(v) === i).length, 2);

  // Pause and stop on a separate DRAFT-level send, and no double event on repeat.
  const ws2 = Lrw.defaultWorkspace(T0);
  ws2.leads.push({ name: 'Beta', id: 'lead-beta' });
  const lead2 = ws2.leads[0];
  const d2 = { id: 'd2', lead: 'Beta', to: 'b@example.com', subject: 'Hi', text: DRAFT_TEXT };
  ws2.drafts.push(d2);
  Outreach.recordInitialSend(ws2, d2, 'rook@example.com', T0);
  assert.ok(Outreach.pause(ws2, lead2, T0 + 100));
  assert.equal(lead2.followUpState, 'paused');
  assert.equal(Outreach.isDue(lead2, T0 + 4 * DAY), false);
  assert.equal(Outreach.pause(ws2, lead2, T0 + 101), null, 'repeated pause must not write another event');
  assert.ok(Outreach.resume(ws2, lead2, T0 + 200));
  assert.equal(lead2.followUpState, 'active');
  assert.equal(Outreach.isDue(lead2, T0 + 3 * DAY), true);
  assert.ok(Outreach.stop(ws2, lead2, T0 + 300));
  assert.equal(lead2.followUpState, 'stopped');
  assert.equal(lead2.nextFollowUpAt, 0);
  assert.equal(Outreach.stop(ws2, lead2, T0 + 301), null, 'repeated stop must not write another event');
  assert.equal(ws2.events.filter((e) => e.kind === 'follow_up_stopped').length, 2);
});

test('reply sorter stores result and stops only interested and no; unclear keeps loop and flags a person', async () => {
  const e = makeEnv();
  const names = ['Interested', 'No', 'NotNow', 'Unclear'];
  for (const name of names) {
    const d = await seedDraft(e.runner, name, `${name.toLowerCase()}@example.com`);
    const r = await Tools.run(e.runner, 'lrw_send_draft', { id: d.id });
    assert.equal(r.ok, true);
  }
  const sorters = { Interested: 'interested', No: 'no', NotNow: 'not_now', Unclear: 'unclear' };
  for (const [name, sorter] of Object.entries(sorters)) {
    const r = await Tools.run(e.runner, 'lrw_log_event', { kind: 'reply_received', name, sorter });
    assert.equal(r.ok, true);
  }
  let ws = e.store.load();
  const get = (n) => Outreach.findLead(ws, n);
  assert.equal(get('Interested').sorter, 'interested');
  assert.equal(get('Interested').followUpState, 'stopped');
  assert.equal(get('Interested').nextFollowUpAt, 0);
  assert.equal(get('No').sorter, 'no');
  assert.equal(get('No').followUpState, 'stopped');
  assert.equal(get('No').nextFollowUpAt, 0);
  assert.equal(get('NotNow').sorter, 'not_now');
  assert.equal(get('NotNow').followUpState, 'active');
  assert.ok(get('NotNow').nextFollowUpAt > 0);
  assert.equal(get('NotNow').needsPerson, false);
  assert.equal(get('Unclear').sorter, 'unclear');
  assert.equal(get('Unclear').followUpState, 'active');
  assert.ok(get('Unclear').nextFollowUpAt > 0);
  assert.equal(get('Unclear').needsPerson, true);

  assert.equal(ws.events.filter((x) => x.kind === 'reply_received' && x.sorter === 'unclear').length, 1);
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_stopped' && x.name === 'Interested').length, 1);
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_stopped' && x.name === 'No').length, 1);
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_stopped' && x.name === 'NotNow').length, 0);
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_stopped' && x.name === 'Unclear').length, 0);
  // Repeated identical reply does not double the stop event.
  await Tools.run(e.runner, 'lrw_log_event', { kind: 'reply_received', name: 'Interested', sorter: 'interested' });
  ws = e.store.load();
  assert.equal(ws.events.filter((x) => x.kind === 'follow_up_stopped' && x.name === 'Interested').length, 1);
});

test('auto-send follow-ups is off by default; due follow-up asks unless the bot setting is on', async () => {
  // Bot defaults are off in memory, nav and templates.
  assert.equal(Memory.ROOK_BOT.followUpAutoSend, false);
  assert.equal(Nav.newBotRecord([], 'Test', 'Job').followUpAutoSend, false);
  assert.equal(BotTemplates.duplicate({ name: 'A', autoReview: 'off' }, []).followUpAutoSend, false);

  for (const auto of [false, true]) {
    const e = makeEnv({ autoFollowUp: auto });
    const draft = await seedDraft(e.runner);
    assert.equal((await Tools.run(e.runner, 'lrw_send_draft', { id: draft.id })).ok, true);
    let ws = e.store.load();
    const lead = Outreach.findLead(ws, 'Alpha');
    const due = Date.now() - 1000;
    await e.store.update((w) => { Outreach.findLead(w, 'Alpha').nextFollowUpAt = due; });
    const beforeApprovals = e.approvals.length;
    const r = await Tools.run(e.runner, 'lrw_send_follow_up', { lead: 'Alpha' });
    assert.equal(r.ok, true, r.text);
    assert.equal(e.approvals.length, beforeApprovals + (auto ? 0 : 1), auto ? 'auto-send on must not ask' : 'auto-send off must ask');
    ws = e.store.load();
    assert.equal(Outreach.findLead(ws, 'Alpha').followUpCount, 1);
    assert.equal(ws.events.filter((x) => x.kind === 'follow_up_sent').length, 1);
    assert.equal(e.sent.length, 2);
    const fuEvent = ws.events.find((x) => x.kind === 'follow_up_sent');
    assert.match(fuEvent.ref, /^draft:followup-lead-.*-1:send$/);
    const fuDraftId = fuEvent.ref.slice('draft:'.length, -':send'.length);
    assert.equal(ws.drafts.find((d) => d.id === fuDraftId).status, 'sent');
    // Not due yet: no second send. Sending the same sent follow-up draft again is also refused.
    const early = await Tools.run(e.runner, 'lrw_send_follow_up', { lead: 'Alpha' });
    assert.equal(early.ok, false);
    assert.match(early.text, /No follow-up is due/);
    assert.equal(e.sent.length, 2);
    const same = await Tools.run(e.runner, 'lrw_send_draft', { id: fuDraftId });
    assert.equal(same.ok, true);
    assert.match(same.text, /already sent/i);
    assert.equal(e.sent.length, 2);
    assert.equal(e.store.load().events.filter((x) => x.kind === 'follow_up_sent').length, 1);
  }
});

test('Abliterated refuses sends and reads/writes nothing', async () => {
  const e = makeEnv();
  const draft = await seedDraft(e.runner);
  const off = { ...e.runner, memory: { isIncognito: () => true }, lrw: new Lrw.LrwWorkspace({ dir: tmpDir(), incognito: () => true }) };
  let r = await Tools.run(off, 'lrw_send_draft', { id: draft.id });
  assert.equal(r.ok, false);
  assert.match(r.text, /Abliterated/);
  r = await Tools.run(off, 'lrw_send_follow_up', { lead: 'Alpha' });
  assert.equal(r.ok, false);
  assert.match(r.text, /Abliterated/);
  assert.equal(e.sent.length, 0);
  assert.equal(off.lrw.load(), null);
});

test('dashboard picks up the new follow-up events from the same event log', async () => {
  const e = makeEnv({ autoFollowUp: true });
  const draft = await seedDraft(e.runner);
  assert.equal((await Tools.run(e.runner, 'lrw_send_draft', { id: draft.id })).ok, true);
  await e.store.update((w) => { Outreach.findLead(w, 'Alpha').nextFollowUpAt = Date.now() - 1000; });
  assert.equal((await Tools.run(e.runner, 'lrw_send_follow_up', { lead: 'Alpha' })).ok, true);
  await e.store.update((w) => { Outreach.findLead(w, 'Alpha').nextFollowUpAt = Date.now() - 1000; });
  assert.equal((await Tools.run(e.runner, 'lrw_send_follow_up', { lead: 'Alpha' })).ok, true);
  assert.equal((await Tools.run(e.runner, 'lrw_log_event', { kind: 'reply_received', name: 'Alpha', sorter: 'unclear' })).ok, true);
  const ws = e.store.load();
  const now = Date.now() + 1000;
  const m = Metrics.computeLrwMetrics(ws, '7d', now);
  assert.equal(m.empty, false);
  assert.equal(m.eventsTotal, ws.events.length);
  assert.equal(m.top.messagesAndEmailsSent, 3, 'initial email plus two follow-ups');
  assert.equal(m.top.replies, 1);
  assert.equal(m.top.interestedReplies, 0);
  assert.ok(m.top.messagesAndEmailsSent >= 3);
  assert.equal(m.graphs[1].series[1].total, 3);
  assert.equal(m.currentActions, ws.events.length);
  for (const kind of ['email_sent', 'follow_up_sent', 'follow_up_scheduled', 'follow_up_stopped', 'reply_received']) {
    assert.ok(ws.events.some((x) => x.kind === kind), `missing ${kind}`);
  }
});
