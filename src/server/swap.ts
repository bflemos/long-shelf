/**
 * Replaces the running version with the one in `app.new`. The updater copies this file and instance.ts
 * out of the new version and runs them from the `update` folder, so it may import nothing else.
 * If the new version does not start, the old version and the library as it was are put back.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:net';
import { join } from 'node:path';
import { claim, findRunning, stopRunning } from './instance.ts';

export interface SwapJob { home: string; dataDir: string; from: string; to: string }

const { home, dataDir, from, to } = JSON.parse(process.argv[2]!) as SwapJob;
const app = join(home, 'app');
const old = join(home, 'app.old');
const next = join(home, 'app.new');
const failed = join(home, 'app.failed');
const backup = join(dataDir, 'backup');
/** While this file exists the old version may still be needed, so the app must not clean up. */
const active = join(import.meta.dirname, 'active');
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (text: string) => console.log(`${new Date().toISOString()} ${text}`);

/** Antivirus programs often hold files open for a moment. */
async function retry(what: () => void) {
  for (let i = 1; ; i++) {
    try { return what(); } catch (e) { if (i >= 20) throw e; await pause(500); }
  }
}

/** Stops the app and holds its place, so a shortcut clicked now waits for the swap instead of starting it. */
async function takeOver(): Promise<Server> {
  for (let i = 0; i < 10; i++) {
    const running = await stopRunning(dataDir);
    const server = await claim(dataDir, () => ({ pid: process.pid, version: from, port: running?.port ?? 0, ready: false }), () => {});
    if (server) return server;
    await pause(300);
  }
  throw new Error('The running app did not stop.');
}
const letGo = (server: Server) => new Promise<void>((r) => { server.close(() => r()); });

async function starts(version: string): Promise<boolean> {
  const r = spawnSync(join(app, 'node.exe'), [join(app, 'src', 'server', 'launch.ts'), '--no-open', '--quiet'], { cwd: home, stdio: 'inherit', windowsHide: true, timeout: 120_000 });
  const info = await findRunning(dataDir).catch(() => undefined);
  return r.status === 0 && !!info?.ready && info.version === version;
}

function restoreLibrary() {
  if (!existsSync(join(backup, 'db'))) return;
  const partial = join(dataDir, 'db.partial');
  rmSync(partial, { recursive: true, force: true });
  cpSync(join(backup, 'db'), partial, { recursive: true });
  rmSync(join(dataDir, 'db'), { recursive: true, force: true });
  renameSync(partial, join(dataDir, 'db'));
}

const finish = (ok: boolean, error?: string) => {
  rmSync(active, { force: true });
  log(ok ? `updated to ${to}` : `kept ${from}: ${error}`);
  writeFileSync(join(dataDir, 'update-result.json'), JSON.stringify({ ok, from, to, error: error ?? null }));
};

log(`updating ${from} to ${to}`);
writeFileSync(active, '');
let place = await takeOver();
let swapped = false;
try {
  // New versions may change the database in ways the old one cannot read.
  rmSync(backup, { recursive: true, force: true });
  mkdirSync(backup, { recursive: true });
  for (const name of ['db', 'secret.key']) if (existsSync(join(dataDir, name))) cpSync(join(dataDir, name), join(backup, name), { recursive: true });
  log('library backed up');

  rmSync(old, { recursive: true, force: true });
  await retry(() => renameSync(app, old));
  swapped = true;
  await retry(() => renameSync(next, app));
  await letGo(place);
  if (!await starts(to)) throw new Error('The new version did not start.');
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Longshelf';
  if (spawnSync('reg.exe', ['query', key], { windowsHide: true }).status === 0) spawnSync('reg.exe', ['add', key, '/v', 'DisplayVersion', '/d', to, '/f'], { windowsHide: true });
  // Only now: the old version has no launch.js, so its shortcuts must stay until there is no going back.
  const shortcuts = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(app, 'fix-shortcuts.ps1')], { windowsHide: true, stdio: 'inherit', timeout: 60_000 });
  if (shortcuts.status !== 0) log('the shortcuts were not checked');
  try { rmSync(old, { recursive: true, force: true }); } catch { /* the app removes it later */ }
  finish(true);
} catch (e) {
  const reason = (e as Error).message;
  log(`going back to ${from}: ${reason}`);
  // Without the old version there is nothing to go back to, so leave the new one in place.
  if (swapped && existsSync(old)) {
    if (existsSync(app)) {
      if (place.listening) await letGo(place);
      const stuck = await findRunning(dataDir).catch(() => undefined);
      await stopRunning(dataDir).catch(() => { if (stuck) process.kill(stuck.pid); });
      place = await takeOver();
      rmSync(failed, { recursive: true, force: true });
      await retry(() => renameSync(app, failed));
    }
    await retry(() => renameSync(old, app));
    await retry(restoreLibrary);
  }
  finish(false, reason);
  if (place.listening) await letGo(place);
  if (!await starts(from)) log(`${from} did not start either`);
}
process.exit(0);
