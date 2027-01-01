// Knows what moves on the screen all by itself: a live wallpaper, a video in a corner, an animated icon. The reader has
// seen that it moves, so it is no news, and it must not hide the news: the window that opened, the message that popped up.
import { CELLS, TH, TW } from '../picture/motion.mjs';

const HOT = 5; // changes within about a second that make a cell restless; a blinking caret stays below
const GENTLE = 10, OFTEN = 4; // small steps, several within a few seconds: twinkling stars, water, a slow glow
const REST = 10; // seconds without change after which a cell counts as still again
const REACH = 2; // cells: things that drift soon touch their neighbourhood
const BLOCK = 8, COLUMNS = TW / BLOCK, ROWS = TH / BLOCK; // the screen in coarse blocks, 8 cells a side
const CROWDED = 0.2; // a new thing drifting where a fifth of everything moves anyway is one more lantern
const LIVELY = 1.2; // mean change per frame above which the whole picture is in motion: a game, a video in full size
const JUMP = 16; // more than a drifting thing changes a single cell from one frame to the next
const STRONG = 40; // a change that counts even on moving ground
const EVERYWHERE = new Uint8Array(CELLS).fill(1);

const blockOf = (i) => Math.floor(i / TW / BLOCK) * COLUMNS + Math.floor((i % TW) / BLOCK);

/** Calls `mark` for every cell around cell i. */
function around(i, mark) {
  const x = i % TW, y = (i - x) / TW;
  for (let ny = Math.max(0, y - REACH); ny <= Math.min(TH - 1, y + REACH); ny++) for (let nx = Math.max(0, x - REACH); nx <= Math.min(TW - 1, x + REACH); nx++) mark(ny * TW + nx);
}

export class Ambient {
  #heat = new Float32Array(CELLS); // how often a cell changed in the last second or so
  #glow = new Float32Array(CELLS); // how often it changed a little in the last few seconds
  #lastHot = new Float32Array(CELLS);
  #moving = new Uint8Array(CELLS); // cells that move by themselves
  #ground = new Uint8Array(CELLS); // the same with their neighbourhood
  #swept = new Uint8Array(CELLS); // all ground since the last look
  #struck = new Uint8Array(CELLS); // where something real happened since the last look
  #hit = new Uint8Array(CELLS); // and in the newest frame
  #jumped = new Uint8Array(CELLS); // where anything, however small, changed at one stroke since the last look
  #crowd = new Float32Array(COLUMNS * ROWS); // ground cells per block
  #dirty = false;
  #pace = 0;
  #begin;
  #time;

  /** `t` is the time of the first frame. */
  constructor(t) { this.#begin = this.#time = t; }

  /** Options for diff() that keep drifting things out of the comparison of a frame at time t with the one before. */
  filter(t) {
    this.#hit.fill(0);
    const late = this.#late(t);
    const unknown = t - this.#begin < 0.35; // too early to tell what drifts
    return { ignore: unknown ? EVERYWHERE : this.#ground, strong: STRONG * late, into: this.#hit };
  }

  /** Things drift further when a frame came late: how much more change is still drifting. */
  #late(t) { return Math.max(1, Math.min(4, (t - this.#time) / 0.05)); }

  /** Takes in the frame `tiny` at time `t`, which came after `prev` and changed by `mad` on average. */
  update(tiny, prev, t, mad) {
    const dt = Math.max(0.001, t - this.#time), fade = Math.exp(-dt / 0.8), slowFade = Math.exp(-dt / 4), jump = JUMP * this.#late(t);
    this.#time = t;
    this.#pace = this.#pace * Math.exp(-dt / 0.7) + mad * (1 - Math.exp(-Math.min(dt, 0.07) / 0.7));
    const early = t - this.#begin < 2.5; // what moves from the start did so before anybody looked
    const heat = this.#heat, glow = this.#glow, moving = this.#moving;
    for (let i = 0, p = 0; i < CELLS; i++, p += 3) {
      if (this.#hit[i]) { // something new is here now; whether it moves by itself remains to be seen
        this.#struck[i] = 1; heat[i] = glow[i] = 0;
        if (moving[i]) { moving[i] = 0; this.#dirty = true; }
        continue;
      }
      const step = Math.max(Math.abs(tiny[p] - prev[p]), Math.abs(tiny[p + 1] - prev[p + 1]), Math.abs(tiny[p + 2] - prev[p + 2]));
      if (step > jump) this.#jumped[i] = 1;
      if (!step && glow[i] < 0.01 && heat[i] < 0.01) {
        if (moving[i] && t - this.#lastHot[i] > REST) { moving[i] = 0; this.#dirty = true; }
        continue;
      }
      heat[i] = heat[i] * fade + (step ? 1 : 0);
      glow[i] = glow[i] * slowFade + (step && step <= GENTLE ? 1 : 0);
      if (!this.#restless(i)) continue;
      this.#lastHot[i] = t;
      if (!moving[i] && (early || this.#ground[i] || this.#busy(i))) this.#spread(i);
    }
    if (this.#dirty) this.#survey();
  }

  /** Does much of the wider surroundings of cell i move? Looks at its block and the eight around it. */
  #busy(i) {
    const b = blockOf(i), bx = b % COLUMNS, by = (b - bx) / COLUMNS;
    let ground = 0, all = 0;
    for (let y = Math.max(0, by - 1); y <= Math.min(ROWS - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(COLUMNS - 1, bx + 1); x++) { ground += this.#crowd[y * COLUMNS + x]; all += BLOCK * BLOCK; }
    return ground > CROWDED * all;
  }

  /** Is this small spot [x0, y0, x1, y1] one more thing that drifts among others, and not a tick or a mouse pointer? */
  drifts([x0, y0, x1, y1]) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (this.#jumped[y * TW + x]) return false;
    return this.#busy(((y0 + y1) >> 1) * TW + ((x0 + x1) >> 1));
  }

  #restless(i) { return this.#heat[i] > HOT || this.#glow[i] > OFTEN; }

  #spread(i) {
    this.#moving[i] = 1;
    around(i, (j) => { this.#swept[j] = 1; if (!this.#ground[j]) { this.#ground[j] = 1; this.#crowd[blockOf(j)]++; } });
  }

  #survey() {
    this.#dirty = false;
    this.#ground.fill(0);
    this.#crowd.fill(0);
    for (let i = 0; i < CELLS; i++) if (this.#moving[i]) this.#spread(i);
  }

  /** The reader got a picture: what moves in it is known from now on. */
  accept() {
    for (let i = 0; i < CELLS; i++) if (this.#restless(i)) this.#moving[i] = 1;
    this.#swept.fill(0);
    this.#struck.fill(0);
    this.#jumped.fill(0);
    this.#survey();
  }

  /**
   * Cells to leave out when a frame is compared with the last picture the reader saw. Null when there are none, or when
   * the whole screen is alive: then the motion is the content.
   */
  get ignorable() {
    if (this.#pace > LIVELY) return null;
    const out = this.#swept.map((v, i) => (this.#struck[i] ? 0 : v));
    return out.includes(1) ? out : null;
  }
}
