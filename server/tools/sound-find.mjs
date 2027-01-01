// sound_find: how Claude sees it. The work happens in ../sound/find.mjs.
import { soundFind } from '../sound/find.mjs';
import { number, text } from './arguments.mjs';

export default {
  name: 'sound_find',
  title: 'Find a sound in a folder',
  description: 'Search a folder of sound effects on this computer (and its subfolders) by file name and by what each file really sounds like. Returns the best matches with length, the moment to align, and what is heard. The first search listens to every file, which can take several calls for thousands of files; after that it is instant.',
  annotations: { title: 'Find a sound in a folder', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      folder: text('Full path of the folder.'),
      like: text('What you are looking for, in English words: "whoosh", "deep impact", "camera shutter", "crowd cheering". Leave out to see what is there.'),
      longest: number('Only sounds up to this many seconds.'),
      max: number('Most results, 1 to 40. Default 12.'),
    },
    required: ['folder'],
  },
  run: soundFind,
};
