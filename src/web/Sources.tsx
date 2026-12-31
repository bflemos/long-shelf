import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { count, t } from '../shared/i18n.ts';
import { platformLabel, type ConnectionDto, type ConnectorDto, type Platform, type SignInDto } from '../shared/types.ts';
import { call, useAction, useConnections, useConnectors, useSignIn } from './api.ts';
import { ago } from './filters.ts';
import { Dialog, Icon, Mark, errorText } from './ui.tsx';

function Connect({ connector, onDone, onBack }: { connector: ConnectorDto; onDone: () => void; onBack: () => void }) {
  const [input, setInput] = useState<Record<string, string>>({});
  const checkboxes = connector.fields.filter((f) => f.type === 'checkbox').map((f) => (
    <label key={f.name} className="check"><input type="checkbox" checked={input[f.name] === 'true'} onChange={(e) => setInput({ ...input, [f.name]: String(e.target.checked) })} /><span>{f.label}{f.hint && <small>{f.hint}</small>}</span></label>
  ));
  const connect = useAction((pasted?: Record<string, string>) => call('/connections', 'POST', { platform: connector.platform, input: { ...input, ...pasted } }).then(onDone));
  const ready = connector.fields.every((f) => f.type === 'checkbox' || input[f.name]?.trim());
  // With one thing to copy, a button can take it from the clipboard. Browsers ask the user first, or offer their own Paste button.
  const typed = connector.fields.filter((f) => f.type !== 'checkbox');
  const single = typed.length === 1 && 'clipboard' in navigator && 'readText' in navigator.clipboard ? typed[0]!.name : null;
  const canPaste = single && !input[single]?.trim() ? single : null;
  const [pasteError, setPasteError] = useState<string | null>(null);
  const paste = async (name: string) => {
    setPasteError(null);
    connect.reset();
    const text = await navigator.clipboard.readText().catch(() => null);
    if (text === null) setPasteError(t('The browser did not let Longshelf read what you copied. Paste it into the box instead.'));
    else if (!text.trim()) setPasteError(t('Nothing is copied yet. Follow the steps above, then try again.'));
    else connect.mutate({ [name]: text });
  };
  const signIn = connector.signIn?.available ? connector.signIn : null;
  const byHand = (
    <>
      <ol>{connector.steps.map((s) => <li key={s.text}>{s.text}{s.url && <> <a href={s.url} target="_blank" rel="noreferrer">{t('Open {site}', { site: new URL(s.url).hostname.replace('www.', '') })} <Icon name="out" /></a></>}</li>)}</ol>
      <form className="stack" autoComplete="off" onSubmit={(e) => { e.preventDefault(); if (ready) { setPasteError(null); connect.mutate(undefined); } }}>
        {typed.map((f) => (
          <label key={f.name}>{f.label}<input type={f.type === 'secret' ? 'password' : 'text'} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} placeholder={f.placeholder} value={input[f.name] ?? ''} onChange={(e) => setInput({ ...input, [f.name]: e.target.value })} />{f.hint && <small>{f.hint}</small>}</label>
        ))}
        {!signIn && checkboxes}
        {(pasteError || connect.error) && <p className="error" role="alert">{pasteError ?? errorText(connect.error)}</p>}
        <div className="row">{canPaste ? <button type="button" className={signIn ? '' : 'primary'} disabled={connect.isPending} onClick={() => void paste(canPaste)}>{connect.isPending ? t('Checking…') : t('Paste and connect')}</button> : <button className={signIn ? '' : 'primary'} disabled={!ready || connect.isPending}>{connect.isPending ? t('Checking…') : t('Connect {store}', { store: platformLabel(connector.platform) })}</button>}{!signIn && <button type="button" onClick={onBack}>{t('Back')}</button>}</div>
      </form>
    </>
  );
  return (
    <div className="connect">
      <p>{connector.accessNote}</p>
      {connector.signIn && !signIn && <p className="warn">{t('Signing in through a window needs Chrome or Edge, and neither was found. Install one and open this again, or follow the steps below.')}</p>}
      {signIn ? (
        <>
          <WindowSignIn connector={connector} note={signIn.note} closeWhenDone={signIn.closeWhenDone} input={input} onDone={onDone} onBack={onBack}>{checkboxes}</WindowSignIn>
          <details><summary>{t('Connect by hand instead')}</summary>{byHand}</details>
        </>
      ) : byHand}
    </div>
  );
}

