// Names sounds. Runs Google's YAMNet (521 AudioSet classes) from the unmodified .tflite file, without any library:
// a small reader for the file format, the spectrogram front end, and two integer kernels in WebAssembly.
import fs from 'node:fs';
import { KERNELS } from './kernels.mjs';

export const MODEL_RATE = 16000;
const FRAME = 400, HOP = 160, FFT = 512, BINS = 257;
/** Frequency bands of the spectrogram. */
export const MELS = 64;
/** One look covers 96 frames: 0.975 seconds. */
export const PATCH_FRAMES = 96;
export const FRAME_SECONDS = HOP / MODEL_RATE;

// ------------------------------------------------- reading the model file ---

/** Read-only view of a FlatBuffers table: fields are looked up by their number in the TFLite schema. */
class Table {
  constructor(buf, pos) { this.buf = buf; this.pos = pos; this.vt = pos - buf.readInt32LE(pos); this.size = buf.readUInt16LE(this.vt); }
  at(i) { const o = 4 + 2 * i; const rel = o < this.size ? this.buf.readUInt16LE(this.vt + o) : 0; return rel ? this.pos + rel : 0; }
  u32(i) { const p = this.at(i); return p ? this.buf.readUInt32LE(p) : 0; }
  byte(i) { const p = this.at(i); return p ? this.buf.readInt8(p) : 0; }
  /** Position and length of a vector field. */
  vector(i) { const p = this.at(i); if (!p) return { at: 0, n: 0 }; const v = p + this.buf.readUInt32LE(p); return { at: v + 4, n: this.buf.readUInt32LE(v) }; }
  tables(i) { const v = this.vector(i); return Array.from({ length: v.n }, (_, k) => { const p = v.at + 4 * k; return new Table(this.buf, p + this.buf.readUInt32LE(p)); }); }
  table(i) { const p = this.at(i); return p ? new Table(this.buf, p + this.buf.readUInt32LE(p)) : null; }
  ints(i) { const v = this.vector(i); return Array.from({ length: v.n }, (_, k) => this.buf.readInt32LE(v.at + 4 * k)); }
}

const OP = { CONV: 3, DEPTHWISE: 4, DENSE: 9, MUL: 18, MEAN: 40 };

function readModel(buf) {
  const model = new Table(buf, buf.readUInt32LE(0));
  const codes = model.tables(1).map((c) => Math.max(c.byte(0), c.at(3) ? c.buf.readInt32LE(c.at(3)) : 0));
  const buffers = model.tables(4);
  const graph = model.tables(2)[0];
  const tensors = graph.tables(0);
  const raw = (t) => { const v = buffers[t.u32(2)].vector(0); return buf.subarray(v.at, v.at + v.n); };
  const tensor = (i) => {
    const t = tensors[i], q = t.table(4);
    const s = q?.vector(2) ?? { n: 0 }, z = q?.vector(3) ?? { n: 0 };
    return {
      shape: t.ints(0),
      scale: Float32Array.from({ length: s.n }, (_, k) => buf.readFloatLE(s.at + 4 * k)),
      zero: z.n ? Number(buf.readBigInt64LE(z.at)) : 0,
      data: () => raw(t),
      floats: () => { const b = raw(t); return Float32Array.from({ length: b.length / 4 }, (_, k) => b.readFloatLE(4 * k)); },
      ints: () => { const b = raw(t); return Int32Array.from({ length: b.length / 4 }, (_, k) => b.readInt32LE(4 * k)); },
    };
  };
  const front = {}, layers = [];
  for (const op of graph.tables(3)) {
    const kind = codes[op.u32(0)], ins = op.ints(1), out = op.ints(2)[0];
    if (kind === OP.MUL) front.window = tensor(ins[1]).floats();
    else if (kind === OP.DENSE && !front.mel) { front.mel = tensor(ins[1]).floats(); front.floor = tensor(ins[2]).floats()[0]; }
    else if ([OP.CONV, OP.DEPTHWISE, OP.DENSE, OP.MEAN].includes(kind)) layers.push({ kind, x: tensor(ins[0]), w: kind === OP.MEAN ? null : tensor(ins[1]), b: kind === OP.MEAN ? null : tensor(ins[2]), y: tensor(out) });
  }
  return { front, layers };
}

