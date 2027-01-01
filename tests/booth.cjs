'use strict';

// Start a static server at the repo root and run with Node + Playwright.
// BOOTH_URL overrides the server URL. CHROMIUM overrides Playwright's browser.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const url = new URL(process.env.BOOTH_URL || 'http://127.0.0.1:8818/');

// Only step the presentation clock. Browser events, storage, the service
// worker and messages between real tabs run untouched on the browser clock.
function manualFrames() {
  let now = 1000, id = 0;
  const callbacks = new Map();
  performance.now = () => now;
  window.requestAnimationFrame = fn => { callbacks.set(++id, fn); return id; };
  window.cancelAnimationFrame = key => callbacks.delete(key);
  window.stepFrames = (ms, interval) => {
    while (ms > 0) {
      const delta = Math.min(ms, interval);
      now += delta;
      ms -= delta;
      const queue = [...callbacks.values()];
      callbacks.clear();
      for (const fn of queue) fn(now);
    }
  };
}

const step = (page, ms, interval = 1000) =>
  page.evaluate(([ms, interval]) => window.stepFrames(ms, interval), [ms, interval]);
const read = page => page.evaluate(() => window.WakeStore.read());
const content = async (page, id) => (await page.locator('#' + id).textContent()).replace(/\s+/g, ' ').trim();
const view = async (page, expected) => assert.equal(await page.locator('#app').getAttribute('data-view'), expected);
const click = (page, id) => page.locator('#' + id).click();
async function waitText(page, id, part) {
  try {
    await page.waitForFunction(([key, value]) =>
      document.getElementById(key).textContent.replace(/\s+/g, ' ').includes(value),
    [id, part], { polling: 20, timeout: 4000 });
  } catch (error) {
    throw new Error('Expected #' + id + ' to include ' + part + ', got ' + await content(page, id), { cause: error });
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM || undefined });
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 760 } });
    context.setDefaultTimeout(7000);
    await context.addInitScript(manualFrames);
    const errors = [];
    context.on('page', tab => tab.on('pageerror', e => errors.push(e.message)));
    context.on('request', req => {
      if (new URL(req.url()).origin !== url.origin) errors.push('Unexpected request ' + req.url());
    });
    context.on('response', res => {
      if (res.status() >= 400) errors.push(res.status() + ' ' + res.url());
    });
    const pilot = await context.newPage();
    await pilot.goto(url.href);
    await view(pilot, 'home');
    await pilot.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { polling: 40 });
    const [wall] = await Promise.all([context.waitForEvent('page'), click(pilot, 'spectate')]);
    await wall.waitForLoadState('load');
    await view(wall, 'live');
    await step(wall, 20);
    await waitText(wall, 'signal', 'Pacer');
    await pilot.bringToFront();
    assert.equal((await read(pilot)).runs, 0);

    async function launch(button, opponent) {
      if (button) await click(pilot, button);
      else await pilot.keyboard.press('Space');
      await view(pilot, 'count');
      assert.equal(await content(pilot, 'enemy'), opponent);
      await step(pilot, 2400, 800);
      await view(pilot, 'race');
      await waitText(wall, 'liveHeading', 'vs ' + opponent);
    }

    // Opening the second display must leave Space available to the pilot.
    await pilot.keyboard.down('Space');
    await view(pilot, 'count');
    await step(pilot, 2400, 800);
    await step(pilot, 3000);
    await view(pilot, 'race');
    assert.match(await content(pilot, 'action'), /CLIMB/);
    await pilot.keyboard.up('Space');
    await pilot.keyboard.press('p');
    await view(pilot, 'paused');
    await waitText(wall, 'signal', 'Paused');
    await step(pilot, 3000);
    await click(pilot, 'resume');
    await step(pilot, 1200, 400);
    await view(pilot, 'race');
    assert.equal(await content(pilot, 'time'), '27.0');
    await click(pilot, 'pauseFlight');
    await click(pilot, 'abandon');
    await view(pilot, 'home');
    await waitText(wall, 'signal', 'Pacer');
    await pilot.mouse.move(890, 315);
    await pilot.mouse.down();
    await step(pilot, 3000);
    await view(pilot, 'race');
    assert.match(await content(pilot, 'action'), /CLIMB/);
    await pilot.mouse.up();
    await pilot.keyboard.press('Escape');
    await step(pilot, 20000);
    await view(pilot, 'home');
    await launch(null, 'PACER');
    await step(pilot, 30000);
    await view(pilot, 'home');
    assert.equal((await read(pilot)).runs, 0);
    console.log('PASS  Pause / resume, explicit abandon and unattended flight leave no records.');

    // Fly the same input pattern twice through different real controls.
    // If replay is exact, all 15 split scores must match and both planes tie.
    async function duel(pointer, opponent) {
      await wall.evaluate(() => {
        window.receivedTicks = [];
        window.stopObserving = window.WakeStore.listen(frame => {
          if (frame.type === 'pilot' && frame.mode === 'race') window.receivedTicks.push(frame.tick);
        });
      });
      await launch(pointer ? 'again' : null, opponent);
      const name = pointer ? 'MANTA 002' : 'FOX 001';
      await waitText(wall, 'liveHeading', name + ' vs ' + opponent);
      if (pointer) await pilot.mouse.move(420, 400);
      for (let i = 0; i < 30; i++) {
        const action = i % 2 ? 'up' : 'down';
        if (pointer) await pilot.mouse[action]();
        else await pilot.keyboard[action]('Space');
        await step(pilot, 1000, 100);
        if (i === 12) {
          await waitText(wall, 'signal', '17.0 s');
          await step(wall, 30);
          const [score, rival] = await Promise.all([content(pilot, 'points'), content(pilot, 'opoints')]);
          assert.ok((await content(wall, 'raceTicker')).startsWith(score + ' / ' + rival + ' '));
          const gate = (await content(pilot, 'gateCount')).split(' ')[0];
          assert.match(await content(wall, 'liveCompare'), new RegExp('^Gate ' + gate + ' of 15'));
        }
      }
      await view(pilot, 'result');
      await waitText(wall, 'signal', 'Finish');
      const ticks = await wall.evaluate(() => { window.stopObserving(); return window.receivedTicks; });
      assert.deepEqual(ticks, Array.from({ length: 300 }, (_, i) => i * 12));
      const board = await read(pilot);
      assert.ok(board.persistent);
      assert.equal(board.last.name, name);
      assert.equal(board.runs, pointer ? 2 : 1);
      assert.deepEqual(board.last.trace, Array.from({ length: 30 }, (_, i) => 120 * i));
      assert.ok(board.last.score > 0);
      assert.equal(await content(pilot, 'total'), board.last.score.toLocaleString('en-US'));
      assert.equal(await wall.locator('#wallRows .scoreRow').count(), board.runs);
      assert.deepEqual(await read(wall), board);
      return board;
    }

    const first = await duel(false, 'PACER');
    const gate = (await content(pilot, 'review')).match(/gate (\d+)/i)[1];
    await click(pilot, 'review');
    await step(pilot, 2000);
    await view(pilot, 'replay');
    assert.ok((await content(pilot, 'replayTitle')).startsWith('Gate ' + gate));
    await pilot.keyboard.press('Escape');
    await view(pilot, 'result');
    await click(pilot, 'review');
    await step(pilot, 5400);
    await view(pilot, 'result');
    assert.deepEqual(await read(pilot), first);
    const second = await duel(true, first.last.name);
    assert.deepEqual(second.last.splits, first.last.splits);
    assert.equal(await content(pilot, 'headline'), 'Dead heat');
    assert.equal(await content(pilot, 'difference'), 'TIED');
    console.log('PASS  Two-tab live race, 10 Hz frames, finish, replay and exact keyboard/pointer rematch.');

    await context.setOffline(true);
    async function reloadOffline(page, mode) {
      const response = await page.reload({ waitUntil: 'load' });
      assert.ok(response.ok() && response.fromServiceWorker(), 'Navigation must come from the service worker');
      await view(page, mode);
      assert.equal(await page.evaluate(() => navigator.onLine), false);
      assert.deepEqual(await read(page), second);
    }
    await reloadOffline(pilot, 'home');
    await reloadOffline(wall, 'live');
    const offlineAssets = await pilot.evaluate(async () => {
      const items = ['hero.png', 'sky.png', 'mark.svg'];
      await Promise.all(items.map(src => {
        const image = new Image();
        image.src = './assets/' + src;
        return image.decode();
      }));
      await document.fonts.ready;
      return Array.from(document.fonts, font => font.status);
    });
    assert.ok(offlineAssets.includes('loaded') && !offlineAssets.includes('error'));
    await waitText(wall, 'liveHeading', second.last.name);
    assert.match(await content(pilot, 'pitch'), /MANTA 002/);
    await pilot.bringToFront();
    await launch('launch', second.last.name);
    await pilot.keyboard.down('Space');
    await step(pilot, 4000);
    await pilot.keyboard.up('Space');
    await waitText(wall, 'signal', '26.0 s');
    await reloadOffline(wall, 'live');
    await waitText(wall, 'liveHeading', 'ACE 003 vs MANTA 002');
    await waitText(wall, 'signal', '26.0 s');
    await pilot.keyboard.press('Escape');
    await click(pilot, 'abandon');
    await waitText(wall, 'signal', 'Replay');
    assert.deepEqual(await read(pilot), second);
    console.log('PASS  Offline service-worker reload on both screens, mid-race rejoin, saved ghost intact.');

    let last = second.last;
    for (let n = 3; n <= 12; n++) {
      await launch(n === 3 ? 'launch' : 'again', last.name);
      await pilot.keyboard.down('ArrowUp');
      await step(pilot, 500);
      await pilot.keyboard.up('ArrowUp');
      await step(pilot, 29500);
      await view(pilot, 'result');
      const board = await read(pilot);
      assert.equal(board.runs, n);
      assert.equal(board.best.length, Math.min(n, 10));
      assert.notEqual(board.last.id, last.id);
      last = board.last;
    }
    await waitText(wall, 'liveCourse', '12 flights');
    await step(pilot, 16000);
    await view(pilot, 'home');
    await waitText(wall, 'liveHeading', last.name);
    await click(pilot, 'ranks');
    const names = page => page.locator('.scoreRow span').allTextContents();
    const expected = (await read(pilot)).best.map(row => row.name);
    assert.equal(expected.length, 10);
    assert.deepEqual(await names(pilot), expected);
    assert.deepEqual(await names(wall), expected);
    await step(pilot, 25000);
    await view(pilot, 'home');
    assert.deepEqual(errors, []);
    console.log('PASS  12 flights, daily top ten, home reset and leaderboard timeout, no page errors.');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
