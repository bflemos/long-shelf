import type { CopyLink, Platform } from '../shared/types.ts';

/** Addresses that open a game's page in the store's own app. They never start or install it. */
const APP_PAGE: Partial<Record<Platform, string>> = {
  steam: 'steam://nav/games/details/',
  gog: 'goggalaxy://openGameView/',
  itch: 'itch://games/',
};

export function copyLinks(copy: { platform: Platform; externalId: string; title: string; storeUrl: string | null; kind: string; missingSince: Date | null }): CopyLink[] {
  const { platform, storeUrl } = copy;
  if (platform === 'humble') return storeUrl ? [{ to: 'bundle', url: storeUrl }] : [];
  const links: CopyLink[] = [];
  if (storeUrl) links.push({ to: 'store', url: storeUrl });
  // Epic's library does not say where a game's store page is, and its app has no address for a game's page.
  else if (platform === 'epic') links.push({ to: 'search', url: `https://store.epicgames.com/browse?${new URLSearchParams({ q: copy.title })}` });
  const app = APP_PAGE[platform];
  // Entries added by hand or from a file have no store number.
  if (app && /^\d+$/.test(copy.externalId) && copy.kind === 'owned' && !copy.missingSince) links.push({ to: 'library', url: app + copy.externalId });
  return links;
}
