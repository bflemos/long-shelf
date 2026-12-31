import type { Meta } from '../connectors/types.ts';
import { RateLimitError, UpstreamError, type Http } from '../connectors/http.ts';
import { t } from '../shared/i18n.ts';
import { normalizeTitle } from '../shared/titles.ts';

/**
 * Covers for books, audio and video. Humble has none in its library data, so they are looked up by title:
 * Apple's public catalog first, then Open Library for books, then the game's own art for soundtracks.
 * A wrong cover is worse than none, so a result counts only when the titles agree.
 */
export const COVER_KINDS = ['book', 'audio', 'video'] as const;
export type CoverKind = (typeof COVER_KINDS)[number];

const ORDINAL = '(?:\\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|revised|updated|expanded|new|international)';
const EDITION = new RegExp(`\\b${ORDINAL}(?: (?:and|${ORDINAL}))* (?:edition|ed)\\b|\\bedition\\b`, 'g');
const SOUNDTRACK = /\b(?:the|official|original|special|deluxe|edition|video|game|motion|picture|soundtracks?|ost|score|music (?:from|of)|soundtrack from)\b/g;
const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();

export const isSoundtrack = (title: string) => /\b(soundtrack|ost|original score)\b/i.test(title);
const bookKey = (title: string) => squeeze(normalizeTitle(title).replace(/\bvolume\b/g, 'vol').replace(EDITION, ' '));
export const albumKey = (title: string) => squeeze(normalizeTitle(title).replace(SOUNDTRACK, ' '));

/** The part before a subtitle, when it is long enough to name one work: not "Make" of "Make: Electronics". */
function mainTitle(title: string): string | null {
  const head = /^(.+?)(?::| [-–—] | \()/.exec(title)?.[1];
  const key = head ? bookKey(head) : '';
  return key.split(' ').length >= 3 ? key : null;
}

/** 2 = same title, 1 = same but for a subtitle, 0 = something else. */
export function sameWork(wanted: string, found: string): 0 | 1 | 2 {
  const [a, b] = [bookKey(wanted), bookKey(found)];
  if (!a || !b) return 0;
  if (a === b) return 2;
  // Only one side may have the subtitle. Two different subtitles are two different books.
  return mainTitle(wanted) === b || mainTitle(found) === a ? 1 : 0;
}

/** Same edition first, then the best title match, then the store's own order. */
function best<T>(wanted: string, list: T[], title: (x: T) => string): T | undefined {
  const exact = normalizeTitle(wanted);
  return list.map((x) => ({ x, score: normalizeTitle(title(x)) === exact ? 3 : sameWork(wanted, title(x)) }))
    .filter((r) => r.score > 0).sort((a, b) => b.score - a.score)[0]?.x;
}

const GENERIC = new Set(['Books', 'Music', 'Audiobooks', 'Movies']);
const yearOf = (d: unknown) => { const y = new Date(String(d)).getUTCFullYear(); return Number.isNaN(y) ? undefined : y; };

async function apple(http: Http, entity: string, term: string): Promise<any[]> {
  const r = await http.text(`https://itunes.apple.com/search?${new URLSearchParams({ term: term.slice(0, 150), entity, limit: '10', country: 'US' })}`);
  // Apple answers 403 when there were too many requests.
  if (r.status === 403) throw new RateLimitError(t('{host} is limiting requests. Try again in a few minutes.', { host: 'Apple' }));
  if (r.status !== 200) throw new UpstreamError(t('{host} returned HTTP {status}.', { host: 'Apple', status: String(r.status) }));
  return (JSON.parse(r.body).results ?? []).filter((x: any) => x.artworkUrl100);
}
const appleTitle = (x: any) => String(x.trackName ?? x.collectionName ?? '');
const albumTitle = (x: any) => String(x.collectionName ?? '');
const fromApple = (x: any): Meta => ({
  cover: String(x.artworkUrl100).replace(/\/100x100bb\./, '/600x600bb.'),
  developer: x.artistName || undefined,
  year: yearOf(x.releaseDate),
  tags: [...new Set<string>([x.primaryGenreName, ...(x.genres ?? [])].filter((g) => g && !GENERIC.has(g)))].slice(0, 5).map((name) => ({ name, kind: 'tag' })),
});

async function openLibrary(http: Http, title: string): Promise<Meta | null> {
  const r = await http.json(`https://openlibrary.org/search.json?${new URLSearchParams({ title: normalizeTitle(title).replace(EDITION, ' '), limit: '10', fields: 'title,cover_i,author_name,first_publish_year' })}`);
  const hit = best(title, (r.docs ?? []).filter((d: any) => d.cover_i), (d: any) => String(d.title));
  return hit ? { cover: `https://covers.openlibrary.org/b/id/${hit.cover_i}-L.jpg`, developer: hit.author_name?.[0], year: hit.first_publish_year, tags: [] } : null;
}

/** Null = no store has it under this title. `steam` finds a game's store data by title. */
export async function findCover(http: Http, kind: CoverKind, title: string, steam: (title: string) => Promise<Meta | null>): Promise<Meta | null> {
  if (kind === 'book') {
    const hit = best(title, await apple(http, 'ebook', title), appleTitle);
    return hit ? fromApple(hit) : openLibrary(http, title);
  }
  if (kind === 'video') {
    const hit = best(title, await apple(http, 'movie', title), appleTitle);
    if (hit) return fromApple(hit);
    const s = await steam(title);
    return s?.cover ? { ...s, tags: [] } : null;
  }
  const key = albumKey(title);
  const albums = key ? (await apple(http, 'album', title)).filter((x) => albumKey(albumTitle(x)) === key) : [];
  // "Bastion" alone may be any band's album. For a soundtrack, prefer results that call themselves one.
  const album = isSoundtrack(title) ? albums.find((x) => isSoundtrack(albumTitle(x)) || x.primaryGenreName === 'Soundtrack') : albums.find((x) => normalizeTitle(albumTitle(x)) === normalizeTitle(title));
  if (album) return fromApple(album);
  if (isSoundtrack(title)) {
    const s = key ? await steam(key) : null;
    return s?.cover ? { cover: s.cover, year: s.year, tags: [] } : null;
  }
  const spoken = best(title, await apple(http, 'audiobook', title), albumTitle);
  return spoken ? fromApple(spoken) : null;
}
