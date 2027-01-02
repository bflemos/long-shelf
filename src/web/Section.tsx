import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../shared/i18n.ts';
import { Icon } from './ui.tsx';

/** Parts of the panel that fold. Each name has its own default, which holds for every game. */
export type SectionName = 'mine' | 'imported' | 'features';
const stored = (name: SectionName) => `section-${name}`;
const startsOpen = (name: SectionName) => localStorage.getItem(stored(name)) !== 'closed';

/** Folding one is for this game only, until the panel shows another. The menu sets how all of that name start. */
export function Section({ name, title, count, children }: { name: SectionName; title: string; count: number; children: ReactNode }) {
  const [byDefault, setByDefault] = useState(() => startsOpen(name));
  const [open, setOpen] = useState(byDefault);
  const choose = (v: boolean) => { localStorage.setItem(stored(name), v ? 'open' : 'closed'); setByDefault(v); setOpen(v); };
  return (
    <section className="fold">
      <div className="fold-head">
        <h3><button aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chevron" /><span>{title}</span>{!open && <span className="n">{count}</span>}</button></h3>
        <OptionsMenu label={t('Options for {section}', { section: title })} open={byDefault} onChoose={choose} />
      </div>
      {open && children}
    </section>
  );
}

function OptionsMenu({ label, open: byDefault, onChoose }: { label: string; open: boolean; onChoose: (open: boolean) => void }) {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = () => [...(box.current?.querySelectorAll<HTMLElement>('[role=menuitemradio]') ?? [])];
  const close = () => { setShown(false); button.current?.focus(); };

  useEffect(() => {
    if (!shown) return;
    items().find((x) => x.ariaChecked === 'true')?.focus();
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShown(false); };
    addEventListener('pointerdown', outside);
    return () => removeEventListener('pointerdown', outside);
  }, [shown]);

  const key = (e: KeyboardEvent) => {
    if (!shown) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab') setShown(false);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1);
      all.at(at % all.length)?.focus();
    }
  };
  return (
    <div className="menu-wrap" ref={box} onKeyDown={key}>
      <button ref={button} className="icon" aria-haspopup="menu" aria-expanded={shown} aria-label={label} title={label} onClick={() => setShown(!shown)}><Icon name="more" /></button>
      {shown && (
        <div className="menu" role="menu" aria-label={label}>
          <p>{t('In every game')}</p>
          {[true, false].map((v) => <button key={String(v)} role="menuitemradio" tabIndex={-1} aria-checked={byDefault === v} onClick={() => { onChoose(v); close(); }}><Icon name="check" />{v ? t('Always open') : t('Always closed')}</button>)}
        </div>
      )}
    </div>
  );
}
