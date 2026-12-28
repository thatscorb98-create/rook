'use strict';
// Small Markdown reader for chat replies and the in-app file viewer.
// Pure JS with no dependency. The raw source is never changed; callers keep it for Show raw.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RookMarkdown = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function clean(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  function isTableSeparator(line) {
    const t = String(line || '').trim();
    if (!t.includes('-') || !t.includes('|')) return false;
    const stripped = t.replace(/^\|/, '').replace(/\|$/, '');
    const parts = stripped.split('|').map((p) => p.trim());
    if (parts.length < 2) return false;
    return parts.every((p) => /^:?-{3,}:?$/.test(p));
  }

  function splitRow(line) {
    let t = String(line || '').trim();
    if (t.startsWith('|')) t = t.slice(1);
    if (t.endsWith('|')) t = t.slice(0, -1);
    const out = [];
    let cur = '';
    let escaped = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (escaped) { cur += ch; escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '|') { out.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  function looksLikeTableStart(lines, i) {
    if (i + 1 >= lines.length) return false;
    return lines[i].includes('|') && isTableSeparator(lines[i + 1]);
  }

  function inline(line) {
    const text = String(line == null ? '' : line);
    const out = [];
    let plain = '';
    let i = 0;
    const flush = () => { if (plain) { out.push({ text: plain }); plain = ''; } };
    while (i < text.length) {
      if (text.startsWith('**', i)) {
        const end = text.indexOf('**', i + 2);
        if (end > i + 2) {
          flush();
          out.push({ text: text.slice(i + 2, end), bold: true });
          i = end + 2;
          continue;
        }
      }
      if (text[i] === '`') {
        const end = text.indexOf('`', i + 1);
        if (end > i + 1) {
          flush();
          out.push({ text: text.slice(i + 1, end), code: true });
          i = end + 1;
          continue;
        }
      }
      if (text[i] === '[') {
        const close = text.indexOf('](', i + 1);
        if (close > i + 1) {
          const end = text.indexOf(')', close + 2);
          if (end > close + 2) {
            const label = text.slice(i + 1, close);
            const url = text.slice(close + 2, end).trim();
            if (/^https?:\/\//i.test(url)) {
              flush();
              out.push({ text: label, linkUrl: url });
              i = end + 1;
              continue;
            }
          }
        }
      }
      if (text[i] === '*' || text[i] === '_') {
        const marker = text[i];
        const end = text.indexOf(marker, i + 1);
        if (end > i + 1 && !/\s/.test(text[i + 1])) {
          flush();
          out.push({ text: text.slice(i + 1, end), italic: true });
          i = end + 1;
          continue;
        }
      }
      plain += text[i];
      i++;
    }
    flush();
    return out;
  }

  function parse(content) {
    const lines = String(content == null ? '' : content).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const out = [];
    let paragraph = '';
    let code = null;
    let i = 0;

    function flushParagraph() {
      const t = paragraph.trim();
      if (t) out.push({ type: 'paragraph', spans: inline(t) });
      paragraph = '';
    }

    while (i < lines.length) {
      const raw = lines[i];
      const trimmed = raw.trim();
      if (code != null) {
        if (trimmed.startsWith('```')) {
          out.push({ type: 'code', text: code.replace(/\n+$/, '') });
          code = null;
        } else {
          code += raw + '\n';
        }
        i++;
        continue;
      }
      if (trimmed.startsWith('```')) {
        flushParagraph();
        code = '';
        i++;
        continue;
      }
      if (!trimmed) {
        flushParagraph();
        i++;
        continue;
      }
      if (looksLikeTableStart(lines, i)) {
        flushParagraph();
        const header = splitRow(lines[i]);
        const rows = [];
        let j = i + 2;
        while (j < lines.length) {
          const rowLine = lines[j];
          if (!rowLine.trim() || !rowLine.includes('|') || isTableSeparator(rowLine)) break;
          rows.push(splitRow(rowLine));
          j++;
        }
        const width = Math.max(header.length, ...rows.map((r) => r.length));
        out.push({
          type: 'table',
          headers: header.concat(Array(Math.max(0, width - header.length)).fill('')),
          rows: rows.map((r) => r.concat(Array(Math.max(0, width - r.length)).fill(''))),
        });
        i = j;
        continue;
      }
      const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        flushParagraph();
        const level = Math.min(3, heading[1].length);
        out.push({ type: 'heading', level, spans: inline(heading[2].trim()) });
        i++;
        continue;
      }
      const bullet = trimmed.match(/^[-*+]\s+(.*)$/);
      const numbered = trimmed.match(/^(\d+)[.)]\s+(.*)$/);
      if (bullet || numbered) {
        flushParagraph();
        const ordered = !!numbered;
        const items = [];
        while (i < lines.length) {
          const t = lines[i].trim();
          const b = t.match(/^[-*+]\s+(.*)$/);
          const n = t.match(/^(\d+)[.)]\s+(.*)$/);
          if (ordered && n) {
            items.push({ ordinal: Number(n[1]) || 1, spans: inline(n[2].trim()) });
          } else if (!ordered && b) {
            items.push({ ordinal: 0, spans: inline(b[1].trim()) });
          } else {
            break;
          }
          i++;
        }
        out.push({ type: 'list', ordered, items });
        continue;
      }
      if (trimmed.startsWith('> ')) {
        flushParagraph();
        out.push({ type: 'quote', spans: inline(trimmed.slice(2).trim()) });
        i++;
        continue;
      }
      if (paragraph) paragraph += ' ';
      paragraph += trimmed;
      i++;
    }
    if (code != null) out.push({ type: 'code', text: code.replace(/\n+$/, '') });
    flushParagraph();
    return out;
  }

  function hasTable(content) {
    return parse(content).some((b) => b.type === 'table');
  }

  function hasMarkdown(content) {
    return parse(content).some((b) => b.type !== 'paragraph');
  }

  return { parse, inline, hasMarkdown, hasTable, splitRow, isTableSeparator, clean };
});
