import { t } from '../shared/i18n.ts';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type { UpdateDto } from '../shared/types.ts';
import { Invalid } from './library.ts';
import { isNewer, readRelease, type Release } from './release.ts';
import type { SwapJob } from './swap.ts';

const DAY = 86_400_000;

export interface UpdaterOptions {
  /** The app folder, `...\Longshelf\app`. New versions are unpacked next to it. */
  root: string;
  dataDir: string;
  version: string;
  /** Where releases are published, such as https://github.com/owner/repo/releases */
  releases: string;
  /** PEM. Without it there is nothing to trust, so updates are off. */
  publicKey?: string;
  /** False for a copy of the source code, which is updated with git. */
  installed: boolean;
  fetch?: typeof fetch;
  /** Replaced in tests. Starts the program that swaps the versions. */
  startSwap?: (job: SwapJob, onExit: () => void) => void;
}

/** True when the installer put this copy here: it runs on its own Node, in a folder named "app". */
export const isInstalled = (root: string) => process.platform === 'win32' && basename(root) === 'app' && process.execPath.toLowerCase() === join(root, 'node.exe').toLowerCase();

/** Finds new versions once a day. Downloads and installs one only when the user says so. */
export class Updater {
  #o: UpdaterOptions;
  #home: string;
  #release: Release | undefined;
  #phase: UpdateDto['phase'] = 'idle';
  #error: string | null = null;
  #checkedAt: string | null = null;

  constructor(options: UpdaterOptions) {
    this.#o = options;
    this.#home = dirname(options.root);
  }

