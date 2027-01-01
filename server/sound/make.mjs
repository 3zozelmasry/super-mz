// sound_make: writes effects made in code as WAV files, for use in any editor.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EFFECTS, makeEffect, wavFile } from './effects.mjs';

export async function soundMake({ effects, folder, takes = 1, seconds, pitch }) {
  const dir = path.resolve(folder.startsWith('~') ? path.join(os.homedir(), folder.slice(1)) : folder);
  if (!fs.existsSync(path.dirname(dir))) throw new Error(`there is no folder ${path.dirname(dir)}`);
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (const name of effects) {
    for (let take = 1, n = 1; take <= Math.min(10, Math.max(1, Math.round(takes))); take++, n++) {
      let file;
      do file = path.join(dir, `${name}-${n}.wav`); while (fs.existsSync(file) && n++ < 9999); // never over an existing file
      const sound = makeEffect(name, { seconds, pitch, seed: n });
      fs.writeFileSync(file, wavFile(sound), { flag: 'wx' });
      lines.push(`${path.basename(file)} · ${sound.seconds.toFixed(2)} s · its moment is at ${sound.hit.toFixed(3)} s · ${EFFECTS[name].use}`);
    }
  }
  return { text: `${lines.length} file${lines.length > 1 ? 's' : ''} in ${dir} (48 kHz stereo WAV, free to use):\n${lines.join('\n')}\nTo land on a cut in another editor, start the file that much earlier. sound_place does this by itself.` };
}
