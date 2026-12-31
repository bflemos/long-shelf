import { t } from '../shared/i18n.ts';
import type { GameDto } from '../shared/types.ts';
import { call, useAction } from './api.ts';
import { Cover, Dialog, Marks, errorText } from './ui.tsx';

export const useMerge = () => useAction(({ keep, all }: { keep: string; all: GameDto[] }) => call('/games/merge', 'POST', { targetId: keep, ids: all.filter((g) => g.id !== keep).map((g) => g.id) }));

/** The games of one group, each with a button that keeps its title. */
export function MergeRows({ games, busy, onKeep }: { games: GameDto[]; busy: boolean; onKeep: (id: string) => void }) {
  return <>{games.map((g) => (
    <div key={g.id} className="dupe"><Cover game={g} /><span className="grow">{g.title}{g.year && <small>{g.year}</small>}<Marks game={g} /></span><button disabled={busy} onClick={() => onKeep(g.id)}>{t('Merge, keep this title')}</button></div>
  ))}</>;
}

export function MergeDialog({ games, onClose, onDone }: { games: GameDto[]; onClose: () => void; onDone: () => void }) {
  const merge = useMerge();
  return (
    <Dialog title={t('Merge {n} games', { n: games.length })} onClose={onClose} wide>
      <p>{t('They become one game with all their copies, tags and notes. Which title do you want to keep?')}</p>
      <div className="dupes"><MergeRows games={games} busy={merge.isPending} onKeep={(keep) => merge.mutate({ keep, all: games }, { onSuccess: onDone })} /></div>
      {merge.error && <p className="error" role="alert">{errorText(merge.error)}</p>}
    </Dialog>
  );
}
