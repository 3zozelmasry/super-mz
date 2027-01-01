// Finds an ffmpeg that can do the job and remembers what it is capable of.
import fs from 'node:fs';
import path from 'node:path';
import { downloadInfo } from './packages.mjs';
import { HOME, IS_WIN, OWN_FFMPEG, SETTINGS } from './platform.mjs';
import { run } from './process.mjs';

/** Version of an ffmpeg binary as text and as a number (6.1 -> 6.01), or null when it does not run. */
export async function probeBinary(file) {
  const r = await run(file, ['-hide_banner', '-version'], { timeout: 20000 });
  const m = /ffmpeg version (\S+)/.exec(r.stdout.toString());
  if (r.code !== 0 || !m) return null;
  const n = /^n?(\d+)\.(\d+)/.exec(m[1]);
  // Development builds have no plain number ("N-12345-g…"): treat them as recent.
  return { path: file, version: m[1], num: n ? +n[1] + +n[2] / 100 : 99 };
}

function candidates() {
  const name = IS_WIN ? 'ffmpeg.exe' : 'ffmpeg';
  const list = [];
  if (SETTINGS.ffmpeg) list.push(SETTINGS.ffmpeg);
  list.push(OWN_FFMPEG);
  for (const d of (process.env.PATH || process.env.Path || '').split(path.delimiter)) if (d) list.push(path.join(d.replace(/^"|"$/g, ''), name));
  if (IS_WIN) {
    const { LOCALAPPDATA: la, USERPROFILE: up, ProgramData: pd, ProgramFiles: pf } = process.env;
    if (la) {
      list.push(path.join(la, 'Microsoft', 'WinGet', 'Links', name));
      const pkgs = path.join(la, 'Microsoft', 'WinGet', 'Packages');
      try {
        for (const p of fs.readdirSync(pkgs)) if (/ffmpeg/i.test(p)) for (const b of fs.readdirSync(path.join(pkgs, p))) list.push(path.join(pkgs, p, b, 'bin', name));
      } catch { /* winget not used */ }
    }
    if (up) list.push(path.join(up, 'scoop', 'shims', name));
    if (pd) list.push(path.join(pd, 'chocolatey', 'bin', name));
    if (pf) list.push(path.join(pf, 'ffmpeg', 'bin', name));
    list.push('C:\\ffmpeg\\bin\\ffmpeg.exe');
  } else list.push('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg');
  return [...new Set(list)];
}

let found = null;
/** Returns {path, version, num, filters, devices} for the first usable ffmpeg, or null. */
export async function findFfmpeg() {
  if (found) return found;
  for (const file of candidates()) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    const key = `${file}|${st.size}|${Math.round(st.mtimeMs)}|4`;
    const cache = path.join(HOME, 'ffmpeg-caps.json');
    try { const c = JSON.parse(fs.readFileSync(cache, 'utf8')); if (c.key === key) return (found = c); } catch { /* no cache yet */ }
    const v = await probeBinary(file);
    if (!v || v.num < 4.04) continue; // mixing needs amix without normalising, new in 4.4
    const [filters, devices, meter, dda] = await Promise.all([
      run(file, ['-hide_banner', '-filters']), run(file, ['-hide_banner', '-devices']), run(file, ['-hide_banner', '-h', 'filter=ebur128']),
      IS_WIN ? run(file, ['-hide_banner', '-h', 'filter=ddagrab']) : { stdout: '' },
    ]);
    const has = (r, re) => re.test(r.stdout.toString());
    if (!has(filters, /\bxstack\b/)) continue; // stripped-down build bundled with some other program
    v.key = key;
    v.caps = {
      ddagrab: has(filters, /\bddagrab\b/), ddaNoDup: has(dda, /dup_frames/), gfxcapture: has(filters, /\bgfxcapture\b/),
      gdigrab: has(devices, /\bgdigrab\b/), x11grab: has(devices, /\bx11grab\b/), avfoundation: has(devices, /\bavfoundation\b/),
      quietMeter: has(meter, /\bquiet\b/),
    };
    try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(cache, JSON.stringify(v)); } catch { /* read-only home: probe again next time */ }
    return (found = v);
  }
  return null;
}

/** Makes the next call search again, after an installation. */
export function forgetFfmpeg() { found = null; }

/** The same, but explains what to do when there is none. */
export async function needFfmpeg() {
  const f = await findFfmpeg();
  if (f) return f;
  const d = downloadInfo();
  throw new Error(d
    ? `ffmpeg is not on this computer yet; super-mz needs it. Ask the person for permission to do this one-time download, then call mz_setup with action "install_ffmpeg" and confirm true: ${d.mb} MB from ${new URL(d.url).host} (the official imageio-ffmpeg package, checked by SHA-256), saved to ${d.dest}.`
    : 'ffmpeg is not on this computer and there is no ready-made build for this system. The person has to install ffmpeg and put it on PATH.');
}

/** `-fps_mode` replaced `-vsync` in 5.1 and `-vsync` is gone in newer releases. */
export const passthrough = (ff) => (ff.num >= 5.01 ? ['-fps_mode', 'passthrough'] : ['-vsync', 'passthrough']);
