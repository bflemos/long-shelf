import { describe, expect, it } from 'vitest';
import { RateLimitError } from '../src/connectors/http.ts';
import { albumKey, findCover, sameWork } from '../src/server/covers.ts';
import { fakeHttp } from './helpers.ts';

const art = 'https://is1-ssl.mzstatic.com/x/100x100bb.jpg';
const shop = (byEntity: Record<string, unknown[]>, docs: unknown[] = []) => fakeHttp(({ url }) =>
  url.host === 'openlibrary.org' ? { body: { docs } } : { body: { results: byEntity[url.searchParams.get('entity')!] ?? [] } }).http;
const noSteam = async () => null;

describe('title matching', () => {
  it('accepts another edition, a subtitle on one side, and vol/volume', () => {
    expect(sameWork('Learning Python, 5th Edition', 'Learning Python')).toBe(2);
    expect(sameWork('Invincible Volume 1', 'Invincible, Vol. 1: Family Matters')).toBe(1);
    expect(sameWork('Hacking: The Art of Exploitation, 2nd Edition', 'Hacking: The Art of Exploitation')).toBe(2);
  });
  it('refuses other books', () => {
    expect(sameWork('Saga Volume 1', 'Vinland Saga Volume 1')).toBe(0);
    expect(sameWork('Invincible Vol. 1', 'Invincible Vol. 2')).toBe(0);
    expect(sameWork('Make: Electronics', 'Make: Tools')).toBe(0);
    expect(sameWork('Automate the Boring Stuff with Python', 'Automate the Boring Stuff with Python Workbook')).toBe(0);
  });
  it('reads a soundtrack title down to the game', () => {
    expect(albumKey('FTL: Faster Than Light Soundtrack')).toBe(albumKey('Ftl: Faster Than Light (Original Soundtrack)'));
  });
});

describe('covers', () => {
  it('uses Open Library when Apple does not have the book', async () => {
    const http = shop({ ebook: [{ trackName: 'Something Else', artworkUrl100: art }] }, [{ title: 'Core Rulebook', cover_i: 7, author_name: ['Logan'], first_publish_year: 2009 }]);
    expect(await findCover(http, 'book', 'Core Rulebook', noSteam)).toMatchObject({ cover: 'https://covers.openlibrary.org/b/id/7-L.jpg', developer: 'Logan', year: 2009 });
  });
  it("does not take a band's album for a soundtrack, and falls back to the game's art", async () => {
    const http = shop({ album: [{ collectionName: 'Bastion', primaryGenreName: 'Metal', artworkUrl100: art }] });
    const asked: string[] = [];
    const m = await findCover(http, 'audio', 'Bastion Soundtrack', async (t) => { asked.push(t); return { cover: 'https://steam/b.jpg', tags: [{ name: 'Action', kind: 'tag' }] }; });
    expect([asked, m!.cover, m!.tags]).toEqual([['bastion'], 'https://steam/b.jpg', []]);
  });
  it('reports a limit instead of recording "no cover"', async () => {
    const { http } = fakeHttp(() => ({ status: 403, body: '' }));
    await expect(findCover(http, 'book', 'Any Book', noSteam)).rejects.toBeInstanceOf(RateLimitError);
  });
});
