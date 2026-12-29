import { useState } from 'react';
import { CATEGORIES, CATEGORY_LABEL, STATUSES, statusLabel, type Category, type GameDto, type Status } from '../shared/types.ts';
import { usePatchGames } from './api.ts';
import { MergeDialog } from './MergeChoice.tsx';
import { errorText } from './ui.tsx';

export function BulkBar({ games, selected, shown, setSelected }: { games: GameDto[]; selected: ReadonlySet<string>; shown: GameDto[]; setSelected: (s: ReadonlySet<string>) => void }) {
  const [tag, setTag] = useState('');
  const patch = usePatchGames();
  const picked = games.filter((g) => selected.has(g.id));
  const ids = picked.map((g) => g.id);
  const [merging, setMerging] = useState(false);
  const hide = !picked.every((g) => g.hidden);
  return (
    <div className="bulk" role="region" aria-label="Selected entries">
      <strong>{picked.length} selected</strong>
      <button className="link" onClick={() => setSelected(new Set(shown.map((g) => g.id)))}>Select all {shown.length}</button>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); if (tag.trim()) patch.mutate({ ids, patch: { addTags: [tag.trim()] } }, { onSuccess: () => setTag('') }); }}>
        <input aria-label="Tag to add" placeholder="Add a tag" maxLength={60} value={tag} onChange={(e) => setTag(e.target.value)} /><button disabled={!tag.trim() || patch.isPending}>Add</button>
      </form>
      <select aria-label="Set status" value="" onChange={(e) => patch.mutate({ ids, patch: { status: e.target.value as Status } })}><option value="" disabled>Set status</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, picked[0]?.category ?? 'game')}</option>)}</select>
      <select aria-label="Move to a section" value="" onChange={(e) => patch.mutate({ ids, patch: { category: e.target.value as Category } }, { onSuccess: () => setSelected(new Set()) })}><option value="" disabled>Move to</option>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select>
      <button onClick={() => patch.mutate({ ids, patch: { hidden: hide } }, { onSuccess: () => setSelected(new Set()) })}>{hide ? 'Hide' : 'Unhide'}</button>
      {picked.length > 1 && picked.length <= 8 && <button onClick={() => setMerging(true)}>Merge…</button>}
      <button className="link" onClick={() => setSelected(new Set())}>Cancel</button>
      {patch.error && <span className="error" role="alert">{errorText(patch.error)}</span>}
      {merging && <MergeDialog games={picked} onClose={() => setMerging(false)} onDone={() => { setMerging(false); setSelected(new Set()); }} />}
    </div>
  );
}
