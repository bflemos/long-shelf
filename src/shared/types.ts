/** Types shared by the server and the web client. */

export const PLATFORMS = ['steam', 'epic', 'gog', 'humble', 'itch', 'amazon', 'xbox', 'playstation', 'nintendo', 'ea', 'ubisoft', 'battlenet', 'other'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const PLATFORM_LABEL: Record<Platform, string> = {
  steam: 'Steam', epic: 'Epic', gog: 'GOG', humble: 'Humble', itch: 'itch.io', amazon: 'Amazon',
  xbox: 'Xbox', playstation: 'PlayStation', nintendo: 'Nintendo', ea: 'EA', ubisoft: 'Ubisoft',
  battlenet: 'Battle.net', other: 'Other',
};

/** What an entry is. Games and software share titles across stores; the others never join a game by title. */
export const CATEGORIES = ['game', 'software', 'book', 'audio', 'video', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = { game: 'Games', software: 'Software', book: 'Books', audio: 'Audio', video: 'Video', other: 'Other' };
export const isApp = (c: Category) => c === 'game' || c === 'software';
/** Titles are compared inside one kind only, so the book "Celeste" and the game stay apart. */
export const kindOfTitle = (c: Category) => (isApp(c) ? '' : `${c}:`);

export const STATUSES = ['unplayed', 'played', 'playing', 'finished', 'shelved'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  unplayed: 'Unplayed', played: 'Played', playing: 'Playing', finished: 'Finished', shelved: 'Shelved',
};

/** Books and videos are not "played". */
export const statusLabel = (s: Status, c: Category) => (c === 'game' ? STATUS_LABEL[s] : { ...STATUS_LABEL, unplayed: 'Not started', played: 'Started', playing: 'In progress' }[s]);
/** "3 books", "1 game" */
export const countOf = (n: number, c: Category) => `${n === 1 ? { game: 'game', software: 'program', book: 'book', audio: 'album', video: 'video', other: 'item' }[c] : { game: 'games', software: 'programs', book: 'books', audio: 'albums', video: 'videos', other: 'items' }[c]}`;

/** tag = store/community tag or genre; feature = "Co-op", "Cloud saves"; mine = added by the user. */
export type TagKind = 'tag' | 'feature' | 'mine';

export interface CopyDto {
  id: string;
  platform: Platform;
  account: string;
  title: string;
  storeUrl: string | null;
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
