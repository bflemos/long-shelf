import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, CATEGORY_LABEL, PLATFORM_LABEL, STATUSES, statusLabel, type Category, type GameDto } from '../shared/types.ts';
import { call, useAction, usePatchGames } from './api.ts';
import { ago, playtime } from './filters.ts';
import { CoverEditor } from './CoverEditor.tsx';
import { Notes } from './Notes.tsx';
import { Cover, Icon, Mark, errorText } from './ui.tsx';

export function Detail({ game, onClose, onOpen, onTag }: { game: GameDto; onClose: () => void; onOpen: (id: string) => void; onTag: (t: string) => void }) {
  const patch = usePatchGames();
  const split = useAction((id: string) => call<{ gameId: string }>(`/copies/${id}/split`, 'POST').then((r) => onOpen(r.gameId)));
  const remove = useAction((id: string) => call(`/copies/${id}`, 'DELETE'));
  const [tag, setTag] = useState('');
  const [title, setTitle] = useState<string | null>(null);
  const [cover, setCover] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const set = (p: Parameters<typeof patch.mutate>[0]['patch']) => patch.mutate({ ids: [game.id], patch: p });

  useEffect(() => { panel.current?.focus(); }, []);

  const mine = game.tags.filter((t) => t.kind === 'mine');
  const imported = game.tags.filter((t) => t.kind === 'tag');
  const features = game.tags.filter((t) => t.kind === 'feature');
  const chip = (t: GameDto['tags'][number]) => (
    <li key={t.name} className={`chip ${t.kind}`}>
      <button title={t.kind === 'mine' ? 'Your tag. Show games with it' : `From ${t.from}. Show games with it`} onClick={() => onTag(t.name)}>{t.name}</button>
      <button className="chip-x" aria-label={`Remove tag ${t.name}`} onClick={() => set({ removeTags: [t.name] })}><Icon name="x" /></button>
    </li>
  );
  const error = errorText(patch.error) ?? errorText(split.error) ?? errorText(remove.error);

  return (
    <aside className="detail" aria-label={game.title} tabIndex={-1} ref={panel}>
      <button className="icon close" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      <div className="detail-head">
        <Cover game={game} />
        <div>
          {title === null ? <h2>{game.title}</h2> : (
            <form className="stack rename" onSubmit={(e) => { e.preventDefault(); if (title.trim()) set({ title: title.trim() }); setTitle(null); }}>
              <input autoFocus aria-label="Title" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setTitle(null); } }} />
              <button disabled={!title.trim()}>Save title</button>
            </form>
          )}
          <p className="sub">{[game.developer, game.year].filter(Boolean).join(', ')}</p>
          <div className="row">
            <button aria-pressed={game.favorite} className="toggle" onClick={() => set({ favorite: !game.favorite })}><Icon name="heart" fill={game.favorite} />Favorite</button>
            <button aria-pressed={game.hidden} className="toggle" onClick={() => set({ hidden: !game.hidden })}>{game.hidden ? 'Unhide' : 'Hide'}</button>
            {title === null && <button className="link" onClick={() => setTitle(game.title)}>Rename</button>}
            {!cover && <button className="link" onClick={() => setCover(true)}>Change cover</button>}
          </div>
        </div>
      </div>
      {cover && <CoverEditor game={game} onDone={() => setCover(false)} />}
      {error && <p className="error" role="alert">{error}</p>}
      {game.summary && <p className="summary">{game.summary}</p>}

      <h3 id="status-h">Status</h3>
      <div className="seg text" role="group" aria-labelledby="status-h">{STATUSES.map((s) => <button key={s} aria-pressed={game.status === s} onClick={() => set({ status: s })}>{statusLabel(s, game.category)}</button>)}</div>

      <h3>Your tags</h3>
      <ul className="chips">
        {mine.map(chip)}
        <li><form className="inline" onSubmit={(e) => { e.preventDefault(); if (tag.trim()) { set({ addTags: tag.split(',').map((t) => t.trim()).filter(Boolean) }); setTag(''); } }}><input aria-label="Add a tag" placeholder="Add a tag" maxLength={60} value={tag} onChange={(e) => setTag(e.target.value)} /></form></li>
      </ul>
      {imported.length > 0 && <><h3>Tags from {[...new Set(imported.map((t) => t.from))].join(' and ')}</h3><ul className="chips">{imported.map(chip)}</ul></>}
      {features.length > 0 && <><h3>Features</h3><ul className="chips">{features.map(chip)}</ul></>}
      {game.removedTags.length > 0 && <p className="hint">You removed {game.removedTags.join(', ')}. <button className="link" onClick={() => set({ restoreTags: game.removedTags })}>Put back</button></p>}

      <h3>In your library</h3>
      <ul className="copies">
        {game.copies.map((c) => (
          <li key={c.id}>
            <Mark platform={c.platform} label />
            <span className="copy-info">
              {c.missingSince ? `Gone from ${PLATFORM_LABEL[c.platform]} since ${new Date(c.missingSince).toLocaleDateString()}` : c.kind === 'key' ? 'Unused key' : c.kind === 'revealed' ? 'Revealed key' : c.playtimeMin !== null ? playtime(c.playtimeMin) : 'Owned'}
              {c.lastPlayedAt && `, last played ${ago(c.lastPlayedAt)}`}
              {c.account && <small>{c.account}{c.title !== game.title && ` · listed as “${c.title}”`}</small>}
            </span>
            <span className="copy-actions">
              {c.storeUrl && <a href={c.storeUrl} target="_blank" rel="noreferrer" aria-label={`Open on ${PLATFORM_LABEL[c.platform]}`} title={`Open on ${PLATFORM_LABEL[c.platform]}`}><Icon name="out" /></a>}
              {game.copies.length > 1 && <button className="link" title="Not the same game? Make this copy its own entry" onClick={() => split.mutate(c.id)}>Split off</button>}
              {(c.manual || c.missingSince) && <button className="link" onClick={() => remove.mutate(c.id)}>Remove</button>}
            </span>
          </li>
        ))}
      </ul>

      <label className="move">Listed under<select value={game.category} onChange={(e) => set({ category: e.target.value as Category })}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></label>

      <Notes game={game} />
    </aside>
  );
}
