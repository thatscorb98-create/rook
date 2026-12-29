'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const Channels = require('../src/lib/channels');
const P = require('../src/lib/palette');

test('piece 85 channel rules: names, recent order, about text and palette rows', () => {
  assert.equal(Channels.validateName('', []), 'A channel needs a name.');
  assert.equal(Channels.validateName('Abliterated', []), 'That name is reserved.');
  assert.equal(Channels.validateName('Finances', [{ id: 1, name: 'Main' }, { id: 2, name: 'Finances' }], 3), 'A channel with that name already exists.');
  assert.equal(Channels.validateName('Finances', [{ id: 1, name: 'Main' }, { id: 2, name: 'Finances' }], 2), '');
  const rows = [
    { id: 1, name: 'Main', lastUsedAt: 0, createdAt: 10 },
    { id: 2, name: 'Rook build', lastUsedAt: 50, createdAt: 20 },
    { id: 3, name: 'Court case', lastUsedAt: 80, createdAt: 30 },
  ];
  const ordered = Channels.recentFirst(rows);
  assert.deepEqual(ordered.map((c) => c.name), ['Court case', 'Rook build', 'Main']);
  const block = Channels.promptBlock({ name: 'Court case', instructions: 'Only the contract and hearing dates.' });
  assert.match(block, /About this channel \(Court case\): Only the contract and hearing dates\./);
  assert.match(block, /Facts from other channels stay hidden\./);
  const items = P.buildItems({ channels: rows, abliterated: false });
  const ch = items.filter((x) => x.section === 'Channels').map((x) => x.title);
  assert.deepEqual(ch, ['Court case', 'Rook build', 'Main']);
  const abl = P.buildItems({ channels: rows, abliterated: true });
  assert.ok(!abl.some((x) => x.section === 'Channels' || x.id.startsWith('channel:')));
});

test('piece 85 migration: old memory.json moves every row into Main and keeps chat ids and history', () => {
  const t = tmpDirs();
  try {
    const file = path.join(t.userData, 'memory.json');
    fs.mkdirSync(t.userData, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      schema: 18,
      bots: [{ id: 1, name: 'Rook' }, { id: 2, name: 'Two' }],
      facts: [{ id: 11, botId: 1, text: 'Old fact', source: 'chat', learnedAt: 100 }],
      tasks: [{ id: 12, botId: 1, text: 'Old task', status: 'open', done: '', updatedAt: 100 }],
      sessions: [{ id: 21, botId: 1, title: 'Old chat', createdAt: 90, updatedAt: 100 }],
      messages: [{ id: 31, botId: 1, role: 'user', content: 'hello old chat', createdAt: 95, sessionId: 21 }],
      draftCards: [{ id: 'card-1', botId: 1, sessionId: 21, kind: 'email', status: 'draft', createdAt: 96, updatedAt: 96 }],
      timers: [{ id: 41, text: 'old timer', nextFireAt: 0, createdAt: 100 }],
      routines: [{ id: 42, botId: 1, name: 'old routine' }],
      followUps: [{ id: 43, dedupeKey: 'x', type: 'run_failed', botId: 1 }],
    }), 'utf8');
    const mf = new M.MemoryFile(t.userData);
    const db = mf.load();
    assert.equal(db.schema, 20);
    assert.equal(db.channels.length, 1);
    assert.equal(db.channels[0].id, 1);
    assert.equal(db.channels[0].name, 'Main');
    assert.equal(db.activeChannelId, 1);
    assert.equal(db.facts[0].id, 11);
    assert.equal(db.facts[0].channelId, 1);
    assert.equal(db.tasks[0].id, 12);
    assert.equal(db.tasks[0].channelId, 1);
    assert.equal(db.sessions[0].id, 21);
    assert.equal(db.sessions[0].channelId, 1);
    assert.equal(db.messages[0].sessionId, 21);
    assert.equal(db.messages[0].content, 'hello old chat');
    assert.equal(db.draftCards[0].channelId, 1);
    assert.equal(db.timers[0].channelId, 1);
    assert.equal(db.routines[0].channelId, 1);
    assert.equal(db.followUps[0].channelId, 1);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.schema, 20);
    assert.equal(saved.sessions[0].id, 21);
    assert.equal(saved.messages[0].id, 31);
    const memory = new M.MemoryService(mf, { channelId: () => 1 });
    assert.deepEqual(memory.facts().map((f) => f.text), ['Old fact']);
    assert.deepEqual(memory.recentMessages(10).map((x) => x.content), ['hello old chat']);
  } finally { t.cleanup(); }
});

