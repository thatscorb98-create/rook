'use strict';
// The agent loop, copied from Agent.kt: ask the model, run any tool it asks for,
// feed the result back, repeat until it answers. Streaming goes to onDelta.
// Piece 26: readable labels, model thinking, and automatic model fallback.

const { ModelException } = require('./models');
const Fallback = require('./fallback');
const BotModel = require('./bot-model');
const ModelAllowlist = require('./model-allowlist');
const Steps = require('./steps');
const Honest = require('./honest');
const CleanText = require('./clean-text');

const DEFAULT_MODEL_TIMEOUT_MS = 50000;
const DEFAULT_TOOL_TIMEOUT_MS = 70000;
const PARTIAL_PREFIX = 'PARTIAL: ';

function oneLine(raw, max = 420) {
  return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Plain answer built from what was collected, for the step limit or a provider error. */
function partialAnswer(reason, found, failed) {
  const lines = [oneLine(reason, 300) || 'i could not finish the whole job.'];
  const seen = new Set();
  const good = [];
  for (const f of (Array.isArray(found) ? found : []).slice(-10)) {
    if (!f || !String(f.text || '').trim()) continue;
    const body = oneLine(f.text, 460);
    if (!seen.has(body)) { seen.add(body); good.push({ text: f.text }); }
  }
  if (good.length) {
    lines.push('', 'What I found so far:');
    for (const f of good.slice(-6)) lines.push(`- ${oneLine(f.text, 460)}`);
  } else {
    lines.push('', 'What I found so far: nothing confirmed yet.');
  }
  const pages = (Array.isArray(failed) ? failed : [])
    .filter((f) => f && (f.tool === 'open_url' || f.tool === 'read_page'))
    .slice(-8);
  if (pages.length) {
    lines.push('', 'What I could not check:');
    for (const f of pages) {
      const url = oneLine(f.url || 'that page', 160);
      const why = oneLine(String(f.text || '').replace(/^Error:\s*/i, ''), 220);
      lines.push(`- ${url}: ${why || 'could not read it'}`);
    }
  }
  return lines.join('\n');
}

/** Hide the internal partial marker and any raw control/tool text from the chat reply. */
function visibleAnswer(text) {
  const s = String(text == null ? '' : text);
  const withoutPartial = s.startsWith(PARTIAL_PREFIX) ? s.slice(PARTIAL_PREFIX.length).trim() : s;
  return CleanText.clean(withoutPartial).text;
}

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
  const cleaned = CleanText.clean(raw);
  return { text: cleaned.text, offerSkill: cleaned.offerSkill };
}

