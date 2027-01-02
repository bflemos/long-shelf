import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { t } from '../shared/i18n.ts';

const KEY = 'detail-width';
const NORMAL = 384, MIN = 320;
/** Leaves room for the filters and two covers. On narrow windows the panel lies over the list. Same limits as in styles.css. */
const limit = () => Math.max(MIN, innerWidth > 1180 ? innerWidth - 612 : innerWidth - 40);
const saved = () => Math.max(MIN, Number(localStorage.getItem(KEY)) || NORMAL);

/** The left edge of the detail panel. Drag it, use the arrow keys, or double-click for the normal width. */
export function Resizer() {
  const [width, setWidth] = useState(saved);
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  // Written to the page directly: drawing the whole app again for each pixel would be slow.
  const show = (w: number) => handle.current?.parentElement?.style.setProperty('--detail', `${w}px`);
  useLayoutEffect(() => show(width), [width]);

  const fit = (w: number) => Math.round(Math.min(limit(), Math.max(MIN, w)));
  const keep = (w: number) => { setWidth(w); show(w); localStorage.setItem(KEY, String(w)); };
  const end = () => { if (drag.current !== null) keep(drag.current); drag.current = null; };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
    if (!step) return;
    e.preventDefault();
    keep(fit(fit(width) + step));
  };
  return (
    <div ref={handle} className="resizer" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('Width of the details panel')} title={t('Drag to resize. Double-click to reset')}
      aria-valuenow={width} aria-valuemin={MIN} aria-valuemax={limit()} onKeyDown={key} onDoubleClick={() => keep(NORMAL)}
      onPointerDown={(e: PointerEvent) => { if (e.button === 0) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); } }}
      onPointerMove={(e: PointerEvent) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) show(drag.current = fit(innerWidth - e.clientX)); }}
      onLostPointerCapture={end} />
  );
}
