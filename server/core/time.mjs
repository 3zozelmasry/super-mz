// Times as people and editors write them.

/** 75.5 -> "1:15.50" */
export function clock(t, digits = 2) {
  const neg = t < 0 ? '-' : '';
  const k = 10 ** digits;
  const v = Math.round(Math.abs(t) * k) / k;
  const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), s = (v % 60).toFixed(digits).padStart(digits ? digits + 3 : 2, '0');
  return h ? `${neg}${h}:${String(m).padStart(2, '0')}:${s}` : `${neg}${m}:${s}`;
}

/** Accepts seconds or "m:ss.cc" / "h:mm:ss". */
export function parseTime(v, what) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, v);
  if (typeof v === 'string' && /^\s*(\d+:){0,2}\d+(\.\d+)?\s*$/.test(v)) return v.trim().split(':').reduce((a, x) => a * 60 + +x, 0);
  throw new Error(`${what} must be seconds or a time like "1:23.4"`);
}
