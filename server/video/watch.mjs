// video_watch: watches a video (or sound) file on this computer and answers with a storyboard plus an edit map.
import fs from 'node:fs';
import { needFfmpeg } from '../core/ffmpeg.mjs';
import { mediaFile } from '../core/files.mjs';
import { run } from '../core/process.mjs';
import { clock, parseTime } from '../core/time.mjs';
import { LIMITS, gridLayout } from '../picture/layout.mjs';
import { pickEven, pickMoments } from '../picture/moments.mjs';
import { renderSheet } from '../picture/sheet.mjs';
import { analyseAudio } from '../sound/analyse.mjs';
import { describeSound } from '../sound/describe.mjs';
import { RATE, pcm16 } from '../sound/levels.mjs';
import { grab } from './decode.mjs';
import { editMap, shifted } from './map.mjs';
import { headline, probe } from './probe.mjs';
import { STRIP, paintStrip } from './timeline.mjs';

const DENSE_SECONDS = 180; // up to this length every single frame is looked at
const span = (a, b, digits = 2) => `${clock(a, digits)}–${clock(b, digits)}`;

function regionFractions(region, v) {
  if (!v) throw new Error('region needs a video');
  const [x, y, w, h] = region.map(Number);
  const fx = Math.max(0, x / v.w), fy = Math.max(0, y / v.h);
  const r = [fx, fy, Math.min(w / v.w, 1 - fx), Math.min(h / v.h, 1 - fy)];
  if (!(r[2] > 0.004 && r[3] > 0.004)) throw new Error(`region ${region} is outside the ${v.w}x${v.h} picture`);
  return r;
}

async function picture(tiles, layout, maxBytes, paint) {
  const sheet = await renderSheet({ W: layout.W, H: layout.H, tiles }, { maxBytes, paint });
  for (const t of tiles) if (t.file) fs.rm(t.file, { force: true }, () => {});
  return sheet.jpeg;
}

// ---------------------------------------------------------- three answers ---

/** Exact frames at given times, in full quality. */
async function exactFrames(job, times) {
  const { ff, media, info, look } = job;
  if (!info.video) throw new Error('times needs a video');
  const end = Math.max(0, (info.duration ?? 0) - 0.5 / info.video.fps);
  const wanted = [].concat(times).slice(0, 36).map((t, i) => Math.min(parseTime(t, `times[${i}]`), end));
  const layout = gridLayout(wanted.length, look.aspect, { maxTokens: look.maxTokens, maxTile: look.width });
  const shots = await grab(ff, media.file, info, wanted, { width: layout.tiles[0].w * 1.1, crop: look.region });
  const tiles = shots.flatMap((g, i) => (g ? [{ ...layout.tiles[i], file: g.file, sw: g.w, sh: g.h, label: `${i + 1}  ${clock(g.t, 3)}` }] : []));
  if (!tiles.length) throw new Error('no frame could be read at those times');
  return { text: `${job.head}\nExact frames at ${shots.filter(Boolean).map((g) => clock(g.t, 3)).join(', ')}.`, images: [await picture(tiles, layout, look.maxBytes)] };
}

/** A long stretch: a quick overview by jumping through the file. */
async function overview(job, from, to, max) {
  const { ff, media, info, look } = job;
  const len = to - from;
  const times = Array.from({ length: max }, (_, i) => from + ((i + 0.5) * len) / max);
  const layout = gridLayout(max, look.aspect, { maxTokens: look.maxTokens, maxTile: look.width, extraH: STRIP + 4 });
  const listen = info.audio && len <= 1500
    ? run(ff.path, ['-nostdin', '-loglevel', 'error', '-ss', String(from), '-t', String(len), '-i', media.file, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { timeout: 25000 })
    : null;
  const shots = await grab(ff, media.file, info, times, { width: layout.tiles[0].w * 1.1, crop: look.region });
  const pcm = pcm16((await listen)?.stdout);
  const audio = pcm.length ? shifted(analyseAudio(pcm, { minPause: 0.8, wantBeats: false }), from) : null;
  const tiles = shots.flatMap((g, i) => (g ? [{ ...layout.tiles[i], file: g.file, sw: g.w, sh: g.h, label: `${i + 1}  ${clock(g.t, 0)}` }] : []));
  const lines = [job.head, `Overview of ${span(from, to)}: one frame every ${(len / max).toFixed(1)} s, not every frame was looked at. For cuts, motion and beats ask for a part of up to ${DENSE_SECONDS} s with from/to.`];
  const longest = [...(audio?.pauses ?? [])].sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, 12).sort((a, b) => a[0] - b[0]);
  if (longest.length) lines.push(`Long pauses in the sound: ${longest.map((p) => span(...p, 1)).join(', ')}`);
  const image = await picture(tiles, layout, look.maxBytes, (cv) => paintStrip(cv, layout.H - STRIP, { from, len, audio, cuts: [], fades: [], picks: times }));
  return { text: lines.join('\n'), images: [image] };
}

