'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Agent = require('../src/lib/agent');
const Honest = require('../src/lib/honest');
const Endpoints = require('../src/lib/endpoints');

function ep() { return Endpoints.gemini('k'); }

test('honest check flags narrow action claims but not normal talk', () => {
  for (const line of [
    'I can set an alarm for 9am.',
    'Would you like me to set an alarm for 9am?',
    'I will email him later.',
    "I haven't sent it.",
    'The alarm was not set.',
    'No alarm was set.',
    'To set an alarm, call set_timer.',
  ]) {
    assert.deepEqual(Honest.claims(line, 'set an alarm for 9am'), [], line);
  }
  const alarm = Honest.claims('Alarm set for 9:00 am.', 'set an alarm for 9am').find((c) => c.word === 'set');
  assert.deepEqual(alarm.expectedTools, ['set_timer']);
  assert.ok(Honest.firstUnbacked([alarm], []));
  assert.equal(Honest.firstUnbacked([alarm], ['set_timer']), null);

  const opened = Honest.claims('I opened the page.').find((c) => c.word === 'opened');
  assert.equal(Honest.firstUnbacked([opened], ['open_url']), null);
  const emailed = Honest.claims('I emailed him.').find((c) => c.word === 'emailed');
  assert.deepEqual(emailed.expectedTools, ['mail_send']);
  assert.ok(Honest.firstUnbacked([emailed], ['open_url']));
  assert.equal(Honest.firstUnbacked([emailed], ['mail_send']), null);
  assert.equal(Honest.PLAIN_LINE, 'I did not do that. My model did not run the step. Want me to try again?');
});

test('desktop loop sends one nudge then accepts a backed claim', async () => {
  const replies = [
    'I created a file.',
    '{"tool":"make_file","args":{"name":"a.txt","content":"hi"}}',
    'I created a file.',
  ];
  const seen = [];
  const chatImpl = async (endpoint, system, messages) => {
    seen.push(messages.map((m) => ({ role: m.role, content: m.content })));
    return replies.shift();
  };
  let ran = 0;
  const tools = {
    run: async (call) => {
      ran++;
      assert.equal(call.name, 'make_file');
      return { ok: true, text: 'File made: a.txt' };
    },
  };
  const out = await Agent.run({
    endpoints: [ep()], system: 's', history: [{ role: 'user', content: 'make a file' }],
    tools, chatImpl, retryDelayMs: 0,
  });
  assert.equal(out, 'I created a file.');
  assert.equal(ran, 1);
  assert.equal(seen.length, 3);
  assert.match(seen[1][seen[1].length - 1].content, /^ACTION CHECK:/);
  assert.match(seen[1][seen[1].length - 1].content, /make_file/);
});

test('desktop loop returns the plain line when no tool backs the claim after one retry', async () => {
  const replies = ['I emailed him.', 'I emailed him.'];
  const seen = [];
  const chatImpl = async (endpoint, system, messages) => {
    seen.push(messages.map((m) => ({ role: m.role, content: m.content })));
    return replies.shift();
  };
  let ran = 0;
  const out = await Agent.run({
    endpoints: [ep()], system: 's', history: [{ role: 'user', content: 'email him' }],
    tools: { run: async () => { ran++; return { ok: true, text: 'x' }; } },
    chatImpl, retryDelayMs: 0,
  });
  assert.equal(out, Honest.PLAIN_LINE);
  assert.equal(ran, 0);
  assert.equal(seen.length, 2);
  assert.match(seen[1][seen[1].length - 1].content, /mail_send/);
});

test('desktop loop does not retry a backed claim', async () => {
  const replies = [
    '{"tool":"make_file","args":{"name":"a.txt","content":"hi"}}',
    'I created a file.',
  ];
  const seen = [];
  const chatImpl = async (endpoint, system, messages) => {
    seen.push(messages.length);
    return replies.shift();
  };
  const out = await Agent.run({
    endpoints: [ep()], system: 's', history: [{ role: 'user', content: 'make a file' }],
    tools: { run: async () => ({ ok: true, text: 'File made: a.txt' }) },
    chatImpl, retryDelayMs: 0,
  });
  assert.equal(out, 'I created a file.');
  assert.equal(seen.length, 2);
});
