// sound_find: searches a folder of sound files by name and by what they sound like. Listening to a big library takes a
// while the first time; the answers are remembered, so later searches are instant.
import fs from 'node:fs';
import path from 'node:path';
import { needFfmpeg } from '../core/ffmpeg.mjs';
import { TIME } from '../core/platform.mjs';
import { inParallel } from '../core/process.mjs';
import { rememberSound, saveIndex, soundFiles, soundLine } from './library.mjs';

// What editors call a sound, and the names the ears know for it.
const ALSO = [
  [/^(whoosh|swoosh|swish|transition|sweep)/, /whoosh|arrow|wind/i],
  [/^(hit|impact|punch|slam|thud|thump)/, /thump|thud|bang|slam|smash|whack|slap|bass drum|wallop/i],
  [/^(boom|explosion|blast)/, /boom|explosion|thunder|artillery|burst/i],
  [/^(click|button|ui|tap|mouse)/, /click|tick|mouse|tap/i],
  [/^(pop|bubble|plop)/, /plop|bubble|cork|pop\b/i],
  [/^(ding|bell|chime|notification|success|correct)/, /ding|bell|chime|ping|jingle|glockenspiel/i],
  [/^(error|wrong|buzzer)/, /buzzer|beep|alarm/i],
  [/^(glitch|static|digital)/, /static|glitch|distortion|chirp|zap|hum/i],
  [/^(typing|keyboard|type)/, /typing|keyboard|typewriter/i],
  [/^(camera|shutter|photo)/, /camera|reflex/i],
  [/^(cash|money|coin)/, /cash register|coin/i],
  [/^(clap|applause|crowd|cheer)/, /applause|clapping|cheering|crowd/i],
  [/^(step|footstep|walk)/, /walk|footstep|run/i],
];
const RISING = /^(riser|rise|uplifter|build)/;

function scorer(wish) {
  const words = wish.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  const byName = (rel) => words.filter((w) => rel.toLowerCase().includes(w)).length;
  const byEar = (s) => words.reduce((sum, w) => {
    const known = ALSO.find(([re]) => re.test(w))?.[1];
    // The word itself counts in full, a related name for less.
    const best = Math.max(0, ...s.names.map((n) => (n.name.toLowerCase().includes(w) ? n.score : known?.test(n.name) ? n.score * 0.7 : 0)));
    return sum + best + (RISING.test(w) && s.kind === 'swell' && s.seconds > 0.8 ? 0.5 : 0);
  }, 0);
  return { byName, byEar };
}

export async function soundFind({ folder, like = '', longest = Infinity, max = 12 }) {
  const ff = await needFfmpeg();
  const dir = path.resolve(folder);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`there is no folder ${dir} on this computer`);
  const files = soundFiles(dir);
  if (!files.length) return { text: `There are no sound files in ${dir}.` };
  const { byName, byEar } = scorer(like);
  const list = files.map((file) => ({ file, rel: path.relative(dir, file) })).map((f) => ({ ...f, name: byName(f.rel) }));
  list.sort((a, b) => b.name - a.name); // files that say what they are get heard first

  const stop = Date.now() + (TIME.limit - 12) * 1000;
  let waiting = 0;
  await inParallel(list, 4, async (f) => {
    if (Date.now() > stop) { waiting++; return; }
    try { f.sound = await rememberSound(ff, { file: f.file, stat: fs.statSync(f.file) }); } catch { /* damaged or empty file */ }
  });
  saveIndex();

  const heard = list.filter((f) => f.sound && f.sound.seconds <= longest);
  for (const f of heard) f.score = f.name * 0.6 + byEar(f.sound);
  const best = heard.filter((f) => !like || f.score > 0).sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel)).slice(0, Math.min(40, Math.max(1, Math.round(max))));
  const lines = [`${files.length} sound files in ${dir}${waiting ? `; ${waiting} of them are not known yet, call again to go on listening` : ''}.`];
  if (!best.length) lines.push(like ? `None is named or sounds like "${like}". Try other English words, such as whoosh, impact, click, pop, bell, riser.` : 'None fits.');
  else lines.push(like ? `Closest to "${like}", best first:` : 'Some of them:', ...best.map((f, i) => `${i + 1}) ${soundLine(f.rel, f.sound)}`));
  return { text: lines.join('\n') };
}
