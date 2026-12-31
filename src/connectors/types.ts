import type { Category, ConnectorDto, Platform, TagKind } from '../shared/types.ts';
import type { Http } from './http.ts';

export interface Meta {
  title?: string;
  cover?: string;
  year?: number;
  developer?: string;
  summary?: string;
  storeUrl?: string;
  tags: { name: string; kind: Exclude<TagKind, 'mine'> }[];
  /** Steam lists it as software. Always set on rows read since this exists, so older ones can be told apart. */
  software?: boolean;
  /** Only on the row that holds a store's own names for its tags: English name in lower case, then the translated one. */
  labels?: Record<string, string>;
  /** Not a game (DLC, engine asset...). Cached so the next sync skips the lookup. */
  excluded?: boolean;
}

export interface LibraryItem {
  externalId: string;
  title: string;
  kind?: 'owned' | 'key' | 'revealed';
  /** Absent = the platform did not say. A new entry then counts as a game; a known one keeps what it has. */
  category?: Category;
  /** For imports and Humble keys: the platform this copy lives on, when it is not the connector's. */
  platform?: Platform;
  storeUrl?: string;
  playtimeMin?: number;
  lastPlayedAt?: Date;
  acquiredAt?: Date;
  /** Metadata that came with the library response. */
  meta?: Meta;
  /** Title and summary in the language of the store account, when that is not English. `title` above stays English, for matching. */
  local?: Meta;
  localCached?: boolean;
  /** meta came from our own cache; saving it again would make it look fresh. */
  metaCached?: boolean;
}

export interface FetchResult {
  items: LibraryItem[];
  /** False when part of the library could not be read. Nothing is marked missing then. */
  complete: boolean;
  warnings: string[];
  /** The language the account is set to on the store, when the store tells. */
  language?: string;
  /** Ids the platform listed but gave no details for. Never marked missing. */
  unsure?: string[];
}

export type Credentials = Record<string, unknown>;

export interface ConnectorContext {
  http: Http;
  /** Tokens rotate. Persist the new ones before using them. */
  saveCredentials(c: Credentials): Promise<void>;
  cachedMeta(ids: string[], language?: string): Promise<Map<string, Meta>>;
  progress(phase: string, done: number, total: number | null): void;
}

/** A tab of the sign-in window. Text, html and cookies are read only when a connector asks for them. */
export interface SignInPage {
  url: URL;
  text(): Promise<string>;
  html(): Promise<string>;
  /** The cookies this page's address receives. */
  cookies(): Promise<{ name: string; value: string }[]>;
}

export interface BrowserSignIn {
  start: string;
  /** Shown while the window is open, when signing in is not all there is to do. */
  note?: string;
  /** The input for authorize(), once the page shows it. Must check the address before reading anything else. */
  read(page: SignInPage): Promise<Record<string, string> | undefined>;
  /** Keep the window open while the store refuses what was read, because the user may not be done yet. */
  keepOpen?: boolean;
}

export interface Connector extends Omit<ConnectorDto, 'signIn'> {
  /** Signing in through a browser window instead of copying something by hand. */
  browser?: BrowserSignIn;
  /** Turns what the user typed into stored credentials, and proves they work. */
  authorize(input: Record<string, string>, http: Http): Promise<{ credentials: Credentials; accountId: string; accountName: string }>;
  fetchLibrary(credentials: Credentials, ctx: ConnectorContext): Promise<FetchResult>;
}