/** The class names sit in a stored (uncompressed) zip appended to the model file. */
function readLabels(buf) {
  const p = buf.lastIndexOf('PK\x03\x04', undefined, 'latin1');
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const size = buf.readUInt32LE(p + 18);
  if (buf.readUInt16LE(p + 8) !== 0) throw new Error('labels are compressed');
  return buf.toString('utf8', start, start + size).split(/\r?\n/).filter(Boolean);
}

// ------------------------------------------------------------- front end ---

const COS = new Float64Array(FFT / 2), SIN = new Float64Array(FFT / 2), REV = new Uint16Array(FFT);
for (let i = 0; i < FFT / 2; i++) { COS[i] = Math.cos((2 * Math.PI * i) / FFT); SIN[i] = -Math.sin((2 * Math.PI * i) / FFT); }
for (let i = 0, bits = Math.log2(FFT); i < FFT; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); REV[i] = r; }

/** Radix-2 FFT of `FFT` points, in place, input already in bit-reversed order. */
function transform(re, im) {
  for (let len = 2; len <= FFT; len <<= 1) {
    const half = len >> 1, stride = FFT / len;
    for (let i = 0; i < FFT; i += len) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * stride], s = SIN[k * stride], a = i + k, b = a + half;
        const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
}

// ----------------------------------------------------------------- model ---

export class Yamnet {
  constructor(file = new URL('./model/yamnet.tflite', import.meta.url)) {
    const buf = fs.readFileSync(file);
    const { front, layers } = readModel(buf);
    this.labels = readLabels(buf);
    this.front = front;
    this.input = layers[0].x;
    this.output = layers.at(-1).y;
    // Sparse view of the mel matrix: every band covers a short run of bins.
    this.bands = Array.from({ length: MELS }, (_, m) => {
      const row = front.mel.subarray(m * BINS, (m + 1) * BINS);
      let a = row.findIndex((v) => v !== 0), b = BINS;
      if (a < 0) a = b = 0; else while (row[b - 1] === 0) b--;
      return { a, w: row.slice(a, b) };
    });
    this.#load(layers);
  }

