// The small parts everything else stands on.
import './setup.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { mediaFile, outputFile } from '../server/core/files.mjs';
import { inParallel } from '../server/core/process.mjs';
import { jpegSize, mpjpegParser, rawParser } from '../server/core/streams.mjs';
import { clock, parseTime } from '../server/core/time.mjs';
import { LIMITS, gridLayout, heroLayout, tokensOf } from '../server/picture/layout.mjs';
import { checkArguments, box, flag, number, text, time } from '../server/tools/arguments.mjs';

test('times are written and read the way editors do it', () => {
  assert.equal(clock(75.5), '1:15.50');
  assert.equal(clock(59.999), '1:00.00');
  assert.equal(clock(3725.25, 1), '1:02:05.3');
  assert.equal(parseTime('1:23.4', 't'), 83.4);
  assert.equal(parseTime('1:00:01', 't'), 3601);
  assert.equal(parseTime(4.5, 't'), 4.5);
  assert.throws(() => parseTime('soon', 'from'), /from must be seconds/);
});

test('frames survive any way the pipe cuts them up', () => {
  const frames = [Buffer.from('first picture'), Buffer.alloc(9000, 7), Buffer.from([1, 2, 3])];
  const stream = Buffer.concat(frames.flatMap((f) => [Buffer.from(`--ffmpeg\r\nContent-type: image/jpeg\r\nContent-length: ${f.length}\r\n\r\n`), f, Buffer.from('\r\n')]));
  for (const size of [1, 2, 7, 64, 4096, stream.length]) {
    const got = [];
    const parse = mpjpegParser((j) => got.push(j));
    for (let i = 0; i < stream.length; i += size) parse(stream.subarray(i, i + size));
    assert.deepEqual(got, frames, `chunks of ${size}`);
  }
  const raw = [];
  const parse = rawParser(5, (f) => raw.push(f.toString()));
  for (const part of ['ab', 'cdefg', 'hij', 'k']) parse(Buffer.from(part));
  assert.deepEqual(raw, ['abcde', 'fghij']);
});

test('the size of a JPEG is read from its header', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x01, 0x68, 0x02, 0x80, 3, 0, 0, 0, 0]);
  assert.deepEqual(jpegSize(jpeg), { h: 360, w: 640 });
});

test('sheets never exceed what Claude reads in full', () => {
  for (const aspect of [16 / 9, 9 / 16, 1, 21 / 9]) {
    for (const n of [1, 2, 5, 16, 24, 36, 64]) {
      for (const maxTokens of Object.values(LIMITS.tokens)) {
        const sheets = [gridLayout(n, aspect, { maxTokens, maxTile: 1920, extraH: 90 }), ...(n <= 36 ? [heroLayout(Math.min(n, 16), aspect, { maxTokens, maxTile: 1920 })] : [])];
        for (const s of sheets) {
          assert.ok(tokensOf(s.W, s.H) <= maxTokens, `${n} tiles of ${aspect}: ${tokensOf(s.W, s.H)} tokens`);
          assert.ok(s.W <= LIMITS.side && s.H <= LIMITS.side);
          for (const t of s.tiles) assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.w <= s.W && t.y + t.h <= s.H, 'tile inside the sheet');
        }
      }
    }
  }
});

test('work in parallel keeps its order and its limit', async () => {
  let running = 0, most = 0;
  const out = await inParallel([5, 1, 4, 2, 3], 2, async (v) => { most = Math.max(most, ++running); await new Promise((r) => { setTimeout(r, v); }); running--; return v * 10; });
  assert.deepEqual(out, [50, 10, 40, 20, 30]);
  assert.equal(most, 2);
});

test('arguments are checked and read kindly', () => {
  const schema = { type: 'object', properties: { path: text('p'), n: number('n'), on: flag('f'), at: time('t'), region: box('b'), how: text('h', { enum: ['a', 'b'] }), list: { type: 'array', items: { type: 'object', properties: { v: number('v') }, required: ['v'] } } }, required: ['path'] };
  assert.deepEqual(checkArguments({ path: 'x', n: '5', on: 'true', at: '1:02', region: '[1,2,3,4]', how: null }, schema), { path: 'x', n: 5, on: true, at: '1:02', region: [1, 2, 3, 4] });
  assert.throws(() => checkArguments({}, schema), /path is required/);
  assert.throws(() => checkArguments({ path: 'x', n: 'many' }, schema), /n must be a number/);
  assert.throws(() => checkArguments({ path: 'x', region: [1, 2] }, schema), /region must have 4 entries/);
  assert.throws(() => checkArguments({ path: 'x', how: 'c' }, schema), /how must be one of: a, b/);
  assert.throws(() => checkArguments({ path: 'x', pth: 1 }, schema), /no argument pth/);
  assert.throws(() => checkArguments({ path: 'x', list: [{ v: 1 }, {}] }, schema), /list\[1\]\.v is required/);
});

test('files: clear words for what cannot be read, and nothing is ever overwritten by accident', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-files-'));
  const clip = path.join(dir, 'فيديو تجربة.mp4');
  fs.writeFileSync(clip, 'x');
  assert.equal(mediaFile(`"${clip}"`).file, clip);
  assert.throws(() => mediaFile('https://example.com/a.mp4'), /not web addresses/);
  assert.throws(() => mediaFile(path.join(dir, 'none.mp4')), /no file at/);
  assert.throws(() => mediaFile(dir), /not a file/);
  const next = outputFile(undefined, clip, { suffix: '-sound', extension: '.mp4' });
  assert.equal(path.basename(next), 'فيديو تجربة-sound.mp4');
  fs.writeFileSync(next, 'x');
  assert.equal(path.basename(outputFile(undefined, clip, { suffix: '-sound', extension: '.mp4' })), 'فيديو تجربة-sound-2.mp4');
  assert.throws(() => outputFile(next, clip, { extension: '.mp4' }), /already exists/);
  assert.equal(outputFile(next, clip, { extension: '.mp4', overwrite: true }), next);
  assert.throws(() => outputFile(clip, clip, { extension: '.mp4', overwrite: true }), /cannot replace the source/);
  fs.rmSync(dir, { recursive: true });
});
