'use strict';
// Piece 66: web actions on a real page, the stop line, sign-in handoff and the permission gate.
const test = require('node:test');
const assert = require('node:assert/strict');
const WebActions = require('../src/lib/web-actions');
const Tools = require('../src/lib/tools');
const Permissions = require('../src/lib/bot-permissions');
const ApprovalInbox = require('../src/lib/approval-inbox');
const RunQueue = require('../src/lib/run-queue');
const Prompt = require('../src/lib/prompt');

function fakeWeb(opts = {}) {
  const calls = [];
  let page = Object.assign({ url: 'http://127.0.0.1:9396/form.html', title: 'DMV form', text: 'Name Email State', fields: [], buttons: ['Save', 'Submit'], links: [], hasPassword: false, hasCaptcha: false }, opts.page || {});
  const w = {
    calls,
    page: () => page,
    setPage(p) { page = Object.assign({}, page, p); },
    async open(url) { calls.push(['open', url]); page = Object.assign({}, page, { url }); return { ok: true, text: WebActions.formatReadPage(page), page }; },
    async snapshot() { return page; },
    async readPage() { calls.push(['readPage']); return { ok: true, text: WebActions.formatReadPage(page), page }; },
    async setBrowserNote(k, v) { calls.push(['note', k, v]); },
    async waitForSignIn() { calls.push(['waitForSignIn']); if (opts.onSignIn) opts.onSignIn(page, w); return true; },
    async inspect(action, target) {
      calls.push(['inspect', action, target]);
      if (opts.inspect) return opts.inspect(action, target, w);
      return { found: true, many: false, rid: 1, label: target, elementType: action === 'click' ? 'button' : 'text', inForm: false, href: '', isPassword: false, page };
    },
    async click(t) { calls.push(['click', t]); if (opts.onClick) opts.onClick(t, w); return { ok: true, label: t, text: `Clicked "${t}".`, page }; },
    async typeInto(f, v) { calls.push(['typeInto', f, v]); return { ok: true, label: f, text: `Typed into "${f}".`, page }; },
    async selectOption(f, v) { calls.push(['selectOption', f, v]); return { ok: true, label: f, value: v, text: `Picked "${v}" in "${f}".`, page }; },
    async toggleCheckbox(f, v) { calls.push(['toggleCheckbox', f, v]); return { ok: true, label: f, checked: !!v, text: `${v ? 'Ticked' : 'Unticked'} "${f}".`, page }; },
    async scroll(d) { calls.push(['scroll', d]); return { ok: true, text: 'Scrolled ' + d + '.', page }; },
    async waitFor(ms, text) { calls.push(['waitFor', ms, text]); return { ok: true, text: 'Ready.', page }; },
    async goBack() { calls.push(['goBack']); return { ok: true, text: 'Went back a page.', page }; },
    async screenshot() { calls.push(['screenshot']); return { ok: true, base64: Buffer.from('png').toString('base64'), mime: 'image/png', page }; },
  };
  return w;
}

function runnerFor(web, extra = {}) {
  return new Tools.ToolRunner(Object.assign({ web, hasVision: () => true, approve: extra.approve || (async () => true) }, extra));
}

test('locator order is label, aria-label, placeholder, name, id, css', () => {
  assert.deepEqual(WebActions.LOCATOR_ORDER, ['label', 'aria-label', 'placeholder', 'name', 'id', 'css']);
});

test('locator prefers visible label over every other match and never guesses', () => {
  const all = [
    { label: '', aria: 'Email', placeholder: 'Email', name: 'email', id: 'email', cssMatch: true, rid: 1 },
  ];
  let p = WebActions.pickLocator(all, 'Email');
  assert.equal(p.found, true);
  assert.equal(p.tier, 'aria-label');
  p = WebActions.pickLocator([{ label: 'Email', id: 'other', cssMatch: true, rid: 2 }, { id: 'email', cssMatch: true, rid: 1 }], 'Email');
  assert.equal(p.tier, 'label');
  assert.equal(p.candidate.rid, 2);
  p = WebActions.pickLocator([{ placeholder: 'Email', name: 'email', rid: 3 }], 'Email');
  assert.equal(p.tier, 'placeholder');
  p = WebActions.pickLocator([{ name: 'email', id: 'email', rid: 4 }], 'Email');
  assert.equal(p.tier, 'name');
  p = WebActions.pickLocator([{ id: 'email', cssMatch: true, rid: 5 }], 'Email');
  assert.equal(p.tier, 'id');
  p = WebActions.pickLocator([{ id: 'x', cssMatch: true, rid: 6 }], '#email');
  assert.equal(p.tier, 'css');
  assert.equal(p.candidate.rid, 6);
});

