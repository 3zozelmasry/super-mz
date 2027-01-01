// Decodes a stretch of video once and keeps what the storyboard and the edit map need.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { passthrough } from '../core/ffmpeg.mjs';
import { SETTINGS, TIME } from '../core/platform.mjs';
import { inParallel, run, tmpFile, track } from '../core/process.mjs';
import { jpegSize, mpjpegParser, rawParser } from '../core/streams.mjs';
import { TH, TINY_BYTES, TW, meanDiff } from '../picture/motion.mjs';
import { ON_TIME } from '../sound/decode.mjs';
import { RATE, pcm16 } from '../sound/levels.mjs';
import { findShots, signature } from './shots.mjs';

const MAX_CANDIDATES = 400; // JPEGs kept per range for the storyboard to choose from

/**
 * Decodes [from, from + len] once and collects everything: thumbnails of all frames, JPEG candidates for the
 * storyboard, and the sound.
 */
async function decode(ff, file, info, from, len) {
  const v = info.video;
  // 4K and HEVC/AV1 are heavy for the processor; ffmpeg falls back by itself when the graphics card cannot help.
  if (v && (v.w * v.h > 2.4e6 || /hevc|av1|vp9/.test(v.codec)) && SETTINGS.hardwareDecoding) {
    try { const r = await decodeWith(ff, file, info, from, len, ['-hwaccel', 'auto']); if (r.sigs.length) return r; } catch { /* plain decoding below */ }
  }
  return decodeWith(ff, file, info, from, len, []);
}

