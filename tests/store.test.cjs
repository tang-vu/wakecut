'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = new vm.Script(fs.readFileSync(path.join(__dirname, '..', 'store.js'), 'utf8'));
const today = '2027-01-01';
const plain = value => JSON.parse(JSON.stringify(value));

// Every tab has its own JS realm and permissions. Storage and channels are
// shared, but the sender never receives its own storage event or message.
function origin() {
  const data = new Map(), tabs = new Set(), channels = new Set();
  let writes = 0;
  function open(flags = {}) {
    const callbacks = new Set();
    function notify(key, newValue) {
      for (const other of tabs) if (other !== callbacks) {
        for (const cb of other) cb({ key, newValue });
      }
    }
    tabs.add(callbacks);
    const storage = {
      getItem(key) {
        if (flags.readError) throw new Error('locked');
        return data.get(key) ?? null;
      },
      setItem(key, value) {
        if (flags.quota) throw new Error('quota');
        writes++;
        if (data.get(key) !== value) {
          data.set(key, value);
          notify(key, value);
        }
      },
      removeItem(key) {
        if (data.delete(key)) notify(key, null);
      }
    };
    const window = {
      get localStorage() {
        if (flags.denied) throw new Error('denied');
        return storage;
      },
      addEventListener(event, cb) { if (event === 'storage') callbacks.add(cb); },
      removeEventListener(event, cb) { if (event === 'storage') callbacks.delete(cb); },
      BroadcastChannel: class {
        constructor(name) {
          if (flags.noChannel) throw new Error('unavailable');
          this.name = name;
          channels.add(this);
        }
        postMessage(data) {
          if (flags.sendError) throw new Error('channel closed');
          for (const peer of channels) {
            if (peer !== this && peer.name === this.name) peer.onmessage({ data });
          }
        }
      }
    };
    const clock = class extends Date {
      constructor(...args) { super(...(args.length ? args : [2027, 0, 1, 0, 1])); }
    };
    source.runInNewContext({ window, Date: clock });
    return window.WakeStore;
  }
  return { data, open, writes: () => writes };
}

function run(id, points = 500, day = today) {
  return {
    id: String(id), name: 'FOX 042', day, score: points * 15,
    hits: points ? 15 : 0, perfect: points === 1000 ? 15 : 0, combo: points ? 15 : 0,
    trace: [0, 40, 3599], splits: Array.from({ length: 15 }, (_, i) => points * (i + 1))
  };
}

