// Sound effects made in code: the handful of motion sounds nearly every edit needs. 48 kHz stereo, never clipped.
// Each effect knows the moment that belongs on the cut (`hit`), so it can be placed to the sample.

const EFFECT_RATE = 48000;
const TAU = 2 * Math.PI;

/** Small repeatable random generator: the same seed gives the same take. */
function random(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

/** State variable filter whose cutoff may move. Returns the band-pass, low-pass and high-pass outputs. */
function filter() {
  let a = 0, b = 0;
  return (x, hz, q) => {
    const g = Math.tan(Math.PI * Math.min(0.45, Math.max(10, hz) / EFFECT_RATE)), k = 1 / q, d = 1 / (1 + g * (g + k));
    const v1 = d * (a + g * (x - b)), v2 = b + g * v1;
    a = 2 * v1 - a; b = 2 * v2 - b;
    return { band: v1 * k, low: v2, high: x - k * v1 - v2 };
  };
}

const bell = (t, at, rise, fall) => Math.exp(-(((t - at) / (t < at ? rise : fall)) ** 2));
const decay = (t, seconds) => (t < 0 ? 0 : Math.exp((-6.9 * t) / seconds)); // -60 dB after `seconds`
const attack = (t, seconds) => (t <= 0 ? 0 : Math.min(1, t / seconds));
const sweep = (t, from, to, seconds) => { const r = Math.log(to / from) / seconds, u = Math.min(t, seconds); return (from * (Math.exp(r * u) - 1)) / r + Math.max(0, t - seconds) * to; }; // phase in turns

/** Fills left and right from a function of time that returns [l, r]. */
function render(seconds, fn) {
  const n = Math.round(seconds * EFFECT_RATE), left = new Float32Array(n), right = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = fn(i / EFFECT_RATE, i); left[i] = v[0]; right[i] = v[1]; }
  return { left, right };
}
const pan = (v, p) => [v * Math.cos(((p + 1) * Math.PI) / 4) * Math.SQRT2, v * Math.sin(((p + 1) * Math.PI) / 4) * Math.SQRT2];

function air(rnd, { seconds, apex, low, high, q, travel }) {
  const fl = filter(), fr = filter(), body = filter();
  return render(seconds, (t) => {
    const e = bell(t, apex, apex * 0.42, (seconds - apex) * 0.4);
    const hz = low * (high / low) ** bell(t, apex, apex * 0.7, (seconds - apex) * 0.75);
    const l = rnd() * 2 - 1, r = rnd() * 2 - 1, p = travel * ((2 * t) / seconds - 1);
    const rumble = body((l + r) / 2, hz * 0.35, 0.8).band * 0.7;
    const [gl, gr] = pan(1, p);
    return [(fl(l, hz, q).band + rumble) * e * gl, (fr(r, hz, q).band + rumble) * e * gr];
  });
}

function strike(rnd, { seconds, from, to, drop, thud, crack }) {
  const lp = filter(), hp = filter();
  return render(seconds, (t) => {
    const turn = TAU * sweep(t, from, to, drop);
    // The octave above lets a phone, which has no bass, hear the thud as well.
    const sine = (Math.sin(turn) + 0.4 * Math.sin(2 * turn)) * attack(t, 0.002) * decay(t, thud);
    const noise = rnd() * 2 - 1;
    const v = Math.tanh(2.2 * sine) + lp(noise, 900 * decay(t, 0.5) + 90, 0.8).low * decay(t, thud * 0.45) * 0.9 + hp(noise, 2600, 0.7).high * decay(t, 0.06) * crack;
    return [v, v];
  });
}

function bells(rnd, { seconds, notes, partials, ring }) {
  const voices = notes.flatMap(({ at, hz, gain = 1, p = 0 }) => partials.map(([ratio, level, life]) => ({ at, hz: hz * ratio, g: gain * level, life: ring * life, ph: rnd(), p })));
  return render(seconds, (t) => {
    let l = 0, r = 0;
    for (const v of voices) {
      if (t < v.at) continue;
      const u = t - v.at, s = Math.sin(TAU * (v.hz * u + v.ph)) * v.g * attack(u, 0.002) * decay(u, v.life);
      const [gl, gr] = pan(s, v.p);
      l += gl; r += gr;
    }
    return [l, r];
  });
}

/**
 * Every effect: its usual length, how much louder or softer than the others it sits in a mix (`trim`, dB), the room
 * around it, what it is for, and how it is built. Length and pitch can be chosen.
 */
