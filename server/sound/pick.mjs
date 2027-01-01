// Chooses the sounds worth talking about. A recording has far more onsets than anyone wants to read about: every
// syllable and every drum stroke is one. An added effect is different: it is rare, or it has a name of its own.
import { FRAME_SECONDS, MELS, PATCH_FRAMES } from './yamnet.mjs';
import { nameSound } from './names.mjs';

const MOST_NAMED = 90; // naming takes about 11 ms a sound
const VOICE = /speech|speaking|conversation|narration|singing|rapping|humming|chant|choir|whisper|breath|vowel|babbl/i;
const TUNE = /music|drum|guitar|bass|synth|piano|keyboard|percussion|cymbal|hi-hat|string|orchestra|techno|house|electronic|dub|trance|beatbox|song/i;
const BANDS = 16;

/** How far a time is from the nearest beat, in seconds; Infinity without music. Positive: after the beat. */
export function fromBeat(t, beats) {
  if (!beats?.times.length) return Infinity;
  let best = Infinity;
  for (const b of beats.times) if (Math.abs(t - b) < Math.abs(best)) best = t - b;
  return best;
}

/** How each part of the spectrum rises at a sound, and what is left a tenth of a second later. In dB, 32 numbers. */
function fingerprint(mel, s) {
  const rows = mel.length / MELS, wide = MELS / BANDS;
  const average = (from, to) => {
    const a = Math.max(0, Math.min(rows - 1, Math.round(from / FRAME_SECONDS))), b = Math.min(rows, Math.max(a + 1, Math.round(to / FRAME_SECONDS)));
    const out = new Float32Array(BANDS);
    for (let k = 0; k < BANDS; k++) {
      for (let r = a; r < b; r++) for (let j = 0; j < wide; j++) out[k] += mel[r * MELS + k * wide + j];
      out[k] *= 4.34 / ((b - a) * wide); // natural log to dB
    }
    return out;
  };
  const at = s.kind === 'swell' ? s.hit - 0.03 : s.hit;
  const before = average(s.start - 0.12, s.start - 0.03), now = average(at - 0.005, at + 0.05), later = average(at + 0.08, at + 0.2);
  const out = new Float32Array(2 * BANDS);
  for (let k = 0; k < BANDS; k++) {
    out[k] = Math.max(-5, Math.min(40, now[k] - before[k]));
    out[BANDS + k] = 0.7 * Math.max(-5, Math.min(40, later[k] - before[k]));
  }
  return out;
}

/** Distance from every sound to its fifth nearest relative in the same recording: small for drums, large for effects. */
function rarity(mel, sounds) {
  const prints = sounds.map((s) => fingerprint(mel, s));
  return prints.map((p, i) => {
    const nearest = [];
    prints.forEach((q, j) => { if (j !== i) { let d = 0; for (let k = 0; k < p.length; k++) d += (p[k] - q[k]) ** 2; nearest.push(Math.sqrt(d / p.length)); } });
    nearest.sort((a, b) => a - b);
    return nearest[Math.min(4, nearest.length - 1)] ?? 0;
  });
}

/**
 * sounds: from findSounds(), looks: from listenThrough(), parts: from sections(), beats: the beat grid, marks: times of
 * cuts and other accents, all on the same clock. `inside` limits the answer; the other sounds still count as company.
 * Returns the ones that stand out, in time order, each with `names`.
 */
export function standOut(ears, mel, sounds, { looks, parts, beats, marks = [], max = 30, inside = () => true }) {
  const within = (kinds, t) => parts.some((p) => kinds.includes(p.kind) && t >= p.from && t <= p.to);
  const rare = rarity(mel, sounds), usual = [...rare].sort((a, b) => a - b)[rare.length >> 2] ?? 0;
  const rated = sounds.map((s, i) => {
    const music = within(['music'], s.hit), voice = within(['speech', 'singing'], s.hit);
    const onBeat = music && beats?.steady && Math.min(Math.abs(fromBeat(s.hit, beats)), Math.abs(fromBeat(s.hit + beats.beat / 2, beats))) < 0.035;
    const alone = !voice && !onBeat && s.level - s.stands < -55; // nothing else was playing
    const onMark = !voice && !onBeat && marks.some((t) => Math.abs(s.hit - t) < 0.06); // right on a cut: hardly by chance
    const special = alone || onMark || sounds.length < 12 || rare[i] > (onBeat ? 2.5 * usual + 2 : 1.5 * usual + 1);
    return { ...s, music, voice, special, weight: s.stands + (special ? 12 : 0) - (onBeat ? 6 : 0) - (voice ? 5 : 0) };
  });
  const span = PATCH_FRAMES * FRAME_SECONDS;
  const allFit = !beats?.steady && sounds.length <= max; // a few loose sounds: leave none of them out
  const picked = [];
  for (const s of rated.filter(inside).sort((a, b) => b.weight - a.weight).slice(0, MOST_NAMED)) {
    const before = looks.filter((l) => l.t + span <= s.start + 0.05).at(-1);
    s.names = nameSound(ears, mel, s, before?.scores);
    const best = s.names[0]?.name;
    if (s.voice && !(best && !VOICE.test(best)) && !(s.special && s.stands > 12)) continue; // a syllable
    if (s.music && !s.voice && !s.special && !allFit && !(best && !TUNE.test(best))) continue; // a note or a drum
    picked.push(s);
  }
  // One effect often has several onsets (a bell with two notes): report the first or the stronger one.
  picked.sort((a, b) => a.hit - b.hit);
  const out = [];
  for (const s of picked) {
    const last = out.at(-1);
    if (last && s.hit - last.hit < 0.12) { if (s.level > last.level + 6) out[out.length - 1] = s; } else out.push(s);
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, max).sort((a, b) => a.hit - b.hit);
}
