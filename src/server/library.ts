import { and, eq, inArray, isNotNull, notExists, sql } from 'drizzle-orm';
import type { LibraryItem, Meta } from '../connectors/types.ts';
import { PLATFORM_LABEL, isApp, kindOfTitle, type Category, type GameDto, type Platform, type Status, type TagKind } from '../shared/types.ts';
import { t, tr } from '../shared/i18n.ts';
import { canonicalTag, looseTitle, normalizeTitle } from '../shared/titles.ts';
import type { Db } from './db.ts';
import { COVER_KINDS } from './covers.ts';
import { copyLinks } from './links.ts';
import { saveMeta, steamLanguageOf } from './metadata.ts';
import { catalog, connections, copies, customCovers, distinctTitles, games, gameTags } from './schema.ts';

export class NotFound extends Error {}
export class Invalid extends Error {}

const chunks = <T>(a: T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Sources with their own store id get their own catalog row; the rest are looked up by title. */
function catalogKey(platform: Platform, externalId: string, title: string, own: boolean, category: Category) {
  if (!isApp(category)) return { catalogSource: 'item', catalogId: normalizeTitle(title) };
  return own && ['steam', 'gog', 'epic', 'itch'].includes(platform)
    ? { catalogSource: platform as string, catalogId: externalId }
    : { catalogSource: 'title', catalogId: normalizeTitle(title) };
}

export interface ApplyResult { added: number; missing: number; warnings: string[]; doubtful: number | null }
export interface ApplyOptions {
  /** The whole library was read, so absent games may be marked missing. */
  complete: boolean;
  unsure?: string[];
  /** How many games the last doubtful read returned. The same number again is believed. */
  lastDoubt?: number | null;
  /** The language of `local` in the items. */
  language?: string;
}

const plain = (title: string) => title.replace(/[™®©]/g, '').trim();

/**
 * Writes one platform's library. Only touches copies, never user edits.
 * A new copy joins an existing game when the title matches on another platform; existing
 * copies never move, so manual merges and splits survive every sync.
 */
export async function applyLibrary(db: Db, conn: { id: string; userId: string; platform: Platform; kind: string }, fetched: LibraryItem[], { complete, unsure = [], lastDoubt = null, language }: ApplyOptions): Promise<ApplyResult> {
  const byId = new Map(fetched.filter((i) => !i.meta?.excluded).map((i) => [i.externalId, i]));
  const items = [...byId.values()];
  const own = conn.kind !== 'import';
  const warnings: string[] = [];

  const withMeta = fetched.filter((i) => i.meta && !i.metaCached && own && ['epic', 'itch'].includes(conn.platform));
  await saveMeta(db, conn.platform, withMeta.map((i) => ({ id: i.externalId, title: i.title, meta: i.meta! })));

  const local = fetched.filter((i) => i.local && !i.localCached);
  if (language) await saveMeta(db, `${conn.platform}@${language}`, local.map((i) => ({ id: i.externalId, title: i.title, meta: i.local! })));

  return db.transaction(async (tx) => {
    // Two first syncs ending together would not see each other's games and add them twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${conn.userId}))`);
    const existing = await tx.select().from(copies).where(eq(copies.userId, conn.userId));
    const mine = new Map(existing.filter((c) => c.connectionId === conn.id).map((c) => [c.externalId, c]));
    const skip = new Set(unsure);
    const active = [...mine.values()].filter((c) => !c.missingSince);

    const gone = active.filter((c) => !byId.has(c.externalId) && !skip.has(c.externalId));
    let markMissing = complete && conn.kind === 'account';
    let doubtful: number | null = null;
    if (markMissing && gone.length > active.length / 2 && (active.length >= 20 || items.length === 0) && lastDoubt !== items.length) {
      markMissing = false;
      doubtful = items.length;
      warnings.push(t('{store} returned {n} games instead of {before}. That looks like a fault, so nothing was marked as gone. If it is right, sync again.', { store: PLATFORM_LABEL[conn.platform], n: items.length, before: active.length }));
    }

    type Slot = { gameId: string; platform: Platform; externalId: string; strict: boolean };
    const byTitle = new Map<string, Slot[]>();
    const byStoreId = new Map<string, string>();
    // Two store entries with one title on the same platform are different games (Prey 2006, Prey 2017).
    // Humble keys and imports are exempt: they have no store id to tell them apart.
    const strict = own && conn.platform !== 'humble';
    const remember = (norm: string, s: Slot) => {
      byTitle.set(norm, [...(byTitle.get(norm) ?? []), s]);
      if (s.strict) byStoreId.set(`${s.platform}:${s.externalId}`, s.gameId);
    };
    const chosen = new Map((await tx.select({ id: games.id, category: games.category }).from(games).where(and(eq(games.userId, conn.userId), isNotNull(games.category)))).map((g) => [g.id, g.category!]));
    for (const c of existing) remember(kindOfTitle(chosen.get(c.gameId) ?? c.category) + c.normTitle, { gameId: c.gameId, platform: c.platform, externalId: c.externalId, strict: c.catalogSource !== 'title' });

    const newGames: (typeof games.$inferInsert)[] = [];
    const newCopies: (typeof copies.$inferInsert)[] = [];
    const updates: { id: string; item: LibraryItem }[] = [];
    const placed = new Map<string, string>();

    for (const item of items) {
      const old = mine.get(item.externalId);
      if (old) { updates.push({ id: old.id, item }); continue; }
      const platform = item.platform ?? conn.platform;
      const category = item.category ?? 'game';
      const norm = normalizeTitle(item.title);
      const slot = kindOfTitle(category) + norm;
      let gameId = strict ? byStoreId.get(`${platform}:${item.externalId}`) : undefined;
      if (!gameId && item.sameAs) gameId = mine.get(item.sameAs)?.gameId ?? placed.get(item.sameAs);
      if (!gameId) {
        const slots = byTitle.get(slot) ?? [];
        const taken = new Set(strict ? slots.filter((s) => s.strict && s.platform === platform).map((s) => s.gameId) : []);
        gameId = slots.find((s) => !taken.has(s.gameId))?.gameId;
      }
      if (!gameId) {
        gameId = crypto.randomUUID();
        newGames.push({ id: gameId, userId: conn.userId, title: plain(item.title) });
      }
      placed.set(item.externalId, gameId);
      remember(slot, { gameId, platform, externalId: item.externalId, strict });
      newCopies.push({
        userId: conn.userId, gameId, connectionId: conn.id, platform, externalId: item.externalId, title: item.title, normTitle: norm,
        kind: item.kind ?? 'owned', category, storeUrl: item.storeUrl, bundle: item.bundle, playtimeMin: item.playtimeMin, lastPlayedAt: item.lastPlayedAt, acquiredAt: item.acquiredAt,
        ...catalogKey(platform, item.externalId, item.title, conn.kind === 'account' || (conn.kind === 'demo' && (platform === 'steam' || platform === 'gog')), category),
      });
    }

    for (const c of chunks(newGames)) await tx.insert(games).values(c);
    for (const c of chunks(newCopies)) await tx.insert(copies).values(c);
    for (const c of chunks(updates)) {
      const rows = c.map(({ id, item }) => sql`(${id}, ${item.title}, ${item.storeUrl ?? null}, ${item.bundle ?? null}, ${item.playtimeMin ?? null}::int, ${item.kind ?? 'owned'}, ${item.category ?? null}::text, ${item.lastPlayedAt?.toISOString() ?? null}::timestamptz)`);
      await tx.execute(sql`update copies set title = v.title, store_url = coalesce(v.url, copies.store_url), bundle = coalesce(v.bundle, copies.bundle), playtime_min = coalesce(v.play, copies.playtime_min),
        last_played_at = coalesce(v.last, copies.last_played_at), kind = v.kind, missing_since = null, category = coalesce(v.category, copies.category),
        catalog_source = case when v.category in ('book', 'audio', 'video', 'other') then 'item' when v.category is not null and copies.catalog_source = 'item' then 'title' else copies.catalog_source end
        from (values ${sql.join(rows, sql`, `)}) as v(id, title, url, bundle, play, kind, category, last) where copies.id = v.id`);
    }
    if (markMissing) for (const c of chunks(gone)) await tx.update(copies).set({ missingSince: new Date() }).where(inArray(copies.id, c.map((x) => x.id)));
    return { added: newCopies.length, missing: markMissing ? gone.length : 0, warnings, doubtful };
  });
}

/** `original` gives every title in English, as it is stored. A file that is read back in needs that to find its games. */
export async function getLibrary(db: Db, userId: string, { original = false } = {}): Promise<GameDto[]> {
  const [gameRows, copyRows, tagRows, conns, coverRows] = await Promise.all([
    db.select().from(games).where(eq(games.userId, userId)),
    db.select().from(copies).where(eq(copies.userId, userId)),
    db.select({ gameId: gameTags.gameId, name: gameTags.name, mode: gameTags.mode }).from(gameTags).innerJoin(games, eq(games.id, gameTags.gameId)).where(eq(games.userId, userId)),
    db.select({ id: connections.id, name: connections.accountName, kind: connections.kind, platform: connections.platform, language: connections.language }).from(connections).where(eq(connections.userId, userId)),
    db.select({ gameId: customCovers.gameId, url: customCovers.url, updatedAt: customCovers.updatedAt }).from(customCovers).innerJoin(games, eq(games.id, customCovers.gameId)).where(eq(games.userId, userId)),
  ]);
  // The time in the address makes browsers fetch a replaced image again.
  const chosenCover = new Map(coverRows.map((r) => [r.gameId, r.url ?? `/api/covers/${r.gameId}?v=${r.updatedAt.getTime()}`]));
  // Only the catalog rows this library uses: direct ones, then the Steam games they were matched to.
  const direct = await db.selectDistinct({ source: catalog.source, id: catalog.id, meta: catalog.meta, steamAppId: catalog.steamAppId })
    .from(catalog).innerJoin(copies, and(eq(copies.catalogSource, catalog.source), eq(copies.catalogId, catalog.id))).where(eq(copies.userId, userId));
  const meta = new Map(direct.map((r) => [`${r.source}:${r.id}`, r]));
  const matched = [...new Set(direct.map((r) => r.steamAppId).filter((x): x is string => !!x && !meta.has(`steam:${x}`)))];
  for (const c of chunks(matched)) {
    for (const r of await db.select({ source: catalog.source, id: catalog.id, meta: catalog.meta, steamAppId: catalog.steamAppId }).from(catalog).where(and(eq(catalog.source, 'steam'), inArray(catalog.id, c)))) meta.set(`steam:${r.id}`, r);
  }

  const covers = await db.selectDistinct({ source: catalog.source, id: catalog.id, meta: catalog.meta, steamAppId: catalog.steamAppId })
    .from(catalog).innerJoin(copies, eq(copies.normTitle, catalog.id)).where(and(eq(copies.userId, userId), inArray(catalog.source, [...COVER_KINDS])));
  for (const r of covers) meta.set(`${r.source}:${r.id}`, r);

  // Titles and summaries in the language of the store account, where that is not English.
  const steamIn = original ? undefined : await steamLanguageOf(db, userId);
  const languages = new Map<string, string>(original ? [] : conns.filter((c) => c.language && c.language !== 'en').map((c) => [c.id, c.language!]));
  const local = new Map<string, Meta>();
  const localSources = [...new Set([...(steamIn ? [`steam@${steamIn}`] : []), ...conns.filter((c) => languages.has(c.id)).map((c) => `${c.platform}@${c.language}`)])];
  const usedIds = localSources.length ? [...new Set([...meta.values()].filter((r) => ['steam', 'epic'].includes(r.source)).map((r) => r.id))] : [];
  for (const c of chunks(usedIds)) {
    for (const r of await db.select({ source: catalog.source, id: catalog.id, meta: catalog.meta }).from(catalog).where(and(inArray(catalog.source, localSources), inArray(catalog.id, c)))) local.set(`${r.source}:${r.id}`, r.meta);
  }
  const localOf = (source: string, id: string, l: string | undefined) => (l ? local.get(`${source}@${l}:${id}`) : undefined);
  const localCopy = (c: (typeof copyRows)[number]) => localOf(c.catalogSource, c.catalogId, c.catalogSource === 'steam' ? steamIn : languages.get(c.connectionId));
  const withLocal = (m: Meta, l: Meta | undefined): Meta => (l?.summary ? { ...m, summary: l.summary } : m);

  const account = new Map(conns.map((c) => [c.id, c]));
  const copiesOf = Map.groupBy(copyRows, (c) => c.gameId);
  const tagsOf = Map.groupBy(tagRows, (t) => t.gameId);
  const iso = (d: Date | null) => d?.toISOString() ?? null;

  return gameRows.map((g) => {
    const own = copiesOf.get(g.id) ?? [];
    const kinds = own.map((c) => c.category);
    // Most stores list software among the games. Humble's bundle names and Steam's data tell them apart.
    const software = kinds.includes('software') || own.some((c) => {
      const row = isApp(c.category) ? meta.get(`${c.catalogSource}:${c.catalogId}`) : undefined;
      return row?.meta.software || (row?.steamAppId && meta.get(`steam:${row.steamAppId}`)?.meta.software);
    });
    const category = g.category ?? (software ? 'software' : kinds.includes('game') ? 'game' : kinds[0] ?? 'game');
    const metas: { from: string; meta: Meta }[] = [];
    if (!isApp(category)) {
      for (const norm of new Set(own.map((c) => c.normTitle))) {
        const found = meta.get(`${category}:${norm}`);
        if (found) metas.push({ from: tr('public catalogs'), meta: found.meta });
      }
    }
    for (const c of own) {
      const row = meta.get(`${c.catalogSource}:${c.catalogId}`);
      // Moved out of the games by the user: tags borrowed by title belong to some game.
      if (!row || (!isApp(category) && c.catalogSource === 'title')) continue;
      metas.push({ from: PLATFORM_LABEL[c.platform], meta: withLocal(row.meta, localCopy(c)) });
      const steam = row.steamAppId ? meta.get(`steam:${row.steamAppId}`) : undefined;
      if (steam) metas.push({ from: 'Steam', meta: withLocal(steam.meta, localOf('steam', row.steamAppId!, steamIn)) });
    }
    const pick = <K extends keyof Meta>(k: K): Meta[K] | null => {
      const steamFirst = [...metas].sort((a, b) => Number(b.from === 'Steam') - Number(a.from === 'Steam'));
      return steamFirst.find((m) => m.meta[k] !== undefined && m.meta[k] !== null)?.meta[k] ?? null;
    };

    const edits = tagsOf.get(g.id) ?? [];
    const removed = new Set(edits.filter((t) => t.mode === 'hide').map((t) => t.name.toLowerCase()));
    const imported = new Set(metas.flatMap((m) => m.meta.tags.map((t) => t.name.toLowerCase())));
    const bought = own.map((c) => c.acquiredAt?.getTime()).filter((x): x is number => x !== undefined);
    const tags = new Map<string, { name: string; kind: TagKind; from: string }>();
    for (const x of edits) if (x.mode === 'add') tags.set(x.name.toLowerCase(), { name: x.name, kind: 'mine', from: tr('You') });
    for (const m of metas) for (const t of m.meta.tags) {
      const key = t.name.toLowerCase();
      if (!tags.has(key) && !removed.has(key)) tags.set(key, { ...t, from: m.from });
    }

    // A file row and the real account can describe the same copy. Count its play time once.
    const real = new Set(own.filter((c) => account.get(c.connectionId)?.kind !== 'import').map((c) => c.platform));
    const played = own.filter((c) => account.get(c.connectionId)?.kind !== 'import' || !real.has(c.platform)).map((c) => c.playtimeMin).filter((x): x is number => x !== null);
    const last = own.map((c) => c.lastPlayedAt).filter((x): x is Date => x !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    // A title the user typed stays. Only one that still is the store's own gets the store's translation.
    const source = own.find((c) => plain(c.title) === g.title && localCopy(c)?.title);
    return {
      id: g.id, title: source ? plain(localCopy(source)!.title!) : g.title, category, cover: chosenCover.get(g.id) ?? pick('cover') as string | null, coverChosen: chosenCover.has(g.id), year: pick('year') as number | null, developer: pick('developer') as string | null, summary: pick('summary') as string | null,
      status: g.status ?? (played.some((m) => m > 0) || last ? 'played' : 'unplayed'), statusChosen: g.status !== null, favorite: g.favorite, hidden: g.hidden, notes: g.notes, addedAt: (bought.length ? new Date(Math.min(...bought)) : g.createdAt).toISOString(),
      playtimeMin: played.length ? played.reduce((a, b) => a + b, 0) : null, lastPlayedAt: iso(last),
      tags: [...tags.values()], removedTags: edits.filter((t) => t.mode === 'hide' && imported.has(t.name.toLowerCase())).map((t) => t.name),
      copies: own.map((c) => ({
        id: c.id, platform: c.platform, account: account.get(c.connectionId)?.name ?? '', title: localCopy(c)?.title ?? c.title, bundle: c.bundle, links: copyLinks(c), playtimeMin: c.playtimeMin,
        lastPlayedAt: iso(c.lastPlayedAt), acquiredAt: iso(c.acquiredAt), kind: c.kind, missingSince: iso(c.missingSince), manual: account.get(c.connectionId)?.kind === 'import',
      })),
    };
  });
}

/** Keeps only ids that belong to this user. Every write goes through here. */
async function owned(db: Db, userId: string, ids: string[]): Promise<string[]> {
  const rows = (await Promise.all(chunks([...new Set(ids)]).map((c) => db.select({ id: games.id }).from(games).where(and(eq(games.userId, userId), inArray(games.id, c)))))).flat();
  if (!rows.length) throw new NotFound(t('Game not found.'));
  return rows.map((r) => r.id);
}

export interface GamePatch { title?: string; category?: Category; status?: Status; favorite?: boolean; hidden?: boolean; notes?: string; addTags?: string[]; removeTags?: string[]; restoreTags?: string[] }

export async function updateGames(db: Db, userId: string, ids: string[], patch: GamePatch): Promise<void> {
  const own = await owned(db, userId, ids);
  const { addTags = [], removeTags = [], restoreTags = [], ...fields } = patch;
  await db.transaction(async (tx) => {
    for (const c of chunks(own)) {
      if (Object.keys(fields).length) await tx.update(games).set(fields).where(inArray(games.id, c));
      const drop = async (names: string[], mode: 'add' | 'hide') => {
        if (names.length) await tx.delete(gameTags).where(and(inArray(gameTags.gameId, c), eq(gameTags.mode, mode), inArray(sql`lower(${gameTags.name})`, names.map((n) => n.toLowerCase()))));
      };
      const put = async (names: string[], mode: 'add' | 'hide') => {
        for (const v of chunks(c.flatMap((gameId) => names.map((name) => ({ gameId, name, mode }))))) await tx.insert(gameTags).values(v).onConflictDoNothing();
      };
      const adding = addTags.map(canonicalTag).filter(Boolean);
      await drop([...adding, ...restoreTags], 'hide');
      await drop([...adding, ...removeTags], 'add');
      await put(adding, 'add');
      await put(removeTags, 'hide');
    }
  });
}

const IMAGE_TYPES: [string, (b: Buffer) => boolean][] = [
  ['image/jpeg', (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))],
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
];

/** A link is stored as given and opened only by the browser: this server never fetches it. */
export async function setCover(db: Db, userId: string, gameId: string, cover: { url: string } | { image: string } | null): Promise<void> {
  await owned(db, userId, [gameId]);
  if (!cover) { await db.delete(customCovers).where(eq(customCovers.gameId, gameId)); return; }
  let row: { url: string | null; image: string | null; mime: string | null };
  if ('url' in cover) row = { url: cover.url, image: null, mime: null };
  else {
    const bytes = Buffer.from(cover.image.replace(/^data:[^,]*,/, ''), 'base64');
    if (bytes.length > 3 * 1024 * 1024) throw new Invalid(t('That image is larger than 3 MB.'));
    // The type comes from the bytes, not from what the sender says. SVG can hold scripts, so it is not accepted.
    const mime = IMAGE_TYPES.find(([, is]) => is(bytes))?.[0];
    if (!mime) throw new Invalid(t('Use a JPG, PNG or WebP image.'));
    row = { url: null, image: bytes.toString('base64'), mime };
  }
  const values = { ...row, updatedAt: new Date() };
  await db.insert(customCovers).values({ gameId, ...values }).onConflictDoUpdate({ target: customCovers.gameId, set: values });
}

export async function readCover(db: Db, userId: string, gameId: string): Promise<{ mime: string; bytes: Buffer }> {
  const [r] = await db.select({ image: customCovers.image, mime: customCovers.mime }).from(customCovers).innerJoin(games, eq(games.id, customCovers.gameId)).where(and(eq(customCovers.gameId, gameId), eq(games.userId, userId)));
  if (!r?.image || !r.mime) throw new NotFound(t('Cover not found.'));
  return { mime: r.mime, bytes: Buffer.from(r.image, 'base64') };
}

/** Moves every copy and user edit of the other games into the target. */
export async function mergeGames(db: Db, userId: string, targetId: string, otherIds: string[]): Promise<void> {
  const mine = await owned(db, userId, [targetId, ...otherIds]);
  if (!mine.includes(targetId)) throw new NotFound(t('Game not found.'));
  const others = mine.filter((i) => i !== targetId);
  if (!others.length) throw new Invalid(t('Pick at least two games to merge.'));
  await db.transaction(async (tx) => {
    const rows = await tx.select().from(games).where(inArray(games.id, [targetId, ...others]));
    const target = rows.find((r) => r.id === targetId);
    if (!target) throw new NotFound(t('Game not found.'));
    const rest = rows.filter((r) => r.id !== targetId);
    await tx.update(copies).set({ gameId: targetId }).where(inArray(copies.gameId, others));
    const tags = await tx.select().from(gameTags).where(inArray(gameTags.gameId, others));
    if (tags.length) await tx.insert(gameTags).values(tags.map((t) => ({ ...t, gameId: targetId }))).onConflictDoNothing();
    const covers = await tx.select({ gameId: customCovers.gameId }).from(customCovers).where(inArray(customCovers.gameId, [targetId, ...others]));
    if (covers.length && !covers.some((c) => c.gameId === targetId)) await tx.update(customCovers).set({ gameId: targetId }).where(eq(customCovers.gameId, covers[0]!.gameId));
    await tx.update(games).set({
      favorite: rows.some((r) => r.favorite),
      hidden: rows.every((r) => r.hidden),
      category: target.category ?? rest.find((r) => r.category)?.category ?? null,
      status: target.status ?? rest.find((r) => r.status)?.status ?? null,
      notes: rows.map((r) => r.notes.trim()).filter(Boolean).join('\n\n'),
    }).where(eq(games.id, targetId));
    await tx.delete(games).where(inArray(games.id, others));
  });
}

/** Undoes a wrong merge: moves one copy into a game of its own. */
export async function splitCopy(db: Db, userId: string, copyId: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [copy] = await tx.select().from(copies).where(and(eq(copies.id, copyId), eq(copies.userId, userId)));
    if (!copy) throw new NotFound(t('Copy not found.'));
    const siblings = await tx.select({ id: copies.id }).from(copies).where(eq(copies.gameId, copy.gameId));
    if (siblings.length < 2) throw new Invalid(t('This game has only one copy.'));
    const id = crypto.randomUUID();
    await tx.insert(games).values({ id, userId, title: copy.title });
    await tx.update(copies).set({ gameId: id }).where(eq(copies.id, copyId));
    await tx.insert(distinctTitles).values({ userId, key: kindOfTitle(copy.category) + looseTitle(copy.title) }).onConflictDoNothing();
    return id;
  });
}

/** Removes games that no platform entry points to any more. */
export async function dropEmptyGames(db: Db, userId: string): Promise<void> {
  await db.delete(games).where(and(eq(games.userId, userId), notExists(db.select({ x: sql`1` }).from(copies).where(eq(copies.gameId, games.id)))));
}
