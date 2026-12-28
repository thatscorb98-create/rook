'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../src/lib/connections');

function cipher() {
  return { available: () => true, encrypt: (v) => 'enc:' + Buffer.from(String(v)).toString('base64'), decrypt: (v) => Buffer.from(String(v).slice(4), 'base64').toString() };
}
function mkStore(off = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-p70-'));
  const file = path.join(dir, 'connections.json');
  return { file, store: new C.ConnectionsStore({ file, cipher: cipher(), isAbliterated: () => off }) };
}
function resp(status, data) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(data) };
}
function fakeHttp(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    const call = { url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body || '' };
    calls.push(call);
    const out = await handler(call);
    return resp(out.status || 200, out.data || {});
  };
  fn.calls = calls;
  return fn;
}
function service(store, http) {
  return new C.ConnectionsService({ store, fetchImpl: http, clock: () => 1700000000000, bases: { slack: 'http://slack.local', teamsAuth: 'http://ms.local/auth', graph: 'http://graph.local', x: 'http://x.local' } });
}

test('Piece 70: missing token gives one plain line and nothing is saved', async () => {
  const { store, file } = mkStore();
  const http = fakeHttp(() => ({ data: { ok: false, error: 'not_authed' } }));
  const svc = service(store, http);
  const r = await svc.slackValidateAndSave({ token: '', workspace: 'Acme' });
  assert.equal(r.ok, false);
  assert.match(r.line, /Paste the Slack bot token first|Slack is not connected/);
  assert.equal(http.calls.length, 0);
  assert.equal(store.status().slack.connected, false);
  assert.equal(fs.existsSync(file), false);
});

test('Piece 70: Slack wrong token and missing scope are one plain line, never saved', async () => {
  const { store } = mkStore();
  let mode = 'bad';
  const http = fakeHttp((c) => {
    if (c.url.includes('/auth.test')) return mode === 'bad' ? { data: { ok: false, error: 'invalid_auth' } } : { data: { ok: true, team: 'Acme', user: 'rook', user_id: 'U1' } };
    return { data: { ok: false, error: 'missing_scope', needed: 'channels:read' } };
  });
  const svc = service(store, http);
  const bad = await svc.slackValidateAndSave({ token: 'xoxb-secret-bad', workspace: 'Acme' });
  assert.equal(bad.ok, false);
  assert.equal(bad.line, C.RULES.SLACK_BAD_TOKEN);
  assert.equal(store.status().slack.connected, false);
  mode = 'scope';
  const scope = await svc.slackValidateAndSave({ token: 'xoxb-secret-scope', workspace: 'Acme' });
  assert.equal(scope.ok, false);
  assert.equal(scope.line, C.RULES.SLACK_SCOPE);
  assert.equal(store.status().slack.connected, false);
});

test('Piece 70: Slack token is encrypted at rest and masked in state; no plaintext in file', async () => {
  const { store, file } = mkStore();
  const token = 'xoxb-super-secret-token-12345';
  const http = fakeHttp((c) => c.url.includes('/auth.test') ? { data: { ok: true, team: 'Acme', user: 'rook' } } : { data: { ok: true, channels: [] } });
  const svc = service(store, http);
  const r = await svc.slackValidateAndSave({ token, workspace: 'Acme' });
  assert.equal(r.ok, true);
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes(token));
  const st = store.state();
  assert.ok(!JSON.stringify(st).includes(token));
  assert.equal(st.slack.connected, true);
  assert.equal(st.slack.workspace, 'Acme');
  assert.ok(st.slack.hint && st.slack.hint.indexOf(token) === -1);
});