/** Up to three minutes: every frame is looked at. */
async function storyboard(job, from, to, max, args) {
  const { ff, media, info, look } = job;
  const map = await editMap(job, from, to, max, args.min_pause);
  const picks = choosePictures(map, max, args.pick === 'even');
  const layout = picks.length
    ? gridLayout(picks.length, look.aspect, { maxTokens: look.maxTokens, maxTile: look.width, extraH: STRIP + 4 })
    : { W: 1792, H: 224, tiles: [], bare: true }; // a sound file: the time line is the picture

  let shown = picks.map((f) => ({ t: f.t, jpeg: f.jpeg, w: f.w, h: f.h, crop: look.region }));
  const needed = picks.length ? layout.tiles[0].w / (look.region ? look.region[2] : 1) : 0;
  if (picks.length && needed > picks[0].w * 1.15 && info.video.w > picks[0].w) { // big tiles deserve the original pixels
    const sharp = await grab(ff, media.file, info, picks.map((f) => f.t), { width: layout.tiles[0].w * 1.1, crop: look.region });
    shown = shown.map((s, i) => (sharp[i] ? { ...sharp[i], t: s.t } : s));
  }
  const tiles = shown.map((s, i) => ({ ...layout.tiles[i], jpeg: s.jpeg, file: s.file, sw: s.w, sh: s.h, crop: s.crop, label: `${i + 1}  ${clock(s.t, 2)}` }));
  const image = await picture(tiles, layout, look.maxBytes, (cv) => paintStrip(cv, layout.bare ? 0 : layout.H - STRIP, { from, len: map.end - from, audio: map.audio, cuts: map.cuts, fades: map.fades, picks: shown.map((s) => s.t) }));
  return { text: describe(job, map, args.min_pause), images: [image] };
}

/** One frame for every shot first, the rest where most happens. */
function choosePictures({ frames, shots, from, end }, max, even) {
  if (!frames.length) return [];
  if (even) return pickEven(frames, max);
  const nearest = (s, t) => frames.reduce((b, f) => (f.t >= s.from && f.t < s.to && Math.abs(f.t - t) < Math.abs(b.t - t) ? f : b), { t: Infinity });
  const chosen = shots.length > 1 ? pickEven(shots, max).map((s) => nearest(s, s.from + (s.to - s.from) * 0.4)).filter((f) => f.jpeg) : [];
  const gap = Math.min(0.12, (end - from) / max / 3);
  for (const f of pickEven(pickMoments(frames, max, { first: true, minNew: 0.06, minStep: 0.2, spread: 0.7 }), Math.max(0, max - chosen.length))) {
    if (chosen.length < max && !chosen.some((g) => Math.abs(g.t - f.t) < gap)) chosen.push(f);
  }
  return chosen.sort((a, b) => a.t - b.t);
}

const pace = (m) => (m < 0.35 ? 'still' : m < 1.6 ? 'calm' : m < 5 ? 'moving' : 'fast');

function describePicture(map) {
  const { shots, fades, flashes, black } = map;
  const digits = map.fps > 31 || map.end - map.from < 20 ? 3 : 2;
  const lines = [];
  if (shots.length > 1) {
    const list = shots.slice(0, 60).map((s, i) => `${i + 1}) ${span(s.from, s.to, digits)} ${pace(s.motion)}${s.fade ? ' (after a dissolve)' : ''}`);
    lines.push(`${shots.length} shots: ${list.join(' | ')}${shots.length > 60 ? ` | … ${shots.length - 60} more` : ''}`);
  } else lines.push(`One continuous shot, ${pace(shots[0]?.motion ?? 0)}. No cuts.`);
  if (fades.length) lines.push(`Dissolves or fades: ${fades.map((f) => span(...f)).join(', ')}`);
  if (flashes.length) lines.push(`Flash or glitch frames: ${flashes.slice(0, 12).map((f) => `${clock(f.t, 3)} (${f.frames} frames)`).join(', ')}`);
  if (black.length) lines.push(`Black: ${black.slice(0, 12).map((b) => span(...b)).join(', ')}`);
  return lines;
}

function describe({ head, info }, map, minPause) {
  const lines = [head];
  if (map.from > 0.01 || map.end < (info.duration ?? 0) - 0.05) {
    lines.push(`Part ${span(map.from, map.end)}${map.cutShort ? ` (stopped at ${clock(map.end)} to answer in time; continue with from: ${map.end.toFixed(2)})` : ''}`);
  }
  if (info.video) lines.push(...describePicture(map));
  lines.push(...describeSound(map, minPause));
  lines.push('The strip under the pictures: blue = sound level, dark red = pauses, white lines = cuts, yellow ticks = beats, yellow numbers = the tiles.');
  return lines.join('\n');
}

// ------------------------------------------------------------------ tool ---

export async function videoWatch(args) {
  const ff = await needFfmpeg();
  const media = mediaFile(args.path);
  const info = await probe(ff, media.file);
  const v = info.video;
  const region = args.region ? regionFractions(args.region, v) : null;
  const detail = args.detail === 'normal' ? 'normal' : 'high';
  const look = {
    region,
    aspect: v ? (region ? (region[2] * v.w) / (region[3] * v.h) : v.w / v.h) : 16 / 9,
    width: v ? v.w * (region ? region[2] : 1) : 0,
    maxTokens: LIMITS.tokens[detail],
    maxBytes: detail === 'high' ? 640e3 : 430e3,
  };
  const job = { ff, media, info, look, head: headline(media.file, info) };
  if (args.times) return exactFrames(job, args.times);

  const total = info.duration ?? 0;
  const from = args.from === undefined ? 0 : parseTime(args.from, 'from');
  const to = args.to === undefined ? total || from + DENSE_SECONDS : Math.min(parseTime(args.to, 'to'), total || Infinity);
  if (!(to - from > 0.02)) throw new Error(`Nothing between ${clock(from)} and ${clock(to)}; the file is ${clock(total)} long`);
  const long = to - from > DENSE_SECONDS;
  const max = Math.min(64, Math.max(1, Math.round(args.frames ?? (long ? 36 : 24))));
  return v && long ? overview(job, from, to, max) : storyboard(job, from, to, max, args);
}
