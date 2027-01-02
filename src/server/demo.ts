import type { LibraryItem } from '../connectors/types.ts';
import type { Category, Platform } from '../shared/types.ts';

/** A made-up library over real store entries, to try the app before connecting an account. */
const S = (id: number, title: string, hours = 0, daysAgo?: number): LibraryItem => ({
  externalId: String(id), title, playtimeMin: hours * 60, storeUrl: `https://store.steampowered.com/app/${id}/`,
  lastPlayedAt: daysAgo === undefined ? undefined : new Date(Date.now() - daysAgo * 86_400_000),
});
const T = (title: string, kind: 'owned' | 'key' = 'owned', category: Category = 'game'): LibraryItem => ({ externalId: `${category}:${title.toLowerCase()}`, title, kind, category });
/** The same title in several Humble bundles. */
const B = (title: string, ...bundles: string[]): LibraryItem[] => bundles.map((bundle) => ({ ...T(title), externalId: `game:${title.toLowerCase()}@${bundle}`, bundle }));

export const demoLibraries: { platform: Platform; items: LibraryItem[] }[] = [
  { platform: 'steam', items: [
    S(620, 'Portal 2', 31, 400), S(1145360, 'Hades', 88, 12), S(504230, 'Celeste', 24, 230), S(367520, 'Hollow Knight', 52, 95), S(413150, 'Stardew Valley', 140, 3),
    S(292030, 'The Witcher 3: Wild Hunt', 112, 700), S(1086940, "Baldur's Gate 3", 96, 30), S(753640, 'Outer Wilds', 27, 510), S(588650, 'Dead Cells', 44, 61), S(646570, 'Slay the Spire', 73, 8),
    S(105600, 'Terraria', 65, 820), S(268910, 'Cuphead'), S(391540, 'Undertale', 9, 1200), S(632470, 'Disco Elysium', 38, 340), S(1245620, 'ELDEN RING', 121, 45),
    S(427520, 'Factorio', 210, 19), S(548430, 'Deep Rock Galactic', 17, 150), S(322330, "Don't Starve Together", 6, 900), S(960090, 'Bloons TD 6'), S(264710, 'Subnautica', 33, 600),
    S(570940, 'DARK SOULS™: REMASTERED', 41, 410), S(1057090, 'Ori and the Will of the Wisps'), S(1091500, 'Cyberpunk 2077', 58, 210), S(782330, 'DOOM Eternal', 19, 480), S(379430, 'Kingdom Come: Deliverance'),
  ] },
  { platform: 'epic', items: [T('Control'), T('Hades'), T('Alan Wake Remastered'), T('Subnautica'), T('Celeste'), T('Inside'), T('Death Stranding'), T('Into the Breach'), T('Slime Rancher'), T('A Short Hike'), T('Superhot')] },
  { platform: 'gog', items: [
    { externalId: '1207664643', title: 'The Witcher 3: Wild Hunt', storeUrl: 'https://www.gog.com/en/game/the_witcher_3_wild_hunt_game' },
    { externalId: '1207658924', title: 'Unreal Tournament' }, { externalId: '1423049311', title: 'Cyberpunk 2077' },
  ] },
  { platform: 'humble', items: [...B('FTL: Faster Than Light', 'Humble Indie Bundle', 'Humble Strategy Bundle'), T('Into the Breach'), ...B('Psychonauts', 'Humble Indie Bundle', 'Humble Classics Bundle', 'Humble Weekly Bundle'), T('Grim Fandango Remastered', 'key'), T('XCOM 2', 'key'), T('Slay the Spire', 'key'),
    T('RPG Maker MV', 'key', 'software'), T('The Linux Command Line', 'owned', 'book'), T('Automate the Boring Stuff with Python', 'owned', 'book'), T('FTL: Faster Than Light Soundtrack', 'owned', 'audio')] },
  { platform: 'itch', items: [T('A Short Hike'), T('Baba Is You'), T('Celeste'), T('Minit')] },
];
