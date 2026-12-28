'use strict';
// Local file reading for desktop: text, md, csv, html, xlsx, pdf, docx, images, audio and video cards.
// Same caps and plain media lines as the phone.

const fs = require('node:fs');
const path = require('node:path');
const { mimeFor } = require('./files');
const Media = require('./media');
const PdfMedia = require('./pdfmedia');

const MAX_TEXT_BYTES = 60_000;
const MAX_TEXT_CHARS = Media.MAX_TEXT_CHARS;
const MAX_IMAGE_BYTES = Media.LIMITS.image;
const MAX_DOC_BYTES = Media.LIMITS.doc;
const MAX_OTHER_BYTES = Media.LIMITS.other;

function imageSize(buf) {
  try {
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), type: 'PNG' };
    }
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5), type: 'JPEG' };
        }
        i += 2 + len;
      }
      return { width: 0, height: 0, type: 'JPEG' };
    }
    if (buf.length >= 30 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
      return { width: 0, height: 0, type: 'WebP' };
    }
    if (buf.length >= 10 && buf.slice(0, 3).toString('ascii') === 'GIF') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), type: 'GIF' };
    }
  } catch (e) {
    // ignore
  }
  return null;
}

function stripHtml(raw) {
  return String(raw || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
}

async function readXlsx(buf, name) {
  const XLSX = require('xlsx');
  const wb = XLSX.read(buf, { type: 'buffer' });
  const parts = [];
  for (const sheetName of wb.SheetNames.slice(0, 5)) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false, defval: '' });
    const shown = rows.slice(0, 60).map((r) => (Array.isArray(r) ? r : [r]).map((c) => String(c == null ? '' : c).replace(/\|/g, '/').replace(/\s+/g, ' ').trim()));
    const cols = Math.min(30, Math.max(1, ...shown.map((r) => r.length)));
    const md = shown.map((r) => '| ' + Array.from({ length: cols }, (_, i) => r[i] || '').join(' | ') + ' |');
    if (md.length > 1) md.splice(1, 0, '| ' + Array.from({ length: cols }, () => '---').join(' | ') + ' |');
    parts.push(`Sheet: ${sheetName} (${rows.length} rows)\n${md.join('\n')}`);
  }
  return parts.join('\n\n').slice(0, MAX_TEXT_CHARS) || 'That spreadsheet has no readable cells.';
}

async function readPdf(buf) {
  const pdfParse = require('pdf-parse');
  const data = await pdfParse(buf);
  const text = String((data && data.text) || '').trim();
  return text ? text.slice(0, MAX_TEXT_CHARS) : 'That PDF has no readable text.';
}

async function readDocx(buf) {
  const mammoth = require('mammoth');
  const res = await mammoth.extractRawText({ buffer: buf });
  const text = String((res && res.value) || '').trim();
  return text ? text.slice(0, MAX_TEXT_CHARS) : 'That Word file has no readable text.';
}

function docInfoFromPages(pages, texts, pageImages) {
  const list = Array.isArray(texts) ? texts : [];
  const readPages = [];
  const unreadablePages = [];
  let read = 0;
  for (let i = 0; i < pages; i++) {
    if (String(list[i] || '').trim()) { readPages.push(i + 1); read++; }
    else unreadablePages.push(i + 1);
  }
  const scanned = PdfMedia.isScannedPdf(pages, list);
  const joined = readPages.map((n) => `Page ${n}:\n${String(list[n - 1] || '').trim()}`).join('\n\n').slice(0, MAX_TEXT_CHARS);
  return {
    pages,
    readPages,
    readCount: read,
    unreadablePages,
    scanned,
    pageImages: Array.isArray(pageImages) ? pageImages : [],
    text: joined,
  };
}

/**
 * Reads a PDF locally. Text comes from the real text layer. When pages have no text layer,
 * embedded page images are offered separately for vision models; nothing is invented.
 */
