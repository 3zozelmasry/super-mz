// mz_setup: what is installed, the one-time ffmpeg download, and the off switch for the screen recording.
import os from 'node:os';
import { findFfmpeg } from '../core/ffmpeg.mjs';
import { installFfmpeg } from '../core/install.mjs';
import { downloadInfo } from '../core/packages.mjs';
import { HOME, VERSION } from '../core/platform.mjs';
import { now } from '../screen/recorder.mjs';
import { recorder, stopRecording } from '../screen/watch.mjs';
import { flag, text } from './arguments.mjs';

async function setup(a) {
  const info = downloadInfo();
  if (a.action === 'stop') {
    const was = !!recorder();
    stopRecording();
    return { text: was ? 'Recording stopped. The frames in memory are gone.' : 'Nothing was being recorded.' };
  }
  if (a.action === 'install_ffmpeg') {
    const have = await findFfmpeg();
    if (have) return { text: `ffmpeg ${have.version} is already here (${have.path}). Nothing to download.` };
    if (a.confirm !== true) return { text: info ? `Not done yet: ask the person first. It would download ${info.mb} MB from ${new URL(info.url).host} (official imageio-ffmpeg package, checked by SHA-256) and save ffmpeg to ${info.dest}. Then call again with confirm true.` : 'There is no ready-made ffmpeg for this system.' };
    const r = await installFfmpeg();
    return { text: `ffmpeg ${r.version} is installed at ${r.path}. The tools are ready.` };
  }
  const ff = await findFfmpeg();
  const r = recorder();
  const lines = [`Super Mz ${VERSION}`, `Computer: ${os.hostname()}, ${process.platform} ${os.release()} ${process.arch}, ${os.cpus().length} threads, Node ${process.version}`];
  if (ff) {
    const c = ff.caps;
    const ways = Object.entries({ ddagrab: 'Desktop Duplication', gfxcapture: 'Windows Graphics Capture', gdigrab: 'GDI', x11grab: 'X11', avfoundation: 'AVFoundation' }).filter(([k]) => c[k]).map(([, v]) => v);
    lines.push(`ffmpeg: ${ff.version} at ${ff.path}`, `Screen capture: ${ways.join(', ') || 'none in this ffmpeg'}`);
  } else lines.push(`ffmpeg: missing. ${info ? `One-time download of ${info.mb} MB from ${new URL(info.url).host}; ask the person, then use install_ffmpeg with confirm true.` : 'The person has to install it.'}`);
  if (r?.running) {
    const f = r.frames, span = f.length ? now() - f[0].t : 0;
    lines.push(`Recording: ${r.source.id} ${r.native.w}x${r.native.h} by ${r.method.name} at up to ${r.method.fps} fps; ${f.length} frames, the last ${span.toFixed(0)} s, ${(r.bytes / 1e6).toFixed(0)} MB in memory${r.gaps ? `, reconnected ${r.gaps} times` : ''}`);
  } else lines.push('Recording: off');
  lines.push(`Data folder: ${HOME}`);
  return { text: lines.join('\n') };
}

export default {
  name: 'mz_setup',
  title: 'Super Mz setup',
  description: 'Check or prepare Super Mz on this computer. status: what is installed and whether the screen is being recorded. install_ffmpeg: the one-time download the other tools need; ask the person first and pass confirm true only after they agreed. stop: end the screen recording now and forget it.',
  annotations: { title: 'Super Mz setup', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      action: text('What to do.', { enum: ['status', 'install_ffmpeg', 'stop'] }),
      confirm: flag('The person agreed to the download.'),
    },
    required: ['action'],
  },
  run: setup,
};
