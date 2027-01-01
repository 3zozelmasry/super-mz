// Renders tiles and a drawn layer into one JPEG with a single ffmpeg call.
import fs from 'node:fs';
import { needFfmpeg } from '../core/ffmpeg.mjs';
import { run, tmpFile } from '../core/process.mjs';
import { Canvas } from './canvas.mjs';

const BACKGROUND = '0x121214';

/**
 * Renders tiles onto one JPEG.
 * tiles: [{x, y, w, h, file | jpeg, sw, sh, crop: [x, y, w, h] fractions | null, label, box: fractions | null}]
 * paint(canvas) can draw more on top (sound strip, notes).
 */
export async function renderSheet({ W, H, tiles }, { maxBytes, paint } = {}) {
  const ff = await needFfmpeg();
  const canvas = new Canvas(W, H);
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error'];
  const temp = [];
  const chains = [];
  tiles.forEach((t, i) => {
    let file = t.file;
    if (!file) { file = tmpFile('jpg'); fs.writeFileSync(file, t.jpeg); temp.push(file); }
    const c = t.crop || [0, 0, 1, 1];
    const cw = c[2] * t.sw, scale = t.w / cw;
    // Decoding at half size is several times faster and invisible in a tile that small.
    const low = t.jpeg && scale <= 0.36 ? ['-lowres', '1'] : [];
    args.push(...low, '-i', file);
    const f = (n) => n.toFixed(5);
    const crop = t.crop ? `crop=w=iw*${f(c[2])}:h=ih*${f(c[3])}:x=iw*${f(c[0])}:y=ih*${f(c[1])},` : '';
    chains.push(`[${i}:v]${crop}scale=${t.w}:${t.h}:flags=${scale < 0.5 ? 'area' : 'lanczos'},setsar=1,format=yuv444p[t${i}]`);
    if (t.box) {
      const [bx, by, bw, bh] = [(t.box[0] - c[0]) / c[2], (t.box[1] - c[1]) / c[3], t.box[2] / c[2], t.box[3] / c[3]];
      const x0 = Math.max(0, bx), y0 = Math.max(0, by), x1 = Math.min(1, bx + bw), y1 = Math.min(1, by + bh);
      if (x1 > x0 && y1 > y0) canvas.frame(t.x + x0 * t.w, t.y + y0 * t.h, (x1 - x0) * t.w, (y1 - y0) * t.h, t.boxColor || [255, 196, 0, 255], 2);
    }
    if (t.label) canvas.label(t.x, t.y, t.label, t.labelBg);
  });
  paint?.(canvas);
  const overlay = tmpFile('rgba');
  fs.writeFileSync(overlay, canvas.px);
  temp.push(overlay);
  args.push('-f', 'rawvideo', '-pix_fmt', 'rgba', '-video_size', `${W}x${H}`, '-i', overlay);
  const n = tiles.length;
  const place = n === 0 ? null : n === 1
    ? `[t0]pad=${W}:${H}:${tiles[0].x}:${tiles[0].y}:color=${BACKGROUND}[g]`
    // The overlay input doubles as a full-size transparent layer, so the canvas always has the right dimensions.
    : `${tiles.map((_, i) => `[t${i}]`).join('')}xstack=inputs=${n}:layout=${tiles.map((t) => `${t.x}_${t.y}`).join('|')}:fill=${BACKGROUND},pad=${W}:${H}:0:0:color=${BACKGROUND}[g]`;
  const graph = n ? `${chains.join(';')};${place};[g][${n}:v]overlay=0:0:format=yuv444,format=yuvj420p[o]` : '[0:v]format=yuvj420p[o]';
  const encode = (q) => run(ff.path, [...args, '-filter_complex', graph, '-map', '[o]', '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', String(q), '-f', 'image2pipe', 'pipe:1'], { timeout: 45000 });
  try {
    let q = 4;
    let r = await encode(q);
    for (let i = 0; i < 3 && r.stdout.length > maxBytes; i++) {
      q = Math.min(28, Math.ceil(q * Math.max(1.35, (r.stdout.length / maxBytes) * 1.15)));
      r = await encode(q);
    }
    if (r.code !== 0 || !r.stdout.length) throw new Error(`ffmpeg could not build the picture: ${r.stderr.trim().split('\n').slice(-2).join(' ').slice(0, 300)}`);
    return { jpeg: r.stdout, w: W, h: H, q };
  } finally { for (const f of temp) fs.rm(f, { force: true }, () => {}); }
}
