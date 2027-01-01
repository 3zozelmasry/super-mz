// Builds super-mz.plugin, the file people install: a zip of what the plugin needs to run, and nothing else.
//   node scripts/pack.mjs [output file]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.resolve(process.argv[2] ?? path.join(root, 'super-mz.plugin'));
/** Development files stay out: tests, scripts, and the catalogue entry that is only for the repository. */
const PARTS = ['.claude-plugin/plugin.json', '.claude-plugin/icon.png', '.mcp.json', 'hooks', 'server', 'skills', 'README.md', 'CHANGELOG.md', 'SECURITY.md', 'LICENSE', 'NOTICE.md'];

function files(rel) {
  const full = path.join(root, rel);
  return fs.statSync(full).isDirectory() ? fs.readdirSync(full).sort().flatMap((n) => files(`${rel}/${n}`)) : [rel];
}

/** What the README shows only on GitHub, its pictures and the badge, is not in the package. */
function content(name) {
  const data = fs.readFileSync(path.join(root, name));
  return name === 'README.md' ? Buffer.from(data.toString('utf8').replace(/<!-- github only -->[\s\S]*?<!-- \/github only -->\s*/g, '')) : data;
}

const parts = [], index = [];
let at = 0;
const push = (b) => { parts.push(b); at += b.length; };
for (const name of PARTS.flatMap(files)) {
  const data = content(name), packed = zlib.deflateRawSync(data, { level: 9 });
  const smaller = packed.length < data.length, body = smaller ? packed : data;
  const label = Buffer.from(name, 'utf8'), head = Buffer.alloc(26);
  head.writeUInt16LE(20, 0); head.writeUInt16LE(0x0800, 2); head.writeUInt16LE(smaller ? 8 : 0, 4); // UTF-8 names
  head.writeUInt16LE(0, 6); head.writeUInt16LE(0x5a21, 8); // a fixed date, so the same source gives the same file
  head.writeUInt32LE(zlib.crc32 ? zlib.crc32(data) : crc(data), 10); head.writeUInt32LE(body.length, 14); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(label.length, 22);
  const extra = Buffer.alloc(14);
  extra.writeUInt32LE(at, 10);
  index.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, extra, label]));
  push(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), head, label]));
  push(body);
}
function crc(data) { // for Node before 22.2
  let c = ~0;
  for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
  return ~c >>> 0;
}
const start = at, count = index.length;
for (const entry of index) push(entry);
const end = Buffer.alloc(22);
end.write('PK\x05\x06', 0, 'latin1'); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(at - start, 12); end.writeUInt32LE(start, 16);
push(end);
fs.writeFileSync(out, Buffer.concat(parts));
console.log(`${out}: ${count} files, ${(at / 1e6).toFixed(2)} MB`);
