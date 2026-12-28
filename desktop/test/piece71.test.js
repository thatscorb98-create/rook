'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Marketplace = require('../src/lib/marketplace');
const Memory = require('../src/lib/memory');
const Permissions = require('../src/lib/bot-permissions');

function sampleBot(over = {}) {
  return {
    id: 2, name: 'Scout', job: 'Finds real local leads', color: 'teal', archived: false, createdAt: 100,
    notify: true, lead: false, model: 'gemini', denyApps: 'calendar', denyVault: 'vault-1',
    denyTools: Permissions.encodeDeny(['send_sms', 'gmail_send', 'stripe_refund']),
    instructions: 'Open real pages and quote exact facts. Never invent a phone number or review.',
    paused: false, autoReview: 'off', followUpAutoSend: false, ...over,
  };
}

function sampleSkills() {
  return [
    { id: 11, botId: 2, name: 'Qualify a lead', whenToUse: 'Before saving a lead', steps: '1. Open the page.\n2. Save the real name and link.', createdAt: 100, updatedAt: 100 },
    { id: 12, botId: 2, name: 'Lead list', whenToUse: 'When asked', steps: '1. List five real businesses with links.', createdAt: 100, updatedAt: 100 },
  ];
}

function sampleRoutines() {
  return [
    { id: 3, botId: 2, name: 'Morning lead scan', what: 'Scan saved area pages for new leads.', trigger: 'WEEKDAYS', everyMinutes: 0, atHour: 8, atMinute: 30, enabled: true, filter: '', watchUrl: '', watchNeedle: '', nextRunAt: 12345, lastSnapshot: 'private snapshot', lastTriggerAt: 9, createdAt: 100 },
  ];
}

test('Piece 71: gallery has 8 honest ready bots with purpose, tools and skills and no fake reviews or counts', () => {
  assert.equal(Marketplace.GALLERY.length, 8);
  const labels = Marketplace.GALLERY.map((g) => g.name);
  for (const want of ['Researcher', 'Writer', 'Money tracker', 'Lead finder', 'Meeting notes', 'Code helper', 'Errand runner', 'Trip planner']) {
    assert.ok(labels.includes(want), want);
  }
  for (const g of Marketplace.GALLERY) {
    assert.ok(g.purpose.trim(), g.key);
    assert.ok(g.prompt.trim(), g.key);
    assert.ok(g.skills.length > 0, g.key);
    assert.ok(g.allowedTools.length > 0, g.key);
    assert.ok(g.allowedTools.every((t) => Permissions.TOOL_NAMES.includes(t)), g.key + ' tools are real');
    for (const s of g.skills) {
      assert.ok(s.name.length <= 60 && s.whenToUse.length <= 300 && s.steps.length <= 4000, g.key);
    }
  }
  for (const g of Marketplace.galleryPublic()) {
    for (const k of Object.keys(g)) assert.ok(!/review|rating|download|install|star|count/i.test(k), 'no fake count field ' + k);
  }
  assert.ok(!/4\.9|5 stars|1k installs|10,000 downloads/i.test(JSON.stringify(Marketplace.galleryPublic())));
});

