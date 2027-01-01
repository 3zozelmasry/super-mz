// sound_place: exact, natural, and harmless to the original.
import './setup.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { EFFECTS } from '../server/sound/effects.mjs';
import { callTool } from '../server/tools/index.mjs';
import { DIR, drumFile, effectFile, ff, ffmpeg, levelOf, media, montage, near, pictureHash, samples, sha, silentClip, skip } from './helpers.mjs';

const place = (args) => callTool('sound_place', args);
const out = (name) => { const file = path.join(DIR, name); fs.rmSync(file, { force: true }); return file; };
const offsets = (text) => [...text.matchAll(/measured ([+−][\d.]+) ms/g)].map((m) => +m[1].replace('−', '-'));

test('sounds land on the millisecond, the picture stays bit for bit, the source stays untouched', { skip }, async () => {
  const video = await montage(), before = sha(fs.readFileSync(video)), file = out('placed.mp4');
  const r = await place({ video, out: file, cues: [{ make: 'whoosh', at: 4 }, { make: 'hit', at: '0:07.0' }, { sound: await effectFile('pop'), at: 9.5 }, { make: 'riser', at: 12.5, align: 'end', seconds: 1.5 }, { make: 'swish', at: 0.05 }] });
  assert.equal(offsets(r.text).length, 5, r.text);
  for (const ms of offsets(r.text)) assert.ok(Math.abs(ms) < 1, `${ms} ms off`);
  assert.equal(await pictureHash(file), await pictureHash(video));
  assert.equal(sha(fs.readFileSync(video)), before);
  assert.match(r.text, /true peak −?-?[1-9]\.\d dBFS|true peak -0\.[5-9]/);
});

test('an independent look at the samples agrees', { skip }, async () => {
  const file = out('independent.mp4');
  const r = await place({ video: await silentClip(), out: file, cues: [{ make: 'click', at: 2 }] });
  const x = await samples(file);
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const first = x.findIndex((v) => Math.abs(v) > peak * 0.2) / 48000;
  assert.ok(near(first, 2, 0.002), `first loud sample at ${first}`);
  assert.ok(near(x.length / 48000, 6, 0.05), 'as long as the video');
  assert.match(r.text, /stands out/, 'nothing else is there, so it must be heard');
  assert.doesNotMatch(r.text, /raised by/);
});

test('a riser reaches its climax on the cut and is gone after it', { skip }, async () => {
  for (const align of [undefined, 'end']) {
    const file = out('riser.mp4');
    await place({ video: await silentClip(), out: file, cues: [{ make: 'riser', at: 4, ...(align && { align }) }] });
    const x = await samples(file), level = (t) => levelOf(x, Math.round((t - 0.03) * 48000), Math.round(t * 48000));
    assert.ok(level(3.97) > level(3) + 6 && level(3.97) > level(4.12) + 15, `${align}: ${[3, 3.97, 4.12].map((t) => level(t).toFixed(0))} dB`);
  }
});

test('never over an existing file unless asked', { skip }, async () => {
  const video = await silentClip(), file = out('twice.mp4');
  await place({ video, out: file, cues: [{ make: 'pop', at: 1 }] });
  await assert.rejects(place({ video, out: file, cues: [{ make: 'pop', at: 1 }] }), /already exists/);
  await place({ video, out: file, overwrite: true, cues: [{ make: 'pop', at: 1 }] });
  await assert.rejects(place({ video, out: video, overwrite: true, cues: [{ make: 'pop', at: 1 }] }), /cannot replace the source/);
  if (process.platform !== 'win32') { // the same file by another name is still the source
    const alias = out('alias.mp4');
    fs.symlinkSync(video, alias);
    await assert.rejects(place({ video, out: alias, overwrite: true, cues: [{ make: 'pop', at: 1 }] }), /cannot replace the source/);
    fs.rmSync(alias);
  }
});

test('a cancelled job leaves nothing behind', { skip }, async () => {
  const stop = new AbortController(), file = out('cancelled.mp4');
  const job = callTool('sound_place', { video: await montage(), out: file, cues: [{ make: 'boom', at: 3 }], loudness: -14 }, stop.signal);
  setTimeout(() => stop.abort(), 400);
  await assert.rejects(job);
  await new Promise((r) => { setTimeout(r, 200); });
  assert.ok(!fs.existsSync(file));
  assert.deepEqual(fs.readdirSync(DIR).filter((f) => f.includes('.part.')), [], 'no half-written results');
  const temp = path.join(os.tmpdir(), 'super-mz', String(process.pid));
  assert.deepEqual(fs.existsSync(temp) ? fs.readdirSync(temp).filter((f) => f.endsWith('.wav')) : [], [], 'no effects made for the job');
});

