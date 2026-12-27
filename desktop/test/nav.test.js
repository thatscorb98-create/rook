'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Nav = require('../src/lib/nav');

const root = path.join(__dirname, '..');

test('piece 44 areas use the plain MausBot shape and keep Chat first', () => {
  assert.deepEqual(Nav.AREAS.map((a) => a.title), ['Chat', 'Bots', 'AI', 'Computer', 'Apps', 'Automations', 'Approvals', 'Settings']);
  assert.equal(Nav.AREAS[0].key, 'chat');
  assert.equal(Nav.area('settings').title, 'Settings');
  for (const a of Nav.AREAS) assert.ok(a.subtitle.length > 5, 'area needs a plain subtitle: ' + a.key);
});

test('AI hub lists models, test models, last calls and add your own provider', () => {
  const rows = Nav.areaRows('ai');
  const text = rows.map((r) => r.title + ' ' + r.subtitle).join(' ').toLowerCase();
  for (const word of ['models', 'test models', 'last calls', 'add your own provider']) assert.ok(text.includes(word), 'AI missing ' + word);
  assert.ok(rows.some((r) => r.target === 'models'));
});

test('Computer hub lists browser card, Vault, My email, Library and files', () => {
  const rows = Nav.areaRows('computer');
  const text = rows.map((r) => r.title).join(' ').toLowerCase();
  for (const word of ['browser card control', 'vault', 'my email', 'library', 'files']) assert.ok(text.includes(word), 'Computer missing ' + word);
  assert.ok(rows.some((r) => r.target === 'vault'));
  assert.ok(rows.some((r) => r.target === 'library'));
});

test('Apps, Automations and Approvals hubs list their old features in their new area', () => {
  const apps = Nav.areaRows('apps').map((r) => r.title).join(' ').toLowerCase();
  assert.ok(apps.includes('connected apps'));
  assert.ok(apps.includes('mcp server url'));
  const auto = Nav.areaRows('automations').map((r) => r.title + ' ' + r.subtitle).join(' ').toLowerCase();
  for (const word of ['schedules', 'triggers', 'workflows', 'lead check-in']) assert.ok(auto.includes(word), 'Automations missing ' + word);
  const approvals = Nav.areaRows('approvals').map((r) => r.title).join(' ').toLowerCase();
  for (const word of ['approval cards', 'auto review rules', 'run log']) assert.ok(approvals.includes(word), 'Approvals missing ' + word);
});

test('Settings hub holds look, abliterated, updates and What\'s new, sync, data and wipe', () => {
  const text = Nav.settingsRows().map((r) => r.title + ' ' + r.subtitle).join(' ').toLowerCase();
  for (const word of ['look', 'abliterated', 'updates', "what's new", 'sync', 'data and wipe']) assert.ok(text.includes(word), 'Settings missing ' + word);
});

test('Bots area has Bots, New bot, Groups and one settings page per bot', () => {
  const bots = Nav.areaRows('bots');
  assert.ok(bots.some((r) => r.title === 'Group chats' && r.target === 'groups'));
  const rows = Nav.botRows({ id: 2, name: 'Scout', lead: false });
  const titles = rows.map((r) => r.title).join(' ').toLowerCase();
  for (const word of ['model', 'memory', 'skills', 'working folder and library', 'apps it can use', 'vault access', 'notify me', 'chat with this bot', 'pages']) assert.ok(titles.includes(word), 'Bot page missing ' + word);
  assert.ok(rows.some((r) => r.target === 'bot-notify'));
  assert.ok(rows.some((r) => r.target === 'bot-library'));
});

test('new bot and edit bot rules match the phone limits and keep one lead', () => {
  const existing = [{ id: 1, name: 'Rook', job: 'Primary', color: 'blue', lead: true }, { id: 2, name: 'Scout', job: 'Research', color: 'green', lead: false }];
  assert.equal(Nav.validateBot('', '', existing), 'A bot needs a name.');
  assert.equal(Nav.validateBot('Scout', '', existing), 'A bot named Scout already exists.');
  assert.equal(Nav.validateBot('Scout', '', existing, 2), null);
  assert.equal(Nav.validateBot('A@B', '', existing), 'The name cannot contain @ or line breaks.');
  assert.ok(Nav.validateBot('x'.repeat(25), '', existing).includes('24'));
  const made = Nav.newBotRecord(existing, '  Ledger  ', ' Keep notes ', 'teal', false, 1234);
  assert.equal(made.id, 3);
  assert.equal(made.name, 'Ledger');
  assert.equal(made.job, 'Keep notes');
  assert.equal(made.color, 'teal');
  assert.equal(made.notify, false);
  assert.equal(made.lead, false);
  const updated = Nav.applyBotUpdate(existing[1], { name: 'Scout', job: 'New job', color: 'amber', notify: false, lead: true }, existing);
  assert.equal(updated.lead, true);
  assert.equal(updated.notify, false);
  assert.equal(updated.color, 'amber');
  assert.equal(existing[0].lead, false);
});

test('top tabs and renderer wiring use the new areas and keep every old view reachable', () => {
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  for (const key of ['chat', 'hub-bots', 'hub-ai', 'hub-computer', 'hub-apps', 'hub-automations', 'hub-approvals', 'hub-settings']) {
    assert.ok(html.includes(`data-view="${key}"`), 'missing top tab ' + key);
  }
  for (const id of ['hubView', 'hubBody', 'botSettingsView', 'botSettingsBody']) assert.ok(html.includes(`id="${id}"`), 'missing ' + id);
  for (const view of ['hub', 'botSettings', 'memory', 'settings', 'library', 'vault', 'models', 'rules', 'groups', 'groupChat', 'timers', 'triggers', 'workflows', 'workshop', 'dashboard', 'botChat']) {
    assert.ok(app.includes(`'${view}'`), 'renderer lost view ' + view);
  }
  assert.ok(app.includes('async function renderHub('));
  assert.ok(app.includes('async function renderBotsHub('));
  assert.ok(app.includes('function renderBotSettings('));
  assert.ok(preload.includes('botCreate:'));
  assert.ok(preload.includes('botUpdate:'));
  assert.ok(preload.includes('tabForView:'));
  assert.ok(main.includes("ipcMain.handle('rook:botCreate'"));
  assert.ok(main.includes("ipcMain.handle('rook:botUpdate'"));
  assert.ok(Nav.tabForView('models') === 'hub-ai');
  assert.ok(Nav.tabForView('rules') === 'hub-approvals');
  assert.ok(Nav.tabForView('groupChat') === 'hub-bots');
});

test('normal stays black-blue, abliterated stays dark red and no pink is added', () => {
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  assert.ok(css.includes('--accent-top: #2E9BFF'));
  assert.ok(css.includes('--accent-top: #C23038'));
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#ffc0cb|#ffb6c1|#ff69b4|pink/i.test(noComments));
});
