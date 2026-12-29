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
  /** meta came from our own cache; saving it again would make it look fresh. */
  metaCached?: boolean;
}

export interface FetchResult {
  items: LibraryItem[];
  /** False when part of the library could not be read. Nothing is marked missing then. */
  complete: boolean;
  warnings: string[];
  /** Ids the platform listed but gave no details for. Never marked missing. */
  unsure?: string[];
}

export type Credentials = Record<string, unknown>;

export interface ConnectorContext {
  http: Http;
  /** Tokens rotate. Persist the new ones before using them. */
  saveCredentials(c: Credentials): Promise<void>;
  cachedMeta(ids: string[]): Promise<Map<string, Meta>>;
  progress(phase: string, done: number, total: number | null): void;
}

export interface Connector extends ConnectorDto {
  /** Turns what the user typed into stored credentials, and proves they work. */
  authorize(input: Record<string, string>, http: Http): Promise<{ credentials: Credentials; accountId: string; accountName: string }>;
  fetchLibrary(credentials: Credentials, ctx: ConnectorContext): Promise<FetchResult>;
}
