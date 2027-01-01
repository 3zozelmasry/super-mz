// The mixing plan: which part of which sound starts when, and how loud. This is where a mix becomes natural or not.
import fs from 'node:fs';
import path from 'node:path';
import { mediaFile } from '../core/files.mjs';
import { TIME } from '../core/platform.mjs';
import { inParallel, run, tmpFile } from '../core/process.mjs';
import { clock, parseTime } from '../core/time.mjs';
import { probe } from '../video/probe.mjs';
import { analyseAudio } from './analyse.mjs';
import { readSamples } from './decode.mjs';
import { EFFECTS, makeEffect, wavFile } from './effects.mjs';
import { RATE, pcm16 } from './levels.mjs';
import { knowSound, rememberSound, saveIndex } from './library.mjs';
import { isMono, meterReading } from './mix.mjs';
import { MODEL_RATE } from './yamnet.mjs';

const NO_PROGRAM = -18; // LUFS a silent video is treated as having
const LONG = 8; // seconds: longer sounds are ambience, not effects
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------- what is there already ---

/** Loudness of the sound that is already there, over the whole file. One channel counts as heard from both sides. */
async function measureOriginal(ff, file, info) {
  if (!info.audio) return NaN;
  const r = await run(ff.path, ['-nostdin', '-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', `ebur128=dualmono=1${ff.caps.quietMeter ? ':framelog=quiet' : ''}`, '-f', 'null', '-'], { timeout: TIME.limit * 1000 });
  return meterReading(r.stderr).lufs;
}

/** Level of the original sound around a moment, in dBFS. */
function levelAt(x, t) {
  if (!x) return -120;
  const a = Math.max(0, Math.round((t - 0.4) * MODEL_RATE)), b = Math.min(x.length, Math.round((t + 0.4) * MODEL_RATE));
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return b > a ? 10 * Math.log10(s / (b - a) + 1e-12) : -120;
}

// -------------------------------------------------------- what is to be added ---

/** Everything about one cue: which part of which sound starts when, and how loud. */
async function planCue(ff, cue, i, { program, duration, around }) {
  const name = `cues[${i}]`;
  if (!cue.sound === !cue.make) throw new Error(`${name} needs either sound (a file) or make (an effect)`);
  const at = parseTime(cue.at, `${name}.at`);
  if (at > duration) throw new Error(`${name}.at is ${clock(at)}, but the video ends at ${clock(duration)}`);
  let file, sound, label, mono = false, skip = 0, trim = 0;
  if (cue.make) {
    // Two takes of an effect never sound exactly alike; a real recording would not either.
    const seed = cue.seed ?? i + 1, colour = 1 + (((seed * 37) % 9) - 4) / 100;
    const take = makeEffect(cue.make, { seconds: cue.seconds, pitch: (cue.pitch ?? 1) * colour, seed });
    file = tmpFile('wav');
    fs.writeFileSync(file, wavFile(take));
    sound = { seconds: take.seconds, hit: take.hit, body: take.body, peak: -3 };
    label = `${cue.make} (made)`;
    trim = EFFECTS[cue.make].trim ?? 0;
  } else {
    const media = mediaFile(cue.sound, `${name}.sound`);
    file = media.file;
    const info = await probe(ff, file);
    if (!info.audio) throw new Error(`${name}: there is no sound in ${file}`);
    mono = isMono(info.audio);
    skip = cue.from === undefined ? 0 : parseTime(cue.from, `${name}.from`);
    const end = Math.min(cue.to === undefined ? Infinity : parseTime(cue.to, `${name}.to`), info.duration ?? Infinity);
    if (!(end - skip > 0.005)) throw new Error(`${name}: nothing between from and to`);
    sound = skip > 0 || cue.to !== undefined ? await knowSound(ff, file, skip, end - skip) : await rememberSound(ff, media);
    sound = { ...sound, seconds: Number.isFinite(end) ? end - skip : sound.seconds };
    label = path.basename(file);
  }
  const long = sound.seconds > LONG && !cue.make;
  const align = cue.align ?? (long ? 'start' : 'hit');
  const anchor = align === 'start' ? 0 : align === 'end' ? sound.body ?? sound.seconds : sound.hit;
  let begin = at - anchor, seconds = sound.seconds;
  const cut = Math.max(0, -begin); // it would start before the video: leave its beginning out
  begin += cut; skip += cut; seconds -= cut;
  if (begin + seconds > duration) seconds = duration - begin;
  // Effects sit a little under the peaks of a voice, ambience far below it. In a quiet spot an effect is softer.
  const here = (program + clamp(around(at), program - 12, program + 6)) / 2;
  const natural = long ? program - 16 - sound.loud : clamp(here + 8 + trim, -28, -5) - sound.peak;
  return {
    label, file, mono, made: !!cue.make, at, align, begin, skip, seconds,
    core: clamp(sound.hit - cut, 0, seconds), // its loudest moment, counted from where it starts here
    gain: natural + (cue.gain ?? 0), raised: 0,
    room: long || cue.gain !== undefined ? 0 : clamp(-3 - sound.peak - natural, 0, 7), // how much louder it may get
    fadeIn: cue.fade_in ?? (long ? 0.6 : skip > 0 ? 0.004 : 0),
    fadeOut: cue.fade_out ?? (long ? 1 : cue.to !== undefined || begin + seconds >= duration - 1e-6 ? 0.03 : 0),
  };
}

