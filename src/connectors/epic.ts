import type { Connector, Credentials, LibraryItem, Meta } from './types.ts';
import { AuthError, CancelledError, UpstreamError, date, pool, withRefresh, type Http } from './http.ts';

// Public credentials of the Epic Games Launcher, as used by Legendary, Heroic and Playnite.
const CLIENT = '34a02cf8f4414e29b15921876da36f9a';
const BASIC = Buffer.from(`${CLIENT}:daafbccc737745039dffe53d94fc76cf`).toString('base64');
const UA = 'UELauncher/11.0.1-14907503+++Portal+Release-Live Windows/10.0.19041.1.256.64bit';
const CODE_PAGE = `https://www.epicgames.com/id/api/redirect?clientId=${CLIENT}&responseType=code`;
const LOGIN = `https://www.epicgames.com/id/login?redirectUrl=${encodeURIComponent(CODE_PAGE)}`;

interface EpicTokens extends Credentials { accessToken: string; refreshToken: string; expiresAt: number }

async function token(http: Http, form: Record<string, string>): Promise<{ tokens: EpicTokens; id: string; name: string }> {
  try {
    const r = await http.json('https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token', {
      method: 'POST', form: { ...form, token_type: 'eg1' }, headers: { authorization: `basic ${BASIC}`, 'user-agent': UA },
    });
    return { tokens: { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: Date.parse(r.expires_at) - 120_000 }, id: r.account_id, name: r.displayName ?? 'Epic account' };
  } catch (e) {
    const code: string = (e as any)?.data?.errorCode ?? '';
    if (code.includes('corrective_action_required')) throw new AuthError('Epic wants you to accept updated terms. Sign in on epicgames.com, accept them, then connect again.');
    if (form.refresh_token && (code || e instanceof AuthError)) throw new AuthError('Your Epic login has expired. Sign in again.');
    if (code || e instanceof AuthError) throw new AuthError('Epic did not accept the login. The code works once and expires in minutes, so get a new one.');
    throw e;
  }
}

/** Epic's catalog mixes games with DLC, engine plugins and soundtracks. Same rules as Playnite. */
export function parseCatalogItem(c: any): Meta {
  const paths = new Set<string>((c?.categories ?? []).map((x: any) => x.path));
  const isDlc = c?.mainGameItem && !paths.has('addons/launchable');
  if (!paths.has('applications') || isDlc || paths.has('digitalextras') || paths.has('plugins') || paths.has('plugins/engine')) return { tags: [], excluded: true };
  const img = (type: string) => c.keyImages?.find((k: any) => k.type === type)?.url as string | undefined;
  const managed = c.customAttributes?.ThirdPartyManagedApp?.value ?? c.customAttributes?.partnerLinkType?.value;
  return {
    title: c.title, developer: c.developer || undefined, summary: c.description && c.description !== c.title ? c.description : undefined,
    cover: img('DieselGameBoxTall') ?? img('OfferImageTall') ?? img('DieselGameBox'),
    tags: managed ? [{ name: `Needs ${managed === 'ubisoft' ? 'Ubisoft Connect' : managed}`, kind: 'feature' }] : [],
  };
}

export const epic: Connector = {
  platform: 'epic',
  access: 'unofficial',
  accessNote: 'Epic has no public library API. This uses the same login as the Epic launcher, like Legendary and Heroic do.',
  steps: [
    { text: 'Sign in to Epic in the page that opens. It ends on a short page of text.', url: LOGIN },
    { text: 'Copy the whole text, or only the value after "authorizationCode".' },
  ],
  fields: [{ name: 'code', label: 'Text from that page', type: 'secret', placeholder: '{"redirectUrl":…,"authorizationCode":"…"}' }],

  async authorize(input, http) {
    const raw = (input.code ?? '').trim();
    const code = raw.match(/authorizationCode\W+([0-9a-f]{32})\b/i)?.[1] ?? raw.match(/^"?([0-9a-f]{32})"?$/i)?.[1];
    if (!code) throw new AuthError('No code found. If the page says "authorizationCode": null, sign in to Epic first and reload it.');
    const r = await token(http, { grant_type: 'authorization_code', code });
    return { credentials: r.tokens, accountId: r.id, accountName: r.name };
  },

  async fetchLibrary(credentials, { http, saveCredentials, cachedMeta, progress }) {
    const tokens = credentials as EpicTokens;
    const authed = withRefresh(tokens, Date.now() >= tokens.expiresAt, async (old) => {
      const fresh = (await token(http, { grant_type: 'refresh_token', refresh_token: old.refreshToken })).tokens;
      await saveCredentials(fresh);
      return fresh;
    });
    const get = (url: string) => authed((t) => http.json(url, { headers: { authorization: `bearer ${t.accessToken}`, 'user-agent': UA } }));

    progress('Reading library', 0, null);
    const records = new Map<string, any>();
    let cursor: string | undefined;
    do {
      const r = await get(`https://library-service.live.use1a.on.epicgames.com/library/api/public/items?includeMetadata=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      if (!Array.isArray(r.records)) throw new UpstreamError('Epic changed its library format. This connector needs an update.');
      for (const x of r.records) if (x.appName && x.namespace !== 'ue' && x.sandboxType !== 'PRIVATE') records.set(x.appName, x);
      const next = r.responseMetadata?.nextCursor as string | undefined;
      cursor = next && next !== cursor ? next : undefined;
    } while (cursor);

    // The library holds ids only. Names come from the catalog, one request per item, so cache them.
    const all = [...records.values()];
    const known = await cachedMeta(all.map((x) => x.appName));
    let done = 0;
    const unsure: string[] = [];
    const items: LibraryItem[] = [];
    await pool(all, 6, async (x) => {
      let meta = known.get(x.appName);
      if (!meta) {
        try {
          const r = await get(`https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace/${encodeURIComponent(x.namespace)}/bulk/items?${new URLSearchParams({ id: x.catalogItemId, includeDLCDetails: 'true', includeMainGameDetails: 'true', country: 'US', locale: 'en' })}`);
          if (!r[x.catalogItemId]) throw new UpstreamError('missing item');
          meta = parseCatalogItem(r[x.catalogItemId]);
        } catch (e) {
          // One unreadable item must not stop the rest, or log the user out.
          if (e instanceof CancelledError || (e instanceof AuthError && e.status !== 403)) throw e;
          unsure.push(x.appName);
        }
      }
      progress('Reading game names', ++done, all.length);
      if (meta) items.push({ externalId: x.appName, title: meta.title ?? x.sandboxName ?? x.appName, acquiredAt: date(x.acquisitionDate), meta, metaCached: known.has(x.appName) });
    });
    return { items, complete: true, unsure, warnings: unsure.length ? [`Epic gave no details for ${unsure.length} ${unsure.length === 1 ? 'item' : 'items'}. The next sync tries again.`] : [] };
  },
};
