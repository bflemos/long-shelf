import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { serve } from '@hono/node-server';
import { createHttp } from '../connectors/http.ts';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { Vault } from './crypto.ts';
import { openDb } from './db.ts';
import { users } from './schema.ts';
import { SyncService } from './sync.ts';

const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
if (!LOOPBACK.includes(config.host)) {
  console.error(`HOST=${config.host} would expose your library and logins to the network, and this version has no sign-in. Use 127.0.0.1.`);
  process.exit(1);
}

// The embedded database allows one process only; a second one would corrupt it.
const lock = join(config.dataDir, 'app.lock');
if (!config.databaseUrl) {
  mkdirSync(config.dataDir, { recursive: true });
  const pid = existsSync(lock) ? Number(readFileSync(lock, 'utf8')) : 0;
  let alive = false;
  try { alive = pid > 0 && pid !== process.pid && process.kill(pid, 0); } catch { /* that process is gone */ }
  if (alive) {
    console.error(`Longshelf is already running (process ${pid}). If it is not, delete ${lock}.`);
    process.exit(1);
  }
  writeFileSync(lock, String(process.pid));
  process.on('exit', () => rmSync(lock, { force: true }));
}

const { db, close } = await openDb({ url: config.databaseUrl, dir: join(config.dataDir, 'db') });
await db.insert(users).values({ id: 'local', name: 'Me' }).onConflictDoNothing();

const sync = new SyncService(db, Vault.load(config.dataDir, config.secret), createHttp());
await sync.recover();

const dist = join(config.root, 'dist');
const app = createApp({
  db, sync, userId: 'local',
  allowedHosts: LOOPBACK.flatMap((h) => [config.port, 5173].map((p) => `${h.includes(':') ? `[${h}]` : h}:${p}`)),
  webDir: existsSync(join(dist, 'index.html')) ? relative(process.cwd(), dist) || '.' : undefined,
});
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, () => console.log(`Longshelf is running at http://localhost:${config.port}`));

const tick = () => sync.syncDue(config.autoSyncHours).catch((e) => console.error('scheduled sync failed:', e));
void sync.resumeMetadata();
if (config.autoSyncHours > 0) { setTimeout(tick, 5_000).unref(); setInterval(tick, 3_600_000).unref(); }

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  if (closing) return;
  closing = true;
  server.close();
  void close().finally(() => process.exit(0));
});
