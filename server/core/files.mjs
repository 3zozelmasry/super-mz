// Checks a path that came in as a tool argument.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Resolves a media path on this computer and explains in plain words what is wrong when it cannot be used. */
export function mediaFile(value, what = 'path') {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${what} is required`);
  let file = value.trim().replace(/^"(.*)"$/, '$1');
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(file)) throw new Error('These tools read files on this computer, not web addresses. Download the file first.');
  if (file.startsWith('~')) file = path.join(os.homedir(), file.slice(1));
  file = path.resolve(file);
  let stat;
  try { stat = fs.statSync(file); } catch {
    throw new Error(`There is no file at ${file} on this computer (${os.hostname()}). If it was attached to the chat it is in Claude's workspace instead: use the command-line version from the skill there.`);
  }
  if (!stat.isFile()) throw new Error(`${file} is not a file`);
  return { file, stat, key: `${file}|${stat.size}|${stat.mtimeMs}` };
}

/**
 * Where a result is written. Never over an existing file, unless that was asked for in so many words, and never over
 * the source. Without a wish the result lands next to the source: "clip.mp4" -> "clip-sound.mp4".
 */
export function outputFile(wish, source, { suffix, extension, overwrite = false }) {
  const from = path.parse(source);
  if (wish) {
    let file = path.resolve(wish.startsWith('~') ? path.join(os.homedir(), wish.slice(1)) : wish);
    if (!path.extname(file)) file += extension;
    if (file.toLowerCase() === path.resolve(source).toLowerCase()) throw new Error('the result cannot replace the source file; choose another name');
    if (!fs.existsSync(path.dirname(file))) throw new Error(`there is no folder ${path.dirname(file)}`);
    if (fs.existsSync(file) && fs.realpathSync.native(file) === fs.realpathSync.native(source)) throw new Error('the result cannot replace the source file; choose another name');
    if (fs.existsSync(file) && !overwrite) throw new Error(`${file} already exists. Choose another name, or pass overwrite: true if it may be replaced.`);
    return file;
  }
  for (let i = 1; ; i++) {
    const file = path.join(from.dir, `${from.name}${suffix}${i > 1 ? `-${i}` : ''}${extension}`);
    if (!fs.existsSync(file)) return file;
  }
}
