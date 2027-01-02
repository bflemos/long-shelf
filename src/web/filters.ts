import { language, num, t, tr } from '../shared/i18n.ts';
import { CATEGORIES, PLATFORMS, STATUSES, kindOfTitle, type Category, type CopyDto, type GameDto, type Platform, type Status } from '../shared/types.ts';
import { looseTitle, normalizeTitle, sortTitle } from '../shared/titles.ts';

export const SORTS = { title: tr('Title'), played: tr('Last played'), playtime: tr('Time played'), added: tr('Recently added'), year: tr('Release year') } as const;
export type Sort = keyof typeof SORTS;
export const SPECIAL = { favorites: tr('Favorites'), multi: tr('Owned more than once'), keys: tr('Unused keys'), untagged: tr('No tags'), missing: tr('Gone from platform'), hidden: tr('Hidden') } as const;
export type Special = keyof typeof SPECIAL;

export interface Filters {
  type: Category;
  q: string; platforms: Platform[]; statuses: Status[]; tags: string[]; not: string[]; only: Special | null; sort: Sort; view: 'grid' | 'list';
}
export const emptyFilters: Filters = { type: 'game', q: '', platforms: [], statuses: [], tags: [], not: [], only: null, sort: 'title', view: 'grid' };

/** Filters live in the URL, so back, reload, bookmarks and saved views all work the same way. */
export function toQuery(f: Filters): string {
  const p = new URLSearchParams();
  if (f.type !== 'game') p.set('type', f.type);
  if (f.q) p.set('q', f.q);
  for (const x of f.platforms) p.append('on', x);
  for (const x of f.statuses) p.append('status', x);
  for (const x of f.tags) p.append('tag', x);
  for (const x of f.not) p.append('not', x);
  if (f.only) p.set('only', f.only);
  if (f.sort !== 'title') p.set('sort', f.sort);
  if (f.view !== 'grid') p.set('view', f.view);
  return p.toString();
}
/** Clears what narrows the list. The section, sort and layout stay. */
export const cleared = (f: Filters): Filters => ({ ...emptyFilters, type: f.type, sort: f.sort, view: f.view });
export const isNarrowed = (f: Filters) => toQuery(f) !== toQuery(cleared(f));
export function fromQuery(query: string): Filters {
  const p = new URLSearchParams(query);
  const sort = p.get('sort') ?? '';
  const only = p.get('only') ?? '';
  return {
    type: CATEGORIES.find((c) => c === p.get('type')) ?? 'game',
    q: p.get('q') ?? '',
    platforms: p.getAll('on').filter((x): x is Platform => (PLATFORMS as readonly string[]).includes(x)),
    statuses: p.getAll('status').filter((x): x is Status => (STATUSES as readonly string[]).includes(x)),
    tags: p.getAll('tag'), not: p.getAll('not'),
    only: Object.hasOwn(SPECIAL, only) ? (only as Special) : null,
    sort: Object.hasOwn(SORTS, sort) ? (sort as Sort) : 'title',
    view: p.get('view') === 'list' ? 'list' : 'grid',
  };
}

/** The Humble purchases among these copies. A game and its key from one purchase count once. */
export function humbleBundles(copies: CopyDto[]): { key: string; name: string | null; missing: boolean }[] {
  const found = new Map<string, { key: string; name: string | null; missing: boolean }>();
  for (const c of copies) {
    if (c.platform !== 'humble') continue;
    const key = c.links.find((l) => l.to === 'bundle')?.url ?? c.bundle ?? '';
    const old = found.get(key);
    found.set(key, { key, name: old?.name ?? c.bundle, missing: (old?.missing ?? true) && !!c.missingSince });
  }
  // Added by hand or from a file, so its purchase is unknown: it may be one of the others.
  if (found.size > 1) found.delete('');
  return [...found.values()];
}

const active = (g: GameDto) => g.copies.filter((c) => !c.missingSince);
const special: Record<Special, (g: GameDto) => boolean> = {
  favorites: (g) => g.favorite,
  multi: (g) => new Set(active(g).map((c) => c.platform)).size > 1 || humbleBundles(active(g)).length > 1,
  keys: (g) => active(g).some((c) => c.kind === 'key'),
  untagged: (g) => g.tags.length === 0,
  missing: (g) => g.copies.length > 0 && active(g).length === 0,
  hidden: (g) => g.hidden,
};

