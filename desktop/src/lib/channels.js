'use strict';
// Piece 85: channels. Same rules as Channel.kt on the phone.

const DEFAULT_ID = 1;
const DEFAULT_NAME = 'Main';
const MAX_NAME = 40;
const MAX_ABOUT = 600;
const VISIBILITY_LINE = "In this channel, bots see only this channel's chats, memory and about text. Facts from other channels stay hidden.";
const ABL_OFF = 'Channels are off in Abliterated mode. Nothing is read or written.';
const SYNC_NOTE = 'Channels stay on this device. Sync carries only the Main channel for now.';
const EMPTY = 'No channels yet.';

const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
const cleanName = (value) => clean(value).slice(0, MAX_NAME);
const cleanAbout = (value) => clean(value).slice(0, MAX_ABOUT);

function normalizeChannel(ch) {
  const c = ch && typeof ch === 'object' ? ch : {};
  const id = Number(c.id) || 0;
  if (id <= 0) return null;
  const now = Number(c.createdAt) || 0;
  return {
    id,
    name: cleanName(c.name) || DEFAULT_NAME,
    instructions: cleanAbout(c.instructions),
    createdAt: now,
    updatedAt: Number(c.updatedAt) || now,
    lastUsedAt: Number(c.lastUsedAt) || 0,
  };
}

function normalizeList(list, now = Date.now()) {
  const rows = (Array.isArray(list) ? list : []).map(normalizeChannel).filter(Boolean);
  if (!rows.some((c) => c.id === DEFAULT_ID)) {
    rows.unshift({ id: DEFAULT_ID, name: DEFAULT_NAME, instructions: '', createdAt: now, updatedAt: now, lastUsedAt: 0 });
  }
  const seen = new Set();
  return rows.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
}

function validateName(name, existing, excludeId = -1) {
  const value = cleanName(name);
  if (!value) return 'A channel needs a name.';
  if (value.toLowerCase() === 'abliterated') return 'That name is reserved.';
  if ((existing || []).some((c) => Number(c.id) !== Number(excludeId) && String(c.name || '').toLowerCase() === value.toLowerCase())) {
    return 'A channel with that name already exists.';
  }
  return '';
}

function recentFirst(list) {
  return (Array.isArray(list) ? list : []).slice().sort((a, b) => {
    const ra = Number(a.lastUsedAt) > 0 ? 1 : 0;
    const rb = Number(b.lastUsedAt) > 0 ? 1 : 0;
    if (ra !== rb) return rb - ra;
    if (Number(b.lastUsedAt) !== Number(a.lastUsedAt)) return Number(b.lastUsedAt) - Number(a.lastUsedAt);
    if (Number(a.createdAt) !== Number(b.createdAt)) return Number(a.createdAt) - Number(b.createdAt);
    return Number(a.id) - Number(b.id);
  });
}

function aboutLine(ch) {
  const about = cleanAbout(ch && ch.instructions);
  return about || 'No about text yet.';
}

function promptBlock(ch) {
  const c = ch && typeof ch === 'object' ? ch : { name: DEFAULT_NAME, instructions: '' };
  const name = cleanName(c.name) || DEFAULT_NAME;
  const about = cleanAbout(c.instructions);
  return `About this channel (${name}):${about ? ' ' + about : ' no extra about text yet.'}\nYou only see memory, chats and notes from the "${name}" channel. Facts from other channels stay hidden.`;
}

function idFromEntry(entryId) {
  const s = String(entryId || '');
  if (!s.startsWith('channel:')) return null;
  const id = Number(s.slice(8));
  return Number.isFinite(id) && id > 0 ? id : null;
}

module.exports = {
  DEFAULT_ID, DEFAULT_NAME, MAX_NAME, MAX_ABOUT, VISIBILITY_LINE, ABL_OFF, SYNC_NOTE, EMPTY,
  cleanName, cleanAbout, normalizeChannel, normalizeList, validateName, recentFirst, aboutLine, promptBlock, idFromEntry,
};
