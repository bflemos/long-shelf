/** Types shared by the server and the web client. */
import { count, t, tr, type Language } from './i18n.ts';

/** `language` is null until someone chose; `autoSyncHours` 0 = only by hand. */
export interface SettingsDto { language: Language | null; autoSyncHours: number }

export const PLATFORMS = ['steam', 'epic', 'gog', 'humble', 'itch', 'amazon', 'xbox', 'playstation', 'nintendo', 'ea', 'ubisoft', 'battlenet', 'other'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const PLATFORM_LABEL: Record<Platform, string> = {
  steam: 'Steam', epic: 'Epic', gog: 'GOG', humble: 'Humble', itch: 'itch.io', amazon: 'Amazon',
  xbox: 'Xbox', playstation: 'PlayStation', nintendo: 'Nintendo', ea: 'EA', ubisoft: 'Ubisoft',
  battlenet: 'Battle.net', other: tr('Other'),
};
export const platformLabel = (p: Platform) => (p === 'other' ? t(PLATFORM_LABEL.other) : PLATFORM_LABEL[p]);

/** What an entry is. Games and software share titles across stores; the others never join a game by title. */
export const CATEGORIES = ['game', 'software', 'book', 'audio', 'video', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];
const CATEGORY_LABEL: Record<Category, string> = { game: tr('Games'), software: tr('Software'), book: tr('Books'), audio: tr('Audio'), video: tr('Video'), other: tr('Other') };
export const categoryLabel = (c: Category) => t(CATEGORY_LABEL[c]);
export const isApp = (c: Category) => c === 'game' || c === 'software';
/** Titles are compared inside one kind only, so the book "Celeste" and the game stay apart. */
export const kindOfTitle = (c: Category) => (isApp(c) ? '' : `${c}:`);

export const STATUSES = ['unplayed', 'played', 'playing', 'finished', 'shelved'] as const;
export type Status = (typeof STATUSES)[number];
const STATUS_LABEL: Record<Status, string> = {
  unplayed: tr('Unplayed'), played: tr('Played'), playing: tr('Playing'), finished: tr('Finished'), shelved: tr('Shelved'),
};

/** Books and videos are not "played". */
export const statusLabel = (s: Status, c: Category) => t(c === 'game' ? STATUS_LABEL[s] : { ...STATUS_LABEL, unplayed: tr('Not started'), played: tr('Started'), playing: tr('In progress') }[s]);
/** "3 books", "1 game" */
export const countOf = (n: number, c: Category): string => ({
  game: () => count(n, '{n} game', '{n} games'), software: () => count(n, '{n} program', '{n} programs'), book: () => count(n, '{n} book', '{n} books'),
  audio: () => count(n, '{n} album', '{n} albums'), video: () => count(n, '{n} video', '{n} videos'), other: () => count(n, '{n} item', '{n} items'),
})[c]();

/** tag = store/community tag or genre; feature = "Co-op", "Cloud saves"; mine = added by the user. */
export type TagKind = 'tag' | 'feature' | 'mine';

/** store = its page on the web; search = the store's search, when the page is unknown; library = its page in the store's app; bundle = the Humble purchase. */
export interface CopyLink { to: 'store' | 'search' | 'library' | 'bundle'; url: string }

export interface CopyDto {
  id: string;
  platform: Platform;
  account: string;
  title: string;
  /** The name of the Humble purchase it came in. */
  bundle: string | null;
  links: CopyLink[];
  playtimeMin: number | null;
  lastPlayedAt: string | null;
  acquiredAt: string | null;
  /** owned = playable from the store; key = not revealed yet; revealed = seen, maybe not redeemed. */
  kind: 'owned' | 'key' | 'revealed';
  /** Set when the platform stopped returning this item. */
  missingSince: string | null;
  /** Added by hand or from a file, so the user may delete it. */
  manual: boolean;
}

export interface UpdateDto {
  /** False for a copy of the source code, or while no signing key is set. */
  supported: boolean;
  current: string;
  /** Check once a day. */
  auto: boolean;
  phase: 'idle' | 'checking' | 'downloading' | 'installing';
  error: string | null;
  checkedAt: string | null;
  available: { version: string; notes: string; size: number } | null;
  /** How the last update ended, until the user dismisses it. */
  result: { ok: boolean; from: string; to: string; error: string | null } | null;
}

export interface GameDto {
  id: string;
  title: string;
  category: Category;
  cover: string | null;
  /** The user set this cover. */
  coverChosen: boolean;
  year: number | null;
  developer: string | null;
  summary: string | null;
  /** Until the user picks one: played if any platform reports play time, else unplayed. */
  status: Status;
  statusChosen: boolean;
  favorite: boolean;
  hidden: boolean;
  notes: string;
  /** Earliest purchase date a platform reports, else when Longshelf first saw it. */
  addedAt: string;
  playtimeMin: number | null;
  lastPlayedAt: string | null;
  tags: { name: string; kind: TagKind; from: string }[];
  /** Imported tags the user removed; kept so a sync does not bring them back. */
  removedTags: string[];
  copies: CopyDto[];
}

export interface FieldSpec {
  name: string;
  label: string;
  type: 'text' | 'secret' | 'checkbox';
  placeholder?: string;
  hint?: string;
}

export interface ConnectorDto {
  platform: Platform;
  access: 'official' | 'unofficial';
  accessNote: string;
  steps: { text: string; url?: string }[];
  fields: FieldSpec[];
  /** Set when this platform can sign in through a browser window. Not available = no suitable browser on this computer. */
  signIn: { available: boolean; note: string | null; /** The user closes the window, instead of the app. */ closeWhenDone: boolean } | null;
}

export interface SignInDto {
  id: string;
  platform: Platform;
  phase: 'waiting' | 'connecting' | 'done' | 'failed';
  error: string | null;
}

export interface ConnectionDto {
  id: string;
  platform: Platform;
  kind: 'account' | 'import' | 'demo';
  account: string;
  state: 'ok' | 'needs_login' | 'error' | 'disconnected';
  lastSyncAt: string | null;
  gameCount: number;
  running: { phase: string; done: number; total: number | null } | null;
  lastRun: { status: string; added: number; missing: number; finishedAt: string | null; error: string | null; warnings: string[] } | null;
}

export interface SavedView { id: string; name: string; query: string }
