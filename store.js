// Local cabinet records and a same-origin, live-only spectator bus.
(function (win) {
  'use strict';

  const HISTORY = 'wakecut:history:v1';
  const LIVE = 'wakecut:live:v1';
  const DAY_MS = 86400000;
  const GATES = 15;
  const TICKS = 3600;
  const LIMIT = 10;
  const MAX_HISTORY = 4000000;
  const pad = n => String(n).padStart(2, '0');
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_.:-]{1,96}$/.test(id);
  const uint = n => Number.isSafeInteger(n) && n >= 0;

  function day() {
    const now = new Date();
    return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  }

  // Treat the local calendar label as a UTC date for arithmetic only. This
  // keeps course changes at local midnight even across daylight saving time.
  function dayNumber(label) {
    if (typeof label !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(label)) return NaN;
    const date = new Date(label + 'T00:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === label
      ? +date / DAY_MS : NaN;
  }

  function courseIndex(label = day()) {
    const n = dayNumber(label);
    return Number.isFinite(n) ? ((n + 4) % 7 + 7) % 7 : 0;
  }

  function cleanRun(run, label, replay) {
    if (!run || run.day !== label || !validId(run.id) ||
        typeof run.name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 -]{0,23}$/.test(run.name)) return null;
    const { id, name, score, perfect, hits, combo, splits, trace } = run;
    if (![score, perfect, hits, combo].every(uint) || hits > GATES ||
        perfect > hits || combo > hits || !Array.isArray(splits) || splits.length !== GATES) return null;
    let prev = 0, scored = 0, centers = 0;
    for (const split of splits) {
      if (!uint(split) || split < prev || split - prev > 1000) return null;
      if (split > prev) scored++;
      if (split - prev === 1000) centers++;
      prev = split;
    }
    if (prev !== score || scored !== hits || centers !== perfect) return null;
    const copy = { id, day: label, name, score, perfect, hits, combo, splits: [...splits] };
    if (replay) {
      if (!Array.isArray(trace)) return null;
      let tick = -1;
      for (const t of trace) {
        if (!uint(t) || t >= TICKS || t < tick) return null;
        tick = t;
      }
      copy.trace = [...trace];
    }
    return copy;
  }

  // Stable sorting keeps the first finisher ahead on an exact tie.
  function compare(a, b) {
    return b.score - a.score || b.perfect - a.perfect || b.hits - a.hits || b.combo - a.combo;
  }

  function append(book, run) {
    book.ids.push(run.id);
    book.last = run;
    book.best.push(cleanRun(run, run.day, false));
    book.best.sort(compare).splice(LIMIT);
  }

  function empty() {
    return { ids: [], best: [], last: null };
  }

  function decode(raw) {
    const data = {};
    if (!raw || raw.length > MAX_HISTORY) return data;
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return data; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return data;
    for (const [label, book] of Object.entries(parsed)) {
      if (!Number.isFinite(dayNumber(label)) || !book || !Array.isArray(book.ids) ||
          !book.ids.length || !book.ids.every(validId) || !Array.isArray(book.best) ||
          book.best.length !== Math.min(book.ids.length, LIMIT)) continue;
      const last = cleanRun(book.last, label, true);
      const ids = new Set(book.ids);
      if (!last || !ids.has(last.id) || ids.size !== book.ids.length) continue;
      const best = book.best.map(run => cleanRun(run, label, false));
      if (!best.every(run => run && ids.delete(run.id))) continue;
      // The last run is authoritative for its own score and split times.
      const rows = best.filter(run => run.id !== last.id);
      rows.push(cleanRun(last, label, false));
      rows.sort(compare).splice(LIMIT);
      data[label] = { ids: book.ids, best: rows, last };
    }
    prune(data);
    return data;
  }

  // Anchor retention to the newest played course, not a 7 x 24 hour timer.
  function prune(data) {
    const labels = Object.keys(data).sort();
    if (!labels.length) return;
    const first = dayNumber(labels[labels.length - 1]) - 6;
    for (const key of labels) if (dayNumber(key) < first) delete data[key];
  }

  // Keep a compact ledger of failed writes. A temporarily locked storage
  // area can recover without erasing runs saved by a second tab meanwhile.
  let books = {};
  let pending = {};
  let knownRaw;
  function refresh() {
    let raw;
    try { raw = win.localStorage.getItem(HISTORY); } catch { return false; }
    if (raw !== knownRaw) {
      books = decode(raw);
      knownRaw = raw;
      for (const [key, local] of Object.entries(pending)) {
        const book = books[key] || (books[key] = empty());
        const seen = new Set(book.ids);
        book.ids = book.ids.concat(local.ids.filter(id => !seen.has(id)));
        if (!seen.has(local.last.id)) book.last = local.last;
        book.best.push(...local.best.filter(run => !seen.has(run.id)));
        book.best.sort(compare).splice(LIMIT);
      }
      prune(books);
    }
    return true;
  }

  function snapshot(label, available) {
    const book = books[label] || empty();
    return {
      runs: book.ids.length,
      best: book.best.map(row => cleanRun(row, label, false)),
      last: cleanRun(book.last, label, true),
      persistent: available && Object.keys(pending).length === 0
    };
  }

  function read(label = day()) {
    const available = refresh();
    return snapshot(Number.isFinite(dayNumber(label)) ? label : day(), available);
  }

  function save(input) {
    const available = refresh();
    const label = input && input.day;
    const validDay = Number.isFinite(dayNumber(label));
    const run = validDay && cleanRun(input, label, true);
    if (!run) return { ...snapshot(validDay ? label : day(), available), rank: null };
    const book = books[label] || (books[label] = empty());
    if (!book.ids.includes(run.id)) {
      append(book, run);
      append(pending[label] || (pending[label] = empty()), run);
      prune(books);
      for (const key of Object.keys(pending)) if (!books[key]) delete pending[key];
    }
    if (available && Object.keys(pending).length) {
      try {
        const raw = JSON.stringify(books);
        if (raw.length > MAX_HISTORY) throw new RangeError('History limit');
        win.localStorage.setItem(HISTORY, raw);
        knownRaw = raw;
        pending = {};
      } catch { /* The in-memory ledger is still playable. Retry on the next finish. */ }
    }
    const result = snapshot(label, available);
    result.rank = result.best.findIndex(row => row.id === run.id) + 1 || null;
    return result;
  }

  const listeners = new Set();
  let channel;
  function deliver(raw) {
    if (typeof raw !== 'string' || raw.length > 262144) return;
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (!message || typeof message !== 'object' || Array.isArray(message)) return;
    for (const callback of listeners) callback(message);
  }

  function connect() {
    if (channel !== undefined) return channel;
    try {
      channel = new win.BroadcastChannel(LIVE);
      channel.onmessage = event => deliver(event.data);
    } catch { channel = null; }
    return channel;
  }

  function storageEvent(event) {
    if (event.key === LIVE && event.newValue) deliver(event.newValue);
  }

  function listen(callback) {
    if (typeof callback !== 'function') return () => {};
    connect();
    if (!listeners.size) win.addEventListener('storage', storageEvent);
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
      if (!listeners.size) win.removeEventListener('storage', storageEvent);
    };
  }

  function send(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
    let raw;
    try { raw = JSON.stringify(message); } catch { return false; }
    if (!raw || raw.length > 262144) return false;
    if (connect()) {
      try { channel.postMessage(raw); return true; } catch { channel = null; }
    }
    try {
      // Clear each frame immediately. This also lets two identical frames
      // generate distinct storage events without timers or random tokens.
      win.localStorage.setItem(LIVE, raw);
      win.localStorage.removeItem(LIVE);
      return true;
    } catch { return false; }
  }

  win.WakeStore = Object.freeze({ day, courseIndex, read, save, send, listen });
})(window);
