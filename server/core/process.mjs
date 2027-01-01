// Child processes, parallel work and temporary files.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const children = new Set();
/** Remembers a running program, so that it ends together with us. */
export function track(child) {
  children.add(child);
  child.on('close', () => children.delete(child));
  child.on('error', () => children.delete(child));
  return child;
}

/** Runs a program to the end and collects its output. `signal` stops it early. */
export function run(cmd, args, { input, timeout = 60000, maxErr = 200000, signal } = {}) {
  return new Promise((resolve) => {
    let p;
    try { p = track(spawn(cmd, args, { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true })); } catch (e) { return resolve({ code: -1, stdout: Buffer.alloc(0), stderr: e.message }); }
    const out = [];
    let err = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, timeout);
    const stop = () => p.kill('SIGKILL');
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => { err += d; if (err.length > maxErr) err = err.slice(-maxErr); });
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, stdout: Buffer.alloc(0), stderr: e.message }); });
    p.on('close', (code) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve({ code: timedOut ? -2 : code, stdout: Buffer.concat(out), stderr: timedOut ? `timed out after ${timeout / 1000}s\n${err}` : err }); });
    if (input) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
}

/** Runs `work` over all items, at most `limit` at a time, and keeps the order of the results. */
export async function inParallel(items, limit, work) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await work(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ------------------------------------------------------- temporary files ---

const TMP_ROOT = path.join(os.tmpdir(), 'super-mz');
const TMP = path.join(TMP_ROOT, String(process.pid));
let tmpReady = false;
let tmpSeq = 0;
/** A fresh path in this process's own temporary folder. */
export function tmpFile(ext) {
  if (!tmpReady) {
    fs.mkdirSync(TMP, { recursive: true });
    tmpReady = true;
    // Clear what a crashed run left behind.
    for (const d of fs.readdirSync(TMP_ROOT)) {
      if (d === String(process.pid) || !/^\d+$/.test(d)) continue;
      try { process.kill(+d, 0); } catch (e) { if (e.code === 'ESRCH') fs.rmSync(path.join(TMP_ROOT, d), { recursive: true, force: true }); }
    }
  }
  return path.join(TMP, `${++tmpSeq}.${ext}`);
}

const unfinished = new Set();
/** Registers a result that is still being written; returns a function that takes it off the list and off the disk. */
export function writing(file) {
  unfinished.add(file);
  return () => { unfinished.delete(file); fs.rmSync(file, { force: true }); };
}

/** Ends every program this process started and removes what it left half done or only needed for a moment. */
export function cleanUp() {
  for (const c of children) c.kill('SIGKILL');
  for (const f of unfinished) try { fs.rmSync(f, { force: true }); } catch { /* still held by a program that is just ending */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort on exit */ } }
