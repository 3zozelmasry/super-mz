// sound_listen: hears a recording and answers with a picture of it and a list of what happens when.
import { needFfmpeg } from '../core/ffmpeg.mjs';
import { mediaFile } from '../core/files.mjs';
import { inParallel } from '../core/process.mjs';
import { clock, parseTime } from '../core/time.mjs';
import { renderSheet } from '../picture/sheet.mjs';
import { accents } from '../video/accents.mjs';
import { editMap } from '../video/map.mjs';
import { headline, probe } from '../video/probe.mjs';
import { STRIP, paintStrip } from '../video/timeline.mjs';
import { loadEars, readSamples } from './decode.mjs';
import { describeSound } from './describe.mjs';
import { findSounds } from './events.mjs';
import { colour, rememberSound, saveIndex, soundLine } from './library.mjs';
import { listenThrough, sections } from './names.mjs';
import { fromBeat, standOut } from './pick.mjs';
import { paintSpectrogram } from './spectrogram.mjs';
import { IN_SYNC, matchSync } from './sync.mjs';
import { MODEL_RATE } from './yamnet.mjs';

const LONGEST = 180;
const CONTEXT = 40; // seconds that are enough to know what is usual in a recording
const WIDTH = 1792, SPECTRUM = 220;
const range = (a, b) => `${clock(a, 1)}–${clock(b, 1)}`;
const ms = (s) => `${s >= 0 ? '+' : '−'}${Math.round(Math.abs(s) * 1000)} ms`;

/**
 * Everything heard between two times: named sounds, stretches of speech and music, and the spectrogram. It listens a
 * little beyond both ends: whether a sound is special shows only next to enough others. All times are in the file.
 */
async function hear(ff, media, from, to, { total, beats, marks, max }) {
  const beyond = Math.max(0, (CONTEXT - (to - from)) / 2), begin = Math.max(0, from - beyond), end = Math.min(total || to, to + beyond);
  const x = await readSamples(ff, media.file, begin, end - begin);
  const ears = loadEars(), mel = ears.spectrogram(x);
  const looks = listenThrough(ears, mel), parts = sections(ears, looks, x.length / MODEL_RATE), all = findSounds(x, mel);
  const inside = (s) => s.hit >= from - begin && s.hit <= to - begin;
  const grid = beats && { ...beats, times: beats.times.map((t) => t - begin) };
  const picked = standOut(ears, mel, all, { looks, parts, beats: grid, marks: marks.map((t) => t - begin), max, inside });
  return {
    mel, begin, found: all.filter(inside).length,
    sounds: picked.map((s) => ({ ...s, start: s.start + begin, hit: s.hit + begin, end: s.end + begin })),
    parts: parts.map((p) => ({ ...p, from: Math.max(from, p.from + begin), to: Math.min(to, p.to + begin) })).filter((p) => p.to - p.from > 0.5),
  };
}

// --------------------------------------------------------------- picture ---

/** Film strip, spectrogram and time line, all on the same clock from left to right. */
async function draw(info, map, heard) {
  const { from, end } = map, len = end - from;
  const tiles = [];
  let film = 0;
  if (info.video) {
    const aspect = info.video.w / info.video.h, h = aspect >= 1 ? 100 : 168;
    const n = Math.max(4, Math.min(24, Math.floor(WIDTH / (h * aspect)))), step = WIDTH / n, w = Math.floor(Math.min(step - 2, h * aspect) / 2) * 2;
    for (let i = 0; i < n && map.frames.length; i++) { // each picture stands where its moment is
      const t = from + (i * len) / n;
      const f = map.frames.reduce((best, x) => (Math.abs(x.t - t) < Math.abs(best.t - t) ? x : best));
      tiles.push({ x: Math.round(i * step), y: 0, w, h, jpeg: f.jpeg, sw: f.w, sh: f.h });
    }
    film = h + 4;
  }
  const H = Math.ceil((film + SPECTRUM + STRIP) / 28) * 28, spectrum = H - film - STRIP;
  const x = (t) => ((t - from) / len) * WIDTH;
  const { jpeg } = await renderSheet({ W: WIDTH, H, tiles }, {
    maxBytes: 430e3,
    paint(canvas) {
      paintSpectrogram(canvas, { x: 0, y: film, w: WIDTH, h: spectrum }, heard.mel, { from, len, offset: heard.begin });
      for (const c of map.cuts) canvas.rect(x(c) - 1, film, 2, spectrum, [255, 255, 255, 190]);
      for (const s of heard.sounds) for (let y = film; y < film + spectrum; y += 8) canvas.rect(x(s.hit), y, 1, 4, [255, 214, 90, 230]);
      paintStrip(canvas, H - STRIP, { from, len, audio: map.audio, cuts: map.cuts, fades: map.fades, picks: heard.sounds.map((s) => s.hit) });
    },
  });
  return jpeg;
}

// ----------------------------------------------------------------- words ---

const soundWords = (s, i) => {
  const what = s.names.length ? s.names.map((n) => `${n.name} ${n.score.toFixed(2)}`).join(', ') : 'unnamed';
  const when = s.kind === 'swell' ? `swells from ${clock(s.start, 2)}, loudest at ${clock(s.hit, 3)}` : clock(s.hit, 3);
  return `${i + 1}) ${when} · ${s.level.toFixed(0)} dB · ${colour(s.hz)} · ${what}`;
};