/** Opens the store's own sign-in page in a separate window, then waits until the server has the login. */
function WindowSignIn({ connector, note, closeWhenDone, input, onDone, onBack, children }: { connector: ConnectorDto; note: string | null; closeWhenDone: boolean; input: Record<string, string>; onDone: () => void; onBack: () => void; children: ReactNode }) {
  const qc = useQueryClient();
  const { data } = useSignIn(true);
  const [mine, setMine] = useState<string | null>(null);
  const name = platformLabel(connector.platform);
  const start = useMutation({
    mutationFn: () => call<{ signIn: SignInDto }>('/sign-in', 'POST', { platform: connector.platform, options: Object.fromEntries(connector.fields.filter((f) => f.type === 'checkbox').map((f) => [f.name, input[f.name] ?? 'false'])) }),
    onSuccess: ({ signIn }) => { setMine(signIn.id); qc.setQueryData(['sign-in'], signIn); },
  });
  const cancel = useMutation({ mutationFn: () => call('/sign-in', 'DELETE'), onSuccess: () => { setMine(null); qc.setQueryData(['sign-in'], null); } });
  const current = data?.platform === connector.platform ? data : null;
  const open = current?.phase === 'waiting' || current?.phase === 'connecting';
  // Also follow a window that was opened before this dialog was closed or the page reloaded.
  useEffect(() => { if (open) setMine(current!.id); }, [open, current?.id]);
  const done = current?.phase === 'done' && current.id === mine;
  useEffect(() => {
    if (!done) return;
    void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'connectors' });
    onDone();
  }, [done]);
  const error = errorText(start.error ?? cancel.error) ?? (current?.phase === 'failed' && current.id === mine ? current.error : null);
  return (
    <div className="stack">
      {open || done ? (
        <>
          <p className="progress" role="status"><span className="spinner" />{current!.phase === 'waiting' ? (closeWhenDone ? t('Sign in to {store} in the window that opened. When you see your library, close that window.', { store: name }) : t('Sign in to {store} in the window that opened. It closes by itself.', { store: name })) : t('Connecting {store}…', { store: name })}</p>
          {current!.phase === 'waiting' && <p className="hint">{note && <>{note} </>}{t('No window in sight? Look for it in the taskbar.')}</p>}
          <button disabled={cancel.isPending || current!.phase !== 'waiting'} onClick={() => cancel.mutate()}>{t('Cancel')}</button>
        </>
      ) : (
        <>
          <p>{closeWhenDone ? t("A separate browser window opens on {store}'s own sign-in page. Close it once you are signed in. Longshelf then reads only the login cookie, never your password, and deletes that window's data.", { store: name }) : t("A private browser window opens on {store}'s own sign-in page. Longshelf does not see your password.", { store: name })}</p>
          {children}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row"><button className="primary" disabled={start.isPending} onClick={() => start.mutate()}>{t('Sign in to {store}', { store: name })}</button><button onClick={onBack}>{t('Back')}</button></div>
        </>
      )}
    </div>
  );
}

/** One line above the shelf for each store that no longer accepts its login. */
export function LoginBar({ onSignIn }: { onSignIn: (p: Platform) => void }) {
  const { data } = useConnections();
  const [later, setLater] = useState(() => localStorage.getItem('login-later')?.split(' ') ?? []);
  // Tied to the failed sync, so the line comes back if a new login expires too.
  const key = (c: ConnectionDto) => `${c.id}@${c.lastRun?.finishedAt}`;
  const expired = data?.connections.filter((c) => c.state === 'needs_login' && !c.running) ?? [];
  const hide = (c: ConnectionDto) => {
    const next = [...expired.map(key).filter((k) => later.includes(k)), key(c)];
    localStorage.setItem('login-later', next.join(' '));
    setLater(next);
  };
  return (
    <div role="status">{expired.filter((c) => !later.includes(key(c))).map((c) => (
      <div className="demo-bar" key={c.id}>
        {t('{store} needs you to sign in again ({account}). Your games stay, but new ones do not appear until then.', { store: platformLabel(c.platform), account: t(c.account) })} <button className="link" onClick={() => onSignIn(c.platform)}>{t('Sign in again')}</button> <button className="link" onClick={() => hide(c)}>{t('Later')}</button>
      </div>
    ))}</div>
  );
}

/** One button for each platform that can be connected. */
export function PlatformButtons({ onPick }: { onPick: (p: Platform) => void }) {
  const connectors = useConnectors();
  return (
    <>
      <div className="platforms">{connectors.data?.map((c) => <button key={c.platform} onClick={() => onPick(c.platform)}><Mark platform={c.platform} label /></button>)}</div>
      {connectors.error && <p className="error" role="alert">{errorText(connectors.error)}</p>}
    </>
  );
}

/** Connects one platform. Opens on the platform list, or on one platform's form. */
export function ConnectPlatform({ initial, onClose, onDone, onAdd }: { initial: Platform | null; onClose: () => void; onDone: () => void; onAdd: () => void }) {
  const connectors = useConnectors();
  const [platform, setPlatform] = useState(initial);
  const connector = connectors.data?.find((c) => c.platform === platform);
  return (
    <Dialog title={connector ? t('Connect {store}', { store: platformLabel(connector.platform) }) : t('Connect a platform')} onClose={onClose} wide>
      {connector ? <Connect connector={connector} onDone={onDone} onBack={() => setPlatform(null)} /> : (
        <>
          <PlatformButtons onPick={setPlatform} />
          <OtherPlatforms onAdd={onAdd} />
        </>
      )}
    </Dialog>
  );
}

