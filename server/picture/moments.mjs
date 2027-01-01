// Picks the moments worth showing out of many frames, and groups movement into events.
import { POINTER_CELLS, TH, TW, diff, touches, union } from './motion.mjs';

// ------------------------------------------------------------- features ---

const FW = TW / 2, FH = TH / 2, FN = FW * FH * 3;
/** Quarter-size copy of a thumbnail, limited to a region and without the cells to ignore, for cheap visual distance. */
function feature(tiny, reg, ignore) {
  const f = new Uint8Array(FN);
  const [rx0, ry0, rx1, ry1] = reg ? [reg[0] * FW - 1, reg[1] * FH - 1, (reg[0] + reg[2]) * FW, (reg[1] + reg[3]) * FH] : [-1, -1, FW, FH];
  const S = TW * 3;
  for (let y = 0; y < FH; y++) {
    if (y <= ry0 || y >= ry1) continue;
    for (let x = 0; x < FW; x++) {
      if (x <= rx0 || x >= rx1) continue;
      const c0 = y * 2 * TW + x * 2;
      if (ignore && (ignore[c0] || ignore[c0 + 1] || ignore[c0 + TW] || ignore[c0 + TW + 1])) continue;
      const p = c0 * 3, o = (y * FW + x) * 3;
      for (let c = 0; c < 3; c++) f[o + c] = (tiny[p + c] + tiny[p + 3 + c] + tiny[p + S + c] + tiny[p + S + 3 + c]) >> 2;
    }
  }
  return f;
}

/** Is f nothing but a step on the way from p to n, with every part of the picture equally far along? */
function isFade(f, p, n) {
  let along = 0, whole = 0;
  for (let i = 0; i < FN; i++) { const way = n[i] - p[i]; along += (f[i] - p[i]) * way; whole += way * way; }
  const share = whole ? along / whole : -1;
  if (share < -0.05 || share > 1.05) return false;
  let off = 0, all = 0, stray = 0;
  for (let i = 0; i < FN; i++) {
    const way = n[i] - p[i], more = Math.abs(f[i] - p[i] - share * way);
    off += Math.max(0, more - 4); all += Math.abs(way);
    if (more > 30) stray++;
  }
  return off < 0.15 * all && stray < 12; // three colours a cell: a word that flashed up meanwhile is not part of a fade
}

/** 0 = same picture, 1 = everything changed. The square root keeps small but strong changes (a popup) visible. */
function distance(a, b) {
  let s = 0;
  for (let i = 0; i < FN; i += 3) {
    const r = Math.abs(a[i] - b[i]), g = Math.abs(a[i + 1] - b[i + 1]), l = Math.abs(a[i + 2] - b[i + 2]);
    const m = r > g ? (r > l ? r : l) : g > l ? g : l;
    if (m > 5) s += m > 95 ? 90 : m - 5;
  }
  return Math.sqrt(s / (90 * FW * FH));
}

/**
 * Picks up to `max` frames that together tell what happened. The last one is always in. After that it keeps taking the
 * frame that adds most, judged against its neighbours in time among those already taken:
 *   - new content: something neither neighbour shows (an object on its way), or a step away from where the picture was
 *     already heading and back again (a popup that came and went, even right after a full scene change);
 *   - a halfway step of a fade or a slide, which counts for less and only while the step is big. `steps: false` leaves
 *     these out, for a reader who only wants to know what the last picture does not show.
 * It stops once nothing new is left, so a quiet window costs few tokens. `frames` need {t, tiny}. `seen` is a thumbnail
 * the reader already knows; it takes part in the comparison but is not returned. Cells set in `ignore` do not count.
 */
