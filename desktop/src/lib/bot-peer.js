'use strict';
// Piece 77: bots as coworkers. One bot can look at what another bot Corbin owns is doing
// and what it found. Read only: never edits another bot's run and never starts a run.
// Same words and rules as app/src/main/java/com/corbin/pocketagent/BotPeer.kt.

const RUNNING = 'running in the background';

const RULES = {
  TOOL: 'peer_bot',
  ABL_OFF: 'Other bots are off in Abliterated mode. Nothing was read or changed.',
  OPTION_TITLE: 'Coworkers',
  OPTION_LABEL: "Let other bots see this bot's work",
  OPTION_HELP: "On by default. Off keeps this bot out of reach of the others: they cannot list it or read its runs. A hidden bot stays hidden. Abliterated mode never reads or writes.",
  EMPTY_LIST: 'There are no other bots to check right now.',
  UNKNOWN: "I can't see a bot by that name. Nothing was read.",
  DENIED: "is kept out of reach of other bots. I can't look at its run.",
  SELF: "That's me. Pick another bot to check on.",
  NEEDS_NAME: 'Which bot should I check on? Tell me its name.',
};

let TOOL_NAMES = [];
try { TOOL_NAMES = require('./bot-permissions').TOOL_NAMES || []; } catch (e) { TOOL_NAMES = []; }

function cleanText(raw, fallback = 'working on the task', max = 170) {
  let s = String(raw == null ? '' : raw);
  s = s.replace(/```[\s\S]*?```/g, ' ');
  s = s.replace(/\{[^{}]*\}/g, ' ');
  s = s.replace(/\[[^\[\]]*\]/g, ' ');
  const names = [...new Set([...TOOL_NAMES, RULES.TOOL, 'peer_bot', 'tool_result', 'TOOL RESULT'])];
  for (const name of names) {
    if (!name) continue;
    const esc = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp('\\b' + esc + '\\b', 'gi'), ' ');
  }
  s = s.replace(/(?:[a-z]:\\[^\s,;]+|(?<![\w])\/(?:[\w.-]+\/)+[\w.-]+)/gi, 'a file');
  s = s.replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g, ' ');
  s = s.replace(/\bjson\b/gi, ' ');
  s = s.replace(/\s+/g, ' ').trim().replace(/^[-*•:,;]+|[-*•:,;]+$/g, '').trim();
  if (!s) s = fallback;
  if (s.length > max) {
    const cut = s.slice(0, max);
    let end = -1;
    for (let i = cut.length - 1; i >= Math.floor(max / 2); i--) {
      if ('.!? '.includes(cut[i])) { end = i; break; }
    }
    s = (end > 0 ? cut.slice(0, end) : cut).trimEnd().replace(/[.,;:]+$/, '') + '…';
  }
  return s;
}

function shortAnswer(raw, max = 150) {
  const clean = cleanText(raw, 'it finished without an answer.', max).replace(/^error:\s*/i, '').trim();
  if (!clean) return 'it finished without an answer.';
  const m = clean.match(/^[\s\S]*?[.!?](?=\s|$)/);
  const first = m ? m[0].trim() : clean;
  return first.length <= max ? first : first.slice(0, max).trimEnd() + '…';
}

function lowerFirst(s) {
  const t = String(s || '');
  return t ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}

function stateLabelFor(active, waiting) {
  if (waiting > 0) return 'Waiting for you';
  if (active) return 'Working';
  return 'Idle';
}

