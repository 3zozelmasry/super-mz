#!/usr/bin/env node
// Super Mz from a shell. For files in Claude's own workspace, where the MCP server on the person's computer cannot reach.
//   node cli.mjs video_watch '{"path": "clip.mp4"}' [output folder]
//   node cli.mjs mz_setup '{"action": "status"}'
import fs from 'node:fs';
import path from 'node:path';
import { TIME } from './core/platform.mjs';
import { cleanUp } from './core/process.mjs';
import { stopRecording } from './screen/watch.mjs';
import { TOOLS, callTool } from './tools/index.mjs';

const [name, json = '{}', out = 'super-mz-out'] = process.argv.slice(2);
if (!TOOLS.some((t) => t.name === name)) {
  console.error(`usage: node cli.mjs <${TOOLS.map((t) => t.name).join(' | ')}> '<arguments as JSON>' [output folder]`);
  process.exit(2);
}
TIME.limit = 540; // no bridge in between: long files may take their time
let code = 0;
try {
  const args = JSON.parse(json);
  const r = await callTool(name, args);
  (r.images || []).forEach((b, i) => {
    fs.mkdirSync(out, { recursive: true });
    const base = args.path ? path.parse(args.path).name.replace(/[^\p{L}\p{N}._ -]/gu, '_') : name;
    const file = path.resolve(out, `${base}-${Date.now().toString(36)}${i ? `-${i + 1}` : ''}.jpg`);
    fs.writeFileSync(file, b);
    console.log(`picture: ${file}`);
  });
  console.log(r.text);
} catch (e) { console.error(`error: ${e.message}`); code = 1; }
stopRecording();
cleanUp();
process.exit(code);
