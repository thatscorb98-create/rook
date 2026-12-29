#!/usr/bin/env node
'use strict';
// Piece 86: headless Rook command line. Same core as the desktop app.
// Usage: node src/headless/cli.js <command> [options]

const fs = require('node:fs');
const { createHeadless, HeadlessError } = require('./service');

const USAGE = `Rook headless command line

Commands:
  send --bot <name> --message <text> [--channel <name>] [--record] [--json]
      Send one message to a bot and print its answer. --record returns the recorded steps.
  run-job --bot <name> --prompt <text> [--channel <name>] [--json]
      Run one job, record it in Rook's run queue, and print the result.
  list-bots [--json]
  list-channels [--json]
  memory list [--channel <name>] [--bot <name>] [--query <words>] [--json]
  memory add --channel <name> --text <fact> [--bot <name>] [--json]
  list-files [--json]
  list-documents [--json]
  vault-names [--json]
  job-status --id <job id> [--json]
  routines list --bot <name> --channel <name> [--json]
  routines save --bot <name> --channel <name> --name <name> --description <text> --steps-file <json> [--json]
  routines edit-step --id <routine id> --step <1-based> --args-file <json> [--ask-file <json>] [--bot <name>] [--channel <name>] [--json]
  routines replay --id <routine id> --inputs-file <json> [--bot <name>] [--channel <name>] [--json]

Options:
  --abliterated   Use Abliterated mode rules (no channel memory, temporary files only).
  --data-dir <dir>   Override Rook's data folder (default: same as the app).
  --docs-dir <dir>   Override Rook's Documents/Rook folder.
  --keys-dir <dir>   Folder holding keys.generated.js (default: same as the app).
  --json          Print machine readable JSON on stdout.
  --help          Show this help.

Exit codes:
  0 success
  1 error, including a missing model key
  3 approval needed (the headless run stopped before doing the action)
`;

function readJsonFile(filePath, label) {
  if (!filePath || typeof filePath !== 'string') throw new HeadlessError('missing_file', `${label} is required.`);
  let text = '';
  try { text = fs.readFileSync(filePath, 'utf8'); } catch (e) { throw new HeadlessError('file_not_found', `Could not read ${label}: ${filePath}`); }
  try { return JSON.parse(text); } catch (e) { throw new HeadlessError('bad_json', `${label} is not valid JSON.`); }
}

function parseArgv(argv) {
  const options = { _: [] };
  const boolean = new Set(['json', 'help', 'abliterated', 'record']);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { options._.push(arg); continue; }
    const eq = arg.indexOf('=');
    const key = (eq >= 0 ? arg.slice(2, eq) : arg.slice(2)).replace(/-/g, '_');
    if (boolean.has(key)) { options[key] = true; continue; }
    if (eq >= 0) { options[key] = arg.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next == null || next.startsWith('--')) { options[key] = true; continue; }
    options[key] = next;
    i++;
  }
  return options;
}

