// Sound facts in words, for video_watch and sound_listen.
import { clock } from '../core/time.mjs';

/** Loudness, pauses and beat, one line each. */
export function describeSound({ audio, from, lufs, truePeak }, minPause = 0.35) {
  if (!audio) return [];
  if (audio.silent) return ['The sound track is silent.'];
  const measured = Number.isFinite(lufs) && lufs > -69;
  const peak = Number.isFinite(truePeak) ? truePeak : audio.peak;
  const lines = [`Loudness: ${measured ? `${lufs.toFixed(1)} LUFS, ` : ''}peak ${peak.toFixed(1)} dBFS${peak > -0.1 ? ' (clipping)' : ''}`];
  if (audio.pauses.length) lines.push(`Pauses ≥ ${minPause} s (${audio.pauses.length}): ${audio.pauses.slice(0, 40).map((p) => `${clock(p[0])}–${clock(p[1])}`).join(', ')}${audio.pauses.length > 40 ? ', …' : ''}`);
  const b = audio.beats;
  if (b?.steady) lines.push(`Music beat: ${b.bpm.toFixed(2)} BPM, steady. Beat k falls on ${clock(from + b.times[0], 3)} + k × ${b.beat.toFixed(4)} s.`);
  else if (b) lines.push(`Music beat: about ${b.bpm.toFixed(1)} BPM, not perfectly steady. Beats: ${b.times.slice(0, 48).map((t) => clock(from + t)).join(' ')}${b.times.length > 48 ? ' …' : ''}`);
  return lines;
}
