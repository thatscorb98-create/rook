'use strict';
// Piece 61: strip cookie / consent overlays before page text is extracted, and
// recognise a page that is still only a consent wall. Shared by tools.stripHtml,
// open_url and the tests against real rendered HTML snapshots.

const CONSENT_MARK = /(cookie[-_ ]?(banner|consent|notice|settings|law|popup|modal|window|message|bar|manager)|consent[-_ ]?(banner|wall|modal|popup|dialog|manager|overlay|blackbar|notice|container|content|track)|cookieconsent|cookie-consent|onetrust|qc-cmp|truste|didomi|sp_message|osano-cm|usercentrics|borlabs|klaro|iubenda|cc-window|cc-banner|cc-modal|cmp-container|cmpbox|cmp-wrapper|gdpr|privacy-(banner|consent|popup|notice|modal|overlay)|sp-consent|axeptio|quantcast)/i;

const BUTTON_LABEL = /(accept|allow all|reject all|decline|close|cookie|consent|privacy|manage preferences|got it|i agree|ok)/i;

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function attrsOf(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = re.exec(tag)) !== null) attrs[m[1].toLowerCase()] = m[2] != null ? m[2] : (m[3] != null ? m[3] : (m[4] || ''));
  return attrs;
}

function tagTokens(html) {
  const tokens = [];
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9:-]*)(?:\s[^<>]*?)?\/?>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = m[0];
    if (raw.startsWith('<!--') || raw.startsWith('<!')) continue;
    const name = String(m[1] || '').toLowerCase();
    if (!name) continue;
    const closing = /^<\//.test(raw);
    const selfClose = /\/>$/.test(raw) || VOID_TAGS.has(name);
    tokens.push({ start: m.index, end: m.index + raw.length, name, closing, selfClose, raw, attrs: closing ? {} : attrsOf(raw) });
  }
  return tokens;
}

function isConsentElement(tok) {
  if (tok.closing) return false;
  const a = tok.attrs || {};
  const blob = [a.id, a.class, a['aria-label'], a.title, a.role, a.src, a['data-testid'], a.name].filter(Boolean).join(' ');
  if (CONSENT_MARK.test(blob)) return true;
  if (tok.name === 'iframe') {
    const src = String(a.src || '') + ' ' + String(a.title || '') + ' ' + String(a.id || '') + ' ' + String(a.class || '') + ' ' + String(a['aria-label'] || '');
    if (!src.trim() || CONSENT_MARK.test(src) || /(consent|cookie|gdpr|cmp|onetrust|trustarc|quantcast|cookiebot|didomi|osano|usercentrics|iubenda)/i.test(src)) return true;
    return true; // iframe body never contributes page text
  }
  if ((tok.name === 'button' || tok.name === 'a' || tok.name === 'input') && a['aria-label'] && BUTTON_LABEL.test(a['aria-label'])) {
    // Only buttons that look like consent controls, not normal page buttons.
    if (/(accept|allow|reject|decline|close|cookie|consent|privacy|manage|got it|i agree|^ok$)/i.test(a['aria-label'])) return true;
  }
  return false;
}

function removeMarked(html) {
  const tokens = tagTokens(html);
  const ranges = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!isConsentElement(t)) continue;
    if (t.selfClose) {
      ranges.push([t.start, t.end]);
      continue;
    }
    let depth = 1;
    let j = i + 1;
    for (; j < tokens.length; j++) {
      const u = tokens[j];
      if (u.name !== t.name) continue;
      if (u.closing) {
        depth--;
        if (depth === 0) break;
      } else if (!u.selfClose) {
        depth++;
      }
    }
    if (j < tokens.length) {
      ranges.push([t.start, tokens[j].end]);
      i = j;
    } else {
      ranges.push([t.start, t.end]);
    }
  }
  if (!ranges.length) return html;
  ranges.sort((a, b) => a[0] - b[0]);
  let out = '';
  let at = 0;
  for (const [s, e] of ranges) {
    if (s < at) continue;
    out += html.slice(at, s);
    at = e;
  }
  out += html.slice(at);
  return out;
}

/** Remove scripts/styles/comments and common consent overlays, iframes and consent buttons. */
function cleanHtml(html) {
  let s = String(html == null ? '' : html);
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  // Two passes catch overlays nested inside wrappers marked as consent containers.
  s = removeMarked(s);
  s = removeMarked(s);
  return s;
}

const CONSENT_TEXT = /(we value your privacy|we use cookies|uses cookies|use of cookies|accept all( cookies)?|reject all|accept cookies|allow all cookies|cookie settings|cookie preferences|manage consent|manage preferences|privacy preferences|privacy settings|do not sell or share my personal information|do not process my personal information|by continuing to browse|by clicking (accept|agree|ok)|i agree|consent to (our|the) use)/i;

const NOTICE_LINE = /^(we value your privacy|we use cookies|this site uses cookies|cookie policy|privacy policy|cookie settings|manage consent|manage preferences|accept all|reject all|by continuing to browse|by clicking)/i;

/** Drop leftover lines that are only a cookie notice, never a page's real content. */
function cleanText(raw) {
  return String(raw == null ? '' : raw)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => {
      if (!line) return false;
      if (line.length > 420) return false;
      if (CONSENT_TEXT.test(line)) {
        // A real paragraph could mention cookies or privacy but goes on for many sentences.
        const sentences = line.split(/[.!?]\s+/).filter((x) => x.trim().length > 2);
        return sentences.length >= 3;
      }
      return true;
    })
    .join('\n');
}

/** True when the extracted text is only (or mostly) a consent wall. */
function looksLikeConsentWall(text) {
  const t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!t) return false;
  if (!CONSENT_TEXT.test(t)) return false;
  const words = t.toLowerCase()
    .replace(CONSENT_TEXT, ' ')
    .replace(/\b(accept|reject|allow|decline|manage|settings|preferences|save|close|ok|cookies?|consent|privacy|policy|agree|partners?|personal|information|data|optional|necessary|website|site|use|uses|using|experience|browse|browsing|continue|clicking|more|learn|here)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (words.length < 130) return true;
  // Wall prompts at the very top of an otherwise tiny page.
  return t.length < 700 && /^(we value your privacy|we use cookies|this site uses cookies|do not (sell|process)|before you continue|privacy|cookie)/i.test(t);
}

function withPrintParam(url) {
  try {
    const u = new URL(url);
    u.searchParams.set('print', '1');
    return u.toString();
  } catch (e) {
    return url + (url.includes('?') ? '&' : '?') + 'print=1';
  }
}

function withReaderParam(url) {
  try {
    const u = new URL(url);
    u.searchParams.set('reader', '1');
    return u.toString();
  } catch (e) {
    return url + (url.includes('?') ? '&' : '?') + 'reader=1';
  }
}

function consentWallNote(url) {
  return `Error: could not read ${url}, consent wall. I skipped it and did not use it as a source. Try another search result.`;
}

module.exports = {
  CONSENT_MARK, CONSENT_TEXT, cleanHtml, cleanText, looksLikeConsentWall,
  withPrintParam, withReaderParam, consentWallNote, attrsOf, isConsentElement, tagTokens,
};
