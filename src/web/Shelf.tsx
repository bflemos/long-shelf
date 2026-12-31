import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { t } from '../shared/i18n.ts';
import { statusLabel, type GameDto } from '../shared/types.ts';
import { useTagNames } from './api.ts';
import { ago, playtime } from './filters.ts';
import { Cover, Icon, Marks } from './ui.tsx';

interface Props { games: GameDto[]; view: 'grid' | 'list'; openId: string | null; selected: ReadonlySet<string>; onOpen: (id: string) => void; onToggle: (id: string) => void; resetKey: string }

/** Only the rows on screen exist in the page, so thousands of games stay fast. */
export function Shelf({ games, view, openId, selected, onOpen, onToggle, resetKey }: Props) {
  const { shown } = useTagNames();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    setWidth(el.clientWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pad = width < 600 ? 16 : 24;
  const gap = width < 600 ? 12 : 20;
  const inner = Math.max(width - pad * 2, 1);
  const cols = view === 'list' ? 1 : Math.max(2, Math.floor((inner + gap) / (156 + gap)));
  const cell = (inner - gap * (cols - 1)) / cols;
  const height = view === 'list' ? 52 : Math.round(cell * 1.5) + 74;
  const rows = useVirtualizer({ count: Math.ceil(games.length / cols), getScrollElement: () => box.current, estimateSize: () => height, overscan: view === 'list' ? 12 : 3 });
  useEffect(() => { rows.measure(); }, [height, cols, rows]);
  useEffect(() => { box.current?.scrollTo({ top: 0 }); }, [resetKey]);

  const click = (g: GameDto) => (e: React.MouseEvent) => (e.ctrlKey || e.metaKey ? onToggle(g.id) : onOpen(g.id));
  return (
    <div className={`shelf ${view} ${selected.size ? 'selecting' : ''}`} ref={box}>
      {view === 'list' && <div className="list-head" aria-hidden="true"><span /><span>{t('Title')}</span><span className="xwide-only">{t('Tags')}</span><span>{t('On')}</span><span className="wide-only">{t('Status')}</span><span className="wide-only">{t('Time played')}</span><span className="wide-only">{t('Last played')}</span></div>}
      <ul style={{ height: rows.getTotalSize() }}>
        {width > 0 && rows.getVirtualItems().flatMap((row) => games.slice(row.index * cols, row.index * cols + cols).map((g, i) => (
          <li key={g.id} className={`${openId === g.id ? 'open' : ''} ${selected.has(g.id) ? 'selected' : ''}`}
            style={{ width: view === 'list' ? '100%' : cell, height: view === 'list' ? height : undefined, transform: `translate(${view === 'list' ? 0 : pad + i * (cell + gap)}px, ${row.start}px)` }}>
            <label className="pick"><input type="checkbox" checked={selected.has(g.id)} onChange={() => onToggle(g.id)} aria-label={t('Select {title}', { title: g.title })} /></label>
            <button className="game" data-game={g.id} onClick={click(g)}>
              <Cover game={g} />
              <span className="title">{g.favorite && <span className="fav"><Icon name="heart" fill /></span>}{g.title}</span>
              {view === 'list' && <span className="xwide-only list-tags">{g.tags.filter((x) => x.kind !== 'feature').slice(0, 5).map((x) => shown(x.name)).join(', ')}</span>}
              <Marks game={g} />
              {view === 'list' && <><span className="wide-only">{statusLabel(g.status, g.category)}</span><span className="wide-only num">{playtime(g.playtimeMin)}</span><span className="wide-only num">{ago(g.lastPlayedAt)}</span></>}
            </button>
          </li>
        )))}
      </ul>
    </div>
  );
}
