'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Agent = require('../src/lib/agent');
const Steps = require('../src/lib/steps');
const Skills = require('../src/lib/skills');
const Prompt = require('../src/lib/prompt');
const Endpoints = require('../src/lib/endpoints');
const Memory = require('../src/lib/memory');
const Files = require('../src/lib/files');
const Tools = require('../src/lib/tools');
const Readers = require('../src/lib/readers');
const { tmpDirs, tinyPng } = require('./helpers');

test('parseReply strips OFFER_SKILL anywhere and still reports a real offer', () => {
  const variants = [
    '1. Open Settings.\n2. Tap Apps.\n3. Tap Rook.\nOFFER_SKILL: yes',
    '1. Open Settings.\n2. Tap Apps.\n3. Tap Rook. OFFER_SKILL: yes',
    '1. Open Settings.\n2. Tap Apps.\n3. Tap Rook.\n- `OFFER_SKILL: yes`',
    '**1. Open Settings.**\n**2. Tap Apps.**\n**3. Tap Rook.**\n**OFFER_SKILL: yes**',
  ];
  for (const raw of variants) {
    const parsed = Agent.parseReply(raw);
    assert.equal(parsed.type, 'final');
    assert.equal(parsed.offerSkill, true);
    assert.match(parsed.text, /1\. Open Settings\./);
    assert.match(parsed.text, /3\. Tap Rook\./);
    assert.doesNotMatch(parsed.text, /OFFER_SKILL/);
  }
  const no = Agent.parseReply('Just a chat reply.\nOFFER_SKILL: no');
  assert.equal(no.text, 'Just a chat reply.');
  assert.equal(no.offerSkill === true, false);
  assert.doesNotMatch(no.text, /OFFER_SKILL/);
});

test('parseReply turns raw make_image/run_command prose and tags into Tool calls', () => {
  const raw = 'done\nmake_image({ "prompt": "a realistic shipping postage label for FedEx with barcode, tracking number, sender and recipient addresses, high detail" })';
  const parsed = Agent.parseReply(raw);
  assert.equal(parsed.type, 'tool');
  assert.equal(parsed.call.name, 'make_image');
  assert.equal(parsed.call.args.prompt, 'a realistic shipping postage label for FedEx with barcode, tracking number, sender and recipient addresses, high detail');
  assert.doesNotMatch(JSON.stringify(parsed.call.args), /make_image\(/);

  const command = Agent.parseReply('run_command({"command":"ls -la"})');
  assert.equal(command.type, 'tool');
  assert.equal(command.call.name, 'run_command');
  assert.equal(command.call.args.command, 'ls -la');

  const spaced = Agent.parseReply('make_image: {"prompt":"a rook on a board"}');
  assert.equal(spaced.type, 'tool');
  assert.equal(spaced.call.args.prompt, 'a rook on a board');

  const tag = Agent.parseReply('<function=make_image>{"prompt":"a rook"}</function>');
  assert.equal(tag.type, 'tool');
  assert.equal(tag.call.args.prompt, 'a rook');
});

test('clean parse removes loose JSON arguments and raw text from steps', () => {
  const loose = Agent.parseReply('Done.\n```json\n{"prompt":"a hidden picture prompt"}\n```');
  assert.equal(loose.type, 'final');
  assert.doesNotMatch(loose.text, /a hidden picture prompt|"prompt"/);

  assert.equal(Steps.cleanNote('make_image({"prompt":"a rook"})'), '');
  assert.equal(Steps.cleanNote('made it OFFER_SKILL: yes'), 'made it');
  assert.doesNotMatch(Steps.thinkingOf({ thinking: 'call make_image({"prompt":"a rook"})' }), /make_image|\{/);
  assert.equal(Steps.resultNote({ name: 'make_image', args: {} }, false, 'Error: failed'), 'the picture did not work');
  assert.equal(Steps.resultLine('make_image', false, 'Error: failed'), 'The picture did not work.');
});

test('raw make_image reply runs, makes an image card file and leaves clean chat text', async () => {
  const t = tmpDirs();
  try {
    const memory = new Memory.MemoryService(new Memory.MemoryFile(t.userData));
    const files = new Files.FileStore({ docsDir: t.docs, tempDir: t.temp });
    const made = [];
    const runner = new Tools.ToolRunner({
      memory, files, readers: Readers,
      imageBytes: async () => tinyPng(),
      onFileMade: (f) => made.push(f),
      openFile: async () => 'opened',
    });
    let ask = 0;
    const replies = [
      'done\nmake_image({ "prompt": "a realistic shipping postage label for FedEx with barcode, tracking number, sender and recipient addresses, high detail" })',
      'Here is the picture.',
    ];
    const steps = [];
    const final = await Agent.run({
      endpoints: [Endpoints.gemini('k')],
      system: Prompt.normalSystem(''),
      history: [{ role: 'user', content: 'can you generate a picture of a fedex postage label' }],
      tools: runner,
      chatImpl: async () => replies[ask++],
      onStepStart: (label) => steps.push(label),
    });
    assert.equal(made.length, 1);
    assert.equal(fs.existsSync(made[0]), true);
    assert.match(path.basename(made[0]), /\.png$/);
    assert.equal(final, 'Here is the picture.');
    assert.doesNotMatch(final, /make_image|\{|\}|"prompt"/);
    assert.equal(steps.length, 1);
    assert.doesNotMatch(steps[0], /make_image|\{|\}/);
  } finally { t.cleanup(); }
});

test('skill offer is shown for a parsed method only, never for chat or Abliterated', () => {
  const parsed = Agent.parseReply('1. Open Settings.\n2. Tap Apps.\n3. Tap Rook.\nOFFER_SKILL: yes');
  assert.equal(Skills.shouldOfferSkill({
    isNormal: true, text: parsed.text, offerSkill: parsed.offerSkill, turnSteps: [],
  }), true);
  assert.equal(Skills.shouldOfferSkill({
    isNormal: false, text: parsed.text, offerSkill: parsed.offerSkill, turnSteps: [],
  }), false);
  const chat = Agent.parseReply('The capital of France is Paris.\nOFFER_SKILL: yes');
  assert.equal(chat.text, 'The capital of France is Paris.');
  assert.equal(Skills.shouldOfferSkill({
    isNormal: true, text: chat.text, offerSkill: chat.offerSkill, turnSteps: [],
  }), false);
  assert.match(Prompt.normalSystem(''), /never be written as visible prose/);
  assert.match(Prompt.normalSystem(''), /raw tool calls are removed at the parse layer/);
  assert.match(Prompt.abliteratedSystem(), /never offer to save a skill and never add an OFFER_SKILL line/);
});