function decodeWith(ff, file, info, from, len, hw) {
  const v = info.video, fps = v ? Math.min(v.fps, 60) : 0;
  const total = Math.ceil(len * fps);
  const every = Math.max(1, Math.ceil(total / MAX_CANDIDATES));
  const width = v ? Math.min(v.w, v.w >= v.h ? 960 : 720) : 0;
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'info', '-nostats', ...hw, '-ss', String(from), '-t', String(len), '-i', file];
  const vfr = passthrough(ff);
  const graph = [];
  if (v) {
    graph.push(`[0:v:0]fps=fps=${fps}:start_time=0,split=2[a][b]`,
      `[a]select='not(mod(n\\,${every}))',scale=${Math.floor(width / 2) * 2}:-2:flags=bicubic,setsar=1,format=yuvj420p[v]`,
      `[b]scale=${TW}:${TH}:flags=area,format=rgb24[t]`);
  }
  // The resampler on the way to our own analysis also keeps ffmpeg from mixing the channels down for the loudness meter.
  if (info.audio) graph.push(`[0:a:0]${ON_TIME},asplit=2[a0][m]`, `[a0]aresample=${RATE}[s]`, `[m]ebur128=peak=true:dualmono=1${ff.caps.quietMeter ? ':framelog=quiet' : ''},anullsink`);
  args.push('-filter_complex', graph.join(';'));
  if (v) {
    args.push('-map', '[v]', '-c:v', 'mjpeg', '-q:v', '3', ...vfr, '-f', 'mpjpeg', 'pipe:1',
      '-map', '[t]', '-c:v', 'rawvideo', ...vfr, '-f', 'rawvideo', 'pipe:3');
  }
  if (info.audio) args.push('-map', '[s]', '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:4');
  return new Promise((resolve, reject) => {
    const p = track(spawn(ff.path, args, { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'], windowsHide: true }));
    for (const s of p.stdio) s?.on('error', () => {});
    const out = { fps, every, jpegs: [], tinies: [], sigs: [], mads: [0], luma: [], pcm: [], err: '', cutShort: false };
    let prev = null, i = 0;
    const timer = setTimeout(() => { out.cutShort = true; p.kill('SIGKILL'); }, (TIME.limit - 10) * 1000); // leaves time to build the picture
    p.stdout.on('data', mpjpegParser((j) => out.jpegs.push(j)));
    p.stdio[3].on('data', rawParser(TINY_BYTES, (t) => {
      if (prev) out.mads.push(meanDiff(t, prev));
      let l = 0;
      const s = signature(t);
      for (let k = 0; k < s.length; k++) l += s[k];
      out.luma.push(l / s.length);
      out.sigs.push(s);
      if (i % every === 0) out.tinies.push(t);
      prev = t; i++;
    }));
    p.stdio[4].on('data', (d) => out.pcm.push(d));
    p.stderr.on('data', (d) => { out.err = (out.err + d).slice(-12000); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out.sigs.length && !out.pcm.length) return reject(new Error(`ffmpeg could not decode this part: ${out.err.trim().split('\n').slice(-2).join(' ').slice(0, 300)}`));
      out.pcm = pcm16(Buffer.concat(out.pcm));
      resolve(out);
    });
  });
}

const cache = []; // the last few analysed ranges, so a second question about the same part is instant
/** Everything known about [from, from + len] of a file. `wanted` is how many pictures the caller wants to choose. */
export async function analyse(ff, { file, key }, info, from, len, wanted) {
  for (const c of cache) {
    if (c.key !== key || from < c.from - 1e-3 || from + len > c.from + c.len + 1e-3) continue;
    // A short part of a long range has too few pictures to choose from: decode it again, closer.
    if (!info.video || c.every === 1 || (len * c.fps) / c.every >= wanted * 3) { cache.push(...cache.splice(cache.indexOf(c), 1)); return c; }
  }
  const d = await decode(ff, file, info, from, len);
  const seen = d.sigs.length ? d.sigs.length / d.fps : d.pcm.length / RATE;
  const res = { key, from, len: d.cutShort ? seen : len, cutShort: d.cutShort, fps: d.fps, every: d.every, mads: d.mads, luma: d.luma,
    ...findShots(d.sigs, d.mads, d.fps), pcm: d.pcm,
    lufs: +(/I:\s+(-?[\d.]+) LUFS/.exec(d.err.slice(d.err.lastIndexOf('Summary:')))?.[1] ?? NaN),
    truePeak: +(/Peak:\s+(-?[\d.]+) dBFS/.exec(d.err.slice(d.err.lastIndexOf('Summary:')))?.[1] ?? NaN) };
  const n = Math.min(d.jpegs.length, d.tinies.length);
  const size = n ? jpegSize(d.jpegs[0]) : null;
  res.frames = Array.from({ length: n }, (_, i) => ({ t: from + (i * d.every) / d.fps, n: i * d.every, jpeg: d.jpegs[i], tiny: d.tinies[i], w: size.w, h: size.h }));
  cache.push(res);
  if (cache.length > 4) cache.shift();
  return res;
}

/** Reads single frames straight from the file by seeking. Returns [{t, file, w, h} | null]. */
export function grab(ff, file, info, times, { width, crop }) {
  const v = info.video;
  const w = Math.max(2, Math.floor(Math.min(width, v.w * (crop ? crop[2] : 1)) / 2) * 2);
  const vf = [`scale=iw*sar:ih,setsar=1`];
  if (crop) vf.push(`crop=w=iw*${crop[2].toFixed(5)}:h=ih*${crop[3].toFixed(5)}:x=iw*${crop[0].toFixed(5)}:y=ih*${crop[1].toFixed(5)}`);
  vf.push(`scale=${w}:-2:flags=lanczos`, 'format=yuvj420p');
  return inParallel(times, Math.max(2, Math.min(5, os.cpus().length - 1)), async (t) => {
    const out = tmpFile('jpg');
    // Half a frame early: seeking returns the first frame at or after the position.
    const one = (at) => run(ff.path, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-ss', String(Math.max(0, at)), '-i', file, '-map', '0:v:0', '-frames:v', '1', '-vf', vf.join(','), '-c:v', 'mjpeg', '-q:v', '2', '-f', 'image2', '-update', '1', out], { timeout: 30000 });
    await one(t - 0.5 / v.fps);
    if (!fs.existsSync(out) || !fs.statSync(out).size) await one(t - 3 / v.fps); // the very end of the file
    try { const s = jpegSize(fs.readFileSync(out)); return s && { t, file: out, ...s }; } catch { return null; }
  });
}
