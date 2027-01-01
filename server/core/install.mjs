// One-time download of ffmpeg, for computers that do not have it. Nothing here runs without the person's consent:
// the only caller is mz_setup with confirm: true.
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { forgetFfmpeg, probeBinary } from './ffmpeg.mjs';
import { downloadInfo } from './packages.mjs';
import { IS_WIN, OWN_FFMPEG } from './platform.mjs';
import { run } from './process.mjs';

function httpsDownload(url, file, redirects = 4) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 20000, headers: { 'user-agent': 'super-mz' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        const next = new URL(res.headers.location, url);
        if (next.protocol !== 'https:') return reject(new Error('refused a non-https redirect'));
        return resolve(httpsDownload(next.href, file, redirects - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      pipeline(res, fs.createWriteStream(file)).then(resolve, reject);
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
  });
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

/** Extracts the single `binaries/ffmpeg*` member of a wheel without any zip library. */
async function extractBinary(zipFile, dest) {
  const fd = await fs.promises.open(zipFile, 'r');
  try {
    const { size } = await fd.stat();
    const read = async (pos, len) => { const b = Buffer.alloc(len); await fd.read(b, 0, len, pos); return b; };
    const tailLen = Math.min(size, 66000);
    const tail = await read(size - tailLen, tailLen);
    const end = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1');
    if (end < 0) throw new Error('not a zip file');
    const count = tail.readUInt16LE(end + 10);
    const cd = await read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12));
    for (let p = 0, i = 0; i < count; i++) {
      const [method, csize, usize] = [cd.readUInt16LE(p + 10), cd.readUInt32LE(p + 20), cd.readUInt32LE(p + 24)];
      const [nl, el, cl] = [cd.readUInt16LE(p + 28), cd.readUInt16LE(p + 30), cd.readUInt16LE(p + 32)];
      const name = cd.toString('utf8', p + 46, p + 46 + nl);
      if (/(^|\/)binaries\/ffmpeg[^/]*$/.test(name)) {
        const local = await read(cd.readUInt32LE(p + 42), 30);
        const start = cd.readUInt32LE(p + 42) + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
        const src = fs.createReadStream(zipFile, { start, end: start + csize - 1 });
        const steps = method === 8 ? [src, zlib.createInflateRaw()] : [src];
        await pipeline(...steps, fs.createWriteStream(dest, { mode: 0o755 }));
        if (fs.statSync(dest).size !== usize) throw new Error('extracted size does not match');
        return;
      }
      p += 46 + nl + el + cl;
    }
    throw new Error('no ffmpeg binary inside the package');
  } finally { await fd.close(); }
}

/** Downloads the pinned ffmpeg build, checks its SHA-256, and puts it in the plugin's own data folder. */
export async function installFfmpeg() {
  const info = downloadInfo();
  if (!info) throw new Error(`There is no ready-made ffmpeg for ${process.platform}-${process.arch}. Install ffmpeg yourself and put it on PATH.`);
  const dir = path.dirname(OWN_FFMPEG);
  fs.mkdirSync(dir, { recursive: true });
  const part = path.join(dir, `download-${process.pid}.part`);
  const bin = path.join(dir, `ffmpeg-${process.pid}.tmp${IS_WIN ? '.exe' : ''}`);
  const errors = [];
  try {
    for (const [how, get] of [
      ['https', () => httpsDownload(info.url, part)],
      // curl ships with Windows 10+, macOS and most Linux systems, and follows proxy settings that Node ignores.
      ['curl', async () => { const r = await run(IS_WIN ? 'curl.exe' : 'curl', ['-fsSL', '--proto', '=https', '--max-time', '600', '-o', part, info.url]); if (r.code !== 0) throw new Error(r.stderr.trim() || `curl exit ${r.code}`); }],
    ]) {
      try {
        await get();
        const got = await sha256(part);
        if (got !== info.sha256) throw new Error(`checksum mismatch (${got.slice(0, 12)}…)`);
        await extractBinary(part, bin);
        const v = await probeBinary(bin);
        if (!v) throw new Error('the downloaded ffmpeg does not run on this computer');
        fs.rmSync(OWN_FFMPEG, { force: true });
        fs.renameSync(bin, OWN_FFMPEG);
        forgetFfmpeg();
        return { path: OWN_FFMPEG, version: v.version };
      } catch (e) { errors.push(`${how}: ${e.message}`); }
    }
  } finally { fs.rmSync(part, { force: true }); fs.rmSync(bin, { force: true }); }
  throw new Error(`Could not install ffmpeg (${errors.join('; ')}). On Windows the person can run: winget install Gyan.FFmpeg`);
}
