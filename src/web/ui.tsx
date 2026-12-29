import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PLATFORM_LABEL, isApp, type GameDto, type Platform } from '../shared/types.ts';

const MARK: Record<Platform, string> = {
  steam: 'St', epic: 'Ep', gog: 'GO', humble: 'Hu', itch: 'it', amazon: 'Am', xbox: 'Xb', playstation: 'PS', nintendo: 'Ni', ea: 'EA', ubisoft: 'Ub', battlenet: 'Bn', other: '··',
};
export function Mark({ platform, label, dim }: { platform: Platform; label?: boolean; dim?: boolean }) {
  return (
    <span className="mark-wrap" title={label ? undefined : PLATFORM_LABEL[platform]}>
      <span className={`mark ${dim ? 'dim' : ''}`} data-platform={platform} aria-hidden={label ? true : undefined} aria-label={label ? undefined : PLATFORM_LABEL[platform]} role={label ? undefined : 'img'}>{MARK[platform]}</span>
      {label && PLATFORM_LABEL[platform]}
    </span>
  );
}

export function Marks({ game }: { game: GameDto }) {
  const seen = new Map<Platform, boolean>();
  for (const c of game.copies) seen.set(c.platform, (seen.get(c.platform) ?? true) && !!c.missingSince);
  return <span className="marks">{[...seen].map(([p, missing]) => <Mark key={p} platform={p} dim={missing} />)}</span>;
}

/** Falls back to the title in type when a store has no cover, or the image fails to load. */
export function Cover({ game }: { game: GameDto }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (game.cover && failed !== game.cover) return <img className={`cover ${!game.coverChosen && isApp(game.category) ? '' : 'whole'}`} src={game.cover} alt="" loading="lazy" decoding="async" onError={() => setFailed(game.cover)} />;
  return <span className="cover blank" aria-hidden="true">{game.title}</span>;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onClose={onClose} onMouseDown={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="dialog-body">
        <header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={() => ref.current?.close()}><Icon name="x" /></button></header>
        {children}
      </div>
    </dialog>
  );
}

const PATHS = {
  x: 'M4 4l8 8M12 4l-8 8', search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.600 10.600L14 14', grid: 'M2.500 2.500h4v4h-4zM9.500 2.500h4v4h-4zM2.500 9.500h4v4h-4zM9.500 9.500h4v4h-4z',
  list: 'M2 4h12M2 8h12M2 12h12', plus: 'M8 3v10M3 8h10', heart: 'M8 13.500S2 10 2 6a3 3 0 0 1 6-1 3 3 0 0 1 6 1c0 4-6 7.500-6 7.500z', check: 'M3 8.500l3.500 3.500L13 4.500',
  filter: 'M2 4h12M4.500 8h7M6.500 12h3', out: 'M6 3H3v10h10v-3M9 3h4v4M13 3L7.500 8.500', minus: 'M3 8h10', dice: 'M3 3h10v10H3zM6 6h.01M10 10h.01M10 6h.01M6 10h.01', sync: 'M13 5a5.500 5.500 0 0 0-10 1M3 2.500V6h3.500M3 11a5.500 5.500 0 0 0 10-1M13 13.500V10H9.500',
};
export function Icon({ name, fill }: { name: keyof typeof PATHS; fill?: boolean }) {
  return <svg className="i" viewBox="0 0 16 16" width="16" height="16" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : null);
