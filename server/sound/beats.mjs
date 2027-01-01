// Finds the beat grid of music, and knows when there is none.
import { RATE } from './levels.mjs';

const N = 512, STEP = 192; // 46 ms window, 17 ms step
function fftMagnitudes(re, im) { // in-place radix-2
  for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1, stride = N / len;
    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * stride], s = SIN[k * stride], a = i + k, b = a + half;
        const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
}
const COS = new Float64Array(N / 2), SIN = new Float64Array(N / 2), HANN = new Float64Array(N);
for (let i = 0; i < N / 2; i++) { COS[i] = Math.cos((2 * Math.PI * i) / N); SIN[i] = -Math.sin((2 * Math.PI * i) / N); }
for (let i = 0; i < N; i++) HANN[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
const BANDS = 24;
const EDGES = Array.from({ length: BANDS + 1 }, (_, i) => Math.max(1 + i, Math.round((40 * (5400 / 40) ** (i / BANDS)) / (RATE / N))));

/** How strongly something new starts at each step (spectral flux over log-spaced bands). */
function onsets(pcm) {
  const n = Math.max(0, Math.floor((pcm.length - N) / STEP));
  const out = new Float32Array(n);
  const re = new Float64Array(N), im = new Float64Array(N);
  let prev = new Float64Array(BANDS), cur = new Float64Array(BANDS);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < N; j++) { re[j] = (pcm[i * STEP + j] / 32768) * HANN[j]; im[j] = 0; }
    fftMagnitudes(re, im);
    let flux = 0;
    for (let b = 0; b < BANDS; b++) {
      let s = 0;
      for (let k = EDGES[b]; k < EDGES[b + 1] && k < N / 2; k++) s += Math.hypot(re[k], im[k]);
      cur[b] = Math.log1p(20 * s);
      if (i) flux += Math.max(0, cur[b] - prev[b]);
    }
    out[i] = flux;
    [prev, cur] = [cur, prev];
  }
  // Remove the local average so loud passages do not drown quiet ones.
  const w = Math.round((0.4 * RATE) / STEP), flat = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n + w; i++) { if (i < n) sum += out[i]; if (i - 2 * w - 1 >= 0) sum -= out[i - 2 * w - 1]; const c = i - w; if (c >= 0) flat[c] = Math.max(0, out[c] - sum / (Math.min(n - 1, c + w) - Math.max(0, c - w) + 1)); }
  return flat;
}

/** Tempo and beat times, or null when the sound has no steady beat (speech, noise, ambience). */
export function beats(pcm) {
  const o = onsets(pcm);
  const n = o.length, fps = RATE / STEP;
  if (n < fps * 4) return null;
  let mean = 0;
  for (const v of o) mean += v / n;
  let ac0 = 0;
  for (const v of o) ac0 += (v - mean) ** 2;
  if (ac0 / n < 1e-6) return null;
  const lo = Math.floor(fps * 0.3), hi = Math.ceil(fps * 1.02);
  const ac = new Float64Array(2 * hi + 2);
  for (let lag = lo - 1; lag < ac.length && lag < n / 2; lag++) { let s = 0; for (let i = lag; i < n; i++) s += (o[i] - mean) * (o[i - lag] - mean); ac[lag] = s / ac0 / (1 - lag / n); }
  let best = 0, top = -1;
  for (let lag = lo; lag <= hi && lag < n / 2; lag++) {
    if (ac[lag] < ac[lag - 1] || ac[lag] < ac[lag + 1]) continue;
    // Real beats repeat at twice the distance as well; the soft preference for ~120 BPM settles half/double tempo.
    const s = (ac[lag] + 0.5 * Math.max(ac[2 * lag - 1], ac[2 * lag], ac[2 * lag + 1])) * Math.exp(-0.5 * (Math.log2(lag / fps / 0.5) / 0.8) ** 2);
    if (s > top) { top = s; best = lag; }
  }
  if (!best) return null;
  const strength = ac[best];
  const [a, b, c] = [ac[best - 1], ac[best], ac[best + 1]];
  const period = best + (a - c) / (2 * (a - 2 * b + c) || 1);
  // Dynamic programming beat tracker (Ellis 2007): strong onsets, evenly spaced.
  const sd = Math.sqrt(ac0 / n), score = new Float64Array(n), from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let m = 0, arg = -1;
    for (let j = Math.max(0, Math.round(i - 2 * period)); j <= i - period / 2; j++) { const v = score[j] - 100 * Math.log((i - j) / period) ** 2; if (v > m) { m = v; arg = j; } }
    score[i] = o[i] / sd + m; from[i] = arg;
  }
  let end = n - 1;
  for (let i = Math.max(0, Math.floor(n - period)); i < n; i++) if (score[i] > score[end]) end = i;
  const idx = [];
  for (let i = end; i >= 0; i = from[i]) idx.unshift(i);
  let on = 0;
  for (const i of idx) on += Math.max(o[i], o[i - 1] || 0, o[i + 1] || 0) / idx.length;
  const contrast = on / (mean + 1e-9);
  // In music nearly every beat is played. A few effects in silence can also fall into a rhythm, with nothing in between.
  const played = idx.filter((i) => Math.max(o[i], o[i - 1] || 0, o[i + 1] || 0) > mean * 1.2).length / idx.length;
  if (idx.length < 6 || strength < 0.22 || contrast < 2 || played < 0.6) return null;
  // Sharpen each beat: the steepest rise of the level within 45 ms.
  const fine = (t) => {
    const w = 55; // 5 ms
    let bestAt = t, rise = 0;
    for (let s = Math.round((t - 0.045) * RATE); s < (t + 0.045) * RATE; s += 27) {
      if (s < w || s + w >= pcm.length) continue;
      let p = 0, q = 0;
      for (let j = 0; j < w; j++) { p += Math.abs(pcm[s - 1 - j]); q += Math.abs(pcm[s + j]); }
      if (q - p > rise) { rise = q - p; bestAt = s / RATE; }
    }
    return bestAt;
  };
  const times = idx.map((i) => fine((i * STEP + N / 2) / RATE));
  // Tempo from a straight line through all beats: far more exact than the correlation peak.
  const k = times.length, mx = (k - 1) / 2, my = times.reduce((x, y) => x + y, 0) / k;
  let num = 0, den = 0;
  times.forEach((t, i) => { num += (i - mx) * (t - my); den += (i - mx) ** 2; });
  const beat = num / den;
  const drift = Math.sqrt(times.reduce((x, t, i) => x + (t - (my + (i - mx) * beat)) ** 2, 0) / k);
  return { bpm: 60 / beat, beat, first: my - mx * beat, steady: drift < 0.02, times, strength };
}
