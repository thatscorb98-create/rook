'use strict';
// Piece 65: desktop media limits, attachment cards, plain media lines and the
// permission gate for attachments. Same words and rules on the phone.

const Permissions = require('./bot-permissions');

const LIMITS = {
  image: 10 * 1024 * 1024,
  doc: 12 * 1024 * 1024,
  other: 25 * 1024 * 1024,
};
const MAX_TEXT_CHARS = 8000;

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'heic', 'heif']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'amr', '3gp']);
const VIDEO_EXT = new Set(['mp4', 'mkv', 'mov', 'avi', 'webm', '3g2', 'm4v']);
const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'html', 'htm', 'log', 'yaml', 'yml']);
const DOC_EXT = new Set(['pdf', 'docx', 'doc', 'xlsx', 'pptx', 'rtf']);

function extOf(name) {
  const s = String(name || '');
  const i = s.lastIndexOf('.');
  return i > 0 ? s.slice(i + 1).toLowerCase() : '';
}

function kindOf(name, mime = '') {
  const m = String(mime || '').toLowerCase().split(';')[0].trim();
  const ext = extOf(name);
  if (m.startsWith('image/') || IMAGE_EXT.has(ext)) return 'image';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (m.startsWith('audio/') || AUDIO_EXT.has(ext)) return 'audio';
  if (m.startsWith('video/') || VIDEO_EXT.has(ext)) return 'video';
  if (m.startsWith('text/') || TEXT_EXT.has(ext)) return 'text';
  if (ext === 'docx' || ext === 'doc' || ext === 'xlsx' || ext === 'pptx' || ext === 'rtf') return 'doc';
  if (m.includes('wordprocessingml') || m.includes('spreadsheetml') || m.includes('presentationml')) return 'doc';
  return 'other';
}

function limitsLine() {
  return 'Desktop limit: pictures up to 10 MB, PDFs and documents up to 12 MB, other files up to 25 MB.';
}

function checkSize(name, kind, bytes) {
  const k = String(kind || kindOf(name));
  const n = Number(bytes) || 0;
  if (k === 'image') {
    if (n > LIMITS.image) return 'That picture is too big for this computer (limit 10 MB). Pick a smaller one.';
    return null;
  }
  if (k === 'pdf' || k === 'doc' || k === 'text') {
    if (n > LIMITS.doc) return 'That file is too big for this computer (limit 12 MB). Pick a smaller file.';
    return null;
  }
  if (n > LIMITS.other) return 'That file is too big for this computer (limit 25 MB). Pick a smaller file.';
  return null;
}

function audioLine() {
  return "i can't hear voice notes yet. a saved key for a transcription provider would let me transcribe audio. i saved the file in this bot's Library so you can open it or share it later.";
}

function videoLine() {
  return "i can't hear video yet. a saved key for a transcription provider would transcribe the audio. i saved the file in this bot's Library so you can open it or share it later.";
}

function visionUnsupportedLine() {
  return "this bot's model can't look at pictures.";
}

function visionOfferLine(label) {
  return 'switch to ' + String(label || 'a vision model') + ' to read pictures.';
}

/** Tool used to gate an attachment through Piece 46 permissions. */
function attachmentTool(name, mime = '', needsVision = false) {
  const kind = kindOf(name, mime);
  if (kind === 'image') return 'read_image';
  if (kind === 'pdf') return needsVision ? 'read_image' : 'extract_text';
  if (kind === 'text' || kind === 'doc') return 'extract_text';
  return 'attach_files';
}

/** Null when the bot may hand this file to a model, otherwise the same plain block line as phone. */
function blockedForAttachment(bot, name, mime = '', needsVision = false) {
  if (!bot) return null;
  const attach = Permissions.blockedLine(bot, 'attach_files');
  if (attach) return attach;
  return Permissions.blockedLine(bot, attachmentTool(name, mime, needsVision));
}

function pageWord(n) {
  return Number(n) === 1 ? 'page' : 'pages';
}

function pageList(nums) {
  const list = (Array.isArray(nums) ? nums : []).map((n) => Number(n)).filter((n) => n > 0);
  if (list.length === 0) return '';
  const words = list.map((n) => `page ${n}`);
  if (words.length === 1) return words[0];
  if (words.length === 2) return `${words[0]} and ${words[1]}`;
  return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
}

/** Plain line that says how many pages were read and which were not. Never invents content. */
function docSummary({ name = '', kind = 'pdf', pages = 0, readPages, unreadablePages = [], scanned = false, lookedAtPictures } = {}) {
  const total = Math.max(0, Number(pages) || 0);
  const noun = kind === 'pdf' || !kind ? 'pdf' : String(kind);
  const head = `that ${noun} is ${total} ${pageWord(total)}`;
  const unread = (Array.isArray(unreadablePages) ? unreadablePages : []).map((x) => Number(x)).filter((x) => x > 0);
  let read = readPages == null ? (scanned ? 0 : Math.max(0, total - unread.length)) : Math.max(0, Number(readPages) || 0);
  if (scanned && read === 0) {
    if (lookedAtPictures === false) return `${head}, but the pages have no text layer so i could not read them.`;
    return `${head}, i couldn't read the text layer, so i looked at the page pictures.`;
  }
  if (total === 0) return `${head}.`;
  if (read <= 0) {
    if (unread.length >= total) return `${head}, but the pages have no text layer so i could not read them.`;
    return `${head}, but i could not read any of the pages.`;
  }
  if (read >= total && unread.length === 0) return `${head}, i read all of them.`;
  const remaining = unread.length ? unread : [];
  const list = pageList(remaining);
  if (list) {
    const verb = remaining.length === 1 ? 'could not be read' : 'could not be read';
    return `${head}, i read ${read} of them. ${list} ${verb}.`;
  }
  return `${head}, i read ${read} of them.`;
}

function sizeLabel(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

const KIND_LABEL = {
  image: 'Image',
  pdf: 'PDF document',
  audio: 'Voice note',
  video: 'Video',
  text: 'Text file',
  doc: 'Document',
  other: 'File',
};

function cardFor({ name = 'file', bytes = 0, kind = '', thumb = '' } = {}) {
  const k = kind || kindOf(name);
  return {
    name: String(name),
    bytes: Number(bytes) || 0,
    size: sizeLabel(bytes),
    kind: k,
    label: KIND_LABEL[k] || 'File',
    thumb: thumb || '',
  };
}

module.exports = {
  LIMITS, MAX_TEXT_CHARS,
  kindOf, limitsLine, checkSize, audioLine, videoLine,
  visionUnsupportedLine, visionOfferLine,
  attachmentTool, blockedForAttachment, docSummary,
  sizeLabel, cardFor, extOf,
};
