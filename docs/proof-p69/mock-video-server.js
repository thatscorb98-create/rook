'use strict';
// Piece 69 local fake video provider for the Electron proof. Speaks the documented OpenAI-compatible /videos shape.
// NOT a live provider and it does NOT generate video: it serves a small local ffmpeg-made clip at /content.
const http = require('node:http');
const fs = require('node:fs');
const PORT = Number(process.env.PORT || 9588);
const LOG = '/tmp/p69_video_server.log';
const CLIP = '/tmp/p69_clip.mp4';
const jobs = new Map();
let seq = 0;
const log = [];
function rec(entry) { log.push({ at: new Date().toISOString(), ...entry }); fs.writeFileSync(LOG, JSON.stringify(log, null, 2)); }
function send(res, code, obj) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); }
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const auth = String(req.headers.authorization || '');
    const key = auth.replace(/^Bearer\s+/i, '');
    rec({ method: req.method, url: req.url, auth: key ? 'bearer-present' : 'missing' });
    if (!key) return send(res, 401, { error: { message: 'Missing API key.', type: 'invalid_request_error' } });
    if (key === 'bad-key') return send(res, 403, { error: { message: 'This API key has no video access.', type: 'invalid_request_error' } });
    if (req.method === 'POST' && req.url === '/v1/videos') {
      let obj = {}; try { obj = JSON.parse(body || '{}'); } catch (e) {}
      if (!obj.prompt) return send(res, 400, { error: { message: 'prompt is required', type: 'invalid_request_error' } });
      const id = 'video_' + (++seq);
      const fail = /fail/.test(String(obj.prompt));
      jobs.set(id, { id, polls: 0, fail, prompt: obj.prompt, seconds: String(obj.seconds || '4'), size: obj.size || '1280x720' });
      rec({ created: id, prompt: obj.prompt, seconds: obj.seconds, size: obj.size, model: obj.model });
      return send(res, 200, { id, object: 'video', status: 'queued', progress: 0, created_at: Math.floor(Date.now() / 1000), size: obj.size || '1280x720', seconds: String(obj.seconds || '4'), model: obj.model || 'sora-2' });
    }
    const m = req.url.match(/^\/v1\/videos\/([^/]+)(\/content)?$/);
    if (req.method === 'GET' && m) {
      const job = jobs.get(decodeURIComponent(m[1]));
      if (!job) return send(res, 404, { error: { message: 'video not found', type: 'invalid_request_error' } });
      if (m[2]) {
        if (!fs.existsSync(CLIP)) return send(res, 404, { error: { message: 'clip missing', type: 'invalid_request_error' } });
        res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': fs.statSync(CLIP).size });
        return res.end(fs.readFileSync(CLIP));
      }
      job.polls++;
      if (job.fail && job.polls >= 2) return send(res, 200, { id: job.id, object: 'video', status: 'failed', progress: 40, error: { message: 'The provider rejected that prompt: policy violation\nTry different words.', code: 'content_policy' } });
      if (!job.fail && job.polls >= 8) return send(res, 200, { id: job.id, object: 'video', status: 'completed', progress: 100, size: job.size, seconds: job.seconds, cost: '0.50 USD' });
      if (job.polls >= 2) return send(res, 200, { id: job.id, object: 'video', status: 'in_progress', progress: 60, size: job.size, seconds: job.seconds });
      return send(res, 200, { id: job.id, object: 'video', status: 'queued', progress: 10, size: job.size, seconds: job.seconds });
    }
    send(res, 404, { error: { message: 'unknown route ' + req.method + ' ' + req.url, type: 'invalid_request_error' } });
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('p69 fake video provider on ' + PORT));
