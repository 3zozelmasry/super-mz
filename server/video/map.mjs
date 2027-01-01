// The edit map: everything countable about a stretch of video. Cuts, shots, dissolves, flashes, black parts, sound.
import { RATE } from '../sound/levels.mjs';
import { analyseAudio } from '../sound/analyse.mjs';
import { analyse } from './decode.mjs';
import { mean } from './shots.mjs';

/** Moves the times of a sound analysis onto the time line of the file. */
export function shifted(audio, by) {
  if (audio) audio.pauses = audio.pauses.map(([a, b]) => [by + a, by + b]);
  return audio;
}

/** Cuts, shots, dissolves, flashes, black parts and sound facts between two times. */
export async function editMap({ ff, media, info }, from, to, wanted = 24, minPause) {
  const an = await analyse(ff, media, info, from, to - from, wanted);
  const end = Math.min(to, an.from + an.len);
  const T = (i) => an.from + i / an.fps;
  const inside = (t) => t > from && t < end;
  const cuts = an.cuts.map(T).filter(inside);
  const fades = an.fades.map((f) => [T(f.from), T(f.to)]).filter((f) => f[1] > from && f[0] < end);
  const flashes = an.flashes.map(([a, b]) => ({ t: T(a), frames: b - a })).filter((f) => f.t >= from && f.t < end);
  const pcm = an.pcm.subarray(Math.round((from - an.from) * RATE), Math.round((end - an.from) * RATE));
  const audio = pcm.length > RATE / 4 ? shifted(analyseAudio(pcm, { minPause: minPause ?? 0.35 }), from) : null;

  // A shot runs from one cut (or the middle of a dissolve) to the next.
  const marks = [{ t: from }, ...cuts.map((t) => ({ t })), ...fades.map(([a, b]) => ({ t: (a + b) / 2, fade: true })), { t: end }].sort((a, b) => a.t - b.t);
  const shots = marks.slice(0, -1).map((m, i) => ({ from: m.t, to: marks[i + 1].t, fade: m.fade })).filter((s) => s.to - s.from > 1.5 / (an.fps || 25));
  for (const s of shots) s.motion = mean(an.mads.slice(Math.round((s.from - an.from) * an.fps) + 2, Math.round((s.to - an.from) * an.fps) - 1)) * (an.fps / 30);

  const black = [];
  for (let i = Math.max(0, Math.round((from - an.from) * an.fps)), start = -1; i <= an.luma.length; i++) {
    const dark = i < an.luma.length && an.luma[i] < 7 && T(i) < end;
    if (dark && start < 0) start = i;
    else if (!dark && start >= 0) { if ((i - start) / an.fps >= 0.1) black.push([T(start), T(i)]); start = -1; }
  }
  const frames = an.frames.filter((f) => f.t >= from - 1e-3 && f.t <= end + 1e-3);
  const whole = from <= an.from + 0.01 && end >= an.from + an.len - 0.01; // loudness was measured over the whole range
  return { from, end, cutShort: an.cutShort, fps: an.fps, cuts, fades, flashes, black, shots, frames, audio, mads: an.mads, start: an.from, lufs: whole ? an.lufs : NaN, truePeak: whole ? an.truePeak : NaN };
}
