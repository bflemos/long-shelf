import { useMemo, useState, type ReactNode } from 'react';
import { language, num, t, tr } from '../shared/i18n.ts';
import { CATEGORIES, categoryLabel, PLATFORMS, STATUSES, isApp, platformLabel, statusLabel, type GameDto } from '../shared/types.ts';
import { call, useAction, useTagNames, useViews } from './api.ts';
import { cleared, emptyFilters, fromQuery, isNarrowed, possibleDuplicates, SPECIAL, toQuery, type counts, type Filters, type Special } from './filters.ts';
import { Icon, Mark, errorText } from './ui.tsx';

interface Props { all: GameDto[]; games: GameDto[]; distinct: string[]; facets: ReturnType<typeof counts>; filters: Filters; update: (f: Partial<Filters>) => void; open: boolean; onClose: () => void; onDuplicates: () => void; onConnect: () => void }

/** "Ação" is found by "acao". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

function Row({ on, count, onClick, children }: { on: boolean; count: number | undefined; onClick: () => void; children: ReactNode }) {
  return <button className="facet" aria-pressed={on} onClick={onClick}><span>{children}</span><span className="n">{num(count ?? 0)}</span></button>;
}

export function Sidebar({ all: library, games, distinct, facets, filters, update, open, onClose, onDuplicates, onConnect }: Props) {
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const views = useViews();
  const { shown } = useTagNames();
  const saveView = useAction((name: string) => call('/views', 'POST', { name, query: toQuery(filters) }));
  const removeView = useAction((id: string) => call(`/views/${id}`, 'DELETE'));
  const duplicates = useMemo(() => possibleDuplicates(games, distinct).length, [games, distinct]);

  const picked = new Set([...filters.tags, ...filters.not].map((x) => x.toLowerCase()));
  const wanted = fold(find);
  /** Typing a heading, such as "status", shows all that is under it. */
  const hit = (heading: string, ...names: string[]) => !wanted || (wanted.length > 2 && fold(heading).startsWith(wanted)) || names.some((n) => fold(n).includes(wanted));
  const rank = (m: Map<string, number>) => [...m].filter(([x]) => !picked.has(x.toLowerCase())).sort((a, b) => b[1] - a[1] || shown(a[0]).localeCompare(shown(b[0]), language()));
  const tags = rank(facets.tags).filter(([x]) => hit(t('Tags'), x, shown(x)));
  const features = rank(facets.features).filter(([x]) => hit(t('Features'), x, shown(x)));
  const tagRow = ([x, n]: [string, number]) => (
    <div className="facet-row" key={x}>
      <Row on={false} count={n} onClick={() => update({ tags: [...filters.tags, x] })}>{shown(x)}</Row>
      <button className="icon" title={t('Leave out {tag}', { tag: shown(x) })} aria-label={t('Leave out {tag}', { tag: shown(x) })} onClick={() => update({ not: [...filters.not, x] })}><Icon name="minus" /></button>
    </div>
  );
  const limit = all || wanted ? 200 : 18;
  const query = toQuery(filters);
  const platforms = PLATFORMS.filter((p) => games.some((g) => g.copies.some((c) => c.platform === p)) && hit(t('Platform'), platformLabel(p)));
  const statuses = STATUSES.filter((s) => hit(t('Status'), statusLabel(s, filters.type)));
  const pickedTags = filters.tags.filter((x) => hit(t('Tags'), x, shown(x)));
  const leftOut = filters.not.filter((x) => hit(t('Tags'), x, shown(x)));
  const dirty = isNarrowed(filters);
  const savedViews = (views.data ?? []).filter((v) => hit(t('Saved views'), v.name));
  const canSave = !wanted && dirty;
  const allName = t({ game: tr('All games'), software: tr('All software'), book: tr('All books'), audio: tr('All audio'), video: tr('All video'), other: tr('All other items') }[filters.type]);
  const special = (Object.keys(SPECIAL) as Special[]).filter((k) => (k === 'favorites' || facets.special.get(k) || filters.only === k) && hit('', t(SPECIAL[k])));
  const showAll = hit('', allName);
  const showDuplicates = duplicates > 0 && hit('', t('Possible duplicates…'));
  const sections = CATEGORIES.map((c) => ({ c, n: library.filter((g) => g.category === c && !g.hidden).length, any: library.some((g) => g.category === c) })).filter((x) => x.c === 'game' || x.any || x.c === filters.type);

  const shownSections = sections.length > 1 ? sections.filter((x) => hit(t('Library'), categoryLabel(x.c))) : [];
  const nothing = wanted && !shownSections.length && !showAll && !special.length && !showDuplicates && !savedViews.length && !platforms.length && !statuses.length && !pickedTags.length && !leftOut.length && !tags.length && !features.length;

  return (
    <nav className={`side ${open ? 'open' : ''}`} aria-label={t('Filters')}>
      <button className="only-narrow close-side" onClick={onClose}>{t('Show list')}</button>
      <label className="search side-search">
        <Icon name="search" />
        <span className="sr">{t('Find a filter')}</span>
        <input type="search" placeholder={t('Find a filter')} title={t('Tags, platforms, status and everything else in this panel')} value={find} onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && find) { e.preventDefault(); setFind(''); } }} />
      </label>
      {shownSections.length > 0 && (
        <section>
          <h2>{t('Library')}</h2>
          {shownSections.map(({ c, n }) => <Row key={c} on={filters.type === c} count={n} onClick={() => update({ ...emptyFilters, type: c, sort: filters.sort, view: filters.view })}>{categoryLabel(c)}</Row>)}
        </section>
      )}
      {(showAll || special.length > 0 || showDuplicates) && <section>
        {showAll && <button className="facet" aria-pressed={!dirty} onClick={() => update(cleared(filters))}><span>{allName}</span><span className="n">{num(games.filter((g) => !g.hidden).length)}</span></button>}
        {special.map((k) => (
          <Row key={k} on={filters.only === k} count={facets.special.get(k)} onClick={() => update({ only: filters.only === k ? null : k })}>{t(SPECIAL[k])}</Row>
        ))}
        {showDuplicates && <button className="facet" onClick={onDuplicates}><span>{t('Possible duplicates…')}</span><span className="n">{num(duplicates)}</span></button>}
      </section>}

      {(savedViews.length > 0 || canSave) && (
        <section>
          <h2>{t('Saved views')}</h2>
          {savedViews.map((v) => (
            <div className="facet-row" key={v.id}>
              <button className="facet" aria-pressed={v.query === query} onClick={() => update(fromQuery(v.query))}><span>{v.name}</span></button>
              <button className="icon" aria-label={t('Delete view {name}', { name: v.name })} onClick={() => removeView.mutate(v.id)}><Icon name="x" /></button>
            </div>
          ))}
          {canSave && naming === null && !views.data?.some((v) => v.query === query) && <button className="link" onClick={() => setNaming('')}>{t('Save these filters')}</button>}
          {canSave && naming !== null && (
            <form className="inline" onSubmit={(e) => { e.preventDefault(); if (naming.trim()) saveView.mutate(naming.trim(), { onSuccess: () => setNaming(null) }); }}>
              <input autoFocus aria-label={t('Name for this view')} placeholder={t('Name')} maxLength={60} value={naming} onChange={(e) => setNaming(e.target.value)} />
              <button disabled={!naming.trim() || saveView.isPending}>{t('Save')}</button>
            </form>
          )}
          {saveView.error && <p className="error">{errorText(saveView.error)}</p>}
        </section>
      )}

      {(!wanted || platforms.length > 0) && <section>
        <div className="side-head"><h2>{t('Platform')}</h2><button className="icon" title={t('Connect a platform')} aria-label={t('Connect a platform')} onClick={onConnect}><Icon name="plus" /></button></div>
        {platforms.map((p) => <Row key={p} on={filters.platforms.includes(p)} count={facets.platforms.get(p)} onClick={() => update({ platforms: flip(filters.platforms, p) })}><Mark platform={p} label /></Row>)}
      </section>}

      {statuses.length > 0 && <section>
        <h2>{t('Status')}</h2>
        {statuses.map((s) => <Row key={s} on={filters.statuses.includes(s)} count={facets.statuses.get(s)} onClick={() => update({ statuses: flip(filters.statuses, s) })}>{statusLabel(s, filters.type)}</Row>)}
      </section>}

      {(!wanted || pickedTags.length > 0 || leftOut.length > 0 || tags.length > 0) && <section>
        <h2>{t('Tags')}</h2>
        {pickedTags.map((x) => <Row key={x} on count={facets.tags.get(x) ?? facets.features.get(x)} onClick={() => update({ tags: filters.tags.filter((y) => y !== x) })}>{shown(x)}</Row>)}
        {leftOut.map((x) => <button key={x} className="facet not" aria-pressed="true" aria-label={t('Excluding {tag}. Remove', { tag: shown(x) })} onClick={() => update({ not: filters.not.filter((y) => y !== x) })}><span>{t('Not {tag}', { tag: shown(x) })}</span></button>)}
        {tags.slice(0, limit).map(tagRow)}
        {!wanted && !tags.length && !picked.size && <p className="hint">{isApp(filters.type) ? t('Tags appear here after a sync.') : t('Tags you add appear here.')}</p>}
        {!wanted && tags.length > 18 && <button className="link" onClick={() => setAll(!all)}>{all ? t('Show fewer tags') : t('Show all {n} tags', { n: tags.length })}</button>}
      </section>}

      {features.length > 0 && <section><h2>{t('Features')}</h2>{features.map(tagRow)}</section>}
      {nothing && <p className="hint">{t('No filter has that name.')}</p>}
    </nav>
  );
}
