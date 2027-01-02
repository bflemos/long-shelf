import { describe, expect, it } from 'vitest';
import { AuthError, UpstreamError } from '../src/connectors/http.ts';
import { steam } from '../src/connectors/steam.ts';
import { gog } from '../src/connectors/gog.ts';
import { epic } from '../src/connectors/epic.ts';
import { flightFromHtml, humble, parseCookie, parseFlight } from '../src/connectors/humble.ts';
import { itch } from '../src/connectors/itch.ts';
import { context, fakeHttp } from './helpers.ts';

const KEY = 'a'.repeat(32);

describe('http', () => {
  it('retries network errors and 5xx, and never puts the URL in the message', async () => {
    let n = 0;
    const { http } = fakeHttp(() => (n++ === 0 ? new Error('ENOTFOUND') : n === 2 ? { status: 503 } : { body: { ok: 1 } }));
    expect(await http.json('https://x.test/a')).toEqual({ ok: 1 });
    const down = fakeHttp(() => new Error('boom')).http;
    await expect(down.json(`https://x.test/?key=${KEY}`)).rejects.toThrow(/^Could not reach x\.test\. (?!.*aaaa)/);
  });
  it('does not repeat a POST', async () => {
    const { http, calls } = fakeHttp(() => ({ status: 503 }));
    await expect(http.json('https://x.test/', { method: 'POST', form: {} })).rejects.toThrow(UpstreamError);
    expect(calls).toHaveLength(1);
  });
});

describe('steam', () => {
  it.each([['76561197960287930', '76561197960287930'], ['https://steamcommunity.com/profiles/76561197960287930/', '76561197960287930'], ['https://steamcommunity.com/id/gabe/', '76561190000000001'], ['gabe', '76561190000000001']])('accepts %s', async (profile, id) => {
    const { http } = fakeHttp(({ url }) => url.pathname.includes('Vanity') ? { body: { response: { success: 1, steamid: '76561190000000001' } } } : { body: { response: { players: [{ personaname: 'Gabe' }] } } });
    expect((await steam.authorize({ apiKey: KEY, profile }, http)).accountId).toBe(id);
  });
  it('reads games', async () => {
    const { http } = fakeHttp(() => ({ body: { response: { game_count: 1, games: [{ appid: 620, name: 'Portal 2', playtime_forever: 90, rtime_last_played: 1700000000 }] } } }));
    const r = await steam.fetchLibrary({ apiKey: KEY, steamId: '1' }, context(http).ctx);
    expect(r.items[0]).toMatchObject({ externalId: '620', title: 'Portal 2', playtimeMin: 90, lastPlayedAt: new Date(1700000000000) });
  });
  it('explains a private profile instead of returning zero games', async () => {
    const { http } = fakeHttp(() => ({ body: { response: {} } }));
    await expect(steam.fetchLibrary({ apiKey: KEY, steamId: '1' }, context(http).ctx)).rejects.toThrow(/Game details to Public/);
  });
  it('reports a bad key as a login problem', async () => {
    const { http } = fakeHttp(() => ({ status: 401, body: '<html>' }));
    await expect(steam.authorize({ apiKey: KEY, profile: '76561197960287930' }, http)).rejects.toThrow(AuthError);
  });
});

describe('gog', () => {
  const tokens = { access_token: 'A2', refresh_token: 'R2', expires_in: 3600, user_id: '9' };
  it('takes the code from the pasted address', async () => {
    const { http, calls } = fakeHttp(({ url }) => ({ body: url.host === 'auth.gog.com' ? tokens : { username: 'me' } }));
    const r = await gog.authorize({ code: 'https://embed.gog.com/on_login_success?origin=client&code=abcDEF-_123456789012345&x=1' }, http);
    expect(r).toMatchObject({ accountId: '9', accountName: 'me', credentials: { refreshToken: 'R2' } });
    expect(calls[0]!.url.searchParams.get('code')).toBe('abcDEF-_123456789012345');
  });
  it('stores the rotated token before reading, then reads all pages', async () => {
    const { http, calls } = fakeHttp(({ url }) => url.host === 'auth.gog.com' ? { body: tokens } : { body: { totalPages: 2, products: [{ id: Number(url.searchParams.get('page')), title: `G${url.searchParams.get('page')}`, url: '/game/g', isGame: true }] } });
    const { ctx, saved } = context(http);
    const r = await gog.fetchLibrary({ accessToken: 'A1', refreshToken: 'R1', expiresAt: 0 }, ctx);
    expect(saved).toHaveLength(1);
    expect(r.items.map((i) => i.title)).toEqual(['G1', 'G2']);
    expect((calls[1]!.init.headers as any).authorization).toBe('Bearer A2');
  });
  it('treats a redirect to the login page as an expired login', async () => {
    const { http } = fakeHttp(() => ({ status: 302, headers: { location: 'https://www.gog.com/##openlogin' } }));
    await expect(gog.fetchLibrary({ accessToken: 'A', refreshToken: 'R', expiresAt: 9e15 }, context(http).ctx)).rejects.toThrow(AuthError);
  });
});

