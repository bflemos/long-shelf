import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../shared/i18n.ts';
import { platformLabel, isApp, type GameDto, type Platform } from '../shared/types.ts';
import { humbleBundles } from './filters.ts';
import { LOGOS } from './logos.ts';

/** Shown for a platform without a logo in logos.ts. */
const MARK: Record<Platform, string> = {
  steam: 'St', epic: 'Ep', gog: 'GO', humble: 'Hu', itch: '', amazon: 'Am', xbox: 'Xb', playstation: 'PS', nintendo: 'Ni', ea: 'EA', ubisoft: 'Ub', battlenet: 'Bn', other: '··',
};
export function Mark({ platform, label, dim, detail }: { platform: Platform; label?: boolean; dim?: boolean; detail?: string | null }) {
  const name = detail ? `${platformLabel(platform)}: ${detail}` : platformLabel(platform);
  const named = { 'aria-hidden': label ? true : undefined, 'aria-label': label ? undefined : name, role: label ? undefined : 'img' } as const;
  return (
    <span className="mark-wrap" title={label ? undefined : name}>
      {LOGOS[platform]
        ? <svg className={`logo ${dim ? 'dim' : ''}`} viewBox="0 0 24 24" {...named}><path d={LOGOS[platform]} /></svg>
        : <span className={`mark ${dim ? 'dim' : ''}`} data-platform={platform} {...named}>{MARK[platform]}</span>}
      {label && name}
    </span>
  );
}

/** One mark per platform, and for Humble one per bundle. */
export function Marks({ game }: { game: GameDto }) {
  const seen = new Map<Platform, boolean>();
  for (const c of game.copies) seen.set(c.platform, (seen.get(c.platform) ?? true) && !!c.missingSince);
  return <span className="marks">{[...seen].flatMap(([p, missing]) => (p === 'humble'
    ? humbleBundles(game.copies).map((b) => <Mark key={`humble ${b.key}`} platform={p} dim={b.missing} detail={b.name} />)
    : <Mark key={p} platform={p} dim={missing} />))}</span>;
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
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onClose={(e) => { if (e.target === ref.current) onClose(); /* not a dialog inside this one */ }} onMouseDown={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="dialog-body">
        <header><h2>{title}</h2><button className="icon" aria-label={t('Close')} onClick={() => ref.current?.close()}><Icon name="x" /></button></header>
        {children}
      </div>
    </dialog>
  );
}

const PATHS = {
  pencil: 'M10.5 3L13 5.5L5.5 13L2.5 13.5L3 10.5zM9 4.5L11.5 7', image: 'M2.5 3h11v10h-11zM2.5 11l3-3 2.500 2.500 2.500-2.500 3 3M6 6h.01', chevron: 'M6 3.500L10.500 8L6 12.500', more: 'M8 3.500h.01M8 8h.01M8 12.500h.01',
  eye: 'M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8zM8 6a2 2 0 1 0 0 4a2 2 0 0 0 0-4z', eyeOff: 'M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8zM8 6a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM3 13.500L13 2.500',
  gear: 'M6.90 3.23L7.08 1.46L8.92 1.46L9.10 3.23L10.60 3.84L11.97 2.73L13.27 4.03L12.16 5.40L12.77 6.90L14.54 7.08L14.54 8.92L12.77 9.10L12.16 10.60L13.27 11.97L11.97 13.27L10.60 12.16L9.10 12.77L8.92 14.54L7.08 14.54L6.90 12.77L5.40 12.16L4.03 13.27L2.73 11.97L3.84 10.60L3.23 9.10L1.46 8.92L1.46 7.08L3.23 6.90L3.84 5.40L2.73 4.03L4.03 2.73L5.40 3.84zM8 5.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4z',
  x: 'M4 4l8 8M12 4l-8 8', search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.600 10.600L14 14', grid: 'M2.500 2.500h4v4h-4zM9.500 2.500h4v4h-4zM2.500 9.500h4v4h-4zM9.500 9.500h4v4h-4z',
  list: 'M2 4h12M2 8h12M2 12h12', plus: 'M8 3v10M3 8h10', heart: 'M8 13.500S2 10 2 6a3 3 0 0 1 6-1 3 3 0 0 1 6 1c0 4-6 7.500-6 7.500z', check: 'M3 8.500l3.500 3.500L13 4.500',
  filter: 'M2 4h12M4.500 8h7M6.500 12h3', out: 'M6 3H3v10h10v-3M9 3h4v4M13 3L7.500 8.500', minus: 'M3 8h10', dice: 'M3 3h10v10H3zM6 6h.01M10 10h.01M10 6h.01M6 10h.01', sync: 'M13 5a5.500 5.500 0 0 0-10 1M3 2.500V6h3.500M3 11a5.500 5.500 0 0 0 10-1M13 13.500V10H9.500',
};
export function Icon({ name, fill }: { name: keyof typeof PATHS; fill?: boolean }) {
  return <svg className="i" viewBox="0 0 16 16" width="16" height="16" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}

/** Text in `backticks` is shown as code. */
export const Rich = ({ text }: { text: string }) => <>{text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>;

export const errorText = (e: unknown) => (e instanceof Error ? e.message : null);
