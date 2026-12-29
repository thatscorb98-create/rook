'use strict';
// Piece 83: the desktop side of the real handoff queue.
// A handoff travels through the existing encrypted sync channel (kind "handoffs").
// The target device claims it with an atomic compare-and-swap on the remote sync file,
// then runs it with its own keys, tools and files. Exactly one device can claim it.

const crypto = require('node:crypto');
const Handoffs = require('./handoffs');
const Machines = require('./machines');
const RunQueue = require('./run-queue');
const { SyncRules, SyncJson, SyncCrypto } = require('./sync');

class HandoffService {
  constructor({
    memory, store, runQueue, syncService,
    localMachine = () => ({ id: '', name: '' }),
    syncKey = '',
    clock = () => Date.now(),
    pollMs = 3000,
    runner = null,
    canRun = () => true,
    cancelRunner = () => {},
    onUpdate = null,
    log = null,
    incognito = () => false,
  } = {}) {
    this.memory = memory;
    this.store = store || (memory && memory.store) || null;
    this.runQueue = runQueue;
    this.syncService = syncService;
    this.localMachine = typeof localMachine === 'function' ? localMachine : () => localMachine;
    this.syncKey = syncKey || (syncService && syncService.key) || SyncRules.FALLBACK_KEY;
    this.clock = clock;
    this.pollMs = Math.max(250, Number(pollMs) || 3000);
    this.runner = runner;
    this.canRun = canRun;
    this.cancelRunner = cancelRunner;
    this.onUpdate = onUpdate;
    this.log = typeof log === 'function' ? log : (line) => { try { console.log(line); } catch (e) { /* ignore */ } };
    this.incognito = incognito;
    this.activeClaims = new Set();
    this.activeRunners = new Set();
    this.timer = null;
    this._polling = false;
  }

  off() { return !!this.incognito(); }
  db() { return this.store ? this.store.load() : { handoffs: [] }; }
  saveStore() { if (this.store && !this.off()) this.store.save(); }
  handoffs() {
    if (this.off()) return [];
    const db = this.db();
    if (!Array.isArray(db.handoffs)) db.handoffs = [];
    return db.handoffs.map((h) => Handoffs.normalizeHandoff(h, { now: this.clock() })).filter((h) => h.id);
  }
  list() {
    return this.handoffs().sort((a, b) => (b.queuedAt || 0) - (a.queuedAt || 0) || (a.id < b.id ? -1 : 1));
  }
  get(id) {
    const want = String(id || '').trim();
    if (!want) return null;
    return this.handoffs().find((h) => h.id === want) || null;
  }
  logState(h) {
    const x = Handoffs.normalizeHandoff(h);
    this.log('HANDOFF state id=' + x.id + ' state=' + x.state + ' at=' + (x.updatedAt || this.clock()) + ' machine=' + (x.targetMachineName || x.targetMachineId || 'unknown'));
  }
  requestSync() {
    try { if (this.syncService && this.syncService.requestSync) this.syncService.requestSync(); } catch (e) { /* best effort */ }
  }
  emit() {
    try { if (this.onUpdate) this.onUpdate(); } catch (e) { /* UI updates never break a handoff */ }
  }

  /** Writes the merge result locally and updates the linked chat card row. */
  saveLocal(raw, { emit = true } = {}) {
    if (this.off()) return null;
    const incoming = Handoffs.normalizeHandoff(raw, { now: this.clock() });
    if (!incoming.id) return null;
    const db = this.db();
    if (!Array.isArray(db.handoffs)) db.handoffs = [];
    const i = db.handoffs.findIndex((h) => h && h.id === incoming.id);
    const existing = i >= 0 ? Handoffs.normalizeHandoff(db.handoffs[i]) : null;
    const merged = existing ? Handoffs.mergeNewest(existing, incoming) : incoming;
    const stateChanged = !existing || existing.state !== merged.state || existing.takenBy !== merged.takenBy;
    if (i >= 0) db.handoffs[i] = merged; else db.handoffs.push(merged);
    this.saveStore();
    this.applyToRun(merged);
    if (stateChanged) this.logState(merged);
    if (emit) this.emit();
    return merged;
  }