async function readPdfDocument(buf) {
  const info = await PdfMedia.pageTexts(buf);
  let pages = Number(info && info.pages) || 0;
  let texts = Array.isArray(info && info.texts) ? info.texts.slice() : [];
  if (pages <= 0) {
    const fallback = await readPdf(buf);
    if (fallback && fallback !== 'That PDF has no readable text.') {
      return docInfoFromPages(1, [fallback], []);
    }
    return docInfoFromPages(0, [], []);
  }
  // Fill missing page slots so page count and read count stay honest.
  while (texts.length < pages) texts.push('');
  const unreadable = [];
  for (let i = 0; i < pages; i++) if (!String(texts[i] || '').trim()) unreadable.push(i + 1);
  let pageImages = [];
  if (unreadable.length) {
    try { pageImages = PdfMedia.extractImages(buf, Math.min(3, unreadable.length)); } catch (e) { pageImages = []; }
  }
  return docInfoFromPages(pages, texts, pageImages);
}

/** Reads a local file into plain text for the model. Plain errors, never throws on bad files. */
async function readFile(filePath) {
  let buf;
  try {
    buf = fs.readFileSync(filePath);
  } catch (e) {
    return { ok: false, text: `Error: could not open ${path.basename(filePath)}: ${e.message}` };
  }
  const name = path.basename(filePath);
  const ext = name.split('.').pop().toLowerCase();
  try {
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
      const size = imageSize(buf);
      const dims = size && size.width ? `${size.width} x ${size.height}` : 'size unknown';
      return { ok: true, text: `Image ${name} (${size ? size.type : 'image'}, ${dims}, ${buf.length} bytes). Ask Corbin to attach it in the chat if you need to see what is in it.` };
    }
    if (ext === 'xlsx') {
      if (buf.length > MAX_DOC_BYTES) return { ok: false, text: `Error: ${name} is too large to read (over 12 MB).` };
      return { ok: true, text: await readXlsx(buf, name) };
    }
    if (ext === 'pdf') {
      if (buf.length > MAX_DOC_BYTES) return { ok: false, text: `Error: ${name} is too large to read (over 12 MB).` };
      const info = await readPdfDocument(buf);
      if (info.text) return { ok: true, text: `PDF: ${name}\n${info.text}` };
      return { ok: false, text: `Error: ${name} has no readable text layer.` };
    }
    if (ext === 'docx') {
      if (buf.length > MAX_DOC_BYTES) return { ok: false, text: `Error: ${name} is too large to read (over 12 MB).` };
      return { ok: true, text: await readDocx(buf) };
    }
    if (ext === 'html' || ext === 'htm') {
      const text = stripHtml(buf.toString('utf8'));
      if (!text) return { ok: false, text: `Error: ${name} is empty.` };
      return { ok: true, text: `File: ${name}\n${text.slice(0, MAX_TEXT_CHARS)}` };
    }
    const text = buf.subarray(0, MAX_TEXT_BYTES).toString('utf8');
    if (!text.trim()) return { ok: false, text: `Error: ${name} is empty.` };
    return { ok: true, text: `File: ${name}\n${text.slice(0, MAX_TEXT_CHARS)}` };
  } catch (e) {
    return { ok: false, text: `Error: could not read ${name}: ${e && e.message ? e.message : 'unknown error'}` };
  }
}

function mimeForName(name) {
  const base = mimeFor(name);
  if (base !== 'application/octet-stream') return base;
  const ext = String(name || '').split('.').pop().toLowerCase();
  const map = {
    html: 'text/html', htm: 'text/html', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
    aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/opus', flac: 'audio/flac', amr: 'audio/amr',
    mp4: 'video/mp4', mkv: 'video/x-matroska', mov: 'video/quicktime', avi: 'video/x-msvideo',
    webm: 'video/webm', m4v: 'video/mp4', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif',
    rtf: 'application/rtf', doc: 'application/msword',
  };
  return map[ext] || base;
}

function cardThumb(buf, mime) {
  if (!buf || !buf.length) return '';
  const mm = String(mime || '').toLowerCase();
  if (!mm.startsWith('image/')) return '';
  return `data:${mm};base64,${buf.toString('base64')}`;
}

/**
 * Prepares one picked or dropped file for chat. Returns either
 * { ok:true, name, bytes, mime, kind, card, attachment, docInfo?, directLine? } or { error }.
 * Nothing is sent to a model here.
 */