test('piece 85 memory fence: same bot, two channels, each recalls only its own facts and about text', () => {
  const t = tmpDirs();
  try {
    let now = 1000;
    const mf = new M.MemoryFile(t.userData);
    const main = new M.MemoryService(mf, { clock: () => ++now, channelId: () => 1 });
    const created = main.createChannel('Court case', 'Only the contract and hearing dates.');
    assert.equal(created.ok, true);
    const ch = created.channel.id;
    const other = new M.MemoryService(mf, { clock: () => ++now, channelId: () => ch });
    main.remember('Finances fact: savings account ends in 4411.');
    other.remember('Court fact: hearing is on Tuesday.');
    main.startTask('File the finance receipt');
    other.startTask('Prepare the court bundle');
    assert.deepEqual(main.recall('savings hearing court Tuesday'), ['Finances fact: savings account ends in 4411.']);
    assert.deepEqual(other.recall('savings hearing court Tuesday'), ['Court fact: hearing is on Tuesday.']);
    const mainPrompt = main.promptBlock('savings');
    const courtPrompt = other.promptBlock('hearing');
    assert.match(mainPrompt, /savings account ends in 4411/);
    assert.doesNotMatch(mainPrompt, /hearing is on Tuesday/);
    assert.match(courtPrompt, /About this channel \(Court case\): Only the contract and hearing dates\./);
    assert.match(courtPrompt, /hearing is on Tuesday/);
    assert.doesNotMatch(courtPrompt, /savings account/);
    assert.equal(other.deleteFact(main.facts()[0].id), false);
    assert.equal(main.facts().length, 1);
    const s1 = main.createSession(1, 'Finance chat');
    const s2 = other.createSession(1, 'Court chat');
    assert.equal(main.sessions(1).some((s) => s.id === s2.id), false);
    assert.equal(other.sessions(1).some((s) => s.id === s1.id), false);
    main.saveMessage('user', 'finance message', 5000, s1.id);
    other.saveMessage('user', 'court message', 5001, s2.id);
    assert.deepEqual(main.recentMessages(10).map((x) => x.content), ['finance message']);
    assert.deepEqual(other.recentMessages(10).map((x) => x.content), ['court message']);
    other.touchChannel(ch, 9999);
    assert.equal(main.channels()[0].name, 'Court case');
    assert.equal(main.channel(1).name, 'Main');
  } finally { t.cleanup(); }
});

test('piece 85 Abliterated: channels return off, read and write nothing', () => {
  const t = tmpDirs();
  try {
    const mf = new M.MemoryFile(t.userData);
    const normal = new M.MemoryService(mf, { clock: () => 1000, channelId: () => 1 });
    normal.remember('Secret normal fact');
    const ch = normal.createChannel('Court case', 'Court only').channel.id;
    const before = fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8');
    const off = new M.MemoryService(mf, { incognito: () => true, channelId: () => ch });
    assert.deepEqual(off.channels(), []);
    assert.equal(off.channel(ch), null);
    assert.deepEqual(off.facts(), []);
    assert.deepEqual(off.recall('secret'), []);
    assert.equal(off.promptBlock('secret'), '');
    assert.equal(off.remember('trying to leak').ok, false);
    assert.equal(off.createChannel('Leak', '').ok, false);
    assert.equal(off.updateChannel(ch, 'Leak', '').ok, false);
    assert.equal(off.sessions(1).length, 0);
    assert.equal(off.openTasks().length, 0);
    assert.equal(fs.readFileSync(path.join(t.userData, 'memory.json'), 'utf8'), before);
  } finally { t.cleanup(); }
});
