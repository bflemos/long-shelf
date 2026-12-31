import { describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { AuthError } from '../src/connectors/http.ts';
import { connectorFor } from '../src/connectors/index.ts';
import type { ControlledSignIn, Cookie, SignInPage } from '../src/connectors/types.ts';
import { findBrowser, privateFlag } from '../src/server/browser.ts';
import { SignIn } from '../src/server/signin.ts';
import type { Platform } from '../src/shared/types.ts';

const page = (url: string, p: { text?: string; html?: string } = {}): SignInPage => ({
  url: new URL(url), text: async () => p.text ?? '', html: async () => p.html ?? '',
});
const read = (p: Platform, x: SignInPage) => (connectorFor(p)!.browser as ControlledSignIn).read(x);
const KEY = '0A'.repeat(16);
const KEY_PAGE = 'https://steamcommunity.com/dev/apikey';
const HTML = '<script>g_steamID = "76561197960287930";</script>';
const DONE = page(KEY_PAGE, { text: `Chave: ${KEY}\nNome`, html: HTML });
const LOGIN = page('https://steamcommunity.com/login/home');

describe('what is read from the page', () => {
  it('steam: the key and the account, once a key exists', async () => {
    expect(await read('steam', DONE)).toEqual({ apiKey: KEY, profile: '76561197960287930' });
    expect(await read('steam', page(KEY_PAGE, { text: 'Register a key', html: HTML }))).toBeUndefined();
  });
  it('nothing is read on another site', async () => {
    const spy = vi.fn(async () => '');
    expect(await read('steam', { url: new URL('https://evil.test/dev/apikey'), text: spy, html: spy })).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });
  it.each(['epic', 'gog'] as const)('%s has no window, because it refuses one', (p) => {
    expect(connectorFor(p)!.browser).toBeUndefined();
  });
});

describe('sign-in window', () => {
  function setup(rounds: (SignInPage[] | null)[], connect = vi.fn(async (): Promise<unknown> => 'id'), limit = 2000) {
    const close = vi.fn(async () => {});
    let i = 0;
    const open = vi.fn(async () => ({ close, pages: async () => rounds[Math.min(i++, rounds.length - 1)]! }));
    const signIn = new SignIn({ find: connectorFor, connect, open, openOrdinary: () => { throw new Error('ordinary'); }, every: 1, limit });
    const end = () => vi.waitFor(() => { const s = signIn.status('u')!; expect(['done', 'failed']).toContain(s.phase); return s; });
    return { signIn, connect, open, close, end };
  }

  it('waits for the final page, closes the window and connects with the chosen options', async () => {
    const t = setup([[LOGIN], [DONE]]);
    expect(await t.signIn.start('u', 'steam', { extra: 'true' })).toMatchObject({ phase: 'waiting' });
    expect(await t.end()).toMatchObject({ phase: 'done', error: null });
    expect(t.connect).toHaveBeenCalledExactlyOnceWith('u', 'steam', { extra: 'true', apiKey: KEY, profile: '76561197960287930' });
    expect(t.close).toHaveBeenCalledOnce();
  });
  it('says so when the user closes the window', async () => {
    const t = setup([[LOGIN], null]);
    await t.signIn.start('u', 'steam', {});
    expect((await t.end()).error).toMatch(/closed before Steam/);
    expect(t.connect).not.toHaveBeenCalled();
  });
  it('reports a refused code and does not try it twice', async () => {
    const t = setup([[DONE]], vi.fn(async () => { throw new AuthError('No.'); }));
    await t.signIn.start('u', 'steam', {});
    expect(await t.end()).toMatchObject({ phase: 'failed', error: 'No.' });
    expect(t.connect).toHaveBeenCalledOnce();
  });
  it('waits while Steam has no key yet', async () => {
    const t = setup([[page(KEY_PAGE, { text: 'Register a key', html: HTML })], [DONE]]);
    await t.signIn.start('u', 'steam', {});
    expect((await t.end()).phase).toBe('done');
    expect(t.connect).toHaveBeenCalledOnce();
  });
  it('gives up after a while, and can be cancelled', async () => {
    const slow = setup([[LOGIN]], undefined, 20);
    await slow.signIn.start('u', 'steam', {});
    expect((await slow.end()).error).toMatch(/too long/);
    const t = setup([[LOGIN]]);
    await t.signIn.start('u', 'steam', {});
    await t.signIn.cancel('someone else');
    expect(t.signIn.status('u')).not.toBeNull();
    await t.signIn.cancel('u');
    expect(t.signIn.status('u')).toBeNull();
    expect(t.close.mock.calls.length).toBe(t.open.mock.calls.length);
  });
  it('replaces an unfinished sign-in, and hides it from other users', async () => {
    const t = setup([[LOGIN]]);
    const first = await t.signIn.start('u', 'steam', {});
    const second = await t.signIn.start('u', 'steam', {});
    expect(second.id).not.toBe(first.id);
    expect(t.signIn.status('u')).toMatchObject({ id: second.id, phase: 'waiting' });
    expect(t.signIn.status('other')).toBeNull();
    await t.signIn.cancel();
  });
  it('refuses platforms without a sign-in window, and computers without a browser', async () => {
    await expect(setup([null]).signIn.start('u', 'itch', {})).rejects.toThrow(/by hand/);
    const none = new SignIn({ find: connectorFor, connect: async () => {}, available: () => false, open: async () => { throw new Error('opened'); }, openOrdinary: () => { throw new Error('opened'); } });
    expect(none.available).toBe(false);
    await expect(none.start('u', 'steam', {})).rejects.toThrow(/needs Chrome or Edge/);
  });
});

describe('ordinary window', () => {
  function setup(cookies: Cookie[], closesAfter = 3, connect = vi.fn(async (): Promise<unknown> => 'id'), limit = 2000) {
    let asked = 0;
    const window = { closed: () => ++asked > closesAfter, cookies: vi.fn(async (_url: string) => cookies), close: vi.fn(async () => {}) };
    const signIn = new SignIn({ find: connectorFor, connect, open: async () => { throw new Error('controlled'); }, openOrdinary: () => window, every: 1, limit });
    const end = () => vi.waitFor(() => { const s = signIn.status('u')!; expect(['done', 'failed']).toContain(s.phase); return s; });
    return { signIn, connect, window, end };
  }

  it('humble: takes only the session cookie, after the user closed the window', async () => {
    const t = setup([{ name: 'other', value: '1' }, { name: 'ory_session_abc', value: 'v' }]);
    await t.signIn.start('u', 'humble', { includeRevealed: 'true' });
    expect(t.window.cookies).not.toHaveBeenCalled();
    expect(await t.end()).toMatchObject({ phase: 'done', error: null });
    expect(t.window.cookies).toHaveBeenCalledExactlyOnceWith('https://www.humblebundle.com/home/library');
    expect(t.connect).toHaveBeenCalledExactlyOnceWith('u', 'humble', { includeRevealed: 'true', cookie: 'ory_session_abc=v' });
    expect(t.window.close).toHaveBeenCalledOnce();
  });
  it('says so when there is no login, or Humble refuses it', async () => {
    const none = setup([{ name: 'other', value: '1' }]);
    await none.signIn.start('u', 'humble', {});
    expect((await none.end()).error).toMatch(/No Humble login was found/);
    expect(none.connect).not.toHaveBeenCalled();
    const refused = setup([{ name: 'ory_session_abc', value: 'v' }], 1, vi.fn(async () => { throw new AuthError('Two-factor.'); }));
    await refused.signIn.start('u', 'humble', {});
    expect((await refused.end()).error).toBe('Two-factor.');
    expect(refused.window.close).toHaveBeenCalledOnce();
  });
  it('closes the window when cancelled or left open too long, without reading it', async () => {
    const slow = setup([], Infinity, undefined, 20);
    await slow.signIn.start('u', 'humble', {});
    expect((await slow.end()).error).toMatch(/too long/);
    const t = setup([], Infinity);
    await t.signIn.start('u', 'humble', {});
    await t.signIn.cancel('u');
    expect(slow.window.close).toHaveBeenCalledOnce();
    for (const w of [slow.window, t.window]) expect(w.cookies).not.toHaveBeenCalled();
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
