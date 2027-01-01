// A transparent RGBA layer for labels, rulers, curves and boxes. ffmpeg lays it over the finished picture.
import { GLYPH_H, GLYPH_W, glyphAlpha } from './font.mjs';

export class Canvas {
  constructor(w, h) { this.w = w; this.h = h; this.px = Buffer.alloc(w * h * 4); }
  rect(x, y, w, h, [r, g, b, a = 255]) {
    const x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
    if (x1 <= x || y1 <= y) return;
    const v = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
    const row = Buffer.alloc((x1 - x) * 4);
    for (let i = 0; i < row.length; i += 4) row.writeUInt32BE(v, i);
    for (let yy = y; yy < y1; yy++) row.copy(this.px, (yy * this.w + x) * 4);
  }
  frame(x, y, w, h, color, t = 2) {
    this.rect(x, y, w, t, color); this.rect(x, y + h - t, w, t, color);
    this.rect(x, y, t, h, color); this.rect(x + w - t, y, t, h, color);
  }
  text(x, y, s, [r, g, b] = [255, 255, 255]) {
    for (const ch of s) {
      const code = ch.charCodeAt(0);
      for (let gy = 0; gy < GLYPH_H; gy++) {
        for (let gx = 0; gx < GLYPH_W; gx++) {
          const a = glyphAlpha(code, gx, gy);
          const X = x + gx, Y = y + gy;
          if (!a || X < 0 || Y < 0 || X >= this.w || Y >= this.h) continue;
          const p = (Y * this.w + X) * 4, o = this.px, k = a / 255;
          // The label box underneath is opaque, so blending against what is there is enough.
          o[p] = o[p] * (1 - k) + r * k; o[p + 1] = o[p + 1] * (1 - k) + g * k; o[p + 2] = o[p + 2] * (1 - k) + b * k; o[p + 3] = Math.max(o[p + 3], a);
        }
      }
      x += GLYPH_W;
    }
  }
  label(x, y, s, bg = [0, 0, 0, 215], fg) {
    this.rect(x, y, s.length * GLYPH_W + 8, GLYPH_H + 1, bg);
    this.text(x + 4, y + 1, s, fg);
  }
}