  applyToRun(h) {
    if (!this.runQueue) return false;
    const x = Handoffs.normalizeHandoff(h, { now: this.clock() });
    const local = this.localMachine();
    let changed = false;
    for (const row of this.runQueue.rows()) {
      if (!row || row.handoffId !== x.id) continue;
      const status = Handoffs.runStatusFor(x);
      let lastNote = row.lastNote || '';
      if (x.state === Handoffs.STATES.QUEUED) lastNote = 'Waiting for ' + (x.targetMachineName || 'the other machine') + ' · queued at ' + Handoffs.stamp(x.queuedAt);
      else if (x.state === Handoffs.STATES.TAKEN) lastNote = 'Taken by ' + (x.targetMachineName || 'the other machine') + '.';
      else if (x.state === Handoffs.STATES.RUNNING) lastNote = x.progress || ('Running on ' + (x.targetMachineName || 'the other machine') + '.');
      else if (x.state === Handoffs.STATES.DONE || x.state === Handoffs.STATES.FAILED || x.state === Handoffs.STATES.CANCELLED) lastNote = Handoffs.oneLine(x.result || Handoffs.stampLine(x), 160);
      else if (x.state === Handoffs.STATES.EXPIRED) lastNote = Handoffs.oneLine(x.result, 160);
      const terminal = Handoffs.isTerminal(x);
      const patch = {
        status,
        machineId: x.targetMachineId || row.machineId,
        machineName: x.targetMachineName || row.machineName,
        lastNote,
        result: terminal ? x.result : '',
        finishedAt: terminal ? (x.finishedAt || x.updatedAt || this.clock()) : 0,
        machineLost: false,
        handoffId: x.id,
        updatedAt: x.updatedAt || this.clock(),
      };
      if (row.machineId === local.id && x.takenBy === local.id) {
        patch.machineReason = 'Taken from ' + (x.askerMachineName || 'the other machine') + '.';
      }
      const same = row.status === patch.status && row.lastNote === patch.lastNote && row.result === patch.result
        && row.machineId === patch.machineId && row.machineName === patch.machineName
        && row.finishedAt === patch.finishedAt && row.machineReason === (patch.machineReason == null ? row.machineReason : patch.machineReason)
        && row.machineLost === patch.machineLost;
      if (!same) {
        this.runQueue.update(row.id, patch);
        changed = true;
      }
    }
    return changed;
  }

  applyAllToRuns() {
    let changed = false;
    for (const h of this.handoffs()) {
      if (h.state === Handoffs.STATES.CANCELLED && this.activeRunners.has(h.id)) {
        try { this.cancelRunner(h.id); } catch (e) { /* ignore */ }
      }
      if (this.applyToRun(h)) changed = true;
    }
    return changed;
  }

  /** Asks the running device to stop. Cancel is sticky and agrees on both cards. */
  cancel(id, byMachineId, now = this.clock()) {
    const cur = this.get(id);
    if (!cur) return { ok: false, error: 'That handoff is gone.' };
    const next = Handoffs.cancel(cur, byMachineId || this.localMachine().id, now);
    const saved = this.saveLocal(next);
    this.requestSync();
    if (saved && saved.state === Handoffs.STATES.CANCELLED) {
      if (this.activeRunners.has(saved.id)) { try { this.cancelRunner(saved.id); } catch (e) { /* ignore */ } }
    }
    this.emit();
    return { ok: true, handoff: saved };
  }

