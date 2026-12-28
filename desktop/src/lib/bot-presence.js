'use strict';
// Piece 59: shared bot contact rules. Mirrors BotPresenceRules in BotPresence.kt.
// Pure data only, so the renderer and tests use the same words.

const BotPresence = {
  WORKING: 'working',
  WAITING: 'waiting on you',
  PAUSED: 'paused',
  IDLE: 'idle',

  initials(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'R';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  },

  status(bot, waitingCount = 0, working = false) {
    const b = bot || {};
    const count = Math.max(0, Math.trunc(Number(waitingCount) || 0));
    if (b.paused) return { key: 'paused', label: 'Paused', waiting: 0 };
    if (count > 0) return { key: 'waiting', label: 'Waiting on you', waiting: count };
    if (working) return { key: 'working', label: 'Working', waiting: 0 };
    return { key: 'idle', label: 'Idle', waiting: 0 };
  },

  waitingFor(records, bot) {
    const list = Array.isArray(records) ? records : [];
    const b = bot || {};
    return list.filter((r) => r && (Number(r.botId) === Number(b.id) || String(r.botName || '') === String(b.name || ''))).length;
  },

  purpose(job) {
    const line = String(job || '').replace(/\s+/g, ' ').trim();
    return line || 'Here when you need help.';
  },
};

if (typeof module !== 'undefined' && module.exports) module.exports = BotPresence;
