'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const Files = require('../src/lib/files');
const Tools = require('../src/lib/tools');
const Drafts = require('../src/lib/drafts');
const Sync = require('../src/lib/sync');

function makeEnv(t, extra = {}) {
  const store = new M.MemoryFile(t.userData);
  let sid = 0;
  const memory = new M.MemoryService(store, { incognito: () => !!extra.incognito, activeSessionId: () => sid, clock: extra.clock || (() => Date.now()) });
  if (!extra.incognito) sid = memory.createSession(1, 'New chat').id;
  const files = new Files.FileStore({ docsDir: t.docs, tempDir: t.temp, incognito: () => !!extra.incognito });
  let approveCalls = 0;
  let preCalls = 0;
  let connCalls = 0;
  const saved = [];
  const connections = extra.connections || {
    runTool: async () => { connCalls += 1; return { ok: true, text: 'Sent the Slack message.' }; },
  };
  const runner = new Tools.ToolRunner({
    memory,
    files,
    readers: {},
    keys: { gemini: '', nvidia: '', kitani: '', agentmail: '', stripeRestricted: '', stripeWebhook: '', tavily: '' },
    approve: async () => { approveCalls += 1; return true; },
    connections,
    onDraftCard: (card) => { saved.push(card); return memory.saveDraftCard(card, { force: true }); },
    draftBotId: 1,
    draftSessionId: sid,
    ...extra.runner,
  });
  runner.preApproval = async () => { preCalls += 1; return { needs: true, details: { action: 'should not run' } }; };
  return { store, memory, files, runner, sid, saved, connections, counts: () => ({ approveCalls, preCalls, connCalls }) };
}

test('piece 81 cards are created for email, Slack and calendar with real recipient and body', async () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t);
    const email = await e.runner.run({ name: 'gmail_send', args: { to: 'michael@mareinandbradley.com', subject: 'Friday update', body: 'Here is the full update.\nLine two.' } });
    const slack = await e.runner.run({ name: 'slack_send', args: { channel: 'general', text: 'The build is green.' } });
    const cal = await e.runner.run({ name: 'calendar_create', args: { title: 'Dentist', start: '2026-12-25 09:00', end: '2026-12-25 10:00', location: 'Main Street', description: 'Bring the form.' } });
    for (const r of [email, slack, cal]) {
      assert.equal(r.ok, false);
      assert.equal(r.text, Drafts.WAITING_LINE);
      assert.equal(r.draftCard.status, 'draft');
    }
    assert.equal(email.draftCard.kind, 'email');
    assert.equal(email.draftCard.target, 'michael@mareinandbradley.com');
    assert.equal(email.draftCard.subject, 'Friday update');
    assert.equal(email.draftCard.body, 'Here is the full update.\nLine two.');
    assert.equal(slack.draftCard.kind, 'slack');
    assert.equal(slack.draftCard.target, '#general');
    assert.equal(slack.draftCard.body, 'The build is green.');
    assert.equal(cal.draftCard.kind, 'calendar');
    assert.equal(cal.draftCard.target, '2026-12-25 09:00 to 2026-12-25 10:00');
    assert.equal(cal.draftCard.subject, 'Dentist');
    assert.equal(cal.draftCard.body, 'Bring the form.');
    assert.equal(e.memory.draftCards(e.sid, 1).length, 3);
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
    assert.match(app, /draft-target/);
    assert.match(app, /draft-subject/);
    assert.match(app, /draft-body/);
    assert.match(app, /draft-send/);
    assert.match(app, /draft-edit/);
    assert.match(app, /draft-discard/);
    assert.match(app, /'Retry'/);
    assert.match(css, /#FFF7E6/);
    assert.match(css, /#1F2A44/);
  } finally { t.cleanup(); }
});