/** Text work per game is done once, not on every keystroke. Entries vanish with the game object. */
interface Keys { search: string; sort: string; tags: Set<string> }
const cache = new WeakMap<GameDto, Keys>();
function keys(g: GameDto): Keys {
  let k = cache.get(g);
  if (!k) {
    k = {
      search: normalizeTitle(`${g.title} ${g.copies.map((c) => c.title).join(' ')} ${g.developer ?? ''}`),
      sort: sortTitle(g.title),
      tags: new Set(g.tags.map((t) => t.name.toLowerCase())),
    };
    cache.set(g, k);
  }
  return k;
}

type Skip = 'platforms' | 'statuses' | 'only' | null;
export function filterGames(games: GameDto[], f: Filters, skip: Skip = null): GameDto[] {
  const words = f.q.trim() ? normalizeTitle(f.q).split(' ') : [];
  const tags = f.tags.map((x) => x.toLowerCase());
  const not = f.not.map((x) => x.toLowerCase());
  return games.filter((g) => {
    if (g.hidden && (f.only !== 'hidden' || skip === 'only')) return false;
    if (skip !== 'only' && f.only && !special[f.only](g)) return false;
    // Platforms and statuses: any of the picked ones. Tags: all of them.
    if (skip !== 'platforms' && f.platforms.length && !g.copies.some((c) => f.platforms.includes(c.platform))) return false;
    if (skip !== 'statuses' && f.statuses.length && !f.statuses.includes(g.status)) return false;
    if (tags.length || not.length) {
      const own = keys(g).tags;
      if (!tags.every((x) => own.has(x)) || not.some((x) => own.has(x))) return false;
    }
    if (words.length) {
      if (!words.every((w) => keys(g).search.includes(w))) return false;
    }
    return true;
  });
}

const desc = (a: string | number | null, b: string | number | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? 1 : -1);
const collator = new Intl.Collator('en', { numeric: true });
export function sortGames(games: GameDto[], sort: Sort): GameDto[] {
  const by: Record<Sort, (a: GameDto, b: GameDto) => number> = {
    title: () => 0,
    played: (a, b) => desc(a.lastPlayedAt, b.lastPlayedAt),
    playtime: (a, b) => desc(a.playtimeMin, b.playtimeMin),
    added: (a, b) => desc(a.addedAt, b.addedAt),
    year: (a, b) => desc(a.year, b.year),
  };
  return [...games].sort((a, b) => by[sort](a, b) || collator.compare(keys(a).sort, keys(b).sort));
}

export function counts(games: GameDto[], f: Filters) {
  const tally = <T,>(list: GameDto[], of: (g: GameDto) => Iterable<T>) => {
    const m = new Map<T, number>();
    for (const g of list) for (const x of new Set(of(g))) m.set(x, (m.get(x) ?? 0) + 1);
    return m;
  };
  const visible = filterGames(games, f, 'only');
  const shown = filterGames(games, f);
  return {
    platforms: tally(filterGames(games, f, 'platforms'), (g) => g.copies.map((c) => c.platform)),
    statuses: tally(filterGames(games, f, 'statuses'), (g) => [g.status]),
    tags: tally(shown, (g) => g.tags.filter((t) => t.kind !== 'feature').map((t) => t.name)),
    features: tally(shown, (g) => g.tags.filter((t) => t.kind === 'feature').map((t) => t.name)),
    special: new Map((Object.keys(SPECIAL) as Special[]).map((k) => [k, k === 'hidden' ? games.filter((g) => g.hidden).length : visible.filter(special[k]).length])),
  };
}

/** Pairs like "Dark Souls: Remastered" and "Dark Souls". Suggestions only; the user decides. */
export function possibleDuplicates(games: GameDto[], distinct: string[] = []): { key: string; games: GameDto[] }[] {
  const skip = new Set(distinct);
  return [...Map.groupBy(games.filter((g) => !g.hidden), (g) => kindOfTitle(g.category) + looseTitle(g.title))].filter(([key, g]) => g.length > 1 && !skip.has(key)).map(([key, g]) => ({ key, games: g }));
}

export function playtime(min: number | null): string {
  if (min === null) return '–';
  if (min === 0) return t('Not played');
  return min < 60 ? `${min} min` : `${num(min / 60, { maximumFractionDigits: min < 600 ? 1 : 0 })} h`;
}
export function ago(iso: string | null): string {
  if (!iso) return '–';
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  const rtf = new Intl.RelativeTimeFormat(language(), { numeric: 'auto' });
  if (days < 1) return t('today');
  if (days < 45) return rtf.format(-days, 'day');
  if (days < 365) return rtf.format(-Math.round(days / 30), 'month');
  return rtf.format(-Math.round(days / 365), 'year');
}
