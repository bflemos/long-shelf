import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Connector, LibraryItem } from '../src/connectors/types.ts';
import { AuthError } from '../src/connectors/http.ts';
import { createApp } from '../src/server/app.ts';
import { Vault } from '../src/server/crypto.ts';
import { openDb, type Db } from '../src/server/db.ts';
import { getLibrary, mergeGames, setCover, splitCopy, updateGames } from '../src/server/library.ts';
import { findOnSteam } from '../src/server/metadata.ts';
import { catalog, connections, syncRuns, users } from '../src/server/schema.ts';
import { SyncService } from '../src/server/sync.ts';
import type { Platform } from '../src/shared/types.ts';
import { fakeHttp } from './helpers.ts';

let db: Db;
let close: () => Promise<void>;
let libraries: Partial<Record<Platform, LibraryItem[] | Error>>;
let complete = true;
let sync: SyncService;
const lookups: string[] = [];
const U = 'local';
const vault = new Vault('ab'.repeat(32));
const item = (externalId: string, title: string, more: Partial<LibraryItem> = {}): LibraryItem => ({ externalId, title, ...more });

const fake = (platform: Platform): Connector => ({
  platform, access: 'official', accessNote: '', steps: [], fields: [],
  authorize: async (i) => ({ credentials: { token: 'very-secret' }, accountId: i.id ?? 'a', accountName: 'me' }),
  fetchLibrary: async () => { const l = libraries[platform]!; if (l instanceof Error) throw l; return { items: l, complete, warnings: [] }; },
});
const steamItem = (appid: number, name: string, tagids: number[], developer = 'Dev') => ({ success: 1, type: appid === 6 ? 6 : 0, appid, name, tagids, categories: { supported_player_categoryids: [2] }, basic_info: { developers: [{ name: developer }] }, assets: { asset_url_format: `steam/apps/${appid}/\${FILENAME}?t=1`, library_capsule: 'library_600x900.jpg' } });

beforeAll(async () => { ({ db, close } = await openDb({})); }, 30_000);
afterAll(() => close());
beforeEach(async () => {
  await db.delete(users);
  await db.delete(catalog);
  await db.insert(users).values([{ id: U, name: 'me' }, { id: 'other', name: 'x' }]);
  libraries = {};
  complete = true;
  const { http } = fakeHttp(({ url }) => {
    if (url.pathname.includes('GetTagList')) return { body: { response: { tags: [{ tagid: 1, name: 'Roguelike' }, { tagid: 2, name: 'Role-Playing' }] } } };
    if (url.pathname.includes('GetItems')) return { body: { response: { store_items: JSON.parse(url.searchParams.get('input_json')!).ids.map((i: any) => steamItem(i.appid, i.appid === 1 ? 'Hades' : `App ${i.appid}`, [1, 2])) } } };
    if (url.pathname.includes('storesearch')) return { body: { items: url.searchParams.get('term') === 'Hades' ? [{ type: 'app', id: 1, name: 'Hades' }, { type: 'app', id: 5, name: 'Hades II' }] : [] } };
    if (url.host === 'itunes.apple.com') {
      lookups.push(`${url.searchParams.get('entity')}:${url.searchParams.get('term')}`);
      return { body: { results: url.searchParams.get('entity') === 'ebook' && url.searchParams.get('term') === 'Python Guide' ? [{ trackName: 'Python Guide', artistName: 'Ann', artworkUrl100: 'https://img/100x100bb.jpg', releaseDate: '2020-01-01', genres: ['Programming', 'Books'] }] : [] } };
    }
    if (url.host === 'openlibrary.org') return { body: { docs: [] } };
    return undefined;
  });
  sync = new SyncService(db, vault, http, (p) => (p === 'amazon' ? undefined : fake(p)));
  sync.coverDelay = 0;
  lookups.length = 0;
});

