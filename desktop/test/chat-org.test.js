'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const ChatOrg = require('../src/lib/chat-org');
const M = require('../src/lib/memory');

const NOW = new Date(2026, 11, 28, 12, 0, 0, 0).getTime();
const at = (daysAgo, hour = 10) => new Date(2026, 11, 28 - daysAgo, hour, 0, 0, 0).getTime();

test('title suggestion takes a short title from the first real user exchange', () => {
  assert.equal(ChatOrg.suggestTitle([{ role: 'assistant', content: 'Hi Corbin.' }, { role: 'user', content: 'hey can you find the cheapest flights to Denver next week?' }]), 'Find the cheapest flights to Denver');
  assert.equal(ChatOrg.suggestTitle('Please check https://example.com/very/long/link and tell me the weather in Austin'), 'Check the weather in Austin');
  assert.equal(ChatOrg.suggestTitle('   '), 'New chat');
  assert.equal(ChatOrg.suggestTitle('Hello!'), 'Hello');
  assert.ok(ChatOrg.suggestTitle('Explain every single detail of the quarterly tax report for the whole company').length <= ChatOrg.MAX_TITLE);
});

test('chats group into Today, Yesterday, This week, Older and pinned rows come first', () => {
  const sessions = [
    { id: 1, title: 'old', pinned: false, updatedAt: at(20) },
    { id: 2, title: 'today old', pinned: false, updatedAt: at(0, 8) },
    { id: 3, title: 'today new', pinned: false, updatedAt: at(0, 11) },
    { id: 4, title: 'today pinned', pinned: true, updatedAt: at(0, 7) },
    { id: 5, title: 'yesterday', pinned: false, updatedAt: at(1) },
    { id: 6, title: 'this week', pinned: false, updatedAt: at(4) },
    { id: 7, title: 'hidden', pinned: false, hidden: true, updatedAt: at(0, 11) },
  ];
  const groups = ChatOrg.groupChats(sessions, NOW);
  assert.deepEqual(groups.map((g) => g.label), ['Today', 'Yesterday', 'This week', 'Older']);
  assert.deepEqual(groups[0].items.map((s) => s.title), ['today pinned', 'today new', 'today old']);
  assert.deepEqual(groups[1].items.map((s) => s.title), ['yesterday']);
  assert.deepEqual(groups[2].items.map((s) => s.title), ['this week']);
  assert.deepEqual(groups[3].items.map((s) => s.title), ['old']);
  assert.equal(ChatOrg.groupChats(sessions, NOW, { includeHidden: true }).flatMap((g) => g.items).length, 7);
});

test('chat search reports real offsets and count with wrapping up/down', () => {
  const messages = [{ content: 'Hello hello world' }, { content: 'say hello' }, { content: 'nothing here' }];
  const matches = ChatOrg.findMatches(messages, 'hello');
  assert.equal(matches.length, 3);
  assert.deepEqual(matches, [
    { messageIndex: 0, start: 0, length: 5 },
    { messageIndex: 0, start: 6, length: 5 },
    { messageIndex: 1, start: 4, length: 5 },
  ]);
  assert.equal(ChatOrg.stepMatch(matches, 0, 1), 1);
  assert.equal(ChatOrg.stepMatch(matches, 2, 1), 0);
  assert.equal(ChatOrg.stepMatch(matches, 0, -1), 2);
  assert.deepEqual(ChatOrg.findMatches(messages, 'zzz'), []);
  assert.deepEqual(ChatOrg.findMatches(messages, '  '), []);
  assert.equal(ChatOrg.stepMatch([], 0, 1), -1);
});

test('pinned and hidden bots keep section order and the order he sets', () => {
  const bots = [
    { id: 1, name: 'Rook', section: 'Daily', pinned: false, hidden: false, order: 2 },
    { id: 2, name: 'Scout', section: 'Work', pinned: false, hidden: false, order: 1 },
    { id: 3, name: 'Writer', section: 'Work', pinned: true, hidden: false, order: 3 },
    { id: 4, name: 'Secret', section: 'Work', pinned: false, hidden: true, order: 0 },
    { id: 5, name: 'Coach', section: 'Daily', pinned: false, hidden: false, order: 1 },
  ];
  const sections = ChatOrg.organizeBots(bots, { sectionOrder: ['Daily', 'Work', 'Team'] });
  assert.deepEqual(sections.map((s) => s.name), ['Daily', 'Work']);
  assert.deepEqual(sections[0].bots.map((b) => b.name), ['Coach', 'Rook']);
  assert.deepEqual(sections[1].bots.map((b) => b.name), ['Writer', 'Scout']);
  assert.ok(!sections.flatMap((s) => s.bots).some((b) => b.name === 'Secret'));
  assert.ok(ChatOrg.organizeBots(bots, { includeHidden: true }).flatMap((s) => s.bots).some((b) => b.name === 'Secret'));
  const moved = ChatOrg.moveBot(bots, 1, -1);
  assert.deepEqual(moved, [{ id: 1, order: 0 }, { id: 5, order: 1 }]);
  assert.deepEqual(ChatOrg.moveBot(bots, 5, 1).map((x) => x.id), [1, 5]);
});

test('unread totals add up per bot and across the app', () => {
  const sessions = [
    { id: 1, botId: 1, unread: 2, hidden: false },
    { id: 2, botId: 1, unread: 1, hidden: true },
    { id: 3, botId: 2, unread: 3, hidden: false },
  ];
  assert.equal(ChatOrg.unreadForBot(sessions, 1), 2);
  assert.equal(ChatOrg.unreadForBot(sessions, 2), 3);
  assert.equal(ChatOrg.totalUnread(sessions), 5);
  assert.equal(ChatOrg.totalUnread(sessions, 2), 7);
});