  /** Asking device: creates the real queued item and the chat card row that tracks it. */
  send({
    targetMachineId, targetMachineName, askerMachineId, askerMachineName,
    botId = 1, botName = 'Rook', prompt = '', settings = {}, queuedAt = this.clock(),
    source = 'chat', machineChoice = '', machineReason = '',
  } = {}) {
    if (this.off()) return { ok: false, error: 'Handoffs are off in Abliterated mode.' };
    const local = this.localMachine();
    const at = Number(queuedAt) || this.clock();
    const h = Handoffs.newHandoff({
      targetMachineId, targetMachineName,
      askerMachineId: askerMachineId || local.id,
      askerMachineName: askerMachineName || local.name,
      botId, botName, prompt, settings, queuedAt: at,
    });
    this.saveLocal(h, { emit: false });
    let row = null;
    if (this.runQueue) {
      row = this.runQueue.add({
        botId: h.botId, botName: h.botName, prompt: h.prompt, source: source || 'chat',
        startedAt: at, status: RunQueue.STATUS.QUEUED,
        machineId: h.targetMachineId, machineName: h.targetMachineName,
        machineChoice: machineChoice || h.targetMachineId, machineReason: machineReason || '',
        handoffId: h.id,
      });
      this.runQueue.update(row.id, { lastNote: 'Waiting for ' + h.targetMachineName + ' · queued at ' + Handoffs.stamp(h.queuedAt), updatedAt: at });
      row = this.runQueue.row(row.id);
    }
    this.requestSync();
    this.emit();
    return { ok: true, handoff: this.get(h.id) || h, row };
  }

  /** Runner callbacks update the handoff that asker and runner both see. */
  runnerStarted(id, now = this.clock()) {
    const cur = this.get(id);
    if (!cur) return null;
    const next = Handoffs.runnerStart(cur, now);
    const saved = this.saveLocal(next);
    this.requestSync();
    return saved;
  }
  runnerProgress(id, note, now = this.clock()) {
    const cur = this.get(id);
    if (!cur) return null;
    const next = Handoffs.runnerProgress(cur, note, now);
    const saved = this.saveLocal(next, { emit: false });
    this.requestSync();
    this.emit();
    return saved;
  }
  runnerDone(id, result, files = [], now = this.clock()) {
    const cur = this.get(id);
    this.activeRunners.delete(id);
    if (!cur) return null;
    const next = Handoffs.runnerDone(cur, result, files, now);
    const saved = this.saveLocal(next);
    this.requestSync();
    this.emit();
    return saved;
  }
  runnerFailed(id, error, { missingKey = false, now = this.clock() } = {}) {
    const cur = this.get(id);
    this.activeRunners.delete(id);
    if (!cur) return null;
    const next = Handoffs.runnerFailed(cur, error, { missingKey, now });
    const saved = this.saveLocal(next);
    this.requestSync();
    this.emit();
    return saved;
  }
  runnerMissingKey(id, now = this.clock()) {
    return this.runnerFailed(id, '', { missingKey: true, now });
  }
  runnerEnded(id) { this.activeRunners.delete(id); }

  expireDue(now = this.clock()) {
    let changed = false;
    for (const h of this.handoffs()) {
      if (h.state !== Handoffs.STATES.QUEUED) continue;
      const next = Handoffs.expireIfNeeded(h, now);
      if (next.state === Handoffs.STATES.EXPIRED) {
        this.saveLocal(next, { emit: false });
        changed = true;
      }
    }
    if (changed) { this.requestSync(); this.emit(); }
    return changed;
  }

  /** Sync already merged remote records into memory; reflect them in run cards and stop cancelled runners. */
  onSyncPulled() {
    let changed = this.applyAllToRuns();
    if (this.expireDue(this.clock())) changed = true;
    if (changed) this.emit();
    return changed;
  }

