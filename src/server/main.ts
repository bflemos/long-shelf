import { existsSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { serve } from '@hono/node-server';
import { createHttp } from '../connectors/http.ts';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { Vault } from './crypto.ts';
import { adoptOldData, assertNotInUseByOldVersion } from './datadir.ts';
import { openDb } from './db.ts';
import { claim, findRunning } from './instance.ts';
import { users } from './schema.ts';
import { SyncService } from './sync.ts';

const fail = (message: string): never => { console.error(message); process.exit(1); };

const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
if (!LOOPBACK.includes(config.host)) {
  fail(`HOST=${config.host} would expose your library and logins to the network, and this version has no sign-in. Use 127.0.0.1.`);
}

let ready = false;
let closing = false;
let cleanUp: (() => Promise<void>) | undefined;
const shutdown = (code = 0) => {
  if (closing) return;
  closing = true;
  // Still starting: the check after the database opens finishes the job.
  if (cleanUp) void cleanUp().finally(() => process.exit(code));
};
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => shutdown());

mkdirSync(config.dataDir, { recursive: true });
const info = () => ({ pid: process.pid, version: config.version, port: config.port, ready });
if (!await claim(config.dataDir, info, () => shutdown())) {
  const other = await findRunning(config.dataDir).catch(() => undefined);
  fail(`Longshelf is already running${other ? ` at http://localhost:${other.port} (process ${other.pid})` : ''}.`);
}
if (!config.databaseUrl) {
  try {
    assertNotInUseByOldVersion(config.dataDir);
    if (config.oldDataDir && adoptOldData(config.oldDataDir, config.dataDir)) {
      console.log(`Copied your library to ${config.dataDir}. The old folder, ${config.oldDataDir}, is no longer used. Delete it once you have checked your library.`);
    }
  } catch (e) { fail((e as Error).message); }
}

const { db, close } = await openDb({ url: config.databaseUrl, dir: join(config.dataDir, 'db') });
cleanUp = close;
if (closing) { await close(); process.exit(0); }
await db.insert(users).values({ id: 'local', name: 'Me' }).onConflictDoNothing();

const sync = new SyncService(db, Vault.load(config.dataDir, config.secret), createHttp());
await sync.recover();

const dist = join(config.root, 'dist');
const app = createApp({
  db, sync, userId: 'local',
  allowedHosts: LOOPBACK.flatMap((h) => [config.port, 5173].map((p) => `${h.includes(':') ? `[${h}]` : h}:${p}`)),
  webDir: existsSync(join(dist, 'index.html')) ? relative(process.cwd(), dist) || '.' : undefined,
});

const tick = () => sync.syncDue(config.autoSyncHours).catch((e) => console.error('scheduled sync failed:', e));
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, () => {
  ready = true;
  console.log(`Longshelf ${config.version} is running at http://localhost:${config.port}`);
  console.log(`Your data is in ${config.dataDir}`);
  void sync.resumeMetadata();
  if (config.autoSyncHours > 0) { setTimeout(tick, 5_000).unref(); setInterval(tick, 3_600_000).unref(); }
});
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE'
    ? `Port ${config.port} is used by another program. Close that program, or set PORT to another number.`
    : e);
  shutdown(1);
});
cleanUp = () => { server.close(); return close(); };
