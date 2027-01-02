import { useEffect, useRef, useState } from 'react';
import { language, t } from '../shared/i18n.ts';
import { CATEGORIES, categoryLabel, platformLabel, STATUSES, statusLabel, type Category, type CopyLink, type GameDto, type Platform } from '../shared/types.ts';
import { call, useAction, usePatchGames, useTagNames } from './api.ts';
import { ago, playtime } from './filters.ts';
import { CoverEditor } from './CoverEditor.tsx';
import { Notes } from './Notes.tsx';
import { Section } from './Section.tsx';
import { Cover, Icon, Mark, errorText } from './ui.tsx';

function CopyLinkButton({ link, platform }: { link: CopyLink; platform: Platform }) {
  const store = platformLabel(platform);
  const { label, hint } = {
    store: () => ({ label: t('Open in store'), hint: t('Opens its page on the {store} site', { store }) }),
    search: () => ({ label: t('Find in store'), hint: t('Searches for this title on the {store} site', { store }) }),
    library: () => ({ label: t('Open in library'), hint: t('Opens its page in the {store} app, which must be installed', { store }) }),
    bundle: () => ({ label: t('Open bundle'), hint: t('Opens this purchase in your library on the {store} site', { store }) }),
  }[link.to]();
  // An app address must not open a tab: it would stay behind, empty.
  const tab = link.to === 'library' ? {} : { target: '_blank', rel: 'noreferrer' };
  return <a className="button" href={link.url} {...tab} title={hint} aria-label={`${label}: ${store}`}>{label}{link.to !== 'library' && <Icon name="out" />}</a>;
}