async function load(platform: Platform, items: LibraryItem[] | Error, account = 'a', user = U) {
  libraries[platform] = items;
  const id = await sync.connect(user, platform, { id: account });
  await sync.wait(id);
  await sync.waitForMetadata(user);
  return id;
}
const lib = () => getLibrary(db, U).then((g) => g.sort((a, b) => a.title.localeCompare(b.title)));

describe('sync', () => {
  it('joins one game across platforms and borrows Steam tags', async () => {
    await load('epic', [item('e1', 'HADES™')]);
    await load('steam', [item('1', 'Hades', { playtimeMin: 60 }), item('9', 'Other')]);
    const [hades, other] = await lib();
    expect(hades!.copies.map((c) => c.platform).sort()).toEqual(['epic', 'steam']);
    expect(hades).toMatchObject({ playtimeMin: 60, developer: 'Dev', cover: 'https://shared.steamstatic.com/store_item_assets/steam/apps/1/library_600x900.jpg?t=1' });
    expect(hades!.tags.map((t) => t.name)).toEqual(['Roguelike', 'RPG', 'Singleplayer']);
    expect(other!.copies).toHaveLength(1);
  });
  it('gives an Epic-only game its tags through the title match', async () => {
    await load('epic', [item('e1', 'Hades')]);
    expect((await lib())[0]!.tags[0]).toMatchObject({ name: 'Roguelike', from: 'Steam' });
  });
  it('refuses a match when the developers differ', async () => {
    await load('epic', [item('e1', 'Hades', { meta: { developer: 'Someone Else', tags: [] } })]);
    expect((await lib())[0]!.tags).toEqual([]);
  });
  it('finds a game that Steam sells only under an edition name', async () => {
    const { http } = fakeHttp(() => ({ body: { items: [{ type: 'app', id: 2, name: 'Control Ultimate Edition' }, { type: 'app', id: 3, name: 'Control Room' }] } }));
    expect(await findOnSteam(http, 'Control')).toBe('2');
    expect(await findOnSteam(http, 'Ultimate Edition')).toBeNull();
  });
  it('calls a game played once a platform reports play time, unless the user chose', async () => {
    await load('steam', [item('1', 'A', { playtimeMin: 5 }), item('2', 'B', { playtimeMin: 0 })]);
    const g = await lib();
    expect(g.map((x) => x.status)).toEqual(['played', 'unplayed']);
    await updateGames(db, U, [g[0]!.id], { status: 'unplayed' });
    expect((await lib())[0]!.status).toBe('unplayed');
  });
  it('keeps two Steam games with one title apart, but one app on two accounts together', async () => {
    await load('steam', [item('3970', 'Prey'), item('480490', 'Prey')]);
    await load('steam', [item('480490', 'Prey')], 'b');
    const g = await lib();
    expect(g.map((x) => x.copies.length).sort()).toEqual([1, 2]);
  });
  it('adds another Humble bundle to the game that has the first, and a split survives the next sync', async () => {
    const first = item('dl:g', 'FTL', { storeUrl: 'https://h/1' });
    const both = [{ ...first, bundle: 'One' }, item('dl:g@2', 'FTL', { storeUrl: 'https://h/2', bundle: 'Two', sameAs: 'dl:g' })];
    const id = await load('humble', [first]); // read before bundles had names
    await updateGames(db, U, [(await lib())[0]!.id], { category: 'other' });
    libraries.humble = both;
    await sync.start(U, id); await sync.wait(id);
    const [game, ...rest] = await lib();
    expect(rest).toEqual([]);
    expect(game!.copies.map((c) => c.bundle).sort()).toEqual(['One', 'Two']);
    await splitCopy(db, U, game!.copies.find((c) => c.bundle === 'Two')!.id);
    await sync.start(U, id); await sync.wait(id);
    expect((await lib()).map((g) => g.copies.map((c) => c.bundle)).sort()).toEqual([['One'], ['Two']]);
  });
  it('keeps user edits, merges and splits on the next sync', async () => {
    const id = await load('steam', [item('1', 'Hades'), item('2', 'Hades Deluxe')]);
    let [a, b] = await lib();
    await updateGames(db, U, [a!.id], { status: 'finished', notes: 'n', addTags: ['Cozy'], removeTags: ['roguelike'] });
    await mergeGames(db, U, a!.id, [b!.id]);
    await sync.start(U, id); await sync.wait(id); await sync.waitForMetadata(U);
    let g = await lib();
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ status: 'finished', notes: 'n', removedTags: ['roguelike'] });
    expect(g[0]!.tags.map((t) => t.name)).toEqual(['Cozy', 'RPG', 'Singleplayer']);
    await splitCopy(db, U, g[0]!.copies.find((c) => c.title === 'Hades Deluxe')!.id);
    await sync.start(U, id); await sync.wait(id);
    g = await lib();
    expect(g).toHaveLength(2);
  });
  it('marks games that disappear, and clears the mark when they return', async () => {
    const id = await load('steam', [item('1', 'Hades'), item('2', 'Two')]);
    libraries.steam = [item('1', 'Hades')];
    await sync.start(U, id); await sync.wait(id);
    expect((await lib())[1]!.copies[0]!.missingSince).not.toBeNull();
    libraries.steam = [item('1', 'Hades'), item('2', 'Two')];
    await sync.start(U, id); await sync.wait(id);
    expect((await lib())[1]!.copies[0]!.missingSince).toBeNull();
  });
  it('does not mark anything after a partial read or a suspicious drop', async () => {
    const many = Array.from({ length: 30 }, (_, i) => item(`m${i}`, `Game ${i}`));
    const id = await load('epic', many);
    complete = false; libraries.epic = many.slice(0, 29);
    await sync.start(U, id); await sync.wait(id);
    complete = true; libraries.epic = [];
    await sync.start(U, id); await sync.wait(id);
    expect((await lib()).every((g) => !g.copies[0]!.missingSince)).toBe(true);
    expect((await sync.list(U))[0]!.lastRun!.warnings[0]).toMatch(/looks like a fault/);
  });
  it('records an expired login and keeps the games', async () => {
    const id = await load('gog', [item('7', 'Seven')]);
    libraries.gog = new AuthError('Sign in again.');
    await sync.start(U, id); await sync.wait(id);
    expect((await sync.list(U))[0]).toMatchObject({ state: 'needs_login', gameCount: 1, lastRun: { status: 'failed', error: 'Sign in again.' } });
  });
  it('hides unexpected error details from the user', async () => {
    await load('gog', new TypeError('x is undefined at secret'));
    expect((await sync.list(U))[0]!.lastRun!.error).not.toContain('secret');
  });
  it('runs one sync per account at a time, and recovers after a crash', async () => {
    const id = await load('gog', [item('7', 'Seven')]);
    await db.insert(syncRuns).values({ connectionId: id, status: 'running' });
    await sync.start(U, id);
    expect((await sync.list(U))[0]!.running).toBeNull();
    await sync.recover();
    await sync.start(U, id); await sync.wait(id);
    expect((await sync.list(U))[0]!.lastRun!.status).toBe('ok');
  });
  it('encrypts logins and ties them to their connection', async () => {
    const id = await load('gog', []);
    const [c] = await db.select().from(connections).where(eq(connections.id, id));
    expect(c!.credentials).not.toContain('very-secret');
    expect(vault.open(c!.credentials!, id)).toEqual({ token: 'very-secret' });
    expect(() => vault.open(c!.credentials!, 'other')).toThrow();
  });
  it('removes a source with or without its games', async () => {
    const s = await load('steam', [item('1', 'Hades'), item('2', 'Two')]);
    const e = await load('epic', [item('e', 'Hades')]);
    await sync.disconnect(U, e, true);
    expect((await sync.list(U)).find((c) => c.id === e)!.state).toBe('disconnected');
    await sync.disconnect(U, s, false);
    expect((await lib()).map((g) => g.title)).toEqual(['Hades']);
  });
});

