'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/lib/palette');

test('piece 84 fuzzy matching and ranking', () => {
  assert.ok(P.fuzzyScore('New bot', 'new') != null);
  assert.ok(P.fuzzyScore('New bot', 'nb') != null);
  assert.ok(P.fuzzyScore('Marketplace', 'mrkt') != null);
  assert.equal(P.fuzzyScore('Chat', 'xyz'), null);
  assert.equal(P.fuzzyScore('Test models', 'set'), null);
  assert.ok(P.fuzzyScore('Chat', 'cha') > P.fuzzyScore('Chat', 'hat'));
  assert.ok(P.fuzzyScore('Vault', 'vau') > P.fuzzyScore('Value', 'vau'));
  const items = [
    { id: 'bot:1', title: 'Rook', section: 'Bots' },
    { id: 'action:new_chat', title: 'New chat', section: 'Actions' },
    { id: 'action:new_bot', title: 'New bot', section: 'Actions' },
    { id: 'screen:row:ai:models', title: 'Test models', section: 'AI' },
    { id: 'screen:settings', title: 'Settings', section: 'Screens' },
    { id: 'screen:row:settings:sync', title: 'Sync', section: 'Settings' },
  ];
  const r = P.search(items, 'new', []);
  assert.deepEqual(r.slice(0, 2).map((x) => x.id).sort(), ['action:new_bot', 'action:new_chat']);
  assert.equal(P.search(items, 'set', [])[0].id, 'screen:settings');
});

test('piece 84 empty box puts recents first and keeps them unique', () => {
  const items = [
    { id: 'bot:1', title: 'Rook', section: 'Bots' },
    { id: 'screen:models', title: 'Models', section: 'AI' },
    { id: 'action:new_chat', title: 'New chat', section: 'Actions' },
  ];
  let recents = P.recordRecent([], 'screen:models', 2);
  recents = P.recordRecent(recents, 'bot:1', 2);
  assert.deepEqual(recents, ['bot:1', 'screen:models']);
  recents = P.recordRecent(recents, 'screen:models', 2);
  assert.deepEqual(recents, ['screen:models', 'bot:1']);
  const out = P.search(items, '', recents);
  assert.deepEqual(out.slice(0, 2).map((x) => x.id), ['screen:models', 'bot:1']);
});

test('piece 84 hidden and archived bots and their chats, skills and teams stay out', () => {
  const bots = [
    { id: 1, name: 'Rook' },
    { id: 2, name: 'Secret Bot', hidden: true },
    { id: 3, name: 'Old Bot', archived: true },
    { id: 4, name: 'Two' },
  ];
  const sessions = [
    { id: 10, botId: 1, title: 'Visible chat' },
    { id: 11, botId: 2, title: 'Hidden bot chat' },
    { id: 12, botId: 3, title: 'Archived bot chat' },
    { id: 13, botId: 1, title: 'Hidden chat', hidden: true },
    { id: 14, botId: 4, title: 'Two chat' },
  ];
  const skills = [
    { id: 20, botId: 1, name: 'Visible skill' },
    { id: 21, botId: 2, name: 'Hidden skill' },
    { id: 22, botId: 4, name: 'Two skill' },
  ];
  const teams = [
    { id: 30, name: 'Good team', botIds: [1, 4] },
    { id: 31, name: 'Bad team', botIds: [1, 2] },
    { id: 32, name: 'Empty team', botIds: [] },
  ];
  const items = P.buildItems({ bots, sessions, skills, teams, screens: [], abliterated: false });
  const ids = items.map((x) => x.id);
  assert.ok(ids.includes('bot:1'));
  assert.ok(ids.includes('bot:4'));
  assert.ok(ids.includes('team:30'));
  assert.ok(ids.includes('skill:4:22'));
  for (const bad of ['Secret Bot', 'Old Bot', 'Hidden bot chat', 'Hidden skill', 'Bad team']) {
    assert.ok(!items.some((x) => x.title === bad), bad + ' must stay out');
  }
  assert.ok(!ids.includes('bot:2'));
  assert.ok(!ids.includes('bot:3'));
  assert.ok(!ids.includes('chat:1:13'));
  assert.ok(!ids.includes('team:31'));
  assert.ok(!ids.includes('team:32'));
});

