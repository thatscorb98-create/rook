'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const Media = require('../src/lib/media');
const PdfMedia = require('../src/lib/pdfmedia');

function buildPdf(objects) {
  const sorted = [...objects.entries()].sort((a, b) => a[0] - b[0]);
  const maxId = sorted.length ? sorted[sorted.length - 1][0] : 0;
  let pos = 9;
  const parts = ['%PDF-1.4\n'];
  const offsets = [];
  for (const [id, body] of sorted) {
    offsets[id] = pos;
    const b = Buffer.isBuffer(body) ? body.toString('latin1') : String(body);
    const s = `${id} 0 obj\n${b}\nendobj\n`;
    parts.push(s);
    pos += s.length;
  }
  const xrefAt = pos;
  let xref = `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= maxId; i++) xref += String(offsets[i] || 0).padStart(10, '0') + ' 00000 n \n';
  xref += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  parts.push(xref);
  return Buffer.from(parts.join(''), 'latin1');
}

function textPdf() {
  const content1 = 'BT /F1 12 Tf 72 200 Td (Hello page one) Tj ET';
  const content2 = 'BT /F1 12 Tf 72 200 Td (Second page text) Tj ET';
  return buildPdf(new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 7 0 R >> >> /Contents 5 0 R >>'],
    [4, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>'],
    [5, `<< /Length ${content1.length} >>\nstream\n${content1}\nendstream`],
    [6, `<< /Length ${content2.length} >>\nstream\n${content2}\nendstream`],
    [7, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
  ]));
}

const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW2Nra5uXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8A9/9k=',
  'base64'
);

function scannedPdf() {
  const content = 'q 200 0 0 200 0 0 cm /Im0 Do Q';
  return buildPdf(new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>'],
    [4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    [5, Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${TINY_JPEG.length} >>\nstream\n`, 'latin1'),
      TINY_JPEG,
      Buffer.from('\nendstream', 'latin1'),
    ])],
  ]));
}

function flateImagePdf() {
  const pixels = Buffer.from([255, 0, 0]);
  const packed = zlib.deflateSync(pixels);
  const content = 'q 200 0 0 200 0 0 cm /Im0 Do Q';
  return buildPdf(new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>'],
    [4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    [5, Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, 'latin1'),
      packed,
      Buffer.from('\nendstream', 'latin1'),
    ])],
  ]));
}

test('media kinds, limits and plain refusal lines', () => {
  assert.equal(Media.kindOf('photo.JPG'), 'image');
  assert.equal(Media.kindOf('scan.pdf'), 'pdf');
  assert.equal(Media.kindOf('note.m4a'), 'audio');
  assert.equal(Media.kindOf('clip.mp4'), 'video');
  assert.equal(Media.kindOf('notes.md'), 'text');
  assert.equal(Media.kindOf('report.docx'), 'doc');
  assert.equal(Media.kindOf('archive.zip'), 'other');
  assert.equal(Media.kindOf('x', 'audio/mpeg'), 'audio');
  assert.equal(Media.LIMITS.image, 10 * 1024 * 1024);
  assert.equal(Media.LIMITS.doc, 12 * 1024 * 1024);
  assert.equal(Media.LIMITS.other, 25 * 1024 * 1024);
  assert.equal(Media.limitsLine(), 'Desktop limit: pictures up to 10 MB, PDFs and documents up to 12 MB, other files up to 25 MB.');
  assert.match(Media.checkSize('big.jpg', 'image', Media.LIMITS.image + 1), /too big for this computer \(limit 10 MB\)/);
  assert.match(Media.checkSize('big.pdf', 'pdf', Media.LIMITS.doc + 1), /limit 12 MB/);
  assert.match(Media.checkSize('big.zip', 'other', Media.LIMITS.other + 1), /limit 25 MB/);
  assert.equal(Media.checkSize('ok.pdf', 'pdf', 100), null);
});

