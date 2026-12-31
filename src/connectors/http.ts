import { t } from '../shared/i18n.ts';

/** The user must sign in again. */
export class AuthError extends Error { override name = 'AuthError'; status?: number; }
/** The platform answered, but not in the shape we know. Usually it changed its site. */
export class UpstreamError extends Error { override name = 'UpstreamError'; }
export class RateLimitError extends UpstreamError { override name = 'RateLimitError'; }

/** The sync was cancelled, for example because the source was removed. */
export class CancelledError extends Error { override name = 'CancelledError'; }

export interface HttpOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  form?: Record<string, string>;
  redirect?: 'follow' | 'manual';
  signal?: AbortSignal;
}
export interface Http {
  text(url: string, o?: HttpOptions): Promise<{ status: number; body: string; location: string | null }>;
  json<T = any>(url: string, o?: HttpOptions): Promise<T>;
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(new CancelledError(t('Cancelled.'))); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

/**
 * Small HTTP client with timeouts and retries. Error messages name the host only:
 * Steam puts the API key in the query string, so URLs must never reach logs or the UI.
 */
export function createHttp(fetchImpl: typeof fetch = fetch, opts: { retries?: number; baseDelay?: number; timeout?: number } = {}): Http {
  const { retries = 4, baseDelay = 700, timeout = 20_000 } = opts;

  async function text(url: string, o: HttpOptions = {}) {
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
      if (o.signal?.aborted) throw new CancelledError(t('Cancelled.'));
      let res: Response;
      let body: string;
      try {
        res = await fetchImpl(url, {
          method: o.method ?? 'GET',
          headers: o.headers,
          body: o.form ? new URLSearchParams(o.form) : undefined,
          redirect: o.redirect ?? 'follow',
          signal: o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
        });
        body = await res.text();
      } catch {
        if (o.signal?.aborted) throw new CancelledError(t('Cancelled.'));
        // A POST here exchanges a one-time code or rotates a token: a blind retry could burn it.
        if (attempt >= retries || o.method === 'POST') throw new UpstreamError(t('Could not reach {host}. Check your internet connection and try again.', { host }));
        await sleep(baseDelay * 2 ** attempt, o.signal);
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < retries && o.method !== 'POST') {
        const after = Number(res.headers.get('retry-after'));
        await sleep(after > 0 ? Math.min(after * 1000, 30_000) : baseDelay * 2 ** attempt, o.signal);
        continue;
      }
      if (res.status === 429) throw new RateLimitError(t('{host} is limiting requests. Try again in a few minutes.', { host }));
      if (res.status >= 500) throw new UpstreamError(t('{host} is having problems (HTTP {status}).', { host, status: String(res.status) }));
      return { status: res.status, body, location: res.headers.get('location') };
    }
  }

  async function json<T>(url: string, o: HttpOptions = {}): Promise<T> {
    const host = new URL(url).host;
    const r = await text(url, { redirect: 'manual', ...o });
    if (r.status === 401 || r.status === 403) throw Object.assign(new AuthError(t('{host} rejected the login.', { host })), { status: r.status });
    if (r.status >= 300 && r.status < 400) throw new AuthError(t('{host} asked to sign in again.', { host }));
    let data: unknown;
    try { data = JSON.parse(r.body); } catch { throw new UpstreamError(t('{host} sent an unexpected response (HTTP {status}).', { host, status: String(r.status) })); }
    if (r.status >= 400) throw Object.assign(new UpstreamError(t('{host} returned HTTP {status}.', { host, status: String(r.status) })), { data });
    return data as T;
  }
  return { text, json };
}

/** The same client, stopped by one signal. */
export const cancellable = (http: Http, signal: AbortSignal): Http => ({
  text: (url, o) => http.text(url, { ...o, signal }),
  json: (url, o) => http.json(url, { ...o, signal }),
});

/**
 * Calls with a token that can go stale at any moment. A rejected token is refreshed once,
 * shared by all requests in flight, before the user is asked to sign in again.
 */
export function withRefresh<T>(initial: T, stale: boolean, refresh: (old: T) => Promise<T>) {
  let current = initial;
  let pending: Promise<T> | undefined = stale ? refresh(initial) : undefined;
  return async <R>(call: (token: T) => Promise<R>): Promise<R> => {
    if (pending) current = await pending;
    const used = current;
    try {
      return await call(used);
    } catch (e) {
      // 403 means "not this item", not "not logged in".
      if (!(e instanceof AuthError) || e.status === 403) throw e;
      if (used === current) current = await (pending ??= refresh(used));
      return call(current);
    }
  };
}

/** Runs fn over items with at most `limit` in flight. Rejects on the first error. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !failed) {
      const i = next++;
      try { out[i] = await fn(items[i]!, i); } catch (e) { failed = true; throw e; }
    }
  }));
  return out;
}

export function date(v: unknown): Date | undefined {
  if (v == null || v === '' || v === 0) return undefined;
  const d = new Date(typeof v === 'number' ? v * 1000 : String(v));
  return Number.isNaN(d.getTime()) ? undefined : d;
}
