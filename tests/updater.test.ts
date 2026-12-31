import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isNewer, publicKeyOf, readRelease, signRelease, type Release } from '../src/server/release.ts';
import { Updater } from '../src/server/updater.ts';

const { privateKey } = generateKeyPairSync('ed25519');
const publicKey = publicKeyOf(privateKey);
const release: Release = { version: '0.10.0', file: 'app.zip', size: 4, sha256: 'a'.repeat(64), notes: 'New things' };

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'longshelf-ü-')); mkdirSync(join(home, 'data')); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

function make(files: Record<string, string>, options: Partial<ConstructorParameters<typeof Updater>[0]> = {}) {
  const asked: string[] = [];
  const updater = new Updater({
    root: join(home, 'app'), dataDir: join(home, 'data'), version: '0.9.0', releases: 'https://r', publicKey, installed: true,
    fetch: (async (url: string) => { asked.push(url); const f = files[url.replace('https://r/', '')]; return new Response(f ?? 'no', { status: f === undefined ? 404 : 200 }); }) as unknown as typeof fetch,
    startSwap: () => { throw new Error('must not swap'); },
    ...options,
  });
  return { updater, asked };
}
const published = (r: Release, key = privateKey) => {
  const { manifest, signature } = signRelease(r, key);
  return { 'latest/download/release.json': manifest, 'latest/download/release.json.sig': signature };
};
const settled = (u: Updater) => expect.poll(() => u.status().phase).toBe('idle');

describe('release signature', () => {
  it('accepts only the exact signed text and the right key', () => {
    const { manifest, signature } = signRelease(release, privateKey);
    expect(readRelease(manifest, signature, publicKey)).toEqual(release);
    expect(() => readRelease(manifest.replace('0.10.0', '0.11.0'), signature, publicKey)).toThrow('not signed');
    expect(() => readRelease(manifest, '', publicKey)).toThrow('not signed');
    expect(() => readRelease(manifest, signature, publicKeyOf(generateKeyPairSync('ed25519').privateKey))).toThrow('not signed');
    expect(() => signRelease({ ...release, file: '../x.zip' }, privateKey)).toThrow();
  });
  it('compares versions as numbers', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('0.9.0', '0.9.0')).toBe(false);
    expect(isNewer('0.9.9', '1.0.0')).toBe(false);
  });
});

describe('updater', () => {
  it('offers a newer signed release, and never an older or badly signed one', async () => {
    const { updater } = make(published(release));
    await updater.check();
    expect(updater.status()).toMatchObject({ available: { version: '0.10.0', notes: 'New things' }, error: null, phase: 'idle' });

    const older = make(published({ ...release, version: '0.8.0' })).updater;
    await older.check();
    expect(older.status()).toMatchObject({ available: null, error: null });

    const forged = make(published(release, generateKeyPairSync('ed25519').privateKey)).updater;
    await forged.check();
    expect(forged.status().available).toBeNull();
    expect(forged.status().error).toContain('not signed');
  });

  it('treats a missing release as up to date, and says when GitHub is out of reach', async () => {
    const none = make({}).updater;
    await none.check();
    expect(none.status()).toMatchObject({ available: null, error: null });
    const offline = make({}, { fetch: (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch }).updater;
    await offline.check();
    expect(offline.status().error).toBe('Could not check for updates. GitHub could not be reached.');
  });

  it('does nothing without a key or an installation', async () => {
    for (const o of [{ publicKey: undefined }, { installed: false }]) {
      const { updater, asked } = make(published(release), o);
      await updater.check();
      expect(asked).toEqual([]);
      expect(updater.status().supported).toBe(false);
      expect(() => updater.install('0.10.0')).toThrow('cannot update itself');
    }
  });

  it('installs only the version the user saw, and refuses a package that was changed', async () => {
    const { updater, asked } = make({ ...published(release), 'download/v0.10.0/app.zip': 'evil' });
    expect(() => updater.install('0.10.0')).toThrow('no longer the latest');
    await updater.check();
    expect(() => updater.install('0.11.0')).toThrow('no longer the latest');
    updater.install('0.10.0');
    expect(() => updater.install('0.10.0')).toThrow('already in progress');
    await settled(updater);
    expect(asked.at(-1)).toBe('https://r/download/v0.10.0/app.zip');
    expect(updater.status().error).toContain('The download is damaged.');
    const big = make({ ...published(release), 'download/v0.10.0/app.zip': 'far too long' }).updater;
    await big.check();
    big.install('0.10.0');
    await settled(big);
    expect(big.status().error).toContain('larger than it should be');
  });

  it('counts as installing until the swap that started it has ended, unless that was cut off', () => {
    const { updater } = make({});
    const mark = join(home, 'update', 'active');
    mkdirSync(join(home, 'update'));
    writeFileSync(mark, '');
    expect(updater.status().phase).toBe('installing');
    utimesSync(mark, new Date(0), new Date(0));
    expect(updater.status().phase).toBe('idle');
  });

  it('remembers the daily check setting and the last result', () => {
    make({}).updater.setAuto(false);
    writeFileSync(join(home, 'data', 'update-result.json'), JSON.stringify({ ok: true, from: '0.8.0', to: '0.9.0', error: null }));
    const { updater } = make({});
    expect(updater.status()).toMatchObject({ auto: false, result: { ok: true, to: '0.9.0' } });
    updater.dismissResult();
    expect(updater.status().result).toBeNull();
    expect(existsSync(join(home, 'data', 'updates.json'))).toBe(true);
  });
});
