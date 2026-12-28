'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
const approval = fs.readFileSync(path.join(root, 'src/renderer/approval.html'), 'utf8');

test('What\'s new card uses the shared constrained wrapper with pinned header, scroll body and actions', () => {
  assert.ok(html.includes('id="whatsNewWrap"'));
  assert.ok(html.includes('constrained-dialog-layer'));
  assert.ok(html.includes('constrained-dialog-card'));
  const close = html.indexOf('id="whatsNewClose"');
  const body = html.indexOf('id="whatsNewList"');
  const release = html.indexOf('id="whatsNewRelease"');
  assert.ok(close > 0 && body > close && release > body, 'Close in header, notes body, Full release action below');
  assert.ok(html.indexOf('id="whatsNewClose"') < html.indexOf('class="constrained-dialog-body whats-new-body"'));
  assert.ok(html.indexOf('class="constrained-dialog-body whats-new-body"') < html.indexOf('id="whatsNewRelease"'));
  assert.ok(html.includes('>Close</button>'));
  assert.ok(html.includes('>Full release</button>'));
  assert.ok(css.includes('.constrained-dialog-layer'));
  assert.ok(css.includes('max-height: calc(100vh - 24px)'));
  assert.ok(css.includes('.constrained-dialog-body'));
  assert.ok(css.includes('overflow-y: auto'));
  assert.ok(css.includes('scrollbar-width: thin'));
  assert.ok(css.includes('overflow-wrap: anywhere'));
  assert.ok(css.includes('.dialog-close-btn'));
  assert.ok(css.includes('min-width: 44px; min-height: 44px'));
  assert.ok(css.includes('.whats-new-wrap { top: 148px; max-height: calc(100vh - 160px); }'));
  assert.ok(css.includes('.whats-new-card { border-color: var(--step-stroke); max-height: calc(100vh - 160px);'));
});

test('update failure card uses the same constrained wrapper and keeps actions outside the scrolling body', () => {
  const scroll = html.indexOf('id="updateBody"');
  const error = html.indexOf('id="updateError"');
  const actions = html.indexOf('id="updateActions"');
  assert.ok(scroll > 0 && error > scroll && actions > error);
  assert.ok(html.indexOf('id="updateBtn"') > actions);
  assert.ok(css.includes('.update-card { margin-top: 0; border-color: var(--accent-top);'));
  assert.ok(css.includes('max-height: calc(100vh - 22px)'));
});

test('desktop approval window fits and scrolls its body without moving the buttons off screen', () => {
  assert.ok(approval.includes('class="approval-shell"'));
  assert.ok(approval.includes('class="approval-head"'));
  assert.ok(approval.includes('class="approval-body"'));
  const body = approval.indexOf('class="approval-body"');
  const actions = approval.indexOf('class="actions approval-actions"');
  const approve = approval.indexOf('id="approveBtn"');
  assert.ok(body > 0 && actions > body && approve > actions);
  assert.ok(approval.includes('overflow: hidden'));
  assert.ok(approval.includes('overflow-y: auto'));
  assert.ok(approval.includes('overflow-wrap: anywhere'));
});

test('skill sheet and cards guard against long unbroken lines', () => {
  assert.ok(css.includes('.skill-sheet {'));
  assert.ok(css.includes('max-height: calc(100vh - 12px); overflow-y: auto'));
  assert.ok(css.includes('.card { overflow-wrap: anywhere; word-break: break-word; }'));
});
