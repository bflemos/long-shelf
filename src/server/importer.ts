import { CATEGORIES, PLATFORMS, PLATFORM_LABEL, kindOfTitle, STATUSES, type Category, type Platform, type Status } from '../shared/types.ts';
import type { LibraryItem } from '../connectors/types.ts';
import { normalizeTitle } from '../shared/titles.ts';
import { t } from '../shared/i18n.ts';
import { Invalid } from './library.ts';

/** Minimal RFC 4180 reader: quotes, escaped quotes, newlines in fields. Detects , ; and tab. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const head = src.slice(0, src.search(/\r?\n|$/));
  const sep = [',', ';', '\t'].map((s) => [s, head.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const COLUMNS: Record<string, string[]> = {
  title: ['title', 'name', 'game', 'game name'],
  platform: ['platform', 'source', 'library', 'store', 'launcher', 'sources'],
  myTags: ['my_tags'], type: ['type'],
  status: ['status'], favorite: ['favorite'], hidden: ['hidden'], notes: ['notes'],
  tags: ['tags', 'genres', 'categories'],
  playtime: ['playtime_min', 'playtime (minutes)'],
};

const NAMES: Record<string, Platform> = {
  ...Object.fromEntries(PLATFORMS.flatMap((p) => [[p, p], [PLATFORM_LABEL[p].toLowerCase(), p]])),
  'epic games': 'epic', 'epic games store': 'epic', 'gog.com': 'gog', 'humble bundle': 'humble', itchio: 'itch', 'amazon games': 'amazon', 'prime gaming': 'amazon',
  psn: 'playstation', 'playstation network': 'playstation', ps4: 'playstation', ps5: 'playstation', 'xbox game pass': 'xbox', 'microsoft store': 'xbox',
  switch: 'nintendo', 'nintendo switch': 'nintendo', origin: 'ea', 'ea app': 'ea', uplay: 'ubisoft', 'ubisoft connect': 'ubisoft', 'battle net': 'battlenet', blizzard: 'battlenet',
};
export const platformFrom = (s: string): Platform => NAMES[s.trim().toLowerCase()] ?? 'other';

export const importId = (platform: Platform, category: Category, title: string) => `${platform}:${kindOfTitle(category)}${normalizeTitle(title)}`;

export interface ImportItem extends LibraryItem { tags: string[]; edits?: { status?: Status; favorite?: true; hidden?: true; notes?: string } }

export function parseImport(text: string): { items: ImportItem[]; skipped: number } {
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (k: string) => header.findIndex((h) => COLUMNS[k]!.includes(h));
  const at = { title: col('title'), platform: col('platform'), tags: col('myTags') >= 0 ? col('myTags') : col('tags'), type: col('type'), status: col('status'), favorite: col('favorite'), hidden: col('hidden'), notes: col('notes'), playtime: col('playtime') };
  if (at.title < 0) throw new Invalid(t('The first row needs a "title" or "name" column.'));
  const items = new Map<string, ImportItem>();
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const cellOf = (i: number) => (i >= 0 ? r[i] ?? '' : '').replace(/^'(?=[=+\-@])/, '').trim();
    const title = cellOf(at.title).slice(0, 300);
    if (!title) { skipped++; continue; }
    const cell = at.platform >= 0 ? r[at.platform] ?? '' : '';
    const platforms = [...new Set((cell.trim() ? cell.split(/[;|,]/).filter((x) => x.trim()) : ['other']).map(platformFrom))];
    const tags = at.tags >= 0 ? (r[at.tags] ?? '').split(/[;|,]/).map((t) => t.trim().slice(0, 60)).filter(Boolean).slice(0, 50) : [];
    const minutes = at.playtime >= 0 ? Math.round(Number(r[at.playtime])) : NaN;
    const status = STATUSES.find((s) => s === cellOf(at.status).toLowerCase());
    const category = CATEGORIES.find((c) => c === cellOf(at.type).toLowerCase()) ?? 'game';
    const notes = cellOf(at.notes).slice(0, 20_000);
    const edits = { ...(status && { status }), ...(cellOf(at.favorite) === 'yes' && { favorite: true as const }), ...(cellOf(at.hidden) === 'yes' && { hidden: true as const }), ...(notes && { notes }) };
    for (const platform of platforms) {
      const externalId = importId(platform, category, title);
      items.set(externalId, {
        externalId, title, platform, category, tags, edits,
        playtimeMin: minutes > 0 && platform === platforms[0] ? Math.min(minutes, 2e9) : undefined,
      });
    }
  }
  return { items: [...items.values()], skipped };
}

/** Excel runs cells that start with = + - @ as formulas, so prefix them. */
export function csvCell(v: unknown): string {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