test('not-found and many-match return honest failures, not a guessed element', () => {
  assert.equal(WebActions.pickLocator([{ label: 'Name', rid: 1 }], 'Email').found, false);
  const many = WebActions.pickLocator([{ label: 'Email', rid: 1 }, { label: 'email', rid: 2 }], 'Email');
  assert.equal(many.found, true);
  assert.equal(many.many, true);
  assert.equal(many.matches.length, 2);
  assert.equal(WebActions.pickLocator([{ label: 'Email', visible: false, rid: 1 }], 'Email').found, false);
  assert.match(WebActions.NOT_FOUND('the email box'), /^i couldn't find the email box on that page$/);
  assert.match(WebActions.MANY_MATCH('the email box'), /more than one/);
});

test('every dangerous button word stops for approval, in any case', () => {
  assert.deepEqual(WebActions.DANGER_WORDS, ['pay', 'buy', 'submit', 'send', 'order', 'book', 'confirm', 'delete', 'unsubscribe', 'post']);
  for (const w of WebActions.DANGER_WORDS) {
    for (const text of [w, w.toUpperCase(), `Please ${w} now`, `  ${w}  `]) {
      const reason = WebActions.stopReason('click', text, { elementType: 'button', page: { url: 'http://127.0.0.1/form.html', title: 'Form', text: '' } });
      assert.ok(reason && reason.length > 0, `expected a stop reason for ${text}`);
    }
  }
  assert.equal(WebActions.stopReason('click', 'Continue', { elementType: 'button', inForm: false, page: { url: 'http://127.0.0.1/form.html', title: 'Form', text: '' } }), '');
});

test('payment pages, form submits, payment fields and payment URLs stop', () => {
  const payPage = { url: 'http://127.0.0.1/pay.html', title: 'Pay invoice', text: 'Card number' };
  assert.equal(WebActions.isPaymentPage(payPage), true);
  assert.ok(WebActions.stopReason('open_url', 'http://127.0.0.1/payment/checkout', {}));
  assert.ok(WebActions.stopReason('click', 'Continue', { elementType: 'button', page: payPage }));
  assert.ok(WebActions.stopReason('click', 'Continue', { elementType: 'submit', inForm: true, page: { url: 'http://127.0.0.1/form.html', title: 'Form', text: '' } }));
  assert.ok(WebActions.stopReason('type_into', 'Card number', { page: { url: 'http://127.0.0.1/form.html', title: 'Form', text: '' } }));
});

test('approval card is a clean list: page title, address, button and every typed value', () => {
  const copy = WebActions.approvalDetails({
    action: 'click',
    target: 'Pay $25',
    page: { title: 'Cleveland Water', url: 'http://127.0.0.1:9396/pay.html' },
    typed: [{ label: 'Name', value: 'Corbin' }, { label: 'Email', value: 'corbin@example.com' }],
    reason: 'paying or buying on the page',
  });
  assert.match(copy.detail, /^Page: Cleveland Water$/m);
  assert.match(copy.detail, /^Address: http:\/\/127\.0\.0\.1:9396\/pay\.html$/m);
  assert.match(copy.detail, /^Button: Pay \$25$/m);
  assert.match(copy.detail, /^Values typed by the bot:$/m);
  assert.match(copy.detail, /^- Name: Corbin$/m);
  assert.match(copy.detail, /^- Email: corbin@example\.com$/m);
  assert.equal(/[{}]/.test(copy.detail), false);
  assert.equal(/"[a-zA-Z_]+"\s*:/.test(copy.detail), false);
  assert.equal(copy.what, 'Click "Pay $25" on Cleveland Water');
});

test('sign-in prompt is exact and hasPassword pages need the user', () => {
  assert.equal(WebActions.SIGN_IN_PROMPT, "i need you to sign in, i'll wait");
  assert.equal(WebActions.signInNeeded({ hasPassword: true }), true);
  assert.equal(WebActions.signInNeeded({ hasPassword: false }), false);
  assert.equal(WebActions.signInNeeded({}), false);
});

test('narration is in person voice and never leaks a raw selector or URL', () => {
  assert.equal(WebActions.narration('open_url', { url: 'https://dmv.ohio.gov/appointments' }), 'opening the appointments page');
  assert.match(WebActions.narration('type_into', { field: 'Name', text: 'Corbin' }), /typing your name/);
  assert.match(WebActions.narration('click', { target: '#pay-btn' }), /tapping the button/);
  assert.equal(/#pay-btn|https?:|[{}\[\]]/.test(WebActions.narration('click', { target: '#pay-btn' })), false);
  assert.equal(WebActions.narration('open_url', { url: 'https://example.com' }), 'opening the example page');
});

test('deny cancels a dangerous click and the bot says so; the page is not touched', async () => {
  const web = fakeWeb();
  const answers = [];
  const runner = runnerFor(web, { approve: async (d) => { answers.push(d); return false; } });
  const res = await runner.run({ name: 'click', args: { target: 'Pay $25' } });
  assert.equal(res.ok, false);
  assert.match(res.text, /^Denied: cancelled — Click "Pay \$25" on DMV form\.$/);
  assert.equal(answers.length, 1);
  assert.equal(answers[0].action, 'web_action');
  assert.match(answers[0].detail, /^Button: Pay \$25$/m);
  assert.equal(web.calls.some((c) => c[0] === 'click'), false);
  assert.match(runner.webActionLog[runner.webActionLog.length - 1].line, /denied/);
});

test('approve runs the dangerous click only after yes and keeps every typed value on the card', async () => {
  const web = fakeWeb();
  const seen = [];
  const runner = runnerFor(web, { approve: async (d) => { seen.push(d); return true; } });
  await runner.run({ name: 'type_into', args: { field: 'Name', text: 'Corbin' } });
  const res = await runner.run({ name: 'click', args: { target: 'Send form' } });
  assert.equal(res.ok, true);
  assert.equal(seen.length, 1);
  assert.match(seen[0].detail, /^- Name: Corbin$/m);
  assert.match(seen[0].detail, /^Button: Send form$/m);
  assert.equal(web.calls.some((c) => c[0] === 'click'), true);
  assert.match(res.narration, /tapping Send form/);
});

test('missing and many-match locators return plain failures and never click', async () => {
  const web = fakeWeb({ inspect: () => ({ found: false }) });
  const runner = runnerFor(web);
  const miss = await runner.run({ name: 'type_into', args: { field: 'Email', text: 'a@b.c' } });
  assert.equal(miss.ok, false);
  assert.match(miss.text, /i couldn't find the Email box|i couldn't find the email box/i);
  assert.equal(web.calls.some((c) => c[0] === 'typeInto'), false);

  const webMany = fakeWeb({ inspect: () => ({ found: true, many: true, page: { url: 'http://x/form.html', title: 'Form', text: '' } }) });
  const runner2 = runnerFor(webMany);
  const many = await runner2.run({ name: 'click', args: { target: 'Continue' } });
  assert.equal(many.ok, false);
  assert.match(many.text, /more than one/);
  assert.equal(webMany.calls.some((c) => c[0] === 'click'), false);
});

test('sign-in handoff waits on the card once, then continues from the same spot', async () => {
  const web = fakeWeb({ page: { url: 'http://127.0.0.1:9396/signin.html', title: 'Sign in', hasPassword: true } });
  web.waitForSignIn = async () => {
    web.calls.push(['waitForSignIn']);
    web.setPage({ url: 'http://127.0.0.1:9396/account.html', title: 'Your account', hasPassword: false, text: 'Welcome Corbin' });
    return true;
  };
  const runner = runnerFor(web);
  const opened = await runner.run({ name: 'open_url', args: { url: 'http://127.0.0.1:9396/signin.html' } });
  assert.equal(opened.ok, true);
  assert.equal(opened.narration, WebActions.SIGN_IN_PROMPT);
  assert.match(opened.text, /You signed in/);
  assert.equal(web.calls.filter((c) => c[0] === 'waitForSignIn').length, 1);
  const read = await runner.run({ name: 'read_page', args: {} });
  assert.equal(read.ok, true);
  assert.equal(web.calls.filter((c) => c[0] === 'waitForSignIn').length, 1);
  const log = runner.webActionLog.map((a) => a.line).join('\n');
  assert.match(log, /waited for Corbin to sign in/);
  assert.match(log, /Corbin says he is done signing in/);
});

test('permission gate blocks a bot without browser permission before the page is touched', async () => {
  const web = fakeWeb();
  const blocked = [];
  const memory = { permissionBot: () => ({ name: 'No Browser', denyTools: 'click,open_url,read_page,type_into,select_option,toggle_checkbox,scroll,wait_for,go_back,describe_screen,screenshot' }) };
  const runner = runnerFor(web, { memory, onBlocked: (l) => blocked.push(l) });
  const res = await runner.run({ name: 'click', args: { target: 'Save' } });
  assert.equal(res.ok, false);
  assert.equal(blocked.length, 1);
  assert.equal(web.calls.some((c) => c[0] === 'click'), false);
  assert.equal(Permissions.TOOL_NAMES.includes('select_option'), true);
  assert.equal(Permissions.TOOL_NAMES.includes('toggle_checkbox'), true);
  assert.equal(Permissions.TOOL_NAMES.includes('screenshot'), true);
});

test('CAPTCHA pages stop plainly and are never worked around', async () => {
  const web = fakeWeb({ page: { url: 'http://127.0.0.1:9396/captcha.html', title: 'Just a moment', hasCaptcha: true, text: 'Verify you are human' } });
  const runner = runnerFor(web);
  const res = await runner.run({ name: 'read_page', args: {} });
  assert.equal(res.ok, false);
  assert.match(res.text, /captcha|bot check/i);
  assert.equal(web.calls.some((c) => c[0] === 'click'), false);
});

test('screenshot goes to a vision model and says plainly when the model cannot see', async () => {
  const web = fakeWeb();
  const withVision = await runnerFor(web, { hasVision: () => true }).run({ name: 'screenshot', args: {} });
  assert.equal(withVision.ok, true);
  assert.equal(withVision.attachments[0].mime, 'image/png');
  assert.ok(withVision.attachments[0].base64.length > 0);
  const noVision = await runnerFor(fakeWeb(), { hasVision: () => false }).run({ name: 'screenshot', args: {} });
  assert.equal(noVision.ok, false);
  assert.match(noVision.text, /can't look at pictures/);
});

test('web actions narrate in chat and do not merge into one note', () => {
  const gate = require('../src/lib/steps').createNoteGate();
  const notes = [];
  const calls = [
    { name: 'open_url', args: { url: 'https://dmv.ohio.gov/appointments' } },
    { name: 'type_into', args: { field: 'Name', text: 'Corbin' } },
    { name: 'type_into', args: { field: 'Email', text: 'c@example.com' } },
    { name: 'click', args: { target: 'Save' } },
  ];
  for (const c of calls) {
    const s = gate.start(c);
    const e = gate.end(c, true, 'ok', { narration: WebActions.narration(c.name, c.args) });
    notes.push(e || s);
  }
  assert.match(notes[0], /opening the appointments page/);
  assert.match(notes[1], /typing your name/);
  assert.match(notes[2], /typing your email/);
  assert.match(notes[3], /tapping save/i);
});

test('desktop prompt describes the new web tools and stop line', () => {
  for (const t of ['select_option', 'toggle_checkbox', 'screenshot', 'wait_for', 'go_back']) assert.ok(Prompt.SYSTEM.includes(t + ':'), t);
  assert.ok(Prompt.SYSTEM.includes("i need you to sign in, i'll wait"));
  assert.ok(Prompt.SYSTEM.includes('Never solve a CAPTCHA'));
  assert.equal(Prompt.SYSTEM.includes('There is no separate read_page on the desktop'), false);
});

test('approval inbox marks web action as high risk and run queue keeps the action log', () => {
  assert.equal(ApprovalInbox.ApprovalInboxRules.riskFor('web_action'), 'high');
  let db = { runQueue: [] };
  const store = { load: () => db, save: () => {}, nextId: () => 1 };
  const q = new RunQueue.RunQueue(store, { desktop: true, clock: () => 1000 });
  q.add({ botId: 1, botName: 'Rook', prompt: 'fill form' });
  q.finish(1, RunQueue.STATUS.DONE, 'done', { away: false, actionLog: [{ at: 1, action: 'click', ok: true, line: 'tapped Save', label: 'Save' }] });
  const row = q.row(1);
  assert.equal(row.actionLog.length, 1);
  assert.equal(row.actionLog[0].line, 'tapped Save');
});
