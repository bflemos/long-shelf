import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
export const config = {
  root,
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 4173),
  dataDir: resolve(root, process.env.DATA_DIR ?? 'data'),
  /** Set to use a real Postgres server instead of the embedded one. */
  databaseUrl: process.env.DATABASE_URL,
  /** 64 hex characters. When unset, a key file is created in the data folder. */
  secret: process.env.LONGSHELF_SECRET,
  autoSyncHours: Number(process.env.AUTO_SYNC_HOURS ?? 24),
};