test('live bot states use Working, Waiting for you, Idle with a person-voice line', () => {
  const idle = ChatOrg.liveState({ id: 1, job: 'Books local plumbers' }, [], 0, false);
  assert.equal(idle.label, 'Idle');
  assert.equal(idle.line, 'books local plumbers');
  const waiting = ChatOrg.liveState({ id: 1 }, [{ status: 'running', lastNote: 'opening the page' }], 2, false);
  assert.equal(waiting.label, 'Waiting for you');
  assert.match(waiting.line, /2 approvals/);
  const working = ChatOrg.liveState({ id: 1 }, [{ status: 'running', prompt: 'check the inbox', lastNote: 'reading the page' }], 0, false);
  assert.equal(working.label, 'Working');
  assert.equal(working.line, 'reading the page');
  const busy = ChatOrg.liveState({ id: 1 }, [], 0, true);
  assert.equal(busy.label, 'Working');
  assert.equal(busy.line, 'working on the answer...');
});

test('named sessions suggest a title, keep facts on delete, and rename/pin/hide persist', () => {
  const t = tmpDirs();
  try {
    const mf = new M.MemoryFile(t.userData);
    const svc = new M.MemoryService(mf, { clock: () => NOW });
    svc.remember('Corbin lives in Austin', 'chat');
    const a = svc.createSession(1, 'New chat');
    const b = svc.createSession(1, 'New chat');
    assert.equal(a.title, 'New chat');
    svc.saveMessage('user', 'hello, can you plan a trip to Denver?', NOW, a.id);
    svc.saveMessage('assistant', 'Sure, here is a plan.', NOW + 1, a.id);
    svc.saveMessage('user', 'chess openings', NOW + 2, b.id);
    const refreshed = svc.session(a.id);
    assert.equal(refreshed.title, 'Plan a trip to Denver');
    assert.equal(refreshed.unread, 1);
    assert.equal(svc.renameSession(a.id, 'Denver trip').ok, true);
    assert.equal(svc.session(a.id).title, 'Denver trip');
    assert.equal(svc.session(a.id).titleManual, true);
    assert.equal(svc.pinSession(a.id, true).ok, true);
    assert.equal(svc.session(a.id).pinned, true);
    assert.equal(svc.hideSession(b.id, true).ok, true);
    assert.equal(svc.sessions(1).some((s) => s.id === b.id), false);
    assert.equal(svc.sessions(1, { includeHidden: true }).some((s) => s.id === b.id), true);
    svc.saveMessage('assistant', 'One more answer.', NOW + 3, b.id);
    svc.markSessionRead(a.id);
    assert.equal(svc.session(a.id).unread, 0);
    const deleted = svc.deleteSession(a.id);
    assert.equal(deleted.ok, true);
    assert.equal(deleted.memoryKept, true);
    assert.equal(svc.facts().length, 1);
    assert.equal(svc.facts()[0].text, 'Corbin lives in Austin');
    assert.equal(svc.session(a.id), null);
    assert.equal(svc.messagesForSession(a.id).length, 0);
    assert.equal(svc.messagesForSession(b.id).length, 2);
    mf.save();
    const again = new M.MemoryFile(t.userData);
    const loaded = again.load();
    assert.equal(loaded.schema, M.SCHEMA_VERSION);
    assert.equal(loaded.sessions.length, 1);
    assert.equal(loaded.sessions[0].id, b.id);
    assert.equal(loaded.sessions[0].title, 'Chess openings');
  } finally { t.cleanup(); }
});

test('old saves migrate into a named session without losing messages', () => {
  const t = tmpDirs();
  try {
    const raw = M.emptyStore(NOW);
    raw.schema = 9;
    raw.messages = [
      { id: 1, botId: 1, role: 'user', content: 'please find cheap flights to Denver', createdAt: NOW - 1000 },
      { id: 2, botId: 1, role: 'assistant', content: 'Here are two options.', createdAt: NOW - 500 },
    ];
    fs.writeFileSync(path.join(t.userData, 'memory.json'), JSON.stringify(raw));
    const mf = new M.MemoryFile(t.userData);
    const db = mf.load();
    assert.equal(db.schema, 18);
    assert.equal(db.sessions.length, 1);
    assert.equal(db.sessions[0].title, 'Find cheap flights to Denver');
    assert.ok(db.messages.every((m) => m.sessionId === db.sessions[0].id));
  } finally { t.cleanup(); }
});

test('Abliterated mode writes no sessions or messages to memory', () => {
  const t = tmpDirs();
  try {
    const mf = new M.MemoryFile(t.userData);
    const normal = new M.MemoryService(mf, { clock: () => NOW });
    normal.remember('Saved fact', 'chat');
    const s = normal.createSession(1, 'Saved chat');
    normal.saveMessage('user', 'Saved question', NOW, s.id);
    mf.save();
    const before = fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8');
    const incognito = new M.MemoryService(mf, { incognito: () => true, clock: () => NOW });
    assert.deepEqual(incognito.sessions(1), []);
    assert.equal(incognito.createSession(1, 'secret'), null);
    assert.equal(incognito.saveMessage('user', 'secret question'), null);
    assert.equal(incognito.renameSession(s.id, 'secret').ok, false);
    assert.equal(incognito.pinSession(s.id, false).ok, false);
    assert.equal(incognito.hideSession(s.id, true).ok, false);
    assert.equal(incognito.deleteSession(s.id).ok, false);
    assert.equal(incognito.markSessionRead(s.id), null);
    assert.deepEqual(incognito.messagesForSession(s.id), []);
    mf.save();
    const after = fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8');
    assert.equal(after, before);
    assert.equal(mf.load().sessions.length, 1);
    assert.equal(mf.load().messages.length, 1);
  } finally { t.cleanup(); }
});