test('piece 81 direct send calls are held as cards and never ask approval or auto-confirm', async () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t);
    for (const call of [
      { name: 'gmail_send', args: { to: 'a@b.test', subject: 'S', body: 'B' } },
      { name: 'mail_send', args: { to: 'a@b.test', subject: 'S', text: 'B' } },
      { name: 'gmail_draft', args: { to: 'a@b.test', subject: 'S', body: 'B' } },
      { name: 'slack_send', args: { channel: 'general', text: 'Hi' } },
      { name: 'slack_reply', args: { channel: 'general', ts: '1.2', text: 'Hi' } },
      { name: 'slack_dm', args: { person: 'Ada', text: 'Hi' } },
      { name: 'calendar_create', args: { title: 'Meet', start: '2026-12-25 09:00', end: '2026-12-25 10:00' } },
      { name: 'gcal_create', args: { title: 'Meet', start: '2026-12-25 09:00', end: '2026-12-25 10:00' } },
    ]) {
      const r = await e.runner.run(call);
      assert.equal(r.text, Drafts.WAITING_LINE, call.name + ' must wait in a card');
      assert.equal(r.ok, false);
      assert.ok(r.draftCard && r.draftCard.id, call.name + ' must return a card');
    }
    const c = e.counts();
    assert.equal(c.approveCalls, 0, 'a card is not an approval prompt');
    assert.equal(c.preCalls, 0, 'draft interception is before any pre-approval or always-allow gate');
    assert.equal(c.connCalls, 0, 'nothing may be sent before the tap');
    assert.equal(e.memory.draftCards(e.sid, 1).length, 8);
  } finally { t.cleanup(); }
});

test('piece 81 edit changes what is sent and Send makes the real call and a plain receipt', async () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t);
    const r = await e.runner.run({ name: 'gmail_send', args: { to: 'michael@mareinandbradley.com', subject: 'Hi', body: 'Old words.' } });
    const edited = Drafts.editBody(r.draftCard, 'New edited words.', 2000);
    assert.equal(edited.body, 'New edited words.');
    assert.equal(edited.status, 'draft');
    e.memory.saveDraftCard(edited, { force: true });
    let sentCard = null;
    const svc = new Drafts.DraftSendService({
      memory: e.memory,
      clock: () => new Date(2026, 11, 29, 17, 12).getTime(),
      sendEmail: async (card) => { sentCard = card; return { ok: true }; },
    });
    const out = await svc.send(edited);
    assert.equal(out.ok, true);
    assert.ok(sentCard);
    assert.equal(sentCard.body, 'New edited words.');
    assert.match(out.receipt, /^sent to michael@mareinandbradley\.com at 5:12 PM$/);
    assert.equal(out.card.status, 'sent');
    const reloaded = new M.MemoryFile(t.userData).load().draftCards.find((c) => c.id === edited.id);
    assert.equal(reloaded.status, 'sent');
    assert.equal(reloaded.receipt, out.receipt);
  } finally { t.cleanup(); }
});

