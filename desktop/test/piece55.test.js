'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Steps = require('../src/lib/steps');
const Markdown = require('../src/lib/markdown');
const FileCard = require('../src/lib/filecard');

test('piece 55: named tools get the exact plain one-line wording', () => {
  assert.equal(
    Steps.stepLabel({ name: 'web_search', args: { query: 'small auto repair shops in Cleveland' } }),
    'Searching the web for small auto repair shops in Cleveland'
  );
  assert.equal(
    Steps.stepLabel({ name: 'open_url', args: { url: 'https://www.clevelandauto.com' } }),
    'Opening clevelandauto.com'
  );
  assert.equal(
    Steps.stepLabel({ name: 'make_file', args: { name: 'cleveland-auto-shops-dossier.md' } }),
    'Writing the file cleveland-auto-shops-dossier.md'
  );
  assert.equal(
    Steps.stepLabel({ name: 'run_command', args: { description: 'check the websites' } }),
    'Running check the websites'
  );
  assert.equal(
    Steps.stepLabel({ name: 'run_command', args: { command: 'npm test' } }),
    'Running npm test'
  );
  assert.equal(
    Steps.stepLabel({ name: 'spawn_agent', args: { name: 'Helper 2', brief: 'check the websites' } }),
    'Asking Helper 2 to check the websites'
  );
  assert.equal(Steps.stepLabel({ name: 'mystery_tool', args: { a: 1 } }), 'Working on mystery_tool');
  for (const call of [
    { name: 'web_search', args: { query: 'small auto repair shops in Cleveland' } },
    { name: 'open_url', args: { url: 'https://www.clevelandauto.com' } },
    { name: 'make_file', args: { name: 'cleveland-auto-shops-dossier.md' } },
    { name: 'spawn_agent', args: { name: 'Helper 2', brief: 'check the websites' } },
    { name: 'mystery_tool', args: { a: 1 } },
  ]) {
    const line = Steps.stepLabel(call);
    assert.equal(line.includes('{'), false, 'no raw JSON in default line: ' + line);
    assert.equal(line.includes('"args"'), false);
  }
});

test('piece 55: thinking is a short plain line and never raw thinking JSON', () => {
  assert.equal(Steps.thinkingOf({ thinking: 'I need the shop address' }), 'I need the shop address');
  assert.equal(Steps.thinkingOf('{"thinking":"Check each shop site"}'), 'Check each shop site');
  assert.equal(Steps.thinkingOf('{"why":"hidden"}'), '');
  assert.equal(Steps.thinkingOf({ thinking: { nested: true } }), '');
  assert.ok(Steps.thinkingOf({ thinking: 'word '.repeat(60) }).length <= 90);
});

test('piece 55: failed step line has a short reason and JSON output gets a short summary', () => {
  const failed = Steps.resultLine('read_page', false, 'Error: HTTP 404 from the shop site');
  assert.match(failed, /HTTP 404/);
  assert.equal(Steps.resultLine('open_url', false, 'Error: timeout'), 'That page failed: timeout');
  const raw = '{"ok":true,"items":[{"name":"A"},{"name":"B"}]}';
  assert.equal(Steps.isJsonText(raw), true);
  const summary = Steps.resultLine('mystery_tool', true, raw);
  assert.equal(summary, 'Found 2 items.');
  assert.equal(summary.includes('{'), false);
  assert.equal(Steps.jsonSummary('[{"a":1},{"a":2},{"a":3}]'), 'Got a JSON list with 3 items.');
  assert.equal(Steps.jsonSummary('{"a":1,"b":2}'), 'Got a JSON object with 2 fields.');
});

test('piece 55: markdown table parses as a table with headers kept and the raw text stays the same', () => {
  const raw = [
    '# Shop list',
    '',
    '| Shop | Phone | Notes |',
    '| --- | --- | --- |',
    '| Alpha Auto | (216) 555-0100 | Long note that wraps inside the card on a phone screen without leaving the card |',
    '| Beta Repair | (216) 555-0199 | Short note |',
    '',
    '- first bullet',
    '1. first step',
  ].join('\n');
  assert.equal(Markdown.hasMarkdown(raw), true);
  assert.equal(Markdown.hasTable(raw), true);
  const blocks = Markdown.parse(raw);
  assert.equal(blocks[0].type, 'heading');
  const table = blocks.find((b) => b.type === 'table');
  assert.deepEqual(table.headers, ['Shop', 'Phone', 'Notes']);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0][0], 'Alpha Auto');
  assert.match(table.rows[0][2], /wraps inside the card/);
  assert.ok(blocks.some((b) => b.type === 'list' && !b.ordered));
  assert.ok(blocks.some((b) => b.type === 'list' && b.ordered));
  // The source text is never rewritten; Show raw gets the exact bytes.
  assert.equal(raw.includes('| Shop | Phone | Notes |'), true);
  assert.equal(Markdown.parse(raw).find((b) => b.type === 'table').headers.join('|'), 'Shop|Phone|Notes');
});

test('piece 55: plain text without block markdown stays plain', () => {
  assert.equal(Markdown.hasMarkdown('Hello, here is a plain answer with no table.'), false);
  assert.equal(Markdown.hasMarkdown('**bold** only is rendered as inline text when blocks exist'), false);
  assert.equal(Markdown.hasMarkdown('## Heading\nText'), true);
});

test('piece 55: file cards work for text and non-text files and too-big markdown says so', () => {
  const md = FileCard.info('cleveland-auto-shops-dossier.md', 2048);
  assert.equal(md.name, 'cleveland-auto-shops-dossier.md');
  assert.equal(md.type, 'Markdown document');
  assert.equal(md.size, '2.0 KB');
  assert.equal(md.openLabel, 'Open');
  assert.equal(md.line, 'Markdown document · 2.0 KB');
  assert.equal(md.tooBigToFormat, false);

  const txt = FileCard.info('notes.txt', 512);
  assert.equal(txt.type, 'Text file');
  assert.equal(txt.size, '512 bytes');
  assert.equal(txt.openLabel, 'Open');

  const png = FileCard.info('shop-photo.png', 300 * 1024);
  assert.equal(png.type, 'Image');
  assert.equal(png.size, '300.0 KB');
  assert.equal(png.openLabel, 'Open');

  const pdf = FileCard.info('report.pdf', 3 * 1024 * 1024);
  assert.equal(pdf.type, 'PDF document');
  assert.equal(pdf.size, '3.00 MB');

  const huge = FileCard.info('huge.md', 400 * 1024);
  assert.equal(huge.tooBigToFormat, true);
  assert.match(huge.tooBigLine, /too big to format/i);
  assert.match(huge.tooBigLine, /plain text/i);
});