export function Detail({ game, onClose, onOpen, onTag }: { game: GameDto; onClose: () => void; onOpen: (id: string) => void; onTag: (t: string) => void }) {
  const patch = usePatchGames();
  const { shown, stored } = useTagNames();
  const split = useAction((id: string) => call<{ gameId: string }>(`/copies/${id}/split`, 'POST').then((r) => onOpen(r.gameId)));
  const remove = useAction((id: string) => call(`/copies/${id}`, 'DELETE'));
  const [tag, setTag] = useState('');
  const [title, setTitle] = useState<string | null>(null);
  const [cover, setCover] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const set = (p: Parameters<typeof patch.mutate>[0]['patch']) => patch.mutate({ ids: [game.id], patch: p });

  useEffect(() => { panel.current?.focus(); }, []);

  const mine = game.tags.filter((x) => x.kind === 'mine');
  const imported = game.tags.filter((x) => x.kind === 'tag');
  const features = game.tags.filter((x) => x.kind === 'feature');
  const chip = (x: GameDto['tags'][number]) => (
    <li key={x.name} className={`chip ${x.kind}`}>
      <button title={x.kind === 'mine' ? t('Your tag. Show games with it') : t('From {source}. Show games with it', { source: t(x.from) })} onClick={() => onTag(x.name)}>{shown(x.name)}</button>
      <button className="chip-x" aria-label={t('Remove tag {tag}', { tag: shown(x.name) })} onClick={() => set({ removeTags: [x.name] })}><Icon name="x" /></button>
    </li>
  );
  const error = errorText(patch.error) ?? errorText(split.error) ?? errorText(remove.error);

  return (
    <aside className="detail" aria-label={game.title} tabIndex={-1} ref={panel}>
      <button className="icon close" aria-label={t('Close')} onClick={onClose}><Icon name="x" /></button>
      <div className="detail-head">
        <div className="cover-box">
          <Cover game={game} />
          <button className="icon" aria-label={t('Change cover')} title={t('Change cover')} aria-expanded={cover} onClick={() => setCover(!cover)}><Icon name="image" /></button>
        </div>
        <div>
          {title === null ? <div className="title-row"><h2>{game.title}</h2><button className="icon" aria-label={t('Rename')} title={t('Rename')} onClick={() => setTitle(game.title)}><Icon name="pencil" /></button></div> : (
            <form className="stack rename" onSubmit={(e) => { e.preventDefault(); if (title.trim()) set({ title: title.trim() }); setTitle(null); }}>
              <input autoFocus aria-label={t('Title')} maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setTitle(null); } }} />
              <button disabled={!title.trim()}>{t('Save title')}</button>
            </form>
          )}
          <p className="sub">{[game.developer, game.year].filter(Boolean).join(', ')}</p>
          <div className="row">
            <button aria-pressed={game.favorite} className="toggle square" aria-label={t('Favorite')} title={t('Favorite')} onClick={() => set({ favorite: !game.favorite })}><Icon name="heart" fill={game.favorite} /></button>
            <button aria-pressed={game.hidden} className="toggle square" aria-label={t('Hide')} title={game.hidden ? t('Unhide') : t('Hide')} onClick={() => set({ hidden: !game.hidden })}><Icon name={game.hidden ? 'eyeOff' : 'eye'} /></button>
          </div>
        </div>
      </div>
      {cover && <CoverEditor game={game} onDone={() => setCover(false)} />}
      {error && <p className="error" role="alert">{error}</p>}
      {game.summary && <p className="summary">{game.summary}</p>}

      <h3 id="status-h">{t('Status')}</h3>
      <div className="seg text" role="group" aria-labelledby="status-h">{STATUSES.map((s) => <button key={s} aria-pressed={game.status === s} title={statusLabel(s, game.category)} onClick={() => set({ status: s })}><span>{statusLabel(s, game.category)}</span></button>)}</div>

      <Section name="mine" title={t('Your tags')} count={mine.length}><ul className="chips">
        {mine.map(chip)}
        <li><form className="inline" onSubmit={(e) => { e.preventDefault(); if (tag.trim()) { set({ addTags: tag.split(',').map((x) => stored(x.trim())).filter(Boolean) }); setTag(''); } }}><input aria-label={t('Add a tag')} placeholder={t('Add a tag')} maxLength={60} value={tag} onChange={(e) => setTag(e.target.value)} /></form></li>
      </ul></Section>
      {imported.length > 0 && <Section name="imported" title={t('Tags from {sources}', { sources: new Intl.ListFormat(language()).format(new Set(imported.map((x) => t(x.from)))) })} count={imported.length}><ul className="chips">{imported.map(chip)}</ul></Section>}
      {features.length > 0 && <Section name="features" title={t('Features')} count={features.length}><ul className="chips">{features.map(chip)}</ul></Section>}
      {game.removedTags.length > 0 && <p className="hint">{t('You removed {tags}.', { tags: game.removedTags.map(shown).join(', ') })} <button className="link" onClick={() => set({ restoreTags: game.removedTags })}>{t('Put back')}</button></p>}

      <h3>{t('In your library')}</h3>
      <ul className="copies">
        {game.copies.map((c) => (
          <li key={c.id}>
            <Mark platform={c.platform} label />
            <span className="copy-info">
              {c.missingSince ? t('Gone from {store} since {date}', { store: platformLabel(c.platform), date: new Date(c.missingSince).toLocaleDateString(language()) }) : c.kind === 'key' ? t('Unused key') : c.kind === 'revealed' ? t('Revealed key') : c.playtimeMin !== null ? playtime(c.playtimeMin) : t('Owned')}
              {c.lastPlayedAt && t(', last played {when}', { when: ago(c.lastPlayedAt) })}
              {c.bundle && <small>{c.bundle}</small>}
              {c.account && <small>{t(c.account)}{c.title !== game.title && t(' · listed as “{title}”', { title: c.title })}</small>}
              {c.links.length > 0 && <span className="copy-links">{c.links.map((l) => <CopyLinkButton key={l.to} link={l} platform={c.platform} />)}</span>}
            </span>
            <span className="copy-actions">
              {game.copies.length > 1 && <button className="link" title={t('Not the same game? Make this copy its own entry')} onClick={() => split.mutate(c.id)}>{t('Split off')}</button>}
              {(c.manual || c.missingSince) && <button className="link" onClick={() => remove.mutate(c.id)}>{t('Remove')}</button>}
            </span>
          </li>
        ))}
      </ul>

      <label className="move">{t('Listed under')}<select value={game.category} onChange={(e) => set({ category: e.target.value as Category })}>{CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}</select></label>

      <Notes game={game} />
    </aside>
  );
}