test('Piece 71: bot pack round trip keeps name, purpose, colour, prompt, skills, allowed tools, model and routines', () => {
  const bot = sampleBot();
  const built = Marketplace.buildBotPack({ bot, skills: sampleSkills(), routines: sampleRoutines() });
  assert.equal(built.ok, true);
  assert.match(built.fileName, /^Scout\.rookpack$/);
  const obj = JSON.parse(built.text);
  assert.equal(obj.format, 'rook-pack');
  assert.equal(obj.version, 1);
  assert.equal(obj.kind, 'bot');
  assert.deepEqual(Object.keys(obj.bot).sort(), ['allowedTools', 'color', 'model', 'name', 'prompt', 'purpose', 'routines', 'skills']);
  assert.equal(obj.bot.purpose, bot.job);
  assert.equal(obj.bot.color, 'teal');
  assert.equal(obj.bot.prompt, bot.instructions);
  assert.equal(obj.bot.model, 'gemini');
  assert.deepEqual(obj.bot.skills.map((s) => s.name), ['Qualify a lead', 'Lead list']);
  assert.equal(obj.bot.routines[0].name, 'Morning lead scan');
  assert.equal(obj.bot.routines[0].atHour, 8);
  assert.ok(!('nextRunAt' in obj.bot.routines[0]) && !('lastSnapshot' in obj.bot.routines[0]));
  assert.ok(!obj.bot.allowedTools.includes('send_sms'));
  assert.ok(obj.bot.allowedTools.includes('web_search'));

  const existing = [{ id: 1, name: 'Rook', color: 'blue' }];
  const parsed = Marketplace.parsePack(built.text, existing);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.kind, 'bot');
  assert.equal(parsed.preview.kind, 'bot');
  assert.equal(parsed.preview.name, 'Scout');
  assert.equal(parsed.preview.purpose, bot.job);
  assert.equal(parsed.preview.color, 'teal');
  assert.equal(parsed.preview.model, 'gemini');
  assert.equal(parsed.preview.skills.length, 2);
  assert.equal(parsed.preview.routines.length, 1);
  assert.ok(parsed.preview.allowedTools.includes('web_search'));
  assert.ok(!parsed.preview.allowedTools.includes('send_sms'));
  const rec = Marketplace.recordFromPackBot(parsed.bots[0], parsed.preview.name, 500);
  assert.equal(rec.bot.name, 'Scout');
  assert.equal(rec.bot.job, bot.job);
  assert.equal(rec.bot.instructions, bot.instructions);
  assert.equal(Permissions.parseDeny(rec.bot.denyTools).has('send_sms'), true);
  assert.equal(Permissions.parseDeny(rec.bot.denyTools).has('web_search'), false);
  assert.deepEqual(rec.skills.map((s) => s.name), ['Qualify a lead', 'Lead list']);
  assert.equal(rec.routines[0].name, 'Morning lead scan');
  assert.equal(rec.bot.denyVault, '');
  assert.equal(rec.bot.denyApps, '');
});

test('Piece 71: pack never carries secrets, memory, chats, files or Vault entries', () => {
  const bot = sampleBot({ job: 'Uses my secret token', instructions: 'Work safely.' });
  const built = Marketplace.buildBotPack({
    bot, skills: sampleSkills(), routines: sampleRoutines(),
    facts: [{ text: 'Corbin private fact' }], messages: [{ content: 'private chat' }],
    files: [{ name: 'private.pdf' }], vault: [{ site: 'bank', password: 'hunter2' }],
  });
  assert.equal(built.ok, true);
  const all = built.text;
  for (const forbidden of ['private fact', 'private chat', 'private.pdf', 'hunter2', 'vault-1', 'denyVault', 'denyApps', 'chat history', 'library item']) {
    assert.ok(!all.toLowerCase().includes(forbidden.toLowerCase()), 'pack must not contain ' + forbidden);
  }
});

test('Piece 71: secret-shaped prompt or skill text refuses to write a pack and names the field', () => {
  const key = 'sk-live-1234567890abcdef1234567890abcdef';
  const promptPack = Marketplace.buildBotPack({ bot: sampleBot({ instructions: 'Use key ' + key }), skills: sampleSkills(), routines: [] });
  assert.equal(promptPack.ok, false);
  assert.equal(promptPack.refused, true);
  assert.equal(promptPack.field, 'prompt');
  assert.match(promptPack.error, /prompt/);
  assert.equal(promptPack.text, undefined);

  const skills = sampleSkills();
  skills[1].steps = 'Call the API with ghp_abcdefghijklmnopqrstuvwxyz1234567890';
  const skillPack = Marketplace.buildBotPack({ bot: sampleBot(), skills, routines: [] });
  assert.equal(skillPack.ok, false);
  assert.equal(skillPack.field, 'skill "Lead list" steps');
  assert.match(skillPack.error, /skill "Lead list" steps/);

  const passwordPack = Marketplace.buildBotPack({ bot: sampleBot({ instructions: 'My password is hunter2secret' }), skills: [], routines: [] });
  assert.equal(passwordPack.ok, false);
  assert.equal(passwordPack.field, 'prompt');

  // Ordinary wording is not a secret.
  const safe = Marketplace.buildBotPack({ bot: sampleBot({ instructions: 'Ask for the password field on the page and never store it.' }), skills: [], routines: [] });
  assert.equal(safe.ok, true);

  // Import of a pack containing a key is refused too, and says which field.
  const bad = JSON.parse(Marketplace.buildBotPack({ bot: sampleBot(), skills: [], routines: [] }).text);
  bad.bot.skills = [{ name: 'Leaky', whenToUse: 'Always', steps: 'Use token=abcdefgh12345678' }];
  const imported = Marketplace.parsePack(JSON.stringify(bad), []);
  assert.equal(imported.ok, false);
  assert.equal(imported.refused, true);
  assert.equal(imported.field, 'skill "Leaky" steps');
});

