// Gets to know single sound files: how long, how loud, what they sound like, and which moment belongs on the cut.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from '../core/platform.mjs';
import { loadEars, readSamples } from './decode.mjs';
import { findSounds } from './events.mjs';
import { nameFile } from './names.mjs';
import { MODEL_RATE } from './yamnet.mjs';

const LISTEN = 20; // seconds of a file that are enough to know it
const LEAD = 0.25; // silence put in front, so that a sound starting with the very first sample is noticed
const SOUND_FILES = /\.(wav|mp3|ogg|oga|opus|flac|m4a|aac|aif|aiff|wma)$/i;

/** Level in dBFS that the loudest tenth of the 0.4 s windows reaches: close to how loud a sound feels. */
function loudness(x) {
  const w = Math.min(x.length, 0.4 * MODEL_RATE), levels = [];
  for (let i = 0; i + w <= x.length; i += w / 2) { let s = 0; for (let k = Math.floor(i); k < i + w; k++) s += x[k] * x[k]; levels.push(10 * Math.log10(s / w + 1e-12)); }
  return levels.sort((a, b) => a - b)[Math.floor(levels.length * 0.9)] ?? -120;
}

/** {seconds, hit, start, kind, peak, loud, hz, names: [{name, score}]}. `hit` is the moment to align, in seconds. */
export async function knowSound(ff, file, from = 0, len = LISTEN) {
  const x = await readSamples(ff, file, from, Math.min(len, LISTEN));
  let top = 0;
  for (const v of x) if (Math.abs(v) > top) top = Math.abs(v);
  const lead = Math.round(LEAD * MODEL_RATE);
  const padded = new Float32Array(lead + x.length + MODEL_RATE);
  padded.set(x, lead);
  const ears = loadEars(), mel = ears.spectrogram(padded);
  const sounds = findSounds(padded, mel);
  const main = sounds.reduce((best, s) => (!best || s.level > best.level + 1 ? s : best), null);
  const first = main ?? { start: LEAD, hit: LEAD, kind: 'hit', hz: 0 };
  return {
    seconds: x.length / MODEL_RATE, peak: 20 * Math.log10(top + 1e-9), loud: loudness(x),
    start: Math.max(0, first.start - LEAD), hit: Math.max(0, first.hit - LEAD), kind: first.kind, hz: first.hz,
    names: nameFile(ears, mel, Math.min(first.start, first.hit - 0.05)).map((n) => ({ name: n.name, score: +n.score.toFixed(2) })),
  };
}

/** Deep, mid, bright, airy: where in the spectrum a sound sits. */
export const colour = (hz) => (hz < 350 ? 'deep' : hz < 1300 ? 'mid' : hz < 3500 ? 'bright' : 'airy');

/** One line about a sound file. */
export function soundLine(name, s) {
  const names = s.names.length ? s.names.map((n) => `${n.name} ${n.score.toFixed(2)}`).join(', ') : 'nothing the model has a name for';
  return `${name} · ${s.seconds >= LISTEN - 0.05 ? `${LISTEN}+` : s.seconds.toFixed(2)} s · ${s.kind === 'swell' ? 'swells to' : 'hits at'} ${s.hit.toFixed(3)} s · peak ${s.peak.toFixed(0)} dB · ${colour(s.hz)} · ${names}`;
}

// ------------------------------------------------ remembering a library ---

const INDEX = path.join(HOME, 'sounds.json');
const VERSION = 1; // raise when knowSound() starts to judge differently
let index = null;

function loadIndex() {
  if (index) return index;
  try { const saved = JSON.parse(fs.readFileSync(INDEX, 'utf8')); if (saved.version === VERSION) return (index = saved.sounds); } catch { /* first use */ }
  return (index = {});
}

/** Like knowSound(), but remembers the answer for as long as the file does not change. */
export async function rememberSound(ff, { file, stat }) {
  const known = loadIndex(), stamp = `${stat.size}|${Math.round(stat.mtimeMs)}`;
  if (known[file]?.stamp !== stamp) known[file] = { stamp, ...(await knowSound(ff, file)) };
  return known[file];
}

export function saveIndex() {
  if (!index) return;
  try {
    fs.mkdirSync(HOME, { recursive: true });
    const part = `${INDEX}.${process.pid}.part`;
    fs.writeFileSync(part, JSON.stringify({ version: VERSION, sounds: index }));
    fs.renameSync(part, INDEX);
  } catch { /* a read-only home only costs time */ }
}

/** Sound files in a folder and up to three levels below it. Gives up after a few seconds on a whole drive. */
export function soundFiles(folder, { most = 20000, seconds = 8 } = {}) {
  const out = [], stop = Date.now() + seconds * 1000;
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= most || Date.now() > stop) return;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 3 && !e.name.startsWith('.')) walk(p, depth + 1); }
      else if (e.isFile() && SOUND_FILES.test(e.name)) out.push(p);
    }
  };
  walk(folder, 0);
  return out;
}
