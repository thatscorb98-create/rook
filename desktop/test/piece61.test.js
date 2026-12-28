'use strict';
// Piece 61: long research runs end with a real answer. Real consent-wall snapshots,
// partial helper results, step-limit answer, finish signal, planning budget and no empty reply.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const Agent = require('../src/lib/agent');
const Tools = require('../src/lib/tools');
const Consent = require('../src/lib/consent');
const Team = require('../src/lib/team');
const Steps = require('../src/lib/steps');
const Models = require('../src/lib/models');
const Endpoints = require('../src/lib/endpoints');
const M = require('../src/lib/memory');
const Files = require('../src/lib/files');
const Readers = require('../src/lib/readers');

const FIX = path.join(__dirname, 'fixtures', 'consent');
const snap = (name) => zlib.gunzipSync(fs.readFileSync(path.join(FIX, name + '.html.gz'))).toString('utf8');
const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'p61-'));
function runnerFor(dir, extra = {}) {
  const memory = new M.MemoryService(new M.MemoryFile(dir));
  const files = new Files.FileStore({ docsDir: dir, tempDir: dir });
  return new Tools.ToolRunner({ memory, files, readers: Readers, ...extra });
}
const openReply = (url) => JSON.stringify({ tool: 'open_url', args: { url } });

test('piece 61: real consent-wall snapshots lose cookie/consent overlays and keep the page text', () => {
  const checks = {
    midas: ['we and our partners may use cookies', 'accept all', 'cookie preferences'],
    onetrust: ['we value your privacy', 'accept all cookies', 'our site enables script'],
    trustarc: ['this site uses cookies and related technologies', 'accept all'],
    quantcast: ['do not process my personal information', 'quantcast - do not process'],
    firestone: ['this site uses cookies', 'by continuing to browse our website', 'cookie-consent-container'],
  };
  for (const [name, bad] of Object.entries(checks)) {
    const page = Tools.stripHtml(snap(name));
    const low = page.text.toLowerCase();
    for (const phrase of bad) assert.ok(!low.includes(phrase), `${name} leaked consent text: ${phrase}`);
    assert.ok(!Consent.looksLikeConsentWall(page.text), `${name} still looks like a consent wall`);
    if (name !== 'onetrust') assert.ok(page.text.length > 500, `${name} lost its real page content`);
  }
  assert.ok(Tools.stripHtml(snap('midas')).text.includes('Midas'));
  assert.ok(Tools.stripHtml(snap('quantcast')).text.includes('Book a Demo'));
  assert.ok(Tools.stripHtml(snap('firestone')).text.toLowerCase().includes('firestone'));
});

test('piece 61: open_url strips a real consent overlay, retries print view, and skips a wall that stays a wall', async () => {
  const dir = T();
  const snapFetch = async (target) => {
    const u = String(target);
    let html = snap('midas');
    let url = u;
    if (u.includes('/page/onetrust')) {
      if (u.includes('print=1') || u.includes('reader=1')) {
        html = '<html><head><title>OneTrust print view</title></head><body>OneTrust Cleveland Auto Repair, 500 Superior Ave. Oil change $59.00.</body></html>';
      } else {
        html = snap('onetrust');
      }
    }
    return { ok: true, status: 200, url, headers: { get: () => 'text/html' }, text: async () => html };
  };
  const runner = runnerFor(dir, { fetchImpl: snapFetch, networkTimeoutMs: 2000 });
  const midas = await runner.run({ name: 'open_url', args: { url: 'https://fixture.test/page/midas' } });
  assert.equal(midas.ok, true);
  assert.ok(!/we and our partners|accept all cookies|cookie preferences/i.test(midas.text));
  assert.ok(/Midas/.test(midas.text));
  // onetrust snapshot has only "Skip to main content" after stripping, so open_url uses its print view.
  const one = await runner.run({ name: 'open_url', args: { url: 'https://fixture.test/page/onetrust' } });
  assert.equal(one.ok, true);
  assert.match(one.text, /OneTrust Cleveland Auto Repair/);
  assert.match(one.text, /Oil change \$59\.00/);

  const wallHtml = '<html><head><title>Privacy</title></head><body><div id="onetrust-consent-sdk"><h1>We value your privacy</h1><p>We and our partners use cookies. Accept All Reject All</p></div></body></html>';
  const wallFetch = async (target) => ({ ok: true, status: 200, url: String(target), headers: { get: () => 'text/html' }, text: async () => wallHtml });
  const wallRunner = runnerFor(dir, { fetchImpl: wallFetch, networkTimeoutMs: 2000 });
  const wall = await wallRunner.run({ name: 'open_url', args: { url: 'https://wall.test/shop' } });
  assert.equal(wall.ok, false);
  assert.match(wall.text, /^Error: could not read https:\/\/wall\.test\/shop, consent wall\./);
  assert.ok(!/we value your privacy/i.test(wall.text));
});

