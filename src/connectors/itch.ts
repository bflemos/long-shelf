import type { Connector, LibraryItem, Meta } from './types.ts';
import { t, tr } from '../shared/i18n.ts';
import { AuthError, UpstreamError, date, type Http } from './http.ts';

const API = 'https://api.itch.io';
const get = async (http: Http, path: string, key: string) => {
  try {
    return await http.json(`${API}${path}`, { headers: { authorization: `Bearer ${key}`, accept: 'application/vnd.itch.v2' } });
  } catch (e) {
    if (e instanceof AuthError) throw new AuthError(t('itch.io rejected the API key. Create a new one.'));
    throw e;
  }
};

const SKIP = new Set(['tool', 'assets', 'soundtrack', 'comic', 'book', 'game_mod', 'other']);

function toItem(g: any, acquired?: unknown): LibraryItem | null {
  if (!g?.id || !g.title || SKIP.has(g.classification)) return null;
  const tags: Meta['tags'] = [];
  if (g.classification === 'physical_game') tags.push({ name: 'Tabletop', kind: 'tag' });
  if (g.type === 'html') tags.push({ name: 'Browser game', kind: 'feature' });
  return {
    externalId: String(g.id), title: g.title, storeUrl: g.url, acquiredAt: date(acquired),
    meta: { title: g.title, cover: g.still_cover_url ?? g.cover_url, summary: g.short_text, storeUrl: g.url, year: date(g.published_at)?.getUTCFullYear(), tags },
  };
}

export const itch: Connector = {
  platform: 'itch',
  access: 'official',
  accessNote: tr('Uses the itch.io API with your own key. The key can also change your account, so revoke it if you stop using this app.'),
  steps: [{ text: tr('Generate an API key and copy it.'), url: 'https://itch.io/user/settings/api-keys' }],
  fields: [
    { name: 'apiKey', label: tr('API key'), type: 'secret' },
    { name: 'bundles', label: tr('Also list unclaimed games from bundles'), type: 'checkbox', hint: tr('Large charity bundles can add over 1,000 entries.') },
  ],

  async authorize(input, http) {
    const apiKey = (input.apiKey ?? '').trim();
    if (apiKey.length < 20) throw new AuthError(t('That does not look like an itch.io API key.'));
    const { user } = await get(http, '/profile', apiKey);
    if (!user?.id) throw new UpstreamError(t('{host} sent an unexpected response.', { host: 'itch.io' }));
    return { credentials: { apiKey, bundles: input.bundles === 'true' }, accountId: String(user.id), accountName: user.display_name || user.username };
  },

  async fetchLibrary(credentials, { http, progress }) {
    const { apiKey, bundles } = credentials as { apiKey: string; bundles: boolean };
    const byId = new Map<string, LibraryItem>();
    const add = (i: LibraryItem | null) => { if (i && !byId.has(i.externalId)) byId.set(i.externalId, i); };
    for (let page = 1; page < 500; page++) {
      progress(tr('Reading library'), byId.size, null);
      const r = await get(http, `/profile/owned-keys?page=${page}`, apiKey);
      // An empty Lua table is serialised as {} rather than [].
      const keys: any[] = Array.isArray(r.owned_keys) ? r.owned_keys : [];
      if (r.owned_keys === undefined) throw new UpstreamError(t('{store} changed its library format. This connector needs an update.', { store: 'itch.io' }));
      for (const k of keys) add(toItem(k.game, k.created_at));
      if (!keys.length) break;
    }
    const warnings: string[] = [];
    if (bundles) {
      const r = await get(http, '/profile/owned-bundles', apiKey);
      const owned: any[] = Array.isArray(r.bundle_keys) ? r.bundle_keys : [];
      for (const [i, b] of owned.entries()) {
        for (let page = 1; page < 500; page++) {
          progress(tr('Reading bundles'), i, owned.length);
          const g = await get(http, `/bundles/${Number(b.bundle_id)}/bundle-games?page=${page}`, apiKey);
          const list: any[] = Array.isArray(g.bundle_games) ? g.bundle_games : [];
          for (const x of list) add(toItem(x.game, b.created_at));
          if (!list.length) break;
        }
      }
    }
    return { items: [...byId.values()], complete: true, warnings };
  },
};