describe('review findings', () => {
  const again = async (id: string) => { await sync.start(U, id); await sync.wait(id); };
  it('believes a big drop when it repeats, and never trusts a sudden empty library', async () => {
    const id = await load('itch', Array.from({ length: 30 }, (_, i) => item(`${i}`, `G${i}`)));
    libraries.itch = [item('1', 'G1')];
    await again(id);
    expect((await lib()).filter((g) => g.copies[0]!.missingSince)).toHaveLength(0);
    await again(id);
    expect((await lib()).filter((g) => g.copies[0]!.missingSince)).toHaveLength(29);
    const small = await load('gog', [item('7', 'Seven')]);
    libraries.gog = [];
    await again(small);
    expect((await lib()).find((g) => g.title === 'Seven')!.copies[0]!.missingSince).toBeNull();
  });
  it('does not merge into a game of another user', async () => {
    await load('gog', [item('7', 'Theirs')], 'z', 'other');
    await load('gog', [item('8', 'Mine')]);
    const [theirs] = await getLibrary(db, 'other');
    await expect(mergeGames(db, U, theirs!.id, [(await lib())[0]!.id])).rejects.toThrow('not found');
    expect(await lib()).toHaveLength(1);
  });
  it('keeps removed tags through a merge, and forgets a removed tag of your own', async () => {
    await load('steam', [item('1', 'Hades'), item('2', 'B')]);
    const [b, h] = await lib();
    await updateGames(db, U, [h!.id], { removeTags: ['Roguelike'], addTags: ['backlog'] });
    await updateGames(db, U, [h!.id], { removeTags: ['backlog'] });
    expect((await lib())[1]!.removedTags).toEqual(['Roguelike']);
    await mergeGames(db, U, b!.id, [h!.id]);
    expect((await lib())[0]!.tags.map((t) => t.name)).not.toContain('Roguelike');
  });
  it('a new login replaces a sync that still uses the old one', async () => {
    let release!: () => void;
    let first = true;
    const slow: Connector = { ...fake('gog'), fetchLibrary: async () => {
      if (first) { first = false; await new Promise<void>((r) => { release = r; }); throw new AuthError('old login'); }
      return { items: [item('7', 'Seven')], complete: true, warnings: [] };
    } };
    const s = new SyncService(db, vault, sync.http, () => slow);
    const id = await s.connect(U, 'gog', { id: 'a' });
    setTimeout(() => release(), 20);
    await s.connect(U, 'gog', { id: 'a' });
    await s.wait(id);
    expect((await s.list(U))[0]).toMatchObject({ state: 'ok', gameCount: 1 });
  });
  it('asks to sign in again when the key file changed', async () => {
    const id = await load('gog', [item('7', 'Seven')]);
    const s = new SyncService(db, new Vault('cd'.repeat(32)), sync.http, fake);
    await s.start(U, id); await s.wait(id);
    expect((await s.list(U))[0]).toMatchObject({ state: 'needs_login', lastRun: { error: expect.stringContaining('key file changed') } });
  });
  it('one broken GOG page does not block the others', async () => {
    const { http } = fakeHttp(({ url }) => url.pathname.endsWith('/1') ? { status: 500 } : url.host === 'api.gog.com' ? { body: { _embedded: { product: { title: 'T' }, tags: [{ name: 'Puzzle' }] } } } : { body: { response: { tags: [] } } });
    const s = new SyncService(db, vault, http, fake);
    libraries.gog = [item('1', 'One'), item('2', 'Two')];
    const id = await s.connect(U, 'gog', {});
    await s.wait(id); await s.waitForMetadata(U);
    expect((await lib()).map((g) => g.tags.length)).toEqual([0, 1]);
    expect(s.metadataStatus(U).warnings[0]).toContain('1 game did not load');
  });
  it('sorts by purchase date when a platform reports one', async () => {
    await load('epic', [item('e', 'Hades', { acquiredAt: new Date('2019-05-01') })]);
    expect((await lib())[0]!.addedAt).toBe('2019-05-01T00:00:00.000Z');
  });
  it('removes demo games when a real account is connected', async () => {
    await db.insert(connections).values({ userId: U, platform: 'steam', kind: 'demo', accountId: 'demo', accountName: 'Demo' });
    await load('gog', [item('7', 'Seven')]);
    expect((await sync.list(U)).map((c) => c.kind)).toEqual(['account']);
  });
});

