// 95 printable ASCII glyphs, 10x20, 4-bit alpha, two pixels per byte, deflated.
// Rendered from DejaVu Sans Mono Bold (Bitstream Vera license, free to embed).
import zlib from 'node:zlib';

export const GLYPH_W = 10;
export const GLYPH_H = 20;
const packed = zlib.inflateSync(Buffer.from(
  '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', 'base64'));

/** Alpha (0-255) of pixel (x, y) in the glyph of a character code. */
export function glyphAlpha(code, x, y) {
  const i = (code < 32 || code > 126 ? 31 : code - 32) * GLYPH_W * GLYPH_H + y * GLYPH_W + x;
  const b = packed[i >> 1];
  return (i & 1 ? b & 15 : b >> 4) * 17;
}
