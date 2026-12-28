'use strict';
// The agent loop, copied from Agent.kt: ask the model, run any tool it asks for,
// feed the result back, repeat until it answers. Streaming goes to onDelta.
// Piece 26: readable labels, model thinking, and automatic model fallback.

const { ModelException } = require('./models');
const Fallback = require('./fallback');
const BotModel = require('./bot-model');
const Steps = require('./steps');
const Honest = require('./honest');

const DEFAULT_MODEL_TIMEOUT_MS = 50000;
const DEFAULT_TOOL_TIMEOUT_MS = 70000;

function withTimeout(work, timeoutMs, message, onTimeout = null) {
  let timer = null;
  const ms = Math.max(1, Number(timeoutMs) || 1);
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { if (onTimeout) onTimeout(); } catch (e) { /* timeout still wins */ }
      const err = new Error(message);
      err.name = 'TimeoutError';
      err.timedOut = true;
      err.noRetry = true;
      reject(err);
    }, ms);
  });
  return Promise.race([Promise.resolve().then(() => work()), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function secondsText(ms) { return Math.max(1, Math.round((Number(ms) || 0) / 1000)); }

function findingsText(found) {
  const list = (Array.isArray(found) ? found : [])
    .filter((f) => f && String(f.text || '').trim())
    .slice(-4)
    .map((f) => `- ${String(f.text).replace(/\s+/g, ' ').trim().slice(0, 420)}`);
  return list.length ? `What I found so far:\n${list.join('\n')}` : 'I did not find a confirmed result yet.';
}

function matchingBrace(text, start) {
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function tryParseObject(text) {
  try {
    if (text.startsWith('{') && text.endsWith('}')) {
      const o = JSON.parse(text);
      return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
    }
  } catch (e) { /* not JSON */ }
  return null;
}

function splitOffer(raw) {
  let offer = false;
  const kept = String(raw || '').split(/\r?\n/).filter((line) => {
    const t = line.trim();
    if (/^OFFER_SKILL:/i.test(t)) {
      const v = t.slice(t.indexOf(':') + 1).trim().toLowerCase();
      if (v.startsWith('yes') || v === 'true' || v === '1') offer = true;
      return false;
    }
    return true;
  }).join('\n').trim();
  return { text: kept, offerSkill: offer };
}

function thinkingFrom(obj) {
  if (!obj) return '';
  const v = obj.thinking != null ? obj.thinking : obj.reason;
  return Steps.thinkingOf(v);
}

function noteFrom(obj) {
  if (!obj) return '';
  const v = obj.note != null ? obj.note : obj.progress;
  return Steps.cleanNote(v);
}

function toReply(obj) {
  const tool = String(obj.tool || '').trim();
  if (tool) {
    const args = (obj.args && typeof obj.args === 'object') ? obj.args
      : (obj.arguments && typeof obj.arguments === 'object') ? obj.arguments : obj;
    const call = { name: tool, args };
    const thinking = thinkingFrom(obj);
    if (thinking) call.thinking = thinking;
    const note = noteFrom(obj);
    if (note) call.note = note;
    return { type: 'tool', call };
  }
  if (Object.prototype.hasOwnProperty.call(obj, 'final')) {
    const f = String(obj.final || '').trim();
    if (f) {
      const split = splitOffer(f);
      if (!split.text) return null;
      const flag = split.offerSkill || obj.skill === true || obj.offer_skill === true;
      return flag ? { type: 'final', text: split.text, offerSkill: true } : { type: 'final', text: split.text };
    }
  }
  return null;
}

/** Accepts a JSON tool call, a {"final": ...} object, or plain text. Same rules as Agent.parseReply. */
function parseReply(raw) {
  let text = String(raw || '').trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```json/, '').replace(/^```/, '').replace(/```$/, '').trim();
  }
  const direct = tryParseObject(text);
  if (direct) {
    const r = toReply(direct);
    if (r) return r;
  }
  let idx = text.indexOf('{');
  while (idx >= 0) {
    const end = matchingBrace(text, idx);
    if (end > idx) {
      const candidate = text.slice(idx, end + 1);
      const obj = tryParseObject(candidate);
      if (obj && (Object.prototype.hasOwnProperty.call(obj, 'tool') || Object.prototype.hasOwnProperty.call(obj, 'final'))) {
        const r = toReply(obj);
        if (r) return r;
      }
    }
    idx = text.indexOf('{', idx + 1);
  }
  const split = splitOffer(text);
  return split.offerSkill ? { type: 'final', text: split.text, offerSkill: true } : { type: 'final', text: split.text };
}

/** Kept for the model-facing TOOL RESULT message (not shown in the chat). */
function describe(call) {
  const name = String((call && call.name) || '');
  const args = JSON.stringify((call && call.args) || {}).slice(0, 160);
  return !call || !call.args || Object.keys(call.args).length === 0 ? name : `${name} ${args}`;
}

/**
 * Runs one turn. endpoints: array in try order. history: [{role, content, attachments?}].
 * tools: object with async run(call). Events: onDelta, onStepStart(label, info), onStepEnd(label, ok, snippet, file, info),
 * onModelSwitch(line, info), onOfferSkill.
 * Piece 26: on a model failure, retry the same model once, then switch to the next endpoint
 * (chosen/Gemini, then NVIDIA, then Kitani). Failed endpoints are skipped for the rest of the turn.
 */
async function run({
  endpoints, system, history, tools, maxSteps = 12, chatImpl, signal, purpose = 'Chat',
  onDelta, onStepStart, onStepEnd, onModelSwitch, onOfferSkill, onActionRetry,
  retryDelayMs = 1200, sleepImpl = null, modelTimeoutMs = DEFAULT_MODEL_TIMEOUT_MS, toolTimeoutMs = DEFAULT_TOOL_TIMEOUT_MS,
}) {
  const messages = history.map((m) => ({ role: m.role, content: m.content, attachments: m.attachments || [] }));
  const gate = Steps.createNoteGate();
  const requestText = ([...history].reverse().find((m) => m.role === 'user') || {}).content || '';
  const successfulTools = [];
  const found = [];
  const toolTimeoutCounts = new Map();
  let actionNudgeUsed = false;
  let pendingExpected = null;
  let stepCount = 0;
  // A bot's own model starts as the chosen endpoint; shared chain stays the fallback.
  let active = (Array.isArray(endpoints) ? endpoints : []).find((ep) => ep && ep.botOverride === true) || null;
  let purposeNow = purpose;
  const failed = new Set();
  const triedAll = [];
  let lastError = null;
  const sleep = sleepImpl || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  async function askModel() {
    const queue = Fallback.fallbackOrder(endpoints, active).filter((ep) => !failed.has(Fallback.endpointKey(ep)));
    if (queue.length === 0) throw Fallback.finalError(lastError, triedAll);
    for (let i = 0; i < queue.length; i++) {
      const ep = queue[i];
      if (!triedAll.some((t) => Fallback.endpointKey(t) === Fallback.endpointKey(ep))) triedAll.push(ep);
      let epError = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        let callCtl = new AbortController();
        const forwardAbort = () => { try { callCtl.abort(); } catch (e) { /* already stopped */ } };
        if (signal) {
          if (signal.aborted) forwardAbort();
          else signal.addEventListener('abort', forwardAbort, { once: true });
        }
        try {
          const who = (ep && ep.displayName) || 'The model';
          const reply = await withTimeout(
            () => chatImpl(ep, system, messages, { onDelta, signal: callCtl.signal, purpose: purposeNow }),
            modelTimeoutMs,
            `${who} timed out after ${secondsText(modelTimeoutMs)} s.`,
            forwardAbort
          );
          if (!String(reply == null ? '' : reply).trim()) {
            const empty = new Error(`${who} gave an empty reply.`);
            empty.noRetry = true;
            throw empty;
          }
          active = ep;
          return reply;
        } catch (e) {
          if (Fallback.isAbortError(e) && signal && signal.aborted) throw e;
          epError = e;
          lastError = e;
          if (attempt === 0 && Fallback.shouldRetrySame(e)) {
            if (retryDelayMs > 0) await sleep(retryDelayMs);
            continue;
          }
          break;
        } finally {
          if (signal) signal.removeEventListener('abort', forwardAbort);
        }
      }
      failed.add(Fallback.endpointKey(ep));
      const next = queue.slice(i + 1).find((n) => !failed.has(Fallback.endpointKey(n)));
      if (next) {
        const line = ep.botOverride
          ? BotModel.fallbackLine(ep.displayName, epError, next.displayName)
          : Fallback.switchLine(ep, next, epError);
        if (ep.botOverride && !String(purposeNow).includes('fallback')) purposeNow = `${purposeNow} · fallback`;
        if (onModelSwitch) onModelSwitch(line, { from: ep.provider, to: next.provider, reason: Fallback.reasonPhrase(epError) });
      }
    }
    throw Fallback.finalError(lastError, triedAll);
  }

  while (true) {
    const reply = await askModel();
    const parsed = parseReply(reply);
    if (parsed.type === 'final') {
      const unbacked = Honest.firstUnbacked(Honest.claims(parsed.text, requestText), successfulTools);
      if (unbacked) {
        if (!actionNudgeUsed) {
          actionNudgeUsed = true;
          pendingExpected = unbacked.expectedTools;
          if (onActionRetry) { try { onActionRetry(active); } catch (e) { /* logging never blocks the retry */ } }
          const nudge = Honest.nudge(unbacked);
          messages.push({ role: 'assistant', content: reply, attachments: [] });
          messages.push({ role: 'user', content: nudge, attachments: [] });
          continue;
        }
        return Honest.PLAIN_LINE;
      }
      pendingExpected = null;
      if (onOfferSkill) onOfferSkill(parsed.offerSkill === true);
      return parsed.text;
    }
    stepCount++;
    const call = parsed.call;
    const label = Steps.stepLabel(call);
    const thinking = Steps.thinkingOf(call);
    const rawCall = JSON.stringify({ tool: call.name, args: call.args || {} });
    if (stepCount > maxSteps) {
      return `i hit my step limit, so i'm stopping here with what i found.\n\n${findingsText(found)}`;
    }
    const startNote = gate.start(call);
    if (onStepStart) onStepStart(label, { thinking, raw: rawCall, tool: call.name, note: startNote });
    let result = null;
    let timedOut = false;
    try {
      result = await withTimeout(
        () => tools.run(call),
        toolTimeoutMs,
        `The step "${label}" (${call.name}) timed out after ${secondsText(toolTimeoutMs)} s and did not finish.`
      );
    } catch (e) {
      timedOut = !!(e && e.timedOut);
      const reason = timedOut
        ? e.message
        : `The step "${label}" (${call.name}) failed: ${e && e.message ? e.message : 'unknown error'}`;
      result = { text: reason, ok: false, timedOut };
    }
    if (!result || typeof result !== 'object') {
      result = { text: `The step "${label}" (${call.name}) returned no result.`, ok: false };
    } else {
      result = { ...result, text: String(result.text == null ? '' : result.text) };
      if (!result.text.trim()) result = { ...result, ok: false, text: `The step "${label}" (${call.name}) returned an empty reply.` };
    }
    if (timedOut) {
      const n = (toolTimeoutCounts.get(call.name) || 0) + 1;
      toolTimeoutCounts.set(call.name, n);
      if (n >= 2) {
        return `that step took too long, so i'm stopping here and will try another way next time.\n\n${findingsText(found)}`;
      }
    }
    const ok = !!result.ok;
    if (ok) {
      successfulTools.push(call.name);
      found.push({ label, text: result.text });
      if (pendingExpected && (pendingExpected.includes('*') || pendingExpected.includes(call.name))) pendingExpected = null;
    }
    const shortLine = result.helperFallback
      ? `no helper for that, i'll do it`
      : Steps.resultLine(call.name, ok, result.text);
    const endNote = gate.end(call, ok, result.text, result);
    if (onStepEnd) onStepEnd(label, ok, result.text, result.file || null, {
      thinking, raw: rawCall, tool: call.name, resultLine: shortLine,
      rawResult: String(result.text || ''), note: endNote,
      helperFallback: !!result.helperFallback,
    });
    const guidance = result.helperFallback
      ? '\n\nThat helper is not available. Do that part yourself now with your own tools. Do not call that helper again. Say what you changed.'
      : '';
    messages.push({ role: 'assistant', content: reply, attachments: [] });
    messages.push({
      role: 'user',
      content: `TOOL RESULT (${describe(call)}):\n${result.text}${guidance}\n\nIf the task is done, reply with your plain-text final answer. If not, reply with the next tool call as JSON.`,
      attachments: result.attachments || [],
    });
  }
}

module.exports = { run, parseReply, describe, matchingBrace, splitOffer, thinkingFrom, noteFrom, Honest, withTimeout, DEFAULT_MODEL_TIMEOUT_MS, DEFAULT_TOOL_TIMEOUT_MS };
