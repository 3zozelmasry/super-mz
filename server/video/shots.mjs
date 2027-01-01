// Finds cuts, flashes and dissolves from a very small copy of every frame.
import { TW } from '../picture/motion.mjs';

const SW = 32, SH = 18; // very small signature kept for every frame
/** 32x18 copy of a 128x72 thumbnail. */
export function signature(t) {
  const s = new Uint8Array(SW * SH * 3);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) for (let c = 0; c < 3; c++) {
    let v = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) v += t[((y * 4 + j) * TW + x * 4 + i) * 3 + c];
    s[(y * SW + x) * 3 + c] = v >> 4;
  }
  return s;
}
function sigDiff(a, b) {
  let sum = 0, moved = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    sum += d;
    if (d > 48) moved++;
  }
  return { mad: sum / a.length, moved: moved / (SW * SH) };
}
export const mean = (a) => { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : 0; };

/** Hard cuts, one-frame flashes and dissolves from per-frame signatures. */
export function findShots(sigs, mads, fps) {
  const n = sigs.length;
  const cuts = [], flashes = [], fades = [];
  const near = (i, k) => mads[Math.min(n - 1, Math.max(1, i + k))] ?? 0;
  for (let i = 1; i < n; i++) {
    const m = mads[i];
    if (m < 9) continue;
    const around = (near(i, -3) + near(i, -2) + near(i, -1) + near(i, 1) + near(i, 2) + near(i, 3)) / 6;
    const s = sigDiff(sigs[i - 1], sigs[i]);
    if (s.moved < 0.3 || m < 2.4 * (Math.min(around, (around * 6 - Math.max(near(i, -1), near(i, 1))) / 5) + 1.5)) continue;
    let back = 0; // does the old picture return within a few frames?
    for (let k = 1; k <= Math.max(3, Math.round(fps * 0.15)) && i + k < n; k++) if (sigDiff(sigs[i - 1], sigs[i + k]).moved < 0.08) { back = k; break; }
    if (back) { flashes.push([i, i + back]); i += back; } else cuts.push(i);
  }
  // In a dissolve every picture in between is a mix of the first and the last one, and the change is faster than what
  // the shots do before and after it. Camera moves and animations fail the first test, slow drifts the second.
  const step = Math.max(1, Math.round(fps / 15));
  const pts = [];
  for (let i = 0; i < n; i += step) pts.push(i);
  const steps = pts.map((p, i) => (i ? sigDiff(sigs[pts[i - 1]], sigs[p]).mad : 0));
  const hit = (a, b) => cuts.some((c) => c > a && c <= b) || flashes.some(([x, y]) => y > a && x <= b);
  const isMix = (a, b) => {
    const A = sigs[pts[a]], B = sigs[pts[b]];
    let bb = 0;
    for (let i = 0; i < A.length; i++) bb += (B[i] - A[i]) ** 2;
    let before = -0.05, first = a, last = b; // where the mix really starts and ends
    for (let m = a + 1; m < b; m++) {
      const M = sigs[pts[m]];
      let w = 0, rest = 0;
      for (let i = 0; i < A.length; i++) w += (M[i] - A[i]) * (B[i] - A[i]);
      w /= bb;
      for (let i = 0; i < A.length; i++) rest += (M[i] - A[i] - w * (B[i] - A[i])) ** 2;
      if (w < before - 0.03 || Math.sqrt(rest / bb) > 0.24) return null;
      before = w;
      if (w < 0.05) first = m;
      if (w > 0.95 && last === b) last = m;
    }
    return last - first >= 2 ? { from: pts[first], to: pts[last], b } : null;
  };
  for (let a = 0; a < pts.length - 3; a++) {
    let sum = 0, best = null;
    for (let b = a + 1; b < pts.length && (pts[b] - pts[a]) / fps <= 2.5; b++) {
      sum += steps[b];
      if (steps[b] < 0.6 || hit(pts[a], pts[b])) break;
      const net = sigDiff(sigs[pts[a]], sigs[pts[b]]);
      if (b - a < 3 || net.mad < 14 || net.moved < 0.45 || sum / net.mad > 1.3) continue;
      const rate = sum / (b - a);
      const calm = (x, y) => { const v = steps.slice(Math.max(1, x), Math.max(1, y)).filter((_, i) => !hit(pts[Math.max(1, x) + i - 1], pts[Math.max(1, x) + i])); return v.length < 2 || mean(v) * 1.7 < rate; };
      if (calm(a - 5, a) && calm(b + 1, b + 6)) best = isMix(a, b) || best;
    }
    if (best) { fades.push(best); a = best.b; }
  }
  return { cuts, flashes, fades };
}
