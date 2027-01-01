// The ears: beats, single sounds and their moments, names, and how picture and sound fit together.
import './setup.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { run } from '../server/core/process.mjs';
import { analyseAudio } from '../server/sound/analyse.mjs';
import { loadEars, readSamples } from '../server/sound/decode.mjs';
import { EFFECTS, wavFile } from '../server/sound/effects.mjs';
import { findSounds } from '../server/sound/events.mjs';
import { RATE, pcm16 } from '../server/sound/levels.mjs';
import { knowSound } from '../server/sound/library.mjs';
import { matchSync } from '../server/sound/sync.mjs';
import { MODEL_RATE } from '../server/sound/yamnet.mjs';
import { callTool } from '../server/tools/index.mjs';
import { DIR, drumFile, effectFile, effectTrack, ff, ffmpeg, media, montage, near, randomNoise, silentClip, skip } from './helpers.mjs';

const listen = (args) => callTool('sound_listen', args);

test('the beat is right to a hundredth of a BPM and a few milliseconds', { skip }, async () => {
  for (const [bpm, first] of [[120, 0.3], [97.3, 0.11], [145, 0.42], [84, 0.05]]) {
    const raw = await run(ff.path, ['-loglevel', 'error', '-i', await drumFile(bpm, first, 24), '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1']);
    const { beats } = analyseAudio(pcm16(raw.stdout));
    assert.ok(beats?.steady, `${bpm} BPM is steady`);
    assert.ok(near(beats.bpm, bpm, 0.05), `${beats.bpm} for ${bpm}`);
    assert.ok(near(beats.times[0], first, 0.012), `first beat ${beats.times[0]} for ${first}`);
  }
});

test('noise has no beat, silence is called silent', { skip }, async () => {
  for (const seed of [1, 22, 333]) {
    const noise = randomNoise(seed);
    assert.equal(analyseAudio(Int16Array.from({ length: RATE * 12 }, () => noise() * 6000)).beats, null);
  }
  assert.equal(analyseAudio(new Int16Array(RATE * 3)).silent, true);
});

test('every effect is heard where its moment is', { skip }, async () => {
  const names = Object.keys(EFFECTS), gap = 2.5;
  const file = await media('all-effects.wav', async (f) => fs.writeFileSync(f, wavFile(effectTrack(names.length * gap + 1, names.map((make, i) => ({ make, at: (i + 1) * gap, seconds: make === 'riser' ? 1 : undefined }))))));
  const x = await readSamples(ff, file), mel = loadEars().spectrogram(x), found = findSounds(x, mel);
  names.forEach((name, i) => {
    const at = (i + 1) * gap, best = found.reduce((a, b) => (Math.abs(b.hit - at) < Math.abs(a.hit - at) ? b : a));
    assert.ok(near(best.hit, at, 0.06), `${name}: heard at ${best.hit.toFixed(3)}, is at ${at}`);
  });
});

test('whooshes and risers of every length are timed to a frame, whatever comes right after', { skip }, async () => {
  const cues = [['whoosh', 0.4], ['whoosh', 0.7], ['whoosh', 1.2], ['swish', 0.2], ['swish', 0.4], ['riser', 0.7], ['riser', 1.2], ['riser', 2]].map(([make, seconds], i) => ({ make, seconds, at: 3 * (i + 1) }));
  const ticks = cues.map((c) => ({ make: 'tick', at: c.at + 0.52 }));
  const file = await media('swells.wav', async (f) => fs.writeFileSync(f, wavFile(effectTrack(26, [...cues, ...ticks]))));
  const x = await readSamples(ff, file), found = findSounds(x, loadEars().spectrogram(x));
  for (const c of cues) {
    const best = found.reduce((a, b) => (Math.abs(b.hit - c.at) < Math.abs(a.hit - c.at) ? b : a));
    assert.ok(near(best.hit, c.at, 0.033), `${c.make} of ${c.seconds} s: heard at ${best.hit.toFixed(3)}, is at ${c.at}`);
  }
});

test('effects at regular distances are not mistaken for music', { skip }, async () => {
  const cues = [['pop', 1.08], ['whoosh', 2.5], ['pop', 3.6], ['whoosh', 5], ['tick', 5.52], ['tick', 6.13], ['tick', 6.74], ['whoosh', 7.5], ['hit', 8.3], ['hit', 8.8], ['hit', 9.3], ['boom', 10]].map(([make, at]) => ({ make, at }));
  const path = await media('spaced.wav', async (f) => fs.writeFileSync(f, wavFile(effectTrack(12, cues))));
  const r = await listen({ path });
  assert.doesNotMatch(r.text, /BPM/);
  const heard = [...r.text.matchAll(/\n\d+\) (?:swells from .*?, loudest at )?0:(\d\d\.\d+)/g)].map((m) => +m[1]);
  for (const c of cues) assert.ok(heard.some((t) => near(t, c.at, 0.033)), `${c.make} at ${c.at} is in the list: ${heard.join(' ')}`);
});

test('a sound that fits one movement is not called late for the one before', () => {
  const [hit, pop] = [{ hit: 8.31, stands: 40 }, { hit: 3.2, stands: 40 }];
  const states = matchSync([{ t: 3 }, { t: 8.1 }, { t: 8.33 }], [pop, hit]).map((p) => p.state);
  assert.deepEqual(states, ['late', 'silent', 'in sync']);
});