/** The music bed: which part of the song runs when, so that a beat falls where it was asked for. */
async function planMusic(ff, music, { program, hasProgram, duration }) {
  const media = mediaFile(music.path, 'music.path');
  const info = await probe(ff, media.file);
  if (!info.audio) throw new Error(`there is no sound in ${media.file}`);
  const begin = music.at === undefined ? 0 : parseTime(music.at, 'music.at');
  const end = Math.min(duration, music.until === undefined ? Infinity : parseTime(music.until, 'music.until'));
  if (!(end - begin > 0.1)) throw new Error('music: nothing between at and until');
  let skip = music.from === undefined ? 0 : parseTime(music.from, 'music.from');
  const notes = [];
  if (music.beat_at !== undefined) {
    const wish = parseTime(music.beat_at, 'music.beat_at');
    const heard = await run(ff.path, ['-nostdin', '-loglevel', 'error', '-ss', String(skip), '-t', '120', '-i', media.file, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { timeout: 30000 });
    const beats = analyseAudio(pcm16(heard.stdout))?.beats;
    if (!beats) notes.push('no clear beat was found in the music, so beat_at was ignored');
    else {
      const after = wish - begin; // that far into the music
      const first = beats.times[0], next = first + Math.ceil((after - first) / beats.beat - 1e-6) * beats.beat;
      const beat = beats.steady ? Math.max(first, next) : beats.times.find((b) => b >= after - 1e-6);
      if (beat === undefined) notes.push('the music is too short to put a beat there');
      else { skip += beat - after; notes.push(`a beat falls on ${clock(wish, 3)} (${beats.bpm.toFixed(1)} BPM)`); }
    }
  }
  const seconds = end - begin, left = (info.duration ?? Infinity) - skip;
  if (left < seconds) notes.push(`the song is shorter than needed and starts again at ${clock(begin + left)}`);
  const known = await knowSound(ff, media.file, Math.min(skip + 5, Math.max(0, (info.duration ?? 0) - 25)));
  const duck = hasProgram && music.duck !== false;
  const target = hasProgram ? program - (duck ? 9 : 15) : -16;
  return {
    label: path.basename(media.file), file: media.file, mono: isMono(info.audio), begin, skip, seconds, loop: left < seconds, duck, notes,
    gain: target - known.loud + (music.gain ?? 0),
    fadeIn: music.fade_in ?? (skip > 0.05 || begin > 0 ? 0.4 : 0), fadeOut: music.fade_out ?? Math.min(1.5, seconds / 4),
  };
}

/**
 * Everything the mixer needs: {cues, music, level (LUFS of the original, or NaN), graph: the plan for mixGraph()}.
 * Effects made for this plan are files marked `made`; the caller deletes them when the mix is done.
 */
export async function planMix({ ff, media, info, duration, keep, own }, args) {
  const level = keep ? await measureOriginal(ff, media.file, info) : NaN;
  const hasProgram = level > -60, program = hasProgram ? clamp(level + own, -32, -10) : NO_PROGRAM;
  const music = args.music ? await planMusic(ff, args.music, { program, hasProgram, duration }) : null;
  const heard = hasProgram && args.cues?.length && duration < 1800 ? await readSamples(ff, media.file) : null;
  const around = (t) => (hasProgram ? levelAt(heard, t) + own : music ? -16 : NO_PROGRAM);
  const cues = await inParallel(args.cues ?? [], 3, (cue, i) => planCue(ff, cue, i, { program, duration, around }));
  saveIndex();
  const voices = [...cues, ...(music ? [music] : [])];
  voices.forEach((v, i) => { v.input = i + 1; }); // input 0 is the video
  return {
    cues, music, level,
    graph: {
      duration, voices, original: keep ? { gain: own, mono: isMono(info.audio) } : null,
      duck: music?.duck ? { index: voices.length - 1, threshold: 10 ** ((program - 12) / 20) } : null,
    },
  };
}