test('piece 84 Abliterated never lists or opens Vault and keeps device data off', () => {
  const screens = [
    { id: 'screen:row:computer:vault', title: 'Vault', section: 'Computer', target: 'vault' },
    { id: 'screen:row:automations:timers', title: 'Alarms', section: 'Automations', target: 'timers' },
  ];
  const data = {
    bots: [{ id: 1, name: 'Rook' }],
    sessions: [{ id: 1, botId: 1, title: 'Chat' }],
    skills: [{ id: 2, botId: 1, name: 'Skill' }],
    teams: [{ id: 3, name: 'Team', botIds: [1] }],
    screens,
  };
  const normal = P.buildItems({ ...data, abliterated: false });
  const abl = P.buildItems({ ...data, abliterated: true });
  assert.ok(normal.some((x) => x.id === P.ACT_VAULT));
  assert.ok(normal.some((x) => x.id === 'screen:row:computer:vault'));
  assert.ok(!abl.some((x) => x.id === P.ACT_VAULT));
  assert.ok(!abl.some((x) => x.title === 'Vault'));
  assert.ok(abl.some((x) => x.title === 'Alarms'));
  assert.ok(!abl.some((x) => ['Bots', 'Chats', 'Teams', 'Skills'].includes(x.section)));

  const kept = P.validRecents([P.ACT_VAULT, 'screen:row:computer:vault', 'screen:row:automations:timers', 'bot:99'], abl, true);
  assert.deepEqual(kept, ['screen:row:automations:timers']);
  assert.ok(P.isVaultRoute(P.ACT_VAULT));
  assert.ok(P.isVaultRoute('screen:vault'));
});

test('piece 84 screensFromNav uses only real targets and keeps each settings row', () => {
  const nav = {
    areas: [
      { key: 'bots', title: 'Bots' },
      { key: 'computer', title: 'Computer' },
      { key: 'settings', title: 'Settings' },
    ],
    areaRows: {
      bots: [{ key: 'marketplace', title: 'Marketplace', target: 'marketplace' }],
      computer: [
        { key: 'vault', title: 'Vault', target: 'vault' },
        { key: 'library', title: 'Library', target: 'library' },
      ],
      settings: [],
    },
    settingsRows: [
      { key: 'updates', title: 'Updates and What\'s new', target: 'settings' },
      { key: 'sync', title: 'Sync', target: 'settings' },
    ],
  };
  const screens = P.screensFromNav(nav, false, () => '');
  assert.ok(screens.some((x) => x.id === 'screen:hub-bots' && x.target === 'hub-bots'));
  assert.ok(screens.some((x) => x.title === 'Marketplace' && x.target === 'marketplace'));
  assert.ok(screens.some((x) => x.title === 'Updates and What\'s new'));
  assert.ok(screens.some((x) => x.title === 'Sync'));
  assert.equal(screens.filter((x) => x.title === 'Sync').length, 1);
  const abl = P.screensFromNav(nav, true, () => '');
  assert.ok(!abl.some((x) => x.title === 'Vault' || x.target === 'vault'));
  // A row with no target (desktop MCP) never becomes a dead link.
  const noTarget = P.screensFromNav({ areas: [{ key: 'apps', title: 'Apps' }], areaRows: { apps: [{ key: 'mcp', title: 'MCP server URL', target: '' }] }, settingsRows: [] }, false, () => '');
  assert.ok(!noTarget.some((x) => x.title === 'MCP server URL'));
});

test('piece 84 results never show message bodies, skill steps or secrets', () => {
  const session = { id: 1, botId: 1, title: 'Plan the trip', lastLine: 'My password is hunter2 and token ghp_abcdefghijklmnopqrstuvwxyz0123456789' };
  const skill = { id: 2, botId: 1, name: 'Weekly report', whenToUse: 'secret token sk-1234567890abcdefghijklmnop', steps: 'steps with secrets and private message body' };
  const items = P.buildItems({ bots: [{ id: 1, name: 'Rook' }], sessions: [session], skills: [skill], teams: [], screens: [], abliterated: false });
  const joined = items.map((x) => `${x.id} ${x.title} ${x.section}`).join(' ');
  for (const bad of ['hunter2', 'ghp_', 'sk-', 'message body', 'steps with secrets']) assert.ok(!joined.includes(bad), bad + ' leaked');
  assert.equal(items.find((x) => x.id === 'chat:1:1').title, 'Plan the trip');
  assert.equal(items.find((x) => x.id === 'skill:1:2').title, 'Weekly report');
  assert.ok(P.looksSensitive('ghp_abcdefghijklmnopqrstuvwxyz0123456789'));
  assert.ok(P.looksSensitive('my api key'));
  assert.ok(!P.looksSensitive('New chat'));
  assert.equal(P.search([{ id: 'bot:9', title: 'token sk-1234567890abcdef', section: 'Bots' }], 'token', []).length, 0);
});
