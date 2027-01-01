#!/usr/bin/env node
// CHROMIUM=/tmp/chromium node demo/mix.cjs timeline.json /tmp/race.wav 36
// Each record's t is the time in the video. A frame's args begin with the
// elapsed time in the race. Include at least 2 s after finish for its tail.
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const rate = 48000;

function header(size) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(size + 36, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // linear PCM
  h.writeUInt16LE(2, 22); // stereo
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(size, 40);
  return h;
}

// Runs in a blank local Chromium page. Schedule the entire run against the
// captured clock, then let Web Audio do the actual mixing at sample precision.
async function render({ events, frames, rate }) {
  let time = 0;
  const offline = new OfflineAudioContext(2, frames, rate);
  Object.defineProperty(offline, 'currentTime', { configurable: true, get: () => time });
  window.AudioContext = function () { return offline; };
  const sound = window.WakeSound;
  if (!await sound.unlock() || sound.tap().ctx !== offline) throw Error('Offline audio unavailable');
  for (const event of events) {
    if (event.t >= frames / rate) break;
    time = event.t;
    sound[event.type](...(event.args || []));
  }
  delete offline.currentTime;
  const audio = await offline.startRendering();
  const left = audio.getChannelData(0), right = audio.getChannelData(1);
  const bytes = new Uint8Array(frames * 4), view = new DataView(bytes.buffer);
  let peak = 0;
  for (let i = 0; i < frames; ++i) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    view.setInt16(i * 4, Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), true);
    view.setInt16(i * 4 + 2, Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), true);
  }
  if (!Number.isFinite(peak)) throw Error('Invalid audio sample');
  // Base64 keeps the Playwright transfer compact. Each full chunk contains
  // a multiple of three bytes, so only the last one can contain padding.
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
  return { data: chunks.join(''), peak };
}

async function main() {
  const [input, output, seconds] = process.argv.slice(2);
  const frames = Math.round(Number(seconds) * rate);
  if (!input || !output || !Number.isSafeInteger(frames) || frames < 1 || frames * 4 > 0xffffffff - 36)
    throw Error('Usage: node demo/mix.cjs timeline.json out.wav durationSeconds');
  if (path.resolve(input) === path.resolve(output)) throw Error('Use a different output file');
  const events = JSON.parse(await fs.readFile(input, 'utf8'));
  const actions = new Set(['start', 'frame', 'gate', 'finish', 'count', 'menu', 'stop']);
  if (!Array.isArray(events)) throw Error('Expected a timeline array');
  events.forEach((e, i) => {
    if (!e || !Number.isFinite(e.t) || e.t < 0 || !actions.has(e.type) ||
        (e.args !== undefined && !Array.isArray(e.args))) throw Error('Invalid event at index ' + i);
  });
  events.sort((a, b) => a.t - b.t);
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM || undefined });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ path: path.resolve(__dirname, '../sound.js') });
    const { data, peak } = await page.evaluate(render, { events, frames, rate });
    const pcm = Buffer.from(data, 'base64');
    if (pcm.length !== frames * 4) throw Error('Incomplete audio transfer');
    await fs.writeFile(output, Buffer.concat([header(pcm.length), pcm]));
    console.log('%s • %d frames at 48 kHz stereo • peak %s', output, frames, peak.toFixed(4));
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
