'use strict';
// Small atomic text writer: write a temp file, flush it, then rename it over the target.
// A crash or kill mid-write leaves the old complete file, never a half-written one.

const fs = require('node:fs');
const path = require('node:path');

function writeFileAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  let fd = null;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, String(text), 'utf8');
    try { fs.fsyncSync(fd); } catch (e) { /* fsync is best effort on every filesystem */ }
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, file);
  } catch (e) {
    if (fd != null) { try { fs.closeSync(fd); } catch (e2) { /* ignore */ } }
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e3) { /* ignore */ }
    throw e;
  }
}

module.exports = { writeFileAtomic };