  /** The swap that started this version is still finishing. An old mark was left by one that was cut off. */
  get #swapping(): boolean {
    try { return Date.now() - statSync(join(this.#home, 'update', 'active')).mtimeMs < 5 * 60_000; } catch { return false; }
  }
  get #supported() { return this.#o.installed && !!this.#o.publicKey; }
  get #settingsFile() { return join(this.#o.dataDir, 'updates.json'); }
  get #resultFile() { return join(this.#o.dataDir, 'update-result.json'); }
  get #auto(): boolean { return this.#read<{ auto?: boolean }>(this.#settingsFile)?.auto !== false; }

  #read<T>(file: string): T | null {
    try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch { return null; }
  }

  status(): UpdateDto {
    return {
      supported: this.#supported, current: this.#o.version, auto: this.#auto,
      phase: this.#phase === 'idle' && this.#swapping ? 'installing' : this.#phase,
      error: this.#error, checkedAt: this.#checkedAt,
      available: this.#release ? { version: this.#release.version, notes: this.#release.notes, size: this.#release.size } : null,
      result: this.#read(this.#resultFile),
    };
  }

  setAuto(auto: boolean): void { writeFileSync(this.#settingsFile, JSON.stringify({ auto })); }
  dismissResult(): void { rmSync(this.#resultFile, { force: true }); }

  start(): void {
    if (!this.#supported) return;
    const tick = () => { if (this.#auto) void this.check(); };
    setTimeout(tick, 10_000).unref();
    setInterval(tick, DAY).unref();
    // Left by the last update, which cannot delete the program it runs on.
    setTimeout(() => {
      if (this.#phase === 'idle' && !this.#swapping) for (const d of ['update', 'app.old', 'app.failed']) try { rmSync(join(this.#home, d), { recursive: true, force: true }); } catch { /* next time */ }
    }, 60_000).unref();
  }

  async check(): Promise<void> {
    if (!this.#supported || this.#phase !== 'idle') return;
    this.#phase = 'checking';
    this.#error = null;
    try {
      const get = async (name: string) => {
        const r = await this.#fetch(`${this.#o.releases}/latest/download/${name}`, 20_000);
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(t('{host} returned HTTP {status}.', { host: 'GitHub', status: String(r.status) }));
        return r.text();
      };
      const [manifest, signature] = await Promise.all([get('release.json'), get('release.json.sig')]);
      const release = manifest !== null && signature !== null ? readRelease(manifest, signature, this.#o.publicKey!) : undefined;
      // An older release that is really signed must not be offered: it could bring back a fixed fault.
      this.#release = release && isNewer(release.version, this.#o.version) ? release : undefined;
      this.#checkedAt = new Date().toISOString();
    } catch (e) { this.#fail(t('Could not check for updates.'), e); } finally { this.#phase = 'idle'; }
  }

  /** Returns at once. This process is stopped when the new version is ready to take over. */
  install(version: string): void {
    if (!this.#supported) throw new Invalid('This copy of Longshelf cannot update itself.');
    if (this.#phase !== 'idle' || this.#swapping) throw new Invalid('An update is already in progress.');
    if (this.#release?.version !== version) throw new Invalid('That version is no longer the latest. Check for updates again.');
    this.#phase = 'downloading';
    this.#error = null;
    this.dismissResult();
    this.#prepare(this.#release).catch((e) => { this.#phase = 'idle'; this.#fail(t('The update was not installed. Nothing was changed.'), e); });
  }

  #fail(what: string, e: unknown) {
    console.error('update:', e);
    this.#error = `${what} ${e instanceof TypeError ? t('GitHub could not be reached.') : e instanceof Error ? e.message : ''}`.trim();
  }

  #fetch(url: string, timeout: number) { return (this.#o.fetch ?? fetch)(url, { signal: AbortSignal.timeout(timeout) }); }

  async #prepare(release: Release): Promise<void> {
    const work = join(this.#home, 'update');
    const next = join(this.#home, 'app.new');
    // The last update's program may still be ending, so try for a few seconds.
    for (const d of [work, next]) { await rm(d, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); mkdirSync(d, { recursive: true }); }

    const zip = join(work, 'package.zip');
    const r = await this.#fetch(`${this.#o.releases}/download/v${release.version}/${release.file}`, 30 * 60_000);
    if (!r.ok || !r.body) throw new Error(t('{host} returned HTTP {status}.', { host: 'GitHub', status: String(r.status) }));
    const hash = createHash('sha256');
    let size = 0;
    await pipeline(Readable.fromWeb(r.body as never), async function* (chunks: AsyncIterable<Uint8Array>) {
      for await (const c of chunks) {
        size += c.length;
        if (size > release.size) throw new Error(t('The download is larger than it should be.'));
        hash.update(c);
        yield c;
      }
    }, createWriteStream(zip));
    if (size !== release.size || hash.digest('hex') !== release.sha256) throw new Error(t('The download is damaged.'));

    this.#phase = 'installing';
    await promisify(execFile)(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-x', '-f', zip, '-C', next], { windowsHide: true });
    rmSync(zip);
    if (this.#read<{ version: string }>(join(next, 'package.json'))?.version !== release.version) throw new Error(t('The package holds another version.'));

    // A program cannot replace the folder it runs from, so the swap runs from a third place.
    copyFileSync(join(next, 'node.exe'), join(work, 'node.exe'));
    for (const f of ['swap.ts', 'instance.ts']) copyFileSync(join(next, 'src', 'server', f), join(work, f));
    writeFileSync(join(work, 'package.json'), '{"type":"module"}');
    const job: SwapJob = { home: this.#home, dataDir: this.#o.dataDir, from: this.#o.version, to: release.version };
    (this.#o.startSwap ?? startSwap)(job, () => {
      // Still here, so the swap ended without stopping this process.
      this.#phase = 'idle';
      this.#fail(t('The update was not installed.'), new Error(t('See {file}.', { file: join(this.#home, 'update.log') })));
    });
  }
}

function startSwap(job: SwapJob, onExit: () => void) {
  const work = join(job.home, 'update');
  const log = openSync(join(job.home, 'update.log'), 'w');
  const child = spawn(join(work, 'node.exe'), [join(work, 'swap.ts'), JSON.stringify(job)], { cwd: job.home, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
  child.on('error', onExit);
  child.on('exit', onExit);
  child.unref();
}

export const readPublicKey = (root: string) => {
  const file = join(root, 'src', 'server', 'release-key.pem');
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
};
