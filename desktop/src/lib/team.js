'use strict';
// Piece 61: desktop helper team, same behaviour as phone AgentTeam. Helpers run in the
// background, partial findings are kept on step cap / provider error / time cap, and the
// main bot reads all results in one inbox wait.

const Agent = require('./agent');

const MAX_DEPTH = 2;
const MAX_ATTEMPTS = 2;

function oneLine(raw, max = 300) {
  return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, max);
}

function isSearchUrl(raw) {
  const low = String(raw || '').trim().toLowerCase();
  if (!low.startsWith('http')) return false;
  return (low.includes('google.') && (low.includes('/search') || low.includes('?q=') || low.includes('&q='))) ||
    low.includes('bing.com/search') || low.includes('duckduckgo.com') || low.includes('search.yahoo.com') ||
    low.includes('youtube.com/results') || low.includes('google.com/url?');
}

function realUrls(out) {
  const s = String(out || '').replace(/\\/g, '');
  const found = s.match(/https?:\/\/[^\s)\]>,;"']+/g) || [];
  const outList = [];
  for (let raw of found) {
    const u = raw.replace(/[.,;)\]}'"]+$/g, '');
    if (u.startsWith('http') && !isSearchUrl(u) && !outList.includes(u)) outList.push(u);
  }
  return outList;
}

function hasRealSource(out) {
  const t = String(out || '').trim();
  if (!t) return false;
  if (t.startsWith('UNSOURCED HELPER RESULT') || t.startsWith('Error:') || t.startsWith('I stopped after')) return false;
  return realUrls(t).length > 0;
}

