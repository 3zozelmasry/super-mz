// screen_watch: the choice of moments, and with --screen the real screen of this computer.
import './setup.mjs';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { jpegSize } from '../server/core/streams.mjs';
import { tokensOf } from '../server/picture/layout.mjs';
import { POINTER_CELLS, TH, TINY_BYTES, TW, closeUp, diff } from '../server/picture/motion.mjs';
import { findEvents, pickMoments } from '../server/picture/moments.mjs';
import { Ambient } from '../server/screen/ambient.mjs';
import { captureMethods, graphEscape, parseSource, reEscape } from '../server/screen/capture.mjs';
import { Recorder, sleep } from '../server/screen/recorder.mjs';
import { stopRecording } from '../server/screen/watch.mjs';
import { callTool } from '../server/tools/index.mjs';
import { ff, near } from './helpers.mjs';

const skip = process.env.SUPER_MZ_TEST_SCREEN ? false : 'only with: node tests/run.mjs --screen';
after(stopRecording);

/** A thumbnail with bright boxes on grey: [x, y, w, h] in cells. */
function tiny(...boxes) {
  const b = Buffer.alloc(TINY_BYTES, 60);
  for (const [x, y, w, h] of boxes) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) b.fill(230, (j * TW + i) * 3, (j * TW + i) * 3 + 3);
  return b;
}

test('a popup that came and went is among the moments and among the events', () => {
  const popup = [90, 60, 30, 8];
  const frames = Array.from({ length: 40 }, (_, i) => ({ t: i * 0.05, tiny: i >= 10 && i < 16 ? tiny(popup) : tiny() }));
  frames.forEach((f, i) => { const d = i ? diff(f.tiny, frames[i - 1].tiny, 12) : { cells: 0, box: null }; f.cells = d.cells; f.box = d.box; });
  for (const steps of [true, false]) {
    const picks = pickMoments(frames, 8, { seen: tiny(), steps });
    assert.ok(picks.some((f) => f.t >= 0.5 && f.t < 0.8), 'the popup is shown');
    assert.ok(picks.length <= 4, 'and not over and over');
  }
  const [event, ...more] = findEvents(frames, frames[0]);
  assert.equal(more.length, 0);
  assert.ok(near(event.vanished, 0.3, 0.01), 'it is known to have gone again after 0.3 s');
  assert.ok(near(event.from, 0.5, 1e-6) && near(event.to, 0.8, 1e-6));
  assert.ok(TW === 128 && TH === 72);
});

/**
 * Plays a desktop into an Ambient at 30 frames a second: lanterns drift upwards, stars twinkle, and `extra(t)` adds boxes
 * [x, y, w, h, level]. Returns {ambient, shown: thumbnail at the end, events: times at which something real happened}.
 */
function desktop(seconds, { lanterns = 8, extra = () => [], ambient = null, from = 0, last = null } = {}) {
  const events = [];
  let prev = last;
  for (let k = 0; k < seconds * 30; k++) {
    const t = from + k / 30, b = Buffer.alloc(TINY_BYTES, 40);
    const dot = (x, y, v) => { if (x >= 0 && x < TW && y >= 0 && y < TH) b.fill(v, (y * TW + x) * 3, (y * TW + x) * 3 + 3); };
    for (let i = 0; i < 40; i++) dot((i * 37) % 60, (i * 23) % 40, Math.round(60 + 8 * Math.sin(t * 1.5 + i)));
    for (let i = 0; i < lanterns; i++) { // each 4 x 6 cells, 1.5 cells a second, edges as soft as a scaled picture has them
      const x = (i * 7) % 56, top = ((((i * 31) % 72) - 1.5 * t) % 80 + 80) % 80 - 6;
      for (let y = Math.floor(top); y <= top + 6; y++) { const cover = Math.max(0, Math.min(1, y + 1 - top)) * Math.max(0, Math.min(1, top + 6 - y)); for (let c = 0; c < 4; c++) dot(x + c, y, Math.round(40 + 170 * cover)); }
    }
    for (const [x, y, w, h, v] of extra(t)) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) dot(i, j, v);
    if (!prev) ambient ??= new Ambient(t);
    else {
      const d = diff(b, prev, 6, ambient.filter(t));
      if (d.cells >= POINTER_CELLS) events.push(+t.toFixed(2));
      ambient.update(b, prev, t, d.mad);
    }
    prev = b;
  }
  return { ambient, shown: prev, events };
}

