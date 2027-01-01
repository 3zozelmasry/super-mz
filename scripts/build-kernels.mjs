// Compiles scripts/kernels.wat into server/sound/kernels.mjs. Only needed after changing the .wat file:
//   npm install --no-save wabt@1.0.39 && node scripts/build-kernels.mjs
// With --check it only tells whether the two belong together.
import fs from 'node:fs';
import wabt from 'wabt';

const source = new URL('./kernels.wat', import.meta.url), target = new URL('../server/sound/kernels.mjs', import.meta.url);
const tool = await wabt();
const module = tool.parseWat('kernels.wat', fs.readFileSync(source, 'utf8'), { simd: true, sat_float_to_int: true });
module.validate();
const wasm = Buffer.from(module.toBinary({}).buffer);
const lines = wasm.toString('base64').match(/.{1,118}/g).map((l, i, all) => `  '${l}'${i < all.length - 1 ? ' +' : ','}`);
const text = `// Compiled from scripts/kernels.wat by scripts/build-kernels.mjs. Do not edit by hand.\nexport const KERNELS = Buffer.from(\n${lines.join('\n')}\n  'base64',\n);\n`;
if (process.argv.includes('--check')) {
  const same = fs.readFileSync(target, 'utf8') === text;
  console.log(same ? 'kernels.mjs matches its source' : 'kernels.mjs does NOT match its source');
  process.exit(same ? 0 : 1);
}
fs.writeFileSync(target, text);
console.log(`${wasm.length} bytes written`);
