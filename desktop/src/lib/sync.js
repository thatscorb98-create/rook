'use strict';
// Shared memory sync layer for Rook desktop v0.2.0.
// This is the same store format and crypto as app/src/main/java/com/corbin/pocketagent/Sync.kt:
//   - one plain JSON file per kind on disk: chats, messages, memory, bots, skills, tasks, files, library, rules, providers, groups
//   - remote repo pocket-agent-sync, files under store/{kind}.json.enc
//   - AES-GCM (256-bit SHA-256 of the baked key), format R1:<base64 iv+ciphertext+tag>
//   - last write wins by updatedAt, tombstones kept, merge is a union
// Kept in plain Node so the unit tests and the Electron main process use the same code.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Groups = require('./groups');
const { writeFileAtomic } = require('./atomic');
const { AlwaysAllowRules } = require('./always-allow');
const ConnectorAccounts = require('./connector-accounts');
const Drafts = require('./drafts');
const Machines = require('./machines');
const Handoffs = require('./handoffs');
const Routines = require('./routines');

const SyncRules = {
  REPO_NAME: 'pocket-agent-sync',
  REMOTE_DIR: 'store',
  KINDS: ['chats', 'messages', 'memory', 'bots', 'skills', 'tasks', 'files', 'library', 'rules', 'providers', 'groups', 'drafts', 'machines', 'handoffs', 'routines'],
  CHECKIN_RECORD_ID: 'settings-checkin',
  INTERVAL_MS: 60000,
  RETRY_MS: 15000,
  MAX_PUSH_TRIES: 3,
  FALLBACK_KEY: 'rook-sync-key-v1-4f8a2c91d7b35e60',
  NOT_SIGNED_IN: 'Not signed in to GitHub. Chats stay on this laptop.',
  LAST_SYNC_NEVER: 'Last sync: never',
  SYNC_OFF_ABLITERATED: 'Sync is off in Abliterated mode.',
  localName(kind) { return kind + '.json'; },
  remotePath(kind) { return SyncRules.REMOTE_DIR + '/' + kind + '.json.enc'; },
  recordId(deviceId, kind, localId) { return deviceId + '-' + kind + '-' + localId; },
  chatRecordId(botId) { return 'chat-bot-' + botId; },
  rookBotRecordId() { return 'bot-1'; },
  statusLine(lastSyncAt, { signedIn = false, login = '', abliterated = false, now = Date.now() } = {}) {
    if (abliterated) return SyncRules.SYNC_OFF_ABLITERATED;
    if (!signedIn) return SyncRules.NOT_SIGNED_IN;
    const when = lastSyncAt > 0 ? 'Last sync: ' + formatStamp(lastSyncAt) : SyncRules.LAST_SYNC_NEVER;
    return when + ' · Signed in as @' + (login || 'github');
  },
};

