import { useState } from 'react';
import { PLATFORM_LABEL, type ConnectionDto, type ConnectorDto, type Platform } from '../shared/types.ts';
import { call, useAction, useConnections, useConnectors } from './api.ts';
import { ago } from './filters.ts';
import { Dialog, Icon, Mark, errorText } from './ui.tsx';

function Connect({ connector, onDone, onBack }: { connector: ConnectorDto; onDone: () => void; onBack: () => void }) {
  const [input, setInput] = useState<Record<string, string>>({});
  const connect = useAction(() => call('/connections', 'POST', { platform: connector.platform, input }).then(onDone));
  const ready = connector.fields.every((f) => f.type === 'checkbox' || input[f.name]?.trim());
  return (
    <div className="connect">
      <p>{connector.accessNote}</p>
      <ol>{connector.steps.map((s) => <li key={s.text}>{s.text}{s.url && <> <a href={s.url} target="_blank" rel="noreferrer">Open {new URL(s.url).hostname.replace('www.', '')} <Icon name="out" /></a></>}</li>)}</ol>
      <form className="stack" autoComplete="off" onSubmit={(e) => { e.preventDefault(); if (ready) connect.mutate(); }}>
        {connector.fields.map((f) => f.type === 'checkbox' ? (
          <label key={f.name} className="check"><input type="checkbox" checked={input[f.name] === 'true'} onChange={(e) => setInput({ ...input, [f.name]: String(e.target.checked) })} /><span>{f.label}{f.hint && <small>{f.hint}</small>}</span></label>
        ) : (
          <label key={f.name}>{f.label}<input type={f.type === 'secret' ? 'password' : 'text'} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} placeholder={f.placeholder} value={input[f.name] ?? ''} onChange={(e) => setInput({ ...input, [f.name]: e.target.value })} />{f.hint && <small>{f.hint}</small>}</label>
        ))}
        {connect.error && <p className="error" role="alert">{errorText(connect.error)}</p>}
        <div className="row"><button className="primary" disabled={!ready || connect.isPending}>{connect.isPending ? 'Checking…' : `Connect ${PLATFORM_LABEL[connector.platform]}`}</button><button type="button" onClick={onBack}>Back</button></div>
      </form>
    </div>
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
    <Dialog title={connector ? `Connect ${PLATFORM_LABEL[connector.platform]}` : 'Connect a platform'} onClose={onClose} wide>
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
  <p className="hint">Amazon, Xbox, PlayStation, EA, Ubisoft and Battle.net cannot be connected yet. <button className="link" onClick={onAdd}>Add those games by hand or from a file</button></p>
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
        <span className="grow">{c.kind === 'import' ? 'Added by hand or from a file' : c.account}<small>
          {c.running ? `${c.running.phase}${c.running.total ? ` ${c.running.done} of ${c.running.total}` : '…'}` : `${c.gameCount.toLocaleString('en')} titles${c.lastSyncAt ? `, synced ${ago(c.lastSyncAt)}` : ''}${c.state === 'disconnected' ? ', login removed' : ''}`}
        </small></span>
        {c.kind === 'account' && c.state !== 'disconnected' && <button disabled={!!c.running || sync.isPending} onClick={() => sync.mutate()}>Sync</button>}
        {onReconnect && (c.state === 'needs_login' || c.state === 'disconnected') && <button className="primary" onClick={onReconnect}>Sign in again</button>}
        <button className="link" onClick={() => setRemoving(!removing)}>Remove</button>
      </div>
      {!c.running && run?.error && <p className="error">{run.error}</p>}
      {!c.running && run?.warnings.map((w) => <p className="warn" key={w}>{w}</p>)}
      {removing && (
        <div className="confirm">
          <p>{c.kind === 'account' ? 'Remove the login only, or its games too? Removing games also deletes your tags and notes on games you own nowhere else.' : `Remove these ${c.gameCount} titles? This also deletes your tags and notes on games you own nowhere else.`}</p>
          <div className="row">
            {c.kind === 'account' && c.state !== 'disconnected' && <button disabled={remove.isPending} onClick={() => remove.mutate(true, { onSuccess: () => setRemoving(false) })}>Remove login, keep games</button>}
            <button className="danger" disabled={remove.isPending} onClick={() => remove.mutate(false)}>Remove {c.gameCount} titles</button>
            <button onClick={() => setRemoving(false)}>Cancel</button>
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
    <Dialog title={adding ? `Connect ${PLATFORM_LABEL[adding.platform]}` : 'Sources'} onClose={onClose} wide>
      {adding ? <Connect connector={adding} onDone={() => setAdding(null)} onBack={() => setAdding(null)} /> : (
        <>
          {demo && <div className="notice"><p>You are looking at demo games. They go away when you connect a platform.</p><button disabled={removeDemo.isPending} onClick={() => removeDemo.mutate()}>Remove demo games</button></div>}
          <ul className="sources">{list.filter((c) => c.kind !== 'demo').map((c) => {
            const connector = connectors.data?.find((x) => x.platform === c.platform);
            return <Source key={c.id} c={c} onReconnect={c.kind === 'account' && connector ? () => setAdding(connector) : null} />;
          })}</ul>
          {data?.metadata.running && <p className="progress"><span className="spinner" />{data.metadata.running.phase} {data.metadata.running.total ? `${data.metadata.running.done} of ${data.metadata.running.total}` : ''}</p>}
          {!data?.metadata.running && data?.metadata.warnings.map((w) => <p className="warn" key={w}>{w}</p>)}
          {!!data?.metadata.warnings.length && !data.metadata.running && <button onClick={() => retag.mutate()}>Get missing tags now</button>}
          <h3>Connect a platform</h3>
          <PlatformButtons onPick={(p) => setAdding(connectors.data?.find((c) => c.platform === p) ?? null)} />
          <OtherPlatforms onAdd={onAdd} />
          <h3>Export</h3>
          <p>Your library with tags, notes and status. Import the CSV under Add games to bring it all back. Downloads: <a href="/api/export?format=csv" download>CSV</a> or <a href="/api/export?format=json" download>JSON</a>.</p>
        </>
      )}
    </Dialog>
  );
}