describe('epic', () => {
  const code = '0123456789abcdef0123456789abcdef';
  it.each([code, `{"redirectUrl":"https://x/?code=f","authorizationCode":"${code}","exchangeCode":null,"sid":null}`, `redirectUrl: "https://x"\nauthorizationCode: "${code}"\nsid: null`, `authorizationCode\t"${code}"`])('finds the code in %s', async (text) => {
    const { http, calls } = fakeHttp(() => ({ body: { access_token: 'a', refresh_token: 'r', expires_at: '2099-01-01T00:00:00Z', account_id: 'id', displayName: 'Me' } }));
    expect((await epic.authorize({ code: text }, http)).accountName).toBe('Me');
    expect(calls[0]!.form.get('code')).toBe(code);
  });
  it('pages, drops engine assets and DLC, and survives a missing catalog entry', async () => {
    const rec = (appName: string, namespace = 'ns') => ({ appName, namespace, catalogItemId: `c-${appName}`, sandboxType: 'PUBLIC' });
    const { http } = fakeHttp(({ url }) => {
      if (url.pathname.endsWith('/library/api/public/items')) return { body: url.searchParams.get('cursor') ? { records: [rec('broken')], responseMetadata: {} } : { records: [rec('game'), rec('dlc'), rec('ue', 'ue')], responseMetadata: { nextCursor: 'n' } } };
      const id = url.searchParams.get('id')!;
      if (id === 'c-broken') return { status: 404, body: {} };
      return { body: { [id]: { title: id, categories: [{ path: 'applications' }], mainGameItem: id === 'c-dlc' ? {} : undefined, developer: 'Dev', keyImages: [{ type: 'DieselGameBoxTall', url: 'https://img/x' }] } } };
    });
    const r = await epic.fetchLibrary({ accessToken: 'a', refreshToken: 'r', expiresAt: 9e15 }, context(http).ctx);
    expect(r.items.filter((i) => !i.meta?.excluded).map((i) => i.title)).toEqual(['c-game']);
    expect(r.unsure).toEqual(['broken']);
    expect(r.warnings).toHaveLength(1);
  });
  it('treats an empty or forbidden catalog answer as unknown, not as "not a game"', async () => {
    const { http } = fakeHttp(({ url }) => {
      if (url.pathname.endsWith('/library/api/public/items')) return { body: { records: ['a', 'b'].map((n) => ({ appName: n, namespace: 'n', catalogItemId: n })), responseMetadata: {} } };
      return url.searchParams.get('id') === 'a' ? { body: {} } : { status: 403, body: {} };
    });
    const r = await epic.fetchLibrary({ accessToken: 'a', refreshToken: 'r', expiresAt: 9e15 }, context(http).ctx);
    expect(r).toMatchObject({ items: [], unsure: ['a', 'b'] });
  });
  it('refreshes once when a token is rejected early, then gives up with a clear message', async () => {
    let dead = false;
    const { http, calls } = fakeHttp(({ url, init }) => {
      if (url.pathname.endsWith('/token')) return dead ? { status: 400, body: { errorCode: 'errors.com.epicgames.account.auth_token.invalid_refresh_token' } } : { body: { access_token: 'new', refresh_token: 'r2', expires_at: '2099-01-01T00:00:00Z' } };
      if (url.pathname.endsWith('/oauth/verify')) return { body: {} };
      return (init.headers as any).authorization === 'bearer new' ? { body: { records: [], responseMetadata: {} } } : { status: 401, body: {} };
    });
    const { ctx, saved } = context(http);
    await epic.fetchLibrary({ accessToken: 'old', refreshToken: 'r', expiresAt: 9e15 }, ctx);
    expect(saved).toHaveLength(1);
    expect(calls.filter((c) => !c.url.pathname.endsWith('/verify'))).toHaveLength(3);
    dead = true;
    await expect(epic.fetchLibrary({ accessToken: 'old', refreshToken: 'r', expiresAt: 0 }, ctx)).rejects.toThrow('Your Epic login has expired');
  });
});

