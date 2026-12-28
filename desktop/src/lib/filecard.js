'use strict';
// File card labels shared by the desktop chat. Pure JS so tests can check text and non-text cards.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RookFileCard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_FORMAT_BYTES = 256 * 1024;
  const TYPES = {
    md: 'Markdown document',
    markdown: 'Markdown document',
    txt: 'Text file',
    csv: 'CSV table',
    tsv: 'TSV table',
    json: 'JSON data',
    yaml: 'YAML data',
    yml: 'YAML data',
    log: 'Log file',
    pdf: 'PDF document',
    docx: 'DOCX document',
    xlsx: 'XLSX spreadsheet',
    pptx: 'PPTX presentation',
    png: 'Image',
    jpg: 'Image',
    jpeg: 'Image',
    webp: 'Image',
    gif: 'Image',
    bmp: 'Image',
  };

  function extOf(name) {
    const s = String(name || '');
    const i = s.lastIndexOf('.');
    return i > 0 ? s.slice(i + 1).toLowerCase() : '';
  }

  function sizeLabel(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return `${n} bytes`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function typeLabel(name) {
    const ext = extOf(name);
    if (!ext) return 'File';
    return TYPES[ext] || `${ext.toUpperCase()} file`;
  }

  function info(name, bytes) {
    const type = typeLabel(name);
    const size = sizeLabel(bytes);
    return {
      name: String(name || ''),
      type,
      size,
      line: size ? `${type} · ${size}` : `${type} · Rook's folder`,
      openLabel: 'Open',
      tooBigToFormat: (extOf(name) === 'md' || extOf(name) === 'markdown') && Number(bytes) > MAX_FORMAT_BYTES,
      tooBigLine: (extOf(name) === 'md' || extOf(name) === 'markdown') && Number(bytes) > MAX_FORMAT_BYTES
        ? 'This file is too big to format (over 256 KB). It is shown as plain text instead.'
        : '',
    };
  }

  return { info, typeLabel, sizeLabel, extOf, MAX_FORMAT_BYTES };
});