  #load(layers) {
    const { instance } = { instance: new WebAssembly.Instance(new WebAssembly.Module(KERNELS)) };
    const { memory, dense, depthwise } = instance.exports;
    let top = 16;
    const place = (bytes) => { const p = top; top += Math.ceil(bytes / 16) * 16; return p; };
    const plan = [];
    const biggest = Math.max(...layers.flatMap((l) => [l.x, l.y]).map((t) => t.shape.reduce((a, b) => a * b, 1)));
    const io = [place(biggest), place(biggest)];
    const jobs = [];
    layers.forEach((l, i) => {
      if (i === 0 || l.kind === OP.MEAN) { plan.push(l); return; } // plain JavaScript below
      const n = l.w.scale.length > 1 ? l.w.scale.length : l.y.shape.at(-1);
      const w = l.w.data(), bias = l.b.ints();
      const at = { w: place(w.length), b: place(4 * n), m: place(4 * n) };
      jobs.push(() => {
        new Uint8Array(memory.buffer).set(w, at.w);
        const m = new Float32Array(memory.buffer, at.m, n), b = new Int32Array(memory.buffer, at.b, n);
        const per = w.length / n;
        for (let o = 0; o < n; o++) {
          m[o] = (l.x.scale[0] * (l.w.scale[o] ?? l.w.scale[0])) / l.y.scale[0];
          b[o] = bias[o];
          if (l.kind !== OP.DEPTHWISE) { let s = 0; for (let k = 0; k < per; k++) s += w.readInt8(o * per + k); b[o] -= s * l.x.zero; }
        }
      });
      plan.push({ ...l, at });
    });
    const pages = Math.ceil(top / 65536);
    if (pages > memory.buffer.byteLength / 65536) memory.grow(pages - memory.buffer.byteLength / 65536);
    for (const job of jobs) job();
    Object.assign(this, { memory, dense, depthwise, plan, io });
    const f = layers[0];
    this.first = { w: new Int8Array(f.w.data()), b: f.b.ints(), m: Float32Array.from(f.w.scale, (s) => (f.x.scale[0] * s) / f.y.scale[0]) };
  }

  /** Log-mel spectrogram of 16 kHz float samples: one row of 64 values every 10 ms. */
  spectrogram(samples) {
    const n = Math.max(0, Math.floor((samples.length - FRAME) / HOP) + 1);
    const out = new Float32Array(n * MELS);
    const re = new Float64Array(FFT), im = new Float64Array(FFT), mag = new Float64Array(BINS);
    const { window, floor } = this.front;
    for (let f = 0; f < n; f++) {
      const at = f * HOP;
      for (let i = 0; i < FFT; i++) { const j = REV[i]; re[i] = j < FRAME ? samples[at + j] * window[j] : 0; im[i] = 0; }
      transform(re, im);
      for (let k = 0; k < BINS; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      for (let m = 0; m < MELS; m++) {
        const { a, w } = this.bands[m];
        let s = floor;
        for (let k = 0; k < w.length; k++) s += w[k] * mag[a + k];
        out[f * MELS + m] = Math.log(s);
      }
    }
    return out;
  }

  /** Scores (0..1) of all classes for 96 spectrogram rows starting at `frame`. Rows past the end count as silence. */
  scores(mel, frame = 0) {
    const mem = new Int8Array(this.memory.buffer);
    const { scale: [qs], zero: qz } = this.input;
    const quiet = Math.log(this.front.floor);
    const x = new Int8Array(PATCH_FRAMES * MELS);
    for (let i = 0; i < x.length; i++) { const v = mel[frame * MELS + i] ?? quiet; x[i] = Math.max(-128, Math.min(127, Math.round(v / qs) + qz)); }
    let [src, dst] = this.io;
    this.plan.forEach((l, i) => {
      if (i === 0) this.#firstLayer(x, mem, l, dst);
      else if (l.kind === OP.MEAN) {
        const [, h, w, c] = l.x.shape, k = l.x.scale[0] / l.y.scale[0] / (h * w);
        for (let o = 0; o < c; o++) { let s = -h * w * l.x.zero; for (let p = 0; p < h * w; p++) s += mem[src + p * c + o]; mem[dst + o] = Math.max(-128, Math.min(127, Math.round(s * k) + l.y.zero)); }
      } else if (l.kind === OP.DEPTHWISE) {
        const [, h, w, c] = l.x.shape, [, oh, ow] = l.y.shape, stride = h / oh;
        this.depthwise(src, l.at.w, l.at.b, l.at.m, dst, h, w, c, stride, stride === 1 ? 1 : 0, oh, ow, l.x.zero, l.y.zero, l.y.zero, 127);
      } else {
        const conv = l.kind === OP.CONV;
        const [positions, inputs, outputs] = conv ? [l.x.shape[1] * l.x.shape[2], l.x.shape[3], l.y.shape[3]] : [1, l.w.shape[1], l.w.shape[0]];
        this.dense(src, l.at.w, l.at.b, l.at.m, dst, positions, inputs, outputs, l.y.zero, conv ? l.y.zero : -128, 127);
      }
      [src, dst] = [dst, src];
    });
    const { scale: [os], zero: oz } = this.output;
    return Float32Array.from({ length: this.labels.length }, (_, i) => 1 / (1 + Math.exp(-(mem[src + i] - oz) * os)));
  }

  /** 3x3 convolution with stride 2 from the one-channel spectrogram. */
  #firstLayer(x, mem, l, dst) {
    const [, h, w] = l.x.shape, [, oh, ow, oc] = l.y.shape, { w: k, b, m } = this.first;
    for (let oy = 0; oy < oh; oy++) for (let ox = 0; ox < ow; ox++) for (let c = 0; c < oc; c++) {
      let s = b[c];
      for (let ky = 0; ky < 3; ky++) for (let kx = 0; kx < 3; kx++) {
        const iy = oy * 2 + ky, ix = ox * 2 + kx;
        if (iy < h && ix < w) s += (x[iy * w + ix] - l.x.zero) * k[(c * 3 + ky) * 3 + kx];
      }
      mem[dst + (oy * ow + ox) * oc + c] = Math.max(l.y.zero, Math.min(127, Math.round(s * m[c]) + l.y.zero));
    }
  }
}
