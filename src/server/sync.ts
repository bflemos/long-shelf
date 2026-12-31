import { and, desc, eq, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { connectorFor } from '../connectors/index.ts';
import type { Connector, Credentials } from '../connectors/types.ts';
import { AuthError, CancelledError, UpstreamError, cancellable, type Http } from '../connectors/http.ts';
import { t, tr } from '../shared/i18n.ts';
import { PLATFORM_LABEL, type ConnectionDto, type Platform } from '../shared/types.ts';
import type { Db } from './db.ts';
import type { Vault } from './crypto.ts';
import { applyLibrary, dropEmptyGames, Invalid, NotFound } from './library.ts';
import { cachedMeta, enrich } from './metadata.ts';
import { connections, copies, syncRuns } from './schema.ts';

type Progress = { phase: string; done: number; total: number | null };
const shown = (p: Progress | undefined) => (p ? { ...p, phase: t(p.phase) } : null);

/**
 * Runs syncs in this process. The database holds the lock and the history, so moving the
 * work to a separate worker process later only replaces start().
 */
export class SyncService {
  #running = new Map<string, { progress: Progress; done: Promise<void>; abort: AbortController }>();
  #retries = new Map<string, { timer: NodeJS.Timeout; tries: number }>();
  #enriching = new Map<string, { progress: Progress; again: boolean; done: Promise<void>; warnings: string[] }>();
  readonly db: Db; readonly vault: Vault; readonly http: Http;
  readonly find: (p: Platform) => Connector | undefined;
  /** Pause between cover lookups, in milliseconds. */
  coverDelay = 3200;

  constructor(db: Db, vault: Vault, http: Http, find: (p: Platform) => Connector | undefined = connectorFor) {
    this.db = db; this.vault = vault; this.http = http; this.find = find;
  }

  /** Runs left open by a crash would block new ones. */
  async recover() {
    await this.db.update(syncRuns).set({ status: 'interrupted', finishedAt: new Date(), error: t('The app was closed during this sync.') }).where(eq(syncRuns.status, 'running'));
  }

  async connect(userId: string, platform: Platform, input: Record<string, string>): Promise<string> {
    const connector = this.find(platform);
    if (!connector) throw new Invalid(t('This platform cannot be connected yet.'));
    const { credentials, accountId, accountName } = await connector.authorize(input, this.http);
    // Real games would otherwise be merged into the demo ones.
    await this.removeDemo(userId);
    const [row] = await this.db.insert(connections).values({ userId, platform, accountId, accountName })
      .onConflictDoUpdate({ target: [connections.userId, connections.platform, connections.kind, connections.accountId], set: { accountName } })
      .returning({ id: connections.id });
    // A sync still using the old login must not report the new one as expired.
    await this.cancel(row!.id);
    await this.#save(row!.id, credentials);
    await this.start(userId, row!.id);
    return row!.id;
  }

  async removeDemo(userId: string) {
    const gone = await this.db.delete(connections).where(and(eq(connections.userId, userId), eq(connections.kind, 'demo'))).returning({ id: connections.id });
    if (gone.length) await dropEmptyGames(this.db, userId);
  }

  async cancel(id: string) {
    const run = this.#running.get(id);
    run?.abort.abort();
    await run?.done;
  }

  #save = (id: string, c: Credentials) => this.db.update(connections).set({ credentials: this.vault.seal(c, id), state: 'ok' }).where(eq(connections.id, id));

  async #get(userId: string, id: string) {
    const [c] = await this.db.select().from(connections).where(and(eq(connections.id, id), eq(connections.userId, userId)));
    if (!c) throw new NotFound(t('Connection not found.'));
    return c;
  }

  /** Returns once the sync has started. Await wait(id) for the end. */
  async start(userId: string, id: string): Promise<void> {
    const conn = await this.#get(userId, id);
    const connector = this.find(conn.platform);
    if (conn.kind !== 'account' || !connector) throw new Invalid(t('This source does not sync.'));
    if (!conn.credentials) throw new Invalid(t('Connect this account again first.'));
    const [run] = await this.db.insert(syncRuns).values({ connectionId: id, status: 'running' }).onConflictDoNothing().returning({ id: syncRuns.id });
    if (!run) return; // already running

    const entry = { progress: { phase: tr('Starting'), done: 0, total: null } as Progress, done: Promise.resolve(), abort: new AbortController() };
    this.#running.set(id, entry);
    entry.done = this.#run(conn, connector, run.id, entry)
      .catch((e) => console.error('sync bookkeeping failed:', e instanceof Error ? e.message : e))
      .finally(() => { this.#running.delete(id); });
  }

  async wait(id: string) { await this.#running.get(id)?.done; }
  async waitForMetadata(userId: string) { await this.#enriching.get(userId)?.done; }

  async #run(conn: typeof connections.$inferSelect, connector: Connector, runId: string, entry: { progress: Progress; abort: AbortController }) {
    const finish = (v: Partial<typeof syncRuns.$inferInsert>) => this.db.update(syncRuns).set({ ...v, finishedAt: new Date() }).where(eq(syncRuns.id, runId));
    const { signal } = entry.abort;
    try {
      let credentials: Credentials;
      try { credentials = this.vault.open(conn.credentials!, conn.id); } catch { throw new AuthError(t('The stored login cannot be read, because the key file changed. Sign in again.')); }
      const result = await connector.fetchLibrary(credentials, {
        http: cancellable(this.http, signal),
        saveCredentials: async (c) => { if (!signal.aborted) await this.#save(conn.id, c); },
        cachedMeta: (ids, language) => cachedMeta(this.db, language ? `${conn.platform}@${language}` : conn.platform, ids),
        progress: (phase, done, total) => { entry.progress = { phase, done, total }; },
      });
      if (signal.aborted) throw new CancelledError(t('Cancelled.'));
      const [last] = await this.db.select({ doubtful: syncRuns.doubtful }).from(syncRuns).where(and(eq(syncRuns.connectionId, conn.id), inArray(syncRuns.status, ['ok', 'partial']))).orderBy(desc(syncRuns.startedAt)).limit(1);
      const applied = await applyLibrary(this.db, conn, result.items, { complete: result.complete, unsure: result.unsure, lastDoubt: last?.doubtful, language: result.language });
      const warnings = [...result.warnings, ...applied.warnings];
      await this.db.update(connections).set({ state: 'ok', lastSyncAt: new Date(), language: result.language ?? null }).where(eq(connections.id, conn.id));
      await finish({ status: warnings.length ? 'partial' : 'ok', added: applied.added, missing: applied.missing, doubtful: applied.doubtful, warnings });
      this.refreshMetadata(conn.userId);
    } catch (e) {
      if (signal.aborted) { await finish({ status: 'interrupted', error: t('Cancelled.') }); return; }
      const known = e instanceof AuthError || e instanceof UpstreamError;
      if (!known) console.error(`${conn.platform} sync failed:`, e);
      await this.db.update(connections).set({ state: e instanceof AuthError ? 'needs_login' : 'error' }).where(eq(connections.id, conn.id));
      await finish({ status: 'failed', error: known ? e.message : t('Something went wrong while reading {store}. Details are in the server log.', { store: PLATFORM_LABEL[conn.platform] }) });
    }
  }

  /** Tags and covers load after the library, so games appear at once. One pass per user at a time. */
  refreshMetadata(userId: string): void {
    const current = this.#enriching.get(userId);
    if (current) { current.again = true; return; }
    const entry = { progress: { phase: tr('Getting tags and covers'), done: 0, total: null } as Progress, again: false, done: Promise.resolve(), warnings: [] as string[] };
    this.#enriching.set(userId, entry);
    entry.done = (async () => {
      do {
        entry.again = false;
        entry.warnings = await enrich(this.db, this.http, userId, (phase, done, total) => { entry.progress = { phase, done, total }; }, { waiting: () => entry.again, coverDelay: this.coverDelay });
      } while (entry.again);
      this.#lastWarnings.set(userId, entry.warnings);
      this.#retryLater(userId, entry.warnings.length > 0);
    })().catch((e) => { console.error('metadata failed:', e); }).finally(() => { this.#enriching.delete(userId); });
  }
  /** Tries unfinished lookups again after 10 minutes, then less and less often, up to 6 hours. */
  #retryLater(userId: string, needed: boolean) {
    const last = this.#retries.get(userId);
    clearTimeout(last?.timer);
    if (!needed) { this.#retries.delete(userId); return; }
    const tries = (last?.tries ?? 0) + 1;
    const timer = setTimeout(() => this.refreshMetadata(userId), Math.min(10 * 2 ** (tries - 1), 360) * 60_000).unref();
    this.#retries.set(userId, { timer, tries });
  }

  /** Picks up lookups that were cut off when the app closed. */
  async resumeMetadata() {
    for (const u of await this.db.selectDistinct({ id: copies.userId }).from(copies)) this.refreshMetadata(u.id);
  }
  #lastWarnings = new Map<string, string[]>();

  metadataStatus(userId: string) {
    return { running: shown(this.#enriching.get(userId)?.progress), warnings: this.#lastWarnings.get(userId) ?? [] };
  }

  async list(userId: string): Promise<ConnectionDto[]> {
    const rows = await this.db.select().from(connections).where(eq(connections.userId, userId)).orderBy(connections.createdAt);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const counts = new Map((await this.db.select({ id: copies.connectionId, n: sql<number>`count(distinct ${copies.gameId})::int` }).from(copies).where(and(inArray(copies.connectionId, ids), isNull(copies.missingSince))).groupBy(copies.connectionId)).map((c) => [c.id, c.n]));
    const runs = new Map((await this.db.selectDistinctOn([syncRuns.connectionId]).from(syncRuns).where(and(inArray(syncRuns.connectionId, ids), ne(syncRuns.status, 'running'))).orderBy(syncRuns.connectionId, desc(syncRuns.startedAt))).map((r) => [r.connectionId, r]));
    return rows.map((c) => {
      const run = runs.get(c.id);
      return {
        id: c.id, platform: c.platform, kind: c.kind, account: c.accountName, state: c.state, lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
        gameCount: counts.get(c.id) ?? 0, running: shown(this.#running.get(c.id)?.progress),
        lastRun: run ? { status: run.status, added: run.added, missing: run.missing, finishedAt: run.finishedAt?.toISOString() ?? null, error: run.error, warnings: run.warnings } : null,
      };
    });
  }

  /** keepGames: forget the login but leave the games, frozen as they are. */
  async disconnect(userId: string, id: string, keepGames: boolean): Promise<void> {
    await this.#get(userId, id);
    await this.cancel(id);
    if (keepGames) {
      await this.db.update(connections).set({ credentials: null, state: 'disconnected' }).where(eq(connections.id, id));
      return;
    }
    await this.db.delete(connections).where(eq(connections.id, id));
    await dropEmptyGames(this.db, userId);
  }

  async syncDue(hours: number): Promise<void> {
    const due = await this.db.select({ id: connections.id, userId: connections.userId }).from(connections).where(and(
      eq(connections.kind, 'account'), inArray(connections.state, ['ok', 'error']), sql`${connections.credentials} is not null`,
      or(isNull(connections.lastSyncAt), lt(connections.lastSyncAt, new Date(Date.now() - hours * 3_600_000)))));
    for (const c of due) await this.start(c.userId, c.id);
  }
}