test('piece 81 Slack send uses the connection path and calendar send uses its send path with plain receipts', async () => {
  const t = tmpDirs();
  try {
    const calls = [];
    const connections = { runTool: async (name, args, opts) => { calls.push({ name, args, opts }); return { ok: true, text: 'Sent the Slack message to #general.' }; } };
    const e = makeEnv(t, { connections });
    const s = await e.runner.run({ name: 'slack_send', args: { channel: 'general', text: 'Hello team' } });
    const svc = new Drafts.DraftSendService({
      memory: e.memory,
      connections,
      clock: () => new Date(2026, 11, 29, 17, 12).getTime(),
      sendCalendar: async (card) => ({ ok: true }),
    });
    const sentSlack = await svc.send(s.draftCard);
    assert.equal(sentSlack.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, 'slack_send');
    assert.equal(calls[0].args.channel, 'general');
    assert.equal(calls[0].args.text, 'Hello team');
    assert.equal(await calls[0].opts.approve(), true);
    assert.match(sentSlack.receipt, /^sent to #general at 5:12 PM$/);
    const c = await e.runner.run({ name: 'calendar_create', args: { title: 'Dentist', start: '2026-12-25 09:00', end: '2026-12-25 10:00', description: 'Bring form' } });
    const sentCal = await svc.send(c.draftCard);
    assert.equal(sentCal.ok, true);
    assert.match(sentCal.receipt, /^added 2026-12-25 09:00 to 2026-12-25 10:00 at 5:12 PM$/);
  } finally { t.cleanup(); }
});

test('piece 81 a real send error becomes plain words and the card can retry', async () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t);
    const r = await e.runner.run({ name: 'slack_send', args: { channel: 'general', text: 'Hello' } });
    let tries = 0;
    const svc = new Drafts.DraftSendService({
      memory: e.memory,
      clock: () => new Date(2026, 11, 29, 17, 12).getTime(),
      sendSlack: async () => { tries += 1; return tries === 1 ? { ok: false, error: '{"error":{"message":"Slack said no"}}' } : { ok: true }; },
    });
    const bad = await svc.send(r.draftCard);
    assert.equal(bad.ok, false);
    assert.equal(bad.card.status, 'error');
    assert.equal(bad.card.receipt, 'Slack said no');
    assert.equal(bad.card.receipt.includes('{'), false);
    assert.equal(bad.card.receipt.includes('error'), false);
    assert.equal(Drafts.canSend(bad.card), true, 'an error card can be retried');
    const good = await svc.send(bad.card);
    assert.equal(good.ok, true);
    assert.equal(good.card.status, 'sent');
    assert.match(good.receipt, /^sent to #general at 5:12 PM$/);
  } finally { t.cleanup(); }
});

test('piece 81 discard greys the card and never sends', async () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t);
    let sends = 0;
    const r = await e.runner.run({ name: 'gmail_send', args: { to: 'a@b.test', subject: 'Keep', body: 'Do not send.' } });
    const discarded = Drafts.markDiscarded(r.draftCard, 2000);
    assert.equal(discarded.status, 'discarded');
    assert.equal(discarded.receipt, Drafts.DISCARD_LINE);
    assert.equal(discarded.body, 'Do not send.');
    e.memory.saveDraftCard(discarded, { force: true });
    const svc = new Drafts.DraftSendService({ memory: e.memory, sendEmail: async () => { sends += 1; return { ok: true }; } });
    const out = await svc.send(discarded);
    assert.equal(out.ok, false);
    assert.equal(sends, 0, 'a discarded card must never send');
    assert.match(out.error, /discarded/i);
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
    assert.match(app, /is-discarded/);
  } finally { t.cleanup(); }
});

test('piece 81 secret card masks the value and never writes it to chat, memory or logs', async () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t);
    const secretValue = 'sk_live_supersecret4f2a';
    const r = await e.runner.run({ name: 'ask_secret', args: { label: 'Gmail API key', site: 'Gmail', username: 'corbin', kind: 'key' } });
    assert.equal(r.ok, false);
    assert.equal(r.text, Drafts.SECRET_WAITING_LINE);
    assert.equal(r.draftCard.kind, 'secret');
    assert.equal(r.draftCard.target, 'Gmail');
    assert.equal(r.draftCard.subject, 'Gmail API key');
    assert.equal(r.text.includes(secretValue), false);
    assert.equal(JSON.stringify(r.draftCard).includes(secretValue), false);
    let vaultPayload = null;
    const svc = new Drafts.DraftSendService({
      memory: e.memory,
      clock: () => new Date(2026, 11, 29, 17, 12).getTime(),
      vault: { add: (p) => { vaultPayload = p; return { ok: true, login: { id: 1 } }; } },
    });
    const saved = await svc.saveSecret(r.draftCard, secretValue);
    assert.equal(saved.ok, true);
    assert.ok(vaultPayload, 'the value goes to the existing Vault store');
    assert.equal(vaultPayload.password, secretValue);
    assert.equal(vaultPayload.kind, 'key');
    assert.equal(saved.card.status, 'saved');
    assert.equal(saved.card.hint, 'ends in 4f2a');
    assert.equal(saved.card.receipt, 'Saved. It ends in 4f2a.');
    assert.equal(JSON.stringify(saved.card).includes(secretValue), false);
    const disk = fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8');
    assert.equal(disk.includes(secretValue), false, 'the secret value must not be written to memory.json');
    assert.equal(disk.includes('ends in 4f2a'), true);
    const logs = [];
    const orig = console.log;
    console.log = (...args) => logs.push(args.join(' '));
    try { await svc.saveSecret(Drafts.editBody(r.draftCard, '', 1), secretValue); } finally { console.log = orig; }
    assert.equal(logs.join(' ').includes(secretValue), false);
    // A plain ask that asks for a password also becomes a locked secret card.
    const ask = Drafts.cardFromTool('ask', { text: 'Please enter the password for Gmail.' });
    assert.ok(ask && ask.kind === 'secret');
    assert.equal(Drafts.cardFromTool('ask', { text: 'What should I name the file?' }), null);
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
    assert.match(app, /input\.type = 'password'/);
    assert.match(app, /draft-secret-input/);
  } finally { t.cleanup(); }
});