const OtherPlatforms = ({ onAdd }: { onAdd: () => void }) => (
  <p className="hint">{t('Amazon, Xbox, PlayStation, EA, Ubisoft and Battle.net cannot be connected yet.')} <button className="link" onClick={onAdd}>{t('Add those games by hand or from a file')}</button></p>
);

function Source({ c, onReconnect }: { c: ConnectionDto; onReconnect: (() => void) | null }) {
  const [removing, setRemoving] = useState(false);
  const sync = useAction(() => call(`/connections/${c.id}/sync`, 'POST'));
  const remove = useAction((keep: boolean) => call(`/connections/${c.id}?games=${keep ? 'keep' : 'remove'}`, 'DELETE'));
  const run = c.lastRun;
  return (
    <li className="source">
      <div className="source-main">
        <Mark platform={c.platform} label />
        <span className="grow">{c.kind === 'import' ? t('Added by hand or from a file') : t(c.account)}<small>
          {c.running ? `${c.running.phase}${c.running.total ? ` ${t('{done} of {total}', { done: c.running.done, total: c.running.total })}` : '…'}` : `${count(c.gameCount, '{n} title', '{n} titles')}${c.lastSyncAt ? t(', synced {when}', { when: ago(c.lastSyncAt) }) : ''}${c.state === 'disconnected' ? t(', login removed') : ''}`}
        </small></span>
        {c.kind === 'account' && c.state !== 'disconnected' && <button disabled={!!c.running || sync.isPending} onClick={() => sync.mutate()}>{t('Sync')}</button>}
        {onReconnect && (c.state === 'needs_login' || c.state === 'disconnected') && <button className="primary" onClick={onReconnect}>{t('Sign in again')}</button>}
        <button className="link" onClick={() => setRemoving(!removing)}>{t('Remove')}</button>
      </div>
      {!c.running && run?.error && <p className="error">{run.error}</p>}
      {!c.running && run?.warnings.map((w) => <p className="warn" key={w}>{w}</p>)}
      {removing && (
        <div className="confirm">
          <p>{c.kind === 'account' ? t('Remove the login only, or its games too? Removing games also deletes your tags and notes on games you own nowhere else.') : count(c.gameCount, 'Remove this title? This also deletes your tags and notes on games you own nowhere else.', 'Remove these {n} titles? This also deletes your tags and notes on games you own nowhere else.')}</p>
          <div className="row">
            {c.kind === 'account' && c.state !== 'disconnected' && <button disabled={remove.isPending} onClick={() => remove.mutate(true, { onSuccess: () => setRemoving(false) })}>{t('Remove login, keep games')}</button>}
            <button className="danger" disabled={remove.isPending} onClick={() => remove.mutate(false)}>{count(c.gameCount, 'Remove {n} title', 'Remove {n} titles')}</button>
            <button onClick={() => setRemoving(false)}>{t('Cancel')}</button>
          </div>
        </div>
      )}
      {(sync.error || remove.error) && <p className="error" role="alert">{errorText(sync.error ?? remove.error)}</p>}
    </li>
  );
}

export function Sources({ onClose, onAdd }: { onClose: () => void; onAdd: () => void }) {
  const connectors = useConnectors();
  const { data } = useConnections();
  const [adding, setAdding] = useState<ConnectorDto | null>(null);
  const retag = useAction(() => call('/metadata/refresh', 'POST'));
  const removeDemo = useAction(() => call('/demo', 'DELETE'));
  const list = data?.connections ?? [];
  const demo = list.some((c) => c.kind === 'demo');
  return (
    <Dialog title={adding ? t('Connect {store}', { store: platformLabel(adding.platform) }) : t('Sources')} onClose={onClose} wide>
      {adding ? <Connect connector={adding} onDone={() => setAdding(null)} onBack={() => setAdding(null)} /> : (
        <>
          {demo && <div className="notice"><p>{t('These are demo games. They go away when you connect a platform.')}</p><button disabled={removeDemo.isPending} onClick={() => removeDemo.mutate()}>{t('Remove demo games')}</button></div>}
          <ul className="sources">{list.filter((c) => c.kind !== 'demo').map((c) => {
            const connector = connectors.data?.find((x) => x.platform === c.platform);
            return <Source key={c.id} c={c} onReconnect={c.kind === 'account' && connector ? () => setAdding(connector) : null} />;
          })}</ul>
          {data?.metadata.running && <p className="progress"><span className="spinner" />{data.metadata.running.phase} {data.metadata.running.total ? t('{done} of {total}', { done: data.metadata.running.done, total: data.metadata.running.total }) : ''}</p>}
          {!data?.metadata.running && data?.metadata.warnings.map((w) => <p className="warn" key={w}>{w}</p>)}
          {!!data?.metadata.warnings.length && !data.metadata.running && <button onClick={() => retag.mutate()}>{t('Get missing tags now')}</button>}
          <h3>{t('Connect a platform')}</h3>
          <PlatformButtons onPick={(p) => setAdding(connectors.data?.find((c) => c.platform === p) ?? null)} />
          <OtherPlatforms onAdd={onAdd} />
        </>
      )}
    </Dialog>
  );
}