describe('types', () => {
  it('keeps a book apart from a game of the same name, and never asks Steam about it', async () => {
    await load('steam', [item('1', 'Hades')]);
    await load('humble', [item('dl:b', 'Hades', { category: 'book' }), item('dl:g', 'Hades', { category: 'game' }), item('dl:a', 'Hades', { category: 'audio' })]);
    const l = await lib();
    expect(l.map((g) => [g.category, g.copies.length, g.tags.length > 0]).sort()).toEqual([['audio', 1, false], ['book', 1, false], ['game', 2, true]]);
  });
  it('moves entries it listed as games before, and keeps the type when Humble does not say', async () => {
    const id = await load('humble', [item('k', 'Python Guide'), item('s', 'Editor')]);
    expect((await lib()).map((g) => g.category)).toEqual(['game', 'game']);
    libraries.humble = [item('k', 'Python Guide', { category: 'book' }), item('s', 'Editor', { category: 'software' })];
    await sync.start(U, id); await sync.wait(id);
    libraries.humble = [item('k', 'Python Guide'), item('s', 'Editor')];
    await sync.start(U, id); await sync.wait(id);
    expect((await lib()).map((g) => [g.title, g.category])).toEqual([['Editor', 'software'], ['Python Guide', 'book']]);
  });
  it('moves what Steam calls software out of the games, also in a library read before', async () => {
    await load('steam', [item('6', 'Paint Tool'), item('1', 'Hades')]);
    await load('humble', [item('k', 'Hades')]);
    expect((await lib()).map((g) => [g.title, g.category])).toEqual([['Hades', 'game'], ['Paint Tool', 'software']]);
    // A row stored by the first version has no answer yet.
    await db.update(catalog).set({ meta: { tags: [] } }).where(eq(catalog.id, '6'));
    expect((await lib())[1]!.category).toBe('game');
    sync.refreshMetadata(U); await sync.waitForMetadata(U);
    expect((await lib())[1]!.category).toBe('software');
  });
  it('finds a cover once, and drops it when the entry moves to another section', async () => {
    const id = await load('humble', [item('b', 'Python Guide', { category: 'book' }), item('n', 'Unknown Book', { category: 'book' })]);
    const [b, n] = await lib();
    expect(b).toMatchObject({ cover: 'https://img/600x600bb.jpg', developer: 'Ann' });
    expect(b!.tags.map((t) => t.name)).toEqual(['Programming']);
    expect(n!.cover).toBeNull();
    expect(lookups).toHaveLength(2);
    await sync.start(U, id); await sync.wait(id); await sync.waitForMetadata(U);
    expect(lookups).toHaveLength(2); // also not asked again for the one that was not found
    await updateGames(db, U, [b!.id], { category: 'video' });
    expect((await lib())[0]!.cover).toBeNull();
  });
  it('lets the user move an entry, and a sync does not undo it', async () => {
    const id = await load('humble', [item('k', 'Hades', { category: 'game' })]);
    const [g] = await lib();
    expect(g!.tags.length).toBeGreaterThan(0);
    await updateGames(db, U, [g!.id], { category: 'book' });
    await sync.start(U, id); await sync.wait(id);
    const [b] = await lib();
    expect([b!.category, b!.tags]).toEqual(['book', []]);
    await load('steam', [item('1', 'Hades')]);
    expect(await lib()).toHaveLength(2);
  });
  it('adds the type to a database from the first version without losing anything', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'longshelf-'));
    const old = join(dir, 'drizzle');
    await cp('drizzle', old, { recursive: true });
    const journal = JSON.parse(await readFile(join(old, 'meta/_journal.json'), 'utf8'));
    await writeFile(join(old, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }));
    const client = new PGlite(join(dir, 'db'));
    await migrate(drizzle(client), { migrationsFolder: old });
    await client.exec(`insert into users (id, name) values ('u', 'u'); insert into connections (id, user_id, platform, account_id, account_name) values ('c', 'u', 'humble', 'a', 'a');
      insert into games (id, user_id, title, notes) values ('g', 'u', 'Hades', 'mine'); insert into copies (id, user_id, game_id, connection_id, platform, external_id, title, norm_title, catalog_source, catalog_id) values ('x', 'u', 'g', 'c', 'humble', 'e', 'Hades', 'hades', 'title', 'hades');`);
    await client.close();
    const next = await openDb({ dir: join(dir, 'db') });
    expect((await getLibrary(next.db, 'u')).map((g) => [g.title, g.notes, g.category])).toEqual([['Hades', 'mine', 'game']]);
    await next.close();
    await rm(dir, { recursive: true, force: true });
  }, 60_000);
});