function findingLine(out, max = 180) {
  let text = String(out || '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\bLink:\s*https?:\/\/\S+/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const idx = text.toLowerCase().lastIndexOf('visible text:');
  if (idx >= 0) {
    text = text.slice(idx + 'visible text:'.length).trim().replace(/^(?:Skip to (?:main )?content|Skip to Main Content)\s*/i, '').trim();
  } else {
    text = text.replace(/^(?:-\s*)?(?:URL:|Title:)[^.]*?Visible text:/i, ' ').trim();
  }
  let pick = text;
  if (!/\$\d|oil change|brake|price|cost|phone|address|open|hours/i.test(text.slice(0, max))) {
    const sentences = text.split(/(?<=[.!?])\s+|\s+-\s+/).map((x) => x.replace(/^[-*]\s*/, '').trim()).filter((x) => x.length >= 8);
    pick = sentences.find((l) => /(\$\d|oil change|brake|price|cost|phone|address|open|hours)/i.test(l)) || sentences[0] || text;
  }
  return oneLine(pick, max);
}

function shouldRetry(attempt, out, errored) {
  if (attempt >= MAX_ATTEMPTS) return false;
  if (errored) return true;
  const t = String(out || '').trim();
  if (!t) return true;
  if (t.startsWith(Agent.PARTIAL_PREFIX)) return false;
  if (t.startsWith('UNSOURCED HELPER RESULT') || t.startsWith('Error:') || t.startsWith('I stopped after')) return true;
  return !hasRealSource(t);
}

function smallerBrief(brief, avoidUrls = [], attempt = 2) {
  const topic = oneLine(String(brief || '').replace(/https?:\/\/\S+/g, ' ').replace(/search first[^.]*\.?/ig, ' '), 160);
  const avoid = [...new Set((avoidUrls || []).filter(Boolean))].slice(0, 4);
  const avoidLine = avoid.length ? ` Do NOT use these links again: ${avoid.join(' ')}.` : '';
  return `Retry attempt ${attempt} with a DIFFERENT search query about: ${topic || 'the topic'}.${avoidLine} ` +
    'Search first with web_search. Then open ONE search result that loads as readable text. ' +
    'If a page is a cookie wall, blocked, paywalled or has almost no text, skip it at once and open the next result. ' +
    'Do not open a search results page as a source. When one real page loads, stop and answer with one short finding line from that page and \'Link: <the real URL you read>\'.';
}

class AgentTeam {
  constructor({ runHelper, timeCapMs = 60000, stepCap = 10, isNormal = true, onStart = null, onDone = null, log = null } = {}) {
    this.runHelper = runHelper;
    this.timeCapMs = timeCapMs;
    this.stepCap = stepCap;
    this.isNormal = isNormal;
    this.onStart = onStart;
    this.onDone = onDone;
    this.log = log;
    this.inboxes = new Map([['main', []]]);
    this.waiters = new Set();
    this.jobs = new Map();
    this.partial = new Map();
    this.briefs = new Map();
    this.outcomes = new Map();
    this.acceptedUrls = new Map();
    this.shuttingDown = false;
  }

  key(raw) {
    return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'helper';
  }

  notePartial(name, text) {
    const key = this.key(name);
    const add = oneLine(text, 500);
    if (!add) return;
    this.partial.set(key, `${this.partial.get(key) || ''} ${add}`.trim().slice(0, 1600));
  }

  partialFor(name) { return this.partial.get(this.key(name)) || ''; }

  deliver(from, to, text) {
    const box = this.inboxes.get(to);
    if (!box) return;
    box.push({ from, text });
    for (const resolve of Array.from(this.waiters)) resolve();
  }

  waitForMessage(ms) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(timer); this.waiters.delete(finish); resolve(); };
      const timer = setTimeout(finish, Math.max(1, ms));
      this.waiters.add(finish);
    });
  }

  async spawn(from, depth, rawName, brief) {
    if (depth >= MAX_DEPTH) {
      return `Error: helper depth limit reached (max ${MAX_DEPTH} levels). A helper at depth ${depth} cannot spawn more helpers.`;
    }
    const clean = this.key(rawName);
    const cleanBrief = String(brief || '').trim();
    if (!cleanBrief) return 'Error: spawn_agent needs a brief.';
    if (clean === 'main') return "Error: 'main' is the main agent. Pick another helper name.";
    if (this.inboxes.has(clean)) return `Error: a helper named '${clean}' already exists. Pick another name.`;
    this.inboxes.set(clean, []);
    this.briefs.set(clean, cleanBrief);
    try { if (this.onStart) this.onStart(clean, cleanBrief); } catch (e) { /* UI callback must not break */ }
    if (this.log) { try { this.log(`HELPER ${clean} START depth=${depth + 1} brief=${cleanBrief.slice(0, 140)}`); } catch (e) { /* ignore */ } }
    const job = this.runJob(clean, cleanBrief, depth + 1)
      .catch((e) => this.fail(clean, e && e.message ? e.message : 'unknown error'))
      .finally(() => { this.jobs.delete(clean); for (const resolve of Array.from(this.waiters)) resolve(); });
    this.jobs.set(clean, job);
    return `Started helper '${clean}' (depth ${depth + 1}) on this brief: ${cleanBrief}. It runs in the background. Its result will arrive in your inbox; call read_inbox with wait_ms to wait for it.`;
  }

  async runJob(clean, cleanBrief, helperDepth) {
    const startedAt = Date.now();
    let attempts = 1;
    let currentBrief = cleanBrief;
    let out = null;
    let lastError = null;
    let timedOut = false;
    while (true) {
      const cap = attempts === 1 ? Math.max(1, Math.floor(this.timeCapMs * 2 / 3)) : Math.max(1, this.timeCapMs - (Date.now() - startedAt));
      timedOut = false;
      try {
        const res = await Promise.race([
          Promise.resolve().then(() => this.runHelper(clean, currentBrief, helperDepth)),
          new Promise((resolve) => setTimeout(() => { timedOut = true; resolve(null); }, cap)),
        ]);
        out = res == null ? null : String(res);
        lastError = null;
        if (timedOut) out = null;
      } catch (e) {
        out = null;
        lastError = e instanceof Error ? e : new Error(String(e) && String(e) !== 'null' ? String(e) : 'unknown error');
        if (lastError && !lastError.message) lastError = new Error('unknown error');
      }
      let duplicate = null;
      if (lastError == null && out && hasRealSource(out) && !out.startsWith('UNSOURCED')) {
        const mine = realUrls(out);
        const already = mine.find((url) => this.acceptedUrls.has(url) && this.acceptedUrls.get(url) !== clean);
        if (already) duplicate = already;
        else if (mine[0]) this.acceptedUrls.set(mine[0], clean);
      }
      if (!shouldRetry(attempts, out, lastError != null) && !duplicate) break;
      if (attempts >= MAX_ATTEMPTS) break;
      const left = this.timeCapMs - (Date.now() - startedAt);
      if (left <= 100) break;
      const avoid = [...new Set([...realUrls(out || ''), ...(duplicate ? [duplicate] : [])])];
      attempts++;
      currentBrief = smallerBrief(cleanBrief, avoid, attempts);
      if (this.log) { try { this.log(`HELPER ${clean} RETRY with a different query${duplicate ? ' (duplicate link)' : ''}`); } catch (e) { /* ignore */ } }
    }
    const markPartial = (found, why) => {
      const text = oneLine(found, 1000);
      this.outcomes.set(clean, { ok: hasRealSource(text), partial: true, text });
      this.deliver(clean, 'main', `Helper '${clean}' returned a PARTIAL result (${why}). Partial result: ${text}`);
      if (this.log) { try { this.log(`HELPER ${clean} PARTIAL: ${text.slice(0, 300)}`); } catch (e) { /* ignore */ } }
      try { if (this.onDone) this.onDone(clean, true, `partial: ${oneLine(text, 300)}`); } catch (e) { /* ignore */ }
    };
    if (lastError != null && !timedOut) {
      const found = this.partialFor(clean);
      if (found) { markPartial(found, `provider error: ${oneLine(lastError.message, 160)}`); return; }
      this.fail(clean, lastError.message || 'unknown error');
      return;
    }
    if (out == null) {
      const found = this.partialFor(clean);
      if (found) markPartial(found, `ran out of time after ${Math.round(this.timeCapMs / 1000)} s`);
      else this.fail(clean, `ran out of time after ${Math.round(this.timeCapMs / 1000)} s and found nothing yet`);
      return;
    }
    if (out.startsWith(Agent.PARTIAL_PREFIX) || out.startsWith('I stopped after')) {
      const own = out.startsWith(Agent.PARTIAL_PREFIX) ? out.slice(Agent.PARTIAL_PREFIX.length) : out;
      const found = this.partialFor(clean);
      const text = (own && own.trim()) ? own : (found || '');
      markPartial(text || 'nothing confirmed yet', own ? 'stopped early with what it already found' : `reached its step cap of ${this.stepCap} steps`);
      return;
    }
    if (out.startsWith('UNSOURCED HELPER RESULT') || !hasRealSource(out)) {
      const why = out.startsWith('UNSOURCED') ? 'no quoted line from a real page it opened' : 'no real page URL in its answer';
      this.deliver(clean, 'main', `Helper '${clean}' returned an UNSOURCED result (${why}). Do not use it as a source. Say plainly that helper ${clean} did not contribute sourced findings. Raw result: ${out.slice(0, 1200)}`);
      this.outcomes.set(clean, { ok: false, partial: false, text: out.slice(0, 1200) });
      try { if (this.onDone) this.onDone(clean, false, `unsourced result (${why})`); } catch (e) { /* ignore */ }
      return;
    }
    const urls = realUrls(out);
    const dup = urls.find((url) => this.acceptedUrls.has(url) && this.acceptedUrls.get(url) !== clean);
    if (dup) {
      this.deliver(clean, 'main', `Helper '${clean}' returned a DUPLICATE link already used by helper ${this.acceptedUrls.get(dup)}: ${dup} . Do not use it twice. Say plainly that helper ${clean} did not add a new source.`);
      this.outcomes.set(clean, { ok: false, partial: false, text: out.slice(0, 1200) });
      try { if (this.onDone) this.onDone(clean, false, `duplicate link: ${dup}`); } catch (e) { /* ignore */ }
      return;
    }
    this.acceptedUrls.set(urls[0], clean);
    const label = attempts > 1 ? `Helper '${clean}' finished after a retry with a different query` : `Helper '${clean}' finished`;
    this.deliver(clean, 'main', `${label}: ${out.slice(0, 3000)}`);
    this.outcomes.set(clean, { ok: true, partial: false, text: out.slice(0, 3000) });
    if (this.log) { try { this.log(`HELPER ${clean} DONE: ${out.slice(0, 500).replace(/\n/g, ' | ')}`); } catch (e) { /* ignore */ } }
    try { if (this.onDone) this.onDone(clean, true, oneLine(out, 400)); } catch (e) { /* ignore */ }
  }

  fail(name, reason) {
    const full = oneLine(reason, 400);
    this.outcomes.set(name, { ok: false, partial: false, text: `failed: ${full}` });
    this.deliver(name, 'main', `Helper '${name}' failed: ${full}. Carry on without it: retry once with a smaller one-page brief, or continue with the other helpers and say what was missing.`);
    if (this.log) { try { this.log(`HELPER ${name} FAILED: ${full}`); } catch (e) { /* ignore */ } }
    try { if (this.onDone) this.onDone(name, false, `failed: ${full}`); } catch (e) { /* ignore */ }
  }

  async send(from, to, text) {
    const target = String(to || '').trim().toLowerCase();
    const clean = String(text || '').trim();
    if (!clean) return 'Error: send_message needs text.';
    const known = Array.from(this.inboxes.keys());
    if (target !== 'main' && !known.includes(target)) return `Error: no agent named '${to}'. Agents: ${known.join(', ')}.`;
    if (target === from) return 'Error: you cannot send a message to yourself.';
    this.deliver(from, target, clean);
    return `Message sent to ${target}.`;
  }

  async readInbox(agent, waitMs = 0) {
    if (!this.inboxes.has(agent)) return `Error: no inbox for ${agent}.`;
    const drain = () => {
      const box = this.inboxes.get(agent);
      const out = box.slice();
      box.length = 0;
      return out;
    };
    let msgs = drain();
    const capped = Math.max(0, Math.min(15000, Number(waitMs) || 0));
    const holdMs = agent === 'main' ? Math.max(this.timeCapMs + 2000, capped) : capped;
    const deadline = Date.now() + holdMs;
    if (capped > 0 || (agent === 'main' && this.jobs.size > 0)) {
      if (msgs.length === 0) {
        const left = deadline - Date.now();
        if (left > 0) await this.waitForMessage(left);
        msgs = msgs.concat(drain());
      }
      if (agent === 'main') {
        while (this.jobs.size > 0) {
          msgs = msgs.concat(drain());
          const left = deadline - Date.now();
          if (left <= 0) break;
          await this.waitForMessage(Math.min(left, 250));
        }
        msgs = msgs.concat(drain());
      } else if (msgs.length > 0) {
        await this.waitForMessage(300);
        msgs = msgs.concat(drain());
      }
    }
    const runningNow = agent === 'main' ? Array.from(this.jobs.keys()) : [];
    const tail = runningNow.length
      ? `\nHelpers still running: ${runningNow.join(', ')}. Call read_inbox again before writing the final answer.`
      : (agent === 'main' ? '\nAll helpers finished. Name every helper in the final answer: use every sourced finding, and say one plain line for each failed or unsourced helper. Use only real page URLs in Sources, never a Google search URL.' : '');
    if (msgs.length === 0) return tail.trim() || 'Inbox is empty.';
    return msgs.map((m) => `From ${m.from}: ${m.text}`).join('\n') + tail;
  }

  sourcedCount() {
    let n = 0;
    for (const o of this.outcomes.values()) if (o.ok) n++;
    return n;
  }

  helperCount() { return this.briefs.size; }

  reportBlock() {
    const total = this.helperCount();
    if (!total) return '';
    const lines = ['Team findings'];
    let n = 0;
    for (const name of this.briefs.keys()) {
      const outcome = this.outcomes.get(name);
      n++;
      if (outcome && outcome.ok) {
        const out = outcome.text || '';
        const urls = realUrls(out);
        if (outcome.partial) {
          lines.push(`${n}. ${name}: partial result — ${findingLine(out)}`);
        } else {
          lines.push(`${n}. ${name}: ${findingLine(out)}`);
        }
        if (urls.length) lines.push(`   Link: ${urls[0]}`);
        if (urls.length > 1) lines.push(`   Also read: ${urls.slice(1, 3).join(' ')}`);
      } else {
        const why = oneLine((outcome && outcome.text) || 'no usable answer', 120);
        lines.push(`${n}. ${name}: no real source. ${why}`);
      }
    }
    lines.push(`${this.sourcedCount()} of ${total} helper${total === 1 ? '' : 's'} came back with a real source.`);
    return lines.join('\n');
  }
}

module.exports = { AgentTeam, isSearchUrl, realUrls, hasRealSource, findingLine, shouldRetry, smallerBrief, oneLine };