test('piece 61: helper step cap and provider error return partial results with findings, and main keeps going', async () => {
  let team = null;
  team = new Team.AgentTeam({
    timeCapMs: 1200,
    runHelper: async (name) => {
      if (name === 'helper1') {
        team.notePartial(name, 'Midas Auto Service standard oil change $49.99. Link: https://midas.example/oil');
        throw new Models.ModelException('Scripted provider busy: rate limited');
      }
      if (name === 'helper2') {
        return Agent.PARTIAL_PREFIX + 'i hit my step limit. What i found so far:\n- Quantcast Garage oil change $54.50. Link: https://quantcast.example/oil';
      }
      return 'TrustArc Auto Care conventional oil change $45.95. Link: https://trustarc.example/oil';
    },
  });
  await team.spawn('main', 0, 'helper1', 'check midas');
  await team.spawn('main', 0, 'helper2', 'check quantcast');
  await team.spawn('main', 0, 'helper3', 'check trustarc');
  const inbox = await team.readInbox('main', 500);
  assert.match(inbox, /Helper 'helper1' returned a PARTIAL result \(provider error: Scripted provider busy/);
  assert.match(inbox, /Midas Auto Service standard oil change \$49\.99/);
  assert.match(inbox, /Helper 'helper2' returned a PARTIAL result/);
  assert.match(inbox, /Quantcast Garage oil change \$54\.50/);
  assert.match(inbox, /Helper 'helper3' finished/);
  const block = team.reportBlock();
  assert.match(block, /helper1: partial result —/);
  assert.match(block, /helper2: partial result —/);
  assert.match(block, /3 of 3 helpers came back with a real source\./);
  assert.equal(team.sourcedCount(), 3);
});

test('piece 61: step limit writes the answer now, or a plain partial answer naming pages it could not check', async () => {
  const dir = T();
  const tools = { run: async () => ({ ok: false, text: Consent.consentWallNote('https://shop.test/midas') }) };
  const fallback = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'Find 5 shops' }],
    tools, maxSteps: 2, retryDelayMs: 0,
    chatImpl: async () => openReply('https://shop.test/midas'),
  });
  assert.match(Agent.visibleAnswer(fallback), /^i hit my step limit, so i am writing the answer now from what i already found\./);
  assert.match(fallback, /What I could not check:/);
  assert.match(fallback, /https:\/\/shop\.test\/midas: could not read https:\/\/shop\.test\/midas, consent wall/);
  assert.ok(Agent.visibleAnswer(fallback).trim().length > 40);

  // The model can still write the final answer at the cap when asked.
  let atCap = 0;
  const final = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'Find 5 shops' }],
    tools: { run: async () => ({ ok: true, text: 'URL: https://shop.test/midas\nTitle: Midas\nVisible text:\nOil change $49.99' }) },
    maxSteps: 1, retryDelayMs: 0,
    chatImpl: async (ep, system, messages) => {
      const last = messages[messages.length - 1].content;
      if (String(last).startsWith('STEP BUDGET REACHED')) { atCap++; return 'Final answer at the cap: Midas oil change $49.99. Link: https://shop.test/midas'; }
      return openReply('https://shop.test/midas');
    },
  });
  assert.equal(atCap, 1);
  assert.match(final, /^Final answer at the cap: Midas oil change \$49\.99/);
  assert.ok(!final.startsWith(Agent.PARTIAL_PREFIX));
});

