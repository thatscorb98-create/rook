'use strict';
// Piece 86 live MCP proof. Run from repo root with the same env Rook uses:
//   ROOK_KEYS_DIR=/path/to/keys-folder ROOK_DATA_DIR=/tmp/... ROOK_DOCS_DIR=/tmp/... node docs/proof-p86/mcp_proof.js
// It starts the real stdio MCP server, connects as a client, lists tools, calls real tools and one live model ask.

const { spawn } = require('node:child_process');
const readline = require('node:readline');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const serverPath = path.join(root, 'desktop', 'src', 'headless', 'mcp.js');
const outFile = path.join(__dirname, 'mcp-result.json');

function startClient() {
  const child = spawn(process.execPath, [serverPath], { env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  const rl = readline.createInterface({ input: child.stdout });
  const waiting = new Map();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch (e) { return; }
    const w = waiting.get(msg.id);
    if (w) { waiting.delete(msg.id); w(msg); }
  });
  let nextId = 1;
  const exchange = [];
  function send(method, params) {
    const id = nextId++;
    const request = { jsonrpc: '2.0', id, method, params };
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP timeout on ${method}; stderr: ${stderr}`)), 120000);
      waiting.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    });
    child.stdin.write(JSON.stringify(request) + '\n');
    return response.then((reply) => {
      exchange.push({ request, response: reply });
      return reply;
    });
  }
  function notify(method, params) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }
  function close() {
    rl.close();
    child.kill('SIGTERM');
  }
  return { child, send, notify, close, exchange };
}

async function main() {
  const client = startClient();
  try {
    await client.send('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'rook-piece86-proof', version: '1.0.0' } });
    client.notify('notifications/initialized', {});
    const tools = await client.send('tools/list', {});
    const channelResult = await client.send('tools/call', { name: 'list_channels', arguments: {} });
    const addResult = await client.send('tools/call', { name: 'add_memory', arguments: { channel: 'Court case', text: 'MCP fact: the hearing moved to Wednesday at 10:00.' } });
    const courtResult = await client.send('tools/call', { name: 'read_memory', arguments: { channel: 'Court case', bot: 'Rook' } });
    const financeResult = await client.send('tools/call', { name: 'read_memory', arguments: { channel: 'Finances', bot: 'Rook' } });
    const askResult = await client.send('tools/call', { name: 'ask_bot', arguments: { bot: 'Rook', channel: 'Court case', message: 'Reply with the exact words: ROOK MCP OK. Do not call any tools.' } });
    const result = { ok: true, exchange: client.exchange, parsed: {
      toolNames: tools.result.tools.map((t) => t.name),
      channels: JSON.parse(channelResult.result.content[0].text),
      addMemory: JSON.parse(addResult.result.content[0].text),
      courtMemory: JSON.parse(courtResult.result.content[0].text),
      financeMemory: JSON.parse(financeResult.result.content[0].text),
      askBot: JSON.parse(askResult.result.content[0].text),
    } };
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');
    console.log('MCP PROOF OK');
    console.log('tools:', result.parsed.toolNames.join(', '));
    console.log('channels:', result.parsed.channels.channels.map((c) => c.name).join(', '));
    console.log('add_memory ok:', result.parsed.addMemory.ok);
    console.log('court facts:', JSON.stringify(result.parsed.courtMemory.facts));
    console.log('finances facts:', JSON.stringify(result.parsed.financeMemory.facts));
    console.log('ask_bot reply:', result.parsed.askBot.reply, 'model:', result.parsed.askBot.model);
  } finally {
    client.close();
  }
}

main().catch((e) => {
  console.error('MCP PROOF FAILED:', e && e.message ? e.message : e);
  process.exitCode = 1;
});
