import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');

/** The user's own data folder, outside the app folder, so replacing the app never touches it. */
export function defaultDataDir(platform: string = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  if (platform === 'win32') return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Longshelf', 'data');
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Longshelf', 'data');
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'longshelf', 'data');
}

export const config = {
  root,
  version: (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version,
  host: process.env.HOST ?? '127.0.0.1',
  /** Unset: the port saved by the installer, or the usual one. */
  port: process.env.PORT ? Number(process.env.PORT) : undefined,
  dataDir: process.env.DATA_DIR ? resolve(root, process.env.DATA_DIR) : defaultDataDir(),
  /** Where version 0.1 kept its data. Copied to `dataDir` on first start; unset when DATA_DIR is chosen. */
  oldDataDir: process.env.DATA_DIR ? undefined : join(root, 'data'),
  /** Set to use a real Postgres server instead of the embedded one. */
  databaseUrl: process.env.DATABASE_URL,
  /** Where updates come from. Another address still needs a release signed with the same key. */
  releases: process.env.LONGSHELF_RELEASES ?? 'https://github.com/bflemos/long-shelf/releases',
  /** 64 hex characters. When unset, a key file is created in the data folder. */
  secret: process.env.LONGSHELF_SECRET,
  autoSyncHours: Number(process.env.AUTO_SYNC_HOURS ?? 24),
};