  /**
   * Atomic claim: read the encrypted handoffs file from the shared sync channel, require the
   * record is still queued for this exact machine, then write taken with the file's sha.
   * If two devices race, only the first write succeeds; the other gets 409 and leaves it alone.
   */
  async claimForLocal(id, now = this.clock()) {
    const local = this.localMachine();
    const cur = this.get(id);
    if (!cur || !local.id) return { ok: false, error: 'No handoff for this machine.' };
    if (!Handoffs.canTake(cur, local.id, now)) return { ok: false, error: 'This handoff cannot be taken by this machine.' };
    if (this.activeClaims.has(cur.id) || this.activeRunners.has(cur.id)) return { ok: false, error: 'This machine is already taking that handoff.' };
    if (!this.canRun()) return { ok: false, busy: true, error: 'This machine is busy.' };
    if (!this.syncService || !this.syncService.signedIn || !this.syncService.signedIn()) return { ok: false, error: 'Sync is not connected.' };
    this.activeClaims.add(cur.id);
    try {
      const res = await this.syncService.runExclusive(async () => {
        const remote = this.syncService.makeRemote();
        if (!remote) return { ok: false, error: 'Sync is not connected.' };
        const ensured = await remote.ensureRepo();
        if (ensured.status !== 'ok') return { ok: false, error: ensured.error };
        const g = await remote.getFile(SyncRules.remotePath('handoffs'));
        if (g.status !== 'ok') return { ok: false, error: g.error };
        if (!g.value) return { ok: false, error: 'The handoff file is not in sync yet.' };
        let records;
        try {
          const plain = SyncCrypto.decrypt(g.value.plain, this.syncKey);
          records = SyncJson.parseRecords('handoffs', plain);
        } catch (e) {
          return { ok: false, error: 'The shared handoff file could not be read.' };
        }
        const idx = records.findIndex((r) => r && r.id === cur.id);
        if (idx < 0) return { ok: false, error: 'That handoff is not in the shared queue.' };
        const remoteH = Handoffs.normalizeHandoff({ ...(records[idx].data || {}), id: cur.id, updatedAt: Math.max(Number((records[idx].data || {}).updatedAt) || 0, Number(records[idx].updatedAt) || 0) }, { now });
        const claimed = Handoffs.claim(remoteH, local.id, now);
        if (!claimed.ok) return { ok: false, stale: remoteH, error: claimed.error };
        const nextRec = { id: cur.id, updatedAt: now, deleted: false, data: Handoffs.normalizeHandoff(claimed.handoff, { now }) };
        const nextRecords = records.slice();
        nextRecords[idx] = nextRec;
        const nextPlain = SyncJson.canonicalRecords('handoffs', nextRecords);
        const enc = SyncCrypto.encrypt(nextPlain, this.syncKey);
        const put = await remote.putFile(SyncRules.remotePath('handoffs'), enc, g.value.sha || null, 'Rook sync: handoff taken');
        if (put.status === 'conflict') return { ok: false, conflict: true, error: 'Another device took this handoff first.' };
        if (put.status !== 'ok') return { ok: false, error: put.error };
        return { ok: true, claimed: claimed.handoff };
      });
      if (!res || !res.ok) {
        if (res && res.stale) {
          const saved = this.saveLocal(res.stale);
          this.emit();
          return { ok: false, handoff: saved, error: res.error || 'This handoff changed.' };
        }
        return res || { ok: false, error: 'The handoff could not be taken.' };
      }
      const taken = this.saveLocal(res.claimed);
      this.activeRunners.add(taken.id);
      const running = this.runnerStarted(taken.id, now);
      let row = this.runQueue ? this.runQueue.rows().find((r) => r.handoffId === taken.id && r.machineId === local.id) : null;
      if (!row && this.runQueue) {
        row = this.runQueue.add({
          botId: taken.botId, botName: taken.botName, prompt: taken.prompt, source: 'handoff',
          startedAt: now, status: RunQueue.STATUS.QUEUED,
          machineId: local.id, machineName: local.name, machineChoice: 'this',
          machineReason: 'Taken from ' + (taken.askerMachineName || 'the other machine') + '.',
          handoffId: taken.id,
        });
      }
      if (row) this.applyToRun(running || taken);
      this.emit();
      if (typeof this.runner === 'function') {
        Promise.resolve()
          .then(() => this.runner(running || taken, row))
          .catch((e) => {
            const msg = (e && e.message) ? e.message : 'The job failed on ' + (local.name || 'this machine') + '.';
            this.runnerFailed(taken.id, msg);
          });
      } else {
        this.runnerFailed(taken.id, 'No local runner is available.');
      }
      return { ok: true, handoff: running || taken, row };
    } finally {
      this.activeClaims.delete(cur.id);
    }
  }

