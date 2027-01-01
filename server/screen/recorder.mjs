// Continuous screen recorder. Frames stay in memory only, in a rolling buffer; the recorder never writes them to disk.
import { spawn } from 'node:child_process';
import os from 'node:os';
import { needFfmpeg, passthrough } from '../core/ffmpeg.mjs';
import { IS_MAC, IS_WIN, SETTINGS, log } from '../core/platform.mjs';
import { track } from '../core/process.mjs';
import { jpegSize, mpjpegParser, rawParser } from '../core/streams.mjs';
import { POINTER_CELLS, TH, TINY_BYTES, TW, diff, touches, union } from '../picture/motion.mjs';
import { Ambient } from './ambient.mjs';
import { captureMethods } from './capture.mjs';

const MAX_WIDTH = 2560; // enough for sharp text; 4K screens are scaled down to it
const STRIKES = 3; // a capture method that breaks off this often right after starting is left alone for a while
const REST = 20; // seconds of that while

let epoch = null;
/** Seconds on the recorder's clock. Starts at 0 with the first recording and never jumps back. */
export const now = () => (epoch === null ? 0 : (performance.now() - epoch) / 1000);
export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const lit = (tiny) => tiny.some((v) => v > 6); // anything at all in the picture?

export class Recorder {
  constructor(source, methods = captureMethods) {
    this.source = source;
    this.methods = methods;
    this.frames = []; // {t, jpeg, w, h, tiny} and what changed against the frame before: {cells, step, box}
    this.bytes = 0;
    this.ambient = null; // knows what moves by itself; begins with the first frame
    this.native = null; // real pixel size of the source
    this.monitor = null; // the same, once a method that shows exactly one monitor has told it
    this.method = null;
    this.proc = null;
    this.next = null; // a better method warming up beside the present one
    this.changing = false; // starting or reconnecting
    this.wanted = false;
    this.lastUse = now();
    this.error = null;
    this.gaps = 0; // how often capture had to restart
    this.strikes = new Map(); // methods that broke off right after they started: name -> {n, t}
    this.chosen = 0; // when the present method was chosen
    this.patience = REST; // seconds until the better methods get another chance
    // A still screen delivers no frames at all, so these need their own clock.
    this.clock = setInterval(() => {
      if (!this.wanted) return;
      if (now() - this.lastUse > SETTINGS.idleSeconds) { log('idle, stopping'); this.stop(); } else this.#improve();
    }, 1000);
    this.clock.unref();
  }

  get running() { return !!this.proc; }
  get latest() { return this.frames.at(-1); }