test('a live wallpaper is no news', () => {
  const start = desktop(4);
  assert.deepEqual(start.events, [], 'nothing real happened');
  start.ambient.accept();
  const later = desktop(6, { ambient: start.ambient, last: start.shown, from: 4 });
  assert.deepEqual(later.events, []);
  assert.ok(diff(later.shown, start.shown, 6).cells > 50, 'though the picture is quite different by now');
  const rest = diff(later.shown, start.shown, 6, { ignore: later.ambient.ignorable });
  assert.ok(rest.cells < POINTER_CELLS && rest.specks.length <= 1, 'at most a lantern that is just coming in at the edge');
});

test('a message over the wallpaper is news, wherever it is', () => {
  for (const [x, y] of [[90, 50], [10, 20]]) { // over still ground, and right among the lanterns
    const start = desktop(4);
    start.ambient.accept();
    const message = [x, y, 24, 6, 230], next = desktop(3, { ambient: start.ambient, last: start.shown, from: 4, extra: (t) => (t > 5 && t < 5.4 ? [message] : []) });
    assert.ok(next.events.some((t) => near(t, 5.03, 0.05)) && next.events.some((t) => near(t, 5.4, 0.05)), `at ${x},${y}: ${next.events}`);
    assert.ok(next.events.every((t) => t < 5.5), 'and nothing else is');
  }
});

test('the very first change on a still screen counts', () => {
  const ambient = new Ambient(0), before = tiny(), popup = tiny([90, 60, 30, 8]);
  assert.ok(diff(popup, before, 6, ambient.filter(3)).cells > 100, 'after a while');
  assert.ok(diff(popup, before, 6, new Ambient(0).filter(0.1)).cells > 100, 'and right after the start');
});

test('in a game the motion is the content', () => {
  let prev = tiny();
  const ambient = new Ambient(0);
  for (let k = 1; k < 90; k++) { // boxes race across the whole picture
    const frame = tiny(...[0, 1, 2, 3, 4, 5].map((i) => [(i * 20 + k * 3) % 108, i * 12, 20, 11]));
    const d = diff(frame, prev, 6, ambient.filter(k / 30));
    ambient.update(frame, prev, k / 30, d.mad);
    if (k % 30 === 0) ambient.accept();
    prev = frame;
  }
  assert.equal(ambient.ignorable, null);
});

test('a fade costs one picture when it is over, and shows its steps when they are wanted', () => {
  const from = tiny(), to = tiny([40, 20, 40, 24]);
  const mix = (k) => Buffer.from(from.map((v, i) => Math.round(v + (to[i] - v) * k)));
  const frames = Array.from({ length: 12 }, (_, i) => ({ t: i / 30, tiny: mix(Math.min(1, i / 10)) }));
  assert.deepEqual(pickMoments(frames, 16, { seen: from, steps: false }), frames.slice(-1));
  assert.ok(pickMoments(frames, 16, { seen: from }).length > 2);
  const word = frames.map((f, i) => ({ ...f, tiny: i === 6 ? tiny([40, 20, 40, 24], [4, 4, 12, 6]) : f.tiny }));
  assert.ok(pickMoments(word, 16, { seen: from, steps: false }).includes(word[6]), 'something else that flashed up meanwhile is not lost');
});

test('a close-up has the shape of what changed', () => {
  const shape = 16 / 9, covers = ([x, y, w, h], b) => x <= b[0] / TW && y <= b[1] / TH && x + w >= b[2] / TW && y + h >= b[3] / TH;
  for (const box of [[22, 23, 106, 41], [5, 5, 9, 70], [0, 70, 128, 72], [60, 30, 64, 33], [100, 50, 128, 72]]) {
    const view = closeUp(box, shape), [x, y, w, h] = view, flat = (w * shape) / h;
    assert.ok(covers(view, box), `${view} covers ${box}`);
    assert.ok(x >= 0 && y >= 0 && x + w <= 1.0001 && y + h <= 1.0001 && flat > 0.45 && flat <= 4.01, `${view} is inside and ${flat.toFixed(2)} wide`);
  }
  assert.equal(closeUp([0, 2, 128, 70], shape), null, 'nearly everything: the whole screen');
});

test('window titles reach ffmpeg as they are', () => {
  for (const title of ['Minecraft 1.21.4 - Singleplayer', 'عمل بلوجن', "a:b'c,d[1];e\\f (x86) 100% {z}"]) {
    assert.ok(new RegExp(reEscape(title), 'i').test(title), title);
    assert.equal(typeof graphEscape(title), 'string');
  }
  assert.throws(() => parseSource('telescope'), /source/);
});

