// Facts about this computer and every setting in one place.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const IS_WIN = process.platform === 'win32';
export const IS_MAC = process.platform === 'darwin';

export const VERSION = JSON.parse(fs.readFileSync(new URL('../../.claude-plugin/plugin.json', import.meta.url), 'utf8')).version;

const env = process.env;

/** Optional environment variables. The defaults suit nearly everyone; the README lists them. */
export const SETTINGS = {
  ffmpeg: env.SUPER_MZ_FFMPEG || null,
  captureRate: +env.SUPER_MZ_FPS || null,
  bufferBytes: (+env.SUPER_MZ_BUFFER_MB || 320) * 1e6,
  idleSeconds: (+env.SUPER_MZ_IDLE_MIN || 10) * 60,
  hardwareDecoding: env.SUPER_MZ_HWACCEL !== 'off',
};

function dataFolder() {
  const home = os.homedir();
  if (env.SUPER_MZ_HOME) return env.SUPER_MZ_HOME;
  if (IS_WIN) return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'super-mz');
  if (IS_MAC) return path.join(home, 'Library', 'Application Support', 'super-mz');
  return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'super-mz');
}

/** Longest a single call may take, in seconds. The bridge between the cloud and this computer gives up after 60. */
export const TIME = { limit: 50 };

/** Per-user folder that survives plugin updates. Holds ffmpeg (when we installed it) and a small capability cache. */
export const HOME = dataFolder();

/** Where mz_setup puts the ffmpeg it downloads. */
export const OWN_FFMPEG = path.join(HOME, 'ffmpeg', IS_WIN ? 'ffmpeg.exe' : 'ffmpeg');

/** stdout belongs to the MCP protocol, so every message for people goes to stderr. */
export const log = (...parts) => { process.stderr.write(`[super-mz] ${parts.join(' ')}\n`); };
