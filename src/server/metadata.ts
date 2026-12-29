import { and, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { Meta } from '../connectors/types.ts';
import { RateLimitError, pool, type Http } from '../connectors/http.ts';
import { canonicalTag, normalizeTitle, withoutEdition } from '../shared/titles.ts';
import type { Db } from './db.ts';
import { COVER_KINDS, findCover, type CoverKind } from './covers.ts';
import { catalog, copies, games } from './schema.ts';

/** Public, login-free store lookups. Results go to the shared catalog. */

const STEAM_FEATURES: Record<number, string> = {
  1: 'Multiplayer', 2: 'Singleplayer', 9: 'Co-op', 20: 'MMO', 22: 'Achievements', 23: 'Cloud saves', 24: 'Split screen',
  28: 'Controller support', 30: 'Workshop', 36: 'Online PvP', 38: 'Online co-op', 39: 'Split screen co-op', 49: 'PvP', 53: 'VR', 54: 'VR only',
};
const FEATURE_NAMES = new Set(Object.values(STEAM_FEATURES));
/** Steam users also tag games "Singleplayer" or "Co-op". Count those as features, not genres. */
const kindOf = (name: string) => (FEATURE_NAMES.has(name) ? 'feature' as const : 'tag' as const);
const STEAM_API = 'https://api.steampowered.com';
const MAX_TAGS = 12;

let tagNames: Promise<Map<number, string>> | undefined;
const steamTagNames = (http: Http) => (tagNames ??= http
  .json(`${STEAM_API}/IStoreService/GetTagList/v1/?language=english`)
  .then((r) => new Map<number, string>(r.response.tags.map((t: any) => [t.tagid, t.name])))
  .catch((e) => { tagNames = undefined; throw e; }));

export function parseSteamItem(i: any, names: Map<number, string>): Meta {
  const a = i.assets ?? {};
  const asset = (f?: string) => (f && a.asset_url_format ? `https://shared.steamstatic.com/store_item_assets/${a.asset_url_format.replace('${FILENAME}', f)}` : undefined);
  const cats: number[] = [...(i.categories?.supported_player_categoryids ?? []), ...(i.categories?.feature_categoryids ?? []), ...(i.categories?.controller_categoryids ?? [])];
  const released = i.release?.original_release_date ?? i.release?.steam_release_date;
  return {
    title: i.name,
    software: i.type === 6,
    cover: asset(a.library_capsule) ?? asset(a.header),
    year: released ? new Date(released * 1000).getUTCFullYear() : undefined,
    developer: i.basic_info?.developers?.[0]?.name ?? i.basic_info?.publishers?.[0]?.name,
    summary: i.basic_info?.short_description || undefined,
    storeUrl: `https://store.steampowered.com/app/${i.appid}/`,
    tags: [
      ...(i.tagids ?? []).slice(0, MAX_TAGS).map((t: number) => names.get(t)).filter(Boolean).map((n: string) => canonicalTag(n)).map((name: string) => ({ name, kind: kindOf(name) })),
      ...[...new Set(cats)].map((c) => STEAM_FEATURES[c]).filter(Boolean).map((n) => ({ name: n!, kind: 'feature' as const })),
    ],
  };
}

export async function fetchSteamMeta(http: Http, ids: string[]): Promise<Map<string, Meta>> {
  const names = await steamTagNames(http);
  const q = {
    ids: ids.map((i) => ({ appid: Number(i) })), context: { language: 'english', country_code: 'US' },
    data_request: { include_tag_count: 20, include_assets: true, include_basic_info: true, include_release: true },
  };
  const r = await http.json(`${STEAM_API}/IStoreBrowseService/GetItems/v1/?${new URLSearchParams({ input_json: JSON.stringify(q) })}`);
  // Delisted apps come back without a name. Record them as empty so they are not asked for every time.
  const out = new Map<string, Meta>(ids.map((i) => [i, { tags: [], software: false }]));
  for (const i of r.response?.store_items ?? []) if (i.success === 1 && i.name) out.set(String(i.appid ?? i.id), parseSteamItem(i, names));
  return out;
}

export function parseGogGame(r: any): Meta {
  const e = r._embedded ?? {};
  // "properties" are GOG's tags; "tags" are its genres.
  const tags = [...new Set([...(e.tags ?? []), ...(e.properties ?? [])].map((t: any) => canonicalTag(t.name)))].slice(0, MAX_TAGS);
  const day = e.product?.globalReleaseDate ?? e.product?.gogReleaseDate;
  return {
    title: e.product?.title,
    cover: r._links?.boxArtImage?.href,
    year: day ? new Date(day).getUTCFullYear() : undefined,
    developer: e.developers?.[0]?.name,
    storeUrl: r._links?.store?.href,
    tags: [
      ...tags.map((name) => ({ name, kind: kindOf(name) })),
      ...(e.features ?? []).map((f: any) => ({ name: canonicalTag(f.name), kind: 'feature' as const })),
    ],
  };
}

async function fetchGogMeta(http: Http, id: string): Promise<Meta> {
  const r = await http.text(`https://api.gog.com/v2/games/${encodeURIComponent(id)}?locale=en-US`);
  return r.status === 200 ? parseGogGame(JSON.parse(r.body)) : { tags: [] };
}

/** Exact title, else the same title under one edition name. A wrong match means wrong tags, so prefer none. */
export async function findOnSteam(http: Http, title: string): Promise<string | null> {
  const r = await http.json(`https://store.steampowered.com/api/storesearch/?${new URLSearchParams({ term: title.replace(/[™®©]/g, '').slice(0, 100), l: 'english', cc: 'US' })}`);
  const apps: any[] = (r.items ?? []).filter((i: any) => i.type === 'app');
  const exact = apps.filter((i) => normalizeTitle(i.name) === normalizeTitle(title));
  const base = withoutEdition(title);
  const hits = exact.length || !base ? exact : apps.filter((i) => withoutEdition(i.name) === base);
  return hits.length === 1 ? String(hits[0].id) : null;
}

const same = (a: string, b: string) => {
  const clean = (s: string) => normalizeTitle(s).replace(/\b(inc|llc|ltd|games?|studios?|entertainment|interactive)\b/g, '').replace(/\s+/g, ' ').trim();
  const [x, y] = [clean(a), clean(b)];
  return x.includes(y) || y.includes(x);
};

const days = (n: number) => new Date(Date.now() - n * 86_400_000);

export async function saveMeta(db: Db, source: string, rows: { id: string; title: string; meta: Meta }[]) {
  for (let i = 0; i < rows.length; i += 200) {
    await db.insert(catalog).values(rows.slice(i, i + 200).map((r) => ({ source, id: r.id, title: r.title, meta: r.meta, fetchedAt: new Date() })))
      .onConflictDoUpdate({ target: [catalog.source, catalog.id], set: { title: sql`excluded.title`, meta: sql`excluded.meta`, fetchedAt: sql`excluded.fetched_at` } });
  }
}

export interface EnrichOptions {
  /** Pause between cover lookups. Apple allows about 20 requests a minute. */
  coverDelay?: number;
  /** True when newer work arrived. The slow cover step then stops early; it is run again after that. */
  waiting?: () => boolean;
}

/** Fills in covers, tags and features for one user's library. Safe to stop and repeat. */
export async function enrich(db: Db, http: Http, userId: string, progress: (phase: string, done: number, total: number) => void, { coverDelay = 3200, waiting = () => false }: EnrichOptions = {}): Promise<string[]> {
  const warnings: string[] = [];

  const stale = or(isNull(catalog.fetchedAt), lt(catalog.fetchedAt, days(30)));
  const pending = (source: string) => db.selectDistinctOn([copies.catalogId], { id: copies.catalogId, title: copies.title }).from(copies)
    .leftJoin(catalog, and(eq(catalog.source, copies.catalogSource), eq(catalog.id, copies.catalogId)))
    .where(and(eq(copies.userId, userId), eq(copies.catalogSource, source), stale));

  const steamBatch = async (ids: { id: string; title: string }[]) => {
    for (let i = 0; i < ids.length; i += 50) {
      progress('Getting Steam tags', i, ids.length);
      const chunk = ids.slice(i, i + 50);
      const got = await fetchSteamMeta(http, chunk.map((x) => x.id));
      await saveMeta(db, 'steam', chunk.map((x) => ({ id: x.id, title: got.get(x.id)?.title ?? x.title, meta: got.get(x.id)! })));
    }
  };

  const step = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (e) { warnings.push(`${name}: ${e instanceof Error ? e.message : 'failed'}`); }
  };

  /** One bad item must not block the ones after it. Rate limits and a long run of failures do stop the step. */
  const tolerant = (name: string) => {
    let failed = 0;
    let inARow = 0;
    const attempt = async (fn: () => Promise<void>) => {
      try { await fn(); inARow = 0; } catch (e) {
        if (e instanceof RateLimitError || ++inARow >= 8) throw e;
        failed++;
      }
    };
    return Object.assign(attempt, { report: () => { if (failed) warnings.push(`${name}: ${failed} ${failed === 1 ? 'game' : 'games'} did not load. Longshelf will try again.`); } });
  };

  // Also the Steam games that other platforms' titles were matched to. Rows from before software was told apart are read again.
  await step('Steam tags', async () => {
    const matched = await db.selectDistinctOn([catalog.steamAppId], { id: catalog.steamAppId, title: catalog.title }).from(catalog)
      .innerJoin(copies, and(eq(copies.catalogSource, catalog.source), eq(copies.catalogId, catalog.id))).where(and(eq(copies.userId, userId), isNotNull(catalog.steamAppId)));
    const own = await db.selectDistinctOn([copies.catalogId], { id: copies.catalogId, title: copies.title }).from(copies).where(and(eq(copies.userId, userId), eq(copies.catalogSource, 'steam')));
    const wanted = new Map([...matched, ...own].map((x) => [x.id!, x.title]));
    const fresh = await db.select({ id: catalog.id }).from(catalog).where(and(eq(catalog.source, 'steam'), gt(catalog.fetchedAt, days(30)), sql`${catalog.meta} ? 'software'`));
    for (const f of fresh) wanted.delete(f.id);
    await steamBatch([...wanted].map(([id, title]) => ({ id, title })));
  });

  await step('GOG tags', async () => {
    const rows = await pending('gog');
    let done = 0;
    const attempt = tolerant('GOG tags');
    await pool(rows, 5, async (g) => {
      await attempt(async () => {
        const meta = await fetchGogMeta(http, g.id);
        await saveMeta(db, 'gog', [{ id: g.id, title: meta.title ?? g.title, meta }]);
      });
      progress('Getting GOG tags', ++done, rows.length);
    });
    attempt.report();
  });

  // Epic, Humble, itch.io and imports have few or no tags of their own. Borrow Steam's by exact title.
  await step('Matching with Steam', async () => {
    const rows = await db.selectDistinctOn([copies.catalogSource, copies.catalogId], {
      source: copies.catalogSource, id: copies.catalogId, title: copies.title, meta: catalog.meta,
    }).from(copies)
      .leftJoin(catalog, and(eq(catalog.source, copies.catalogSource), eq(catalog.id, copies.catalogId)))
      .where(and(eq(copies.userId, userId), sql`${copies.catalogSource} not in ('steam', 'gog', 'item')`,
        or(isNull(catalog.matchedAt), and(isNull(catalog.steamAppId), lt(catalog.matchedAt, days(30))))));
    const attempt = tolerant('Matching with Steam');
    for (const [i, row] of rows.entries()) {
      progress('Matching with Steam', i, rows.length);
      try {
        await attempt(async () => {
          let appId = await findOnSteam(http, row.title);
          if (appId) {
            const [known] = await db.select().from(catalog).where(and(eq(catalog.source, 'steam'), eq(catalog.id, appId)));
            const meta = known?.fetchedAt ? known.meta : (await fetchSteamMeta(http, [appId])).get(appId)!;
            if (!known?.fetchedAt) await saveMeta(db, 'steam', [{ id: appId, title: meta.title ?? row.title, meta }]);
            if (row.meta?.developer && meta.developer && !same(row.meta.developer, meta.developer)) appId = null;
          }
          const now = new Date();
          await db.insert(catalog).values({ source: row.source, id: row.id, title: row.title, meta: row.meta ?? { tags: [] }, steamAppId: appId, matchedAt: now })
            .onConflictDoUpdate({ target: [catalog.source, catalog.id], set: { steamAppId: appId, matchedAt: now } });
        });
      } catch (e) {
        if (e instanceof RateLimitError) throw new Error(`Steam is limiting requests. ${rows.length - i} games are waiting for tags. Longshelf will try again.`);
        throw e;
      }
    }
    attempt.report();
  });

  await step('Covers', async () => {
    // The user may have moved an entry, so go by the section it is listed under.
    const kind = sql<CoverKind>`coalesce(${games.category}, ${copies.category})`;
    const rows = await db.selectDistinctOn([kind, copies.normTitle], { kind, id: copies.normTitle, title: copies.title }).from(copies)
      .innerJoin(games, eq(games.id, copies.gameId))
      .leftJoin(catalog, and(sql`${catalog.source} = ${kind}`, eq(catalog.id, copies.normTitle)))
      .where(and(eq(copies.userId, userId), inArray(kind, [...COVER_KINDS]),
        or(isNull(catalog.fetchedAt), and(sql`not (${catalog.meta} ? 'cover')`, lt(catalog.fetchedAt, days(30))))));
    const steam = async (title: string): Promise<Meta | null> => {
      const id = await findOnSteam(http, title);
      return id ? (await fetchSteamMeta(http, [id])).get(id) ?? null : null;
    };
    const attempt = tolerant('Covers');
    for (const [i, row] of rows.entries()) {
      if (waiting()) return;
      progress('Finding covers', i, rows.length);
      try {
        await attempt(async () => { await saveMeta(db, row.kind, [{ id: row.id, title: row.title, meta: (await findCover(http, row.kind, row.title, steam)) ?? { tags: [] } }]); });
      } catch (e) {
        if (e instanceof RateLimitError) throw new Error(`The cover services are limiting requests. ${rows.length - i} covers are waiting. Longshelf will try again.`);
        throw e;
      }
      if (i < rows.length - 1) await new Promise((r) => setTimeout(r, coverDelay));
    }
    attempt.report();
  });
  return warnings;
}

export async function cachedMeta(db: Db, source: string, ids: string[]): Promise<Map<string, Meta>> {
  const out = new Map<string, Meta>();
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await db.select({ id: catalog.id, meta: catalog.meta }).from(catalog)
      .where(and(eq(catalog.source, source), inArray(catalog.id, ids.slice(i, i + 1000)), sql`${catalog.fetchedAt} > ${days(90).toISOString()}`));
    for (const r of rows) out.set(r.id, r.meta);
  }
  return out;
}