export function pickMoments(frames, max, { region = null, seen = null, ignore = null, minNew = 0.035, minStep = 0.17, steps = true, spread = 0.25, first = false } = {}) {
  if (frames.length <= 1 || max <= 1) return frames.slice(-1);
  let pool = frames;
  if (pool.length > 420) { // Thin a long window; busy parts keep their share because quiet parts store few frames.
    const step = pool.length / 420;
    pool = Array.from({ length: 420 }, (_, i) => frames[Math.floor(i * step)]);
    if (pool.at(-1) !== frames.at(-1)) pool.push(frames.at(-1));
  }
  const n = pool.length;
  const feats = pool.map((f) => feature(f.tiny, region, ignore));
  const span = Math.max(pool.at(-1).t - pool[0].t, 1e-3);
  const arr = (v) => new Float64Array(n).fill(v);
  const dPrev = arr(1), dNext = arr(1), dPair = arr(0), look = arr(Infinity), tPrev = arr(-Infinity), tNext = arr(Infinity);
  const chosen = [];
  const choose = (c, feat, t) => {
    // Distances to the new frame, and the new neighbours of every frame between its own neighbours.
    const own = c >= 0 ? { p: dPrev[c], n: dNext[c] } : null;
    for (let i = 0; i < n; i++) {
      const d = i === c ? 0 : distance(feats[i], feat);
      if (d < look[i]) look[i] = d;
      if (c < 0) { dPrev[i] = d; dPair[i] = -1; continue; } // the already seen picture comes before everything
      if (i < c && t < tNext[i]) { tNext[i] = t; dNext[i] = d; dPair[i] = own.p; }
      if (i > c && t > tPrev[i]) { tPrev[i] = t; dPrev[i] = d; dPair[i] = own.n; }
    }
    if (c >= 0) chosen.push(c);
  };
  const seenFeature = seen && feature(seen, region, ignore), halfway = new Uint8Array(n);
  if (seen) choose(-1, seenFeature, null);
  choose(n - 1, feats[n - 1], pool[n - 1].t);
  if (first) choose(0, feats[0], pool[0].t);
  const hasPrev = (i) => seen || tPrev[i] > -Infinity;
  const detour = arr(0); // how far a frame strays from the way between its two neighbours
  const findDetours = () => {
    for (let i = 0, low = Infinity; i < n; i++) { // was the picture closer to the next neighbour before?
      if (i && tNext[i] !== tNext[i - 1]) low = Infinity;
      detour[i] = low < dNext[i] ? Math.sqrt(dNext[i] ** 2 - low ** 2) : 0;
      low = Math.min(low, dNext[i]);
    }
    for (let i = n - 1, low = Infinity; i >= 0; i--) { // will it be closer to the previous neighbour later?
      if (i < n - 1 && tPrev[i] !== tPrev[i + 1]) low = Infinity;
      if (hasPrev(i) && low < dPrev[i]) detour[i] = Math.max(detour[i], Math.sqrt(dPrev[i] ** 2 - low ** 2));
      low = Math.min(low, dPrev[i]);
    }
  };
  let repeats = 0;
  while (chosen.length < max) {
    let best = -1, score = 0;
    findDetours();
    for (let i = 0; i < n; i++) {
      if (look[i] === 0 && chosen.includes(i)) continue;
      const a = dPrev[i], b = dNext[i];
      const step = hasPrev(i) ? Math.min(a, b) : b;
      const fresh = hasPrev(i) ? Math.max(detour[i], Math.sqrt(Math.max(0, (a * a + b * b - dPair[i] ** 2) / 2))) : b;
      if (fresh < minNew && (!steps || step < minStep)) continue;
      if (halfway[i]) continue;
      const known = look[i] < 0.02; // same picture as one already taken at another time
      if (known && repeats >= 3) continue;
      const dt = Math.min(pool[i].t - tPrev[i], tNext[i] - pool[i].t) / span;
      const s = Math.max(fresh, 0.5 * step) * (1 - spread + spread * Math.min(1, dt * max)) * (known ? 0.4 : 1);
      if (s > score) { score = s; best = i; }
    }
    if (best < 0) break;
    if (!steps) {
      const next = Math.min(...chosen.filter((c) => c > best)), prev = Math.max(...chosen.filter((c) => c < best));
      const from = prev >= 0 ? feats[prev] : seenFeature;
      if (from && feats[next] && isFade(feats[best], from, feats[next])) { halfway[best] = 1; continue; }
    }
    if (look[best] < 0.02) repeats++;
    choose(best, feats[best], pool[best].t);
  }
  return chosen.sort((x, y) => x - y).map((i) => pool[i]);
}

/** Evenly spaced frames, first and last included. */
export function pickEven(frames, max) {
  if (frames.length <= max) return frames;
  if (max <= 1) return frames.slice(-1);
  return Array.from({ length: max }, (_, i) => frames[Math.round((i * (frames.length - 1)) / (max - 1))]);
}

// --------------------------------------------------------------- events ---

/**
 * Groups activity into events. Every frame carries `cells` and `box` relative to the frame before it.
 * `before` is the last frame ahead of the window. Returns [{from, to, box, peak, vanished}].
 */
export function findEvents(frames, before, { gap = 0.4, region = null, ignore = null, minCells = POINTER_CELLS } = {}) {
  const events = [];
  let prev = before;
  for (const f of frames) {
    const last = events.at(-1);
    if (f.cells >= minCells && touches(f.box, region)) {
      if (last && f.t - last.to <= gap) { last.to = f.t; last.box = union(last.box, f.box); last.peak = Math.max(last.peak, f.cells); last.end = f; last.n++; }
      else events.push({ from: f.t, to: f.t, box: f.box, peak: f.cells, start: prev, end: f, n: 1 });
    } else if (last) last.end = f; // the last bits of a movement are small: `end` is how the picture came to rest
    prev = f;
  }
  // Something that showed up and left again is easy to miss with single screenshots: call it out.
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    const same = (a, b) => a && b && diff(a.tiny, b.tiny, 12, { ignore }).cells < POINTER_CELLS;
    if (e.n > 1 && e.to > e.from && same(e.start, e.end)) e.vanished = e.to - e.from;
    else if (events[i + 1] && same(e.start, events[i + 1].end) && !same(e.start, e.end)) { e.vanished = events[i + 1].from - e.to; events[i + 1].undo = true; }
  }
  return events;
}
