import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { t } from '../shared/i18n.ts';

/** Version 0.1 marked a folder in use with its process id. Refuse to touch a folder it still has open. */
export function assertNotInUseByOldVersion(dir: string): void {
  const lock = join(dir, 'app.lock');
  const pid = existsSync(lock) ? Number(readFileSync(lock, 'utf8')) : 0;
  if (!(pid > 0) || pid === process.pid) return;
  try { process.kill(pid, 0); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return; // that process is gone
  }
  throw new Error(t('An older Longshelf is still running (process {pid}). Stop it, then start again. If it is not running, delete {file}.', { pid: String(pid), file: lock }));
}

/**
 * Copies the library and its key from the old folder, once. The original is left as a backup.
 * The database is put in place last, so an interrupted copy starts over instead of looking finished.
 */
export function adoptOldData(from: string, to: string): boolean {
  if (from === to || existsSync(join(to, 'db')) || !existsSync(join(from, 'db'))) return false;
  assertNotInUseByOldVersion(from);
  const oldKey = join(from, 'secret.key');
  const newKey = join(to, 'secret.key');
  if (existsSync(oldKey) && existsSync(newKey) && readFileSync(oldKey, 'utf8') !== readFileSync(newKey, 'utf8')) {
    throw new Error(t('Cannot copy your library from {folder}: {file} is a different key. Move that file away, then start again.', { folder: from, file: newKey }));
  }
  const partial = join(to, 'db.partial');
  mkdirSync(to, { recursive: true });
  rmSync(partial, { recursive: true, force: true });
  cpSync(join(from, 'db'), partial, { recursive: true });
  if (existsSync(oldKey)) cpSync(oldKey, newKey);
  renameSync(partial, join(to, 'db'));
  return true;
}
