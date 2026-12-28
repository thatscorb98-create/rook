'use strict';
// Piece 65: local PDF helpers. Per-page text from pdf-parse and embedded page
// images for scanned PDFs. No canvas and no new dependency.

const zlib = require('node:zlib');

function cleanError(e) {
  const msg = e && e.message ? String(e.message) : 'unknown error';
  return msg.replace(/^Error:\s*/i, '').slice(0, 200);
}

function unescapePdfString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') { out += ch; continue; }
    const n = raw[++i];
    if (n == null) break;
    if (n === 'n') out += '\n';
    else if (n === 'r') out += '\r';
    else if (n === 't') out += '\t';
    else if (n === 'b') out += '\b';
    else if (n === 'f') out += '\f';
    else if (n === '(' || n === ')' || n === '\\') out += n;
    else if (n === '\n') { /* line continuation */ }
    else if (n === '\r') { if (raw[i + 1] === '\n') i++; }
    else if (/[0-7]/.test(n)) {
      let oct = n;
      while (oct.length < 3 && /[0-7]/.test(raw[i + 1] || '')) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else out += n;
  }
  return out;
}

function decodeHexString(raw) {
  const clean = raw.replace(/[^0-9a-fA-F]/g, '');
  let out = '';
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const code = parseInt(clean.slice(i, i + 2), 16);
    if (code >= 32) out += String.fromCharCode(code);
  }
  return out;
}

function textFromContentStream(content) {
  const out = [];
  let lastWasText = false;
  const re = /\[(?:[^\]\\]|\\.)*\]\s*TJ|\((?:[^()\\]|\\.|\((?:[^()\\]|\\.)*\))*\)\s*Tj|<([0-9a-fA-F\s]+)>\s*Tj|(T\*|Td|TD|ET)/g;
  let m;
  while ((m = re.exec(content))) {
    const tok = m[0];
    if (tok === 'T*' || tok === 'Td' || tok === 'TD' || tok === 'ET') {
      if (out.length && lastWasText) { out.push('\n'); lastWasText = false; }
      continue;
    }
    if (tok.endsWith('TJ')) {
      const inner = tok.slice(1, tok.lastIndexOf(']'));
      const pieceRe = /\((?:[^()\\]|\\.|\((?:[^()\\]|\\.)*\))*\)|<[0-9a-fA-F\s]+>|-?\d+(?:\.\d+)?/g;
      let pm;
      let piece = '';
      while ((pm = pieceRe.exec(inner))) {
        const p = pm[0];
        if (p.startsWith('(')) piece += unescapePdfString(p.slice(1, -1));
        else if (p.startsWith('<')) piece += decodeHexString(p.slice(1, -1));
        else if (PmNumberGap(p)) piece += ' ';
      }
      if (piece) { out.push(piece); lastWasText = true; }
      continue;
    }
    if (tok.endsWith('Tj')) {
      const str = tok.startsWith('<') ? decodeHexString(tok.slice(1, tok.lastIndexOf('>'))) : unescapePdfString(tok.slice(1, tok.lastIndexOf(')')));
      if (str) { out.push(str); lastWasText = true; }
    }
  }
  return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
}

function PmNumberGap(p) {
  return Number(p) < -180;
}

