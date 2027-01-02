import type { Category } from '../shared/types.ts';
import type { Connector, LibraryItem } from './types.ts';
import { count as plural, t, tr } from '../shared/i18n.ts';
import { AuthError, CancelledError, UpstreamError, date, pool, type Http } from './http.ts';
import { normalizeTitle, stripKeySuffix } from '../shared/titles.ts';

/*
 * Humble rebuilt its site on Next.js in November 2026 and removed the JSON API that older tools
 * use (/api/v1/user/order). The library is now only in the page's React "flight" payload.
 * Page structure learned from smbl64/humble-cli (MIT); this is a separate implementation.
 */
const BASE = 'https://www.humblebundle.com/home/library';
const WHOAMI = 'https://auth.humblebundle.com/sessions/whoami';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const APP_FILES = ['windows', 'mac', 'linux', 'android', 'ios', 'asmjs', 'unitywasm'];

/** Joins the flight chunks that a Next.js page carries as self.__next_f.push([1,"..."]). */
export function flightFromHtml(html: string): string {
  let out = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try { out += JSON.parse(m[1]!); } catch { /* not a string chunk */ }
  }
  return out;
}

/**
 * Rows are "<id>:<json>\n", or "<id>:T<hex byte length>,<text>" with no newline after it.
 * A value used twice is sent once; the other place says "$1f" (that row) or "$1f:a:0" (a path in it).
 * A missing value is the text "$undefined". A reference that leads nowhere stays as text.
 */
export function parseFlight(payload: string): unknown[] {
  const buf = Buffer.from(payload, 'utf8');
  const raw = new Map<string, unknown>();
  let i = 0;
  while (i < buf.length) {
    if (buf[i] === 10) { i++; continue; }
    const colon = buf.indexOf(58, i);
    if (colon < 0) break;
    const id = buf.toString('latin1', i, colon);
    const start = colon + 1;
    if (buf[start] === 84) {
      const comma = buf.indexOf(44, start);
      const len = comma < 0 ? NaN : parseInt(buf.toString('latin1', start + 1, comma), 16);
      if (Number.isNaN(len)) break;
      i = comma + 1 + len;
      continue;
    }
    const nl = buf.indexOf(10, start);
    const end = nl < 0 ? buf.length : nl;
    try { raw.set(id, JSON.parse(buf.toString('utf8', start, end))); } catch { /* import and hint rows are not JSON */ }
    i = end + 1;
  }
  // References are replaced in place, so a row that points at itself stays finite.
  const target = (v: unknown, hops = 0): unknown => {
    if (v === '$undefined') return undefined;
    const ref = typeof v === 'string' ? /^\$@?([0-9a-f]+)((?::[^:]+)*)$/.exec(v) : null;
    if (!ref || !raw.has(ref[1]!) || hops > 20) return v;
    let t = raw.get(ref[1]!);
    for (const key of ref[2]!.split(':').filter(Boolean)) {
      t = target(t, hops + 1);
      // A React element is sent as ["$", type, key, props], but paths name its parts.
      const at = Array.isArray(t) && t[0] === '$' ? ({ type: '1', key: '2', props: '3' }[key] ?? key) : key;
      if (!t || typeof t !== 'object' || !Object.hasOwn(t, at)) return v;
      t = (t as any)[at];
    }
    return target(t, hops + 1);
  };
  const seen = new Set<object>();
  const todo: unknown[] = [...raw.values()];
  while (todo.length) {
    const v = todo.pop();
    if (!v || typeof v !== 'object' || seen.has(v)) continue;
    seen.add(v);
    for (const [k, x] of Object.entries(v)) { const t = target(x); if (t !== x) (v as any)[k] = t; todo.push(t); }
  }
  return [...raw.values()];
}

/** Every object in the payload, once each, also when rows point at each other. */
function* objects(value: unknown): Generator<any> {
  const seen = new Set<object>();
  const todo = [value];
  for (let i = 0; i < todo.length; i++) {
    const v = todo[i];
    if (!v || typeof v !== 'object' || seen.has(v)) continue;
    seen.add(v);
    if (!Array.isArray(v)) yield v;
    for (const x of Object.values(v)) todo.push(x);
  }
}
const findKey = (value: unknown, key: string, ok: (v: any) => boolean): any => {
  for (const o of objects(value)) if (Object.hasOwn(o, key) && ok(o[key])) return o[key];
  return undefined;
};
const isObject = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);

