'use strict';
// Piece 69c: one parse-layer cleaner for raw model control text.
// Removes OFFER_SKILL markers, other ALL_CAPS boolean control markers, raw function calls
// like make_image({...}) / run_command(...), function tags and JSON arguments from visible text.
// Desktop/phone have the same rules; never show these in a reply or a step note.

const BotPermissions = require('./bot-permissions');

const EXTRA_TOOL_NAMES = ['run_command', 'run_shell', 'shell', 'terminal', 'command', 'list_folder'];
const KNOWN_TOOLS = new Set([...BotPermissions.TOOL_NAMES, ...EXTRA_TOOL_NAMES].map((n) => String(n).toLowerCase()));

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

const TOOL_ALT = Array.from(KNOWN_TOOLS).sort((a, b) => b.length - a.length).map(escapeRe).join('|');
const TOOL_CALL_RE = new RegExp(`\\b(${TOOL_ALT})\\b`, 'gi');

function matchingPair(text, start, open, close) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function tryJsonObject(text) {
  try {
    if (text.startsWith('{') && text.endsWith('}')) {
      const o = JSON.parse(text);
      return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
    }
  } catch (e) { /* not JSON */ }
  return null;
}

function defaultArgs(name, value) {
  if (name === 'make_image') return { prompt: value };
  if (['run_command', 'run_shell', 'shell', 'terminal', 'command'].includes(name)) return { command: value };
  if (name === 'open_url') return { url: value };
  if (name === 'remember') return { text: value };
  if (name === 'web_search') return { query: value };
  return null;
}

function parseArgs(raw, name) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return {};
  const obj = tryJsonObject(s);
  if (obj) return obj;
  try {
    const str = JSON.parse(s);
    if (typeof str === 'string') return defaultArgs(name, str);
  } catch (e) { /* not JSON */ }
  return null;
}

function removeSpans(text, spans) {
  if (!spans.length) return text;
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let out = '';
  let last = 0;
  for (const sp of sorted) {
    if (sp.start < last) continue;
    out += text.slice(last, sp.start);
    last = sp.end;
  }
  out += text.slice(last);
  return out;
}

function extractTagCalls(text) {
  const spans = [];
  const calls = [];
  const re = /<function\s*=\s*([A-Za-z0-9_]+)\s*>([\s\S]*?)(?:<\/function>|$)/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const name = m[1].toLowerCase();
    const inner = m[2].trim();
    let args = inner.startsWith('{') ? tryJsonObject(inner) : null;
    if (!args && /<parameter\s*=/.test(inner)) {
      const obj = {};
      const pre = /<parameter\s*=\s*([A-Za-z0-9_]+)\s*>([\s\S]*?)<\/parameter>/gi;
      let pm;
      while ((pm = pre.exec(inner)) !== null) obj[pm[1]] = pm[2].trim();
      if (Object.keys(obj).length) args = obj;
    }
    if (KNOWN_TOOLS.has(name)) {
      if (!args) args = {};
      calls.push({ name, args });
    }
    spans.push({ start: m.index, end: m.index + m[0].length });
  }
  return { text: removeSpans(text, spans), calls };
}

function extractRawCalls(text) {
  const spans = [];
  const calls = [];
  const re = new RegExp(TOOL_CALL_RE.source, 'gi');
  let m;
  while ((m = re.exec(text)) !== null) {
    const name = m[1].toLowerCase();
    let p = m.index + m[0].length;
    while (p < text.length && /[\s]/.test(text[p])) p++;
    if (text[p] === ':') {
      p++;
      while (p < text.length && /[\s]/.test(text[p])) p++;
    }
    let end = -1;
    let raw = '';
    if (text[p] === '(') {
      const close = matchingPair(text, p, '(', ')');
      if (close < 0) continue;
      raw = text.slice(p + 1, close);
      end = close + 1;
    } else if (text[p] === '{') {
      const close = matchingPair(text, p, '{', '}');
      if (close < 0) continue;
      raw = text.slice(p, close + 1);
      end = close + 1;
    } else {
      continue;
    }
    const args = parseArgs(raw, name);
    spans.push({ start: m.index, end });
    re.lastIndex = end;
    if (args) calls.push({ name, args });
  }
  return { text: removeSpans(text, spans), calls };
}

function tidy(raw) {
  const lines = String(raw == null ? '' : raw).split(/\r?\n/).map((line) => line
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\*\*\s*\*\*/g, '').replace(/__\s*__/g, '').replace(/`\s*`/g, '')
    .trimEnd());
  const kept = [];
  for (const line of lines) {
    if (!line.trim()) { kept.push(''); continue; }
    if (/^[ \t]*(?:[-*•>]+[ \t]*)?[`*_~]+[ \t]*$/.test(line) || /^[ \t]*[-*•>]+[ \t]*$/.test(line)) continue;
    kept.push(line);
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function stripMarkers(raw) {
  let offer = false;
  let text = String(raw == null ? '' : raw);
  text = text.replace(/`?[*_~]*\bOFFER_SKILL\b[*_~]*`?\s*(?::\s*[*_~`]*\s*(yes|true|1|no|false|0)\b[*_~`]*)?/gi, (m, v) => {
    if (v && /^(yes|true|1)$/i.test(v)) offer = true;
    return ' ';
  });
  text = text.replace(/^[ \t]*[A-Z][A-Z0-9_]{2,}[ \t]*:[ \t]*(?:yes|true|1|no|false|0)[ \t]*$/gm, '');
  text = text.replace(/^[ \t]*PARTIAL:[ \t]*/gim, '');
  return { text: tidy(text), offerSkill: offer };
}

function stripLooseArgs(raw) {
  let text = String(raw == null ? '' : raw);
  const spans = [];
  let idx = text.indexOf('{');
  while (idx >= 0) {
    const end = matchingPair(text, idx, '{', '}');
    if (end > idx) {
      const obj = tryJsonObject(text.slice(idx, end + 1));
      if (obj && !Object.prototype.hasOwnProperty.call(obj, 'tool') && !Object.prototype.hasOwnProperty.call(obj, 'final')) {
        const looksLikeArgs = typeof obj.prompt === 'string' || typeof obj.command === 'string' || (obj.args && typeof obj.args === 'object');
        if (looksLikeArgs) {
          spans.push({ start: idx, end: end + 1 });
          idx = text.indexOf('{', end + 1);
          continue;
        }
      }
    }
    idx = text.indexOf('{', idx + 1);
  }
  return spans.length ? removeSpans(text, spans) : text;
}

function clean(raw) {
  let text = String(raw == null ? '' : raw);
  const calls = [];
  const tags = extractTagCalls(text);
  text = tags.text;
  calls.push(...tags.calls);
  const rawCalls = extractRawCalls(text);
  text = rawCalls.text;
  calls.push(...rawCalls.calls);
  text = stripLooseArgs(text);
  const marker = stripMarkers(text);
  text = marker.text.replace(/<\/?function[^>]*>/gi, ' ').replace(/<\/?parameter[^>]*>/gi, ' ');
  return { text: tidy(text), offerSkill: marker.offerSkill, calls };
}

module.exports = { clean, stripMarkers, tidy, KNOWN_TOOLS };