test('all tools agree on the loudness of a file, also in wide stereo', { skip }, async () => {
  // Left and right share nothing here: folded down to mono the sound would seem 3 dB quieter or louder.
  const video = await silentClip(), path = `${DIR}/wide.mp4`;
  const said = (text) => /Loudness[^:]*: (-[\d.]+) LUFS, (?:true )?peak ([-−\d.]+) dBFS/.exec(text.replace(/−/g, '-')).slice(1).map(Number);
  const made = said((await callTool('sound_place', { video, out: path, overwrite: true, loudness: -16, cues: [{ make: 'whoosh', at: 1 }, { make: 'whoosh', at: 2.5, pitch: 0.8 }, { make: 'boom', at: 4 }] })).text);
  for (const [tool, args] of [['sound_listen', { path }], ['video_watch', { path }]]) {
    const [lufs, peak] = said((await callTool(tool, args)).text);
    assert.ok(near(lufs, made[0], 0.3) && near(peak, made[1], 0.8), `${tool} says ${lufs} LUFS and ${peak} dBFS, sound_place ${made.join(' and ')}`);
  }
});

test('the model gives familiar sounds their name', { skip }, async () => {
  const ears = loadEars();
  assert.equal(ears.labels.length, 521);
  const named = async (file) => (await knowSound(ff, file)).names.map((n) => n.name).join(', ');
  assert.match(await named(await effectFile('whoosh')), /Whoosh/);
  assert.match(await named(await effectFile('pop')), /Plop/);
  assert.match(await named(await media('sine.wav', (f) => ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=1000:duration=2', f))), /Sine wave|Beep/);
  assert.match(await named(await drumFile(120)), /Music|Drum/);
});

test('one look of the model takes milliseconds', () => {
  const ears = loadEars(), mel = ears.spectrogram(new Float32Array(MODEL_RATE * 2));
  ears.scores(mel, 0);
  const t = performance.now();
  for (let i = 0; i < 20; i++) ears.scores(mel, i);
  assert.ok((performance.now() - t) / 20 < 60);
});

test('says which cuts have a sound and which sound is late', { skip }, async () => {
  const [hit, pop] = [await effectFile('hit'), await effectFile('pop')];
  const video = await montage();
  // The hit is on the first cut, the pop comes 120 ms after the second, the third cut has nothing.
  const path = await media('synced.mp4', (f) => ffmpeg('-i', video, '-i', hit, '-i', pop, '-filter_complex', '[1]adelay=3997:all=1[a];[2]adelay=7117:all=1[b];[a][b]amix=inputs=2:normalize=0,apad[o]', '-map', '0:v', '-map', '[o]', '-t', '16', '-c:v', 'copy', '-c:a', 'aac', f));
  const r = await listen({ path });
  assert.match(r.text, /in sync: cut 0:04\.000 with sound 1/);
  assert.match(r.text, /off: cut 0:07\.000: sound 2 is 1[12]\d ms late/);
  assert.match(r.text, /no sound of their own: .*cut 0:09\.500/);
  assert.equal(r.images.length, 1);
  assert.ok(r.images[0].length < 450e3);
});

test('sound that starts later than the picture is still heard on time', { skip }, async () => {
  // The sound track begins half a second into the film; the pop is at 1.5 s of the film.
  const track = await media('late-track.m4a', async (f) => ffmpeg('-i', await effectFile('pop'), '-af', 'adelay=997:all=1,apad=pad_dur=1', '-c:a', 'aac', f));
  const path = await media('late-track.mp4', async (f) => ffmpeg('-i', await silentClip(), '-itsoffset', '0.5', '-i', track, '-map', '0:v', '-map', '1:a', '-c', 'copy', f));
  const r = await listen({ path });
  const at = +/\n1\) 0:0(\d\.\d+)/.exec(r.text)[1];
  assert.ok(near(at, 1.5, 0.012), `heard at ${at}`);
  const part = await listen({ path, from: 1, to: 3 });
  assert.ok(near(+/\n1\) 0:0(\d\.\d+)/.exec(part.text)[1], 1.5, 0.012), 'also when only a part is asked for');
});

test('measures cuts against the beat', { skip }, async () => {
  const r = await listen({ path: await montage() });
  assert.match(r.text, /cuts against the beat: 0:04\.000 (\+|−)(19|20)\d ms/);
});

test('a silent video gets a list of places for sound', { skip }, async () => {
  const r = await listen({ path: await silentClip() });
  assert.match(r.text, /has no sound track/);
  assert.match(r.text, /0:04\.000/);
  assert.equal(r.images, undefined);
});

test('compares sounds and searches a folder', { skip }, async () => {
  const [whoosh, pop, hit] = [await effectFile('whoosh'), await effectFile('pop'), await effectFile('hit')];
  const table = await listen({ paths: [whoosh, pop, hit] });
  assert.match(table.text, /1\) .*whoosh.* swells to 0\.3[2-8]\d s/);
  assert.match(table.text, /2\) .*pop.* hits at 0\.00\d s/);
  const dir = `${await media('library', async (d) => { fs.mkdirSync(`${d}/sub`, { recursive: true }); fs.copyFileSync(whoosh, `${d}/a1.wav`); fs.copyFileSync(pop, `${d}/sub/a2.wav`); fs.copyFileSync(hit, `${d}/a3.wav`); fs.writeFileSync(`${d}/damaged.wav`, 'x'); })}`;
  const found = await callTool('sound_find', { folder: dir, like: 'swoosh' }); // none of the names says so
  assert.match(found.text, /4 sound files/);
  assert.match(found.text, /\n1\) a1\.wav/);
  await assert.rejects(callTool('sound_find', { folder: `${dir}/none` }), /there is no folder/);
});
