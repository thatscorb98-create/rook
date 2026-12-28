'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Steps = require('../src/lib/steps');
const Agent = require('../src/lib/agent');

const call = (name, args = {}, note = '') => ({ name, args, ...(note ? { note } : {}) });

test('piece 57: normal multi-step run posts first-person progress notes and zero machine text', async () => {
  const replies = [
    JSON.stringify({ tool: 'web_search', args: { query: 'small auto repair shops in Cleveland' }, note: 'Let me look up the shops around Cleveland' }),
    JSON.stringify({ tool: 'web_search', args: { query: 'Cleveland auto repair weak website' }, note: 'found 10. now checking which ones have a weak site' }),
    JSON.stringify({ tool: 'open_url', args: { url: 'https://example.com/shops' }, note: 'found 10. now checking which ones have a weak site' }),
    JSON.stringify({ tool: 'make_file', args: { name: 'cleveland-auto-shops.md', content: '# Shops' }, note: 'writing this up for you' }),
    'Here are the shops. I put the table in the file.',
  ];
  const seen = [];
  const out = await Agent.run({
    endpoints: [{ provider: 'gemini', displayName: 'Gemini', baseUrl: 'https://x', key: 'k', model: 'm' }],
    system: 's', history: [{ role: 'user', content: 'find shops in Cleveland' }],
    tools: { run: async (c) => ({ ok: true, text: c.name === 'web_search' ? 'Found 3 results' : 'URL: https://example.com/shops\nTitle: Shops\nText: ok' }) },
    chatImpl: async () => replies.shift(),
    onStepStart: (label, info) => seen.push({ state: 'running', label, info }),
    onStepEnd: (label, ok, text, file, info) => seen.push({ state: 'end', label, ok, info }),
  });
  assert.match(out, /^Here are the shops\./);
  const notes = seen.filter((s) => s.state === 'running' && s.info.note).map((s) => s.info.note);
  assert.deepEqual(notes, [
    'let me look up the shops around cleveland',
    'writing this up for you',
  ]);
  // Consecutive searches and the page read in the same group merged into one note; the write got its own.
  for (const n of notes) {
    assert.equal(n, n.toLowerCase());
    assert.equal(/[{}]|web_search|open_url|make_file|https?:\/\/|delegat/i.test(n), false, 'machine text in note: ' + n);
  }
  const raw = seen.find((s) => s.state === 'running').info.raw;
  assert.deepEqual(JSON.parse(raw), { tool: 'web_search', args: { query: 'small auto repair shops in Cleveland' } });
  assert.equal(seen.filter((s) => s.state === 'running').some((s) => String(s.label).includes('Searching the web') && s.info.note.includes('Searching')), false);
  // The renderer keeps raw out of the default DOM and uses only a tiny ... control.
  const renderer = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
  assert.equal(renderer.includes('Show command'), false);
  assert.match(renderer, /el\('pre', 'step-raw note-raw hidden', ''\)/);
  assert.match(renderer, /rawEl\.textContent = String\(row\._raw \|\| ''\)/);
  assert.match(renderer, /el\('span', 'note-working', 'working'\)/);
});

test('piece 57: helper calls are narrated as asking and reporting back, never delegat', () => {
  const steps = [
    { call: call('spawn_agent', { name: 'helper2', brief: 'check the opening hours' }, "i'm asking helper 2 to check the opening hours"), ok: true, text: 'Helper started' },
    { call: call('read_inbox', {}, 'i have the hours now'), ok: true, text: 'From helper2: two of them are closed on sundays.\nLink: https://example.com' },
  ];
  const plan = Steps.planNotes(steps);
  assert.equal(plan.length, 2);
  assert.equal(plan[0].note, "i'm asking helper 2 to check the opening hours");
  assert.equal(plan[1].note, 'helper 2 says two of them are closed on sundays');
  for (const p of plan) assert.equal(/delegat/i.test(p.note), false);
});

