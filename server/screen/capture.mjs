// Ways to capture a screen or a window with ffmpeg, per operating system.
import { IS_MAC, IS_WIN, SETTINGS } from '../core/platform.mjs';

export const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Escapes a value for use inside an ffmpeg filter graph. */
export const graphEscape = (s) => s.replace(/[\\':]/g, '\\$&').replace(/[\\'[\],;]/g, '\\$&');

/** "screen", "monitor:1" or "window:part of the title". */
export function parseSource(s) {
  if (!s || s === 'screen') return { kind: 'monitor', index: 0, id: 'monitor:0' };
  let m = /^monitor:(\d{1,2})$/i.exec(s);
  if (m) return { kind: 'monitor', index: +m[1], id: `monitor:${+m[1]}` };
  m = /^window:(.+)$/i.exec(s);
  if (m && m[1].trim()) return { kind: 'window', title: m[1].trim(), id: `window:${m[1].trim()}` };
  throw new Error(`source must be "screen", "monitor:N" or "window:part of the title", not "${s}"`);
}

/**
 * Capture methods for this system, best first. Each is tried until one delivers a picture. `monitor` is the size of the
 * monitor if it is known already: GDI only knows the whole desktop, so it has to be told where the monitor ends.
 */
export function captureMethods(ff, src, monitor = null) {
  const c = ff.caps;
  const list = [];
  const rate = (fps) => SETTINGS.captureRate || fps;
  if (IS_WIN) {
    const wgc = (what) => ({ name: 'gfxcapture', fps: rate(30), graph: `gfxcapture=${what}:max_framerate=${rate(30)},hwdownload,format=bgra` });
    if (src.kind === 'window') {
      if (c.gfxcapture) list.push(wgc(`window_title=${graphEscape(`(?i)${reEscape(src.title)}`)}`));
      if (c.gdigrab) list.push({ name: 'gdigrab', fps: rate(15), input: ['-f', 'gdigrab', '-framerate', rate(15), '-draw_mouse', '1', '-i', `title=${src.title}`], repeats: true });
    } else {
      if (c.ddagrab) {
        for (const adapter of [0, 1]) {
          list.push({ name: `ddagrab/gpu${adapter}`, fps: rate(30), pre: ['-init_hw_device', `d3d11va=gpu:${adapter}`, '-filter_hw_device', 'gpu'], repeats: !c.ddaNoDup,
            graph: `ddagrab=output_idx=${src.index}:framerate=${rate(30)}${c.ddaNoDup ? ':dup_frames=0' : ''},hwdownload,format=bgra` });
        }
      }
      if (c.gfxcapture) list.push(wgc(`monitor_idx=${src.index}`));
      if (c.gdigrab && src.index === 0) {
        const gdi = (name, area) => ({ name, fps: rate(15), input: ['-f', 'gdigrab', '-framerate', rate(15), '-draw_mouse', '1', ...area, '-i', 'desktop'], repeats: true });
        if (monitor) list.push(gdi('gdigrab', ['-offset_x', 0, '-offset_y', 0, '-video_size', `${monitor.w}x${monitor.h}`]));
        list.push({ ...gdi('gdigrab/all monitors', []), whole: true });
      }
    }
  } else if (src.kind === 'window') {
    throw new Error('Watching a single window works on Windows only. Use source "screen", and region to narrow it down.');
  } else if (IS_MAC) {
    if (c.avfoundation) list.push({ name: 'avfoundation', fps: rate(15), input: ['-f', 'avfoundation', '-framerate', rate(15), '-capture_cursor', '1', '-i', `Capture screen ${src.index}:none`], repeats: true });
  } else if (c.x11grab) {
    if (process.env.DISPLAY) list.push({ name: 'x11grab', fps: rate(15), input: ['-f', 'x11grab', '-framerate', rate(15), '-draw_mouse', '1', '-i', process.env.DISPLAY], repeats: true });
  }
  return list;
}