export const EFFECTS = {
  whoosh: { seconds: 0.7, room: { seconds: 0.35, amount: 0.2 }, use: 'a move or a transition; loudest on the cut', make: (r, s, k) => ({ hit: s * 0.5, ...air(r, { seconds: s, apex: s * 0.5, low: 260 * k, high: 2400 * k, q: 1.1, travel: 0.6 }) }) },
  swish: { seconds: 0.28, trim: -3, room: { seconds: 0.25, amount: 0.15 }, use: 'something small flying in or out', make: (r, s, k) => ({ hit: s * 0.45, ...air(r, { seconds: s, apex: s * 0.45, low: 900 * k, high: 5200 * k, q: 1.6, travel: 0.4 }) }) },
  riser: {
    seconds: 2, trim: -2, room: { seconds: 0.3, amount: 0.25 }, use: 'tension that ends exactly on a cut',
    make: (r, s, k) => {
      const f = filter(), g = filter();
      const out = render(s, (t) => {
        const u = t / s, e = u ** 2.2 * attack(s - t, 0.012), n = r() * 2 - 1, m = r() * 2 - 1;
        const tone = Math.sin(TAU * sweep(t, 180 * k, 1100 * k, s)) * 0.45 + Math.sin(TAU * sweep(t, 181.5 * k, 1112 * k, s)) * 0.14; // the second one gives it a slight shimmer
        const hz = 300 * k * 22 ** u;
        return [(f(n, hz, 1.4).band + tone) * e, (g(m, hz, 1.4).band + tone) * e];
      });
      return { hit: s - 0.012, ...out };
    },
  },
  drop: {
    seconds: 1.4, trim: -2, room: { seconds: 0.5, amount: 0.4 }, use: 'energy falling away after a cut',
    make: (r, s, k) => {
      const f = filter();
      return { hit: 0.004, ...render(s, (t) => { const n = r() * 2 - 1, v = (f(n, 5200 * k * 0.035 ** (t / s), 1.2).band + 0.5 * Math.sin(TAU * sweep(t, 900 * k, 70 * k, s))) * attack(t, 0.004) * decay(t, s * 1.1); return [v, v]; }) };
    },
  },
  boom: { seconds: 2.2, trim: 2, room: { seconds: 1.0, amount: 0.45 }, use: 'a big title or logo landing', make: (r, s, k) => ({ hit: 0.004, ...strike(r, { seconds: s, from: 150 * k, to: 38 * k, drop: 0.35, thud: s * 0.9, crack: 0.35 }) }) },
  hit: { seconds: 0.6, trim: 2, room: { seconds: 0.5, amount: 0.45 }, use: 'a hard cut or something landing', make: (r, s, k) => ({ hit: 0.003, ...strike(r, { seconds: s, from: 260 * k, to: 62 * k, drop: 0.09, thud: s * 0.7, crack: 0.8 }) }) },
  pop: { seconds: 0.12, trim: -2, room: { seconds: 0.18, amount: 0.3 }, use: 'an element or a word appearing', make: (r, s, k) => ({ hit: 0.003, ...render(s, (t) => { const v = Math.sin(TAU * sweep(t, 380 * k, 980 * k, 0.05)) * attack(t, 0.002) * decay(t, s * 0.8); return [v, v]; }) }) },
  click: { seconds: 0.06, trim: -3, room: { seconds: 0.08, amount: 0.12 }, use: 'a button or the mouse', make: (r, s, k) => { const f = filter(); return { hit: 0.001, ...render(s, (t) => { const n = (r() * 2 - 1) * decay(t, 0.012), v = f(n, 3200 * k, 3).band * 2 + Math.sin(TAU * 1900 * k * t) * decay(t, 0.02) * 0.5; return [v, v]; }) }; } },
  tick: { seconds: 0.04, trim: -5, room: { seconds: 0.08, amount: 0.12 }, use: 'counters and small steps', make: (r, s, k) => ({ hit: 0.001, ...render(s, (t) => { const v = Math.sin(TAU * 2600 * k * t) * decay(t, 0.03) * attack(t, 0.0005); return [v, v]; }) }) },
  ding: { seconds: 1.4, trim: -5, room: { seconds: 0.7, amount: 0.22 }, use: 'success, a correct answer, a notification', make: (r, s, k) => ({ hit: 0.002, ...bells(r, { seconds: s, notes: [{ at: 0, hz: 1318.5 * k }, { at: 0.09, hz: 1975.5 * k, gain: 0.8 }], partials: [[1, 1, 1], [2.76, 0.28, 0.45], [5.4, 0.1, 0.2]], ring: s }) }) },
  sparkle: { seconds: 1.3, trim: -7, room: { seconds: 0.8, amount: 0.45 }, use: 'magic, a reveal, a highlight', make: (r, s, k) => ({ hit: 0.004, ...bells(r, { seconds: s, notes: Array.from({ length: 11 }, (_, i) => ({ at: i * 0.045 + r() * 0.02, hz: 1760 * k * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][i] / 12), gain: 0.55 - i * 0.03, p: r() * 1.4 - 0.7 })), partials: [[1, 1, 1], [3.01, 0.2, 0.4]], ring: 0.55 }) }) },
  glitch: {
    seconds: 0.4, trim: -6, use: 'a glitch transition or an error',
    make: (r, s, k) => {
      const cells = Array.from({ length: Math.ceil(s / 0.022) + 1 }, () => ({ on: r() > 0.28, hz: (90 + r() * 2400) * k, noise: r() > 0.55, p: r() * 1.6 - 0.8 }));
      cells[0].on = true;
      return { hit: 0.001, ...render(s, (t) => { const c = cells[Math.floor(t / 0.022)]; const v = c.on ? (c.noise ? r() * 2 - 1 : Math.sign(Math.sin(TAU * c.hz * t))) * 0.6 * attack(s - t, 0.01) : 0; return pan(v, c.p); }) };
    },
  },
  shutter: { seconds: 0.22, trim: -1, room: { seconds: 0.12, amount: 0.12 }, use: 'a photo or a freeze frame', make: (r, s, k) => { const f = filter(); return { hit: 0.001, ...render(s, (t) => { const n = r() * 2 - 1, e = decay(t, 0.05) + 0.8 * decay(t - 0.075, 0.07) * (t > 0.075 ? 1 : 0); const v = f(n, 2300 * k, 0.9).band * e; return [v, v]; }) }; } },
};

