// screen_watch: turns the rolling recording into one answer about what happened on screen.
import { LIMITS, gridLayout, heroLayout } from '../picture/layout.mjs';
import { findEvents, pickEven, pickMoments } from '../picture/moments.mjs';
import { POINTER_CELLS, TH, TW, closeUp, diff, union, zoomBox } from '../picture/motion.mjs';
import { renderSheet } from '../picture/sheet.mjs';
import { parseSource } from './capture.mjs';
import { Recorder, now, sleep } from './recorder.mjs';
import { withRuler } from './ruler.mjs';

const FULL_PICTURE_EVERY = 12; // looks at only the changed part before the whole screen is shown again
// A plain look after an action should never cost more than the screenshot it replaces (1456x819 is 1560 image tokens),
// unless there is more to show than one picture.
const PLAIN = { one: 1600, several: 2200 };

let rec = null; // the active recorder
let starting = null; // two first calls at once must not start two recordings
let seen = null; // what the reader saw last: {t, tiny, film, source, sinceFull, w, h}
let films = 0;
const history = new Map(); // number of a film -> what had been seen once it was delivered
let clickFrame = null; // [w, h] of the coordinate frame the caller clicks in, if it told us
let screenWidth = null; // of the first monitor, in real pixels

export const recorder = () => rec;
export function stopRecording() { rec?.stop(); rec = null; seen = null; history.clear(); }

const s2 = (t) => t.toFixed(2);

// ------------------------------------------------------------- arguments ---