describe('humble', () => {
  const chunk = (s: string) => `<script>self.__next_f.push([1,${JSON.stringify(s)}])</script>`;
  const bundle = {
    title: 'Bundle', choiceDate: '2024-05-01T00:00:00Z', entitlements: {
      downloads: [
        { type: 'download_drm_free', id: 'd1', title: 'FTL', downloads: [{ key: 'windows' }] },
        { type: 'download_drm_free', id: 'd2', title: 'A Book', downloads: [{ key: 'ebook' }] },
        { type: 'download_drm_free', id: 'd3', title: 'No Content' },
      ],
      keys: [{ title: 'XCOM 2 (Steam)' }, { title: 'Hades Steam Key', redemptionData: { keyFormatted: 'SECRET-KEY' } }],
    },
  };
  it('parses text rows by byte length, also across chunks', () => {
    const text = 'é\n2:{"fake":1}';
    const payload = `1:T${Buffer.byteLength(text).toString(16)},${text}3:{"real":2}\n`;
    const html = chunk(payload.slice(0, 9)) + chunk(payload.slice(9));
    expect(parseFlight(flightFromHtml(html))).toEqual([{ real: 2 }]);
  });
  it('lists games and unused keys, and never returns a key', async () => {
    const { http, calls } = fakeHttp(({ url }) => url.pathname === '/home/library' ? { body: '0:["$",{"bundleItems":[{"id":"b1","title":"Bundle"}]}]\n' } : { body: chunk(`5:${JSON.stringify(['$', { userLibraryItem: bundle }])}\n`) });
    const r = await humble.fetchLibrary({ cookie: 'ory_session_x=1', includeRevealed: false }, context(http).ctx);
    expect(r.items.map((i) => [i.title, i.kind ?? 'owned', i.category])).toEqual([['FTL', 'owned', undefined], ['A Book', 'owned', 'book'], ['XCOM 2', 'key', undefined]]);
    const all = await humble.fetchLibrary({ cookie: 'ory_session_x=1', includeRevealed: true }, context(http).ctx);
    expect(all.items.find((i) => i.title === 'Hades')!.kind).toBe('revealed');
    expect(JSON.stringify(all)).not.toContain('SECRET');
    expect((calls[0]!.init.headers as any).cookie).toBe('ory_session_x=1');
  });
  const site = (list: unknown[], pages: Record<string, unknown>) => fakeHttp(({ url }) => {
    if (url.pathname === '/home/library') return { body: `0:["$",{"bundleItems":${JSON.stringify(list)}}]\n` };
    const p = pages[url.pathname];
    return p ? { body: chunk(typeof p === 'string' ? p : `5:${JSON.stringify(p)}\n`) } : undefined;
  });
  const file = (name: string, platform: string) => ({ type: 'download_drm_free', id: name, title: name, downloads: [{ key: `${name}_${platform}`, platform }] });

  it('tells books, audio, video and software from games', async () => {
    const used = { redemptionData: { keyFormatted: 'SECRET' } };
    const page = (downloads: unknown[], keys: unknown[]) => ({ userLibraryItem: { entitlements: { downloads, keys } } });
    const { http } = site([{ id: 'g', title: 'Humble Indie Bundle 5' }, { id: 's', title: 'Humble Software Bundle: Make Things' }, { id: 'b', title: 'Humble Tech Book Bundle: Python' }], {
      '/home/library/g': page([file('Game', 'windows'), file('Game Soundtrack', 'audio'), file('Show', 'video'), file('Wallpapers', 'other')], [{ title: 'Used Game', ...used }, { title: 'Other Game' }]),
      '/home/library/s': page([file('Editor', 'mac'), file('Manual', 'ebook')], [{ title: 'Suite', ...used }]),
      '/home/library/b': page([file('Old Book', 'ebook'), file('New Book', 'other')], []),
    });
    const r = await humble.fetchLibrary({ cookie: 'ory_session_x=1', includeRevealed: false }, context(http).ctx);
    // The used game key stays out, as before. The used software key is listed: no other store shows it.
    expect(Object.fromEntries(r.items.map((i) => [i.title, i.category]))).toEqual({
      Game: undefined, 'Game Soundtrack': 'audio', Show: 'video', Wallpapers: 'other', 'Other Game': undefined, Editor: 'software', Manual: 'book', Suite: 'software', 'Old Book': 'book', 'New Book': 'book',
    });
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });
  it('reads old Choice months: their own address, shared values, and games that were not picked', async () => {
    const page = '7:{"id":"k1","title":"Picked","redemptionData":null}\n8:["$",{"items":["$7",{"id":"k2","title":"Missed","redemptionData":null}],"again":"$7"}]\n9:{"options":[{"entitlementId":"k1","eligible":true},{"entitlementId":"k2","eligible":false}],"self":"$9"}\n';
    const { http } = site([{ id: 'm1', title: 'January', itemType: 'entitlement-group', href: '/home/library/group/g9' }], { '/home/library/group/g9': page });
    const r = await humble.fetchLibrary({ cookie: 'ory_session_x=1', includeRevealed: false }, context(http).ctx);
    expect(r.items.map((i) => i.title)).toEqual(['Picked']);
    expect(r.complete).toBe(true);
  });
  it('lists a download once per bundle, whatever the order of reading', async () => {
    const page = (choiceDate: string) => ({ userLibraryItem: { choiceDate, entitlements: { downloads: [file('Game', 'windows'), file('Game', 'windows')], keys: [] } } });
    const pages = { '/home/library/new': page('2024-01-01T00:00:00Z'), '/home/library/old': page('2020-01-01T00:00:00Z') };
    for (const ids of [['new', 'old'], ['old', 'new']]) {
      const { http } = site(ids.map((id) => ({ id, title: `Bundle ${id}` })), pages);
      const r = await humble.fetchLibrary({ cookie: 'ory_session_x=1', includeRevealed: false }, context(http).ctx);
      expect(r.items.map((i) => [i.externalId, i.bundle, i.sameAs])).toEqual([['dl:Game', 'Bundle old', undefined], ['dl:Game@new', 'Bundle new', 'dl:Game']]);
    }
  });
  it('reads missing values and references through page elements, and reports lists it cannot read', async () => {
    const list = ['a', 'b', 'c'].map((id) => ({ id, title: id.toUpperCase() }));
    const entry = (title: string, downloads: unknown) => ({ type: 'download_drm_free', id: title, title, downloads });
    const { http } = site(list, {
      '/home/library/a': { userLibraryItem: { entitlements: { downloads: [entry('No Content', '$undefined'), file('Game', 'windows')], keys: [{ title: 'Unrevealed', redemptionData: { keyFormatted: '$undefined' } }] } } },
      '/home/library/b': `3:["$","div",null,{"files":[{"platform":"ebook"}]}]\n4:${JSON.stringify({ userLibraryItem: { entitlements: { downloads: [entry('Book', '$3:props:files')], keys: '$undefined' } } })}\n`,
      '/home/library/c': { userLibraryItem: { entitlements: { downloads: [entry('Lost', '$9:x')], keys: [] } } },
    });
    const r = await humble.fetchLibrary({ cookie: 'ory_session_x=1', includeRevealed: false }, context(http).ctx);
    expect(r.items.map((i) => [i.title, i.kind ?? 'owned', i.category]).sort()).toEqual([['Book', 'owned', 'book'], ['Game', 'owned', undefined], ['Unrevealed', 'key', undefined]]);
    expect(r.warnings).toEqual(['Could not read 1 of 3 bundles. Reason: its list of files has an unknown form ($9:x). Bundles: C']);
  });
  it('says why bundles could not be read, grouped by reason, without page content', async () => {
    const list = ['ok', 'gone', 'err', 'bare'].map((id) => ({ id, title: id.toUpperCase() }));
    const { http } = site(list, {
      '/home/library/ok': { userLibraryItem: { title: 'OK', entitlements: { downloads: [file('Game', 'windows')], keys: [] } } },
      '/home/library/err': '4:E{"digest":"12345"}\n',
      '/home/library/bare': '4:{"userLibraryItem":null,"note":"SECRET"}\n',
    });
    const r = await humble.fetchLibrary({ cookie: 'ory_session_x=1', includeRevealed: false }, context(http).ctx);
    expect(r.items.map((i) => i.title)).toEqual(['Game']);
    expect(r.complete).toBe(false);
    const text = r.warnings!.join('\n');
    expect(r.warnings).toHaveLength(3);
    expect(text).toMatch(/HTTP 404\. Bundles: GONE/);
    expect(text).toMatch(/reported an error \(12345\)\. Bundles: ERR/);
    expect(text).toMatch(/an empty library item \(1 KB\)\. Bundles: BARE/);
    expect(text).not.toContain('SECRET');
  });
  it('reads the guest page as an expired login', async () => {
    const guest = (status: number, body = '{}') => fakeHttp(({ url }) => url.hostname.startsWith('auth.') ? { status, body } : { body: '0:{"guest":true}\n' }).http;
    const connect = (http: any) => humble.authorize({ cookie: 'ory_session_x=1' }, http);
    await expect(connect(guest(401))).rejects.toThrow(/does not recognize/);
    await expect(connect(guest(403, '{"error":{"id":"session_aal2_required"}}'))).rejects.toThrow(/two-factor/);
    await expect(connect(guest(200))).rejects.toThrow(/needs an update/);
  });
  it('follows the _rsc redirect to the same page, and no other', async () => {
    const { http, calls } = fakeHttp(({ url }) => url.search ? { body: '0:{"bundleItems":[]}\n' } : { status: 307, headers: { location: '/home/library?_rsc' } });
    await expect(humble.authorize({ cookie: 'ory_session_x=1' }, http)).resolves.toMatchObject({ accountId: 'humble' });
    expect(calls).toHaveLength(2);
    const away = fakeHttp(({ url }) => url.hostname.startsWith('auth.') ? { status: 401, body: '{}' } : { status: 307, headers: { location: 'https://evil.example/home/library' } });
    await expect(humble.authorize({ cookie: 'ory_session_x=1' }, away.http)).rejects.toThrow(AuthError);
    expect(away.calls.some((c) => String(c.url).includes('evil'))).toBe(false);
  });
  it('finds the session cookie in a pasted header', () => {
    expect(parseCookie('Cookie: a=1; ory_session_ab12=zzz%3D; b=2')).toBe('ory_session_ab12=zzz%3D');
    for (const copied of [
      `curl 'https://www.humblebundle.com/home/library' -H 'accept: text/html' -b 'a=1; ory_session_ab12=zzz%3D; b=2' -H 'x: y'`,
      `curl 'https://www.humblebundle.com/home/library' -H 'cookie: a=1; ory_session_ab12=zzz%3D' --compressed`,
      'curl ^"https://www.humblebundle.com/home/library^" ^\r\n  -b ^"a=1; ory_session_ab12=zzz^%^3D^" ^\r\n  -H ^"x: y^"',
      '$session.Cookies.Add((New-Object System.Net.Cookie("ory_session_ab12", "zzz%3D", "/", ".humblebundle.com")))',
      'ory_session_ab12\tzzz%3D\t.humblebundle.com\t/',
      'ory_session_ab12:"zzz%3D"',
    ]) expect(parseCookie(copied)).toBe('ory_session_ab12=zzz%3D');
    expect(() => parseCookie('ory_session_ab12')).toThrow(AuthError);
    expect(() => parseCookie('zzz')).toThrow(AuthError);
  });
});

describe('itch', () => {
  it('pages, skips non-games and reads bundles only when asked', async () => {
    const game = (id: number, classification = 'game') => ({ id, title: `T${id}`, classification, url: `https://a.itch.io/${id}`, cover_url: 'https://img/c.png' });
    const { http } = fakeHttp(({ url }) => {
      const first = url.searchParams.get('page') === '1';
      if (url.pathname === '/profile/owned-keys') return { body: { owned_keys: first ? [{ game: game(1), created_at: '2020-01-01' }, { game: game(2, 'assets') }] : {} } };
      if (url.pathname === '/profile/owned-bundles') return { body: { bundle_keys: [{ bundle_id: 7 }] } };
      return { body: { bundle_games: first ? [{ game: game(1) }, { game: game(3) }] : [] } };
    });
    const ids = async (bundles: boolean) => (await itch.fetchLibrary({ apiKey: 'k', bundles }, context(http).ctx)).items.map((i) => i.externalId);
    expect(await ids(false)).toEqual(['1']);
    expect(await ids(true)).toEqual(['1', '3']);
  });
});