test('piece 81 a waiting card survives reload with the same text', async () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t);
    const r = await e.runner.run({ name: 'mail_send', args: { to: 'a@b.test', subject: 'Persist me', text: 'Exact body.\nSecond line.' } });
    e.memory.saveDraftCard(r.draftCard, { force: true });
    const again = new M.MemoryService(new M.MemoryFile(t.userData), { activeSessionId: () => e.sid });
    const cards = again.draftCards(e.sid, 1);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].id, r.draftCard.id);
    assert.equal(cards[0].status, 'draft');
    assert.equal(cards[0].body, 'Exact body.\nSecond line.');
    assert.equal(cards[0].target, 'a@b.test');
  } finally { t.cleanup(); }
});

test('piece 81 sent and discarded cards show receipts after reload', async () => {
  const t = tmpDirs();
  try {
    const e = makeEnv(t);
    const a = await e.runner.run({ name: 'gmail_send', args: { to: 'one@b.test', subject: 'S', body: 'Sent body' } });
    const b = await e.runner.run({ name: 'slack_send', args: { channel: 'general', text: 'Discard body' } });
    const svc = new Drafts.DraftSendService({ memory: e.memory, clock: () => new Date(2026, 11, 29, 17, 12).getTime(), sendEmail: async () => ({ ok: true }) });
    const sent = await svc.send(a.draftCard);
    const discarded = Drafts.markDiscarded(b.draftCard, 2000);
    e.memory.saveDraftCard(discarded, { force: true });
    const reloaded = new M.MemoryService(new M.MemoryFile(t.userData), { activeSessionId: () => e.sid });
    const byId = new Map(reloaded.draftCards(e.sid, 1).map((c) => [c.id, c]));
    assert.equal(byId.get(a.draftCard.id).status, 'sent');
    assert.equal(byId.get(a.draftCard.id).receipt, sent.receipt);
    assert.match(byId.get(a.draftCard.id).receipt, /^sent to one@b\.test at 5:12 PM$/);
    assert.equal(byId.get(b.draftCard.id).status, 'discarded');
    assert.equal(byId.get(b.draftCard.id).receipt, 'Discarded. Nothing was sent.');
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
    assert.match(app, /draft-receipt-line/);
  } finally { t.cleanup(); }
});

