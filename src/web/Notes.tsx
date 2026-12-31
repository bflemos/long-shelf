import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { t } from '../shared/i18n.ts';
import type { GameDto } from '../shared/types.ts';
import { call, type Library } from './api.ts';
import { notify } from './notices.ts';

/** Saves shortly after typing stops, on blur, when the panel closes and when the page closes. */
export function Notes({ game }: { game: GameDto }) {
  const qc = useQueryClient();
  const [text, setText] = useState(game.notes);
  const [state, setState] = useState<'saved' | 'dirty' | 'failed'>('saved');
  const server = useRef(game.notes); // last text the server confirmed
  const latest = useRef(text);

  // Another change, such as a merge, replaced the notes. Follow it unless the user is mid-edit.
  useEffect(() => {
    if (latest.current === server.current) { latest.current = game.notes; setText(game.notes); }
    server.current = game.notes;
  }, [game.notes]);

  const save = async (notes = latest.current) => {
    if (notes === server.current) return;
    try {
      await call('/games', 'PATCH', { ids: [game.id], patch: { notes } }, true);
      server.current = notes;
      qc.setQueryData<Library>(['library'], (l) => l && { ...l, games: l.games.map((g) => (g.id === game.id ? { ...g, notes } : g)) });
      setState(latest.current === notes ? 'saved' : 'dirty');
    } catch {
      setState('failed');
      notify(t('Your note for {title} was not saved.', { title: game.title }), () => void save(notes));
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (text === server.current) return;
    const timer = setTimeout(() => void saveRef.current(), 900);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    const flush = () => void saveRef.current();
    addEventListener('pagehide', flush);
    return () => { removeEventListener('pagehide', flush); flush(); };
  }, []);

  return (
    <>
      <h3><label htmlFor="notes">{t('Notes')}</label></h3>
      <textarea id="notes" rows={4} maxLength={20000} value={text} placeholder={t('Where you stopped, who recommended it…')} onBlur={() => void save()}
        onChange={(e) => { latest.current = e.target.value; setText(e.target.value); setState('dirty'); }} />
      {state === 'failed' && <p className="error">{t('Not saved.')}</p>}
    </>
  );
}
