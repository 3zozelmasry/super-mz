// Puts names on sounds: what a single sound is, and where a recording holds speech, music or neither.
import { FRAME_SECONDS, MELS, PATCH_FRAMES } from './yamnet.mjs';

// Classes that describe a recording as a whole and say nothing about one sound in it.
const VAGUE = new Set(['Silence', 'Sound effect', 'Inside, small room', 'Inside, large room or hall', 'Inside, public space', 'Outside, urban or manmade', 'Outside, rural or natural', 'Field recording', 'Environmental noise', 'Noise', 'Television', 'Radio', 'Mono', 'Stereo', 'Recording']);
const SPEECH = ['Speech', 'Child speech, kid speaking', 'Conversation', 'Narration, monologue', 'Speech synthesizer', 'Shout', 'Whispering'];
const SINGING = ['Singing', 'Choir', 'Rapping', 'Humming', 'Chant'];
const LOOK_EVERY = 48; // spectrogram rows, about half a second

const index = (ears, names) => names.map((n) => ears.labels.indexOf(n)).filter((i) => i >= 0);

/** The names that fit one sound best: [{name, score}], strongest first. `context` are the scores just before it. */
export function nameSound(ears, mel, sound, context) {
  const row = Math.max(0, Math.round((sound.start - 0.04) / FRAME_SECONDS));
  const scores = ears.scores(mel, row);
  const list = [];
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] < 0.1 || VAGUE.has(ears.labels[i])) continue;
    // Speech or music that was there before is background, not this sound.
    const fresh = scores[i] - 0.7 * (context?.[i] ?? 0);
    if (fresh > 0.06) list.push({ name: ears.labels[i], score: scores[i], fresh });
  }
  return list.sort((a, b) => b.fresh - a.fresh).slice(0, 3).map(({ name, score }) => ({ name, score }));
}

/** Class scores for the whole recording, one look every half second. */
export function listenThrough(ears, mel) {
  const rows = mel.length / MELS;
  const looks = [];
  for (let row = 0; row < Math.max(1, rows - PATCH_FRAMES / 3); row += LOOK_EVERY) looks.push({ t: row * FRAME_SECONDS, scores: ears.scores(mel, row) });
  return looks;
}

/** Stretches of speech, singing and music: [{kind, from, to}]. */
export function sections(ears, looks, end) {
  const kinds = { speech: index(ears, SPEECH), singing: index(ears, SINGING), music: index(ears, ['Music']) };
  const out = [];
  for (const [kind, classes] of Object.entries(kinds)) {
    let open = null;
    for (const { t, scores } of looks) {
      const v = Math.max(...classes.map((i) => scores[i]));
      if (v >= (open ? 0.2 : 0.35)) { open ??= { kind, from: t, to: t }; open.to = Math.min(end, t + PATCH_FRAMES * FRAME_SECONDS); }
      else if (open && t - open.to > 0.6) { out.push(open); open = null; }
    }
    if (open) out.push(open);
  }
  return out.filter((s) => s.to - s.from > 0.5).sort((a, b) => a.from - b.from);
}

/** Names for a whole short file: six looks spread over it, since many sounds need more than one second to be known. */
export function nameFile(ears, mel, first) {
  const last = Math.max(0, mel.length / MELS - PATCH_FRAMES - 60);
  const rows = [Math.max(0, Math.round((first - 0.04) / FRAME_SECONDS)), ...Array.from({ length: Math.min(5, Math.ceil(last / LOOK_EVERY)) }, (_, k, n = Math.min(5, Math.ceil(last / LOOK_EVERY))) => Math.round(((k + 0.5) * last) / n))];
  const looks = rows.map((r) => ears.scores(mel, r));
  const list = [];
  for (let i = 0; i < ears.labels.length; i++) {
    if (VAGUE.has(ears.labels[i])) continue;
    let top = 0, sum = 0;
    for (const l of looks) { top = Math.max(top, l[i]); sum += l[i]; }
    const score = (top + sum / looks.length) / 2;
    if (score > 0.06) list.push({ name: ears.labels[i], score });
  }
  return list.sort((a, b) => b.score - a.score).slice(0, 3);
}
