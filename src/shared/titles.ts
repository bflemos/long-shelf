/** Title handling used to recognise the same game on different platforms. */

/** Match key: exact title, ignoring case, accents, trademark signs and punctuation. */
export function normalizeTitle(title: string): string {
  return title
    .replace(/[™®©]|\((?:tm|r|c)\)/gi, '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`´]/g, '')
    .replace(/[^\p{L}\p{N}+]+/gu, ' ')
    .trim() || title.trim().toLowerCase();
}

const EDITION = /\b(game of the year|goty|definitive|complete|enhanced|deluxe|ultimate|gold|standard|special|premium|digital|anniversary|legendary|directors cut|remastered|remaster|redux|edition|collection|the)\b/g;

/** Looser key, only used to *suggest* duplicates. Never merges on its own. */
export function looseTitle(title: string): string {
  const n = normalizeTitle(title);
  return n.replace(EDITION, ' ').replace(/\s+/g, ' ').trim() || n;
}

const EDITION_ONLY = /\b(game of the year|goty|definitive|complete|enhanced|deluxe|ultimate|gold|standard|special|premium|digital|anniversary|directors cut|edition)\b/g;

/** Same release under an edition name ("Control Ultimate Edition"). Remasters stay different. */
export const withoutEdition = (title: string): string => normalizeTitle(title).replace(EDITION_ONLY, ' ').replace(/\s+/g, ' ').trim();

/** Humble appends the key's platform to the title: "Hades (Steam)", "Hades Steam Key". */
export function stripKeySuffix(title: string): string {
  return title.replace(/\s*[-–]?\s*\(?\b(?:steam|gog|epic|origin|uplay)\b(?:\s+key)?\)?\s*$/i, '').trim() || title;
}

export function sortTitle(title: string): string {
  return normalizeTitle(title).replace(/^(the|a|an) /, '');
}

/** Stores name the same thing differently. Map to one spelling so filters group. */
const TAG_ALIASES: Record<string, string> = {
  'role-playing': 'RPG', 'role playing': 'RPG', 'role-playing (rpg)': 'RPG',
  'science fiction': 'Sci-fi', 'rogue-like': 'Roguelike', 'roguelite': 'Roguelite', 'rogue-lite': 'Roguelite',
  'coop': 'Co-op', 'co-op': 'Co-op', 'single-player': 'Singleplayer', 'single player': 'Singleplayer',
  'multi-player': 'Multiplayer', 'cloud saves': 'Cloud saves', 'steam cloud': 'Cloud saves',
  'full controller support': 'Controller support', 'steam achievements': 'Achievements',
  'first person': 'First-Person', 'third person': 'Third Person', 'point&click': 'Point & Click',
  'point-and-click': 'Point & Click', 'platformer': 'Platformer', 'turn-based': 'Turn-Based',
};
export function canonicalTag(name: string): string {
  const t = name.trim().replace(/\s+/g, ' ');
  return TAG_ALIASES[t.toLowerCase()] ?? t;
}
