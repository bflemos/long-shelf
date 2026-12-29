import { useMemo, useState, type ReactNode } from 'react';
import { CATEGORIES, CATEGORY_LABEL, PLATFORMS, STATUSES, isApp, statusLabel, type GameDto } from '../shared/types.ts';
import { call, useAction, useViews } from './api.ts';
import { cleared, emptyFilters, fromQuery, isNarrowed, possibleDuplicates, SPECIAL, toQuery, type counts, type Filters, type Special } from './filters.ts';
import { Icon, Mark, errorText } from './ui.tsx';

interface Props { all: GameDto[]; games: GameDto[]; distinct: string[]; facets: ReturnType<typeof counts>; filters: Filters; update: (f: Partial<Filters>) => void; open: boolean; onClose: () => void; onDuplicates: () => void; onConnect: () => void }

const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

function Row({ on, count, onClick, children }: { on: boolean; count: number | undefined; onClick: () => void; children: ReactNode }) {
  return <button className="facet" aria-pressed={on} onClick={onClick}><span>{children}</span><span className="n">{(count ?? 0).toLocaleString('en')}</span></button>;
}

export function Sidebar({ all: library, games, distinct, facets, filters, update, open, onClose, onDuplicates, onConnect }: Props) {
  const [tagSearch, setTagSearch] = useState('');
  const [all, setAll] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const views = useViews();
  const saveView = useAction((name: string) => call('/views', 'POST', { name, query: toQuery(filters) }));
  const removeView = useAction((id: string) => call(`/views/${id}`, 'DELETE'));
  const duplicates = useMemo(() => possibleDuplicates(games, distinct).length, [games, distinct]);

  const picked = new Set([...filters.tags, ...filters.not].map((t) => t.toLowerCase()));
  const rank = (m: Map<string, number>) => [...m].filter(([t]) => !picked.has(t.toLowerCase())).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const tags = rank(facets.tags).filter(([t]) => t.toLowerCase().includes(tagSearch.trim().toLowerCase()));
  const features = rank(facets.features);
  const tagRow = ([t, n]: [string, number]) => (
    <div className="facet-row" key={t}>
      <Row on={false} count={n} onClick={() => update({ tags: [...filters.tags, t] })}>{t}</Row>
      <button className="icon" title={`Leave out ${t}`} aria-label={`Leave out ${t}`} onClick={() => update({ not: [...filters.not, t] })}><Icon name="minus" /></button>
    </div>
  );
  const limit = all || tagSearch ? 200 : 18;
  const query = toQuery(filters);
  const platforms = PLATFORMS.filter((p) => games.some((g) => g.copies.some((c) => c.platform === p)));
  const dirty = isNarrowed(filters);
  const sections = CATEGORIES.map((c) => ({ c, n: library.filter((g) => g.category === c && !g.hidden).length, any: library.some((g) => g.category === c) })).filter((x) => x.c === 'game' || x.any || x.c === filters.type);

  return (
    <nav className={`side ${open ? 'open' : ''}`} aria-label="Filters">
      <button className="only-narrow close-side" onClick={onClose}>Show list</button>
      {sections.length > 1 && (
        <section>
          <h2>Library</h2>
          {sections.map(({ c, n }) => <Row key={c} on={filters.type === c} count={n} onClick={() => update({ ...emptyFilters, type: c, sort: filters.sort, view: filters.view })}>{CATEGORY_LABEL[c]}</Row>)}
        </section>
      )}
      <section>
        <button className="facet" aria-pressed={!dirty} onClick={() => update(cleared(filters))}><span>All {filters.type === 'other' ? 'other items' : CATEGORY_LABEL[filters.type].toLowerCase()}</span><span className="n">{games.filter((g) => !g.hidden).length.toLocaleString('en')}</span></button>
        {(Object.keys(SPECIAL) as Special[]).filter((k) => k === 'favorites' || facets.special.get(k) || filters.only === k).map((k) => (
          <Row key={k} on={filters.only === k} count={facets.special.get(k)} onClick={() => update({ only: filters.only === k ? null : k })}>{SPECIAL[k]}</Row>
        ))}
        {duplicates > 0 && <button className="facet" onClick={onDuplicates}><span>Possible duplicates…</span><span className="n">{duplicates}</span></button>}
      </section>

      {(!!views.data?.length || dirty) && (
        <section>
          <h2>Saved views</h2>
          {views.data?.map((v) => (
            <div className="facet-row" key={v.id}>
              <button className="facet" aria-pressed={v.query === query} onClick={() => update(fromQuery(v.query))}><span>{v.name}</span></button>
              <button className="icon" aria-label={`Delete view ${v.name}`} onClick={() => removeView.mutate(v.id)}><Icon name="x" /></button>
            </div>
          ))}
          {dirty && naming === null && !views.data?.some((v) => v.query === query) && <button className="link" onClick={() => setNaming('')}>Save these filters</button>}
          {naming !== null && (
            <form className="inline" onSubmit={(e) => { e.preventDefault(); if (naming.trim()) saveView.mutate(naming.trim(), { onSuccess: () => setNaming(null) }); }}>
              <input autoFocus aria-label="Name for this view" placeholder="Name" maxLength={60} value={naming} onChange={(e) => setNaming(e.target.value)} />
              <button disabled={!naming.trim() || saveView.isPending}>Save</button>
            </form>
          )}
          {saveView.error && <p className="error">{errorText(saveView.error)}</p>}
        </section>
      )}

      <section>
        <div className="side-head"><h2>Platform</h2><button className="icon" title="Connect a platform" aria-label="Connect a platform" onClick={onConnect}><Icon name="plus" /></button></div>
        {platforms.map((p) => <Row key={p} on={filters.platforms.includes(p)} count={facets.platforms.get(p)} onClick={() => update({ platforms: flip(filters.platforms, p) })}><Mark platform={p} label /></Row>)}
      </section>

      <section>
        <h2>Status</h2>
        {STATUSES.map((s) => <Row key={s} on={filters.statuses.includes(s)} count={facets.statuses.get(s)} onClick={() => update({ statuses: flip(filters.statuses, s) })}>{statusLabel(s, filters.type)}</Row>)}
      </section>

      <section>
        <h2>Tags</h2>
        <input type="search" className="tag-search" aria-label="Find a tag" placeholder="Find a tag" value={tagSearch} onChange={(e) => setTagSearch(e.target.value)} />
        {filters.tags.map((t) => <Row key={t} on count={facets.tags.get(t) ?? facets.features.get(t)} onClick={() => update({ tags: filters.tags.filter((x) => x !== t) })}>{t}</Row>)}
        {filters.not.map((t) => <button key={t} className="facet not" aria-pressed="true" aria-label={`Excluding ${t}. Remove`} onClick={() => update({ not: filters.not.filter((x) => x !== t) })}><span>Not {t}</span></button>)}
        {tags.slice(0, limit).map(tagRow)}
        {!tags.length && !picked.size && <p className="hint">{tagSearch ? 'No tag has that name.' : isApp(filters.type) ? 'Tags appear here after a sync.' : 'Tags you add appear here.'}</p>}
        {!tagSearch && tags.length > 18 && <button className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer tags' : `Show all ${tags.length} tags`}</button>}
      </section>

      {features.length > 0 && <section><h2>Features</h2>{features.map(tagRow)}</section>}
    </nav>
  );
}
