import { describe, expect, it } from 'vitest';
import type { GameDto, Platform } from '../src/shared/types.ts';
import { looseTitle, normalizeTitle, stripKeySuffix } from '../src/shared/titles.ts';
import { cleared, isNarrowed, counts, emptyFilters, filterGames, fromQuery, humbleBundles, possibleDuplicates, sortGames, toQuery } from '../src/web/filters.ts';

const g = (title: string, platforms: Platform[], tags: string[] = [], more: Partial<GameDto> = {}): GameDto => ({
  id: title, title, category: 'game', statusChosen: false, coverChosen: false, cover: null, year: null, developer: null, summary: null, status: 'unplayed', favorite: false, hidden: false, notes: '', addedAt: '2024-01-01', playtimeMin: null, lastPlayedAt: null,
  tags: tags.map((name) => ({ name, kind: 'tag', from: 'Steam' })), removedTags: [],
  copies: platforms.map((platform, i) => ({ id: `${title}${i}`, platform, account: '', title, bundle: null, links: [], playtimeMin: null, lastPlayedAt: null, acquiredAt: null, kind: 'owned', missingSince: null, manual: false })), ...more,
});
const games = [g('The Witness', ['steam'], ['Puzzle']), g('Hades', ['steam', 'epic'], ['Action', 'Roguelike']), g('Celeste', ['epic'], ['Action', 'Puzzle']), g('Secret', ['gog'], ['Puzzle'], { hidden: true })];
const f = (x: object) => filterGames(games, { ...emptyFilters, ...x }).map((y) => y.title);

describe('titles', () => {
  it('normalizes', () => {
    expect(normalizeTitle('DARK SOULS™: REMASTERED')).toBe('dark souls remastered');
    expect(normalizeTitle('Pokémon & Friends')).toBe('pokemon and friends');
    expect(normalizeTitle("Tom Clancy’s X")).toBe(normalizeTitle("Tom Clancy's X"));
    expect(normalizeTitle('ニーア')).not.toBe('');
    expect(looseTitle('The Witcher 3: Wild Hunt - Game of the Year Edition')).toBe('witcher 3 wild hunt');
    expect(stripKeySuffix('Hades (Steam)')).toBe('Hades');
    expect(stripKeySuffix('Steam')).toBe('Steam');
  });
});
describe('filters', () => {
  it('combines platforms with or, tags with and', () => {
    expect(f({ platforms: ['steam', 'epic'] })).toHaveLength(3);
    expect(f({ tags: ['Action', 'puzzle'] })).toEqual(['Celeste']);
    expect(f({ not: ['Action'] })).toEqual(['The Witness']);
  });
  it('shows hidden games only on request, and counts them', () => {
    expect(f({})).not.toContain('Secret');
    expect(f({ only: 'hidden' })).toEqual(['Secret']);
    expect(counts(games, emptyFilters).special.get('hidden')).toBe(1);
    expect(counts(games, emptyFilters).special.get('multi')).toBe(1);
  });
  it('counts each Humble bundle as a copy, and a game and its key from one bundle once', () => {
    const copy = (bundle: string | null, more = {}) => ({ ...g('x', ['humble']).copies[0]!, bundle, ...more });
    const url = (u: string) => ({ links: [{ to: 'bundle' as const, url: u }] });
    const multi = (...copies: GameDto['copies']) => filterGames([g('x', [], [], { copies })], { ...emptyFilters, only: 'multi' }).length;
    expect(multi(copy('A', url('/a')), copy('B', url('/b')))).toBe(1);
    expect(multi(copy('A', url('/a')), copy('A', { ...url('/a'), kind: 'key' }))).toBe(0);
    expect(multi(copy('A', url('/a')), copy('B', { ...url('/b'), missingSince: '2024-01-01' }))).toBe(0);
    expect(humbleBundles([copy('A', url('/a')), copy('B', url('/b')), copy(null)]).map((b) => b.name)).toEqual(['A', 'B']);
    expect(humbleBundles([copy(null)])).toHaveLength(1);
  });
  it('sorts without the article, unknown values last', () => {
    expect(sortGames(games, 'title').map((x) => x.title)).toEqual(['Celeste', 'Hades', 'Secret', 'The Witness']);
    expect(sortGames([g('a', []), g('b', [], [], { year: 2001 })], 'year').map((x) => x.title)).toEqual(['b', 'a']);
  });
  it('round-trips through the URL and ignores junk', () => {
    const x = { ...emptyFilters, q: 'a&b', platforms: ['gog' as const], not: ['Sci-fi'], only: 'multi' as const, sort: 'year' as const };
    expect(fromQuery(toQuery(x))).toEqual(x);
    expect(fromQuery('on=nope&sort=toString&only=__proto__')).toEqual(emptyFilters);
  });
  it('suggests edition duplicates', () => {
    expect(possibleDuplicates([g('Control', ['epic']), g('Control Ultimate Edition', ['steam']), g('Doom', [])])).toHaveLength(1);
  });
});

describe('sections', () => {
  it('keeps the section in the address, and clearing filters does not leave it', () => {
    const f = fromQuery('type=book&tag=Python');
    expect([f.type, isNarrowed(f), cleared(f).type, isNarrowed(cleared(f))]).toEqual(['book', true, 'book', false]);
    expect(fromQuery('type=nonsense').type).toBe('game');
  });
});
