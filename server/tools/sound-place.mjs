// sound_place: how Claude sees it. The work happens in ../sound/place.mjs.
import { EFFECTS } from '../sound/effects.mjs';
import { soundPlace } from '../sound/place.mjs';
import { flag, number, text, time } from './arguments.mjs';

export default {
  name: 'sound_place',
  title: 'Put sounds on a video',
  description: `Put sound effects and music on a video in one call. Every sound lands to the sample: its own moment (the stroke of a hit, the loudest point of a whoosh) is placed on the time you give, usually a cut from video_watch or sound_listen. Levels are set to fit what is already there, music steps back under speech, and nothing clips.

It writes a new file and never touches the original; the picture is copied without re-encoding. Afterwards it listens to the finished file and reports where each sound really landed and whether it can be heard, so no separate check is needed.
Less is more: a few sounds on the moments that matter feel natural, one on every cut does not.`,
  annotations: { title: 'Put sounds on a video', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      video: text('Full path of the video (or sound file) on this computer.'),
      out: text('Full path of the new file. Default: next to the video, as "name-sound.mp4".'),
      cues: {
        type: 'array', maxItems: 64, description: 'The sounds. Each needs at, and either make or sound.',
        items: {
          type: 'object',
          properties: {
            at: time('Moment in the video the sound belongs to.'),
            make: text('An effect made on the spot.', { enum: Object.keys(EFFECTS) }),
            sound: text('Or the full path of a sound file.'),
            align: text('What falls on at. hit (default): the stroke, or the loudest point of a whoosh or riser. start or end: the beginning (default for ambience over 8 s) or the end.', { enum: ['hit', 'start', 'end'] }),
            gain: number('Louder or softer than the level that fits, in dB: -6 softer, 6 louder.'),
            seconds: number('Length of a made effect.'),
            pitch: number('Pitch of a made effect: 1 normal, 0.7 heavier, 1.4 lighter.'),
            seed: number('Another take of the same made effect.'),
            from: time('Use a sound file only from here.'),
            to: time('And only up to here.'),
            fade_in: number('Seconds.'),
            fade_out: number('Seconds.'),
          },
          required: ['at'],
        },
      },
      music: {
        type: 'object', description: 'One piece of music underneath.',
        properties: {
          path: text('Full path of the music file.'),
          at: time('Where in the video it starts. Default 0.'),
          until: time('Where in the video it ends. Default: the end.'),
          from: time('Where in the song to begin.'),
          beat_at: time('Shift the song so that a beat falls exactly on this moment of the video, such as the first cut.'),
          gain: number('Louder or softer than the level that fits, in dB.'),
          duck: flag('Step back under the original sound. Default true.'),
          fade_in: number('Seconds.'),
          fade_out: number('Seconds. Default 1.5.'),
        },
        required: ['path'],
      },
      original: { type: ['number', 'string'], description: 'The sound already on the video: a gain in dB, or "off" to remove it. Default 0, unchanged.' },
      loudness: number('Bring the whole result to this loudness in LUFS. -14 suits YouTube, TikTok and Instagram. Default: leave it.'),
      overwrite: flag('Allow replacing an existing file at out.'),
    },
    required: ['video'],
  },
  run: soundPlace,
};