  /** Starts capture and resolves once the first picture is in. */
  async start() {
    const ff = await needFfmpeg();
    if (epoch === null) epoch = performance.now();
    this.lastUse = now();
    this.wanted = true;
    this.changing = true;
    try { await this.#choose(ff); } catch (e) { this.wanted = false; throw e; } finally { this.changing = false; }
    if (!this.proc) this.#recover(ff, 'it ended at once');
    return this;
  }

  #tired(m) { const s = this.strikes.get(m.name); return !!s && s.n >= STRIKES && now() - s.t < REST; }

  /** Tries the capture methods, best first, until one delivers. */
  async #choose(ff) {
    this.error = null;
    let list = this.methods(ff, this.source, this.monitor);
    if (!list.every((m) => this.#tired(m))) list = list.filter((m) => !this.#tired(m));
    if (!list.length) throw new Error(IS_WIN || IS_MAC ? 'This ffmpeg has no screen capture. Run mz_setup with action "install_ffmpeg".' : 'No X11 display to capture (Wayland-only sessions are not supported).');
    const errors = [];
    let dark = null;
    for (const m of list) {
      if (!this.wanted) break;
      try {
        await this.#launch(ff, m);
        // Some capture paths "work" but deliver only black on certain GPUs. Try the others before accepting that.
        if (list.length > 1 && await this.#isBlack()) { dark ??= m; errors.push(`${m.name}: black picture`); this.#kill(); continue; }
        return;
      } catch (e) { errors.push(`${m.name}: ${e.message}`); }
    }
    if (dark) { await this.#launch(ff, dark); return; }
    this.error = errors.join(' | ') || 'stopped';
    throw new Error(`Could not capture ${this.source.id}. ${this.error}`);
  }

  async #isBlack() {
    for (let i = 0; i < 12; i++) { if (this.latest && lit(this.latest.tiny)) return false; await sleep(60); }
    return true;
  }

  /**
   * A game that switches the screen mode can throw the best method out several times in a row. So while a lesser one is
   * running, the better ones get another chance now and then, beside it: no picture is missed when they take over.
   */
  async #improve() {
    if (!this.proc || this.next || this.changing || now() - this.chosen < this.patience) return;
    const ff = await needFfmpeg(), list = this.methods(ff, this.source, this.monitor);
    const better = list.slice(0, Math.max(0, list.findIndex((m) => m.name === this.method.name)));
    if (!better.length) { this.patience = REST; return; } // the best one has been running well
    this.chosen = now();
    this.patience = Math.min(600, this.patience * 2);
    for (const m of better) {
      if (!this.proc || this.next || this.changing) return;
      try { await this.#launch(ff, m, true); log(`back to ${m.name}`); return; } catch { /* not yet */ }
    }
  }

  /** Runs one method and resolves with its first picture. `beside`: the present one goes on until then. */
  #launch(ff, m, beside = false) {
    const vfr = passthrough(ff);
    // Repeated pictures are dropped before encoding, so an idle screen costs almost nothing.
    const tail = `scale=w='min(${MAX_WIDTH},iw)':h=-2:flags=bicubic,format=yuvj420p${m.repeats ? ',mpdecimate=hi=128:lo=64:frac=0.0001' : ''},split=2[v][s];[s]scale=${TW}:${TH}:flags=area,format=rgb24[t]`;
    const args = ['-nostdin', '-hide_banner', '-loglevel', 'verbose', '-nostats', ...(m.pre || []),
      ...(m.input ? ['-probesize', '32', '-analyzeduration', '0', ...m.input.map(String)] : []),
      '-filter_complex', (m.input ? '[0:v]' : `${m.graph},`) + tail,
      '-map', '[v]', '-c:v', 'mjpeg', '-q:v', '3', '-threads:v', '1', ...vfr, '-flush_packets', '1', '-f', 'mpjpeg', 'pipe:1',
      '-map', '[t]', '-c:v', 'rawvideo', '-threads:v', '1', ...vfr, '-flush_packets', '1', '-f', 'rawvideo', 'pipe:3'];
    return new Promise((resolve, reject) => {
      const p = track(spawn(ff.path, args, { stdio: ['ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true }));
      if (beside) this.next = p; else this.proc = p;
      for (const s of p.stdio) s?.on('error', () => {}); // a pipe breaking when ffmpeg ends is not news
      let err = '';
      let live = false, size = null, since = 0;
      const fail = (msg) => { clearTimeout(timer); if (this.proc === p) this.proc = null; if (this.next === p) this.next = null; p.kill('SIGKILL'); reject(new Error(msg)); };
      const timer = setTimeout(() => fail('no picture within 6 s'), 6000);
      const jpegs = [], tinies = [], times = [];
      const pair = () => {
        while (jpegs.length && tinies.length) {
          const t = times.shift(), jpeg = jpegs.shift(), tiny = tinies.shift();
          if (this.next === p && lit(tiny)) { const old = this.proc; this.next = null; this.proc = p; old?.kill('SIGKILL'); }
          if (this.proc !== p) { if (this.next === p) continue; return; }
          if (!live) { live = true; since = now(); clearTimeout(timer); this.#takeOver(m, size); }
          this.#add(t, jpeg, tiny);
          resolve();
        }
      };
      p.stdout.on('data', mpjpegParser((j) => { jpegs.push(j); pair(); }));
      p.stdio[3].on('data', rawParser(TINY_BYTES, (t) => { times.push(now()); tinies.push(t); pair(); }));
      p.stderr.on('data', (d) => {
        err += d;
        const s = !size && /w:(\d+) h:(\d+) (?:pix)?fmt:/.exec(err);
        if (s) { size = { w: +s[1], h: +s[2] }; if (live && this.proc === p) this.#takeOver(m, size); }
        err = err.slice(-6000);
      });
      p.on('error', (e) => fail(e.message));
      p.on('close', (code) => {
        const why = err.split('\n').filter((l) => /error|fail|cannot|could not|unable|invalid|denied|not found|lost/i.test(l) && !/deprecated/i.test(l)).slice(-2).join(' ').replace(/\[[^\]]*@[^\]]*\]\s*/g, '').trim().slice(0, 300);
        if (!live) return fail(why || `capture ended with code ${code}`);
        if (this.proc !== p) return;
        this.proc = null;
        const s = this.strikes.get(m.name);
        if (now() - since < 3) this.strikes.set(m.name, { n: s && now() - s.t < REST ? s.n + 1 : 1, t: now() }); else this.strikes.delete(m.name);
        if (this.wanted && !this.changing) this.#recover(ff, why || `code ${code}`);
      });
      try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: keep normal priority */ }
    });
  }

  #takeOver(m, size) {
    if (this.method !== m) { this.method = m; this.chosen = now(); }
    if (!size) return;
    this.native = size;
    if (this.source.kind === 'monitor' && !m.whole) this.monitor = size;
  }

  /** The screen mode changed, the PC was locked, a game went fullscreen…: reconnect and keep the history. */
  async #recover(ff, why) {
    log(`capture stopped (${why}), reconnecting`);
    this.changing = true;
    this.next?.kill('SIGKILL');
    this.next = null;
    for (let i = 0; i < 6 && this.wanted; i++) {
      await sleep(250 * 2 ** i);
      if (!this.wanted) break;
      this.gaps++;
      try {
        if (i < 3 && !this.#tired(this.method)) await this.#launch(ff, this.method); else await this.#choose(ff);
        this.changing = false;
        if (!this.proc && this.wanted) this.#recover(ff, 'it ended at once'); // while nobody was listening
        return;
      } catch (e) { why = e.message; }
    }
    this.changing = false;
    this.error = why;
    this.wanted = false;
  }

  #add(t, jpeg, tiny) {
    const prev = this.latest;
    const d = prev ? diff(tiny, prev.tiny, 6, this.ambient.filter(t)) : { cells: 0, step: 0, box: null };
    if (prev) this.ambient.update(tiny, prev.tiny, t, d.mad); else this.ambient = new Ambient(t);
    const size = jpegSize(jpeg) || prev || { w: 1920, h: 1080 };
    const f = { t, jpeg, w: size.w, h: size.h, tiny, cells: d.cells, step: d.step, box: d.box };
    if (!this.native || this.native.w < f.w) this.native = { w: f.w, h: f.h };
    this.frames.push(f);
    this.bytes += jpeg.length + TINY_BYTES;
    if (this.bytes > SETTINGS.bufferBytes) this.#thin();
  }

  /** Over budget: halve the frame rate of everything older than 12 s, then drop the oldest. */
  #thin() {
    const cut = this.latest.t - 12;
    const kept = [];
    let carry = null;
    this.frames.forEach((f, i) => {
      if (carry) { f.cells = Math.max(f.cells, carry.cells); f.step = Math.max(f.step, carry.step); f.box = union(f.box, carry.box); carry = null; }
      if (f.t < cut && i % 2) { carry = f; this.bytes -= f.jpeg.length + TINY_BYTES; } else kept.push(f);
    });
    while (this.bytes > SETTINGS.bufferBytes * 0.85 && kept.length > 2) this.bytes -= kept.shift().jpeg.length + TINY_BYTES;
    this.frames = kept;
  }

  #kill() { const both = [this.proc, this.next]; this.proc = this.next = null; for (const p of both) p?.kill('SIGKILL'); }

  /** Ends the recording and forgets it. */
  stop() { this.wanted = false; clearInterval(this.clock); this.#kill(); this.frames = []; this.bytes = 0; }

  /** Resolves when pictures are coming in, also in the middle of a reconnect. */
  async ready(limit = 6) {
    const start = now();
    while (!this.proc || !this.latest) {
      if (!this.wanted || now() - start > limit) throw new Error(`The screen cannot be captured right now (${this.error || 'reconnecting'}). It may be locked, or showing a protected screen. Try again in a moment.`);
      await sleep(50);
    }
  }

  /** Frames shown during [from, to]: the one already on screen at `from`, then every later one. */
  between(from, to) {
    const f = this.frames;
    let i = f.length;
    while (i > 0 && f[i - 1].t > from) i--;
    const list = f.slice(Math.max(0, i - 1));
    return list.filter((x) => x.t <= to);
  }

  /** Time of the last real change in the region after `since`, or null. */
  lastActive(region, since, minCells = POINTER_CELLS) {
    for (let i = this.frames.length - 1; i >= 0 && this.frames[i].t > since; i--) {
      const f = this.frames[i];
      if (f.cells >= minCells && touches(f.box, region)) return f.t;
    }
    return null;
  }

  /**
   * Finds a spinner or a progress bar: a small spot that keeps changing several times a second. A moving pointer sweeps
   * over a larger area, a blinking caret is slower and a drifting lantern gentler, so none of them counts. Returns
   * {t, box} of its latest step, or null.
   */
  ticking(region, from, to = Infinity) {
    let box = null, n = 0, last = null;
    for (let i = this.frames.length - 1; i >= 0 && this.frames[i].t > from; i--) {
      const f = this.frames[i];
      if (f.t > to || !f.cells || f.cells >= POINTER_CELLS || f.step < 16 || !touches(f.box, region)) continue;
      const b = union(box, f.box), w = b[2] - b[0], h = b[3] - b[1];
      if (!(h <= 3 && w <= TW / 2) && !(w <= 7 && h <= 7)) break;
      box = b; n++; last ??= f.t;
    }
    return n >= 4 ? { t: last, box } : null;
  }

  /** Has the picture been moving without a pause for the last 1.5 seconds? */
  restless(region, at) {
    let next = at;
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const f = this.frames[i];
      if (next - f.t > 0.4) return false;
      if (f.cells >= POINTER_CELLS && touches(f.box, region)) next = f.t;
      if (at - next >= 1.5) return true;
    }
    return false;
  }

  /**
   * Waits until the picture has been still for `still` seconds after a change that came later than `since`.
   * Returns "settled", "quiet" (nothing changed at all) or "moving" (still busy at the time limit).
   * It always watches for a moment before answering: a click made just now may not have had its effect yet.
   */
  async settle({ since, still = 0.45, grace = 0.9, timeout, region = null, signal } = {}) {
    const start = now();
    // A game or a playing video never settles. When things were already moving without a break, a short look is enough.
    timeout ??= this.restless(region, start) ? 1.2 : 4;
    const least = Math.min(still, 0.4);
    // Something that was already ticking before the action (a clock, an animated icon) is not a sign of work in progress.
    const ambient = this.ticking(region, since - 1.5, since)?.box;
    const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    for (;;) {
      const t = now();
      const change = this.lastActive(region, since);
      const tick = this.ticking(region, Math.max(since, t - 0.8));
      const last = tick && !(ambient && overlaps(ambient, tick.box)) ? Math.max(change ?? 0, tick.t) : change;
      if (last !== null && t - last >= still && t - start >= least) return 'settled';
      if (last === null && t - start >= grace) return 'quiet';
      if (t - start >= timeout) return 'moving';
      if (signal?.aborted) throw new Error('cancelled');
      if (!this.wanted) throw new Error(`capture stopped: ${this.error || 'unknown reason'}`);
      await sleep(30);
    }
  }

  /** Waits for the first real change after `since`. Returns true, or false at the time limit. */
  async change({ since, timeout, region = null, minCells = POINTER_CELLS, signal } = {}) {
    const start = now();
    for (;;) {
      if (this.lastActive(region, since, minCells) !== null) return true;
      if (now() - start >= timeout) return false;
      if (signal?.aborted) throw new Error('cancelled');
      if (!this.wanted) throw new Error(`capture stopped: ${this.error || 'unknown reason'}`);
      await sleep(30);
    }
  }
}
