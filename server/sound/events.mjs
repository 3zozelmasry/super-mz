// Finds single sounds in a recording: when each one starts, the moment that belongs on the picture, and when it ends.
import { FRAME_SECONDS, MELS as BANDS, MODEL_RATE } from './yamnet.mjs';

const RATE = MODEL_RATE;
const LEVEL_HOP = 80; // 5 ms
const LEVEL_STEP = LEVEL_HOP / RATE;

const clampIndex = (i, n) => Math.max(0, Math.min(n - 1, i));

/** Loudness curve in dBFS, one value every 5 ms, measured over 10 ms. */
function levelCurve(x) {
  const n = Math.floor(x.length / LEVEL_HOP);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const from = Math.max(0, i * LEVEL_HOP - LEVEL_HOP / 2), to = Math.min(x.length, from + 2 * LEVEL_HOP);
    for (let k = from; k < to; k++) s += x[k] * x[k];
    out[i] = 10 * Math.log10(s / (to - from) + 1e-12);
  }
  return out;
}

function smooth(curve, radius) {
  const out = new Float32Array(curve.length);
  let sum = 0, a = 0, b = 0;
  for (let i = 0; i < curve.length; i++) {
    while (b < Math.min(curve.length, i + radius + 1)) sum += curve[b++];
    while (a < i - radius) sum -= curve[a++];
    out[i] = sum / (b - a);
  }
  return out;
}

const median = (list) => { const s = Float32Array.from(list).sort(); return s.length ? s[s.length >> 1] : 0; };

/** How much new energy appears in each spectrogram row. A band only counts when it beats its neighbours a moment ago. */
function novelty(mel) {
  const n = mel.length / BANDS;
  const out = new Float32Array(n);
  for (let t = 1; t < n; t++) {
    const now = t * BANDS, a = Math.max(0, t - 1) * BANDS, b = Math.max(0, t - 2) * BANDS;
    let s = 0;
    for (let k = 0; k < BANDS; k++) {
      const lo = Math.max(0, k - 1), hi = Math.min(BANDS - 1, k + 1);
      const before = Math.max(mel[a + lo], mel[a + k], mel[a + hi], mel[b + k]);
      if (mel[now + k] > before) s += mel[now + k] - before;
    }
    out[t] = s / BANDS;
  }
  return out;
}

/** Exact moment of the steepest rise near `t`, in seconds. */
function steepest(x, t, before = 0.03, after = 0.04) {
  const w = 24; // 1.5 ms
  let best = 0, at = t;
  for (let s = Math.max(w, Math.round((t - before) * RATE)); s < Math.min(x.length - w, (t + after) * RATE); s += 8) {
    let p = 0, q = 0;
    for (let k = 0; k < w; k++) { p += Math.abs(x[s - 1 - k]); q += Math.abs(x[s + k]); }
    if (q - p > best) { best = q - p; at = s / RATE; }
  }
  return at;
}

/** Centre of the spectrum in Hz between two times: low for a thud, high for a click. */
function brightness(mel, from, to) {
  const a = clampIndex(Math.floor(from / FRAME_SECONDS), mel.length / BANDS), b = clampIndex(Math.ceil(to / FRAME_SECONDS), mel.length / BANDS);
  const low = 1127 * Math.log(1 + 125 / 700), high = 1127 * Math.log(1 + 7500 / 700);
  let s = 0, w = 0;
  for (let t = a; t <= b; t++) for (let k = 0; k < BANDS; k++) {
    const e = Math.exp(mel[t * BANDS + k]) - 0.001;
    if (e > 0) { s += e * 700 * (Math.exp((low + ((k + 1) / (BANDS + 1)) * (high - low)) / 1127) - 1); w += e; }
  }
  return w ? s / w : 0;
}

/** Hills in the level curve that climb at least 7 dB and fall at least 4 dB, seen through a window of 2 x radius. */
function hills(level, calm, radius, floor) {
  const n = calm.length, hill = smooth(calm, radius), out = [];
  const most = (from, to) => { let m = -200; for (let k = Math.max(0, from); k <= Math.min(n - 1, to); k++) if (level[k] > m) m = level[k]; return m; };
  for (let i = radius; i < n - 4; i++) {
    if (hill[i] < floor + 10 || hill[i] < hill[i - 1] || hill[i] <= hill[i + 1]) continue;
    let a = i, b = i, low = hill[i], dip = hill[i];
    while (a > 0 && hill[a - 1] < hill[i] + 0.3 && hill[a - 1] < low + 1.5 && i - a < 1200) { a--; low = Math.min(low, hill[a]); }
    while (b < n - 1 && hill[b + 1] < hill[i] + 0.3 && hill[b + 1] < dip + 1.5 && b - i < 600) { b++; dip = Math.min(dip, hill[b]); }
    if (hill[i] - low < 7 || hill[i] - dip < 4) continue;
    // The top of a hill of noise is ragged: take the centre of the energy that lies within 6 dB of the loudest point.
    let peak = i;
    for (let k = Math.max(a, i - 2 * radius); k <= Math.min(b, i + 2 * radius); k++) if (calm[k] > calm[peak]) peak = k;
    let sum = 0, weight = 0;
    for (let k = Math.max(a, peak - 2 * radius); k <= Math.min(b, peak + 2 * radius); k++) if (calm[k] > calm[peak] - 6) { const e = 10 ** (calm[k] / 10); sum += e * k; weight += e; }
    let top = Math.round(sum / weight);
    while (a < top && hill[a] < low + 1.5) a++; // the climb starts where the level leaves the ground
    // A riser is cut off at full strength: its moment is that edge, not some louder grain shortly before.
    const full = most(peak - 4, peak + 4);
    if ((top - a) * LEVEL_STEP > 0.3) {
      let edge = top;
      for (let k = top + 1; k < Math.min(n - 15, top + 120) && most(k, k + 3) > full - 12; k++) if (most(k - 2, k) > full - 6 && most(k + 4, k + 10) < full - 14) edge = k;
      top = edge;
    }
    if ((top - a) * LEVEL_STEP >= 0.06) out.push({ a, i: top, b, climb: hill[i] - low, level: calm[top] });
  }
  // One hill can have two equal tops.
  return out.sort((p, q) => q.climb - p.climb).filter((h, k, all) => !all.slice(0, k).some((o) => Math.abs(o.i - h.i) * LEVEL_STEP < 0.12)).sort((p, q) => p.i - q.i);
}

