// Arranges tiles so that every image token shows as much picture as possible.

/** Claude reads images in 28x28 px patches, up to 2576 px a side and 4784 patches. Bigger pictures get shrunk. */
export const LIMITS = { side: 2576, tokens: { normal: 2700, high: 4784 } };
export const tokensOf = (w, h) => Math.ceil(w / 28) * Math.ceil(h / 28);
const GAP = 4;

const even = (n) => Math.max(2, Math.floor(n / 2) * 2);

/** Largest tile size for a cols x rows grid with the given extra height at the bottom. */
function tileFor(cols, rows, aspect, maxTokens, maxTile, extraH) {
  let w = Math.min((LIMITS.side - GAP * (cols - 1)) / cols, ((LIMITS.side - extraH - GAP * (rows - 1)) / rows) * aspect, maxTile);
  for (w = even(w); w > 40; w -= 2) {
    const h = even(w / aspect);
    if (tokensOf(cols * w + GAP * (cols - 1), rows * h + GAP * (rows - 1) + extraH) <= maxTokens) return { w, h };
  }
  return { w: 40, h: even(40 / aspect) };
}

/** Plain grid of n equal tiles. */
export function gridLayout(n, aspect, { maxTokens, maxTile, extraH = 0 }) {
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const t = tileFor(cols, rows, aspect, maxTokens, maxTile, extraH);
    const empty = cols * rows - n;
    const shape = (cols * t.w) / (rows * t.h + extraH); // among similar sizes prefer a wide sheet
    const score = t.w * t.h * (1 - 0.02 * empty) * (1 - 0.06 * Math.abs(Math.log2(shape / 1.6)));
    if (!best || score > best.score) best = { score, cols, rows, ...t };
  }
  const { cols, rows, w, h } = best;
  return {
    W: cols * w + GAP * (cols - 1), H: rows * h + GAP * (rows - 1) + extraH,
    tiles: Array.from({ length: n }, (_, i) => ({ x: (i % cols) * (w + GAP), y: Math.floor(i / cols) * (h + GAP), w, h })),
  };
}

/**
 * n small tiles along the top and left, and the last frame large in the bottom right corner. Among all grids where the
 * last frame covers k x k cells it takes the one that gives both the big picture and the small tiles the most room.
 */
export function heroLayout(n, aspect, { maxTokens, maxTile }) {
  let best = null;
  for (let k = 1; k <= 6; k++) {
    for (let cols = k; cols <= k + 3; cols++) {
      for (let rows = k; rows <= k + 3; rows++) {
        const free = cols * rows - k * k;
        if (free < n) continue;
        const t = tileFor(cols, rows, aspect, maxTokens, Math.ceil(maxTile / k), 0);
        const score = 0.6 * Math.log(k * t.w) + 0.4 * Math.log(t.w) - 0.25 * ((free - n) / (cols * rows));
        if (!best || score > best.score) best = { score, cols, rows, k, ...t };
      }
    }
  }
  const { cols, rows, k, w, h } = best;
  const at = (c, r) => ({ x: c * (w + GAP), y: r * (h + GAP), w, h });
  const cells = [];
  for (let r = 0; r < rows - k; r++) for (let c = 0; c < cols; c++) cells.push(at(c, r));
  for (let r = rows - k; r < rows; r++) for (let c = 0; c < cols - k; c++) cells.push(at(c, r));
  const hero = { ...at(cols - k, rows - k), w: k * w + GAP * (k - 1), h: k * h + GAP * (k - 1) };
  return { W: cols * (w + GAP) - GAP, H: rows * (h + GAP) - GAP, tiles: [...cells.slice(0, n), hero] };
}
