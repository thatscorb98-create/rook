'use strict';
// Piece 86: headless Rook. Uses the same desktop core modules as the app:
// same keys, model allowlist, approvals, channel memory fence, files and Abliterated rules.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Memory = require('../lib/memory');
const Files = require('../lib/files');
const Channels = require('../lib/channels');
const Keys = require('../lib/keys');
const Models = require('../lib/models');
const ModelCenter = require('../lib/models-center');
const ModelAllowlist = require('../lib/model-allowlist');
const BotModel = require('../lib/bot-model');
const Agent = require('../lib/agent');
const Prompt = require('../lib/prompt');
const Tools = require('../lib/tools');
const Readers = require('../lib/readers');
const Vault = require('../lib/vault');
const RunQueue = require('../lib/run-queue');
const LocalModel = require('../lib/local-model');
const Routines = require('../lib/routines');

const VERSION = require('../../package.json').version;
const ABLITERATED = 'ABLITERATED';
const NORMAL = 'NORMAL';
const MODEL_TIMEOUT_MS = 45000;

class HeadlessError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'HeadlessError';
    this.code = code;
  }
}

function defaultAppDataDir() {
  if (process.platform === 'win32') return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support');
  return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
}

function defaultDataDir() {
  return path.join(defaultAppDataDir(), 'Rook');
}

function defaultDocsDir() {
  return path.join(os.homedir(), 'Documents', 'Rook');
}

function publicChannel(c) {
  return { id: Number(c.id) || Channels.DEFAULT_ID, name: String(c.name || Channels.DEFAULT_NAME), about: String(c.instructions || '') };
}

function publicBot(b) {
  return {
    id: Number(b.id) || Memory.ROOK_ID,
    name: String(b.name || 'Rook'),
    job: String(b.job || ''),
    archived: !!b.archived,
    model: String(b.model || ''),
    allowedModels: String(b.allowedModels || ''),
    allowedProviders: String(b.allowedProviders || ''),
  };
}

function publicJob(row, result) {
  if (!row) return null;
  const out = {
    id: Number(row.id) || 0,
    botId: Number(row.botId) || Memory.ROOK_ID,
    botName: String(row.botName || 'Rook'),
    prompt: String(row.prompt || ''),
    status: String(row.status || ''),
    result: String(row.result || ''),
    step: Number(row.step) || 0,
    lastNote: String(row.lastNote || ''),
    startedAt: Number(row.startedAt) || 0,
    finishedAt: Number(row.finishedAt) || 0,
    source: String(row.source || ''),
  };
  if (result) {
    if (result.channel) out.channel = result.channel;
    if (result.message && !out.result) out.result = result.message;
    if (result.status === 'approval_needed') out.status = RunQueue.STATUS.NEEDS_YOU;
  }
  return out;
}

