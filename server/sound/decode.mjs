// Reads the sound of any media file as 16 kHz mono samples, the form the ears work on.
import { run } from '../core/process.mjs';
import { MODEL_RATE, Yamnet } from './yamnet.mjs';

/** Options after the input that make ffmpeg write what fromPcm() reads. */
export const MONO_16K = ['-map', '0:a:0', '-ac', '1', '-ar', String(MODEL_RATE), '-f', 's16le', 'pipe:1'];
/** Keeps sound where it belongs when its track starts later than the picture or has holes: silence fills the gaps. */
export const ON_TIME = 'aresample=async=1:first_pts=0';

/** 16-bit samples to -1..1. (With floats ffmpeg would add up two channels 3 dB too loud.) */
export function fromPcm(buffer) {
  const out = new Float32Array(buffer.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = buffer.readInt16LE(i * 2) / 32768;
  return out;
}

/** Samples between two times, -1..1. Without `len` it reads to the end. */
export async function readSamples(ff, file, from = 0, len = null, timeout = 40000) {
  const range = [...(from > 0 ? ['-ss', String(from)] : []), ...(len ? ['-t', String(len)] : [])];
  const r = await run(ff.path, ['-nostdin', '-hide_banner', '-loglevel', 'error', ...range, '-i', file, '-af', ON_TIME, ...MONO_16K], { timeout });
  if (!r.stdout.length) throw new Error(`No sound could be read from ${file}${r.stderr ? `: ${r.stderr.trim().split('\n').at(-1).slice(0, 200)}` : ''}`);
  return fromPcm(r.stdout);
}

let ears = null;
/** The sound model; loaded once, on first use. */
export const loadEars = () => (ears ??= new Yamnet());