test('piece 81 drafts sync newest-wins and an unsent draft from the other device never sends', async () => {
  const t = tmpDirs();
  try {
    const eA = makeEnv(t);
    const r = await eA.runner.run({ name: 'gmail_send', args: { to: 'a@b.test', subject: 'Sync', body: 'Newer body' } });
    const card = { ...r.draftCard, updatedAt: 5000 };
    eA.memory.saveDraftCard(card, { force: true });
    const store = new Sync.SyncStore(path.join(t.userData, 'sync'));
    const mirrorA = new Sync.DesktopMirror(eA.store);
    mirrorA.export(store, 'devA', 6000);
    const recs = store.read('drafts');
    assert.equal(recs.length, 1);
    assert.equal(recs[0].data.body, 'Newer body');
    assert.equal(recs[0].data.secret, undefined);
    // Device B has an older copy; applying the newer synced record updates it.
    const eB = makeEnv(t);
    const bStore = eB.store;
    const older = { ...card, id: card.id, sessionId: eB.sid, body: 'Older body', updatedAt: 1000 };
    eB.memory.saveDraftCard(older, { force: true });
    const mirrorB = new Sync.DesktopMirror(bStore);
    const ids = new Sync.SyncIds(store.readIds());
    mirrorB.apply('drafts', recs[0], ids);
    let bCard = eB.memory.draftCard(card.id);
    assert.equal(bCard.body, 'Newer body');
    assert.equal(bCard.status, 'draft');
    // An older remote record must not overwrite the newer local card.
    const olderRec = { id: recs[0].id, updatedAt: 1500, deleted: false, data: { ...recs[0].data, body: 'Stale body' } };
    mirrorB.apply('drafts', olderRec, ids);
    bCard = eB.memory.draftCard(card.id);
    assert.equal(bCard.body, 'Newer body');
    assert.equal(Sync.SyncMerge.winner(recs[0], olderRec).data.body, 'Newer body');
    // Synced unsent draft stays waiting; nothing calls Send on it.
    let sends = 0;
    const svc = new Drafts.DraftSendService({ memory: eB.memory, sendEmail: async () => { sends += 1; return { ok: true }; } });
    assert.equal(sends, 0);
    assert.equal(bCard.status, 'draft');
    assert.equal(svc.sendBase, '');
  } finally { t.cleanup(); }
});

test('piece 81 schema 16 migration adds draftCards and keeps existing data', () => {
  const t = tmpDirs();
  try {
    const old = {
      schema: 15,
      bots: [{ id: 1, name: 'Rook', job: 'Primary bot.', color: 'blue', archived: false, createdAt: 10, allowedModels: '', allowedProviders: '' }],
      facts: [{ id: 1, botId: 1, text: 'Corbin likes chess', learnedAt: 20, source: 'chat' }],
      tasks: [{ id: 1, botId: 1, text: 'Open task', status: 'open', done: '', updatedAt: 30 }],
      messages: [{ id: 1, botId: 1, role: 'user', content: 'Hello old chat', createdAt: 40, sessionId: 1 }],
      sessions: [{ id: 1, botId: 1, title: 'Old chat', createdAt: 40, updatedAt: 40 }],
      skills: [], files: [], library: [], rules: [], approvals: [], approvalHistory: [],
      myDetails: { name: 'Corbin' }, bookings: [], payments: [], vault: [], timers: [], routines: [],
      groups: [], groupMessages: [], teams: [], teamRuns: [], teamMessages: [], runQueue: [], followUps: [],
      connectorAccounts: { slack: { accounts: [], updatedAt: 0 }, teams: { accounts: [], updatedAt: 0 }, x: { accounts: [], updatedAt: 0 }, github: { accounts: [], updatedAt: 0 } },
      providers: [], notes: [], botSections: ['Bots'], nextIds: {},
    };
    fs.writeFileSync(path.join(t.userData, 'memory.json'), JSON.stringify(old));
    const store = new M.MemoryFile(t.userData);
    const db = store.load();
    assert.equal(M.SCHEMA_VERSION, 17);
    assert.equal(db.schema, 17);
    assert.ok(Array.isArray(db.draftCards));
    assert.equal(db.draftCards.length, 0);
    assert.equal(db.messages[0].content, 'Hello old chat');
    assert.equal(db.facts[0].text, 'Corbin likes chess');
    assert.equal(db.bots[0].name, 'Rook');
    assert.equal(db.myDetails.name, 'Corbin');
    const disk = JSON.parse(fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8'));
    assert.equal(disk.schema, 17);
  } finally { t.cleanup(); }
});