const TOOL_DEFINITIONS = [
  {
    name: 'list_bots',
    description: 'List the bots Rook can run by name, with their job text and model allowlist fields. Does not change anything.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_channels',
    description: 'List Rook channels with their names and about text. Channels are off in Abliterated mode.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'ask_bot',
    description: 'Send one message to a named Rook bot in a named channel and return its answer. Uses the same model keys, allowlist, approvals and channel memory fence as the app. If an action needs approval, it stops and reports that approval is needed.',
    inputSchema: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'The message or task for the bot.' },
        bot: { type: 'string', description: 'Bot name or id. Defaults to Rook.' },
        channel: { type: 'string', description: 'Channel name or id. Defaults to Main.' },
      },
      required: ['message'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_memory',
    description: 'Read the facts Rook remembers in one channel for one bot. Other channels are never read. Returns no facts in Abliterated mode.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: { type: 'string', description: 'Channel name or id. Defaults to Main.' },
        bot: { type: 'string', description: 'Bot name or id. Defaults to Rook.' },
        query: { type: 'string', description: 'Optional words to filter matching facts.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'add_memory',
    description: 'Add one memory fact to a channel for a bot. The fact is stored only in that channel. Abliterated mode refuses and writes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: { type: 'string', description: 'Channel name or id.' },
        text: { type: 'string', description: 'One short fact to remember.' },
        bot: { type: 'string', description: 'Bot name or id. Defaults to Rook.' },
      },
      required: ['channel', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_files',
    description: 'List files in Rook folder. Names and byte sizes only. In Abliterated mode the temporary folder is used and removed on exit.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_documents',
    description: 'List saved Library documents and recorded results, with titles and kinds only. Returns no items in Abliterated mode.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'run_job',
    description: 'Start one background job for a named bot in a named channel. Returns a job id. Use job_status to read its status and result.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The task for the bot.' },
        bot: { type: 'string', description: 'Bot name or id. Defaults to Rook.' },
        channel: { type: 'string', description: 'Channel name or id. Defaults to Main.' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'job_status',
    description: 'Read the status and result of a background job started by run_job.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'Job id returned by run_job.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'vault_list_names',
    description: 'List saved Vault entry names only. Never returns usernames, passwords, tokens or notes. Returns no names in Abliterated mode.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function createHeadless(options = {}) {
  const env = options.env || process.env;
  const incognito = options.abliterated === true || String(env.ROOK_ABLITERATED || '') === '1';
  const mode = incognito ? ABLITERATED : NORMAL;
  const dataDir = options.dataDir || env.ROOK_DATA_DIR || defaultDataDir();
  const docsDir = options.docsDir || env.ROOK_DOCS_DIR || defaultDocsDir();
  const clock = options.clock || (() => Date.now());
  const store = new Memory.MemoryFile(dataDir);
  store.load();
  const keys = options.keys || Keys.loadKeys(env, options.generated || Keys.readGenerated(options.generatedDir || env.ROOK_KEYS_DIR));
  const files = new Files.FileStore({
    docsDir,
    tempDir: path.join(dataDir, 'incognito_files'),
    incognito: () => incognito,
  });
  const runQueue = new RunQueue.RunQueue(store, { desktop: true, clock });
  const localModel = new LocalModel.LocalModelStore(path.join(dataDir, 'local-model.json'));
  const vaultFile = options.vaultFile || path.join(dataDir, 'vault.json');
  const metadataCipher = {
    available: () => true,
    encrypt: () => { throw new Error('Vault secrets are not available in headless mode.'); },
    decrypt: () => { throw new Error('Vault secrets are not available in headless mode.'); },
  };
  const vaultStore = new Vault.VaultStore({ file: vaultFile, cipher: metadataCipher, clock });
  const jobs = new Map();
  const jobResults = new Map();
  const injectedChat = typeof options.chatImpl === 'function' ? options.chatImpl : null;

  function modelEndpoints() {
    if (incognito) return Keys.endpointsForMode(ABLITERATED, keys, localModel.endpoint());
    return Keys.normalEndpoints(keys);
  }

  function missingKeyMessage() {
    return incognito
      ? 'Abliterated mode needs its built-in Kitani key. This build has no Kitani key.'
      : 'This build has no built-in model key, so Normal mode cannot answer. Set GOOGLE_GEMINI_API_KEY, NVIDIA_API_KEY or KITANI_API_KEY, or build with keys.';
  }

  function requireModel() {
    const eps = modelEndpoints();
    if (!eps.length) throw new HeadlessError('missing_model_key', missingKeyMessage());
    return eps;
  }

  function channelsList() {
    if (incognito) return Channels.recentFirst(Channels.normalizeList(store.load().channels, clock())).map(publicChannel);
    return Channels.recentFirst(Channels.normalizeList(store.load().channels, clock())).map(publicChannel);
  }

  function findBot(ref) {
    const q = String(ref == null || String(ref).trim() === '' ? 'Rook' : ref).trim();
    const db = store.load();
    const bots = Array.isArray(db.bots) && db.bots.length ? db.bots : [Memory.ROOK_BOT];
    const hit = bots.find((b) => String(b.name || '').toLowerCase() === q.toLowerCase()) || bots.find((b) => String(b.id) === q);
    if (!hit) throw new HeadlessError('unknown_bot', `No bot named "${q}". Use list_bots to see the bot names.`);
    if (hit.archived) throw new HeadlessError('unknown_bot', `Bot "${hit.name || q}" is archived.`);
    return hit;
  }

  function findChannel(ref, { fallbackMain = true } = {}) {
    if (incognito) {
      if (ref == null || String(ref).trim() === '') return null;
      throw new HeadlessError('channels_off', Channels.ABL_OFF);
    }
    const q = ref == null ? '' : String(ref).trim();
    if (!q && !fallbackMain) return null;
    const rows = Channels.normalizeList(store.load().channels, clock());
    const want = q || Channels.DEFAULT_NAME;
    const hit = rows.find((c) => c.name.toLowerCase() === want.toLowerCase()) || (/^\d+$/.test(want) ? rows.find((c) => c.id === Number(want)) : null);
    if (!hit) throw new HeadlessError('unknown_channel', `No channel named "${want}". Use list_channels to see the channel names.`);
    return hit;
  }

  function listBots() {
    const db = store.load();
    const bots = Array.isArray(db.bots) && db.bots.length ? db.bots : [Memory.ROOK_BOT];
    return { ok: true, bots: bots.map(publicBot) };
  }

  function listChannels() {
    if (incognito) return { ok: true, off: true, line: Channels.ABL_OFF, channels: [] };
    return { ok: true, off: false, channels: channelsList() };
  }

  function readMemory({ channel, bot, query } = {}) {
    const b = findBot(bot);
    if (incognito) {
      return { ok: true, off: true, line: 'Memory is off in Abliterated mode. Nothing is read or written.', bot: publicBot(b), channel: null, facts: [] };
    }
    const ch = findChannel(channel);
    const m = new Memory.MemoryService(store, { incognito: () => incognito, clock, botId: Number(b.id), channelId: ch.id });
    const q = String(query == null ? '' : query).trim();
    const facts = q ? m.recall(q) : m.facts().map((f) => f.text);
    return { ok: true, off: false, bot: publicBot(b), channel: publicChannel(ch), facts };
  }

  function addMemory({ channel, text, bot } = {}) {
    if (incognito) return { ok: false, off: true, error: 'memory_off', message: Channels.ABL_OFF };
    const b = findBot(bot);
    if (!String(channel == null ? '' : channel).trim()) return { ok: false, error: 'channel_required', message: 'add_memory needs a channel name.' };
    const ch = findChannel(channel);
    const m = new Memory.MemoryService(store, { incognito: () => incognito, clock, botId: Number(b.id), channelId: ch.id });
    const r = m.remember(String(text == null ? '' : text), 'headless');
    if (!r.ok) return { ok: false, error: 'memory_not_saved', message: r.message };
    return { ok: true, off: false, bot: publicBot(b), channel: publicChannel(ch), message: r.message };
  }

  // ---- Piece 87: recorded routines (fixed steps, channel scoped, read-only replay) ----
  function routineMemory(bot, channel) {
    const b = findBot(bot);
    const ch = findChannel(channel);
    const m = new Memory.MemoryService(store, { incognito: () => incognito, clock, botId: Number(b.id), channelId: ch.id });
    return { b, ch, m };
  }

  function listRoutines({ channel, bot } = {}) {
    const b = findBot(bot);
    if (incognito) return { ok: true, off: true, line: Routines.ABL_OFF, bot: publicBot(b), channel: null, routines: [] };
    const ch = findChannel(channel);
    const m = new Memory.MemoryService(store, { incognito: () => incognito, clock, botId: Number(b.id), channelId: ch.id });
    return { ok: true, off: false, bot: publicBot(b), channel: publicChannel(ch), routines: m.listRoutines() };
  }

  function saveRoutine({ channel, bot, name, description = '', steps = [] } = {}) {
    if (incognito) return { ok: false, off: true, error: 'routines_off', message: Routines.ABL_OFF };
    const { b, ch, m } = routineMemory(bot, channel);
    const r = m.saveRoutine({ name, description, steps, botId: Number(b.id), channelId: ch.id });
    if (!r.ok) return { ok: false, error: 'routine_not_saved', message: r.error || r.message };
    return { ok: true, off: false, bot: publicBot(b), channel: publicChannel(ch), routine: r.routine, message: r.message };
  }

  function editRoutineStep({ id, bot, channel, step, args, ask } = {}) {
    if (incognito) return { ok: false, off: true, error: 'routines_off', message: Routines.ABL_OFF };
    const { b, ch, m } = routineMemory(bot, channel);
    const routine = m.routine(id);
    if (!routine) return { ok: false, error: 'routine_not_found', message: `No routine with id ${id} in this channel.` };
    const n = Number(step);
    const indexOrId = Number.isInteger(n) && n > 0 ? n - 1 : String(step || '');
    const next = Routines.editStepArgs(routine, indexOrId, args, ask);
    const r = m.updateRoutine(routine.id, { steps: next.steps });
    if (!r.ok) return { ok: false, error: 'routine_not_saved', message: r.error || r.message };
    return { ok: true, off: false, bot: publicBot(b), channel: publicChannel(ch), routine: r.routine, message: r.message };
  }

  async function replayRoutine({ id, bot, channel, inputs = {}, onStep = null } = {}) {
    if (incognito) return { ok: false, off: true, status: 'routines_off', error: 'routines_off', message: Routines.ABL_OFF, lines: [] };
    const { b, ch, m } = routineMemory(bot, channel);
    const routine = m.routine(id);
    if (!routine) return { ok: false, status: 'not_found', error: 'routine_not_found', message: `No routine with id ${id} in this channel.`, lines: [] };
    const runner = new Tools.ToolRunner({
      memory: m, files, readers: Readers, keys,
      approve: async () => false, vault: null, payment: null, libraryAdd,
      onBlocked: () => {},
    });
    const out = await Routines.replaySteps({
      routine, inputs: inputs && typeof inputs === 'object' ? inputs : {},
      runTool: (call) => runner.run(call),
      onStep: typeof onStep === 'function' ? onStep : null,
    });
    return { ...out, bot: publicBot(b), channel: publicChannel(ch), routine };
  }

  function listFiles() {
    const dir = files.activeDir();
    const names = files.listFiles();
    const out = names.map((name) => {
      let size = 0;
      try { size = fs.statSync(path.join(dir, name)).size; } catch (e) { /* size is best effort */ }
      return { name, bytes: size };
    });
    return { ok: true, off: incognito, folder: incognito ? 'temporary incognito folder' : "Rook's folder under Documents", files: out };
  }

  function listDocuments() {
    if (incognito) return { ok: true, off: true, line: 'Library is off in Abliterated mode. Nothing is read or written.', items: [] };
    const db = store.load();
    const items = (Array.isArray(db.library) ? db.library : [])
      .filter((x) => x && String(x.title || '').trim())
      .map((x) => ({
        id: String(x.id == null ? '' : x.id),
        botId: Number(x.botId) || Memory.ROOK_ID,
        kind: String(x.kind || 'file'),
        title: String(x.title || ''),
        preview: String(x.preview || ''),
        createdAt: Number(x.createdAt) || 0,
      }));
    return { ok: true, off: false, items };
  }

  function vaultListNames() {
    if (incognito) return { ok: true, off: true, line: Vault.VaultRules.ABL_OFF, names: [] };
    let rows = [];
    try { rows = vaultStore.logins(); } catch (e) { rows = []; }
    const names = [...new Set(rows.map((r) => String(r.name || r.site || '').trim()).filter(Boolean))];
    return { ok: true, off: false, names };
  }

  async function libraryAdd(item) {
    if (incognito || !item) return null;
    const db = store.load();
    if (!Array.isArray(db.library)) db.library = [];
    const id = store.nextId(db.library, 'library');
    const saved = {
      id, botId: Number(item.botId) || Memory.ROOK_ID, kind: String(item.kind || 'file'),
      title: String(item.title || '').trim(), ref: String(item.ref || ''), preview: String(item.preview || ''),
      createdAt: Number(item.createdAt) || clock(), pinned: false, updatedAt: Number(item.createdAt) || clock(),
    };
    if (!saved.title) return null;
    db.library.push(saved);
    store.save();
    return saved;
  }

  function defaultChat(ep, system, messages, opts = {}) {
    const { purpose = 'Headless', ...rest } = opts || {};
    return ModelCenter.callWithBudget(
      (signal) => Models.chat(ep, system, messages, { ...rest, signal }),
      { timeoutMs: MODEL_TIMEOUT_MS, signal: rest.signal || null, label: ep.displayName }
    );
  }

  async function askBot({ message, bot, channel, prompt, chatImpl, onStep, record = false } = {}) {
    const text = String(message != null ? message : (prompt != null ? prompt : '')).trim();
    if (!text) throw new HeadlessError('missing_message', 'A message is required.');
    const b = findBot(bot);
    const ch = channel == null || String(channel).trim() === '' ? (incognito ? null : findChannel(null)) : findChannel(channel);
    const rawEps = requireModel();
    const botEps = BotModel.resolve(rawEps, b.model || '', incognito);
    const allowPolicy = ModelAllowlist.resolveOrdered(botEps, b, incognito, null);
    if (allowPolicy.stopped) throw new HeadlessError('allowlist_stopped', allowPolicy.stopped);

    const botMemory = new Memory.MemoryService(store, {
      incognito: () => incognito,
      clock,
      botId: Number(b.id) || Memory.ROOK_ID,
      channelId: ch ? ch.id : Channels.DEFAULT_ID,
    });
    let session = null;
    let prior = [];
    if (!incognito) {
      session = botMemory.ensureSession(Number(b.id) || Memory.ROOK_ID, 'New chat');
      prior = session ? botMemory.messagesForSession(session.id, 20).map((m) => ({ role: m.role, content: m.content, attachments: [] })) : [];
    }
    const history = [...prior, { role: 'user', content: text, attachments: [] }];
    const taskId = incognito ? null : botMemory.startTask(text);
    if (!incognito && session) botMemory.saveMessage('user', text, clock(), session.id);

    const system = (incognito ? Prompt.abliteratedSystem() : Prompt.normalSystem(botMemory.promptBlock(text)))
      + '\n\nHeadless run: no approval window is open here. If an action needs approval, stop and report that approval is needed.';

    const approvalCtl = new AbortController();
    let approvalPending = null;
    let allowNote = '';
    let usedModel = '';
    const approve = async (details = {}) => {
      const d = details && typeof details === 'object' ? details : {};
      approvalPending = {
        action: String(d.action || d.tool || ''),
        title: String(d.title || ''),
        asked: String(d.asked || d.title || d.action || 'This action'),
        detail: String(d.detail || ''),
        target: String(d.target || ''),
      };
      try { approvalCtl.abort(); } catch (e) { /* ignore */ }
      return false;
    };
    const runner = new Tools.ToolRunner({
      memory: botMemory,
      files,
      readers: Readers,
      keys,
      approve,
      vault: null,
      payment: null,
      libraryAdd,
      onDraftCard: (card) => {
        if (incognito || !card) return card;
        try {
          const saved = botMemory.saveDraftCard({
            ...card,
            botId: Number(b.id) || Memory.ROOK_ID,
            sessionId: session ? session.id : 0,
            createdAt: card.createdAt || clock(),
            updatedAt: card.updatedAt || clock(),
          }, { force: true });
          return saved || card;
        } catch (e) { return card; }
      },
    });

    const recorded = [];
    let recPending = null;
    const run = async () => Agent.run({
      endpoints: allowPolicy.endpoints,
      system,
      history,
      tools: runner,
      maxSteps: 12,
      purpose: BotModel.purpose('Headless', b.name || 'Rook', b.model || ''),
      chatImpl: chatImpl || injectedChat || defaultChat,
      signal: approvalCtl.signal,
      allow: {
        bot: { name: b.name || 'This bot', allowedModels: String(b.allowedModels || ''), allowedProviders: String(b.allowedProviders || '') },
        abliterated: incognito,
      },
      onAllowlistFallback: (line) => { if (line && !allowNote.includes(line)) allowNote = allowNote ? allowNote + '\n' + line : line; },
      onModelUsed: (ep) => { usedModel = ModelAllowlist.modelLabel(ep); },
      onStepStart: (label, info) => {
        if (record && info && info.raw) {
          try { const raw = JSON.parse(info.raw); recPending = { tool: raw.tool, args: raw.args || {}, line: Routines.lowerFirst(label) }; } catch (e) { recPending = null; }
        }
        if (typeof onStep === 'function') { try { onStep(label); } catch (e) { /* progress is best effort */ } }
      },
      onStepEnd: (label, ok, snippet, file, info) => {
        if (!record) return;
        let tool = recPending && recPending.tool;
        let args = recPending && recPending.args;
        const line = (recPending && recPending.line) || Routines.lowerFirst(label);
        if ((!tool || !args) && info && info.raw) {
          try { const raw = JSON.parse(info.raw); tool = tool || raw.tool; args = args || raw.args || {}; } catch (e) { /* keep pending */ }
        }
        if (tool) recorded.push(Routines.makeStep({ tool, args: args || {}, result: String(info && info.rawResult != null ? info.rawResult : (snippet || '')), line }, recorded.length));
        recPending = null;
      },
    });

    try {
      let finalText = await run();
      finalText = Agent.visibleAnswer(String(finalText == null ? '' : finalText));
      if (allowPolicy.droppedNote && !finalText.includes(allowPolicy.droppedNote)) finalText = allowPolicy.droppedNote + '\n\n' + finalText;
      if (allowNote && !finalText.includes(allowNote.split('\n')[0])) finalText = finalText ? allowNote + '\n\n' + finalText : allowNote;
      if (!incognito && session) botMemory.saveMessage('assistant', finalText, clock(), session.id);
      if (!incognito && taskId != null) botMemory.finishTask(taskId, Memory.TASK_STATUS.DONE, 'Answered.');
      return {
        ok: true, status: 'done', off: incognito,
        bot: publicBot(b), channel: ch ? publicChannel(ch) : null,
        reply: finalText, model: usedModel, allowNote,
        ...(record ? { recorded: recorded.filter(Boolean) } : {}),
      };
    } catch (e) {
      if (approvalPending) {
        if (!incognito && taskId != null) botMemory.finishTask(taskId, Memory.TASK_STATUS.FAILED, 'Needs your approval.');
        return {
          ok: false, status: 'approval_needed', error: 'approval_needed',
          message: `Approval needed: ${approvalPending.asked || approvalPending.action || 'this action'}. Headless stopped before doing it.`,
          approval: approvalPending, bot: publicBot(b), channel: ch ? publicChannel(ch) : null,
        };
      }
      const msg = e && e.message ? e.message : 'The headless run failed.';
      if (!incognito && taskId != null) botMemory.finishTask(taskId, Memory.TASK_STATUS.FAILED, msg.slice(0, 200));
      if (e && (e.name === 'AllowlistError' || e.allowlistStopped)) throw new HeadlessError('allowlist_stopped', msg);
      return {
        ok: false, status: 'failed', error: 'run_failed', message: msg,
        bot: publicBot(b), channel: ch ? publicChannel(ch) : null,
      };
    }
  }

  function runJob({ prompt, message, bot, channel } = {}) {
    const text = String(prompt != null ? prompt : (message != null ? message : '')).trim();
    if (!text) throw new HeadlessError('missing_message', 'A job prompt is required.');
    const b = findBot(bot);
    const ch = channel == null || String(channel).trim() === '' ? (incognito ? null : findChannel(null)) : findChannel(channel);
    const row = runQueue.add({
      botId: Number(b.id) || Memory.ROOK_ID,
      botName: b.name || 'Rook',
      prompt: text,
      source: 'headless',
    });
    runQueue.start(row.id, RunQueue.RULES.RUNNING_LINE);
    const work = Promise.resolve().then(() => askBot({
      message: text, bot: b.name, channel: ch ? ch.name : undefined,
      chatImpl: injectedChat || undefined,
      onStep: (label) => { try { runQueue.progress(row.id, (runQueue.row(row.id) || {}).step || 1, label); } catch (e) { /* ignore */ } },
    })).then((result) => {
      jobResults.set(row.id, result);
      const status = result.ok
        ? RunQueue.STATUS.DONE
        : result.status === 'approval_needed' ? RunQueue.STATUS.NEEDS_YOU : RunQueue.STATUS.FAILED;
      runQueue.finish(row.id, status, result.reply || result.message || 'Run failed.');
      return result;
    }).catch((e) => {
      const messageText = e && e.message ? e.message : 'Run failed.';
      runQueue.finish(row.id, RunQueue.STATUS.FAILED, messageText);
      const result = { ok: false, status: 'failed', error: e && e.code ? e.code : 'run_failed', message: messageText };
      jobResults.set(row.id, result);
      return result;
    });
    jobs.set(row.id, work);
    return { ok: true, job: publicJob(runQueue.row(row.id)) };
  }

  function jobStatus(id) {
    const num = Number(id);
    if (!Number.isFinite(num) || num <= 0) return { ok: false, error: 'invalid_job_id', message: 'job_status needs a numeric job id.' };
    const row = runQueue.row(num);
    if (!row) return { ok: false, error: 'job_not_found', message: `No job with id ${num}.` };
    return { ok: true, job: publicJob(row, jobResults.get(num)), result: jobResults.get(num) || null };
  }

  async function waitJob(id) {
    const num = Number(id);
    const p = jobs.get(num);
    if (p) await p;
    return jobStatus(num);
  }

  function info() {
    const eps = modelEndpoints();
    return {
      ok: true, version: VERSION, mode, off: incognito,
      dataDir, docsDir, hasModelKey: eps.length > 0,
      status: Keys.statusLines(keys),
    };
  }

  function cleanup() {
    if (incognito) {
      try { files.wipeTemp(); } catch (e) { /* ignore */ }
    }
  }

  async function callTool(name, args = {}) {
    const a = args && typeof args === 'object' ? args : {};
    switch (name) {
      case 'list_bots': return listBots();
      case 'list_channels': return listChannels();
      case 'ask_bot': return askBot({ message: a.message, bot: a.bot, channel: a.channel });
      case 'read_memory': return readMemory({ channel: a.channel, bot: a.bot, query: a.query });
      case 'add_memory': return addMemory({ channel: a.channel, text: a.text, bot: a.bot });
      case 'list_files': return listFiles();
      case 'list_documents': return listDocuments();
      case 'run_job': return runJob({ prompt: a.prompt, bot: a.bot, channel: a.channel });
      case 'job_status': return jobStatus(a.id);
      case 'vault_list_names': return vaultListNames();
      default: return { ok: false, error: 'unknown_tool', message: `Unknown tool "${name}". Use tools/list to see the tools.` };
    }
  }

  return {
    version: VERSION, mode, incognito, dataDir, docsDir, store, files, runQueue,
    info, listBots, listChannels, readMemory, addMemory, listFiles, listDocuments,
    vaultListNames, askBot, runJob, jobStatus, waitJob, cleanup, callTool,
    listRoutines, saveRoutine, editRoutineStep, replayRoutine,
    modelEndpoints, TOOLS: TOOL_DEFINITIONS,
  };
}

module.exports = {
  VERSION, NORMAL, ABLITERATED, MODEL_TIMEOUT_MS, HeadlessError, TOOL_DEFINITIONS,
  defaultDataDir, defaultDocsDir, createHeadless,
};
