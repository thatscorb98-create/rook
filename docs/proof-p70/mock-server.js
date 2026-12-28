'use strict';
// Piece 70 proof mock server: real Slack, Microsoft identity/Graph and X request shapes on localhost.
const http = require('http');
const fs = require('fs');
const LOG = '/tmp/p70_mock_log.json';
const PORT = 9590;
const requests = [];
function rec(req, body, note) {
  requests.push({ at: new Date().toISOString(), method: req.method, url: req.url, auth: req.headers.authorization || '', contentType: req.headers['content-type'] || '', body: body.slice(0, 2000), note: note || '' });
  try { fs.writeFileSync(LOG, JSON.stringify(requests, null, 2)); } catch (e) {}
}
function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(data));
}
function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (p && (p.text || p.content)) || '').join('\n');
  return String(content || '');
}
function modelOut(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let task = '';
  let toolResult = '';
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]; if (!m || m.role !== 'user') continue;
    const t = textOf(m.content).trim();
    if (/^TOOL RESULT\b/i.test(t)) { if (!toolResult) toolResult = t; continue; }
    if (!task) task = t;
  }
  const low = task.toLowerCase();
  if (/slack.*(read|new|latest)|what.*slack|slack channel/.test(low)) {
    if (toolResult) {
      const line = (toolResult.split('\n').find((x) => x.includes('Ship it')) || '').replace(/^- /, '').trim();
      return line ? 'The latest Slack message in #general is ready: ' + line : 'I read #general on Slack.';
    }
    return JSON.stringify({ tool: 'slack_read_channel', args: { channel: 'general', limit: 5 } });
  }
  if (/slack/.test(low) && /(send|post|tell|hello team)/.test(low)) {
    if (toolResult) {
      if (/denied/i.test(toolResult)) return 'You said no, so I did not send the Slack message.';
      return 'Sent the Slack message to #general in Acme Workspace.';
    }
    return JSON.stringify({ tool: 'slack_send', args: { channel: 'general', text: 'Hello team! Standup moved to 9:30.' } });
  }
  if (/teams/.test(low) && /(send|tell|post|standup)/.test(low)) {
    if (toolResult) {
      if (/denied/i.test(toolResult)) return 'You said no, so I did not send the Teams message.';
      return 'Sent the Teams message to Engineering / #General.';
    }
    return JSON.stringify({ tool: 'teams_send', args: { team: 'Engineering', channel: 'General', text: 'Standup moved to 9:30.' } });
  }
  if (/(^|\s)x(\s|$)|twitter|post on x|post hello/.test(low)) {
    if (toolResult) {
      if (/denied/i.test(toolResult)) return 'You said no, so I did not post on X.';
      if (/did not allow posting|403|forbidden/i.test(toolResult)) return 'X did not allow posting with this key.';
      return 'Posted on X as @corbin.';
    }
    return JSON.stringify({ tool: 'x_post', args: { text: 'Hello X world' } });
  }
  return 'The capital of France is Paris.';
}
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = req.url.split('?')[0];
    const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    // Scripted local chat model (OpenAI-compatible shape, streaming or plain).
    if (u === '/model/v1/chat/completions') {
      let obj = {}; try { obj = JSON.parse(body || '{}'); } catch (e) {}
      const out = modelOut(obj.messages || []);
      rec(req, body, 'model');
      if (req.destroyed || res.destroyed) return;
      if (obj.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
        res.write('data: ' + JSON.stringify({ id: 'proof', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: out }, finish_reason: null }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ id: 'proof', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
        res.write('data: [DONE]\n\n'); res.end();
      } else {
        json(res, 200, { id: 'proof', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: out }, finish_reason: 'stop' }] });
      }
      return;
    }
    // Slack Web API
    if (u.startsWith('/slack/')) {
      const method = u.slice('/slack/'.length);
      rec(req, body, 'slack ' + method);
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (!token.startsWith('xoxb-')) return json(res, 200, { ok: false, error: 'invalid_auth' });
      if (method === 'auth.test') return json(res, 200, { ok: true, url: 'https://acme.slack.com/', team: 'Acme Workspace', user: 'rook', team_id: 'T1', user_id: 'UBOT' });
      if (method === 'conversations.list') return json(res, 200, { ok: true, channels: [
        { id: 'C1', name: 'general', name_normalized: 'general', is_channel: true },
        { id: 'C2', name: 'random', name_normalized: 'random', is_channel: true },
      ], response_metadata: { next_cursor: '' } });
      if (method === 'conversations.history') return json(res, 200, { ok: true, has_more: false, messages: [
        { type: 'message', ts: '1700000001.000100', user: 'U2', text: 'Ship it — the release is ready.' },
        { type: 'message', ts: '1700000000.000100', user: 'UBOT', text: 'Morning check-in.' },
      ] });
      if (method === 'conversations.replies') return json(res, 200, { ok: true, has_more: false, messages: [
        { type: 'message', ts: '1700000001.000100', user: 'U2', text: 'Ship it — the release is ready.' },
        { type: 'message', ts: '1700000002.000200', user: 'U3', text: 'Nice work!' },
      ] });
      if (method === 'users.list') return json(res, 200, { ok: true, members: [
        { id: 'UBOT', name: 'rook', real_name: 'Rook', is_bot: true, profile: { display_name: 'Rook' } },
        { id: 'U2', name: 'ada', real_name: 'Ada Lovelace', profile: { display_name: 'Ada', real_name: 'Ada Lovelace' } },
      ] });
      if (method === 'search.messages') return json(res, 200, { ok: true, messages: { total: 1, matches: [{ channel_name: 'general', username: 'ada', text: 'Ship it — the release is ready.', ts: '1700000001.000100' }] } });
      if (method === 'conversations.open') return json(res, 200, { ok: true, channel: { id: 'D1' } });
      if (method === 'chat.postMessage') {
        let b = {}; try { b = JSON.parse(body || '{}'); } catch (e) {}
        return json(res, 200, { ok: true, channel: b.channel || 'C1', ts: '1700000099.000100', message: { text: b.text || '' } });
      }
      return json(res, 200, { ok: true });
    }
    // Microsoft identity (device code flow)
    if (u.startsWith('/ms/')) {
      rec(req, body, 'ms ' + u);
      if (u === '/ms/devicecode') return json(res, 200, { device_code: 'proof-device-code', user_code: 'ABCD-EFGH', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 5, message: 'To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code ABCD-EFGH to authenticate.' });
      if (u === '/ms/token') {
        const p = new URLSearchParams(body || '');
        if (p.get('grant_type') === 'refresh_token') return json(res, 200, { access_token: 'proof-ms-access-refreshed', refresh_token: 'proof-ms-refresh', expires_in: 3600, token_type: 'Bearer' });
        return json(res, 200, { access_token: 'proof-ms-access-token', refresh_token: 'proof-ms-refresh', expires_in: 3600, token_type: 'Bearer', scope: 'User.Read Team.ReadBasic.All Channel.ReadBasic.All ChannelMessage.Read.All ChannelMessage.Send Chat.Read ChatMessage.Send offline_access' });
      }
      return json(res, 404, { error: 'not_found' });
    }
    // Microsoft Graph (documented v1.0 paths)
    if (u.startsWith('/graph/')) {
      const path = u.slice('/graph'.length);
      rec(req, body, 'graph ' + path);
      if (!String(req.headers.authorization || '').startsWith('Bearer proof-ms-access')) return json(res, 401, { error: { code: 'InvalidAuthenticationToken', message: 'Access token is empty or invalid.' } });
      if (path === '/me' || path === '/me/') return json(res, 200, { id: 'me1', displayName: 'Corbin J', userPrincipalName: 'corbin@acme.example', mail: 'corbin@acme.example' });
      if (path === '/me/joinedTeams') return json(res, 200, { value: [{ id: 'team1', displayName: 'Engineering', description: 'Product engineering' }] });
      if (path === '/teams/team1/channels') return json(res, 200, { value: [
        { id: 'ch1', displayName: 'General', description: 'Team-wide announcements' },
        { id: 'ch2', displayName: 'Random', description: 'Off topic' },
      ] });
      if (path === '/teams/team1/channels/ch1/messages' && req.method === 'GET') return json(res, 200, { value: [
        { id: 'tm1', createdDateTime: '2026-12-28T09:00:00Z', from: { user: { displayName: 'Ada Lovelace' } }, body: { contentType: 'text', content: 'The Teams release checklist is ready.' } },
      ] });
      if (path === '/teams/team1/channels/ch1/messages' && req.method === 'POST') {
        let b = {}; try { b = JSON.parse(body || '{}'); } catch (e) {}
        return json(res, 201, { id: 'tm-new', body: b.body || {}, from: { user: { displayName: 'Rook' } } });
      }
      if (path === '/me/chats') return json(res, 200, { value: [
        { id: 'chat1', chatType: 'oneOnOne', members: [{ displayName: 'Ada Lovelace' }] },
      ] });
      if (path === '/chats/chat1/messages' && req.method === 'GET') return json(res, 200, { value: [{ id: 'cm1', createdDateTime: '2026-12-28T09:10:00Z', from: { user: { displayName: 'Ada Lovelace' } }, body: { contentType: 'text', content: 'Can you review the checklist?' } }] });
      return json(res, 404, { error: { code: 'NotFound', message: 'Not found' } });
    }
    // X API v2 (OAuth 1.0a user context)
    if (u.startsWith('/x/')) {
      const path = u.slice('/x'.length) + q;
      rec(req, body, 'x ' + path);
      const auth = String(req.headers.authorization || '');
      if (!auth.startsWith('OAuth ') || !auth.includes('oauth_consumer_key="proof-x-api-key"') || !auth.includes('oauth_token="proof-x-access-token"') || !auth.includes('oauth_signature=')) return json(res, 401, { title: 'Unauthorized', type: 'about:blank', status: 401, detail: 'Unauthorized' });
      if (path.startsWith('/users/me')) return json(res, 200, { data: { id: 'u1', name: 'Corbin', username: 'corbin' } });
      if (path.startsWith('/users/u1/timelines/reverse_chronological')) return json(res, 200, { data: [
        { id: 'p1', text: 'Why small teams ship faster', author_id: 'u2', created_at: '2026-12-28T08:00:00.000Z', public_metrics: { like_count: 12, retweet_count: 3, reply_count: 1 } },
      ], includes: { users: [{ id: 'u2', username: 'ada', name: 'Ada Lovelace' }] } });
      if (path.startsWith('/tweets/search/recent')) return json(res, 200, { data: [
        { id: 'p2', text: 'Rook piece 70 ships Slack, Teams and X.', author_id: 'u2', created_at: '2026-12-28T08:30:00.000Z', public_metrics: { like_count: 5, retweet_count: 2, reply_count: 0 } },
      ], includes: { users: [{ id: 'u2', username: 'ada', name: 'Ada Lovelace' }] } });
      if (path.startsWith('/tweets') && req.method === 'POST') {
        let b = {}; try { b = JSON.parse(body || '{}'); } catch (e) {}
        return json(res, 201, { data: { id: 'x-new-1', text: b.text || '', edit_history_tweet_ids: ['x-new-1'] } });
      }
      return json(res, 200, { data: { id: 'x1', text: 'Mock X post' } });
    }
    json(res, 404, { error: 'not_found' });
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p70 mock server on ' + PORT));