test('piece 61: provider error and empty reply never leave the run with no reply', async () => {
  let call = 0;
  const providerDown = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'Find shops' }],
    tools: { run: async () => ({ ok: true, text: 'URL: https://shop.test/a\nTitle: Shop A\nVisible text:\nOil change $49.99' }) },
    retryDelayMs: 0,
    chatImpl: async () => {
      call++;
      if (call === 1) return openReply('https://shop.test/a');
      throw new Models.ModelException('Gemini error 503: busy');
    },
  });
  assert.ok(providerDown.startsWith(Agent.PARTIAL_PREFIX));
  assert.match(Agent.visibleAnswer(providerDown), /^The model stopped answering \(.+\)/);
  assert.match(providerDown, /Oil change \$49\.99/);

  let call2 = 0;
  const emptyReply = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'Find shops' }],
    tools: { run: async () => ({ ok: true, text: 'URL: https://shop.test/b\nTitle: Shop B\nVisible text:\nBrakes $129.99' }) },
    retryDelayMs: 0,
    chatImpl: async () => {
      call2++;
      if (call2 === 1) return openReply('https://shop.test/b');
      return '   ';
    },
  });
  assert.match(Agent.visibleAnswer(emptyReply), /^The model stopped answering/);
  assert.match(emptyReply, /Brakes \$129\.99/);

  const blankFinal = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'hi' }],
    tools: { run: async () => { throw new Error('should not run a tool'); } },
    chatImpl: async () => JSON.stringify({ tool: 'final_answer', args: { text: '' } }),
  });
  assert.ok(Agent.visibleAnswer(blankFinal).trim().length > 10);
});

test('piece 61: plan_run sets helper and step budget, and final_answer is a clear finish signal', async () => {
  const dir = T();
  let spawned = 0;
  const runner = runnerFor(dir, {
    team: { spawn: async (from, depth, name) => { spawned++; return `Started helper '${name}'`; }, send: async () => 'sent', readInbox: async () => 'Inbox is empty.' },
  });
  const plan = await runner.run({ name: 'plan_run', args: { helpers: 1, steps: 7, summary: 'check three shops' } });
  assert.equal(plan.ok, true);
  assert.equal(runner.planSteps, 7);
  assert.match(plan.text, /1 helper attempt and 7 steps/);
  const first = await runner.run({ name: 'spawn_agent', args: { name: 'helper1', brief: 'check a shop' } });
  assert.equal(first.ok, true);
  const second = await runner.run({ name: 'spawn_agent', args: { name: 'helper2', brief: 'check a shop' } });
  assert.equal(second.ok, false);
  assert.match(second.text, /plan allows 1 helper attempt and/);
  assert.equal(spawned, 1);

  let ranTool = false;
  const out = await Agent.run({
    endpoints: [Endpoints.gemini('k')], system: 's', history: [{ role: 'user', content: 'Find shops' }],
    tools: { run: async () => { ranTool = true; return { ok: true, text: 'x' }; } },
    chatImpl: async () => JSON.stringify({ tool: 'final_answer', args: { text: 'Done.\n\n| Shop | Price |\n|---|---|\n| Midas | $49.99 |' } }),
  });
  assert.equal(ranTool, false);
  assert.match(out, /^\s*Done\.\n\n\| Shop \| Price \|/);
});

test('piece 61: person voice says cookie skip and helper trouble in plain words', () => {
  const wall = Consent.consentWallNote('https://shop.test/x');
  assert.equal(Steps.resultLine('open_url', false, wall), "That shop's site wanted a cookie accept, i skipped it.");
  assert.equal(Steps.resultNote({ name: 'open_url', args: { url: 'https://shop.test/x' } }, false, wall, {}), "that shop's site wanted a cookie accept, i skipped it");
  const partialNote = Steps.resultNote({ name: 'read_inbox', args: {} }, true, "From helper1: Helper 'helper1' returned a PARTIAL result (stopped early). Partial result: Midas $49.99", {});
  assert.match(partialNote, /stopped early, so i used what it already found/);
  assert.equal(Steps.stepLabel({ name: 'plan_run', args: { helpers: 3, steps: 12 } }), 'Planning the job: up to 3 helpers and 12 steps');
});
