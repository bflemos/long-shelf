import { existsSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { serve } from '@hono/node-server';
import { createHttp } from '../connectors/http.ts';
import { createApp } from './app.ts';
import { findBrowser, openOrdinaryWindow, openWindow, removeOldProfiles } from './browser.ts';
import { config } from './config.ts';
import { Vault } from './crypto.ts';
import { t } from '../shared/i18n.ts';
import { adoptOldData, assertNotInUseByOldVersion } from './datadir.ts';
import { openDb } from './db.ts';
import { claim, findRunning } from './instance.ts';
import { users } from './schema.ts';
import { Settings } from './settings.ts';
import { SignIn } from './signin.ts';
import { SyncService } from './sync.ts';
import { isInstalled, readPublicKey, Updater } from './updater.ts';

const settings = new Settings(config.dataDir, config.autoSyncHours); // first, so that every message is in the user's language
const port = config.port ?? settings.port;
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
const info = () => ({ pid: process.pid, version: config.version, port, ready });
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

const updater = new Updater({
  root: config.root, dataDir: config.dataDir, version: config.version, releases: config.releases, publicKey: readPublicKey(config.root),
  // The update backs up the embedded database only.
  installed: isInstalled(config.root) && !config.databaseUrl,
});

await removeOldProfiles(config.dataDir);
const signIn = new SignIn({
  find: sync.find,
  connect: (userId, platform, input) => sync.connect(userId, platform, input),
  available: () => !!findBrowser(),
  open: (url) => openWindow(findBrowser()!, config.dataDir, url),
  openOrdinary: (url) => openOrdinaryWindow(findBrowser()!, config.dataDir, url),
});

const dist = join(config.root, 'dist');
const app = createApp({
  db, sync, updater, signIn, settings, userId: 'local',
  allowedHosts: LOOPBACK.flatMap((h) => [port, 5173].map((p) => `${h.includes(':') ? `[${h}]` : h}:${p}`)),
  webDir: existsSync(join(dist, 'index.html')) ? relative(process.cwd(), dist) || '.' : undefined,
});

const tick = async () => {
  if (settings.autoSyncHours > 0) await sync.syncDue(settings.autoSyncHours).catch((e) => console.error('scheduled sync failed:', e));
};
const server = serve({ fetch: app.fetch, hostname: config.host, port }, () => {
  ready = true;
  console.log(`Longshelf ${config.version} is running at http://localhost:${port}`);
  console.log(`Your data is in ${config.dataDir}`);
  updater.start();
  void sync.resumeMetadata();
  setTimeout(tick, 5_000).unref();
  setInterval(tick, 3_600_000).unref();
});
server.on('error', (e: NodeJS.ErrnoException) => {
  // EACCES: Windows reserved the port.
  console.error(e.code === 'EADDRINUSE' || e.code === 'EACCES'
    ? t('Port {port} is not available. Another program may be using it. Close that program, or run the installer again to choose another port.', { port: String(port) })
    : e);
  shutdown(1);
});
cleanUp = async () => { server.close(); await signIn.cancel(); await close(); };
