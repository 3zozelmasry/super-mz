// One call for the sound facts an edit needs.
import { beats } from './beats.mjs';
import { HOP, RATE, levels, pauses } from './levels.mjs';

/** Everything at once. `pcm` is an Int16Array at RATE. */
export function analyseAudio(pcm, { minPause = 0.35, wantBeats = true } = {}) {
  const { rms, peak } = levels(pcm);
  if (!rms.length) return null;
  const p = pauses(rms, minPause);
  return { rms, step: HOP / RATE, peak, silent: p.silent, pauses: p.list, limit: p.limit, beats: !p.silent && wantBeats ? beats(pcm) : null };
}
