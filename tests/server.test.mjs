// The MCP server the way a client sees it: a child process that talks JSON lines.
import './setup.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { montage, skip } from './helpers.mjs';

const running = new Set();
after(() => { for (const p of running) p.kill('SIGKILL'); });

function connect() {
  const p = spawn(process.execPath, [fileURLToPath(new URL('../server/index.mjs', import.meta.url))], { stdio: ['pipe', 'pipe', 'pipe'] });
  running.add(p);
  const waiting = new Map(), lines = [];
  let text = '', id = 0;
  p.stdout.on('data', (d) => {
    text += d;
    for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) {
      const m = JSON.parse(text.slice(0, i)); // anything that is not JSON fails the test here
      lines.push(m);
      waiting.get(m.id)?.(m);
    }
  });
  const send = (m) => p.stdin.write(`${JSON.stringify(m)}\n`);
  const ask = (method, params) => { const me = ++id; send({ jsonrpc: '2.0', id: me, method, params }); return Object.assign(new Promise((r) => { waiting.set(me, r); }), { id: me }); };
  const close = () => new Promise((r) => { p.on('exit', (code) => { running.delete(p); r(code); }); p.stdin.end(); });
  return { ask, send, close, lines, raw: (s) => p.stdin.write(s) };
}

test('introduces itself, lists its tools, answers calls and leaves cleanly', { skip }, async () => {
  const c = connect();
  const hello = await c.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(hello.result.serverInfo.name, 'super-mz');
  assert.equal(hello.result.protocolVersion, '2025-06-18');
  assert.ok(hello.result.instructions.length < 1500);
  c.send({ jsonrpc: '2.0', method: 'notifications/initialized' });

  const { tools } = (await c.ask('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['screen_watch', 'video_watch', 'sound_listen', 'sound_place', 'sound_find', 'sound_make', 'mz_setup']);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, 'object');
    assert.ok(t.description.length > 80 && t.description.length < 1700, `${t.name}: ${t.description.length} characters`);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean');
    assert.equal(t.run, undefined);
  }

  const status = await c.ask('tools/call', { name: 'mz_setup', arguments: { action: 'status' } });
  assert.match(status.result.content[0].text, /^Super Mz \d+\.\d+\.\d+\n[\s\S]*ffmpeg: \S+ at/);
  const film = await c.ask('tools/call', { name: 'video_watch', arguments: { path: await montage(), frames: 6, detail: 'normal' } });
  assert.deepEqual(film.result.content.map((x) => x.type), ['image', 'text']);
  assert.equal(Buffer.from(film.result.content[0].data, 'base64').subarray(0, 2).toString('hex'), 'ffd8');
  assert.equal(await c.close(), 0);
});

test('mistakes come back as answers, not as silence', async () => {
  const c = connect();
  assert.equal((await c.ask('no/such')).error.code, -32601);
  const wrong = await c.ask('tools/call', { name: 'video_watch', arguments: { pth: 'x' } });
  assert.equal(wrong.result.isError, true);
  assert.match(wrong.result.content[0].text, /no argument pth/);
  assert.match((await c.ask('tools/call', { name: 'nope', arguments: {} })).result.content[0].text, /no tool called nope/);
  c.raw('this is not json\n');
  await c.ask('ping');
  assert.ok(c.lines.some((l) => l.error?.code === -32700));
  await c.close();
});

test('a long job does not block the next question', { skip }, async () => {
  const c = connect();
  const order = [];
  const slow = c.ask('tools/call', { name: 'video_watch', arguments: { path: await montage(), frames: 36 } }).then(() => order.push('film'));
  await c.ask('ping').then(() => order.push('ping'));
  await slow;
  assert.deepEqual(order, ['ping', 'film']);
  await c.close();
});
