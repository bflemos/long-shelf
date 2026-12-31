import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../shared/i18n.ts';
import type { Category, ConnectionDto, ConnectorDto, GameDto, SavedView, SignInDto, Status } from '../shared/types.ts';

export async function call<T>(path: string, method = 'GET', body?: unknown, keepalive = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-longshelf': '1' }, body: body === undefined ? undefined : JSON.stringify(body), keepalive: keepalive && JSON.stringify(body).length < 60_000 });
  } catch {
    throw new Error(t('The Longshelf server is not running. Start it, then try again.'));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? t('{host} returned HTTP {status}.', { host: 'Longshelf', status: String(res.status) }));
  return data as T;
}

type Connections = { connections: ConnectionDto[]; metadata: { running: { phase: string; done: number; total: number | null } | null; warnings: string[] } };

export interface Library { games: GameDto[]; distinct: string[]; tagLabels: Record<string, string> }
export const useLibrary = (busy: boolean) => useQuery({ queryKey: ['library'], queryFn: () => call<Library>('/library'), refetchInterval: busy ? 4000 : false });
/** Tags are kept by their English name. This gives the name to show, and turns a typed one back. */
export function useTagNames() {
  const labels = useQueryClient().getQueryData<Library>(['library'])?.tagLabels ?? {};
  return {
    shown: (name: string) => labels[name.toLowerCase()] ?? name,
    stored: (typed: string) => Object.entries(labels).find(([, label]) => label.toLowerCase() === typed.toLowerCase())?.[0] ?? typed,
  };
}
export const useConnections = () => useQuery({
  queryKey: ['connections'], queryFn: () => call<Connections>('/connections'),
  refetchInterval: (q) => (isBusy(q.state.data) ? 1000 : 60_000),
});
export const isBusy = (d: Connections | undefined) => !!d && (!!d.metadata.running || d.connections.some((c) => c.running));
export const useConnectors = () => useQuery({ queryKey: ['connectors'], queryFn: () => call<{ connectors: ConnectorDto[] }>('/connectors').then((r) => r.connectors) });
export const useSignIn = (watch: boolean) => useQuery({
  queryKey: ['sign-in'], enabled: watch, queryFn: () => call<{ signIn: SignInDto | null }>('/sign-in').then((r) => r.signIn),
  refetchInterval: 1000, refetchIntervalInBackground: true,
});
export const useViews = () => useQuery({ queryKey: ['views'], queryFn: () => call<{ views: SavedView[] }>('/views').then((r) => r.views) });

export interface Patch { title?: string; category?: Category; status?: Status; favorite?: boolean; hidden?: boolean; notes?: string; addTags?: string[]; removeTags?: string[]; restoreTags?: string[] }

/** Simple fields change on screen at once; the server's answer then replaces the guess. */
export function usePatchGames() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, patch }: { ids: string[]; patch: Patch }) => call('/games', 'PATCH', { ids, patch }),
    onMutate: async ({ ids, patch }) => {
      await qc.cancelQueries({ queryKey: ['library'] });
      const before = qc.getQueryData<Library>(['library']);
      const { addTags: _a, removeTags, restoreTags: _r, ...fields } = patch;
      const set = new Set(ids);
      const gone = new Set(removeTags?.map((x) => x.toLowerCase()));
      qc.setQueryData<Library>(['library'], (l) => l && { ...l, games: l.games.map((g) => (set.has(g.id) ? { ...g, ...fields, tags: gone.size ? g.tags.filter((x) => !gone.has(x.name.toLowerCase())) : g.tags, statusChosen: g.statusChosen || !!fields.status } : g)) });
      return { before };
    },
    onError: (_e, _v, ctx) => { if (ctx?.before) qc.setQueryData(['library'], ctx.before); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['library'] }),
  });
}

export function useAction<V = void>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'connectors' }) });
}