function numberIn(value, lo, hi, what) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${what} must be a number`);
  return Math.min(hi, Math.max(lo, value));
}
const optional = (value, lo, hi, what) => (value === undefined ? undefined : numberIn(value, lo, hi, what));

function readArguments(a) {
  if (a.coords !== undefined) {
    if (!Array.isArray(a.coords) || a.coords.length !== 2 || !a.coords.every((v) => v > 0)) throw new Error('coords must be [width, height]');
    clickFrame = a.coords.map(Number);
  }
  if (a.region && (!Array.isArray(a.region) || a.region.length !== 4)) throw new Error('region must be [x, y, width, height]');
  if (a.wait && !['settle', 'change', 'none'].includes(a.wait)) throw new Error('wait must be "settle", "change" or "none"');
  if (a.since !== undefined) { // several conversations can watch the same screen, each with its own films
    seen = history.get(a.since);
    if (!seen) throw new Error(`film ${a.since} is not known (any more). Call again without since.`);
  }
  return {
    source: parseSource(a.source || (a.since !== undefined ? seen.source : rec?.wanted ? rec.source.id : 'screen')),
    region: a.region?.map(Number) ?? null,
    wait: a.wait,
    timeout: optional(a.timeout, 0, 50, 'timeout'),
    still: optional(a.still, 0.1, 20, 'still'),
    record: optional(a.record, 0.1, 50, 'record'),
    last: optional(a.last, 0.1, 600, 'last'),
    from: optional(a.from, 0, 1e9, 'from'),
    to: optional(a.to, 0, 1e9, 'to'),
    max: Math.round(numberIn(a.frames ?? 16, 1, 36, 'frames')),
    even: !!a.even,
    full: !!a.full,
    high: a.detail === 'high',
  };
}

/** The frame that positions are told in: the one the reader clicks in wherever it applies, else real pixels. */
function readersFrame() {
  const { w, h } = rec.native;
  if (rec.source.id === 'monitor:0' && !rec.method.whole) screenWidth = w;
  if (!clickFrame) return { w, h };
  if (rec.source.kind === 'window') { // a part of the screen, so only the scale carries over
    const k = screenWidth ? clickFrame[0] / screenWidth : 1;
    return { w: Math.round(w * k), h: Math.round(h * k), scaled: !!screenWidth };
  }
  return Math.abs((clickFrame[0] * h) / (clickFrame[1] * w) - 1) < 0.05 ? { w: clickFrame[0], h: clickFrame[1], scaled: true } : { w, h };
}

/** A region in the reader's coordinates as fractions of the picture. */
function regionFractions([x, y, w, h], unit) {
  const fx = Math.min(0.99, Math.max(0, x / unit.w)), fy = Math.min(0.99, Math.max(0, y / unit.h));
  const region = [fx, fy, Math.min(1 - fx, w / unit.w), Math.min(1 - fy, h / unit.h)];
  if (!(region[2] > 0.004 && region[3] > 0.004)) throw new Error(`region ${[x, y, w, h]} is outside the ${unit.w}x${unit.h} picture`);
  return region;
}

// ----------------------------------------------------- recording and time ---

/** Returns true when this call started the recording. */
async function openRecording(source) {
  if (rec?.wanted && rec.source.id === source.id) { await rec.ready(); return false; }
  if (starting?.id !== source.id) {
    stopRecording();
    const fresh = new Recorder(source);
    const done = fresh.start().then(() => { rec = fresh; }, (e) => { fresh.stop(); throw e; }).finally(() => { starting = null; });
    starting = { id: source.id, done };
  }
  await starting.done;
  await rec.ready();
  return true;
}

async function keepRecording(seconds, signal) {
  const end = now() + seconds;
  while (now() < end) {
    if (signal?.aborted) throw new Error('cancelled');
    if (!rec?.wanted) throw new Error('The recording was stopped.');
    await sleep(Math.min(60, (end - now()) * 1000));
  }
}

/**
 * Waits for the right moment on this computer, instead of letting the reader ask again and again, and returns the
 * stretch of time to show: {from, to, state}. `nothing` is set when a wait for a change ended without one.
 */
async function momentToShow(q, started, region, signal) {
  const called = now();
  if (q.from !== undefined) return { from: q.from, to: Math.max(q.from, q.to ?? q.from + 2), replay: true };
  const wait = q.wait ?? (q.last || q.record || started ? 'none' : 'settle');
  let from = seen?.source === rec.source.id ? seen.t : started ? called - 0.01 : called - 5;
  if (q.last) from = called - q.last; else if (q.record) from = called;
  if (q.record) await keepRecording(q.record, signal);
  let state = null;
  if (wait === 'change') {
    const changed = await rec.change({ since: called, timeout: q.timeout ?? 25, region, minCells: region ? 2 : POINTER_CELLS, signal });
    if (!changed) return { from, to: now(), nothing: now() - called };
    state = await rec.settle({ since: called, still: q.still, timeout: 3, region, signal });
  } else if (wait === 'settle') {
    state = await rec.settle({ since: started ? called - 1 : from, still: q.still, timeout: q.timeout, region, signal });
  }
  return { from, to: now(), state };
}

// ------------------------------------------------------- what happened? ---

/** A look after an action, without special wishes. */
const plain = (q, region) => !region && !q.high && !q.record && !q.last && !q.even && q.from === undefined;

/** Collects the frames, events and differences of a stretch of time. */
function gather(q, span, region) {
  let frames = rec.between(span.from, span.to);
  if (!frames.length) frames = rec.frames.slice(0, 1);
  const before = frames[0];
  const sinceSeen = !span.replay && !q.last && seen?.source === rec.source.id;
  if (sinceSeen && frames.length > 1 && before.t <= seen.t) frames = frames.slice(1);
  const known = sinceSeen && !q.full && seen.w === rec.native.w && seen.h === rec.native.h ? seen.tiny : null;
  // Who asks for a region or for a recording wants to see what moves there; otherwise a live wallpaper is no news.
  const ignore = region || q.record || q.even ? null : rec.ambient.ignorable;
  const events = findEvents(frames.filter((f) => f.t > span.from), before, { region, ignore });
  const last = frames.at(-1);
  const story = { frames, events, last, known, ignore, specks: [], spots: null, area: events.reduce((b, e) => union(b, e.box), null), unchanged: false };
  if (known) {
    // Compare with what the reader saw last, too: a change may have built up in steps too small to be events.
    const d = diff(last.tiny, known, 6, { ignore });
    if (ignore) d.specks = d.specks.filter((b) => !rec.ambient.drifts(b)); // a star that just began to twinkle
    if (d.cells < POINTER_CELLS && !d.specks.length) d.cells = 0;
    story.unchanged = !region && !events.length && !d.cells;
    story.specks = d.specks;
    if (!story.area && d.cells < POINTER_CELLS && d.specks.length && !region) story.spots = d.specks;
    else if (d.cells >= POINTER_CELLS || !story.area) story.area = union(story.area, d.box);
  }
  // Once everything is at rest, the steps of a fade or a filling bar tell nothing that the last picture does not show.
  // What strays from the straight way there, such as a message that came and went, is always in the film.
  const steps = !(plain(q, region) && span.state === 'settled');
  story.picks = q.even ? pickEven(frames, q.max) : pickMoments(frames, q.max, { region, seen: known, first: !known, ignore, steps });
  return story;
}

// ------------------------------------------------------------ the film ---

/**
 * Lays out the film. Like a video codec it sends a full picture now and then and only the changed part in between.
 * Returns {W, H, tiles, painters, zoom, keyframe}.
 */
function compose(q, story, region, unit) {
  const { picks, last, spots } = story;
  const aspect = rec.native.w / rec.native.h;
  const maxTokens = plain(q, region) ? PLAIN[picks.length > 1 ? 'several' : 'one'] : LIMITS.tokens[q.high ? 'high' : 'normal'];
  const tiles = [], painters = [];
  const name = (f, i) => `${i + 1}  ${s2(f.t)}s`;
  const put = (cell, f, i, crop, extra = {}) => tiles.push({ ...cell, jpeg: f.jpeg, sw: f.w, sh: f.h, crop, label: name(f, i), ...extra });
  const putLast = (cell, f, i, crop, extra) => {
    const { tile, paint } = withRuler(cell, crop, unit, name(f, i));
    if (paint) painters.push(paint);
    put(tile, f, i, crop, { ...extra, ...(paint && { label: null }) });
  };
  const done = (layout, more) => ({ W: layout.W, H: layout.H, tiles, painters, zoom: null, keyframe: false, ...more });

  if (spots && !q.full) { // the pointer moved, a box got ticked: a few small close-ups say it all
    const views = spots.slice(-4).map((b) => zoomBox(b));
    const layout = gridLayout(views.length, aspect, { maxTokens: 1200, maxTile: views[0][2] * last.w * 1.25 });
    views.forEach((v, i) => put(layout.tiles[i], last, i, v, { label: `${i + 1}  from ${Math.round(v[0] * unit.w)},${Math.round(v[1] * unit.h)}` }));
    return done(layout);
  }

  const part = region || closeUp(story.area, aspect);
  const keyframe = !region && (!story.known || q.full || !part || seen.sinceFull >= FULL_PICTURE_EVERY);
  if (!keyframe) { // only the changed part, close to its original size
    const native = part[2] * last.w, shape = (part[2] * rec.native.w) / (part[3] * rec.native.h);
    const layout = gridLayout(picks.length, shape, { maxTokens, maxTile: Math.max(420, native * (native < 700 ? 1.25 : 1.05)) });
    picks.forEach((f, i) => (i === picks.length - 1 ? putLast : put)(layout.tiles[i], f, i, part));
    return done(layout, { zoom: part });
  }
  const zoom = zoomBox(story.area);
  if (q.record && picks.length > 8) { // motion was asked for: every moment gets the same room
    const layout = gridLayout(picks.length, aspect, { maxTokens, maxTile: last.w });
    picks.forEach((f, i) => put(layout.tiles[i], f, i, null));
    return done(layout, { keyframe: true });
  }
  if (picks.length === 1) {
    const layout = gridLayout(1, aspect, { maxTokens, maxTile: last.w });
    putLast(layout.tiles[0], last, 0, null);
    return done(layout, { keyframe: true });
  }
  const layout = heroLayout(picks.length - 1, aspect, { maxTokens, maxTile: last.w });
  picks.forEach((f, i) => (i === picks.length - 1 ? putLast(layout.tiles[i], f, i, null, { box: zoom }) : put(layout.tiles[i], f, i, zoom)));
  return done(layout, { zoom, keyframe: true });
}

// ------------------------------------------------------------- in words ---

const STATES = { settled: 'settled', quiet: 'no reaction to be seen yet', moving: 'STILL MOVING at the end' };

function describe({ q, story, span, film, number, started, region, unit }) {
  const px = (b) => [b[0] * unit.w, b[1] * unit.h, b[2] * unit.w, b[3] * unit.h].map(Math.round);
  const at = (b) => { const [x, y, w, h] = px([b[0] / TW, b[1] / TH, (b[2] - b[0]) / TW, (b[3] - b[1]) / TH]); return `${x},${y} ${w}x${h}`; };
  const source = rec.source.id === 'monitor:0' ? 'screen' : rec.source.id;
  const yours = rec.source.kind === 'window' ? 'on the scale of your clicks' : `in your ${unit.w}x${unit.h} frame`;
  const frame = clickFrame ? ` (positions ${unit.scaled ? yours : 'in real pixels'})` : '';
  const after = !span.replay && !started && !q.last && !q.record && seen ? `, since film ${seen.film}` : '';
  const lines = [`film ${number} · ${source} ${rec.native.w}x${rec.native.h}${frame} · ${s2(Math.max(span.from, story.frames[0].t))}–${s2(span.to)} s${after} · ${STATES[span.state] ?? `now ${s2(now())} s`}`];
  if (rec.source.kind === 'window') lines.push('Positions count from the top left corner of the window, not of the screen.');
  if (rec.method.whole && rec.native.w / rec.native.h > 2.5) lines.push('This is the whole desktop, probably several monitors side by side, and positions count across all of them.');

  if (film.zoom) {
    const [x, y, w, h] = px(film.zoom);
    const where = `x ${x}–${x + w}, y ${y}–${y + h}`;
    if (region) lines.push(`Tiles show the region ${where}.`);
    else if (film.keyframe) lines.push(`The last tile is the whole screen; the others are zoomed to ${where} (yellow box), where things moved.`);
    else lines.push(`Only what changed: tiles are zoomed to ${where}. The rest of the screen is as in film ${seen.film}.`);
  }
  if (story.spots && !q.full) lines.push(`Only pointer-sized spots changed: ${story.spots.map(at).join('; ')}. The tiles show them close up (one of them is probably just the mouse pointer). The rest of the screen is as in film ${seen.film}.`);
  else if (story.specks.length && !film.keyframe) lines.push(`Pointer-sized spots elsewhere also differ: ${story.specks.slice(0, 4).map(at).join('; ')}.`);

  // What a narrower look leaves out must not go unnoticed.
  if (!span.replay && seen?.source === rec.source.id && span.from > seen.t + 0.3) {
    const missed = findEvents(rec.between(seen.t, span.from).filter((f) => f.t > seen.t), rec.between(seen.t, seen.t)[0]);
    if (missed.length) lines.push(`Not shown here: ${missed.length} change${missed.length > 1 ? 's' : ''} between film ${seen.film} and this one, ${s2(missed[0].from)}–${s2(missed.at(-1).to)} s. Use from/to to see them.`);
  }

  const listed = story.events.filter((e) => !e.undo).slice(-8);
  if (story.events.length > 8) lines.push(`(${story.events.length - listed.length} earlier changes not listed)`);
  for (const e of listed) {
    const share = Math.max(1, Math.round((e.peak / (TW * TH)) * 100));
    if (e.vanished) lines.push(`${s2(e.from)} s: something appeared at ${at(e.box)} and was gone after ${s2(e.vanished)} s`);
    else if (e.to - e.from > 0.15) lines.push(`${s2(e.from)}–${s2(e.to)} s: movement at ${at(e.box)}, up to ${share}% of the screen`);
    else lines.push(`${s2(e.from)} s: change at ${at(e.box)}, ${share}% of the screen`);
  }
  const tick = !span.replay && rec.ticking(region, now() - 1.2);
  if (tick && tick.t > now() - 0.5) lines.push(`A small spot is still changing at ${at(tick.box)}: probably a spinner, a progress bar or a timer.`);
  if (span.from < rec.frames[0].t - 0.5 && !started) lines.push(`The recording only goes back to ${s2(rec.frames[0].t)} s.`);
  if (started) lines.push(`Recording started (${rec.method.name}, ${rec.method.fps} fps). From now on a plain call shows what happened since this film.`);
  return lines.join('\n');
}

// ------------------------------------------------------------------ tool ---

export async function screenWatch(args, signal) {
  const q = readArguments(args);
  const started = await openRecording(q.source);
  rec.lastUse = now();
  const unit = readersFrame();
  const region = q.region && regionFractions(q.region, unit);

  const span = await momentToShow(q, started, region, signal);
  if (!rec) throw new Error('The recording was stopped.');
  rec.lastUse = now();
  if (span.nothing) return { text: `Nothing changed${region ? ' in that region' : ''} during ${s2(span.nothing)} s of watching (now ${s2(span.to)} s). Call again to keep waiting.` };

  const story = gather(q, span, region);
  if (story.unchanged) { // a picture would only cost time
    seen.t = story.last.t;
    const apart = story.ignore ? ', apart from a background that moves all the time' : '';
    return { text: `No change on screen since film ${seen.film} (${s2(span.to - span.from)} s, now ${s2(span.to)} s)${apart}.` };
  }
  const film = compose(q, story, region, unit);
  const sheet = await renderSheet(film, { maxBytes: q.high ? 680e3 : 430e3, paint: (canvas) => film.painters.forEach((p) => p(canvas)) });
  if (!rec) throw new Error('The recording was stopped.');
  const number = ++films;
  const text = describe({ q, story, span, film, number, started, region, unit });
  // A look at one region says nothing about the rest, so the next plain call must still report that.
  if (!span.replay && !region) {
    rec.ambient.accept();
    seen = { t: story.last.t, tiny: story.last.tiny, film: number, source: rec.source.id, sinceFull: film.keyframe ? 0 : seen.sinceFull + 1, ...rec.native };
  }
  if (seen) history.set(number, seen);
  if (history.size > 200) history.delete(history.keys().next().value);
  return { text, images: [sheet.jpeg] };
}
