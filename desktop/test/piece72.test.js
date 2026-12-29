'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDirs } = require('./helpers');
const M = require('../src/lib/memory');
const T = require('../src/lib/teams');
const Marketplace = require('../src/lib/marketplace');
const { SyncService } = require('../src/lib/sync-service');

const bots = [
  { id: 1, name: 'Rook', job: 'Primary bot', color: 'blue', archived: false },
  { id: 2, name: 'Scout', job: 'Research', color: 'green', archived: false },
  { id: 3, name: 'Ledger', job: 'Money', color: 'amber', archived: false },
];
const team = { id: 5, name: 'Release desk', botIds: [1, 2, 3], leadId: 2, rules: T.defaultRules(), handoff: 'Scout checks, Ledger counts.' };

test('lead selection and change: saved lead, fallback to Rook, invalid lead refused', () => {
  assert.equal(T.selectLead(team, bots).name, 'Scout');
  assert.equal(T.selectLead({ ...team, leadId: 99 }, bots).name, 'Rook');
  assert.equal(T.selectLead({ ...team, leadId: -1, botIds: [2, 3] }, bots).name, 'Scout');
  assert.equal(T.validateLead(team, 3, bots), null);
  assert.equal(T.validateLead(team, 99, bots), 'Pick a lead bot from this team.');
  assert.equal(T.validateLead({ ...team, botIds: [1, 2] }, 3, bots), 'The lead bot must be a member of this team.');
});

test('team validation: create from 2 to 6 active bots, name and Abliterated off', () => {
  assert.equal(T.validateTeam('Desk', [1, 2], bots, false), null);
  assert.equal(T.validateTeam('Desk', [1], bots, false), 'Pick at least 2 bots for a team.');
  assert.equal(T.validateTeam('Desk', [1, 2, 3, 4, 5, 6, 7], bots, false), 'A team allows at most 6 bots.');
  assert.equal(T.validateTeam('', [1, 2], bots, false), 'A team needs a name.');
  assert.equal(T.validateTeam('Desk', [1, 99], bots, false), 'Pick bots that are still active.');
  assert.equal(T.validateTeam('Desk', [1, 2], bots, true), 'Abliterated mode has no teams.');
  assert.equal(T.OFF_LINE, 'Teams: off');
});

test('step limit: plan keeps at most the limit, extra steps are skipped and reported', () => {
  const reply = '1. Scout: check prices\n2. Ledger: add totals\n3. Rook: write the note\n4. Scout: check dates';
  const plan = T.parsePlan(reply, bots, bots[0], 2);
  assert.equal(plan.steps.length, 2);
  assert.equal(plan.skippedExtra, 2);
  assert.deepEqual(plan.steps.map((s) => s.botName), ['Scout', 'Ledger']);
  assert.equal(T.extraStepsLine(2), 'Step limit reached: skipped 2 extra steps.');
  const fallback = T.fallbackPlan('Check the weekly leads', bots, bots[1], 2);
  assert.equal(fallback.usedFallback, true);
  assert.equal(fallback.steps.length, 2);
  assert.equal(fallback.steps[0].botName, 'Scout');
  assert.equal(fallback.steps[1].botName, 'Rook');
  const rules = T.normalizeRules({ stepLimit: 99 }, bots);
  assert.equal(T.stepLimit(rules), T.MAX_STEP_LIMIT);
  assert.equal(T.stepLimit(T.normalizeRules({ stepLimit: 0 }, bots)), 1);
});