test('Piece 70: Slack send asks approval with workspace, channel and exact text; deny sends nothing; approve sends exact payload', async () => {
  const { store } = mkStore();
  const token = 'xoxb-team-token';
  store.save({ slackToken: token, slackWorkspace: 'Acme Workspace' });
  const http = fakeHttp((c) => {
    if (c.url.includes('/conversations.list')) return { data: { ok: true, channels: [{ id: 'C1', name: 'general' }] } };
    if (c.url.includes('/chat.postMessage')) return { data: { ok: true, ts: '1700000000.1', channel: 'C1' } };
    return { data: { ok: true } };
  });
  const svc = service(store, http);
  const text = 'Hello team!\nLine two.';
  let asked = null;
  const no = await svc.runTool('slack_send', { channel: 'general', text }, { approve: async (req) => { asked = req; return false; } });
  assert.equal(no.ok, false);
  assert.equal(no.denied, true);
  assert.ok(asked);
  assert.equal(asked.action, 'slack_send');
  assert.match(asked.title, /Slack · Acme Workspace · #general/);
  assert.match(asked.detail, /Workspace: Acme Workspace/);
  assert.match(asked.detail, /Hello team!\nLine two\./);
  assert.equal(http.calls.filter((c) => c.url.includes('chat.postMessage')).length, 0);

  let askedYes = null;
  const yes = await svc.runTool('slack_send', { channel: 'general', text }, { approve: async (req) => { askedYes = req; return true; } });
  assert.equal(yes.ok, true);
  assert.equal(yes.sent, true);
  assert.equal(askedYes.action, 'slack_send');
  const post = http.calls.filter((c) => c.url.includes('chat.postMessage'));
  assert.equal(post.length, 1);
  assert.equal(post[0].method, 'POST');
  assert.deepEqual(JSON.parse(post[0].body), { channel: 'C1', text });
});

test('Piece 70: Slack read tools use real endpoints and shape', async () => {
  const { store } = mkStore();
  store.save({ slackToken: 'xoxb-team-token', slackWorkspace: 'Acme' });
  const http = fakeHttp((c) => {
    if (c.url.includes('/conversations.history')) return { data: { ok: true, messages: [{ ts: '1700000001.000100', user: 'U2', text: 'Ship it' }] } };
    if (c.url.includes('/users.list')) return { data: { ok: true, members: [{ id: 'U2', name: 'ada', real_name: 'Ada Lovelace' }] } };
    if (c.url.includes('/search.messages')) return { data: { ok: true, messages: { matches: [{ channel_name: 'general', username: 'ada', text: 'invoice ready', ts: '1700000001' }] } } };
    return { data: { ok: true, channels: [{ id: 'C1', name: 'general' }] } };
  });
  const svc = service(store, http);
  const chans = await svc.runTool('slack_list_channels', {}, {});
  assert.equal(chans.ok, true);
  assert.match(chans.text, /general/i);
  const read = await svc.runTool('slack_read_channel', { channel: 'general', limit: 5 }, {});
  assert.equal(read.ok, true);
  assert.match(read.text, /Ship it/);
  const search = await svc.runTool('slack_search', { query: 'invoice', count: 5 }, {});
  assert.equal(search.ok, true);
  assert.match(search.text, /invoice ready/);
});

test('Piece 70: Teams device code start/poll and Teams send approval card', async () => {
  const { store } = mkStore();
  let polls = 0;
  const http = fakeHttp((c) => {
    if (c.url.endsWith('/devicecode')) return { data: { device_code: 'dev-123', user_code: 'ABCD-EFGH', verification_uri: 'https://microsoft.com/devicelogin', interval: 5, expires_in: 900 } };
    if (c.url.endsWith('/token')) {
      polls++;
      if (polls === 1) return { status: 400, data: { error: 'authorization_pending' } };
      return { data: { access_token: 'ms-access-secret', refresh_token: 'ms-refresh-secret', expires_in: 3600 } };
    }
    if (c.url.endsWith('/me')) return { data: { displayName: 'Corbin J' } };
    if (c.url.includes('/me/joinedTeams')) return { data: { value: [{ id: 'team1', displayName: 'Engineering' }] } };
    if (c.url.includes('/teams/team1/channels?') || c.url.endsWith('/teams/team1/channels')) return { data: { value: [{ id: 'ch1', displayName: 'General' }] } };
    if (c.url.includes('/channels/ch1/messages') && c.method === 'POST') return { status: 201, data: { id: 'msg1' } };
    if (c.url.includes('/channels/ch1/messages')) return { data: { value: [{ id: 'm0', body: { content: 'Hello from Teams' }, from: { user: { displayName: 'Ada' } } }] } };
    if (c.url.includes('/me/chats')) return { data: { value: [{ id: 'chat1', chatType: 'oneOnOne', members: [{ displayName: 'Ada Lovelace' }] }] } };
    return { data: {} };
  });
  const svc = service(store, http);
  const start = await svc.teamsDeviceStart({ clientId: 'client-123' });
  assert.equal(start.ok, true);
  assert.equal(start.userCode, 'ABCD-EFGH');
  assert.match(start.line, /microsoft\.com\/devicelogin/);
  const p1 = await svc.teamsDevicePoll({ deviceCode: start.deviceCode, clientId: 'client-123' });
  assert.equal(p1.ok, false);
  assert.equal(p1.pending, true);
  const p2 = await svc.teamsDevicePoll({ deviceCode: start.deviceCode, clientId: 'client-123' });
  assert.equal(p2.ok, true);
  assert.equal(store.state().teams.connected, true);
  assert.equal(store.state().teams.account, 'Corbin J');
  assert.ok(!fs.readFileSync(store.file, 'utf8').includes('ms-access-secret'));

  const text = 'Standup moved to 9:30.';
  let req = null;
  const deny = await svc.runTool('teams_send', { team: 'Engineering', channel: 'General', text }, { approve: async (r) => { req = r; return false; } });
  assert.equal(deny.ok, false);
  assert.equal(deny.denied, true);
  assert.match(req.title, /Teams · Corbin J · Engineering \/ #General/);
  assert.match(req.detail, /Standup moved to 9:30\./);
  assert.equal(http.calls.filter((c) => c.url.includes('/channels/ch1/messages') && c.method === 'POST').length, 0);

  const yes = await svc.runTool('teams_send', { team: 'Engineering', channel: 'General', text }, { approve: async () => true });
  assert.equal(yes.ok, true);
  const post = http.calls.filter((c) => c.url.includes('/channels/ch1/messages') && c.method === 'POST');
  assert.equal(post.length, 1);
  assert.deepEqual(JSON.parse(post[0].body), { body: { contentType: 'text', content: text } });
  const read = await svc.runTool('teams_read_channel', { team: 'Engineering', channel: 'General' }, {});
  assert.equal(read.ok, true);
  assert.match(read.text, /Hello from Teams/);
});

test('Piece 70: X connect, read, post approval with exact text and character count, and no-write line', async () => {
  const { store } = mkStore();
  let writeStatus = 403;
  const http = fakeHttp((c) => {
    if (c.url.includes('/users/me')) return { data: { data: { id: 'u1', username: 'corbin', name: 'Corbin' } } };
    if (c.url.includes('/timelines/reverse_chronological')) return { data: { data: [{ id: 'p1', text: 'Home post', author_id: 'u2' }], includes: { users: [{ id: 'u2', username: 'ada' }] } } };
    if (c.url.includes('/tweets/search/recent')) return { data: { data: [{ id: 'p2', text: 'A search hit', author_id: 'u2' }], includes: { users: [{ id: 'u2', username: 'ada' }] } } };
    if (c.url.endsWith('/tweets') && c.method === 'POST') {
      if (writeStatus === 403) return { status: 403, data: { title: 'Forbidden', detail: 'You currently have access to a subset of X API V2 endpoints and limited v1.1 endpoints only.' } };
      return { status: 201, data: { data: { id: 'new1', text: 'Hello X world' } } };
    }
    return { data: {} };
  });
  const svc = service(store, http);
  const missing = await svc.runTool('x_post', { text: 'hi' }, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.text, C.RULES.X_MISSING);
  const saved = await svc.xValidateAndSave({ apiKey: 'ak-secret', apiSecret: 'as-secret', accessToken: 'at-secret', accessSecret: 'ats-secret' });
  assert.equal(saved.ok, true);
  assert.equal(store.state().x.connected, true);
  assert.equal(store.state().x.handle, 'corbin');
  const fileRaw = fs.readFileSync(store.file, 'utf8');
  for (const secret of ['ak-secret', 'as-secret', 'at-secret', 'ats-secret']) assert.ok(!fileRaw.includes(secret));
  const home = await svc.runTool('x_home_timeline', { max: 5 }, {});
  assert.equal(home.ok, true);
  assert.match(home.text, /@ada/);
  assert.match(home.text, /Home post/);
  const search = await svc.runTool('x_search_posts', { query: 'rook', max: 10 }, {});
  assert.equal(search.ok, true);
  assert.match(search.text, /A search hit/);

  const long = 'x'.repeat(281);
  const tooLong = await svc.runTool('x_post', { text: long }, { approve: async () => true });
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.text, /280/);

  const text = 'Hello X world';
  let req = null;
  const deny = await svc.runTool('x_post', { text }, { approve: async (r) => { req = r; return false; } });
  assert.equal(deny.ok, false);
  assert.equal(deny.denied, true);
  assert.equal(req.action, 'x_post');
  assert.match(req.title, /X · @corbin · new post/);
  assert.match(req.detail, /Hello X world/);
  assert.match(req.detail, /Characters: 13 \/ 280/);
  assert.equal(http.calls.filter((c) => c.url.endsWith('/tweets') && c.method === 'POST').length, 0);

  writeStatus = 403;
  const noWrite = await svc.runTool('x_post', { text }, { approve: async () => true });
  assert.equal(noWrite.ok, false);
  assert.equal(noWrite.text, C.RULES.X_WRITE);

  writeStatus = 201;
  http.calls.length = 0;
  const yes = await svc.runTool('x_post', { text }, { approve: async () => true });
  assert.equal(yes.ok, true);
  assert.equal(yes.sent, true);
  const post = http.calls.filter((c) => c.url.endsWith('/tweets') && c.method === 'POST');
  assert.equal(post.length, 1);
  assert.deepEqual(JSON.parse(post[0].body), { text });
  assert.match(post[0].headers.Authorization, /^OAuth /);
  assert.match(post[0].headers.Authorization, /oauth_signature=/);
});

test('Piece 70: Abliterated turns Slack, Teams and X off, saves nothing and sends nothing', async () => {
  const { store, file } = mkStore(true);
  const http = fakeHttp(() => { throw new Error('must not make a request'); });
  const svc = service(store, http);
  assert.equal(store.state().off, true);
  assert.equal((await svc.slackValidateAndSave({ token: 'xoxb-abc', workspace: 'Acme' })).ok, false);
  assert.equal((await svc.xValidateAndSave({ apiKey: 'a', apiSecret: 'b', accessToken: 'c', accessSecret: 'd' })).ok, false);
  const run = await svc.runTool('slack_send', { channel: 'general', text: 'hi' }, { approve: async () => true });
  assert.equal(run.ok, false);
  assert.equal(run.text, C.RULES.ABL_SLACK);
  const xrun = await svc.runTool('x_post', { text: 'hi' }, { approve: async () => true });
  assert.equal(xrun.ok, false);
  assert.equal(xrun.text, C.RULES.ABL_X);
  assert.equal(fs.existsSync(file), false);
  assert.equal(http.calls.length, 0);
});

test('Piece 70: OAuth1 header has deterministic documented shape', () => {
  const h = C.oauth1Header({ method: 'POST', url: 'https://api.x.com/2/tweets', consumerKey: 'ck', consumerSecret: 'cs', accessToken: 'at', accessTokenSecret: 'ats', nonce: 'fixednonce', timestamp: '1700000000' });
  assert.match(h, /^OAuth oauth_consumer_key="ck", oauth_nonce="fixednonce", oauth_signature="[^"]+", oauth_signature_method="HMAC-SHA1", oauth_timestamp="1700000000", oauth_token="at", oauth_version="1.0"$/);
  const again = C.oauth1Header({ method: 'POST', url: 'https://api.x.com/2/tweets', consumerKey: 'ck', consumerSecret: 'cs', accessToken: 'at', accessTokenSecret: 'ats', nonce: 'fixednonce', timestamp: '1700000000' });
  assert.equal(h, again);
});

test('Piece 70: Slack trigger mention event validates and normalizes; prompt and labels are wired', () => {
  const Triggers = require('../src/lib/triggers');
  assert.ok(Triggers.SLACK_EVENTS.some((e) => e.id === 'mention'));
  const norm = Triggers.normalizeTrigger({ kind: 'slack', channel: 'general', event: 'mention', prompt: 'Tell me', botId: 1 }, { platform: 'desktop' });
  assert.equal(norm.event, 'mention');
  assert.equal(Triggers.validateTrigger(norm, { platform: 'desktop' }), null);
  assert.equal(Triggers.defaultName({ kind: 'slack', channel: 'general', event: 'mention' }), 'Slack mention in #general');
  const Prompt = require('../src/lib/prompt');
  assert.match(Prompt.SYSTEM, /slack_send/);
  assert.match(Prompt.SYSTEM, /teams_send/);
  assert.match(Prompt.SYSTEM, /x_post/);
  assert.match(Prompt.ABLITERATED_RULES, /Slack, Microsoft Teams and X are off/);
  const Inbox = require('../src/lib/approval-inbox');
  assert.equal(Inbox.ApprovalInboxRules.riskFor('slack_send'), 'medium');
  assert.equal(Inbox.ApprovalInboxRules.riskFor('x_post'), 'medium');
  const Tools = require('../src/lib/tools');
  for (const t of C.TOOL_NAMES) assert.ok(Tools.ALL_TOOL_NAMES.includes(t), 'missing tool ' + t);
});
