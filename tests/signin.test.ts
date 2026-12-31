import { describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { AuthError } from '../src/connectors/http.ts';
import { connectorFor } from '../src/connectors/index.ts';
import type { SignInPage } from '../src/connectors/types.ts';
import { findBrowser, privateFlag } from '../src/server/browser.ts';
import { SignIn } from '../src/server/signin.ts';
import type { Platform } from '../src/shared/types.ts';

const page = (url: string, p: { text?: string; html?: string; cookies?: Record<string, string> } = {}): SignInPage => ({
  url: new URL(url), text: async () => p.text ?? '', html: async () => p.html ?? '',
  cookies: async () => Object.entries(p.cookies ?? {}).map(([name, value]) => ({ name, value })),
});
const read = (p: Platform, x: SignInPage) => connectorFor(p)!.browser!.read(x);
const CODE = 'ab12'.repeat(8);
const GOG = 'https://embed.gog.com/on_login_success?origin=client&code=abcdefghijklmnopqrstuvwxyz';
const LIBRARY = 'https://www.humblebundle.com/home/library';

describe('what is read from each store', () => {
  it('gog: the code in the final address', async () => {
    expect(await read('gog', page(GOG))).toEqual({ code: GOG });
    expect(await read('gog', page('https://login.gog.com/auth?code=abc'))).toBeUndefined();
  });
  it('epic: the code on the final page, not an empty one', async () => {
    const url = 'https://www.epicgames.com/id/api/redirect?clientId=x&responseType=code';
    expect(await read('epic', page(url, { text: `{"redirectUrl":"x","authorizationCode":"${CODE}"}` }))).toEqual({ code: CODE });
    expect(await read('epic', page(url, { text: '{"authorizationCode":null}' }))).toBeUndefined();
  });
  it('steam: the key and the account, once a key exists', async () => {
    const url = 'https://steamcommunity.com/dev/apikey';
    const html = '<script>g_steamID = "76561197960287930";</script>';
    expect(await read('steam', page(url, { text: `Chave: ${'0A'.repeat(16)}\nNome`, html }))).toEqual({ apiKey: '0A'.repeat(16), profile: '76561197960287930' });
    expect(await read('steam', page(url, { text: 'Register a key', html }))).toBeUndefined();
  });
  it('humble: only the session cookie', async () => {
    expect(await read('humble', page(LIBRARY, { cookies: { other: '1', ory_session_abc: 'v' } }))).toEqual({ cookie: 'ory_session_abc=v' });
    expect(await read('humble', page(LIBRARY, { cookies: { other: '1' } }))).toBeUndefined();
  });
  it.each(['gog', 'epic', 'steam', 'humble'] as const)('%s: reads nothing on another site', async (p) => {
    const spy = vi.fn(async () => '');
    for (const path of ['/on_login_success?code=abc', '/id/api/redirect', '/dev/apikey', '/home/library']) {
      expect(await read(p, { url: new URL(`https://evil.test${path}`), text: spy, html: spy, cookies: async () => { await spy(); return []; } })).toBeUndefined();
    }
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('sign-in window', () => {
  function setup(rounds: (SignInPage[] | null)[], connect = vi.fn(async (): Promise<unknown> => 'id'), limit = 2000) {
    const close = vi.fn(async () => {});
    let i = 0;
    const open = vi.fn(async () => ({ close, pages: async () => rounds[Math.min(i++, rounds.length - 1)]! }));
    const signIn = new SignIn({ find: connectorFor, connect, open, every: 1, limit });
    const end = () => vi.waitFor(() => { const s = signIn.status('u')!; expect(['done', 'failed']).toContain(s.phase); return s; });
    return { signIn, connect, open, close, end };
  }

  it('waits for the final page, closes the window and connects with the chosen options', async () => {
    const t = setup([[page('https://login.gog.com/auth')], [page(GOG)]]);
    expect(await t.signIn.start('u', 'gog', { extra: 'true' })).toMatchObject({ phase: 'waiting' });
    expect(await t.end()).toMatchObject({ phase: 'done', error: null });
    expect(t.connect).toHaveBeenCalledExactlyOnceWith('u', 'gog', { extra: 'true', code: GOG });
    expect(t.close).toHaveBeenCalledOnce();
  });
  it('says so when the user closes the window', async () => {
    const t = setup([[page('https://login.gog.com/auth')], null]);
    await t.signIn.start('u', 'gog', {});
    expect((await t.end()).error).toMatch(/closed before GOG/);
    expect(t.connect).not.toHaveBeenCalled();
  });
  it('reports a refused code and does not try it twice', async () => {
    const t = setup([[page(GOG)]], vi.fn(async () => { throw new AuthError('No.'); }));
    await t.signIn.start('u', 'gog', {});
    expect(await t.end()).toMatchObject({ phase: 'failed', error: 'No.' });
    expect(t.connect).toHaveBeenCalledOnce();
  });
  it('humble: keeps waiting while a two-factor code is missing, then tries the same cookie again', async () => {
    const library = page(LIBRARY, { cookies: { ory_session_a: 'v' } });
    const connect = vi.fn(async (): Promise<unknown> => 'id').mockRejectedValueOnce(new AuthError('Two-factor.'));
    const t = setup([[library], [library], [page('https://auth.humblebundle.com/login')], [library]], connect);
    await t.signIn.start('u', 'humble', {});
    expect((await t.end()).phase).toBe('done');
    expect(connect).toHaveBeenCalledTimes(2);
  });
  it('gives up after a while, and can be cancelled', async () => {
    const slow = setup([[page('https://login.gog.com/auth')]], undefined, 20);
    await slow.signIn.start('u', 'gog', {});
    expect((await slow.end()).error).toMatch(/too long/);
    const t = setup([[page('https://login.gog.com/auth')]]);
    await t.signIn.start('u', 'gog', {});
    await t.signIn.cancel('someone else');
    expect(t.signIn.status('u')).not.toBeNull();
    await t.signIn.cancel('u');
    expect(t.signIn.status('u')).toBeNull();
    expect(t.close.mock.calls.length).toBe(t.open.mock.calls.length);
  });
  it('replaces an unfinished sign-in, and hides it from other users', async () => {
    const t = setup([[page('https://login.gog.com/auth')]]);
    await t.signIn.start('u', 'gog', {});
    await t.signIn.start('u', 'epic', {});
    expect(t.signIn.status('u')).toMatchObject({ platform: 'epic', phase: 'waiting' });
    expect(t.signIn.status('other')).toBeNull();
    await t.signIn.cancel();
  });
  it('refuses platforms without a sign-in window, and computers without a browser', async () => {
    await expect(setup([null]).signIn.start('u', 'itch', {})).rejects.toThrow(/by hand/);
    const none = new SignIn({ find: connectorFor, connect: async () => {}, available: () => false, open: async () => { throw new Error('opened'); } });
    expect(none.available).toBe(false);
    await expect(none.start('u', 'gog', {})).rejects.toThrow(/needs Chrome or Edge/);
  });
});

describe('browsers', () => {
  const env = { ProgramFiles: 'P', 'ProgramFiles(x86)': 'X', LOCALAPPDATA: 'L' };
  it('prefers Chrome, and reports when there is none', () => {
    expect(findBrowser('win32', env, () => true)).toBe(join('P', 'Google/Chrome/Application/chrome.exe'));
    expect(findBrowser('win32', env, () => false)).toBeUndefined();
    expect(findBrowser('linux', { PATH: '/usr/bin' }, () => false)).toBeUndefined();
  });
  it.each([
    ['X', 'Microsoft/Edge/Application/msedge.exe', '--inprivate'],
    ['P', 'BraveSoftware/Brave-Browser/Application/brave.exe', '--incognito'],
    ['L', 'Vivaldi/Application/vivaldi.exe', '--incognito'],
    ['L', 'Programs/Opera/opera.exe', '--private'],
    ['L', 'Programs/Opera GX/opera.exe', '--private'],
    ['L', 'Chromium/Application/chrome.exe', '--incognito'],
  ])('finds %s/%s and opens it with %s', (dir, path, flag) => {
    const exe = join(dir, path);
    expect(findBrowser('win32', env, (p) => p === exe)).toBe(exe);
    expect(privateFlag(exe)).toBe(flag);
  });
});
