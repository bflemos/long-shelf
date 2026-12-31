import { es } from './i18n/es.ts';
import { ptBR } from './i18n/pt-BR.ts';

/** Languages of the app itself. Titles, descriptions and tags follow each store's own setting instead. */
export const LANGUAGES = { en: 'English', 'pt-BR': 'Português (Brasil)', es: 'Español' } as const;
export type Language = keyof typeof LANGUAGES;
export const isLanguage = (v: unknown): v is Language => typeof v === 'string' && Object.hasOwn(LANGUAGES, v);

/** The English text is the key, so the code stays readable and a missing entry falls back to English. */
const TEXTS: Record<Language, Record<string, string>> = { en: {}, 'pt-BR': ptBR, es };

// One language per process: the server has one user, and a browser page has one reader.
let current: Language = 'en';
export const language = () => current;
export const setLanguage = (l: Language) => { current = l; };

export type Vars = Record<string, string | number>;
export function t(text: string, vars?: Vars): string {
  const s = Object.hasOwn(TEXTS[current], text) ? TEXTS[current][text]! : text;
  return vars ? s.replace(/\{(\w+)\}/g, (all, k: string) => (Object.hasOwn(vars, k) ? num(vars[k]!) : all)) : s;
}
/** Marks a text that is translated later, where it is shown. */
export const tr = (text: string) => text;
/** One text for 1, another for every other number. Both may use {n}. */
export const count = (n: number, one: string, other: string, vars?: Vars) => t(n === 1 ? one : other, { n, ...vars });
/** Numbers in the way the language writes them: 1,693 or 1.693. */
export const num = (v: string | number, o?: Intl.NumberFormatOptions) => (typeof v === 'number' ? v.toLocaleString(current, o) : v);

/** The app language closest to what a browser or Windows asks for. */
export function closestLanguage(wanted: readonly string[]): Language {
  for (const w of wanted) {
    const base = w.toLowerCase().split('-')[0];
    if (base === 'pt') return 'pt-BR';
    if (base === 'es' || base === 'en') return base;
  }
  return 'en';
}
