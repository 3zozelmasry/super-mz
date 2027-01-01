// video_watch against films whose cuts are known to the frame.
import './setup.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from '../server/tools/index.mjs';
import { ff, ffmpeg, media, montage, skip } from './helpers.mjs';

const watch = (args) => callTool('video_watch', args);

test('finds every cut, the dissolve and the beat', { skip }, async () => {
  const r = await watch({ path: await montage() });
  assert.match(r.text, /5 shots/);
  assert.match(r.text, /0:00\.000–0:04\.000 .*0:04\.000–0:07\.000 .*0:07\.000–0:09\.500 /);
  assert.match(r.text, /Dissolves or fades: 0:1[12]\.\d\d–0:1[23]\.\d\d/);
  assert.match(r.text, /120\.0\d BPM, steady\. Beat k falls on 0:00\.30\d/);
  assert.equal(r.images.length, 1);
  assert.ok(r.images[0].length < 700e3, 'fits the 1 MB limit of a tool answer');
});

test('answers a second question about the same part from memory', { skip }, async () => {
  const path = await montage();
  await watch({ path });
  const t = performance.now();
  const r = await watch({ path, from: 3, to: 8, frames: 6 });
  assert.match(r.text, /Part 0:03\.00–0:08\.00/);
  assert.match(r.text, /3 shots/);
  assert.ok(performance.now() - t < 3000);
});

test('sees a flash of two frames and the black end', { skip }, async () => {
  const path = await media('flash.mp4', (f) => ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=60:duration=3', '-f', 'lavfi', '-i', 'color=black:size=640x360:rate=60:duration=1',
    '-filter_complex', "[0]drawbox=color=white:t=fill:enable='between(n,90,91)',format=yuv420p[a];[1]format=yuv420p[b];[a][b]concat=n=2[v]", '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', f));
  const r = await watch({ path });
  assert.match(r.text, /Flash or glitch frames: 0:01\.500 \(2 frames\)/);
  assert.match(r.text, /Black: 0:03\.00–0:04\.00/);
  assert.match(r.text, /no sound/);
});

test('shows exact frames, also of a part of the picture', { skip }, async () => {
  const r = await watch({ path: await montage(), times: [4, '0:07.0', 9.4999], region: [100, 100, 320, 180] });
  assert.match(r.text, /Exact frames at 0:04\.000, 0:07\.000, 0:09\.500/);
  await assert.rejects(watch({ path: await montage(), region: [2000, 0, 10, 10] }), /outside the 640x360 picture/);
});

test('a phone clip stands upright', { skip }, async () => {
  const plain = await media('landscape.mp4', (f) => ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=2', '-c:v', 'libx264', '-preset', 'veryfast', f));
  const path = await media('كليب موبايل.mp4', (f) => ffmpeg(...(ff.num >= 6 ? ['-display_rotation', '90'] : []), '-i', plain, '-c', 'copy', ...(ff.num >= 6 ? [] : ['-metadata:s:v:0', 'rotate=90']), f));
  const r = await watch({ path });
  assert.match(r.text, /360x640/);
});

test('an hour is an overview, not a wait', { skip }, async () => {
  const path = await media('long.mp4', (f) => ffmpeg('-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10:duration=400', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=400', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-shortest', f));
  const r = await watch({ path });
  assert.match(r.text, /Overview of 0:00\.00–6:40\.00: one frame every/);
});

test('says plainly what cannot be read', { skip }, async () => {
  const path = await media('broken.mp4', async (f) => { const fs = await import('node:fs'); fs.writeFileSync(f, 'this is not a video'); });
  await assert.rejects(watch({ path }), /cannot read this file/);
  await assert.rejects(watch({ path: 'https://youtu.be/x' }), /not web addresses/);
  await assert.rejects(watch({ path: await montage(), from: 30, to: 40 }), /Nothing between/);
});