describe('own covers', () => {
  const webp = `data:image/webp;base64,${Buffer.from('RIFF\0\0\0\0WEBPxx', 'latin1').toString('base64')}`;
  const app = () => createApp({ db, sync, userId: U, allowedHosts: ['localhost'] });
  const send = (path: string, method: string, body?: unknown) => app().request(`http://localhost/api${path}`, { method, headers: { host: 'localhost', 'x-longshelf': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

  it('uses a link or an upload over the found cover, through syncs, and goes back when removed', async () => {
    const id = await load('steam', [item('1', 'Hades')]);
    const [g] = await lib();
    const path = `/games/${g!.id}/cover`;
    expect((await send(path, 'PUT', { url: 'https://img.example/a.png' })).status).toBe(200);
    await sync.start(U, id); await sync.wait(id);
    expect((await lib())[0]).toMatchObject({ cover: 'https://img.example/a.png', coverChosen: true });
    expect((await send(path, 'PUT', { image: webp })).status).toBe(200);
    const cover = (await lib())[0]!.cover!;
    const img = await send(cover.replace('/api', ''), 'GET');
    expect([img.status, img.headers.get('content-type'), (await img.arrayBuffer()).byteLength]).toEqual([200, 'image/webp', 14]);
    expect((await send(path, 'DELETE')).status).toBe(200);
    expect((await lib())[0]).toMatchObject({ cover: g!.cover, coverChosen: false });
  });
  it('refuses other files and links, and other people\'s games', async () => {
    await load('steam', [item('1', 'Hades')]);
    await load('steam', [item('1', 'Hades')], 'b', 'other');
    const path = `/games/${(await lib())[0]!.id}/cover`;
    for (const bad of [{ url: 'http://img.example/a.png' }, { url: 'javascript:alert(1)' }, { url: 'nope' }, { image: `data:image/png;base64,${Buffer.from('<svg onload="x"/>').toString('base64')}` }, {}]) expect((await send(path, 'PUT', bad)).status).toBe(400);
    const theirs = (await getLibrary(db, 'other'))[0]!.id;
    expect((await send(`/games/${theirs}/cover`, 'PUT', { image: webp })).status).toBe(404);
    await setCover(db, 'other', theirs, { image: webp });
    expect((await send(`/covers/${theirs}`, 'GET')).status).toBe(404);
  });
  it('keeps the cover when games are merged', async () => {
    await load('steam', [item('1', 'Hades'), item('9', 'Other')]);
    const [a, b] = await lib();
    await setCover(db, U, b!.id, { url: 'https://img.example/b.png' });
    await mergeGames(db, U, a!.id, [b!.id]);
    expect((await lib())[0]!.cover).toBe('https://img.example/b.png');
  });
});

describe('api', () => {
  const app = () => createApp({ db, sync, userId: U, allowedHosts: ['localhost'] });
  const req = (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => Promise.resolve(app().request(`http://localhost/api${path}`, { method, headers: { host: 'localhost', 'x-longshelf': '1', ...headers }, body: body ? JSON.stringify(body) : undefined }));

  it('blocks foreign hosts and cross-site writes', async () => {
    expect((await req('/library', 'GET', undefined, { host: 'evil.test' })).status).toBe(403);
    expect((await app().request('http://localhost/api/demo', { method: 'POST', headers: { host: 'localhost' } })).status).toBe(403);
  });
  it('cannot touch games of another user', async () => {
    await load('gog', [item('7', 'Theirs')], 'z', 'other');
    const [theirs] = await getLibrary(db, 'other');
    expect((await req('/library').then((r) => r.json())).games).toEqual([]);
    expect((await req('/games', 'PATCH', { ids: [theirs!.id], patch: { hidden: true } })).status).toBe(404);
    expect((await req(`/copies/${theirs!.copies[0]!.id}/split`, 'POST')).status).toBe(404);
    const [conn] = await sync.list('other');
    expect((await req(`/connections/${conn!.id}`, 'DELETE')).status).toBe(404);
  });
  it('imports a CSV, repeats safely, and exports it', async () => {
    const text = 'Name;Platform;Tags\n"Hades";PS5;cozy|short\nNew One;switch, xbox;\n;steam;\n=cmd();other;\n';
    expect(await req('/import', 'POST', { text }).then((r) => r.json())).toEqual({ added: 4, already: 0, skipped: 1 });
    expect(await req('/import', 'POST', { text }).then((r) => r.json())).toEqual({ added: 0, already: 4, skipped: 1 });
    await sync.waitForMetadata(U);
    const g = await lib();
    expect(g.find((x) => x.title === 'Hades')!.tags.map((t) => t.name)).toEqual(expect.arrayContaining(['cozy', 'short', 'Roguelike']));
    const csv = await req('/export?format=csv').then((r) => r.text());
    expect(csv).toContain("'=cmd()");
    expect(csv).toMatch(/New One,game,(nintendo;xbox|xbox;nintendo)/);
  });
  it('restores edits from its own CSV, and changes nothing when imported over itself', async () => {
    await load('steam', [item('1', 'Hades', { playtimeMin: 600 })]);
    const id = (await lib())[0]!.id;
    await updateGames(db, U, [id], { status: 'finished', favorite: true, notes: 'line 1\n"two"', addTags: ['cozy'] });
    const before = await lib();
    const text = await req('/export?format=csv').then((r) => r.text());
    expect(await req('/import', 'POST', { text }).then((r) => r.json())).toMatchObject({ added: 0, already: 1 });
    expect(await lib()).toEqual(before);
    await sync.disconnect(U, (await sync.list(U))[0]!.id, false);
    await req('/import', 'POST', { text });
    await sync.waitForMetadata(U);
    expect((await lib())[0]).toMatchObject({ playtimeMin: 600, status: 'finished', favorite: true, notes: 'line 1\n"two"' });
    expect((await lib())[0]!.tags.filter((t) => t.kind === 'mine').map((t) => t.name)).toEqual(['cozy']);
    await load('steam', [item('1', 'Hades', { playtimeMin: 700 })]);
    expect((await lib())[0]!.playtimeMin).toBe(700);
  });
  it('never sends credentials to the browser', async () => {
    await load('gog', [item('7', 'Seven')]);
    for (const p of ['/connections', '/library', '/export?format=json']) expect(await req(p).then((r) => r.text())).not.toMatch(/very-secret|v1\./);
  });
  it('rejects malformed input with a message', async () => {
    const r = await req('/games', 'PATCH', { ids: ['x'], patch: { status: 'bogus' } });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain('patch.status');
  });
});
