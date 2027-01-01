// The strip under a storyboard: sound level, pauses, cuts, beats and tile positions on one time line.
import { clock } from '../core/time.mjs';
import { GLYPH_H, GLYPH_W } from '../picture/font.mjs';

export const STRIP = 86;
/** Sound level, cuts, beats and the position of every tile on one time line under the storyboard. */
export function paintStrip(cv, y, { from, len, audio, cuts, fades, picks }) {
  const W = cv.w, tall = cv.h - y, x = (t) => ((t - from) / len) * W;
  cv.rect(0, y, W, tall, [24, 25, 29]);
  const base = y + tall - 14, room = tall - 14 - GLYPH_H - 4;
  if (audio && !audio.silent) {
    for (const [a, b] of audio.pauses) cv.rect(x(a), base - room, Math.max(1, x(b) - x(a)), room, [70, 32, 32]);
    const top = Math.max(-6, audio.peak - 3);
    for (let i = 0; i < W; i++) {
      const a = Math.floor(((i / W) * len) / audio.step), b = Math.max(a + 1, Math.floor((((i + 1) / W) * len) / audio.step));
      let m = -120;
      for (let k = a; k < b && k < audio.rms.length; k++) if (audio.rms[k] > m) m = audio.rms[k];
      const h = Math.max(0, Math.min(1, (m - (top - 48)) / 48)) * room;
      if (h >= 1) cv.rect(i, base - h, 1, h, [86, 156, 214]);
    }
    if (audio.beats) for (const t of audio.beats.times) cv.rect(x(from + t), base - 9, 2, 9, [255, 214, 90]);
  }
  for (const f of fades) cv.rect(x(f[0]), base - room, x(f[1]) - x(f[0]), 5, [240, 240, 240]);
  for (const c of cuts) cv.rect(x(c) - 1, base - room, 2, room, [240, 240, 240]);
  cv.rect(0, base, W, 1, [90, 92, 100]);
  const every = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800].find((s) => (s / len) * W >= 110) || 3600;
  for (let t = Math.ceil(from / every) * every; t < from + len; t += every) {
    const s = clock(t, every < 1 ? 1 : 0);
    cv.rect(x(t), base, 1, 4, [160, 160, 168]);
    if (x(t) + s.length * GLYPH_W + 3 < W) cv.text(Math.round(x(t)) + 3, base - 2, s, [150, 152, 160]);
  }
  let free = -1;
  picks.forEach((t, i) => {
    const s = String(i + 1), px = Math.round(Math.min(Math.max(x(t) - (s.length * GLYPH_W) / 2, 0), W - s.length * GLYPH_W));
    cv.rect(x(t), y + GLYPH_H - 1, 1, 5, [255, 196, 0]);
    if (px > free) { cv.text(px, y, s, [255, 196, 0]); free = px + s.length * GLYPH_W + 2; }
  });
}