function formatStamp(at) {
  const d = new Date(at);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (n) => String(n).padStart(2, '0');
  return `${months[d.getMonth()]} ${d.getDate()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function canonicalObject(v) {
  if (Array.isArray(v)) return v.map(canonicalObject);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = canonicalObject(v[k]);
    return out;
  }
  return v;
}

function recordToJson(r) {
  return { id: r.id, updatedAt: r.updatedAt, deleted: !!r.deleted, data: r.data || {} };
}

function recordCanonical(r) {
  return JSON.stringify({ id: r.id, updatedAt: r.updatedAt, deleted: !!r.deleted, data: canonicalObject(r.data || {}) });
}

const SyncJson = {
  canonicalObject,
  recordCanonical,
  canonicalRecords(kind, records) {
    const sorted = [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return JSON.stringify({ version: 1, kind, records: sorted.map(recordToJson) });
  },
  parseRecords(expectedKind, plain) {
    const o = JSON.parse(plain);
    const k = o && typeof o.kind === 'string' ? o.kind : '';
    if (k && k !== expectedKind) throw new Error(`Wrong kind ${k} for ${expectedKind}`);
    const arr = Array.isArray(o && o.records) ? o.records : [];
    const out = [];
    for (const r of arr) {
      if (!r || typeof r !== 'object') continue;
      const id = typeof r.id === 'string' ? r.id : '';
      if (!id) continue;
      out.push({
        id,
        updatedAt: Number(r.updatedAt) || 0,
        deleted: !!r.deleted,
        data: r.data && typeof r.data === 'object' && !Array.isArray(r.data) ? r.data : {},
      });
    }
    return out;
  },
  sha256(text) {
    return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
  },
};

const SyncMerge = {
  merge(local, remote) {
    const byId = new Map();
    for (const r of local) byId.set(r.id, r);
    for (const r of remote) {
      const cur = byId.get(r.id);
      byId.set(r.id, cur == null ? r : SyncMerge.winner(cur, r));
    }
    return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  },
  winner(a, b) {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
    if (!!a.deleted !== !!b.deleted) return a.deleted ? a : b;
    const ca = recordCanonical(a);
    const cb = recordCanonical(b);
    return ca >= cb ? a : b;
  },
  remoteWon(previousLocal, merged, remote) {
    if (!remote || recordCanonical(remote) !== recordCanonical(merged)) return false;
    return previousLocal == null || recordCanonical(previousLocal) !== recordCanonical(merged);
  },
};

/** AES-GCM with a 256-bit key made from the baked build key. Format: R1:<base64 iv+ciphertext+tag>. */
const SyncCrypto = {
  PREFIX: 'R1:',
  IV_BYTES: 12,
  keyBytes(key) {
    return crypto.createHash('sha256').update(String(key), 'utf8').digest();
  },
  encrypt(plain, key) {
    const iv = crypto.randomBytes(SyncCrypto.IV_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', SyncCrypto.keyBytes(key), iv, { authTagLength: 16 });
    const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const all = Buffer.concat([iv, enc, tag]);
    return SyncCrypto.PREFIX + all.toString('base64');
  },
  decrypt(text, key) {
    const s = String(text || '');
    if (!s.startsWith(SyncCrypto.PREFIX)) throw new Error('Not a Rook sync file');
    const all = Buffer.from(s.slice(SyncCrypto.PREFIX.length).trim(), 'base64');
    if (all.length <= SyncCrypto.IV_BYTES + 16) throw new Error('Sync file is too short');
    const iv = all.subarray(0, SyncCrypto.IV_BYTES);
    const tag = all.subarray(all.length - 16);
    const enc = all.subarray(SyncCrypto.IV_BYTES, all.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', SyncCrypto.keyBytes(key), iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  },
};

class SyncStore {
  constructor(dir) { this.dir = dir; }
  file(kind) { return path.join(this.dir, SyncRules.localName(kind)); }
  read(kind) {
    try {
      return SyncJson.parseRecords(kind, fs.readFileSync(this.file(kind), 'utf8'));
    } catch (e) { return []; }
  }
  write(kind, records) {
    // Piece 62: write the temp file, flush, then rename, so a kill never leaves half a sync file.
    writeFileAtomic(this.file(kind), SyncJson.canonicalRecords(kind, records));
  }
  writeIfMissing(kind) {
    if (!fs.existsSync(this.file(kind))) this.write(kind, []);
  }
  readIds() {
    try {
      const o = JSON.parse(fs.readFileSync(path.join(this.dir, 'ids.json'), 'utf8'));
      return { forward: o && o.forward && typeof o.forward === 'object' ? o.forward : {}, reverse: o && o.reverse && typeof o.reverse === 'object' ? o.reverse : {} };
    } catch (e) { return { forward: {}, reverse: {} }; }
  }
  writeIds(ids) {
    writeFileAtomic(path.join(this.dir, 'ids.json'), JSON.stringify(ids));
  }
  hash(kind, records) { return SyncJson.sha256(SyncJson.canonicalRecords(kind, records)); }
}

class SyncIds {
  constructor(raw) {
    this.raw = raw && typeof raw === 'object' ? raw : {};
    if (!this.raw.forward || typeof this.raw.forward !== 'object') this.raw.forward = {};
    if (!this.raw.reverse || typeof this.raw.reverse !== 'object') this.raw.reverse = {};
  }
  recordFor(kind, localId) {
    const v = this.raw.forward[kind + '|' + localId];
    return typeof v === 'string' && v ? v : null;
  }
  localFor(kind, recordId) {
    const v = this.raw.reverse[kind + '|' + recordId];
    return typeof v === 'string' && v ? v : null;
  }
  set(kind, localId, recordId) {
    this.raw.forward[kind + '|' + localId] = recordId;
    this.raw.reverse[kind + '|' + recordId] = localId;
  }
  localIds(kind) {
    return Object.keys(this.raw.forward).filter((k) => k.startsWith(kind + '|')).map((k) => k.slice(kind.length + 1));
  }
}

// =====================================================================================
// Remote: GitHub private repo pocket-agent-sync, encrypted files under store/
// =====================================================================================

const ok = (value) => ({ status: 'ok', value });
const failed = (error) => ({ status: 'failed', error: String(error || 'Sync failed.') });
const conflict = (error) => ({ status: 'conflict', error: String(error || 'Sync conflict.') });

function defaultHttp() {
  return async (method, url, body, headers = {}) => {
    try {
      const res = await fetch(url, {
        method,
        headers: { 'User-Agent': 'Rook-Desktop/0.2.0', 'Content-Type': 'application/json', ...headers },
        body: body == null ? undefined : body,
        signal: AbortSignal.timeout(30000),
      });
      const text = await res.text();
      const h = {};
      if (res.headers && typeof res.headers.forEach === 'function') res.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
      return { code: res.status, body: text, headers: h };
    } catch (e) {
      return { code: 0, body: '', headers: {} };
    }
  };
}

class GitHubSyncRemote {
  constructor({ token, login = '', base = 'https://api.github.com', http = null } = {}) {
    this.token = String(token || '');
    this.base = String(base || 'https://api.github.com').replace(/\/+$/, '');
    this.http = http || defaultHttp();
    this.owner = login || '';
    this.repoReady = false;
  }
  authHeaders() {
    return {
      Authorization: 'Bearer ' + this.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
  }
  err(r) {
    if (!r || r.code === 0) return 'Sync will retry when the network is back.';
    let msg = '';
    try { msg = JSON.parse(r.body || '{}').message || ''; } catch (e) { /* ignore */ }
    return 'GitHub error ' + (r ? r.code : 0) + ': ' + String(msg || (r && r.body) || '').replace(/\s+/g, ' ').slice(0, 160);
  }
  async loginName() {
    if (this.owner) return this.owner;
    const r = await this.http('GET', `${this.base}/user`, null, this.authHeaders());
    if (r.code < 200 || r.code > 299) return '';
    try { return JSON.parse(r.body || '{}').login || ''; } catch (e) { return ''; }
  }
  async ensureRepo() {
    if (this.repoReady && this.owner) return ok(this.owner);
    const login = await this.loginName();
    if (!login) return failed('GitHub login is not known. Sign in to GitHub again.');
    const repoUrl = `${this.base}/repos/${login}/${SyncRules.REPO_NAME}`;
    const get = await this.http('GET', repoUrl, null, this.authHeaders());
    if (get.code === 200) { this.owner = login; this.repoReady = true; return ok(this.owner); }
    if (get.code !== 404) return failed(this.err(get));
    const body = JSON.stringify({
      name: SyncRules.REPO_NAME,
      private: true,
      description: 'Rook shared memory (encrypted). Owned by the Rook app.',
      auto_init: true,
    });
    const r = await this.http('POST', `${this.base}/user/repos`, body, this.authHeaders());
    if (r.code < 200 || r.code > 299) return failed(this.err(r));
    this.owner = login;
    this.repoReady = true;
    return ok(this.owner);
  }
  async getFile(relPath) {
    if (!this.owner) return failed('The sync repo is not ready.');
    const r = await this.http('GET', `${this.base}/repos/${this.owner}/${SyncRules.REPO_NAME}/contents/${relPath}`, null, this.authHeaders());
    if (r.code === 404) return ok(null);
    if (r.code < 200 || r.code > 299) return failed(this.err(r));
    try {
      const o = JSON.parse(r.body || '{}');
      if (o.type !== 'file') return failed('Sync path is not a file: ' + relPath);
      const plain = Buffer.from(String(o.content || '').replace(/\n/g, ''), 'base64').toString('utf8');
      return ok({ plain, sha: String(o.sha || '') });
    } catch (e) {
      return failed('GitHub sent a sync file Rook could not read.');
    }
  }
  async putFile(relPath, encrypted, sha, message) {
    if (!this.owner) return failed('The sync repo is not ready.');
    const body = {
      message,
      content: Buffer.from(String(encrypted), 'utf8').toString('base64'),
    };
    if (sha) body.sha = sha;
    const r = await this.http('PUT', `${this.base}/repos/${this.owner}/${SyncRules.REPO_NAME}/contents/${relPath}`, JSON.stringify(body), this.authHeaders());
    if (r.code >= 200 && r.code <= 299) return ok(true);
    if (r.code === 409 || r.code === 422) return conflict(this.err(r));
    return failed(this.err(r));
  }
}

/**
 * One sync pass: ensure repo, fetch all remote files, export local rows, merge, apply remote
 * winners, write local kind files, push changed kinds (retry on 409/422), exactly like SyncEngine.kt.
 */
class SyncEngine {
  constructor(store, remote, key, { deviceId = 'desktop', clock = () => Date.now(), mirror = null, blocked = () => false } = {}) {
    this.store = store;
    this.remote = remote;
    this.key = key;
    this.deviceId = deviceId;
    this.clock = clock;
    this.mirror = mirror;
    this.blocked = blocked;
  }
  async syncOnce() {
    let lastConflict = '';
    for (let attempt = 0; attempt < SyncRules.MAX_PUSH_TRIES; attempt++) {
      if (this.blocked()) return { ok: false, skipped: true, error: SyncRules.SYNC_OFF_ABLITERATED };
      const ensured = await this.remote.ensureRepo();
      if (ensured.status !== 'ok') return { ok: false, error: ensured.error };
      // Read every remote file first so a network error changes nothing local.
      const remotePlain = new Map();
      const remoteSha = new Map();
      for (const kind of SyncRules.KINDS) {
        const g = await this.remote.getFile(SyncRules.remotePath(kind));
        if (g.status !== 'ok') return { ok: false, error: g.error };
        const f = g.value;
        if (f == null) {
          remotePlain.set(kind, null);
          remoteSha.set(kind, null);
        } else {
          let plain;
          try { plain = SyncCrypto.decrypt(f.plain, this.key); } catch (e) {
            return { ok: false, error: `The remote sync file for ${kind} could not be decrypted.` };
          }
          let records;
          try { records = SyncJson.parseRecords(kind, plain); } catch (e) {
            return { ok: false, error: `The remote sync file for ${kind} is not valid JSON.` };
          }
          remotePlain.set(kind, SyncJson.canonicalRecords(kind, records));
          remoteSha.set(kind, f.sha);
        }
      }
      if (this.blocked()) return { ok: false, skipped: true, error: SyncRules.SYNC_OFF_ABLITERATED };
      const now = this.clock();
      if (this.mirror) {
        fs.mkdirSync(this.store.dir, { recursive: true });
        for (const kind of SyncRules.KINDS) this.store.writeIfMissing(kind);
        this.mirror.export(this.store, this.deviceId, now);
      }
      const ids = new SyncIds(this.store.readIds());
      const mergedAll = new Map();
      let pulledChanges = false;
      for (const kind of SyncRules.KINDS) {
        const local = this.store.read(kind);
        const previous = new Map(local.map((r) => [r.id, r]));
        const remoteRecs = remotePlain.get(kind) ? SyncJson.parseRecords(kind, remotePlain.get(kind)) : [];
        const merged = kind === 'handoffs' ? Handoffs.mergeRecords(local, remoteRecs) : SyncMerge.merge(local, remoteRecs);
        const remoteById = new Map(remoteRecs.map((r) => [r.id, r]));
        if (this.mirror) {
          // Apply group definitions before the check-in setting, so its group link can be resolved.
          const applyOrder = kind === 'groups'
            ? [...merged].sort((a, b) => (a.id === SyncRules.CHECKIN_RECORD_ID ? 1 : 0) - (b.id === SyncRules.CHECKIN_RECORD_ID ? 1 : 0))
            : merged;
          for (const rec of applyOrder) {
            const prev = previous.get(rec.id) || null;
            if (SyncMerge.remoteWon(prev, rec, remoteById.get(rec.id) || null)) {
              if (this.blocked()) return { ok: false, skipped: true, error: SyncRules.SYNC_OFF_ABLITERATED };
              this.mirror.apply(kind, rec, ids);
              pulledChanges = true;
            }
          }
        }
        if (this.mirror && pulledChanges) this.store.writeIds(ids.raw);
        this.store.write(kind, merged);
        mergedAll.set(kind, merged);
      }
      const toPush = [];
      for (const kind of SyncRules.KINDS) {
        const mergedPlain = SyncJson.canonicalRecords(kind, mergedAll.get(kind) || []);
        if (remotePlain.get(kind) == null || remotePlain.get(kind) !== mergedPlain) toPush.push(kind);
      }
      if (toPush.length === 0) return { ok: true, pushedKinds: [], pulledChanges };
      let hadConflict = false;
      for (const kind of toPush) {
        if (this.blocked()) return { ok: false, skipped: true, error: SyncRules.SYNC_OFF_ABLITERATED };
        const plain = SyncJson.canonicalRecords(kind, mergedAll.get(kind) || []);
        const enc = SyncCrypto.encrypt(plain, this.key);
        const put = await this.remote.putFile(SyncRules.remotePath(kind), enc, remoteSha.get(kind) || null, 'Rook sync: ' + kind);
        if (put.status === 'conflict') { lastConflict = put.error; hadConflict = true; break; }
        if (put.status !== 'ok') return { ok: false, error: put.error };
      }
      if (!hadConflict) return { ok: true, pushedKinds: toPush, pulledChanges };
      // 409/422 means the other device pushed first. Pull again and merge, never overwrite.
    }
    return { ok: false, error: 'Sync conflicted too many times: ' + lastConflict };
  }
}

// =====================================================================================
// Desktop memory.json <-> sync records (mirror of SyncDbMirror.kt)
// =====================================================================================

const ROOK_ID = 1;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

class DesktopMirror {
  constructor(memoryFile) { this.memory = memoryFile; }

  upsert(records, kind, id, data, rowStamp, now) {
    const existing = records.get(id);
    const canon = JSON.stringify(canonicalObject(data));
    if (!existing) {
      records.set(id, { id, updatedAt: Math.max(num(rowStamp), 1), deleted: false, data: JSON.parse(canon) });
    } else if (existing.deleted || JSON.stringify(canonicalObject(existing.data || {})) !== canon) {
      const stamp = Math.max(now, num(existing.updatedAt) + 1);
      records.set(id, { id, updatedAt: stamp, deleted: false, data: JSON.parse(canon) });
    }
  }

  sweep(records, kind, ids, present, now) {
    for (const localId of ids.localIds(kind)) {
      if (present.has(localId)) continue;
      const recId = ids.recordFor(kind, localId);
      if (!recId) continue;
      const existing = records.get(recId);
      if (!existing || existing.deleted) continue;
      records.set(recId, { id: recId, updatedAt: Math.max(now, num(existing.updatedAt) + 1), deleted: true, data: {} });
    }
  }

  export(store, deviceId, now) {
    const db = this.memory.load();
    const ids = new SyncIds(store.readIds());
    for (const kind of SyncRules.KINDS) {
      const records = new Map(store.read(kind).map((r) => [r.id, r]));
      if (kind === 'memory') {
        const rows = Array.isArray(db.facts) ? db.facts : [];
        const present = new Set();
        for (const r of rows) {
          const localId = String(r.id);
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          this.upsert(records, kind, recId, { botId: num(r.botId) || ROOK_ID, text: String(r.text || ''), source: String(r.source || 'chat'), learnedAt: num(r.learnedAt) }, r.learnedAt, now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'tasks') {
        // Reserved ctl- and dlg- records already in the store are kept untouched by sweep.
        const rows = Array.isArray(db.tasks) ? db.tasks : [];
        const present = new Set();
        for (const r of rows) {
          const localId = String(r.id);
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          this.upsert(records, kind, recId, { botId: num(r.botId) || ROOK_ID, text: String(r.text || ''), status: String(r.status || 'open'), done: String(r.done || ''), updatedAt: num(r.updatedAt) }, r.updatedAt, now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'messages') {
        const rows = Array.isArray(db.messages) ? db.messages : [];
        const present = new Set();
        for (const r of rows) {
          const localId = String(r.id);
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          this.upsert(records, kind, recId, { botId: num(r.botId) || ROOK_ID, role: String(r.role || 'user'), content: String(r.content || ''), createdAt: num(r.createdAt) }, r.createdAt, now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'bots') {
        const rows = Array.isArray(db.bots) && db.bots.length ? db.bots : [{ id: ROOK_ID, name: 'Rook', job: 'Primary bot.', color: 'blue', archived: false, createdAt: now }];
        const present = new Set();
        for (const r of rows) {
          const localId = String(r.id);
          present.add(localId);
          const recId = num(r.id) === ROOK_ID ? SyncRules.rookBotRecordId() : (ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId));
          ids.set(kind, localId, recId);
          this.upsert(records, kind, recId, { name: String(r.name || 'Rook'), job: String(r.job || ''), color: String(r.color || 'blue'), archived: !!r.archived, createdAt: num(r.createdAt), model: String(r.model || ''), denyApps: String(r.denyApps || ''), denyVault: String(r.denyVault || ''), denyTools: String(r.denyTools || ''), instructions: String(r.instructions || ''), paused: !!r.paused, autoReview: String(r.autoReview || '').toLowerCase() === 'reviewer' ? 'reviewer' : 'off', followUpAutoSend: !!r.followUpAutoSend, peerOpen: r.peerOpen !== false, alwaysAllow: AlwaysAllowRules.encode(AlwaysAllowRules.parse(r.alwaysAllow)), allowedModels: String(r.allowedModels || '').trim(), allowedProviders: String(r.allowedProviders || '').trim(), updatedAt: num(r.updatedAt) || num(r.createdAt) }, Math.max(num(r.createdAt), num(r.updatedAt) || 0), now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'skills') {
        const rows = Array.isArray(db.skills) ? db.skills : [];
        const present = new Set();
        for (const r of rows) {
          const localId = String(r.id);
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          this.upsert(records, kind, recId, { botId: num(r.botId) || ROOK_ID, name: String(r.name || ''), whenToUse: String(r.whenToUse || ''), steps: String(r.steps || ''), createdAt: num(r.createdAt), updatedAt: num(r.updatedAt) }, r.updatedAt, now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'routines') {
        const rows = Array.isArray(db.taughtRoutines) ? db.taughtRoutines : [];
        const present = new Set();
        for (const r of rows) {
          const localId = r && r.id != null ? String(r.id) : '';
          if (!localId) continue;
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          const norm = Routines.normalizeRoutine(r, { now });
          if (!norm) continue;
          const data = {
            name: norm.name, description: norm.description, botId: norm.botId, channelId: norm.channelId,
            steps: norm.steps, createdAt: norm.createdAt, updatedAt: norm.updatedAt,
          };
          this.upsert(records, kind, recId, data, norm.updatedAt, now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'files') {
        const rows = Array.isArray(db.files) ? db.files : [];
        const present = new Set();
        for (const r of rows) {
          const localId = String(r.name || '');
          if (!localId) continue;
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          this.upsert(records, kind, recId, { name: localId, botId: num(r.botId) || ROOK_ID, createdAt: num(r.createdAt) }, r.createdAt, now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'library') {
        const rows = Array.isArray(db.library) ? db.library : [];
        const present = new Set();
        for (const r of rows) {
          const localId = r && r.id != null ? String(r.id) : '';
          if (!localId) continue;
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          const data = {
            botId: num(r.botId) || ROOK_ID, kind: String(r.kind || 'file'), title: String(r.title || ''),
            ref: String(r.ref || ''), preview: String(r.preview || ''), createdAt: num(r.createdAt) || num(r.updatedAt) || 0,
            pinned: !!r.pinned, updatedAt: num(r.updatedAt) || num(r.createdAt) || 0,
          };
          this.upsert(records, kind, recId, data, Math.max(data.updatedAt, data.createdAt), now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'rules') {
        const rows = Array.isArray(db.rules) ? db.rules : [];
        const present = new Set();
        for (const r of rows) {
          if (!r || r.id == null) continue;
          const localId = String(r.id);
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          const actionType = String(r.actionType || '');
          const restricted = ['payment', 'delete', 'public_page_publish'].includes(actionType);
          let outcome = String(r.outcome || '') === 'approve' ? 'approve' : 'deny';
          if (restricted) outcome = 'deny';
          const data = {
            name: String(r.name || ''), enabled: !!r.enabled, actionType,
            match: String(r.match || ''), outcome,
            createdAt: num(r.createdAt) || num(r.updatedAt) || 0, updatedAt: num(r.updatedAt) || num(r.createdAt) || 0,
          };
          this.upsert(records, kind, recId, data, Math.max(data.updatedAt, data.createdAt, 1), now);
        }
        // Piece 47: approvals and kept history ride in the existing rules kind so older clients stay compatible.
        for (const r of (Array.isArray(db.approvals) ? db.approvals : [])) {
          if (!r || r.id == null) continue;
          const localId = 'approval:' + r.id;
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          const data = {
            recordKind: 'approval', id: num(r.id), what: String(r.what || ''), target: String(r.target || ''),
            detail: String(r.detail || ''), extra: String(r.extra || ''), tool: String(r.tool || ''),
            status: String(r.status || 'waiting'), made: num(r.made) || num(r.decided) || 0, decided: num(r.decided) || 0,
            botId: num(r.botId) || 1, botName: String(r.botName || 'Rook'), chat: String(r.chat || 'Chat'),
            risk: String(r.risk || 'medium'), snoozeUntil: num(r.snoozeUntil) || 0,
          };
          this.upsert(records, kind, recId, data, Math.max(data.made, data.decided, data.snoozeUntil, 1), now);
        }
        for (const h of (Array.isArray(db.approvalHistory) ? db.approvalHistory : [])) {
          if (!h || h.at == null) continue;
          const localId = 'history:' + (num(h.approvalId) || 0) + ':' + String(h.action || '') + ':' + num(h.at);
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          const data = {
            recordKind: 'approval_history', approvalId: num(h.approvalId) || 0, what: String(h.what || ''),
            target: String(h.target || ''), botId: num(h.botId) || 1, botName: String(h.botName || 'Rook'),
            chat: String(h.chat || 'Chat'), risk: String(h.risk || 'medium'), action: String(h.action || ''),
            at: num(h.at) || 0, snoozeUntil: num(h.snoozeUntil) || 0, source: String(h.source || ''),
          };
          this.upsert(records, kind, recId, data, Math.max(data.at, 1), now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'providers') {
        // Provider metadata shares with the phone/laptop. The API key stays local (keyEnc is never exported).
        const rows = Array.isArray(db.providers) ? db.providers : [];
        const present = new Set();
        for (const r of rows) {
          if (!r || r.id == null) continue;
          const localId = String(r.id);
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          const data = {
            name: String(r.name || ''), baseUrl: String(r.baseUrl || ''), model: String(r.model || ''),
            enabled: !!r.enabled, createdAt: num(r.createdAt) || num(r.updatedAt) || 0, updatedAt: num(r.updatedAt) || num(r.createdAt) || 0,
          };
          this.upsert(records, kind, recId, data, Math.max(data.updatedAt, data.createdAt, 1), now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'groups') {
        // Group definitions and the one check-in setting share. Message bodies are NEVER exported.
        const rows = Array.isArray(db.groups) ? db.groups : [];
        const present = new Set();
        for (const r of rows) {
          if (!r || r.id == null) continue;
          const localId = String(r.id);
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          const botIds = [...new Set((Array.isArray(r.botIds) ? r.botIds : []).map((x) => num(x)).filter((x) => x > 0))];
          const created = num(r.createdAt) || num(r.updatedAt) || 0;
          const updated = num(r.updatedAt) || created;
          const data = { name: String(r.name || '').trim(), botIds, everyoneReplies: !!r.everyoneReplies, createdAt: created, updatedAt: updated };
          this.upsert(records, kind, recId, data, Math.max(updated, created, 1), now);
        }
        this.sweep(records, kind, ids, present, now);
        const c = db.checkin && typeof db.checkin === 'object' ? db.checkin : {};
        const hour = Math.min(23, Math.max(0, Math.trunc(num(c.hour))));
        const minute = Math.min(59, Math.max(0, Math.trunc(num(c.minute))));
        const threadId = num(c.threadId) > 0 ? num(c.threadId) : -1;
        const threadRecordId = threadId > 0 ? (ids.recordFor('groups', String(threadId)) || '') : '';
        const stamp = Math.max(1, num(c.updatedAt) || 1);
        this.upsert(records, kind, SyncRules.CHECKIN_RECORD_ID, {
          enabled: !!c.enabled, hour, minute, threadId, threadRecordId, updatedAt: stamp,
        }, stamp, now);
        // Piece 79: connector account lists and defaults sync as settings records; signedIn is never exported as true.
        const acctState = ConnectorAccounts.normalizeState(db.connectorAccounts);
        for (const connector of ConnectorAccounts.KEYS) {
          const cs = acctState[connector];
          if (!cs || (!cs.accounts.length && !cs.updatedAt)) continue;
          const recId = 'settings-accounts-' + connector;
          const data = ConnectorAccounts.syncRecord(acctState, connector);
          this.upsert(records, kind, recId, data, Math.max(1, Number(data.updatedAt) || 1), now);
        }
      } else if (kind === 'drafts') {
        // Piece 81: draft cards sync newest-wins with the rest of the chat items. No secret values.
        const rows = Array.isArray(db.draftCards) ? db.draftCards : [];
        const present = new Set();
        for (const raw of rows) {
          const c = Drafts.normalizeCard(raw, now);
          if (!c) continue;
          present.add(c.id);
          const recId = ids.recordFor(kind, c.id) || SyncRules.recordId(deviceId, kind, c.id);
          ids.set(kind, c.id, recId);
          const data = {
            botId: c.botId, sessionId: c.sessionId, kind: c.kind, status: c.status,
            target: c.target, subject: c.subject, body: c.body, actionJson: c.actionJson,
            receipt: c.receipt, hint: c.hint, raw: c.raw, createdAt: c.createdAt, updatedAt: c.updatedAt,
          };
          this.upsert(records, kind, recId, data, c.updatedAt, now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'handoffs') {
        // Piece 83: handoff records travel with stable ids. No secret can ever be in a handoff.
        const rows = Array.isArray(db.handoffs) ? db.handoffs : [];
        const present = new Set();
        for (const raw of rows) {
          const h = Handoffs.normalizeHandoff(raw, { now });
          if (!h.id) continue;
          present.add(h.id);
          ids.set(kind, h.id, h.id);
          this.upsert(records, kind, h.id, Handoffs.normalizeHandoff(h, { now }), Math.max(h.updatedAt, h.queuedAt, 1), now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'machines') {
        // Piece 82: machine list and running job's machine travel newest-wins. No secret values ever live here.
        const ownId = String(db.localMachineId || '');
        const rows = Array.isArray(db.machines) ? db.machines : [];
        const present = new Set();
        for (const raw of rows) {
          const m = Machines.normalizeMachine(raw, { now, localId: ownId });
          if (!m) continue;
          const localId = 'm-' + m.id;
          present.add(localId);
          const recId = ids.recordFor(kind, localId) || SyncRules.recordId(deviceId, kind, localId);
          ids.set(kind, localId, recId);
          const stamp = m.deleted ? Math.max(m.updatedAt || 0, now) : Math.max(m.updatedAt || 0, m.lastSeen || 0, 1);
          const data = {
            type: 'machine', id: m.id, name: m.name, platform: m.platform, appVersion: m.appVersion,
            lastSeen: m.lastSeen, canLong: !!m.canLong, deleted: !!m.deleted,
            nameUpdatedAt: m.nameUpdatedAt || 0, updatedAt: stamp,
          };
          this.upsert(records, kind, recId, data, stamp, now);
        }
        const runs = (Array.isArray(db.runQueue) ? db.runQueue : [])
          .filter((r) => r && typeof r === 'object' && r.kind !== 'video')
          .sort((a, b) => (Number(a.startedAt) || 0) - (Number(b.startedAt) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0))
          .slice(-20);
        for (const raw of runs) {
          const r = raw || {};
          const key = 'job-' + (Number(r.botId) || ROOK_ID) + '-' + SyncJson.sha256(String(r.prompt || '').trim().toLowerCase()).slice(0, 12);
          present.add(key);
          const recId = ids.recordFor(kind, key) || SyncRules.recordId(deviceId, kind, key);
          ids.set(kind, key, recId);
          const stamp = Math.max(1, Number(r.updatedAt) || Number(r.startedAt) || now);
          const data = {
            type: 'job', jobKey: key, botId: Number(r.botId) || ROOK_ID, prompt: String(r.prompt || ''),
            machineId: String(r.machineId || ''), machineName: String(r.machineName || ''),
            machineChoice: String(r.machineChoice || 'auto'), machineReason: String(r.machineReason || ''),
            status: String(r.status || 'queued'), updatedAt: stamp,
          };
          this.upsert(records, kind, recId, data, stamp, now);
        }
        this.sweep(records, kind, ids, present, now);
      } else if (kind === 'chats') {
        // One chat record per bot: its newest user message is the title.
        const bots = Array.isArray(db.bots) && db.bots.length ? db.bots : [{ id: ROOK_ID, name: 'Rook', createdAt: now }];
        const msgs = Array.isArray(db.messages) ? db.messages : [];
        for (const b of bots) {
          const botMsgs = msgs.filter((m) => (num(m.botId) || ROOK_ID) === num(b.id));
          const lastUser = [...botMsgs].reverse().find((m) => m.role === 'user');
          const newest = botMsgs.reduce((mx, m) => Math.max(mx, num(m.createdAt)), 0);
          const updated = Math.max(num(b.createdAt), newest);
          const recId = SyncRules.chatRecordId(b.id);
          this.upsert(records, kind, recId, { botId: num(b.id) || ROOK_ID, title: String((lastUser && lastUser.content) || b.name || 'Rook').slice(0, 80), updatedAt: updated }, updated, now);
        }
      }
      store.write(kind, [...records.values()]);
    }
    store.writeIds(ids.raw);
  }

  apply(kind, rec, ids) {
    const db = this.memory.load();
    const d = rec.data || {};
    const localId = ids.localFor(kind, rec.id);
    let changed = false;
    if (kind === 'memory') {
      const old = localId != null ? num(localId) : null;
      if (rec.deleted) {
        if (old != null) { const n = db.facts.length; db.facts = db.facts.filter((f) => f.id !== old); changed = db.facts.length !== n; }
      } else {
        const botId = num(d.botId) || ROOK_ID;
        const text = String(d.text || '');
        if (text.trim()) {
          const source = String(d.source || 'chat');
          const at = num(d.learnedAt) || rec.updatedAt;
          const cur = old != null ? db.facts.find((f) => f.id === old) : null;
          if (cur) { cur.botId = botId; cur.text = text; cur.source = source; cur.learnedAt = at; changed = true; ids.set(kind, String(old), rec.id); }
          else { const id = this.memory.nextId(db.facts, 'facts'); db.facts.push({ id, botId, text, source, learnedAt: at }); ids.set(kind, String(id), rec.id); changed = true; }
        }
      }
    } else if (kind === 'tasks') {
      // Reserved laptop-control, bot-delegation, LRW workspace and settings records live in tasks but are not user tasks.
      if (String(rec.id || '').startsWith('ctl-') || String(rec.id || '').startsWith('dlg-') || String(rec.id || '').startsWith('lrw-') || String(rec.id || '').startsWith('settings-')) return;
      const old = localId != null ? num(localId) : null;
      if (rec.deleted) {
        if (old != null) { const n = db.tasks.length; db.tasks = db.tasks.filter((t) => t.id !== old); changed = db.tasks.length !== n; }
      } else {
        const botId = num(d.botId) || ROOK_ID;
        const text = String(d.text || '');
        if (text.trim()) {
          const status = String(d.status || 'open');
          const done = String(d.done || '');
          const at = num(d.updatedAt) || rec.updatedAt;
          const cur = old != null ? db.tasks.find((t) => t.id === old) : null;
          if (cur) { cur.botId = botId; cur.text = text; cur.status = status; cur.done = done; cur.updatedAt = at; changed = true; ids.set(kind, String(old), rec.id); }
          else { const id = this.memory.nextId(db.tasks, 'tasks'); db.tasks.push({ id, botId, text, status, done, updatedAt: at }); ids.set(kind, String(id), rec.id); changed = true; }
        }
      }
    } else if (kind === 'messages') {
      const old = localId != null ? num(localId) : null;
      if (rec.deleted) {
        if (old != null) { const n = db.messages.length; db.messages = db.messages.filter((m) => m.id !== old); changed = db.messages.length !== n; }
      } else {
        const exists = old != null && db.messages.some((m) => m.id === old);
        if (!exists) {
          const botId = num(d.botId) || ROOK_ID;
          const role = String(d.role || 'user');
          const content = String(d.content || '');
          if (content) {
            const at = num(d.createdAt) || rec.updatedAt;
            const id = this.memory.nextId(db.messages, 'messages');
            db.messages.push({ id, botId, role, content, createdAt: at });
            ids.set(kind, String(id), rec.id);
            changed = true;
          }
        }
      }
    } else if (kind === 'bots') {
      const old = localId != null ? num(localId) : null;
      if (rec.deleted) {
        if (old != null && old !== ROOK_ID) { const n = db.bots.length; db.bots = db.bots.filter((b) => b.id !== old); changed = db.bots.length !== n; }
      } else {
        const name = String(d.name || '');
        if (name.trim()) {
          const job = String(d.job || '');
          const color = String(d.color || 'blue');
          const archived = !!d.archived;
          const at = num(d.createdAt) || rec.updatedAt;
          const upd = num(d.updatedAt) || rec.updatedAt;
          const cur0 = old != null ? db.bots.find((b) => b.id === old) : null;
          // Newest change wins: an older bot record never overwrites a newer local bot edit.
          if (cur0 && Number(cur0.updatedAt) > Number(rec.updatedAt || 0)) return;
          // Older records have no model or permission fields: blank model means shared chain, blank deny lists mean all allowed.
          const model = String(d.model || '').trim();
          const denyApps = String(d.denyApps || '');
          const denyVault = String(d.denyVault || '');
          const denyTools = String(d.denyTools || '');
          const instructions = String(d.instructions || '').trim();
          const paused = !!d.paused;
          const autoReview = String(d.autoReview || '').trim().toLowerCase() === 'reviewer' ? 'reviewer' : 'off';
          const followUpAutoSend = !!d.followUpAutoSend;
          const peerOpen = d.peerOpen !== false;
          const cur = old != null ? db.bots.find((b) => b.id === old) : null;
          const alwaysAllow = d && Object.prototype.hasOwnProperty.call(d, 'alwaysAllow')
            ? AlwaysAllowRules.encode(AlwaysAllowRules.parse(d.alwaysAllow))
            : (cur ? AlwaysAllowRules.encode(AlwaysAllowRules.parse(cur.alwaysAllow)) : '[]');
          // Older bot records have no allowlist fields: keep what this device has (or blank = global list).
          const allowedModels = d && Object.prototype.hasOwnProperty.call(d, 'allowedModels') ? String(d.allowedModels || '').trim() : (cur ? String(cur.allowedModels || '').trim() : '');
          const allowedProviders = d && Object.prototype.hasOwnProperty.call(d, 'allowedProviders') ? String(d.allowedProviders || '').trim() : (cur ? String(cur.allowedProviders || '').trim() : '');
          if (cur) { cur.name = name; cur.job = job; cur.color = color; cur.archived = archived; cur.createdAt = at; cur.updatedAt = upd; cur.model = model; cur.denyApps = denyApps; cur.denyVault = denyVault; cur.denyTools = denyTools; cur.instructions = instructions; cur.paused = paused; cur.autoReview = autoReview; cur.followUpAutoSend = followUpAutoSend; cur.peerOpen = peerOpen; cur.alwaysAllow = alwaysAllow; cur.allowedModels = allowedModels; cur.allowedProviders = allowedProviders; changed = true; ids.set(kind, String(old), rec.id); }
          else { const id = this.memory.nextId(db.bots, 'bots'); db.bots.push({ id, name, job, color, archived, createdAt: at, updatedAt: upd, model, denyApps, denyVault, denyTools, instructions, paused, autoReview, followUpAutoSend, peerOpen, alwaysAllow, allowedModels, allowedProviders }); ids.set(kind, String(id), rec.id); changed = true; }
        }
      }
    } else if (kind === 'skills') {
      const old = localId != null ? num(localId) : null;
      if (rec.deleted) {
        if (old != null) { const n = db.skills.length; db.skills = db.skills.filter((s) => s.id !== old); changed = db.skills.length !== n; }
      } else {
        const name = String(d.name || '');
        if (name.trim()) {
          const botId = num(d.botId) || ROOK_ID;
          const whenToUse = String(d.whenToUse || '');
          const steps = String(d.steps || '');
          const created = num(d.createdAt) || rec.updatedAt;
          const updated = num(d.updatedAt) || rec.updatedAt;
          const cur = old != null ? db.skills.find((s) => s.id === old) : null;
          if (cur) { cur.botId = botId; cur.name = name; cur.whenToUse = whenToUse; cur.steps = steps; cur.createdAt = created; cur.updatedAt = updated; changed = true; ids.set(kind, String(old), rec.id); }
          else { const id = this.memory.nextId(db.skills, 'skills'); db.skills.push({ id, botId, name, whenToUse, steps, createdAt: created, updatedAt: updated }); ids.set(kind, String(id), rec.id); changed = true; }
        }
      }
    } else if (kind === 'routines') {
      if (!Array.isArray(db.taughtRoutines)) db.taughtRoutines = [];
      const old = localId != null ? num(localId) : null;
      if (rec.deleted) {
        if (old != null) { const n = db.taughtRoutines.length; db.taughtRoutines = db.taughtRoutines.filter((r) => Number(r.id) !== old); changed = db.taughtRoutines.length !== n; }
      } else {
        const created = num(d.createdAt) || rec.updatedAt;
        const updated = num(d.updatedAt) || rec.updatedAt;
        const botId = num(d.botId) || ROOK_ID;
        const channelId = num(d.channelId) || 1;
        const norm = Routines.normalizeRoutine({ ...d, id: old || 0, createdAt: created, updatedAt: updated }, { now: rec.updatedAt, channelId });
        if (norm && norm.name) {
          const cur = old != null ? db.taughtRoutines.find((r) => Number(r.id) === old) : null;
          if (cur) {
            cur.name = norm.name; cur.description = norm.description; cur.botId = botId; cur.channelId = channelId;
            cur.steps = norm.steps; cur.createdAt = created; cur.updatedAt = updated;
            changed = true; ids.set(kind, String(old), rec.id);
          } else {
            const id = this.memory.nextId(db.taughtRoutines, 'taughtRoutines');
            db.taughtRoutines.push({ id, name: norm.name, description: norm.description, botId, channelId, steps: norm.steps, createdAt: created, updatedAt: updated });
            ids.set(kind, String(id), rec.id); changed = true;
          }
        }
      }
    } else if (kind === 'library') {
      if (!Array.isArray(db.library)) db.library = [];
      const old = localId != null ? Number(localId) : null;
      const oldIdx = old != null ? db.library.findIndex((x) => Number(x.id) === old) : -1;
      if (rec.deleted) {
        if (oldIdx >= 0) { db.library.splice(oldIdx, 1); changed = true; }
      } else {
        const title = String(d.title || '').trim();
        if (title) {
          const kindName = ['file', 'page', 'image', 'link', 'result'].includes(String(d.kind)) ? String(d.kind) : 'file';
          const item = {
            botId: num(d.botId) || ROOK_ID, kind: kindName, title,
            ref: String(d.ref || ''), preview: String(d.preview || ''),
            createdAt: num(d.createdAt) || rec.updatedAt, pinned: !!d.pinned,
            updatedAt: num(d.updatedAt) || rec.updatedAt,
          };
          if (oldIdx >= 0) {
            Object.assign(db.library[oldIdx], item);
            ids.set(kind, String(old), rec.id);
          } else {
            const id = this.memory.nextId(db.library, 'library');
            db.library.push({ id, ...item });
            ids.set(kind, String(id), rec.id);
          }
          changed = true;
        }
      }
    } else if (kind === 'rules') {
      if (!Array.isArray(db.rules)) db.rules = [];
      if (!Array.isArray(db.approvals)) db.approvals = [];
      if (!Array.isArray(db.approvalHistory)) db.approvalHistory = [];
      const recordKind = String(d.recordKind || '');
      if (recordKind === 'approval') {
        const mappedId = localId != null && localId.startsWith('approval:') ? num(localId.slice(9)) : null;
        const old = mappedId != null && mappedId > 0 ? mappedId : (num(d.id) || null);
        const oldIdx = old != null ? db.approvals.findIndex((r) => Number(r.id) === old) : -1;
        if (rec.deleted) {
          if (oldIdx >= 0) { db.approvals.splice(oldIdx, 1); changed = true; }
        } else {
          const what = String(d.what || '').trim();
          if (what) {
            const row = {
              id: oldIdx >= 0 ? db.approvals[oldIdx].id : this.memory.nextId(db.approvals, 'approvals'),
              tool: String(d.tool || ''), what, target: String(d.target || ''), detail: String(d.detail || ''),
              extra: String(d.extra || ''), status: String(d.status || 'waiting'),
              made: num(d.made) || rec.updatedAt, decided: num(d.decided) || 0,
              botId: num(d.botId) || ROOK_ID, botName: String(d.botName || 'Rook'), chat: String(d.chat || 'Chat'),
              risk: String(d.risk || 'medium'), snoozeUntil: num(d.snoozeUntil) || 0,
            };
            if (oldIdx >= 0) db.approvals[oldIdx] = row; else db.approvals.push(row);
            ids.set(kind, 'approval:' + row.id, rec.id);
            changed = true;
          }
        }
      } else if (recordKind === 'approval_history') {
        if (!rec.deleted) {
          const approvalId = num(d.approvalId) || 0;
          const action = String(d.action || '');
          const at = num(d.at) || rec.updatedAt;
          if (action && !db.approvalHistory.some((h) => Number(h.approvalId) === approvalId && String(h.action) === action && Number(h.at) === at)) {
            const entry = {
              id: this.memory.nextId(db.approvalHistory, 'approvalHistory'),
              approvalId, what: String(d.what || ''), target: String(d.target || ''),
              botId: num(d.botId) || ROOK_ID, botName: String(d.botName || 'Rook'), chat: String(d.chat || 'Chat'),
              risk: String(d.risk || 'medium'), action, at, snoozeUntil: num(d.snoozeUntil) || 0, source: String(d.source || ''),
            };
            db.approvalHistory.push(entry);
            if (localId != null) ids.set(kind, localId, rec.id);
            changed = true;
          }
        }
      } else {
      const old = localId != null ? num(localId) : null;
      const oldIdx = old != null ? db.rules.findIndex((r) => Number(r.id) === old) : -1;
      if (rec.deleted) {
        if (oldIdx >= 0) { db.rules.splice(oldIdx, 1); changed = true; }
      } else {
        const name = String(d.name || '').trim();
        const actionType = String(d.actionType || '');
        const match = String(d.match || '').trim();
        const validType = ['send_email', 'send_sms', 'mcp_write', 'delete', 'cloud_run', 'public_page_publish', 'payment'].includes(actionType);
        if (name && match && validType) {
          const restricted = ['payment', 'delete', 'public_page_publish'].includes(actionType);
          let outcome = String(d.outcome || '') === 'approve' ? 'approve' : 'deny';
          // Never accept an auto-approve rule for payment, delete or public page publish.
          if (restricted && outcome === 'approve') outcome = 'deny';
          const rule = {
            id: oldIdx >= 0 ? db.rules[oldIdx].id : this.memory.nextId(db.rules, 'rules'),
            name, enabled: d.enabled !== false, actionType, match, outcome,
            createdAt: num(d.createdAt) || rec.updatedAt, updatedAt: num(d.updatedAt) || rec.updatedAt,
          };
          if (oldIdx >= 0) db.rules[oldIdx] = rule; else db.rules.push(rule);
          ids.set(kind, String(rule.id), rec.id);
          changed = true;
        }
      }
      }
    } else if (kind === 'providers') {
      if (!Array.isArray(db.providers)) db.providers = [];
      const old = localId != null ? num(localId) : null;
      const oldIdx = old != null ? db.providers.findIndex((r) => Number(r.id) === old) : -1;
      if (rec.deleted) {
        if (oldIdx >= 0) { db.providers.splice(oldIdx, 1); changed = true; }
      } else {
        const name = String(d.name || '').trim();
        const baseUrl = String(d.baseUrl || '').trim();
        const model = String(d.model || '').trim();
        if (name && /^https:\/\//i.test(baseUrl) && model) {
          if (oldIdx >= 0) {
            const cur = db.providers[oldIdx];
            // Keep this laptop's encrypted key; only the shared provider details change.
            Object.assign(cur, { name, baseUrl, model, enabled: d.enabled !== false, updatedAt: num(d.updatedAt) || rec.updatedAt });
            ids.set(kind, String(cur.id), rec.id);
          } else {
            const id = this.memory.nextId(db.providers, 'providers');
            db.providers.push({
              id, name, baseUrl, model, keyEnc: '', enabled: d.enabled !== false,
              createdAt: num(d.createdAt) || rec.updatedAt, updatedAt: num(d.updatedAt) || rec.updatedAt,
            });
            ids.set(kind, String(id), rec.id);
          }
          changed = true;
        }
      }
    } else if (kind === 'groups') {
      if (!Array.isArray(db.groups)) db.groups = [];
      if (!Array.isArray(db.groupMessages)) db.groupMessages = [];
      if (String(rec.id || '').startsWith('settings-accounts-')) {
        const connector = String(rec.id).slice('settings-accounts-'.length);
        if (ConnectorAccounts.KEYS.includes(connector)) {
          const cur = ConnectorAccounts.normalizeState(db.connectorAccounts);
          // Overlay this device's own signed-in account ids; remote lists always arrive signedIn false.
          const localSignedIn = cur[connector].accounts.filter((a) => a.signedIn).map((a) => a.id);
          const remote = { ...d, connector };
          const merged = ConnectorAccounts.mergeRemote(cur, connector, remote, { localSignedIn });
          if (merged.changed) { db.connectorAccounts = merged.state; changed = true; }
        }
      } else if (rec.id === SyncRules.CHECKIN_RECORD_ID) {
        const hour = Number.isInteger(num(d.hour)) ? num(d.hour) : 8;
        const minute = Number.isInteger(num(d.minute)) ? num(d.minute) : 0;
        if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
          let threadId = num(d.threadId) > 0 ? num(d.threadId) : -1;
          const threadRec = String(d.threadRecordId || '');
          if (threadRec) {
            const lid = ids.localFor('groups', threadRec);
            if (lid != null && lid !== '') threadId = num(lid);
          }
          if (threadId > 0 && !db.groups.some((g) => Number(g.id) === threadId)) threadId = -1;
          db.checkin = {
            enabled: !!d.enabled, hour, minute, threadId,
            updatedAt: num(d.updatedAt) || num(rec.updatedAt) || 1,
          };
          changed = true;
        }
      } else {
        const old = localId != null ? num(localId) : null;
        const oldIdx = old != null ? db.groups.findIndex((g) => Number(g.id) === old) : -1;
        if (rec.deleted) {
          if (oldIdx >= 0) { db.groups.splice(oldIdx, 1); changed = true; }
          if (old != null) {
            const before = db.groupMessages.length;
            db.groupMessages = db.groupMessages.filter((m) => Number(m.threadId) !== old);
            if (db.groupMessages.length !== before) changed = true;
            if (Number(db.checkin && db.checkin.threadId) === old) {
              db.checkin = { ...db.checkin, threadId: -1, updatedAt: Math.max(num(db.checkin && db.checkin.updatedAt), num(rec.updatedAt) || 1) };
              changed = true;
            }
          }
        } else {
          const name = String(d.name || '').trim();
          const botIds = [...new Set((Array.isArray(d.botIds) ? d.botIds : []).map((x) => num(x)).filter((x) => x > 0))];
          if (name && name.length <= 40 && botIds.length >= Groups.GroupRules.MIN_BOTS && botIds.length <= Groups.GroupRules.MAX_BOTS) {
            if (oldIdx >= 0) {
              const cur = db.groups[oldIdx];
              Object.assign(cur, {
                name, botIds, everyoneReplies: !!d.everyoneReplies,
                createdAt: num(d.createdAt) || num(cur.createdAt) || rec.updatedAt,
                updatedAt: num(d.updatedAt) || num(rec.updatedAt) || 1,
              });
              ids.set(kind, String(cur.id), rec.id);
              changed = true;
            } else {
              const id = this.memory.nextId(db.groups, 'groups');
              db.groups.push({
                id, name, botIds, everyoneReplies: !!d.everyoneReplies,
                createdAt: num(d.createdAt) || rec.updatedAt, updatedAt: num(d.updatedAt) || num(rec.updatedAt) || 1,
              });
              ids.set(kind, String(id), rec.id);
              changed = true;
            }
          }
        }
      }
    } else if (kind === 'drafts') {
      if (!Array.isArray(db.draftCards)) db.draftCards = [];
      const id = String(d.id || localId || '').trim();
      if (!id) return;
      const idx = db.draftCards.findIndex((c) => String(c && c.id) === id);
      if (rec.deleted) {
        if (idx >= 0) { db.draftCards.splice(idx, 1); changed = true; }
        return;
      }
      const card = Drafts.normalizeCard({ ...d, id, updatedAt: num(rec.updatedAt) || num(d.updatedAt) || Date.now() }, Date.now());
      if (!card) return;
      if (idx >= 0) {
        if (Number(db.draftCards[idx].updatedAt || 0) > Number(rec.updatedAt || 0)) return;
        db.draftCards[idx] = card;
      } else db.draftCards.push(card);
      ids.set(kind, id, rec.id);
      changed = true;
    } else if (kind === 'handoffs') {
      if (!Array.isArray(db.handoffs)) db.handoffs = [];
      const id = String(d.id || rec.id || '').trim();
      if (!id) return;
      if (rec.deleted) {
        const n = db.handoffs.length;
        db.handoffs = db.handoffs.filter((h) => h && h.id !== id);
        changed = db.handoffs.length !== n;
      } else {
        const incoming = Handoffs.normalizeHandoff({ ...d, id, updatedAt: Math.max(Number(d.updatedAt) || 0, Number(rec.updatedAt) || 0) }, { now: Date.now() });
        const idx = db.handoffs.findIndex((h) => h && h.id === id);
        const merged = idx >= 0 ? Handoffs.mergeNewest(db.handoffs[idx], incoming) : incoming;
        if (idx < 0 || JSON.stringify(Handoffs.normalizeHandoff(db.handoffs[idx])) !== JSON.stringify(merged)) {
          if (idx >= 0) db.handoffs[idx] = merged; else db.handoffs.push(merged);
          changed = true;
        }
        ids.set(kind, id, rec.id);
      }
    } else if (kind === 'machines') {
      if (!Array.isArray(db.machines)) db.machines = [];
      if (d.type === 'job') {
        const key = String(d.jobKey || rec.id || '').trim();
        if (!key || rec.deleted) return;
        const rows = Array.isArray(db.runQueue) ? db.runQueue : [];
        const match = rows.find((r) => {
          if (!r || r.kind === 'video') return false;
          const k = 'job-' + (Number(r.botId) || ROOK_ID) + '-' + SyncJson.sha256(String(r.prompt || '').trim().toLowerCase()).slice(0, 12);
          return k === key;
        });
        if (match && Number(rec.updatedAt || 0) > Number(match.updatedAt || match.startedAt || 0)) {
          match.machineId = String(d.machineId || match.machineId || '');
          match.machineName = String(d.machineName || match.machineName || '');
          match.machineChoice = String(d.machineChoice || match.machineChoice || 'auto');
          match.machineReason = String(d.machineReason || match.machineReason || '');
          match.updatedAt = Number(rec.updatedAt) || Date.now();
          changed = true;
        }
        return;
      }
      const id = String(d.id || (localId || '').replace(/^m-/, '')).trim();
      if (!id) return;
      let incoming = Machines.normalizeMachine({
        ...d, id, deleted: !!(d.deleted || rec.deleted),
        updatedAt: Math.max(Number(rec.updatedAt) || 0, Number(d.updatedAt) || 0, 1),
      }, { now: Date.now(), localId: db.localMachineId });
      if (!incoming) return;
      if (rec.deleted || d.deleted) incoming = { ...incoming, deleted: true, updatedAt: Math.max(incoming.updatedAt, Number(rec.updatedAt) || 1) };
      const idx = db.machines.findIndex((m) => m && m.id === id);
      const merged = idx >= 0 ? Machines.mergeNewest(db.machines[idx], incoming, Date.now()) : incoming;
      if (!merged) return;
      if (idx >= 0) db.machines[idx] = merged; else db.machines.push(merged);
      ids.set(kind, 'm-' + id, rec.id);
      changed = true;
    } else if (kind === 'files') {
      if (!Array.isArray(db.files)) db.files = [];
      const name = String((rec.deleted ? localId : d.name) || '');
      if (rec.deleted) {
        const n = db.files.length;
        db.files = db.files.filter((f) => f.name !== name);
        changed = db.files.length !== n;
      } else if (name) {
        const cur = db.files.find((f) => f.name === name);
        const botId = num(d.botId) || ROOK_ID;
        const at = num(d.createdAt) || rec.updatedAt;
        if (cur) { cur.botId = botId; cur.createdAt = at; }
        else db.files.push({ name, botId, createdAt: at });
        ids.set(kind, name, rec.id);
        changed = true;
      }
    }
    // chats records are metadata for the laptop; message records fill the chat history here.
    if (changed) this.memory.save();
  }
}

module.exports = {
  SyncRules, SyncJson, SyncMerge, SyncCrypto, SyncStore, SyncIds, GitHubSyncRemote, SyncEngine, DesktopMirror,
  ok, failed, conflict, formatStamp,
};
