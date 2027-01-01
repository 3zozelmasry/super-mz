// Imported first by every test: keeps what the tools remember out of the real data folder. A data folder that is already
// set is used, so the tests can run with the ffmpeg that the plugin downloaded there.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const local = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'super-mz', 'ffmpeg', 'ffmpeg.exe');
if (!process.env.SUPER_MZ_FFMPEG && local && fs.existsSync(local)) process.env.SUPER_MZ_FFMPEG = local;
process.env.SUPER_MZ_HOME ??= path.join(os.tmpdir(), 'super-mz-tests', 'home');
