import { createHttp } from '../src/connectors/http.ts';
import type { ConnectorContext, Meta } from '../src/connectors/types.ts';

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> } | Error;
export interface Call { url: URL; init: RequestInit; form: URLSearchParams }

/** A fetch that answers from a handler and records every request. Unhandled requests get a 404. */
export function fakeHttp(handler: (c: Call) => Reply | undefined) {
  const calls: Call[] = [];
  const impl = (async (u: string, init: RequestInit = {}) => {
    const c = { url: new URL(u), init, form: new URLSearchParams(init.body as string) };
    calls.push(c);
    const r = handler(c) ?? { status: 404, body: 'not found' };
    if (r instanceof Error) throw r;
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: r.headers });
  }) as unknown as typeof fetch;
  return { http: createHttp(impl, { baseDelay: 1, retries: 2 }), calls };
}

export function context(http: ConnectorContext['http'], cached = new Map<string, Meta>()) {
  const saved: unknown[] = [];
  return { saved, ctx: { http, saveCredentials: async (c) => { saved.push(c); }, cachedMeta: async () => cached, progress: () => {} } satisfies ConnectorContext };
}
