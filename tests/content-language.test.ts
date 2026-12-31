import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ControlledSignIn } from '../src/connectors/types.ts';
import { epic } from '../src/connectors/epic.ts';
import { gog } from '../src/connectors/gog.ts';
import { steam } from '../src/connectors/steam.ts';
import type { Connector, LibraryItem } from '../src/connectors/types.ts';
import { openDb, type Db } from '../src/server/db.ts';
import { getLibrary, updateGames } from '../src/server/library.ts';
import { tagLabels } from '../src/server/metadata.ts';
import { users } from '../src/server/schema.ts';
import { SyncService } from '../src/server/sync.ts';
import { Vault } from '../src/server/crypto.ts';
import { context, fakeHttp } from './helpers.ts';

describe('the language of a store account', () => {
  it('steam: comes from the page read at sign-in and is kept with the login', async () => {
    const html = '<html class="x" lang="pt-br"><script>g_steamID = "76561197960287930";</script>';
    const input = await (steam.browser as ControlledSignIn).read({ url: new URL('https://steamcommunity.com/dev/apikey'), text: async () => `Key: ${'A'.repeat(32)}`, html: async () => html });
    expect(input).toMatchObject({ language: 'pt-br' });
  });

  it('epic: gets names in that language next to the English ones, and survives a failure', async () => {
    const { http } = fakeHttp(({ url }) => {
      if (url.pathname.endsWith('/oauth/verify')) return { body: { account_id: 'me' } };
      if (url.pathname.endsWith('/public/account/me')) return { body: { preferredLanguage: 'pt-BR' } };
      if (url.pathname.endsWith('/library/api/public/items')) return { body: { records: ['a', 'b'].map((n) => ({ appName: n, namespace: 'n', catalogItemId: n })), responseMetadata: {} } };
      const id = url.searchParams.get('id')!;
      const pt = url.searchParams.get('locale') === 'pt-BR';
      if (pt && id === 'b') return { status: 404, body: {} };
      return { body: { [id]: { title: pt ? 'Jogo' : `Game ${id}`, categories: [{ path: 'applications' }] } } };
    });
    const r = await epic.fetchLibrary({ accessToken: 'a', refreshToken: 'r', expiresAt: 9e15 }, context(http).ctx);
    expect(r.language).toBe('pt-BR');
    expect(r.items.map((i) => [i.title, i.local?.title])).toEqual([['Game a', 'Jogo'], ['Game b', undefined]]);
  });

  it('gog: is read from the account, and its absence stops nothing', async () => {
    const games = (more: (path: string) => object | undefined) => fakeHttp(({ url }) => (url.pathname.includes('getFilteredProducts') ? { body: { totalPages: 1, products: [{ id: 1, title: 'G' }] } } : more(url.pathname) as never)).http;
    const login = { accessToken: 'A', refreshToken: 'R', expiresAt: 9e15 };
    expect((await gog.fetchLibrary(login, context(games(() => ({ body: { preferredLanguage: { code: 'br' } } }))).ctx)).language).toBe('pt-BR');
    expect(await gog.fetchLibrary(login, context(games(() => undefined)).ctx)).toMatchObject({ language: undefined, items: [{ title: 'G' }] });
  });
});

describe('a library with a Brazilian Steam account', () => {
  let db: Db;
  let close: () => Promise<void>;
  let language: string | undefined = 'pt-BR';
  let sync: SyncService;
  const connector: Connector = {
    platform: 'steam', access: 'official', accessNote: '', steps: [], fields: [],
    authorize: async () => ({ credentials: {}, accountId: 'a', accountName: 'me' }),
    fetchLibrary: async () => ({ items: [{ externalId: '1', title: 'Tale' }, { externalId: '2', title: 'Other' }] satisfies LibraryItem[], complete: true, warnings: [], language }),
  };
  beforeAll(async () => {
    ({ db, close } = await openDb({}));
    await db.insert(users).values({ id: 'u', name: 'me' });
    const { http } = fakeHttp(({ url }) => {
      if (url.pathname.includes('GetTagList')) return { body: { response: { tags: [{ tagid: 1, name: url.searchParams.get('language') === 'brazilian' ? 'Ação' : 'Action' }] } } };
      if (!url.pathname.includes('GetItems')) return undefined;
      const q = JSON.parse(url.searchParams.get('input_json')!);
      const pt = q.context.language === 'brazilian';
      return { body: { response: { store_items: q.ids.map((i: { appid: number }) => ({ success: 1, type: 0, appid: i.appid, name: i.appid === 1 ? (pt ? 'Conto' : 'Tale') : 'Other', tagids: [1], basic_info: { short_description: pt ? 'Resumo' : 'Summary' } })) } } };
    });
    sync = new SyncService(db, new Vault('ab'.repeat(32)), http, () => connector);
    sync.coverDelay = 0;
    const id = await sync.connect('u', 'steam', {});
    await sync.wait(id);
    await sync.waitForMetadata('u');
  }, 30_000);
  afterAll(() => close());
  const tale = async (o?: { original: boolean }) => (await getLibrary(db, 'u', o)).find((g) => ['Tale', 'Conto'].includes(g.copies[0]!.title))!;

  it('shows the store\'s title, summary and tag names', async () => {
    expect(await tale()).toMatchObject({ title: 'Conto', summary: 'Resumo' });
    expect((await tale()).tags.map((x) => x.name)).toEqual(['Action']);
    expect((await tagLabels(db, 'u')).action).toBe('Ação');
  });
  it('keeps the English title for files that are read back in', async () => {
    expect((await tale({ original: true })).title).toBe('Tale');
  });
  it('keeps a title the user typed', async () => {
    const g = await tale();
    await updateGames(db, 'u', [g.id], { title: 'Mine' });
    expect((await getLibrary(db, 'u')).find((x) => x.id === g.id)!.title).toBe('Mine');
  });
  it('goes back to English when the account does', async () => {
    language = 'en';
    const [conn] = (await sync.list('u') as { id: string }[]);
    await sync.start('u', conn!.id);
    await sync.wait(conn!.id);
    await sync.waitForMetadata('u');
    expect((await getLibrary(db, 'u')).every((g) => g.summary === 'Summary')).toBe(true);
    expect(await tagLabels(db, 'u')).not.toHaveProperty('action');
  });
});