function syncWords(map, heard, beats) {
  const found = accents(map);
  if (!found.length) return [];
  const number = new Map(heard.sounds.map((s, i) => [s, i + 1]));
  const pairs = matchSync(found, heard.sounds);
  const good = pairs.filter((p) => p.state === 'in sync'), off = pairs.filter((p) => p.state === 'late' || p.state === 'early'), silent = pairs.filter((p) => p.state === 'silent');
  const at = (p) => `${p.what} ${clock(p.t, 3)}`;
  const lines = [`Picture against sound (${found.length} accents; within ${IN_SYNC * 1000} ms counts as in sync):`];
  if (good.length) lines.push(`- in sync: ${good.map((p) => `${at(p)} with sound ${number.get(p.sound)} (${ms(p.offset)})`).join('; ')}`);
  if (off.length) lines.push(`- off: ${off.map((p) => `${at(p)}: sound ${number.get(p.sound)} is ${Math.round(Math.abs(p.offset) * 1000)} ms ${p.state}`).join('; ')}`);
  if (silent.length) lines.push(`- no sound of their own: ${silent.slice(0, 40).map(at).join('; ')}${silent.length > 40 ? '; …' : ''}`);
  if (beats && map.cuts.length) lines.push(`- cuts against the beat: ${map.cuts.slice(0, 40).map((t) => `${clock(t, 3)} ${ms(fromBeat(t, beats))}`).join('; ')}`);
  return lines;
}

// ------------------------------------------------------------------ tool ---

async function compare(ff, paths) {
  const files = paths.map((p, i) => mediaFile(p, `paths[${i}]`));
  const lines = await inParallel(files, 3, async (media, i) => {
    try { return `${i + 1}) ${soundLine(media.file, await rememberSound(ff, media))}`; } catch (e) { return `${i + 1}) ${media.file}: ${e.message}`; }
  });
  saveIndex();
  return { text: `${files.length === 1 ? '1 sound' : `${files.length} sounds`}, as heard:\n${lines.join('\n')}` };
}

export async function soundListen(args) {
  const ff = await needFfmpeg();
  if (args.paths) return compare(ff, args.paths);
  if (!args.path) throw new Error('path is required (or paths, to compare sounds)');
  const media = mediaFile(args.path);
  const info = await probe(ff, media.file);
  const total = info.duration ?? 0;
  const from = args.from === undefined ? 0 : parseTime(args.from, 'from');
  let to = args.to === undefined ? total || from + LONGEST : Math.min(parseTime(args.to, 'to'), total || Infinity);
  if (!(to - from > 0.02)) throw new Error(`Nothing between ${clock(from)} and ${clock(to)}; the file is ${clock(total)} long`);
  const more = to - from > LONGEST ? to : 0;
  if (more) to = from + LONGEST;

  const map = await editMap({ ff, media, info }, from, to);
  const lines = [headline(media.file, info)];
  if (map.from > 0.01 || map.end < total - 0.05) lines.push(`Part ${range(map.from, map.end)}${more || map.cutShort ? `; go on with from: ${map.end.toFixed(2)}` : ''}`);
  if (!info.audio) {
    const spots = accents(map).slice(0, 60).map((a) => `${a.what} ${clock(a.t, 3)}`);
    lines.push('This video has no sound track.', spots.length ? `Accents that could carry a sound: ${spots.join('; ')}` : 'Nothing in the picture stands out as a place for a sound.');
    return { text: lines.join('\n') };
  }
  const beats = map.audio?.beats ? { ...map.audio.beats, times: map.audio.beats.times.map((t) => t + map.from) } : null;
  const heard = await hear(ff, media, map.from, map.end, { total, beats, marks: accents(map).map((a) => a.t), max: Math.min(80, Math.max(1, Math.round(args.sounds ?? 30))) });

  lines.push(...describeSound({ ...map, audio: map.audio && { ...map.audio, pauses: [] } }));
  for (const kind of ['speech', 'singing', 'music']) {
    const list = heard.parts.filter((p) => p.kind === kind);
    if (list.length) lines.push(`${kind[0].toUpperCase()}${kind.slice(1)}: ${list.map((p) => range(p.from, p.to)).join(', ')}`);
  }
  lines.push(heard.sounds.length ? `Sounds that stand out (${heard.sounds.length} of ${heard.found} onsets; syllables and notes on the beat are left out):` : 'No single sound stands out.', ...heard.sounds.map(soundWords));
  if (heard.parts.some((p) => p.kind === 'speech')) lines.push('Under speech only clear effects can be told from the voice; soft ones may be missing here.');
  if (info.video) lines.push(...syncWords(map, heard, beats));
  lines.push(`Picture, left to right on one clock: ${info.video ? 'film strip, ' : ''}spectrogram (low sounds at the bottom, brighter = louder), then the level in blue (dark red = pauses). White = cuts, yellow = the numbered sounds${beats ? ', short yellow ticks = beats' : ''}.`);
  return { text: lines.join('\n'), images: [await draw(info, map, heard)] };
}
