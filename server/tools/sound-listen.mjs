// sound_listen: how Claude sees it. The work happens in ../sound/listen.mjs.
import { soundListen } from '../sound/listen.mjs';
import { number, text, time } from './arguments.mjs';

export default {
  name: 'sound_listen',
  title: 'Listen to a sound track',
  description: `Hear a video or sound file on this computer. One call returns a picture (film strip, spectrogram and level on one clock) and a list: which sounds happen when, to a few milliseconds, with a name for each (whoosh, click, door, dog…), where there is speech or music, the beat, and how picture and sound fit together: which cuts have a sound, which sound is early or late and by how much, which cuts miss the beat.

Use it before adding sound to a video, to find out why something feels out of sync, and to check a mix. On a silent video it lists the accents that could carry a sound. Up to 180 s per call. It tells what kind of sound is heard, not the words that are spoken.
To compare candidate sounds pass paths instead: length, the moment to align, level, and what each sounds like.`,
  annotations: { title: 'Listen to a sound track', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      path: text('Full path of a video or sound file on this computer.'),
      from: time('Start, in seconds or as "1:23.4".'),
      to: time('End.'),
      sounds: number('Most single sounds to list, 1 to 80. Default 30.'),
      paths: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 24, description: 'Compare these sound files instead of listening to path.' },
    },
  },
  run: soundListen,
};