test('course rotates once per local day through leap day and New Year', () => {
  const store = origin().open();
  assert.equal(store.day(), today);
  assert.equal(store.courseIndex(), 5);
  assert.equal(store.courseIndex('2026-12-31'), 4);
  const week = ['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01',
    '2028-03-02', '2028-03-03', '2028-03-04'];
  assert.deepEqual(week.map(store.courseIndex), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(store.courseIndex('2028-03-05'), 0);
});

test('500 pilots, reloads, duplicate finishes, full replay and a bounded leaderboard', () => {
  const env = origin();
  let store = env.open();
  for (let i = 1; i <= 500; i++) {
    if (i % 50 === 0) store = env.open();
    const pilot = run(i, 800 - i);
    if (i === 500) pilot.trace = Array.from({ length: 3600 }, (_, t) => t);
    const board = store.save(pilot);
    assert.equal(board.runs, i);
    assert.equal(board.rank, i <= 10 ? i : null);
    assert.equal(board.best.length, Math.min(i, 10));
    assert.equal(board.persistent, true);
    assert.deepEqual(plain(board.last), pilot);
  }
  store = env.open();
  const board = store.save(run(123, 1000)); // Outside the top ten, still a duplicate.
  assert.equal(board.runs, 500);
  assert.equal(board.rank, null);
  assert.deepEqual(Array.from(board.best, row => row.id), '1 2 3 4 5 6 7 8 9 10'.split(' '));
  assert.equal(board.last.id, '500');
  assert.equal(board.last.trace.length, 3600);
  assert.equal(env.writes(), 500);
  assert.ok([...env.data.values()][0].length < 30000);
});

test('exact ties preserve arrival order, replays and summaries are independent copies', () => {
  const env = origin(), store = env.open();
  const original = { ...run('a'), contact: 'unwanted', trace: [] };
  const state = store.save(original);
  original.splits[0] = 0;
  state.last.trace.push(99);
  state.best[0].splits.length = 0;
  assert.deepEqual(plain(store.read().last), { ...run('a'), trace: [] });
  assert.equal(store.read().best[0].splits.length, 15);
  assert.equal(store.save(run('b')).rank, 2);
  assert.equal(store.save(run('c', 1000)).rank, 1);
  assert.equal(env.open().save(run('a')).rank, 2);
  assert.ok(![...env.data.values()][0].includes('unwanted'));
});

test('the next pilot can replay every saved course exactly after a reload', () => {
  const env = origin(), store = env.open(), window = {};
  for (const file of ['physics.js', 'course.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    vm.runInNewContext(source, { window });
  }
  const { WakePhysics, WAKE_COURSES } = window;
  assert.equal(WAKE_COURSES.length, 7);
  for (let i = 1; i <= 7; i++) {
    const date = '2027-01-0' + i;
    const { gates } = WAKE_COURSES[store.courseIndex(date)];
    const flight = WakePhysics.fly(gates, plane => (plane.tick + i) % 160 < 80);
    const { score, perfect, hits, best, trace, splits } = flight;
    const result = store.save({ id: 'pilot-' + i, day: date, name: 'FOX 042',
      score, perfect, hits, combo: best, trace, splits });
    assert.equal(result.rank, 1);
    const replay = WakePhysics.replay(gates, env.open().read(date).last.trace);
    assert.deepEqual(replay.splits, flight.splits);
    assert.deepEqual(replay.path, flight.path);
  }
});

test('newest seven calendar days survive midnight, a clock rollback and gaps', () => {
  const env = origin(), store = env.open();
  store.save(run('old', 500, '2026-12-25'));
  store.save(run('retained', 500, '2026-12-26'));
  store.save(run('first'));
  store.save(run('late', 500, '2026-12-31'));
  assert.equal(store.read('2026-12-25').runs, 0);
  assert.equal(store.read('2026-12-26').runs, 1);
  assert.equal(env.open().read(today).runs, 1);
  store.save(run('next', 500, '2027-01-08'));
  assert.equal(store.read().runs, 0);
  assert.equal(env.open().read('2027-01-08').last.id, 'next');
});

test('invalid input, corrupt JSON and damaged days do not contaminate good results', () => {
  const env = origin(), store = env.open();
  for (const patch of [
    { id: '' }, { day: '2027-02-29' }, { name: '<script>' }, { name: 'a@b.co' },
    { score: 7501 }, { hits: 16 }, { combo: 99 }, { perfect: NaN }, { splits: [] },
    { hits: 0, combo: 0 }, { perfect: 10 },
    { trace: [3600] }, { trace: [14, 13] }, { trace: [1.2] }, { trace: [-1] },
    { trace: Array(2) }, { splits: [1001, ...run('x').splits.slice(1)] }
  ]) assert.equal(store.save({ ...run('x'), ...patch }).rank, null);
  assert.equal(store.save(null).runs, 0);
  assert.equal(store.read('__proto__').runs, 0);
  assert.equal(env.writes(), 0);
  store.save(run('x'));
  store.save(run('y', 600, '2026-12-31'));
  const [key] = env.data.keys();
  const data = JSON.parse(env.data.get(key));
  data[today].last.trace = [99999];
  env.data.set(key, JSON.stringify(data));
  assert.equal(store.read().runs, 0);
  assert.equal(store.read('2026-12-31').last.id, 'y');
  env.data.set(key, '{');
  assert.equal(env.open().read().runs, 0);
  assert.equal(store.save(run('z')).runs, 1);
});

test('temporary storage failure survives other-tab updates and recovery without double counts', () => {
  const env = origin(), flags = {}, a = env.open(flags), b = env.open();
  a.save(run('a'));
  flags.quota = true;
  assert.equal(a.save(run('b', 700)).persistent, false);
  assert.equal(a.read().runs, 2);
  assert.equal(b.read().runs, 1);
  b.save(run('c', 800));
  assert.equal(a.read().runs, 3);
  flags.quota = false;
  const recovered = a.save(run('b', 700));
  assert.equal(recovered.persistent, true);
  assert.equal(recovered.rank, 2);
  assert.equal(b.read().runs, 3);
  flags.readError = true;
  assert.equal(a.save(run('d')).persistent, false);
  assert.equal(a.read().runs, 4);
  flags.readError = false;
  a.save(run('e'));
  assert.equal(env.open().read().runs, 5);
});

test('spectator bus sends repeated frames live, unsubscribes, and never writes scores', () => {
  for (const flags of [{}, { noChannel: true }, { sendError: true }]) {
    const env = origin(), a = env.open(flags), b = env.open(flags);
    const frames = [];
    const stop = b.listen(frame => frames.push(frame));
    const original = { type: 'frame', y: 0.5, splits: [500] };
    for (let i = 0; i < 300; i++) assert.equal(a.send(original), true);
    stop();
    a.send(original);
    original.y = 0;
    assert.equal(frames.length, 300);
    assert.equal(frames[0].y, 0.5);
    assert.equal(env.writes(), flags.noChannel || flags.sendError ? 301 : 0);
    assert.equal(env.data.size, 0);
    assert.equal(a.send(null), false);
  }
});

test('a locked-down browser can still host a full local session', () => {
  const store = origin().open({ denied: true, noChannel: true });
  assert.equal(store.read().persistent, false);
  store.save(run('low', 0));
  assert.equal(store.save(run('high', 1000)).rank, 1);
  assert.equal(store.read().runs, 2);
  assert.equal(store.send({ type: 'frame' }), false);
});
