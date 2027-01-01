// sound_place: puts sounds and music on a video. The picture is copied untouched, the source file is never changed, and
// afterwards the finished file is listened to again to measure where every sound really landed.
import fs from 'node:fs';
import path from 'node:path';
import { needFfmpeg } from '../core/ffmpeg.mjs';
import { mediaFile, outputFile } from '../core/files.mjs';
import { TIME } from '../core/platform.mjs';
import { inParallel, run, writing } from '../core/process.mjs';
import { clock } from '../core/time.mjs';
import { probe } from '../video/probe.mjs';
import { audibility, locate } from './check.mjs';
import { MONO_16K, fromPcm, loadEars, readSamples } from './decode.mjs';
import { meterReading, mixGraph, voiceChain } from './mix.mjs';
import { planMix } from './plan.mjs';
import { MODEL_RATE } from './yamnet.mjs';

const IN_MEMORY = 1800; // seconds of sound that are judged in one piece
const MOST_RAISED = 6; // dB an effect may be turned up when it drowns; more would stick out

// ------------------------------------------------------------- the request ---

/** How the result is written: by the kind of file. */
function container(source, wish, hasVideo) {
  const ext = path.extname(wish || source).toLowerCase();
  const aac = ['-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '256k']; // at this rate the slow search adds nothing but time
  const flac = ['-c:a', 'flac']; // AAC starts 21 ms late in Matroska, which has no place to say so
  const kinds = {
    '.mp4': aac, '.m4v': aac, '.mov': aac, '.mkv': flac, '.m4a': aac, '.webm': ['-c:a', 'libopus', '-b:a', '192k'],
    '.wav': ['-c:a', 'pcm_s24le'], '.mp3': ['-c:a', 'libmp3lame', '-q:a', '0'], '.flac': flac, '.ogg': ['-c:a', 'libvorbis', '-q:a', '7'], '.opus': ['-c:a', 'libopus', '-b:a', '192k'],
  };
  const soundOnly = ['.m4a', '.wav', '.mp3', '.flac', '.ogg', '.opus'];
  if (kinds[ext] && soundOnly.includes(ext) !== hasVideo) return { extension: ext, codec: kinds[ext] };
  if (wish && ext) throw new Error(`out: ${ext} files cannot hold this. Use ${hasVideo ? '.mp4, .mov, .mkv or .webm' : '.wav, .mp3, .m4a, .flac or .ogg'}.`);
  return hasVideo ? { extension: '.mkv', codec: flac } : { extension: '.wav', codec: kinds['.wav'] };
}

/** Checks what was asked for and gathers the facts: {ff, media, info, duration, out, codec, keep, own, limits}. */
async function readRequest(args, signal) {
  const deadline = Date.now() + TIME.limit * 1000;
  const ff = await needFfmpeg(), media = mediaFile(args.video, 'video');
  if (!args.cues?.length && !args.music && args.loudness === undefined) throw new Error('nothing to do: give cues, music or loudness');
  if (typeof args.original === 'string' && args.original !== 'off' && !Number.isFinite(+args.original)) throw new Error('original must be a gain in dB or "off"');
  const info = await probe(ff, media.file);
  if (!info.duration) throw new Error(`the length of ${media.file} is unknown, so nothing can be placed on it`);
  const { extension, codec } = container(media.file, args.out, !!info.video);
  const out = outputFile(args.out, media.file, { suffix: '-sound', extension, overwrite: args.overwrite });
  const keep = !!info.audio && args.original !== 'off';
  return { ff, media, info, duration: info.duration, out, codec, keep, own: keep ? +(args.original ?? 0) : 0, limits: { deadline, signal } };
}

// ----------------------------------------------------------------- mixing ---

/** Runs ffmpeg over all inputs with the given graph and says in plain words when that fails. */
async function mix(ff, command, graph, output, { deadline, signal }) {
  const r = await run(ff.path, [...command, '-filter_complex', graph, ...output], { timeout: Math.max(5000, deadline - Date.now()), signal });
  signal?.throwIfAborted();
  if (r.code === -2) throw new Error(`mixing a file this long takes more than ${TIME.limit} s. Do it in parts, or run the command-line version, which has no such limit.`);
  if (r.code !== 0) throw new Error(`ffmpeg could not mix this: ${r.stderr.trim().split('\n').slice(-3).join(' ').slice(0, 400)}`);
  return r;
}

/** Writes the result under a temporary name first, so that a broken run leaves nothing behind that looks finished. */
async function write({ ff, media, info, out, codec, limits }, command, graph) {
  const part = path.join(path.dirname(out), `.${path.parse(out).name}.${process.pid}.part${path.extname(out)}`);
  const picture = info.video ? ['-map', '0:v:0', '-c:v', 'copy'] : [];
  if (info.video && path.extname(out).toLowerCase() === path.extname(media.file).toLowerCase()) picture.push('-map', '0:s?', '-c:s', 'copy');
  const done = writing(part), web = /\.(mp4|mov|m4v|m4a)$/i.test(out) ? ['-movflags', '+faststart'] : [];
  try {
    const r = await mix(ff, command, graph, [...picture, '-map', '[out]', ...codec, '-map_metadata', '0', ...web, part], limits);
    fs.renameSync(part, out);
    return meterReading(r.stderr);
  } finally { done(); }
}

// -------------------------------------------------------------- listening ---

const at16k = (t) => Math.round(t * MODEL_RATE);

/** Every cue as it goes into the mix, around its loudest moment: [{from (seconds in the video), sound, lead}]. */
function cueSounds(ff, cues) {
  return inParallel(cues, 3, async (c) => {
    const lead = Math.min(c.core, 0.4), first = c.core - lead, take = Math.min(c.seconds - first, 0.9);
    const r = await run(ff.path, ['-nostdin', '-loglevel', 'error', '-i', c.file, '-af', `${voiceChain(c)},atrim=start=${first.toFixed(6)}:duration=${take.toFixed(6)}`, ...MONO_16K], { timeout: 20000 });
    return { from: c.begin + first, lead, sound: fromPcm(r.stdout) };
  });
}

/** Finds a cue in a mix and tells how much of it can be heard: {offset, sure, share}. `louder` is in dB. */
function hearCue(track, { from, lead, sound }, louder) {
  if (sound.length < 32) return { sure: 0 };
  const own = sound.map((v) => v * 10 ** (louder / 20)), start = at16k(from), found = locate(track, own, start);
  return { ...found, share: audibility(loadEars(), track, own, start + at16k(found.offset), lead) };
}

/**
 * Mixes a draft in memory. It tells how loud the mix is, and which effects drown in it: those are turned up in the
 * plan. Returns the gain in dB that brings everything to the wanted loudness.
 */
async function rehearse(job, command, options, { cues, graph }, sounds, loudness) {
  const listen = cues.length > 0 && job.duration <= IN_MEMORY;
  if (loudness === undefined && !listen) return 0;
  const draft = await mix(job.ff, command, mixGraph(graph, { ...options, draft: true }), ['-map', '[out]', ...(listen ? MONO_16K.slice(2) : ['-f', 'null', '-'])], job.limits);
  if (listen) {
    const track = fromPcm(draft.stdout);
    cues.forEach((c, i) => {
      if (c.room <= 1 || !(hearCue(track, sounds[i], 0).share < 0.3)) return;
      c.raised = Math.min(c.room, MOST_RAISED);
      c.gain += c.raised;
    });
  }
  const { lufs } = meterReading(draft.stderr);
  return loudness !== undefined && lufs > -69 ? Math.max(-30, Math.min(30, loudness - lufs)) : 0;
}

/** Finds every cue in the finished file; in one go where possible, since not every format can be entered in the middle. */
async function listenAgain({ ff, out, duration }, cues, sounds, master) {
  const whole = cues.length && duration <= IN_MEMORY ? await readSamples(ff, out) : null;
  return inParallel(cues, 3, async (c, i) => {
    const s = sounds[i], louder = c.raised + master;
    if (whole) return hearCue(whole, s, louder);
    const start = Math.max(0, s.from - 0.1);
    return hearCue(await readSamples(ff, out, start, s.sound.length / MODEL_RATE + 0.4), { ...s, from: s.from - start }, louder);
  });
}

// ------------------------------------------------------------- the answer ---

const signed = (ms) => `${ms >= 0 ? '+' : '−'}${Math.abs(ms).toFixed(1)} ms`;

function verdict(c, m) {
  const where = c.align === 'hit' ? `its moment on ${clock(c.at, 3)}` : c.align === 'end' ? `ends on ${clock(c.at, 3)}` : `starts at ${clock(c.at, 3)}`;
  const measured = m.sure > 0.2 ? `measured ${signed(m.offset * 1000)}` : 'too quiet under the rest to measure';
  const heard = m.share === undefined ? '' : m.share > 0.5 ? ' · stands out' : m.share > 0.15 ? ' · audible' : ' · hard to hear here: raise its gain or move it';
  return `${where} · ${measured}${heard}${c.raised ? ` (raised by ${c.raised.toFixed(0)} dB for that)` : ''}`;
}

function report({ out, info, keep }, { cues, music, level }, result, measured, loudness) {
  const lines = [`Saved ${out}. ${info.video ? 'The picture was copied without re-encoding; the' : 'The'} source file is unchanged.${keep && info.audio.tracks > 1 ? ` Of its ${info.audio.tracks} sound tracks the first was used.` : ''}`];
  if (cues.length) lines.push(`${cues.length} sound${cues.length > 1 ? 's' : ''}, checked by listening to the finished file:`, ...cues.map((c, i) => `${i + 1}) ${c.label}: ${verdict(c, measured[i])}`));
  if (music) lines.push(`Music: ${music.label} from ${clock(music.skip, 3)}, playing ${clock(music.begin)}–${clock(music.begin + music.seconds)}${music.duck ? ', steps back while the original sound is loud' : ''}${music.notes.length ? `; ${music.notes.join('; ')}` : ''}.`);
  lines.push(`Loudness of the result: ${result.lufs.toFixed(1)} LUFS, true peak ${result.peak.toFixed(1)} dBFS${level > -60 && loudness === undefined ? ` (the original was ${level.toFixed(1)} LUFS)` : ''}.`);
  return lines.join('\n');
}

export async function soundPlace(args, signal) {
  const job = await readRequest(args, signal), { ff, media } = job;
  const plan = await planMix(job, args);
  try {
    const sounds = await cueSounds(ff, plan.cues);
    const command = ['-nostdin', '-hide_banner', '-nostats', '-y', '-i', media.file, ...plan.graph.voices.flatMap((v) => [...(v.loop ? ['-stream_loop', '-1'] : []), '-i', v.file])];
    const options = { latency: ff.num >= 5.01, quiet: ff.caps.quietMeter };
    const master = await rehearse(job, command, options, plan, sounds, args.loudness);
    const result = await write(job, command, mixGraph(plan.graph, { ...options, master }));
    return { text: report(job, plan, result, await listenAgain(job, plan.cues, sounds, master), args.loudness) };
  } finally { for (const c of plan.cues) if (c.made) fs.rm(c.file, { force: true }, () => {}); }
}