test('the recording survives a method that keeps breaking off, and returns to it once it works', { skip: !ff && 'no ffmpeg' }, async () => {
  // Stands in for a game that switches the screen mode: the best method ends right after starting, again and again.
  const picture = (size, more = '') => `testsrc2=size=${size}:rate=30${more},realtime`;
  const best = { name: 'best', fps: 30, graph: picture('640x360', ':duration=0.3') }, spare = { name: 'spare', fps: 30, graph: picture('320x180'), whole: true };
  const rec = new Recorder(parseSource(), () => [{ ...best }, { ...spare }]);
  const until = async (what, ok) => { for (let i = 0; i < 300; i++) { if (ok()) return; await sleep(50); } assert.fail(`${what}: ${rec.method?.name}, ${rec.gaps} gaps`); };
  try {
    await rec.start();
    assert.equal(rec.method.name, 'best');
    await until('falls back after three short lives', () => rec.method.name === 'spare' && rec.running);
    assert.equal(rec.gaps, 3);
    assert.deepEqual([rec.monitor, rec.native], [{ w: 640, h: 360 }, { w: 320, h: 180 }], 'it remembers the size of the monitor');
    best.graph = picture('640x360');
    rec.patience = 0.5;
    await until('returns', () => rec.method.name === 'best' && rec.running);
    assert.deepEqual(rec.native, { w: 640, h: 360 });
    const times = rec.frames.map((f) => f.t), from = rec.frames.findIndex((f) => f.w === 320);
    const longest = Math.max(...times.slice(from + 1).map((t, i) => t - times[from + i]));
    assert.ok(longest < 0.35, `no hole in the recording when it changes over: ${longest.toFixed(2)} s`);
    assert.equal(rec.gaps, 3, 'and no reconnect');
  } finally { rec.stop(); }
});

test('GDI is told where the monitor ends', { skip: process.platform !== 'win32' && 'only on Windows' }, () => {
  const known = { caps: { ddagrab: true, ddaNoDup: true, gfxcapture: true, gdigrab: true } };
  const names = (...size) => captureMethods(known, parseSource(), ...size).map((m) => m.name);
  assert.deepEqual(names(), ['ddagrab/gpu0', 'ddagrab/gpu1', 'gfxcapture', 'gdigrab/all monitors']);
  assert.deepEqual(names({ w: 1920, h: 1080 }).slice(-2), ['gdigrab', 'gdigrab/all monitors']);
  const { input } = captureMethods(known, parseSource(), { w: 1920, h: 1080 }).at(-2);
  assert.equal(input[input.indexOf('-video_size') + 1], '1920x1080');
  assert.ok(input.indexOf('-video_size') < input.indexOf('-i'));
});

test('two conversations, two click frames and a second look', { skip }, async () => {
  const text = async (args) => (await callTool('screen_watch', args)).text;
  const [, number, w, h] = /^film (\d+) · screen (\d+)x(\d+) · /.exec(await text({})).map(Number);
  assert.match(await text({ full: true, wait: 'none' }), new RegExp(`^film ${number + 1} .*, since film ${number} `));
  assert.match(await text({ full: true, wait: 'none' }), new RegExp(`^film ${number + 2} .*, since film ${number + 1} `));
  assert.match(await text({ full: true, wait: 'none', since: number }), new RegExp(`^film ${number + 3} .*, since film ${number} `), 'the other conversation goes on from its own film');
  await assert.rejects(callTool('screen_watch', { since: 9999 }), /film 9999 is not known/);
  assert.match(await text({ full: true, wait: 'none', coords: [w / 2, h / 2] }), new RegExp(`\\(positions in your ${w / 2}x${h / 2} frame\\)`));
  assert.match(await text({ full: true, wait: 'none', coords: [w / 2, h] }), /\(positions in real pixels\)/, 'a frame of another shape belongs to something else');
  assert.match(await text({ full: true, wait: 'none', coords: [w, h] }), /film/);
  stopRecording();
});

test('records, waits for quiet, looks back and stops', { skip }, async () => {
  const first = await callTool('screen_watch', {});
  assert.match(first.text, /film \d+ · screen \d+x\d+/);
  assert.equal(first.images.length, 1);
  const { w, h } = jpegSize(first.images[0]);
  assert.ok(tokensOf(w, h) <= 1600, `a plain look costs no more than a screenshot: ${w}x${h}`);
  const second = await callTool('screen_watch', { timeout: 2 });
  assert.match(second.text, /No change on screen|film \d+/);
  const region = await callTool('screen_watch', { region: [0, 0, 400, 300], last: 1 });
  assert.match(region.text, /region x 0–400, y 0–300/);
  assert.match((await callTool('mz_setup', { action: 'status' })).text, /Recording: monitor:0/);
  assert.match((await callTool('mz_setup', { action: 'stop' })).text, /Recording stopped/);
  assert.match((await callTool('mz_setup', { action: 'status' })).text, /Recording: off/);
});