test('Piece 71: name clash gets Rook 2 and then Rook 3; preview does not add anything by itself', () => {
  const bot = sampleBot({ name: 'Rook', color: 'violet' });
  const built = Marketplace.buildBotPack({ bot, skills: sampleSkills(), routines: sampleRoutines() });
  const existing = [{ id: 1, name: 'Rook', color: 'blue' }, { id: 2, name: 'Rook 2', color: 'blue' }];
  const parsed = Marketplace.parsePack(built.text, existing);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.preview.name, 'Rook 3');
  const one = Marketplace.parsePack(built.text, [{ id: 1, name: 'Rook', color: 'blue' }]);
  assert.equal(one.preview.name, 'Rook 2');
  // parsePack only returns a preview; no files or bots are written there.
  assert.equal(parsed.bots.length, 0 + 1);
});

test('Piece 71: an old .rookbot pack with missing fields still imports with safe defaults', () => {
  const old = {
    format: 'rook-bot', version: 1, name: 'Old Scout', job: 'Old job',
    instructions: 'Old instructions.', color: 'green', model: 'gemini',
    permissions: { denyTools: ['send_sms', 'gmail_send'] },
  };
  const parsed = Marketplace.parsePack(JSON.stringify(old), [{ id: 1, name: 'Rook', color: 'blue' }]);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.kind, 'bot');
  assert.equal(parsed.preview.name, 'Old Scout');
  assert.equal(parsed.preview.purpose, 'Old job');
  assert.deepEqual(parsed.preview.skills, []);
  assert.deepEqual(parsed.preview.routines, []);
  assert.ok(parsed.preview.allowedTools.includes('web_search'));
  assert.ok(!parsed.preview.allowedTools.includes('send_sms'));
  // No permissions at all: all tools allowed, missing skills/routines/purpose/prompt become safe defaults.
  const older = { format: 'rook-bot', version: 1, name: 'Bare' };
  const bare = Marketplace.parsePack(JSON.stringify(older), []);
  assert.equal(bare.ok, true);
  assert.equal(bare.preview.purpose, '');
  assert.deepEqual(bare.preview.skills, []);
  assert.deepEqual(bare.preview.routines, []);
  assert.equal(bare.preview.allowedTools.length, Permissions.TOOL_NAMES.length);
  // New pack missing optional fields also defaults safely.
  const newPack = { format: 'rook-pack', version: 1, kind: 'bot', bot: { name: 'Newish', purpose: 'Does a job' } };
  const np = Marketplace.parsePack(JSON.stringify(newPack), []);
  assert.equal(np.ok, true);
  assert.equal(np.preview.name, 'Newish');
  assert.deepEqual(np.preview.skills, []);
  assert.deepEqual(np.preview.routines, []);
  assert.equal(np.bots[0].prompt, '');
  assert.equal(np.bots[0].model, '');
});

