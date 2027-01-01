// A coordinate ruler around the last tile, so that a position in the picture can be read off as a screen position.
import { GLYPH_H, GLYPH_W } from '../picture/font.mjs';

const LEFT = 46, TOP = GLYPH_H + 4;
const TICK = [150, 150, 155], NUMBER = [205, 205, 210];
const STEPS = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000];

/** Marks along one axis: calls draw(pixel, number) for round numbers at least `room` pixels apart. */
function marks(from, length, pixels, room, draw) {
  const step = STEPS.find((s) => (s / length) * pixels >= room) ?? STEPS.at(-1);
  for (let v = Math.ceil(from / step) * step; v <= from + length; v += step) draw(((v - from) / length) * pixels, String(v));
}

/**
 * Shrinks a tile to make room for the ruler. `crop` is the visible part of the screen in fractions, `unit` the size of
 * the screen in the reader's coordinates. Returns the new tile and a paint function, or paint: null for tiny tiles.
 */
export function withRuler(tile, crop, unit, label) {
  const w = Math.floor((tile.w - LEFT) / 2) * 2;
  const h = Math.min(Math.floor((w * tile.h) / tile.w / 2) * 2, Math.floor((tile.h - TOP) / 2) * 2);
  if (w < 260 || h < 140) return { tile, paint: null };
  const inner = { ...tile, x: tile.x + LEFT, y: tile.y + TOP, w, h };
  const [cx, cy, cw, ch] = crop || [0, 0, 1, 1];
  const labelEnd = tile.x + label.length * GLYPH_W + 14; // the label sits in the ruler band, clear of the picture
  const paint = (canvas) => {
    canvas.label(tile.x, tile.y, label);
    marks(cx * unit.w, cw * unit.w, w, 74, (p, s) => {
      canvas.rect(inner.x + p, inner.y - 5, 2, 5, TICK);
      const width = s.length * GLYPH_W;
      const x = Math.round(Math.min(inner.x + p - width / 2, tile.x + tile.w - width));
      if (x >= labelEnd) canvas.text(x, tile.y, s, NUMBER);
    });
    marks(cy * unit.h, ch * unit.h, h, 40, (p, s) => {
      canvas.rect(inner.x - 5, inner.y + p, 5, 2, TICK);
      const y = Math.round(Math.min(Math.max(inner.y + p - GLYPH_H / 2, inner.y), inner.y + h - GLYPH_H));
      canvas.text(inner.x - 7 - s.length * GLYPH_W, y, s, NUMBER);
    });
  };
  return { tile: inner, paint };
}
