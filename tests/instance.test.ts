import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultDataDir } from '../src/server/config.ts';
import { adoptOldData } from '../src/server/datadir.ts';
import { findRunning, stopRunning } from '../src/server/instance.ts';

let dir: string;
const children: ChildProcess[] = [];
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'longshelf-')); });
afterEach(async () => {
  for (const c of children.splice(0)) if (c.exitCode === null && c.signalCode === null) { c.kill('SIGKILL'); await new Promise((r) => c.once('exit', r)); }
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('data folder', () => {
  it('is outside the app, in the user folder', () => {
    expect(defaultDataDir('win32', { LOCALAPPDATA: 'L' }, 'H')).toBe(join('L', 'Longshelf', 'data'));
    expect(defaultDataDir('win32', {}, 'H')).toBe(join('H', 'AppData', 'Local', 'Longshelf', 'data'));
    expect(defaultDataDir('linux', {}, 'H')).toBe(join('H', '.local', 'share', 'longshelf', 'data'));
  });

  const old = () => {
    const from = join(dir, 'old');
    mkdirSync(join(from, 'db'), { recursive: true });
    writeFileSync(join(from, 'db', 'PG_VERSION'), '17');
    writeFileSync(join(from, 'secret.key'), 'key');
    return from;
  };

  it('copies an old library once and keeps the original', () => {
    const from = old();
    const to = join(dir, 'new');
    mkdirSync(join(to, 'db.partial'), { recursive: true });
    writeFileSync(join(to, 'db.partial', 'junk'), 'from an interrupted copy');
    expect(adoptOldData(from, to)).toBe(true);
    expect(readFileSync(join(to, 'db', 'PG_VERSION'), 'utf8')).toBe('17');
    expect(readFileSync(join(to, 'secret.key'), 'utf8')).toBe('key');
    expect(existsSync(join(to, 'db', 'junk'))).toBe(false);
    expect(existsSync(join(from, 'db', 'PG_VERSION'))).toBe(true);
    writeFileSync(join(from, 'db', 'PG_VERSION'), 'changed');
    expect(adoptOldData(from, to)).toBe(false);
    expect(readFileSync(join(to, 'db', 'PG_VERSION'), 'utf8')).toBe('17');
  });

  it('does not copy while the old version has the folder open, or over another key', () => {
    const from = old();
    const to = join(dir, 'new');
    writeFileSync(join(from, 'app.lock'), String(process.ppid));
    expect(() => adoptOldData(from, to)).toThrow('still running');
    writeFileSync(join(from, 'app.lock'), '999999999');
    mkdirSync(to);
    writeFileSync(join(to, 'secret.key'), 'other');
    expect(() => adoptOldData(from, to)).toThrow('different key');
    expect(readFileSync(join(to, 'secret.key'), 'utf8')).toBe('other');
    expect(existsSync(join(to, 'db'))).toBe(false);
  });
});

describe('running app', () => {
  const freePort = () => new Promise<number>((resolve) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => resolve(port)); }); });
  const run = (port: number) => {
    const child = spawn(process.execPath, ['src/server/main.ts'], { env: { ...process.env, DATA_DIR: dir, PORT: String(port), AUTO_SYNC_HOURS: '0', DATABASE_URL: '' } });
    children.push(child);
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    const exit = new Promise<number | null>((r) => child.once('exit', r));
    return { child, exit, output: () => output };
  };
  const untilReady = () => expect.poll(async () => (await findRunning(dir))?.ready, { timeout: 30_000, interval: 100 }).toBe(true);

  it('is found, refuses a second copy, survives a crash and stops cleanly', async () => {
    expect(await findRunning(dir)).toBeUndefined();
    const port = await freePort();
    const first = run(port);
    await untilReady();
    expect(await findRunning(dir)).toMatchObject({ pid: first.child.pid, port });

    const second = run(port);
    expect(await second.exit).toBe(1);
    expect(second.output()).toContain(`already running at http://localhost:${port}`);

    first.child.kill('SIGKILL');
    await first.exit;
    const third = run(port);
    await untilReady();
    expect((await fetch(`http://localhost:${port}/api/library`)).status).toBe(200);
    expect(await stopRunning(dir)).toMatchObject({ pid: third.child.pid });
    expect(await third.exit).toBe(0);
    expect(await findRunning(dir)).toBeUndefined();
  }, 90_000);

  it('says when the port is taken', async () => {
    const other = createServer();
    await new Promise<void>((r) => { other.listen(0, '127.0.0.1', r); });
    const { port } = other.address() as AddressInfo;
    const app = run(port);
    expect(await app.exit).toBe(1);
    expect(app.output()).toContain(`Port ${port} is used by another program`);
    other.close();
  }, 60_000);
});
