// Draws sound so that it can be read: pitch upwards, time to the right, brighter = louder.
import { GLYPH_H, GLYPH_W } from '../picture/font.mjs';
import { FRAME_SECONDS, MELS as BANDS } from './yamnet.mjs';

const STOPS = [[0, 10, 8, 26], [0.25, 74, 20, 110], [0.5, 176, 45, 98], [0.72, 240, 112, 46], [0.9, 252, 204, 70], [1, 252, 255, 210]];
const PALETTE = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255, k = Math.max(1, STOPS.findIndex((s) => s[0] >= v)), [a, b] = [STOPS[k - 1], STOPS[k]], f = (v - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((c) => Math.round(a[c] + f * (b[c] - a[c])));
});
const melOf = (hz) => 1127 * Math.log(1 + hz / 700);

/** Paints the log-mel rows of [from, from + len] into a box. `offset` is the time of the first row. */
export function paintSpectrogram(canvas, { x, y, w, h }, mel, { from, len, offset = 0, rowSeconds = FRAME_SECONDS }) {
  const rows = mel.length / BANDS;
  let top = -20;
  for (const v of mel) if (v > top) top = v;
  const range = 6.5; // natural log units, about 56 dB
  for (let px = 0; px < w; px++) {
    const a = Math.floor((from - offset + (px / w) * len) / rowSeconds), b = Math.max(a + 1, Math.floor((from - offset + ((px + 1) / w) * len) / rowSeconds));
    for (let py = 0; py < h; py++) {
      const k = Math.min(BANDS - 1, Math.floor(((h - 1 - py) / h) * BANDS));
      let v = -20;
      for (let r = Math.max(0, a); r < Math.min(rows, b); r++) if (mel[r * BANDS + k] > v) v = mel[r * BANDS + k];
      const c = PALETTE[Math.max(0, Math.min(255, Math.round(((v - top + range) / range) * 255)))];
      const p = ((y + py) * canvas.w + x + px) * 4;
      canvas.px[p] = c[0]; canvas.px[p + 1] = c[1]; canvas.px[p + 2] = c[2]; canvas.px[p + 3] = 255;
    }
  }
  const low = melOf(125), high = melOf(7500);
  for (const hz of [250, 500, 1000, 2000, 4000]) {
    const py = Math.round(y + h - ((melOf(hz) - low) / (high - low)) * h), s = hz >= 1000 ? `${hz / 1000}k` : String(hz);
    canvas.rect(x, py, 6, 1, [255, 255, 255, 150]);
    canvas.rect(x + 7, py - GLYPH_H / 2, s.length * GLYPH_W + 2, GLYPH_H, [0, 0, 0, 110]);
    canvas.text(x + 8, py - GLYPH_H / 2, s, [210, 210, 215]);
  }
}