async function prepareFile(filePath) {
  let stat;
  try { stat = fs.statSync(filePath); } catch (e) { return { error: 'I could not open that file.' }; }
  if (!stat.isFile()) return { error: 'I could not open that file.' };
  const name = path.basename(filePath);
  const bytes = stat.size;
  const mime = mimeForName(name);
  const kind = Media.kindOf(name, mime);
  const tooBig = Media.checkSize(name, kind, bytes);
  if (tooBig) return { error: tooBig };
  try {
    if (kind === 'image') {
      const buf = fs.readFileSync(filePath);
      const thumb = cardThumb(buf, mime.startsWith('image/') ? mime : 'image/jpeg');
      const card = Media.cardFor({ name, bytes, kind, thumb });
      return {
        ok: true, name, bytes, mime: mime.startsWith('image/') ? mime : 'image/jpeg', kind, card,
        attachment: { name, mime: mime.startsWith('image/') ? mime : 'image/jpeg', base64: buf.toString('base64'), kind: 'image', bytes },
      };
    }
    if (kind === 'audio' || kind === 'video') {
      return {
        ok: true, name, bytes, mime, kind, card: Media.cardFor({ name, bytes, kind }),
        attachment: { name, mime, kind, bytes, noModel: true },
        directLine: kind === 'audio' ? Media.audioLine() : Media.videoLine(),
      };
    }
    if (kind === 'pdf') {
      const buf = fs.readFileSync(filePath);
      if (buf.length > MAX_DOC_BYTES) return { error: Media.checkSize(name, kind, buf.length) };
      const docInfo = await readPdfDocument(buf);
      const card = Media.cardFor({ name, bytes: buf.length, kind: 'pdf' });
      const base = {
        ok: true, name, bytes: buf.length, mime: 'application/pdf', kind: 'pdf', card, docInfo,
        attachment: { name, mime: 'text/plain', text: docInfo.text ? `PDF: ${name}\n${docInfo.text}` : '', kind: 'pdf', bytes: buf.length },
      };
      if (docInfo.pages <= 0) {
        return { ...base, directLine: `i couldn't read that pdf. it may be damaged or password protected. i saved it in this bot's Library so you can open it later.` };
      }
      if (docInfo.scanned && docInfo.pageImages.length === 0) {
        return { ...base, directLine: `that pdf is ${docInfo.pages} ${docInfo.pages === 1 ? 'page' : 'pages'}, but the pages have no text layer so i could not read them. i saved it in this bot's Library so you can open it later.` };
      }
      return base;
    }
    if (kind === 'text' || kind === 'doc') {
      const read = await readFile(filePath);
      if (!read.ok) {
        return {
          ok: true, name, bytes, mime, kind, card: Media.cardFor({ name, bytes, kind }),
          attachment: { name, mime: 'text/plain', text: '', kind, bytes, noModel: true },
          directLine: read.text.replace(/^Error:\s*/, 'i could not read that file: ') + ' i saved it in this bot\'s Library so you can open it later.',
        };
      }
      return {
        ok: true, name, bytes, mime, kind, card: Media.cardFor({ name, bytes, kind }),
        attachment: { name, mime: 'text/plain', text: read.text.slice(0, MAX_TEXT_CHARS), kind, bytes },
      };
    }
    return {
      ok: true, name, bytes, mime, kind, card: Media.cardFor({ name, bytes, kind }),
      attachment: { name, mime, kind, bytes, noModel: true },
      directLine: "i can't read that file type yet. i saved it in this bot's Library so you can open it later.",
    };
  } catch (e) {
    return { error: Media.checkSize(name, kind, bytes) || `I could not read ${name}: ${e && e.message ? e.message : 'unknown error'}` };
  }
}

/** Backwards-compatible helper: returns a model attachment or a plain error. */
async function attachmentForChat(filePath) {
  const r = await prepareFile(filePath);
  if (r.error) return { error: r.error };
  if (!r.attachment) return { error: 'I could not read that file.' };
  return { attachment: r.attachment, kind: r.kind || 'TEXT' };
}

module.exports = {
  readFile, attachmentForChat, prepareFile, readXlsx, readPdf, readPdfDocument, readDocx,
  imageSize, docInfoFromPages, stripHtml, mimeForName, MAX_TEXT_CHARS,
};
