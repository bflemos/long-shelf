import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isLanguage, setLanguage, type Language } from '../shared/i18n.ts';
import { isPort } from './port.ts';

export const DEFAULT_PORT = 4173;
interface Stored { language?: Language; autoSyncHours?: number; port?: number }

/** Choices that are needed before the database opens. The installer reads and writes the same file. */
export class Settings {
  readonly #file: string;
  readonly #defaultSyncHours: number;
  #stored: Stored = {};

  constructor(dataDir: string, defaultSyncHours = 24) {
    this.#file = join(dataDir, 'settings.json');
    this.#defaultSyncHours = defaultSyncHours;
    try {
      const { language, autoSyncHours, port } = JSON.parse(readFileSync(this.#file, 'utf8'));
      if (isLanguage(language)) { this.#stored.language = language; setLanguage(language); }
      if (Number.isFinite(autoSyncHours) && autoSyncHours >= 0) this.#stored.autoSyncHours = autoSyncHours;
      if (isPort(port)) this.#stored.port = port;
    } catch { /* no file yet, or not readable: the defaults */ }
  }

  /** Null until someone chose. */
  get language(): Language | null { return this.#stored.language ?? null; }
  /** 0 = only by hand. */
  get autoSyncHours(): number { return this.#stored.autoSyncHours ?? this.#defaultSyncHours; }

  get port(): number { return this.#stored.port ?? DEFAULT_PORT; }

  save(change: Stored): void {
    const next = { ...this.#stored, ...change };
    mkdirSync(join(this.#file, '..'), { recursive: true });
    writeFileSync(this.#file, JSON.stringify(next));
    this.#stored = next;
    if (next.language) setLanguage(next.language);
  }
}
