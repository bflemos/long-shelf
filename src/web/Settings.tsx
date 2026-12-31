import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LANGUAGES, language, t, tr, type Language } from '../shared/i18n.ts';
import type { SettingsDto } from '../shared/types.ts';
import { call } from './api.ts';
import { UpdateSettings } from './Updates.tsx';
import { Dialog, errorText } from './ui.tsx';

const KEY = ['settings'];
const INTERVALS: Record<number, string> = { 6: tr('Every 6 hours'), 12: tr('Every 12 hours'), 24: tr('Once a day'), 168: tr('Once a week'), 0: tr('Only when I click Sync') };

function LanguageSettings() {
  // Every text on the page changes, including those from the server, so load it again.
  const save = useMutation({ mutationFn: (l: Language) => call('/settings', 'PUT', { language: l }), onSuccess: () => location.reload() });
  return (
    <section>
      <h3>{t('Language')}</h3>
      <select aria-label={t('Language')} value={language()} disabled={save.isPending} onChange={(e) => save.mutate(e.target.value as Language)}>{Object.entries(LANGUAGES).map(([k, name]) => <option key={k} value={k} lang={k}>{name}</option>)}</select>
      <p className="hint">{t('This is the language of Longshelf itself. Titles, descriptions and tags come in the language set in your account on each store.')}</p>
      {save.error && <p className="error" role="alert">{errorText(save.error)}</p>}
    </section>
  );
}

function SyncSettings() {
  const qc = useQueryClient();
  const { data, error } = useQuery({ queryKey: KEY, queryFn: () => call<SettingsDto>('/settings') });
  const save = useMutation({ mutationFn: (hours: number) => call<SettingsDto>('/settings', 'PUT', { autoSyncHours: hours }), onSuccess: (s) => qc.setQueryData(KEY, s) });
  const hours = save.isPending ? save.variables : data?.autoSyncHours;
  const problem = errorText(save.error ?? error);
  return (
    <section>
      <h3>{t('Automatic sync')}</h3>
      {hours !== undefined && (
        <select aria-label={t('Automatic sync')} value={hours} disabled={save.isPending} onChange={(e) => save.mutate(Number(e.target.value))}>
          {/* AUTO_SYNC_HOURS can hold any number. */}
          {!(hours in INTERVALS) && <option value={hours}>{t('Every {n} hours', { n: hours })}</option>}
          {[6, 12, 24, 168, 0].map((h) => <option key={h} value={h}>{t(INTERVALS[h]!)}</option>)}
        </select>
      )}
      <p className="hint">{t('Reads your connected platforms again while Longshelf is running. Epic asks you to sign in again after a few weeks without a sync.')}</p>
      {problem && <p className="error" role="alert">{problem}</p>}
    </section>
  );
}

/** Everything that changes how the app behaves. What belongs to one platform is in Sources. */
export const Settings = ({ onClose }: { onClose: () => void }) => (
  <Dialog title={t('Settings')} onClose={onClose} wide>
    <div className="settings">
      <LanguageSettings />
      <SyncSettings />
      <section>
        <h3>{t('Export')}</h3>
        <p>{t('Your library with tags, notes and status. Import the CSV under Add games to bring it all back. Downloads:')} <a href="/api/export?format=csv" download>CSV</a>, <a href="/api/export?format=json" download>JSON</a>.</p>
      </section>
      <section><UpdateSettings /></section>
    </div>
  </Dialog>
);
