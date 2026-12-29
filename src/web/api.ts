import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Category, ConnectionDto, ConnectorDto, GameDto, SavedView, Status } from '../shared/types.ts';

export async function call<T>(path: string, method = 'GET', body?: unknown, keepalive = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-longshelf': '1' }, body: body === undefined ? undefined : JSON.stringify(body), keepalive: keepalive && JSON.stringify(body).length < 60_000 });
  } catch {
    throw new Error('The Longshelf server is not running. Start it, then try again.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `The server returned HTTP ${res.status}.`);
  return data as T;
}

type Connections = { connections: ConnectionDto[]; metadata: { running: { phase: string; done: number; total: number | null } | null; warnings: string[] } };

export interface Library { games: GameDto[]; distinct: string[] }
export const useLibrary = (busy: boolean) => useQuery({ queryKey: ['library'], queryFn: () => call<Library>('/library'), refetchInterval: busy ? 4000 : false });
export const useConnections = () => useQuery({
  queryKey: ['connections'], queryFn: () => call<Connections>('/connections'),
  refetchInterval: (q) => (isBusy(q.state.data) ? 1000 : 60_000),
});
export const isBusy = (d: Connections | undefined) => !!d && (!!d.metadata.running || d.connections.some((c) => c.running));
export const useConnectors = () => useQuery({ queryKey: ['connectors'], queryFn: () => call<{ connectors: ConnectorDto[] }>('/connectors').then((r) => r.connectors), staleTime: Infinity });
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
      const gone = new Set(removeTags?.map((t) => t.toLowerCase()));
      qc.setQueryData<Library>(['library'], (l) => l && { ...l, games: l.games.map((g) => (set.has(g.id) ? { ...g, ...fields, tags: gone.size ? g.tags.filter((t) => !gone.has(t.name.toLowerCase())) : g.tags, statusChosen: g.statusChosen || !!fields.status } : g)) });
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