test('music steps back under a voice, starts on the wanted beat, and fades out', { skip }, async () => {
  // A stand-in for speech: bursts of a 200 Hz buzz with pauses from 3 to 6 s.
  const video = await media('talk.mp4', (f) => ffmpeg('-f', 'lavfi', '-i', 'color=c=gray:size=320x180:rate=30:duration=9', '-f', 'lavfi', '-i', "aevalsrc='if(between(t,3,6),0,0.25*sin(2*PI*200*t)*(1+0.6*sin(2*PI*4*t)))':d=9:s=48000", '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', f));
  const file = out('bed.mp4');
  const r = await place({ video, out: file, music: { path: await drumFile(120), beat_at: 2, fade_out: 1 } });
  assert.match(r.text, /a beat falls on 0:02\.000 \(120\.0 BPM\)/);
  // The hats live above 4 kHz, where the voice has nothing: their level tells how loud the music is.
  const hats = await samples(file, 48000, ['-af', 'highpass=f=5000,highpass=f=5000']);
  const under = levelOf(hats, 48000, 2.6 * 48000), alone = levelOf(hats, 3.8 * 48000, 5.8 * 48000);
  assert.ok(alone - under > 4, `${(alone - under).toFixed(1)} dB louder in the pause`);
  const all = await samples(file);
  assert.ok(levelOf(all, 8.9 * 48000, all.length) < levelOf(all, 7 * 48000, 8 * 48000) - 1);
});

test('the sound that was there keeps its level, also when it was mono', { skip }, async () => {
  const video = await media('mono.mp4', (f) => ffmpeg('-f', 'lavfi', '-i', 'color=c=gray:size=320x180:rate=30:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-ac', '1', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', f));
  const file = out('mono-out.mp4');
  await place({ video, out: file, cues: [{ make: 'tick', at: 3.5 }] });
  const [a, b] = [await samples(video), await samples(file)];
  assert.ok(near(levelOf(a, 24000, 96000), levelOf(b, 24000, 96000), 0.3));
  const off = out('mono-off.mp4');
  await place({ video, out: off, original: 'off', cues: [{ make: 'tick', at: 3.5 }] });
  assert.ok(levelOf(await samples(off), 24000, 96000) < -80, 'the original is gone when asked');
});

test('reaches the loudness that was asked for', { skip }, async () => {
  const r = await place({ video: await montage(), out: out('loud.mp4'), loudness: -16 });
  const lufs = +/Loudness of the result: (-[\d.]+) LUFS/.exec(r.text)[1];
  assert.ok(near(lufs, -16, 0.7), `${lufs} LUFS`);
});

test('writes the common containers and plain sound files', { skip }, async () => {
  const video = await silentClip();
  for (const ext of ['mov', 'mkv']) {
    const r = await place({ video, out: out(`container.${ext}`), cues: [{ make: 'ding', at: 2 }] });
    assert.ok(Math.abs(offsets(r.text)[0]) < 1, `${ext}: ${r.text}`);
  }
  const webm = await media('clip.webm', (f) => ffmpeg('-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=3', '-c:v', 'libvpx', '-b:v', '300k', f));
  assert.ok(Math.abs(offsets((await place({ video: webm, out: out('container.webm'), cues: [{ make: 'ding', at: 1 }] })).text)[0]) < 2, 'WebM counts in whole milliseconds');
  const wav = await place({ video: await drumFile(120), out: out('podcast.wav'), cues: [{ make: 'whoosh', at: 5 }] });
  assert.match(wav.text, /podcast\.wav/);
  await assert.rejects(place({ video, out: out('x.gif'), cues: [{ make: 'pop', at: 1 }] }), /files cannot hold this/);
});

test('explains wrong cues', { skip }, async () => {
  const video = await silentClip();
  await assert.rejects(place({ video }), /nothing to do/);
  await assert.rejects(place({ video, cues: [{ at: 1 }] }), /cues\[0\] needs either sound/);
  await assert.rejects(place({ video, cues: [{ at: 60, make: 'pop' }] }), /the video ends at/);
  await assert.rejects(place({ video, cues: [{ at: 1, make: 'bang' }] }), /must be one of/);
});

test('effects are written as clean WAV files', { skip }, async () => {
  const folder = path.join(DIR, 'made');
  fs.rmSync(folder, { recursive: true, force: true });
  await callTool('sound_make', { effects: Object.keys(EFFECTS), folder });
  await callTool('sound_make', { effects: ['pop'], folder, takes: 2 });
  assert.equal(fs.readdirSync(folder).length, Object.keys(EFFECTS).length + 2);
  for (const f of fs.readdirSync(folder)) {
    const x = await samples(path.join(folder, f));
    let peak = 0;
    for (const v of x) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak > 0.3 && peak < 0.99, `${f}: peak ${peak}`);
    assert.ok(Math.abs(x.at(-1)) < 0.01, `${f} ends without a click`);
  }
  assert.ok(ff);
});