/** Sounds that grow: looked for at two widths, because a riser lasts ten times longer than a swish. */
function findSwells(level, calm, floor) {
  const narrow = hills(level, calm, 10, floor);
  const out = [];
  for (const wide of hills(level, calm, 40, floor)) {
    const inside = narrow.filter((h) => h.i > wide.a && h.i < Math.max(wide.b, wide.i + 30));
    const apart = inside.length > 1 && inside.slice(1).every((h, k) => Math.min(...calm.subarray(inside[k].i, h.i)) < Math.min(inside[k].level, h.level) - 12);
    if (apart || (inside.length === 1 && inside[0].climb > wide.climb * 0.6)) continue; // the narrow view is more exact
    for (const h of inside) narrow.splice(narrow.indexOf(h), 1); // ripples of one long sound
    out.push(wide);
  }
  return [...out, ...narrow];
}

/** Sharp starts: rows of the spectrogram that bring far more new energy than their neighbours, timed to the sample. */
function sharpStarts(x, mel) {
  const flux = novelty(mel), starts = [];
  for (let t = 1; t < flux.length; t++) {
    const v = flux[t], around = flux.subarray(Math.max(0, t - 3), t + 4);
    if (v < 0.1 || around.some((o, k) => o > v || (o === v && Math.max(0, t - 3) + k < t))) continue; // not a local top
    if (v < 1.7 * median(flux.subarray(Math.max(0, t - 40), t + 40)) + 0.08) continue;
    const time = steepest(x, t * FRAME_SECONDS + 0.0125), last = starts.at(-1);
    if (!last || time - last.time > 0.055) starts.push({ time, v });
    else if (v > last.v) starts[starts.length - 1] = { time, v };
  }
  return starts.map((s) => s.time);
}

/**
 * x: 16 kHz mono samples (-1..1), mel: its spectrogram from Yamnet.spectrogram().
 * Returns [{start, hit, end, level, stands, kind: "hit" | "swell", hz}] in time order. `hit` is the moment to put on a
 * cut: the stroke of a sharp sound, the loudest point of one that swells (a whoosh, a riser). `stands` tells how many
 * dB it rises above what was there before, `hz` where its energy lies.
 */
export function findSounds(x, mel) {
  const level = levelCurve(x), n = level.length;
  if (n < 20) return [];
  const calm = smooth(level, 4); // 45 ms
  const at = (t) => clampIndex(Math.round(t / LEVEL_STEP), n);
  const floor = Math.max(-75, median(level) - 40);
  const before = (start) => median(calm.subarray(Math.max(0, at(start) - 60), Math.max(1, at(start) - 3)));

  // Sharp sounds: loudest within 120 ms, over when they have dropped to what was there before.
  const starts = sharpStarts(x, mel);
  const hits = starts.map((hit, i) => {
    const limit = starts[i + 1] ?? n * LEVEL_STEP, quiet = before(hit);
    let top = at(hit);
    for (let k = top; k <= at(Math.min(limit, hit + 0.12)); k++) if (level[k] > level[top]) top = k;
    let e = top;
    while (e < at(limit) && calm[e] > Math.max(level[top] - 26, quiet + 2, floor)) e++;
    return { start: hit, hit, end: Math.max(e * LEVEL_STEP, hit + 0.02), level: level[top], stands: level[top] - quiet, kind: 'hit' };
  }).filter((s) => s.level > floor + 8 && s.stands > 2.5);

  // Sounds that grow. A sharp sound makes a hill in the level, too: it only counts when the climb goes on for a while.
  let sounds = hits;
  for (const w of findSwells(level, calm, floor)) {
    const start = w.a * LEVEL_STEP, hit = w.i * LEVEL_STEP, end = Math.max(w.b * LEVEL_STEP, hit + 0.02);
    const isStroke = sounds.some((s) => s.kind === 'hit' && s.hit > hit - 0.045 && s.hit < hit + 0.03 && s.stands > 6);
    const isShort = hit - start < 0.1 && w.level - level[at(Math.max(start, hit - 0.045))] < 1.5;
    if (isStroke || isShort) continue;
    // Grainy noise inside the swell looks like many small starts.
    const isGrain = (s) => s.kind === 'hit' && s.hit > start - 0.05 && s.hit < Math.min(w.b * LEVEL_STEP, hit + 0.12) && level[at(s.hit + 0.015)] < w.level - 2;
    sounds = [...sounds.filter((s) => !isGrain(s)), { start, hit, end, level: w.level, stands: w.level - before(start), kind: 'swell' }];
  }
  return sounds.sort((p, q) => p.hit - q.hit).map((s) => ({ ...s, hz: brightness(mel, s.start, Math.min(s.end, s.start + 0.6)) }));
}