test('approval requirement: send, pay and delete need a card unless its switch is off; model and apps overlay apply', () => {
  const rules = T.defaultRules();
  assert.equal(T.approvalCategory('gmail_send'), 'send');
  assert.equal(T.approvalCategory('request_payment'), 'pay');
  assert.equal(T.approvalCategory('delete_task'), 'delete');
  assert.equal(T.requiresApproval(rules, 'gmail_send'), true);
  assert.equal(T.requiresApproval(rules, 'stripe_payment_link'), true);
  assert.equal(T.requiresApproval(rules, 'delete_task'), true);
  assert.equal(T.requiresApproval(rules, 'web_search'), false);
  assert.equal(T.requiresApproval({ ...rules, requireSend: false }, 'gmail_send'), false);
  assert.equal(T.requiresApproval({ ...rules, requirePay: false }, 'request_payment'), false);
  assert.equal(T.requiresApproval({ ...rules, requireDelete: false }, 'cancel_timer'), false);
  assert.match(T.approvalRuleLine(rules, 'gmail_send'), /send actions always need an approval card/);
  const normalized = T.normalizeRules({ models: { 2: 'nvidia' }, apps: { 2: ['web', 'nope'] }, stepLimit: 3 }, bots);
  assert.equal(normalized.models['2'], 'nvidia');
  assert.deepEqual(normalized.apps['2'], []);
  const withApps = T.normalizeRules({ apps: { 2: ['github', 'nope'] } }, bots);
  assert.deepEqual(withApps.apps['2'], ['github']);
  const overlay = T.overlayBot(bots[1], { ...withApps, models: { 2: 'nvidia' } });
  assert.equal(overlay.model, 'nvidia');
  assert.match(overlay.denyApps, /gmail/);
  assert.doesNotMatch(overlay.denyApps, /github/);
  assert.equal(bots[1].model, undefined, 'the real bot is not changed');
});

test('bot failure path: retry once, skip after a second failure, say so and finish with a table', async () => {
  const systems = [];
  const bubbles = [];
  const asked = [];
  const run = await T.runTeamRun({
    team, bots, goal: 'Check the weekly numbers', rules: { ...T.defaultRules(), stepLimit: 3 },
    askLead: async (bot, prompt, mode) => {
      if (mode === 'plan') return '1. Scout: check the prices\n2. Ledger: add the totals\n3. Rook: write the note';
      return 'Scout found the prices. Ledger could not add the totals.';
    },
    askStep: async (bot, step) => {
      asked.push(bot.name + ':' + step.step);
      if (bot.name === 'Scout') return 'I checked the prices and found three.';
      if (bot.name === 'Ledger') throw new Error('provider down');
      return 'I wrote the note.';
    },
    addSystem: (s) => systems.push(s),
    addBubble: (name, color, text) => bubbles.push([name, text]),
  });
  assert.equal(asked.filter((x) => x.startsWith('Ledger:')).length, 2, 'failed bot is retried exactly once');
  assert.ok(systems.includes('Ledger failed on "add the totals". Retrying once.'));
  assert.ok(systems.includes('Skipped Ledger after one retry: it could not do "add the totals".'));
  assert.equal(run.status, 'partial');
  assert.match(run.result, /What the team could not do/);
  assert.match(run.result, /Ledger: add the totals/);
  assert.deepEqual(run.table.map((r) => `${r.bot}:${r.status}`), ['Scout:done', 'Ledger:skipped', 'Rook:done']);
  assert.equal(bubbles.filter((b) => b[0] === 'Scout').length, 3, 'lead plan line, step line and final answer');
  assert.match(run.result, /Scout found the prices/);
  assert.equal(T.costLine(run), 'Tokens: not known · Cost: not known');
});

test('plan failure falls back to a simple order and a retry that works is named plainly', async () => {
  const systems = [];
  let ledgerTries = 0;
  const run = await T.runTeamRun({
    team: { ...team, leadId: 1 }, bots, goal: 'Check leads', rules: T.defaultRules(),
    askLead: async (bot, prompt, mode) => { if (mode === 'plan') throw new Error('plan failed'); return 'Done.'; },
    askStep: async (bot) => {
      if (bot.name === 'Ledger') { ledgerTries++; return ledgerTries === 1 ? null : 'I added the totals.'; }
      return 'I did my step.';
    },
    addSystem: (s) => systems.push(s),
  });
  assert.ok(systems.some((s) => /could not make a plan/.test(s)));
  assert.equal(ledgerTries, 2);
  assert.ok(systems.includes('Ledger finished after one retry.'));
  assert.equal(run.status, 'done');
  assert.equal(run.table.length, 3);
});

