#!/usr/bin/env node
// Super Mz: MCP server over stdio. No dependencies; the protocol part is small enough to live here.
import { VERSION, log } from './core/platform.mjs';
import { cleanUp } from './core/process.mjs';
import { stopRecording } from './screen/watch.mjs';
import { TOOLS, callTool } from './tools/index.mjs';

const INSTRUCTIONS = `Super Mz lets you see motion and hear sound on this computer. Live screen: screen_watch, instead of repeated screenshots. Video files: video_watch, instead of extracting frames. Sound: sound_listen to hear what happens when, sound_place to put effects and music on a video in exact sync, sound_find and sound_make to get sounds. If a tool says ffmpeg is missing, ask the person once for permission to download it, then use mz_setup.`;

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const running = new Map(); // request id -> AbortController

async function handle({ id, method, params }) {
  switch (method) {
    case 'initialize':
      return { protocolVersion: /^\d{4}-\d\d-\d\d$/.test(params?.protocolVersion) ? params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'super-mz', title: 'Super Mz', version: VERSION }, instructions: INSTRUCTIONS };
    case 'ping': return {};
    case 'tools/list': return { tools: TOOLS };
    case 'resources/list': return { resources: [] };
    case 'resources/templates/list': return { resourceTemplates: [] };
    case 'prompts/list': return { prompts: [] };
    case 'tools/call': {
      const stop = new AbortController();
      running.set(id, stop);
      try {
        const r = await callTool(params?.name, params?.arguments ?? {}, stop.signal);
        const content = (r.images || []).map((b) => ({ type: 'image', data: b.toString('base64'), mimeType: 'image/jpeg' }));
        content.push({ type: 'text', text: r.text });
        return { content };
      } catch (e) {
        log(`${params?.name}: ${e.stack}`);
        return { content: [{ type: 'text', text: e.message }], isError: true };
      } finally { running.delete(id); }
    }
    default: throw Object.assign(new Error(`Method not found: ${method}`), { rpc: -32601 });
  }
}

async function receive(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  if (msg.method === 'notifications/cancelled') return running.get(msg.params?.requestId)?.abort();
  if (msg.id === undefined || msg.id === null || !msg.method) return; // notification, or an answer to nothing we asked
  try { send({ jsonrpc: '2.0', id: msg.id, result: await handle(msg) }); } catch (e) { send({ jsonrpc: '2.0', id: msg.id, error: { code: e.rpc || -32603, message: e.message } }); }
}

let pending = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  pending += d;
  for (let i; (i = pending.indexOf('\n')) >= 0;) {
    const line = pending.slice(0, i).trim();
    pending = pending.slice(i + 1);
    if (line) receive(line);
  }
});

// The app closes stdin and ends the process soon after, so stop capturing right away.
const quit = () => { stopRecording(); cleanUp(); process.exit(0); };
process.stdin.on('end', quit);
process.stdin.on('close', quit);
process.stdout.on('error', quit);
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, quit);
process.on('exit', () => { stopRecording(); cleanUp(); });
process.on('uncaughtException', (e) => log(`unexpected: ${e.stack}`));
process.on('unhandledRejection', (e) => log(`unexpected: ${e?.stack || e}`));
log(`ready, version ${VERSION}`);