function inflateStream(dict, data) {
  if (/\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(dict) || /\/Filter\s*\[\s*\/FlateDecode\b/.test(dict)) {
    let raw = data;
    for (let i = 0; i < 2; i++) {
      try {
        return zlib.inflateSync(raw);
      } catch (e) {
        try { return zlib.inflateRawSync(raw); } catch (e2) { raw = raw.subarray(1); }
      }
    }
    return null;
  }
  return data;
}

/** Returns per-page text from the PDF text layer. Pages with no text layer are empty strings. */
async function pageTexts(buf) {
  if (!buf || !buf.length) return { pages: 0, texts: [] };
  const latin = buf.toString('latin1');
  let pages = (latin.match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
  const countMatch = /\/Type\s*\/Pages[\s\S]{0,4000}?\/Count\s+(\d+)/.exec(latin);
  if (countMatch) pages = Math.max(pages, Number(countMatch[1]) || 0);
  const streamTexts = [];
  const re = /<<([\s\S]{0,4000}?)>>\s*stream\r?\n/g;
  let m;
  while ((m = re.exec(latin))) {
    const dict = m[1];
    const start = re.lastIndex;
    if (/\/Subtype\s*\/Image\b/.test(dict)) {
      const end = streamLength(latin, dict, start, new Map());
      if (end < 0) break;
      re.lastIndex = Math.max(end, start);
      continue;
    }
    let end = start;
    const lm = /\/Length\s+(\d+)(?!\d)/.exec(dict);
    if (lm) {
      const candidate = start + Number(lm[1]);
      if (candidate <= latin.length && /^\s*endstream/.test(latin.slice(candidate, candidate + 20))) end = candidate;
      else { const e = latin.indexOf('endstream', start); if (e < 0) break; end = e; }
    } else {
      const e = latin.indexOf('endstream', start);
      if (e < 0) break;
      end = e;
    }
    while (end > start && (latin[end - 1] === '\n' || latin[end - 1] === '\r')) end--;
    re.lastIndex = Math.max(end, start);
    const data = buf.subarray(start, end);
    const decoded = inflateStream(dict, data);
    if (!decoded || !decoded.length) continue;
    const text = textFromContentStream(decoded.toString('latin1'));
    if (text || /\b(Tj|TJ)\b/.test(decoded.toString('latin1'))) streamTexts.push(text);
  }
  if (!pages) pages = streamTexts.length;
  const texts = new Array(pages).fill('');
  if (streamTexts.length === pages) {
    for (let i = 0; i < pages; i++) texts[i] = streamTexts[i] || '';
  } else if (streamTexts.length > 0) {
    // Multiple content streams can serve one page. Put the first page of text on page 1 and the rest on the last page.
    texts[0] = streamTexts[0] || '';
    if (pages > 1) {
      const rest = streamTexts.slice(1).filter(Boolean).join('\n').trim();
      texts[pages - 1] = rest;
    }
  }
  return { pages, texts };
}

function isScannedPdf(pages, texts) {
  const list = Array.isArray(texts) ? texts : [];
  return Number(pages) > 0 && list.length > 0 && list.every((t) => !String(t || '').trim());
}

function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
}
const CRC = crcTable();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, pixels, channels) {
  const stride = width * channels;
  if (!pixels || pixels.length < stride * height) return null;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 1 ? 0 : 2;
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function dictNum(dict, name) {
  const m = new RegExp('/' + name + '\\s+(\\d+)(?!\\d)').exec(dict);
  return m ? Number(m[1]) : 0;
}

function streamLength(latin, dict, start, objById) {
  const direct = /\/Length\s+(\d+)(?!\d)/.exec(dict);
  if (direct) {
    const end = start + Number(direct[1]);
    if (end <= latin.length && /^\s*endstream/.test(latin.slice(end, end + 20))) return end;
  }
  const ref = /\/Length\s+(\d+)\s+0\s+R/.exec(dict);
  if (ref) {
    const obj = objById.get(Number(ref[1]));
    if (obj) {
      const lm = /\/Length\s+(\d+)(?!\d)/.exec(obj);
      if (lm) {
        const end = start + Number(lm[1]);
        if (end <= latin.length && /^\s*endstream/.test(latin.slice(end, end + 20))) return end;
      }
    }
  }
  const e = latin.indexOf('endstream', start);
  if (e < 0) return -1;
  let end = e;
  while (end > start && (latin[end - 1] === '\n' || latin[end - 1] === '\r')) end--;
  return end;
}

/** Extracts embedded page pictures (JPEG or Flate RGB/Gray) for scanned PDFs. */
function extractImages(buf, maxPages = 3) {
  const out = [];
  if (!buf || !buf.length) return out;
  const latin = buf.toString('latin1');
  const objById = new Map();
  const objRe = /(\d+)\s+\d+\s+obj\b/g;
  let om;
  while ((om = objRe.exec(latin))) {
    const head = latin.slice(om.index, om.index + 1200);
    objById.set(Number(om[1]), head);
  }
  const re = /<<([\s\S]{0,4000}?)>>\s*stream\r?\n/g;
  let m;
  while ((m = re.exec(latin)) && out.length < maxPages) {
    const dict = m[1];
    const start = re.lastIndex;
    const end = streamLength(latin, dict, start, objById);
    if (end < 0) break;
    re.lastIndex = Math.max(end, start);
    if (!/\/Subtype\s*\/Image\b/.test(dict)) continue;
    if (/\/ImageMask\s+true\b/.test(dict)) continue;
    const data = buf.subarray(start, end);
    if (!data.length) continue;
    const filterDct = /\/Filter\s*(?:\[\s*)?\/DCTDecode\b/.test(dict);
    const filterFlate = /\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(dict);
    if (filterDct) {
      if (data.length >= 2 && data[0] === 0xff && data[1] === 0xd8) {
        out.push({
          mime: 'image/jpeg',
          base64: data.toString('base64'),
          bytes: data.length,
          width: dictNum(dict, 'Width'),
          height: dictNum(dict, 'Height'),
        });
      }
      continue;
    }
    if (filterFlate) {
      if (/\/DecodeParms/.test(dict) && /\/Predictor\s+(\d+)/.test(dict)) {
        const pred = Number(/\/Predictor\s+(\d+)/.exec(dict)[1]);
        if (pred > 1) continue;
      }
      const width = dictNum(dict, 'Width');
      const height = dictNum(dict, 'Height');
      const bits = dictNum(dict, 'BitsPerComponent') || 8;
      if (!width || !height || bits !== 8) continue;
      let channels = 0;
      if (/\/DeviceGray\b/.test(dict)) channels = 1;
      else if (/\/DeviceRGB\b/.test(dict) || /\/ICCBased\b/.test(dict)) channels = 3;
      if (!channels) continue;
      let raw;
      try {
        raw = zlib.inflateSync(data);
      } catch (e) {
        continue;
      }
      if (raw.length < width * height * channels) continue;
      const png = encodePng(width, height, raw, channels);
      if (png) {
        out.push({ mime: 'image/png', base64: png.toString('base64'), bytes: png.length, width, height });
      }
    }
  }
  return out;
}

module.exports = { pageTexts, isScannedPdf, extractImages, encodePng };
