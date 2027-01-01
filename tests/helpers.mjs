// Makes the test media once per machine and offers a few small helpers. Nothing binary is stored in the repository.
import './setup.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findFfmpeg } from '../server/core/ffmpeg.mjs';
import { run } from '../server/core/process.mjs';
import { fromPcm } from '../server/sound/decode.mjs';
import { makeEffect, wavFile } from '../server/sound/effects.mjs';

export const ff = await findFfmpeg();
export const skip = ff ? false : 'ffmpeg is not installed';
// New media whenever the code that makes them has changed.
const MADE_BY = ['../server/sound/effects.mjs', './helpers.mjs'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('');
export const DIR = path.join(os.tmpdir(), `super-mz-tests-${crypto.createHash('sha256').update(MADE_BY).digest('hex').slice(0, 8)}`);
fs.mkdirSync(DIR, { recursive: true });

export async function ffmpeg(...args) {
  const r = await run(ff.path, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout: 120000 });
  if (r.code !== 0) throw new Error(r.stderr);
  return r.stdout;
}

/** Path of a test file; `build(file)` makes it when it is not there yet. */
export async function media(name, build) {
  const file = path.join(DIR, name);
  if (!fs.existsSync(file)) {
    const part = path.join(DIR, `part-${process.pid}-${name}`);
    await build(part);
    fs.renameSync(part, file);
  }
  return file;
}

export const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;
export const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
/** Hash of the picture packets of a file: equal only if the video was copied bit for bit. */
export const pictureHash = async (file) => sha(await ffmpeg('-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'h264', 'pipe:1'));
/** Mono samples of a file at any rate, as floats. */
export async function samples(file, rate = 48000, extra = []) {
  const raw = await ffmpeg('-i', file, '-map', '0:a:0', ...extra, '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1');
  return fromPcm(raw);
}
export const levelOf = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return 10 * Math.log10(s / (b - a) + 1e-12); };

/** Repeatable white noise, -1..1. */
export function randomNoise(seed) {
  let s = seed;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2147483648 - 1; };
}

/** A drum loop: kick on every beat, a noisy snare on every second one, hats in between, and a bass line. */
export function drums({ bpm, first, seconds, rate = 44100 }) {
  const n = Math.round(seconds * rate), x = new Float32Array(n), beat = 60 / bpm;
  const noise = randomNoise(9);
  const add = (t, len, fn) => { const s = Math.round(t * rate); for (let i = 0; i < len * rate && s + i < n; i++) x[s + i] += fn(i / rate); };
  for (let k = 0; first + k * beat < seconds; k++) {
    const t = first + k * beat;
    add(t, 0.25, (u) => 0.8 * Math.sin(2 * Math.PI * (55 * u + 30 * (1 - Math.exp(-u * 30)) / 10)) * Math.exp(-u * 14));
    if (k % 2) add(t, 0.18, (u) => 0.35 * noise() * Math.exp(-u * 22));
    add(t + beat / 2, 0.05, (u) => 0.12 * noise() * Math.exp(-u * 80));
    add(t, beat * 0.9, (u) => 0.12 * Math.sin(2 * Math.PI * [98, 98, 123, 82][k % 4] * u) * Math.min(1, u * 60));
  }
  return { left: x, right: x, rate };
}

/** Effects laid out in silence. cues: [{ make, at, seconds, pitch }], `at` is where the moment of the effect belongs. */
export function effectTrack(seconds, cues, rate = 48000) {
  const n = Math.round(seconds * rate), left = new Float32Array(n), right = new Float32Array(n);
  for (const { make, at, ...how } of cues) {
    const e = makeEffect(make, { seed: 5, ...how }), from = Math.round((at - e.hit) * rate);
    e.left.forEach((v, k) => { if (from + k < n) { left[from + k] += v; right[from + k] += e.right[k]; } });
  }
  return { left, right, rate };
}

export const drumFile = (bpm, first = 0.3, seconds = 20) => media(`drums-${bpm}-${first}-${seconds}.wav`, async (f) => fs.writeFileSync(f, wavFile(drums({ bpm, first, seconds }))));

/** 16 s: hard cuts at 4, 7 and 9.5 s, a dissolve from 12 to 13 s, drums at 120 BPM with the first beat at 0.3 s. */
export const montage = () => media('montage.mp4', async (f) => {
  const s = 'size=640x360:rate=30';
  await ffmpeg('-f', 'lavfi', '-i', `testsrc2=${s}:duration=4`, '-f', 'lavfi', '-i', `mandelbrot=${s}`, '-f', 'lavfi', '-i', `smptehdbars=${s}:duration=2.5`,
    '-f', 'lavfi', '-i', `life=${s}:mold=10:ratio=0.1:death_color=#C83232:life_color=#00ff00:seed=5`, '-f', 'lavfi', '-i', `testsrc=${s}:duration=4`, '-i', await drumFile(120, 0.3, 16),
    '-filter_complex', '[1]trim=duration=3[m];[3]trim=duration=3.5,setpts=PTS-STARTPTS[l];[0]format=yuv420p,setsar=1[a];[m]format=yuv420p,setsar=1[b];[2]format=yuv420p,setsar=1[c];[l]format=yuv420p,setsar=1[d];[4]format=yuv420p,setsar=1[e];[a][b][c]concat=n=3[abc];[d][e]xfade=duration=1:offset=2.5[de];[abc][de]concat=n=2[v]',
    '-map', '[v]', '-map', '5:a', '-t', '16', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', f);
});

/** 6 s without any sound: grey, a white box that jumps in at 2 s, and a cut to a pattern at 4 s. */
export const silentClip = () => media('silent.mp4', (f) => ffmpeg('-f', 'lavfi', '-i', 'color=c=0x404040:size=640x360:rate=30:duration=4', '-f', 'lavfi', '-i', 'smptebars=size=640x360:rate=30:duration=2',
  '-filter_complex', "[0]drawbox=x=200:y=100:w=240:h=160:color=white:t=fill:enable='gte(t,2)',format=yuv420p[a];[1]format=yuv420p[b];[a][b]concat=n=2[v]", '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', f));

/** One effect as a file. */
export const effectFile = (name, options = {}) => media(`${name}-${sha(JSON.stringify(options)).slice(0, 8)}.wav`, async (f) => fs.writeFileSync(f, wavFile(makeEffect(name, options))));