function controller({ bots, runs, approvals, incognito } = {}) {
  const getBots = typeof bots === 'function' ? bots : () => (Array.isArray(bots) ? bots : []);
  const getRuns = typeof runs === 'function' ? runs : () => (Array.isArray(runs) ? runs : []);
  const getApprovals = typeof approvals === 'function' ? approvals : () => (Array.isArray(approvals) ? approvals : []);
  const isIncognito = typeof incognito === 'function' ? incognito : () => !!incognito;

  const waitingFor = (botId) => getApprovals().filter((a) => Number(a.botId) === Number(botId) && String(a.status || '').toLowerCase() === 'waiting');
  const activeRun = (botId) => getRuns().filter((r) => Number(r.botId) === Number(botId) && r.kind !== 'video' && (r.status === 'running' || r.status === 'queued'))
    .sort((a, b) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0))[0] || null;
  const lastRun = (botId) => getRuns().filter((r) => Number(r.botId) === Number(botId) && r.kind !== 'video' && r.status !== 'running' && r.status !== 'queued')
    .sort((a, b) => ((Number(b.finishedAt) || Number(b.startedAt) || 0) - (Number(a.finishedAt) || Number(a.startedAt) || 0)))[0] || null;

  function doing(run) {
    const note = String(run.lastNote || '').trim();
    if (note && note.toLowerCase() !== RUNNING) return cleanText(note, 'working on the task', 90);
    const goal = cleanText(run.prompt, 'the task', 90);
    return cleanText('working on ' + goal, 'working on the task', 90);
  }

  function finishedHeadline(bot, run) {
    const found = shortAnswer(run.result);
    const low = found.toLowerCase();
    const trimmed = found.replace(/[.!?]+$/, '');
    if (low.startsWith('found ') || low.startsWith('i found ')) return `${bot.name} finished and ${lowerFirst(trimmed)}, here is the short version.`;
    return `${bot.name} finished, here is the short version: ${found}`;
  }

  function snapshot(bot) {
    const waiting = waitingFor(bot.id);
    if (waiting.length) {
      const what = cleanText(waiting[0].what, 'your answer', 80);
      const line = `waiting for you to answer on ${what}`;
      const text = `${bot.name} is waiting for you. It needs your answer on ${what}. I won't answer for it.`;
      return { bot, state: 'Waiting for you', line, text };
    }
    const active = activeRun(bot.id);
    if (active) {
      const act = doing(active);
      const step = Math.max(1, Number(active.step) || 1);
      const goal = cleanText(active.prompt, 'this job', 100);
      const foundSoFar = cleanText(active.lastNote, 'it is still working on it', 120);
      const text = `${bot.name} is still ${act}. It is on step ${step}.\nGoal: ${goal}\nWhat it found so far: ${foundSoFar}`;
      return { bot, state: 'Working', line: `step ${step}, ${act}`, text };
    }
    const last = lastRun(bot.id);
    if (!last) {
      const job = cleanText(bot.job, '', 90);
      const line = bot.paused ? 'paused' : (job ? `ready for: ${job}` : 'not working on anything right now');
      const text = bot.paused ? `${bot.name} is idle. It is paused right now.`
        : (job ? `${bot.name} is idle. It is not working on anything right now. Its job: ${job}` : `${bot.name} is idle. It is not working on anything right now.`);
      return { bot, state: 'Idle', line, text };
    }
    if (last.status === 'done' || last.status === 'failed') {
      const goal = cleanText(last.prompt, 'the last job', 100);
      const headline = last.status === 'done' ? finishedHeadline(bot, last) : `${bot.name} finished with a problem: ${shortAnswer(last.result)}`;
      const line = last.status === 'done' ? `last run: ${shortAnswer(last.result, 80)}` : `last run had a problem: ${shortAnswer(last.result, 80)}`;
      const text = `${headline}\nGoal: ${goal}\nFinal answer: ${shortAnswer(last.result, 220)}`;
      return { bot, state: 'Idle', line, text };
    }
    if (last.status === 'needs_you') {
      const what = cleanText(last.prompt, 'your answer', 80);
      const text = `${bot.name} is waiting for you. It needs your answer on ${what}. I won't answer for it.`;
      return { bot, state: 'Waiting for you', line: `waiting for you to answer on ${what}`, text };
    }
    if (last.status === 'interrupted') {
      const goal = cleanText(last.prompt, 'the last job', 90);
      return { bot, state: 'Idle', line: 'last run stopped before it finished', text: `${bot.name} is idle. Its last run stopped before it finished. Goal: ${goal}` };
    }
    return { bot, state: 'Idle', line: 'not working on anything right now', text: `${bot.name} is idle. It is not working on anything right now.` };
  }

  function visibleForOthers(callerId) {
    return getBots().filter((b) => b && !b.archived && !b.hidden && b.peerOpen !== false && Number(b.id) !== Number(callerId));
  }

  function list(callerId) {
    if (isIncognito()) return { ok: false, text: RULES.ABL_OFF };
    const peers = visibleForOthers(callerId);
    if (!peers.length) return { ok: true, text: RULES.EMPTY_LIST };
    const lines = peers.map((b) => {
      const s = snapshot(b);
      return `- ${b.name} — ${s.state}: ${s.line}`;
    });
    return { ok: true, text: 'Other bots you have:\n' + lines.join('\n') };
  }

  function read(callerId, wanted) {
    if (isIncognito()) return { ok: false, text: RULES.ABL_OFF };
    const name = String(wanted == null ? '' : wanted).trim();
    if (!name) return { ok: false, text: RULES.NEEDS_NAME };
    const idWanted = /^\d+$/.test(name) ? Number(name) : null;
    const bot = getBots().find((b) => b && ((idWanted != null && Number(b.id) === idWanted) || String(b.name || '').toLowerCase() === name.toLowerCase()));
    if (!bot) return { ok: false, text: RULES.UNKNOWN };
    if (Number(bot.id) === Number(callerId)) return { ok: false, text: RULES.SELF };
    if (bot.archived || bot.hidden) return { ok: false, text: RULES.UNKNOWN };
    if (bot.peerOpen === false) return { ok: false, text: `${bot.name} ${RULES.DENIED}` };
    return { ok: true, text: snapshot(bot).text };
  }

  return { list, read, snapshot };
}

module.exports = { RULES, cleanText, shortAnswer, lowerFirst, stateLabelFor, controller };