  machineReachable(id, now = this.clock()) {
    if (!this.memory || !this.memory.allMachines) return false;
    return this.memory.allMachines().some((m) => m && m.id === id && !m.deleted && Machines.isOffered(m, now));
  }

  retryOptions(id, now = this.clock()) {
    const h = this.get(id);
    if (!h) return { offered: false, here: '', there: '', thereEnabled: false, note: '' };
    return Handoffs.retryOptions(h, this.machineReachable(h.targetMachineId, now));
  }

  /** Retry here starts a fresh local run. Retry there queues a NEW handoff for the same machine. */
  retry(id, where = 'here', now = this.clock()) {
    const h = this.get(id);
    if (!h) return { ok: false, error: 'That handoff is gone.' };
    const opts = Handoffs.retryOptions(h, this.machineReachable(h.targetMachineId, now));
    if (!opts.offered) return { ok: false, error: 'This handoff does not offer a retry.' };
    const local = this.localMachine();
    if (where === 'here') {
      const row = this.runQueue ? this.runQueue.add({
        botId: h.botId, botName: h.botName, prompt: h.prompt, source: 'chat',
        startedAt: now, status: RunQueue.STATUS.QUEUED,
        machineId: local.id, machineName: local.name, machineChoice: 'this',
        machineReason: 'You retried here on ' + local.name + '.',
      }) : null;
      this.emit();
      return { ok: true, where: 'here', run: row, prompt: h.prompt, botId: h.botId, botName: h.botName };
    }
    if (where === 'there') {
      if (!opts.there) return { ok: false, error: 'Run it here instead.' };
      if (!opts.thereEnabled) return { ok: false, error: (h.targetMachineName || 'That machine') + ' is not reachable now.' };
      const next = Handoffs.newHandoff({
        targetMachineId: h.targetMachineId, targetMachineName: h.targetMachineName,
        askerMachineId: local.id, askerMachineName: local.name,
        botId: h.botId, botName: h.botName, prompt: h.prompt, settings: h.settings, queuedAt: now,
      });
      this.saveLocal(next, { emit: false });
      const row = this.runQueue ? this.runQueue.add({
        botId: next.botId, botName: next.botName, prompt: next.prompt, source: 'chat',
        startedAt: now, status: RunQueue.STATUS.QUEUED,
        machineId: next.targetMachineId, machineName: next.targetMachineName,
        machineChoice: next.targetMachineId, machineReason: 'You retried there on ' + next.targetMachineName + '.',
        handoffId: next.id,
      }) : null;
      if (row) this.runQueue.update(row.id, { lastNote: 'Waiting for ' + next.targetMachineName + ' · queued at ' + Handoffs.stamp(next.queuedAt), updatedAt: now });
      this.requestSync();
      this.emit();
      return { ok: true, where: 'there', handoff: this.get(next.id) || next, run: row ? this.runQueue.row(row.id) : null };
    }
    return { ok: false, error: 'Unknown retry choice.' };
  }

  async pollOnce(now = this.clock()) {
    if (this.off() || this._polling) return { ok: false, skipped: true };
    this._polling = true;
    try {
      if (this.syncService && this.syncService.signedIn && this.syncService.signedIn()) {
        try { await this.syncService.pull(); } catch (e) { /* next poll retries */ }
      }
      this.applyAllToRuns();
      this.expireDue(now);
      const local = this.localMachine();
      if (this.canRun()) {
        const due = this.handoffs().filter((h) => Handoffs.canTake(h, local.id, now));
        for (const h of due) {
          try { await this.claimForLocal(h.id, now); } catch (e) { /* next poll retries */ }
        }
      }
      this.emit();
      return { ok: true };
    } finally {
      this._polling = false;
    }
  }

  start() {
    if (this.timer || this.off()) return;
    this.timer = setInterval(() => { this.pollOnce().catch(() => {}); }, this.pollMs);
    if (this.timer.unref) this.timer.unref();
    this.pollOnce().catch(() => {});
  }
  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }
}

module.exports = { HandoffService };
