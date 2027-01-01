// Listens to a finished mix and measures where each sound really landed.
import { MODEL_RATE as RATE, MELS } from './yamnet.mjs';

const REACH = Math.round(0.06 * RATE); // looks 60 ms to either side

/** Difference signal: takes the weight off the bass, which every mix is full of and which says little about time. */
function sharpen(x) {
  const out = new Float32Array(x.length);
  for (let i = 1; i < x.length; i++) out[i] = x[i] - 0.95 * x[i - 1];
  return out;
}

/**
 * Where b lies inside a (which is longer by 2 x REACH), as {offset, sure}. The expected place wins unless another one
 * fits clearly better: under loud music a faint sound matches a little bit everywhere.
 */
function bestMatch(a, b) {
  let energy = 0, window = 0;
  for (let i = 0; i < b.length; i++) { energy += b[i] * b[i]; window += a[i] * a[i]; }
  const match = new Float64Array(2 * REACH + 1);
  for (let lag = 0; lag <= 2 * REACH; lag++) {
    let s = 0;
    for (let i = 0; i < b.length; i++) s += b[i] * a[lag + i];
    match[lag] = s / Math.sqrt(energy * window + 1e-12);
    window += (a[lag + b.length] ?? 0) ** 2 - a[lag] ** 2;
  }
  const top = (from, to) => { let best = from; for (let i = from; i <= to; i++) if (match[i] > match[best]) best = i; return best; };
  const here = top(REACH - 16, REACH + 16), any = top(0, 2 * REACH);
  const best = match[any] > 0.3 && match[any] > 1.5 * match[here] ? any : here;
  const [l, m, r] = [match[best - 1] ?? 0, match[best], match[best + 1] ?? 0], bend = l - 2 * m + r;
  const between = bend ? (0.5 * (l - r)) / bend : 0; // the true top lies between two samples
  return { offset: (best + Math.max(-0.5, Math.min(0.5, between)) - REACH) / RATE, sure: Math.max(0, m) };
}

/** Finds `sound` in `mix` near sample `expected`. Returns {offset (seconds, positive = late), sure (0..1)}. */
export function locate(mix, sound, expected) {
  const area = new Float32Array(sound.length + 2 * REACH);
  for (let i = 0; i < area.length; i++) area[i] = mix[expected - REACH + i] ?? 0;
  const plain = bestMatch(area, sound), sharp = bestMatch(sharpen(area), sharpen(sound)); // a thud shows in the first, a hiss in the second
  return plain.sure > sharp.sure ? plain : sharp;
}

/**
 * How much of a sound (0..1) can be heard in the mix at its moment, counted over the part of the spectrum it uses: a
 * band counts when the sound itself makes up most of what is there.
 */
export function audibility(ears, mix, sound, at, moment) {
  const n = Math.round(0.16 * RATE), from = Math.max(0, Math.round(moment * RATE) - Math.round(0.05 * RATE));
  const cut = (x, start) => Float32Array.from({ length: n }, (_, i) => x[start + i] ?? 0);
  const loudest = (mel) => { const top = new Float32Array(MELS).fill(-20); for (let i = 0; i < mel.length; i++) if (mel[i] > top[i % MELS]) top[i % MELS] = mel[i]; return top; };
  const own = loudest(ears.spectrogram(cut(sound, from))), all = loudest(ears.spectrogram(cut(mix, at + from)));
  const strongest = Math.max(...own);
  let used = 0, clear = 0;
  for (let k = 0; k < MELS; k++) {
    if (own[k] < strongest - 3.5) continue; // more than 30 dB below its strongest part
    used++;
    if (own[k] > all[k] - 0.3) clear++; // natural logs of amplitude: at least three quarters of what is heard
  }
  return clear / used;
}
