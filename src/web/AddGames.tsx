import { useState } from 'react';
import { count, t, tr } from '../shared/i18n.ts';
import { PLATFORMS, platformLabel, type Platform } from '../shared/types.ts';
import { call, useAction } from './api.ts';
import { PlatformButtons } from './Sources.tsx';
import { Dialog, Rich, errorText } from './ui.tsx';

export function AddGames({ onClose, onConnect }: { onClose: () => void; onConnect: (p: Platform) => void }) {
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<Platform>('amazon');
  const [message, setMessage] = useState('');
  const add = useAction(() => call<{ added: boolean }>('/games', 'POST', { title: title.trim(), platform }).then((r) => { setMessage(t(r.added ? tr('Added {title}.') : tr('{title} is already there.'), { title: title.trim() })); setTitle(''); }));
  const load = useAction(async (file: File) => {
    const r = await call<{ added: number; already: number; skipped: number }>('/import', 'POST', { text: await file.text() });
    setMessage([
      count(r.added, 'Added {n} game.', 'Added {n} games.'),
      r.already && count(r.already, '{n} was already there.', '{n} were already there.'),
      r.skipped && count(r.skipped, 'Skipped {n} row without a title.', 'Skipped {n} rows without a title.'),
    ].filter(Boolean).join(' '));
  });
  return (
    <Dialog title={t('Add games')} onClose={onClose}>
      <h3>{t('Connect a platform')}</h3>
      <p>{t('Lists every game on your account and keeps the list up to date.')}</p>
      <PlatformButtons onPick={onConnect} />
      <hr />
      <h3>{t('Add one game by hand')}</h3>
      <p>{t('For platforms Longshelf cannot connect to, and for discs and cartridges.')}</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (title.trim()) add.mutate(); }}>
        <label>{t('Title')}<input value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>{t('Platform')}<select value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>{PLATFORMS.map((p) => <option key={p} value={p}>{platformLabel(p)}</option>)}</select></label>
        <button className="primary" disabled={!title.trim() || add.isPending}>{t('Add game')}</button>
      </form>
      <hr />
      <h3>{t('Import a CSV file')}</h3>
      <p><Rich text={t('The first row names the columns: `title` or `name`, and optionally `platform`, `type`, `tags` and `playtime_min`. Separate several tags with a semicolon. A CSV exported from Longshelf also brings back status, favorites and notes.')} /></p>
      <label className="file"><input type="file" accept=".csv,text/csv" disabled={load.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) load.mutate(f); e.target.value = ''; }} /></label>
      <p role="status">{load.isPending ? t('Importing…') : message}</p>
      {(add.error || load.error) && <p className="error" role="alert">{errorText(add.error ?? load.error)}</p>}
    </Dialog>
  );
}