function toolReply(call, obj) {
  const out = { name: call.name, args: call.args || {} };
  const thinking = thinkingFrom(obj);
  if (thinking) out.thinking = thinking;
  const note = noteFrom(obj);
  if (note) out.note = note;
  return { type: 'tool', call: out };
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
      const cleaned = CleanText.clean(f);
      if (cleaned.calls.length) return toolReply(cleaned.calls[0], obj);
      if (!cleaned.text) return null;
      const flag = cleaned.offerSkill || obj.skill === true || obj.offer_skill === true;
      return flag ? { type: 'final', text: cleaned.text, offerSkill: true } : { type: 'final', text: cleaned.text };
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
  const cleaned = CleanText.clean(text);
  if (cleaned.calls.length) return toolReply(cleaned.calls[0], null);
  return cleaned.offerSkill ? { type: 'final', text: cleaned.text, offerSkill: true } : { type: 'final', text: cleaned.text };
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
  allow = null, onAllowlistFallback = null, onModelUsed = null,
}) {
  // Piece 80: enforce the bot allowlist before any model call. Abliterated wins first.
  if (allow) {
    const bot = allow.bot || { name: allow.botName || 'This bot', allowedModels: allow.allowedModels, allowedProviders: allow.allowedProviders };
    const res = ModelAllowlist.resolveOrdered(endpoints, bot, !!allow.abliterated, allow.abliteratedEndpoint || null);
    if (res.stopped) {
      const err = new Error(res.stopped);
      err.name = 'AllowlistError';
      err.allowlistStopped = res.stopped;
      throw err;
    }
    endpoints = res.endpoints;
    if (res.usedFallback && res.line && onAllowlistFallback) onAllowlistFallback(res.line, res);
  }
  const messages = history.map((m) => ({ role: m.role, content: m.content, attachments: m.attachments || [] }));
  const gate = Steps.createNoteGate();
  const requestText = ([...history].reverse().find((m) => m.role === 'user') || {}).content || '';
  const successfulTools = [];
  const found = [];
  const failedPages = [];
  let stepBudget = maxSteps;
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

  async function askModel(extra = []) {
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
            () => chatImpl(ep, system, extra.length ? messages.concat(extra) : messages, { onDelta, signal: callCtl.signal, purpose: purposeNow }),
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
          if (onModelUsed) onModelUsed(ep, purposeNow);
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

  async function finalAnswerNow() {
    const ask = {
      role: 'user',
      content: 'STEP BUDGET REACHED. Do not call any more tools. Write the final answer now in plain text from what was actually read and what the helpers reported. Include the source links you really opened. Say plainly which shops or pages you could not check and why. Keep it short and readable, with a clear conclusion.',
    };
    try {
      const raw = await askModel([ask]);
      const p = parseReply(raw);
      if (p.type === 'final' && String(p.text || '').trim()) return p.text;
      if (p.type === 'tool' && p.call && p.call.name === 'final_answer') {
        const a = p.call.args || {};
        const text = String(a.text != null ? a.text : (a.answer != null ? a.answer : (a.final != null ? a.final : ''))).trim();
        if (text) return text;
      }
      return null;
    } catch (e) {
      if (Fallback.isAbortError(e) && signal && signal.aborted) throw e;
      return null;
    }
  }

  function partialNow(reason) {
    return PARTIAL_PREFIX + partialAnswer(reason, found, failedPages);
  }

  while (true) {
    let reply;
    try {
      reply = await askModel();
    } catch (e) {
      if (Fallback.isAbortError(e) && signal && signal.aborted) throw e;
      if (found.length || failedPages.length) {
        return partialNow(`The model stopped answering (${Fallback.reasonPhrase(e)}), so i am using only what i already collected.`);
      }
      throw e;
    }
    const parsed = parseReply(reply);
    if (parsed.type === 'tool' && parsed.call && parsed.call.name === 'final_answer') {
      const a = parsed.call.args || {};
      const text = String(a.text != null ? a.text : (a.answer != null ? a.answer : (a.final != null ? a.final : ''))).trim();
      if (text) {
        const split = splitOffer(text);
        if (onOfferSkill) onOfferSkill(split.offerSkill === true);
        return split.text;
      }
      return found.length || failedPages.length
        ? partialNow('i could not write the final answer, so here is what i collected.')
        : 'i could not write the final answer yet. Please try again.';
    }
    if (parsed.type === 'final') {
      if (!String(parsed.text || '').trim()) {
        return found.length || failedPages.length
          ? partialNow('the model gave an empty reply, so here is what i collected.')
          : 'The model gave an empty reply, so i have no answer yet. Please try again.';
      }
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
    if (stepCount > stepBudget) {
      const now = await finalAnswerNow();
      if (now && String(now).trim()) return now;
      return partialNow('i hit my step limit, so i am writing the answer now from what i already found.');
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
    // Piece 81: a waiting draft card is a successful step. Nothing was sent; the card waits for a tap.
    const ok = !!result.ok || !!(result && result.draftCard);
    if (ok) {
      successfulTools.push(call.name);
      found.push({ label, text: result.text });
      if (pendingExpected && (pendingExpected.includes('*') || pendingExpected.includes(call.name))) pendingExpected = null;
      if (call.name === 'plan_run') {
        const planned = Number(tools && tools.planSteps) || Number(call.args && (call.args.steps != null ? call.args.steps : call.args.step_count));
        if (Number.isFinite(planned) && planned > 0) stepBudget = Math.max(4, Math.min(30, Math.round(planned)));
      }
    } else {
      const rawUrl = call.args && (call.args.url != null ? call.args.url : (call.args.name != null ? call.args.name : ''));
      failedPages.push({ tool: call.name, url: String(rawUrl || ''), text: result.text });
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

module.exports = { run, parseReply, describe, matchingBrace, splitOffer, thinkingFrom, noteFrom, Honest, withTimeout, partialAnswer, visibleAnswer, PARTIAL_PREFIX, DEFAULT_MODEL_TIMEOUT_MS, DEFAULT_TOOL_TIMEOUT_MS };