test('audio, video and vision lines are plain and honest', () => {
  const a = Media.audioLine();
  assert.match(a, /i can't hear voice notes yet/);
  assert.match(a, /saved key for a transcription provider/);
  assert.match(a, /Library/);
  const v = Media.videoLine();
  assert.match(v, /i can't hear video yet/);
  assert.match(v, /saved key for a transcription provider/);
  assert.match(v, /Library/);
  assert.equal(/\bwatch\b/i.test(v), false);
  assert.equal(Media.visionUnsupportedLine(), "this bot's model can't look at pictures.");
  assert.match(Media.visionOfferLine('Gemini'), /switch to Gemini/);
});

test('permission gate blocks attachments when attach_files, read_image or extract_text is off', () => {
  const bot = { id: 2, name: 'Scout', denyTools: '' };
  assert.equal(Media.blockedForAttachment(bot, 'photo.jpg', 'image/jpeg'), null);
  const noAttach = { id: 2, name: 'Scout', denyTools: 'attach_files' };
  assert.match(Media.blockedForAttachment(noAttach, 'notes.txt', 'text/plain'), /attach_files is off/);
  const noImage = { id: 2, name: 'Scout', denyTools: 'read_image' };
  assert.match(Media.blockedForAttachment(noImage, 'photo.jpg', 'image/jpeg'), /read_image is off/);
  assert.equal(Media.blockedForAttachment(noImage, 'notes.txt', 'text/plain'), null);
  assert.match(Media.blockedForAttachment(noImage, 'scan.pdf', 'application/pdf', true), /read_image is off/);
  const noText = { id: 2, name: 'Scout', denyTools: 'extract_text' };
  assert.match(Media.blockedForAttachment(noText, 'notes.txt', 'text/plain'), /extract_text is off/);
  assert.match(Media.blockedForAttachment(noText, 'scan.pdf', 'application/pdf', false), /extract_text is off/);
  assert.equal(Media.blockedForAttachment(noText, 'photo.jpg', 'image/jpeg'), null);
  assert.equal(Media.attachmentTool('notes.txt', 'text/plain'), 'extract_text');
  assert.equal(Media.attachmentTool('photo.jpg', 'image/jpeg'), 'read_image');
  assert.equal(Media.attachmentTool('archive.zip'), 'attach_files');
});

test('docSummary states page count and how much was read without inventing content', () => {
  assert.equal(Media.docSummary({ pages: 12, readPages: 12 }), 'that pdf is 12 pages, i read all of them.');
  assert.equal(Media.docSummary({ pages: 1, readPages: 1 }), 'that pdf is 1 page, i read all of them.');
  assert.equal(Media.docSummary({ pages: 3, readPages: 2, unreadablePages: [2] }), 'that pdf is 3 pages, i read 2 of them. page 2 could not be read.');
  assert.equal(Media.docSummary({ pages: 2, scanned: true }), "that pdf is 2 pages, i couldn't read the text layer, so i looked at the page pictures.");
  assert.equal(Media.docSummary({ pages: 2, scanned: true, lookedAtPictures: false }), 'that pdf is 2 pages, but the pages have no text layer so i could not read them.');
  assert.equal(Media.docSummary({ pages: 4, readPages: 2, unreadablePages: [2, 4] }), 'that pdf is 4 pages, i read 2 of them. page 2 and page 4 could not be read.');
});

test('cardFor shows a name, size and kind but never a path', () => {
  const card = Media.cardFor({ name: 'photo.jpg', bytes: 2048, kind: 'image' });
  assert.equal(card.name, 'photo.jpg');
  assert.equal(card.size, '2.0 KB');
  assert.equal(card.kind, 'image');
  assert.equal(card.label, 'Image');
  assert.equal(JSON.stringify(card).includes('/'), false);
});

test('pageTexts reads a real multi-page PDF with a text layer', async () => {
  const out = await PdfMedia.pageTexts(textPdf());
  assert.equal(out.pages, 2);
  assert.equal(out.texts.length, 2);
  assert.match(out.texts[0], /Hello page one/);
  assert.match(out.texts[1], /Second page text/);
  assert.equal(PdfMedia.isScannedPdf(out.pages, out.texts), false);
});

test('pageTexts detects a scanned PDF with no text layer', async () => {
  const out = await PdfMedia.pageTexts(scannedPdf());
  assert.equal(out.pages, 1);
  assert.equal(out.texts[0], '');
  assert.equal(PdfMedia.isScannedPdf(out.pages, out.texts), true);
});

test('extractImages pulls the JPEG page picture from a scanned PDF', () => {
  const imgs = PdfMedia.extractImages(scannedPdf());
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].mime, 'image/jpeg');
  assert.ok(imgs[0].bytes > 10);
  const raw = Buffer.from(imgs[0].base64, 'base64');
  assert.equal(raw[0], 0xff);
  assert.equal(raw[1], 0xd8);
  assert.deepEqual(PdfMedia.extractImages(textPdf()), []);
});

test('extractImages turns a Flate RGB image into a valid PNG', () => {
  const imgs = PdfMedia.extractImages(flateImagePdf());
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].mime, 'image/png');
  const png = Buffer.from(imgs[0].base64, 'base64');
  assert.equal(png.slice(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.slice(12, 16).toString('ascii'), 'IHDR');
});
