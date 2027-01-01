// WAKECUT • original procedural score, turbine model and arcade cues.
// Everything runs on the Web Audio clock. No samples, timers or network calls.
(function () {
  'use strict';

  const beat = 60 / 128, step = beat / 4; // exactly 16 measures in 30 seconds
  const hz = n => 440 * Math.pow(2, (n - 69) / 12);
  const clamp = n => Math.min(1, Math.max(0, n));
  let ctx, output, mix, noise, bright, warm, room, race;
  let enabled = true;

  function gain(value, to) {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }

  function filter(type, freq, q, to) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(to);
    return f;
  }

  function pan(x, to) {
    if (!x || !ctx.createStereoPanner) return to;
    const p = ctx.createStereoPanner();
    p.pan.value = x;
    p.connect(to);
    return p;
  }

  function init() {
    room = race = null;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    ctx = new Audio({ latencyHint: 'interactive' });
    output = gain(enabled ? 0.86 : 0, ctx.destination);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 7;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.105;
    limiter.connect(output);
    mix = filter('highpass', 30, 0.707, limiter);
    const wave = a => ctx.createPeriodicWave(new Float32Array(a.length), new Float32Array(a));
    bright = wave([0, 1, 0.32, 0.18, 0.075, 0.1, 0.03, 0.05]);
    warm = wave([0, 1, 0.21, 0.32, 0.13, 0.09, 0.035]);
    // Seeded four-second ribbon of air shared by the jet, drums and transients.
    noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 117731;
    for (let i = 0; i < data.length; ++i) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = seed / 2147483648 - 1;
    }
    return true;
  }

  // Call from a pointer or key gesture. Repeated calls also recover iOS audio.
  function unlock() {
    try {
      if ((!ctx || ctx.state === 'closed') && !init()) return Promise.resolve(false);
      if (ctx.state !== 'running' && !ctx.startRendering) {
        return ctx.resume().then(() => true, () => false);
      }
      return Promise.resolve(true);
    } catch (_) {
      ctx = null;
      return Promise.resolve(false);
    }
  }

  function ready() {
    if (!enabled || !ctx || ctx.state === 'closed') return false;
    if (!room) {
      const dry = gain(1, mix);
      // A single filtered dotted eighth, with no feedback loop left at pause.
      const echo = ctx.createDelay(1);
      echo.delayTime.value = beat * 0.75;
      echo.connect(filter('lowpass', 3300, 0.7, pan(-0.25, gain(0.19, dry))));
      const keys = gain(1, dry);
      keys.connect(echo);
      room = { dry, keys, voices: new Map(), retired: false };
    }
    return true;
  }

  function play(source, to, when, length, offset = 0) {
    const group = room;
    source.connect(to);
    group.voices.set(source, when + length);
    source.onended = () => {
      group.voices.delete(source);
      source.disconnect();
      if (group.retired && !group.voices.size) group.dry.disconnect();
    };
    if (source.buffer) source.start(when, offset);
    else source.start(when);
    source.stop(when + length);
    return source;
  }

  // Fade and retire all playing and queued sources, including the engine.
  // The post-master output stays connected for recording across runs.
  function stop() {
    race = null;
    if (!room) return;
    const group = room;
    room = null;
    if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    group.retired = true;
    group.dry.gain.setValueAtTime(1, now);
    group.dry.gain.linearRampToValueAtTime(0, now + 0.023);
    // A second stop() replaces the scheduled end. Never extend a short voice
    // while rendering a whole run in one pass on an OfflineAudioContext.
    for (const [source, end] of group.voices) {
      if (end > now + 0.025) source.stop(now + 0.025);
    }
    if (!group.voices.size) group.dry.disconnect();
  }

  // A setting may be applied before unlock. Muting also stops the sequencer.
  function enable(on) {
    enabled = !!on;
    if (!enabled) stop();
    if (ctx && ctx.state !== 'closed')
      output.gain.setTargetAtTime(enabled ? 0.86 : 0, ctx.currentTime, 0.006);
  }

  function envelope(at, length, volume, attack, to) {
    const g = gain(0, to);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(volume, at + attack);
    g.gain.exponentialRampToValueAtTime(volume * 0.38, at + length * 0.42);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    return g;
  }

  function osc(wave, freq) {
    const o = ctx.createOscillator();
    if (typeof wave === 'string') o.type = wave;
    else o.setPeriodicWave(wave);
    o.frequency.value = freq;
    return o;
  }

  function tone(at, wave, freq, len, level, pos = 0, end = 0, keys = false, attack = 0.004) {
    const o = osc(wave, freq);
    if (end) {
      o.frequency.setValueAtTime(freq, at);
      o.frequency.exponentialRampToValueAtTime(end, at + len * 0.39);
    }
    const dest = pan(pos, keys ? room.keys : room.dry);
    play(o, envelope(at, len, level, attack, dest), at, len + 0.005);
  }

  function air(at, freq, end, len, level, pos = 0, attack = 0.003) {
    const n = ctx.createBufferSource();
    n.buffer = noise;
    const f = filter('bandpass', freq, 0.85,
      envelope(at, len, level, attack, pan(pos, room.dry)));
    f.frequency.setValueAtTime(freq, at);
    f.frequency.exponentialRampToValueAtTime(end, at + len);
    play(n, f, at, len, 0.14);
  }

  // Chord voicings for bass / pad / arpeggio. The middle eight beats thin out
  // for the low pass over the course before the final climb.
  const chords = [
    [42, 54, 57, 61, 64, 68], [38, 54, 57, 61, 62, 64],
    [45, 52, 57, 59, 61, 64], [40, 52, 56, 59, 64, 66],
    [47, 54, 57, 59, 62, 66], [40, 52, 57, 59, 62, 66]
  ];
  const changes = [0,1,2,3, 0,1,2,5, 4,1,0,3, 1,3,0,5];
  const motifs = [
    [1,3,5,3,2,4,3,2], [2,3,4,3,5,4,3,1],
    [5,3,2,1,2,3,4,3], [3,1,2,4,5,3,2,4]
  ];
  function score(i, at) {
    const bar = i >> 4, s = i & 15, section = bar >> 2;
    const c = chords[changes[bar]], rest = bar === 8 || bar === 9;
    const final = bar === 15, lift = bar === 3 || bar === 7 || bar === 11 || final;
    if (!s) {
      for (let k = 1; k <= 3; k++)
        tone(at, 'triangle', hz(c[k]), 1.94, 0.043, (k - 2) * 0.48, 0, false, 0.145);
      if (!(bar & 3)) air(at, 6500, 1200, 0.64, 0.072, 0.16, 0.036);
    }
    if (!(s & 3) && (!rest || !(s & 7))) {
      tone(at, 'sine', 152, 0.245, 0.33, 0, 48, false, 0.002);
      air(at, 3900, 480, 0.045, 0.12);
    }
    if ((s & 7) === 4 || (lift && s === 15)) {
      const a = s === 15 ? 0.55 : 1;
      tone(at, 'triangle', 205, 0.122, 0.114 * a, 0, 147);
      air(at, 2900, 1250, 0.168, 0.235 * a, -0.06);
      air(at + 0.012, 4100, 2400, 0.091, 0.102 * a, 0.09);
    }
    if ((s & 3) === 2) {
      air(at, 8800, 6400, rest ? 0.045 : 0.092, 0.089, s & 4 ? 0.33 : -0.33);
      tone(at, warm, hz(c[0] + (s === 14 && lift ? 12 : 0)), 0.236, 0.195);
    } else if ((s & 7) === 1 && !rest) {
      tone(at, warm, hz(c[0]), 0.1, 0.115);
    }
    if ((section === 1 || section === 3) && (s & 1))
      air(at + 0.008, 7000, 8000, 0.04, 0.039, s & 2 ? -0.46 : 0.46);
    if (!(s & 1) && (!rest || !(s & 3))) {
      const n = c[motifs[section][s >> 1]];
      tone(at, bright, hz(n + 12), 0.29, s & 3 ? 0.063 : 0.087,
        s & 2 ? 0.28 : -0.28, 0, true, 0.009);
    }
    if ((section === 3 || (section === 1 && (bar & 1))) && (s === 3 || s === 11))
      tone(at, 'triangle', hz(c[s === 3 ? 3 : 5] + 12), 0.39, 0.09, 0.06, 0, true, 0.022);
    if (lift && s === 12) air(at, 640, 6400, 0.455, final ? 0.15 : 0.092, 0, 0.178);
  }

  function begin(t) {
    const at = ctx.currentTime + 0.009, left = 30.1 - t;
    const body = gain(0, room.dry), hiss = gain(0, room.dry);
    const low = filter('bandpass', 290, 0.73, body);
    const high = filter('bandpass', 1730, 1.05, pan(0.23, hiss));
    for (const f of [low, high]) {
      const n = ctx.createBufferSource();
      n.buffer = noise;
      n.loop = true;
      play(n, f, at, left, (t + (f === low ? 0 : 1.7)) % 4);
    }
    const jet = gain(0, room.dry);
    const core = play(osc(warm, 77), jet, at, left);
    const fan = play(osc('sine', 339), gain(0.28, pan(-0.18, jet)), at, left);
    race = { zero: at - t, next: Math.ceil(t / step), at: -1, lastBoost: -1,
      down: false, core, fan, jet, low, high, body, hiss };
  }

  // Drive from the race loop. t = seconds, y = normalized height from top,
  // v > 0 dives, down = climb. Also picks up on the correct beat after pause.
  function frame(t, y, v, down) {
    if (!(t >= 0 && t < 30) || !ready()) return;
    if (!race) begin(t);
    const r = race, now = ctx.currentTime;
    if (r.at === now) return;
    if (Math.abs(now - r.zero - t) > 0.14) {
      r.zero = now - t + 0.009;
      r.next = Math.max(r.next, Math.ceil(t / step));
    }
    while (r.next < 256 && r.zero + r.next * step < now + 0.122) {
      score(r.next, Math.max(now + 0.002, r.zero + r.next * step));
      ++r.next;
    }
    if (down && !r.down && t - r.lastBoost > 0.18) {
      air(now, 610, 3100, 0.192, 0.106, -0.1, 0.021);
      r.lastBoost = t;
    }
    r.down = down;
    if (now - r.at < 0.023) return;
    r.at = now;
    const speed = clamp(Math.abs(v) * 1.95), deck = clamp(y), power = down ? 1 : 0;
    const dive = clamp(v * 2);
    const pitch = 72 + 12 * t / 30 + 27 * power + 15 * speed + 8 * (1 - deck);
    r.core.frequency.setTargetAtTime(pitch, now, 0.098);
    r.fan.frequency.setTargetAtTime(pitch * (4.09 + 0.43 * power), now, 0.14);
    r.jet.gain.setTargetAtTime(0.037 + power * 0.027, now, 0.053);
    r.low.frequency.setTargetAtTime(245 + 290 * power + 130 * speed, now, 0.081);
    r.high.frequency.setTargetAtTime(1400 + 1240 * speed + 530 * deck + 560 * dive, now, 0.107);
    r.body.gain.setTargetAtTime(0.142 + 0.14 * power + 0.087 * speed, now, 0.064);
    r.hiss.gain.setTargetAtTime(0.026 + 0.052 * speed + 0.032 * deck + 0.032 * dive, now, 0.062);
  }

  // UI tap, three countdown pips, then the launch chord at GO.
  function menu() {
    if (!ready()) return;
    tone(ctx.currentTime, 'sine', 740, 0.085, 0.122, 0, 1109);
    air(ctx.currentTime, 5400, 2600, 0.045, 0.08);
  }

  function count(n) {
    if (!ready()) return;
    const at = ctx.currentTime;
    tone(at, bright, hz(n === 3 ? 66 : n === 2 ? 69 : 73), 0.228, 0.194);
    tone(at, 'sine', 124, 0.16, 0.18, 0, 79);
  }

  function start() {
    stop();
    if (!ready()) return;
    const at = ctx.currentTime + 0.009;
    [66,73,78].forEach((n, i) => tone(at + 0.038 * i, bright, hz(n), 0.48, 0.139, 0, 0, true));
    air(at, 4800, 300, 0.54, 0.24, 0.05, 0.024);
    frame(0, 0.5, 0, false);
  }

  // Gate chimes climb through a pentatonic run as the streak builds.
  const streak = [69,71,73,76,78,81];
  function gate(grade, combo, index) {
    if (!ready()) return;
    const at = ctx.currentTime, pos = index & 1 ? 0.19 : -0.19;
    if (grade === 'miss') {
      tone(at, warm, 180, 0.289, 0.212, 0, 64);
      air(at, 2250, 340, 0.218, 0.228, pos);
      return;
    }
    const perfect = grade === 'perfect', key = streak[Math.min(5, Math.max(0, (combo - 1) % 6))];
    air(at, 3500, 780, 0.15, 0.171, pos);
    tone(at, 'sine', 195, 0.113, 0.154, 0, 337);
    tone(at, bright, hz(key), 0.247, 0.165, pos, 0, true);
    if (perfect) {
      tone(at + 0.058, 'sine', hz(key + 7), 0.258, 0.121, -pos, 0, true);
      tone(at + 0.116, 'sine', hz(key + 12), 0.372, 0.097, pos, 0, true);
    }
  }

  // Resolve to a bright major fanfare or a shorter neutral finish.
  function finish(won) {
    stop();
    if (!ready()) return;
    const at = ctx.currentTime + 0.024;
    const notes = won ? [69,73,76,81,80,81] : [73,71,69,66];
    notes.forEach((n, i) => {
      const last = i === notes.length - 1;
      tone(at + i * step, bright, hz(n), last ? 1.1 : 0.33, 0.16, i & 1 ? 0.16 : -0.16, 0, true);
    });
    tone(at, warm, hz(won ? 45 : 42), 1.37, 0.22);
    air(at, 5100, 1040, 0.77, 0.132, 0, 0.063);
  }

  // Recording hook. After unlock(), connect node to a destination on ctx.
  // Captures the same gain, compression and mute state heard by the player.
  function tap() { return { ctx: ctx || null, node: output || null }; }

  window.WakeSound = { unlock, enable, menu, start, count, frame, gate, finish, stop, tap };
})();
