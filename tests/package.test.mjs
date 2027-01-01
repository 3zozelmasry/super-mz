// The package itself: manifest, hook, skills, documents and the installable file.
import './setup.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { TOOLS } from '../server/tools/index.mjs';
import { DIR, sha } from './helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const unix = (s) => s.replaceAll('\r\n', '\n'); // some Windows checkouts have other line ends
const read = (f) => unix(fs.readFileSync(path.join(root, f), 'utf8'));
const json = (f) => JSON.parse(read(f));
/** The names GitHub gives the headings of a page, for links within it. */
const headings = (f) => [...read(f).matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{M}\p{N} -]/gu, '').replaceAll(' ', '-'));
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));

test('one version everywhere, and a name that installs', () => {
  const manifest = json('.claude-plugin/plugin.json');
  assert.match(manifest.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(manifest.version, json('package.json').version);
  assert.match(read('CHANGELOG.md'), new RegExp(`## ${manifest.version.replaceAll('.', '\\.')} `));
  assert.ok(!fs.existsSync(path.join(root, 'bin')), 'a top-level bin folder blocks the installation');
});

test('the server and the hook start from where the plugin is installed', () => {
  const { command, args } = json('.mcp.json').mcpServers.mz;
  assert.equal(command, 'node');
  assert.ok(fs.existsSync(args[0].replace('${CLAUDE_PLUGIN_ROOT}', root)));
  const [{ hooks: [hook] }] = json('hooks/hooks.json').hooks.SessionStart;
  const script = /node "\$\{CLAUDE_PLUGIN_ROOT\}\/(.+)"/.exec(hook.command)[1];
  const out = JSON.parse(execFileSync(process.execPath, [path.join(root, script)], { encoding: 'utf8' })).hookSpecificOutput;
  assert.equal(out.hookEventName, 'SessionStart');
  assert.ok(out.additionalContext.length < 1600, 'it is paid for in every conversation');
  for (const t of TOOLS.filter((t) => t.name !== 'mz_setup')) assert.ok(out.additionalContext.includes(t.name), t.name);
});

test('skills have proper heads, trigger in both languages, and name only what exists', () => {
  const known = new Set([...TOOLS.map((t) => t.name), ...TOOLS.flatMap((t) => { const all = []; const dig = (s) => { for (const [k, v] of Object.entries(s.properties ?? {})) { all.push(k); dig(v); if (v.items) dig(v.items); } }; dig(t.inputSchema); return all; })]);
  for (const name of fs.readdirSync(path.join(root, 'skills'))) {
    const text = read(`skills/${name}/SKILL.md`), [, head] = /^---\n([\s\S]+?)\n---\n/.exec(text);
    assert.match(head, new RegExp(`^name: ${name}$`, 'm'));
    const description = /^description: (.+)$/m.exec(head)[1];
    assert.ok(description.length <= 1024 && !/[<>]/.test(description));
    assert.match(description, /[\u0600-\u06ff]/, 'people here ask in Arabic');
    for (const [, word] of text.matchAll(/`([a-z]+_[a-z_]+)`/g)) assert.ok(known.has(word) || ['install_ffmpeg', '__screen_watch', '__video_watch'].includes(word), `${name} mentions ${word}`);
    for (const [, key] of text.matchAll(/`([a-z_]+): [^`]+`/g)) assert.ok(known.has(key), `${name} uses the argument ${key}`);
  }
});

test('documents tell the truth about settings, tools and the network', () => {
  const settings = new Set([...read('server/core/platform.mjs').matchAll(/SUPER_MZ_\w+/g)].map((m) => m[0]));
  const told = new Set([...read('README.md').matchAll(/SUPER_MZ_\w+/g)].map((m) => m[0]));
  assert.deepEqual([...told].sort(), [...settings].sort());
  for (const t of TOOLS) assert.ok(read('README.md').includes(`\`${t.name}\``), t.name);
  const hosts = new Set(walk('server').filter((f) => f.endsWith('.mjs')).flatMap((f) => [...read(f).matchAll(/https?:\/\/([\w.-]+)/g)].map((m) => m[1])));
  assert.deepEqual([...hosts], ['files.pythonhosted.org']);
  assert.deepEqual(json('.claude-plugin/plugin.json').network.hosts, ['files.pythonhosted.org']);
  assert.ok(read('NOTICE.md').includes(sha(fs.readFileSync(path.join(root, 'server/sound/model/yamnet.tflite')))), 'the model is the one the notice names');
});

test('the pages on GitHub are complete: every file they show or link to is there', () => {
  for (const page of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/HOW-IT-WORKS.md']) {
    const links = [...read(page).matchAll(/\]\((?!https?:|#|\.\.\/\.\.\/)([^)]+)\)/g)].map((m) => m[1]);
    for (const [file, place] of links.map((link) => link.split('#'))) {
      const target = path.join(path.dirname(page), file);
      assert.ok(fs.existsSync(path.join(root, target)), `${page} links to ${file}`);
      if (place) assert.ok(headings(target).includes(place), `${file} has no heading #${place}`);
    }
  }
  for (const [, place] of read('README.md').matchAll(/\]\(#([^)]+)\)/g)) assert.ok(headings('README.md').includes(place), `README.md has no heading #${place}`);
  const { plugins: [entry], name } = json('.claude-plugin/marketplace.json');
  assert.ok(read('README.md').includes(`/plugin install ${entry.name}@${name}`), 'the install line names the plugin and the marketplace');
  assert.match(read('.github/workflows/ci.yml'), /node scripts\/pack\.mjs super-mz\.plugin/);
});

test('nothing from the outside runs through a shell', () => {
  for (const f of walk('server').filter((f) => f.endsWith('.mjs'))) {
    const code = read(f);
    assert.doesNotMatch(code, /shell:\s*true|execSync|(?<!\.)\bexec\(|\beval\(|new Function/, f);
  }
});

test('the installable file is small, complete and the same every time', () => {
  const [a, b] = ['a.plugin', 'b.plugin'].map((n) => path.join(DIR, n));
  for (const f of [a, b]) execFileSync(process.execPath, [path.join(root, 'scripts/pack.mjs'), f]);
  const zip = fs.readFileSync(a);
  assert.equal(sha(zip), sha(fs.readFileSync(b)));
  assert.ok(zip.length < 6e6, `${zip.length} bytes`);
  const at = new Map();
  for (let p = zip.readUInt32LE(zip.length - 6); zip.readUInt32LE(p) === 0x02014b50; p += 46 + zip.readUInt16LE(p + 28)) at.set(zip.toString('utf8', p + 46, p + 46 + zip.readUInt16LE(p + 28)), zip.readUInt32LE(p + 42));
  const names = [...at.keys()], start = at.get('README.md'), body = start + 30 + zip.readUInt16LE(start + 26);
  const readme = unix(zlib.inflateRawSync(zip.subarray(body, body + zip.readUInt32LE(start + 18))).toString('utf8'));
  assert.ok(readme.startsWith('# Super Mz\n') && readme.includes('## English') && !/docs\/images|github only/.test(readme), 'its README shows no pictures that are not in it');
  for (const f of ['.claude-plugin/plugin.json', '.mcp.json', 'hooks/hooks.json', 'server/index.mjs', 'server/sound/model/yamnet.tflite', 'skills/sound-on-picture/SKILL.md', 'LICENSE', 'NOTICE.md']) assert.ok(names.includes(f), f);
  assert.ok(!names.some((n) => /^(tests|scripts|docs|\.github)\/|marketplace|eslint|CONTRIBUTING/.test(n)), 'development files stay out');
});
