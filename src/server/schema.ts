import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import type { Meta } from '../connectors/types.ts';
import type { Category, Platform, Status } from '../shared/types.ts';

const id = () => text('id').primaryKey().$defaultFn(() => crypto.randomUUID());
const ts = (name: string) => timestamp(name, { withTimezone: true });
const owner = () => text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' });

/** Every private row carries user_id from day one, so adding accounts later needs no data migration. */
export const users = pgTable('users', {
  id: id(),
  name: text('name').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const connections = pgTable('connections', {
  id: id(),
  userId: owner(),
  platform: text('platform').$type<Platform>().notNull(),
  kind: text('kind').$type<'account' | 'import' | 'demo'>().notNull().default('account'),
  accountId: text('account_id').notNull(),
  accountName: text('account_name').notNull(),
  credentials: text('credentials'),
  state: text('state').$type<'ok' | 'needs_login' | 'error' | 'disconnected'>().notNull().default('ok'),
  lastSyncAt: ts('last_sync_at'),
  /** The language this account is set to on the store. Null = the store did not say. */
  language: text('language'),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('connections_account').on(t.userId, t.platform, t.kind, t.accountId)]);

export const syncRuns = pgTable('sync_runs', {
  id: id(),
  connectionId: text('connection_id').notNull().references(() => connections.id, { onDelete: 'cascade' }),
  status: text('status').$type<'running' | 'ok' | 'partial' | 'failed' | 'interrupted'>().notNull(),
  added: integer('added').notNull().default(0),
  missing: integer('missing').notNull().default(0),
  /** Set when the platform returned suspiciously few games: how many. */
  doubtful: integer('doubtful'),
  warnings: jsonb('warnings').$type<string[]>().notNull().default([]),
  error: text('error'),
  startedAt: ts('started_at').notNull().defaultNow(),
  finishedAt: ts('finished_at'),
}, (t) => [
  index('sync_runs_connection').on(t.connectionId, t.startedAt),
  // The database itself refuses a second sync of the same account, also across several servers.
  uniqueIndex('sync_runs_one_running').on(t.connectionId).where(sql`${t.status} = 'running'`),
]);

/** What the user sees: one row per game, however many platforms it is owned on. */
export const games = pgTable('games', {
  id: id(),
  userId: owner(),
  title: text('title').notNull(),
  /** null = not chosen by the user; derived from the copies. */
  category: text('category').$type<Category>(),
  /** null = not chosen by the user; derived from play time when read. */
  status: text('status').$type<Status>(),
  favorite: boolean('favorite').notNull().default(false),
  hidden: boolean('hidden').notNull().default(false),
  notes: text('notes').notNull().default(''),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [index('games_user').on(t.userId)]);

/** A cover the user chose. In its own table so that listing the library never reads the images. */
export const customCovers = pgTable('custom_covers', {
  gameId: text('game_id').primaryKey().references(() => games.id, { onDelete: 'cascade' }),
  /** Either a link, or an uploaded image as base64. */
  url: text('url'),
  image: text('image'),
  mime: text('mime'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
}, (t) => [check('custom_covers_one', sql`num_nonnulls(${t.url}, ${t.image}) = 1`)]);

/** One row per platform entry. Belongs to the sync; user edits never live here. */
export const copies = pgTable('copies', {
  id: id(),
  userId: owner(),
  gameId: text('game_id').notNull().references(() => games.id, { onDelete: 'cascade' }),
  connectionId: text('connection_id').notNull().references(() => connections.id, { onDelete: 'cascade' }),
  platform: text('platform').$type<Platform>().notNull(),
  externalId: text('external_id').notNull(),
  title: text('title').notNull(),
  normTitle: text('norm_title').notNull(),
  kind: text('kind').$type<'owned' | 'key' | 'revealed'>().notNull().default('owned'),
  category: text('category').$type<Category>().notNull().default('game'),
  storeUrl: text('store_url'),
  /** The name of the Humble purchase it came in. */
  bundle: text('bundle'),
  playtimeMin: integer('playtime_min'),
  lastPlayedAt: ts('last_played_at'),
  acquiredAt: ts('acquired_at'),
  missingSince: ts('missing_since'),
  catalogSource: text('catalog_source').notNull(),
  catalogId: text('catalog_id').notNull(),
}, (t) => [
  uniqueIndex('copies_external').on(t.connectionId, t.externalId),
  index('copies_user').on(t.userId),
  index('copies_game').on(t.gameId),
]);

/** mode "add" = the user's own tag. mode "hide" = an imported tag the user removed. */
export const gameTags = pgTable('game_tags', {
  gameId: text('game_id').notNull().references(() => games.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  mode: text('mode').$type<'add' | 'hide'>().notNull(),
}, (t) => [primaryKey({ columns: [t.gameId, t.name, t.mode] })]);

/**
 * Public store metadata, shared by all users: a game is looked up once, not once per user.
 * source "title" holds lookups for entries that only have a name (imports, Humble).
 * source "steam@pt-BR" holds titles and summaries in another language, "steam-tags" (id = language) the names of the tags.
 * Copies with source "item" (books, audio...) have no row here: store lookups would find a game of that name.
 */
export const catalog = pgTable('catalog', {
  source: text('source').notNull(),
  id: text('id').notNull(),
  title: text('title').notNull(),
  meta: jsonb('meta').$type<Meta>().notNull(),
  /** Same game on Steam, found by title. Lets platforms without tags borrow Steam's. */
  steamAppId: text('steam_app_id'),
  matchedAt: ts('matched_at'),
  fetchedAt: ts('fetched_at'),
}, (t) => [primaryKey({ columns: [t.source, t.id] })]);

/** Titles the user said are different games, so they are not suggested as duplicates again. */
export const distinctTitles = pgTable('distinct_titles', {
  userId: owner(),
  key: text('key').notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.key] })]);

export const savedViews = pgTable('saved_views', {
  id: id(),
  userId: owner(),
  name: text('name').notNull(),
  query: text('query').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});