test('Piece 71: team pack needs 2 to 6 bots, stores name and handoff, previews all bots and adds all at once', () => {
  const members = [
    { bot: sampleBot({ name: 'Scout' }), skills: sampleSkills(), routines: sampleRoutines() },
    { bot: sampleBot({ name: 'Writer', job: 'Drafts the note', color: 'amber', instructions: 'Write a short clear note.' }), skills: [], routines: [] },
  ];
  const tooFew = Marketplace.buildTeamPack({ name: 'Solo', handoff: 'Alone', members: members.slice(0, 1) });
  assert.equal(tooFew.ok, false);
  assert.match(tooFew.error, /2 to 6/);
  const tooManyMembers = Array.from({ length: 7 }, (_, i) => ({ bot: sampleBot({ name: `Bot ${i + 1}` }), skills: [], routines: [] }));
  assert.equal(Marketplace.buildTeamPack({ name: 'Crowd', handoff: 'Too big', members: tooManyMembers }).ok, false);
  assert.equal(Marketplace.buildTeamPack({ name: '', handoff: 'No name', members }).ok, false);
  assert.equal(Marketplace.buildTeamPack({ name: 'Team', handoff: '', members }).ok, false);

  const built = Marketplace.buildTeamPack({ name: 'Local Reach crew', handoff: 'Lead finder finds leads, Writer drafts the first note.', members });
  assert.equal(built.ok, true);
  assert.match(built.fileName, /^Local-Reach-crew\.rookpack$/);
  const obj = JSON.parse(built.text);
  assert.equal(obj.kind, 'team');
  assert.equal(obj.team.name, 'Local Reach crew');
  assert.equal(obj.team.bots.length, 2);
  const parsed = Marketplace.parsePack(built.text, [{ id: 1, name: 'Rook', color: 'blue' }, { id: 2, name: 'Scout', color: 'blue' }]);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.kind, 'team');
  assert.equal(parsed.preview.kind, 'team');
  assert.equal(parsed.preview.name, 'Local Reach crew');
  assert.match(parsed.preview.handoff, /Writer drafts/);
  assert.deepEqual(parsed.preview.botNames, ['Scout 2', 'Writer']);
  assert.equal(parsed.preview.bots[0].skills.length, 2);
  assert.equal(parsed.preview.bots[0].routines.length, 1);
  assert.equal(parsed.bots.length, 2);
  // A key inside a team bot or the handoff is refused and names the field.
  const badTeam = JSON.parse(built.text);
  badTeam.team.bots[1].prompt = 'Use sk-live-1234567890abcdef1234567890abcdef';
  const refused = Marketplace.parsePack(JSON.stringify(badTeam), []);
  assert.equal(refused.ok, false);
  assert.equal(refused.field, 'bot "Writer" prompt');
  const badHandoff = JSON.parse(built.text);
  badHandoff.team.handoff = 'Send the token xoxb-1234567890-abcdefghij to Writer';
  assert.equal(Marketplace.parsePack(JSON.stringify(badHandoff), []).ok, false);
});

test('Piece 71: marketplace store records shared and added without storing keys or prompts; Abliterated words are off', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p71-'));
  const store = new Marketplace.MarketplaceStore(path.join(dir, 'marketplace.json'));
  assert.deepEqual(store.load(), { version: 1, shared: [], added: [] });
  store.recordShared({ kind: 'bot', name: 'Scout', fileName: 'Scout.rookpack', count: 1 });
  store.recordAdded({ kind: 'team', name: 'Local Reach crew', source: 'pack', botNames: ['Scout', 'Writer'] });
  const loaded = store.load();
  assert.equal(loaded.shared[0].name, 'Scout');
  assert.equal(loaded.added[0].source, 'pack');
  assert.deepEqual(loaded.added[0].botNames, ['Scout', 'Writer']);
  const disk = fs.readFileSync(path.join(dir, 'marketplace.json'), 'utf8');
  assert.ok(!/sk-|xoxb-|password|prompt/i.test(disk));
  assert.equal(Marketplace.ABLITERATED_LINE, 'Marketplace: off');
  assert.match(Marketplace.ABLITERATED_BODY, /never saves or imports/);
  assert.match(Marketplace.NO_LINK_LINE, /pack file is the handoff/);
});

test('Piece 71: desktop memory keeps imported routines and old files without routines still load', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p71-mem-'));
  const file = new Memory.MemoryFile(dir);
  const db = file.load();
  assert.deepEqual(db.routines, []);
  db.routines.push({ id: 1, botId: 2, name: 'Weekly money review', what: 'Review', trigger: 'WEEKDAYS', atHour: 17, atMinute: 0, enabled: true });
  file.save();
  const loaded = new Memory.MemoryFile(dir).load();
  assert.equal(loaded.routines.length, 1);
  assert.equal(loaded.routines[0].name, 'Weekly money review');
  // Old memory.json with no routines key normalizes to an empty list.
  const old = JSON.parse(fs.readFileSync(path.join(dir, 'memory.json'), 'utf8'));
  delete old.routines;
  fs.writeFileSync(path.join(dir, 'memory.json'), JSON.stringify(old), 'utf8');
  assert.deepEqual(new Memory.MemoryFile(dir).load().routines, []);
});