/**
 * A small room around a dry sound: eight echo loops a side, each a little different and each losing its treble the way
 * walls take it away. Without it, sounds made in code seem glued to the loudspeaker.
 */
function room({ left, right }, { seconds, amount }) {
  if (!amount) return { left, right };
  const n = left.length + Math.round(seconds * EFFECT_RATE), size = 0.45 + seconds * 0.8;
  const wetSide = (dry, spread) => {
    const out = new Float32Array(n);
    for (const length of [1215, 1293, 1390, 1476, 1548, 1623, 1695, 1760]) {
      const d = Math.round((length + spread) * size), loop = new Float32Array(d), feedback = 10 ** ((-3 * d) / (seconds * EFFECT_RATE));
      let dull = 0;
      for (let i = 0, k = 0; i < n; i++) {
        const y = loop[k];
        dull += (y - dull) * 0.55;
        loop[k] = (i < dry.length ? dry[i] : 0) + dull * feedback;
        out[i] += y / 8;
        if (++k === d) k = 0;
      }
    }
    for (const length of [556, 341]) { // all-pass: turns separate echoes into a haze
      const d = Math.round((length + spread) * size), line = new Float32Array(d);
      for (let i = 0, k = 0; i < n; i++) { const y = line[k], v = out[i] + y * 0.5; line[k] = v; out[i] = y - v * 0.5; if (++k === d) k = 0; }
    }
    return out;
  };
  const wl = wetSide(left, 0), wr = wetSide(right, 23), l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { l[i] = (left[i] ?? 0) + amount * wl[i]; r[i] = (right[i] ?? 0) + amount * wr[i]; }
  return { left: l, right: r };
}

/**
 * Renders one effect. Returns {left, right, rate, seconds, hit, body}: `hit` is the moment for the cut, `body` the length
 * without the echo of the room. The loudest sample is at `peak` dBFS.
 */
export function makeEffect(name, { seconds, pitch = 1, seed = 1, peak = -3 } = {}) {
  const design = EFFECTS[name];
  if (!design) throw new Error(`There is no effect called "${name}". There are: ${Object.keys(EFFECTS).join(', ')}.`);
  const s = Math.min(12, Math.max(0.02, seconds ?? design.seconds));
  const dry = design.make(random(seed * 7919 + 17), s, Math.min(4, Math.max(0.25, pitch)));
  const { left, right } = room(dry, design.room ?? { amount: 0 });
  let top = 0;
  for (const side of [left, right]) for (const v of side) if (Math.abs(v) > top) top = Math.abs(v);
  const gain = 10 ** (peak / 20) / (top || 1), n = left.length, tail = Math.min(n, Math.round(0.01 * EFFECT_RATE));
  for (const side of [left, right]) for (let i = 0; i < n; i++) side[i] *= gain * (i > n - tail ? (n - i) / tail : 1);
  return { left, right, rate: EFFECT_RATE, seconds: n / EFFECT_RATE, hit: dry.hit, body: s };
}

/** 16-bit stereo WAV file. */
export function wavFile({ left, right, rate }) {
  const n = left.length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(n * 4, 40);
  const q = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
  for (let i = 0; i < n; i++) { b.writeInt16LE(q(left[i]), 44 + i * 4); b.writeInt16LE(q(right[i]), 46 + i * 4); }
  return b;
}
