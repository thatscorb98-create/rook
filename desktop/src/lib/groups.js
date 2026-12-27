'use strict';
// Group chats and lead check-ins for Rook desktop (piece 43).
// Same rules, wording and limits as the phone app (Bots.kt GroupRules / BotPrompt.group and LeadCheckin.kt).
// Pure JavaScript so the window, main process and unit tests all use the same code.

const GroupRules = {
  MIN_BOTS: 2,
  MAX_BOTS: 6,
  MAX_ANSWERS: 3,
  MAX_HANDOFFS: 3,
  BOT_TIMEOUT_MS: 60000,
  TEAM_CHECK_PHRASE: 'check with the team',
  OFF_LINE: 'Groups: off',
  OFF_BODY: 'Abliterated mode has no groups, no group history, no lead check-ins and no notifications. Switch to Normal to use group chats.',

  maxBots(incognito) { return incognito ? 0 : GroupRules.MAX_BOTS; },

  validateThread(name, botIds, incognito) {
    if (incognito) return 'Abliterated mode has no groups.';
    const n = String(name || '').trim();
    if (!n) return 'A group chat needs a name.';
    if (n.length > 40) return 'Keep the group name to 40 letters or less.';
    const unique = [...new Set((Array.isArray(botIds) ? botIds : []).map((x) => Number(x)))];
    if (unique.length < GroupRules.MIN_BOTS) return `Pick at least ${GroupRules.MIN_BOTS} bots for a group chat.`;
    if (unique.length > GroupRules.MAX_BOTS) return `A group chat allows at most ${GroupRules.MAX_BOTS} bots.`;
    return null;
  },

  hasEveryone(text) {
    return /(^|[^A-Za-z0-9_])@everyone(?![A-Za-z0-9_])/i.test(String(text || ''));
  },

  /** Bots named with @Name in the composer text, in the order they appear. */
  mentions(text, bots) {
    const out = [];
    const lower = String(text || '').toLowerCase();
    const found = [];
    for (const b of Array.isArray(bots) ? bots : []) {
      const needle = '@' + String(b.name || '').toLowerCase();
      let from = 0;
      while (true) {
        const i = lower.indexOf(needle, from);
        if (i < 0) break;
        const after = i + needle.length < lower.length ? lower[i + needle.length] : '';
        if (!after || !/[\p{L}\p{N}]/u.test(after)) found.push([i, b]);
        from = i + needle.length;
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    for (const [, b] of found) if (!out.some((x) => Number(x.id) === Number(b.id))) out.push(b);
    return out;
  },

  /**
   * Who answers one message:
   * - @everyone -> full round
   * - @Name -> only the mentioned bot(s)
   * - plain text on an "everyone answers" thread -> full round
   * - plain text otherwise -> the lead bot alone (it may still hand a piece to another bot)
   * A full round never has more than MAX_ANSWERS bots; extra bots are returned in skipped.
   */
  plan(text, bots, everyoneReplies, lead = null) {
    const list = Array.isArray(bots) ? bots : [];
    const mentionAll = GroupRules.hasEveryone(text);
    const mentioned = GroupRules.mentions(text, list);
    const leadBot = lead || list.find((b) => Number(b.id) === 1) || list[0] || null;
    const mode = mentionAll ? 'everyone' : (mentioned.length ? 'mention' : (everyoneReplies ? 'everyone' : 'lead'));
    const chosen = mode === 'mention' ? mentioned : mode === 'everyone' ? list : (leadBot ? [leadBot] : []);
    return { mode, targets: chosen.slice(0, GroupRules.MAX_ANSWERS), skipped: chosen.slice(GroupRules.MAX_ANSWERS) };
  },

  targets(text, bots, everyoneReplies = false, lead = null) {
    return GroupRules.plan(text, bots, everyoneReplies, lead).targets;
  },

  isTeamCheck(text) { return String(text || '').toLowerCase().includes(GroupRules.TEAM_CHECK_PHRASE); },
  canHandoff(done) { return Number(done) < GroupRules.MAX_HANDOFFS; },
  handoffMessage(from, text) { return `Message from ${from.name}: ${String(text || '').trim()}`; },

  /** One plain handoff line: "Scout passed the page check to Ledger". */
  handoffLine(from, to, text) {
    const raw = String(text || '').trim().replace(/\s+/g, ' ');
    const cleaned = raw.replace(new RegExp('^' + String(to.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ','), '')
      .replace(new RegExp('^' + String(to.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' '), '')
      .trim().replace(/[.!:]+$/g, '');
    const lower = cleaned.toLowerCase();
    const known = ['page check', 'page title', 'bookkeeping check', 'draft', 'research', 'summary', 'notes', 'invoice', 'numbers', 'test']
      .find((k) => lower.includes(k));
    let piece;
    if (known) piece = 'the ' + known;
    else if (cleaned && cleaned.split(/\s+/).length <= 3 && !cleaned.includes(',') && !cleaned.includes(':')) {
      piece = /^(the|a|an)\b/i.test(cleaned) ? cleaned : 'the ' + cleaned;
    } else piece = 'a piece';
    return `${from.name} passed ${piece} to ${to.name}`;
  },

  skippedLine(bot) { return `Skipped ${bot.name}: a full round has at most ${GroupRules.MAX_ANSWERS} bots.`; },
  answerLimitLine(name) { return `Skipped ${name}: answer limit reached (${GroupRules.MAX_ANSWERS} bots). Waiting for Corbin.`; },
  timeoutLine(name) { return `${name} timed out after ${GroupRules.BOT_TIMEOUT_MS / 1000} s and was skipped.`; },
  loopBlockedLine(from, to) { return `Stopped ${from.name} handing back to ${to.name}: already answered in this round.`; },
  limitReachedLine(limit) { return `Hand-off limit reached (${limit} per message). The thread waits for Corbin.`; },

  introLine(bots, lead, everyoneReplies) {
    const names = (bots || []).map((b) => b.name).join(', ');
    return `Group chat: ${names}. Lead: ${lead ? lead.name : 'Rook'}. Mention @Name for one bot, @everyone for a full round, or just send. Plain text: ${everyoneReplies ? 'everyone answers' : 'lead answers only'}. A full round has at most ${GroupRules.MAX_ANSWERS} bot answers; each bot times out after ${GroupRules.BOT_TIMEOUT_MS / 1000} s.`;
  },
};

/** Shared guard for one user message in a group: 3 answers at most, no handoff back or forward loops. */
class GroupLoopGuard {
  constructor(maxAnswers = GroupRules.MAX_ANSWERS, maxHandoffs = GroupRules.MAX_HANDOFFS) {
    this.maxAnswers = maxAnswers;
    this.maxHandoffs = maxHandoffs;
    this.answered = new Set();
    this.queued = new Set();
    this.handoffs = 0;
  }
  queueInitial(ids) { for (const id of ids || []) this.queued.add(Number(id)); }
  canAnswer(id) { return this.answered.size < this.maxAnswers && !this.answered.has(Number(id)); }
  markAnswered(id) { this.answered.add(Number(id)); this.queued.delete(Number(id)); }
  handoffError(fromId, toId, toName) {
    if (Number(toId) === Number(fromId)) return 'you cannot send a message to yourself.';
    if (this.answered.has(Number(toId))) return `${toName} already answered in this round. Do not loop; answer Corbin yourself now.`;
    if (this.queued.has(Number(toId))) return `${toName} is already waiting to answer in this round. Do not loop.`;
    if (this.handoffs >= this.maxHandoffs) return `hand-off limit reached (${this.maxHandoffs} per message). Answer Corbin yourself now.`;
    return null;
  }
  recordHandoff(fromId, toId) {
    if (Number(fromId) === Number(toId) || this.answered.has(Number(toId)) || this.queued.has(Number(toId)) || this.handoffs >= this.maxHandoffs) return false;
    this.handoffs++;
    this.queued.add(Number(toId));
    return true;
  }
}

/** Group-chat team: send_message hands work to another bot in the thread, capped and loop-guarded per user message. */
class GroupTeamOps {
  constructor({ bots, me, maxHandoffs = GroupRules.MAX_HANDOFFS, guard = null, myId = null } = {}) {
    this.bots = Array.isArray(bots) ? bots : [];
    this.me = String(me || '');
    this.maxHandoffs = maxHandoffs;
    this.guard = guard;
    this.myId = myId;
    this.handoffs = [];
    this.blocked = [];
    this.limitHit = false;
    this.loopHit = false;
  }
  async spawn() {
    return 'Error: helper agents are not available in a group chat. Use send_message to hand work to another bot.';
  }
  async send(from, to, text) {
    const clean = String(text || '').trim();
    if (!clean) return 'Error: send_message needs text.';
    const target = this.bots.find((b) => String(b.name).toLowerCase() === String(to || '').trim().toLowerCase());
    if (!target) return `Error: no bot named '${to}' in this group. Bots: ${this.bots.map((b) => b.name).join(', ')}.`;
    if (String(target.name).toLowerCase() === this.me.toLowerCase()) return 'Error: you cannot send a message to yourself.';
    const fromBot = this.bots.find((b) => String(b.name).toLowerCase() === this.me.toLowerCase());
    const fromId = this.myId != null ? this.myId : (fromBot ? fromBot.id : -1);
    if (this.guard) {
      const err = this.guard.handoffError(fromId, target.id, target.name);
      if (err) {
        if (err.startsWith('hand-off limit')) this.limitHit = true;
        if (err.includes('Do not loop')) {
          this.loopHit = true;
          this.blocked.push([fromId, target.id]);
        }
        return 'Error: ' + err;
      }
      if (!this.guard.recordHandoff(fromId, target.id)) {
        this.limitHit = true;
        return `Error: hand-off limit reached (${this.maxHandoffs} per message). Answer Corbin yourself now.`;
      }
    } else if (this.handoffs.length >= this.maxHandoffs || !GroupRules.canHandoff(this.handoffs.length)) {
      this.limitHit = true;
      return `Error: hand-off limit reached (${this.maxHandoffs} per message). Answer Corbin yourself now.`;
    }
    this.handoffs.push([target.name, clean]);
    return `Handed to ${target.name}.`;
  }
  async readInbox() { return 'Inbox is empty.'; }
}

const LeadCheckinRules = {
  WORK_NAME: 'lead_checkin',
  ABLITERATED_OFF: 'Abliterated mode has no groups and no lead check-ins.',

  canRun(abliterated, enabled) { return !!enabled && !abliterated; },

  validate(hour, minute) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return 'Hour must be 0 to 23.';
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) return 'Minute must be 0 to 59.';
    return null;
  },

  /** Next local time at hour:minute strictly after now. */
  nextRunAt(hour, minute, now = Date.now()) {
    const d = new Date(now);
    d.setHours(hour, minute, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  },

  formatTime(at) {
    const d = new Date(at);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const p = (n) => String(n).padStart(2, '0');
    return `${months[d.getMonth()]} ${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  triggerLabel(r) {
    if (!r) return '';
    if (r.trigger === 'MINUTES') return r.everyMinutes > 0 ? `every ${r.everyMinutes} min` : 'every few minutes';
    if (r.trigger === 'HOURLY') return 'every hour';
    if (r.trigger === 'DAILY') return `daily at ${String(r.atHour).padStart(2, '0')}:${String(r.atMinute).padStart(2, '0')}`;
    if (r.trigger === 'WEEKDAYS') return `weekdays at ${String(r.atHour).padStart(2, '0')}:${String(r.atMinute).padStart(2, '0')}`;
    if (r.trigger === 'GMAIL') return 'Gmail trigger';
    if (r.trigger === 'WATCH') return 'page watch';
    return String(r.trigger || '').toLowerCase();
  },

  /** One real-state line for a bot: its job, its routines, next run and last real run result. */
  botStateLine(bot, routines = [], lastRuns = new Map()) {
    const job = String(bot.job || '').trim() || 'no job set';
    const list = Array.isArray(routines) ? routines : [];
    const rs = list.length === 0 ? 'no routines yet' : list.map((r) => {
      const last = lastRuns instanceof Map ? lastRuns.get(r.id) : (lastRuns && lastRuns[r.id]);
      const state = r.enabled ? 'on' : 'off';
      const next = r.enabled && r.nextRunAt > 0 ? `, next ${LeadCheckinRules.formatTime(r.nextRunAt)}` : '';
      let lastTxt = ', no runs yet';
      if (last) {
        const res = String(last.result || '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'no result';
        lastTxt = `, last ${LeadCheckinRules.formatTime(last.ranAt)}: ${res}`;
      }
      return `${r.name} (${state}, ${LeadCheckinRules.triggerLabel(r)}${next}${lastTxt})`;
    }).join('; ');
    return `${bot.name}: job = ${job}; routines: ${rs}`;
  },

  openerText(leadName, stateLines = []) {
    let out = `${leadName} check-in: please share your status and one next step.\n`;
    for (const line of stateLines) out += `- ${line}\n`;
    return out.trim();
  },

  stateLines(bots, members, leadId, routines = [], lastRuns = new Map()) {
    const byId = new Map((bots || []).map((b) => [Number(b.id), b]));
    const out = [];
    for (const id of members || []) {
      if (Number(id) === Number(leadId)) continue;
      const b = byId.get(Number(id));
      if (!b) continue;
      const mine = (routines || []).filter((r) => Number(r.botId) === Number(id));
      out.push(LeadCheckinRules.botStateLine(b, mine, lastRuns));
    }
    return out;
  },

  /** True when the saved daily schedule should fire now and has not fired today. */
  shouldFire(config, now, lastFiredKey = '') {
    if (!config || !config.enabled) return false;
    const d = new Date(now);
    if (d.getHours() !== Number(config.hour) || d.getMinutes() !== Number(config.minute)) return false;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return key !== lastFiredKey;
  },

  dayKey(now) {
    const d = new Date(now);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },
};

/** Finds the one lead bot: the lead flag first, then Rook (id 1), then the first active bot. */
function leadOf(bots) {
  const list = Array.isArray(bots) ? bots : [];
  return list.find((b) => b.lead && !b.archived)
    || list.find((b) => Number(b.id) === 1 && !b.archived)
    || list.find((b) => !b.archived)
    || list[0]
    || null;
}

/** Groups with the lead and at least two active bots, newest first. */
function eligibleThreads(groups, bots, leadId) {
  const byId = new Map((bots || []).map((b) => [Number(b.id), b]));
  return (groups || []).filter((g) => {
    const ids = (g.botIds || []).map(Number);
    if (!ids.includes(Number(leadId)) || ids.length < GroupRules.MIN_BOTS) return false;
    return ids.filter((id) => byId.has(id) && !byId.get(id).archived).length >= GroupRules.MIN_BOTS;
  }).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

/** Posts one real check-in message from the lead bot into the chosen (or first lead) group thread. */
function postCheckin({ groups, bots, routines = [], lastRuns = new Map(), threadId = -1, addMessage, remember } = {}) {
  const lead = leadOf(bots);
  if (!lead) return { ok: false, message: 'No lead bot is set.' };
  const threads = eligibleThreads(groups, bots, lead.id);
  const thread = threads.find((t) => Number(t.id) === Number(threadId)) || threads[0];
  if (!thread) return { ok: false, message: `No group chat with ${lead.name} and another bot. Create one in Groups first.` };
  const byId = new Map((bots || []).map((b) => [Number(b.id), b]));
  const members = (thread.botIds || []).map((id) => byId.get(Number(id))).filter((b) => b && !b.archived);
  if (members.length < GroupRules.MIN_BOTS) return { ok: false, message: `The group needs at least ${GroupRules.MIN_BOTS} active bots.` };
  if (!members.some((b) => Number(b.id) === Number(lead.id))) return { ok: false, message: `The group must include the lead bot ${lead.name}.` };
  const lines = LeadCheckinRules.stateLines(bots, thread.botIds, lead.id, routines, lastRuns);
  const opener = LeadCheckinRules.openerText(lead.name, lines);
  const now = Date.now();
  if (addMessage) addMessage({ threadId: Number(thread.id), botId: Number(lead.id), senderName: lead.name, color: lead.color || 'blue', text: opener, isUser: false, createdAt: now });
  if (remember) remember(lead, opener);
  return { ok: true, message: `Check-in posted in ${thread.name}.`, threadId: Number(thread.id), threadName: thread.name, opener, lead };
}

function botSystemPromptGroup(bot, memoryBlock, skills, others, handoffsLeft, threadHistory = '') {
  const Prompt = require('./prompt');
  return Prompt.groupSystem(bot, memoryBlock, skills, others, handoffsLeft, threadHistory);
}

/** Runs one bot with the 60 s timeout. Returns { timedOut: true } or the askBot result. */
async function askWithTimeout(askBot, bot, incoming, team, { signal = null, timeoutMs = GroupRules.BOT_TIMEOUT_MS } = {}) {
  const ctl = new AbortController();
  let timedOut = false;
  if (signal) {
    if (signal.aborted) ctl.abort();
    else signal.addEventListener('abort', () => ctl.abort(), { once: true });
  }
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => { timedOut = true; ctl.abort(); resolve({ timedOut: true }); }, Math.max(1, timeoutMs));
  });
  try {
    const work = Promise.resolve().then(() => askBot(bot, incoming, team, { signal: ctl.signal }));
    const out = await Promise.race([work, timeout]);
    if (timedOut) return { timedOut: true };
    return out;
  } catch (e) {
    if (timedOut || ctl.signal.aborted) return { timedOut: true };
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeReply(out) {
  if (out == null) return null;
  if (typeof out === 'string') return { reply: out, shown: out };
  if (typeof out === 'object' && typeof out.reply === 'string') return { reply: out.reply, shown: typeof out.shown === 'string' ? out.shown : out.reply };
  return null;
}

/**
 * Normal round: text goes to the planned bots in order, with hand-offs capped at 3 and 3 answers max.
 * askBot(bot, incoming, team, { signal }) returns a reply string/{reply,shown}, or null on error.
 */
async function runRound({
  text, plan, bots, threadName = 'Group chat', guard = new GroupLoopGuard(),
  askBot, addSystem = () => {}, addBubble = () => {}, remember = () => {}, timeoutMs = GroupRules.BOT_TIMEOUT_MS,
} = {}) {
  const ids = (plan && plan.targets ? plan.targets : []).map((b) => Number(b.id));
  guard.queueInitial(ids);
  const queue = (plan && plan.targets ? plan.targets : []).map((b) => [b, text]);
  for (const b of (plan && plan.skipped) || []) await addSystem(GroupRules.skippedLine(b));
  while (queue.length) {
    const [bot, incoming] = queue.shift();
    if (!guard.canAnswer(bot.id)) {
      await addSystem(GroupRules.answerLimitLine(bot.name));
      continue;
    }
    guard.markAnswered(bot.id);
    const team = new GroupTeamOps({ bots, me: bot.name, maxHandoffs: GroupRules.MAX_HANDOFFS, guard, myId: bot.id });
    const out = await askWithTimeout(askBot, bot, incoming, team, { timeoutMs });
    if (out && out.timedOut) {
      await addSystem(GroupRules.timeoutLine(bot.name));
    } else {
      const norm = normalizeReply(out);
      if (norm) {
        await remember(bot, norm.reply);
        await addBubble(bot, norm.shown);
      }
    }
    if (team.limitHit) await addSystem(GroupRules.limitReachedLine(GroupRules.MAX_HANDOFFS));
    for (const [toName, hText] of team.handoffs) {
      const target = bots.find((b) => String(b.name).toLowerCase() === String(toName).toLowerCase());
      if (!target) continue;
      await addSystem(GroupRules.handoffLine(bot, target, hText));
      queue.push([target, GroupRules.handoffMessage(bot, hText)]);
    }
    for (const [fromId, toId] of team.blocked) {
      const fb = bots.find((b) => Number(b.id) === Number(fromId)) || bot;
      const tb = bots.find((b) => Number(b.id) === Number(toId));
      if (!tb) continue;
      await addSystem(GroupRules.loopBlockedLine(fb, tb));
    }
  }
  return guard;
}

/** Team check: the lead asks the other bots first, then gives one short summary. */
async function runTeamCheck({
  lead, text, bots, guard = new GroupLoopGuard(GroupRules.MAX_ANSWERS, 0),
  otherTargets, skipped = [], threadName = 'Group chat',
  askBot, addSystem = () => {}, addBubble = () => {}, remember = () => {}, timeoutMs = GroupRules.BOT_TIMEOUT_MS,
} = {}) {
  for (const s of skipped) await addSystem(GroupRules.skippedLine(s));
  const answers = [];
  for (const b of otherTargets || []) {
    if (!guard.canAnswer(b.id)) {
      await addSystem(GroupRules.answerLimitLine(b.name));
      continue;
    }
    guard.markAnswered(b.id);
    const prompt = `Corbin asked ${lead.name} to check with the team: ${String(text || '').trim()}\nGive your short status and one next step.`;
    const team = new GroupTeamOps({ bots, me: b.name, maxHandoffs: 0, guard, myId: b.id });
    const out = await askWithTimeout(askBot, b, prompt, team, { timeoutMs });
    if (out && out.timedOut) {
      await addSystem(GroupRules.timeoutLine(b.name));
    } else {
      const norm = normalizeReply(out);
      if (norm) {
        await remember(b, norm.reply);
        await addBubble(b, norm.shown);
        answers.push([b, norm.reply]);
      }
    }
  }
  let summaryPrompt = `Corbin asked you to check with the team: ${String(text || '').trim()}\n`;
  if (answers.length === 0) summaryPrompt += 'No other bot answered.';
  else {
    summaryPrompt += 'Their answers:\n';
    for (const [b, r] of answers) summaryPrompt += `${b.name}: ${String(r).replace(/\s+/g, ' ').slice(0, 400)}\n`;
    summaryPrompt += 'Give Corbin one short summary and one next step.';
  }
  if (guard.canAnswer(lead.id)) {
    guard.markAnswered(lead.id);
    const team = new GroupTeamOps({ bots, me: lead.name, maxHandoffs: 0, guard, myId: lead.id });
    const out = await askWithTimeout(askBot, lead, summaryPrompt, team, { timeoutMs });
    if (out && out.timedOut) {
      await addSystem(GroupRules.timeoutLine(lead.name));
    } else {
      const norm = normalizeReply(out);
      if (norm) {
        await remember(lead, norm.reply);
        await addBubble(lead, norm.shown);
      }
    }
  } else {
    await addSystem(GroupRules.answerLimitLine(lead.name));
  }
  return guard;
}

function isTeamCheckTurn(text, plan, lead) {
  if (!lead || !GroupRules.isTeamCheck(text) || !plan) return false;
  return plan.mode === 'lead' || (plan.mode === 'mention' && plan.targets.some((b) => Number(b.id) === Number(lead.id)));
}

module.exports = {
  GroupRules, GroupLoopGuard, GroupTeamOps, LeadCheckinRules,
  leadOf, eligibleThreads, postCheckin, botSystemPromptGroup,
  askWithTimeout, runRound, runTeamCheck, isTeamCheckTurn,
};
