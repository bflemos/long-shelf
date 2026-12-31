import { and, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { serveStatic } from '@hono/node-server/serve-static';
import { z } from 'zod';
import { connectors } from '../connectors/index.ts';
import { AuthError, UpstreamError } from '../connectors/http.ts';
import { LANGUAGES, t, tr, type Language } from '../shared/i18n.ts';
import { normalizeTitle } from '../shared/titles.ts';
import { CATEGORIES, PLATFORMS, STATUSES, type SettingsDto, type ConnectorDto, type Platform } from '../shared/types.ts';
import type { Db } from './db.ts';
import { demoLibraries } from './demo.ts';
import { csvCell, parseImport, type ImportItem, importId } from './importer.ts';
import { applyLibrary, dropEmptyGames, getLibrary, Invalid, mergeGames, NotFound, readCover, setCover, splitCopy, updateGames } from './library.ts';
import { connections, copies, distinctTitles, games, savedViews } from './schema.ts';
import { tagLabels } from './metadata.ts';
import type { Settings } from './settings.ts';
import type { SignIn } from './signin.ts';
import type { SyncService } from './sync.ts';
import type { Updater } from './updater.ts';

const tagList = z.array(z.string().trim().min(1).max(60)).max(50).optional();
const patchSchema = z.strictObject({
  title: z.string().trim().min(1).max(300).optional(),
  category: z.enum(CATEGORIES).optional(),
  status: z.enum(STATUSES).optional(),
  favorite: z.boolean().optional(),
  hidden: z.boolean().optional(),
  notes: z.string().max(20_000).optional(),
  addTags: tagList, removeTags: tagList, restoreTags: tagList,
});
const ids = z.array(z.string()).min(1).max(20_000);

export interface AppOptions {
  db: Db; sync: SyncService; userId: string;
  /** Host headers to accept. Stops other sites from reaching this server through DNS tricks. */
  allowedHosts: string[];
  webDir?: string;
  updater?: Updater;
  signIn?: SignIn;
  settings?: Settings;
}

export function createApp({ db, sync, userId: localUser, allowedHosts, webDir, updater, signIn, settings }: AppOptions) {
  const app = new Hono<{ Variables: { userId: string } }>();

  app.use(async (c, next) => {
    if (!allowedHosts.includes(c.req.header('host') ?? '')) return c.json({ error: t('Unknown host.') }, 403);
    await next();
    c.header('x-content-type-options', 'nosniff');
    c.header('referrer-policy', 'no-referrer');
    c.header('content-security-policy', "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  });
  app.use(compress());

  const api = new Hono<{ Variables: { userId: string } }>();
  api.use(bodyLimit({ maxSize: 10 * 1024 * 1024, onError: (c) => c.json({ error: t('That file is larger than 10 MB.') }, 413) }));
  api.use(async (c, next) => {
    // Other sites cannot send a custom header without a CORS preflight, which this server never allows.
    if (c.req.method !== 'GET' && c.req.header('x-longshelf') !== '1') return c.json({ error: t('Missing request header.') }, 403);
    // The one place that decides who is asking. Multi-user: read a session here.
    c.set('userId', localUser);
    c.header('cache-control', 'no-store');
    await next();
  });

  const body = async <T extends z.ZodType>(c: { req: { json(): Promise<unknown> } }, schema: T): Promise<z.infer<T>> => {
    const r = schema.safeParse(await c.req.json().catch(() => null));
    if (!r.success) throw new Invalid(t('Invalid request: {details}', { details: `${r.error.issues[0]?.path.join('.') || 'body'} ${r.error.issues[0]?.message ?? ''}`.trim() }));
    return r.data;
  };

  api.get('/library', async (c) => c.json({
    games: await getLibrary(db, c.get('userId')),
    tagLabels: await tagLabels(db, c.get('userId')),
    distinct: (await db.select({ key: distinctTitles.key }).from(distinctTitles).where(eq(distinctTitles.userId, c.get('userId')))).map((d) => d.key),
  }));
  api.post('/duplicates/dismiss', async (c) => {
    const b = await body(c, z.strictObject({ key: z.string().min(1).max(300) }));
    await db.insert(distinctTitles).values({ userId: c.get('userId'), key: b.key }).onConflictDoNothing();
    return c.json({ ok: true });
  });
  api.post('/metadata/refresh', (c) => { sync.refreshMetadata(c.get('userId')); return c.json({ ok: true }, 202); });
  api.patch('/games', async (c) => {
    const b = await body(c, z.strictObject({ ids, patch: patchSchema }));
    await updateGames(db, c.get('userId'), b.ids, b.patch);
    return c.json({ ok: true });
  });
  api.put('/games/:id/cover', async (c) => {
    const b = await body(c, z.union([
      z.strictObject({ url: z.url({ protocol: /^https$/ }).max(2000) }),
      z.strictObject({ image: z.string().max(5_000_000) }),
    ]));
    await setCover(db, c.get('userId'), c.req.param('id'), b);
    return c.json({ ok: true });
  });
  api.delete('/games/:id/cover', async (c) => { await setCover(db, c.get('userId'), c.req.param('id'), null); return c.json({ ok: true }); });
  api.get('/covers/:id', async (c) => {
    const { mime, bytes } = await readCover(db, c.get('userId'), c.req.param('id'));
    c.header('content-type', mime);
    c.header('cache-control', 'private, max-age=31536000, immutable');
    return c.body(new Uint8Array(bytes));
  });
  api.post('/games/merge', async (c) => {
    const b = await body(c, z.strictObject({ targetId: z.string(), ids }));
    await mergeGames(db, c.get('userId'), b.targetId, b.ids);
    return c.json({ ok: true });
  });
  api.post('/copies/:id/split', async (c) => c.json({ gameId: await splitCopy(db, c.get('userId'), c.req.param('id')) }));

  /** Imports and hand-added games share one "import" source. */
  const importInto = async (userId: string, items: ImportItem[]) => {
    const [conn] = await db.insert(connections).values({ userId, platform: 'other', kind: 'import', accountId: 'import', accountName: tr('Added by you') })
      .onConflictDoUpdate({ target: [connections.userId, connections.platform, connections.kind, connections.accountId], set: { accountName: 'Added by you' } }).returning();
    // A game you already have on that platform needs no second copy, only the edits from the file.
    const gameOf = new Map<string, string>();
    const before = await db.select({ gameId: copies.gameId, platform: copies.platform, title: copies.title, category: copies.category, chosen: games.category }).from(copies).innerJoin(games, eq(games.id, copies.gameId)).where(eq(copies.userId, userId));
    const have = new Map(before.map((r) => [importId(r.platform, r.chosen ?? r.category, r.title), r.gameId]));
    for (const i of items) { const g = have.get(i.externalId); if (g) gameOf.set(i.externalId, g); }
    const { added } = await applyLibrary(db, conn!, items.filter((i) => !gameOf.has(i.externalId)), { complete: false });
    for (const r of await db.select({ gameId: copies.gameId, externalId: copies.externalId }).from(copies).where(eq(copies.connectionId, conn!.id))) if (!gameOf.has(r.externalId)) gameOf.set(r.externalId, r.gameId);
    // Existing notes win over notes from a file. Group equal edits to keep the number of writes low.
    const noted = new Set((await db.select({ id: games.id }).from(games).where(and(eq(games.userId, userId), ne(games.notes, '')))).map((g) => g.id));
    const edits = items.map((i) => {
      const id = gameOf.get(i.externalId)!;
      const { notes, ...rest } = i.edits ?? {};
      return { id, patch: { ...rest, ...(notes && !noted.has(id) && { notes }), ...(i.tags.length && { addTags: i.tags }) } };
    }).filter((e) => Object.keys(e.patch).length);
    for (const group of Map.groupBy(edits, (e) => JSON.stringify(e.patch)).values()) await updateGames(db, userId, group.map((e) => e.id), group[0]!.patch);
    sync.refreshMetadata(userId);
    return { added, gameOf };
  };
  api.post('/games', async (c) => {
    const b = await body(c, z.strictObject({ title: z.string().trim().min(1).max(300), platform: z.enum(PLATFORMS), tags: tagList }));

    const externalId = `${b.platform}:${normalizeTitle(b.title)}`;
    const { added, gameOf } = await importInto(c.get('userId'), [{ externalId, title: b.title, platform: b.platform, tags: b.tags ?? [] }]);
    return c.json({ gameId: gameOf.get(externalId), added: added === 1 });
  });
  api.post('/import', async (c) => {
    const b = await body(c, z.strictObject({ text: z.string() }));
    const { items, skipped } = parseImport(b.text);
    if (!items.length) throw new Invalid(t('No games found in that file.'));
    const { added } = await importInto(c.get('userId'), items);
    return c.json({ added, already: items.length - added, skipped });
  });
  api.delete('/copies/:id', async (c) => {
    const uid = c.get('userId');
    const [row] = await db.select({ id: copies.id, kind: connections.kind, missing: copies.missingSince }).from(copies)
      .innerJoin(connections, eq(connections.id, copies.connectionId)).where(and(eq(copies.id, c.req.param('id')), eq(copies.userId, uid)));
    if (!row) throw new NotFound(t('Copy not found.'));
    if (row.kind !== 'import' && !row.missing) throw new Invalid(t('The next sync would add this again. Hide the game instead.'));
    await db.delete(copies).where(eq(copies.id, row.id));
    await dropEmptyGames(db, uid);
    return c.json({ ok: true });
  });

  api.get('/export', async (c) => {
    const json = c.req.query('format') === 'json';
    const list = await getLibrary(db, c.get('userId'), { original: !json });
    const day = new Date().toISOString().slice(0, 10);
    if (json) {
      c.header('content-disposition', `attachment; filename="longshelf-${day}.json"`);
      return c.json({ exportedAt: new Date().toISOString(), games: list });
    }
    const rows = list.map((g) => [g.title, g.category, [...new Set(g.copies.map((x) => x.platform))].join(';'), g.tags.filter((x) => x.kind !== 'mine').map((x) => x.name).join(';'), g.tags.filter((x) => x.kind === 'mine').map((x) => x.name).join(';'), g.playtimeMin ?? '', g.statusChosen ? g.status : '', g.favorite ? 'yes' : '', g.hidden ? 'yes' : '', g.year ?? '', g.developer ?? '', g.notes]);
    c.header('content-type', 'text/csv; charset=utf-8');
    c.header('content-disposition', `attachment; filename="longshelf-${day}.csv"`);
    return c.body(`\uFEFF${[['title', 'type', 'platform', 'tags', 'my_tags', 'playtime_min', 'status', 'favorite', 'hidden', 'year', 'developer', 'notes'], ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`);
  });

  api.get('/connectors', (c) => c.json({
    connectors: connectors.map(({ platform, access, accessNote, steps, fields, browser }): ConnectorDto => ({
      platform, access, accessNote: t(accessNote), steps: steps.map((s) => ({ ...s, text: t(s.text) })),
      fields: fields.map((f) => ({ ...f, label: t(f.label), ...(f.hint && { hint: t(f.hint) }), ...(f.placeholder && { placeholder: t(f.placeholder) }) })),
      signIn: browser && signIn ? { available: signIn.available, note: browser.note ? t(browser.note) : null, closeWhenDone: 'readCookies' in browser } : null,
    })),
  }));
  api.get('/connections', async (c) => c.json({ connections: await sync.list(c.get('userId')), metadata: sync.metadataStatus(c.get('userId')) }));
  api.post('/connections', async (c) => {
    const b = await body(c, z.strictObject({ platform: z.enum(PLATFORMS), input: z.record(z.string(), z.string().max(20_000)) }));
    return c.json({ id: await sync.connect(c.get('userId'), b.platform, b.input) }, 201);
  });
  if (signIn) {
    api.get('/sign-in', (c) => c.json({ signIn: signIn.status(c.get('userId')) }));
    api.post('/sign-in', async (c) => {
      const b = await body(c, z.strictObject({ platform: z.enum(PLATFORMS), options: z.record(z.string(), z.enum(['true', 'false'])) }));
      return c.json({ signIn: await signIn.start(c.get('userId'), b.platform, b.options) }, 202);
    });
    api.delete('/sign-in', async (c) => { await signIn.cancel(c.get('userId')); return c.json({ ok: true }); });
  }
  api.post('/connections/:id/sync', async (c) => { await sync.start(c.get('userId'), c.req.param('id')); return c.json({ ok: true }, 202); });
  api.delete('/connections/:id', async (c) => {
    await sync.disconnect(c.get('userId'), c.req.param('id'), c.req.query('games') === 'keep');
    return c.json({ ok: true });
  });

  api.post('/demo', async (c) => {
    const userId = c.get('userId');
    for (const lib of demoLibraries) {
      const [conn] = await db.insert(connections).values({ userId, platform: lib.platform as Platform, kind: 'demo', accountId: 'demo', accountName: tr('Demo') }).onConflictDoNothing().returning();
      if (conn) await applyLibrary(db, conn, lib.items, { complete: true });
    }
    sync.refreshMetadata(userId);
    return c.json({ ok: true }, 201);
  });
  api.delete('/demo', async (c) => {
    await sync.removeDemo(c.get('userId'));
    return c.json({ ok: true });
  });

  api.get('/views', async (c) => c.json({ views: await db.select({ id: savedViews.id, name: savedViews.name, query: savedViews.query }).from(savedViews).where(eq(savedViews.userId, c.get('userId'))).orderBy(savedViews.createdAt) }));
  api.post('/views', async (c) => {
    const b = await body(c, z.strictObject({ name: z.string().trim().min(1).max(60), query: z.string().max(2000) }));
    const [v] = await db.insert(savedViews).values({ ...b, userId: c.get('userId') }).returning({ id: savedViews.id });
    return c.json(v, 201);
  });
  api.delete('/views/:id', async (c) => {
    await db.delete(savedViews).where(and(eq(savedViews.id, c.req.param('id')), eq(savedViews.userId, c.get('userId'))));
    return c.json({ ok: true });
  });

  if (settings) {
    const current = (): SettingsDto => ({ language: settings.language, autoSyncHours: settings.autoSyncHours });
    api.get('/settings', (c) => c.json(current()));
    api.put('/settings', async (c) => {
      settings.save(await body(c, z.strictObject({ language: z.enum(Object.keys(LANGUAGES) as [Language]), autoSyncHours: z.int().min(0).max(720) }).partial()));
      return c.json(current());
    });
  }

  if (updater) {
    api.get('/update', (c) => c.json(updater.status()));
    api.post('/update/check', async (c) => { await updater.check(); return c.json(updater.status()); });
    api.put('/update/settings', async (c) => { updater.setAuto((await body(c, z.strictObject({ auto: z.boolean() }))).auto); return c.json(updater.status()); });
    api.post('/update/install', async (c) => { updater.install((await body(c, z.strictObject({ version: z.string().max(20) }))).version); return c.json(updater.status(), 202); });
    api.delete('/update/result', (c) => { updater.dismissResult(); return c.json(updater.status()); });
  }

  api.notFound((c) => c.json({ error: t('Not found.') }, 404));
  app.route('/api', api);
  app.onError((e, c) => {
    if (e instanceof Invalid) return c.json({ error: e.message }, 400);
    if (e instanceof NotFound) return c.json({ error: e.message }, 404);
    if (e instanceof AuthError) return c.json({ error: e.message }, 422);
    if (e instanceof UpstreamError) return c.json({ error: e.message }, 502);
    console.error(e);
    return c.json({ error: t('Something went wrong. Details are in the server log.') }, 500);
  });

  if (webDir) {
    app.use(serveStatic({ root: webDir }));
    app.get('*', serveStatic({ root: webDir, path: 'index.html' }));
  }
  return app;
}
