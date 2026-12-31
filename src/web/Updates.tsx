import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../shared/i18n.ts';
import type { UpdateDto } from '../shared/types.ts';
import { call } from './api.ts';
import { ago } from './filters.ts';
import { Dialog, errorText } from './ui.tsx';

const KEY = ['update'];
const working = (u: UpdateDto | undefined) => u?.phase === 'downloading' || u?.phase === 'installing';

/** While an update runs the server goes away for a while. The last answer stays, and asking goes on. */
function useUpdate() {
  const query = useQuery({ queryKey: KEY, queryFn: () => call<UpdateDto>('/update'), refetchInterval: (q) => (working(q.state.data) ? 1500 : 15 * 60_000) });
  // This page belongs to the version that served it, so another version needs another page.
  const first = useRef<string>(undefined);
  const current = query.data?.current;
  useEffect(() => {
    if (!current) return;
    first.current ??= current;
    if (first.current !== current) location.reload();
  }, [current]);
  return query.data;
}

function useUpdateAction<V = void>(fn: (v: V) => Promise<UpdateDto>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: (u) => qc.setQueryData(KEY, u) });
}

const Working = ({ update }: { update: UpdateDto }) => (
  <p className="progress"><span className="spinner" />{update.phase === 'downloading' ? t('Downloading the update…') : t('Installing the update. This page reloads when it is done.')}</p>
);

function UpdateDialog({ update, onClose }: { update: UpdateDto; onClose: () => void }) {
  const install = useUpdateAction((version: string) => call('/update/install', 'POST', { version }));
  const next = update.available;
  if (!next) return null;
  return (
    <Dialog title={`Longshelf ${next.version}`} onClose={onClose}>
      <p className="hint">{t('You have version {version}. The download is {size} MB.', { version: update.current, size: Math.ceil(next.size / 1e6) })}</p>
      {next.notes && <div className="release-notes" tabIndex={0} role="region" aria-label={t('What is new')}>{next.notes}</div>}
      <p>{t('Your library is backed up first. Longshelf then restarts, and goes back to {version} if the new version does not start.', { version: update.current })}</p>
      {(install.error || update.error) && <p className="error" role="alert">{errorText(install.error) ?? update.error}</p>}
      {working(update) ? <Working update={update} /> : (
        <div className="row"><button className="primary" disabled={install.isPending} onClick={() => install.mutate(next.version)}>{t('Update now')}</button><button onClick={onClose}>{t('Not now')}</button></div>
      )}
    </Dialog>
  );
}

/** One line above the shelf, shown only when there is something to say. */
export function UpdateBar() {
  const update = useUpdate();
  const [open, setOpen] = useState(false);
  const [later, setLater] = useState(() => localStorage.getItem('update-later'));
  const dismiss = useUpdateAction(() => call('/update/result', 'DELETE'));
  if (!update) return null;
  const { result, available } = update;
  const line = working(update) ? <Working update={update} />
    : result ? (
      <>{result.ok ? t('Longshelf was updated to {version}.', { version: result.to }) : t('The update to {version} did not work, so Longshelf went back to {current}. Your library is as it was before.', { version: result.to, current: update.current })} <button className="link" onClick={() => dismiss.mutate()}>{t('Dismiss')}</button></>
    ) : available && (update.error || later !== available.version) ? (
      <>{update.error ?? t('Longshelf {version} is available.', { version: available.version })} <button className="link" onClick={() => setOpen(true)}>{update.error ? t('Try again') : t('See what is new')}</button> {!update.error && <button className="link" onClick={() => { localStorage.setItem('update-later', available.version); setLater(available.version); }}>{t('Later')}</button>}</>
    ) : null;
  return (
    <>
      {line && <div className="demo-bar" role="status">{line}</div>}
      {open && <UpdateDialog update={update} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The part shown in Settings. */
export function UpdateSettings() {
  const update = useUpdate();
  const [open, setOpen] = useState(false);
  const check = useUpdateAction(() => call('/update/check', 'POST'));
  const auto = useUpdateAction((on: boolean) => call('/update/settings', 'PUT', { auto: on }));
  if (!update) return null;
  const error = errorText(check.error ?? auto.error) ?? update.error;
  return (
    <>
      <h3>{t('Updates')}</h3>
      {!update.supported ? <p>{t('You have version {version}.', { version: update.current })} {t('This copy does not update itself. See the README.')}</p> : (
        <div className="stack updates">
          <p>{t('You have version {version}.', { version: update.current })} {update.available ? t('Version {version} is available.', { version: update.available.version }) : update.checkedAt ? t('No newer version, checked {when}.', { when: ago(update.checkedAt) }) : ''}</p>
          <label className="check"><input type="checkbox" checked={update.auto} disabled={auto.isPending} onChange={(e) => auto.mutate(e.target.checked)} /><span>{t('Check for updates once a day')}<small>{t('Asks GitHub for the latest version. Nothing about you or your library is sent. Updates install only when you say so.')}</small></span></label>
          {error && <p className="error" role="alert">{error}</p>}
          {working(update) ? <Working update={update} /> : (
            <div className="row">
              {update.available && <button className="primary" onClick={() => setOpen(true)}>{t('See what is new')}</button>}
              <button disabled={check.isPending} onClick={() => check.mutate()}>{check.isPending ? t('Checking…') : t('Check now')}</button>
            </div>
          )}
        </div>
      )}
      {open && <UpdateDialog update={update} onClose={() => setOpen(false)} />}
    </>
  );
}
