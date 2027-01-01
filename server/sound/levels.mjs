// Level curve, peaks and pauses. Input is mono 16-bit PCM at RATE.

export const RATE = 11025;
export const HOP = 110; // level curve step: about 10 ms

/** 16-bit samples from ffmpeg's raw output. */
export function pcm16(buffer) {
  if (!buffer?.length) return new Int16Array(0);
  return new Int16Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + (buffer.length & ~1)));
}

const db = (v) => (v > 0 ? 20 * Math.log10(v) : -120);

/** Level in dBFS per HOP samples, plus the loudest sample. */
export function levels(pcm) {
  const n = Math.floor(pcm.length / HOP);
  const rms = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * HOP; j < (i + 1) * HOP; j++) { const v = pcm[j] / 32768; s += v * v; if (v > peak) peak = v; else if (-v > peak) peak = -v; }
    rms[i] = db(Math.sqrt(s / HOP));
  }
  return { rms, peak: db(peak) };
}

/** Stretches clearly quieter than the rest, at least `min` seconds long. */
export function pauses(rms, min) {
  const sorted = Float32Array.from(rms).sort();
  const loud = sorted[Math.floor(sorted.length * 0.9)], floor = sorted[Math.floor(sorted.length * 0.05)];
  if (loud < -60) return { silent: true, list: [] };
  // Halfway between background noise and speech, but never closer than 14 dB or further than 34 dB below speech.
  const limit = Math.max(loud - 34, Math.min(loud - 14, (loud + Math.max(floor, -75)) / 2));
  const list = [];
  const step = HOP / RATE;
  let start = -1, loudRun = 0;
  for (let i = 0; i <= rms.length; i++) {
    const quiet = i < rms.length && rms[i] < limit;
    if (quiet) { if (start < 0) start = i; loudRun = 0; continue; }
    if (start < 0) continue;
    if (i < rms.length && ++loudRun < 4) continue; // a click shorter than 40 ms does not end a pause
    const end = i - (i < rms.length ? loudRun - 1 : 0);
    if ((end - start) * step >= min) list.push([start * step, end * step]);
    start = -1; loudRun = 0;
  }
  return { silent: false, list, limit };
}