function printResult(result, asJson) {
  if (asJson) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return;
  }
  if (result && typeof result.reply === 'string' && result.reply.trim()) {
    process.stdout.write(result.reply + '\n');
    return;
  }
  if (result && typeof result.result === 'string' && result.result.trim()) {
    process.stdout.write(result.result + '\n');
    return;
  }
  if (result && typeof result.message === 'string' && result.message.trim()) {
    process.stdout.write(result.message + '\n');
    return;
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

async function main(argv) {
  const opts = parseArgv(argv);
  if (opts.help || opts._.length === 0) {
    process.stdout.write(USAGE);
    return 0;
  }
  const command = opts._[0];
  const service = createHeadless({
    abliterated: !!opts.abliterated,
    dataDir: typeof opts.data_dir === 'string' ? opts.data_dir : undefined,
    docsDir: typeof opts.docs_dir === 'string' ? opts.docs_dir : undefined,
    generatedDir: typeof opts.keys_dir === 'string' ? opts.keys_dir : undefined,
  });
  try {
    if (command === 'send') {
      const result = await service.askBot({ message: opts.message, bot: opts.bot, channel: opts.channel, record: !!opts.record });
      printResult(result, !!opts.json);
      return result.ok ? 0 : (result.status === 'approval_needed' ? 3 : 1);
    }
    if (command === 'run-job' || command === 'job') {
      const started = service.runJob({ prompt: opts.prompt != null ? opts.prompt : opts.message, bot: opts.bot, channel: opts.channel });
      const done = await service.waitJob(started.job.id);
      const result = done.result || { ok: false, status: 'failed', error: 'run_failed', message: done.job ? done.job.result : 'Run failed.' };
      if (opts.json) printResult(done, true);
      else printResult(result, false);
      const status = done.job ? done.job.status : '';
      if (status === 'done') return 0;
      return status === 'needs_you' ? 3 : 1;
    }
    if (command === 'list-bots') {
      const r = service.listBots();
      if (opts.json) printResult(r, true);
      else process.stdout.write(r.bots.map((b) => `${b.id}\t${b.name}${b.job ? '\t' + b.job : ''}`).join('\n') + '\n');
      return 0;
    }
    if (command === 'list-channels') {
      const r = service.listChannels();
      if (opts.json) printResult(r, true);
      else if (r.off) process.stdout.write(r.line + '\n');
      else process.stdout.write(r.channels.map((c) => `${c.id}\t${c.name}${c.about ? '\t' + c.about : ''}`).join('\n') + '\n');
      return 0;
    }
    if (command === 'memory' && opts._[1] === 'list') {
      const r = service.readMemory({ channel: opts.channel, bot: opts.bot, query: opts.query });
      if (opts.json) printResult(r, true);
      else if (r.off) process.stdout.write(r.line + '\n');
      else if (!r.facts.length) process.stdout.write('No matching facts in memory.\n');
      else process.stdout.write(r.facts.map((f) => `- ${f}`).join('\n') + '\n');
      return r.ok ? 0 : 1;
    }
    if (command === 'memory' && opts._[1] === 'add') {
      const r = service.addMemory({ channel: opts.channel, text: opts.text, bot: opts.bot });
      if (opts.json) printResult(r, true);
      else process.stdout.write((r.message || r.error || 'Nothing saved.') + '\n');
      return r.ok ? 0 : 1;
    }
    if (command === 'list-files') {
      const r = service.listFiles();
      if (opts.json) printResult(r, true);
      else if (!r.files.length) process.stdout.write('No files yet.\n');
      else process.stdout.write(r.files.map((f) => `${f.name} (${f.bytes} bytes)`).join('\n') + '\n');
      return 0;
    }
    if (command === 'list-documents') {
      const r = service.listDocuments();
      if (opts.json) printResult(r, true);
      else if (r.off) process.stdout.write(r.line + '\n');
      else if (!r.items.length) process.stdout.write('No documents yet.\n');
      else process.stdout.write(r.items.map((x) => `${x.kind}\t${x.title}`).join('\n') + '\n');
      return 0;
    }
    if (command === 'vault-names') {
      const r = service.vaultListNames();
      if (opts.json) printResult(r, true);
      else if (r.off) process.stdout.write(r.line + '\n');
      else if (!r.names.length) process.stdout.write('No saved Vault entries.\n');
      else process.stdout.write(r.names.map((n) => `- ${n}`).join('\n') + '\n');
      return 0;
    }
    if (command === 'job-status') {
      const r = service.jobStatus(opts.id);
      if (opts.json) printResult(r, true);
      else if (!r.ok) process.stderr.write((r.message || r.error) + '\n');
      else process.stdout.write(JSON.stringify(r.job, null, 2) + '\n');
      return r.ok ? 0 : 1;
    }
    if (command === 'routines' && opts._[1] === 'list') {
      const r = service.listRoutines({ channel: opts.channel, bot: opts.bot });
      if (opts.json) printResult(r, true);
      else if (r.off) process.stdout.write(r.line + '\n');
      else if (!r.routines.length) process.stdout.write('No routines in this channel.\n');
      else process.stdout.write(r.routines.map((x) => `${x.id}\t${x.name}\t${x.steps.length} step(s)`).join('\n') + '\n');
      return r.ok ? 0 : 1;
    }
    if (command === 'routines' && opts._[1] === 'save') {
      const steps = readJsonFile(opts.steps_file, '--steps-file');
      const r = service.saveRoutine({ channel: opts.channel, bot: opts.bot, name: opts.name, description: opts.description || '', steps });
      if (opts.json) printResult(r, true);
      else process.stdout.write((r.message || r.error || 'Nothing saved.') + '\n');
      return r.ok ? 0 : 1;
    }
    if (command === 'routines' && opts._[1] === 'edit-step') {
      const args = opts.args_file ? readJsonFile(opts.args_file, '--args-file') : undefined;
      const ask = opts.ask_file ? readJsonFile(opts.ask_file, '--ask-file') : undefined;
      const r = service.editRoutineStep({ id: opts.id, bot: opts.bot, channel: opts.channel, step: opts.step, args, ask });
      if (opts.json) printResult(r, true);
      else process.stdout.write((r.message || r.error || 'Nothing saved.') + '\n');
      return r.ok ? 0 : 1;
    }
    if (command === 'routines' && opts._[1] === 'replay') {
      const inputs = opts.inputs_file ? readJsonFile(opts.inputs_file, '--inputs-file') : {};
      const r = await service.replayRoutine({ id: opts.id, bot: opts.bot, channel: opts.channel, inputs });
      if (opts.json) printResult(r, true);
      else process.stdout.write((r.text || r.message || 'Replay failed.') + '\n');
      return r.status === 'done' ? 0 : (r.status === 'needs_approval' ? 3 : 1);
    }
    process.stderr.write(`Unknown command.\n\n${USAGE}`);
    return 1;
  } catch (e) {
    const code = e instanceof HeadlessError ? e.code : 'headless_error';
    const message = e && e.message ? e.message : 'Headless run failed.';
    if (opts.json) process.stdout.write(JSON.stringify({ ok: false, error: code, message }, null, 2) + '\n');
    else process.stderr.write(message + '\n');
    return 1;
  } finally {
    service.cleanup();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((e) => {
    process.stderr.write((e && e.message ? e.message : 'Headless run failed.') + '\n');
    process.exitCode = 1;
  });
}

module.exports = { main, parseArgv, USAGE };
