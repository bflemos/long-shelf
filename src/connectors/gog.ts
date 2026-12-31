import type { Connector, Credentials, LibraryItem } from './types.ts';
import { t as say, tr } from '../shared/i18n.ts';
import { contentLanguage } from './language.ts';
import { AuthError, CancelledError, UpstreamError, withRefresh, type Http } from './http.ts';

// Client id/secret of the GOG Galaxy desktop client. They are public: every open-source GOG
// client (Heroic, lgogdownloader, Minigalaxy) ships them. GOG has no app registration.
const CLIENT_ID = '46899977096215655';
const CLIENT_SECRET = '9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9';
const REDIRECT = 'https://embed.gog.com/on_login_success?origin=client';
const LOGIN = `https://auth.gog.com/auth?${new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', layout: 'client2' })}`;

interface GogTokens extends Credentials { accessToken: string; refreshToken: string; expiresAt: number }

async function token(http: Http, grant: Record<string, string>): Promise<GogTokens & { userId: string }> {
  try {
    const r = await http.json(`https://auth.gog.com/token?${new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...grant })}`);
    if (!r.access_token || !r.refresh_token) throw new Error();
    return { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: Date.now() + (r.expires_in - 120) * 1000, userId: String(r.user_id) };
  } catch (e) {
    if (e instanceof CancelledError || (e instanceof UpstreamError && !('data' in e))) throw e;
    if (grant.refresh_token) throw new AuthError(say('Your GOG login has expired. Sign in again.'));
    throw new AuthError(say('GOG did not accept the login. The code works once and expires quickly, so get a new one.'));
  }
}

export const gog: Connector = {
  platform: 'gog',
  access: 'unofficial',
  accessNote: tr('GOG has no public API. This uses the same login as GOG Galaxy, like Heroic and Playnite do.'),
  steps: [
    { text: tr('Sign in to GOG in the page that opens. It ends on a blank page.'), url: LOGIN },
    { text: tr('Copy the full address of that blank page. It contains "code=".') },
  ],
  fields: [{ name: 'code', label: tr('Address of the blank page'), type: 'secret', placeholder: 'https://embed.gog.com/on_login_success?origin=client&code=…' }],

  browser: {
    start: LOGIN,
    read: async ({ url }) => (url.origin === 'https://embed.gog.com' && url.pathname === '/on_login_success' && url.searchParams.has('code') ? { code: url.href } : undefined),
  },

  async authorize(input, http) {
    const raw = (input.code ?? '').trim();
    const code = raw.match(/[?&]code=([^&#\s]+)/)?.[1] ?? raw;
    if (!/^[\w%.~-]{20,}$/.test(code)) throw new AuthError(say('No code found. Copy the whole address, including the part after "code=".'));
    const { userId, ...t } = await token(http, { grant_type: 'authorization_code', redirect_uri: REDIRECT, code: decodeURIComponent(code) });
    let name = tr('GOG account');
    try { name = (await http.json('https://embed.gog.com/userData.json', { headers: { authorization: `Bearer ${t.accessToken}` } })).username || name; } catch { /* the name is cosmetic */ }
    return { credentials: t, accountId: userId, accountName: name };
  },

  async fetchLibrary(credentials, { http, saveCredentials, progress }) {
    const tokens = credentials as GogTokens;
    const authed = withRefresh(tokens, Date.now() >= tokens.expiresAt, async (old) => {
      const { userId: _, ...fresh } = await token(http, { grant_type: 'refresh_token', refresh_token: old.refreshToken });
      await saveCredentials(fresh);
      return fresh as GogTokens;
    });
    const get = (url: string) => authed((t) => http.json(url, { headers: { authorization: `Bearer ${t.accessToken}` } }));
    let language: string | undefined;
    try { language = contentLanguage((await get('https://embed.gog.com/userData.json')).preferredLanguage?.code); } catch (e) { if (e instanceof CancelledError || e instanceof AuthError) throw e; }
    const items: LibraryItem[] = [];
    let total = 1;
    for (let page = 1; page <= total; page++) {
      progress(tr('Reading library'), page - 1, page === 1 ? null : total);
      const r = await get(`https://embed.gog.com/account/getFilteredProducts?mediaType=1&sortBy=title&page=${page}`);
      if (!Array.isArray(r.products)) throw new UpstreamError(say('{store} changed its library format. This connector needs an update.', { store: 'GOG' }));
      total = r.totalPages ?? 1;
      for (const p of r.products) {
        if (p.isGame === false) continue;
        items.push({
          externalId: String(p.id), title: p.title,
          storeUrl: p.url ? new URL(p.url, 'https://www.gog.com').href : undefined,
        });
      }
    }
    return { items, complete: true, warnings: [], language };
  },
};