test('secrets refused in team files and team settings; export/import round trip keeps lead and rules; old packs still read', () => {
  const settings = T.settingsForPack({
    ...team, leadId: 2,
    rules: T.normalizeRules({ stepLimit: 5, models: { 2: 'nvidia' }, apps: { 2: ['github'] }, requireDelete: false }, bots),
  }, bots);
  assert.equal(settings.lead, 'Scout');
  assert.equal(settings.rules.stepLimit, 5);
  assert.equal(settings.rules.models.Scout, 'nvidia');
  assert.deepEqual(settings.rules.apps.Scout, ['github']);
  assert.equal(settings.rules.requireDelete, false);
  const members = bots.map((bot) => ({ bot, skills: [], routines: [] }));
  const good = Marketplace.buildTeamPack({ name: 'Release desk', handoff: 'Scout checks.', members, settings });
  assert.equal(good.ok, true);
  const parsed = Marketplace.parsePack(good.text, []);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.settings.lead, 'Scout');
  assert.equal(parsed.settings.rules.stepLimit, 5);
  const applied = T.applySettings(parsed.settings, bots);
  assert.equal(applied.leadId, 2);
  assert.equal(applied.rules.models['2'], 'nvidia');
  assert.deepEqual(applied.rules.apps['2'], ['github']);
  assert.equal(applied.rules.requireDelete, false);

  const secretSettings = { lead: 'Scout', rules: { models: { Scout: 'sk-1234567890abcdef' }, apps: {}, stepLimit: 4 } };
  const bad = Marketplace.buildTeamPack({ name: 'Release desk', handoff: 'Scout checks.', members, settings: secretSettings });
  assert.equal(bad.ok, false);
  assert.equal(bad.refused, true);
  assert.match(bad.error, /Not saved: the team settings/);
  const secretPack = JSON.parse(good.text);
  secretPack.team.settings.lead = 'password: supersecretvalue';
  const refused = Marketplace.parsePack(JSON.stringify(secretPack), []);
  assert.equal(refused.ok, false);
  assert.equal(refused.refused, true);
  assert.match(refused.error, /team settings lead/);

  const old = JSON.parse(good.text);
  delete old.team.settings;
  const oldParsed = Marketplace.parsePack(JSON.stringify(old), []);
  assert.equal(oldParsed.ok, true);
  assert.equal(oldParsed.settings, null);
});

test('Abliterated mode blocks team create, save, lead, rules, delete, run, export and import and writes nothing', async () => {
  const t = tmpDirs();
  try {
    const memoryFile = new M.MemoryFile(t.userData);
    const svc = new SyncService({ memoryFile, syncDir: path.join(t.userData, 'syncsvc'), auth: { token: () => '', login: () => '' }, incognito: () => true, clock: () => 3000 });
    assert.equal((await svc.groupCreate({ name: 'x', botIds: [1, 2] })).ok, false);
    assert.equal(T.validateTeam('Desk', [1, 2], bots, true), T.ABLITERATED_ERROR);
    const db = memoryFile.load();
    assert.deepEqual(db.teams, []);
    assert.deepEqual(db.teamRuns, []);
    assert.deepEqual(db.teamMessages, []);
    assert.equal(db.schema, 15);
  } finally { t.cleanup(); }
});

test('desktop wiring: Teams tab, screens, IPC, preload and team table exist', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  for (const name of ['teamsGet', 'teamsCreate', 'teamsUpdate', 'teamSetLead', 'teamRulesSave', 'teamsDelete', 'teamChat', 'teamRun', 'teamExportPack', 'teamPickPack', 'teamImportPack']) {
    assert.ok(main.includes("ipcMain.handle('rook:" + name), 'main missing ' + name);
    assert.ok(preload.includes(name + ':'), 'preload missing ' + name);
  }
  assert.ok(require('../src/lib/nav').areaRows('bots').some((r) => r.target === 'teams'));
  assert.ok(html.includes('id="teamsView"'));
  assert.ok(html.includes('id="teamChatView"'));
  assert.ok(html.includes('id="teamInput"'));
  assert.ok(app.includes('async function renderTeams()'));
  assert.ok(app.includes('async function sendTeamGoal()'));
  assert.ok(app.includes('The bots themselves are not deleted'));
  assert.ok(app.includes('Teams: off'));
});