test('piece 57: missing helper is replaced by the main bot in plain words', () => {
  const missing = Steps.resultNote(call('spawn_agent', { name: 'helper1', brief: 'check hours' }), false, 'Helpers are not available here. The main bot does this part itself instead.', { helperFallback: true });
  assert.equal(missing, "no helper for that, i'll do it");
  const missingBot = Steps.resultNote(call('delegate_to_bot', { bot: 'Scout', task: 'check hours' }), false, 'No active helper bot named "Scout" is available.', { helperFallback: true });
  assert.equal(missingBot, "no helper for that, i'll do it");
  assert.equal(/delegat|helper is not available/i.test(missing + missingBot), false);
});

test('piece 57: a failed step reads as one plain sentence plus the partial result', async () => {
  const failed = Steps.resultNote(call('open_url', { url: 'https://example.com' }), false, 'Error: HTTP 404');
  assert.equal(failed, "that hit a wall, so i'm trying another way");
  const replies = ['{"tool":"open_url","args":{"url":"https://example.com"},"note":"let me open that page"}', '{"tool":"read_page","args":{},"note":"trying another way"}', '{"tool":"open_url","args":{"url":"https://example.com"},"note":"still trying"}'];
  const out = await Agent.run({
    endpoints: [{ provider: 'gemini', displayName: 'Gemini', baseUrl: 'https://x', key: 'k', model: 'm' }],
    system: 's', history: [{ role: 'user', content: 'open page' }],
    tools: { run: async () => ({ ok: true, text: 'URL: https://example.com\nTitle: Example' }) },
    chatImpl: async () => replies.shift(), maxSteps: 2,
  });
  assert.match(Agent.visibleAnswer(out), /^i hit my step limit, so i am writing the answer now from what i already found\./);
  assert.match(out, /What I found so far:/);
  assert.equal(/Tool output|Step 4 complete|Run finished|The step |stack trace|```/.test(out), false);
});

test('piece 57: merge rule keeps at most one note for several calls in a row', () => {
  const steps = [
    { call: call('web_search', { query: 'a' }, 'let me search for shops'), text: 'Found 3 results' },
    { call: call('web_search', { query: 'b' }, 'checking more shops'), text: 'Found 4 results' },
    { call: call('open_url', { url: 'https://a.com' }, 'opening a shop site'), text: 'Title: A' },
    { call: call('web_search', { query: 'c' }, 'one more search'), text: 'Found 2 results' },
    { call: call('make_file', { name: 'shops.md' }, 'writing this up for you'), text: 'Saved' },
  ];
  const plan = Steps.planNotes(steps);
  assert.equal(plan.filter((p) => p.index <= 3).length, 1);
  assert.equal(plan.length, 2);
  assert.equal(plan[0].note, 'let me search for shops');
  assert.equal(plan[1].note, 'writing this up for you');
  // Fallback wording is human too when the model gives no note.
  assert.equal(Steps.fallbackNote(call('web_search', { query: 'x' })), 'looking that up');
  assert.equal(Steps.fallbackNote(call('spawn_agent', { name: 'helper2', brief: 'check hours' })), "i'm asking helper 2 to check hours");
});

test('piece 57: phone and desktop note wording matches for the same step list', () => {
  // Mirrored exactly in app/src/test/java/com/corbin/pocketagent/Piece57Test.kt.
  const steps = [
    { call: call('web_search', { query: 'shops' }, 'let me look up the shops around cleveland'), text: 'Found 3 results' },
    { call: call('web_search', { query: 'hourly' }, 'checking hours'), text: 'Found 3 results' },
    { call: call('spawn_agent', { name: 'helper2', brief: 'check the opening hours' }), text: 'Helper started' },
    { call: call('read_inbox', {}), text: 'From helper2: two of them are closed on sundays' },
    { call: call('make_file', { name: 'shops.md' }), text: 'Saved' },
  ];
  const notes = Steps.planNotes(steps).map((p) => p.note);
  assert.deepEqual(notes, [
    'let me look up the shops around cleveland',
    "i'm asking helper 2 to check the opening hours",
    'helper 2 says two of them are closed on sundays',
    'writing this up for you',
  ]);
});
