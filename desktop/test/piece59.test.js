'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BotPresence = require('../src/lib/bot-presence');

const root = path.join(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');

test('piece 59 bot avatar initials use the name, one or two words, and a safe fallback', () => {
  assert.equal(BotPresence.initials('Rook'), 'RO');
  assert.equal(BotPresence.initials("Bob's Auto"), 'BA');
  assert.equal(BotPresence.initials('  reach   coach '), 'RC');
  assert.equal(BotPresence.initials(''), 'R');
  assert.equal(BotPresence.initials('   '), 'R');
});

test('piece 59 live status prefers paused, then waiting on you with the count, then working, then idle', () => {
  assert.deepEqual(BotPresence.status({ paused: true }, 3, true), { key: 'paused', label: 'Paused', waiting: 0 });
  assert.deepEqual(BotPresence.status({ paused: false }, 3, true), { key: 'waiting', label: 'Waiting on you', waiting: 3 });
  assert.deepEqual(BotPresence.status({}, 0, true), { key: 'working', label: 'Working', waiting: 0 });
  assert.deepEqual(BotPresence.status({}, 0, false), { key: 'idle', label: 'Idle', waiting: 0 });
  assert.deepEqual(BotPresence.status({}, -2, false), { key: 'idle', label: 'Idle', waiting: 0 });
});

test('piece 59 waiting count matches approvals by bot id or bot name, and purpose fills a blank job', () => {
  const bot = { id: 4, name: 'Reach Coach', job: '' };
  const rows = [
    { id: 1, botId: 4, botName: 'Other' },
    { id: 2, botId: 9, botName: 'Reach Coach' },
    { id: 3, botId: 2, botName: 'Rook' },
  ];
  assert.equal(BotPresence.waitingFor(rows, bot), 2);
  assert.equal(BotPresence.waitingFor(null, bot), 0);
  assert.equal(BotPresence.purpose('  Finds   local leads. '), 'Finds local leads.');
  assert.equal(BotPresence.purpose('   '), 'Here when you need help.');
});

test('piece 59 desktop Bots page builds a contact sidebar with avatar, status and waiting badge', () => {
  assert.ok(html.includes('src="../lib/bot-presence.js"'), 'bot presence script loaded');
  assert.ok(appJs.includes("el('aside', 'bot-sidebar')"), 'sidebar element');
  assert.ok(appJs.includes("contact.dataset.status = contactState.key"), 'status data attribute');
  assert.ok(appJs.includes("contact.title = `${b.name || 'Bot'} — ${contactState.label}"), 'accessible contact title');
  assert.ok(appJs.includes("contact.appendChild(el('span', 'bot-wait-badge'"), 'waiting badge');
  assert.ok(appJs.includes("botAvatarEl(selected, 'bot-avatar-lg')"), 'selected contact detail avatar');
  assert.ok(appJs.includes("contact.onclick = () => { botsUi.selectedId = b.id; renderHub('bots'); }"), 'contact selection');
});

test('piece 59 chat header, day separators and quiet notes are wired', () => {
  assert.ok(html.includes('id="chatHeader"') && html.includes('id="chatHeaderName"') && html.includes('id="chatHeaderStatus"'), 'chat header');
  assert.ok(appJs.includes("if (typeof updateChatHeader === 'function') updateChatHeader();"), 'header updates with mode');
  assert.ok(appJs.includes("el('div', 'day-sep', dayLabelOf(at))"), 'day separator element');
  assert.ok(appJs.includes("const sep = daySepNode(m.at);"), 'restored messages show day separators');
  assert.ok(css.includes('.step-row.note-row'), 'quiet note style');
  assert.ok(appJs.includes("const rawBtn = el('button', 'step-toggle note-raw-btn', '...');"), 'tiny raw-call icon kept exactly');
});

test('piece 59 one type scale and one card family are defined for both modes without pink', () => {
  for (const token of ['--font-title:', '--font-heading:', '--font-body:', '--font-small:', '--font-tiny:', '--radius-card:', '--pad-card:', '--card-shadow:']) {
    assert.ok(css.includes(token), 'missing ' + token);
  }
  assert.ok(css.includes('.card, .p42-card, .lib-card, .lrw-metric'), 'shared card family');
  assert.ok(css.includes('.empty-state'), 'empty state style');
  assert.ok(css.includes('body.mode-abliterated'), 'abliterated token block');
  assert.ok(!/#(?:FF|F)[0-9A-F]?[0-9A-F]?(?:C0|B0|A0|90|80|9E|8F|7F|6F|5F|4F|3F|2F|1F)[0-9A-F]*ff/i.test(css), 'no pink hex token');
});

test('piece 59 every main empty state has a clear action instead of only a line', () => {
  assert.ok(appJs.includes("emptyState(body, st.empty || 'Nothing is waiting on you.', 'Open chat'"), 'approvals');
  assert.ok(appJs.includes("emptyState(listWrap, 'No saved entries for this bot yet.', 'Add login'"), 'vault');
  assert.ok(appJs.includes("'Start a chat', () => showView('chat'), 'libraryEmptyState'"), 'library');
  assert.ok(appJs.includes("'Open Local Reach Workshop', () => showView('workshop'), 'dashboardEmptyState'"), 'dashboard');
  assert.ok(appJs.includes("'Open Local Reach Workshop', () => showView('workshop'), 'reportNoClients'"), 'report');
  assert.ok(appJs.includes("emptyState(body, 'No bots yet. Make one to start a chat.'"), 'bots');
});
