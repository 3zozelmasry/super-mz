// Runs every *.test.mjs here, the same way on every system and Node version.
//   node tests/run.mjs            everything that needs no screen
//   node tests/run.mjs --screen   also records the screen of this computer for a few seconds
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tests = fs.readdirSync(here).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(here, f));
const env = { ...process.env, ...(process.argv.includes('--screen') ? { SUPER_MZ_TEST_SCREEN: '1' } : {}) };
const r = spawnSync(process.execPath, ['--test', ...tests], { stdio: 'inherit', env });
process.exit(r.status ?? 1);
