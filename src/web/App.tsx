import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { call, isBusy, useAction, useConnections, useLibrary } from './api.ts';
import { t } from '../shared/i18n.ts';
import { countOf, type Platform } from '../shared/types.ts';
import { cleared, counts, filterGames, fromQuery, isNarrowed, SORTS, sortGames, toQuery, type Filters, type Sort } from './filters.ts';
import { Sidebar } from './Sidebar.tsx';
import { Shelf } from './Shelf.tsx';
import { Detail } from './Detail.tsx';
import { Resizer } from './Resizer.tsx';
import { ConnectPlatform, LoginBar, Sources } from './Sources.tsx';
import { Settings } from './Settings.tsx';
import { UpdateBar } from './Updates.tsx';
import { AddGames } from './AddGames.tsx';
import { BulkBar } from './BulkBar.tsx';
import { Duplicates } from './Duplicates.tsx';
import { dismiss, useNotices } from './notices.ts';
import { Icon, errorText } from './ui.tsx';

function useFilters() {
  const [filters, set] = useState(() => fromQuery(location.search));
  useEffect(() => {
    const back = () => set(fromQuery(location.search));
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  const update = useCallback((change: Partial<Filters>) => {
    const next = { ...fromQuery(location.search), ...change };
    const query = toQuery(next);
    // Typing should not fill the history with one entry per letter.
    history['q' in change ? 'replaceState' : 'pushState'](null, '', query ? `?${query}` : location.pathname);
    set(next);
  }, []);
  return [filters, update] as const;
}

export function App() {
  const [filters, update] = useFilters();
  const connections = useConnections();
  const busy = isBusy(connections.data);
  const library = useLibrary(busy);
  const games = library.data?.games;
  const notices = useNotices();
  const deferred = useDeferredValue(filters);
  // One section at a time: games, books and so on never mix in one list.
  const section = useMemo(() => (games ?? []).filter((g) => g.category === deferred.type), [games, deferred.type]);
  const sorted = useMemo(() => sortGames(section, deferred.sort), [section, deferred.sort]);
  const shown = useMemo(() => filterGames(sorted, deferred), [sorted, deferred]);
  const facets = useMemo(() => counts(section, deferred), [section, deferred]);

  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [panel, setPanel] = useState<'sources' | 'add' | 'duplicates' | 'connect' | 'settings' | null>(null);
  const [connecting, setConnecting] = useState<Platform | null>(null);
  const connect = (p: Platform | null) => { setConnecting(p); setPanel('connect'); };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const demo = useAction(() => call('/demo', 'POST'));
  const open = games?.find((g) => g.id === openId);
  // Give the keyboard back to the game that was open.
  const close = useCallback(() => {
    const id = openId;
    setOpenId(null);
    requestAnimationFrame(() => (document.querySelector<HTMLElement>(`[data-game="${id}"]`) ?? search.current)?.focus({ preventScroll: true }));
  }, [openId]);

  useEffect(() => setSelected(new Set()), [filters.type]);

  // The last sync's games arrive after its status flips to done.
  const refetch = library.refetch;
  useEffect(() => { if (!busy) void refetch(); }, [busy, refetch]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if (e.key === '/' && !typing) { e.preventDefault(); search.current?.focus(); }
      if (e.key === 'Escape') { if (openId) close(); else if (selected.size) setSelected(new Set()); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [openId, selected, close]);

  const toggle = useCallback((id: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }), []);
  const running = connections.data?.connections.find((c) => c.running)?.running ?? connections.data?.metadata.running;
  const needsLogin = connections.data?.connections.filter((c) => c.state === 'needs_login' || c.state === 'error').length ?? 0;
  const isDemo = connections.data?.connections.some((c) => c.kind === 'demo');
  const isEmpty = games?.length === 0;
  const filtering = isNarrowed(filters);

  return (
    <div className={`app ${open ? 'has-detail' : ''}`}>
      <header className="top">
        <h1>Longshelf</h1>
        <label className="search">
          <Icon name="search" />
          <span className="sr">{t('Search your games')}</span>
          <input ref={search} type="search" value={filters.q} placeholder={t('Search title or developer')} onChange={(e) => update({ q: e.target.value })} />
          <kbd>/</kbd>
        </label>
        <div className="top-actions">
          <button className="only-narrow" onClick={() => setFiltersOpen((v) => !v)} aria-expanded={filtersOpen}><Icon name="filter" />{t('Filters')}</button>
          <button onClick={() => setPanel('add')}><Icon name="plus" /><span className="wide-only">{t('Add games')}</span><span className="only-narrow">{t('Add')}</span></button>
          <button onClick={() => setPanel('sources')}>
            <Icon name="sync" />{t('Sources')}{needsLogin > 0 && <span className="badge" title={t('Needs attention')}>{needsLogin}</span>}
          </button>
          <button className="gear" aria-label={t('Settings')} title={t('Settings')} onClick={() => setPanel('settings')}><Icon name="gear" /></button>
        </div>
      </header>

      {!isEmpty && games && <Sidebar all={games} games={section} distinct={library.data!.distinct} facets={facets} filters={filters} update={update} open={filtersOpen} onClose={() => setFiltersOpen(false)} onDuplicates={() => setPanel('duplicates')} onConnect={() => connect(null)} />}

      <main className={isEmpty ? 'full' : ''}>
        <UpdateBar />
        <LoginBar onSignIn={connect} />
        {library.error ? (
          <div className="empty"><h2>{t('Your library did not load')}</h2><p>{errorText(library.error)}</p><button className="primary" onClick={() => void refetch()}>{t('Try again')}</button></div>
        ) : !games ? <div className="empty" aria-busy="true"><p>{t('Loading your library…')}</p></div> : isEmpty ? (
          <div className="empty">
            <h2>{running ? t('Reading your library…') : t('Put every game you own on one shelf')}</h2>
            <p>{running ? t('Games appear here as soon as the first platform answers.') : t('Connect Steam, Epic, GOG, Humble or itch.io. Longshelf only reads your library. It never changes anything on a platform.')}</p>
            {!running && <div className="row"><button className="primary" onClick={() => connect(null)}>{t('Connect a platform')}</button><button disabled={demo.isPending} onClick={() => demo.mutate()}>{t('Look around with demo games')}</button></div>}
            {demo.error && <p className="error">{errorText(demo.error)}</p>}
          </div>
        ) : (
          <>
            {isDemo && <div className="demo-bar">{t('These are demo games. They go away when you connect a platform.')} <button className="link" onClick={() => connect(null)}>{t('Connect a platform')}</button></div>}
            <div className="toolbar">
              <p className="count" aria-live="polite"><strong>{countOf(shown.length, filters.type)}</strong></p>
              {filtering && <button className="link" onClick={() => update(cleared(filters))}>{t('Clear filters')}</button>}
              {running && <p className="progress"><span className="spinner" />{running.phase}{running.total ? ` ${t('{done} of {total}', { done: running.done, total: running.total })}` : ''}</p>}
              <span className="grow" />
              <button disabled={!shown.length} aria-label={t('Pick one')} title={t('Open a random entry from this list')} onClick={() => setOpenId(shown[Math.floor(Math.random() * shown.length)]!.id)}><Icon name="dice" /><span className="wide-only">{t('Pick one')}</span></button>
              <label className="select"><span className="sr">{t('Sort by')}</span>
                <select value={filters.sort} onChange={(e) => update({ sort: e.target.value as Sort })}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select>
              </label>
              <div className="seg" role="group" aria-label={t('Layout')}>
                <button aria-pressed={filters.view === 'grid'} aria-label={t('Covers')} onClick={() => update({ view: 'grid' })}><Icon name="grid" /></button>
                <button aria-pressed={filters.view === 'list'} aria-label={t('List')} onClick={() => update({ view: 'list' })}><Icon name="list" /></button>
              </div>
            </div>
            {shown.length ? <Shelf games={shown} view={filters.view} openId={openId} selected={selected} onOpen={setOpenId} onToggle={toggle} resetKey={toQuery(deferred)} /> : (
              <div className="empty small"><h2>{t('Nothing here matches')}</h2><p>{t('Try fewer filters or another search.')}</p><button onClick={() => update(cleared(filters))}>{t('Clear filters')}</button></div>
            )}
          </>
        )}
      </main>

      {open && <Resizer />}
      {open && <Detail key={open.id} game={open} onClose={close} onOpen={setOpenId} onTag={(tag) => update({ tags: [...new Set([...filters.tags, tag])] })} />}
      <p className="sr" role="status">{busy ? t('Syncing.') : ''}</p>
      <div className="notices" role="alert">{notices.map((n) => <div key={n.id}>{n.text}{n.retry && <button onClick={() => { dismiss(n.id); n.retry!(); }}>{t('Try again')}</button>}<button className="icon" aria-label={t('Dismiss')} onClick={() => dismiss(n.id)}><Icon name="x" /></button></div>)}</div>
      {selected.size > 0 && games && <BulkBar games={games} selected={selected} shown={shown} setSelected={setSelected} />}
      {panel === 'sources' && <Sources onClose={() => setPanel(null)} onAdd={() => setPanel('add')} />}
      {panel === 'settings' && <Settings onClose={() => setPanel(null)} />}
      {panel === 'add' && <AddGames onClose={() => setPanel(null)} onConnect={connect} />}
      {panel === 'connect' && <ConnectPlatform initial={connecting} onClose={() => setPanel(null)} onDone={() => setPanel('sources')} onAdd={() => setPanel('add')} />}
      {panel === 'duplicates' && games && <Duplicates games={section} distinct={library.data!.distinct} onClose={() => setPanel(null)} />}
    </div>
  );
}
