import { describe, expect, it } from 'vitest';
import { copyLinks } from '../src/server/links.ts';

const copy = { externalId: '620', title: 'Portal 2', storeUrl: 'https://store.example/620', kind: 'owned', missingSince: null };

describe('links of a copy', () => {
  it('opens the store page and the page in the app', () => {
    const store = { to: 'store', url: copy.storeUrl };
    expect(copyLinks({ ...copy, platform: 'steam' })).toEqual([store, { to: 'library', url: 'steam://nav/games/details/620' }]);
    expect(copyLinks({ ...copy, platform: 'gog' })).toEqual([store, { to: 'library', url: 'goggalaxy://openGameView/620' }]);
    expect(copyLinks({ ...copy, platform: 'itch' })).toEqual([store, { to: 'library', url: 'itch://games/620' }]);
  });
  it('searches the Epic store by title', () => {
    expect(copyLinks({ ...copy, platform: 'epic', title: 'Ori & Co', storeUrl: null })).toEqual([{ to: 'search', url: 'https://store.epicgames.com/browse?q=Ori+%26+Co' }]);
  });
  it('opens the Humble bundle, also for an unused key', () => {
    expect(copyLinks({ ...copy, platform: 'humble', kind: 'key' })).toEqual([{ to: 'bundle', url: copy.storeUrl }]);
    expect(copyLinks({ ...copy, platform: 'humble', storeUrl: null })).toEqual([]);
  });
  it('leaves the app out without a store number, or when the game is gone', () => {
    expect(copyLinks({ ...copy, platform: 'steam', externalId: 'steam:portal 2', storeUrl: null })).toEqual([]);
    expect(copyLinks({ ...copy, platform: 'steam', missingSince: new Date() }).map((l) => l.to)).toEqual(['store']);
  });
});
