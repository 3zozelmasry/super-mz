// sound_make: how Claude sees it. The work happens in ../sound/make.mjs.
import { EFFECTS } from '../sound/effects.mjs';
import { soundMake } from '../sound/make.mjs';
import { number, text } from './arguments.mjs';

export default {
  name: 'sound_make',
  title: 'Make sound effects',
  description: `Write ready sound effects as WAV files into a folder, for use in any editor. Free to use, nothing is downloaded. Not needed for sound_place, which makes them itself.\n${Object.entries(EFFECTS).map(([name, e]) => `${name}: ${e.use}`).join('; ')}.`,
  annotations: { title: 'Make sound effects', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      effects: { type: 'array', items: { type: 'string', enum: Object.keys(EFFECTS) }, minItems: 1, maxItems: 13, description: 'Which effects.' },
      folder: text('Folder to write to. It is created if needed; existing files are never replaced.'),
      takes: number('Different versions of each, 1 to 10. Default 1.'),
      seconds: number('Length, if not the usual one.'),
      pitch: number('1 is normal, 0.5 an octave lower, 2 an octave higher.'),
    },
    required: ['effects', 'folder'],
  },
  run: soundMake,
};