/** The session cookie, as "name=value", from any text that holds it: a Cookie header, or a request copied as cURL, PowerShell or a table row. */
export function parseCookie(input: string): string {
  // Copied for the Windows command prompt, special characters have a caret before them.
  const session = input.replaceAll('^', '').match(/\b(ory_session_\w+)["'\s:=,]+([^;\s"',]+)/);
  if (session) return `${session[1]}=${session[2]}`;
  throw new AuthError(t('No Humble login in that text. It needs a cookie whose name starts with "ory_session_". Sign in to Humble first, then copy again.'));
}

/** Asks Humble's login service why the library is not visible with this cookie. */
async function explain(http: Http, cookie: string): Promise<Error> {
  const r = await http.text(WHOAMI, { redirect: 'manual', headers: { cookie, 'user-agent': UA, accept: 'application/json' } });
  if (r.status === 403 && r.body.includes('aal2')) return new AuthError(t('Humble still wants your two-factor code for this login. Finish signing in until you see your library, then try again.'));
  if (r.status === 401) return new AuthError(t('Humble does not recognize this cookie. It may be incomplete or expired. Copy the whole value again, and do not sign out of Humble afterwards.'));
  if (r.status === 200) return new UpstreamError(t('Humble accepts this cookie, but the library page looks different than expected. This connector needs an update.'));
  return new UpstreamError(t('Humble did not show your library, and its login check returned HTTP {status}. Try again later.', { status: String(r.status) }));
}

/** The page's flight payload, as text. */
async function page(http: Http, path: string, cookie: string, rsc: boolean): Promise<string> {
  const get = (url: string) => http.text(url, {
    redirect: 'manual',
    headers: { cookie, 'user-agent': UA, ...(rsc ? { rsc: '1', accept: 'text/x-component' } : { accept: 'text/html' }) },
  });
  const url = new URL(BASE + path);
  let r = await get(url.href);
  if (r.status >= 300 && r.status < 400 && r.location) {
    // Next.js sends every flight request to the same page with "?_rsc" added, signed in or not.
    // Follow only that, so the cookie never goes to another address.
    const to = new URL(r.location, url);
    if (to.origin === url.origin && to.pathname === url.pathname) r = await get(to.href);
  }
  if (r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400)) throw await explain(http, cookie);
  if (r.status !== 200) throw new UpstreamError(t('{host} returned HTTP {status}.', { host: 'Humble', status: String(r.status) }));
  return rsc ? r.body : flightFromHtml(r.body);
}

/** Why a page had no bundle in it. Describes its shape only, never its content, because pages carry keys. */
function describeEmpty(payload: string): string {
  if (!payload) return t('the page had no data');
  const error = /(?:^|\n)[0-9a-f]+:E\{(?:"digest":"([\w;.-]{1,60}))?/.exec(payload);
  if (error) return `${t("Humble's page reported an error")}${error[1] ? ` (${error[1]})` : ''}`;
  const value = /"userLibraryItem":(.)/.exec(payload)?.[1];
  const found = !value ? t('the page had no library item') : value === '{' ? t('the page had a library item that could not be read')
    : value === '"' ? t('the page had a library item stored elsewhere') : t('the page had an empty library item');
  return `${found} (${Math.ceil(payload.length / 1024)} KB)`;
}

interface Purchase { id: string; title: string; path: string }

async function purchases(http: Http, cookie: string): Promise<Purchase[]> {
  const list = findKey(parseFlight(await page(http, '', cookie, true)), 'bundleItems', Array.isArray);
  // With a dead session Humble answers 200 with a guest page that has no bundle list.
  if (!list) throw await explain(http, cookie);
  return list.filter((b: any) => b?.id).map((b: any) => {
    // The link is the reliable address: older Choice months live under /group/.
    const link = typeof b.href === 'string' ? /\/home\/library(\/[\w/-]+)$/.exec(b.href)?.[1] : undefined;
    const path = link ?? (b.itemType === 'entitlement-group' ? `/group/${encodeURIComponent(b.id)}` : `/${encodeURIComponent(b.id)}`);
    return { id: String(b.id), title: String(b.title ?? ''), path };
  });
}

/** One purchase: its downloads and keys. A month of old Choice has no single record, so its parts are collected. */
export function readPurchase(rows: unknown[]): any {
  const item = findKey(rows, 'userLibraryItem', isObject);
  const has = (e: any) => e?.downloads?.length || e?.keys?.length;
  if (item && has(item.entitlements)) return item;
  const downloads: any[] = [];
  const keys: any[] = [];
  const unavailable = new Set<unknown>();
  for (const o of objects(rows)) {
    if (o.type === 'download_drm_free' && o.title) downloads.push(o);
    else if ('redemptionData' in o && o.title) keys.push(o);
    // "Pick 9 of 12" months: games that were not picked and no longer can be are not owned.
    if (o.entitlementId && o.eligible === false && !o.redeemed) unavailable.add(o.entitlementId);
  }
  if (!item && !downloads.length && !keys.length) return null;
  return { ...item, entitlements: { downloads, keys: keys.filter((k) => !unavailable.has(k.id) || k.redemptionData?.keyFormatted) } };
}

/**
 * Humble names most bundles after what is in them: "Humble Software Bundle", "Humble Tech Book Bundle".
 * Its own type filter would be exact, but Cloudflare blocks that request for apps, so it is not used.
 */
export function bundleTopic(title: string): 'software' | 'book' | undefined {
  if (/\bsoftware\b.*\bbundle\b/i.test(title)) return 'software';
  if (/\b(book|books|ebook|comics?|manga|audiobook)\b.*\bbundle\b/i.test(title)) return 'book';
  return undefined;
}

/** Humble says "ebook" or "windows" per file. Newer pages put it at the end of the key: "somebook_ebook". */
const fileType = (f: any) => String(f?.platform ?? f?.key ?? '').toLowerCase().split('_').at(-1)!;

/** A list, or nothing. Any other form is reported, so entries never go missing silently. */
function listOf(v: unknown, what: string): any[] {
  if (v == null) return [];
  if (Array.isArray(v)) return v;
  const shape = typeof v === 'string' && /^\$[\w@:.-]{1,80}$/.test(v) ? v : typeof v;
  throw new UpstreamError(t('its list of {what} has an unknown form ({shape})', { what: t(what), shape }));
}

export function itemsFromBundle(bundle: any, purchase: Purchase, includeRevealed: boolean): LibraryItem[] {
  const name = purchase.title || String(bundle?.title ?? '');
  const topic = bundleTopic(name);
  const items: LibraryItem[] = [];
  const acquiredAt = date(bundle?.choiceDate) ?? date(bundle?.releaseDate);
  const from = { acquiredAt, storeUrl: BASE + purchase.path, bundle: name || undefined };
  for (const d of listOf(bundle?.entitlements?.downloads, tr('downloads'))) {
    // Almost every purchase has a "No Content" entry without files.
    if (d?.type !== 'download_drm_free' || !d.title) continue;
    const files = listOf(d.downloads, tr('files')).map(fileType);
    if (!files.length) continue;
    // Files decide first: soundtracks come with games, and books with software.
    const category: Category | undefined = files.some((f) => APP_FILES.includes(f)) ? (topic && 'software')
      : files.includes('ebook') ? 'book' : files.includes('audio') ? 'audio' : files.some((f) => f === 'video' || f === 'comedy') ? 'video' : topic ?? 'other';
    items.push({ externalId: `dl:${d.id ?? normalizeTitle(d.title)}`, title: d.title, category, ...from });
  }
  for (const k of listOf(bundle?.entitlements?.keys, tr('keys'))) {
    if (!k?.title) continue;
    const title = stripKeySuffix(k.title);
    // Only whether a key was revealed is read. The key itself is never kept.
    const revealed = Boolean(k.redemptionData?.keyFormatted);
    // A used game key is already in Steam's list. A used software or book key shows up nowhere else.
    const externalId = `key:${purchase.id}:${normalizeTitle(k.title)}`;
    if (revealed && !includeRevealed && !topic) continue;
    items.push({
      externalId, title, kind: revealed ? 'revealed' : 'key', category: topic, ...from,
    });
  }
  return items;
}

/**
 * A download has one id, in however many bundles it was bought. The oldest bundle keeps that id, and the
 * others add their own, so that every bundle counts as a copy and the order of reading does not matter.
 */
export function joinBundles(read: { id: string; items: LibraryItem[] }[]): LibraryItem[] {
  const age = (b: { items: LibraryItem[] }) => b.items[0]?.acquiredAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  const byId = new Map<string, LibraryItem>();
  for (const { id, items } of [...read].sort((a, b) => age(a) - age(b) || (a.id < b.id ? -1 : 1))) {
    for (const x of items) {
      const first = byId.get(x.externalId);
      if (!first) byId.set(x.externalId, x);
      else if (first.storeUrl !== x.storeUrl) byId.set(`${x.externalId}@${id}`, { ...x, externalId: `${x.externalId}@${id}`, sameAs: x.externalId });
    }
  }
  return [...byId.values()];
}

export const humble: Connector = {
  platform: 'humble',
  access: 'unofficial',
  accessNote: tr('Humble has no public API. This reads your library pages with your session cookie, which gives full access to your Humble account. It stays encrypted on this computer.'),
  steps: [
    { text: tr('Sign in to Humble, including any two-factor code, and open your library.'), url: BASE },
    { text: tr('On the library page, press F12, open the Network tab and press F5.') },
    { text: tr('Right-click the first line, "library", and choose Copy > Copy as cURL. Any version of it works.') },
  ],
  fields: [
    { name: 'cookie', label: tr('Session cookie'), type: 'secret', placeholder: 'ory_session_abc123=…', hint: tr('Paste the copied text as it is. Longshelf keeps only the login cookie from it. The cookie alone, as name=value, works too.') },
    { name: 'includeRevealed', label: tr('Also list game keys I already revealed'), type: 'checkbox', hint: tr('Usually these are already in your Steam library.') },
  ],

  browser: {
    start: BASE,
    readCookies(cookies) {
      const session = cookies.find((c) => c.name.startsWith('ory_session_'));
      return session && { cookie: `${session.name}=${session.value}` };
    },
  },

  async authorize(input, http) {
    const cookie = parseCookie(input.cookie ?? '');
    await purchases(http, cookie);
    // Humble shows no stable account id on these pages, so one Humble account per user.
    return { credentials: { cookie, includeRevealed: input.includeRevealed === 'true' }, accountId: 'humble', accountName: tr('Humble account') };
  },

  async fetchLibrary(credentials, { http, progress }) {
    const { cookie, includeRevealed } = credentials as { cookie: string; includeRevealed: boolean };
    progress(tr('Reading library'), 0, null);
    const list = await purchases(http, cookie);
    let done = 0;
    const failed = new Map<string, string[]>();
    const read: { id: string; items: LibraryItem[] }[] = [];
    await pool(list, 3, async (b) => {
      try {
        const payload = await page(http, b.path, cookie, false);
        const item = readPurchase(parseFlight(payload));
        if (!item) throw new UpstreamError(describeEmpty(payload));
        read.push({ id: b.id, items: itemsFromBundle(item, b, includeRevealed) });
      } catch (e) {
        if (e instanceof AuthError || e instanceof CancelledError) throw e;
        const reason = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '');
        failed.set(reason, [...(failed.get(reason) ?? []), b.title || b.id]);
      }
      progress(tr('Reading bundles'), ++done, list.length);
    });
    const count = [...failed.values()].flat().length;
    if (list.length && count === list.length) throw new UpstreamError(t('Could not read any bundle. Reason: {reason}.', { reason: [...failed.keys()].slice(0, 3).join('; ') }));
    return {
      items: joinBundles(read), complete: count === 0,
      warnings: [...failed].map(([reason, titles]) => plural(list.length, 'Could not read {failed} of {n} bundle. Reason: {reason}. Bundles: {titles}', 'Could not read {failed} of {n} bundles. Reason: {reason}. Bundles: {titles}', { failed: titles.length, reason, titles: `${titles.slice(0, 5).join(', ')}${titles.length > 5 ? '…' : ''}` })),
    };
  },
};
