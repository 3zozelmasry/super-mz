// video_watch: how Claude sees it. The work happens in ../video/watch.mjs.
import { videoWatch } from '../video/watch.mjs';
import { box, number, text, time } from './arguments.mjs';

export default {
  name: 'video_watch',
  title: 'Watch a video file',
  description: `Watch a video or sound file that is on this computer, without uploading it. One call returns a storyboard (every shot and the moments with most motion, time-stamped to the frame) with the sound level under it, and an edit map in words: exact cuts, dissolves, flashes, black parts, pauses in speech, loudness, and the beat grid of music.

Use it instead of extracting frames one by one: to plan an edit, and to check a render afterwards. Up to 180 s are analysed frame by frame per call; a longer file gets a quick overview first, then ask for parts with from/to.`,
  annotations: { title: 'Watch a video file', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      path: text('Full path of the file on this computer.'),
      from: time('Start, in seconds or as "1:23.4".'),
      to: time('End.'),
      times: { type: 'array', items: { type: ['number', 'string'] }, minItems: 1, maxItems: 36, description: 'Exact frames at these times in full quality, instead of a storyboard.' },
      frames: number('Most frames in the storyboard, 1 to 64. Default 24. Fewer frames are shown larger.'),
      region: box('Only this part of the picture, in video pixels: [x, y, width, height].'),
      pick: text('smart (default): every shot, then the moments with most change. even: equal spacing.', { enum: ['smart', 'even'] }),
      min_pause: number('Shortest pause in the sound to list, in seconds. Default 0.35.'),
      detail: text('high (default) or normal, which costs about half the image tokens.', { enum: ['normal', 'high'] }),
    },
    required: ['path'],
  },
  run: videoWatch,
};
