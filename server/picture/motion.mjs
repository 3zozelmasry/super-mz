// What changed between two pictures, and where. Works on tiny RGB thumbnails (TW x TH) that ffmpeg makes of every frame.

export const TW = 128;
export const TH = 72;
export const TINY_BYTES = TW * TH * 3;
export const CELLS = TW * TH;
/** Changes smaller than this many cells are about the size of a moving mouse pointer or a blinking caret. */
export const POINTER_CELLS = 10;

const mask = new Uint8Array(CELLS), todo = new Int32Array(CELLS), group = new Int32Array(CELLS);

/**
 * Compares two thumbnails and groups what changed. Returns
 *   cells   how many cells changed in groups larger than a mouse pointer (or in all, if there are only small ones)
 *   box     their bounding box in cells [x0, y0, x1, y1)
 *   specks  boxes of pointer-sized spots elsewhere: every click moves the pointer, and that must not blow up the box
 *   mad     mean absolute difference, 0-255
 *   step    the largest change of a single counted cell, 0-255
 * Cells set in `ignore` only count when they change by more than `strong`. Groups that count are marked in `into`.
 */
export function diff(a, b, threshold, { ignore = null, strong = 255, into = null } = {}) {
  let cells = 0, sum = 0, step = 0, x0 = TW, y0 = TH, x1 = 0, y1 = 0;
  for (let y = 0, i = 0, p = 0; y < TH; y++) {
    for (let x = 0; x < TW; x++, i++, p += 3) {
      const r = Math.abs(a[p] - b[p]), g = Math.abs(a[p + 1] - b[p + 1]), l = Math.abs(a[p + 2] - b[p + 2]);
      sum += r + g + l;
      const limit = ignore !== null && ignore[i] ? strong : threshold;
      if (r > limit || g > limit || l > limit) {
        mask[i] = 1; cells++;
        const most = r > g ? (r > l ? r : l) : g > l ? g : l;
        if (most > step) step = most;
        if (x < x0) x0 = x;
        if (x >= x1) x1 = x + 1;
        if (y < y0) y0 = y;
        if (y >= y1) y1 = y + 1;
      } else mask[i] = 0;
    }
  }
  const mad = sum / (CELLS * 3);
  if (!cells) return { cells, mad, step, box: null, specks: [] };
  const all = [x0, y0, x1, y1];
  if (cells > CELLS * 0.25) {
    if (into) for (let i = 0; i < CELLS; i++) if (mask[i]) into[i] = 1;
    return { cells, mad, step, box: all, specks: [] };
  }
  let big = 0, box = null;
  const specks = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (mask[y * TW + x] !== 1) continue;
      let n = 0, top = 1;
      const g = [x, y, x + 1, y + 1];
      todo[0] = y * TW + x; mask[todo[0]] = 2;
      while (top) { // flood fill; gaps of one cell still belong together
        const i = todo[--top], cx = i % TW, cy = (i - cx) / TW;
        group[n++] = i;
        if (cx < g[0]) g[0] = cx;
        if (cx >= g[2]) g[2] = cx + 1;
        if (cy < g[1]) g[1] = cy;
        if (cy >= g[3]) g[3] = cy + 1;
        for (let ny = Math.max(0, cy - 2); ny <= Math.min(TH - 1, cy + 2); ny++) {
          for (let nx = Math.max(0, cx - 2); nx <= Math.min(TW - 1, cx + 2); nx++) { const j = ny * TW + nx; if (mask[j] === 1) { mask[j] = 2; todo[top++] = j; } }
        }
      }
      if (n <= 8 && g[2] - g[0] <= 4 && g[3] - g[1] <= 4) { specks.push(g); continue; }
      big += n; box = union(box, g);
      if (into) for (let k = 0; k < n; k++) into[group[k]] = 1;
    }
  }
  return box ? { cells: big, mad, step, box, specks } : { cells: Math.min(cells, POINTER_CELLS - 1), mad, step, box: all, specks };
}

/** Mean absolute difference alone, for decoding files at full speed. */
export function meanDiff(a, b) {
  let sum = 0;
  for (let i = 0; i < TINY_BYTES; i++) sum += Math.abs(a[i] - b[i]);
  return sum / TINY_BYTES;
}

export const union = (a, b) => (!a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);

/** Does a cell box touch a region given in fractions of the picture [x, y, w, h]? */
export function touches(box, reg) {
  if (!box) return false;
  if (!reg) return true;
  return box[0] / TW < reg[0] + reg[2] && box[2] / TW > reg[0] && box[1] / TH < reg[1] + reg[3] && box[3] / TH > reg[1];
}

/**
 * The part of the picture worth zooming into, in fractions [x, y, w, h], or null when the action covers most of it.
 * It has the shape of the whole picture, so that all tiles look alike.
 */
export function zoomBox(box, minFrac = 0.22, maxArea = 0.42) {
  if (!box) return null;
  const pad = 0.03;
  const [x0, y0, x1, y1] = [box[0] / TW - pad, box[1] / TH - pad, box[2] / TW + pad, box[3] / TH + pad];
  const side = Math.max(x1 - x0, y1 - y0, minFrac); // equal fractions keep the picture's own aspect ratio
  if (side * side > maxArea) return null;
  const inside = (middle) => Math.min(Math.max(middle - side / 2, 0), 1 - side);
  return [inside((x0 + x1) / 2), inside((y0 + y1) / 2), side, side];
}

/**
 * The same in the shape of what changed: a row in a list needs a low, wide picture and not half a screen. Between 1:2
 * and 4:1, or null when nearly everything changed. `aspect` is that of the whole screen.
 */
export function closeUp(box, aspect, minFrac = 0.22, maxArea = 0.5) {
  if (!box) return null;
  const pad = 0.03;
  let w = Math.min(1, Math.max((box[2] - box[0]) / TW + 2 * pad, minFrac)), h = Math.min(1, Math.max((box[3] - box[1]) / TH + 2 * pad, minFrac));
  h = Math.max(h, (w * aspect) / 4);
  w = Math.max(w, h / 2 / aspect);
  if (w * h > maxArea) return null;
  const inside = (middle, side) => Math.min(Math.max(middle - side / 2, 0), 1 - side);
  return [inside((box[0] + box[2]) / 2 / TW, w), inside((box[1] + box[3]) / 2 / TH, h), w, h];
}
