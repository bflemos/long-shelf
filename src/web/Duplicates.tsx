import { t } from '../shared/i18n.ts';
import type { GameDto } from '../shared/types.ts';
import { call, useAction } from './api.ts';
import { possibleDuplicates } from './filters.ts';
import { MergeRows, useMerge } from './MergeChoice.tsx';
import { Dialog, errorText } from './ui.tsx';

export function Duplicates({ games, distinct, onClose }: { games: GameDto[]; distinct: string[]; onClose: () => void }) {
  const merge = useMerge();
  const dismiss = useAction((key: string) => call('/duplicates/dismiss', 'POST', { key }));
  const groups = possibleDuplicates(games, distinct);
  return (
    <Dialog title={t('Possible duplicates')} onClose={onClose} wide>
      <p>{t('These titles are the same or differ only by an edition name. You can split merged games again later.')}</p>
      {(merge.error || dismiss.error) && <p className="error" role="alert">{errorText(merge.error ?? dismiss.error)}</p>}
      {!groups.length && <p>{t('None left.')}</p>}
      <ul className="dupes">
        {groups.map(({ key, games: g }) => (
          <li key={key}>
            <MergeRows games={g} busy={merge.isPending} onKeep={(keep) => merge.mutate({ keep, all: g })} />
            <button className="link" disabled={dismiss.isPending} onClick={() => dismiss.mutate(key)}>{t('These are different games')}</button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
