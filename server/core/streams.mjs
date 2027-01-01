// Splits ffmpeg's piped output back into frames.

/** Collects chunks and hands out exact byte counts without re-copying what is already buffered. */
class ByteQueue {
  constructor() { this.chunks = []; this.length = 0; }
  push(b) { this.chunks.push(b); this.length += b.length; }
  take(n) {
    this.length -= n;
    const first = this.chunks[0];
    if (first.length === n) return this.chunks.shift();
    if (first.length > n) { this.chunks[0] = first.subarray(n); return first.subarray(0, n); }
    const out = Buffer.allocUnsafe(n);
    let at = 0;
    while (at < n) {
      const c = this.chunks[0];
      const k = Math.min(c.length, n - at);
      c.copy(out, at, 0, k);
      at += k;
      if (k === c.length) this.chunks.shift(); else this.chunks[0] = c.subarray(k);
    }
    return out;
  }
  /** Index just past the first blank line, or -1. Merges chunks only while a header is split across them. */
  headerEnd() {
    while (this.chunks.length) {
      const i = this.chunks[0].indexOf('\r\n\r\n');
      if (i >= 0) return i + 4;
      if (this.chunks.length === 1) return -1;
      this.chunks.splice(0, 2, Buffer.concat([this.chunks[0], this.chunks[1]]));
    }
    return -1;
  }
}

/** Parser for ffmpeg's `mpjpeg` muxer: every JPEG comes with its exact length. */
export function mpjpegParser(onJpeg) {
  const q = new ByteQueue();
  let need = -1;
  return (chunk) => {
    q.push(chunk);
    for (;;) {
      if (need < 0) {
        const end = q.headerEnd();
        if (end < 0) return;
        const m = /content-length:\s*(\d+)/i.exec(q.take(end).toString('latin1'));
        if (!m) throw new Error('unexpected mpjpeg header');
        need = +m[1];
      }
      if (q.length < need + 2) return; // the part ends with CRLF
      // Copy: a view would keep the whole 64 KB pipe chunk alive in the ring buffer.
      const jpeg = Buffer.from(q.take(need));
      q.take(2);
      need = -1;
      onJpeg(jpeg);
    }
  };
}

/** Parser for fixed-size raw frames. */
export function rawParser(size, onFrame) {
  const q = new ByteQueue();
  return (chunk) => {
    q.push(chunk);
    while (q.length >= size) onFrame(Buffer.from(q.take(size)));
  };
}

/** Width and height from a JPEG's start-of-frame segment. */
export function jpegSize(b) {
  for (let p = 2; p + 9 < b.length && b[p] === 0xff;) {
    const m = b[p + 1];
    if (m >= 0xc0 && m <= 0xc3) return { h: b.readUInt16BE(p + 5), w: b.readUInt16BE(p + 7) };
    p += 2 + b.readUInt16BE(p + 2);
  }
  return null;
}
