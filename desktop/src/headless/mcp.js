#!/usr/bin/env node
'use strict';
// Piece 86: Rook MCP server over stdio. Newline-delimited JSON-RPC 2.0.
// Tools map to the same headless service used by the CLI and desktop core.

const { createHeadless, HeadlessError, TOOL_DEFINITIONS, VERSION } = require('./service');

function writeMessage(output, obj) {
  output.write(JSON.stringify(obj) + '\n');
}

function errorMessage(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: '2.0', id: id == null ? null : id, error: err };
}

async function handleRequest(msg, service) {
  const id = msg && Object.prototype.hasOwnProperty.call(msg, 'id') ? msg.id : null;
  const method = String((msg && msg.method) || '');
  const params = (msg && msg.params && typeof msg.params === 'object') ? msg.params : {};

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: String(params.protocolVersion || '2024-11-05'),
        capabilities: { tools: {} },
        serverInfo: { name: 'rook-headless', version: VERSION },
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOL_DEFINITIONS } };
  if (method === 'tools/call') {
    const name = String(params.name || '').trim();
    const args = (params.arguments && typeof params.arguments === 'object') ? params.arguments : {};
    if (!TOOL_DEFINITIONS.some((t) => t.name === name)) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'unknown_tool', message: `Unknown tool "${name}".` }, null, 2) }], isError: true } };
    }
    try {
      const payload = await service.callTool(name, args);
      return {
        jsonrpc: '2.0', id,
        result: { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError: payload && payload.ok === false },
      };
    } catch (e) {
      const code = e instanceof HeadlessError ? e.code : 'headless_error';
      const payload = { ok: false, error: code, message: e && e.message ? e.message : 'Headless tool failed.' };
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError: true } };
    }
  }
  if (method.startsWith('notifications/')) return null;
  return errorMessage(id, -32601, `Method not found: ${method}`);
}

function startServer(service, { input = process.stdin, output = process.stdout } = {}) {
  let buffer = '';
  const pending = new Set();
  const handleLine = (line) => {
    const trimmed = String(line || '').trim();
    if (!trimmed) return;
    let msg;
    try { msg = JSON.parse(trimmed); } catch (e) {
      writeMessage(output, errorMessage(null, -32700, 'Parse error'));
      return;
    }
    if (Array.isArray(msg)) {
      const work = Promise.all(msg.map((m) => handleRequest(m, service))).then((replies) => {
        const out = replies.filter(Boolean);
        if (out.length) writeMessage(output, out);
      });
      pending.add(work);
      work.finally(() => pending.delete(work));
      return;
    }
    const isNotification = !Object.prototype.hasOwnProperty.call(msg, 'id');
    const work = Promise.resolve().then(() => handleRequest(msg, service)).then((reply) => {
      if (reply && !isNotification) writeMessage(output, reply);
    }).catch((e) => {
      if (!isNotification) writeMessage(output, errorMessage(msg.id, -32603, e && e.message ? e.message : 'Internal error'));
    });
    pending.add(work);
    work.finally(() => pending.delete(work));
  };
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      handleLine(line);
    }
  });
  const finish = () => {
    if (buffer.trim()) { handleLine(buffer); buffer = ''; }
    Promise.all([...pending]).finally(() => {
      service.cleanup();
      if (input === process.stdin && output === process.stdout) process.exitCode = 0;
    });
  };
  input.on('end', finish);
  const signals = ['SIGINT', 'SIGTERM'];
  for (const sig of signals) {
    process.on(sig, () => {
      service.cleanup();
      process.exit(0);
    });
  }
  return { service, finish };
}

function main(argv) {
  const args = argv || process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--abliterated') opts.abliterated = true;
    else if (args[i] === '--data-dir' && args[i + 1]) { opts.dataDir = args[++i]; }
    else if (args[i] === '--docs-dir' && args[i + 1]) { opts.docsDir = args[++i]; }
    else if (args[i] === '--keys-dir' && args[i + 1]) { opts.generatedDir = args[++i]; }
    else if (args[i] === '--help') {
      process.stdout.write('Rook MCP server over stdio. Run with node src/headless/mcp.js (optional: --abliterated, --data-dir <dir>, --docs-dir <dir>, --keys-dir <dir>).\n');
      return;
    }
  }
  const service = createHeadless(opts);
  startServer(service);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { startServer, handleRequest, main };
