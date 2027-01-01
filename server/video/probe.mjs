// Reads the facts about a media file from ffmpeg's own report, so ffprobe is not needed.
import path from 'node:path';
import { run } from '../core/process.mjs';
import { clock } from '../core/time.mjs';

const EXACT = { 23.98: 24000 / 1001, 29.97: 30000 / 1001, 47.95: 48000 / 1001, 59.94: 60000 / 1001, 119.88: 120000 / 1001 };

/** {duration, video: {w, h, fps, codec, hdr} | null, audio: {codec, rate, layout, tracks} | null}; rotation is already applied. */
export async function probe(ff, file) {
  const r = await run(ff.path, ['-hide_banner', '-nostdin', '-i', file], { timeout: 30000 });
  const e = r.stderr;
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(e);
  const lines = e.split('\n');
  const vi = lines.findIndex((l) => /Stream #0:\d+.*: Video:/.test(l) && !/attached pic|still image/.test(l));
  const tracks = lines.filter((l) => /Stream #0:\d+.*: Audio:/.test(l)), al = tracks[0];
  if (vi < 0 && !al) throw new Error(`ffmpeg cannot read this file: ${lines.filter((l) => l.trim()).at(-1)?.slice(0, 200)}`);
  const info = { duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : null, video: null, audio: null };
  if (vi >= 0) {
    const l = lines[vi];
    const [, sw, sh] = /, (\d{2,5})x(\d{2,5})/.exec(l) || [];
    if (sw) {
      const sar = /SAR (\d+):(\d+)/.exec(l);
      let w = +sw * (sar && +sar[1] && +sar[2] ? sar[1] / sar[2] : 1), h = +sh;
      const nextStream = lines.findIndex((x, i) => i > vi && /Stream #0:/.test(x));
      const rot = /rotation of (-?[\d.]+)/.exec(lines.slice(vi, nextStream < 0 ? undefined : nextStream).join('\n'));
      if (rot && Math.abs(Math.round(+rot[1] / 90)) % 2) [w, h] = [h, w];
      const fps = /, ([\d.]+)(k?) fps/.exec(l) || /, ([\d.]+)(k?) tbr/.exec(l);
      let rate = fps ? +fps[1] * (fps[2] ? 1000 : 1) : 25;
      rate = EXACT[rate] || rate;
      if (!(rate > 0 && rate <= 240)) rate = 30;
      info.video = { w: Math.round(w), h, fps: rate, codec: /Video: (\w+)/.exec(l)[1], hdr: /smpte2084|arib-std-b67/.test(l) };
    }
  }
  if (al) info.audio = { codec: /Audio: (\w+)/.exec(al)[1], rate: +(/(\d+) Hz/.exec(al)?.[1] || 0), layout: /Hz, ([^,]+)/.exec(al)?.[1] || '', tracks: tracks.length };
  return info;
}

/** One line with the facts about a file. */
export function headline(file, { video: v, audio, duration }) {
  const picture = v ? `${v.w}x${v.h} ${+v.fps.toFixed(2)} fps ${v.codec}${v.hdr ? ' HDR (colours look flatter here than in the file)' : ''}` : 'sound only';
  const more = audio?.tracks > 1 ? ` (the first of ${audio.tracks} sound tracks)` : '';
  const sound = audio ? `sound ${audio.codec} ${audio.rate / 1000} kHz ${audio.layout}${more}` : 'no sound';
  return `${path.basename(file)} · ${picture} · ${clock(duration ?? 0)} · ${sound}`;
}
